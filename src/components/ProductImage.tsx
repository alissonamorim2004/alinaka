import type { Product } from "../types";
import { categoryIcons } from "./categoryIcons";

/** Foto do produto ou um placeholder da marca enquanto não há foto real. */
export default function ProductImage({ product, className = "" }: { product: Product; className?: string }) {
  if (product.image) {
    return <img src={product.image} alt={product.name} className={`h-full w-full object-cover ${className}`} loading="lazy" />;
  }
  const Icon = categoryIcons[product.category];
  return (
    <div className={`flex h-full w-full items-center justify-center bg-cream ${className}`}>
      <Icon className="text-ink/25" size={56} strokeWidth={1.5} />
    </div>
  );
}
