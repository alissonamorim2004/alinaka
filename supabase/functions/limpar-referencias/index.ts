// Supabase Edge Function — apaga do bucket "referencias" as fotos com mais de 7 dias que não estão em nenhum pedido.
// Chamada toda semana pelo pg_cron (009_limpeza_referencias.sql), com o header x-cron-secret.
//
// Deploy: supabase functions deploy limpar-referencias --no-verify-jwt
// Secrets: CRON_SECRET (o mesmo valor gravado em settings.cron_secret)
//
// Teste sem apagar nada: POST com ?dry=1 (devolve só a contagem e os nomes).

import { createClient } from "jsr:@supabase/supabase-js@2";

const BATCH = 100;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("método não permitido", { status: 405 });

  const expected = Deno.env.get("CRON_SECRET");
  if (!expected || req.headers.get("x-cron-secret") !== expected) {
    console.warn("limpar-referencias: chamada sem x-cron-secret válido");
    return new Response("não autorizado", { status: 401 });
  }

  const dry = new URL(req.url).searchParams.get("dry") === "1";
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data, error } = await db.rpc("orphan_reference_photos", { p_older_than: "7 days", p_limit: 1000 });
  if (error) {
    console.error("limpar-referencias: falha ao listar órfãs", error.message);
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }
  const names: string[] = (data ?? []).map((r: { name: string }) => r.name);

  if (dry) return Response.json({ dry: true, found: names.length, names });

  let removed = 0;
  for (let i = 0; i < names.length; i += BATCH) {
    const chunk = names.slice(i, i + BATCH);
    const { data: gone, error: rmErr } = await db.storage.from("referencias").remove(chunk);
    if (rmErr) {
      console.error("limpar-referencias: falha ao apagar lote", rmErr.message);
      break;
    }
    removed += gone?.length ?? 0;
  }

  console.log(`limpar-referencias: ${names.length} órfãs encontradas, ${removed} apagadas`);
  return Response.json({ found: names.length, removed });
});
