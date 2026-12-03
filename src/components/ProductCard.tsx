import { Zap } from "lucide-react";
import { Link } from "react-router-dom";
import type { Product } from "../types";
import { formatBRL } from "../lib/format";
import ProductImage from "./ProductImage";

/** No máximo 1 selo por card: DESTAQUE > ATACADO. (Todo produto é personalizável, então isso não vira selo.) */
export function productBadges(product: Product): { label: string; cls: string }[] {
  if (product.featured) return [{ label: "DESTAQUE", cls: "bg-brand text-white" }];
  if (product.tiers?.length) return [{ label: "ATACADO", cls: "bg-ink text-white" }];
  return [];
}

export default function ProductCard({ product }: { product: Product }) {
  const lowest = product.tiers?.length ? [...product.tiers].sort((a, b) => b.min - a.min)[0] : null;
  const badges = productBadges(product);

  return (
    <Link
      to={`/produto/${product.slug}`}
      className="group flex flex-col overflow-hidden rounded-xl bg-surface ring-1 ring-ink/5 transition hover:shadow-[0_6px_18px_rgba(0,0,0,0.08)] hover:ring-ink/10"
    >
      <div className="relative aspect-square overflow-hidden bg-cream">
        <ProductImage product={product} className="transition duration-300 group-hover:scale-[1.04]" />
        <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
          {badges.map((b) => (
            <span key={b.label} className={`rounded px-1.5 py-0.5 text-[10px] font-black tracking-wide ${b.cls}`}>{b.label}</span>
          ))}
        </div>
      </div>
      <div className="flex flex-1 flex-col border-t border-ink/5 p-3">
        <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-tight text-ink/85">{product.name}</h3>
        <p className="mt-2 text-[22px] font-black leading-none">{formatBRL(product.price)}</p>
        {product.maxInstallments > 1 && (
          <p className="mt-1 text-xs font-bold text-deal">
            em {product.maxInstallments}x {formatBRL(product.price / product.maxInstallments)} sem juros
          </p>
        )}
        {lowest && (
          <p className="mt-1 text-xs text-ink/60">
            <span className="font-extrabold text-ink">{formatBRL(lowest.price)}</span> a partir de {lowest.min} un.
          </p>
        )}
        <p className="mt-auto flex items-center gap-1 pt-2 text-xs font-extrabold text-deal">
          <Zap size={13} className="fill-deal" /> Pronto em {product.productionDays} {product.productionDays === 1 ? "dia útil" : "dias úteis"}
        </p>
      </div>
    </Link>
  );
}
