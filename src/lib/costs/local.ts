/**
 * Modo local de custos/estoque/orçamentos: localStorage, com as mesmas regras dos triggers da 013
 * (saldo só por movimento e nunca negativo, compra vira despesa, baixa ao entrar em produção).
 * Mudou a regra no SQL, mude aqui também.
 */
import { products as catalogProducts } from "../../data/catalog";
import type { Order, Product } from "../../types";
import { loadLocal as loadFinanceLocal, newId, saveLocal as saveFinanceLocal } from "../finance/local";
import { todayPV } from "../finance/money";
import type { ChannelSale } from "../finance/types";
import { DEFAULT_SETTINGS, type ChannelFee, type CostSettings } from "./pricing";
import { needFromSheet, planDeduction, sheetIsFilled, type CostSheet, type Need } from "./stock";
import type { MovementInput, Quote, Spool, StockAlert, StockMovement, Supply } from "./types";

const KEY = "alinaka-custos-local";

export interface CostsData {
  settings: CostSettings;
  fees: ChannelFee[];
  spools: Spool[];
  supplies: Supply[];
  movements: StockMovement[];
  productCosts: Record<string, CostSheet>;
  quotes: Quote[];
}

const fee = (canal: ChannelFee["canal"], nome: string, percentual: number, fixa: number, min: number | null = null, max: number | null = null): ChannelFee => ({
  id: newId(),
  canal,
  nome,
  percentual,
  tarifaFixaCents: fixa,
  precoMinCents: min,
  precoMaxCents: max,
  ativo: true,
});

/** Mesmos valores de referência do seed da 013. */
export const SEED_FEES = (): ChannelFee[] => [
  fee("site", "Mercado Pago (cartão/Pix)", 4.99, 0),
  fee("mercadolivre", "Clássico — até R$ 29", 13, 625, null, 2900),
  fee("mercadolivre", "Clássico — R$ 29 a R$ 50", 13, 650, 2900, 5000),
  fee("mercadolivre", "Clássico — R$ 50 a R$ 79", 13, 675, 5000, 7900),
  fee("mercadolivre", "Clássico — a partir de R$ 79", 13, 0, 7900, null),
  fee("shopee", "Comissão + frete grátis", 20, 400),
  fee("tiktok", "Comissão TikTok Shop", 6, 400),
  fee("direto", "Direto / WhatsApp", 0, 0),
  fee("b2b", "B2B", 0, 0),
];

export function loadCostsLocal(): CostsData {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) {
      const d = JSON.parse(saved) as CostsData;
      return { ...d, settings: { ...DEFAULT_SETTINGS, ...d.settings } };
    }
  } catch {
    /* começa do zero */
  }
  return { settings: { ...DEFAULT_SETTINGS }, fees: SEED_FEES(), spools: [], supplies: [], movements: [], productCosts: {}, quotes: [] };
}

export function saveCostsLocal(d: CostsData) {
  localStorage.setItem(KEY, JSON.stringify(d));
}

export function withCosts<T>(fn: (d: CostsData) => T): T {
  const d = loadCostsLocal();
  const out = fn(d);
  saveCostsLocal(d);
  return out;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const spoolName = (s: Spool) => `${s.material} ${s.cor}${s.marca ? ` (${s.marca})` : ""}`;

/** Espelho de stock_movement_apply: confere o saldo, aplica e lança a compra no financeiro. */
export function applyMovementLocal(d: CostsData, m: MovementInput, opts: { registering?: boolean } = {}): StockMovement {
  const delta = m.tipo === "entrada" || m.tipo === "ajuste" ? m.quantidade : -m.quantidade;
  if (m.tipo === "ajuste" ? m.quantidade === 0 : !(m.quantidade > 0)) throw new Error("Quantidade inválida.");
  const spool = m.spoolId ? d.spools.find((s) => s.id === m.spoolId) : undefined;
  const supply = m.supplyId ? d.supplies.find((s) => s.id === m.supplyId) : undefined;
  if (!spool && !supply) throw new Error(m.spoolId ? "Carretel não encontrado." : "Insumo não encontrado.");
  const have = spool ? spool.pesoRestanteG : supply!.quantidade;
  const unit = spool ? "g" : supply!.unidade;
  const name = spool ? spoolName(spool) : supply!.nome;
  if (!opts.registering) {
    if (have + delta < 0) throw new Error(`Estoque insuficiente: ${name} tem ${have} ${unit} e a saída é de ${Math.abs(delta)} ${unit}.`);
    if (spool) spool.pesoRestanteG = r1(spool.pesoRestanteG + delta);
    else supply!.quantidade = Math.round((supply!.quantidade + delta) * 100) / 100;
  }
  const mov: StockMovement = {
    id: newId(),
    tipo: m.tipo,
    spoolId: m.spoolId ?? null,
    supplyId: m.supplyId ?? null,
    quantidade: m.quantidade,
    custoCents: m.custoCents ?? null,
    motivo: m.motivo ?? null,
    orderRef: m.orderRef ?? null,
    createdAt: new Date().toISOString(),
  };
  d.movements.unshift(mov);
  if (m.tipo === "entrada" && (m.custoCents ?? 0) > 0) {
    const fin = loadFinanceLocal();
    const cat = fin.categories.find((c) => c.kind === "custo_produto" && c.active && c.name.toLowerCase().startsWith(spool ? "filamento" : "insumos"));
    const personal = !m.accountId && !!m.partnerId;
    fin.transactions.push({
      id: newId(),
      createdAt: mov.createdAt,
      date: todayPV(),
      type: "despesa",
      status: "realizado",
      dueDate: null,
      amountCents: m.custoCents!,
      accountId: m.accountId ?? null,
      toAccountId: null,
      categoryId: cat?.id ?? null,
      partnerId: personal ? m.partnerId! : null,
      paidByPartnerPersonal: personal,
      description: `Compra: ${name} — ${m.quantidade} ${unit}`.slice(0, 300),
      channel: null,
      orderRef: null,
      source: "manual",
      externalId: `estoque:${mov.id}`,
      recurrenceId: null,
      attachmentPath: null,
    });
    saveFinanceLocal(fin);
  }
  return mov;
}

export function alertsLocal(d: CostsData): StockAlert[] {
  return [
    ...d.spools
      .filter((s) => s.ativo && s.pesoRestanteG < d.settings.alertaCarretelG)
      .map((s): StockAlert => ({ tipo: "carretel", id: s.id, nome: spoolName(s), restante: s.pesoRestanteG, unidade: "g", limite: d.settings.alertaCarretelG, corHex: s.corHex })),
    ...d.supplies
      .filter((u) => u.ativo && u.estoqueMinimo > 0 && u.quantidade < u.estoqueMinimo)
      .map((u): StockAlert => ({ tipo: "insumo", id: u.id, nome: u.nome, restante: u.quantidade, unidade: u.unidade, limite: u.estoqueMinimo, corHex: null })),
  ];
}

function localProducts(): Product[] {
  try {
    const saved = localStorage.getItem("alinaka-produtos-local"); // mesmo do src/lib/api.ts
    if (saved) return JSON.parse(saved);
  } catch {
    /* catálogo */
  }
  return catalogProducts;
}

function localOrder(code: string): Order | undefined {
  try {
    return (JSON.parse(localStorage.getItem("alinaka-pedidos-local") ?? "[]") as Order[]).find((o) => o.code === code);
  } catch {
    return undefined;
  }
}

/** Espelho de apply_production (013). Retorna a venda atualizada. */
export function applyProductionLocal(saleId: string): ChannelSale | null {
  const fin = loadFinanceLocal();
  const sale = fin.sales.find((s) => s.id === saleId);
  if (!sale || sale.stockDeductedAt) return sale ?? null;
  const d = loadCostsLocal();
  const cfg = d.settings;
  const issues: string[] = [];
  const needs: Need[] = [];
  let hours = 0;
  let maoObra = 0;
  let extraFil = 0;
  let anySheet = false;
  let partial = false;

  const quoteId = sale.raw?.quote_id as string | undefined;
  const quote = quoteId ? d.quotes.find((q) => q.id === quoteId) : undefined;
  if (quote) {
    const i = quote.inputs;
    const pecas = Math.max(1, Math.floor(i.pecas) || 1);
    const perUnit = (i.pesoG + i.purgaG) / pecas;
    hours = (i.tempoH / pecas) * quote.quantidade;
    maoObra = (i.acabamentoMin / 60) * cfg.maoObraHoraCents * quote.quantidade;
    // carretel escolhido sem peso = divisão por igual
    const fils = i.filamentos.some((f) => f.gramas > 0) ? i.filamentos.filter((f) => f.gramas > 0) : i.filamentos.map((f) => ({ ...f, gramas: 1 }));
    const sum = fils.reduce((s, f) => s + f.gramas, 0);
    if (!sum && perUnit > 0) {
      issues.push(`${quote.titulo}: orçamento sem carretel escolhido`);
      extraFil = (perUnit * quote.quantidade * cfg.filamentoKgPadraoCents) / 1000;
    }
    needs.push({
      label: quote.titulo,
      filamentos: sum ? fils.map((f) => ({ spoolId: f.spoolId, gramas: r1((perUnit * quote.quantidade * f.gramas) / sum) })) : [],
      insumos: i.insumos.filter((x) => x.quantidade > 0).map((x) => ({ supplyId: x.supplyId, quantidade: x.quantidade * quote.quantidade })),
    });
  } else {
    const order = sale.channel === "site" ? localOrder(sale.externalId) : undefined;
    const items = order
      ? order.items.map((it) => ({ productId: it.productId as string | null, name: it.name, qty: it.quantity, color: it.customization?.color ?? null }))
      : sale.items.map((it) => ({ productId: ((it as unknown as { product_id?: string }).product_id ?? null) as string | null, name: it.name, qty: it.quantity, color: null }));
    const prods = localProducts();
    for (const it of items) {
      const pid = it.productId ?? prods.find((p) => p.name.trim().toLowerCase() === it.name.trim().toLowerCase())?.id ?? null;
      const sheet = pid ? d.productCosts[pid] : undefined;
      if (!sheetIsFilled(sheet)) {
        partial = true;
        issues.push(`${it.name}: sem ficha de custo`);
        continue;
      }
      anySheet = true;
      const pecas = Math.max(1, Math.floor(sheet.pecas) || 1);
      hours += (sheet.tempoH / pecas) * it.qty;
      maoObra += (sheet.acabamentoMin / 60) * cfg.maoObraHoraCents * it.qty;
      needs.push(needFromSheet(it.name, sheet, Math.max(1, it.qty), it.color));
    }
  }

  const spools = d.spools.map((s) => ({ id: s.id, cor: s.cor, material: s.material, pesoRestanteG: s.pesoRestanteG, custoKgCents: s.custoKgCents, ativo: s.ativo }));
  const supplies = d.supplies.map((s) => ({ id: s.id, nome: s.nome, quantidade: s.quantidade, custoUnitCents: s.custoUnitCents }));
  const plan = planDeduction(needs, spools, supplies);
  issues.push(...plan.issues);

  // O que não entrou no plano (faltou material) é estimado pelo custo médio da cor (ou o padrão), como o SQL
  let estFil = extraFil;
  let estIns = 0;
  const plannedG = new Map<string, number>();
  for (const m of plan.moves) if (m.spoolId) plannedG.set(m.label, (plannedG.get(m.label) ?? 0) + m.quantidade);
  for (const n of needs) {
    const needG = n.filamentos.reduce((s, f) => s + f.gramas, 0);
    const missing = r1(needG - (plannedG.get(n.label) ?? 0));
    if (missing > 0) {
      const f = n.filamentos.find((x) => x.cor || x.spoolId);
      const pool = d.spools.filter((s) => s.ativo && (f?.spoolId ? s.id === f.spoolId : s.cor.trim().toLowerCase() === (f?.cor ?? "").trim().toLowerCase()));
      const kg = pool.length ? pool.reduce((s, x) => s + x.custoKgCents, 0) / pool.length : cfg.filamentoKgPadraoCents;
      estFil += (missing * kg) / 1000;
    }
    for (const i of n.insumos) {
      const done = plan.moves.some((m) => m.label === n.label && m.supplyId === i.supplyId);
      const s = d.supplies.find((x) => x.id === i.supplyId);
      if (!done && s) estIns += i.quantidade * s.custoUnitCents;
    }
  }

  const fil = plan.filamentoCents + estFil;
  const ins = plan.insumosCents + estIns;
  const ene = hours * cfg.consumoKw * cfg.energiaTarifaKwhCents;
  const maq = hours * (cfg.impressoraPrecoCents / (cfg.impressoraVidaHoras || 1) + cfg.manutencaoHoraCents);
  const falha = (cfg.falhaPct / 100) * (fil + ene + maq);
  const total = Math.round(fil + ene + maq + falha + maoObra + ins);

  if (!plan.short) {
    const ref = `${sale.channel}:${sale.externalId}`;
    for (const m of plan.moves) {
      applyMovementLocal(d, { tipo: "consumo", spoolId: m.spoolId, supplyId: m.supplyId, quantidade: m.quantidade, custoCents: m.custoCents, motivo: `Produção: ${m.label}`.slice(0, 300), orderRef: ref });
    }
    saveCostsLocal(d);
  }
  sale.productionCents = anySheet || quote ? total : null;
  sale.productionDetail = {
    filamentoCents: Math.round(fil),
    energiaCents: Math.round(ene),
    maquinaCents: Math.round(maq),
    falhaCents: Math.round(falha),
    maoObraCents: Math.round(maoObra),
    insumosCents: Math.round(ins),
    estimado: plan.short,
    parcial: partial,
  };
  sale.stockIssue = issues.length ? issues.join(" · ").slice(0, 1000) : null;
  sale.stockDeductedAt = plan.short ? null : new Date().toISOString();
  saveFinanceLocal(fin);
  return sale;
}
