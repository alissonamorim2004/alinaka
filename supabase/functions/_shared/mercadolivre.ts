// Mercado Livre — funções puras (sem Deno.env, sem rede): testáveis no Node.
// Quem chama a API e o banco é o ml-api.ts.

export const ML_API = "https://api.mercadolibre.com";
export const ML_AUTH = "https://auth.mercadolivre.com.br/authorization";

export type SaleStatus = "pendente" | "paga" | "cancelada" | "reembolsada";
export type Fulfillment = "novo" | "em_producao" | "pronto" | "enviado" | "entregue" | "cancelado";

/** Link do botão "Conectar Mercado Livre". */
export function buildAuthUrl(clientId: string, redirectUri: string, state: string): string {
  const u = new URL(ML_AUTH);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  return u.toString();
}

// ---------------------------------------------------------------------------------------------
// state do OAuth: "<timestamp>.<nonce>.<hmac>" assinado com o ML_CLIENT_SECRET. Só o painel (admin logado,
// via ml-oauth-start) gera; o callback recusa state ausente, adulterado ou com mais de 15 minutos.
// Sem isso, qualquer pessoa poderia ligar a conta ML DELA na loja chamando o callback com o próprio code.
// ---------------------------------------------------------------------------------------------
const enc = new TextEncoder();
const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

export async function signState(secret: string, now = Date.now()): Promise<string> {
  const nonce = toHex(crypto.getRandomValues(new Uint8Array(12)).buffer as ArrayBuffer);
  const base = `${now}.${nonce}`;
  return `${base}.${await hmac(secret, base)}`;
}

export async function verifyState(secret: string, state: string | null, now = Date.now(), maxAgeMs = 15 * 60_000): Promise<boolean> {
  if (!state) return false;
  const parts = state.split(".");
  if (parts.length !== 3) return false;
  const [ts, nonce, sig] = parts;
  const t = Number(ts);
  if (!Number.isFinite(t) || now - t > maxAgeMs || t - now > 60_000) return false;
  const expected = await hmac(secret, `${ts}.${nonce}`);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------------------------------------
// Notificação (tópico orders_v2): { resource: "/orders/2000001234", user_id, topic, application_id, ... }
// ---------------------------------------------------------------------------------------------
export function orderIdFromNotification(body: unknown): string | null {
  // deno-lint-ignore no-explicit-any
  const b = body as any;
  if (!b || (b.topic !== "orders_v2" && b.topic !== "orders")) return null;
  const m = /^\/orders\/(\d+)$/.exec(String(b.resource ?? ""));
  return m ? m[1] : null;
}

// ---------------------------------------------------------------------------------------------
// Pedido do ML -> linha de channel_sales
// ---------------------------------------------------------------------------------------------
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Status do pagamento a partir do pedido. Reembolso: pagamento "refunded"/"charged_back" ou pedido "partially_refunded". */
// deno-lint-ignore no-explicit-any
export function mlSaleStatus(order: any): SaleStatus {
  // deno-lint-ignore no-explicit-any
  const payments: any[] = Array.isArray(order?.payments) ? order.payments : [];
  const refunded = payments.length > 0 && payments.every((p) => ["refunded", "charged_back"].includes(p?.status));
  if (refunded || order?.status === "partially_refunded") return "reembolsada";
  if (order?.status === "cancelled" || order?.status === "invalid") return "cancelada";
  if (order?.status === "paid") return "paga";
  return "pendente"; // confirmed, payment_required, payment_in_process, partially_paid, pending_cancel...
}

/** Status do envio do ML -> produção (só estes dois dizem algo certo). */
export function fulfillmentFromShipment(shipmentStatus: string | null | undefined): Fulfillment | null {
  if (shipmentStatus === "shipped") return "enviado";
  if (shipmentStatus === "delivered") return "entregue";
  return null;
}

const STAGE: Record<Fulfillment, number> = { novo: 0, em_producao: 1, pronto: 2, enviado: 3, entregue: 4, cancelado: 5 };

/**
 * Produção depois de uma atualização do canal. Nunca volta o que foi feito à mão no painel:
 * só avança (ex.: o ML diz "enviado" e o card estava em "pronto"). Cancelado/reembolsado o banco resolve (trigger da 012).
 */
export function nextFulfillment(current: Fulfillment | null, incoming: Fulfillment | null): Fulfillment {
  const cur = current ?? "novo";
  if (!incoming || cur === "cancelado") return cur;
  return STAGE[incoming] > STAGE[cur] ? incoming : cur;
}

export interface ChannelSaleRow {
  channel: "mercadolivre";
  external_id: string;
  sold_at: string;
  buyer_name: string | null;
  items: { name: string; quantity: number; unit_price: number }[];
  gross_amount: number;
  marketplace_fee: number;
  shipping_cost: number;
  status: SaleStatus;
  raw: Record<string, unknown>;
}

/**
 * Normaliza GET /orders/{id}.
 * - gross: total_amount (valor dos itens; o frete pago pelo comprador não é receita da loja)
 * - taxa: soma de sale_fee × quantity (o ML informa a tarifa por unidade)
 * - frete do vendedor: vem de /shipments/{id}/costs (custo do "sender" = vendedor); null = desconhecido (0)
 */
// deno-lint-ignore no-explicit-any
export function normalizeMlOrder(order: any, sellerShippingCost: number | null): ChannelSaleRow {
  // deno-lint-ignore no-explicit-any
  const items: any[] = Array.isArray(order?.order_items) ? order.order_items : [];
  const buyer = order?.buyer ?? {};
  const fullName = [buyer.first_name, buyer.last_name].filter(Boolean).join(" ").trim();
  return {
    channel: "mercadolivre",
    external_id: String(order.id),
    sold_at: order.date_closed ?? order.date_created ?? new Date().toISOString(),
    buyer_name: fullName || buyer.nickname || null,
    items: items.map((i) => ({
      name: String(i?.item?.title ?? "Item"),
      quantity: Math.max(1, Math.round(num(i?.quantity))),
      unit_price: round2(num(i?.unit_price)),
    })),
    gross_amount: round2(num(order.total_amount)),
    marketplace_fee: round2(items.reduce((s, i) => s + num(i?.sale_fee) * Math.max(1, num(i?.quantity)), 0)),
    shipping_cost: round2(Math.max(0, sellerShippingCost ?? 0)),
    status: mlSaleStatus(order),
    raw: {
      ml_order_id: order.id,
      pack_id: order.pack_id ?? null,
      shipping_id: order.shipping?.id ?? null,
      ml_status: order.status ?? null,
      buyer_nickname: buyer.nickname ?? null,
      currency: order.currency_id ?? null,
    },
  };
}

/** Custo de envio do vendedor em /shipments/{id}/costs: { senders: [{ user_id, cost }], receiver: {...} }. */
// deno-lint-ignore no-explicit-any
export function sellerCostFrom(costs: any, sellerId: number | string): number | null {
  // deno-lint-ignore no-explicit-any
  const senders: any[] = Array.isArray(costs?.senders) ? costs.senders : [];
  const mine = senders.find((s) => String(s?.user_id) === String(sellerId)) ?? (senders.length === 1 ? senders[0] : null);
  return mine ? num(mine.cost) : null;
}
