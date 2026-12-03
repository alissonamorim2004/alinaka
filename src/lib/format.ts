import type { Product } from "../types";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export const formatBRL = (value: number) => brl.format(value);

/** Preço unitário considerando as faixas por quantidade. */
export function unitPriceFor(product: Product, quantity: number): number {
  if (!product.tiers?.length) return product.price;
  const tier = [...product.tiers]
    .sort((a, b) => b.min - a.min)
    .find((t) => quantity >= t.min);
  return tier ? tier.price : product.price;
}

export function installmentsLabel(product: Product): string | null {
  if (product.maxInstallments <= 1) return null;
  return `ou ${product.maxInstallments}x de ${formatBRL(product.price / product.maxInstallments)} sem juros`;
}

export const onlyDigits = (s: string) => s.replace(/\D/g, "");

export function formatPhone(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** "1 foto de referência" / "3 fotos de referência" */
export const photosLabel = (n: number) => `${n} ${n === 1 ? "foto" : "fotos"} de referência`;
