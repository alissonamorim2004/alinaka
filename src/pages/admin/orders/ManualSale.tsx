/**
 * Nova venda manual (WhatsApp/balcão, B2B, outro) -> channel_sales. Se "paga", o financeiro lança receita/taxa/frete sozinho.
 */
import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { CUSTOMER_ORIGIN_LABEL, type CustomerOrigin } from "../../../lib/optin";
import { unitPriceFor } from "../../../lib/format";
import { centsToInput, formatCents, parseMoney, todayPV } from "../../../lib/finance/money";
import type { SaleStatus } from "../../../lib/finance/types";
import { createManualSale } from "../../../lib/orders/api";
import { useProducts } from "../../../lib/useProducts";
import { ErrorBox, Field, Modal } from "../finance/ui";
import { localInputToIso } from "./parts";

type ManualChannel = "direto" | "b2b" | "outro";
const CHANNEL_OPTIONS: { value: ManualChannel; label: string }[] = [
  { value: "direto", label: "Venda direta / WhatsApp" },
  { value: "b2b", label: "B2B (empresa, escola, igreja)" },
  { value: "outro", label: "Outro" },
];

interface ItemDraft {
  name: string;
  qty: string;
  price: string;
  /** preço veio do catálogo (acompanha a quantidade até a pessoa digitar outro) */
  auto: boolean;
}

const newCode = () => {
  const d = todayPV().replace(/-/g, "").slice(2);
  const r = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `MAN-${d}-${r}`;
};

export default function ManualSale({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const { products } = useProducts();
  const [channel, setChannel] = useState<ManualChannel>("direto");
  const [date, setDate] = useState(todayPV());
  const [buyer, setBuyer] = useState("");
  const [phone, setPhone] = useState("");
  const [items, setItems] = useState<ItemDraft[]>([{ name: "", qty: "1", price: "", auto: true }]);
  const [fee, setFee] = useState("");
  const [shipping, setShipping] = useState("");
  const [status, setStatus] = useState<SaleStatus>("paga");
  const [deadline, setDeadline] = useState("");
  const [custom, setCustom] = useState("");
  const [notes, setNotes] = useState("");
  const [origin, setOrigin] = useState<CustomerOrigin | "">("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = items.map((i) => ({ name: i.name.trim(), qty: Math.round(Number(i.qty.replace(",", "."))), cents: parseMoney(i.price) }));
  const gross = parsed.reduce((s, i) => s + (i.qty > 0 && i.cents != null ? i.qty * i.cents : 0), 0);

  function setItem(idx: number, patch: Partial<ItemDraft>) {
    setItems((list) =>
      list.map((it, k) => {
        if (k !== idx) return it;
        const next = { ...it, ...patch };
        if (patch.price !== undefined) return { ...next, auto: false };
        // produto do catálogo: preço da faixa de quantidade (unitPriceFor), até a pessoa digitar outro preço
        const p = products.find((x) => x.name === next.name);
        if (p && (patch.name !== undefined || next.auto)) {
          next.price = centsToInput(Math.round(unitPriceFor(p, Math.max(1, Number(next.qty) || 1)) * 100));
          next.auto = true;
        }
        return next;
      }),
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!buyer.trim()) return setError("Informe o nome do cliente.");
    const valid = parsed.filter((i) => i.name);
    if (!valid.length) return setError("Adicione pelo menos um item.");
    if (valid.some((i) => !(i.qty > 0) || i.cents == null || i.cents < 0)) return setError("Confira quantidade e preço dos itens.");
    if (gross <= 0) return setError("A venda precisa ter valor.");
    const feeCents = fee.trim() ? parseMoney(fee) : 0;
    const shipCents = shipping.trim() ? parseMoney(shipping) : 0;
    if (feeCents == null || feeCents < 0 || shipCents == null || shipCents < 0) return setError("Taxa e frete precisam ser valores positivos.");
    if (feeCents + shipCents > gross) return setError("Taxa + frete não podem passar do valor da venda.");
    setSaving(true);
    try {
      const soldAt = date === todayPV() ? new Date().toISOString() : new Date(`${date}T12:00:00-04:00`).toISOString();
      await createManualSale({
        channel,
        externalId: newCode(),
        soldAt,
        buyerName: buyer.trim().slice(0, 120),
        items: valid.map((i) => ({ name: i.name.slice(0, 200), quantity: i.qty, unit_price: i.cents! / 100 })),
        grossCents: gross,
        feeCents,
        shippingCents: shipCents,
        status,
        raw: { source: "manual", ...(phone.replace(/\D/g, "") && { buyer_phone: phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "") }) },
        fulfillment: "novo",
        shipDeadline: localInputToIso(deadline),
        customization: custom.trim() || null,
        notes: notes.trim() || null,
        customerOrigin: origin || null,
      });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar a venda");
      setSaving(false);
    }
  }

  return (
    <Modal title="Nova venda manual" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={saving} className="min-w-0 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Canal">
              <select className="input" value={channel} onChange={(e) => setChannel(e.target.value as ManualChannel)}>
                {CHANNEL_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="Data da venda"><input className="input" type="date" value={date} max={todayPV()} onChange={(e) => setDate(e.target.value)} required /></Field>
            <Field label="Pagamento">
              <div className="grid grid-cols-2 rounded-lg bg-surface p-1 ring-1 ring-ink/10">
                {(["paga", "pendente"] as const).map((s) => (
                  <button key={s} type="button" onClick={() => setStatus(s)} className={`rounded-md py-2 text-sm font-extrabold ${status === s ? "bg-ink text-on-ink" : "text-ink/60"}`}>
                    {s === "paga" ? "Pago" : "A receber"}
                  </button>
                ))}
              </div>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cliente"><input className="input" value={buyer} maxLength={120} onChange={(e) => setBuyer(e.target.value)} placeholder="Nome ou empresa" required /></Field>
            <Field label="WhatsApp (opcional)"><input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(69) 99999-9999" /></Field>
            <Field label="Origem do cliente">
              <select className="input" value={origin} onChange={(e) => setOrigin(e.target.value as CustomerOrigin | "")}>
                <option value="">— não sei —</option>
                {(Object.keys(CUSTOMER_ORIGIN_LABEL) as CustomerOrigin[]).map((o) => <option key={o} value={o}>{CUSTOMER_ORIGIN_LABEL[o]}</option>)}
              </select>
            </Field>
          </div>

          <div>
            <span className="label">Itens</span>
            <datalist id="catalogo-produtos">{products.map((p) => <option key={p.id} value={p.name} />)}</datalist>
            <div className="space-y-2">
              {items.map((it, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_64px_96px_auto] gap-2">
                  <input className="input py-2" list="catalogo-produtos" placeholder="Produto" value={it.name} maxLength={200} onChange={(e) => setItem(idx, { name: e.target.value })} aria-label={`Item ${idx + 1}`} />
                  <input className="input px-2 py-2 text-center" inputMode="numeric" value={it.qty} onChange={(e) => setItem(idx, { qty: e.target.value })} aria-label={`Quantidade do item ${idx + 1}`} />
                  <input className="input px-2 py-2 text-right" inputMode="decimal" placeholder="0,00" value={it.price} onChange={(e) => setItem(idx, { price: e.target.value })} aria-label={`Preço unitário do item ${idx + 1}`} />
                  <button type="button" className="rounded-lg px-2 text-ink/40 hover:bg-ink/5 hover:text-brand disabled:invisible" disabled={items.length === 1}
                    onClick={() => setItems((l) => l.filter((_, k) => k !== idx))} aria-label={`Remover item ${idx + 1}`}><Trash2 size={16} /></button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-3">
              <button type="button" className="btn-outline px-3 py-1.5 text-sm" onClick={() => setItems((l) => [...l, { name: "", qty: "1", price: "", auto: true }])}><Plus size={14} /> Item</button>
              <span className="ml-auto text-sm text-ink/60">Total</span>
              <span className="text-xl font-black">{formatCents(gross)}</span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Taxa (maquininha etc.)"><input className="input" inputMode="decimal" placeholder="0,00" value={fee} onChange={(e) => setFee(e.target.value)} /></Field>
            <Field label="Frete pago pela loja"><input className="input" inputMode="decimal" placeholder="0,00" value={shipping} onChange={(e) => setShipping(e.target.value)} /></Field>
            <Field label="Prazo de entrega"><input className="input" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
          </div>
          <Field label="Personalização (nome, frase, foto combinada)"><textarea className="input min-h-16" maxLength={1000} value={custom} onChange={(e) => setCustom(e.target.value)} /></Field>
          <Field label="Observações"><textarea className="input min-h-16" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </fieldset>
        <ErrorBox error={error} />
        <p className="text-xs text-ink/50">
          {status === "paga" ? "Venda paga entra no financeiro sozinha (receita, taxa e frete)." : "Venda a receber entra no quadro; quando receber, abra o pedido e toque em “Marcar como pago”."}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline py-2" onClick={onClose}>Cancelar</button>
          <button className="btn-primary py-2" disabled={saving}>{saving ? "Salvando…" : "Salvar venda"}</button>
        </div>
      </form>
    </Modal>
  );
}
