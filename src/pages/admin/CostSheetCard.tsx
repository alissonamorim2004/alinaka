/**
 * Ficha de custo do produto (product_costs): peso, tempo, purga, acabamento, cores fixas e insumos padrão.
 * Mostra o custo por peça e a margem do preço atual (site e faixas de atacado). A baixa de estoque usa esta ficha.
 */
import { Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import type { StockData } from "../../lib/costs/api";
import { costBreakdown, profitAt, suggestedPrice, type ChannelFee, type CostSettings } from "../../lib/costs/pricing";
import { avgKgCentsForColor, sheetParts, type CostSheet } from "../../lib/costs/stock";
import { formatCents } from "../../lib/finance/money";
import type { PriceTier } from "../../types";

const n = (v: string) => {
  const x = Number(v.replace(",", "."));
  return Number.isFinite(x) && x >= 0 ? x : 0;
};
const fmt = (v: number, d = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });

export function sheetCostCents(sheet: CostSheet, ctx: { settings: CostSettings; stock: StockData }) {
  const spools = ctx.stock.spools.map((s) => ({ ...s }));
  return costBreakdown(
    {
      pesoG: sheet.pesoG,
      tempoH: sheet.tempoH,
      purgaG: sheet.purgaG,
      pecas: sheet.pecas,
      acabamentoMin: sheet.acabamentoMin,
      filamentos: sheetParts(sheet, sheet.corPadrao).map((p) => ({ gramas: p.pesoG, custoKgCents: avgKgCentsForColor(spools, p.cor, ctx.settings.filamentoKgPadraoCents) })),
      insumos: sheet.insumos.map((i) => ({ custoUnitCents: ctx.stock.supplies.find((s) => s.id === i.supplyId)?.custoUnitCents ?? 0, quantidade: i.quantidade })),
    },
    ctx.settings,
  );
}

export default function CostSheetCard({ sheet, onChange, priceReais, tiers, colors, ctx, error }: {
  sheet: CostSheet;
  onChange: (s: CostSheet) => void;
  priceReais: number;
  tiers: PriceTier[];
  colors: string[];
  ctx: { settings: CostSettings; fees: ChannelFee[]; stock: StockData } | null;
  error: string | null;
}) {
  const set = (patch: Partial<CostSheet>) => onChange({ ...sheet, ...patch });
  const supplies = ctx?.stock.supplies.filter((s) => s.ativo) ?? [];
  const filled = sheet.pesoG > 0 && sheet.tempoH > 0;
  const cost = ctx && filled ? sheetCostCents(sheet, ctx) : null;
  const price = Math.round(priceReais * 100);
  const site = cost && price ? profitAt(price, cost.unitCents, ctx!.fees, "site") : null;
  const sug = cost ? suggestedPrice(cost.unitCents, ctx!.fees, "site", ctx!.settings.margemPadraoPct).priceCents : null;
  const fixedSum = sheet.fixas.reduce((s, f) => s + f.pesoG, 0);

  return (
    <div className="card space-y-4 p-5">
      <div>
        <h2 className="text-lg font-black">Ficha de custo</h2>
        <p className="text-sm text-ink/55">Do fatiador (Bambu Studio). Só o painel vê. Quando o pedido entra em produção, o estoque baixa por esta ficha.</p>
      </div>
      {error && <p className="rounded-lg bg-brand-soft p-2 text-sm font-bold text-brand">{error}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Num label="Peso da impressão (g)" value={sheet.pesoG} onChange={(v) => set({ pesoG: v })} />
        <Num label="Tempo (h)" value={sheet.tempoH} onChange={(v) => set({ tempoH: v })} />
        <Num label="Purga / torre (g)" value={sheet.purgaG} onChange={(v) => set({ purgaG: v })} />
        <Num label="Peças por impressão" value={sheet.pecas} onChange={(v) => set({ pecas: Math.max(1, Math.floor(v)) })} />
        <Num label="Acabamento por peça (min)" value={sheet.acabamentoMin} onChange={(v) => set({ acabamentoMin: v })} />
        <label className="block">
          <span className="label">Cor padrão</span>
          <select className="input" value={sheet.corPadrao ?? ""} onChange={(e) => set({ corPadrao: e.target.value || null })}>
            <option value="">— a do pedido —</option>
            {colors.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <span className="mt-1 block text-xs text-ink/45">Usada em vendas sem cor (marketplace)</span>
        </label>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className="label mb-0">Partes em cor fixa (ex.: rodas pretas)</p>
          <button type="button" className="btn-soft px-2.5 py-1 text-xs" onClick={() => set({ fixas: [...sheet.fixas, { cor: colors[0] ?? "", pesoG: 0 }] })}><Plus size={13} /> Parte</button>
        </div>
        {sheet.fixas.map((f, i) => (
          <div key={i} className="mt-2 flex items-center gap-2">
            <select className="input min-w-0 flex-1 py-1.5 text-sm" value={f.cor} aria-label="Cor da parte" onChange={(e) => set({ fixas: sheet.fixas.map((x, j) => (j === i ? { ...x, cor: e.target.value } : x)) })}>
              {[...new Set([f.cor, ...colors])].filter(Boolean).map((c) => <option key={c}>{c}</option>)}
            </select>
            <input className="input w-24 py-1.5 text-sm" inputMode="decimal" defaultValue={f.pesoG || ""} placeholder="g" aria-label="Peso da parte (g)"
              onChange={(e) => set({ fixas: sheet.fixas.map((x, j) => (j === i ? { ...x, pesoG: n(e.target.value) } : x)) })} />
            <button type="button" className="p-1.5 text-ink/40 hover:text-brand" aria-label="Tirar parte" onClick={() => set({ fixas: sheet.fixas.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>
          </div>
        ))}
        {sheet.fixas.length > 0 && (
          <p className={`mt-1 text-xs ${fixedSum > sheet.pesoG ? "font-bold text-brand" : "text-ink/50"}`}>
            {fixedSum > sheet.pesoG ? "As partes fixas passam do peso total." : `O resto (${fmt(Math.max(0, sheet.pesoG - fixedSum))} g) sai na cor que o cliente escolher.`}
          </p>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className="label mb-0">Insumos por peça</p>
          <button type="button" className="btn-soft px-2.5 py-1 text-xs" disabled={!supplies.length} onClick={() => set({ insumos: [...sheet.insumos, { supplyId: supplies[0].id, quantidade: 1 }] })}><Plus size={13} /> Insumo</button>
        </div>
        {!supplies.length && <p className="mt-1 text-xs text-ink/50">Cadastre insumos em Estoque para usar aqui.</p>}
        {sheet.insumos.map((x, i) => (
          <div key={i} className="mt-2 flex items-center gap-2">
            <select className="input min-w-0 flex-1 py-1.5 text-sm" value={x.supplyId} aria-label="Insumo" onChange={(e) => set({ insumos: sheet.insumos.map((y, j) => (j === i ? { ...y, supplyId: e.target.value } : y)) })}>
              {supplies.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
              {!supplies.some((s) => s.id === x.supplyId) && <option value={x.supplyId}>(insumo removido)</option>}
            </select>
            <input className="input w-20 py-1.5 text-sm" inputMode="decimal" defaultValue={x.quantidade || ""} aria-label="Quantidade por peça"
              onChange={(e) => set({ insumos: sheet.insumos.map((y, j) => (j === i ? { ...y, quantidade: n(e.target.value) } : y)) })} />
            <button type="button" className="p-1.5 text-ink/40 hover:text-brand" aria-label="Tirar insumo" onClick={() => set({ insumos: sheet.insumos.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>
          </div>
        ))}
      </div>

      {!ctx ? null : !cost ? (
        <p className="rounded-lg bg-cream p-3 text-sm text-ink/60">Preencha peso e tempo para ver o custo e a margem.</p>
      ) : (
        <div className="space-y-2 rounded-lg bg-cream p-3 text-sm" data-testid="custo-ficha">
          <Row label="Custo por peça"><b>{formatCents(cost.unitCents)}</b> <span className="text-ink/50">({fmt(cost.gramasPorPeca)} g · {fmt(cost.horasPorPeca * 60, 0)} min)</span></Row>
          {site && (
            <Row label={`No site por ${formatCents(price)}`}>
              <span className={site.profitCents < 0 ? "font-black text-brand" : "font-bold text-deal"}>
                lucro {formatCents(site.profitCents)} · margem {fmt(site.marginPct)}%{site.profitCents < 0 && " ⚠ prejuízo"}
              </span>
            </Row>
          )}
          {tiers.map((t) => {
            const p = profitAt(Math.round(t.price * 100), cost.unitCents, ctx.fees, "site");
            return (
              <Row key={t.min} label={`${t.min}+ un. por ${formatCents(Math.round(t.price * 100))}`}>
                <span className={p.profitCents < 0 ? "font-black text-brand" : ""}>margem {fmt(p.marginPct)}%</span>
              </Row>
            );
          })}
          {sug != null && <Row label={`Sugerido no site (${fmt(ctx.settings.margemPadraoPct)}%)`}>{formatCents(sug)}</Row>}
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <span className="text-ink/60">{label}</span>
      <span>{children}</span>
    </div>
  );
}

function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input className="input" inputMode="decimal" defaultValue={value || ""} onChange={(e) => onChange(n(e.target.value))} />
    </label>
  );
}
