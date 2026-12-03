import { Minus, Plus, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import ProductImage from "../components/ProductImage";
import { formatBRL, unitPriceFor, photosLabel } from "../lib/format";
import { useProducts } from "../lib/useProducts";
import { useCart } from "../store/cart";

export default function Cart() {
  const { items, setQuantity, remove } = useCart();
  const { products } = useProducts();

  const lines = items
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      return product ? { item, product, unit: unitPriceFor(product, item.quantity) } : null;
    })
    .filter((l): l is NonNullable<typeof l> => l !== null);

  const subtotal = lines.reduce((s, l) => s + l.unit * l.item.quantity, 0);

  if (items.length === 0)
    return (
      <section className="mx-auto max-w-3xl px-4 pt-16 text-center">
        <h1 className="text-3xl font-black">Seu carrinho está vazio</h1>
        <p className="mt-2 text-ink/60">Escolha um produto e personalize do seu jeito.</p>
        <Link to="/produtos" className="btn-primary mt-6">Ver produtos</Link>
      </section>
    );

  return (
    <section className="mx-auto grid max-w-7xl gap-8 px-4 pt-10 lg:grid-cols-[1fr_340px]">
      <div>
        <h1 className="mb-6 text-3xl font-black">Carrinho</h1>
        <div className="space-y-3">
          {lines.map(({ item, product, unit }) => (
            <div key={item.key} className="card flex gap-4 p-4">
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg">
                <ProductImage product={product} />
              </div>
              <div className="flex flex-1 flex-col">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/produto/${product.slug}`} className="font-extrabold hover:text-brand">{product.name}</Link>
                  <button onClick={() => remove(item.key)} className="text-ink/40 hover:text-brand" aria-label="Remover">
                    <Trash2 size={18} />
                  </button>
                </div>
                <p className="text-sm text-ink/60">
                  {[
                    item.customization.text && `“${item.customization.text}”`,
                    item.customization.color,
                    item.customization.notes,
                    item.customization.images?.length && `📷 ${photosLabel(item.customization.images.length)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <div className="mt-auto flex items-center justify-between pt-2">
                  <div className="flex items-center rounded-full border border-ink/15">
                    <button className="p-2" onClick={() => setQuantity(item.key, item.quantity - 1)} aria-label="Diminuir"><Minus size={14} /></button>
                    <span className="w-10 text-center font-extrabold">{item.quantity}</span>
                    <button className="p-2" onClick={() => setQuantity(item.key, item.quantity + 1)} aria-label="Aumentar"><Plus size={14} /></button>
                  </div>
                  <div className="text-right">
                    <p className="font-black">{formatBRL(unit * item.quantity)}</p>
                    <p className="text-xs text-ink/50">{formatBRL(unit)} / un.</p>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <aside className="card h-fit p-6 lg:sticky lg:top-24">
        <p className="text-lg font-black">Resumo</p>
        <div className="mt-4 flex justify-between text-ink/70">
          <span>Subtotal</span>
          <span className="font-bold text-ink">{formatBRL(subtotal)}</span>
        </div>
        <p className="mt-1 text-xs text-ink/50">Entrega calculada no próximo passo.</p>
        <Link to="/finalizar" className="btn-primary mt-6 w-full">Finalizar pedido</Link>
        <Link to="/produtos" className="mt-3 block text-center text-sm font-extrabold text-brand hover:underline">Continuar comprando</Link>
      </aside>
    </section>
  );
}
