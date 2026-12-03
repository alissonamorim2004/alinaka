-- Aviso de pedido novo para o n8n (que manda o WhatsApp pela Evolution API).
-- Rodar depois de 001_init.sql.
--
-- O site nunca manda WhatsApp direto: o banco dispara um POST assíncrono (pg_net) para o n8n.
-- Configurar (no SQL Editor):
--   insert into settings (key, value) values ('n8n_webhook_url', 'https://SEU-N8N/webhook/alinaka')
--     on conflict (key) do update set value = excluded.value;
--   -- opcional: segredo que vai no header x-alinaka-secret, para o n8n recusar chamadas de fora
--   insert into settings (key, value) values ('n8n_webhook_secret', 'um-segredo-longo')
--     on conflict (key) do update set value = excluded.value;
-- Sem 'n8n_webhook_url', o trigger não faz nada. Ele nunca bloqueia a criação do pedido.

create extension if not exists pg_net;

-- Configurações internas. RLS ligado e sem políticas: só a service role (e funções security definer) leem.
create table if not exists settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table settings enable row level security;
revoke all on table settings from anon, authenticated;

create or replace function notify_n8n_new_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_secret text;
begin
  begin
    select value into v_url from settings where key = 'n8n_webhook_url';
    if coalesce(trim(v_url), '') = '' then
      return new;
    end if;
    select value into v_secret from settings where key = 'n8n_webhook_secret';

    -- net.http_post só enfileira o pedido; o envio acontece depois, fora da transação.
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('type', 'pedido_novo', 'order', to_jsonb(new)),
      headers := jsonb_strip_nulls(jsonb_build_object(
        'Content-Type', 'application/json',
        'x-alinaka-secret', nullif(trim(coalesce(v_secret, '')), '')
      ))
    );
  exception when others then
    -- Aviso falhou? Paciência: o pedido é mais importante que a notificação.
    raise warning 'notify_n8n_new_order: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists orders_notify_n8n on orders;
create trigger orders_notify_n8n
  after insert on orders
  for each row execute function notify_n8n_new_order();
