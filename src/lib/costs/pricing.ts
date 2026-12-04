/**
 * Custo de produção e preço sugerido. Funções puras (sem import em tempo de execução) — testadas em tests/pricing.test.ts.
 * Dinheiro em CENTAVOS. A mesma conta de custo está em SQL (cost_unit_from_job, 013_custos_estoque.sql): mudou aqui, mude lá.
 *
 * Por unidade (peso/tempo/purga são da impressão inteira, que sai com `pecas` peças):
 *   gramas      = (peso + purga) / pecas
 *   filamento   = gramas × custo médio por kg das cores (ponderado pela divisão de peso) / 1000
 *   energia     = tempo/pecas × kW × tarifa
 *   máquina     = tempo/pecas × (preço da impressora / vida útil em horas + manutenção por hora)
 *   falha       = falha% × (filamento + energia + máquina)       — peça perdida gasta material e máquina
 *   mão de obra = acabamento (min por peça) / 60 × valor da hora
 *   insumos     = Σ custo unitário × quantidade (por peça)
 * Cada linha é arredondada para centavo; o custo unitário é a soma das linhas; o lote é unitário × quantidade.
 *
 * Preço sugerido no canal = custo / (1 − taxa% − margem%) + tarifa fixa  (arredondado para cima, em centavos).
 */
import type { Channel } from "../finance/types";

export interface CostSettings {
  energiaTarifaKwhCents: number; // R$/kWh
  consumoKw: number; // kW médio da impressora imprimindo
  impressoraPrecoCents: number;
  impressoraVidaHoras: number;
  manutencaoHoraCents: number;
  maoObraHoraCents: number;
  falhaPct: number;
  margemPadraoPct: number;
  alertaCarretelG: number; // carretel abaixo disso: alerta e a cor some da loja
  filamentoKgPadraoCents: number; // custo por kg quando não há carretel da cor
  fatorCasca: number; // modo rápido: fração do volume que é parede/topo/fundo (0–1)
  vazaoGH: number; // modo rápido: gramas por hora impressas
  b2bMargens: { min: number; margemPct: number }[]; // faixas de quantidade do B2B
}

export const DEFAULT_SETTINGS: CostSettings = {
  energiaTarifaKwhCents: 100,
  consumoKw: 0.1,
  impressoraPrecoCents: 400000,
  impressoraVidaHoras: 5000,
  manutencaoHoraCents: 30,
  maoObraHoraCents: 3000,
  falhaPct: 10,
  margemPadraoPct: 50,
  alertaCarretelG: 150,
  filamentoKgPadraoCents: 11000,
  fatorCasca: 0.25,
  vazaoGH: 15,
  b2bMargens: [
    { min: 10, margemPct: 45 },
    { min: 50, margemPct: 40 },
    { min: 100, margemPct: 35 },
    { min: 200, margemPct: 30 },
  ],
};

export interface ChannelFee {
  id: string;
  canal: Channel;
  nome: string;
  percentual: number;
  tarifaFixaCents: number;
  /** Faixa de preço do item em que a taxa vale: [min, max). null = sem limite. */
  precoMinCents: number | null;
  precoMaxCents: number | null;
  ativo: boolean;
}

export interface JobInput {
  pesoG: number; // peso da impressão inteira (fatiador)
  tempoH: number; // tempo da impressão inteira
  purgaG: number; // purga/torre de troca de cor da impressão inteira
  pecas: number; // peças que saem na impressão
  acabamentoMin: number; // minutos de acabamento POR PEÇA
  /** Divisão do filamento entre cores/carretéis: o peso de cada um só vale como proporção. Vazio = custo padrão. */
  filamentos: { gramas: number; custoKgCents: number }[];
  /** Insumos POR PEÇA. */
  insumos: { custoUnitCents: number; quantidade: number }[];
}

export interface CostBreakdown {
  filamentoCents: number;
  energiaCents: number;
  maquinaCents: number;
  falhaCents: number;
  maoObraCents: number;
  insumosCents: number;
  unitCents: number;
  lotCents: number;
  quantidade: number;
  gramasPorPeca: number;
  horasPorPeca: number;
}

const num = (n: unknown, min = 0) => {
  const v = Number(n);
  return Number.isFinite(v) && v > min ? v : min;
};

/** Custo médio por kg ponderado pela divisão de peso (cores sem peso informado contam por igual). */
export function blendedKgCents(filamentos: JobInput["filamentos"], fallbackCents: number): number {
  const valid = filamentos.filter((f) => Number.isFinite(f.custoKgCents) && f.custoKgCents >= 0);
  if (!valid.length) return fallbackCents;
  const total = valid.reduce((s, f) => s + num(f.gramas), 0);
  if (total <= 0) return valid.reduce((s, f) => s + f.custoKgCents, 0) / valid.length;
  return valid.reduce((s, f) => s + (num(f.gramas) / total) * f.custoKgCents, 0);
}

export function costBreakdown(job: JobInput, s: CostSettings, quantidade = 1): CostBreakdown {
  const pecas = Math.max(1, Math.floor(num(job.pecas, 0)) || 1);
  const qtd = Math.max(1, Math.floor(num(quantidade, 0)) || 1);
  const gramas = (num(job.pesoG) + num(job.purgaG)) / pecas;
  const horas = num(job.tempoH) / pecas;
  const vida = num(s.impressoraVidaHoras) || 1;

  const filamentoCents = Math.round((gramas * blendedKgCents(job.filamentos, s.filamentoKgPadraoCents)) / 1000);
  const energiaCents = Math.round(horas * num(s.consumoKw) * num(s.energiaTarifaKwhCents));
  const maquinaCents = Math.round(horas * (num(s.impressoraPrecoCents) / vida + num(s.manutencaoHoraCents)));
  const falhaCents = Math.round((num(s.falhaPct) / 100) * (filamentoCents + energiaCents + maquinaCents));
  const maoObraCents = Math.round((num(job.acabamentoMin) / 60) * num(s.maoObraHoraCents));
  const insumosCents = Math.round(job.insumos.reduce((sum, i) => sum + num(i.custoUnitCents) * num(i.quantidade), 0));
  const unitCents = filamentoCents + energiaCents + maquinaCents + falhaCents + maoObraCents + insumosCents;
  return {
    filamentoCents,
    energiaCents,
    maquinaCents,
    falhaCents,
    maoObraCents,
    insumosCents,
    unitCents,
    lotCents: unitCents * qtd,
    quantidade: qtd,
    gramasPorPeca: Math.round(gramas * 10) / 10,
    horasPorPeca: Math.round(horas * 1000) / 1000,
  };
}

// ---------------------------------------------------------------------------------------------
// Taxas por canal
// ---------------------------------------------------------------------------------------------

export interface FeeRule {
  percentual: number;
  tarifaFixaCents: number;
  fee?: ChannelFee;
}
const NO_FEE: FeeRule = { percentual: 0, tarifaFixaCents: 0 };

const inRange = (f: ChannelFee, price: number) =>
  (f.precoMinCents == null || price >= f.precoMinCents) && (f.precoMaxCents == null || price < f.precoMaxCents);

/** Taxa que vale para um preço: entre as ativas do canal que cobrem o preço, a com faixa (mais específica) ganha da sem faixa. */
export function feeFor(fees: ChannelFee[], canal: Channel, priceCents: number): FeeRule {
  const hits = fees
    .filter((f) => f.ativo && f.canal === canal && inRange(f, priceCents))
    .sort((a, b) => Number(b.precoMinCents != null || b.precoMaxCents != null) - Number(a.precoMinCents != null || a.precoMaxCents != null));
  const f = hits[0];
  return f ? { percentual: f.percentual, tarifaFixaCents: f.tarifaFixaCents, fee: f } : NO_FEE;
}

/** custo / (1 − taxa − margem) + fixa. null quando taxa + margem ≥ 100%. */
export function priceWith(costCents: number, rule: FeeRule, margemPct: number): number | null {
  const denom = 1 - rule.percentual / 100 - margemPct / 100;
  if (denom <= 0) return null;
  return Math.ceil(costCents / denom + rule.tarifaFixaCents - 1e-9);
}

/**
 * Preço sugerido no canal. Com faixas de preço (ex.: tarifa fixa do Mercado Livre abaixo de R$ 79), a taxa depende do
 * próprio preço: tenta cada regra e fica com a primeira cujo resultado cai dentro da faixa dela. Se nenhuma fecha
 * (resultado pula a fronteira), usa o maior preço calculado — o lado seguro.
 */
export function suggestedPrice(costCents: number, fees: ChannelFee[], canal: Channel, margemPct: number): { priceCents: number | null; rule: FeeRule } {
  const rules = fees.filter((f) => f.ativo && f.canal === canal).sort((a, b) => (a.precoMinCents ?? 0) - (b.precoMinCents ?? 0));
  if (!rules.length) return { priceCents: priceWith(costCents, NO_FEE, margemPct), rule: NO_FEE };
  let worst: { priceCents: number; rule: FeeRule } | null = null;
  for (const f of rules) {
    const rule: FeeRule = { percentual: f.percentual, tarifaFixaCents: f.tarifaFixaCents, fee: f };
    const p = priceWith(costCents, rule, margemPct);
    if (p == null) continue;
    const effective = feeFor(fees, canal, p);
    if (inRange(f, p) && effective.fee?.id === f.id) return { priceCents: p, rule };
    if (!worst || p > worst.priceCents) worst = { priceCents: p, rule: feeFor(fees, canal, p) };
  }
  return worst ?? { priceCents: null, rule: rules[0] ? feeFor(fees, canal, 0) : NO_FEE };
}

export interface Profit {
  feesCents: number;
  profitCents: number;
  marginPct: number;
}

/** Lucro de cobrar `priceCents` por peça no canal: preço − taxas (percentual + fixa) − custo. */
export function profitAt(priceCents: number, costCents: number, fees: ChannelFee[], canal: Channel): Profit {
  const rule = feeFor(fees, canal, priceCents);
  const feesCents = Math.round((priceCents * rule.percentual) / 100) + rule.tarifaFixaCents;
  const profitCents = priceCents - feesCents - costCents;
  return { feesCents, profitCents, marginPct: priceCents > 0 ? (profitCents / priceCents) * 100 : 0 };
}

/** Preço unitário por faixa de quantidade do B2B (canal "b2b", margens das configurações). */
export function b2bTiers(unitCostCents: number, s: CostSettings, fees: ChannelFee[]): { min: number; margemPct: number; priceCents: number | null }[] {
  return [...s.b2bMargens]
    .sort((a, b) => a.min - b.min)
    .map((t) => ({ min: t.min, margemPct: t.margemPct, priceCents: suggestedPrice(unitCostCents, fees, "b2b", t.margemPct).priceCents }));
}

// ---------------------------------------------------------------------------------------------
// Modo rápido: estimativa pelo tamanho
// ---------------------------------------------------------------------------------------------

export type Material = "PLA" | "PETG" | "TPU" | "ABS";
export const MATERIALS: Material[] = ["PLA", "PETG", "TPU", "ABS"];
/** g/cm³ (valores típicos de fabricante). */
export const DENSITY: Record<Material, number> = { PLA: 1.24, PETG: 1.27, TPU: 1.21, ABS: 1.04 };

export interface QuickInput {
  larguraCm: number;
  alturaCm: number;
  profundidadeCm: number;
  infillPct: number;
  material: Material;
}

/**
 * Peso ≈ volume da caixa × densidade × (casca + (1 − casca) × preenchimento). Tempo ≈ peso / vazão.
 * Usa a caixa que envolve a peça, então tende a superestimar peças vazadas: é só estimativa — confirme no fatiador.
 */
export function quickEstimate(q: QuickInput, s: CostSettings): { pesoG: number; tempoH: number } {
  const vol = num(q.larguraCm) * num(q.alturaCm) * num(q.profundidadeCm);
  const casca = Math.min(1, num(s.fatorCasca));
  const infill = Math.min(100, num(q.infillPct)) / 100;
  const pesoG = Math.round(vol * (DENSITY[q.material] ?? DENSITY.PLA) * (casca + (1 - casca) * infill) * 10) / 10;
  const tempoH = Math.round((pesoG / (num(s.vazaoGH) || 1)) * 100) / 100;
  return { pesoG, tempoH };
}
