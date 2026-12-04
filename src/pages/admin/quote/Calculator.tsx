/**
 * Calculadora de orçamento: custo detalhado, preço sugerido por canal, lucro no preço cobrado, faixas B2B.
 * Salva em quotes, copia o resumo para o WhatsApp (sem custo interno) e converte em pedido (venda manual).
 */
import { ClipboardCopy, Plus, Save, ShoppingBag, Trash2, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import type { StockData } from "../../../lib/costs/api";
import { convertQuote, saveQuote } from "../../../lib/costs/api";
import {
  b2bTiers,
  costBreakdown,
  MATERIALS,
  profitAt,
  quickEstimate,
  suggestedPrice,
  type ChannelFee,
  type CostSettings,
  type Material,
} from "../../../lib/costs/pricing";
import { QUOTE_STATUS_LABEL, type Quote, type QuoteInputs, type QuoteStatus } from "../../../lib/costs/types";
import { addDays, formatCents, formatDay, parseMoney, todayPV } from "../../../lib/finance/money";
import { CHANNEL_LABEL, type Channel } from "../../../lib/finance/types";
import { ErrorBox, Field } from "../finance/ui";
import { fmtNum, parseNum } from "../stock/StockAdmin";

const CHANNELS: Channel[] = ["site", "mercadolivre", "shopee", "tiktok", "direto", "b2b"];

export interface CalcState {
  id?: string;
  modo: "preciso" | "rapido";
  titulo: string;
  cliente: string;
  telefone: string;
  quantidade: string;
  canal: Channel;
  peso: string;
  tempo: string;
  purga: string;
  pecas: string;
  acabamento: string;
  largura: string;
  altura: string;
  profundidade: string;
  infill: string;
  material: Material;
  filamentos: { spoolId: string; gramas: string }[];
  insumos: { supplyId: string; quantidade: string }[];
  margem: string;
  preco: string;
  status: QuoteStatus;
  validade: string;
  notes: string;
}

export const emptyCalc = (s: CostSettings): CalcState => ({
  modo: "preciso",
  titulo: "",
  cliente: "",
  telefone: "",
  quantidade: "1",
  canal: "direto",
  peso: "",
  tempo: "",
  purga: "0",
  pecas: "1",
  acabamento: "0",
  largura: "",
  altura: "",
  profundidade: "",
  infill: "15",
  material: "PLA",
  filamentos: [],
  insumos: [],
  margem: String(s.margemPadraoPct),
  preco: "",
  status: "rascunho",
  validade: addDays(todayPV(), 7),
  notes: "",
});

const str = (n: number) => (n ? String(n).replace(".", ",") : "");

export function calcFromQuote(q: Quote, s: CostSettings): CalcState {
  const i = q.inputs;
  return {
    ...emptyCalc(s),
    id: q.id,
    modo: i.modo,
    titulo: q.titulo,
    cliente: q.cliente,
    telefone: q.telefone ?? "",
    quantidade: String(q.quantidade),
    canal: q.canal,
    peso: str(i.pesoG),
    tempo: str(i.tempoH),
    purga: str(i.purgaG) || "0",
    pecas: String(i.pecas || 1),
    acabamento: str(i.acabamentoMin) || "0",
    largura: str(i.rapido?.larguraCm ?? 0),
    altura: str(i.rapido?.alturaCm ?? 0),
    profundidade: str(i.rapido?.profundidadeCm ?? 0),
    infill: String(i.rapido?.infillPct ?? 15),
    material: i.rapido?.material ?? "PLA",
    filamentos: i.filamentos.map((f) => ({ spoolId: f.spoolId, gramas: str(f.gramas) })),
    insumos: i.insumos.map((x) => ({ supplyId: x.supplyId, quantidade: str(x.quantidade) })),
    preco: q.precoUnitCents ? (q.precoUnitCents / 100).toFixed(2).replace(".", ",") : "",
    status: q.status,
    validade: q.validade,
    notes: q.notes ?? "",
  };
}

/** Texto para o cliente: nada de custo, taxa ou margem. */
export function whatsappSummary(q: { titulo: string; cliente: string; quantidade: number; precoUnitCents: number; validade: string }): string {
  return [
    "*Orçamento Alinaka*",
    q.cliente.trim() ? `Para: ${q.cliente.trim()}` : null,
    "",
    `*${q.titulo.trim()}*`,
    `Quantidade: ${q.quantidade} ${q.quantidade === 1 ? "unidade" : "unidades"}`,
    `Valor por unidade: ${formatCents(q.precoUnitCents)}`,
    `*Total: ${formatCents(q.precoUnitCents * q.quantidade)}*`,
    "",
    `Válido até ${formatDay(q.validade)}. O prazo de produção é combinado na aprovação.`,
    "Afeto que ganha forma. — Alinaka 3D",
  ]
    .filter((l) => l !== null)
    .join("\n");
}

export default function Calculator({ state, setState, settings, fees, stock, onSaved }: {
  state: CalcState;
  setState: (s: CalcState) => void;
  settings: CostSettings;
  fees: ChannelFee[];
  stock: StockData;
  onSaved: (q: Quote) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [convertAsk, setConvertAsk] = useState(false);
  const set = <K extends keyof CalcState>(k: K, v: CalcState[K]) => setState({ ...state, [k]: v });
  const field = (k: keyof CalcState) => (e: { target: { value: string } }) => set(k, e.target.value as never);

  const spools = stock.spools.filter((s) => s.ativo);
  const supplies = stock.supplies.filter((s) => s.ativo);
  const qtd = Math.max(1, Math.floor(parseNum(state.quantidade) ?? 1));

  const quick = state.modo === "rapido"
    ? quickEstimate({ larguraCm: parseNum(state.largura) ?? 0, alturaCm: parseNum(state.altura) ?? 0, profundidadeCm: parseNum(state.profundidade) ?? 0, infillPct: parseNum(state.infill) ?? 0, material: state.material }, settings)
    : null;

  const inputs: QuoteInputs = useMemo(() => ({
    modo: state.modo,
    pesoG: quick ? quick.pesoG : parseNum(state.peso) ?? 0,
    tempoH: quick ? quick.tempoH : parseNum(state.tempo) ?? 0,
    purgaG: quick ? 0 : parseNum(state.purga) ?? 0,
    pecas: quick ? 1 : Math.max(1, Math.floor(parseNum(state.pecas) ?? 1)),
    acabamentoMin: parseNum(state.acabamento) ?? 0,
    // sem peso em nenhuma cor = divide por igual (grava 1 para cada, a proporção é o que vale)
    filamentos: (() => {
      const list = state.filamentos.filter((f) => f.spoolId).map((f) => ({ spoolId: f.spoolId, gramas: Math.max(0, parseNum(f.gramas) ?? 0) }));
      return list.some((f) => f.gramas > 0) ? list.filter((f) => f.gramas > 0) : list.map((f) => ({ ...f, gramas: 1 }));
    })(),
    insumos: state.insumos.filter((x) => x.supplyId).map((x) => ({ supplyId: x.supplyId, quantidade: parseNum(x.quantidade) ?? 0 })),
    ...(quick && {
      rapido: { larguraCm: parseNum(state.largura) ?? 0, alturaCm: parseNum(state.altura) ?? 0, profundidadeCm: parseNum(state.profundidade) ?? 0, infillPct: parseNum(state.infill) ?? 0, material: state.material },
    }),
  }), [state, quick]);

  // um carretel sem peso informado = divisão por igual
  const filamentosCusto = inputs.filamentos.map((f) => ({
    gramas: inputs.filamentos.some((x) => x.gramas > 0) ? f.gramas : 1,
    custoKgCents: spools.find((s) => s.id === f.spoolId)?.custoKgCents ?? settings.filamentoKgPadraoCents,
  }));
  const cost = costBreakdown(
    {
      ...inputs,
      filamentos: filamentosCusto,
      insumos: inputs.insumos.map((x) => ({ custoUnitCents: supplies.find((s) => s.id === x.supplyId)?.custoUnitCents ?? 0, quantidade: x.quantidade })),
    },
    settings,
    qtd,
  );
  const hasJob = inputs.pesoG > 0 && inputs.tempoH > 0;
  const margem = parseNum(state.margem) ?? settings.margemPadraoPct;
  const preco = state.preco.trim() ? parseMoney(state.preco) : null;
  const tiers = b2bTiers(cost.unitCents, settings, fees);
  const tierForQty = [...tiers].reverse().find((t) => qtd >= t.min);
  const suggestedForQuote =
    state.canal === "b2b" && tierForQty ? tierForQty.priceCents : suggestedPrice(cost.unitCents, fees, state.canal, margem).priceCents;
  const unitPrice = preco ?? suggestedForQuote ?? 0;

  // quanto de filamento cada carretel escolhido vai gastar (aviso se não tem)
  const shortages = inputs.filamentos
    .map((f) => {
      const sp = spools.find((s) => s.id === f.spoolId);
      const total = inputs.filamentos.reduce((s, x) => s + x.gramas, 0) || inputs.filamentos.length;
      const need = cost.gramasPorPeca * qtd * ((inputs.filamentos.some((x) => x.gramas > 0) ? f.gramas : 1) / total);
      return sp && need > sp.pesoRestanteG ? `${sp.material} ${sp.cor}: precisa de ${fmtNum(need)} g, tem ${fmtNum(sp.pesoRestanteG)} g` : null;
    })
    .filter(Boolean) as string[];

  function draft() {
    return {
      ...(state.id && { id: state.id }),
      cliente: state.cliente,
      telefone: state.telefone || null,
      titulo: state.titulo,
      quantidade: qtd,
      canal: state.canal,
      precoUnitCents: unitPrice,
      custoUnitCents: cost.unitCents,
      inputs,
      resultado: { ...cost, margemPct: margem },
      validade: state.validade,
      status: state.status,
      notes: state.notes || null,
    };
  }

  async function save(): Promise<Quote | null> {
    setError(null);
    setMsg(null);
    if (!state.titulo.trim()) return setError("Dê um nome ao orçamento (ex.: “Chaveiro Igreja Batista — 100 un.”)."), null;
    if (!hasJob) return setError("Informe peso e tempo da impressão."), null;
    if (!unitPrice) return setError("Sem preço: informe o preço que vai cobrar."), null;
    setBusy(true);
    try {
      const q = await saveQuote(draft());
      setState({ ...state, id: q.id });
      onSaved(q);
      setMsg("Orçamento salvo.");
      return q;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    setError(null);
    if (!state.titulo.trim() || !unitPrice) return setError("Preencha o nome do orçamento e o preço antes de copiar.");
    const text = whatsappSummary({ titulo: state.titulo, cliente: state.cliente, quantidade: qtd, precoUnitCents: unitPrice, validade: state.validade });
    try {
      await navigator.clipboard.writeText(text);
      setMsg("Resumo copiado. É só colar no WhatsApp.");
    } catch {
      setError("O navegador não deixou copiar. Selecione e copie: " + text);
    }
  }

  async function convert(paid: boolean) {
    setConvertAsk(false);
    const q = await save();
    if (!q) return;
    setBusy(true);
    try {
      const saleId = await convertQuote(q, paid);
      setState({ ...state, id: q.id, status: "aprovado" });
      onSaved({ ...q, status: "aprovado", saleId });
      setMsg("Virou pedido: está na central de pedidos, na coluna Novo. Ao entrar em produção, a baixa usa os carretéis deste orçamento.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao converter");
    } finally {
      setBusy(false);
    }
  }

  const line = (label: string, cents: number) => (
    <tr className="border-t border-ink/5">
      <td className="py-1.5">{label}</td>
      <td className="py-1.5 text-right">{formatCents(cents)}</td>
      <td className="py-1.5 text-right text-ink/60">{formatCents(cents * qtd)}</td>
    </tr>
  );

  return (
    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Entradas */}
      <div className="min-w-0 space-y-4">
        <div className="card space-y-3 p-4">
          <div className="flex gap-1 rounded-lg bg-cream p-1">
            {(["preciso", "rapido"] as const).map((m) => (
              <button key={m} type="button" onClick={() => set("modo", m)}
                className={`flex-1 rounded-md px-3 py-1.5 text-sm font-extrabold ${state.modo === m ? "bg-surface shadow-sm" : "text-ink/50"}`}>
                {m === "preciso" ? "Preciso (do fatiador)" : "Rápido (pelo tamanho)"}
              </button>
            ))}
          </div>
          {state.modo === "preciso" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Peso total (g)"><input className="input" inputMode="decimal" value={state.peso} onChange={field("peso")} placeholder="Ex.: 85" /></Field>
              <Field label="Tempo (h)"><input className="input" inputMode="decimal" value={state.tempo} onChange={field("tempo")} placeholder="Ex.: 4,5" /></Field>
              <Field label="Purga / torre (g)"><input className="input" inputMode="decimal" value={state.purga} onChange={field("purga")} /></Field>
              <Field label="Peças por impressão"><input className="input" inputMode="numeric" value={state.pecas} onChange={field("pecas")} /></Field>
              <Field label="Acabamento por peça (min)"><input className="input" inputMode="decimal" value={state.acabamento} onChange={field("acabamento")} /></Field>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Largura (cm)"><input className="input" inputMode="decimal" value={state.largura} onChange={field("largura")} /></Field>
                <Field label="Altura (cm)"><input className="input" inputMode="decimal" value={state.altura} onChange={field("altura")} /></Field>
                <Field label="Profund. (cm)"><input className="input" inputMode="decimal" value={state.profundidade} onChange={field("profundidade")} /></Field>
                <Field label="Preenchimento (%)"><input className="input" inputMode="numeric" value={state.infill} onChange={field("infill")} /></Field>
                <Field label="Material">
                  <select className="input" value={state.material} onChange={field("material")}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</select>
                </Field>
                <Field label="Acabamento (min)"><input className="input" inputMode="decimal" value={state.acabamento} onChange={field("acabamento")} /></Field>
              </div>
              {quick && (
                <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <TriangleAlert size={16} className="mt-0.5 shrink-0" />
                  <span>≈ {fmtNum(quick.pesoG)} g e {fmtNum(quick.tempoH, 2)} h — <b>estimativa, confirme no fatiador</b>.</span>
                </p>
              )}
            </>
          )}
        </div>

        <div className="card space-y-2 p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-black">Cores / carretéis</h3>
            <button type="button" className="btn-outline px-2.5 py-1 text-xs" disabled={!spools.length}
              onClick={() => set("filamentos", [...state.filamentos, { spoolId: spools[0]?.id ?? "", gramas: "" }])}><Plus size={13} /> Cor</button>
          </div>
          {!spools.length ? (
            <p className="text-sm text-ink/60">Sem carretéis no estoque: usa o custo padrão de {formatCents(settings.filamentoKgPadraoCents)}/kg.</p>
          ) : !state.filamentos.length ? (
            <p className="text-sm text-ink/60">Nenhuma cor escolhida: usa o custo padrão de {formatCents(settings.filamentoKgPadraoCents)}/kg.</p>
          ) : (
            state.filamentos.map((f, i) => (
              <div key={i} className="flex items-center gap-2">
                <select className="input min-w-0 flex-1 py-1.5 text-sm" value={f.spoolId} aria-label="Carretel"
                  onChange={(e) => set("filamentos", state.filamentos.map((x, j) => (j === i ? { ...x, spoolId: e.target.value } : x)))}>
                  {spools.map((s) => <option key={s.id} value={s.id}>{s.material} {s.cor}{s.marca ? ` (${s.marca})` : ""} — {fmtNum(s.pesoRestanteG)} g · {formatCents(s.custoKgCents)}/kg</option>)}
                </select>
                <input className="input w-24 py-1.5 text-sm" inputMode="decimal" placeholder="g" value={f.gramas} aria-label="Gramas desta cor"
                  onChange={(e) => set("filamentos", state.filamentos.map((x, j) => (j === i ? { ...x, gramas: e.target.value } : x)))} />
                <button type="button" className="rounded-lg p-1.5 text-ink/40 hover:text-brand" aria-label="Tirar cor" onClick={() => set("filamentos", state.filamentos.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
              </div>
            ))
          )}
          {state.filamentos.length > 1 && <p className="text-xs text-ink/50">O peso de cada cor vale como proporção do total (deixe em branco para dividir por igual).</p>}
          {shortages.map((s) => <p key={s} className="text-xs font-bold text-brand">⚠ {s}</p>)}
        </div>

        <div className="card space-y-2 p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-black">Insumos por peça</h3>
            <button type="button" className="btn-outline px-2.5 py-1 text-xs" disabled={!supplies.length}
              onClick={() => set("insumos", [...state.insumos, { supplyId: supplies[0]?.id ?? "", quantidade: "1" }])}><Plus size={13} /> Insumo</button>
          </div>
          {!supplies.length && <p className="text-sm text-ink/60">Cadastre argolas, ímãs, embalagens… no Estoque.</p>}
          {state.insumos.map((x, i) => (
            <div key={i} className="flex items-center gap-2">
              <select className="input min-w-0 flex-1 py-1.5 text-sm" value={x.supplyId} aria-label="Insumo"
                onChange={(e) => set("insumos", state.insumos.map((y, j) => (j === i ? { ...y, supplyId: e.target.value } : y)))}>
                {supplies.map((s) => <option key={s.id} value={s.id}>{s.nome} — {formatCents(s.custoUnitCents)}/{s.unidade}</option>)}
              </select>
              <input className="input w-20 py-1.5 text-sm" inputMode="decimal" value={x.quantidade} aria-label="Quantidade por peça"
                onChange={(e) => set("insumos", state.insumos.map((y, j) => (j === i ? { ...y, quantidade: e.target.value } : y)))} />
              <button type="button" className="rounded-lg p-1.5 text-ink/40 hover:text-brand" aria-label="Tirar insumo" onClick={() => set("insumos", state.insumos.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
            </div>
          ))}
        </div>

        <div className="card grid gap-3 p-4 sm:grid-cols-2">
          <Field label="Nome do orçamento" className="sm:col-span-2"><input className="input" maxLength={160} value={state.titulo} onChange={field("titulo")} placeholder="Ex.: Chaveiro Igreja Batista" /></Field>
          <Field label="Cliente"><input className="input" maxLength={120} value={state.cliente} onChange={field("cliente")} /></Field>
          <Field label="WhatsApp"><input className="input" inputMode="tel" maxLength={20} value={state.telefone} onChange={field("telefone")} /></Field>
          <Field label="Quantidade"><input className="input" inputMode="numeric" value={state.quantidade} onChange={field("quantidade")} /></Field>
          <Field label="Canal">
            <select className="input" value={state.canal} onChange={field("canal")}>{CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}</select>
          </Field>
          <Field label="Válido até"><input className="input" type="date" value={state.validade} onChange={field("validade")} /></Field>
          <Field label="Situação">
            <select className="input" value={state.status} onChange={field("status")}>{(Object.keys(QUOTE_STATUS_LABEL) as QuoteStatus[]).map((s) => <option key={s} value={s}>{QUOTE_STATUS_LABEL[s]}</option>)}</select>
          </Field>
          <Field label="Observações internas" className="sm:col-span-2"><textarea className="input min-h-16" maxLength={1000} value={state.notes} onChange={field("notes")} /></Field>
        </div>
      </div>

      {/* Resultado */}
      <div className="min-w-0 space-y-4">
        <div className="card p-4">
          <h3 className="font-black">Custo</h3>
          {!hasJob && <p className="mt-1 text-sm text-ink/60">Informe {state.modo === "rapido" ? "as medidas" : "peso e tempo"} para calcular.</p>}
          <table className="mt-2 w-full text-sm">
            <thead className="text-xs uppercase tracking-wide text-ink/50"><tr><th className="text-left font-bold" /><th className="text-right font-bold">Por peça</th><th className="text-right font-bold">Lote ({qtd})</th></tr></thead>
            <tbody>
              {line(`Filamento (${fmtNum(cost.gramasPorPeca)} g)`, cost.filamentoCents)}
              {line("Energia", cost.energiaCents)}
              {line(`Máquina (${fmtNum(cost.horasPorPeca * 60, 0)} min)`, cost.maquinaCents)}
              {line(`Falhas (${fmtNum(settings.falhaPct)}%)`, cost.falhaCents)}
              {line("Mão de obra", cost.maoObraCents)}
              {line("Insumos", cost.insumosCents)}
              <tr className="border-t-2 border-ink/20 font-black">
                <td className="py-2">Custo total</td><td className="py-2 text-right">{formatCents(cost.unitCents)}</td><td className="py-2 text-right">{formatCents(cost.lotCents)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="card p-4">
          <div className="flex flex-wrap items-end gap-3">
            <h3 className="mr-auto font-black">Preço por canal</h3>
            <Field label="Margem (%)" className="w-24"><input className="input py-1.5" inputMode="decimal" value={state.margem} onChange={field("margem")} /></Field>
            <Field label="Preço que vou cobrar" className="w-36"><input className="input py-1.5" inputMode="decimal" placeholder="R$ por peça" value={state.preco} onChange={field("preco")} /></Field>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[440px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-ink/50">
                <tr><th className="py-1">Canal</th><th className="py-1 text-right">Taxa</th><th className="py-1 text-right">Sugerido</th>{preco != null && <><th className="py-1 text-right">Lucro/peça</th><th className="py-1 text-right">Margem</th></>}</tr>
              </thead>
              <tbody>
                {CHANNELS.map((c) => {
                  const sug = suggestedPrice(cost.unitCents, fees, c, margem);
                  const p = preco != null ? profitAt(preco, cost.unitCents, fees, c) : null;
                  const loss = p != null && p.profitCents < 0;
                  return (
                    <tr key={c} data-channel={c} className={`border-t border-ink/5 ${c === state.canal ? "font-bold" : ""}`}>
                      <td className="py-1.5">{CHANNEL_LABEL[c]}</td>
                      <td className="py-1.5 text-right text-ink/60">{fmtNum(sug.rule.percentual, 2)}%{sug.rule.tarifaFixaCents ? ` + ${formatCents(sug.rule.tarifaFixaCents)}` : ""}</td>
                      <td className="py-1.5 text-right">{sug.priceCents == null ? "—" : formatCents(sug.priceCents)}</td>
                      {p && (
                        <>
                          <td className={`py-1.5 text-right ${loss ? "font-black text-brand" : "text-deal"}`}>{formatCents(p.profitCents)}</td>
                          <td className={`py-1.5 text-right ${loss ? "font-black text-brand" : ""}`}>{fmtNum(p.marginPct)}%{loss && " ⚠"}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {CHANNELS.some((c) => suggestedPrice(cost.unitCents, fees, c, margem).priceCents == null) && <p className="mt-2 text-sm font-bold text-brand">“—”: margem + taxa do canal passam de 100%.</p>}
        </div>

        <div className="card p-4">
          <h3 className="font-black">Atacado / B2B (preço por peça)</h3>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {tiers.map((t) => (
              <div key={t.min} className={`rounded-lg bg-cream p-2 text-center ${tierForQty?.min === t.min && state.canal === "b2b" ? "ring-2 ring-brand" : ""}`}>
                <p className="text-xs font-bold text-ink/50">{t.min}+ un. · {fmtNum(t.margemPct)}%</p>
                <p className="font-black">{t.priceCents == null ? "—" : formatCents(t.priceCents)}</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink/50">Margens das faixas em “Custos e taxas”.</p>
        </div>

        <div className="card space-y-3 p-4">
          <p className="text-sm">
            Preço do orçamento: <b>{unitPrice ? formatCents(unitPrice) : "—"}</b> por peça · total <b>{unitPrice ? formatCents(unitPrice * qtd) : "—"}</b>
            {!preco && unitPrice > 0 && <span className="text-ink/50"> (sugerido para {CHANNEL_LABEL[state.canal]})</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary py-2" onClick={save} disabled={busy}><Save size={16} /> {state.id ? "Salvar alterações" : "Salvar orçamento"}</button>
            <button type="button" className="btn-outline py-2" onClick={copy}><ClipboardCopy size={16} /> Copiar resumo para WhatsApp</button>
            <button type="button" className="btn-outline py-2" onClick={() => setConvertAsk(true)} disabled={busy || state.status === "aprovado"}><ShoppingBag size={16} /> Converter em pedido</button>
          </div>
          {convertAsk && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-cream p-3 text-sm">
              <span className="mr-auto">O cliente já pagou?</span>
              <button type="button" className="btn-primary px-3 py-1.5 text-sm" onClick={() => convert(true)}>Já pagou</button>
              <button type="button" className="btn-outline px-3 py-1.5 text-sm" onClick={() => convert(false)}>A receber</button>
              <button type="button" className="px-2 text-ink/50" onClick={() => setConvertAsk(false)}>Cancelar</button>
            </div>
          )}
          {msg && <p className="text-sm font-bold text-deal">{msg}</p>}
          <ErrorBox error={error} />
        </div>
      </div>
    </div>
  );
}
