import { Check, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { markPaid } from "../../../lib/finance/api";
import { dueItems, dueSign, type DueItem } from "../../../lib/finance/calc";
import { addDays, formatCents, formatDay } from "../../../lib/finance/money";
import type { FinTransaction, TxInput } from "../../../lib/finance/types";
import TxForm, { blankTx, duplicateTx } from "./TxForm";
import { amountClass, Empty, ErrorBox, namesOf, signed, StatCard, type FinanceProps } from "./ui";

export default function Due({ data, today, reload }: FinanceProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ initial: TxInput; current?: FinTransaction } | null>(null);
  const names = useMemo(() => namesOf(data), [data]);
  const all = useMemo(() => dueItems(data, today, null), [data, today]);
  const limit = addDays(today, 30);
  const groups: { title: string; items: DueItem[] }[] = [
    { title: "Atrasados", items: all.filter((t) => t.atrasado) },
    { title: "Próximos 30 dias", items: all.filter((t) => !t.atrasado && t.vencimento <= limit) },
    { title: "Depois", items: all.filter((t) => t.vencimento > limit) },
  ];
  const in30 = all.filter((t) => t.vencimento <= limit);
  const pagar = in30.filter((t) => dueSign(t) < 0).reduce((s, t) => s + t.amountCents, 0);
  const receber = in30.filter((t) => dueSign(t) > 0).reduce((s, t) => s + t.amountCents, 0);

  async function pay(t: FinTransaction) {
    setBusy(t.id);
    setError(null);
    try {
      await markPaid(t, today);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao marcar como pago.");
    } finally {
      setBusy(null);
    }
  }

  const newPrevisto = () => setForm({ initial: { ...blankTx(today, data), status: "previsto" } });

  return (
    <section className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm text-ink/60">Contas previstas por vencimento. “Marcar como pago” vira realizado com a data de hoje.</p>
        <button className="btn-primary py-2" onClick={newPrevisto}><Plus size={16} /> Nova conta prevista</button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatCard label="A pagar (30 dias)" cents={pagar} />
        <StatCard label="A receber (30 dias)" cents={receber} />
        <StatCard label="Saldo previsto" cents={receber - pagar} tone="auto" />
      </div>
      <ErrorBox error={error} />

      {all.length === 0 ? (
        <Empty title="Nada a pagar ou receber">
          Cadastre contas fixas em <b>Configurações → Recorrências</b> e use “Gerar previstos”, ou crie um lançamento previsto.
        </Empty>
      ) : (
        groups.filter((g) => g.items.length).map((g) => (
          <div key={g.title} className="mt-6">
            <h2 className={`text-sm font-black uppercase tracking-wide ${g.title === "Atrasados" ? "text-brand" : "text-ink/50"}`}>{g.title}</h2>
            <ul className="mt-2 space-y-2">
              {g.items.map((t) => (
                <li key={t.id} className={`card flex flex-wrap items-center gap-3 p-3 ${t.atrasado ? "ring-brand/30" : ""}`}>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setForm({ initial: { ...t }, current: t })}>
                    <span className="block truncate font-bold">{t.description || names.category(t.categoryId) || "Sem descrição"}</span>
                    <span className="block text-xs text-ink/50">
                      Vence {formatDay(t.vencimento)}
                      {t.categoryId && ` · ${names.category(t.categoryId)}`}
                      {t.accountId && ` · ${names.account(t.accountId)}`}
                      {t.recurrenceId && " · recorrente"}
                    </span>
                  </button>
                  <span className={`font-black ${amountClass(t.type)}`}>{signed(t.type, t.amountCents)}</span>
                  <button className="btn-outline px-3 py-2 text-sm" disabled={busy === t.id} onClick={() => pay(t)}>
                    <Check size={16} /> {dueSign(t) > 0 ? "Marcar como recebido" : "Marcar como pago"}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {all.length > 0 && <p className="mt-4 text-xs text-ink/50">Total previsto em aberto: {formatCents(all.reduce((s, t) => s + dueSign(t) * t.amountCents, 0))}</p>}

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
