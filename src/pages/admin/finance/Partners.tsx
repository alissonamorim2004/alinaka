import { Handshake, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { saveTransaction } from "../../../lib/finance/api";
import { partnerSettlement, reimbursementFor, settlementTransfers, type SettlementTransfer } from "../../../lib/finance/calc";
import { formatCents, formatDay } from "../../../lib/finance/money";
import { TX_TYPE_LABEL, type FinTransaction, type TxInput, type TxType } from "../../../lib/finance/types";
import TxForm, { blankTx, duplicateTx } from "./TxForm";
import { Empty, ErrorBox, Field, Modal, namesOf, type FinanceProps } from "./ui";

export default function Partners({ data, today, reload }: FinanceProps) {
  const rows = useMemo(() => partnerSettlement(data), [data]);
  const transfers = useMemo(() => settlementTransfers(rows), [rows]);
  const names = useMemo(() => namesOf(data), [data]);
  const [form, setForm] = useState<{ initial: TxInput; current?: FinTransaction } | null>(null);
  const [settle, setSettle] = useState<SettlementTransfer | null>(null);
  const history = useMemo(
    () =>
      data.transactions
        .filter((t) => t.status === "realizado" && t.partnerId && (t.type === "aporte" || t.type === "retirada" || t.paidByPartnerPersonal))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [data.transactions],
  );
  const preset = (type: TxType) => setForm({ initial: { ...blankTx(today, data, type), accountId: null } });

  return (
    <section className="pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto max-w-2xl text-sm text-ink/60">
          Contribuição = aportes + despesas pagas do bolso − retiradas. Cada sócio “deveria” ter colocado o total × o percentual dele.
        </p>
        <button className="btn-outline py-2" onClick={() => preset("aporte")}><Plus size={16} /> Aporte</button>
        <button className="btn-outline py-2" onClick={() => preset("retirada")}><Plus size={16} /> Retirada</button>
        <button className="btn-outline py-2" onClick={() => setForm({ initial: { ...blankTx(today, data, "despesa"), paidByPartnerPersonal: true, accountId: null } })}>
          <Plus size={16} /> Paguei do bolso
        </button>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {rows.map((r) => (
          <div key={r.partnerId} className="card p-5">
            <div className="flex items-baseline gap-2">
              <h2 className="text-xl font-black">{r.name}</h2>
              <span className="text-sm text-ink/50">{r.share}% da sociedade</span>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-ink/60">Aportes</dt><dd className="text-right font-bold">{formatCents(r.aportes)}</dd>
              <dt className="text-ink/60">Pago do bolso</dt><dd className="text-right font-bold">{formatCents(r.pagoDoBolso)}</dd>
              <dt className="text-ink/60">Retiradas</dt><dd className="text-right font-bold">− {formatCents(r.retiradas)}</dd>
              <dt className="border-t border-ink/10 pt-1 font-bold">Contribuição</dt><dd className="border-t border-ink/10 pt-1 text-right font-black">{formatCents(r.contribuicao)}</dd>
              <dt className="text-ink/60">Deveria ter colocado</dt><dd className="text-right font-bold">{formatCents(r.deveria)}</dd>
              <dt className="font-bold">Saldo</dt>
              <dd className={`text-right font-black ${r.saldo < 0 ? "text-brand" : r.saldo > 0 ? "text-deal" : ""}`}>
                {r.saldo > 0 ? "+ " : ""}{formatCents(r.saldo)}
              </dd>
            </dl>
          </div>
        ))}
      </div>

      <div className="card mt-4 p-5">
        <h2 className="font-black">Acerto</h2>
        {transfers.length === 0 ? (
          <p className="mt-1 text-ink/60">{rows.some((r) => r.contribuicao !== 0) ? "Tudo certo: cada um colocou a parte dele." : "Nenhum aporte, retirada ou despesa paga do bolso ainda."}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {transfers.map((t) => (
              <li key={t.fromId + t.toId} className="flex flex-wrap items-center gap-3">
                <p className="text-lg"><b>{t.fromName}</b> deve <b>{formatCents(t.cents)}</b> ao <b>{t.toName}</b></p>
                <button className="btn-primary ml-auto py-2" onClick={() => setSettle(t)}><Handshake size={16} /> Registrar acerto</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <h2 className="mt-6 text-sm font-black uppercase tracking-wide text-ink/50">Movimentos dos sócios</h2>
      {history.length === 0 ? (
        <Empty title="Sem movimentos ainda">Registre os aportes (dinheiro que cada um colocou) e as despesas que alguém pagou do próprio bolso.</Empty>
      ) : (
        <ul className="mt-2 space-y-2">
          {history.map((t) => (
            <li key={t.id}>
              <button className="card flex w-full items-center gap-3 p-3 text-left" onClick={() => setForm({ initial: { ...t }, current: t })}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{t.description || TX_TYPE_LABEL[t.type]}</span>
                  <span className="block text-xs text-ink/50">
                    {formatDay(t.date)} · {names.partner(t.partnerId)} · {t.paidByPartnerPersonal ? "pago do bolso" : TX_TYPE_LABEL[t.type].toLowerCase()}
                    {t.accountId && ` · ${names.account(t.accountId)}`}
                  </span>
                </span>
                <span className="font-black">{t.type === "retirada" ? "− " : "+ "}{formatCents(t.amountCents)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {settle && (
        <SettleModal
          transfer={settle}
          reimburse={reimbursementFor(rows.find((r) => r.partnerId === settle.toId)!, rows)}
          data={data}
          today={today}
          onClose={() => setSettle(null)}
          onDone={() => {
            setSettle(null);
            reload();
          }}
        />
      )}
      {form && (
        <TxForm
          data={data}
          today={today}
          initial={form.initial}
          current={form.current}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            reload();
          }}
          onDuplicate={(t) => setForm({ initial: duplicateTx(t, today) })}
        />
      )}
    </section>
  );
}

/**
 * Duas formas de acertar:
 * - direto: o devedor paga o credor fora da empresa → aporte do devedor + retirada do credor, sem conta (caixa não muda);
 * - empresa devolve: a empresa paga o credor → retirada do credor saindo de uma conta (valor maior, porque
 *   devolver capital também reduz a parte que ele deveria ter colocado).
 */
function SettleModal({ transfer, reimburse, data, today, onClose, onDone }: {
  transfer: SettlementTransfer;
  reimburse: number;
  data: FinanceProps["data"];
  today: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"direto" | "empresa">("direto");
  const [accountId, setAccountId] = useState(data.accounts.find((a) => a.active)?.id ?? "");
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    const base = { ...blankTx(date, data), accountId: null, status: "realizado" as const };
    try {
      if (mode === "direto") {
        await saveTransaction({ ...base, type: "aporte", partnerId: transfer.fromId, amountCents: transfer.cents, description: `Acerto: ${transfer.fromName} pagou ${transfer.toName}` });
        await saveTransaction({ ...base, type: "retirada", partnerId: transfer.toId, amountCents: transfer.cents, description: `Acerto: ${transfer.toName} recebeu de ${transfer.fromName}` });
      } else {
        if (!accountId) throw new Error("Escolha a conta de onde sai o dinheiro.");
        await saveTransaction({ ...base, type: "retirada", partnerId: transfer.toId, accountId, amountCents: reimburse, description: `Acerto: empresa devolveu a ${transfer.toName}` });
      }
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao registrar o acerto.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Registrar acerto" onClose={onClose}>
      <div className="space-y-4">
        <label className={`block cursor-pointer rounded-xl p-4 ring-1 ${mode === "direto" ? "bg-surface ring-2 ring-brand" : "ring-ink/10"}`}>
          <input type="radio" name="modo" className="mr-2 accent-brand" checked={mode === "direto"} onChange={() => setMode("direto")} />
          <b>{transfer.fromName} paga {formatCents(transfer.cents)} direto ao {transfer.toName}</b>
          <span className="mt-1 block text-sm text-ink/60">O dinheiro não passa pela empresa. Registra um aporte de {transfer.fromName} e uma retirada de {transfer.toName}, sem conta.</span>
        </label>
        <label className={`block cursor-pointer rounded-xl p-4 ring-1 ${mode === "empresa" ? "bg-surface ring-2 ring-brand" : "ring-ink/10"}`}>
          <input type="radio" name="modo" className="mr-2 accent-brand" checked={mode === "empresa"} onChange={() => setMode("empresa")} disabled={reimburse <= 0} />
          <b>A empresa devolve {formatCents(reimburse)} ao {transfer.toName}</b>
          <span className="mt-1 block text-sm text-ink/60">Sai do caixa como retirada de {transfer.toName}. O valor é maior porque, ao devolver capital, a parte que cada um deveria ter colocado também diminui.</span>
        </label>
        {mode === "empresa" && (
          <Field label="Sai da conta">
            <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Escolha…</option>
              {data.accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Data">
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <ErrorBox error={error} />
        <button className="btn-primary w-full" disabled={busy} onClick={confirm}>{busy ? "Registrando…" : "Confirmar acerto"}</button>
      </div>
    </Modal>
  );
}
