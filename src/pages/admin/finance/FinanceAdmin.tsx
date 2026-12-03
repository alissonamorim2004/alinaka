/**
 * /painel/financeiro — carregado sob demanda (Recharts só baixa aqui).
 * Carrega todos os dados do financeiro uma vez e repassa para as abas; cada alteração chama reload().
 */
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { financeLocalMode, loadFinance } from "../../../lib/finance/api";
import { periodRange, type DateRange, type PeriodKey } from "../../../lib/finance/calc";
import { monthEnd, monthStart, todayPV } from "../../../lib/finance/money";
import type { FinanceData } from "../../../lib/finance/types";
import Due from "./Due";
import ImportCsv from "./ImportCsv";
import Overview from "./Overview";
import Partners from "./Partners";
import Settings from "./Settings";
import Transactions from "./Transactions";
import { ErrorBox, type PeriodState } from "./ui";

const TABS = [
  { to: "", label: "Visão geral" },
  { to: "lancamentos", label: "Lançamentos" },
  { to: "pagar-receber", label: "A pagar/receber" },
  { to: "socios", label: "Sócios" },
  { to: "configuracoes", label: "Configurações" },
  { to: "importar", label: "Importar planilha" },
];

export default function FinanceAdmin() {
  const [data, setData] = useState<FinanceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const today = todayPV();
  const [periodSel, setPeriodSel] = useState<{ key: PeriodKey; custom: DateRange }>({
    key: "mes",
    custom: { from: monthStart(today), to: monthEnd(today) },
  });
  const period: PeriodState = useMemo(
    () => ({ ...periodSel, range: periodRange(periodSel.key, today, periodSel.custom) }),
    [periodSel, today],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await loadFinance());
      setError(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro ao carregar o financeiro.";
      setError(/relation .* does not exist|could not find the table|schema cache/i.test(msg)
        ? "As tabelas do financeiro ainda não existem no banco. Rode a migration 011_financeiro.sql no Supabase."
        : msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const tab = ({ isActive }: { isActive: boolean }) =>
    `shrink-0 rounded-full px-3 py-1.5 text-sm font-extrabold transition ${isActive ? "bg-brand text-white" : "bg-surface text-ink/60 ring-1 ring-ink/5 hover:text-ink"}`;
  const props = data ? { data, today, reload } : null;

  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-black">Financeiro</h1>
        {financeLocalMode && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800">Modo local: dados só neste navegador</span>}
        <button onClick={reload} className="btn-outline py-2" disabled={loading}><RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Atualizar</button>
      </div>
      <nav className="mt-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to ? `/painel/financeiro/${t.to}` : "/painel/financeiro"} end className={tab}>{t.label}</NavLink>
        ))}
      </nav>
      <ErrorBox error={error} />
      {!props ? (
        loading && <p className="mt-6 text-ink/50">Carregando…</p>
      ) : (
        <Routes>
          <Route index element={<Overview {...props} period={period} onPeriod={setPeriodSel} />} />
          <Route path="lancamentos" element={<Transactions {...props} period={period} onPeriod={setPeriodSel} />} />
          <Route path="pagar-receber" element={<Due {...props} />} />
          <Route path="socios" element={<Partners {...props} />} />
          <Route path="configuracoes" element={<Settings {...props} />} />
          <Route path="importar" element={<ImportCsv {...props} />} />
          <Route path="*" element={<p className="mt-6 text-ink/50">Aba não encontrada.</p>} />
        </Routes>
      )}
    </section>
  );
}
