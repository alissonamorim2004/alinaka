/**
 * /painel/orcamento — calculadora, orçamentos salvos e parâmetros de custo/taxas. Carregado sob demanda pelo Admin.tsx.
 */
import { ClipboardCopy, FilePlus2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  costsLocalMode,
  deleteChannelFee,
  deleteQuote,
  loadChannelFees,
  loadCostSettings,
  loadQuotes,
  loadStock,
  saveChannelFee,
  saveCostSettings,
  setQuoteStatus,
  type StockData,
} from "../../../lib/costs/api";
import { DEFAULT_SETTINGS, type ChannelFee, type CostSettings } from "../../../lib/costs/pricing";
import { QUOTE_STATUS_LABEL, type Quote, type QuoteStatus } from "../../../lib/costs/types";
import { centsToInput, formatCents, formatDay, parseMoney, todayPV } from "../../../lib/finance/money";
import { CHANNEL_LABEL, type Channel } from "../../../lib/finance/types";
import { ConfirmButton, ErrorBox, Field } from "../finance/ui";
import { fmtNum, parseNum } from "../stock/StockAdmin";
import Calculator, { calcFromQuote, emptyCalc, whatsappSummary, type CalcState } from "./Calculator";

type Tab = "calc" | "salvos" | "custos";

export default function QuoteAdmin() {
  const [tab, setTab] = useState<Tab>("calc");
  const [settings, setSettings] = useState<CostSettings | null>(null);
  const [fees, setFees] = useState<ChannelFee[]>([]);
  const [stock, setStock] = useState<StockData>({ spools: [], supplies: [] });
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [calc, setCalc] = useState<CalcState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, f, st, q] = await Promise.all([loadCostSettings(), loadChannelFees(), loadStock(), loadQuotes()]);
      setSettings(s);
      setFees(f);
      setStock(st);
      setQuotes(q);
      setCalc((c) => c ?? emptyCalc(s));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar");
      setSettings((s) => s ?? DEFAULT_SETTINGS);
      setCalc((c) => c ?? emptyCalc(DEFAULT_SETTINGS));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const tabBtn = (t: Tab, label: string) => (
    <button key={t} type="button" onClick={() => setTab(t)}
      className={`-mb-px border-b-2 px-4 py-2 text-sm font-extrabold ${tab === t ? "border-brand text-ink" : "border-transparent text-ink/50 hover:text-ink"}`}>
      {label}
    </button>
  );

  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-black">Orçamento</h1>
        {costsLocalMode && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800">Modo local: dados só neste navegador</span>}
        {tab === "calc" && settings && (
          <button className="btn-outline py-2" onClick={() => setCalc(emptyCalc(settings))}><FilePlus2 size={16} /> Novo orçamento</button>
        )}
      </div>
      <div className="mt-4 flex gap-1 border-b border-ink/10">
        {tabBtn("calc", "Calculadora")}
        {tabBtn("salvos", `Orçamentos salvos${quotes.length ? ` (${quotes.length})` : ""}`)}
        {tabBtn("custos", "Custos e taxas")}
      </div>
      <ErrorBox error={error} />
      {!settings || !calc ? (
        <p className="mt-6 text-ink/50">Carregando…</p>
      ) : tab === "calc" ? (
        <Calculator state={calc} setState={setCalc} settings={settings} fees={fees} stock={stock}
          onSaved={(q) => setQuotes((list) => [q, ...list.filter((x) => x.id !== q.id)])} />
      ) : tab === "salvos" ? (
        <QuoteList quotes={quotes} onOpen={(q) => { setCalc(calcFromQuote(q, settings)); setTab("calc"); }} onChanged={load} />
      ) : (
        <CostsPanel settings={settings} fees={fees} onSaved={load} />
      )}
    </section>
  );
}

const STATUS_CLS: Record<QuoteStatus, string> = {
  rascunho: "bg-ink/10 text-ink/70",
  enviado: "bg-sky-100 text-sky-800",
  aprovado: "bg-emerald-100 text-emerald-800",
  recusado: "bg-brand-soft text-brand",
};

function QuoteList({ quotes, onOpen, onChanged }: { quotes: Quote[]; onOpen: (q: Quote) => void; onChanged: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const today = todayPV();
  if (!quotes.length) return <p className="mt-6 text-ink/60">Nenhum orçamento salvo ainda. Monte um na calculadora e clique em “Salvar orçamento”.</p>;
  return (
    <div className="mt-4">
      <ErrorBox error={error} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-cream text-left text-xs uppercase tracking-wide text-ink/50">
            <tr><th className="px-3 py-2">Orçamento</th><th className="px-3 py-2">Cliente</th><th className="px-3 py-2 text-right">Qtd</th><th className="px-3 py-2 text-right">Preço/peça</th><th className="px-3 py-2 text-right">Lucro/peça</th><th className="px-3 py-2">Validade</th><th className="px-3 py-2">Situação</th><th className="px-3 py-2" /></tr>
          </thead>
          <tbody>
            {quotes.map((q) => {
              const expired = q.validade < today && (q.status === "rascunho" || q.status === "enviado");
              return (
                <tr key={q.id} className="border-t border-ink/5">
                  <td className="px-3 py-2"><button type="button" className="text-left font-bold hover:text-brand" onClick={() => onOpen(q)}>{q.titulo}</button><span className="block text-xs text-ink/50">{CHANNEL_LABEL[q.canal]}{q.saleId && " · virou pedido"}</span></td>
                  <td className="max-w-40 truncate px-3 py-2">{q.cliente || "—"}</td>
                  <td className="px-3 py-2 text-right">{q.quantidade}</td>
                  <td className="px-3 py-2 text-right font-bold">{formatCents(q.precoUnitCents)}</td>
                  <td className="px-3 py-2 text-right text-ink/60">{formatCents(q.precoUnitCents - q.custoUnitCents)}<span className="block text-[11px]">antes da taxa</span></td>
                  <td className={`px-3 py-2 ${expired ? "font-bold text-brand" : ""}`}>{formatDay(q.validade)}{expired && " (vencido)"}</td>
                  <td className="px-3 py-2">
                    <select className={`rounded-full px-2 py-1 text-xs font-extrabold ${STATUS_CLS[q.status]}`} value={q.status} aria-label="Situação do orçamento"
                      onChange={async (e) => { setError(null); try { await setQuoteStatus(q, e.target.value as QuoteStatus); await onChanged(); } catch (err) { setError(err instanceof Error ? err.message : "Erro"); } }}>
                      {(Object.keys(QUOTE_STATUS_LABEL) as QuoteStatus[]).map((s) => <option key={s} value={s}>{QUOTE_STATUS_LABEL[s]}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      <button type="button" className="rounded-lg p-1.5 text-ink/50 hover:bg-ink/5" aria-label="Copiar resumo para WhatsApp" title={copied === q.id ? "Copiado!" : "Copiar resumo para WhatsApp"}
                        onClick={async () => { await navigator.clipboard.writeText(whatsappSummary(q)).catch(() => undefined); setCopied(q.id); }}>
                        <ClipboardCopy size={15} className={copied === q.id ? "text-deal" : ""} />
                      </button>
                      {!q.saleId && (
                        <ConfirmButton className="rounded-lg p-1.5 text-ink/40 hover:text-brand" confirmText="Excluir?"
                          onConfirm={async () => { try { await deleteQuote(q.id); await onChanged(); } catch (err) { setError(err instanceof Error ? err.message : "Erro"); } }}>
                          <Trash2 size={15} />
                        </ConfirmButton>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Custos e taxas
// ---------------------------------------------------------------------------------------------
type SettingKey = Exclude<keyof CostSettings, "b2bMargens">;
const MONEY: SettingKey[] = ["energiaTarifaKwhCents", "impressoraPrecoCents", "manutencaoHoraCents", "maoObraHoraCents", "filamentoKgPadraoCents"];
const FIELDS: { key: SettingKey; label: string; hint?: string }[] = [
  { key: "energiaTarifaKwhCents", label: "Tarifa de energia (R$/kWh)", hint: "Na conta de luz, com impostos" },
  { key: "consumoKw", label: "Consumo da impressora (kW)", hint: "A1 imprimindo PLA: ~0,10" },
  { key: "impressoraPrecoCents", label: "Preço da impressora (R$)" },
  { key: "impressoraVidaHoras", label: "Vida útil (horas)", hint: "Para diluir o preço por hora" },
  { key: "manutencaoHoraCents", label: "Manutenção por hora (R$)", hint: "Bico, PTFE, placa, peças" },
  { key: "maoObraHoraCents", label: "Mão de obra (R$/hora)" },
  { key: "falhaPct", label: "Falhas (%)", hint: "Sobre filamento + energia + máquina" },
  { key: "margemPadraoPct", label: "Margem padrão (%)" },
  { key: "alertaCarretelG", label: "Alerta de carretel (g)", hint: "Abaixo disso: alerta e a cor some da loja" },
  { key: "filamentoKgPadraoCents", label: "Filamento sem carretel (R$/kg)", hint: "Quando a cor não está no estoque" },
  { key: "fatorCasca", label: "Fator de casca (0–1)", hint: "Modo rápido: parte da peça que é parede" },
  { key: "vazaoGH", label: "Vazão (g/h)", hint: "Modo rápido: gramas impressas por hora" },
];
const toInput = (k: SettingKey, v: number) => (MONEY.includes(k) ? centsToInput(v) : String(v).replace(".", ","));

function CostsPanel({ settings, fees, onSaved }: { settings: CostSettings; fees: ChannelFee[]; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<Record<SettingKey, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, toInput(f.key, settings[f.key])])) as Record<SettingKey, string>);
  const [tiers, setTiers] = useState(settings.b2bMargens.map((t) => ({ min: String(t.min), margem: String(t.margemPct) })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  async function save() {
    setError(null);
    setOk(false);
    const next = { ...settings };
    for (const f of FIELDS) {
      const v = MONEY.includes(f.key) ? parseMoney(form[f.key]) : parseNum(form[f.key]);
      if (v == null || v < 0) return setError(`Valor inválido em “${f.label}”.`);
      next[f.key] = v;
    }
    if (next.fatorCasca > 1) return setError("Fator de casca vai de 0 a 1.");
    if (next.margemPadraoPct >= 100 || next.falhaPct > 100) return setError("Margem abaixo de 100% e falhas até 100%.");
    if (!next.impressoraVidaHoras || !next.vazaoGH) return setError("Vida útil e vazão precisam ser maiores que zero.");
    const parsed = tiers.map((t) => ({ min: Math.floor(parseNum(t.min) ?? 0), margemPct: parseNum(t.margem) ?? -1 }));
    if (parsed.some((t) => t.min < 1 || t.margemPct < 0 || t.margemPct >= 100)) return setError("Faixas B2B: quantidade a partir de 1 e margem entre 0 e 99%.");
    next.b2bMargens = parsed.sort((a, b) => a.min - b.min);
    setBusy(true);
    try {
      await saveCostSettings(next);
      await onSaved();
      setOk(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-6">
      <div className="card p-4">
        <h3 className="font-black">Parâmetros de custo</h3>
        <p className="text-sm text-ink/60">Bambu Lab A1 Combo (AMS Lite). Vale para a calculadora, as fichas dos produtos e o custo real dos pedidos.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <input className="input" inputMode="decimal" value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              {f.hint && <span className="mt-0.5 block text-xs text-ink/50">{f.hint}</span>}
            </Field>
          ))}
        </div>
        <h4 className="mt-4 text-sm font-black">Faixas do B2B (margem por quantidade)</h4>
        <div className="mt-2 flex flex-wrap gap-2">
          {tiers.map((t, i) => (
            <div key={i} className="flex items-center gap-1 rounded-lg bg-cream p-2 text-sm">
              <input className="input w-16 py-1" inputMode="numeric" value={t.min} aria-label="A partir de (unidades)" onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, min: e.target.value } : x)))} />
              <span>+ un. →</span>
              <input className="input w-14 py-1" inputMode="decimal" value={t.margem} aria-label="Margem (%)" onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, margem: e.target.value } : x)))} />
              <span>%</span>
              <button type="button" className="p-1 text-ink/40 hover:text-brand" aria-label="Tirar faixa" onClick={() => setTiers(tiers.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
            </div>
          ))}
          <button type="button" className="btn-outline px-3 py-1 text-sm" onClick={() => setTiers([...tiers, { min: "", margem: "" }])}>+ faixa</button>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <button type="button" className="btn-primary py-2" onClick={save} disabled={busy}>{busy ? "Salvando…" : "Salvar parâmetros"}</button>
          {ok && <span className="text-sm font-bold text-deal">Salvo.</span>}
        </div>
        <ErrorBox error={error} />
      </div>
      <FeesTable fees={fees} onSaved={onSaved} />
    </div>
  );
}

const FEE_CHANNELS = Object.keys(CHANNEL_LABEL) as Channel[];

function FeesTable({ fees, onSaved }: { fees: ChannelFee[]; onSaved: () => Promise<void> }) {
  const [rows, setRows] = useState(() => fees.map(feeRow));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => setRows(fees.map(feeRow)), [fees]);

  async function save(i: number) {
    const r = rows[i];
    setError(null);
    setSaved(null);
    const pct = parseNum(r.percentual);
    const fixa = r.fixa.trim() ? parseMoney(r.fixa) : 0;
    const min = r.min.trim() ? parseMoney(r.min) : null;
    const max = r.max.trim() ? parseMoney(r.max) : null;
    if (pct == null || pct < 0 || pct >= 100) return setError("Percentual entre 0 e 99,99.");
    if (fixa == null || (r.min.trim() && min == null) || (r.max.trim() && max == null)) return setError("Valor inválido.");
    if (min != null && max != null && max <= min) return setError("A faixa “até” tem que ser maior que “a partir de”.");
    try {
      await saveChannelFee({ id: r.id ?? "", canal: r.canal, nome: r.nome.trim(), percentual: pct, tarifaFixaCents: fixa, precoMinCents: min, precoMaxCents: max, ativo: r.ativo }, !r.id);
      setSaved(r.id ?? "novo");
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar");
    }
  }

  const upd = (i: number, patch: Partial<ReturnType<typeof feeRow>>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <div className="card p-4">
      <h3 className="font-black">Taxas por canal</h3>
      <p className="text-sm text-ink/60">
        Valores de referência — confira no painel de cada canal. Faixa de preço opcional (ex.: a tarifa fixa do Mercado Livre só vale abaixo de R$ 79).
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-ink/50">
            <tr><th className="py-1">Canal</th><th className="py-1">Nome</th><th className="py-1">Taxa %</th><th className="py-1">Fixa R$</th><th className="py-1">Preço a partir de</th><th className="py-1">até</th><th className="py-1">Ativa</th><th className="py-1" /></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id ?? `n${i}`} className="border-t border-ink/5">
                <td className="py-1.5 pr-1"><select className="input py-1 text-sm" value={r.canal} onChange={(e) => upd(i, { canal: e.target.value as Channel })}>{FEE_CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}</select></td>
                <td className="py-1.5 pr-1"><input className="input py-1 text-sm" maxLength={80} value={r.nome} onChange={(e) => upd(i, { nome: e.target.value })} /></td>
                <td className="py-1.5 pr-1"><input className="input w-20 py-1 text-sm" inputMode="decimal" value={r.percentual} onChange={(e) => upd(i, { percentual: e.target.value })} /></td>
                <td className="py-1.5 pr-1"><input className="input w-20 py-1 text-sm" inputMode="decimal" value={r.fixa} onChange={(e) => upd(i, { fixa: e.target.value })} /></td>
                <td className="py-1.5 pr-1"><input className="input w-24 py-1 text-sm" inputMode="decimal" placeholder="—" value={r.min} onChange={(e) => upd(i, { min: e.target.value })} /></td>
                <td className="py-1.5 pr-1"><input className="input w-24 py-1 text-sm" inputMode="decimal" placeholder="—" value={r.max} onChange={(e) => upd(i, { max: e.target.value })} /></td>
                <td className="py-1.5 pr-1"><input type="checkbox" checked={r.ativo} onChange={(e) => upd(i, { ativo: e.target.checked })} aria-label="Ativa" /></td>
                <td className="py-1.5">
                  <div className="flex items-center gap-1">
                    <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => save(i)}>{saved === (r.id ?? "novo") ? "Salvo" : "Salvar"}</button>
                    {r.id ? (
                      <ConfirmButton className="rounded-lg p-1.5 text-ink/40 hover:text-brand" confirmText="Excluir?"
                        onConfirm={async () => { try { await deleteChannelFee(r.id!); await onSaved(); } catch (e) { setError(e instanceof Error ? e.message : "Erro"); } }}>
                        <Trash2 size={14} />
                      </ConfirmButton>
                    ) : (
                      <button type="button" className="p-1.5 text-ink/40" aria-label="Descartar" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn-outline mt-2 px-3 py-1 text-sm" onClick={() => setRows([...rows, { id: null, canal: "direto", nome: "", percentual: "0", fixa: "0,00", min: "", max: "", ativo: true }])}>+ taxa</button>
      <ErrorBox error={error} />
    </div>
  );
}

function feeRow(f: ChannelFee) {
  return {
    id: f.id as string | null,
    canal: f.canal,
    nome: f.nome,
    percentual: fmtNum(f.percentual, 2),
    fixa: centsToInput(f.tarifaFixaCents),
    min: f.precoMinCents == null ? "" : centsToInput(f.precoMinCents),
    max: f.precoMaxCents == null ? "" : centsToInput(f.precoMaxCents),
    ativo: f.ativo,
  };
}
