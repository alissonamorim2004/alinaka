import { Camera, Copy, FileText, Lock, Paperclip, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { resizeImage } from "../../../lib/files";
import { deleteTransaction, receiptUrl, saveTransaction, uploadReceipt } from "../../../lib/finance/api";
import { centsToInput, parseMoney } from "../../../lib/finance/money";
import {
  canDelete,
  CHANNEL_LABEL,
  isLocked,
  SOURCE_LABEL,
  TX_TYPE_LABEL,
  type Channel,
  type FinanceData,
  type FinTransaction,
  type TxInput,
  type TxType,
} from "../../../lib/finance/types";
import { ConfirmButton, Field, Modal } from "./ui";

export function blankTx(today: string, data: FinanceData, type: TxType = "despesa"): TxInput {
  return {
    date: today,
    type,
    status: "realizado",
    dueDate: null,
    amountCents: 0,
    accountId: data.accounts.find((a) => a.active)?.id ?? null,
    toAccountId: null,
    categoryId: null,
    partnerId: null,
    paidByPartnerPersonal: false,
    description: "",
    channel: null,
    orderRef: null,
    source: "manual",
    externalId: null,
    recurrenceId: null,
    attachmentPath: null,
  };
}

/** Cópia de um lançamento como novo lançamento manual (sem vínculo com venda/importação/comprovante). */
export function duplicateTx(t: FinTransaction, today: string): TxInput {
  const { id: _id, createdAt: _c, ...rest } = t;
  return { ...rest, date: today, dueDate: t.status === "previsto" ? today : null, source: "manual", externalId: null, recurrenceId: null, attachmentPath: null, orderRef: null };
}

const TYPES: TxType[] = ["despesa", "receita", "transferencia", "aporte", "retirada"];

export default function TxForm({ data, initial, current, onClose, onSaved, onDuplicate }: {
  data: FinanceData;
  /** reservado: data de hoje (Vilhena) para padrões futuros */
  today?: string;
  initial: TxInput;
  /** lançamento sendo editado (ausente = novo) */
  current?: FinTransaction;
  onClose: () => void;
  onSaved: () => void;
  onDuplicate?: (t: FinTransaction) => void;
}) {
  const [tx, setTx] = useState<TxInput>(initial);
  const [amountText, setAmountText] = useState(initial.amountCents ? centsToInput(initial.amountCents) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachUrl, setAttachUrl] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const locked = current ? isLocked(current) : false;
  const set = (patch: Partial<TxInput>) => setTx((t) => ({ ...t, ...patch }));

  useEffect(() => {
    if (tx.attachmentPath) receiptUrl(tx.attachmentPath).then(setAttachUrl).catch(() => setAttachUrl(null));
    else setAttachUrl(null);
  }, [tx.attachmentPath]);

  const categories = useMemo(() => {
    const ok = (k: string) => (tx.type === "receita" ? k === "receita" : tx.type === "despesa" ? k !== "receita" : false);
    return data.categories.filter((c) => ok(c.kind) && (c.active || c.id === tx.categoryId));
  }, [data.categories, tx.type, tx.categoryId]);
  const accounts = data.accounts.filter((a) => a.active || a.id === tx.accountId || a.id === tx.toAccountId);
  const partners = data.partners.filter((p) => p.active || p.id === tx.partnerId);
  const needsPartner = tx.type === "aporte" || tx.type === "retirada" || tx.paidByPartnerPersonal;
  const hasCategory = tx.type === "receita" || tx.type === "despesa";

  function changeType(type: TxType) {
    set({
      type,
      categoryId: null,
      toAccountId: type === "transferencia" ? tx.toAccountId : null,
      paidByPartnerPersonal: type === "despesa" ? tx.paidByPartnerPersonal : false,
      partnerId: type === "aporte" || type === "retirada" || (type === "despesa" && tx.paidByPartnerPersonal) ? tx.partnerId : null,
      channel: type === "receita" ? tx.channel : null,
      accountId: tx.accountId ?? accounts[0]?.id ?? null,
    });
  }

  async function attach(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const isPdf = file.type === "application/pdf";
      if (!isPdf && !file.type.startsWith("image/")) throw new Error("Envie uma foto ou um PDF.");
      if (isPdf && file.size > 10 * 1024 * 1024) throw new Error("PDF muito grande (máx. 10 MB).");
      const blob = isPdf ? file : await resizeImage(file, 1800, 0.85);
      set({ attachmentPath: await uploadReceipt(blob, isPdf ? "pdf" : "jpg") });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível anexar.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const cents = parseMoney(amountText);
    const final: TxInput = { ...tx, amountCents: locked ? tx.amountCents : Math.abs(cents ?? 0), description: tx.description.trim() };
    if (!locked) {
      if (!cents) return setError("Informe o valor.");
      if (final.type === "transferencia" && (!final.accountId || !final.toAccountId || final.accountId === final.toAccountId))
        return setError("Escolha a conta de origem e uma conta de destino diferente.");
      if (needsPartner && !final.partnerId) return setError("Escolha o sócio.");
      if (!final.paidByPartnerPersonal && final.type !== "aporte" && final.type !== "retirada" && !final.accountId) return setError("Escolha a conta.");
      if (final.paidByPartnerPersonal) final.accountId = null;
      if (final.type !== "transferencia") final.toAccountId = null;
      if (!needsPartner) final.partnerId = null;
      final.dueDate = final.status === "previsto" ? final.date : current?.dueDate ?? null;
    }
    if (final.description.length > 300) return setError("Descrição muito longa (máx. 300).");
    setBusy(true);
    try {
      await saveTransaction(final, current);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar.");
      setBusy(false);
    }
  }

  async function remove() {
    if (!current) return;
    setBusy(true);
    try {
      await deleteTransaction(current);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir.");
      setBusy(false);
    }
  }

  return (
    <Modal title={current ? "Editar lançamento" : "Novo lançamento"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 pb-2">
        {locked && current && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <Lock size={16} className="mt-0.5 shrink-0" />
            <span>
              <b>{SOURCE_LABEL[current.source]}</b>
              {current.orderRef ? ` · pedido ${current.orderRef}` : ""}. Lançamento automático/importado: dá para mudar só a categoria, a descrição e o comprovante.
            </span>
          </p>
        )}

        <fieldset disabled={locked} className="min-w-0 space-y-4 disabled:opacity-60">
          <div className="flex gap-1 overflow-x-auto no-scrollbar" role="radiogroup" aria-label="Tipo">
            {TYPES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={tx.type === t} onClick={() => changeType(t)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-extrabold ${tx.type === t ? "bg-ink text-on-ink" : "bg-surface text-ink/60 ring-1 ring-ink/10"}`}>
                {TX_TYPE_LABEL[t]}
              </button>
            ))}
          </div>

          <label className="block">
            <span className="label">Valor</span>
            <div className="flex items-baseline gap-2 rounded-xl bg-surface px-4 py-3 ring-1 ring-ink/10 focus-within:ring-2 focus-within:ring-brand/40">
              <span className="text-2xl font-black text-ink/40">R$</span>
              <input
                autoFocus={!current}
                inputMode="decimal"
                className="w-full min-w-0 bg-transparent text-4xl font-black outline-none"
                placeholder="0,00"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value.replace(/[^\d.,]/g, ""))}
                aria-label="Valor"
              />
            </div>
          </label>

          <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface p-1 ring-1 ring-ink/10" role="radiogroup" aria-label="Situação">
            {(["realizado", "previsto"] as const).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={tx.status === s} onClick={() => set({ status: s })}
                className={`rounded-lg py-2 text-sm font-extrabold ${tx.status === s ? "bg-ink text-on-ink" : "text-ink/60"}`}>
                {s === "realizado" ? (tx.type === "receita" ? "Recebido" : "Pago") : "Previsto"}
              </button>
            ))}
          </div>

          <Field label={tx.status === "previsto" ? "Vencimento" : "Data"}>
            <input type="date" className="input" value={tx.date} onChange={(e) => set({ date: e.target.value })} required />
          </Field>

          {tx.type === "despesa" && (
            <label className="flex items-center gap-3 rounded-xl bg-surface p-3 ring-1 ring-ink/10">
              <input type="checkbox" className="h-5 w-5 accent-brand" checked={tx.paidByPartnerPersonal}
                onChange={(e) => set({ paidByPartnerPersonal: e.target.checked, partnerId: e.target.checked ? tx.partnerId : null })} />
              <span className="font-bold">Paguei do meu bolso</span>
              <span className="text-xs text-ink/50">(não sai do caixa; vira crédito no acerto)</span>
            </label>
          )}

          {needsPartner && (
            <Field label="Sócio">
              <select className="input" value={tx.partnerId ?? ""} onChange={(e) => set({ partnerId: e.target.value || null })}>
                <option value="">Escolha…</option>
                {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
          )}

          {!tx.paidByPartnerPersonal && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tx.type === "transferencia" ? "De (conta)" : tx.type === "aporte" || tx.type === "retirada" ? "Conta (opcional)" : "Conta"}>
                <select className="input" value={tx.accountId ?? ""} onChange={(e) => set({ accountId: e.target.value || null })}>
                  <option value="">{tx.type === "aporte" || tx.type === "retirada" ? "Nenhuma (direto entre sócios)" : "Escolha…"}</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </Field>
              {tx.type === "transferencia" && (
                <Field label="Para (conta)">
                  <select className="input" value={tx.toAccountId ?? ""} onChange={(e) => set({ toAccountId: e.target.value || null })}>
                    <option value="">Escolha…</option>
                    {accounts.filter((a) => a.id !== tx.accountId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </Field>
              )}
            </div>
          )}

          {tx.type === "receita" && (
            <Field label="Canal de venda (opcional)">
              <select className="input" value={tx.channel ?? ""} onChange={(e) => set({ channel: (e.target.value || null) as Channel | null })}>
                <option value="">—</option>
                {(Object.keys(CHANNEL_LABEL) as Channel[]).map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
              </select>
            </Field>
          )}
        </fieldset>

        {hasCategory && (
          <Field label="Categoria">
            <select className="input" value={tx.categoryId ?? ""} onChange={(e) => set({ categoryId: e.target.value || null })}>
              <option value="">Sem categoria</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}

        <Field label="Descrição">
          <input className="input" value={tx.description} maxLength={300} onChange={(e) => set({ description: e.target.value })}
            placeholder={tx.type === "despesa" ? "Ex.: 3 rolos de PLA branco" : "Ex.: venda no pote da feira"} />
        </Field>

        <div>
          <span className="label">Comprovante (opcional)</span>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-outline py-2" onClick={() => cameraRef.current?.click()} disabled={busy}><Camera size={16} /> Tirar foto</button>
            <button type="button" className="btn-outline py-2" onClick={() => fileRef.current?.click()} disabled={busy}><Paperclip size={16} /> Arquivo</button>
            {tx.attachmentPath && (
              <>
                {attachUrl ? (
                  <a href={attachUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-bold text-brand underline"><FileText size={16} /> Ver comprovante</a>
                ) : (
                  <span className="text-sm text-ink/50">Comprovante anexado</span>
                )}
                <button type="button" className="text-sm text-ink/50 underline" onClick={() => set({ attachmentPath: null })}>remover</button>
              </>
            )}
          </div>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => attach(e.target.files?.[0])} />
          <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => attach(e.target.files?.[0])} />
        </div>

        {error && <p className="rounded-lg bg-brand-soft p-3 text-sm font-bold text-brand">{error}</p>}

        <div className="sticky bottom-0 -mx-5 flex flex-wrap gap-2 border-t border-ink/10 bg-page px-5 pt-3">
          <button className="btn-primary flex-1" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
          {current && onDuplicate && (
            <button type="button" className="btn-outline" onClick={() => onDuplicate(current)} disabled={busy}><Copy size={16} /> Duplicar</button>
          )}
          {current && canDelete(current) && (
            <ConfirmButton onConfirm={remove} className="btn-outline"><Trash2 size={16} /> Excluir</ConfirmButton>
          )}
        </div>
      </form>
    </Modal>
  );
}
