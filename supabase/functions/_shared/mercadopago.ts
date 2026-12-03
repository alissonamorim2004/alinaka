// Regras do Mercado Pago usadas pelas edge functions.
// Sem dependência de Deno: dá para testar no Node (node --experimental-strip-types).

export interface OrderRow {
  id: string;
  code: string;
  status: string;
  customer: { name?: string; phone?: string; email?: string };
  delivery: string;
  delivery_fee: number | string;
  items: { product_id: string; name: string; quantity: number; unit_price: number | string; customization?: { text?: string } }[];
  total: number | string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Monta o corpo de POST /checkout/preferences a partir do pedido SALVO (create_order).
 * Nenhum valor vem do navegador: preço, quantidade e frete saem do banco.
 * `maxInstallments` = maior max_installments entre os produtos do pedido (mínimo 1).
 */
export function buildPreference(order: OrderRow, maxInstallments: number, siteUrl: string, notificationUrl: string) {
  const items = order.items.map((i) => ({
    id: i.product_id,
    title: (i.customization?.text ? `${i.name} — "${i.customization.text}"` : i.name).slice(0, 250),
    quantity: Number(i.quantity),
    unit_price: round2(Number(i.unit_price)),
    currency_id: "BRL",
  }));
  const fee = round2(Number(order.delivery_fee));
  if (fee > 0) items.push({ id: "entrega", title: "Entrega em Vilhena", quantity: 1, unit_price: fee, currency_id: "BRL" });

  const sum = round2(items.reduce((s, i) => s + i.unit_price * i.quantity, 0));
  if (sum !== round2(Number(order.total))) {
    throw new Error(`Soma dos itens (${sum}) diferente do total do pedido (${order.total})`);
  }

  const back = `${siteUrl.replace(/\/+$/, "")}/pedido/${encodeURIComponent(order.code)}`;
  const phone = (order.customer.phone ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");

  return {
    items,
    external_reference: order.code,
    notification_url: notificationUrl,
    back_urls: { success: back, pending: back, failure: back },
    auto_return: "approved",
    statement_descriptor: "ALINAKA",
    payment_methods: {
      installments: Math.max(1, Math.floor(maxInstallments) || 1),
      excluded_payment_types: [{ id: "ticket" }], // sem boleto; Pix (bank_transfer) e cartão liberados
    },
    payer: {
      name: order.customer.name,
      ...(order.customer.email ? { email: order.customer.email } : {}),
      ...(phone.length >= 10 ? { phone: { area_code: phone.slice(0, 2), number: phone.slice(2) } } : {}),
    },
    metadata: { order_code: order.code },
  };
}

/**
 * Valida o header x-signature ("ts=...,v1=...") de uma notificação do Mercado Pago.
 * Manifest: "id:{data.id};request-id:{x-request-id};ts:{ts};" — HMAC-SHA256 com a assinatura secreta.
 * data.id vem da query string; se for alfanumérico, vai em minúsculas. Partes ausentes saem do manifest.
 */
export async function verifySignature(opts: {
  secret: string;
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
}): Promise<boolean> {
  const { secret, xSignature, xRequestId } = opts;
  if (!secret || !xSignature) return false;

  let ts = "";
  let v1 = "";
  for (const part of xSignature.split(",")) {
    const [k, v] = part.split("=", 2).map((s) => s?.trim() ?? "");
    if (k === "ts") ts = v;
    if (k === "v1") v1 = v;
  }
  if (!ts || !v1) return false;

  const dataId = opts.dataId ? (/^[a-z0-9]+$/i.test(opts.dataId) ? opts.dataId.toLowerCase() : opts.dataId) : "";
  let manifest = "";
  if (dataId) manifest += `id:${dataId};`;
  if (xRequestId) manifest += `request-id:${xRequestId};`;
  manifest += `ts:${ts};`;

  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");

  // comparação em tempo constante
  if (hex.length !== v1.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ v1.charCodeAt(i);
  return diff === 0;
}

/** O pagamento aprovado bate com o pedido? (referência, moeda e valor) */
export function paymentMatchesOrder(
  payment: { external_reference?: string; currency_id?: string; transaction_amount?: number },
  order: { code: string; total: number | string },
): boolean {
  return (
    payment.external_reference === order.code &&
    payment.currency_id === "BRL" &&
    round2(Number(payment.transaction_amount)) >= round2(Number(order.total))
  );
}
