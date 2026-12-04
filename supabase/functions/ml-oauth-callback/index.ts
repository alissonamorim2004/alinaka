// Supabase Edge Function — redirect_uri do app no DevCenter do Mercado Livre.
// GET ?code=...&state=...  -> confere o state (gerado pelo ml-oauth-start) -> troca o code por tokens -> ml_tokens
// -> volta para o painel (SITE_URL/painel?ml=conectado | ?ml=erro).
// Deploy: supabase functions deploy ml-oauth-callback --no-verify-jwt

import { verifyState } from "../_shared/mercadolivre.ts";
import { exchangeCode, mlConfig, serviceDb } from "../_shared/ml-api.ts";

const back = (result: string) => {
  const site = (Deno.env.get("SITE_URL") ?? "").replace(/\/$/, "");
  return new Response(null, { status: 302, headers: { Location: `${site}/painel?ml=${result}` } });
};

Deno.serve(async (req) => {
  const cfg = mlConfig();
  if (!cfg) return back("nao-configurado");
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  if (!code || !(await verifyState(cfg.clientSecret, url.searchParams.get("state")))) {
    console.warn("ml-oauth-callback: code ou state inválido");
    return back("erro");
  }
  try {
    const { userId } = await exchangeCode(serviceDb(), code);
    console.log("ml-oauth-callback: conta conectada", userId);
    return back("conectado");
  } catch (e) {
    console.error("ml-oauth-callback:", String(e));
    return back("erro");
  }
});
