import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { useEffect } from "react";
import Layout from "./components/Layout";
import Cart from "./pages/Cart";
import Catalog from "./pages/Catalog";
import Acompanhar from "./pages/Acompanhar";
import Checkout from "./pages/Checkout";
import Empresas from "./pages/Empresas";
import Home from "./pages/Home";
import OrderDone from "./pages/OrderDone";
import ProductPage from "./pages/ProductPage";
import "./index.css";

// O painel (e o conversor 3D) só é baixado por quem abre /painel
const Admin = lazy(() => import("./pages/Admin"));
// /registro (QR do cartão nas embalagens): página própria, sem o layout da loja
const Registro = lazy(() => import("./pages/Registro"));
const adminPage = (section: "pedidos" | "produtos" | "produto" | "financeiro" | "estoque" | "orcamento" | "clientes") => (
  <Suspense fallback={<p className="mx-auto max-w-7xl px-4 pt-10 text-ink/50">Carregando…</p>}>
    <Admin section={section} />
  </Suspense>
);

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function NotFound() {
  return (
    <section className="mx-auto max-w-3xl px-4 pt-16 text-center">
      <h1 className="text-3xl font-black">Página não encontrada</h1>
      <Link to="/" className="btn-primary mt-6">Ir para o início</Link>
    </section>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="registro" element={<Suspense fallback={null}><Registro /></Suspense>} />
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="produtos" element={<Catalog />} />
          <Route path="produto/:slug" element={<ProductPage />} />
          <Route path="carrinho" element={<Cart />} />
          <Route path="finalizar" element={<Checkout />} />
          <Route path="pedido/:code" element={<OrderDone />} />
          <Route path="acompanhar" element={<Acompanhar />} />
          <Route path="empresas" element={<Empresas />} />
          <Route path="painel" element={adminPage("pedidos")} />
          <Route path="painel/produtos" element={adminPage("produtos")} />
          <Route path="painel/produtos/:id" element={adminPage("produto")} />
          <Route path="painel/estoque" element={adminPage("estoque")} />
          <Route path="painel/orcamento" element={adminPage("orcamento")} />
          <Route path="painel/clientes" element={adminPage("clientes")} />
          <Route path="painel/financeiro/*" element={adminPage("financeiro")} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
