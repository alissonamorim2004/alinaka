import { X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { PERIOD_LABEL, type DateRange, type PeriodKey } from "../../../lib/finance/calc";
import { formatCents } from "../../../lib/finance/money";
import type { FinanceData } from "../../../lib/finance/types";

/** O que toda aba do financeiro recebe do FinanceAdmin. */
export interface FinanceProps {
  data: FinanceData;
  today: string;
  reload: () => Promise<void>;
}

export interface PeriodState {
  key: PeriodKey;
  custom: DateRange;
  range: DateRange;
}

export function PeriodFilter({ value, onChange }: { value: PeriodState; onChange: (p: { key: PeriodKey; custom: DateRange }) => void }) {
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <div className="flex min-w-0 max-w-full gap-1 overflow-x-auto no-scrollbar">
        {(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onChange({ key: k, custom: value.custom })}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-extrabold ${value.key === k ? "bg-ink text-on-ink" : "bg-surface text-ink/60 ring-1 ring-ink/5"}`}
          >
            {PERIOD_LABEL[k]}
          </button>
        ))}
      </div>
      {value.key === "custom" && (
        <div className="flex items-center gap-2 text-sm">
          <input type="date" className="input py-1.5" value={value.custom.from} max={value.custom.to}
            onChange={(e) => onChange({ key: "custom", custom: { ...value.custom, from: e.target.value } })} aria-label="De" />
          <span className="text-ink/50">até</span>
          <input type="date" className="input py-1.5" value={value.custom.to} min={value.custom.from}
            onChange={(e) => onChange({ key: "custom", custom: { ...value.custom, to: e.target.value } })} aria-label="Até" />
        </div>
      )}
    </div>
  );
}

export function StatCard({ label, cents, hint, text, tone }: { label: string; cents?: number; text?: string; hint?: string; tone?: "auto" }) {
  const negative = tone === "auto" && cents != null && cents < 0;
  return (
    <div className="card p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-ink/50">{label}</p>
      <p className={`mt-1 text-2xl font-black ${negative ? "text-brand" : ""}`}>{text ?? formatCents(cents ?? 0)}</p>
      {hint && <p className="mt-0.5 text-xs text-ink/50">{hint}</p>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card mt-4 p-8 text-center">
      <p className="text-lg font-black">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-ink/60">{children}</div>}
    </div>
  );
}

export function ErrorBox({ error }: { error: string | null }) {
  return error ? <p className="mt-4 rounded-xl bg-brand-soft p-3 font-bold text-brand">{error}</p> : null;
}

/** Janela: tela cheia no celular, centralizada no desktop. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`flex w-full min-w-0 flex-col bg-page sm:max-h-[92vh] sm:rounded-2xl ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
        <div className="flex items-center gap-3 border-b border-ink/10 px-5 py-3">
          <h2 className="mr-auto text-lg font-black">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-full p-2 hover:bg-ink/5" aria-label="Fechar"><X size={20} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

/** Botão de ação perigosa: o primeiro toque pede confirmação. */
export function ConfirmButton({ onConfirm, children, confirmText = "Confirmar exclusão?", className = "" }: {
  onConfirm: () => void;
  children: ReactNode;
  confirmText?: string;
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}
      className={`${className} ${armed ? "!bg-brand !text-white" : ""}`}
    >
      {armed ? confirmText : children}
    </button>
  );
}

export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

/** Lookup de nomes para as tabelas. */
export function namesOf(data: FinanceData) {
  const acc = new Map(data.accounts.map((a) => [a.id, a]));
  const cat = new Map(data.categories.map((c) => [c.id, c]));
  const par = new Map(data.partners.map((p) => [p.id, p]));
  return {
    account: (id: string | null) => (id ? acc.get(id)?.name ?? "?" : ""),
    category: (id: string | null) => (id ? cat.get(id)?.name ?? "?" : ""),
    categoryColor: (id: string | null) => (id ? cat.get(id)?.color ?? null : null),
    partner: (id: string | null) => (id ? par.get(id)?.name ?? "?" : ""),
    cat,
  };
}

/** Sinal visual: entra (+), sai (−), move (↔). */
export function amountClass(type: string) {
  return type === "receita" || type === "aporte" ? "text-deal" : type === "transferencia" ? "text-ink/60" : "text-ink";
}
export function signed(type: string, cents: number) {
  const s = formatCents(cents);
  return type === "receita" || type === "aporte" ? `+ ${s}` : type === "transferencia" ? s : `− ${s}`;
}
