import { Download, Lock, Paperclip, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { inRange, totalsOf } from "../../../lib/finance/calc";
import { downloadCsv } from "../../../lib/finance/csv";
import { formatCents, formatDay } from "../../../lib/finance/money";
import {
  CHANNEL_LABEL,
  isLocked,
  SOURCE_LABEL,
  TX_TYPE_LABEL,
  type Channel,
  type FinTransaction,
  type TxInput,
  type TxType,
} from "../../../lib/finance/types";
import TxForm, { blankTx, duplicateTx } from "./TxForm";
import { amountClass, Empty, namesOf, PeriodFilter, signed, type FinanceProps, type PeriodState } from "./ui";

interface Filters {
  q: string;
  type: TxType | "";
  status: "" | "realizado" | "previsto";
  account: string;
  category: string;
  channel: Channel | "";
}

export default function Transactions({ data, today, reload, period, onPeriod }: FinanceProps & {
  period: PeriodState;
  onPeriod: (p: { key: PeriodState["key"]; custom: PeriodState["custom"] }) => void;
}) {
  const [f, setF] = useState<Filters>({ q: "", type: "", status: "", account: "", category: "", channel: "" });
  const [form, setForm] = useState<{ initial: TxInput; current?: FinTransaction } | null>(null);
  const names = useMemo(() => namesOf(data), [data]);

  const list = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return data.transactions
      .filter((t) => inRange(t.date, period.range))
      .filter((t) => !f.type || t.type === f.type)
      .filter((t) => !f.status || t.status === f.status)
      .filter((t) => !f.account || t.accountId === f.account || t.toAccountId === f.account)
      .filter((t) => !f.category || (f.category === "none" ? !t.categoryId : t.categoryId === f.category))
      .filter((t) => !f.channel || t.channel === f.channel)
      .filter((t) => !q || `${t.description} ${t.orderRef ?? ""} ${names.category(t.categoryId)}`.toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [data.transactions, period.range, f, names]);

  const realizados = totalsOf(list.filter((t) => t.status === "realizado"));
  const previstos = totalsOf(list.filter((t) => t.status === "previsto"));

  function exportCsv() {
    const rows = [
      ["Data", "Tipo", "Situação", "Vencimento", "Valor", "Conta", "Para conta", "Categoria", "Sócio", "Pago do bolso", "Canal", "Pedido", "Descrição", "Origem"],
      ...list.map((t) => [
        formatDay(t.date),
        TX_TYPE_LABEL[t.type],
        t.status === "realizado" ? "Realizado" : "Previsto",
        formatDay(t.dueDate),
        (t.amountCents / 100).toFixed(2).replace(".", ","),
        names.account(t.accountId),
        names.account(t.toAccountId),
        names.category(t.categoryId),
        names.partner(t.partnerId),
        t.paidByPartnerPersonal ? "Sim" : "",
        t.channel ? CHANNEL_LABEL[t.channel] : "",
        t.orderRef ?? "",
        t.description,
        SOURCE_LABEL[t.source],
      ]),
    ];
    downloadCsv(`alinaka-lancamentos-${period.range.from}-a-${period.range.to}.csv`, rows);
  }

  const open = (t: FinTransaction) => setForm({ initial: { ...t }, current: t });
  const set = (patch: Partial<Filters>) => setF((x) => ({ ...x, ...patch }));
  const activeAccounts = data.accounts;

  return (
    <section className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <PeriodFilter value={period} onChange={onPeriod} />
        <div className="ml-auto flex gap-2">
          <button className="btn-outline py-2" onClick={exportCsv} disabled={!list.length}><Download size={16} /> Exportar CSV</button>
          <button className="btn-primary py-2" onClick={() => setForm({ initial: blankTx(today, data) })}><Plus size={16} /> Novo lançamento</button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-6">
        <label className="relative col-span-2">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/40" />
          <input className="input py-2 pl-9 text-sm" placeholder="Buscar descrição, pedido…" value={f.q} onChange={(e) => set({ q: e.target.value })} />
        </label>
        <select className="input py-2 text-sm" value={f.type} onChange={(e) => set({ type: e.target.value as TxType | "" })} aria-label="Tipo">
          <option value="">Todos os tipos</option>
          {(Object.keys(TX_TYPE_LABEL) as TxType[]).map((t) => <option key={t} value={t}>{TX_TYPE_LABEL[t]}</option>)}
        </select>
        <select className="input py-2 text-sm" value={f.status} onChange={(e) => set({ status: e.target.value as Filters["status"] })} aria-label="Situação">
          <option value="">Realizados e previstos</option>
          <option value="realizado">Realizados</option>
          <option value="previsto">Previstos</option>
        </select>
        <select className="input py-2 text-sm" value={f.account} onChange={(e) => set({ account: e.target.value })} aria-label="Conta">
          <option value="">Todas as contas</option>
          {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select className="input py-2 text-sm" value={f.category} onChange={(e) => set({ category: e.target.value })} aria-label="Categoria">
          <option value="">Todas as categorias</option>
          <option value="none">Sem categoria</option>
          {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="mt-2 flex gap-1 overflow-x-auto no-scrollbar">
        {(["", ...Object.keys(CHANNEL_LABEL)] as (Channel | "")[]).map((c) => (
          <button key={c || "all"} onClick={() => set({ channel: c })}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-extrabold ${f.channel === c ? "bg-ink text-on-ink" : "bg-surface text-ink/60 ring-1 ring-ink/5"}`}>
            {c ? CHANNEL_LABEL[c] : "Todos os canais"}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        data.transactions.length === 0 ? (
          <Empty title="Nenhum lançamento ainda">
            Comece registrando o que já foi gasto (filamento, impressora, embalagem) e o que entrou. Vendas pagas do site entram sozinhas.
          </Empty>
        ) : (
          <Empty title="Nada neste filtro">Mude o período ou limpe os filtros.</Empty>
        )
      ) : (
        <>
          {/* Desktop: tabela */}
          <div className="card mt-4 hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-ink/10 text-left text-xs uppercase tracking-wide text-ink/50">
                <tr>
                  <th className="px-4 py-3">Data</th>
                  <th className="px-4 py-3">Descrição</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Conta</th>
                  <th className="px-4 py-3 text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id} onClick={() => open(t)} className="cursor-pointer border-b border-ink/5 last:border-0 hover:bg-cream/60">
                    <td className="whitespace-nowrap px-4 py-2.5">
                      {formatDay(t.date)}
                      {t.status === "previsto" && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">PREVISTO</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-bold">{t.description || TX_TYPE_LABEL[t.type]}</span>
                      <TxBadges t={t} partner={names.partner(t.partnerId)} />
                    </td>
                    <td className="px-4 py-2.5">
                      {t.categoryId ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: names.categoryColor(t.categoryId) ?? "#999" }} />
                          {names.category(t.categoryId)}
                        </span>
                      ) : (
                        <span className="text-ink/40">{t.type === "receita" || t.type === "despesa" ? "Sem categoria" : TX_TYPE_LABEL[t.type]}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-ink/70">
                      {t.paidByPartnerPersonal ? "Bolso do sócio" : t.type === "transferencia" ? `${names.account(t.accountId)} → ${names.account(t.toAccountId)}` : names.account(t.accountId) || "—"}
                    </td>
                    <td className={`whitespace-nowrap px-4 py-2.5 text-right font-black ${amountClass(t.type)}`}>{signed(t.type, t.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Celular: cartões */}
          <ul className="mt-4 space-y-2 md:hidden">
            {list.map((t) => (
              <li key={t.id}>
                <button onClick={() => open(t)} className="card flex w-full items-start gap-3 p-3 text-left">
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: names.categoryColor(t.categoryId) ?? "#bbb" }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{t.description || TX_TYPE_LABEL[t.type]}</span>
                    <span className="block text-xs text-ink/50">
                      {formatDay(t.date)} · {names.category(t.categoryId) || TX_TYPE_LABEL[t.type]}
                      {t.status === "previsto" && " · previsto"}
                    </span>
                    <TxBadges t={t} partner={names.partner(t.partnerId)} />
                  </span>
                  <span className={`shrink-0 font-black ${amountClass(t.type)}`}>{signed(t.type, t.amountCents)}</span>
                </button>
              </li>
            ))}
          </ul>

          <div className="card mt-3 grid gap-2 p-4 text-sm sm:grid-cols-3">
            <p>Entradas realizadas<br /><b className="text-lg text-deal">{formatCents(realizados.entradas)}</b></p>
            <p>Saídas realizadas<br /><b className="text-lg">{formatCents(realizados.saidas)}</b></p>
            <p>Saldo realizado<br /><b className={`text-lg ${realizados.saldo < 0 ? "text-brand" : ""}`}>{formatCents(realizados.saldo)}</b></p>
            {(previstos.entradas > 0 || previstos.saidas > 0) && (
              <p className="text-ink/60 sm:col-span-3">
                Previstos no período: {formatCents(previstos.entradas)} a receber e {formatCents(previstos.saidas)} a pagar.
              </p>
            )}
            <p className="text-xs text-ink/50 sm:col-span-3">
              {list.length} {list.length === 1 ? "lançamento" : "lançamentos"}. Saídas incluem investimentos e o que foi pago do bolso; transferências não entram nos totais.
            </p>
          </div>
        </>
      )}

      {form && (
        <TxForm
          key={form.current?.id ?? "novo" + form.initial.date + form.initial.type + form.initial.amountCents}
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

function TxBadges({ t, partner }: { t: FinTransaction; partner: string }) {
  const tags: string[] = [];
  if (isLocked(t)) tags.push(SOURCE_LABEL[t.source]);
  if (t.recurrenceId) tags.push("Recorrente");
  if (t.paidByPartnerPersonal) tags.push(`Bolso: ${partner}`);
  else if (partner) tags.push(partner);
  if (t.channel) tags.push(CHANNEL_LABEL[t.channel]);
  if (!tags.length && !t.attachmentPath) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {tags.map((x, i) => (
        <span key={x} className="inline-flex items-center gap-1 rounded bg-ink/5 px-1.5 py-0.5 text-[10px] font-bold text-ink/60">
          {i === 0 && isLocked(t) && <Lock size={10} />}
          {x}
        </span>
      ))}
      {t.attachmentPath && <span className="inline-flex items-center gap-1 rounded bg-ink/5 px-1.5 py-0.5 text-[10px] font-bold text-ink/60"><Paperclip size={10} /> comprovante</span>}
    </span>
  );
}
