/**
 * Acesso a dados do financeiro. Igual ao src/lib/api.ts: as telas não sabem qual backend está ativo.
 * - Supabase: tabelas da 011_financeiro.sql (só admin, RLS). Venda paga → lançamentos é trabalho do trigger.
 * - Local: localStorage (local.ts), com as mesmas regras.
 * O painel carrega tudo de uma vez (volume pequeno) e calcula os números em calc.ts.
 */
import { putLocalFile, resolveLocalUrl } from "../files";
import { supabase } from "../supabase";
import { generateRecurrencesLocal, loadLocal, newId, saveLocal, syncSale, upsertSale } from "./local";
import { fromCents, todayPV, toCents } from "./money";
import {
  canDelete,
  isLocked,
  type ChannelSale,
  type FinAccount,
  type FinCategory,
  type FinanceData,
  type FinRecurrence,
  type FinTransaction,
  type Partner,
  type ProductionDetail,
  type TxInput,
} from "./types";

export const financeLocalMode = !supabase;

// ---------------------------------------------------------------------------------------------
// Conversão linha do banco ⇄ objeto do front
// ---------------------------------------------------------------------------------------------
type Row = Record<string, any>;

const partnerFrom = (r: Row): Partner => ({ id: r.id, name: r.name, share: Number(r.share), active: r.active });

const accountFrom = (r: Row): FinAccount => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  holderPartnerId: r.holder_partner_id,
  openingCents: toCents(r.opening_balance),
  openingDate: r.opening_date,
  active: r.active,
  createdAt: r.created_at,
});
const accountTo = (a: FinAccount): Row => ({
  name: a.name,
  kind: a.kind,
  holder_partner_id: a.holderPartnerId,
  opening_balance: fromCents(a.openingCents),
  opening_date: a.openingDate,
  active: a.active,
});

const categoryFrom = (r: Row): FinCategory => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  parentId: r.parent_id,
  color: r.color,
  active: r.active,
  systemKey: r.system_key,
});
const categoryTo = (c: FinCategory): Row => ({ name: c.name, kind: c.kind, parent_id: c.parentId, color: c.color, active: c.active });

const recurrenceFrom = (r: Row): FinRecurrence => ({
  id: r.id,
  description: r.description,
  type: r.type,
  amountCents: toCents(r.amount),
  categoryId: r.category_id,
  accountId: r.account_id,
  dayOfMonth: r.day_of_month,
  startDate: r.start_date,
  endDate: r.end_date,
  active: r.active,
});
const recurrenceTo = (r: FinRecurrence): Row => ({
  description: r.description,
  type: r.type,
  amount: fromCents(r.amountCents),
  category_id: r.categoryId,
  account_id: r.accountId,
  day_of_month: r.dayOfMonth,
  start_date: r.startDate,
  end_date: r.endDate,
  active: r.active,
});

const txFrom = (r: Row): FinTransaction => ({
  id: r.id,
  date: r.date,
  type: r.type,
  status: r.status,
  dueDate: r.due_date,
  amountCents: toCents(r.amount),
  accountId: r.account_id,
  toAccountId: r.to_account_id,
  categoryId: r.category_id,
  partnerId: r.partner_id,
  paidByPartnerPersonal: r.paid_by_partner_personal,
  description: r.description ?? "",
  channel: r.channel,
  orderRef: r.order_ref,
  source: r.source,
  externalId: r.external_id,
  recurrenceId: r.recurrence_id,
  attachmentPath: r.attachment_path,
  createdAt: r.created_at,
});
const txTo = (t: TxInput): Row => ({
  date: t.date,
  type: t.type,
  status: t.status,
  due_date: t.dueDate,
  amount: fromCents(t.amountCents),
  account_id: t.accountId,
  to_account_id: t.toAccountId,
  category_id: t.categoryId,
  partner_id: t.partnerId,
  paid_by_partner_personal: t.paidByPartnerPersonal,
  description: t.description,
  channel: t.channel,
  order_ref: t.orderRef,
  source: t.source,
  external_id: t.externalId,
  recurrence_id: t.recurrenceId,
  attachment_path: t.attachmentPath,
});

const saleFrom = (r: Row): ChannelSale => ({
  id: r.id,
  channel: r.channel,
  externalId: r.external_id,
  soldAt: r.sold_at,
  buyerName: r.buyer_name,
  items: r.items ?? [],
  grossCents: toCents(r.gross_amount),
  feeCents: toCents(r.marketplace_fee),
  shippingCents: toCents(r.shipping_cost),
  status: r.status,
  raw: r.raw,
  fulfillment: r.fulfillment_status,
  trackingCode: r.tracking_code,
  shipDeadline: r.ship_deadline,
  notes: r.notes,
  customization: r.customization,
  productionCents: r.production_cost == null ? null : toCents(r.production_cost),
  productionDetail: productionDetailFrom(r.production_detail),
  stockIssue: r.stock_issue ?? null,
  stockDeductedAt: r.stock_deducted_at ?? null,
  customerOrigin: r.customer_origin ?? null,
});

export function productionDetailFrom(d: Row | null | undefined): ProductionDetail | null {
  if (!d) return null;
  return {
    filamentoCents: toCents(d.filamento),
    energiaCents: toCents(d.energia),
    maquinaCents: toCents(d.maquina),
    falhaCents: toCents(d.falha),
    maoObraCents: toCents(d.mao_obra),
    insumosCents: toCents(d.insumos),
    estimado: !!d.estimado,
    parcial: !!d.parcial,
  };
}
/** Campos opcionais só entram quando definidos: o upsert não apaga o que o painel já gravou. */
const saleTo = (s: Omit<ChannelSale, "id">): Row => ({
  ...(s.fulfillment !== undefined && { fulfillment_status: s.fulfillment }),
  ...(s.trackingCode !== undefined && { tracking_code: s.trackingCode }),
  ...(s.shipDeadline !== undefined && { ship_deadline: s.shipDeadline }),
  ...(s.notes !== undefined && { notes: s.notes }),
  ...(s.customization !== undefined && { customization: s.customization }),
  ...(s.customerOrigin !== undefined && { customer_origin: s.customerOrigin }),
  channel: s.channel,
  external_id: s.externalId,
  sold_at: s.soldAt,
  buyer_name: s.buyerName,
  items: s.items,
  gross_amount: fromCents(s.grossCents),
  marketplace_fee: fromCents(s.feeCents),
  shipping_cost: fromCents(s.shippingCents),
  status: s.status,
  raw: s.raw,
});

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendly(res.error.message));
  return res.data;
}

function friendly(msg: string): string {
  if (/foreign key|violates.*restrict/i.test(msg)) return "Não dá para apagar: existem lançamentos ligados a este item. Desative em vez de apagar.";
  if (/fin_tx_personal/.test(msg)) return "Despesa paga do bolso precisa de sócio e não sai de nenhuma conta.";
  if (/fin_tx_transfer/.test(msg)) return "Transferência precisa de conta de origem e de destino diferentes.";
  if (/fin_tx_partner/.test(msg)) return "Aporte e retirada precisam do sócio.";
  if (/duplicate key|unique/i.test(msg)) return "Já existe um item igual.";
  if (/permission denied|row-level security/i.test(msg)) return "Sem permissão. Entre com um usuário administrador.";
  return msg;
}

/** Lê uma tabela inteira, em páginas de 1000 (limite padrão da API). */
async function selectAll(table: string, order: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const page = check(await supabase!.from(table).select("*").order(order).order("id").range(from, from + 999)) as Row[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

// ---------------------------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------------------------

export async function loadFinance(): Promise<FinanceData> {
  if (!supabase) return loadLocal();
  const [partners, accounts, categories, recurrences, transactions, sales] = await Promise.all([
    selectAll("partners", "name"),
    selectAll("fin_accounts", "created_at"),
    selectAll("fin_categories", "name"),
    selectAll("fin_recurrences", "created_at"),
    selectAll("fin_transactions", "date"),
    selectAll("channel_sales", "sold_at"),
  ]);
  return {
    partners: partners.map(partnerFrom),
    accounts: accounts.map(accountFrom),
    categories: categories.map(categoryFrom),
    recurrences: recurrences.map(recurrenceFrom),
    transactions: transactions.map(txFrom),
    sales: sales.map(saleFrom),
  };
}

/** Alterações no modo local: lê, muda e grava. */
function local<T>(fn: (d: FinanceData) => T): T {
  const d = loadLocal();
  const out = fn(d);
  saveLocal(d);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Lançamentos
// ---------------------------------------------------------------------------------------------

/**
 * Cria ou edita um lançamento. Lançamento travado (importado/automático) só muda categoria, descrição e comprovante,
 * mesmo que a tela mande mais campos.
 */
export async function saveTransaction(tx: TxInput, current?: FinTransaction): Promise<void> {
  const locked = current ? isLocked(current) : false;
  if (!supabase) {
    local((d) => {
      if (current) {
        const t = d.transactions.find((x) => x.id === current.id);
        if (!t) throw new Error("Lançamento não encontrado.");
        if (locked) Object.assign(t, { categoryId: tx.categoryId, description: tx.description, attachmentPath: tx.attachmentPath });
        else Object.assign(t, { ...tx, id: t.id, createdAt: t.createdAt });
      } else d.transactions.push({ ...tx, id: newId(), createdAt: new Date().toISOString() });
    });
    return;
  }
  if (current) {
    const row = locked
      ? { category_id: tx.categoryId, description: tx.description, attachment_path: tx.attachmentPath }
      : txTo(tx);
    check(await supabase.from("fin_transactions").update(row).eq("id", current.id));
  } else {
    check(await supabase.from("fin_transactions").insert(txTo(tx)));
  }
}

export async function deleteTransaction(t: FinTransaction): Promise<void> {
  if (!canDelete(t)) throw new Error("Lançamento automático (venda, taxa, frete) não pode ser apagado: ele segue a venda.");
  if (!supabase) {
    local((d) => {
      d.transactions = d.transactions.filter((x) => x.id !== t.id);
    });
    return;
  }
  check(await supabase.from("fin_transactions").delete().eq("id", t.id));
  if (t.attachmentPath) await supabase.storage.from("comprovantes").remove([t.attachmentPath.replace(/^comprovantes\//, "")]);
}

/** "Marcar como pago": previsto vira realizado com a data de hoje (Vilhena). */
export async function markPaid(t: FinTransaction, date = todayPV()): Promise<void> {
  if (!supabase) {
    local((d) => {
      const x = d.transactions.find((y) => y.id === t.id);
      if (x) Object.assign(x, { status: "realizado", date, dueDate: x.dueDate ?? x.date });
    });
    return;
  }
  check(await supabase.from("fin_transactions").update({ status: "realizado", date, due_date: t.dueDate ?? t.date }).eq("id", t.id));
}

/**
 * Importação idempotente: (source, external_id) repetido é ignorado.
 * Retorna quantos entraram e quantos já existiam.
 */
export async function importTransactions(rows: TxInput[]): Promise<{ inserted: number; skipped: number }> {
  if (!rows.length) return { inserted: 0, skipped: 0 };
  if (!supabase) {
    return local((d) => {
      const seen = new Set(d.transactions.filter((t) => t.externalId).map((t) => `${t.source}|${t.externalId}`));
      let inserted = 0;
      for (const r of rows) {
        const k = `${r.source}|${r.externalId}`;
        if (seen.has(k)) continue;
        seen.add(k);
        d.transactions.push({ ...r, id: newId(), createdAt: new Date().toISOString() });
        inserted++;
      }
      return { inserted, skipped: rows.length - inserted };
    });
  }
  let inserted = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map(txTo);
    const data = check(
      await supabase.from("fin_transactions").upsert(chunk, { onConflict: "source,external_id", ignoreDuplicates: true }).select("id"),
    );
    inserted += data?.length ?? 0;
  }
  return { inserted, skipped: rows.length - inserted };
}

// ---------------------------------------------------------------------------------------------
// Cadastros (contas, categorias, recorrências, sócios)
// ---------------------------------------------------------------------------------------------

type Table = "fin_accounts" | "fin_categories" | "fin_recurrences";
type ListKey = "accounts" | "categories" | "recurrences";

async function saveItem<T extends { id: string }>(table: Table, key: ListKey, item: T, toRow: (x: T) => Row, isNew: boolean) {
  if (!supabase) {
    local((d) => {
      const list = d[key] as unknown as T[];
      const i = list.findIndex((x) => x.id === item.id);
      if (i >= 0) list[i] = { ...list[i], ...item };
      else list.push({ ...item, id: item.id || newId() });
    });
    return;
  }
  if (isNew) check(await supabase.from(table).insert(toRow(item)));
  else check(await supabase.from(table).update(toRow(item)).eq("id", item.id));
}

async function deleteItem(table: Table, key: ListKey, id: string, inUse: (d: FinanceData) => boolean) {
  if (!supabase) {
    local((d) => {
      if (inUse(d)) throw new Error("Não dá para apagar: existem lançamentos ligados a este item. Desative em vez de apagar.");
      (d[key] as { id: string }[]).splice((d[key] as { id: string }[]).findIndex((x) => x.id === id), 1);
    });
    return;
  }
  check(await supabase.from(table).delete().eq("id", id));
}

export const saveAccount = (a: FinAccount, isNew: boolean) =>
  saveItem("fin_accounts", "accounts", isNew ? { ...a, createdAt: new Date().toISOString() } : a, accountTo, isNew);
export const deleteAccount = (id: string) =>
  deleteItem("fin_accounts", "accounts", id, (d) => d.transactions.some((t) => t.accountId === id || t.toAccountId === id));

export const saveCategory = (c: FinCategory, isNew: boolean) => saveItem("fin_categories", "categories", c, categoryTo, isNew);
export async function deleteCategory(c: FinCategory) {
  if (c.systemKey) throw new Error("Categoria usada pela automação: pode renomear ou mudar a cor, mas não apagar.");
  // No banco, apagar categoria deixa os lançamentos sem categoria (on delete set null). Aqui também.
  if (!supabase) {
    local((d) => {
      d.categories = d.categories.filter((x) => x.id !== c.id);
      d.transactions.forEach((t) => t.categoryId === c.id && (t.categoryId = null));
      d.recurrences.forEach((r) => r.categoryId === c.id && (r.categoryId = null));
    });
    return;
  }
  check(await supabase.from("fin_categories").delete().eq("id", c.id));
}

export const saveRecurrence = (r: FinRecurrence, isNew: boolean) => saveItem("fin_recurrences", "recurrences", r, recurrenceTo, isNew);
export async function deleteRecurrence(id: string) {
  // Previstos já gerados ficam (recurrence_id vira nulo), como no banco.
  if (!supabase) {
    local((d) => {
      d.recurrences = d.recurrences.filter((x) => x.id !== id);
      d.transactions.forEach((t) => t.recurrenceId === id && (t.recurrenceId = null));
    });
    return;
  }
  check(await supabase.from("fin_recurrences").delete().eq("id", id));
}

export async function savePartnerShares(partners: Partner[]): Promise<void> {
  if (!supabase) {
    local((d) => {
      d.partners = d.partners.map((p) => ({ ...p, share: partners.find((x) => x.id === p.id)?.share ?? p.share }));
    });
    return;
  }
  for (const p of partners) check(await supabase.from("partners").update({ share: p.share }).eq("id", p.id));
}

/** Gera os previstos das recorrências ativas (próximos meses). Idempotente. */
export async function generateRecurrences(months = 3): Promise<number> {
  if (!supabase) return local((d) => generateRecurrencesLocal(d, months));
  return Number(check(await supabase.rpc("fin_generate_recurrences", { p_months: months })) ?? 0);
}

// ---------------------------------------------------------------------------------------------
// Vendas por canal (channel_sales) — porta de entrada dos conectores
// ---------------------------------------------------------------------------------------------

/** Grava (ou atualiza) uma venda normalizada. O banco gera receita/taxa/frete se estiver "paga". */
export async function upsertChannelSale(sale: Omit<ChannelSale, "id">): Promise<void> {
  if (!supabase) {
    local((d) => upsertSale(d, sale));
    return;
  }
  check(await supabase.from("channel_sales").upsert(saleTo(sale), { onConflict: "channel,external_id" }));
}

/** Informa a taxa de uma venda (ex.: venda do site sem fee_details). O trigger cria/atualiza a despesa. */
export async function setSaleFee(sale: ChannelSale, feeCents: number): Promise<void> {
  const raw = { ...(sale.raw ?? {}), fee_checked: true };
  if (!supabase) {
    local((d) => {
      const s = d.sales.find((x) => x.id === sale.id);
      if (!s) return;
      Object.assign(s, { feeCents, raw });
      syncSale(d, s);
    });
    return;
  }
  check(await supabase.from("channel_sales").update({ marketplace_fee: fromCents(feeCents), raw }).eq("id", sale.id));
}

// ---------------------------------------------------------------------------------------------
// Comprovantes (bucket privado "comprovantes"; local: IndexedDB)
// ---------------------------------------------------------------------------------------------

export async function uploadReceipt(blob: Blob, ext: string): Promise<string> {
  if (!supabase) return putLocalFile(blob);
  const name = `${newId()}.${ext}`;
  const { error } = await supabase.storage.from("comprovantes").upload(name, blob, { contentType: blob.type || undefined });
  if (error) throw new Error("Não foi possível enviar o comprovante.");
  return `comprovantes/${name}`;
}

/** URL para ver o comprovante: assinada por 1 h no Supabase; blob: no modo local. */
export async function receiptUrl(path: string): Promise<string | null> {
  if (!supabase) return (await resolveLocalUrl(path)) ?? null;
  const { data } = await supabase.storage.from("comprovantes").createSignedUrl(path.replace(/^comprovantes\//, ""), 3600);
  return data?.signedUrl ?? null;
}
