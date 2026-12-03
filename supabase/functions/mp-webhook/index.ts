// Supabase Edge Function — recebe as notificações do Mercado Pago e marca o pedido como pago.
//
// Deploy: supabase functions deploy mp-webhook --no-verify-jwt
// Secrets: MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET (assinatura secreta do painel do MP),
//          N8N_WEBHOOK_URL (opcional: evento "pedido_pago" para o aviso no WhatsApp),
//          N8N_WEBHOOK_SECRET (opcional: vai no header x-alinaka-secret para o n8n conferir)
//
// Só confia no que busca direto na API do MP (GET /v1/payments/{id}); o corpo da notificação serve só de aviso.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { paymentMatchesOrder, verifySignature } from "../_shared/mercadopago.ts";

const ok = () => new Response("ok", { status: 200 });

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("método não permitido", { status: 405 });

  const url = new URL(req.url);
  const body = await req.json().catch(() => ({}));
  const type = url.searchParams.get("type") ?? body?.type;
  const dataId = url.searchParams.get("data.id") ?? (body?.data?.id != null ? String(body.data.id) : null);

  const valid = await verifySignature({
    secret: Deno.env.get("MP_WEBHOOK_SECRET") ?? "",
    xSignature: req.headers.get("x-signature"),
    xRequestId: req.headers.get("x-request-id"),
    dataId,
  });
  if (!valid) return new Response("assinatura inválida", { status: 401 });

  // Assinatura válida: daqui para baixo responde 200 sempre (o MP reenvia o que não recebe 200).
  if (type !== "payment" || !dataId) return ok();

  try {
    const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, {
      headers: { Authorization: `Bearer ${Deno.env.get("MP_ACCESS_TOKEN")}` },
    });
    if (!res.ok) {
      console.error("Falha ao consultar pagamento", dataId, res.status, await res.text());
      return ok();
    }
    const payment = await res.json();
    if (payment.status !== "approved" || !payment.external_reference) return ok();

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: current } = await db.from("orders").select("code, total, status").eq("code", payment.external_reference).maybeSingle();
    if (!current) {
      console.error("Pagamento aprovado sem pedido", payment.id, payment.external_reference);
      return ok();
    }
    if (!paymentMatchesOrder(payment, current)) {
      console.error("Pagamento não bate com o pedido (valor/moeda)", payment.id, payment.transaction_amount, current);
      return ok();
    }

    // Idempotente: só muda se ainda estiver aguardando pagamento.
    const { data: order } = await db
      .from("orders")
      .update({
        status: "pago",
        paid_at: payment.date_approved ?? new Date().toISOString(),
        payment_id: String(payment.id),
        payment_provider: "mercadopago",
      })
      .eq("code", current.code)
      .eq("status", "aguardando_pagamento")
      .select()
      .maybeSingle();

    const n8n = Deno.env.get("N8N_WEBHOOK_URL");
    if (order && n8n) {
      const secret = Deno.env.get("N8N_WEBHOOK_SECRET");
      await fetch(n8n, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(secret ? { "x-alinaka-secret": secret } : {}) },
        body: JSON.stringify({ type: "pedido_pago", order }),
      }).catch((e) => console.error("n8n indisponível", e));
    }
  } catch (e) {
    console.error(e);
  }
  return ok();
});
