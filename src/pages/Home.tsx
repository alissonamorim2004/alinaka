import { ArrowRight, Building2, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import HeroCarousel from "../components/HeroCarousel";
import ProductCard from "../components/ProductCard";
import { categories } from "../data/catalog";
import { formatBRL } from "../lib/format";
import { useProducts } from "../lib/useProducts";
import type { Product } from "../types";

// Todos os círculos no mesmo fundo creme. O caminhão usa um recorte sem fundo, inteiro dentro do círculo.
const categoryImage: Record<string, string> = {
  caminhoes: "/img/caminhao-6x2-recorte.png",
  religiosos: "/img/cruz-ele-vive.svg",
  chaveiros: "/img/chaveiro-nome.svg",
  pascoa: "/img/porta-bombom-coelho.svg",
  pets: "/img/pet.svg",
  decoracao: "/img/placa-porta.svg",
};

// Classes escritas por extenso para o Tailwind encontrar no build
const SHELF_COLS: Record<number, string> = {
  1: "lg:grid-cols-1",
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "lg:grid-cols-5",
};

function Shelf({ title, to, products }: { title: string; to: string; products: Product[] }) {
  if (products.length === 0) return null;
  return (
    <section className="mx-auto mt-8 max-w-7xl px-4">
      <div className="rounded-xl bg-surface ring-1 ring-ink/5 p-4 md:p-5">
        <div className="mb-4 flex items-baseline gap-4">
          <h2 className="text-xl font-black md:text-2xl">{title}</h2>
          <Link to={to} className="flex items-center text-sm font-extrabold text-brand hover:underline">
            Ver todos <ChevronRight size={16} />
          </Link>
        </div>
        {/* Desktop: uma coluna por item, até 5 (3 itens = 3 colunas), sem espaço vazio à direita */}
        <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${SHELF_COLS[Math.min(products.length, 5)]}`}>
          {products.slice(0, 5).map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  const { products } = useProducts();
  const featured = products.filter((p) => p.featured);
  const religious = products.filter((p) => p.category === "religiosos");
  const wholesale = products.filter((p) => p.tiers?.length);
  const keychain = products.find((p) => p.slug === "chaveiro-com-nome");
  const pet = products.find((p) => p.category === "pets");

  return (
    <>
      {/* Banners */}
      <section className="mx-auto mt-4 grid max-w-7xl gap-3 px-4 lg:grid-cols-[1fr_300px]">
        <HeroCarousel />
        <div className="hidden grid-rows-2 gap-3 lg:grid">
          {keychain && (
            <Link to={`/produto/${keychain.slug}`} className="relative flex overflow-hidden rounded-xl bg-surface ring-1 ring-ink/5 p-5 transition hover:shadow-[0_6px_18px_rgba(0,0,0,0.08)]">
              <div className="relative z-10 w-3/5">
                <p className="text-xs font-black uppercase tracking-wide text-brand">Atacado</p>
                <p className="mt-1 text-lg font-black leading-tight">Chaveiro com nome</p>
                <p className="mt-2 text-sm text-ink/60">a partir de</p>
                <p className="text-2xl font-black">{formatBRL(Math.min(...(keychain.tiers ?? []).map((t) => t.price)))}</p>
              </div>
              <img src={keychain.image} alt="" className="absolute -right-6 bottom-0 h-full w-3/5 object-contain" />
            </Link>
          )}
          {pet && (
            <Link to={`/produto/${pet.slug}`} className="relative flex overflow-hidden rounded-xl bg-surface ring-1 ring-ink/5 p-5 transition hover:shadow-[0_6px_18px_rgba(0,0,0,0.08)]">
              <div className="relative z-10 w-3/5">
                <p className="text-xs font-black uppercase tracking-wide text-brand">Feito por foto</p>
                <p className="mt-1 text-lg font-black leading-tight">Miniatura do seu pet</p>
                <p className="mt-2 text-sm text-ink/60">por</p>
                <p className="text-2xl font-black">{formatBRL(pet.price)}</p>
              </div>
              <img src={pet.image} alt="" className="absolute -right-6 bottom-0 h-full w-3/5 object-contain" />
            </Link>
          )}
        </div>
      </section>

      {/* Categorias */}
      <section className="mx-auto mt-6 max-w-7xl px-4">
        <div className="rounded-xl bg-surface ring-1 ring-ink/5 p-4 md:p-5">
          <h2 className="mb-4 text-xl font-black md:text-2xl">Categorias</h2>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 md:grid md:grid-cols-6 md:gap-4">
            {categories.map((c) => (
              <Link key={c.slug} to={`/produtos?c=${c.slug}`} className="group flex w-24 shrink-0 flex-col items-center gap-2 md:mx-auto md:w-full md:max-w-[132px]">
                <span className="block aspect-square w-full overflow-hidden rounded-full bg-cream ring-1 ring-ink/5 transition group-hover:ring-2 group-hover:ring-brand">
                  <img
                    src={categoryImage[c.slug]}
                    alt=""
                    className={`h-full w-full transition duration-300 group-hover:scale-110 ${c.slug === "caminhoes" ? "object-contain p-3 drop-shadow-[0_2px_2px_rgba(0,0,0,0.3)]" : "object-cover"}`}
                  />
                </span>
                <span className="text-center text-sm font-extrabold group-hover:text-brand">{c.name}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <Shelf title="Destaques" to="/produtos" products={featured} />

      {/* B2B */}
      <section className="mx-auto mt-8 max-w-7xl px-4">
        <Link
          to="/empresas"
          className="flex flex-col items-start gap-4 overflow-hidden rounded-xl bg-ink p-6 text-white md:flex-row md:items-center md:p-8"
        >
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand"><Building2 size={28} /></span>
          <div className="flex-1">
            <p className="text-xl font-black md:text-2xl">Brindes para empresas, escolas e igrejas</p>
            <p className="mt-1 text-white/70">A partir de 50 unidades. Quanto maior o pedido, menor o preço por peça.</p>
          </div>
          <span className="btn bg-surface text-ink hover:bg-cream">Pedir orçamento <ArrowRight size={18} /></span>
        </Link>
      </section>

      <Shelf title="Preço de atacado" to="/produtos" products={wholesale} />
      <Shelf title="Religiosos" to="/produtos?c=religiosos" products={religious} />
    </>
  );
}
