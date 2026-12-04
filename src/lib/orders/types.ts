/**
 * Central de pedidos (012): uma linha por pedido, de qualquer canal (espelho da view admin_orders).
 * Dinheiro em centavos, como no financeiro.
 */
import type { Channel, FulfillmentStatus, SaleStatus, ProductionDetail } from "../finance/types";
import type { Customer, DeliveryMethod, OrderStatus } from "../../types";

export type { Channel, FulfillmentStatus, SaleStatus };

export interface CentralItem {
  name: string;
  quantity: number;
  unitPriceCents: number;
  /** Só pedidos do site: texto, cor, observações e fotos de referência (caminhos no bucket privado). */
  customization?: { text?: string; color?: string; notes?: string; images?: string[] };
}

export interface CentralOrder {
  /** id da venda (kind "venda") ou do pedido do site (kind "pedido"). */
  id: string;
  /** "venda": registrada em channel_sales. "pedido": pedido do site ainda sem venda (aguardando pagamento / cancelado antes). */
  kind: "venda" | "pedido";
  saleId: string | null;
  orderId: string | null;
  channel: Channel;
  externalId: string;
  soldAt: string;
  buyerName: string | null;
  buyerPhone: string | null;
  customer: Customer | null;
  delivery: DeliveryMethod | null;
  items: CentralItem[];
  customization: string | null;
  grossCents: number;
  feeCents: number;
  shippingCents: number;
  netCents: number;
  paymentStatus: SaleStatus;
  fulfillment: FulfillmentStatus;
  shipDeadline: string | null;
  trackingCode: string | null;
  notes: string | null;
  orderStatus: OrderStatus | null;
  cancelReason: string | null;
  /** Custo real de produção (013). null = ainda não calculado ou sem ficha. */
  productionCents: number | null;
  productionDetail: ProductionDetail | null;
  stockIssue: string | null;
  stockDeductedAt: string | null;
  customerOrigin: string | null;
}

export const FULFILLMENT_ORDER: FulfillmentStatus[] = ["novo", "em_producao", "pronto", "enviado", "entregue", "cancelado"];

export const FULFILLMENT_LABEL: Record<FulfillmentStatus, string> = {
  novo: "Novo",
  em_producao: "Em produção",
  pronto: "Pronto",
  enviado: "Enviado",
  entregue: "Entregue",
  cancelado: "Cancelado",
};

export const PAYMENT_LABEL: Record<SaleStatus, string> = {
  pendente: "Aguardando pagamento",
  paga: "Pago",
  cancelada: "Cancelado",
  reembolsada: "Reembolsado",
};

/** Selo do canal (cores das marcas; funcionam no modo claro e no escuro do painel). */
export const CHANNEL_BADGE: Record<Channel, string> = {
  site: "bg-brand text-white",
  mercadolivre: "bg-[#ffe600] text-[#2d3277]",
  shopee: "bg-[#ee4d2d] text-white",
  tiktok: "bg-[#111111] text-white ring-1 ring-white/20",
  direto: "bg-emerald-100 text-emerald-800",
  b2b: "bg-sky-100 text-sky-800",
  outro: "bg-ink/10 text-ink",
};

/** Etapas em que o pedido ainda está "em aberto" (conta para atraso e aparece sempre no quadro). */
export const OPEN_STAGES: FulfillmentStatus[] = ["novo", "em_producao", "pronto"];

// ---------------------------------------------------------------------------------------------
// Espelho das funções SQL da 012 (order_status_to_fulfillment / fulfillment_to_order_status)
// ---------------------------------------------------------------------------------------------
export function orderToFulfillment(s: OrderStatus): FulfillmentStatus {
  return s === "em_producao" || s === "pronto" || s === "enviado" || s === "entregue" || s === "cancelado" ? s : "novo";
}
export function fulfillmentToOrder(f: FulfillmentStatus): OrderStatus {
  return f === "novo" ? "pago" : f;
}

const STAGE: Record<FulfillmentStatus, number> = { novo: 0, em_producao: 1, pronto: 2, enviado: 3, entregue: 4, cancelado: 5 };
/** Atualização vinda do canal (importação/conector) só avança a produção; nunca desfaz o que foi feito no painel. */
export function nextFulfillment(current: FulfillmentStatus | null | undefined, incoming: FulfillmentStatus | null | undefined): FulfillmentStatus {
  const cur = current ?? "novo";
  if (!incoming || cur === "cancelado") return cur;
  return STAGE[incoming] > STAGE[cur] ? incoming : cur;
}
