import {
  Building2,
  Cross,
  CreditCard,
  Egg,
  Home,
  Instagram,
  KeyRound,
  LayoutGrid,
  MapPin,
  MessageCircle,
  PackageSearch,
  PawPrint,
  Search,
  ShoppingCart,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, NavLink, Outlet, useNavigate, useSearchParams } from "react-router-dom";
import { useCartCount } from "../store/cart";
import { isLocalMode } from "../lib/supabase";
import { waLink } from "../lib/whatsapp";


const categoryNav: { to: string; label: string; icon: LucideIcon }[] = [
  { to: "/produtos", label: "Todas as categorias", icon: LayoutGrid },
  { to: "/produtos?c=caminhoes", label: "Caminhões", icon: Truck },
  { to: "/produtos?c=religiosos", label: "Religiosos", icon: Cross },
  { to: "/produtos?c=chaveiros", label: "Chaveiros", icon: KeyRound },
  { to: "/produtos?c=pascoa", label: "Páscoa", icon: Egg },
  { to: "/produtos?c=pets", label: "Pets", icon: PawPrint },
  { to: "/produtos?c=decoracao", label: "Decoração", icon: Home },
  { to: "/empresas", label: "Para empresas", icon: Building2 },
];

function SearchBar({ className = "" }: { className?: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");

  useEffect(() => {
    setQ(params.get("q") ?? "");
  }, [params]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const term = q.trim();
    navigate(term ? `/produtos?q=${encodeURIComponent(term)}` : "/produtos");
  }

  return (
    <form onSubmit={submit} className={`flex h-11 overflow-hidden rounded-lg bg-surface shadow-sm ${className}`} role="search">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar caminhão, chaveiro, cruz, lembrancinha…"
        className="min-w-0 flex-1 px-4 text-[15px] outline-none placeholder:text-ink/40"
        aria-label="Buscar produtos"
      />
      <button className="flex w-14 items-center justify-center border-l border-ink/10 text-ink/60 transition hover:bg-page hover:text-brand" aria-label="Buscar">
        <Search size={20} />
      </button>
    </form>
  );
}

export default function Layout() {
  const count = useCartCount();

  return (
    <div className="flex min-h-screen flex-col">
      {/* Aviso só para quem desenvolve: em produção nunca aparece, mesmo sem Supabase. */}
      {import.meta.env.DEV && isLocalMode && (
        <div className="bg-amber-300 px-4 py-1 text-center text-xs font-bold text-ink">
          Modo local — Supabase não configurado. Pedidos ficam salvos só neste navegador.
        </div>
      )}

      {/* Faixa de vantagens */}
      <div className="hidden bg-[#1f1f1f] text-white/80 md:block">
        <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-1.5 text-xs font-semibold">
          <span className="flex items-center gap-1.5"><Truck size={14} /> Enviamos para todo o Brasil</span>
          <span className="flex items-center gap-1.5"><CreditCard size={14} /> Pix ou cartão em até 2x</span>
          <span className="flex items-center gap-1.5"><MapPin size={14} /> Feito em Vilhena/RO</span>
          <a href="https://instagram.com/alinaka3d" target="_blank" rel="noreferrer" className="ml-auto flex items-center gap-1.5 hover:text-white">
            <Instagram size={14} /> @alinaka3d
          </a>
        </div>
      </div>

      <header className="sticky top-0 z-30 shadow-md">
        <div className="bg-brand">
          <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 md:gap-8">
            <Link to="/" className="shrink-0" aria-label="Alinaka — início">
              <img src="/logo-branco.svg" alt="Alinaka" className="h-10 w-auto md:h-12" />
            </Link>

            <SearchBar className="hidden flex-1 md:flex" />

            <div className="ml-auto flex items-center gap-1 md:ml-0 md:gap-2">
              <Link to="/empresas" className="hidden items-center gap-2 rounded-lg px-3 py-2 text-white transition hover:bg-white/10 lg:flex">
                <Building2 size={22} />
                <span className="text-left text-xs leading-tight">
                  <span className="block text-white/75">Brindes para</span>
                  <span className="block font-extrabold">Empresas</span>
                </span>
              </Link>
              <a href={waLink("Olá! Vim pelo site da Alinaka.")} target="_blank" rel="noreferrer" className="hidden items-center gap-2 rounded-lg px-3 py-2 text-white transition hover:bg-white/10 lg:flex">
                <MessageCircle size={22} />
                <span className="text-left text-xs leading-tight">
                  <span className="block text-white/75">Atendimento</span>
                  <span className="block font-extrabold">WhatsApp</span>
                </span>
              </a>
              <Link to="/acompanhar" className="flex items-center gap-2 rounded-lg px-2 py-2 text-white transition hover:bg-white/10 md:px-3" aria-label="Acompanhar pedido">
                <PackageSearch size={24} />
                <span className="hidden text-left text-xs leading-tight md:block">
                  <span className="block text-white/75">Acompanhar</span>
                  <span className="block font-extrabold">pedido</span>
                </span>
              </Link>
              <Link to="/carrinho" className="relative flex items-center gap-2 rounded-lg px-3 py-2 text-white transition hover:bg-white/10" aria-label="Carrinho">
                <span className="relative">
                  <ShoppingCart size={26} />
                  {count > 0 && (
                    <span className="absolute -right-2.5 -top-2 min-w-5 rounded-full bg-surface px-1.5 text-center text-xs font-black leading-5 text-brand">
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </span>
                <span className="hidden text-sm font-extrabold md:block">Carrinho</span>
              </Link>
            </div>
          </div>
          <div className="px-4 pb-3 md:hidden">
            <SearchBar />
          </div>
        </div>

        <nav className="border-b border-ink/5 bg-surface">
          <div className="no-scrollbar mx-auto flex max-w-7xl gap-1 overflow-x-auto px-2">
            {categoryNav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className="flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 py-2.5 text-sm font-bold text-ink/70 transition hover:border-brand hover:text-brand"
              >
                <n.icon size={16} /> {n.label}
              </NavLink>
            ))}
          </div>
        </nav>
      </header>

      <main className="flex-1 pb-16">
        <Outlet />
      </main>

      <footer className="bg-surface">
        <div className="border-y border-ink/5">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-6 md:grid-cols-4">
            {[
              { icon: Truck, t: "Envio para todo o Brasil", s: "Ou retire em Vilhena" },
              { icon: CreditCard, t: "Pix ou cartão", s: "Em até 2x sem juros" },
              { icon: KeyRound, t: "100% personalizado", s: "Com o seu nome ou marca" },
              { icon: MessageCircle, t: "Atendimento humano", s: "Direto no WhatsApp" },
            ].map((b) => (
              <div key={b.t} className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand"><b.icon size={20} /></span>
                <span>
                  <span className="block text-sm font-extrabold">{b.t}</span>
                  <span className="block text-xs text-ink/55">{b.s}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-10 md:grid-cols-4">
          <div>
            <img src="/logo.svg" alt="Alinaka" className="h-10 w-auto" />
            <p className="mt-3 text-sm text-ink/60">Afeto que ganha forma. Presentes e peças personalizadas em impressão 3D.</p>
          </div>
          <div className="space-y-2 text-sm">
            <p className="font-extrabold">Categorias</p>
            {categoryNav.slice(1, 7).map((c) => (
              <Link key={c.to} to={c.to} className="block text-ink/60 hover:text-brand">{c.label}</Link>
            ))}
          </div>
          <div className="space-y-2 text-sm">
            <p className="font-extrabold">Institucional</p>
            <Link to="/empresas" className="block text-ink/60 hover:text-brand">Brindes para empresas</Link>
            <Link to="/empresas" className="block text-ink/60 hover:text-brand">Escolas e igrejas</Link>
            <Link to="/carrinho" className="block text-ink/60 hover:text-brand">Meu carrinho</Link>
            <Link to="/acompanhar" className="block text-ink/60 hover:text-brand">Acompanhar pedido</Link>
          </div>
          <div className="space-y-2 text-sm">
            <p className="font-extrabold">Atendimento</p>
            <a href={waLink()} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-ink/60 hover:text-brand"><MessageCircle size={16} /> (69) 99269-5898</a>
            <a href="https://instagram.com/alinaka3d" target="_blank" rel="noreferrer" className="flex items-center gap-2 text-ink/60 hover:text-brand"><Instagram size={16} /> @alinaka3d</a>
            <p className="flex items-center gap-2 text-ink/60"><MapPin size={16} /> Vilhena/RO</p>
            <div className="flex flex-wrap gap-1.5 pt-2">
              {/* TODO: voltar com "Visa", "Mastercard", "Elo" quando o pagamento com cartão (Mercado Pago) estiver integrado. */}
              {["Pix"].map((p) => (
                <span key={p} className="rounded border border-ink/15 px-2 py-0.5 text-[11px] font-extrabold text-ink/60">{p}</span>
              ))}
            </div>
          </div>
        </div>
        <p className="border-t border-ink/5 py-4 text-center text-xs text-ink/40">
          © {new Date().getFullYear()} Alinaka · Imagens ilustrativas — cada peça é produzida sob encomenda.
        </p>
      </footer>

      <a
        href={waLink("Olá! Vim pelo site da Alinaka.")}
        target="_blank"
        rel="noreferrer"
        className="fixed bottom-5 right-5 z-40 inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg transition hover:scale-105"
        aria-label="Falar no WhatsApp"
      >
        <MessageCircle size={26} />
      </a>
    </div>
  );
}
