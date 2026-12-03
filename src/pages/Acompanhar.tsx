import { MessageCircle, Search } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import OrderTimeline from "../components/OrderTimeline";
import { DELIVERY_OPTIONS } from "../data/catalog";
import { trackOrder } from "../lib/api";
import { formatBRL, formatPhone, onlyDigits } from "../lib/format";
import { waLink } from "../lib/whatsapp";
import type { PublicOrder } from "../types";

export default function Acompanhar() {
  const [params, setParams] = useSearchParams();
  const [code, setCode] = useState(params.get("code") ?? "");
  const [phone, setPhone] = useState("");
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const phoneInput = useRef<HTMLInputElement>(null);

  // Veio com ?code=: já foca no WhatsApp
  useEffect(() => {
    if (params.get("code")) phoneInput.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotFound(false);
    setOrder(null);
    if (!code.trim()) return setError("Informe o número do pedido.");
    if (onlyDigits(phone).length < 10) return setError("Informe o WhatsApp com DDD, o mesmo usado no pedido.");
    setLoading(true);
    try {
      const found = await trackOrder(code, phone);
      setOrder(found);
      setNotFound(!found);
      if (found) setParams({ code: found.code }, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível consultar agora.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mx-auto max-w-xl px-4 pt-10">
      <h1 className="text-3xl font-black">Acompanhar pedido</h1>
      <p className="mt-1 text-ink/60">Use o número do pedido e o WhatsApp informado na compra.</p>

      <form onSubmit={submit} className="card mt-6 space-y-4 p-6">
        <div>
          <label className="label" htmlFor="track-code">Número do pedido</label>
          <input
            id="track-code"
            className="input uppercase"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Ex.: ALN-261202-1001"
            autoComplete="off"
          />
        </div>
        <div>
          <label className="label" htmlFor="track-phone">WhatsApp</label>
          <input
            id="track-phone"
            ref={phoneInput}
            className="input"
            value={phone}
            onChange={(e) => setPhone(formatPhone(e.target.value))}
            placeholder="(69) 99999-9999"
            inputMode="tel"
            autoComplete="tel"
          />
        </div>
        {error && <p className="rounded-xl bg-brand-soft p-3 text-sm font-bold text-brand">{error}</p>}
        <button className="btn-primary w-full" disabled={loading}>
          <Search size={18} /> {loading ? "Consultando…" : "Consultar"}
        </button>
      </form>

      {notFound && (
        <div className="card mt-4 p-6 text-center">
          <p className="font-black">Não encontramos esse pedido.</p>
          <p className="mt-1 text-sm text-ink/60">Confira o número e use o mesmo WhatsApp do pedido.</p>
          <a href={waLink(`Olá! Quero saber do meu pedido ${code.trim().toUpperCase()}.`)} target="_blank" rel="noreferrer" className="btn mt-4 bg-[#25D366] text-white">
            <MessageCircle size={18} /> Falar no WhatsApp
          </a>
        </div>
      )}

      {order && (
        <div className="card mt-4 p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-lg font-black">{order.code}</p>
            <p className="text-sm text-ink/55">Feito em {new Date(order.createdAt).toLocaleDateString("pt-BR")}</p>
          </div>
          <div className="mt-5">
            <OrderTimeline status={order.status} delivery={order.delivery} />
          </div>
          {order.paidAt && (
            <p className="text-sm text-ink/60">Pagamento confirmado em {new Date(order.paidAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.</p>
          )}
          <div className="mt-4 space-y-1 rounded-lg bg-cream p-4 text-sm">
            {order.items.map((i, idx) => (
              <p key={idx}>{i.quantity}× {i.name}</p>
            ))}
            <div className="flex justify-between border-t border-ink/10 pt-2">
              <span>{DELIVERY_OPTIONS[order.delivery].label}</span>
              <span className="font-black">{formatBRL(order.total)}{order.delivery === "envio" && " + frete"}</span>
            </div>
          </div>
          <a href={waLink(`Olá! Quero falar sobre o pedido ${order.code}.`)} target="_blank" rel="noreferrer" className="btn-outline mt-4 w-full">
            <MessageCircle size={18} className="text-[#25D366]" /> Falar sobre o pedido no WhatsApp
          </a>
        </div>
      )}
    </section>
  );
}
