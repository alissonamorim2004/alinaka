/**
 * Gráficos da visão geral (Recharts). Cores: paleta categórica validada (azul = receitas, laranja = despesas);
 * gráficos de uma série só usam o azul. Barras finas (≤ 24 px), ponta arredondada, grade fina e discreta.
 */
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCents } from "../../../lib/finance/money";

const BLUE = "#257de0";
const ORANGE = "#f47230";
const GRID = "#ece6df";
const TEXT2 = "#666666";

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const axisMoney = (cents: number) => (Math.abs(cents) >= 1_000_000 ? `R$ ${compact.format(cents / 100)}` : `R$ ${Math.round(cents / 100)}`);

function TipBox({ title, rows }: { title: string; rows: { label: string; value: number; color?: string }[] }) {
  return (
    <div className="rounded-lg bg-surface px-3 py-2 text-sm shadow-lg ring-1 ring-ink/10">
      <p className="font-black">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center gap-2">
          {r.color && <span className="h-2.5 w-2.5 rounded-sm" style={{ background: r.color }} />}
          <span className="text-ink/60">{r.label}</span>
          <span className="ml-auto pl-3 font-bold">{formatCents(r.value)}</span>
        </p>
      ))}
    </div>
  );
}

export function MonthlyChart({ rows }: { rows: { label: string; receitas: number; despesas: number; resultado: number }[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barGap={2} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: GRID }} tick={{ fill: TEXT2, fontSize: 12 }} />
          <YAxis tickFormatter={axisMoney} tickLine={false} axisLine={false} tick={{ fill: TEXT2, fontSize: 12 }} width={72} />
          <Tooltip
            cursor={{ fill: "rgba(31,31,31,0.04)" }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox
                  title={String(label)}
                  rows={[
                    { label: "Receitas", value: Number(payload[0].payload.receitas), color: BLUE },
                    { label: "Despesas", value: Number(payload[0].payload.despesas), color: ORANGE },
                    { label: "Resultado", value: Number(payload[0].payload.resultado) },
                  ]}
                />
              ) : null
            }
          />
          <Legend verticalAlign="top" align="left" height={28} iconType="square" iconSize={10} itemSorter={null}
            formatter={(v: string) => <span style={{ color: "#1f1f1f", fontWeight: 700, fontSize: 13 }}>{v}</span>} />
          <Bar dataKey="receitas" name="Receitas" fill={BLUE} maxBarSize={24} radius={[4, 4, 0, 0]} />
          <Bar dataKey="despesas" name="Despesas" fill={ORANGE} maxBarSize={24} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Barras horizontais de uma série (ranking), com o valor na ponta. */
export function RankChart({ rows }: { rows: { name: string; cents: number }[] }) {
  const height = Math.max(120, rows.length * 36 + 16);
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 96, bottom: 4, left: 0 }} barCategoryGap={8}>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="name" width={150} tickLine={false} axisLine={false}
            tick={{ fill: "#1f1f1f", fontSize: 12 }} tickFormatter={(v: string) => (v.length > 22 ? v.slice(0, 21) + "…" : v)} />
          <Tooltip
            cursor={{ fill: "rgba(31,31,31,0.04)" }}
            content={({ active, payload }) =>
              active && payload?.length ? <TipBox title={String(payload[0].payload.name)} rows={[{ label: "Total", value: Number(payload[0].payload.cents) }]} /> : null
            }
          />
          <Bar dataKey="cents" fill={BLUE} maxBarSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="cents" position="right" formatter={(v) => formatCents(Number(v))} style={{ fill: "#1f1f1f", fontSize: 12, fontWeight: 700 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
