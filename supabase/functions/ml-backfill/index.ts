// Supabase Edge Function — primeira carga: pedidos do Mercado Livre dos últimos N dias (padrão 60).
// Só admin logado (botão no painel). GET /orders/search?seller=...&order.date_created.from=...&sort=date_desc, paginado.
// Reimportar não duplica: upsert por (channel, external_id).
// Deploy: supabase functions deploy ml-backfill --no-verify-jwt

import { corsHeaders, json } from "../_shared/cors.ts";
import { mlConfig, mlGet, requireAdmin, serviceDb, syncOrder, validToken } from "../_shared/ml-api.ts";

const PAGE = 50;
const MAX_ORDERS = 400; // folga para o tempo-limite da função; se passar disso, rode de novo

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!mlConfig()) return json({ error: "Mercado Livre ainda não configurado no servidor (secrets ML_*)." }, 503);
  const db = serviceDb();
  if (!(await requireAdmin(req, db))) return json({ error: "Só administradores." }, 401);
  const token = await validToken(db).catch(() => null);
  if (!token) return json({ error: "Conecte a conta do Mercado Livre primeiro." }, 400);

  const { days = 60 } = await req.json().catch(() => ({}));
  const from = new Date(Date.now() - Math.min(Math.max(Number(days) || 60, 1), 365) * 86_400_000).toISOString();
  const ids: string[] = [];
  let total = 0;
  try {
    for (let offset = 0; offset < MAX_ORDERS; offset += PAGE) {
      const q = new URLSearchParams({ seller: String(token.user_id), "order.date_created.from": from, sort: "date_desc", offset: String(offset), limit: String(PAGE) });
      const page = await mlGet(`/orders/search?${q}`, token.access_token);
      total = Number(page?.paging?.total ?? 0);
      // deno-lint-ignore no-explicit-any
      for (const o of (page?.results ?? []) as any[]) ids.push(String(o.id));
      if (offset + PAGE >= total || !(page?.results?.length)) break;
    }
  } catch (e) {
    return json({ error: `Falha ao listar pedidos no ML: ${String(e)}` }, 502);
  }

  let saved = 0;
  const errors: string[] = [];
  for (let i = 0; i < ids.length; i += 4) {
    const batch = ids.slice(i, i + 4);
    const results = await Promise.allSettled(batch.map((id) => syncOrder(db, token, id)));
    results.forEach((r, k) => (r.status === "fulfilled" ? r.value === "gravado" && saved++ : errors.push(`${batch[k]}: ${String(r.reason)}`)));
  }
  console.log("ml-backfill:", { found: ids.length, saved, errors: errors.length });
  return json({ found: ids.length, total, saved, errors: errors.slice(0, 10), truncated: total > ids.length });
});
