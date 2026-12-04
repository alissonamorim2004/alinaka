import { LogOut, MessageCircle, Moon, Package, ReceiptText, RefreshCw, Sun, Wallet, X } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { NavLink } from "react-router-dom";
import { DELIVERY_OPTIONS } from "../data/catalog";
import { useAdminTheme, useApplyAdminTheme } from "../lib/adminTheme";
import { fetchOrders, referencePhotoUrls, updateOrderStatus } from "../lib/api";
import { formatBRL } from "../lib/format";
import { supabase } from "../lib/supabase";
import type { Order, OrderStatus } from "../types";
import ProductEditor from "./admin/ProductEditor";
import ProductsAdmin from "./admin/ProductsAdmin";

// Financeiro (com Recharts) só é baixado por quem abre a aba
const FinanceAdmin = lazy(() => import("./admin/finance/FinanceAdmin"));

const STATUS: Record<OrderStatus, { label: string; cls: string }> = {
  aguardando_pagamento: { label: "Aguardando pagamento", cls: "bg-amber-100 text-amber-800" },
  pago: { label: "Pago", cls: "bg-emerald-100 text-emerald-800" },
  em_producao: { label: "Em produção", cls: "bg-sky-100 text-sky-800" },
  pronto: { label: "Pronto", cls: "bg-violet-100 text-violet-800" },
  enviado: { label: "Enviado", cls: "bg-indigo-100 text-indigo-800" },
  entregue: { label: "Entregue", cls: "bg-ink/10 text-ink" },
  cancelado: { label: "Cancelado", cls: "bg-brand-soft text-brand" },
};

export type AdminSection = "pedidos" | "produtos" | "produto" | "financeiro";

export default function Admin({ section = "pedidos" }: { section?: AdminSection }) {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(!!supabase);
  const dark = useApplyAdminTheme();
  const toggleTheme = useAdminTheme((s) => s.toggle);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setChecking(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (checking) return <p className="mx-auto max-w-7xl px-4 pt-10 text-ink/50">Carregando…</p>;
  if (supabase && !session) return <Login />;

  const tab = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 rounded-lg px-4 py-2 font-extrabold transition ${isActive ? "bg-ink text-on-ink" : "text-ink/60 hover:bg-surface"}`;
  return (
    <div className="mx-auto max-w-7xl px-4 pt-6">
      <nav className="flex flex-wrap items-center gap-2 border-b border-ink/10 pb-3">
        <NavLink to="/painel" end className={tab}><ReceiptText size={18} /> Pedidos</NavLink>
        <NavLink to="/painel/produtos" className={tab}><Package size={18} /> Produtos</NavLink>
        <NavLink to="/painel/financeiro" className={tab}><Wallet size={18} /> Financeiro</NavLink>
        <button type="button" onClick={toggleTheme} className="btn-outline ml-auto px-3 py-2" aria-label={dark ? "Usar modo claro" : "Usar modo escuro"} title={dark ? "Modo claro" : "Modo escuro"}>
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        {supabase && (
          <button onClick={() => supabase!.auth.signOut()} className="btn-outline py-2"><LogOut size={16} /> Sair</button>
        )}
      </nav>
      {section === "pedidos" && <Orders />}
      {section === "produtos" && <ProductsAdmin />}
      {section === "produto" && <ProductEditor />}
      {section === "financeiro" && (
        <Suspense fallback={<p className="pt-10 text-ink/50">Carregando…</p>}>
          <FinanceAdmin />
        </Suspense>
      )}
    </div>
  );
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase!.auth.signInWithPassword({ email, password });
    if (error) setError("E-mail ou senha inválidos.");
  }

  return (
    <form onSubmit={submit} className="card mx-auto mt-16 max-w-sm space-y-4 p-8">
      <h1 className="text-2xl font-black">Painel Alinaka</h1>
      <input className="input" type="email" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input className="input" type="password" placeholder="Senha" value={password} onChange={(e) => setPassword(e.target.value)} required />
      {error && <p className="text-sm font-bold text-brand">{error}</p>}
      <button className="btn-primary w-full">Entrar</button>
    </form>
  );
}

function Orders() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [filter, setFilter] = useState<OrderStatus | "todos">("todos");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Fotos de referência: URLs assinadas (1 h), renovadas a cada "Atualizar"
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [zoom, setZoom] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    fetchOrders()
      .then((list) => {
        setOrders(list);
        const paths = list.flatMap((o) => o.items.flatMap((i) => i.customization.images ?? []));
        return referencePhotoUrls(paths)
          .then(setPhotoUrls)
          .catch(() => setError("Não foi possível carregar as fotos de referência."));
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function changeStatus(id: string, status: OrderStatus) {
    setOrders((os) => os.map((o) => (o.id === id ? { ...o, status } : o)));
    try {
      await updateOrderStatus(id, status);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao atualizar");
      load();
    }
  }

  const list = filter === "todos" ? orders : orders.filter((o) => o.status === filter);
  const open = orders.filter((o) => !["entregue", "cancelado"].includes(o.status));
  const revenue = orders.filter((o) => o.status !== "cancelado" && o.status !== "aguardando_pagamento").reduce((s, o) => s + o.total, 0);

  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-black">Pedidos</h1>
        <button onClick={load} className="btn-outline py-2"><RefreshCw size={16} /> Atualizar</button>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Pedidos em aberto" value={String(open.length)} />
        <Stat label="Faturamento (pagos)" value={formatBRL(revenue)} />
        <Stat label="Total de pedidos" value={String(orders.length)} />
      </div>

      <div className="mt-6 flex gap-2 overflow-x-auto pb-2">
        {(["todos", ...Object.keys(STATUS)] as (OrderStatus | "todos")[]).map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-extrabold ${filter === s ? "bg-ink text-on-ink" : "bg-surface text-ink/60"}`}
          >
            {s === "todos" ? "Todos" : STATUS[s].label}
          </button>
        ))}
      </div>

      {error && <p className="mt-4 rounded-xl bg-brand-soft p-3 font-bold text-brand">{error}</p>}
      {loading ? (
        <p className="mt-6 text-ink/50">Carregando…</p>
      ) : list.length === 0 ? (
        <p className="mt-6 text-ink/50">Nenhum pedido.</p>
      ) : (
        <div className="mt-4 space-y-3">
          {list.map((o) => (
            <article key={o.id} className="card p-5">
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-black">{o.code}</p>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${STATUS[o.status].cls}`}>{STATUS[o.status].label}</span>
                <span className="text-sm text-ink/50">{new Date(o.createdAt).toLocaleString("pt-BR")}</span>
                <span className="ml-auto text-lg font-black">{formatBRL(o.total)}</span>
              </div>
              <div className="mt-3 grid gap-4 text-sm md:grid-cols-[1fr_260px]">
                <ul className="space-y-1">
                  {o.items.map((i, idx) => (
                    <li key={idx}>
                      <span className="font-bold">{i.quantity}× {i.name}</span>
                      <span className="text-ink/60">
                        {[i.customization.text && ` “${i.customization.text}”`, i.customization.color, i.customization.notes].filter(Boolean).join(" · ")}
                      </span>
                      {!!i.customization.images?.length && (
                        <span className="mt-1.5 flex gap-1.5">
                          {i.customization.images.map((p) =>
                            photoUrls[p] ? (
                              <button key={p} type="button" onClick={() => setZoom(photoUrls[p])} className="h-14 w-14 overflow-hidden rounded-md bg-cream ring-1 ring-ink/10 hover:ring-brand" aria-label="Ampliar foto de referência">
                                <img src={photoUrls[p]} alt="" className="h-full w-full object-cover" loading="lazy" />
                              </button>
                            ) : (
                              <span key={p} className="flex h-14 w-14 items-center justify-center rounded-md bg-cream text-[10px] text-ink/40 ring-1 ring-ink/10">foto</span>
                            ),
                          )}
                        </span>
                      )}
                    </li>
                  ))}
                  {o.notes && <li className="text-ink/60">Obs.: {o.notes}</li>}
                  {o.cancelReason && <li className="rounded-md bg-brand-soft px-2 py-1 font-bold text-brand">⚠ {o.cancelReason}</li>}
                </ul>
                <div className="space-y-2">
                  <p>
                    <span className="font-bold">{o.customer.name}</span>
                    <br />
                    <span className="text-ink/60">{DELIVERY_OPTIONS[o.delivery].label}{o.customer.address ? ` — ${o.customer.address}` : ""}{o.customer.city ? `, ${o.customer.city}` : ""}</span>
                  </p>
                  <div className="flex gap-2">
                    <select className="input py-2 text-sm" value={o.status} onChange={(e) => changeStatus(o.id, e.target.value as OrderStatus)}>
                      {(Object.keys(STATUS) as OrderStatus[]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
                    </select>
                    <a href={`https://wa.me/55${o.customer.phone}`} target="_blank" rel="noreferrer" className="btn shrink-0 bg-[#25D366] px-3 py-2 text-white" aria-label="WhatsApp do cliente">
                      <MessageCircle size={16} />
                    </a>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {zoom && <PhotoZoom url={zoom} onClose={() => setZoom(null)} />}
    </section>
  );
}

function PhotoZoom({ url, onClose }: { url: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={onClose} role="dialog" aria-label="Foto de referência">
      <img src={url} alt="Foto de referência" className="max-h-full max-w-full rounded-lg object-contain" />
      <button type="button" onClick={onClose} className="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-black" aria-label="Fechar">
        <X size={20} />
      </button>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-ink/50">{label}</p>
      <p className="mt-1 text-2xl font-black">{value}</p>
    </div>
  );
}
