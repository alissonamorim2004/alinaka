-- Acompanhar pedido sem login (/acompanhar e /pedido/:code).
-- Rodar depois de 001_init.sql.
--
-- Só devolve o pedido quando o WhatsApp informado bate com o do pedido (só dígitos; o 55 do início é ignorado).
-- Devolve o mínimo para a linha do tempo: nada de endereço, e-mail, telefone nem fotos.

create or replace function get_order_public(p_code text, p_phone text)
returns table (
  code text,
  status text,
  created_at timestamptz,
  paid_at timestamptz,
  delivery text,
  total numeric,
  items jsonb
)
language sql stable security definer set search_path = public as $$
  with input as (
    select
      upper(trim(coalesce(p_code, ''))) as code,
      regexp_replace(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '') as phone
  )
  select
    o.code,
    o.status,
    o.created_at,
    o.paid_at,
    o.delivery,
    o.total,
    coalesce(
      (select jsonb_agg(jsonb_build_object('name', i->>'name', 'quantity', (i->>'quantity')::int)) from jsonb_array_elements(o.items) i),
      '[]'::jsonb
    ) as items
  from orders o, input
  where o.code = input.code
    and length(input.phone) >= 10
    and regexp_replace(regexp_replace(coalesce(o.customer->>'phone', ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '') = input.phone
  limit 1;
$$;

revoke all on function get_order_public(text, text) from public;
grant execute on function get_order_public(text, text) to anon, authenticated;
