import { AlertCircle, CheckCircle2, Clock, CreditCard, MessageCircle, PackageSearch } from "lucide-react";
import { useEffect, useState } from "react";
import OrderTimeline from "../components/OrderTimeline";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { DELIVERY_OPTIONS } from "../data/catalog";
import { createPaymentLink, onlinePaymentAvailable, recallOrder, trackOrder } from "../lib/api";
import { formatBRL } from "../lib/format";
import { orderMessage, waLink } from "../lib/whatsapp";
import type { Order, OrderStatus } from "../types";

/** Mensagem ao voltar do Mercado Pago (?status=...). O status oficial vem do banco. */
const RETURN_MSG: Record<string, { icon: typeof CheckCircle2; cls: string; title: string; text: string }> = {
  approved: {
    icon: CheckCircle2,
    cls: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    title: "Pagamento aprovado!",
    text: "Assim que o Mercado Pago confirmar para a gente, o pedido muda para “Pago” e entra na fila de produção.",
  },
  pending: {
    icon: Clock,
    cls: "bg-amber-50 text-amber-800 ring-amber-200",
    title: "Pagamento em processamento",
    text: "Se você escolheu Pix, conclua o pagamento no app do banco. A confirmação chega sozinha, não precisa mandar comprovante.",
  },
  failure: {
    icon: AlertCircle,
    cls: "bg-brand-soft text-brand ring-brand/20",
    title: "O pagamento não foi concluído",
    text: "Nada foi cobrado. Você pode tentar de novo ou combinar pelo WhatsApp.",
  },
};

export default function OrderDone() {
  const { code = "" } = useParams();
  const [params] = useSearchParams();
  const stateOrder = (useLocation().state as { order?: Order } | null)?.order;
  const order = stateOrder ?? recallOrder(code);
  const returnMsg = RETURN_MSG[params.get("status") ?? params.get("collection_status") ?? ""];

  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Status oficial: vem do banco (get_order_public), com o WhatsApp do pedido guardado na aba.
  const [status, setStatus] = useState<OrderStatus>(order?.status ?? "aguardando_pagamento");
  const returned = params.get("status") === "approved" || params.get("status") === "pending";
  const phone = order?.customer.phone;

  useEffect(() => {
    if (!phone) return;
    let alive = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const found = await trackOrder(code, phone).catch(() => null);
      if (!alive) return;
      if (found) setStatus(found.status);
      // Voltou do Mercado Pago e o webhook ainda não chegou: consulta de novo por até 2 minutos.
      if (returned && (!found || found.status === "aguardando_pagamento") && ++tries < 24) timer = setTimeout(check, 5000);
    };
    check();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [code, phone, returned]);

  const paid = status !== "aguardando_pagamento" && status !== "cancelado";
  const freightPending = order?.delivery === "envio";
  const canPayOnline = onlinePaymentAvailable && !!order && status === "aguardando_pagamento" && !freightPending;

  async function pay() {
    setPaying(true);
    setPayError(null);
    try {
      window.location.href = await createPaymentLink(code);
    } catch (e) {
      setPayError(e instanceof Error ? e.message : "Não foi possível abrir o pagamento.");
      setPaying(false);
    }
  }

  return (
    <section className="mx-auto max-w-2xl px-4 pt-12">
      <div className="card p-8 text-center">
        <CheckCircle2 className={`mx-auto ${paid ? "text-deal" : "text-brand"}`} size={56} />
        <h1 className="mt-4 text-3xl font-black">{paid ? "Pagamento confirmado!" : "Pedido recebido!"}</h1>
        <p className="mt-2 text-ink/60">
          Número do pedido: <span className="font-black text-ink">{code}</span>
        </p>

        {returnMsg && !paid && (
          <div className={`mt-6 flex gap-3 rounded-lg p-4 text-left text-sm ring-1 ${returnMsg.cls}`}>
            <returnMsg.icon className="shrink-0" size={20} />
            <div>
              <p className="font-black">{returnMsg.title}</p>
              <p className="mt-0.5">{returnMsg.text}</p>
            </div>
          </div>
        )}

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
                <span className="font-bold">{freightPending ? "a combinar" : formatBRL(order.deliveryFee)}</span>
              </div>
              <div className="flex justify-between text-base">
                <span className="font-black">Total</span>
                <span className="font-black text-brand">{formatBRL(order.total)}{freightPending && " + frete"}</span>
              </div>
            </div>

            {status !== "aguardando_pagamento" && order && (
              <div className="mt-6 text-left">
                <OrderTimeline status={status} delivery={order.delivery} />
              </div>
            )}

            {canPayOnline ? (
              <>
                {params.get("status") === "pending" ? (
                  // Pix gerado e ainda não pago: não oferecer outro pagamento em destaque (evita pagar duas vezes)
                  <button type="button" onClick={pay} disabled={paying} className="mt-4 text-sm font-bold text-ink/60 underline hover:text-brand">
                    {paying ? "Abrindo o Mercado Pago…" : "O Pix expirou? Gerar um novo pagamento"}
                  </button>
                ) : (
                  <>
                    <p className="mt-6 font-bold">Último passo: pague para o pedido entrar na produção.</p>
                    <button type="button" onClick={pay} disabled={paying} className="btn-primary mt-4 w-full py-3.5 text-base">
                      <CreditCard size={20} /> {paying ? "Abrindo o Mercado Pago…" : params.get("status") === "failure" ? "Tentar pagar de novo" : "Pagar agora — Pix ou cartão"}
                    </button>
                    <p className="mt-2 text-xs text-ink/50">Pagamento seguro pelo Mercado Pago.</p>
                  </>
                )}
                {payError && <p className="mt-3 rounded-xl bg-brand-soft p-3 text-sm font-bold text-brand">{payError}</p>}
                <a href={waLink(orderMessage(order))} target="_blank" rel="noreferrer" className="btn-outline mt-4 w-full">
                  <MessageCircle size={18} className="text-[#25D366]" /> Prefiro combinar pelo WhatsApp
                </a>
              </>
            ) : status === "aguardando_pagamento" ? (
              <>
                <p className="mt-6 font-bold">
                  {freightPending
                    ? "Último passo: mande o pedido no WhatsApp. Vamos calcular o frete e te mandar o link de pagamento."
                    : "Último passo: confirme no WhatsApp para combinar o pagamento."}
                </p>
                <a href={waLink(orderMessage(order))} target="_blank" rel="noreferrer" className="btn mt-4 w-full bg-[#25D366] text-white hover:brightness-95">
                  <MessageCircle size={20} /> Enviar pedido no WhatsApp
                </a>
              </>
            ) : null}
          </>
        ) : (
          <a href={waLink(`Olá! Fiz o pedido ${code} no site.`)} target="_blank" rel="noreferrer" className="btn mt-6 w-full bg-[#25D366] text-white">
            <MessageCircle size={20} /> Falar no WhatsApp
          </a>
        )}

        <Link to={`/acompanhar?code=${encodeURIComponent(code)}`} className="btn-soft mt-4 w-full">
          <PackageSearch size={18} /> Acompanhar pedido
        </Link>
        <Link to="/produtos" className="mt-4 block text-sm font-extrabold text-brand hover:underline">Voltar para a loja</Link>
      </div>
    </section>
  );
}
