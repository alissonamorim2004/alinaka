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
  payment_provider text,               -- 'asaas', 'mercadopago', 'manual'...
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
-- create_order: o site chama esta função. Ela busca o preço no banco,
-- aplica a faixa por quantidade e calcula o total — o navegador não
-- consegue mandar preço adulterado.
-- ---------------------------------------------------------------------
create or replace function create_order(
  p_customer jsonb,
  p_delivery text,
  p_items jsonb,
  p_notes text default null
) returns orders
language plpgsql security definer set search_path = public as $$
declare
  v_item jsonb;
  v_product products;
  v_qty int;
  v_unit numeric(10,2);
  v_items jsonb := '[]'::jsonb;
  v_subtotal numeric(10,2) := 0;
  v_fee numeric(10,2);
  v_order orders;
begin
  if coalesce(trim(p_customer->>'name'), '') = '' or length(regexp_replace(coalesce(p_customer->>'phone',''), '\D', '', 'g')) < 10 then
    raise exception 'Nome e WhatsApp são obrigatórios';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Carrinho vazio';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'Itens demais no pedido';
  end if;

  v_fee := case p_delivery
    when 'retirada' then 0
    when 'entrega_vilhena' then 10
    when 'envio' then 0          -- frete combinado depois
    else null end;
  if v_fee is null then raise exception 'Forma de entrega inválida'; end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_product from products where id = v_item->>'product_id' and active;
    if not found then raise exception 'Produto indisponível: %', v_item->>'product_id'; end if;

    v_qty := (v_item->>'quantity')::int;
    if v_qty is null or v_qty < 1 or v_qty > 5000 then raise exception 'Quantidade inválida'; end if;

    -- maior faixa cujo mínimo <= quantidade; senão preço normal
    select coalesce(
      (select (t->>'price')::numeric from jsonb_array_elements(coalesce(v_product.tiers, '[]'::jsonb)) t
        where (t->>'min')::int <= v_qty order by (t->>'min')::int desc limit 1),
      v_product.price) into v_unit;

    v_subtotal := v_subtotal + v_unit * v_qty;
    v_items := v_items || jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'quantity', v_qty,
      'unit_price', v_unit,
      'customization', coalesce(v_item->'customization', '{}'::jsonb)
    );
  end loop;

  insert into orders (code, customer, delivery, delivery_fee, items, subtotal, total, notes)
  values (
    'ALN-' || to_char(now() at time zone 'America/Porto_Velho', 'YYMMDD') || '-' || nextval('order_seq'),
    p_customer, p_delivery, v_fee, v_items, v_subtotal, v_subtotal + v_fee, nullif(trim(p_notes), '')
  )
  returning * into v_order;

  return v_order;
end $$;

grant execute on function create_order(jsonb, text, jsonb, text) to anon, authenticated;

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
