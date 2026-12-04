/**
 * Importar relatório de pedidos da Shopee / TikTok Shop (CSV). Colunas achadas pelo cabeçalho, prévia antes de gravar,
 * upsert por (canal, código do pedido): reimportar o mesmo relatório só atualiza.
 */
import { Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { parseCsv, readTextFile } from "../../../lib/finance/csv";
import { dayOf, formatCents, formatDay } from "../../../lib/finance/money";
import type { ChannelSale } from "../../../lib/finance/types";
import { importSales } from "../../../lib/orders/api";
import {
  detectSheet,
  FIELD_LABEL,
  groupOrders,
  REQUIRED,
  type DetectedSheet,
  type FieldKey,
  type Mapping,
  type MarketplaceChannel,
} from "../../../lib/orders/marketplaceCsv";
import { FULFILLMENT_LABEL, nextFulfillment, type CentralOrder } from "../../../lib/orders/types";
import { ErrorBox } from "../finance/ui";

const MAX_BYTES = 5 * 1024 * 1024;
const FIELDS: FieldKey[] = ["orderId", "date", "status", "buyer", "product", "variation", "qty", "unitPrice", "total", "shipping", "tracking", "deadline"];
const HOWTO: Record<MarketplaceChannel, string> = {
  shopee: "Shopee: Central do Vendedor → Meus Pedidos → Exportar. Se vier em Excel (.xlsx), abra e salve como CSV.",
  tiktok: "TikTok Shop: Seller Center → Pedidos → Gerenciar pedidos → Exportar. Se vier em Excel (.xlsx), abra e salve como CSV.",
};

export default function ImportOrders({ existing, onDone }: { existing: CentralOrder[]; onDone: () => Promise<void> }) {
  const [channel, setChannel] = useState<MarketplaceChannel>("shopee");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [sheet, setSheet] = useState<DetectedSheet | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    setError(null);
    setResult(null);
    setSheet(null);
    setMapping(null);
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("Arquivo grande demais (máx. 5 MB). Exporte um período menor.");
    if (/\.xlsx?$/i.test(file.name)) return setError("Esse arquivo é do Excel. Abra no Excel/Planilhas e salve como CSV.");
    const text = await readTextFile(file);
    const parsed = parseCsv(text);
    const found = detectSheet(parsed);
    setFileName(file.name);
    setRows(parsed);
    if (!found) return setError("Não achei as colunas de ID do pedido e data. Confira se é o relatório de PEDIDOS, em CSV.");
    setSheet(found);
    setMapping(found.mapping);
    if (found.guessedChannel && found.guessedChannel !== channel) setChannel(found.guessedChannel);
  }

  const byKey = useMemo(() => new Map(existing.map((r) => [`${r.channel}|${r.externalId}`, r])), [existing]);
  const grouped = useMemo(() => (sheet && mapping ? groupOrders(rows, sheet, mapping) : null), [rows, sheet, mapping]);
  const ok = grouped?.sales.filter((s) => !s.error) ?? [];
  const isNew = (id: string) => !byKey.has(`${channel}|${id}`);
  const newCount = ok.filter((s) => isNew(s.externalId)).length;
  const missing = mapping ? REQUIRED.filter((k) => mapping.fields[k] === undefined) : [];

  async function run() {
    if (!grouped || missing.length) return;
    setError(null);
    setResult(null);
    const sales: Omit<ChannelSale, "id">[] = ok.map((s) => {
      const current = byKey.get(`${channel}|${s.externalId}`);
      return {
        channel,
        externalId: s.externalId,
        soldAt: s.soldAt!,
        buyerName: s.buyerName,
        items: s.items,
        grossCents: s.grossCents,
        feeCents: s.feeCents,
        shippingCents: s.shippingCents,
        status: s.status,
        raw: { source: "import_csv", file: fileName.slice(0, 120), status_text: s.statusText.slice(0, 80) },
        // produção só avança (não desfaz o que foi feito no quadro); rastreio/prazo só se vierem no arquivo
        fulfillment: nextFulfillment(current?.fulfillment, s.fulfillment),
        ...(s.trackingCode && { trackingCode: s.trackingCode }),
        ...(s.shipDeadline && { shipDeadline: s.shipDeadline }),
      };
    });
    setProgress(0);
    try {
      await importSales(sales, setProgress);
      setResult(`${sales.length} pedidos importados: ${newCount} novos, ${sales.length - newCount} atualizados.`);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro na importação");
    } finally {
      setProgress(null);
    }
  }

  const colOptions = sheet?.headers.map((h, i) => ({ i, label: h || `Coluna ${i + 1}` })) ?? [];

  return (
    <div className="mt-4 space-y-4">
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">Relatório de:</span>
          {(["shopee", "tiktok"] as const).map((c) => (
            <button key={c} type="button" onClick={() => setChannel(c)}
              className={`rounded-full px-3 py-1.5 text-sm font-extrabold ${channel === c ? "bg-ink text-on-ink" : "bg-surface text-ink/60 ring-1 ring-ink/10"}`}>
              {c === "shopee" ? "Shopee" : "TikTok Shop"}
            </button>
          ))}
        </div>
        <p className="text-sm text-ink/60">{HOWTO[channel]}</p>
        <label className="btn-outline w-fit cursor-pointer py-2">
          <Upload size={16} /> {fileName ? "Trocar arquivo" : "Escolher arquivo CSV"}
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {fileName && <p className="text-sm text-ink/60">{fileName} — {rows.length} linhas</p>}
        {sheet?.guessedChannel && sheet.guessedChannel !== channel && (
          <p className="text-sm font-bold text-brand">O arquivo parece ser da {sheet.guessedChannel === "shopee" ? "Shopee" : "TikTok Shop"}. Confira o canal acima.</p>
        )}
      </div>

      <ErrorBox error={error} />
      {result && <p className="rounded-xl bg-emerald-50 p-3 font-bold text-emerald-800">{result}</p>}

      {sheet && mapping && (
        <div className="card p-4">
          <h3 className="font-black">Colunas encontradas</h3>
          <p className="text-sm text-ink/60">Achei pelo cabeçalho. Troque se alguma estiver errada.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map((k) => (
              <label key={k} className="block text-sm">
                <span className="font-bold">{FIELD_LABEL[k]}{REQUIRED.includes(k) && " *"}</span>
                <select className="input mt-1 py-1.5 text-sm" value={mapping.fields[k] ?? ""}
                  onChange={(e) => setMapping({ ...mapping, fields: { ...mapping.fields, [k]: e.target.value === "" ? undefined : Number(e.target.value) } })}>
                  <option value="">— não usar —</option>
                  {colOptions.map((c) => <option key={c.i} value={c.i}>{c.label}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="mt-3">
            <span className="text-sm font-bold">{FIELD_LABEL.fees} (somadas)</span>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {colOptions.map((c) => {
                const on = mapping.fees.includes(c.i);
                return (
                  <button key={c.i} type="button" onClick={() => setMapping({ ...mapping, fees: on ? mapping.fees.filter((x) => x !== c.i) : [...mapping.fees, c.i] })}
                    className={`rounded-full px-2.5 py-1 text-xs font-bold ${on ? "bg-ink text-on-ink" : "bg-surface text-ink/50 ring-1 ring-ink/10"}`}>
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>
          {mapping.fields.shipping === undefined && (
            <p className="mt-3 text-xs text-ink/50">Sem coluna de frete do vendedor: o frete entra como R$ 0,00. O frete pago pelo comprador não é custo da loja.</p>
          )}
        </div>
      )}

      {grouped && (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 p-4">
            <h3 className="mr-auto font-black">Prévia: {grouped.sales.length} pedidos</h3>
            <span className="text-sm text-ink/60">
              {newCount} novos · {ok.length - newCount} já existem (serão atualizados) · {grouped.sales.length - ok.length} com erro
              {grouped.ignored ? ` · ${grouped.ignored} linhas ignoradas` : ""}
            </span>
            <button type="button" className="btn-primary py-2" disabled={!ok.length || !!missing.length || progress !== null} onClick={run}>
              {progress !== null ? `Importando ${progress}/${ok.length}…` : `Importar ${ok.length} pedidos`}
            </button>
          </div>
          {missing.length > 0 && <p className="px-4 pb-3 text-sm font-bold text-brand">Escolha a coluna de: {missing.map((k) => FIELD_LABEL[k]).join(", ")}.</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-cream text-left text-xs uppercase tracking-wide text-ink/50">
                <tr>
                  <th className="px-3 py-2">Pedido</th><th className="px-3 py-2">Data</th><th className="px-3 py-2">Comprador</th><th className="px-3 py-2">Itens</th>
                  <th className="px-3 py-2 text-right">Bruto</th><th className="px-3 py-2 text-right">Taxas</th><th className="px-3 py-2 text-right">Frete</th>
                  <th className="px-3 py-2">Status</th><th className="px-3 py-2">Situação</th>
                </tr>
              </thead>
              <tbody>
                {grouped.sales.slice(0, 100).map((s) => (
                  <tr key={s.externalId} className="border-t border-ink/5">
                    <td className="px-3 py-2 font-bold">{s.externalId}</td>
                    <td className="px-3 py-2">{s.soldAt ? formatDay(dayOf(s.soldAt)) : "—"}</td>
                    <td className="max-w-40 truncate px-3 py-2">{s.buyerName ?? "—"}</td>
                    <td className="max-w-56 truncate px-3 py-2" title={s.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}>
                      {s.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                    </td>
                    <td className="px-3 py-2 text-right">{formatCents(s.grossCents)}</td>
                    <td className="px-3 py-2 text-right">{formatCents(s.feeCents)}</td>
                    <td className="px-3 py-2 text-right">{formatCents(s.shippingCents)}</td>
                    <td className="px-3 py-2">{s.statusText || "—"}{s.fulfillment && <span className="text-ink/50"> → {FULFILLMENT_LABEL[s.fulfillment]}</span>}</td>
                    <td className="px-3 py-2">
                      {s.error ? <span className="font-bold text-brand">{s.error} (linha {s.lines[0]})</span> : isNew(s.externalId) ? "novo" : "atualiza"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {grouped.sales.length > 100 && <p className="p-3 text-xs text-ink/50">Mostrando os 100 primeiros.</p>}
        </div>
      )}
    </div>
  );
}
