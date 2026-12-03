// Supabase Edge Function — cria cobrança Pix no Asaas para um pedido.
// AINDA NÃO LIGADA AO SITE: no MVP o pagamento é combinado pelo WhatsApp.
// Próximo passo (ver CLAUDE.md): coletar CPF no checkout e chamar esta função
// na tela /pedido/:code para mostrar o QR Code Pix.
//
// Secrets (supabase secrets set ...):
//   ASAAS_API_KEY, ASAAS_BASE_URL (https://api-sandbox.asaas.com/v3 ou https://api.asaas.com/v3)
//   SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem nas edge functions.

import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function asaas(path: string, init: RequestInit = {}) {
  const res = await fetch(`${Deno.env.get("ASAAS_BASE_URL")}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      access_token: Deno.env.get("ASAAS_API_KEY")!,
      ...(init.headers ?? {}),
    },
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Asaas ${res.status}: ${JSON.stringify(body)}`);
  return body;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const { code, cpfCnpj } = await req.json();
    if (!code || !cpfCnpj) throw new Error("Informe code e cpfCnpj");

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: order, error } = await db.from("orders").select("*").eq("code", code).single();
    if (error || !order) throw new Error("Pedido não encontrado");
    if (order.status !== "aguardando_pagamento") throw new Error("Pedido já pago ou cancelado");

    // Reaproveita a cobrança se já existir
    let paymentId: string | null = order.payment_id;
    if (!paymentId) {
      const customer = await asaas("/customers", {
        method: "POST",
        body: JSON.stringify({
          name: order.customer.name,
          cpfCnpj: String(cpfCnpj).replace(/\D/g, ""),
          mobilePhone: order.customer.phone,
          email: order.customer.email ?? undefined,
        }),
      });
      const due = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
      const payment = await asaas("/payments", {
        method: "POST",
        body: JSON.stringify({
          customer: customer.id,
          billingType: "PIX",
          value: Number(order.total),
          dueDate: due,
          description: `Pedido ${order.code} — Alinaka`,
          externalReference: order.code,
        }),
      });
      paymentId = payment.id;
      await db.from("orders").update({ payment_provider: "asaas", payment_id: paymentId }).eq("id", order.id);
    }

    const pix = await asaas(`/payments/${paymentId}/pixQrCode`);
    return new Response(
      JSON.stringify({ qrCodeImage: pix.encodedImage, copiaECola: pix.payload, expiresAt: pix.expirationDate }),
      { headers: { ...cors, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
