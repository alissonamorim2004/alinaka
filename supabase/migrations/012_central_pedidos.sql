-- 012 — Central de pedidos (todos os canais) + conector do Mercado Livre
--
-- 1. channel_sales ganha o status de PRODUÇÃO (fulfillment_status), rastreio, prazo de envio, observações e personalização.
--    channel_sales.status continua sendo o status do PAGAMENTO (pendente/paga/cancelada/reembolsada).
-- 2. Pedido do site: orders.status <-> channel_sales.fulfillment_status sincronizados nos dois sentidos.
--    Sem loop: cada lado só atualiza o outro quando o valor muda de fato ("is distinct from").
--      orders.status        -> fulfillment          fulfillment -> orders.status
--      aguardando_pagamento -> (não há venda ainda)  novo        -> pago (se o pedido não está aguardando pagamento)
--      pago                 -> novo                  em_producao/pronto/enviado/entregue/cancelado -> mesmo nome
--      em_producao, pronto, enviado, entregue, cancelado -> mesmo nome
-- 3. View admin_orders: tudo numa lista só (vendas de qualquer canal + pedidos do site ainda sem venda).
-- 4. Aviso n8n "venda_nova" para venda de marketplace/manual (o site já tem pedido_novo e pedido_pago).
-- 5. ml_tokens (só service_role) + ml_connection (o painel vê só apelido e validade) + cron do refresh do token.
--
-- Rodar depois da 011. Pode rodar de novo sem estragar nada.

-- ---------------------------------------------------------------------
-- 1. Colunas novas em channel_sales
-- ---------------------------------------------------------------------
alter table channel_sales add column if not exists fulfillment_status text not null default 'novo';
alter table channel_sales add column if not exists tracking_code text;
alter table channel_sales add column if not exists ship_deadline timestamptz;
alter table channel_sales add column if not exists notes text;
alter table channel_sales add column if not exists customization text;

alter table channel_sales drop constraint if exists channel_sales_fulfillment_check;
alter table channel_sales add constraint channel_sales_fulfillment_check
  check (fulfillment_status in ('novo','em_producao','pronto','enviado','entregue','cancelado'));
alter table channel_sales drop constraint if exists channel_sales_text_limits;
alter table channel_sales add constraint channel_sales_text_limits
  check (coalesce(length(tracking_code), 0) <= 80 and coalesce(length(notes), 0) <= 1000 and coalesce(length(customization), 0) <= 1000);

create index if not exists channel_sales_fulfillment_idx on channel_sales (fulfillment_status);
create index if not exists channel_sales_sold_at_idx on channel_sales (sold_at desc);

-- Pagamento cancelado/reembolsado (qualquer canal) tira a venda da fila de produção.
create or replace function channel_sale_cancel_fulfillment() returns trigger
language plpgsql as $$
begin
  if new.status in ('cancelada','reembolsada') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    new.fulfillment_status := 'cancelado';
  end if;
  return new;
end $$;

drop trigger if exists channel_sales_cancel_fulfillment on channel_sales;
create trigger channel_sales_cancel_fulfillment
  before insert or update of status on channel_sales
  for each row execute function channel_sale_cancel_fulfillment();

-- Vendas que já existiam: canceladas/reembolsadas saem da fila; as do site seguem o status do pedido (logo abaixo).
update channel_sales set fulfillment_status = 'cancelado'
where status in ('cancelada','reembolsada') and fulfillment_status = 'novo';

-- ---------------------------------------------------------------------
-- 2. Sincronização orders.status <-> channel_sales.fulfillment_status (só canal "site")
-- ---------------------------------------------------------------------
create or replace function order_status_to_fulfillment(p_status text) returns text
language sql immutable as $$
  select case p_status
    when 'em_producao' then 'em_producao'
    when 'pronto' then 'pronto'
    when 'enviado' then 'enviado'
    when 'entregue' then 'entregue'
    when 'cancelado' then 'cancelado'
    else 'novo' end;
$$;

create or replace function fulfillment_to_order_status(p_fulfillment text) returns text
language sql immutable as $$
  select case p_fulfillment when 'novo' then 'pago' else p_fulfillment end;
$$;

-- orders -> channel_sales. O nome começa com "orders_zz" para rodar DEPOIS de orders_to_channel_sale (011),
-- que é quem cria a venda quando o pedido fica pago (triggers do mesmo evento rodam em ordem alfabética).
create or replace function sync_order_to_fulfillment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v text := order_status_to_fulfillment(new.status);
begin
  update channel_sales set fulfillment_status = v
  where channel = 'site' and external_id = new.code and fulfillment_status is distinct from v;
  return null;
exception when others then
  raise warning 'sync_order_to_fulfillment (%): %', new.code, sqlerrm; -- nunca trava o pedido
  return null;
end $$;

drop trigger if exists orders_zz_sync_fulfillment on orders;
create trigger orders_zz_sync_fulfillment
  after insert or update of status on orders
  for each row execute function sync_order_to_fulfillment();

-- channel_sales -> orders (arrastar o card do site no painel muda o status do pedido, que o cliente vê em /acompanhar).
create or replace function sync_fulfillment_to_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v text := fulfillment_to_order_status(new.fulfillment_status);
begin
  if new.channel <> 'site' then
    return null;
  end if;
  update orders set status = v
  where code = new.external_id
    and status is distinct from v
    and not (v = 'pago' and status = 'aguardando_pagamento'); -- "novo" não inventa pagamento
  return null;
end $$;

drop trigger if exists channel_sales_sync_order on channel_sales;
create trigger channel_sales_sync_order
  after update of fulfillment_status on channel_sales
  for each row execute function sync_fulfillment_to_order();

-- Acerta as vendas do site que já existiam.
update channel_sales s set fulfillment_status = order_status_to_fulfillment(o.status)
from orders o
where s.channel = 'site' and o.code = s.external_id and s.fulfillment_status is distinct from order_status_to_fulfillment(o.status);

-- ---------------------------------------------------------------------
-- 3. View unificada para o painel (security_invoker: vale o RLS de admin de channel_sales e orders)
-- ---------------------------------------------------------------------
drop view if exists admin_orders;
create view admin_orders with (security_invoker = true) as
select
  s.id,
  'venda'::text as kind,                       -- venda registrada (qualquer canal)
  s.id as sale_id,
  o.id as order_id,
  s.channel,
  s.external_id,
  s.sold_at,
  coalesce(s.buyer_name, o.customer->>'name') as buyer_name,
  coalesce(o.customer->>'phone', s.raw->>'buyer_phone') as buyer_phone,
  o.customer,
  o.delivery,
  case when o.id is not null then o.items else s.items end as items,
  s.customization,
  s.gross_amount,
  s.marketplace_fee,
  s.shipping_cost,
  s.net_amount,
  s.status as payment_status,
  s.fulfillment_status,
  s.ship_deadline,
  s.tracking_code,
  coalesce(s.notes, o.notes) as notes,
  o.status as order_status,
  o.cancel_reason,
  s.updated_at
from channel_sales s
left join orders o on s.channel = 'site' and o.code = s.external_id
union all
select
  o.id,
  'pedido'::text as kind,                      -- pedido do site ainda sem venda (aguardando pagamento ou cancelado antes)
  null::uuid,
  o.id,
  'site'::text,
  o.code,
  o.created_at,
  o.customer->>'name',
  o.customer->>'phone',
  o.customer,
  o.delivery,
  o.items,
  null::text,
  o.total,
  0::numeric,
  0::numeric,
  o.total,
  case o.status when 'cancelado' then 'cancelada' when 'aguardando_pagamento' then 'pendente' else 'paga' end,
  order_status_to_fulfillment(o.status),
  null::timestamptz,
  null::text,
  o.notes,
  o.status,
  o.cancel_reason,
  o.updated_at
from orders o
where not exists (select 1 from channel_sales s where s.channel = 'site' and s.external_id = o.code);

-- ---------------------------------------------------------------------
-- 4. Aviso n8n de venda nova (marketplace, manual). Mesma URL/segredo da 007 (settings). Nunca trava o insert.
-- ---------------------------------------------------------------------
create or replace function notify_n8n_new_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_secret text;
begin
  if new.channel = 'site' then
    return new; -- o site já avisa com pedido_novo (007) e pedido_pago (mp-webhook)
  end if;
  begin
    select value into v_url from settings where key = 'n8n_webhook_url';
    if coalesce(trim(v_url), '') = '' then
      return new;
    end if;
    select value into v_secret from settings where key = 'n8n_webhook_secret';
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('type', 'venda_nova', 'sale', to_jsonb(new) - 'raw'),
      headers := jsonb_strip_nulls(jsonb_build_object(
        'Content-Type', 'application/json',
        'x-alinaka-secret', nullif(trim(coalesce(v_secret, '')), '')
      ))
    );
  exception when others then
    raise warning 'notify_n8n_new_sale: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists channel_sales_notify_n8n on channel_sales;
create trigger channel_sales_notify_n8n
  after insert on channel_sales
  for each row execute function notify_n8n_new_sale();

-- ---------------------------------------------------------------------
-- 5. Mercado Livre: tokens (só service_role), conexão visível ao admin, refresh a cada 5 h
-- ---------------------------------------------------------------------
create table if not exists ml_tokens (
  user_id bigint primary key,           -- id do vendedor no ML
  nickname text,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  scope text,
  updated_at timestamptz not null default now()
);
alter table ml_tokens enable row level security; -- sem políticas: anon/authenticated não leem nada
revoke all on ml_tokens from anon, authenticated;
grant select, insert, update, delete on ml_tokens to service_role;

-- O painel só precisa saber SE está conectado. View sem security_invoker (roda como dono), filtrada por is_admin()
-- e sem as colunas de token.
drop view if exists ml_connection;
create view ml_connection as
select user_id, nickname, expires_at, updated_at from ml_tokens where public.is_admin();

-- Agendamento: a cada 5 h (o access token do ML vale 6 h). URL em settings.ml_refresh_url (ver README).
select cron.schedule(
  'ml-refresh-token',
  '0 */5 * * *',
  $job$
  select net.http_post(
    url := (select value from public.settings where key = 'ml_refresh_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', coalesce((select value from public.settings where key = 'cron_secret'), '')
    ),
    body := '{}'::jsonb
  )
  where exists (select 1 from public.settings where key = 'ml_refresh_url' and value <> '');
  $job$
);

-- ---------------------------------------------------------------------
-- Grants (ver 010): views novas para o admin; nada para anon
-- ---------------------------------------------------------------------
grant select on admin_orders, ml_connection to authenticated;
revoke all on admin_orders, ml_connection from anon;
revoke all on function sync_order_to_fulfillment(), sync_fulfillment_to_order(), notify_n8n_new_sale() from public, anon, authenticated;
