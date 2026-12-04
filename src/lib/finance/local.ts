/**
 * Modo local do financeiro: tudo no localStorage, com o mesmo seed e as mesmas regras automáticas da 011_financeiro.sql
 * (venda paga → receita/taxa/frete; recorrências → previstos; pedido pago → venda do site).
 * Serve para desenvolver e demonstrar sem Supabase. Mudou a regra no SQL, mude aqui também.
 */
import type { Order, OrderStatus } from "../../types";
import { dayOf, lastDayOfMonth, monthStart, todayPV } from "./money";
import type { ChannelSale, FinAccount, FinCategory, FinanceData, FinRecurrence, FinTransaction, TxSource } from "./types";

const KEY = "alinaka-financeiro-local";
const ORDERS_KEY = "alinaka-pedidos-local"; // mesmo do src/lib/api.ts

export const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const SEED_CATEGORIES: [string, FinCategory["kind"], string, string | null][] = [
  ["Vendas site", "receita", "#1f9d55", "vendas_site"],
  ["Vendas Mercado Livre", "receita", "#2bb673", "vendas_mercadolivre"],
  ["Vendas Shopee", "receita", "#38c172", "vendas_shopee"],
  ["Vendas TikTok Shop", "receita", "#4dc0b5", "vendas_tiktok"],
  ["Vendas diretas/pote", "receita", "#0f766e", "vendas_direto"],
  ["Pedidos B2B", "receita", "#15803d", "vendas_b2b"],
  ["Filamento", "custo_produto", "#d97706", null],
  ["Insumos (argolas, tags NFC, tinta, cola)", "custo_produto", "#f59e0b", null],
  ["Embalagem", "custo_produto", "#ea580c", null],
  ["Frete de envio", "custo_produto", "#c2410c", "frete_envio"],
  ["Taxas de marketplace e pagamento", "despesa_operacional", "#7c3aed", "taxas"],
  ["Marketing e tráfego pago", "despesa_operacional", "#2563eb", null],
  ["Ferramentas e software (Meshy, ScoutHub, domínio)", "despesa_operacional", "#0891b2", null],
  ["Gráfica e panfletos", "despesa_operacional", "#db2777", null],
  ["Mão de obra (acabamento, embalagem)", "despesa_operacional", "#9333ea", null],
  ["Contador", "despesa_operacional", "#4f46e5", null],
  ["Energia", "despesa_operacional", "#ca8a04", null],
  ["Outros", "despesa_operacional", "#6b7280", null],
  ["Impressoras e equipamentos", "investimento", "#334155", null],
  ["Móveis e estrutura", "investimento", "#64748b", null],
  ["DAS MEI", "imposto", "#dc2626", null],
  ["Carnê-leão", "imposto", "#b91c1c", null],
  ["Outros impostos", "imposto", "#991b1b", null],
];

function seed(): FinanceData {
  const now = new Date().toISOString();
  return {
    partners: [
      { id: newId(), name: "Alisson", share: 50, active: true },
      { id: newId(), name: "Nakamura", share: 50, active: true },
    ],
    accounts: [
      { id: newId(), name: "Caixa Alinaka", kind: "dinheiro", holderPartnerId: null, openingCents: 0, openingDate: todayPV(), active: true, createdAt: now },
    ],
    categories: SEED_CATEGORIES.map(([name, kind, color, systemKey]) => ({ id: newId(), name, kind, parentId: null, color, active: true, systemKey })),
    recurrences: [],
    transactions: [],
    sales: [],
  };
}

export function loadLocal(): FinanceData {
  let data: FinanceData;
  try {
    const saved = localStorage.getItem(KEY);
    data = saved ? (JSON.parse(saved) as FinanceData) : seed();
  } catch {
    data = seed();
  }
  if (reconcileOrders(data)) saveLocal(data);
  else if (!localStorage.getItem(KEY)) saveLocal(data);
  return data;
}

export function saveLocal(data: FinanceData) {
  localStorage.setItem(KEY, JSON.stringify(data));
}

// ---------------------------------------------------------------------------------------------
// Espelho de fin_channel_account / fin_sync_channel_sale
// ---------------------------------------------------------------------------------------------

const CHANNEL_KIND: Partial<Record<ChannelSale["channel"], FinAccount["kind"]>> = {
  site: "carteira_mp",
  mercadolivre: "saldo_mercadolivre",
  shopee: "saldo_shopee",
  tiktok: "saldo_tiktok",
};

function channelAccount(data: FinanceData, channel: ChannelSale["channel"]): string | null {
  const kind = CHANNEL_KIND[channel];
  if (!kind) return null;
  const acc = data.accounts.filter((a) => a.active && a.kind === kind).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  return acc?.id ?? null;
}

const categoryByKey = (data: FinanceData, key: string) => data.categories.find((c) => c.systemKey === key)?.id ?? null;

const CHANNEL_TEXT: Record<ChannelSale["channel"], string> = {
  site: "site",
  mercadolivre: "Mercado Livre",
  shopee: "Shopee",
  tiktok: "TikTok Shop",
  direto: "direta",
  b2b: "B2B",
  outro: "outro",
};

export function syncSale(data: FinanceData, sale: ChannelSale) {
  const source: TxSource = ["site", "mercadolivre", "shopee", "tiktok"].includes(sale.channel) ? (sale.channel as TxSource) : "manual";
  const date = dayOf(sale.soldAt);
  const label = CHANNEL_TEXT[sale.channel];
  const find = (ext: string) => data.transactions.find((t) => t.source === source && t.externalId === ext);
  const remove = (ext: string) => {
    data.transactions = data.transactions.filter((t) => !(t.source === source && t.externalId === ext));
  };
  const upsert = (ext: string, cents: number, make: () => Omit<FinTransaction, "id" | "createdAt" | "amountCents" | "date" | "externalId" | "source">) => {
    if (cents <= 0) return remove(ext);
    const current = find(ext);
    if (current) {
      // só valor e data: categoria e descrição editadas no painel ficam
      current.amountCents = cents;
      current.date = date;
    } else {
      data.transactions.push({ ...make(), id: newId(), createdAt: new Date().toISOString(), amountCents: cents, date, externalId: ext, source });
    }
  };

  if (sale.status !== "paga") {
    ["venda:", "taxa:", "frete:"].forEach((p) => remove(p + sale.id));
    return;
  }
  const base = {
    status: "realizado" as const,
    dueDate: null,
    accountId: channelAccount(data, sale.channel),
    toAccountId: null,
    partnerId: null,
    paidByPartnerPersonal: false,
    channel: sale.channel,
    orderRef: sale.channel === "site" ? sale.externalId : null,
    recurrenceId: null,
    attachmentPath: null,
  };
  upsert("venda:" + sale.id, sale.grossCents, () => ({
    ...base,
    type: "receita",
    categoryId: categoryByKey(data, "vendas_" + sale.channel),
    description: `Venda ${label} ${sale.externalId}${sale.buyerName ? ` — ${sale.buyerName}` : ""}`.slice(0, 300),
  }));
  upsert("taxa:" + sale.id, sale.feeCents, () => ({
    ...base,
    type: "despesa",
    categoryId: categoryByKey(data, "taxas"),
    description: `Taxa ${label} ${sale.externalId}`.slice(0, 300),
  }));
  upsert("frete:" + sale.id, sale.shippingCents, () => ({
    ...base,
    type: "despesa",
    categoryId: categoryByKey(data, "frete_envio"),
    description: `Frete ${label} ${sale.externalId}`.slice(0, 300),
  }));
}

/** Upsert por (channel, externalId), como o unique da tabela. Retorna a venda gravada. */
export function upsertSale(data: FinanceData, input: Omit<ChannelSale, "id">): ChannelSale {
  // Campo ausente (undefined) não apaga o que já estava — igual ao upsert do Supabase.
  const defined = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as Omit<ChannelSale, "id">;
  let sale = data.sales.find((s) => s.channel === input.channel && s.externalId === input.externalId);
  const statusChanged = !sale || sale.status !== input.status;
  if (sale) Object.assign(sale, defined);
  else {
    sale = { fulfillment: "novo", ...defined, id: newId() };
    data.sales.push(sale);
  }
  // Espelho do trigger channel_sales_cancel_fulfillment (012)
  if (statusChanged && (sale.status === "cancelada" || sale.status === "reembolsada")) sale.fulfillment = "cancelado";
  syncSale(data, sale);
  return sale;
}

// ---------------------------------------------------------------------------------------------
// Espelho de fin_order_to_sale: pedidos locais pagos viram venda do site
// ---------------------------------------------------------------------------------------------

const PAID: OrderStatus[] = ["pago", "em_producao", "pronto", "enviado", "entregue"];

function reconcileOrders(data: FinanceData): boolean {
  let orders: Order[] = [];
  try {
    orders = JSON.parse(localStorage.getItem(ORDERS_KEY) ?? "[]");
  } catch {
    return false;
  }
  let changed = false;
  for (const o of orders) {
    const sale = data.sales.find((s) => s.channel === "site" && s.externalId === o.code);
    if (PAID.includes(o.status) && sale?.status !== "paga") {
      upsertSale(data, {
        channel: "site",
        externalId: o.code,
        soldAt: sale?.soldAt ?? o.createdAt,
        buyerName: o.customer.name,
        items: o.items.map((i) => ({ name: i.name, quantity: i.quantity, unit_price: i.unitPrice })),
        grossCents: Math.round(o.total * 100),
        feeCents: sale?.feeCents ?? 0,
        shippingCents: 0,
        status: "paga",
        raw: { order_id: o.id, payment_provider: null },
      });
      changed = true;
    } else if (o.status === "cancelado" && sale?.status === "paga") {
      sale.status = "cancelada";
      sale.fulfillment = "cancelado";
      syncSale(data, sale);
      changed = true;
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------------------------
// Espelho de fin_generate_recurrences
// ---------------------------------------------------------------------------------------------

export function generateRecurrencesLocal(data: FinanceData, months = 3): number {
  const today = todayPV();
  const span = Math.max(1, Math.min(months, 12));
  const until = addMonthsClamped(today, span);
  let count = 0;
  for (const r of data.recurrences.filter((x: FinRecurrence) => x.active)) {
    for (let m = 0; m <= span; m++) {
      const month = monthStart(today, m);
      const [y, mo] = month.split("-").map(Number);
      const due = `${month.slice(0, 8)}${String(Math.min(r.dayOfMonth, lastDayOfMonth(y, mo))).padStart(2, "0")}`;
      const from = today > r.startDate ? today : r.startDate;
      if (due < from || due > until || (r.endDate && due > r.endDate)) continue;
      if (data.transactions.some((t) => t.recurrenceId === r.id && t.dueDate === due)) continue;
      data.transactions.push({
        id: newId(),
        createdAt: new Date().toISOString(),
        date: due,
        dueDate: due,
        type: r.type,
        status: "previsto",
        amountCents: r.amountCents,
        accountId: r.accountId,
        toAccountId: null,
        categoryId: r.categoryId,
        partnerId: null,
        paidByPartnerPersonal: false,
        description: r.description,
        channel: null,
        orderRef: null,
        source: "manual",
        externalId: null,
        recurrenceId: r.id,
        attachmentPath: null,
      });
      count++;
    }
  }
  return count;
}

/** today + n meses, como o Postgres (31/jan + 1 mês = 28/fev). */
function addMonthsClamped(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth() + 1;
  return `${ty}-${String(tm).padStart(2, "0")}-${String(Math.min(day, lastDayOfMonth(ty, tm))).padStart(2, "0")}`;
}
