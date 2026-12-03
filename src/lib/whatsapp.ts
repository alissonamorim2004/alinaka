import { DELIVERY_OPTIONS } from "../data/catalog";
import type { Order, QuoteRequest } from "../types";
import { formatBRL, photosLabel } from "./format";

export const WHATSAPP_NUMBER = (import.meta.env.VITE_WHATSAPP as string | undefined) || "556992695898";

export const waLink = (text?: string) =>
  `https://wa.me/${WHATSAPP_NUMBER}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

/** Link da página de acompanhamento já com o código preenchido. */
export const trackLink = (code: string) => `${window.location.origin}/acompanhar?code=${encodeURIComponent(code)}`;

export function orderMessage(order: Order): string {
  const lines = [
    `Olá! Fiz o pedido *${order.code}* no site da Alinaka.`,
    "",
    ...order.items.map((i) => {
      const extras = [
        i.customization.text && `texto: "${i.customization.text}"`,
        i.customization.color && `cor: ${i.customization.color}`,
        i.customization.notes && `obs.: ${i.customization.notes}`,
      ].filter(Boolean);
      // Só a contagem: as fotos ficam no bucket privado, sem link público.
      const photos = i.customization.images?.length ? `\n   📷 ${photosLabel(i.customization.images.length)} ${i.customization.images.length === 1 ? "enviada" : "enviadas"} no pedido` : "";
      return `• ${i.quantity}× ${i.name} — ${formatBRL(i.unitPrice * i.quantity)}${extras.length ? `\n   (${extras.join(" · ")})` : ""}${photos}`;
    }),
    "",
    `Entrega: ${DELIVERY_OPTIONS[order.delivery].label}`,
    `*Total: ${formatBRL(order.total)}*${order.delivery === "envio" ? " + frete" : ""}`,
    "",
  ];
  // Sem nome quando a página veio da cópia enxuta (volta do Mercado Pago em outra aba).
  if (order.customer.name) lines.push(`Nome: ${order.customer.name}`);
  if (order.customer.address) lines.push(`Endereço: ${order.customer.address}${order.customer.city ? ` — ${order.customer.city}` : ""}`);
  if (order.notes) lines.push(`Observações: ${order.notes}`);
  lines.push("", order.delivery === "envio" ? "Pode calcular o frete e me mandar o link de pagamento?" : "Como faço o pagamento?");
  lines.push("", `Acompanhar pedido: ${trackLink(order.code)}`);
  return lines.join("\n");
}

function imageLines(images?: string[]): string[] {
  const links = (images ?? []).filter((u) => u.startsWith("http"));
  if (!links.length) return [];
  return [links.length === 1 ? "Imagem:" : "Imagens:", ...links];
}

export function quoteMessage(q: QuoteRequest): string {
  return [
    `Olá! Quero um orçamento para a empresa *${q.company}*.`,
    `Ocasião: ${q.occasion}`,
    `Quantidade: ${q.quantity} unidades`,
    q.deadline && `Preciso até: ${q.deadline}`,
    q.message && `Detalhes: ${q.message}`,
    ...imageLines(q.images),
    `Contato: ${q.contactName}`,
  ]
    .filter(Boolean)
    .join("\n");
}
