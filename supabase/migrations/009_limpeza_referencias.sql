-- Limpeza semanal das fotos de referência órfãs (enviadas, mas que nunca entraram num pedido).
-- Rodar depois de 005, 007 e 008.
--
-- Como funciona: toda segunda às 06:00 UTC (02:00 em Vilhena) o pg_cron chama a edge function limpar-referencias,
-- que pergunta ao banco quais arquivos têm mais de 7 dias e não aparecem em nenhum orders.items[].customization.images,
-- e apaga pela API do Storage (apagar direto em storage.objects deixaria o arquivo para trás).
--
-- Configurar (SQL Editor), depois de publicar a função:
--   insert into settings (key, value) values
--     ('limpeza_referencias_url', 'https://SEU-PROJETO.supabase.co/functions/v1/limpar-referencias'),
--     ('cron_secret', 'o-mesmo-valor-do-secret-CRON_SECRET')
--   on conflict (key) do update set value = excluded.value;
-- Sem 'limpeza_referencias_url' o agendamento roda e não faz nada.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Arquivos órfãos do bucket "referencias" (só nomes, sem o prefixo do bucket). Só a service role executa.
create or replace function orphan_reference_photos(p_older_than interval default interval '7 days', p_limit int default 1000)
returns table (name text)
language sql stable security definer set search_path = public as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'referencias'
    and o.created_at < now() - p_older_than
    and not exists (
      select 1
      from orders ord
      cross join lateral jsonb_array_elements(ord.items) it
      cross join lateral jsonb_array_elements_text(
        case when jsonb_typeof(it->'customization'->'images') = 'array' then it->'customization'->'images' else '[]'::jsonb end
      ) img
      where img = 'referencias/' || o.name
    )
  order by o.created_at
  limit greatest(1, least(p_limit, 5000));
$$;

revoke all on function orphan_reference_photos(interval, int) from public, anon, authenticated;
grant execute on function orphan_reference_photos(interval, int) to service_role;

-- Agendamento (recriar com o mesmo nome substitui o anterior)
select cron.schedule(
  'limpar-referencias',
  '0 6 * * 1',
  $job$
  select net.http_post(
    url := (select value from public.settings where key = 'limpeza_referencias_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', coalesce((select value from public.settings where key = 'cron_secret'), '')
    ),
    body := '{}'::jsonb
  )
  where exists (select 1 from public.settings where key = 'limpeza_referencias_url' and value <> '');
  $job$
);
