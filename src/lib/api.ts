import { DELIVERY_OPTIONS, products as localProducts } from "../data/catalog";
import type {
  CartItem,
  Customer,
  DeliveryMethod,
  Order,
  OrderItemSnapshot,
  OrderStatus,
  Product,
  PublicOrder,
  QuoteRequest,
} from "../types";
import { LOCAL_FILE_PREFIX, putLocalFile, resolveLocalUrl } from "./files";
import { unitPriceFor } from "./format";
import { supabase } from "./supabase";

/* ------------------------------------------------------------------ */
/* Produtos                                                           */
/* ------------------------------------------------------------------ */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToProduct(r: any): Product {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    category: r.category,
    price: Number(r.price),
    tiers: r.tiers ?? undefined,
    maxInstallments: r.max_installments,
    shortDescription: r.short_description,
    description: r.description,
    productionDays: r.production_days,
    size: r.size ?? undefined,
    image: r.image ?? undefined,
    gallery: r.gallery ?? undefined,
    model: r.model ?? undefined,
    customization: r.customization ?? {},
    featured: r.featured,
    active: r.active,
    sort: r.sort ?? undefined,
  };
}

function productToRow(p: Product) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: p.category,
    price: p.price,
    tiers: p.tiers?.length ? p.tiers : null,
    max_installments: p.maxInstallments,
    short_description: p.shortDescription,
    description: p.description,
    production_days: p.productionDays,
    size: p.size || null,
    image: p.image || null,
    gallery: p.gallery?.length ? p.gallery : null,
    model: p.model || null,
    customization: p.customization,
    featured: !!p.featured,
    active: p.active,
    sort: p.sort ?? 100,
  };
}

// Modo local: depois que o painel salva algo, a lista inteira passa a morar no localStorage.
const LOCAL_PRODUCTS_KEY = "alinaka-produtos-local";

function readLocalProducts(): Product[] {
  try {
    const saved = localStorage.getItem(LOCAL_PRODUCTS_KEY);
    if (saved) return JSON.parse(saved);
  } catch {
    /* ignora e usa o catálogo */
  }
  return localProducts.map((p, i) => ({ ...p, sort: p.sort ?? (i + 1) * 10 }));
}

function writeLocalProducts(list: Product[]) {
  localStorage.setItem(LOCAL_PRODUCTS_KEY, JSON.stringify(list));
}

/** Troca referências "local-file:" por URLs que o navegador consegue abrir. */
async function withFileUrls(p: Product): Promise<Product> {
  const refs = [p.image, p.model, ...(p.gallery ?? [])];
  if (!refs.some((r) => r?.startsWith(LOCAL_FILE_PREFIX))) return p;
  const [image, model, gallery] = await Promise.all([
    resolveLocalUrl(p.image),
    resolveLocalUrl(p.model),
    Promise.all((p.gallery ?? []).map(resolveLocalUrl)),
  ]);
  return { ...p, image, model, gallery: gallery.filter((g): g is string => !!g) };
}

const bySort = (a: Product, b: Product) => (a.sort ?? 100) - (b.sort ?? 100);

/** Produtos ativos, para a loja. */
export async function fetchProducts(): Promise<Product[]> {
  if (!supabase) {
    return Promise.all(readLocalProducts().filter((p) => p.active).sort(bySort).map(withFileUrls));
  }
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .eq("active", true)
    .order("sort", { ascending: true });
  if (error) throw error;
  return (data ?? []).map(rowToProduct);
}

/* ------------------------------------------------------------------ */
/* Produtos — painel                                                  */
/* ------------------------------------------------------------------ */

/** Todos os produtos (inclusive inativos), com as referências de arquivo como estão salvas. */
export async function fetchAllProducts(): Promise<Product[]> {
  if (!supabase) return readLocalProducts().sort(bySort);
  const { data, error } = await supabase.from("products").select("*").order("sort", { ascending: true });
  if (error) throw error;
  return (data ?? []).map(rowToProduct);
}

/** URL exibível de um arquivo salvo (no modo local, "local-file:" vira blob:). */
export const fileUrl = resolveLocalUrl;

export async function saveProduct(p: Product): Promise<void> {
  if (!supabase) {
    const list = readLocalProducts();
    if (list.some((x) => x.slug === p.slug && x.id !== p.id)) throw new Error("Já existe um produto com esse endereço (slug).");
    const i = list.findIndex((x) => x.id === p.id);
    if (i >= 0) list[i] = p;
    else list.push(p);
    writeLocalProducts(list);
    return;
  }
  const { error } = await supabase.from("products").upsert(productToRow(p));
  if (error) {
    if (error.code === "23505") throw new Error("Já existe um produto com esse endereço (slug).");
    throw error;
  }
}

export async function deleteProduct(id: string): Promise<void> {
  if (!supabase) {
    writeLocalProducts(readLocalProducts().filter((p) => p.id !== id));
    return;
  }
  const { error } = await supabase.from("products").delete().eq("id", id);
  if (error) throw error;
}

/**
 * Sobe uma foto ou modelo 3D e devolve a referência para salvar no produto.
 * Supabase: bucket público "produtos" (ver 003_storage_produtos.sql). Local: IndexedDB.
 */
export async function uploadProductFile(blob: Blob, kind: "fotos" | "modelos", ext: string): Promise<string> {
  if (!supabase) return putLocalFile(blob);
  const path = `${kind}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const contentType = ext === "glb" ? "model/gltf-binary" : blob.type || "application/octet-stream";
  const { error } = await supabase.storage.from("produtos").upload(path, blob, { contentType, cacheControl: "31536000" });
  if (error) throw error;
  return supabase.storage.from("produtos").getPublicUrl(path).data.publicUrl;
}

/* ------------------------------------------------------------------ */
/* Pedidos                                                            */
/* ------------------------------------------------------------------ */

export interface NewOrderInput {
  customer: Customer;
  delivery: DeliveryMethod;
  items: CartItem[];
  notes?: string;
}

const LOCAL_ORDERS_KEY = "alinaka-pedidos-local";

function localCode(): string {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `ALN-${ymd}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

/**
 * Cria o pedido. No Supabase, a função create_order recalcula os preços
 * no servidor (o cliente não consegue mandar preço adulterado).
 */
export async function createOrder(input: NewOrderInput, catalog: Product[]): Promise<Order> {
  if (supabase) {
    const { data, error } = await supabase.rpc("create_order", {
      p_customer: input.customer,
      p_delivery: input.delivery,
      p_items: input.items.map((i) => ({
        product_id: i.productId,
        quantity: i.quantity,
        customization: i.customization,
      })),
      p_notes: input.notes ?? null,
    });
    if (error) throw error;
    return rowToOrder(data);
  }

  // Modo local: mesmo cálculo, salvo no navegador.
  const items: OrderItemSnapshot[] = input.items.map((i) => {
    const p = catalog.find((x) => x.id === i.productId);
    if (!p) throw new Error(`Produto não encontrado: ${i.productId}`);
    return {
      productId: p.id,
      name: p.name,
      quantity: i.quantity,
      unitPrice: unitPriceFor(p, i.quantity),
      customization: i.customization,
    };
  });
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const deliveryFee = DELIVERY_OPTIONS[input.delivery].fee;
  const order: Order = {
    id: crypto.randomUUID(),
    code: localCode(),
    createdAt: new Date().toISOString(),
    status: "aguardando_pagamento",
    customer: input.customer,
    delivery: input.delivery,
    deliveryFee,
    items,
    subtotal,
    total: subtotal + deliveryFee,
    notes: input.notes,
  };
  const all = readLocalOrders();
  localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify([order, ...all]));
  return order;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToOrder(r: any): Order {
  return {
    id: r.id,
    code: r.code,
    createdAt: r.created_at,
    status: r.status,
    customer: r.customer,
    delivery: r.delivery,
    deliveryFee: Number(r.delivery_fee),
    items: (r.items ?? []).map((i: any) => ({
      productId: i.product_id,
      name: i.name,
      quantity: i.quantity,
      unitPrice: Number(i.unit_price),
      customization: i.customization ?? {},
    })),
    subtotal: Number(r.subtotal),
    total: Number(r.total),
    notes: r.notes ?? undefined,
    cancelReason: r.cancel_reason ?? undefined,
  };
}

function readLocalOrders(): Order[] {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) ?? "[]");
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Acompanhar pedido (sem login)                                      */
/* ------------------------------------------------------------------ */

/** Dígitos do telefone, sem o 55 do início. */
const phoneKey = (phone: string) => phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");

/**
 * Status do pedido para o cliente. Só devolve se o WhatsApp bater com o do pedido; senão, null.
 * Supabase: função get_order_public (006_acompanhar_pedido.sql). Local: pedidos do localStorage.
 */
export async function trackOrder(code: string, phone: string): Promise<PublicOrder | null> {
  const c = code.trim().toUpperCase();
  const p = phoneKey(phone);
  if (!c || p.length < 10) return null;

  if (!supabase) {
    const o = readLocalOrders().find((x) => x.code.toUpperCase() === c && phoneKey(x.customer.phone) === p);
    return o
      ? {
          code: o.code,
          status: o.status,
          createdAt: o.createdAt,
          delivery: o.delivery,
          total: o.total,
          items: o.items.map((i) => ({ name: i.name, quantity: i.quantity })),
        }
      : null;
  }

  const { data, error } = await supabase.rpc("get_order_public", { p_code: c, p_phone: p });
  if (error) throw new Error("Não foi possível consultar o pedido agora. Tente de novo em instantes.");
  const r = Array.isArray(data) ? data[0] : data;
  if (!r) return null;
  return {
    code: r.code,
    status: r.status,
    createdAt: r.created_at,
    paidAt: r.paid_at ?? undefined,
    delivery: r.delivery,
    total: Number(r.total),
    items: r.items ?? [],
  };
}

/* ------------------------------------------------------------------ */
/* Pagamento (Mercado Pago Checkout Pro)                              */
/* ------------------------------------------------------------------ */

/** Pagamento online só existe com backend. No modo local o pedido segue pelo WhatsApp. */
export const onlinePaymentAvailable = !!supabase;

/**
 * Pede ao servidor um link de pagamento do Mercado Pago para o pedido.
 * Só o código vai: o valor cobrado sai do pedido salvo pela create_order.
 */
export async function createPaymentLink(code: string): Promise<string> {
  if (!supabase) throw new Error("Pagamento online indisponível.");
  const { data, error } = await supabase.functions.invoke<{ init_point?: string; error?: string }>("mp-criar-preferencia", {
    body: { code },
  });
  if (error) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const msg = await (error as any).context?.json?.().then((b: { error?: string }) => b?.error).catch(() => null);
    throw new Error(msg || "Não foi possível abrir o pagamento agora. Tente de novo ou fale no WhatsApp.");
  }
  if (!data?.init_point) throw new Error(data?.error || "Não foi possível abrir o pagamento agora.");
  return data.init_point;
}

/*
 * Pedido recém-criado, para a página /pedido/:code sobreviver à ida e volta do Mercado Pago.
 * - sessionStorage (só a aba): o pedido completo.
 * - localStorage (24 h, até 5 pedidos): cópia enxuta para quando a volta do MP abre em outra aba/janela.
 *   Sem nome, e-mail, documento, endereço nem observações; o telefone fica porque é a chave do get_order_public.
 */
const sessionKey = (code: string) => `alinaka-pedido:${code}`;
const RECENT_KEY = "alinaka-pedidos-recentes";
const RECENT_TTL_MS = 24 * 60 * 60 * 1000;
const RECENT_MAX = 5;

interface RecentOrder {
  savedAt: number;
  order: Order;
}

function readRecent(): RecentOrder[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as RecentOrder[];
    const now = Date.now();
    return Array.isArray(list) ? list.filter((r) => r?.order?.code && now - r.savedAt < RECENT_TTL_MS) : [];
  } catch {
    return [];
  }
}

export function rememberOrder(order: Order) {
  try {
    sessionStorage.setItem(sessionKey(order.code), JSON.stringify(order));
  } catch {
    /* sem sessionStorage (modo privado antigo): segue sem */
  }
  try {
    const slim: Order = { ...order, customer: { name: "", phone: order.customer.phone }, notes: undefined };
    const list = readRecent().filter((r) => r.order.code !== order.code);
    list.push({ savedAt: Date.now(), order: slim });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(-RECENT_MAX)));
  } catch {
    /* sem localStorage: fica só a cópia da aba */
  }
}

export function recallOrder(code: string): Order | null {
  try {
    const raw = sessionStorage.getItem(sessionKey(code));
    if (raw) return JSON.parse(raw) as Order;
  } catch {
    /* segue para a cópia enxuta */
  }
  return readRecent().find((r) => r.order.code === code)?.order ?? null;
}

/* ------------------------------------------------------------------ */
/* Fotos de referência (bucket privado "referencias")                 */
/* ------------------------------------------------------------------ */

/** Upload de foto de referência só com backend. No modo local o cliente manda pelo WhatsApp. */
export const referencePhotosEnabled = !!supabase;

const REF_BUCKET = "referencias";

/** Sobe a foto (já reduzida, JPEG) e devolve o caminho "referencias/<uuid>.jpg" para guardar no pedido. */
export async function uploadReferencePhoto(blob: Blob): Promise<string> {
  if (!supabase) throw new Error("Envio de fotos indisponível. Mande as fotos pelo WhatsApp.");
  const name = `${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(REF_BUCKET).upload(name, blob, { contentType: "image/jpeg" });
  if (error) throw new Error("Não foi possível enviar a foto. Tente de novo ou mande pelo WhatsApp.");
  return `${REF_BUCKET}/${name}`;
}

/** Painel: URLs assinadas (1 hora) para ver as fotos. Devolve { caminho: url }. */
export async function referencePhotoUrls(paths: string[]): Promise<Record<string, string>> {
  if (!supabase || paths.length === 0) return {};
  const names = paths.map((p) => p.slice(`${REF_BUCKET}/`.length));
  const { data, error } = await supabase.storage.from(REF_BUCKET).createSignedUrls(names, 3600);
  if (error) throw error;
  const out: Record<string, string> = {};
  (data ?? []).forEach((d, i) => {
    if (d.signedUrl) out[paths[i]] = d.signedUrl;
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Admin                                                              */
/* ------------------------------------------------------------------ */

export async function fetchOrders(): Promise<Order[]> {
  if (!supabase) return readLocalOrders();
  const { data, error } = await supabase.from("orders").select("*").order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return (data ?? []).map(rowToOrder);
}

export async function updateOrderStatus(id: string, status: OrderStatus): Promise<void> {
  if (!supabase) {
    const all = readLocalOrders().map((o) => (o.id === id ? { ...o, status } : o));
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(all));
    return;
  }
  const { error } = await supabase.from("orders").update({ status }).eq("id", id);
  if (error) throw error;
}

/* ------------------------------------------------------------------ */
/* Orçamentos B2B                                                     */
/* ------------------------------------------------------------------ */

/**
 * Sobe uma imagem do pedido de orçamento e devolve o link.
 * Supabase: bucket "orcamentos" (ver 004_orcamento_imagens.sql). Local: IndexedDB.
 */
export async function uploadQuoteImage(blob: Blob, ext: string): Promise<string> {
  if (!supabase) return putLocalFile(blob);
  const path = `${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("orcamentos").upload(path, blob, { contentType: blob.type });
  if (error) throw new Error("Não foi possível enviar a imagem. Tente de novo ou mande pelo WhatsApp.");
  return supabase.storage.from("orcamentos").getPublicUrl(path).data.publicUrl;
}

export async function createQuote(q: QuoteRequest): Promise<void> {
  if (!supabase) {
    console.info("[modo local] orçamento:", q);
    return;
  }
  const { error } = await supabase.from("quote_requests").insert({
    ...(q.images?.length ? { images: q.images } : {}),
    company: q.company,
    contact_name: q.contactName,
    phone: q.phone,
    email: q.email || null,
    occasion: q.occasion,
    quantity: q.quantity,
    deadline: q.deadline || null,
    message: q.message || null,
  });
  if (error) throw error;
}
