import { LogOut, Moon, Package, ReceiptText, Sun, Wallet } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { NavLink } from "react-router-dom";
import { useAdminTheme, useApplyAdminTheme } from "../lib/adminTheme";
import { supabase } from "../lib/supabase";
import ProductEditor from "./admin/ProductEditor";
import ProductsAdmin from "./admin/ProductsAdmin";

// Central de pedidos e financeiro (com Recharts) só são baixados por quem abre a aba
const OrdersCentral = lazy(() => import("./admin/orders/OrdersCentral"));
const FinanceAdmin = lazy(() => import("./admin/finance/FinanceAdmin"));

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
      {section === "pedidos" && (
        <Suspense fallback={<p className="pt-10 text-ink/50">Carregando…</p>}>
          <OrdersCentral />
        </Suspense>
      )}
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
