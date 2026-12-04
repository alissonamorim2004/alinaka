/**
 * Quadro de produção (Kanban). Arrastar e soltar no computador; no celular (sem arrastar), o botão "→" do card
 * avança uma etapa e o detalhe tem o seletor de status.
 */
import { AlertTriangle, ArrowRight, Clock, Truck } from "lucide-react";
import { useState, type DragEvent } from "react";
import { formatCents } from "../../../lib/finance/money";
import { FULFILLMENT_LABEL, FULFILLMENT_ORDER, type CentralOrder, type FulfillmentStatus } from "../../../lib/orders/types";
import { ChannelBadge, customizationOf, deadlineState, formatDateTime, itemsSummary } from "./parts";

const NEXT: Partial<Record<FulfillmentStatus, FulfillmentStatus>> = { novo: "em_producao", em_producao: "pronto", pronto: "enviado", enviado: "entregue" };
const LIMIT = 60;

export default function Board({ rows, now, onOpen, onMove }: {
  rows: CentralOrder[];
  now: number;
  onOpen: (r: CentralOrder) => void;
  onMove: (r: CentralOrder, f: FulfillmentStatus) => void;
}) {
  const [over, setOver] = useState<FulfillmentStatus | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  function drop(e: DragEvent, f: FulfillmentStatus) {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData("text/plain") || dragId;
    const row = rows.find((r) => r.id === id);
    if (row) onMove(row, f);
    setDragId(null);
  }

  return (
    <div className="mt-4 flex gap-3 overflow-x-auto pb-4" role="list" aria-label="Quadro de produção">
      {FULFILLMENT_ORDER.map((f) => {
        const list = rows.filter((r) => r.fulfillment === f);
        return (
          <section
            key={f}
            data-column={f}
            aria-label={FULFILLMENT_LABEL[f]}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== f) setOver(f); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => drop(e, f)}
            className={`flex w-72 shrink-0 flex-col rounded-xl p-2 transition ${over === f ? "bg-brand/10 ring-2 ring-brand/40" : "bg-ink/[0.03] ring-1 ring-ink/5"}`}
          >
            <header className="flex items-center gap-2 px-1 pb-2">
              <h2 className="text-sm font-black">{FULFILLMENT_LABEL[f]}</h2>
              <span className="rounded-full bg-ink/10 px-2 text-xs font-extrabold text-ink/60">{list.length}</span>
            </header>
            <div className="flex min-h-24 flex-1 flex-col gap-2">
              {list.slice(0, LIMIT).map((r) => (
                <Card key={r.id} row={r} now={now} onOpen={() => onOpen(r)} onAdvance={NEXT[f] ? () => onMove(r, NEXT[f]!) : undefined}
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", r.id); e.dataTransfer.effectAllowed = "move"; setDragId(r.id); }} />
              ))}
              {list.length > LIMIT && <p className="px-1 text-xs text-ink/50">+{list.length - LIMIT} pedidos — use a busca ou o período.</p>}
              {!list.length && <p className="px-1 py-6 text-center text-xs text-ink/40">Arraste um pedido para cá</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Card({ row, now, onOpen, onAdvance, onDragStart }: {
  row: CentralOrder;
  now: number;
  onOpen: () => void;
  onAdvance?: () => void;
  onDragStart: (e: DragEvent) => void;
}) {
  const dl = deadlineState(row, now);
  const custom = customizationOf(row);
  return (
    <article
      draggable
      onDragStart={onDragStart}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
      tabIndex={0}
      role="listitem"
      data-code={row.externalId}
      className={`cursor-grab rounded-lg bg-surface p-3 text-sm shadow-sm ring-1 transition hover:ring-ink/20 active:cursor-grabbing ${dl ? "ring-2 ring-brand" : "ring-ink/5"}`}
    >
      <div className="flex items-center gap-2">
        <ChannelBadge channel={row.channel} />
        <span className="min-w-0 truncate text-xs font-bold text-ink/60" title={row.externalId}>{row.externalId}</span>
        <span className="ml-auto shrink-0 font-black">{formatCents(row.grossCents)}</span>
      </div>
      <p className="mt-1.5 truncate font-extrabold">{row.buyerName || "Cliente sem nome"}</p>
      <p className="truncate text-ink/70">{itemsSummary(row)}</p>
      {custom && <p className="mt-1 line-clamp-2 text-xs text-ink/60">✎ {custom}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {row.paymentStatus === "pendente" && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">AGUARDANDO PAGAMENTO</span>}
        {row.paymentStatus === "reembolsada" && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-extrabold text-brand">REEMBOLSADO</span>}
        {row.stockIssue && !row.stockDeductedAt && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800" title={row.stockIssue}>SEM BAIXA DE ESTOQUE</span>}
        {dl && (
          <span className="flex items-center gap-1 rounded bg-brand px-1.5 py-0.5 text-[10px] font-extrabold text-white">
            {dl === "atrasado" ? <AlertTriangle size={11} /> : <Clock size={11} />}
            {dl === "atrasado" ? "ATRASADO" : "ENVIAR ATÉ"} {formatDateTime(row.shipDeadline!)}
          </span>
        )}
        {!dl && row.shipDeadline && row.fulfillment !== "entregue" && row.fulfillment !== "cancelado" && row.fulfillment !== "enviado" && (
          <span className="flex items-center gap-1 text-[11px] text-ink/50"><Clock size={11} /> envio até {formatDateTime(row.shipDeadline)}</span>
        )}
        {row.trackingCode && <span className="flex items-center gap-1 text-[11px] text-ink/50"><Truck size={11} /> {row.trackingCode}</span>}
        {onAdvance && (
          <button type="button" onClick={(e) => { e.stopPropagation(); onAdvance(); }}
            className="ml-auto rounded-md p-1 text-ink/50 hover:bg-ink/5 hover:text-ink" aria-label="Avançar para a próxima etapa" title="Avançar etapa">
            <ArrowRight size={16} />
          </button>
        )}
      </div>
    </article>
  );
}
