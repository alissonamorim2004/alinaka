// Supabase Edge Function — botão "Conectar Mercado Livre" do painel.
// Só admin logado (JWT do Supabase). Devolve o link de autorização do ML com um state assinado (15 min).
// Deploy: supabase functions deploy ml-oauth-start --no-verify-jwt   (a verificação de admin é feita aqui dentro)

import { corsHeaders, json } from "../_shared/cors.ts";
import { buildAuthUrl, signState } from "../_shared/mercadolivre.ts";
import { mlConfig, requireAdmin, serviceDb } from "../_shared/ml-api.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const cfg = mlConfig();
  if (!cfg) return json({ error: "Mercado Livre ainda não configurado no servidor (secrets ML_*)." }, 503);
  if (!(await requireAdmin(req, serviceDb()))) return json({ error: "Só administradores." }, 401);
  return json({ url: buildAuthUrl(cfg.clientId, cfg.redirectUri, await signState(cfg.clientSecret)) });
});
