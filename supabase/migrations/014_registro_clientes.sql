-- Registro de peça (/registro, QR do cartão que vai nas embalagens de Shopee/ML/TikTok) e origem do cliente. Rodar depois da 013.
--
-- 1. customers_optin: quem aceitou receber cuidados/novidades/ofertas pelo WhatsApp (LGPD: guarda o texto exato aceito,
--    a data, IP e navegador como prova; cancelado_em = pediu para sair). Um registro por WhatsApp (registrar de novo = novo aceite).
-- 2. register_optin(): única porta de entrada (anon), security definer, com limite simples por IP (5/hora) e geral (300/hora).
--    Não diz se o número já existia. Leitura, cancelamento e exclusão só admin.
-- 3. channel_sales.customer_origin: de onde veio o cliente (pedidos e vendas manuais), editável no painel; view admin_orders com a coluna.
-- A garantia legal (90 dias, CDC) não depende do registro: o registro é só o aceite de contato.

-- ---------------------------------------------------------------------
-- 1. Opt-in
-- ---------------------------------------------------------------------
create table if not exists customers_optin (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(trim(nome)) between 1 and 120),
  whatsapp text not null unique check (whatsapp ~ '^[0-9]{10,11}$'),   -- DDD + número, sem o 55
  origem text not null check (origem in ('shopee','mercadolivre','tiktok','outro')),
  produto text check (char_length(produto) <= 160),
  consentimento_em timestamptz not null default now(),
  consentimento_texto text not null check (char_length(consentimento_texto) <= 300),
  ip text check (char_length(ip) <= 64),
  user_agent text check (char_length(user_agent) <= 300),
  cancelado_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customers_optin_origem_idx on customers_optin (origem);
drop trigger if exists customers_optin_touch on customers_optin;
create trigger customers_optin_touch before update on customers_optin for each row execute function touch_updated_at();

-- Tentativas por IP (limite). Só a função mexe aqui.
create table if not exists optin_attempts (
  ip text not null,
  at timestamptz not null default now()
);
create index if not exists optin_attempts_ip_idx on optin_attempts (ip, at);
create index if not exists optin_attempts_at_idx on optin_attempts (at);

-- ---------------------------------------------------------------------
-- 2. Entrada pública
-- ---------------------------------------------------------------------
create or replace function register_optin(p_nome text, p_whatsapp text, p_origem text, p_produto text, p_consent boolean, p_consent_text text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
  v_ip text := left(coalesce(nullif(trim(split_part(coalesce(v_headers->>'x-forwarded-for', v_headers->>'x-real-ip', ''), ',', 1)), ''), 'desconhecido'), 64);
  v_ua text := left(coalesce(v_headers->>'user-agent', ''), 300);
  v_phone text := regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g');
  v_nome text := left(trim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g')), 120);
begin
  if p_consent is distinct from true then
    raise exception using errcode = 'P0001', message = 'Para registrar, marque o aceite de contato pelo WhatsApp.';
  end if;
  if char_length(v_phone) in (12, 13) and v_phone like '55%' then v_phone := substr(v_phone, 3); end if;
  if v_phone !~ '^[0-9]{10,11}$' then
    raise exception using errcode = 'P0001', message = 'WhatsApp inválido: use DDD + número.';
  end if;
  if v_nome = '' then raise exception using errcode = 'P0001', message = 'Informe seu nome.'; end if;
  if p_origem not in ('shopee','mercadolivre','tiktok','outro') then
    raise exception using errcode = 'P0001', message = 'Escolha onde comprou.';
  end if;
  if coalesce(trim(p_consent_text), '') = '' then raise exception using errcode = 'P0001', message = 'Texto do aceite ausente.'; end if;

  -- limite: 5 por IP por hora e 300 no total por hora
  delete from optin_attempts where at < now() - interval '1 day';
  if (select count(*) from optin_attempts where ip = v_ip and at > now() - interval '1 hour') >= 5
     or (select count(*) from optin_attempts where at > now() - interval '1 hour') >= 300 then
    raise exception using errcode = 'P0001', message = 'Muitas tentativas agora. Tente de novo mais tarde ou fale com a gente no WhatsApp.';
  end if;
  insert into optin_attempts (ip) values (v_ip);

  insert into customers_optin (nome, whatsapp, origem, produto, consentimento_em, consentimento_texto, ip, user_agent, cancelado_em)
  values (v_nome, v_phone, p_origem, nullif(left(trim(coalesce(p_produto, '')), 160), ''), now(), left(trim(p_consent_text), 300), v_ip, nullif(v_ua, ''), null)
  on conflict (whatsapp) do update set
    nome = excluded.nome, origem = excluded.origem, produto = coalesce(excluded.produto, customers_optin.produto),
    consentimento_em = excluded.consentimento_em, consentimento_texto = excluded.consentimento_texto,
    ip = excluded.ip, user_agent = excluded.user_agent, cancelado_em = null;
  return true;
end $$;
revoke all on function register_optin(text, text, text, text, boolean, text) from public;
grant execute on function register_optin(text, text, text, text, boolean, text) to anon, authenticated, service_role;

alter table customers_optin enable row level security;
drop policy if exists customers_optin_admin_select on customers_optin;
create policy customers_optin_admin_select on customers_optin for select to authenticated using (is_admin());
drop policy if exists customers_optin_admin_update on customers_optin;
create policy customers_optin_admin_update on customers_optin for update to authenticated using (is_admin()) with check (is_admin());
drop policy if exists customers_optin_admin_delete on customers_optin;
create policy customers_optin_admin_delete on customers_optin for delete to authenticated using (is_admin());
revoke all on table customers_optin from anon;
revoke insert on table customers_optin from authenticated;          -- entra só pela função
grant select, update, delete on table customers_optin to authenticated;
grant all on table customers_optin to service_role;

alter table optin_attempts enable row level security;               -- sem políticas: só a função
revoke all on table optin_attempts from anon, authenticated;
grant all on table optin_attempts to service_role;

-- ---------------------------------------------------------------------
-- 3. Origem do cliente nos pedidos/vendas
-- ---------------------------------------------------------------------
alter table channel_sales add column if not exists customer_origin text;
do $$ begin
  alter table channel_sales add constraint channel_sales_customer_origin check (customer_origin is null or customer_origin in
    ('instagram','grupo_whatsapp','indicacao','qr_cartao','shopee','mercadolivre','tiktok','site','outro'));
exception when duplicate_object then null; end $$;

create or replace view admin_orders with (security_invoker = true) as
select
  s.id, 'venda'::text as kind, s.id as sale_id, o.id as order_id, s.channel, s.external_id, s.sold_at,
  coalesce(s.buyer_name, o.customer->>'name') as buyer_name,
  coalesce(o.customer->>'phone', s.raw->>'buyer_phone') as buyer_phone,
  o.customer, o.delivery,
  case when o.id is not null then o.items else s.items end as items,
  s.customization, s.gross_amount, s.marketplace_fee, s.shipping_cost, s.net_amount,
  s.status as payment_status, s.fulfillment_status, s.ship_deadline, s.tracking_code,
  coalesce(s.notes, o.notes) as notes, o.status as order_status, o.cancel_reason, s.updated_at,
  s.production_cost, s.production_detail, s.stock_issue, s.stock_deducted_at,
  s.customer_origin
from channel_sales s
left join orders o on s.channel = 'site' and o.code = s.external_id
union all
select
  o.id, 'pedido'::text, null::uuid, o.id, 'site'::text, o.code, o.created_at,
  o.customer->>'name', o.customer->>'phone', o.customer, o.delivery, o.items, null::text,
  o.total, 0::numeric, 0::numeric, o.total,
  case o.status when 'cancelado' then 'cancelada' when 'aguardando_pagamento' then 'pendente' else 'paga' end,
  order_status_to_fulfillment(o.status), null::timestamptz, null::text, o.notes, o.status, o.cancel_reason, o.updated_at,
  null::numeric, null::jsonb, null::text, null::timestamptz,
  null::text
from orders o
where not exists (select 1 from channel_sales s where s.channel = 'site' and s.external_id = o.code);
grant select on admin_orders to authenticated;
revoke all on admin_orders from anon;
