/**
 * Baixa de estoque: quanto sai de cada carretel/insumo. Funções puras — testadas em tests/stock.test.ts.
 * Espelho de stock_plan / apply_production (013_custos_estoque.sql): mudou aqui, mude lá.
 *
 * Regras:
 * - Necessidade com carretel escolhido (orçamento): sai daquele carretel.
 * - Necessidade por cor (ficha do produto): carretéis ativos da cor (e do material, se informado), do que tem MAIS
 *   peso para o que tem menos — só divide entre carretéis se nenhum sozinho der conta.
 * - Faltou material (short): quem chama não baixa nada; o pedido fica com o aviso e dá para tentar de novo.
 *   Falta de dado (sem ficha, sem cor, carretel apagado) não trava: baixa o resto e deixa o aviso.
 * - Gramas arredondadas para 0,1 g; insumos na unidade deles.
 */
export interface SpoolLite {
  id: string;
  cor: string;
  material: string;
  pesoRestanteG: number;
  custoKgCents: number;
  ativo: boolean;
}
export interface SupplyLite {
  id: string;
  nome: string;
  quantidade: number;
  custoUnitCents: number;
}

export interface FilamentNeed {
  spoolId?: string | null;
  cor?: string | null;
  material?: string | null;
  gramas: number;
}
export interface Need {
  label: string;
  filamentos: FilamentNeed[];
  insumos: { supplyId: string; quantidade: number }[];
}

export interface Move {
  spoolId?: string;
  supplyId?: string;
  quantidade: number;
  custoCents: number;
  label: string;
}

export interface Plan {
  moves: Move[];
  issues: string[];
  /** Faltou material em algum item. */
  short: boolean;
  filamentoCents: number;
  insumosCents: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
const fmtG = (g: number) => `${r1(g).toLocaleString("pt-BR")} g`;

export function planDeduction(needs: Need[], spools: SpoolLite[], supplies: SupplyLite[]): Plan {
  const left = new Map(spools.map((s) => [s.id, s.pesoRestanteG]));
  const supplyLeft = new Map(supplies.map((s) => [s.id, s.quantidade]));
  const moves: Move[] = [];
  const issues: string[] = [];
  let short = false;

  const take = (spool: SpoolLite, g: number, label: string) => {
    left.set(spool.id, r1((left.get(spool.id) ?? 0) - g));
    const prev = moves.find((m) => m.spoolId === spool.id && m.label === label);
    if (prev) {
      prev.quantidade = r1(prev.quantidade + g);
      prev.custoCents = Math.round((prev.quantidade * spool.custoKgCents) / 1000);
    } else moves.push({ spoolId: spool.id, quantidade: r1(g), custoCents: Math.round((r1(g) * spool.custoKgCents) / 1000), label });
  };

  for (const need of needs) {
    for (const f of need.filamentos) {
      const g = r1(f.gramas);
      if (!(g > 0)) continue;
      if (f.spoolId) {
        const s = spools.find((x) => x.id === f.spoolId && x.ativo);
        if (!s) {
          issues.push(`${need.label}: carretel escolhido não existe mais ou está inativo`);
          continue;
        }
        const have = left.get(s.id) ?? 0;
        if (have < g) (short = true), issues.push(`${need.label}: carretel ${s.cor} (${s.material}) tem ${fmtG(have)}, precisa de ${fmtG(g)}`);
        else take(s, g, need.label);
        continue;
      }
      if (!f.cor?.trim()) {
        issues.push(`${need.label}: sem cor definida para ${fmtG(g)} de filamento`);
        continue;
      }
      const pool = spools
        .filter((s) => s.ativo && same(s.cor, f.cor) && (!f.material || same(s.material, f.material)))
        .sort((a, b) => (left.get(b.id) ?? 0) - (left.get(a.id) ?? 0));
      const total = r1(pool.reduce((sum, s) => sum + Math.max(0, left.get(s.id) ?? 0), 0));
      if (total < g) {
        short = true;
        issues.push(`${need.label}: ${f.cor}${f.material ? ` (${f.material})` : ""} tem ${fmtG(total)} em estoque, precisa de ${fmtG(g)}`);
        continue;
      }
      let rest = g;
      for (const s of pool) {
        if (rest <= 0) break;
        const part = r1(Math.min(rest, left.get(s.id) ?? 0));
        if (part <= 0) continue;
        take(s, part, need.label);
        rest = r1(rest - part);
      }
    }
    for (const i of need.insumos) {
      if (!(i.quantidade > 0)) continue;
      const s = supplies.find((x) => x.id === i.supplyId);
      if (!s) {
        issues.push(`${need.label}: insumo não existe mais`);
        continue;
      }
      const have = supplyLeft.get(s.id) ?? 0;
      if (have < i.quantidade) {
        short = true;
        issues.push(`${need.label}: ${s.nome} tem ${have}, precisa de ${i.quantidade}`);
        continue;
      }
      supplyLeft.set(s.id, have - i.quantidade);
      moves.push({ supplyId: s.id, quantidade: i.quantidade, custoCents: Math.round(i.quantidade * s.custoUnitCents), label: need.label });
    }
  }
  return {
    moves,
    issues,
    short,
    filamentoCents: moves.filter((m) => m.spoolId).reduce((s, m) => s + m.custoCents, 0),
    insumosCents: moves.filter((m) => m.supplyId).reduce((s, m) => s + m.custoCents, 0),
  };
}

/** Ficha de custo do produto (product_costs). */
export interface CostSheet {
  pesoG: number;
  tempoH: number;
  purgaG: number;
  pecas: number;
  acabamentoMin: number;
  /** Cor usada quando o pedido não diz (ex.: venda de marketplace). */
  corPadrao: string | null;
  /** Partes em cor fixa (ex.: rodas pretas). O resto do peso sai na cor escolhida pelo cliente. */
  fixas: { cor: string; pesoG: number }[];
  /** Insumos por peça. */
  insumos: { supplyId: string; quantidade: number }[];
}

export const EMPTY_SHEET: CostSheet = { pesoG: 0, tempoH: 0, purgaG: 0, pecas: 1, acabamentoMin: 0, corPadrao: null, fixas: [], insumos: [] };

export const sheetIsFilled = (s: CostSheet | null | undefined): s is CostSheet => !!s && s.pesoG > 0 && s.tempoH > 0;

/**
 * Divisão de cor da ficha: [{cor, peso}] da impressão inteira (peso da cor escolhida = total − fixas).
 * A purga se divide na mesma proporção.
 */
export function sheetParts(sheet: CostSheet, chosenColor: string | null | undefined): { cor: string | null; pesoG: number }[] {
  const fixed = sheet.fixas.filter((f) => f.pesoG > 0 && f.cor.trim());
  const rest = sheet.pesoG - fixed.reduce((s, f) => s + f.pesoG, 0);
  const color = chosenColor?.trim() || sheet.corPadrao?.trim() || null;
  return [...(rest > 0 ? [{ cor: color, pesoG: rest }] : []), ...fixed.map((f) => ({ cor: f.cor, pesoG: f.pesoG }))];
}

/** Necessidade de material de `qty` peças do produto. */
export function needFromSheet(label: string, sheet: CostSheet, qty: number, chosenColor: string | null | undefined): Need {
  const pecas = Math.max(1, Math.floor(sheet.pecas) || 1);
  const totalG = ((sheet.pesoG + sheet.purgaG) / pecas) * qty;
  const parts = sheetParts(sheet, chosenColor);
  const sum = parts.reduce((s, p) => s + p.pesoG, 0) || 1;
  return {
    label,
    filamentos: parts.map((p) => ({ cor: p.cor, gramas: r1((totalG * p.pesoG) / sum) })),
    insumos: sheet.insumos.filter((i) => i.quantidade > 0).map((i) => ({ supplyId: i.supplyId, quantidade: i.quantidade * qty })),
  };
}

/** Custo médio por kg dos carretéis ativos de uma cor (para estimar antes da baixa). */
export function avgKgCentsForColor(spools: SpoolLite[], cor: string | null | undefined, fallbackCents: number): number {
  const pool = spools.filter((s) => s.ativo && same(s.cor, cor));
  return pool.length ? pool.reduce((s, x) => s + x.custoKgCents, 0) / pool.length : fallbackCents;
}
