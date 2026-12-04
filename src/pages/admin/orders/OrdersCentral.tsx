/**
 * /painel — Central de pedidos: site, Mercado Livre, Shopee, TikTok Shop, venda direta/B2B num quadro só (fila de produção).
 * Carregado sob demanda pelo Admin.tsx.
 */
import { FileUp, Plus, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { dayOf, formatCents, monthKey, todayPV } from "../../../lib/finance/money";
import { CHANNEL_LABEL, type Channel } from "../../../lib/finance/types";
import { notifyStockChanged } from "../../../lib/costs/api";
import { boughtAfter, loadOptins, OPTIN_ORIGIN_LABEL, type Optin, type OptinOrigin } from "../../../lib/optin";
import { centralLocalMode, loadCentral, setFulfillment } from "../../../lib/orders/api";
import { OPEN_STAGES, type CentralOrder, type FulfillmentStatus } from "../../../lib/orders/types";
import { ErrorBox, StatCard } from "../finance/ui";
import Board from "./Board";
import ImportOrders from "./ImportOrders";
import ManualSale from "./ManualSale";
import MlPanel from "./MlPanel";
import OrderDetail from "./OrderDetail";

type PeriodKey = "hoje" | "7" | "30" | "90" | "tudo";
const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "hoje", label: "Hoje" },
  { key: "7", label: "7 dias" },
  { key: "30", label: "30 dias" },
  { key: "90", label: "90 dias" },
  { key: "tudo", label: "Tudo" },
];
const CHANNELS = Object.keys(CHANNEL_LABEL) as Channel[];

const digits = (s: string) => s.replace(/\D/g, "");

export default function OrdersCentral() {
  const [rows, setRows] = useState<CentralOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"quadro" | "importar">("quadro");
  const [channel, setChannel] = useState<Channel | "todos">("todos");
  const [period, setPeriod] = useState<PeriodKey>("30");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [optins, setOptins] = useState<Optin[] | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await loadCentral());
      setNow(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar os pedidos");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadOptins().then(setOptins).catch(() => setOptins(null)); // sem a 014: sem o card
  }, [load]);

  // prazo de envio "agora" anda sozinho (destaque de < 24 h)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  async function move(row: CentralOrder, f: FulfillmentStatus) {
    if (row.fulfillment === f) return;
    setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, fulfillment: f } : r)));
    try {
      await setFulfillment(row, f);
      // pedido do site sem venda vira venda ao sair de "novo"; recarrega para pegar o id novo
      // em produção: o banco baixou o estoque e gravou o custo real (ou o aviso)
      if (row.kind === "pedido" || row.channel === "site" || f === "em_producao") await load();
      if (f === "em_producao") notifyStockChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível mover o pedido");
      await load();
    }
  }

  const today = todayPV();
  const month = monthKey(today);

  const stats = useMemo(() => {
    const paid = rows.filter((r) => r.paymentStatus === "paga");
    const byChannel = (list: CentralOrder[]) => {
      const m = new Map<Channel, number>();
      for (const r of list) m.set(r.channel, (m.get(r.channel) ?? 0) + r.grossCents);
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    };
    const dayList = paid.filter((r) => dayOf(r.soldAt) === today);
    const monthList = paid.filter((r) => monthKey(dayOf(r.soldAt)) === month);
    return {
      novosHoje: rows.filter((r) => dayOf(r.soldAt) === today && r.fulfillment !== "cancelado").length,
      emProducao: rows.filter((r) => r.fulfillment === "em_producao").length,
      atrasados: rows.filter((r) => OPEN_STAGES.includes(r.fulfillment) && r.shipDeadline && new Date(r.shipDeadline).getTime() < now).length,
      dia: dayList.reduce((s, r) => s + r.grossCents, 0),
      mes: monthList.reduce((s, r) => s + r.grossCents, 0),
      // Lucro real = líquido do canal − custo de produção, só das vendas do mês que já têm custo calculado
      lucroMes: monthList.filter((r) => r.productionCents != null).reduce((s, r) => s + r.netCents - r.productionCents!, 0),
      comCusto: monthList.filter((r) => r.productionCents != null).length,
      semCusto: monthList.filter((r) => r.productionCents == null).length,
      diaCanais: byChannel(dayList),
      mesCanais: byChannel(monthList),
    };
  }, [rows, today, month, now]);

  const visible = useMemo(() => {
    const from =
      period === "tudo" ? null : period === "hoje" ? today : dayOf(new Date(Date.now() - (Number(period) - 1) * 86_400_000).toISOString());
    const term = q.trim().toLowerCase();
    const termDigits = digits(term);
    return rows.filter((r) => {
      if (channel !== "todos" && r.channel !== channel) return false;
      // Em aberto aparece sempre; o período filtra o que já saiu da fila
      if (from && !OPEN_STAGES.includes(r.fulfillment) && dayOf(r.soldAt) < from) return false;
      if (!term) return true;
      return (
        r.externalId.toLowerCase().includes(term) ||
        (r.buyerName ?? "").toLowerCase().includes(term) ||
        (termDigits.length >= 4 && digits(r.buyerPhone ?? "").includes(termDigits)) ||
        (r.trackingCode ?? "").toLowerCase().includes(term)
      );
    });
  }, [rows, channel, period, q, today]);

  const opened = rows.find((r) => r.id === openId) ?? null;
  const optinStats = useMemo(() => {
    if (!optins) return null;
    const active = optins.filter((o) => !o.canceladoEm);
    const bought = boughtAfter(active, rows);
    const by = (Object.keys(OPTIN_ORIGIN_LABEL) as OptinOrigin[])
      .map((k) => ({ k, n: active.filter((o) => o.origem === k).length, b: active.filter((o) => o.origem === k && bought.has(o.id)).length }))
      .filter((x) => x.n);
    return { total: active.length, bought: bought.size, by };
  }, [optins, rows]);
  const channelSummary = (list: [Channel, number][]) => (list.length ? list.map(([c, v]) => `${CHANNEL_LABEL[c]} ${formatCents(v)}`).join(" · ") : "Sem vendas pagas");

  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-black">Pedidos</h1>
        {centralLocalMode && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800">Modo local: dados só neste navegador</span>}
        <button onClick={() => setManual(true)} className="btn-primary py-2"><Plus size={16} /> Nova venda manual</button>
        <button onClick={load} className="btn-outline py-2"><RefreshCw size={16} /> Atualizar</button>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-6">
        <StatCard label="Novos hoje" text={String(stats.novosHoje)} />
        <StatCard label="Em produção" text={String(stats.emProducao)} />
        <div className={`card p-4 ${stats.atrasados ? "ring-2 ring-brand" : ""}`}>
          <p className="text-xs font-bold uppercase tracking-wide text-ink/50">Atrasados</p>
          <p className={`mt-1 text-2xl font-black ${stats.atrasados ? "text-brand" : ""}`}>{stats.atrasados}</p>
          <p className="mt-0.5 text-xs text-ink/50">Prazo de envio vencido</p>
        </div>
        <StatCard label="Faturamento hoje" cents={stats.dia} hint={channelSummary(stats.diaCanais)} />
        <StatCard label="Faturamento do mês" cents={stats.mes} hint={channelSummary(stats.mesCanais)} />
        <StatCard label="Lucro real do mês" cents={stats.lucroMes} tone="auto"
          hint={stats.comCusto ? `${stats.comCusto} vendas com custo${stats.semCusto ? ` · ${stats.semCusto} ainda sem (entram ao ir para produção)` : ""}` : "Aparece quando os pedidos entram em produção"} />
      </div>

      {optinStats && optinStats.total > 0 && (
        <Link to="/painel/clientes" className="card mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 p-4 text-sm hover:ring-ink/20">
          <span className="text-xs font-bold uppercase tracking-wide text-ink/50">Registrados pelo QR</span>
          <b className="text-lg">{optinStats.total}</b>
          <span className="text-ink/60">{optinStats.by.map((x) => `${OPTIN_ORIGIN_LABEL[x.k]} ${x.n} (${x.b} compraram)`).join(" · ")}</span>
          <span className="ml-auto font-bold text-deal">{optinStats.bought} já compraram depois pelo site/WhatsApp</span>
        </Link>
      )}

      {!centralLocalMode && <MlPanel onImported={load} />}

      <div className="mt-6 flex gap-1 border-b border-ink/10">
        {(["quadro", "importar"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-extrabold ${tab === t ? "border-brand text-ink" : "border-transparent text-ink/50 hover:text-ink"}`}>
            {t === "quadro" ? "Quadro de produção" : <><FileUp size={15} /> Importar Shopee / TikTok</>}
          </button>
        ))}
      </div>

      <ErrorBox error={error} />

      {tab === "importar" ? (
        <ImportOrders existing={rows} onDone={async () => { await load(); }} />
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <label className="relative min-w-0 flex-1 basis-60">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40" />
              <input className="input py-2 pl-9" placeholder="Buscar cliente, código, telefone ou rastreio" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar pedidos" />
            </label>
            <div className="flex max-w-full gap-1 overflow-x-auto no-scrollbar">
              {PERIODS.map((p) => (
                <button key={p.key} type="button" onClick={() => setPeriod(p.key)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-extrabold ${period === p.key ? "bg-ink text-on-ink" : "bg-surface text-ink/60 ring-1 ring-ink/5"}`}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2 flex max-w-full gap-1 overflow-x-auto pb-1 no-scrollbar">
            {(["todos", ...CHANNELS] as const).map((c) => (
              <button key={c} type="button" onClick={() => setChannel(c)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-extrabold ${channel === c ? "bg-ink text-on-ink" : "bg-surface text-ink/60 ring-1 ring-ink/5"}`}>
                {c === "todos" ? "Todos os canais" : CHANNEL_LABEL[c]}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink/50">Pedidos em aberto (novo, em produção, pronto) aparecem sempre; o período filtra os enviados, entregues e cancelados.</p>

          {loading && !rows.length ? (
            <p className="mt-6 text-ink/50">Carregando…</p>
          ) : !rows.length ? (
            <div className="card mt-4 p-8 text-center">
              <p className="text-lg font-black">Nenhum pedido ainda</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-ink/60">
                Os pedidos do site aparecem aqui sozinhos. Vendas do WhatsApp ou de empresas entram por “Nova venda manual”;
                Shopee e TikTok, pela importação do relatório; Mercado Livre, conectando a conta.
              </p>
            </div>
          ) : (
            <Board rows={visible} now={now} onOpen={(r) => setOpenId(r.id)} onMove={move} />
          )}
        </>
      )}

      {opened && <OrderDetail row={opened} onClose={() => setOpenId(null)} onMove={(f) => move(opened, f)} onSaved={load} />}
      {manual && <ManualSale onClose={() => setManual(false)} onSaved={async () => { setManual(false); await load(); }} />}
    </section>
  );
}
