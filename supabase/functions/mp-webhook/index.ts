// Supabase Edge Function — recebe as notificações do Mercado Pago:
//   approved                          -> pedido "pago" (com a taxa real em payment_fee) + evento "pedido_pago" no n8n
//   refunded / charged_back / cancelled -> pedido pago/em produção vira "cancelado" (+ cancel_reason) e evento "pedido_estornado";
//                                        pedido já pronto/enviado/entregue não muda, só manda o evento (tratar à mão)
//
// Deploy: supabase functions deploy mp-webhook --no-verify-jwt
// Secrets: MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET (assinatura secreta de Suas integrações > Webhooks no painel do MP),
//          N8N_WEBHOOK_URL (opcional), N8N_WEBHOOK_SECRET (opcional: vai no header x-alinaka-secret)
//
// Só confia no que busca direto na API do MP (GET /v1/payments/{id}); o corpo da notificação serve só de aviso.

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { mpCollectorFee, paymentMatchesOrder, REVERSAL_REASONS, reversalAction, verifySignature } from "../_shared/mercadopago.ts";

const ok = () => new Response("ok", { status: 200 });

async function notifyN8n(type: string, order: unknown, extra: Record<string, unknown> = {}) {
  const url = Deno.env.get("N8N_WEBHOOK_URL");
  if (!url) return;
  const secret = Deno.env.get("N8N_WEBHOOK_SECRET");
  await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(secret ? { "x-alinaka-secret": secret } : {}) },
    body: JSON.stringify({ type, order, ...extra }),
  }).catch((e) => console.error("n8n indisponível", String(e)));
}

// deno-lint-ignore no-explicit-any
async function handleApproved(db: SupabaseClient, payment: any) {
  const { data: current } = await db.from("orders").select("code, total, status").eq("code", payment.external_reference).maybeSingle();
  if (!current) {
    console.error("Pagamento aprovado sem pedido", payment.id, payment.external_reference);
    return;
  }
  if (!paymentMatchesOrder(payment, current)) {
    console.error("Pagamento não bate com o pedido (valor/moeda)", payment.id, payment.transaction_amount, current.code, current.total);
    return;
  }
  // Idempotente: só muda se ainda estiver aguardando pagamento.
  const { data: order } = await db
    .from("orders")
    .update({
      status: "pago",
      paid_at: payment.date_approved ?? new Date().toISOString(),
      payment_id: String(payment.id),
      payment_provider: "mercadopago",
      // Taxa real do MP: o trigger do financeiro (011) leva para channel_sales.marketplace_fee
      payment_fee: mpCollectorFee(payment),
    })
    .eq("code", current.code)
    .eq("status", "aguardando_pagamento")
    .select()
    .maybeSingle();
  if (order) await notifyN8n("pedido_pago", order);
}

// deno-lint-ignore no-explicit-any
async function handleReversal(db: SupabaseClient, payment: any) {
  const paymentId = String(payment.id);
  // Só o pagamento que pagou o pedido pode desfazê-lo (um Pix antigo expirado também chega como "cancelled").
  const { data: current } = await db
    .from("orders")
    .select("id, code, status, payment_id, cancel_reason")
    .eq("code", payment.external_reference)
    .maybeSingle();
  if (!current || current.payment_id !== paymentId) return;

  const reason = `${REVERSAL_REASONS[payment.status]} (pagamento ${paymentId})`;
  const action = reversalAction(payment.status, current.status);

  if (action === "cancel") {
    const { data: order } = await db
      .from("orders")
      .update({ status: "cancelado", cancel_reason: reason })
      .eq("id", current.id)
      .in("status", ["pago", "em_producao"])
      .select()
      .maybeSingle();
    if (order) await notifyN8n("pedido_estornado", order, { reason, status_changed: true });
  } else if (action === "notify") {
    // Status fica como está; grava o motivo uma vez só, para não repetir o aviso a cada reenvio do MP.
    const { data: order } = await db
      .from("orders")
      .update({ cancel_reason: reason })
      .eq("id", current.id)
      .is("cancel_reason", null)
      .select()
      .maybeSingle();
    if (order) await notifyN8n("pedido_estornado", order, { reason, status_changed: false });
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("método não permitido", { status: 405 });

  const url = new URL(req.url);
  const body = await req.json().catch(() => ({}));
  const type = url.searchParams.get("type") ?? body?.type;
  const dataId = url.searchParams.get("data.id") ?? (body?.data?.id != null ? String(body.data.id) : null);
  const xRequestId = req.headers.get("x-request-id");

  const sig = await verifySignature({
    secret: Deno.env.get("MP_WEBHOOK_SECRET") ?? "",
    xSignature: req.headers.get("x-signature"),
    xRequestId,
    dataId,
  });
  if (!sig.valid) {
    // Sem dados do cliente: só o necessário para diagnosticar no teste.
    console.warn("mp-webhook: assinatura recusada", JSON.stringify({ motivo: sig.reason, type, data_id: dataId, x_request_id: xRequestId }));
    return new Response("assinatura inválida", { status: 401 });
  }

  // Assinatura válida: daqui para baixo responde 200 sempre (o MP reenvia o que não recebe 200).
  if (type !== "payment" || !dataId) return ok();

  try {
    const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, {
      headers: { Authorization: `Bearer ${Deno.env.get("MP_ACCESS_TOKEN")}` },
    });
    if (!res.ok) {
      console.error("Falha ao consultar pagamento", dataId, res.status);
      return ok();
    }
    const payment = await res.json();
    if (!payment.external_reference) return ok();

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (payment.status === "approved") await handleApproved(db, payment);
    else if (payment.status in REVERSAL_REASONS) await handleReversal(db, payment);
  } catch (e) {
    console.error("mp-webhook:", String(e));
  }
  return ok();
});
