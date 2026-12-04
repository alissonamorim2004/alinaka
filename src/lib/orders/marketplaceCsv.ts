/**
 * Relatório de pedidos da Shopee / TikTok Shop (CSV) -> vendas normalizadas para channel_sales.
 * Enquanto não há API: o vendedor exporta o relatório no painel do marketplace e importa aqui.
 *
 * - As colunas são achadas pelo CABEÇALHO (português ou inglês, sem acento, sem diferenciar maiúsculas);
 *   a tela mostra o que foi achado e deixa trocar antes de importar.
 * - Os dois relatórios têm UMA LINHA POR ITEM: as linhas são agrupadas pelo ID do pedido.
 *   Valor do pedido repetido em todas as linhas (ex.: "Valor total") entra uma vez; valor por item (ex.: "Subtotal") é somado.
 */
import { parseMoney } from "../finance/money";
import type { FulfillmentStatus, SaleStatus } from "../finance/types";

export type MarketplaceChannel = "shopee" | "tiktok";
export type FieldKey = "orderId" | "status" | "date" | "buyer" | "product" | "variation" | "qty" | "unitPrice" | "total" | "shipping" | "tracking" | "deadline";

export const FIELD_LABEL: Record<FieldKey | "fees", string> = {
  orderId: "ID do pedido",
  status: "Status do pedido",
  date: "Data do pedido",
  buyer: "Comprador",
  product: "Produto",
  variation: "Variação",
  qty: "Quantidade",
  unitPrice: "Preço unitário",
  total: "Valor do pedido",
  fees: "Taxas do marketplace",
  shipping: "Frete pago pelo vendedor",
  tracking: "Código de rastreio",
  deadline: "Prazo de envio",
};

export const REQUIRED: FieldKey[] = ["orderId", "date"];

export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[º°]/g, "o")
    .replace(/\s+/g, " ")
    .trim();

interface FieldRule {
  aliases: string[];
  /** cabeçalho que contém isto nunca serve para o campo */
  exclude?: RegExp;
}

// Aliases em ordem de preferência. Primeiro procura igualdade, depois "contém".
const COMMON: Record<FieldKey, FieldRule> = {
  orderId: { aliases: ["id do pedido", "order id", "n do pedido", "no do pedido", "numero do pedido", "pedido"], exclude: /status|data|hora|time|date|valor|taxa/ },
  status: { aliases: ["status do pedido", "order status", "status"], exclude: /devolu|reembolso|return|refund|cancel/ },
  date: { aliases: ["data de criacao do pedido", "created time", "order creation time", "order create time", "data do pedido", "hora do pedido", "data de criacao", "paid time", "hora do pagamento do pedido"] },
  buyer: { aliases: ["nome de usuario (comprador)", "buyer username", "nome do comprador", "buyer name", "nome do destinatario", "recipient", "destinatario", "comprador"], exclude: /taxa|fee|valor|frete|envio|nota|message|mensagem/ },
  product: { aliases: ["nome do produto", "product name", "titulo do anuncio", "item name", "produto"], exclude: /sku|id|referencia/ },
  variation: { aliases: ["nome da variacao", "variation name", "variation", "variacao"], exclude: /sku|id/ },
  qty: { aliases: ["quantidade", "quantity", "qtd"], exclude: /devol|return|cancel/ },
  unitPrice: { aliases: ["preco acordado", "sku unit original price", "preco unitario", "unit price", "deal price", "preco original"] },
  total: { aliases: ["valor total", "total do pedido", "order amount", "total global", "subtotal do produto", "sku subtotal after discount", "subtotal"], exclude: /taxa|fee|frete|envio|shipping|desconto|discount|imposto|tax/ },
  shipping: { aliases: ["frete do vendedor", "custo de envio do vendedor", "shipping fee paid by seller", "seller shipping fee", "taxa de envio reversa", "custo de envio", "custo do frete"], exclude: /comprador|buyer|desconto|discount|estimad/ },
  tracking: { aliases: ["numero de rastreamento", "codigo de rastreamento", "tracking id", "tracking number", "rastreio"] },
  deadline: { aliases: ["prazo de envio", "data limite de envio", "ship by", "enviar ate", "prazo para envio", "data prevista de envio"] },
};
const FEE_RULE: FieldRule = {
  aliases: ["taxa de comissao", "taxa de servico", "taxa de transacao", "commission fee", "platform commission", "transaction fee", "service fee", "comissao", "tarifa"],
  exclude: /envio|frete|shipping|reembolso|refund|imposto|tax rate/,
};

export interface Mapping {
  fields: Partial<Record<FieldKey, number>>;
  fees: number[];
}

export interface DetectedSheet {
  headerRow: number; // índice da linha do cabeçalho em rows
  headers: string[];
  mapping: Mapping;
  guessedChannel: MarketplaceChannel | null;
}

function findColumn(headers: string[], rule: FieldRule, taken: Set<number>): number | undefined {
  const h = headers.map(norm);
  for (const a of rule.aliases) {
    const i = h.findIndex((x, k) => !taken.has(k) && x === a && !(rule.exclude && rule.exclude.test(x)));
    if (i >= 0) return i;
  }
  for (const a of rule.aliases) {
    const i = h.findIndex((x, k) => !taken.has(k) && x.includes(a) && !(rule.exclude && rule.exclude.test(x)));
    if (i >= 0) return i;
  }
  return undefined;
}

export function detectMapping(headers: string[]): Mapping {
  const taken = new Set<number>();
  const fields: Partial<Record<FieldKey, number>> = {};
  for (const key of Object.keys(COMMON) as FieldKey[]) {
    const i = findColumn(headers, COMMON[key], taken);
    if (i !== undefined) {
      fields[key] = i;
      taken.add(i);
    }
  }
  const h = headers.map(norm);
  const fees = h
    .map((x, i) => (!taken.has(i) && FEE_RULE.aliases.some((a) => x.includes(a)) && !FEE_RULE.exclude!.test(x) ? i : -1))
    .filter((i) => i >= 0);
  return { fields, fees };
}

/** Acha a linha do cabeçalho (até a 10ª) e o mapeamento. */
export function detectSheet(rows: string[][]): DetectedSheet | null {
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const mapping = detectMapping(rows[r]);
    if (mapping.fields.orderId !== undefined && mapping.fields.date !== undefined) {
      const h = rows[r].map(norm);
      const guessedChannel: MarketplaceChannel | null = h.some((x) => x.includes("nome de usuario (comprador)") || x === "id do pedido")
        ? "shopee"
        : h.some((x) => x === "order id") && h.some((x) => x.includes("sku"))
          ? "tiktok"
          : null;
      return { headerRow: r, headers: rows[r], mapping, guessedChannel };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------------------------------

/** Status do relatório -> pagamento + produção (null = não muda a produção). */
export function parseMarketplaceStatus(v: string): { status: SaleStatus; fulfillment: FulfillmentStatus | null } {
  const s = norm(v);
  if (/reembols|devolu|refund|return/.test(s)) return { status: "reembolsada", fulfillment: "cancelado" };
  if (/cancel/.test(s)) return { status: "cancelada", fulfillment: "cancelado" };
  if (/nao pago|unpaid|aguardando pagamento|a pagar|awaiting payment|pending payment/.test(s)) return { status: "pendente", fulfillment: null };
  if (/entregue|concluid|completed|delivered|finalizad/.test(s)) return { status: "paga", fulfillment: "entregue" };
  if (/enviado|shipped|in transit|em transito|a caminho/.test(s)) return { status: "paga", fulfillment: "enviado" };
  return { status: "paga", fulfillment: null }; // a enviar, to ship, pronto para envio, pago...
}

/** "2026-11-30 14:22", "30/11/2026 14:22:05", "11/30/2026 2:22:00 PM", ISO -> ISO com fuso de Porto Velho (-04:00). */
export function parseDateTime(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) return new Date(s).toISOString();
  let y: number, mo: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (r) [y, mo, d] = [+r[1], +r[2], +r[3]];
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s))) {
    let a = +r[1], b = +r[2];
    y = +r[3] < 100 ? +r[3] + 2000 : +r[3];
    if (b > 12 && a <= 12) [a, b] = [b, a]; // mm/dd/aaaa (relatório em inglês)
    [d, mo] = [a, b];
  } else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const t = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i.exec(s.slice(8));
  let hh = t ? +t[1] : 12;
  const mm = t ? +t[2] : 0;
  const ss = t?.[3] ? +t[3] : 0;
  if (t?.[4]) hh = (hh % 12) + (/pm/i.test(t[4]) ? 12 : 0);
  const p = (n: number) => String(n).padStart(2, "0");
  const iso = `${y}-${p(mo)}-${p(d)}T${p(hh)}:${p(mm)}:${p(ss)}-04:00`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const toCentsAbs = (v: string | undefined): number | null => {
  if (v == null || !v.trim()) return null;
  const n = parseMoney(v);
  return n == null ? null : Math.abs(n); // parseMoney já devolve centavos
};

const ITEM_LEVEL = /subtotal|sku|produto|item|unit/;
const ORDER_LEVEL = /total do pedido|valor total|order amount|total global/;

/**
 * Valor de uma coluna num pedido de várias linhas: repetido em todas (valor do pedido) entra uma vez; diferente, soma.
 * O nome da coluna decide quando dá para saber (ex.: "Subtotal do produto" é sempre por item).
 */
export function orderLevelValue(values: (number | null)[], header: string): number {
  const vals = values.filter((v): v is number => v != null);
  if (!vals.length) return 0;
  const h = norm(header);
  if (ITEM_LEVEL.test(h) && !ORDER_LEVEL.test(h)) return vals.reduce((a, b) => a + b, 0);
  if (ORDER_LEVEL.test(h)) return vals[0];
  return vals.every((v) => v === vals[0]) ? vals[0] : vals.reduce((a, b) => a + b, 0);
}

// ---------------------------------------------------------------------------------------------
// Linhas -> pedidos
// ---------------------------------------------------------------------------------------------
export interface ParsedSale {
  externalId: string;
  soldAt: string | null;
  buyerName: string | null;
  items: { name: string; quantity: number; unit_price: number }[];
  grossCents: number;
  feeCents: number;
  shippingCents: number;
  status: SaleStatus;
  fulfillment: FulfillmentStatus | null;
  statusText: string;
  trackingCode: string | null;
  shipDeadline: string | null;
  lines: number[]; // linhas do arquivo (1 = primeira linha)
  error: string | null;
}

export function groupOrders(rows: string[][], sheet: { headerRow: number; headers: string[] }, mapping: Mapping): { sales: ParsedSale[]; ignored: number } {
  const f = mapping.fields;
  const cell = (row: string[], key: FieldKey) => (f[key] !== undefined ? (row[f[key]!] ?? "").trim() : "");
  const groups = new Map<string, { row: string[]; line: number }[]>();
  let ignored = 0;
  for (let r = sheet.headerRow + 1; r < rows.length; r++) {
    const id = cell(rows[r], "orderId");
    // linhas sem ID (ou de descrição, como a 2ª linha do relatório do TikTok) ficam de fora
    if (!id || !/\d/.test(id) || id.length > 60) {
      if (rows[r].some((c) => c.trim())) ignored++;
      continue;
    }
    const list = groups.get(id) ?? [];
    list.push({ row: rows[r], line: r + 1 });
    groups.set(id, list);
  }

  const sales: ParsedSale[] = [];
  for (const [externalId, list] of groups) {
    const first = (key: FieldKey) => list.map((x) => cell(x.row, key)).find(Boolean) ?? "";
    const colValues = (idx: number | undefined) => (idx === undefined ? [] : list.map((x) => toCentsAbs(x.row[idx])));
    const items = list.map((x) => {
      const name = [cell(x.row, "product"), cell(x.row, "variation")].filter(Boolean).join(" — ") || "Item";
      const qty = Math.max(1, Math.round(Number(cell(x.row, "qty").replace(",", ".")) || 1));
      const unit = toCentsAbs(cell(x.row, "unitPrice")) ?? 0;
      return { name: name.slice(0, 200), quantity: qty, unit_price: unit / 100 };
    });
    const itemsTotal = Math.round(items.reduce((s, i) => s + i.quantity * i.unit_price * 100, 0));
    const grossCents = f.total !== undefined ? orderLevelValue(colValues(f.total), sheet.headers[f.total]) : itemsTotal;
    const feeCents = mapping.fees.reduce((s, idx) => s + orderLevelValue(colValues(idx), sheet.headers[idx]), 0);
    const shippingCents = f.shipping !== undefined ? orderLevelValue(colValues(f.shipping), sheet.headers[f.shipping]) : 0;
    const statusText = first("status");
    const st = statusText ? parseMarketplaceStatus(statusText) : { status: "paga" as SaleStatus, fulfillment: null };
    const soldAt = parseDateTime(first("date"));
    const deadlineRaw = first("deadline");
    let error: string | null = null;
    if (!soldAt) error = "data do pedido ilegível";
    else if (grossCents <= 0 && st.status === "paga") error = "pedido sem valor";
    sales.push({
      externalId,
      soldAt,
      buyerName: first("buyer").slice(0, 120) || null,
      items,
      grossCents,
      feeCents,
      shippingCents,
      status: st.status,
      fulfillment: st.fulfillment,
      statusText,
      trackingCode: first("tracking").slice(0, 80) || null,
      shipDeadline: deadlineRaw ? parseDateTime(deadlineRaw) : null,
      lines: list.map((x) => x.line),
      error,
    });
  }
  return { sales, ignored };
}
