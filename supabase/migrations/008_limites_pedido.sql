-- Limites de tamanho e chaves conhecidas na create_order + coluna cancel_reason (estorno/chargeback).
-- Rodar depois de 005_referencias.sql. Esta é a versão atual da create_order (substitui a da 005).
--
-- Os mesmos limites estão no front em src/lib/limits.ts (maxLength dos campos). Mudou um, mude o outro.

alter table orders add column if not exists cancel_reason text;

create or replace function create_order(
  p_customer jsonb,
  p_delivery text,
  p_items jsonb,
  p_notes text default null
) returns orders
language plpgsql security definer set search_path = public as $$
declare
  v_item jsonb;
  v_raw jsonb;
  v_custom jsonb;
  v_customer jsonb;
  v_product products;
  v_qty int;
  v_unit numeric(10,2);
  v_items jsonb := '[]'::jsonb;
  v_subtotal numeric(10,2) := 0;
  v_fee numeric(10,2);
  v_phone text;
  v_text text;
  v_color text;
  v_notes text;
  v_order orders;
begin
  -- ---------------- cliente: só chaves conhecidas, com limite ----------------
  if p_customer is null or jsonb_typeof(p_customer) <> 'object' then raise exception 'Dados do cliente inválidos'; end if;
  if exists (select 1 from jsonb_each(p_customer) e where e.key in ('name','phone','email','document','address','city') and jsonb_typeof(e.value) not in ('string','null')) then
    raise exception 'Dados do cliente inválidos';
  end if;

  v_phone := regexp_replace(coalesce(p_customer->>'phone', ''), '\D', '', 'g');
  if coalesce(btrim(p_customer->>'name'), '') = '' then raise exception 'Informe seu nome'; end if;
  if char_length(btrim(p_customer->>'name')) > 120 then raise exception 'Nome muito longo (máximo de 120 caracteres)'; end if;
  if length(v_phone) < 10 or length(v_phone) > 13 then raise exception 'WhatsApp inválido: informe DDD e número'; end if;
  v_phone := regexp_replace(v_phone, '^55(?=\d{10,11}$)', '');  -- salva sem o 55 (o painel e o n8n acrescentam)
  if char_length(coalesce(btrim(p_customer->>'email'), '')) > 160 then raise exception 'E-mail muito longo (máximo de 160 caracteres)'; end if;
  if char_length(coalesce(btrim(p_customer->>'document'), '')) > 20 then raise exception 'Documento inválido'; end if;
  if char_length(coalesce(btrim(p_customer->>'address'), '')) > 250 then raise exception 'Endereço muito longo (máximo de 250 caracteres)'; end if;
  if char_length(coalesce(btrim(p_customer->>'city'), '')) > 80 then raise exception 'Cidade muito longa (máximo de 80 caracteres)'; end if;

  v_customer := jsonb_strip_nulls(jsonb_build_object(
    'name', btrim(p_customer->>'name'),
    'phone', v_phone,
    'email', nullif(btrim(coalesce(p_customer->>'email', '')), ''),
    'document', nullif(btrim(coalesce(p_customer->>'document', '')), ''),
    'address', nullif(btrim(coalesce(p_customer->>'address', '')), ''),
    'city', nullif(btrim(coalesce(p_customer->>'city', '')), '')
  ));

  if char_length(coalesce(btrim(p_notes), '')) > 500 then raise exception 'Observações do pedido muito longas (máximo de 500 caracteres)'; end if;

  -- ---------------- itens ----------------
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

    -- personalização: só text, color, notes, images; o resto é descartado
    v_raw := coalesce(v_item->'customization', '{}'::jsonb);
    if jsonb_typeof(v_raw) <> 'object' then raise exception 'Personalização inválida'; end if;
    if exists (select 1 from jsonb_each(v_raw) e where e.key in ('text','color','notes') and jsonb_typeof(e.value) not in ('string','null')) then
      raise exception 'Personalização inválida';
    end if;

    v_text := nullif(btrim(coalesce(v_raw->>'text', '')), '');
    v_color := nullif(btrim(coalesce(v_raw->>'color', '')), '');
    v_notes := nullif(btrim(coalesce(v_raw->>'notes', '')), '');

    if char_length(coalesce(v_text, '')) > 60 then
      raise exception 'Texto da personalização muito longo em "%" (máximo de 60 caracteres)', v_product.name;
    end if;
    if char_length(coalesce(v_notes, '')) > 300 then
      raise exception 'Observações muito longas em "%" (máximo de 300 caracteres)', v_product.name;
    end if;
    if v_color is not null then
      if jsonb_typeof(v_product.customization->'colors') = 'array' and jsonb_array_length(v_product.customization->'colors') > 0 then
        if not (v_product.customization->'colors') ? v_color then
          raise exception 'Cor "%" indisponível para "%"', v_color, v_product.name;
        end if;
      else
        v_color := null;  -- produto sem escolha de cor: ignora
      end if;
    end if;

    v_custom := jsonb_strip_nulls(jsonb_build_object('text', v_text, 'color', v_color, 'notes', v_notes));

    if v_raw ? 'images' and jsonb_typeof(v_raw->'images') <> 'null' then
      if jsonb_typeof(v_raw->'images') <> 'array' or jsonb_array_length(v_raw->'images') > 3 then
        raise exception 'Envie no máximo 3 fotos de referência por item';
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_raw->'images') e
        where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^referencias/[0-9a-f-]{36}\.jpg$'
      ) then
        raise exception 'Foto de referência inválida';
      end if;
      -- A foto precisa existir no bucket (a limpeza semanal apaga fotos com mais de 7 dias sem pedido)
      if exists (
        select 1 from jsonb_array_elements_text(v_raw->'images') img
        where not exists (select 1 from storage.objects o where o.bucket_id = 'referencias' and o.name = substr(img, 13))
      ) then
        raise exception 'Uma foto de referência expirou. Remova o item do carrinho e adicione de novo com as fotos.';
      end if;
      if jsonb_array_length(v_raw->'images') > 0 then
        v_custom := v_custom || jsonb_build_object('images', v_raw->'images');
      end if;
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
    v_customer, p_delivery, v_fee, v_items, v_subtotal, v_subtotal + v_fee, nullif(btrim(p_notes), '')
  )
  returning * into v_order;

  return v_order;
end $$;

grant execute on function create_order(jsonb, text, jsonb, text) to anon, authenticated;
