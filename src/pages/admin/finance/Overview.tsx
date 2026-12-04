import { AlertTriangle } from "lucide-react";
import { useMemo, useState } from "react";
import { accountBalances, expensesByCategory, lastMonths, overview, realProfit, salesByChannel } from "../../../lib/finance/calc";
import { setSaleFee } from "../../../lib/finance/api";
import { centsToInput, formatCents, formatDay, dayOf, parseMoney } from "../../../lib/finance/money";
import { ACCOUNT_KIND_LABEL, CHANNEL_LABEL, type ChannelSale } from "../../../lib/finance/types";
import { MonthlyChart, RankChart } from "./Charts";
import { Empty, PeriodFilter, StatCard, type FinanceProps, type PeriodState } from "./ui";

const pct = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export default function Overview({ data, today, reload, period, onPeriod }: FinanceProps & {
  period: PeriodState;
  onPeriod: (p: { key: PeriodState["key"]; custom: PeriodState["custom"] }) => void;
}) {
  const ov = useMemo(() => overview(data, period.range, today), [data, period.range, today]);
  const months = useMemo(() => lastMonths(data, today, 6), [data, today]);
  const real = useMemo(() => realProfit(data, period.range), [data, period.range]);
  const expenses = useMemo(() => {
    const all = expensesByCategory(data, period.range);
    if (all.length <= 8) return all;
    const rest = all.slice(7).reduce((s, x) => s + x.cents, 0);
    return [...all.slice(0, 7), { id: "_outras", name: "Outras categorias", cents: rest }];
  }, [data, period.range]);
  const channels = useMemo(
    () => salesByChannel(data, period.range).map((c) => ({ name: c.channel ? CHANNEL_LABEL[c.channel] : "Sem canal", cents: c.cents })),
    [data, period.range],
  );
  const balances = useMemo(() => accountBalances(data, today), [data, today]);
  const zeroFee = data.sales.filter((s) => s.channel === "site" && s.status === "paga" && s.feeCents === 0 && !s.raw?.fee_checked);
  const hasMonths = months.some((m) => m.receitas || m.despesas);
  const empty = data.transactions.length === 0 && data.accounts.every((a) => a.openingCents === 0);

  return (
    <section className="pt-4">
      <PeriodFilter value={period} onChange={onPeriod} />

      {empty && (
        <Empty title="O financeiro está zerado">
          Comece em <b>Configurações</b>: confira as contas (já existe a “Caixa Alinaka”) e coloque o saldo inicial de cada uma.
          Depois registre os gastos e aportes em <b>Lançamentos</b>. As vendas pagas do site entram sozinhas.
        </Empty>
      )}

      {zeroFee.length > 0 && <ZeroFeeWarning sales={zeroFee} reload={reload} />}

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Caixa total hoje" cents={ov.caixa} tone="auto" hint="Bancos, carteira MP e dinheiro" />
        <StatCard label="Resultado do período" cents={ov.result.resultado} tone="auto" hint="Receitas − custos − despesas − impostos" />
        <StatCard label="Margem" text={ov.margem == null ? "—" : pct.format(ov.margem)} hint={ov.margem == null ? "Sem receita no período" : "Resultado ÷ receitas"} />
        <StatCard label="Investido até agora" cents={ov.investidoTotal} hint="Impressoras, estrutura (fora do resultado)" />
        <StatCard label="A pagar (30 dias)" cents={ov.aPagar30} hint="Previstos, inclusive atrasados" />
        <StatCard label="A receber" cents={ov.aReceber} hint={`Saldos de marketplace ${formatCents(ov.saldoMarketplaces)} + previstos ${formatCents(ov.aReceberPrevisto30)}`} />
        <StatCard label="Capital de giro" cents={ov.capitalGiro} tone="auto" hint="Caixa + a receber − a pagar 30 dias" />
        <StatCard label="Receitas do período" cents={ov.result.receitas} hint={`Custos ${formatCents(ov.result.custoProduto)} · despesas ${formatCents(ov.result.operacional + ov.result.impostos)}`} />
        {real.comCusto + real.semCusto > 0 && (
          <StatCard label="Lucro real das vendas" cents={real.lucroCents} tone="auto"
            hint={real.comCusto ? `Líquido − custo de produção (${formatCents(real.custoCents)}) de ${real.comCusto} vendas${real.semCusto ? ` · ${real.semCusto} sem custo ainda` : ""}` : `${real.semCusto} vendas sem custo: aparece quando entram em produção`} />
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="card p-5">
          <h2 className="font-black">Receitas × despesas — últimos 6 meses</h2>
          <p className="text-xs text-ink/50">Realizados. Despesas sem investimento.</p>
          {hasMonths ? (
            <>
              <MonthlyChart rows={months} />
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer font-bold text-ink/60">Ver em tabela</summary>
                <table className="mt-2 w-full">
                  <thead className="text-left text-xs text-ink/50"><tr><th>Mês</th><th className="text-right">Receitas</th><th className="text-right">Despesas</th><th className="text-right">Resultado</th></tr></thead>
                  <tbody>
                    {months.map((m) => (
                      <tr key={m.key} className="border-t border-ink/5">
                        <td className="py-1">{m.label}</td>
                        <td className="text-right">{formatCents(m.receitas)}</td>
                        <td className="text-right">{formatCents(m.despesas)}</td>
                        <td className={`text-right font-bold ${m.resultado < 0 ? "text-brand" : ""}`}>{formatCents(m.resultado)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          ) : (
            <p className="py-16 text-center text-sm text-ink/50">Sem receitas ou despesas realizadas nos últimos 6 meses.</p>
          )}
        </div>

        <div className="card p-5">
          <h2 className="font-black">Saldo por conta</h2>
          {data.accounts.length === 0 ? (
            <p className="py-6 text-sm text-ink/50">Nenhuma conta cadastrada.</p>
          ) : (
            <ul className="mt-3 divide-y divide-ink/5 text-sm">
              {data.accounts.filter((a) => a.active || balances[a.id] !== 0).map((a) => (
                <li key={a.id} className="flex items-center gap-2 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{a.name}</span>
                    <span className="text-xs text-ink/50">{ACCOUNT_KIND_LABEL[a.kind]}{a.active ? "" : " · inativa"}</span>
                  </span>
                  <span className={`ml-auto font-black ${balances[a.id] < 0 ? "text-brand" : ""}`}>{formatCents(balances[a.id] ?? 0)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="font-black">Despesas por categoria</h2>
          <p className="text-xs text-ink/50">No período, sem investimentos.</p>
          {expenses.length ? <RankChart rows={expenses} /> : <p className="py-10 text-center text-sm text-ink/50">Nenhuma despesa realizada no período.</p>}
        </div>
        <div className="card p-5">
          <h2 className="font-black">Vendas por canal</h2>
          <p className="text-xs text-ink/50">Receitas realizadas no período.</p>
          {channels.length ? <RankChart rows={channels} /> : <p className="py-10 text-center text-sm text-ink/50">Nenhuma venda realizada no período.</p>}
        </div>
      </div>
    </section>
  );
}

function ZeroFeeWarning({ sales, reload }: { sales: ChannelSale[]; reload: () => Promise<void> }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(s: ChannelSale, cents: number) {
    setBusy(s.id);
    setError(null);
    try {
      await setSaleFee(s, cents);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar a taxa.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-4 rounded-xl bg-amber-50 p-4 ring-1 ring-amber-200">
      <p className="flex items-center gap-2 font-black text-amber-900">
        <AlertTriangle size={18} /> {sales.length === 1 ? "1 venda do site está" : `${sales.length} vendas do site estão`} sem taxa registrada
      </p>
      <p className="mt-1 text-sm text-amber-900/80">
        O Mercado Pago não informou a taxa (ou o pedido foi marcado como pago à mão), então o resultado está maior do que o real.
        Se foi pago pelo Mercado Pago, copie a taxa do extrato do MP. Se foi Pix direto, marque “sem taxa”.
      </p>
      {error && <p className="mt-2 text-sm font-bold text-brand">{error}</p>}
      <ul className="mt-3 space-y-2">
        {sales.slice(0, 10).map((s) => {
          const cents = parseMoney(values[s.id] ?? "");
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface p-2 text-sm">
              <span className="font-bold">{s.externalId}</span>
              <span className="text-ink/60">{formatDay(dayOf(s.soldAt))} · {formatCents(s.grossCents)}</span>
              <span className="ml-auto flex items-center gap-2">
                <input className="input w-28 py-1.5 text-sm" inputMode="decimal" placeholder={centsToInput(0)} aria-label={`Taxa da venda ${s.externalId}`}
                  value={values[s.id] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [s.id]: e.target.value }))} />
                <button className="btn-primary px-3 py-1.5 text-sm" disabled={busy === s.id || !cents || cents < 0} onClick={() => save(s, cents!)}>Salvar taxa</button>
                <button className="btn-outline px-3 py-1.5 text-sm" disabled={busy === s.id} onClick={() => save(s, 0)}>Sem taxa</button>
              </span>
            </li>
          );
        })}
      </ul>
      {sales.length > 10 && <p className="mt-2 text-xs text-amber-900/70">Mostrando as 10 primeiras.</p>}
    </div>
  );
}
