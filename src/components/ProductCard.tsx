import { Zap } from "lucide-react";
import { Link } from "react-router-dom";
import type { Product } from "../types";
import { formatBRL } from "../lib/format";
import ProductImage from "./ProductImage";

export function productBadges(product: Product): { label: string; cls: string }[] {
  const badges: { label: string; cls: string }[] = [];
  if (product.featured) badges.push({ label: "MAIS PEDIDO", cls: "bg-brand text-white" });
  if (product.tiers?.length) badges.push({ label: "ATACADO", cls: "bg-ink text-white" });
  if (product.customization.text || product.customization.photoReference)
    badges.push({ label: "PERSONALIZÁVEL", cls: "bg-surface text-brand ring-1 ring-brand/30" });
  return badges.slice(0, 2);
}

export default function ProductCard({ product }: { product: Product }) {
  const lowest = product.tiers?.length ? [...product.tiers].sort((a, b) => b.min - a.min)[0] : null;
  const badges = productBadges(product);

  return (
    <Link
      to={`/produto/${product.slug}`}
      className="group flex flex-col overflow-hidden rounded-xl bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-ink/5 transition hover:shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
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
