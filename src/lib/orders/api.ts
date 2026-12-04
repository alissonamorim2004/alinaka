/**
 * Acesso a dados da central de pedidos. Igual ao resto: as telas não sabem qual backend está ativo.
 * - Supabase: view admin_orders (012) para ler; channel_sales/orders para escrever (os triggers sincronizam site <-> venda).
 * - Local: pedidos do site (localStorage) + vendas do financeiro local, com as mesmas regras dos triggers.
 */
import { fetchOrders, updateOrderStatus } from "../api";
import { applyProductionLocal } from "../costs/local";
import { productionDetailFrom, upsertChannelSale } from "../finance/api";
import { loadLocal, saveLocal, syncSale } from "../finance/local";
import { toCents } from "../finance/money";
import type { ChannelSale } from "../finance/types";
import { supabase } from "../supabase";
import type { Order } from "../../types";
import { fulfillmentToOrder, orderToFulfillment, type CentralItem, type CentralOrder, type FulfillmentStatus } from "./types";

export const centralLocalMode = !supabase;

type Row = Record<string, any>;

function itemsFrom(raw: unknown): CentralItem[] {
  return (Array.isArray(raw) ? raw : []).map((i: Row) => ({
    name: String(i?.name ?? "Item"),
    quantity: Number(i?.quantity ?? 1),
    unitPriceCents: toCents(i?.unit_price ?? i?.unitPrice ?? 0),
    ...(i?.customization && { customization: i.customization }),
  }));
}

const rowFrom = (r: Row): CentralOrder => ({
  id: r.id,
  kind: r.kind,
  saleId: r.sale_id,
  orderId: r.order_id,
  channel: r.channel,
  externalId: r.external_id,
  soldAt: r.sold_at,
  buyerName: r.buyer_name,
  buyerPhone: r.buyer_phone,
  customer: r.customer,
  delivery: r.delivery,
  items: itemsFrom(r.items),
  customization: r.customization,
  grossCents: toCents(r.gross_amount),
  feeCents: toCents(r.marketplace_fee),
  shippingCents: toCents(r.shipping_cost),
  netCents: toCents(r.net_amount),
  paymentStatus: r.payment_status,
  fulfillment: r.fulfillment_status,
  shipDeadline: r.ship_deadline,
  trackingCode: r.tracking_code,
  notes: r.notes,
  orderStatus: r.order_status,
  cancelReason: r.cancel_reason,
  productionCents: r.production_cost == null ? null : toCents(r.production_cost),
  productionDetail: productionDetailFrom(r.production_detail),
  stockIssue: r.stock_issue ?? null,
  stockDeductedAt: r.stock_deducted_at ?? null,
  customerOrigin: r.customer_origin ?? null,
});

function friendly(msg: string): string {
  if (/permission denied|row-level security/i.test(msg)) return "Sem permissão. Entre com um usuário administrador.";
  if (/admin_orders|fulfillment_status|ml_connection/.test(msg) && /does not exist|schema cache/i.test(msg)) return "Rode a migration 012_central_pedidos.sql no Supabase.";
  if (/customer_origin/.test(msg) && /does not exist|schema cache/i.test(msg)) return "Rode a migration 014_registro_clientes.sql no Supabase.";
  if (/channel_sales_text_limits/.test(msg)) return "Texto grande demais (rastreio até 80, observação e personalização até 1000 caracteres).";
  return msg;
}
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendly(res.error.message));
  return res.data;
}

// ---------------------------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------------------------
export async function loadCentral(): Promise<CentralOrder[]> {
  if (!supabase) return loadCentralLocal();
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const page = check(await supabase.from("admin_orders").select("*").order("sold_at", { ascending: false }).order("id").range(from, from + 999)) as Row[];
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out.map(rowFrom);
}

function saleToCentral(s: ChannelSale, o: Order | undefined): CentralOrder {
  return {
    id: s.id,
    kind: "venda",
    saleId: s.id,
    orderId: o?.id ?? null,
    channel: s.channel,
    externalId: s.externalId,
    soldAt: s.soldAt,
    buyerName: s.buyerName ?? o?.customer.name ?? null,
    buyerPhone: o?.customer.phone ?? ((s.raw?.buyer_phone as string) || null),
    customer: o?.customer ?? null,
    delivery: o?.delivery ?? null,
    items: o
      ? o.items.map((i) => ({ name: i.name, quantity: i.quantity, unitPriceCents: toCents(i.unitPrice), customization: i.customization }))
      : s.items.map((i) => ({ name: i.name, quantity: i.quantity, unitPriceCents: toCents(i.unit_price) })),
    customization: s.customization ?? null,
    grossCents: s.grossCents,
    feeCents: s.feeCents,
    shippingCents: s.shippingCents,
    netCents: s.grossCents - s.feeCents - s.shippingCents,
    paymentStatus: s.status,
    fulfillment: s.fulfillment ?? "novo",
    shipDeadline: s.shipDeadline ?? null,
    trackingCode: s.trackingCode ?? null,
    notes: s.notes ?? o?.notes ?? null,
    orderStatus: o?.status ?? null,
    cancelReason: o?.cancelReason ?? null,
    productionCents: s.productionCents ?? null,
    productionDetail: s.productionDetail ?? null,
    stockIssue: s.stockIssue ?? null,
    stockDeductedAt: s.stockDeductedAt ?? null,
    customerOrigin: s.customerOrigin ?? null,
  };
}

async function loadCentralLocal(): Promise<CentralOrder[]> {
  const orders = await fetchOrders();
  const data = loadLocal(); // já concilia pedidos pagos -> vendas do site
  // Espelho do trigger orders_zz_sync_fulfillment: status do pedido -> produção da venda do site
  let changed = false;
  const toProduce: string[] = [];
  for (const s of data.sales) {
    if (s.channel !== "site") continue;
    const o = orders.find((x) => x.code === s.externalId);
    const f = o ? orderToFulfillment(o.status) : null;
    if (f && s.fulfillment !== f) {
      if (f === "em_producao" && !s.stockDeductedAt) toProduce.push(s.id);
      s.fulfillment = f;
      changed = true;
    }
  }
  if (changed) saveLocal(data);
  // Espelho de channel_sales_zz_production: entrou em produção -> baixa de estoque e custo real
  if (toProduce.length) {
    toProduce.forEach((id) => applyProductionLocal(id));
    return loadCentralLocal();
  }
  const byCode = new Map(orders.map((o) => [o.code, o]));
  const rows = data.sales.map((s) => saleToCentral(s, s.channel === "site" ? byCode.get(s.externalId) : undefined));
  const withSale = new Set(data.sales.filter((s) => s.channel === "site").map((s) => s.externalId));
  for (const o of orders) {
    if (withSale.has(o.code)) continue;
    rows.push({
      id: o.id,
      kind: "pedido",
      saleId: null,
      orderId: o.id,
      channel: "site",
      externalId: o.code,
      soldAt: o.createdAt,
      buyerName: o.customer.name,
      buyerPhone: o.customer.phone,
      customer: o.customer,
      delivery: o.delivery,
      items: o.items.map((i) => ({ name: i.name, quantity: i.quantity, unitPriceCents: toCents(i.unitPrice), customization: i.customization })),
      customization: null,
      grossCents: toCents(o.total),
      feeCents: 0,
      shippingCents: 0,
      netCents: toCents(o.total),
      paymentStatus: o.status === "cancelado" ? "cancelada" : o.status === "aguardando_pagamento" ? "pendente" : "paga",
      fulfillment: orderToFulfillment(o.status),
      shipDeadline: null,
      trackingCode: null,
      notes: o.notes ?? null,
      orderStatus: o.status,
      cancelReason: o.cancelReason ?? null,
      productionCents: null,
      productionDetail: null,
      stockIssue: null,
      stockDeductedAt: null,
      customerOrigin: null,
    });
  }
  return rows.sort((a, b) => b.soldAt.localeCompare(a.soldAt));
}

// ---------------------------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------------------------

/** Muda a coluna do quadro. Venda: channel_sales (o trigger leva para orders se for do site). Pedido sem venda: orders. */
export async function setFulfillment(row: CentralOrder, f: FulfillmentStatus): Promise<void> {
  if (row.kind === "pedido") {
    // "novo" num pedido aguardando pagamento não muda nada (não inventa pagamento)
    if (f === "novo" && row.orderStatus === "aguardando_pagamento") return;
    if (row.orderId) await updateOrderStatus(row.orderId, fulfillmentToOrder(f));
    return;
  }
  if (!supabase) {
    const data = loadLocal();
    const s = data.sales.find((x) => x.id === row.saleId);
    if (!s) return;
    const entering = f === "em_producao" && s.fulfillment !== "em_producao" && !s.stockDeductedAt;
    s.fulfillment = f;
    saveLocal(data);
    if (entering) applyProductionLocal(s.id);
    if (s.channel === "site" && row.orderId) {
      const next = fulfillmentToOrder(f);
      if (row.orderStatus !== next && !(next === "pago" && row.orderStatus === "aguardando_pagamento")) await updateOrderStatus(row.orderId, next);
    }
    return;
  }
  check(await supabase.from("channel_sales").update({ fulfillment_status: f }).eq("id", row.saleId!));
}

export interface CentralDetails {
  trackingCode: string | null;
  shipDeadline: string | null;
  notes: string | null;
  customization: string | null;
  customerOrigin: string | null;
}

export async function saveDetails(row: CentralOrder, d: CentralDetails): Promise<void> {
  if (row.kind !== "venda" || !row.saleId) throw new Error("Pedido do site aguardando pagamento: dá para editar depois que virar venda.");
  if (!supabase) {
    const data = loadLocal();
    const s = data.sales.find((x) => x.id === row.saleId);
    if (!s) return;
    Object.assign(s, d);
    saveLocal(data);
    return;
  }
  check(
    await supabase
      .from("channel_sales")
      .update({ tracking_code: d.trackingCode, ship_deadline: d.shipDeadline, notes: d.notes, customization: d.customization, customer_origin: d.customerOrigin })
      .eq("id", row.saleId),
  );
}

/** Venda manual (direto/WhatsApp, B2B, outro): entra como qualquer outra venda; se "paga", o financeiro lança sozinho. */
export async function createManualSale(sale: Omit<ChannelSale, "id">): Promise<void> {
  await upsertChannelSale(sale);
}

/** Importação de relatório de marketplace: upsert por (canal, código) — reimportar não duplica. */
export async function importSales(sales: Omit<ChannelSale, "id">[], onProgress?: (done: number) => void): Promise<void> {
  let done = 0;
  for (const s of sales) {
    await upsertChannelSale(s);
    onProgress?.(++done);
  }
}

/** Venda manual "a receber" que foi paga: o trigger da 011 lança receita/taxa/frete no financeiro. */
export async function markSalePaid(row: CentralOrder): Promise<void> {
  if (!row.saleId || row.channel === "site") return; // site: o pagamento vem do Mercado Pago
  if (!supabase) {
    const data = loadLocal();
    const s = data.sales.find((x) => x.id === row.saleId);
    if (!s) return;
    s.status = "paga";
    syncSale(data, s);
    saveLocal(data);
    return;
  }
  check(await supabase.from("channel_sales").update({ status: "paga" }).eq("id", row.saleId));
}

// ---------------------------------------------------------------------------------------------
// Mercado Livre (só com Supabase; o token nunca chega ao navegador)
// ---------------------------------------------------------------------------------------------
export interface MlConnection {
  userId: number;
  nickname: string | null;
  expiresAt: string;
}

export async function mlConnection(): Promise<MlConnection | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("ml_connection").select("*").limit(1).maybeSingle();
  if (error) throw new Error(friendly(error.message));
  return data ? { userId: data.user_id, nickname: data.nickname, expiresAt: data.expires_at } : null;
}

async function invoke<T>(fn: string, body?: unknown): Promise<T> {
  const { data, error } = await supabase!.functions.invoke<T & { error?: string }>(fn, { body: body ?? {} });
  if (error) {
    // corpo da resposta de erro (ex.: { error: "Conecte a conta..." })
    const ctx = (error as { context?: Response }).context;
    const detail = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    throw new Error(detail?.error ?? error.message);
  }
  if (data && (data as { error?: string }).error) throw new Error((data as { error: string }).error);
  return data as T;
}

export async function mlConnectUrl(): Promise<string> {
  return (await invoke<{ url: string }>("ml-oauth-start")).url;
}

export interface BackfillResult {
  found: number;
  total: number;
  saved: number;
  errors: string[];
  truncated: boolean;
}
export async function mlBackfill(days = 60): Promise<BackfillResult> {
  return invoke<BackfillResult>("ml-backfill", { days });
}
