import { Check, XCircle } from "lucide-react";
import type { DeliveryMethod, OrderStatus } from "../types";

const ORDER: Record<Exclude<OrderStatus, "cancelado">, number> = {
  aguardando_pagamento: 0,
  pago: 1,
  em_producao: 2,
  pronto: 3,
  enviado: 4,
  entregue: 5,
};

function lastLabel(status: OrderStatus, delivery: DeliveryMethod) {
  if (status === "entregue") return "Entregue";
  if (status === "enviado") return "Enviado";
  return delivery === "retirada" ? "Retirado" : "Enviado / entregue";
}

/** Etapas: Aguardando pagamento → Pago → Em produção → Pronto → Enviado/Entregue. "Cancelado" aparece à parte. */
export default function OrderTimeline({ status, delivery }: { status: OrderStatus; delivery: DeliveryMethod }) {
  if (status === "cancelado") {
    return (
      <div className="flex items-center gap-3 rounded-lg bg-brand-soft p-4 text-brand">
        <XCircle size={22} className="shrink-0" />
        <div>
          <p className="font-black">Pedido cancelado</p>
          <p className="text-sm">Ficou alguma dúvida? Fale com a gente no WhatsApp.</p>
        </div>
      </div>
    );
  }

  const pos = ORDER[status];
  const steps = [
    { label: "Aguardando pagamento", at: 0 },
    { label: "Pago", at: 1 },
    { label: "Em produção", at: 2 },
    { label: delivery === "retirada" ? "Pronto para retirar" : "Pronto", at: 3 },
    { label: lastLabel(status, delivery), at: 4 },
  ];

  return (
    <ol className="space-y-0">
      {steps.map((s, i) => {
        // Etapa concluída: já passou dela. "Enviado" ainda não é entregue; "Entregue" conclui a última.
        const done = pos > s.at || (s.at === 4 && pos === 5);
        const current = !done && pos === s.at;
        return (
          <li key={s.label} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                  done ? "bg-deal text-white" : current ? "bg-brand text-white ring-4 ring-brand/15" : "bg-ink/10 text-ink/40"
                }`}
              >
                {done ? <Check size={15} strokeWidth={3} /> : i + 1}
              </span>
              {i < steps.length - 1 && <span className={`w-0.5 flex-1 ${done ? "bg-deal" : "bg-ink/10"}`} style={{ minHeight: 18 }} />}
            </div>
            <p className={`pb-4 pt-1 text-sm ${current ? "font-black text-ink" : done ? "font-bold text-ink/80" : "text-ink/45"}`}>
              {s.label}
              {current && <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-extrabold text-brand">agora</span>}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
