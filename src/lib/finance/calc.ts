/**
 * Números do financeiro, em CENTAVOS. Mesmo cálculo das views da 011_financeiro.sql
 * (fin_account_balances, fin_monthly_result, fin_cashflow_monthly, fin_due_next_30, fin_partner_settlement).
 * Mudou um, mude o outro. Funções puras (sem React, sem rede): testáveis no Node.
 */
import { addDays, dayOf, monthKey, monthLabel, monthStart, monthEnd } from "./money";
import {
  CASH_KINDS,
  MARKETPLACE_KINDS,
  type Channel,
  type ChannelSale,
  type FinCategory,
  type FinanceData,
  type FinTransaction,
} from "./types";

/**
 * Lucro real das vendas pagas do período = líquido do canal − custo de produção (013, gravado ao entrar em produção).
 * Outra lente, não soma com o resultado: o resultado conta a COMPRA do filamento; o lucro real conta o que cada venda consumiu.
 */
export function realProfit(data: FinanceData, range: DateRange) {
  const paid = data.sales.filter((s) => s.status === "paga" && inRange(dayOf(s.soldAt), range));
  const withCost = paid.filter((s) => s.productionCents != null);
  const net = (s: ChannelSale) => s.grossCents - s.feeCents - s.shippingCents;
  return {
    lucroCents: withCost.reduce((t, s) => t + net(s) - s.productionCents!, 0),
    custoCents: withCost.reduce((t, s) => t + s.productionCents!, 0),
    comCusto: withCost.length,
    semCusto: paid.length - withCost.length,
  };
}

export interface DateRange {
  from: string;
  to: string;
}

export type PeriodKey = "mes" | "anterior" | "3meses" | "ano" | "custom";

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  mes: "Mês atual",
  anterior: "Mês anterior",
  "3meses": "Últimos 3 meses",
  ano: "Este ano",
  custom: "Personalizado",
};

export function periodRange(key: PeriodKey, today: string, custom?: DateRange): DateRange {
  switch (key) {
    case "mes":
      return { from: monthStart(today), to: monthEnd(today) };
    case "anterior":
      return { from: monthStart(today, -1), to: monthEnd(today, -1) };
    case "3meses":
      return { from: monthStart(today, -2), to: monthEnd(today) };
    case "ano":
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    case "custom":
      return custom && custom.from <= custom.to ? custom : { from: monthStart(today), to: monthEnd(today) };
  }
}

export const inRange = (d: string, r: DateRange) => d >= r.from && d <= r.to;

const realized = (data: FinanceData) => data.transactions.filter((t) => t.status === "realizado");

// ---------------------------------------------------------------------------------------------
// Saldos (fin_account_balances)
// ---------------------------------------------------------------------------------------------

/** Saldo de cada conta hoje: abertura + realizados entre a data de abertura e hoje. */
export function accountBalances(data: FinanceData, today: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of data.accounts) {
    let bal = a.openingCents;
    for (const t of data.transactions) {
      if (t.status !== "realizado" || t.date < a.openingDate || t.date > today) continue;
      if (t.accountId === a.id) {
        if (t.type === "receita" || t.type === "aporte") bal += t.amountCents;
        else bal -= t.amountCents; // despesa, retirada, transferência (saída)
      } else if (t.type === "transferencia" && t.toAccountId === a.id) bal += t.amountCents;
    }
    out[a.id] = bal;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Resultado (fin_monthly_result)
// ---------------------------------------------------------------------------------------------

export interface ResultBreakdown {
  receitas: number;
  custoProduto: number;
  operacional: number;
  impostos: number;
  investimentos: number;
  /** receitas − custo − operacional − impostos (investimento fica fora) */
  resultado: number;
}

const emptyResult = (): ResultBreakdown => ({ receitas: 0, custoProduto: 0, operacional: 0, impostos: 0, investimentos: 0, resultado: 0 });

export function addToResult(r: ResultBreakdown, t: FinTransaction, cats: Map<string, FinCategory>) {
  if (t.type === "receita") {
    r.receitas += t.amountCents;
    r.resultado += t.amountCents;
  } else if (t.type === "despesa") {
    const kind = t.categoryId ? cats.get(t.categoryId)?.kind : undefined;
    if (kind === "investimento") r.investimentos += t.amountCents;
    else {
      if (kind === "custo_produto") r.custoProduto += t.amountCents;
      else if (kind === "imposto") r.impostos += t.amountCents;
      else r.operacional += t.amountCents; // sem categoria conta como operacional, como na view
      r.resultado -= t.amountCents;
    }
  }
}

const categoryMap = (data: FinanceData) => new Map(data.categories.map((c) => [c.id, c]));

/** Resultado dos realizados no intervalo. */
export function resultFor(data: FinanceData, range: DateRange): ResultBreakdown {
  const cats = categoryMap(data);
  const r = emptyResult();
  for (const t of realized(data)) if (inRange(t.date, range)) addToResult(r, t, cats);
  return r;
}

/** Resultado por mês ("2026-12" → valores). */
export function monthlyResults(data: FinanceData): Record<string, ResultBreakdown> {
  const cats = categoryMap(data);
  const out: Record<string, ResultBreakdown> = {};
  for (const t of realized(data)) addToResult((out[monthKey(t.date)] ??= emptyResult()), t, cats);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Fluxo de caixa (fin_cashflow_monthly): só o que passou por conta da empresa
// ---------------------------------------------------------------------------------------------

export function cashflowMonthly(data: FinanceData): Record<string, { entradas: number; saidas: number; saldo: number }> {
  const out: Record<string, { entradas: number; saidas: number; saldo: number }> = {};
  for (const t of realized(data)) {
    if (!t.accountId) continue;
    const m = (out[monthKey(t.date)] ??= { entradas: 0, saidas: 0, saldo: 0 });
    if (t.type === "receita" || t.type === "aporte") m.entradas += t.amountCents;
    else if (t.type === "despesa" || t.type === "retirada") m.saidas += t.amountCents;
    m.saldo = m.entradas - m.saidas;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// A pagar / a receber (fin_due_next_30)
// ---------------------------------------------------------------------------------------------

export type DueItem = FinTransaction & { vencimento: string; atrasado: boolean };

/** Previstos (todos, ou só até `days` dias à frente, incluindo os atrasados), por vencimento. */
export function dueItems(data: FinanceData, today: string, days: number | null = 30): DueItem[] {
  const limit = days == null ? null : addDays(today, days);
  return data.transactions
    .filter((t) => t.status === "previsto")
    .map((t) => ({ ...t, vencimento: t.dueDate ?? t.date, atrasado: (t.dueDate ?? t.date) < today }))
    .filter((t) => limit == null || t.vencimento <= limit)
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.description.localeCompare(b.description));
}

/** Previsto que entra (receita/aporte) ou sai (despesa/retirada). Transferência não conta. */
export const dueSign = (t: FinTransaction) => (t.type === "receita" || t.type === "aporte" ? 1 : t.type === "transferencia" ? 0 : -1);

// ---------------------------------------------------------------------------------------------
// Sócios (fin_partner_settlement)
// ---------------------------------------------------------------------------------------------

export interface PartnerRow {
  partnerId: string;
  name: string;
  share: number;
  aportes: number;
  retiradas: number;
  pagoDoBolso: number;
  /** aportes + pago do bolso − retiradas */
  contribuicao: number;
  /** total das contribuições × percentual */
  deveria: number;
  /** > 0: colocou mais que a parte dele; < 0: deve */
  saldo: number;
}

export function partnerSettlement(data: FinanceData): PartnerRow[] {
  const rows = data.partners
    .filter((p) => p.active)
    .map((p) => {
      let aportes = 0, retiradas = 0, pagoDoBolso = 0;
      for (const t of realized(data)) {
        if (t.partnerId !== p.id) continue;
        if (t.type === "aporte") aportes += t.amountCents;
        else if (t.type === "retirada") retiradas += t.amountCents;
        else if (t.type === "despesa" && t.paidByPartnerPersonal) pagoDoBolso += t.amountCents;
      }
      return { partnerId: p.id, name: p.name, share: p.share, aportes, retiradas, pagoDoBolso, contribuicao: aportes + pagoDoBolso - retiradas, deveria: 0, saldo: 0 };
    });
  const total = rows.reduce((s, r) => s + r.contribuicao, 0);
  const shares = rows.reduce((s, r) => s + r.share, 0);
  for (const r of rows) {
    r.deveria = shares > 0 ? Math.round((total * r.share) / shares) : 0;
    r.saldo = r.contribuicao - r.deveria;
  }
  return rows;
}

export interface SettlementTransfer {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  cents: number;
}

/** Quem deve a quem (menor número de pagamentos: quem mais deve paga quem mais tem a receber). */
export function settlementTransfers(rows: PartnerRow[]): SettlementTransfer[] {
  const debt = rows.filter((r) => r.saldo < 0).map((r) => ({ ...r, left: -r.saldo })).sort((a, b) => b.left - a.left);
  const cred = rows.filter((r) => r.saldo > 0).map((r) => ({ ...r, left: r.saldo })).sort((a, b) => b.left - a.left);
  const out: SettlementTransfer[] = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const cents = Math.min(debt[i].left, cred[j].left);
    if (cents > 0) out.push({ fromId: debt[i].partnerId, fromName: debt[i].name, toId: cred[j].partnerId, toName: cred[j].name, cents });
    debt[i].left -= cents;
    cred[j].left -= cents;
    if (debt[i].left === 0) i++;
    if (cred[j].left === 0) j++;
  }
  return out;
}

/**
 * Quanto a empresa precisa devolver (retirada) ao sócio credor para zerar o saldo dele:
 * cada real retirado reduz o total e a parte que ele "deveria" ter posto em share/total.
 */
export function reimbursementFor(row: PartnerRow, rows: PartnerRow[]): number {
  const shares = rows.reduce((s, r) => s + r.share, 0);
  const frac = shares > 0 ? row.share / shares : 0;
  return frac >= 1 || row.saldo <= 0 ? 0 : Math.round(row.saldo / (1 - frac));
}

// ---------------------------------------------------------------------------------------------
// Visão geral
// ---------------------------------------------------------------------------------------------

export interface Overview {
  caixa: number;
  result: ResultBreakdown;
  /** resultado / receitas, ou null sem receita */
  margem: number | null;
  investidoTotal: number;
  aPagar30: number;
  saldoMarketplaces: number;
  aReceberPrevisto30: number;
  aReceber: number;
  capitalGiro: number;
}

export function overview(data: FinanceData, range: DateRange, today: string): Overview {
  const bal = accountBalances(data, today);
  const sumKinds = (kinds: string[]) => data.accounts.filter((a) => kinds.includes(a.kind)).reduce((s, a) => s + (bal[a.id] ?? 0), 0);
  const caixa = sumKinds(CASH_KINDS);
  const saldoMarketplaces = sumKinds(MARKETPLACE_KINDS);
  const result = resultFor(data, range);
  const all = resultFor(data, { from: "0000-01-01", to: today });
  const due = dueItems(data, today, 30);
  const aPagar30 = due.filter((t) => dueSign(t) < 0).reduce((s, t) => s + t.amountCents, 0);
  const aReceberPrevisto30 = due.filter((t) => dueSign(t) > 0).reduce((s, t) => s + t.amountCents, 0);
  const aReceber = saldoMarketplaces + aReceberPrevisto30;
  return {
    caixa,
    result,
    margem: result.receitas > 0 ? result.resultado / result.receitas : null,
    investidoTotal: all.investimentos,
    aPagar30,
    saldoMarketplaces,
    aReceberPrevisto30,
    aReceber,
    capitalGiro: caixa + aReceber - aPagar30,
  };
}

/** Receitas × despesas (sem investimento) dos últimos n meses, incluindo o atual. */
export function lastMonths(data: FinanceData, today: string, n = 6) {
  const byMonth = monthlyResults(data);
  return Array.from({ length: n }, (_, i) => {
    const key = monthKey(monthStart(today, i - n + 1));
    const r = byMonth[key] ?? emptyResult();
    return { key, label: monthLabel(key), receitas: r.receitas, despesas: r.custoProduto + r.operacional + r.impostos, resultado: r.resultado };
  });
}

/** Despesas realizadas por categoria no período (investimento fica de fora, como no resultado). */
export function expensesByCategory(data: FinanceData, range: DateRange) {
  const cats = categoryMap(data);
  const sums = new Map<string, number>();
  for (const t of realized(data)) {
    if (t.type !== "despesa" || !inRange(t.date, range)) continue;
    const c = t.categoryId ? cats.get(t.categoryId) : undefined;
    if (c?.kind === "investimento") continue;
    const k = c?.id ?? "";
    sums.set(k, (sums.get(k) ?? 0) + t.amountCents);
  }
  return [...sums.entries()]
    .map(([id, cents]) => ({ id, name: id ? cats.get(id)!.name : "Sem categoria", cents }))
    .sort((a, b) => b.cents - a.cents);
}

/** Canal de uma receita: o do lançamento, ou o da categoria de vendas (vendas_shopee → shopee). */
export function revenueChannel(t: FinTransaction, cats: Map<string, FinCategory>): Channel | null {
  if (t.channel) return t.channel;
  const key = t.categoryId ? cats.get(t.categoryId)?.systemKey : null;
  return key?.startsWith("vendas_") ? (key.slice(7) as Channel) : null;
}

/** Receitas realizadas por canal no período. */
export function salesByChannel(data: FinanceData, range: DateRange) {
  const cats = categoryMap(data);
  const sums = new Map<Channel | null, number>();
  for (const t of realized(data)) {
    if (t.type !== "receita" || !inRange(t.date, range)) continue;
    const ch = revenueChannel(t, cats);
    sums.set(ch, (sums.get(ch) ?? 0) + t.amountCents);
  }
  return [...sums.entries()].map(([channel, cents]) => ({ channel, cents })).sort((a, b) => b.cents - a.cents);
}

/** Totais de uma lista de lançamentos (rodapé da tabela). Previstos entram separados. */
export function totalsOf(list: FinTransaction[]) {
  let entradas = 0, saidas = 0;
  for (const t of list) {
    const s = dueSign(t);
    if (s > 0) entradas += t.amountCents;
    else if (s < 0) saidas += t.amountCents;
  }
  return { entradas, saidas, saldo: entradas - saidas };
}
