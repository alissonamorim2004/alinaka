-- Custos, estoque de filamento/insumos, orçamentos e custo real por pedido. Rodar depois da 012.
--
-- 1. cost_settings (1 linha) e channel_fees: parâmetros da calculadora, editáveis no painel (nada fixo no código).
-- 2. filament_spools, supplies, stock_movements: o saldo só muda por movimento (trigger), nunca fica negativo;
--    compra (entrada com custo) vira despesa no financeiro (Filamento / Insumos).
-- 3. Alertas: carretel abaixo de cost_settings.alerta_carretel_g ou insumo abaixo do mínimo -> view stock_alerts
--    (topo do painel) e evento "estoque_baixo" para o n8n (mesma URL/segredo da 007).
-- 4. available_colors(): cores com carretel ativo acima do alerta (a loja só mostra essas). Só nome e cor, para anon.
-- 5. product_costs: ficha de custo do produto (só admin; não fica em products, que é pública).
-- 6. quotes: orçamentos salvos na calculadora.
-- 7. Custo real: venda que entra em "em_producao" dá baixa no estoque (ficha do produto ou orçamento de origem)
--    e grava channel_sales.production_cost. Faltou material: não baixa nada, grava o aviso (stock_issue) e o pedido
--    segue; dá para tentar de novo pelo painel (apply_production). Nunca trava o pedido.
-- Tudo só para admin (RLS + is_admin()). A conta do custo repete src/lib/costs/pricing.ts e a baixa repete
-- src/lib/costs/stock.ts: mudou um, mude o outro.

-- ---------------------------------------------------------------------
-- 1. Parâmetros
-- ---------------------------------------------------------------------
create table if not exists cost_settings (
  id boolean primary key default true check (id),
  energia_tarifa_kwh numeric(8,4) not null default 1.00 check (energia_tarifa_kwh >= 0),
  consumo_impressora_kw numeric(8,4) not null default 0.10 check (consumo_impressora_kw >= 0),
  impressora_preco numeric(12,2) not null default 4000 check (impressora_preco >= 0),
  impressora_vida_horas numeric(10,1) not null default 5000 check (impressora_vida_horas > 0),
  manutencao_por_hora numeric(8,2) not null default 0.30 check (manutencao_por_hora >= 0),
  mao_obra_hora numeric(8,2) not null default 30 check (mao_obra_hora >= 0),
  falha_percentual numeric(5,2) not null default 10 check (falha_percentual between 0 and 100),
  margem_padrao numeric(5,2) not null default 50 check (margem_padrao between 0 and 99),
  alerta_carretel_g numeric(8,1) not null default 150 check (alerta_carretel_g >= 0),
  filamento_kg_padrao numeric(10,2) not null default 110 check (filamento_kg_padrao >= 0),
  fator_casca numeric(4,3) not null default 0.25 check (fator_casca between 0 and 1),
  vazao_g_h numeric(8,2) not null default 15 check (vazao_g_h > 0),
  b2b_margens jsonb not null default '[{"min":10,"margem":45},{"min":50,"margem":40},{"min":100,"margem":35},{"min":200,"margem":30}]'::jsonb,
  updated_at timestamptz not null default now()
);
insert into cost_settings (id) values (true) on conflict (id) do nothing;
drop trigger if exists cost_settings_touch on cost_settings;
create trigger cost_settings_touch before update on cost_settings for each row execute function touch_updated_at();

create table if not exists channel_fees (
  id uuid primary key default gen_random_uuid(),
  canal text not null check (canal in ('site','mercadolivre','shopee','tiktok','direto','b2b','outro')),
  nome text not null default '' check (char_length(nome) <= 80),
  percentual numeric(5,2) not null default 0 check (percentual between 0 and 100),
  tarifa_fixa numeric(10,2) not null default 0 check (tarifa_fixa >= 0),
  preco_min numeric(10,2) check (preco_min >= 0),   -- faixa de preço do item [min, max); null = sem limite
  preco_max numeric(10,2) check (preco_max > 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  check (preco_min is null or preco_max is null or preco_max > preco_min)
);
-- Valores de referência (dez/2026) — conferir nos painéis de cada canal e ajustar em Orçamento → Custos e taxas.
insert into channel_fees (canal, nome, percentual, tarifa_fixa, preco_min, preco_max)
select * from (values
  ('site',         'Mercado Pago (cartão/Pix)',     4.99, 0.00, null::numeric, null::numeric),
  ('mercadolivre', 'Clássico — até R$ 29',         13.00, 6.25, null,  29.00),
  ('mercadolivre', 'Clássico — R$ 29 a R$ 50',     13.00, 6.50, 29.00, 50.00),
  ('mercadolivre', 'Clássico — R$ 50 a R$ 79',     13.00, 6.75, 50.00, 79.00),
  ('mercadolivre', 'Clássico — a partir de R$ 79', 13.00, 0.00, 79.00, null),
  ('shopee',       'Comissão + frete grátis',      20.00, 4.00, null,  null),
  ('tiktok',       'Comissão TikTok Shop',          6.00, 4.00, null,  null),
  ('direto',       'Direto / WhatsApp',             0.00, 0.00, null,  null),
  ('b2b',          'B2B',                           0.00, 0.00, null,  null)
) v(canal, nome, percentual, tarifa_fixa, preco_min, preco_max)
where not exists (select 1 from channel_fees);

-- ---------------------------------------------------------------------
-- 2. Estoque
-- ---------------------------------------------------------------------
create table if not exists filament_spools (
  id uuid primary key default gen_random_uuid(),
  marca text not null default '' check (char_length(marca) <= 60),
  material text not null default 'PLA' check (material in ('PLA','PETG','TPU','ABS')),
  cor text not null check (char_length(trim(cor)) between 1 and 40),
  cor_hex text not null default '#cccccc' check (cor_hex ~ '^#[0-9a-fA-F]{6}$'),
  peso_inicial_g numeric(10,1) not null check (peso_inicial_g > 0),
  peso_restante_g numeric(10,1) not null default 0 check (peso_restante_g >= 0),
  custo_total numeric(10,2) not null default 0 check (custo_total >= 0),
  custo_por_kg numeric(10,2) generated always as (round(custo_total / peso_inicial_g * 1000, 2)) stored,
  fornecedor text check (char_length(fornecedor) <= 80),
  comprado_em date not null default fin_today(),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists filament_spools_cor_idx on filament_spools (lower(cor)) where ativo;
drop trigger if exists filament_spools_touch on filament_spools;
create trigger filament_spools_touch before update on filament_spools for each row execute function touch_updated_at();

create table if not exists supplies (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(trim(nome)) between 1 and 80),
  unidade text not null default 'un' check (char_length(unidade) between 1 and 12),
  quantidade numeric(12,2) not null default 0 check (quantidade >= 0),
  custo_unitario numeric(10,4) not null default 0 check (custo_unitario >= 0),
  estoque_minimo numeric(12,2) not null default 0 check (estoque_minimo >= 0),
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists supplies_touch on supplies;
create trigger supplies_touch before update on supplies for each row execute function touch_updated_at();

create table if not exists stock_movements (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('entrada','consumo','ajuste','perda')),
  spool_id uuid references filament_spools (id) on delete cascade,
  supply_id uuid references supplies (id) on delete cascade,
  quantidade numeric(12,2) not null,           -- g (carretel) ou unidade do insumo; ajuste = diferença com sinal
  custo numeric(10,2) check (custo >= 0),      -- entrada: quanto pagou (vira despesa); consumo: custo do que saiu
  account_id uuid references fin_accounts (id) on delete set null,  -- entrada: conta que pagou
  partner_id uuid references partners (id) on delete set null,      -- entrada sem conta: sócio pagou do bolso
  motivo text check (char_length(motivo) <= 300),
  order_ref text check (char_length(order_ref) <= 120),             -- "canal:código" da venda que consumiu
  transaction_id uuid references fin_transactions (id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint stock_mov_target check ((spool_id is null) <> (supply_id is null)),
  constraint stock_mov_qty check (case when tipo = 'ajuste' then quantidade <> 0 else quantidade > 0 end)
);
create index if not exists stock_movements_spool_idx on stock_movements (spool_id, created_at desc);
create index if not exists stock_movements_supply_idx on stock_movements (supply_id, created_at desc);
create index if not exists stock_movements_order_idx on stock_movements (order_ref);

-- Saldo muda só aqui. Confere ANTES de atualizar para dar uma mensagem clara (o check >= 0 daria erro genérico).
create or replace function stock_movement_apply() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_delta numeric := case when new.tipo in ('entrada','ajuste') then new.quantidade else -new.quantidade end;
  v_have numeric;
  v_name text;
  v_unit text := 'g';
  v_cat uuid;
  v_init boolean := new.spool_id is not null and current_setting('alinaka.spool_init', true) = new.spool_id::text;
begin
  if new.spool_id is not null then
    select peso_restante_g, format('%s %s%s', material, cor, coalesce(nullif(' (' || marca || ')', ' ()'), ''))
      into v_have, v_name from filament_spools where id = new.spool_id for update;
    if not found then raise exception 'Carretel não encontrado.'; end if;
  else
    select quantidade, nome, unidade into v_have, v_name, v_unit from supplies where id = new.supply_id for update;
    if not found then raise exception 'Insumo não encontrado.'; end if;
  end if;

  if not v_init then  -- cadastro do carretel: o saldo já veio no insert, o movimento só registra
    if v_have + v_delta < 0 then
      raise exception using errcode = 'P0001',
        message = format('Estoque insuficiente: %s tem %s %s e a saída é de %s %s.', v_name, v_have, v_unit, abs(v_delta), v_unit);
    end if;
    if new.spool_id is not null then
      update filament_spools set peso_restante_g = peso_restante_g + v_delta where id = new.spool_id;
    else
      update supplies set quantidade = quantidade + v_delta where id = new.supply_id;
    end if;
  end if;

  -- Compra vira despesa (custo do produto). Automática: só categoria/descrição/comprovante mudam no financeiro.
  if new.tipo = 'entrada' and coalesce(new.custo, 0) > 0 then
    select id into v_cat from fin_categories where kind = 'custo_produto' and active
      and name ilike case when new.spool_id is not null then 'Filamento%' else 'Insumos%' end
      order by created_at limit 1;
    insert into fin_transactions (date, type, status, amount, account_id, category_id, partner_id, paid_by_partner_personal,
                                  description, source, external_id)
    values (fin_today(), 'despesa', 'realizado', new.custo, new.account_id, v_cat,
            case when new.account_id is null then new.partner_id end,
            new.account_id is null and new.partner_id is not null,
            left(format('Compra: %s — %s %s', v_name, new.quantidade, v_unit), 300), 'manual', 'estoque:' || new.id)
    returning id into new.transaction_id;
  end if;
  return new;
end $$;

drop trigger if exists stock_movements_apply on stock_movements;
create trigger stock_movements_apply before insert on stock_movements for each row execute function stock_movement_apply();

-- Movimento é histórico: não se edita nem se apaga (corrige com outro movimento de ajuste).
create or replace function stock_movement_readonly() returns trigger language plpgsql as $$
begin
  -- só deixa passar o "on delete set null" das referências (lançamento/conta/sócio apagados)
  if (to_jsonb(new) - array['transaction_id','account_id','partner_id']) = (to_jsonb(old) - array['transaction_id','account_id','partner_id']) then
    return new;
  end if;
  raise exception 'Movimento de estoque não pode ser alterado: lance um ajuste.';
end $$;
drop trigger if exists stock_movements_readonly on stock_movements;
create trigger stock_movements_readonly before update on stock_movements for each row execute function stock_movement_readonly();

-- Cadastro do carretel = entrada (com o custo da compra). peso_restante_g vem do formulário (padrão: o peso inicial).
create or replace function filament_spool_registered() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('alinaka.spool_init', new.id::text, true);
  insert into stock_movements (tipo, spool_id, quantidade, custo, account_id, partner_id, motivo)
  values ('entrada', new.id, new.peso_restante_g, nullif(new.custo_total, 0),
          nullif(current_setting('alinaka.spool_account', true), '')::uuid,
          nullif(current_setting('alinaka.spool_partner', true), '')::uuid,
          'Cadastro do carretel');
  perform set_config('alinaka.spool_init', '', true);
  return null;
end $$;

drop trigger if exists filament_spools_registered on filament_spools;
create trigger filament_spools_registered after insert on filament_spools for each row
  when (new.peso_restante_g > 0) execute function filament_spool_registered();

create or replace function filament_spool_default_weight() returns trigger language plpgsql as $$
begin
  if new.peso_restante_g is null or new.peso_restante_g = 0 then new.peso_restante_g := new.peso_inicial_g; end if;
  if new.peso_restante_g > new.peso_inicial_g then
    raise exception 'O peso restante não pode passar do peso inicial do carretel.';
  end if;
  return new;
end $$;
drop trigger if exists filament_spools_default_weight on filament_spools;
create trigger filament_spools_default_weight before insert on filament_spools for each row execute function filament_spool_default_weight();

-- Cadastro com conta/sócio que pagou: RPC (o insert direto também funciona, só que sem conta).
create or replace function register_spool(p_spool jsonb, p_account uuid default null, p_partner uuid default null)
returns uuid language plpgsql security invoker set search_path = public as $$
declare v_id uuid;
begin
  if not is_admin() then raise exception 'Só administradores.'; end if;
  perform set_config('alinaka.spool_account', coalesce(p_account::text, ''), true);
  perform set_config('alinaka.spool_partner', coalesce(p_partner::text, ''), true);
  insert into filament_spools (marca, material, cor, cor_hex, peso_inicial_g, peso_restante_g, custo_total, fornecedor, comprado_em)
  values (coalesce(p_spool->>'marca', ''), coalesce(p_spool->>'material', 'PLA'), p_spool->>'cor', coalesce(p_spool->>'cor_hex', '#cccccc'),
          (p_spool->>'peso_inicial_g')::numeric, coalesce((p_spool->>'peso_restante_g')::numeric, 0),
          coalesce((p_spool->>'custo_total')::numeric, 0), nullif(p_spool->>'fornecedor', ''),
          coalesce((p_spool->>'comprado_em')::date, fin_today()))
  returning id into v_id;
  perform set_config('alinaka.spool_account', '', true);
  perform set_config('alinaka.spool_partner', '', true);
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 3. Alertas de estoque baixo
-- ---------------------------------------------------------------------
create or replace function n8n_post(p_body jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  select value into v_url from settings where key = 'n8n_webhook_url';
  if coalesce(trim(v_url), '') = '' then return; end if;
  select value into v_secret from settings where key = 'n8n_webhook_secret';
  perform net.http_post(
    url := v_url,
    body := p_body,
    headers := jsonb_strip_nulls(jsonb_build_object('Content-Type', 'application/json',
      'x-alinaka-secret', nullif(trim(coalesce(v_secret, '')), '')))
  );
exception when others then
  raise warning 'n8n_post: %', sqlerrm;
end $$;
revoke all on function n8n_post(jsonb) from public, anon, authenticated;

create or replace function stock_low_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_limit numeric;
begin
  begin
    if tg_table_name = 'filament_spools' then
      select alerta_carretel_g into v_limit from cost_settings limit 1;
      if new.ativo and old.peso_restante_g >= v_limit and new.peso_restante_g < v_limit then
        perform n8n_post(jsonb_build_object('type', 'estoque_baixo', 'item', jsonb_build_object(
          'tipo', 'carretel', 'id', new.id, 'nome', trim(format('%s %s %s', new.material, new.cor, new.marca)),
          'restante', new.peso_restante_g, 'unidade', 'g', 'limite', v_limit)));
      end if;
    else
      if new.ativo and new.estoque_minimo > 0 and old.quantidade >= new.estoque_minimo and new.quantidade < new.estoque_minimo then
        perform n8n_post(jsonb_build_object('type', 'estoque_baixo', 'item', jsonb_build_object(
          'tipo', 'insumo', 'id', new.id, 'nome', new.nome,
          'restante', new.quantidade, 'unidade', new.unidade, 'limite', new.estoque_minimo)));
      end if;
    end if;
  exception when others then
    raise warning 'stock_low_notify: %', sqlerrm;  -- aviso nunca trava a baixa
  end;
  return null;
end $$;

drop trigger if exists filament_spools_low on filament_spools;
create trigger filament_spools_low after update of peso_restante_g on filament_spools for each row execute function stock_low_notify();
drop trigger if exists supplies_low on supplies;
create trigger supplies_low after update of quantidade on supplies for each row execute function stock_low_notify();

drop view if exists stock_alerts;
create view stock_alerts with (security_invoker = true) as
select 'carretel'::text as tipo, s.id, format('%s %s', s.material, s.cor) || coalesce(nullif(' (' || s.marca || ')', ' ()'), '') as nome,
       s.peso_restante_g as restante, 'g'::text as unidade, c.alerta_carretel_g as limite, s.cor_hex
from filament_spools s cross join cost_settings c
where s.ativo and s.peso_restante_g < c.alerta_carretel_g
union all
select 'insumo', u.id, u.nome, u.quantidade, u.unidade, u.estoque_minimo, null
from supplies u
where u.ativo and u.estoque_minimo > 0 and u.quantidade < u.estoque_minimo;

-- ---------------------------------------------------------------------
-- 4. Cores disponíveis na loja (anon): só nome e cor dos carretéis ativos acima do alerta
-- ---------------------------------------------------------------------
create or replace function available_colors() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'configured', exists (select 1 from filament_spools where ativo),
    'colors', coalesce((
      select jsonb_agg(jsonb_build_object('cor', cor, 'hex', hex) order by cor)
      from (
        select distinct on (lower(trim(s.cor))) trim(s.cor) as cor, s.cor_hex as hex
        from filament_spools s, cost_settings c
        where s.ativo and s.peso_restante_g > c.alerta_carretel_g
        order by lower(trim(s.cor)), s.peso_restante_g desc
      ) x), '[]'::jsonb));
$$;
revoke all on function available_colors() from public;
grant execute on function available_colors() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Ficha de custo do produto
-- ---------------------------------------------------------------------
create table if not exists product_costs (
  product_id text primary key references products (id) on delete cascade,
  peso_g numeric(10,1) not null default 0 check (peso_g >= 0),
  tempo_h numeric(8,3) not null default 0 check (tempo_h >= 0),
  purga_g numeric(10,1) not null default 0 check (purga_g >= 0),
  pecas int not null default 1 check (pecas between 1 and 1000),
  acabamento_min numeric(8,1) not null default 0 check (acabamento_min >= 0),
  cor_padrao text check (char_length(cor_padrao) <= 40),
  fixas jsonb not null default '[]'::jsonb check (jsonb_typeof(fixas) = 'array'),     -- [{ cor, peso_g }]
  insumos jsonb not null default '[]'::jsonb check (jsonb_typeof(insumos) = 'array'), -- [{ supply_id, quantidade }] por peça
  updated_at timestamptz not null default now()
);
drop trigger if exists product_costs_touch on product_costs;
create trigger product_costs_touch before update on product_costs for each row execute function touch_updated_at();

-- ---------------------------------------------------------------------
-- 6. Orçamentos
-- ---------------------------------------------------------------------
create table if not exists quotes (
  id uuid primary key default gen_random_uuid(),
  cliente text not null default '' check (char_length(cliente) <= 120),
  telefone text check (char_length(telefone) <= 20),
  titulo text not null check (char_length(trim(titulo)) between 1 and 160),
  quantidade int not null default 1 check (quantidade > 0),
  canal text not null default 'direto' check (canal in ('site','mercadolivre','shopee','tiktok','direto','b2b','outro')),
  preco_unitario numeric(12,2) not null default 0 check (preco_unitario >= 0),
  custo_unitario numeric(12,2) not null default 0 check (custo_unitario >= 0),
  inputs jsonb not null,      -- { modo, peso_g, tempo_h, purga_g, pecas, acabamento_min, filamentos:[{spool_id,gramas}], insumos:[{supply_id,quantidade}] }
  resultado jsonb,            -- quebra do custo no momento do orçamento
  validade date not null default (fin_today() + 7),
  status text not null default 'rascunho' check (status in ('rascunho','enviado','aprovado','recusado')),
  sale_id uuid references channel_sales (id) on delete set null,
  notes text check (char_length(notes) <= 1000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists quotes_created_idx on quotes (created_at desc);
drop trigger if exists quotes_touch on quotes;
create trigger quotes_touch before update on quotes for each row execute function touch_updated_at();

-- ---------------------------------------------------------------------
-- 7. Custo real por pedido
-- ---------------------------------------------------------------------
alter table channel_sales add column if not exists production_cost numeric(12,2);
alter table channel_sales add column if not exists production_detail jsonb;
alter table channel_sales add column if not exists stock_deducted_at timestamptz;
alter table channel_sales add column if not exists stock_issue text;

/*
 * Baixa de estoque + custo de produção de uma venda. Idempotente (venda já baixada: não faz nada).
 * Origem dos itens: orçamento (raw.quote_id) > pedido do site (orders.items, com product_id e cor) >
 * itens da venda (product_id ou nome igual ao do produto; sem cor -> cor padrão da ficha).
 * Faltou material: não baixa nada, grava custo estimado + aviso. Falta dado (sem ficha/sem cor): baixa o resto + aviso.
 */
create or replace function apply_production(p_sale_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s channel_sales%rowtype;
  cfg cost_settings%rowtype;
  q quotes%rowtype;
  v_ref text;
  v_issues text[] := '{}';
  v_short boolean := false;
  v_fil numeric := 0; v_ene numeric := 0; v_maq numeric := 0; v_mao numeric := 0; v_ins numeric := 0; v_falha numeric := 0;
  v_items jsonb := '[]';
  it record;
  part record;
  sp record;
  v_need numeric; v_rest numeric; v_take numeric; v_avail numeric; v_avg numeric;
  v_per_unit numeric; v_hours numeric; v_sum numeric; v_label text;
  v_has_sheet boolean;
  v_any_sheet boolean := false;
  v_partial boolean := false;
  pc product_costs%rowtype;
begin
  if auth.uid() is not null and not is_admin() then raise exception 'Só administradores.'; end if;
  select * into s from channel_sales where id = p_sale_id for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if s.stock_deducted_at is not null then
    return jsonb_build_object('ok', true, 'already', true, 'cost', s.production_cost);
  end if;
  select * into cfg from cost_settings limit 1;
  v_ref := s.channel || ':' || s.external_id;

  create temp table if not exists _plan (spool_id uuid, supply_id uuid, qtd numeric, custo numeric, label text) on commit drop;
  truncate _plan;
  create temp table if not exists _needs (label text, cor text, spool_id uuid, gramas numeric, supply_id uuid, qtd numeric) on commit drop;
  truncate _needs;

  -- Itens -> necessidades (_needs) e horas/acabamento (custos de máquina e mão de obra)
  if s.raw ? 'quote_id' then
    select * into q from quotes where id = (s.raw->>'quote_id')::uuid;
  end if;
  if q.id is not null then
    v_label := q.titulo;
    v_per_unit := (coalesce((q.inputs->>'peso_g')::numeric, 0) + coalesce((q.inputs->>'purga_g')::numeric, 0))
                  / greatest(coalesce((q.inputs->>'pecas')::int, 1), 1);
    v_hours := coalesce((q.inputs->>'tempo_h')::numeric, 0) / greatest(coalesce((q.inputs->>'pecas')::int, 1), 1) * q.quantidade;
    v_ene := v_hours * cfg.consumo_impressora_kw * cfg.energia_tarifa_kwh;
    v_maq := v_hours * (cfg.impressora_preco / cfg.impressora_vida_horas + cfg.manutencao_por_hora);
    v_mao := coalesce((q.inputs->>'acabamento_min')::numeric, 0) / 60 * cfg.mao_obra_hora * q.quantidade;
    -- carretel escolhido sem peso informado = divisão por igual (peso 1 para cada)
    select case when coalesce(sum(greatest(coalesce((f->>'gramas')::numeric, 0), 0)), 0) > 0
                then sum(greatest(coalesce((f->>'gramas')::numeric, 0), 0)) else count(*) end
      into v_sum from jsonb_array_elements(coalesce(q.inputs->'filamentos', '[]')) f where f->>'spool_id' is not null;
    if v_sum > 0 then
      insert into _needs (label, spool_id, gramas)
      select v_label, x.spool_id, round(v_per_unit * q.quantidade * x.peso / v_sum, 1)
      from (
        select (f->>'spool_id')::uuid as spool_id,
               case when bool_or(coalesce((f->>'gramas')::numeric, 0) > 0) over () then greatest(coalesce((f->>'gramas')::numeric, 0), 0) else 1 end as peso
        from jsonb_array_elements(q.inputs->'filamentos') f where f->>'spool_id' is not null
      ) x where x.peso > 0;
    elsif v_per_unit > 0 then
      v_issues := v_issues || format('%s: orçamento sem carretel escolhido', v_label);
      v_fil := v_fil + v_per_unit * q.quantidade * cfg.filamento_kg_padrao / 1000;
    end if;
    insert into _needs (label, supply_id, qtd)
    select v_label, (i->>'supply_id')::uuid, (i->>'quantidade')::numeric * q.quantidade
    from jsonb_array_elements(coalesce(q.inputs->'insumos', '[]')) i where (i->>'quantidade')::numeric > 0;
    v_items := jsonb_build_array(jsonb_build_object('nome', v_label, 'quantidade', q.quantidade, 'origem', 'orcamento'));
  else
    for it in
      select coalesce(x.pid, p.id) as product_id, x.name, x.qty, x.color
      from (
        select nullif(i->>'product_id', '') as pid, coalesce(i->>'name', 'Item') as name,
               greatest(coalesce((i->>'quantity')::int, 1), 1) as qty,
               nullif(trim(coalesce(i->'customization'->>'color', i->>'color', '')), '') as color
        from jsonb_array_elements(coalesce(
          (select o.items from orders o where s.channel = 'site' and o.code = s.external_id), s.items, '[]'::jsonb)) i
      ) x
      left join lateral (select pr.id from products pr where x.pid is null and lower(trim(pr.name)) = lower(trim(x.name)) limit 1) p on true
    loop
      pc := null;
      if it.product_id is not null then select * into pc from product_costs where product_id = it.product_id; end if;
      v_has_sheet := pc.product_id is not null and pc.peso_g > 0 and pc.tempo_h > 0;
      v_items := v_items || jsonb_build_object('nome', it.name, 'quantidade', it.qty, 'product_id', it.product_id, 'cor', it.color, 'ficha', v_has_sheet);
      if not v_has_sheet then
        v_partial := true;
        v_issues := v_issues || format('%s: sem ficha de custo', it.name);
        continue;
      end if;
      v_any_sheet := true;
      v_per_unit := (pc.peso_g + pc.purga_g) / pc.pecas;
      v_hours := pc.tempo_h / pc.pecas * it.qty;
      v_ene := v_ene + v_hours * cfg.consumo_impressora_kw * cfg.energia_tarifa_kwh;
      v_maq := v_maq + v_hours * (cfg.impressora_preco / cfg.impressora_vida_horas + cfg.manutencao_por_hora);
      v_mao := v_mao + pc.acabamento_min / 60 * cfg.mao_obra_hora * it.qty;
      -- partes: cor escolhida (total - fixas) + fixas; purga na mesma proporção (sheetParts/needFromSheet)
      select coalesce(sum((f->>'peso_g')::numeric), 0) into v_sum
      from jsonb_array_elements(pc.fixas) f where (f->>'peso_g')::numeric > 0 and trim(coalesce(f->>'cor', '')) <> '';
      for part in
        select coalesce(it.color, nullif(trim(pc.cor_padrao), '')) as cor, pc.peso_g - v_sum as peso where pc.peso_g - v_sum > 0
        union all
        select trim(f->>'cor'), (f->>'peso_g')::numeric
        from jsonb_array_elements(pc.fixas) f where (f->>'peso_g')::numeric > 0 and trim(coalesce(f->>'cor', '')) <> ''
      loop
        insert into _needs (label, cor, gramas) values (it.name, coalesce(part.cor, ''), round(v_per_unit * it.qty * part.peso / greatest(pc.peso_g, v_sum), 1));
      end loop;
      insert into _needs (label, supply_id, qtd)
      select it.name, (i->>'supply_id')::uuid, (i->>'quantidade')::numeric * it.qty
      from jsonb_array_elements(pc.insumos) i where (i->>'quantidade')::numeric > 0;
    end loop;
  end if;

  -- Plano (planDeduction): carretel escolhido, ou cor -> do carretel com mais peso para o com menos
  for part in select * from _needs where gramas > 0 loop
    if part.spool_id is not null then
      select f.*, f.peso_restante_g - coalesce((select sum(qtd) from _plan where spool_id = f.id), 0) as livre
        into sp from filament_spools f where f.id = part.spool_id and f.ativo;
      if not found then
        v_issues := v_issues || format('%s: carretel escolhido não existe mais ou está inativo', part.label);
      elsif sp.livre < part.gramas then
        v_short := true;
        v_issues := v_issues || format('%s: carretel %s (%s) tem %s g, precisa de %s g', part.label, sp.cor, sp.material, sp.livre, part.gramas);
        v_fil := v_fil + part.gramas * sp.custo_por_kg / 1000;
      else
        insert into _plan values (sp.id, null, part.gramas, round(part.gramas * sp.custo_por_kg / 1000, 2), part.label);
      end if;
      continue;
    end if;
    if part.cor = '' then
      v_issues := v_issues || format('%s: sem cor definida para %s g de filamento', part.label, part.gramas);
      v_fil := v_fil + part.gramas * cfg.filamento_kg_padrao / 1000;
      continue;
    end if;
    select coalesce(sum(greatest(f.peso_restante_g - coalesce((select sum(qtd) from _plan where spool_id = f.id), 0), 0)), 0),
           avg(f.custo_por_kg)
      into v_avail, v_avg
      from filament_spools f where f.ativo and lower(trim(f.cor)) = lower(trim(part.cor));
    if v_avail < part.gramas then
      v_short := true;
      v_issues := v_issues || format('%s: %s tem %s g em estoque, precisa de %s g', part.label, part.cor, v_avail, part.gramas);
      v_fil := v_fil + part.gramas * coalesce(v_avg, cfg.filamento_kg_padrao) / 1000;
      continue;
    end if;
    v_rest := part.gramas;
    for sp in
      select f.id, f.custo_por_kg, f.peso_restante_g - coalesce((select sum(qtd) from _plan where spool_id = f.id), 0) as livre
      from filament_spools f where f.ativo and lower(trim(f.cor)) = lower(trim(part.cor))
      order by 3 desc, f.created_at
    loop
      exit when v_rest <= 0;
      v_take := least(v_rest, sp.livre);
      continue when v_take <= 0;
      insert into _plan values (sp.id, null, v_take, round(v_take * sp.custo_por_kg / 1000, 2), part.label);
      v_rest := v_rest - v_take;
    end loop;
  end loop;

  for part in select n.label, n.supply_id, sum(n.qtd) as qtd from _needs n where n.supply_id is not null group by n.label, n.supply_id loop
    select u.*, u.quantidade - coalesce((select sum(qtd) from _plan where supply_id = u.id), 0) as livre
      into sp from supplies u where u.id = part.supply_id;
    if not found then
      v_issues := v_issues || format('%s: insumo não existe mais', part.label);
    elsif sp.livre < part.qtd then
      v_short := true;
      v_issues := v_issues || format('%s: %s tem %s, precisa de %s', part.label, sp.nome, sp.livre, part.qtd);
      v_ins := v_ins + part.qtd * sp.custo_unitario;
    else
      insert into _plan values (null, sp.id, part.qtd, round(part.qtd * sp.custo_unitario, 2), part.label);
    end if;
  end loop;

  v_fil := v_fil + coalesce((select sum(custo) from _plan where spool_id is not null), 0);
  v_ins := v_ins + coalesce((select sum(custo) from _plan where supply_id is not null), 0);
  v_falha := cfg.falha_percentual / 100 * (v_fil + v_ene + v_maq);

  if not v_short then
    insert into stock_movements (tipo, spool_id, supply_id, quantidade, custo, motivo, order_ref)
    select 'consumo', spool_id, supply_id, qtd, custo, left('Produção: ' || label, 300), v_ref from _plan where qtd > 0;
  end if;

  update channel_sales set
    -- nenhum item com ficha: custo desconhecido (null), não zero — senão o lucro real sairia inflado
    production_cost = case when v_any_sheet or q.id is not null then round(v_fil + v_ene + v_maq + v_falha + v_mao + v_ins, 2) end,
    production_detail = jsonb_build_object(
      'filamento', round(v_fil, 2), 'energia', round(v_ene, 2), 'maquina', round(v_maq, 2), 'falha', round(v_falha, 2),
      'mao_obra', round(v_mao, 2), 'insumos', round(v_ins, 2), 'itens', v_items, 'estimado', v_short, 'parcial', v_partial,
      'calculado_em', now()),
    stock_issue = nullif(left(array_to_string(v_issues, ' · '), 1000), ''),
    stock_deducted_at = case when v_short then null else now() end
  where id = s.id;

  return jsonb_build_object('ok', not v_short, 'issues', to_jsonb(v_issues),
                            'cost', round(v_fil + v_ene + v_maq + v_falha + v_mao + v_ins, 2));
end $$;
revoke all on function apply_production(uuid) from public, anon;
grant execute on function apply_production(uuid) to authenticated, service_role;

-- Entrou em produção -> baixa. zz: depois dos outros triggers da tabela. Nunca trava a mudança de etapa.
create or replace function channel_sale_production() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform apply_production(new.id);
  exception when others then
    raise warning 'apply_production (%): %', new.external_id, sqlerrm;
    update channel_sales set stock_issue = left('Baixa de estoque falhou: ' || sqlerrm, 1000) where id = new.id;
  end;
  return null;
end $$;

drop trigger if exists channel_sales_zz_production on channel_sales;
create trigger channel_sales_zz_production
  after update of fulfillment_status on channel_sales
  for each row
  when (new.fulfillment_status = 'em_producao' and old.fulfillment_status is distinct from 'em_producao' and new.stock_deducted_at is null)
  execute function channel_sale_production();

-- View da central com o custo real (mesmas colunas da 012 + 4 no fim)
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
  s.production_cost, s.production_detail, s.stock_issue, s.stock_deducted_at
from channel_sales s
left join orders o on s.channel = 'site' and o.code = s.external_id
union all
select
  o.id, 'pedido'::text, null::uuid, o.id, 'site'::text, o.code, o.created_at,
  o.customer->>'name', o.customer->>'phone', o.customer, o.delivery, o.items, null::text,
  o.total, 0::numeric, 0::numeric, o.total,
  case o.status when 'cancelado' then 'cancelada' when 'aguardando_pagamento' then 'pendente' else 'paga' end,
  order_status_to_fulfillment(o.status), null::timestamptz, null::text, o.notes, o.status, o.cancel_reason, o.updated_at,
  null::numeric, null::jsonb, null::text, null::timestamptz
from orders o
where not exists (select 1 from channel_sales s where s.channel = 'site' and s.external_id = o.code);

-- ---------------------------------------------------------------------
-- RLS e grants (tudo só admin)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['cost_settings','channel_fees','filament_spools','supplies','stock_movements','product_costs','quotes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_admin', t);
    execute format('create policy %I on %I for all to authenticated using (is_admin()) with check (is_admin())', t || '_admin', t);
    execute format('revoke all on table %I from anon', t);
    execute format('grant select, insert, update, delete on table %I to authenticated', t);
    execute format('grant all on table %I to service_role', t);
  end loop;
end $$;
revoke insert, delete on table cost_settings from authenticated;  -- uma linha só: o painel só edita
revoke update, delete on table stock_movements from authenticated; -- histórico
grant select on stock_alerts to authenticated;
revoke all on stock_alerts from anon;
grant select on admin_orders to authenticated;
revoke all on admin_orders from anon;
revoke all on function register_spool(jsonb, uuid, uuid) from public, anon;
grant execute on function register_spool(jsonb, uuid, uuid) to authenticated;
