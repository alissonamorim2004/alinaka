// Supabase Edge Function — cria uma preferência do Mercado Pago (Checkout Pro) para um pedido.
// O navegador manda só { code }. Valores, itens e parcelas saem do pedido salvo pela create_order.
//
// Deploy: supabase functions deploy mp-criar-preferencia --no-verify-jwt
//   (--no-verify-jwt porque a chave publishable do site não é um JWT; a função não confia em nada além do code)
// Secrets: MP_ACCESS_TOKEN, SITE_URL (ex.: https://alinaka.com.br). SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/cors.ts";
import { buildPreference, type OrderRow } from "../_shared/mercadopago.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  try {
    const { code } = await req.json().catch(() => ({}));
    if (typeof code !== "string" || !/^[A-Z0-9-]{4,40}$/.test(code)) return json({ error: "Código de pedido inválido" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const db = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: order, error } = await db.from("orders").select("*").eq("code", code).maybeSingle<OrderRow>();
    if (error) throw error;
    if (!order) return json({ error: "Pedido não encontrado" }, 404);
    if (order.status !== "aguardando_pagamento") return json({ error: "Este pedido não está aguardando pagamento" }, 409);
    if (order.delivery === "envio") return json({ error: "Pedido com frete a combinar: o link de pagamento é enviado pelo WhatsApp" }, 409);

    // Maior parcelamento permitido entre os produtos do pedido (mínimo 1)
    const ids = [...new Set(order.items.map((i) => i.product_id))];
    const { data: prods, error: pErr } = await db.from("products").select("id, max_installments").in("id", ids);
    if (pErr) throw pErr;
    const installments = Math.max(1, ...(prods ?? []).map((p) => Number(p.max_installments) || 1));

    const siteUrl = Deno.env.get("SITE_URL");
    if (!siteUrl) throw new Error("Secret SITE_URL não configurado");
    // source_news=webhooks: o MP manda só notificações no formato Webhooks (com x-signature), não IPN
    const notificationUrl = `${supabaseUrl}/functions/v1/mp-webhook?source_news=webhooks`;

    const res = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${Deno.env.get("MP_ACCESS_TOKEN")}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify(buildPreference(order, installments, siteUrl, notificationUrl)),
    });
    const pref = await res.json();
    if (!res.ok) {
      console.error("Mercado Pago recusou a preferência", res.status, pref);
      return json({ error: "Não foi possível abrir o pagamento agora. Tente de novo ou fale no WhatsApp." }, 502);
    }

    await db.from("orders").update({ payment_provider: "mercadopago" }).eq("id", order.id);
    return json({ init_point: pref.init_point });
  } catch (e) {
    console.error(e);
    return json({ error: "Erro ao criar o pagamento. Tente de novo ou fale no WhatsApp." }, 500);
  }
});
