-- =====================================================================
-- Módulo financeiro (/painel → Financeiro). Tudo só para admin (RLS).
-- Rodar depois de todas as anteriores (usa is_admin(), orders, settings).
--
-- Regras:
-- - amount é sempre positivo; o type define o sinal (receita/aporte entram, despesa/retirada saem, transferência move).
-- - Resultado = receitas − custo do produto − despesas operacionais − impostos. Investimento fica FORA do resultado.
-- - Despesa "paga do bolso" do sócio não sai de conta nenhuma (account_id nulo) e vira crédito dele no acerto.
-- - channel_sales é a porta de entrada das vendas de qualquer canal (site, conectores futuros). Venda "paga"
--   gera, de forma idempotente, a receita bruta e as despesas de taxa e frete em fin_transactions.
-- - Datas no fuso America/Porto_Velho.
-- O mesmo cálculo das views está em src/lib/finance/calc.ts (usado pela tela). Mudou um, mude o outro.
-- =====================================================================

create or replace function fin_today() returns date
language sql stable as $$ select (now() at time zone 'America/Porto_Velho')::date $$;

-- ---------------------------------------------------------------------
-- Sócios
-- ---------------------------------------------------------------------
create table if not exists partners (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  share numeric(5,2) not null check (share >= 0 and share <= 100),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into partners (name, share) values ('Alisson', 50), ('Nakamura', 50) on conflict (name) do nothing;

-- ---------------------------------------------------------------------
-- Contas (onde o dinheiro está)
-- ---------------------------------------------------------------------
create table if not exists fin_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('banco','carteira_mp','saldo_mercadolivre','saldo_shopee','saldo_tiktok','dinheiro','outro')),
  holder_partner_id uuid references partners (id) on delete set null,
  opening_balance numeric(12,2) not null default 0,
  opening_date date not null default fin_today(),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into fin_accounts (name, kind) select 'Caixa Alinaka', 'dinheiro' where not exists (select 1 from fin_accounts);

-- ---------------------------------------------------------------------
-- Categorias. system_key marca as usadas pela automação (vendas, taxas, frete): pode renomear, não apagar.
-- ---------------------------------------------------------------------
create table if not exists fin_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('receita','despesa_operacional','custo_produto','investimento','imposto')),
  parent_id uuid references fin_categories (id) on delete set null,
  color text,
  active boolean not null default true,
  system_key text unique,
  created_at timestamptz not null default now(),
  unique (kind, name)
);

insert into fin_categories (name, kind, color, system_key) values
  ('Vendas site',               'receita', '#1f9d55', 'vendas_site'),
  ('Vendas Mercado Livre',      'receita', '#2bb673', 'vendas_mercadolivre'),
  ('Vendas Shopee',             'receita', '#38c172', 'vendas_shopee'),
  ('Vendas TikTok Shop',        'receita', '#4dc0b5', 'vendas_tiktok'),
  ('Vendas diretas/pote',       'receita', '#0f766e', 'vendas_direto'),
  ('Pedidos B2B',               'receita', '#15803d', 'vendas_b2b'),
  ('Filamento',                                   'custo_produto', '#d97706', null),
  ('Insumos (argolas, tags NFC, tinta, cola)',    'custo_produto', '#f59e0b', null),
  ('Embalagem',                                   'custo_produto', '#ea580c', null),
  ('Frete de envio',                              'custo_produto', '#c2410c', 'frete_envio'),
  ('Taxas de marketplace e pagamento',            'despesa_operacional', '#7c3aed', 'taxas'),
  ('Marketing e tráfego pago',                    'despesa_operacional', '#2563eb', null),
  ('Ferramentas e software (Meshy, ScoutHub, domínio)', 'despesa_operacional', '#0891b2', null),
  ('Gráfica e panfletos',                         'despesa_operacional', '#db2777', null),
  ('Mão de obra (acabamento, embalagem)',         'despesa_operacional', '#9333ea', null),
  ('Contador',                                    'despesa_operacional', '#4f46e5', null),
  ('Energia',                                     'despesa_operacional', '#ca8a04', null),
  ('Outros',                                      'despesa_operacional', '#6b7280', null),
  ('Impressoras e equipamentos', 'investimento', '#334155', null),
  ('Móveis e estrutura',         'investimento', '#64748b', null),
  ('DAS MEI',          'imposto', '#dc2626', null),
  ('Carnê-leão',       'imposto', '#b91c1c', null),
  ('Outros impostos',  'imposto', '#991b1b', null)
on conflict (kind, name) do nothing;

-- ---------------------------------------------------------------------
-- Recorrências (aluguel de software, contador, DAS...) → previstos dos próximos meses
-- ---------------------------------------------------------------------
create table if not exists fin_recurrences (
  id uuid primary key default gen_random_uuid(),
  description text not null,
  type text not null default 'despesa' check (type in ('receita','despesa')),
  amount numeric(12,2) not null check (amount > 0),
  category_id uuid references fin_categories (id) on delete set null,
  account_id uuid references fin_accounts (id) on delete set null,
  day_of_month int not null check (day_of_month between 1 and 31),
  start_date date not null default fin_today(),
  end_date date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Lançamentos
-- ---------------------------------------------------------------------
create table if not exists fin_transactions (
  id uuid primary key default gen_random_uuid(),
  date date not null default fin_today(),
  type text not null check (type in ('receita','despesa','transferencia','aporte','retirada')),
  status text not null default 'realizado' check (status in ('previsto','realizado')),
  due_date date,
  amount numeric(12,2) not null check (amount > 0),
  account_id uuid references fin_accounts (id) on delete restrict,
  to_account_id uuid references fin_accounts (id) on delete restrict,
  category_id uuid references fin_categories (id) on delete set null,
  partner_id uuid references partners (id) on delete restrict,
  paid_by_partner_personal boolean not null default false,
  description text not null default '' check (char_length(description) <= 300),
  channel text check (channel in ('site','mercadolivre','shopee','tiktok','direto','b2b','outro')),
  order_ref text,
  source text not null default 'manual' check (source in ('manual','site','import_csv','mercadolivre','shopee','tiktok')),
  external_id text,
  recurrence_id uuid references fin_recurrences (id) on delete set null,
  attachment_path text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- importar/sincronizar sem duplicar (NULL não conflita: lançamentos manuais sem external_id ficam livres)
  constraint fin_tx_source_external unique (source, external_id),
  constraint fin_tx_recurrence_due unique (recurrence_id, due_date),
  constraint fin_tx_transfer check (type <> 'transferencia' or (account_id is not null and to_account_id is not null and account_id <> to_account_id)),
  constraint fin_tx_to_account check (type = 'transferencia' or to_account_id is null),
  constraint fin_tx_partner check (type not in ('aporte','retirada') or partner_id is not null),
  constraint fin_tx_personal check (not paid_by_partner_personal or (type = 'despesa' and partner_id is not null and account_id is null))
);
create index if not exists fin_tx_date_idx on fin_transactions (date desc);
create index if not exists fin_tx_status_due_idx on fin_transactions (status, due_date);

drop trigger if exists fin_tx_touch on fin_transactions;
create trigger fin_tx_touch before update on fin_transactions for each row execute function touch_updated_at();

-- ---------------------------------------------------------------------
-- Vendas normalizadas de qualquer canal (porta de entrada dos conectores)
-- ---------------------------------------------------------------------
create table if not exists channel_sales (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('site','mercadolivre','shopee','tiktok','direto','b2b','outro')),
  external_id text not null,
  sold_at timestamptz not null default now(),
  buyer_name text,
  items jsonb not null default '[]'::jsonb,       -- [{ name, quantity, unit_price }]
  gross_amount numeric(12,2) not null check (gross_amount >= 0),
  marketplace_fee numeric(12,2) not null default 0 check (marketplace_fee >= 0),
  shipping_cost numeric(12,2) not null default 0 check (shipping_cost >= 0),
  net_amount numeric(12,2) generated always as (gross_amount - marketplace_fee - shipping_cost) stored,
  status text not null default 'paga' check (status in ('pendente','paga','cancelada','reembolsada')),
  raw jsonb,
  transaction_id uuid references fin_transactions (id) on delete set null,
  fee_transaction_id uuid references fin_transactions (id) on delete set null,
  shipping_transaction_id uuid references fin_transactions (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel, external_id)
);
drop trigger if exists channel_sales_touch on channel_sales;
create trigger channel_sales_touch before update on channel_sales for each row execute function touch_updated_at();

-- Conta padrão de cada canal: a primeira conta ativa do tipo correspondente (ou nenhuma).
create or replace function fin_channel_account(p_channel text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from fin_accounts
  where active and kind = case p_channel
    when 'site' then 'carteira_mp'
    when 'mercadolivre' then 'saldo_mercadolivre'
    when 'shopee' then 'saldo_shopee'
    when 'tiktok' then 'saldo_tiktok'
    else null end
  order by created_at limit 1;
$$;

create or replace function fin_category_by_key(p_key text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from fin_categories where system_key = p_key;
$$;

-- Venda paga → receita bruta + taxa + frete (idempotente por source + external_id).
-- Venda que deixa de estar paga (cancelada/reembolsada) → os lançamentos automáticos são removidos.
-- Numa venda já sincronizada, só valor e data são atualizados: categoria e descrição editadas no painel ficam.
create or replace function fin_sync_channel_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_source text := case when new.channel in ('site','mercadolivre','shopee','tiktok') then new.channel else 'manual' end;
  v_date date := (new.sold_at at time zone 'America/Porto_Velho')::date;
  v_acc uuid;
  v_label text := case new.channel
    when 'site' then 'site' when 'mercadolivre' then 'Mercado Livre' when 'shopee' then 'Shopee'
    when 'tiktok' then 'TikTok Shop' when 'direto' then 'direta' when 'b2b' then 'B2B' else new.channel end;
  v_sale uuid; v_fee uuid; v_ship uuid;
begin
  if new.status = 'paga' then
    v_acc := fin_channel_account(new.channel);

    if new.gross_amount > 0 then
      insert into fin_transactions (date, type, status, amount, account_id, category_id, description, channel, order_ref, source, external_id)
      values (v_date, 'receita', 'realizado', new.gross_amount, v_acc, fin_category_by_key('vendas_' || new.channel),
              left('Venda ' || v_label || ' ' || new.external_id || coalesce(' — ' || new.buyer_name, ''), 300),
              new.channel, case when new.channel = 'site' then new.external_id end, v_source, 'venda:' || new.id)
      on conflict (source, external_id) do update set amount = excluded.amount, date = excluded.date
      returning id into v_sale;
    else
      delete from fin_transactions where source = v_source and external_id = 'venda:' || new.id;
    end if;

    if new.marketplace_fee > 0 then
      insert into fin_transactions (date, type, status, amount, account_id, category_id, description, channel, order_ref, source, external_id)
      values (v_date, 'despesa', 'realizado', new.marketplace_fee, v_acc, fin_category_by_key('taxas'),
              left('Taxa ' || v_label || ' ' || new.external_id, 300),
              new.channel, case when new.channel = 'site' then new.external_id end, v_source, 'taxa:' || new.id)
      on conflict (source, external_id) do update set amount = excluded.amount, date = excluded.date
      returning id into v_fee;
    else
      delete from fin_transactions where source = v_source and external_id = 'taxa:' || new.id;
    end if;

    if new.shipping_cost > 0 then
      insert into fin_transactions (date, type, status, amount, account_id, category_id, description, channel, order_ref, source, external_id)
      values (v_date, 'despesa', 'realizado', new.shipping_cost, v_acc, fin_category_by_key('frete_envio'),
              left('Frete ' || v_label || ' ' || new.external_id, 300),
              new.channel, case when new.channel = 'site' then new.external_id end, v_source, 'frete:' || new.id)
      on conflict (source, external_id) do update set amount = excluded.amount, date = excluded.date
      returning id into v_ship;
    else
      delete from fin_transactions where source = v_source and external_id = 'frete:' || new.id;
    end if;
  else
    delete from fin_transactions
    where source = v_source and external_id in ('venda:' || new.id, 'taxa:' || new.id, 'frete:' || new.id);
  end if;

  -- grava os vínculos (não dispara este trigger de novo: ele só olha as colunas da venda)
  update channel_sales set transaction_id = v_sale, fee_transaction_id = v_fee, shipping_transaction_id = v_ship
  where id = new.id;
  return null;
end $$;

drop trigger if exists channel_sales_sync on channel_sales;
create trigger channel_sales_sync
  after insert or update of status, gross_amount, marketplace_fee, shipping_cost, sold_at on channel_sales
  for each row execute function fin_sync_channel_sale();

-- ---------------------------------------------------------------------
-- Integração com a loja: pedido do site pago → venda em channel_sales
-- payment_fee é a taxa real do Mercado Pago (fee_details), gravada pela mp-webhook. Sem ela, entra 0.
-- ---------------------------------------------------------------------
alter table orders add column if not exists payment_fee numeric(10,2);

create or replace function fin_order_to_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_paid text[] := array['pago','em_producao','pronto','enviado','entregue'];
begin
  if new.status = any(v_paid) and (tg_op = 'INSERT' or not (old.status = any(v_paid))) then
    insert into channel_sales (channel, external_id, sold_at, buyer_name, items, gross_amount, marketplace_fee, shipping_cost, status, raw)
    values (
      'site', new.code, coalesce(new.paid_at, now()), new.customer->>'name',
      coalesce((select jsonb_agg(jsonb_build_object('name', i->>'name', 'quantity', (i->>'quantity')::int, 'unit_price', (i->>'unit_price')::numeric))
                from jsonb_array_elements(new.items) i), '[]'::jsonb),
      new.total, coalesce(new.payment_fee, 0), 0, 'paga',
      jsonb_build_object('order_id', new.id, 'payment_id', new.payment_id, 'payment_provider', new.payment_provider)
    )
    on conflict (channel, external_id) do update set
      status = 'paga', gross_amount = excluded.gross_amount, marketplace_fee = excluded.marketplace_fee, sold_at = excluded.sold_at;
  elsif tg_op = 'UPDATE' and new.status = any(v_paid) and new.payment_fee is distinct from old.payment_fee then
    update channel_sales set marketplace_fee = coalesce(new.payment_fee, 0) where channel = 'site' and external_id = new.code;
  elsif tg_op = 'UPDATE' and new.status = 'cancelado' and old.status = any(v_paid) then
    update channel_sales set status = 'cancelada' where channel = 'site' and external_id = new.code;
  end if;
  return null;
exception when others then
  -- O financeiro nunca pode travar o pedido: registra o problema e segue.
  raise warning 'fin_order_to_sale (%): %', new.code, sqlerrm;
  return null;
end $$;

drop trigger if exists orders_to_channel_sale on orders;
create trigger orders_to_channel_sale
  after insert or update of status, payment_fee on orders
  for each row execute function fin_order_to_sale();

-- ---------------------------------------------------------------------
-- Gerar previstos das recorrências (botão "gerar previstos" no painel). Idempotente por (recurrence_id, due_date).
-- ---------------------------------------------------------------------
create or replace function fin_generate_recurrences(p_months int default 3) returns int
language plpgsql security invoker set search_path = public as $$
declare
  r fin_recurrences;
  m int;
  v_today date := fin_today();
  v_until date := (fin_today() + make_interval(months => greatest(1, least(p_months, 12))))::date;
  v_month date;
  v_due date;
  v_n int;
  v_count int := 0;
begin
  for r in select * from fin_recurrences where active loop
    for m in 0 .. greatest(1, least(p_months, 12)) loop
      v_month := (date_trunc('month', v_today) + make_interval(months => m))::date;
      v_due := v_month + (least(r.day_of_month, extract(day from (v_month + interval '1 month' - interval '1 day'))::int) - 1);
      continue when v_due < greatest(v_today, r.start_date) or v_due > v_until or (r.end_date is not null and v_due > r.end_date);
      insert into fin_transactions (date, due_date, type, status, amount, account_id, category_id, description, recurrence_id, source)
      values (v_due, v_due, r.type, 'previsto', r.amount, r.account_id, r.category_id, r.description, r.id, 'manual')
      on conflict (recurrence_id, due_date) do nothing;
      get diagnostics v_n = row_count;
      v_count := v_count + v_n;
    end loop;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------------
-- Views para o painel / relatórios (security_invoker: o RLS de admin vale)
-- ---------------------------------------------------------------------

-- Saldo de cada conta hoje: abertura + realizados a partir da data de abertura.
create or replace view fin_account_balances with (security_invoker = true) as
select a.id, a.name, a.kind, a.holder_partner_id, a.active, a.opening_balance, a.opening_date,
  a.opening_balance + coalesce((
    select sum(case
      when t.type in ('receita','aporte') and t.account_id = a.id then t.amount
      when t.type in ('despesa','retirada') and t.account_id = a.id then -t.amount
      when t.type = 'transferencia' and t.account_id = a.id then -t.amount
      when t.type = 'transferencia' and t.to_account_id = a.id then t.amount
      else 0 end)
    from fin_transactions t
    where t.status = 'realizado' and t.date >= a.opening_date and t.date <= fin_today()
      and (t.account_id = a.id or t.to_account_id = a.id)
  ), 0) as balance
from fin_accounts a;

-- Resultado por mês (realizados). Investimento aparece, mas fica fora do resultado.
create or replace view fin_monthly_result with (security_invoker = true) as
select
  date_trunc('month', t.date)::date as month,
  coalesce(sum(t.amount) filter (where t.type = 'receita'), 0) as receitas,
  coalesce(sum(t.amount) filter (where t.type = 'despesa' and c.kind = 'custo_produto'), 0) as custo_produto,
  coalesce(sum(t.amount) filter (where t.type = 'despesa' and coalesce(c.kind, '') not in ('custo_produto','imposto','investimento')), 0) as despesas_operacionais,
  coalesce(sum(t.amount) filter (where t.type = 'despesa' and c.kind = 'imposto'), 0) as impostos,
  coalesce(sum(t.amount) filter (where t.type = 'despesa' and c.kind = 'investimento'), 0) as investimentos,
  coalesce(sum(t.amount) filter (where t.type = 'receita'), 0)
    - coalesce(sum(t.amount) filter (where t.type = 'despesa' and coalesce(c.kind, '') <> 'investimento'), 0) as resultado
from fin_transactions t
left join fin_categories c on c.id = t.category_id
where t.status = 'realizado'
group by 1;

-- Fluxo de caixa por mês: o que entrou e saiu das contas da empresa (despesa paga do bolso não sai do caixa).
create or replace view fin_cashflow_monthly with (security_invoker = true) as
select
  date_trunc('month', t.date)::date as month,
  coalesce(sum(t.amount) filter (where t.type in ('receita','aporte') and t.account_id is not null), 0) as entradas,
  coalesce(sum(t.amount) filter (where t.type in ('despesa','retirada') and t.account_id is not null), 0) as saidas,
  coalesce(sum(t.amount) filter (where t.type in ('receita','aporte') and t.account_id is not null), 0)
    - coalesce(sum(t.amount) filter (where t.type in ('despesa','retirada') and t.account_id is not null), 0) as saldo
from fin_transactions t
where t.status = 'realizado'
group by 1;

-- A pagar e a receber até 30 dias (inclui os atrasados).
create or replace view fin_due_next_30 with (security_invoker = true) as
select t.*, coalesce(t.due_date, t.date) as vencimento, coalesce(t.due_date, t.date) < fin_today() as atrasado
from fin_transactions t
where t.status = 'previsto' and coalesce(t.due_date, t.date) <= fin_today() + 30;

-- Acerto de sócios: contribuição = aportes + pago do bolso − retiradas; cada um deveria ter colocado total × percentual.
-- saldo > 0: colocou mais do que a parte dele (os outros devem a ele); saldo < 0: deve.
create or replace view fin_partner_settlement with (security_invoker = true) as
with c as (
  select p.id as partner_id, p.name, p.share,
    coalesce(sum(t.amount) filter (where t.type = 'aporte'), 0) as aportes,
    coalesce(sum(t.amount) filter (where t.type = 'retirada'), 0) as retiradas,
    coalesce(sum(t.amount) filter (where t.type = 'despesa' and t.paid_by_partner_personal), 0) as pago_do_bolso
  from partners p
  left join fin_transactions t on t.partner_id = p.id and t.status = 'realizado'
  where p.active
  group by p.id, p.name, p.share
), tot as (
  select sum(aportes + pago_do_bolso - retiradas) as total, sum(share) as shares from c
)
select c.partner_id, c.name, c.share, c.aportes, c.retiradas, c.pago_do_bolso,
  c.aportes + c.pago_do_bolso - c.retiradas as contribuicao,
  round(coalesce(tot.total * c.share / nullif(tot.shares, 0), 0), 2) as deveria,
  c.aportes + c.pago_do_bolso - c.retiradas - round(coalesce(tot.total * c.share / nullif(tot.shares, 0), 0), 2) as saldo
from c, tot;

-- ---------------------------------------------------------------------
-- Bucket PRIVADO de comprovantes (nota, recibo): só admin lê e escreve
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprovantes', 'comprovantes', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists comprovantes_admin_all on storage.objects;
create policy comprovantes_admin_all on storage.objects
  for all to authenticated
  using (bucket_id = 'comprovantes' and public.is_admin())
  with check (bucket_id = 'comprovantes' and public.is_admin());

-- ---------------------------------------------------------------------
-- RLS: só admin, em tudo
-- ---------------------------------------------------------------------
alter table partners enable row level security;
alter table fin_accounts enable row level security;
alter table fin_categories enable row level security;
alter table fin_recurrences enable row level security;
alter table fin_transactions enable row level security;
alter table channel_sales enable row level security;

do $$
declare t text;
begin
  foreach t in array array['partners','fin_accounts','fin_categories','fin_recurrences','fin_transactions','channel_sales'] loop
    execute format('drop policy if exists %I on %I', t || '_admin_all', t);
    execute format('create policy %I on %I for all using (public.is_admin()) with check (public.is_admin())', t || '_admin_all', t);
  end loop;
end $$;

-- Grants da API (projetos novos não liberam sozinhos; ver 010). O RLS acima filtra as linhas.
grant select, insert, update, delete on partners, fin_accounts, fin_categories, fin_recurrences, fin_transactions, channel_sales to authenticated;
grant select on fin_account_balances, fin_monthly_result, fin_cashflow_monthly, fin_due_next_30, fin_partner_settlement to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
revoke all on partners, fin_accounts, fin_categories, fin_recurrences, fin_transactions, channel_sales from anon;
revoke all on fin_account_balances, fin_monthly_result, fin_cashflow_monthly, fin_due_next_30, fin_partner_settlement from anon;
revoke all on function fin_generate_recurrences(int) from public, anon;
grant execute on function fin_generate_recurrences(int) to authenticated, service_role;
revoke all on function fin_channel_account(text), fin_category_by_key(text) from public, anon, authenticated;
