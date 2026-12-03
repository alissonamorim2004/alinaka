import { Box, Eye, EyeOff, Pencil, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { categoryIcons } from "../../components/categoryIcons";
import { categories } from "../../data/catalog";
import { fetchAllProducts, saveProduct } from "../../lib/api";
import { formatBRL } from "../../lib/format";
import { invalidateProducts } from "../../lib/useProducts";
import type { Product } from "../../types";
import { FileImage } from "./FileImage";

export default function ProductsAdmin() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    fetchAllProducts()
      .then(setProducts)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function toggleActive(p: Product) {
    const next = { ...p, active: !p.active };
    setProducts((list) => list.map((x) => (x.id === p.id ? next : x)));
    try {
      await saveProduct(next);
      invalidateProducts();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar");
      load();
    }
  }

  const term = q.trim().toLowerCase();
  const list = term ? products.filter((p) => p.name.toLowerCase().includes(term)) : products;

  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-black">Produtos</h1>
        <label className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/40" />
          <input className="input w-56 py-2 pl-9" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Link to="/painel/produtos/novo" className="btn-primary py-2"><Plus size={18} /> Novo produto</Link>
      </div>

      {error && <p className="mt-4 rounded-xl bg-brand-soft p-3 font-bold text-brand">{error}</p>}
      {loading ? (
        <p className="mt-6 text-ink/50">Carregando…</p>
      ) : list.length === 0 ? (
        <p className="mt-6 text-ink/50">Nenhum produto.</p>
      ) : (
        <div className="card mt-4 divide-y divide-ink/10">
          {list.map((p) => {
            const Icon = categoryIcons[p.category];
            return (
              <div key={p.id} className={`flex items-center gap-4 p-3 ${p.active ? "" : "opacity-60"}`}>
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-cream">
                  <FileImage src={p.image} alt={p.name} fallback={<div className="flex h-full items-center justify-center"><Icon className="text-ink/25" size={28} /></div>} />
                </div>
                <div className="min-w-0 flex-1">
                  <Link to={`/painel/produtos/${p.id}`} className="font-extrabold hover:text-brand">{p.name}</Link>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink/55">
                    <span>{categories.find((c) => c.slug === p.category)?.name}</span>
                    {!p.active && <Tag cls="bg-ink/10 text-ink/70">Oculto</Tag>}
                    {p.featured && <Tag cls="bg-brand text-white">Mais pedido</Tag>}
                    {p.tiers?.length ? <Tag cls="bg-ink text-white">Atacado</Tag> : null}
                    {p.model && <Tag cls="bg-sky-100 text-sky-800"><Box size={11} /> 3D</Tag>}
                    {(p.gallery?.length ?? 0) > 0 && <span>{(p.gallery?.length ?? 0) + 1} fotos</span>}
                  </p>
                </div>
                <p className="hidden w-28 text-right text-lg font-black sm:block">{formatBRL(p.price)}</p>
                <button
                  type="button"
                  onClick={() => toggleActive(p)}
                  className="btn-outline px-3 py-2"
                  title={p.active ? "Ocultar da loja" : "Mostrar na loja"}
                  aria-label={p.active ? "Ocultar da loja" : "Mostrar na loja"}
                >
                  {p.active ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
                <Link to={`/painel/produtos/${p.id}`} className="btn-outline px-3 py-2" aria-label="Editar"><Pencil size={16} /></Link>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Tag({ cls, children }: { cls: string; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-black ${cls}`}>{children}</span>;
}
