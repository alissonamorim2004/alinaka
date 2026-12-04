// Mercado Livre — rede e banco (Deno). Usado por ml-oauth-*, ml-webhook, ml-refresh-token e ml-backfill.
// Secrets: ML_CLIENT_ID, ML_CLIENT_SECRET, ML_REDIRECT_URI (+ SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY, que o Supabase já injeta).
// O token do ML fica só na tabela ml_tokens (service_role). Nunca vai para o navegador nem para log.

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { fulfillmentFromShipment, ML_API, nextFulfillment, normalizeMlOrder, sellerCostFrom, type Fulfillment } from "./mercadolivre.ts";

export const serviceDb = () =>
  createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

export function mlConfig() {
  const clientId = Deno.env.get("ML_CLIENT_ID");
  const clientSecret = Deno.env.get("ML_CLIENT_SECRET");
  const redirectUri = Deno.env.get("ML_REDIRECT_URI");
  if (!clientId || !clientSecret || !redirectUri) return null;
  return { clientId, clientSecret, redirectUri };
}

/** Usuário logado no painel (JWT do Supabase no Authorization) e presente em admins. */
export async function requireAdmin(req: Request, db: SupabaseClient): Promise<boolean> {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt || jwt.startsWith("sb_")) return false; // chave publishable não é usuário
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user) return false;
  const { data: admin } = await db.from("admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
  return !!admin;
}

// ---------------------------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------------------------
interface TokenRow {
  user_id: number;
  nickname: string | null;
  access_token: string;
  refresh_token: string;
  expires_at: string;
}

// deno-lint-ignore no-explicit-any
async function postToken(form: Record<string, string>): Promise<any> {
  const res = await fetch(`${ML_API}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(form),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`oauth/token ${res.status}: ${body.error ?? ""} ${body.message ?? ""}`.trim());
  return body;
}

/** code do callback -> tokens -> ml_tokens (uma conta só: substitui a anterior). */
export async function exchangeCode(db: SupabaseClient, code: string): Promise<{ userId: number; nickname: string | null }> {
  const cfg = mlConfig();
  if (!cfg) throw new Error("ML não configurado (secrets ML_CLIENT_ID / ML_CLIENT_SECRET / ML_REDIRECT_URI)");
  const t = await postToken({ grant_type: "authorization_code", client_id: cfg.clientId, client_secret: cfg.clientSecret, code, redirect_uri: cfg.redirectUri });
  const me = await fetch(`${ML_API}/users/me`, { headers: { Authorization: `Bearer ${t.access_token}` } }).then((r) => r.json()).catch(() => ({}));
  const userId = Number(t.user_id ?? me.id);
  const row = {
    user_id: userId,
    nickname: me.nickname ?? null,
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: new Date(Date.now() + Number(t.expires_in ?? 21600) * 1000).toISOString(),
    scope: t.scope ?? null,
    updated_at: new Date().toISOString(),
  };
  await db.from("ml_tokens").delete().neq("user_id", userId);
  const { error } = await db.from("ml_tokens").upsert(row, { onConflict: "user_id" });
  if (error) throw new Error(`ml_tokens: ${error.message}`);
  return { userId, nickname: row.nickname };
}

/** Renova com o refresh_token (que é de uso único: o novo substitui o antigo). */
export async function refreshToken(db: SupabaseClient, row?: TokenRow | null): Promise<TokenRow | null> {
  const cfg = mlConfig();
  if (!cfg) throw new Error("ML não configurado");
  const current = row ?? (await loadToken(db));
  if (!current) return null;
  const t = await postToken({ grant_type: "refresh_token", client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: current.refresh_token });
  const next: TokenRow = {
    user_id: current.user_id,
    nickname: current.nickname,
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? current.refresh_token,
    expires_at: new Date(Date.now() + Number(t.expires_in ?? 21600) * 1000).toISOString(),
  };
  const { error } = await db.from("ml_tokens").update({ ...next, updated_at: new Date().toISOString() }).eq("user_id", current.user_id);
  if (error) throw new Error(`ml_tokens: ${error.message}`);
  return next;
}

async function loadToken(db: SupabaseClient): Promise<TokenRow | null> {
  const { data } = await db.from("ml_tokens").select("user_id, nickname, access_token, refresh_token, expires_at").order("updated_at", { ascending: false }).limit(1).maybeSingle();
  return (data as TokenRow) ?? null;
}

/** Token válido por pelo menos 10 min (renova na hora se precisar; o cron de 5 h é a rede de segurança). */
export async function validToken(db: SupabaseClient): Promise<TokenRow | null> {
  const row = await loadToken(db);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() - Date.now() > 10 * 60_000) return row;
  return await refreshToken(db, row);
}

// deno-lint-ignore no-explicit-any
export async function mlGet(path: string, token: string): Promise<any> {
  const res = await fetch(`${ML_API}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (!res.ok) throw new Error(`GET ${path.split("?")[0]} -> ${res.status}`);
  return res.json();
}

// ---------------------------------------------------------------------------------------------
// Pedido do ML -> channel_sales
// ---------------------------------------------------------------------------------------------
export async function syncOrder(db: SupabaseClient, token: TokenRow, orderId: string | number): Promise<"gravado" | "ignorado"> {
  const order = await mlGet(`/orders/${orderId}`, token.access_token);
  if (String(order?.seller?.id ?? token.user_id) !== String(token.user_id)) return "ignorado"; // pedido de outra conta

  const shippingId = order?.shipping?.id ?? null;
  let sellerCost: number | null = null;
  let shipFulfillment: Fulfillment | null = null;
  let deadline: string | null = null;
  if (shippingId) {
    // Pedidos do mesmo carrinho (pack) dividem o envio: o custo entra em um pedido só.
    const { data: other } = await db.from("channel_sales").select("external_id")
      .eq("channel", "mercadolivre").eq("raw->>shipping_id", String(shippingId)).neq("external_id", String(order.id)).limit(1);
    const costs = other?.length ? null : await mlGet(`/shipments/${shippingId}/costs`, token.access_token).catch(() => null);
    sellerCost = costs ? sellerCostFrom(costs, token.user_id) : null;
    const shipment = await mlGet(`/shipments/${shippingId}`, token.access_token).catch(() => null);
    shipFulfillment = fulfillmentFromShipment(shipment?.status);
    const sla = await mlGet(`/shipments/${shippingId}/sla`, token.access_token).catch(() => null);
    deadline = sla?.expected_date ?? null;
  }

  const row = normalizeMlOrder(order, sellerCost);
  const { data: existing } = await db.from("channel_sales").select("fulfillment_status, ship_deadline, shipping_cost")
    .eq("channel", "mercadolivre").eq("external_id", row.external_id).maybeSingle();

  const { error } = await db.from("channel_sales").upsert({
    ...row,
    // custo de frete desconhecido nesta passada (ex.: pack): mantém o que já estava
    shipping_cost: sellerCost == null && existing ? existing.shipping_cost : row.shipping_cost,
    fulfillment_status: nextFulfillment((existing?.fulfillment_status as Fulfillment) ?? null, shipFulfillment),
    ship_deadline: deadline ?? existing?.ship_deadline ?? null,
  }, { onConflict: "channel,external_id" });
  if (error) throw new Error(`channel_sales: ${error.message}`);
  return "gravado";
}
