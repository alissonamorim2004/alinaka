-- Fotos de referência no pedido (caminhão, pet): bucket PRIVADO "referencias" + create_order validando as fotos.
-- Rodar depois de 001_init.sql (usa public.is_admin()).
--
-- São fotos pessoais de clientes: qualquer visitante pode ENVIAR (só imagem, até 8 MB),
-- mas só admin pode VER (por URL assinada no /painel) e APAGAR. Ninguém lista nem baixa sem login de admin.

do $$
begin
  if to_regprocedure('public.is_admin()') is null then
    raise exception 'Rode primeiro o 001_init.sql (ele cria a tabela admins e a função is_admin).';
  end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('referencias', 'referencias', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists referencias_public_insert on storage.objects;
create policy referencias_public_insert on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'referencias');

drop policy if exists referencias_admin_select on storage.objects;
create policy referencias_admin_select on storage.objects
  for select to authenticated
  using (bucket_id = 'referencias' and public.is_admin());

drop policy if exists referencias_admin_delete on storage.objects;
create policy referencias_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'referencias' and public.is_admin());

-- ---------------------------------------------------------------------
-- create_order: o site chama esta função. Ela busca o preço no banco,
-- aplica a faixa por quantidade e calcula o total — o navegador não
-- consegue mandar preço adulterado.
-- customization.images: no máximo 3 caminhos "referencias/<uuid>.jpg"; qualquer outra coisa é recusada.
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
  v_custom jsonb;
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

  -- Mesmos valores de DELIVERY_OPTIONS (src/data/catalog.ts). Mudou um, mude o outro.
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

    v_custom := coalesce(v_item->'customization', '{}'::jsonb);
    if jsonb_typeof(v_custom) <> 'object' then raise exception 'Personalização inválida'; end if;
    if v_custom ? 'images' then
      if jsonb_typeof(v_custom->'images') <> 'array' or jsonb_array_length(v_custom->'images') > 3 then
        raise exception 'Envie no máximo 3 fotos de referência por item';
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_custom->'images') e
        where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^referencias/[0-9a-f-]{36}\.jpg$'
      ) then
        raise exception 'Foto de referência inválida';
      end if;
      if jsonb_array_length(v_custom->'images') = 0 then v_custom := v_custom - 'images'; end if;
    end if;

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
      'customization', v_custom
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
