// Supabase Edge Function — notificações do Mercado Livre (tópico orders_v2).
// Responde 200 na hora (o ML exige resposta rápida e reenvia se demorar) e processa depois (EdgeRuntime.waitUntil).
// O corpo da notificação só diz QUAL pedido mudou: os dados vêm sempre de GET /orders/{id} com o nosso token,
// então uma notificação falsa no máximo faz o servidor reler um pedido verdadeiro.
// Deploy: supabase functions deploy ml-webhook --no-verify-jwt

import { orderIdFromNotification } from "../_shared/mercadolivre.ts";
import { mlConfig, serviceDb, syncOrder, validToken } from "../_shared/ml-api.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

async function processar(orderId: string, notifiedUser: string) {
  const db = serviceDb();
  try {
    const token = await validToken(db);
    if (!token) return console.warn("ml-webhook: nenhuma conta ML conectada");
    if (notifiedUser && notifiedUser !== String(token.user_id)) return console.warn("ml-webhook: notificação de outro vendedor, ignorada");
    const r = await syncOrder(db, token, orderId);
    console.log("ml-webhook: pedido", orderId, r);
  } catch (e) {
    console.error("ml-webhook: pedido", orderId, String(e));
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok", { status: 200 });
  const body = await req.json().catch(() => null);
  const cfg = mlConfig();
  const orderId = orderIdFromNotification(body);
  // deno-lint-ignore no-explicit-any
  const appOk = !cfg || String((body as any)?.application_id ?? "") === cfg.clientId;
  if (orderId && cfg && appOk) {
    // deno-lint-ignore no-explicit-any
    const job = processar(orderId, String((body as any)?.user_id ?? ""));
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(job);
    else await job;
  }
  return new Response("ok", { status: 200 });
});
