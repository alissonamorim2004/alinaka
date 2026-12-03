// Supabase Edge Function — recebe o webhook do Asaas e marca o pedido como pago.
// Configurar no Asaas: Integrações > Webhooks, URL desta função, com token de autenticação.
// Deploy com: supabase functions deploy asaas-webhook --no-verify-jwt
//
// Secrets: ASAAS_WEBHOOK_TOKEN (o mesmo token cadastrado no Asaas)
//          N8N_WEBHOOK_URL (opcional — avisa vocês no WhatsApp via n8n/Evolution)

import { createClient } from "jsr:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  if (req.headers.get("asaas-access-token") !== Deno.env.get("ASAAS_WEBHOOK_TOKEN")) {
    return new Response("unauthorized", { status: 401 });
  }

  const event = await req.json();
  const paidEvents = ["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"];
  const code: string | undefined = event?.payment?.externalReference;

  if (paidEvents.includes(event?.event) && code) {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: order } = await db
      .from("orders")
      .update({ status: "pago", paid_at: new Date().toISOString() })
      .eq("code", code)
      .eq("status", "aguardando_pagamento")
      .select()
      .maybeSingle();

    const n8n = Deno.env.get("N8N_WEBHOOK_URL");
    if (order && n8n) {
      await fetch(n8n, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "pedido_pago", order }),
      }).catch(() => {});
    }
  }

  // Sempre 200 para o Asaas não reenfileirar eventos que não nos interessam.
  return new Response("ok");
});
