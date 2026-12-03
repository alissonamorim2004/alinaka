import { CheckCircle2, MessageCircle } from "lucide-react";
import { Link, useLocation, useParams } from "react-router-dom";
import { DELIVERY_OPTIONS } from "../data/catalog";
import { formatBRL } from "../lib/format";
import { orderMessage, waLink } from "../lib/whatsapp";
import type { Order } from "../types";

export default function OrderDone() {
  const { code } = useParams();
  const order = (useLocation().state as { order?: Order } | null)?.order;

  return (
    <section className="mx-auto max-w-2xl px-4 pt-12">
      <div className="card p-8 text-center">
        <CheckCircle2 className="mx-auto text-brand" size={56} />
        <h1 className="mt-4 text-3xl font-black">Pedido recebido!</h1>
        <p className="mt-2 text-ink/60">
          Número do pedido: <span className="font-black text-ink">{code}</span>
        </p>

        {order ? (
          <>
            <div className="mt-6 space-y-2 rounded-lg bg-cream p-4 text-left text-sm">
              {order.items.map((i, idx) => (
                <div key={idx} className="flex justify-between gap-4">
                  <span>
                    {i.quantity}× {i.name}
                    {i.customization.text && <span className="text-ink/50"> — “{i.customization.text}”</span>}
                  </span>
                  <span className="font-bold">{formatBRL(i.unitPrice * i.quantity)}</span>
                </div>
              ))}
              <div className="flex justify-between border-t border-ink/10 pt-2">
                <span>{DELIVERY_OPTIONS[order.delivery].label}</span>
                <span className="font-bold">{order.delivery === "envio" ? "a combinar" : formatBRL(order.deliveryFee)}</span>
              </div>
              <div className="flex justify-between text-base">
                <span className="font-black">Total</span>
                <span className="font-black text-brand">{formatBRL(order.total)}</span>
              </div>
            </div>

            <p className="mt-6 font-bold">Último passo: confirme no WhatsApp para combinar o pagamento.</p>
            <a href={waLink(orderMessage(order))} target="_blank" rel="noreferrer" className="btn mt-4 w-full bg-[#25D366] text-white hover:brightness-95">
              <MessageCircle size={20} /> Enviar pedido no WhatsApp
            </a>
          </>
        ) : (
          <a href={waLink(`Olá! Fiz o pedido ${code} no site.`)} target="_blank" rel="noreferrer" className="btn mt-6 w-full bg-[#25D366] text-white">
            <MessageCircle size={20} /> Falar no WhatsApp
          </a>
        )}

        <Link to="/produtos" className="mt-4 block text-sm font-extrabold text-brand hover:underline">Voltar para a loja</Link>
      </div>
    </section>
  );
}
