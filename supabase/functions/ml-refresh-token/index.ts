// Supabase Edge Function — renova o token do Mercado Livre. Chamada pelo pg_cron a cada 5 h (012_central_pedidos.sql),
// com o header x-cron-secret (mesmo valor do secret CRON_SECRET e de settings.cron_secret).
// Deploy: supabase functions deploy ml-refresh-token --no-verify-jwt

import { refreshToken, serviceDb } from "../_shared/ml-api.ts";

Deno.serve(async (req) => {
  const expected = Deno.env.get("CRON_SECRET");
  if (!expected || req.headers.get("x-cron-secret") !== expected) {
    console.warn("ml-refresh-token: chamada sem x-cron-secret válido");
    return new Response("unauthorized", { status: 401 });
  }
  try {
    const t = await refreshToken(serviceDb());
    if (!t) return Response.json({ refreshed: false, reason: "nenhuma conta conectada" });
    return Response.json({ refreshed: true, expires_at: t.expires_at });
  } catch (e) {
    console.error("ml-refresh-token:", String(e));
    return Response.json({ refreshed: false, error: String(e) }, { status: 500 });
  }
});
