/**
 * Acesso a dados de custos, estoque, fichas e orçamentos. As telas não sabem qual backend está ativo.
 * - Supabase: tabelas da 013 (só admin). Saldo, despesa da compra, alerta e baixa de produção são trabalho dos triggers.
 * - Local: localStorage (costs/local.ts), com as mesmas regras.
 */
import { upsertChannelSale } from "../finance/api";
import { loadLocal as loadFinanceLocal } from "../finance/local";
import { fromCents, toCents } from "../finance/money";
import type { ChannelSale } from "../finance/types";
import { supabase } from "../supabase";
import { applyMovementLocal, alertsLocal, applyProductionLocal, loadCostsLocal, withCosts } from "./local";
import { DEFAULT_SETTINGS, type ChannelFee, type CostSettings } from "./pricing";
import type { CostSheet } from "./stock";
import type { MovementInput, Quote, QuoteInputs, Spool, SpoolInput, StockAlert, StockMovement, Supply } from "./types";
import { newId } from "../finance/local";

export const costsLocalMode = !supabase;

/** Avisa o painel (alerta de estoque no topo) que o estoque mudou. */
export const STOCK_CHANGED = "alinaka:estoque";
export const notifyStockChanged = () => window.dispatchEvent(new Event(STOCK_CHANGED));

type Row = Record<string, any>;

function friendly(msg: string): string {
  if (/permission denied|row-level security/i.test(msg)) return "Sem permissão. Entre com um usuário administrador.";
  if (/(cost_settings|channel_fees|filament_spools|supplies|stock_|product_costs|quotes|available_colors|apply_production|register_spool)/.test(msg) && /does not exist|schema cache|Could not find/i.test(msg))
    return "Rode a migration 013_custos_estoque.sql no Supabase.";
  return msg;
}
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendly(res.error.message));
  return res.data;
}
const num = (v: unknown) => Number(v ?? 0);

// ---------------------------------------------------------------------------------------------
// Parâmetros
// ---------------------------------------------------------------------------------------------
const settingsFrom = (r: Row): CostSettings => ({
  energiaTarifaKwhCents: num(r.energia_tarifa_kwh) * 100,
  consumoKw: num(r.consumo_impressora_kw),
  impressoraPrecoCents: toCents(r.impressora_preco),
  impressoraVidaHoras: num(r.impressora_vida_horas),
  manutencaoHoraCents: num(r.manutencao_por_hora) * 100,
  maoObraHoraCents: toCents(r.mao_obra_hora),
  falhaPct: num(r.falha_percentual),
  margemPadraoPct: num(r.margem_padrao),
  alertaCarretelG: num(r.alerta_carretel_g),
  filamentoKgPadraoCents: toCents(r.filamento_kg_padrao),
  fatorCasca: num(r.fator_casca),
  vazaoGH: num(r.vazao_g_h),
  b2bMargens: (Array.isArray(r.b2b_margens) ? r.b2b_margens : []).map((t: Row) => ({ min: num(t.min), margemPct: num(t.margem) })),
});
const settingsTo = (s: CostSettings): Row => ({
  energia_tarifa_kwh: s.energiaTarifaKwhCents / 100,
  consumo_impressora_kw: s.consumoKw,
  impressora_preco: fromCents(s.impressoraPrecoCents),
  impressora_vida_horas: s.impressoraVidaHoras,
  manutencao_por_hora: s.manutencaoHoraCents / 100,
  mao_obra_hora: fromCents(s.maoObraHoraCents),
  falha_percentual: s.falhaPct,
  margem_padrao: s.margemPadraoPct,
  alerta_carretel_g: s.alertaCarretelG,
  filamento_kg_padrao: fromCents(s.filamentoKgPadraoCents),
  fator_casca: s.fatorCasca,
  vazao_g_h: s.vazaoGH,
  b2b_margens: s.b2bMargens.map((t) => ({ min: t.min, margem: t.margemPct })),
});

export async function loadCostSettings(): Promise<CostSettings> {
  if (!supabase) return loadCostsLocal().settings;
  const row = check(await supabase.from("cost_settings").select("*").maybeSingle()) as Row | null;
  return row ? settingsFrom(row) : { ...DEFAULT_SETTINGS };
}
export async function saveCostSettings(s: CostSettings): Promise<void> {
  if (!supabase) return withCosts((d) => void (d.settings = s));
  check(await supabase.from("cost_settings").update(settingsTo(s)).eq("id", true));
}

const feeFrom = (r: Row): ChannelFee => ({
  id: r.id,
  canal: r.canal,
  nome: r.nome ?? "",
  percentual: num(r.percentual),
  tarifaFixaCents: toCents(r.tarifa_fixa),
  precoMinCents: r.preco_min == null ? null : toCents(r.preco_min),
  precoMaxCents: r.preco_max == null ? null : toCents(r.preco_max),
  ativo: r.ativo,
});
const feeTo = (f: ChannelFee): Row => ({
  canal: f.canal,
  nome: f.nome,
  percentual: f.percentual,
  tarifa_fixa: fromCents(f.tarifaFixaCents),
  preco_min: f.precoMinCents == null ? null : fromCents(f.precoMinCents),
  preco_max: f.precoMaxCents == null ? null : fromCents(f.precoMaxCents),
  ativo: f.ativo,
});

export async function loadChannelFees(): Promise<ChannelFee[]> {
  if (!supabase) return loadCostsLocal().fees;
  return (check(await supabase.from("channel_fees").select("*").order("canal").order("preco_min", { nullsFirst: true })) as Row[]).map(feeFrom);
}
export async function saveChannelFee(f: ChannelFee, isNew: boolean): Promise<void> {
  if (!supabase)
    return withCosts((d) => {
      if (isNew) d.fees.push({ ...f, id: newId() });
      else d.fees = d.fees.map((x) => (x.id === f.id ? f : x));
    });
  if (isNew) check(await supabase.from("channel_fees").insert(feeTo(f)));
  else check(await supabase.from("channel_fees").update(feeTo(f)).eq("id", f.id));
}
export async function deleteChannelFee(id: string): Promise<void> {
  if (!supabase) return withCosts((d) => void (d.fees = d.fees.filter((x) => x.id !== id)));
  check(await supabase.from("channel_fees").delete().eq("id", id));
}

// ---------------------------------------------------------------------------------------------
// Estoque
// ---------------------------------------------------------------------------------------------
const spoolFrom = (r: Row): Spool => ({
  id: r.id,
  marca: r.marca ?? "",
  material: r.material,
  cor: r.cor,
  corHex: r.cor_hex,
  pesoInicialG: num(r.peso_inicial_g),
  pesoRestanteG: num(r.peso_restante_g),
  custoTotalCents: toCents(r.custo_total),
  custoKgCents: toCents(r.custo_por_kg),
  fornecedor: r.fornecedor,
  compradoEm: r.comprado_em,
  ativo: r.ativo,
  createdAt: r.created_at,
});
const supplyFrom = (r: Row): Supply => ({
  id: r.id,
  nome: r.nome,
  unidade: r.unidade,
  quantidade: num(r.quantidade),
  custoUnitCents: num(r.custo_unitario) * 100,
  estoqueMinimo: num(r.estoque_minimo),
  ativo: r.ativo,
});
const movementFrom = (r: Row): StockMovement => ({
  id: r.id,
  tipo: r.tipo,
  spoolId: r.spool_id,
  supplyId: r.supply_id,
  quantidade: num(r.quantidade),
  custoCents: r.custo == null ? null : toCents(r.custo),
  motivo: r.motivo,
  orderRef: r.order_ref,
  createdAt: r.created_at,
});

export interface StockData {
  spools: Spool[];
  supplies: Supply[];
}

export async function loadStock(): Promise<StockData> {
  if (!supabase) {
    const d = loadCostsLocal();
    return { spools: d.spools, supplies: d.supplies };
  }
  const [sp, su] = await Promise.all([
    supabase.from("filament_spools").select("*").order("ativo", { ascending: false }).order("cor").order("created_at"),
    supabase.from("supplies").select("*").order("ativo", { ascending: false }).order("nome"),
  ]);
  return { spools: (check(sp) as Row[]).map(spoolFrom), supplies: (check(su) as Row[]).map(supplyFrom) };
}

export async function registerSpool(s: SpoolInput, accountId: string | null, partnerId: string | null): Promise<void> {
  if (s.pesoRestanteG > s.pesoInicialG) throw new Error("O peso restante não pode passar do peso inicial do carretel.");
  if (!supabase)
    return withCosts((d) => {
      const spool: Spool = {
        ...s,
        id: newId(),
        pesoRestanteG: s.pesoRestanteG || s.pesoInicialG,
        custoKgCents: Math.round((s.custoTotalCents / s.pesoInicialG) * 1000),
        ativo: true,
        createdAt: new Date().toISOString(),
      };
      d.spools.push(spool);
      applyMovementLocal(d, { tipo: "entrada", spoolId: spool.id, quantidade: spool.pesoRestanteG, custoCents: s.custoTotalCents || null, accountId, partnerId, motivo: "Cadastro do carretel" }, { registering: true });
    });
  check(
    await supabase.rpc("register_spool", {
      p_spool: {
        marca: s.marca,
        material: s.material,
        cor: s.cor.trim(),
        cor_hex: s.corHex,
        peso_inicial_g: s.pesoInicialG,
        peso_restante_g: s.pesoRestanteG,
        custo_total: fromCents(s.custoTotalCents),
        fornecedor: s.fornecedor,
        comprado_em: s.compradoEm,
      },
      p_account: accountId,
      p_partner: partnerId,
    }),
  );
}

/** Dados do carretel que não mexem no saldo (o saldo só muda por movimento). */
export async function updateSpool(s: Spool): Promise<void> {
  const patch = { marca: s.marca, material: s.material, cor: s.cor.trim(), cor_hex: s.corHex, fornecedor: s.fornecedor, ativo: s.ativo };
  if (!supabase)
    return withCosts((d) => {
      const cur = d.spools.find((x) => x.id === s.id);
      if (cur) Object.assign(cur, { marca: s.marca, material: s.material, cor: s.cor.trim(), corHex: s.corHex, fornecedor: s.fornecedor, ativo: s.ativo });
    });
  check(await supabase.from("filament_spools").update(patch).eq("id", s.id));
}

/** Novo insumo (com quantidade inicial como entrada) ou edição dos dados (sem mexer na quantidade). */
export async function saveSupply(s: Supply, isNew: boolean, initial?: { quantidade: number; custoCents: number | null; accountId: string | null; partnerId: string | null }): Promise<void> {
  const row = { nome: s.nome.trim(), unidade: s.unidade.trim() || "un", custo_unitario: s.custoUnitCents / 100, estoque_minimo: s.estoqueMinimo, ativo: s.ativo };
  if (!supabase)
    return withCosts((d) => {
      if (!isNew) {
        const cur = d.supplies.find((x) => x.id === s.id);
        if (cur) Object.assign(cur, { nome: row.nome, unidade: row.unidade, custoUnitCents: s.custoUnitCents, estoqueMinimo: s.estoqueMinimo, ativo: s.ativo });
        return;
      }
      const sup: Supply = { ...s, id: newId(), quantidade: 0, nome: row.nome, unidade: row.unidade };
      d.supplies.push(sup);
      if (initial && initial.quantidade > 0)
        applyMovementLocal(d, { tipo: "entrada", supplyId: sup.id, quantidade: initial.quantidade, custoCents: initial.custoCents, accountId: initial.accountId, partnerId: initial.partnerId, motivo: "Cadastro do insumo" });
    });
  if (!isNew) {
    check(await supabase.from("supplies").update(row).eq("id", s.id));
    return;
  }
  const created = check(await supabase.from("supplies").insert({ ...row, quantidade: 0 }).select("id").single()) as Row;
  if (initial && initial.quantidade > 0)
    await addMovement({ tipo: "entrada", supplyId: created.id, quantidade: initial.quantidade, custoCents: initial.custoCents, accountId: initial.accountId, partnerId: initial.partnerId, motivo: "Cadastro do insumo" });
}

export async function addMovement(m: MovementInput): Promise<void> {
  if (!supabase) return withCosts((d) => void applyMovementLocal(d, m));
  check(
    await supabase.from("stock_movements").insert({
      tipo: m.tipo,
      spool_id: m.spoolId ?? null,
      supply_id: m.supplyId ?? null,
      quantidade: m.quantidade,
      custo: m.custoCents == null ? null : fromCents(m.custoCents),
      motivo: m.motivo?.slice(0, 300) || null,
      account_id: m.accountId ?? null,
      partner_id: m.partnerId ?? null,
      order_ref: m.orderRef ?? null,
    }),
  );
}

export async function loadMovements(filter: { spoolId?: string; supplyId?: string; limit?: number } = {}): Promise<StockMovement[]> {
  const limit = filter.limit ?? 200;
  if (!supabase) {
    return loadCostsLocal()
      .movements.filter((m) => (!filter.spoolId || m.spoolId === filter.spoolId) && (!filter.supplyId || m.supplyId === filter.supplyId))
      .slice(0, limit);
  }
  let q = supabase.from("stock_movements").select("*").order("created_at", { ascending: false }).limit(limit);
  if (filter.spoolId) q = q.eq("spool_id", filter.spoolId);
  if (filter.supplyId) q = q.eq("supply_id", filter.supplyId);
  return (check(await q) as Row[]).map(movementFrom);
}

export async function loadStockAlerts(): Promise<StockAlert[]> {
  if (!supabase) return alertsLocal(loadCostsLocal());
  return (check(await supabase.from("stock_alerts").select("*")) as Row[]).map((r) => ({
    tipo: r.tipo,
    id: r.id,
    nome: r.nome,
    restante: num(r.restante),
    unidade: r.unidade,
    limite: num(r.limite),
    corHex: r.cor_hex,
  }));
}

/** Cores que a loja pode oferecer (carretel ativo acima do alerta). Público. configured=false: sem estoque cadastrado. */
export interface AvailableColors {
  configured: boolean;
  colors: { cor: string; hex: string }[];
}
export async function fetchAvailableColors(): Promise<AvailableColors> {
  if (!supabase) {
    const d = loadCostsLocal();
    const seen = new Map<string, { cor: string; hex: string; g: number }>();
    for (const s of d.spools) {
      if (!s.ativo || s.pesoRestanteG <= d.settings.alertaCarretelG) continue;
      const k = s.cor.trim().toLowerCase();
      const cur = seen.get(k);
      if (!cur || s.pesoRestanteG > cur.g) seen.set(k, { cor: s.cor.trim(), hex: s.corHex, g: s.pesoRestanteG });
    }
    return { configured: d.spools.some((s) => s.ativo), colors: [...seen.values()].map(({ cor, hex }) => ({ cor, hex })).sort((a, b) => a.cor.localeCompare(b.cor)) };
  }
  const { data, error } = await supabase.rpc("available_colors");
  if (error || !data) return { configured: false, colors: [] }; // sem a 013: a loja mostra as cores do produto
  return data as AvailableColors;
}

// ---------------------------------------------------------------------------------------------
// Fichas de custo
// ---------------------------------------------------------------------------------------------
const sheetFrom = (r: Row): CostSheet => ({
  pesoG: num(r.peso_g),
  tempoH: num(r.tempo_h),
  purgaG: num(r.purga_g),
  pecas: num(r.pecas) || 1,
  acabamentoMin: num(r.acabamento_min),
  corPadrao: r.cor_padrao ?? null,
  fixas: (r.fixas ?? []).map((f: Row) => ({ cor: String(f.cor ?? ""), pesoG: num(f.peso_g) })),
  insumos: (r.insumos ?? []).map((i: Row) => ({ supplyId: String(i.supply_id), quantidade: num(i.quantidade) })),
});

export async function loadProductCosts(): Promise<Record<string, CostSheet>> {
  if (!supabase) return loadCostsLocal().productCosts;
  const rows = check(await supabase.from("product_costs").select("*")) as Row[];
  return Object.fromEntries(rows.map((r) => [r.product_id, sheetFrom(r)]));
}

export async function saveProductCost(productId: string, s: CostSheet): Promise<void> {
  if (!supabase) return withCosts((d) => void (d.productCosts[productId] = s));
  check(
    await supabase.from("product_costs").upsert({
      product_id: productId,
      peso_g: s.pesoG,
      tempo_h: s.tempoH,
      purga_g: s.purgaG,
      pecas: Math.max(1, Math.floor(s.pecas) || 1),
      acabamento_min: s.acabamentoMin,
      cor_padrao: s.corPadrao?.trim() || null,
      fixas: s.fixas.filter((f) => f.cor.trim() && f.pesoG > 0).map((f) => ({ cor: f.cor.trim(), peso_g: f.pesoG })),
      insumos: s.insumos.filter((i) => i.supplyId && i.quantidade > 0).map((i) => ({ supply_id: i.supplyId, quantidade: i.quantidade })),
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// Orçamentos
// ---------------------------------------------------------------------------------------------
const inputsTo = (i: QuoteInputs): Row => ({
  modo: i.modo,
  peso_g: i.pesoG,
  tempo_h: i.tempoH,
  purga_g: i.purgaG,
  pecas: i.pecas,
  acabamento_min: i.acabamentoMin,
  filamentos: i.filamentos.map((f) => ({ spool_id: f.spoolId, gramas: f.gramas })),
  insumos: i.insumos.map((x) => ({ supply_id: x.supplyId, quantidade: x.quantidade })),
  ...(i.rapido && { rapido: i.rapido }),
});
const inputsFrom = (r: Row): QuoteInputs => ({
  modo: r.modo === "rapido" ? "rapido" : "preciso",
  pesoG: num(r.peso_g),
  tempoH: num(r.tempo_h),
  purgaG: num(r.purga_g),
  pecas: num(r.pecas) || 1,
  acabamentoMin: num(r.acabamento_min),
  filamentos: (r.filamentos ?? []).map((f: Row) => ({ spoolId: String(f.spool_id), gramas: num(f.gramas) })),
  insumos: (r.insumos ?? []).map((x: Row) => ({ supplyId: String(x.supply_id), quantidade: num(x.quantidade) })),
  ...(r.rapido && { rapido: r.rapido }),
});
const quoteFrom = (r: Row): Quote => ({
  id: r.id,
  cliente: r.cliente ?? "",
  telefone: r.telefone,
  titulo: r.titulo,
  quantidade: r.quantidade,
  canal: r.canal,
  precoUnitCents: toCents(r.preco_unitario),
  custoUnitCents: toCents(r.custo_unitario),
  inputs: inputsFrom(r.inputs ?? {}),
  resultado: r.resultado,
  validade: r.validade,
  status: r.status,
  saleId: r.sale_id,
  notes: r.notes,
  createdAt: r.created_at,
});

export async function loadQuotes(): Promise<Quote[]> {
  if (!supabase) return loadCostsLocal().quotes;
  return (check(await supabase.from("quotes").select("*").order("created_at", { ascending: false }).limit(300)) as Row[]).map(quoteFrom);
}

export type QuoteDraft = Omit<Quote, "id" | "createdAt" | "saleId"> & { id?: string };

export async function saveQuote(q: QuoteDraft): Promise<Quote> {
  if (!supabase)
    return withCosts((d) => {
      const cur = q.id ? d.quotes.find((x) => x.id === q.id) : undefined;
      if (cur) return Object.assign(cur, q);
      const created: Quote = { ...q, id: newId(), createdAt: new Date().toISOString(), saleId: null };
      d.quotes.unshift(created);
      return created;
    });
  const row = {
    cliente: q.cliente.trim().slice(0, 120),
    telefone: q.telefone?.replace(/\D/g, "").slice(0, 20) || null,
    titulo: q.titulo.trim().slice(0, 160),
    quantidade: q.quantidade,
    canal: q.canal,
    preco_unitario: fromCents(q.precoUnitCents),
    custo_unitario: fromCents(q.custoUnitCents),
    inputs: inputsTo(q.inputs),
    resultado: q.resultado,
    validade: q.validade,
    status: q.status,
    notes: q.notes?.slice(0, 1000) || null,
  };
  const res = q.id ? await supabase.from("quotes").update(row).eq("id", q.id).select("*").single() : await supabase.from("quotes").insert(row).select("*").single();
  return quoteFrom(check(res) as Row);
}

export async function setQuoteStatus(q: Quote, status: Quote["status"]): Promise<void> {
  if (!supabase) return withCosts((d) => void Object.assign(d.quotes.find((x) => x.id === q.id) ?? {}, { status }));
  check(await supabase.from("quotes").update({ status }).eq("id", q.id));
}

export async function deleteQuote(id: string): Promise<void> {
  if (!supabase) return withCosts((d) => void (d.quotes = d.quotes.filter((x) => x.id !== id)));
  check(await supabase.from("quotes").delete().eq("id", id));
}

/** Orçamento aprovado vira venda manual (central de pedidos). Ao entrar em produção, a baixa usa os carretéis do orçamento. */
export async function convertQuote(q: Quote, paid: boolean): Promise<string | null> {
  if (q.saleId) throw new Error("Esse orçamento já virou pedido.");
  const channel: ChannelSale["channel"] = q.canal === "b2b" || q.canal === "outro" ? q.canal : "direto";
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const externalId = `ORC-${stamp}-${q.id.replace(/-/g, "").slice(0, 4).toUpperCase()}`;
  const phone = q.telefone?.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "") || undefined;
  await upsertChannelSale({
    channel,
    externalId,
    soldAt: new Date().toISOString(),
    buyerName: q.cliente.trim() || null,
    items: [{ name: q.titulo.slice(0, 200), quantity: q.quantidade, unit_price: q.precoUnitCents / 100 }],
    grossCents: q.precoUnitCents * q.quantidade,
    feeCents: 0,
    shippingCents: 0,
    status: paid ? "paga" : "pendente",
    raw: { source: "orcamento", quote_id: q.id, ...(phone && { buyer_phone: phone }) },
    fulfillment: "novo",
  });
  if (!supabase) {
    const sale = loadFinanceLocal().sales.find((s) => s.channel === channel && s.externalId === externalId);
    withCosts((d) => void Object.assign(d.quotes.find((x) => x.id === q.id) ?? {}, { status: "aprovado", saleId: sale?.id ?? null }));
    return sale?.id ?? null;
  }
  const sale = check(await supabase.from("channel_sales").select("id").eq("channel", channel).eq("external_id", externalId).single()) as Row;
  check(await supabase.from("quotes").update({ status: "aprovado", sale_id: sale.id }).eq("id", q.id));
  return sale.id as string;
}

// ---------------------------------------------------------------------------------------------
// Custo real
// ---------------------------------------------------------------------------------------------
/** Tenta de novo a baixa de uma venda em produção (ex.: depois de cadastrar o carretel que faltava). */
export async function applyProduction(saleId: string): Promise<{ ok: boolean; issues: string[] }> {
  if (!supabase) {
    const s = applyProductionLocal(saleId);
    return { ok: !!s?.stockDeductedAt, issues: s?.stockIssue ? s.stockIssue.split(" · ") : [] };
  }
  const res = check(await supabase.rpc("apply_production", { p_sale_id: saleId })) as Row;
  return { ok: !!res?.ok || !!res?.already, issues: (res?.issues as string[]) ?? [] };
}
