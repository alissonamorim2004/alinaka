import { CHANNEL_LABEL } from "../../../lib/finance/types";
import { CHANNEL_BADGE, OPEN_STAGES, type CentralOrder, type Channel } from "../../../lib/orders/types";

export function ChannelBadge({ channel, className = "" }: { channel: Channel; className?: string }) {
  return <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide ${CHANNEL_BADGE[channel]} ${className}`}>{CHANNEL_LABEL[channel]}</span>;
}

const H24 = 24 * 60 * 60 * 1000;

/** Prazo de envio: "atrasado" (vencido) ou "urgente" (< 24 h), só para pedido ainda em aberto. */
export function deadlineState(row: CentralOrder, now: number): "atrasado" | "urgente" | null {
  if (!row.shipDeadline || !OPEN_STAGES.includes(row.fulfillment)) return null;
  const ms = new Date(row.shipDeadline).getTime() - now;
  return ms < 0 ? "atrasado" : ms < H24 ? "urgente" : null;
}

const dtFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const formatDateTime = (iso: string) => dtFmt.format(new Date(iso));

/** ISO -> valor do <input type="datetime-local"> no horário de Porto Velho (UTC-4, sem horário de verão). */
export function isoToLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() - 4 * 3600_000);
  return d.toISOString().slice(0, 16);
}
export function localInputToIso(v: string): string | null {
  if (!v) return null;
  const d = new Date(`${v}:00-04:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function itemsSummary(row: CentralOrder): string {
  if (!row.items.length) return "Sem itens";
  const [first, ...rest] = row.items;
  return `${first.quantity}× ${first.name}${rest.length ? ` +${rest.length}` : ""}`;
}

/** Personalização para mostrar no card: a do pedido (marketplace/manual) ou o texto dos itens do site. */
export function customizationOf(row: CentralOrder): string | null {
  if (row.customization) return row.customization;
  const texts = row.items.map((i) => [i.customization?.text && `“${i.customization.text}”`, i.customization?.color].filter(Boolean).join(" · ")).filter(Boolean);
  return texts.length ? texts.join(" / ") : null;
}
