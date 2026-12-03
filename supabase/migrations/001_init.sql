-- =====================================================================
-- Alinaka — schema inicial
-- Rodar no SQL Editor do Supabase (ou `supabase db push`).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Admins: quem pode ver/editar pedidos no /painel
-- Depois de criar seu usuário em Authentication > Users, rode:
--   insert into admins (user_id) values ('<uuid do usuário>');
-- ---------------------------------------------------------------------
create table if not exists admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- Produtos
-- ---------------------------------------------------------------------
create table if not exists products (
  id text primary key,
  slug text not null unique,
  name text not null,
  category text not null check (category in ('caminhoes','religiosos','chaveiros','pascoa','pets','decoracao')),
  price numeric(10,2) not null check (price >= 0),
  tiers jsonb,                         -- [{ "min": 50, "price": 9 }, ...]
  max_installments int not null default 1,
  short_description text not null default '',
  description text not null default '',
  production_days int not null default 3,
  size text,
  image text,
  gallery jsonb,                       -- ["https://.../foto2.jpg", ...]
  model text,                          -- modelo 3D (.glb) do visualizador
  customization jsonb not null default '{}'::jsonb,
  featured boolean not null default false,
  active boolean not null default true,
  sort int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Para bancos criados antes da coluna existir
alter table products add column if not exists gallery jsonb;
alter table products add column if not exists model text;

-- ---------------------------------------------------------------------
-- Pedidos (itens guardados como snapshot em jsonb)
-- ---------------------------------------------------------------------
create sequence if not exists order_seq start 1001;

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'aguardando_pagamento'
    check (status in ('aguardando_pagamento','pago','em_producao','pronto','enviado','entregue','cancelado')),
  customer jsonb not null,             -- { name, phone, email, address, city }
  delivery text not null check (delivery in ('retirada','entrega_vilhena','envio')),
  delivery_fee numeric(10,2) not null default 0,
  items jsonb not null,                -- [{ product_id, name, quantity, unit_price, customization }]
  subtotal numeric(10,2) not null,
  total numeric(10,2) not null,
  notes text,
  payment_provider text,               -- 'mercadopago', 'manual'...
  payment_id text,
  paid_at timestamptz
);

create index if not exists orders_status_idx on orders (status, created_at desc);

-- ---------------------------------------------------------------------
-- Pedidos de orçamento B2B
-- ---------------------------------------------------------------------
create table if not exists quote_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  company text not null,
  contact_name text not null,
  phone text not null,
  email text,
  occasion text not null,
  quantity int not null check (quantity > 0),
  deadline date,
  message text,
  status text not null default 'novo' check (status in ('novo','em_contato','fechado','perdido'))
);

-- ---------------------------------------------------------------------
-- updated_at automático
-- ---------------------------------------------------------------------
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists products_touch on products;
create trigger products_touch before update on products for each row execute function touch_updated_at();
drop trigger if exists orders_touch on orders;
create trigger orders_touch before update on orders for each row execute function touch_updated_at();

-- ---------------------------------------------------------------------
-- create_order (cálculo do preço no servidor) fica em 005_referencias.sql e a versão atual em
-- 008_limites_pedido.sql (limites de tamanho, chaves conhecidas, fotos). Rode todas as migrations em ordem.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table admins enable row level security;
alter table products enable row level security;
alter table orders enable row level security;
alter table quote_requests enable row level security;

-- produtos: todo mundo lê os ativos; admin faz tudo
drop policy if exists products_public_read on products;
create policy products_public_read on products for select using (active or is_admin());
drop policy if exists products_admin_write on products;
create policy products_admin_write on products for all using (is_admin()) with check (is_admin());

-- pedidos: só admin lê e altera (o site cria via create_order)
drop policy if exists orders_admin_all on orders;
create policy orders_admin_all on orders for all using (is_admin()) with check (is_admin());

-- orçamentos: qualquer um envia; só admin lê
drop policy if exists quotes_public_insert on quote_requests;
create policy quotes_public_insert on quote_requests for insert with check (true);
drop policy if exists quotes_admin_read on quote_requests;
create policy quotes_admin_read on quote_requests for select using (is_admin());
drop policy if exists quotes_admin_update on quote_requests;
create policy quotes_admin_update on quote_requests for update using (is_admin());

drop policy if exists admins_self_read on admins;
create policy admins_self_read on admins for select using (user_id = auth.uid());
