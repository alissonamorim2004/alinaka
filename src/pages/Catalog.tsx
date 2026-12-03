import { ChevronRight, SlidersHorizontal } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ProductCard from "../components/ProductCard";
import { categoryIcons } from "../components/categoryIcons";
import { categories } from "../data/catalog";
import { useProducts } from "../lib/useProducts";
import type { Product } from "../types";

type Sort = "relevancia" | "menor" | "maior";

const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function matches(p: Product, q: string) {
  const hay = normalize(`${p.name} ${p.shortDescription} ${p.description} ${p.category}`);
  return normalize(q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

export default function Catalog() {
  const [params, setParams] = useSearchParams();
  const active = params.get("c");
  const q = params.get("q") ?? "";
  const sort = (params.get("ordem") as Sort) || "relevancia";
  const wholesaleOnly = params.get("atacado") === "1";
  const { products, loading, error } = useProducts();
  const category = categories.find((c) => c.slug === active);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v === null ? next.delete(k) : next.set(k, v)));
    setParams(next);
  };

  const list = useMemo(() => {
    let l = products;
    if (active) l = l.filter((p) => p.category === active);
    if (q) l = l.filter((p) => matches(p, q));
    if (wholesaleOnly) l = l.filter((p) => p.tiers?.length);
    if (sort === "menor") l = [...l].sort((a, b) => a.price - b.price);
    if (sort === "maior") l = [...l].sort((a, b) => b.price - a.price);
    return l;
  }, [products, active, q, sort, wholesaleOnly]);

  const title = q ? `Resultados para “${q}”` : category?.name ?? "Todos os produtos";

  return (
    <section className="mx-auto max-w-7xl px-4 pt-4">
      <nav className="flex items-center gap-1 text-xs font-semibold text-ink/50">
        <Link to="/" className="hover:text-brand">Início</Link>
        <ChevronRight size={12} />
        <Link to="/produtos" className="hover:text-brand">Produtos</Link>
        {category && (<><ChevronRight size={12} /><span className="text-ink/70">{category.name}</span></>)}
      </nav>

      <div className="mt-3 grid gap-4 lg:grid-cols-[240px_1fr]">
        {/* Filtros */}
        <aside className="hidden h-fit space-y-6 lg:block">
          <div>
            <h1 className="text-2xl font-black leading-tight">{title}</h1>
            <p className="mt-1 text-sm text-ink/55">{list.length} {list.length === 1 ? "produto" : "produtos"}</p>
          </div>
          <div>
            <p className="mb-2 text-sm font-black">Categorias</p>
            <div className="space-y-0.5">
              <button onClick={() => update({ c: null })} className={`block w-full rounded-md px-2 py-1.5 text-left text-sm ${!active ? "bg-surface font-extrabold text-brand" : "text-ink/70 hover:bg-surface"}`}>
                Todas
              </button>
              {categories.map((c) => {
                const Icon = categoryIcons[c.slug];
                const n = products.filter((p) => p.category === c.slug).length;
                return (
                  <button
                    key={c.slug}
                    onClick={() => update({ c: c.slug })}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${active === c.slug ? "bg-surface font-extrabold text-brand" : "text-ink/70 hover:bg-surface"}`}
                  >
                    <Icon size={15} /> <span className="flex-1">{c.name}</span> <span className="text-xs text-ink/40">({n})</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-black">Compra em quantidade</p>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink/70">
              <input type="checkbox" className="accent-brand" checked={wholesaleOnly} onChange={(e) => update({ atacado: e.target.checked ? "1" : null })} />
              Com preço de atacado
            </label>
          </div>
        </aside>

        <div>
          <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-surface ring-1 ring-ink/5 px-4 py-3">
            <div className="lg:hidden">
              <h1 className="text-lg font-black leading-tight">{title}</h1>
              <p className="text-xs text-ink/55">{list.length} produtos</p>
            </div>
            <div className="no-scrollbar flex gap-2 overflow-x-auto lg:hidden">
              <button onClick={() => update({ c: null })} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-extrabold ${!active ? "border-brand bg-brand-soft text-brand" : "border-ink/15"}`}>Todas</button>
              {categories.map((c) => (
                <button key={c.slug} onClick={() => update({ c: c.slug })} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-extrabold ${active === c.slug ? "border-brand bg-brand-soft text-brand" : "border-ink/15"}`}>
                  {c.name}
                </button>
              ))}
            </div>
            <label className="ml-auto flex items-center gap-2 text-sm font-bold text-ink/60">
              <SlidersHorizontal size={16} /> Ordenar:
              <select value={sort} onChange={(e) => update({ ordem: e.target.value === "relevancia" ? null : e.target.value })} className="rounded-md border border-ink/15 bg-surface px-2 py-1 font-extrabold text-ink outline-none">
                <option value="relevancia">Mais relevantes</option>
                <option value="menor">Menor preço</option>
                <option value="maior">Maior preço</option>
              </select>
            </label>
          </div>

          {error && <p className="rounded-xl bg-brand-soft p-4 font-semibold text-brand">{error}</p>}
          {loading ? (
            <p className="p-8 text-ink/50">Carregando…</p>
          ) : list.length === 0 ? (
            <div className="rounded-xl bg-surface ring-1 ring-ink/5 p-10 text-center">
              <p className="text-lg font-black">Não encontramos nada com esse filtro.</p>
              <p className="mt-1 text-ink/60">Tudo aqui é feito sob encomenda — se você não achou, chama a gente no WhatsApp que a gente cria.</p>
              <Link to="/produtos" className="btn-soft mt-4">Ver todos os produtos</Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {list.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
