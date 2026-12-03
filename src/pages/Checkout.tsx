import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DELIVERY_OPTIONS } from "../data/catalog";
import { createOrder, onlinePaymentAvailable, rememberOrder } from "../lib/api";
import { LIMITS } from "../lib/limits";
import { formatBRL, formatPhone, onlyDigits, unitPriceFor } from "../lib/format";
import { useProducts } from "../lib/useProducts";
import { useCart } from "../store/cart";
import type { DeliveryMethod } from "../types";

export default function Checkout() {
  const navigate = useNavigate();
  const { items, clear } = useCart();
  const { products } = useProducts();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [delivery, setDelivery] = useState<DeliveryMethod>("retirada");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [notes, setNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subtotal = items.reduce((s, i) => {
    const p = products.find((x) => x.id === i.productId);
    return p ? s + unitPriceFor(p, i.quantity) * i.quantity : s;
  }, 0);
  const fee = DELIVERY_OPTIONS[delivery].fee;
  const needsAddress = delivery !== "retirada";

  if (items.length === 0)
    return (
      <section className="mx-auto max-w-3xl px-4 pt-16 text-center">
        <p className="font-bold">Seu carrinho está vazio.</p>
        <Link to="/produtos" className="btn-primary mt-4">Ver produtos</Link>
      </section>
    );

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (onlyDigits(phone).length < 10) return setError("Informe um WhatsApp válido com DDD.");
    if (needsAddress && address.trim().length < 5) return setError("Informe o endereço de entrega.");
    setSending(true);
    try {
      const order = await createOrder(
        {
          customer: {
            name: name.trim(),
            phone: onlyDigits(phone),
            email: email.trim() || undefined,
            address: needsAddress ? address.trim() : undefined,
            city: delivery === "envio" ? city.trim() : delivery === "entrega_vilhena" ? "Vilhena/RO" : undefined,
          },
          delivery,
          items,
          notes: notes.trim() || undefined,
        },
        products,
      );
      rememberOrder(order);
      clear();
      navigate(`/pedido/${order.code}`, { state: { order } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível enviar o pedido. Tente de novo.");
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto grid max-w-7xl gap-8 px-4 pt-10 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <h1 className="text-3xl font-black">Finalizar pedido</h1>

        <fieldset className="card space-y-4 p-6">
          <legend className="sr-only">Seus dados</legend>
          <p className="text-lg font-black">Seus dados</p>
          <div>
            <label className="label" htmlFor="name">Nome completo *</label>
            <input id="name" className="input" required maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="phone">WhatsApp *</label>
              <input id="phone" className="input" required value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} placeholder="(69) 99999-9999" inputMode="tel" autoComplete="tel" />
            </div>
            <div>
              <label className="label" htmlFor="email">E-mail</label>
              <input id="email" type="email" className="input" maxLength={LIMITS.email} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </div>
          </div>
        </fieldset>

        <fieldset className="card space-y-3 p-6">
          <legend className="sr-only">Entrega</legend>
          <p className="text-lg font-black">Entrega</p>
          {(Object.keys(DELIVERY_OPTIONS) as DeliveryMethod[]).map((key) => {
            const opt = DELIVERY_OPTIONS[key];
            return (
              <label
                key={key}
                className={`flex cursor-pointer items-center gap-3 rounded-lg border-2 p-4 transition ${delivery === key ? "border-brand bg-brand-soft/40" : "border-ink/10"}`}
              >
                <input type="radio" name="delivery" className="accent-brand" checked={delivery === key} onChange={() => setDelivery(key)} />
                <span className="flex-1">
                  <span className="block font-extrabold">{opt.label}</span>
                  <span className="block text-sm text-ink/60">{opt.hint}</span>
                </span>
                <span className="font-extrabold">{key === "envio" ? "a combinar" : opt.fee === 0 ? "Grátis" : formatBRL(opt.fee)}</span>
              </label>
            );
          })}
          {needsAddress && (
            <div className="grid gap-4 pt-2 sm:grid-cols-[1fr_200px]">
              <div>
                <label className="label" htmlFor="address">Endereço *</label>
                <input id="address" className="input" maxLength={LIMITS.address} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Rua, número, bairro" autoComplete="street-address" />
              </div>
              {delivery === "envio" && (
                <div>
                  <label className="label" htmlFor="city">Cidade/UF *</label>
                  <input id="city" className="input" required maxLength={LIMITS.city} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ex.: Cacoal/RO" />
                </div>
              )}
            </div>
          )}
        </fieldset>

        <div className="card p-6">
          <label className="label" htmlFor="order-notes">Observações do pedido</label>
          <textarea id="order-notes" className="input min-h-20" maxLength={LIMITS.orderNotes} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Data que precisa receber, se é presente, etc." />
        </div>
      </div>

      <aside className="card h-fit p-6 lg:sticky lg:top-24">
        <p className="text-lg font-black">Resumo</p>
        <div className="mt-4 space-y-2 text-ink/70">
          <div className="flex justify-between"><span>Subtotal</span><span className="font-bold text-ink">{formatBRL(subtotal)}</span></div>
          <div className="flex justify-between"><span>Entrega</span><span className="font-bold text-ink">{delivery === "envio" ? "a combinar" : formatBRL(fee)}</span></div>
          <div className="flex justify-between border-t border-ink/10 pt-2 text-lg"><span className="font-black text-ink">Total</span><span className="font-black text-brand">{formatBRL(subtotal + fee)}</span></div>
        </div>
        <p className="mt-4 text-xs text-ink/50">
          {delivery === "envio"
            ? "Depois de enviar, a gente calcula o frete e te manda o link de pagamento pelo WhatsApp."
            : onlinePaymentAvailable
              ? "Depois de enviar, você paga por Pix ou cartão no Mercado Pago (ou combina pelo WhatsApp)."
              : "Depois de enviar, você confirma o pedido com a gente no WhatsApp para combinar o pagamento."}
        </p>
        {error && <p className="mt-4 rounded-xl bg-brand-soft p-3 text-sm font-bold text-brand">{error}</p>}
        <button type="submit" className="btn-primary mt-4 w-full" disabled={sending}>
          {sending ? "Enviando…" : "Enviar pedido"}
        </button>
      </aside>
    </form>
  );
}
