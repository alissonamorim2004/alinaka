import { MessageCircle, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { DELIVERY_OPTIONS } from "../../../data/catalog";
import { referencePhotoUrls } from "../../../lib/api";
import { applyProduction } from "../../../lib/costs/api";
import { formatCents } from "../../../lib/finance/money";
import { markSalePaid, saveDetails } from "../../../lib/orders/api";
import { CUSTOMER_ORIGIN_LABEL, type CustomerOrigin } from "../../../lib/optin";
import { FULFILLMENT_LABEL, FULFILLMENT_ORDER, PAYMENT_LABEL, type CentralOrder, type FulfillmentStatus } from "../../../lib/orders/types";
import { ErrorBox, Field, Modal } from "../finance/ui";
import { ChannelBadge, formatDateTime, isoToLocalInput, localInputToIso } from "./parts";

const PAY_CLS: Record<string, string> = {
  pendente: "bg-amber-100 text-amber-800",
  paga: "bg-emerald-100 text-emerald-800",
  cancelada: "bg-brand-soft text-brand",
  reembolsada: "bg-brand-soft text-brand",
};

export default function OrderDetail({ row, onClose, onMove, onSaved }: {
  row: CentralOrder;
  onClose: () => void;
  onMove: (f: FulfillmentStatus) => void;
  onSaved: () => Promise<void>;
}) {
  const [tracking, setTracking] = useState(row.trackingCode ?? "");
  const [deadline, setDeadline] = useState(isoToLocalInput(row.shipDeadline));
  const [custom, setCustom] = useState(row.customization ?? "");
  const [notes, setNotes] = useState(row.notes ?? "");
  const [origin, setOrigin] = useState(row.customerOrigin ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [zoom, setZoom] = useState<string | null>(null);

  const paths = row.items.flatMap((i) => i.customization?.images ?? []);
  const pathsKey = paths.join("|");
  useEffect(() => {
    if (!pathsKey) return;
    // URLs assinadas de 1 h (bucket privado "referencias")
    referencePhotoUrls(pathsKey.split("|")).then(setPhotoUrls).catch(() => setError("Não foi possível carregar as fotos de referência."));
  }, [pathsKey]);

  const editable = row.kind === "venda";
  const d = row.productionDetail;
  const costTitle = d
    ? `Filamento ${formatCents(d.filamentoCents)} · energia ${formatCents(d.energiaCents)} · máquina ${formatCents(d.maquinaCents)} · falhas ${formatCents(d.falhaCents)} · mão de obra ${formatCents(d.maoObraCents)} · insumos ${formatCents(d.insumosCents)}`
    : undefined;
  const phone = (row.buyerPhone ?? "").replace(/\D/g, "");
  const waPhone = phone.length >= 10 && phone.length <= 11 ? `55${phone}` : phone.length >= 12 ? phone : "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await saveDetails(row, {
        trackingCode: tracking.trim() || null,
        shipDeadline: localInputToIso(deadline),
        notes: notes.trim() || null,
        customization: custom.trim() || null,
        customerOrigin: origin || null,
      });
      await onSaved();
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Pedido ${row.externalId}`} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2">
        <ChannelBadge channel={row.channel} className="text-xs" />
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${PAY_CLS[row.paymentStatus]}`}>{PAYMENT_LABEL[row.paymentStatus]}</span>
        <span className="text-sm text-ink/50">{new Date(row.soldAt).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho" })}</span>
        <label className="ml-auto flex items-center gap-2 text-sm font-bold">
          Etapa
          <select className="input w-auto py-1.5 text-sm" value={row.fulfillment} onChange={(e) => onMove(e.target.value as FulfillmentStatus)} aria-label="Etapa de produção">
            {FULFILLMENT_ORDER.map((f) => <option key={f} value={f}>{FULFILLMENT_LABEL[f]}</option>)}
          </select>
        </label>
      </div>

      {row.kind === "venda" && row.paymentStatus === "pendente" && row.channel !== "site" && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="mr-auto">Venda a receber: ainda não entrou no financeiro.</span>
          <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={saving}
            onClick={async () => { setSaving(true); setError(null); try { await markSalePaid(row); await onSaved(); } catch (err) { setError(err instanceof Error ? err.message : "Erro"); } finally { setSaving(false); } }}>
            Marcar como pago
          </button>
        </div>
      )}
      {row.stockIssue && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="mr-auto min-w-0"><b>{row.stockDeductedAt ? "Baixa de estoque com aviso:" : "Estoque não baixado:"}</b> {row.stockIssue}</span>
          {!row.stockDeductedAt && row.saleId && (
            <button type="button" className="btn-outline px-3 py-1.5 text-sm" disabled={saving}
              onClick={async () => { setSaving(true); setError(null); try { const r = await applyProduction(row.saleId!); await onSaved(); if (!r.ok) setError("Ainda falta material. Confira o Estoque."); } catch (err) { setError(err instanceof Error ? err.message : "Erro"); } finally { setSaving(false); } }}>
              Baixar estoque de novo
            </button>
          )}
        </div>
      )}
      {row.cancelReason && <p className="mt-3 rounded-lg bg-brand-soft px-3 py-2 text-sm font-bold text-brand">⚠ {row.cancelReason}</p>}
      {row.kind === "pedido" && row.paymentStatus === "pendente" && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Pedido do site ainda <b>sem pagamento confirmado</b>. Mover para “Em produção” marca como pago (use se recebeu por fora, ex.: Pix direto).
        </p>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-[1fr_240px]">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wide text-ink/50">Itens</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {row.items.map((i, idx) => (
              <li key={idx}>
                <span className="font-bold">{i.quantity}× {i.name}</span>
                <span className="text-ink/50"> — {formatCents(i.unitPriceCents * i.quantity)}</span>
                {i.customization && (
                  <span className="block text-ink/70">
                    {[i.customization.text && `“${i.customization.text}”`, i.customization.color, i.customization.notes].filter(Boolean).join(" · ")}
                  </span>
                )}
                {!!i.customization?.images?.length && (
                  <span className="mt-1.5 flex gap-1.5">
                    {i.customization.images.map((p) =>
                      photoUrls[p] ? (
                        <button key={p} type="button" onClick={() => setZoom(photoUrls[p])} className="h-16 w-16 overflow-hidden rounded-md bg-cream ring-1 ring-ink/10 hover:ring-brand" aria-label="Ampliar foto de referência">
                          <img src={photoUrls[p]} alt="" className="h-full w-full object-cover" loading="lazy" />
                        </button>
                      ) : (
                        <span key={p} className="flex h-16 w-16 items-center justify-center rounded-md bg-cream text-[10px] text-ink/40 ring-1 ring-ink/10">foto</span>
                      ),
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-3 text-sm">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-ink/50">Cliente</h3>
            <p className="mt-1 font-bold">{row.buyerName || "—"}</p>
            {row.delivery && <p className="text-ink/60">{DELIVERY_OPTIONS[row.delivery].label}</p>}
            {row.customer?.address && <p className="text-ink/60">{row.customer.address}{row.customer.city ? `, ${row.customer.city}` : ""}</p>}
            {row.customer?.email && <p className="text-ink/60">{row.customer.email}</p>}
            {waPhone && (
              <a href={`https://wa.me/${waPhone}`} target="_blank" rel="noreferrer" className="btn mt-2 bg-[#25D366] px-3 py-1.5 text-sm text-white">
                <MessageCircle size={15} /> WhatsApp
              </a>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg bg-cream p-3">
            <dt className="text-ink/60">Bruto</dt><dd className="text-right font-bold">{formatCents(row.grossCents)}</dd>
            <dt className="text-ink/60">Taxas</dt><dd className="text-right">− {formatCents(row.feeCents)}</dd>
            <dt className="text-ink/60">Frete</dt><dd className="text-right">− {formatCents(row.shippingCents)}</dd>
            <dt className="font-black">Líquido</dt><dd className="text-right font-black">{formatCents(row.netCents)}</dd>
            {row.productionCents != null && (
              <>
                <dt className="text-ink/60" title={costTitle}>Custo de produção{row.productionDetail?.estimado ? " (estimado)" : row.productionDetail?.parcial ? " (parcial)" : ""}</dt>
                <dd className="text-right" title={costTitle}>− {formatCents(row.productionCents)}</dd>
                <dt className="font-black">Lucro real</dt>
                <dd className={`text-right font-black ${row.netCents - row.productionCents < 0 ? "text-brand" : "text-deal"}`}>{formatCents(row.netCents - row.productionCents)}</dd>
              </>
            )}
          </dl>
          {row.kind === "venda" && row.productionCents == null && !row.stockIssue && (
            <p className="text-xs text-ink/50">O custo real aparece quando o pedido entra em produção (usa a ficha de custo do produto).</p>
          )}
          {row.shipDeadline && <p className="text-ink/60">Enviar até {formatDateTime(row.shipDeadline)}</p>}
        </div>
      </div>

      <form onSubmit={submit} className="mt-5 space-y-3 border-t border-ink/10 pt-4">
        <fieldset disabled={!editable || saving} className="grid min-w-0 gap-3 disabled:opacity-60 sm:grid-cols-2">
          <Field label="Código de rastreio"><input className="input" value={tracking} maxLength={80} onChange={(e) => setTracking(e.target.value)} /></Field>
          <Field label="Prazo de envio"><input className="input" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
          <Field label="Origem do cliente">
            <select className="input" value={origin} onChange={(e) => setOrigin(e.target.value)}>
              <option value="">— não sei —</option>
              {(Object.keys(CUSTOMER_ORIGIN_LABEL) as CustomerOrigin[]).map((o) => <option key={o} value={o}>{CUSTOMER_ORIGIN_LABEL[o]}</option>)}
            </select>
          </Field>
          <Field label="Personalização (nome, frase, detalhes da foto)" className="sm:col-span-2">
            <textarea className="input min-h-20" value={custom} maxLength={1000} onChange={(e) => setCustom(e.target.value)} />
          </Field>
          <Field label="Observações internas" className="sm:col-span-2">
            <textarea className="input min-h-20" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </fieldset>
        <ErrorBox error={error} />
        <div className="flex items-center gap-3">
          {saved && <span className="text-sm font-bold text-deal">Salvo.</span>}
          <button className="btn-primary ml-auto py-2" disabled={!editable || saving}>{saving ? "Salvando…" : "Salvar"}</button>
        </div>
      </form>

      {zoom && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4" onClick={() => setZoom(null)} role="dialog" aria-label="Foto de referência">
          <img src={zoom} alt="Foto de referência" className="max-h-full max-w-full rounded-lg object-contain" />
          <button type="button" onClick={() => setZoom(null)} className="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-black" aria-label="Fechar"><X size={20} /></button>
        </div>
      )}
    </Modal>
  );
}
