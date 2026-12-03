import { upsertChannelSale } from "../finance/api";
import type { NormalizedSale } from "./types";

export type { NormalizedSale, SalesConnector } from "./types";

/** Confere a venda antes de gravar (centavos inteiros e não negativos, id e data presentes). */
export function validateSale(s: NormalizedSale): string | null {
  if (!s.externalId?.trim()) return "venda sem id do canal";
  if (Number.isNaN(Date.parse(s.soldAt))) return "data da venda inválida";
  for (const [k, v] of [["grossCents", s.grossCents], ["feeCents", s.feeCents], ["shippingCents", s.shippingCents]] as const) {
    if (!Number.isInteger(v) || v < 0) return `${k} precisa ser inteiro (centavos) e não negativo`;
  }
  return null;
}

/**
 * Grava uma venda normalizada em channel_sales (upsert por canal + id externo).
 * Venda "paga" vira receita bruta + taxa + frete no financeiro; cancelada/reembolsada remove esses lançamentos.
 */
export async function recordSale(sale: NormalizedSale): Promise<void> {
  const problem = validateSale(sale);
  if (problem) throw new Error(`Venda ${sale.channel} ${sale.externalId}: ${problem}`);
  await upsertChannelSale({
    channel: sale.channel,
    externalId: sale.externalId.trim(),
    soldAt: sale.soldAt,
    buyerName: sale.buyerName ?? null,
    items: sale.items,
    grossCents: sale.grossCents,
    feeCents: sale.feeCents,
    shippingCents: sale.shippingCents,
    status: sale.status,
    raw: sale.raw ?? null,
  });
}
