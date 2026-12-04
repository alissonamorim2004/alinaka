import { CalendarPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import {
  deleteAccount,
  deleteCategory,
  deleteRecurrence,
  generateRecurrences,
  saveAccount,
  saveCategory,
  savePartnerShares,
  saveRecurrence,
} from "../../../lib/finance/api";
import { accountBalances } from "../../../lib/finance/calc";
import { newId } from "../../../lib/finance/local";
import { centsToInput, formatCents, formatDay, parseMoney } from "../../../lib/finance/money";
import {
  ACCOUNT_KIND_LABEL,
  CATEGORY_KIND_LABEL,
  type AccountKind,
  type CategoryKind,
  type FinAccount,
  type FinCategory,
  type FinRecurrence,
} from "../../../lib/finance/types";
import { ConfirmButton, ErrorBox, Field, Modal, namesOf, type FinanceProps } from "./ui";

/** Roda uma ação do painel com mensagem de erro e recarga. */
function useAction(reload: () => Promise<void>) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setError(null);
    setNotice(null);
    try {
      await fn();
      await reload();
      if (ok) setNotice(ok);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro.");
      return false;
    }
  };
  return { error, notice, run, setError };
}

export default function Settings(props: FinanceProps) {
  return (
    <section className="space-y-8 pt-4">
      <Accounts {...props} />
      <Recurrences {...props} />
      <Categories {...props} />
      <PartnerShares {...props} />
    </section>
  );
}

// ---------------------------------------------------------------------------------------------

function Accounts({ data, today, reload }: FinanceProps) {
  const [edit, setEdit] = useState<{ item: FinAccount; isNew: boolean } | null>(null);
  const { error, run } = useAction(reload);
  const balances = useMemo(() => accountBalances(data, today), [data, today]);
  const names = namesOf(data);
  const blank = (): FinAccount => ({ id: newId(), name: "", kind: "banco", holderPartnerId: null, openingCents: 0, openingDate: today, active: true, createdAt: new Date().toISOString() });

  return (
    <div>
      <div className="flex items-center gap-3">
        <h2 className="mr-auto text-xl font-black">Contas</h2>
        <button className="btn-outline py-2" onClick={() => setEdit({ item: blank(), isNew: true })}><Plus size={16} /> Nova conta</button>
      </div>
      <p className="text-sm text-ink/60">Onde o dinheiro está: banco, carteira do Mercado Pago (recebe as vendas do site), saldos dos marketplaces, dinheiro vivo.</p>
      <ErrorBox error={error} />
      <ul className="mt-3 grid gap-2 md:grid-cols-2">
        {data.accounts.map((a) => (
          <li key={a.id} className={`card flex items-center gap-3 p-3 ${a.active ? "" : "opacity-60"}`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">{a.name}</span>
              <span className="block text-xs text-ink/50">
                {ACCOUNT_KIND_LABEL[a.kind]}{a.holderPartnerId ? ` · titular ${names.partner(a.holderPartnerId)}` : ""} · abertura {formatDay(a.openingDate)} com {formatCents(a.openingCents)}
                {!a.active && " · inativa"}
              </span>
            </span>
            <span className="font-black">{formatCents(balances[a.id] ?? 0)}</span>
            <button className="rounded-lg p-2 hover:bg-ink/5" onClick={() => setEdit({ item: a, isNew: false })} aria-label={`Editar ${a.name}`}><Pencil size={16} /></button>
          </li>
        ))}
      </ul>
      {edit && (
        <AccountForm
          item={edit.item}
          isNew={edit.isNew}
          data={data}
          onClose={() => setEdit(null)}
          onSave={async (a) => (await run(() => saveAccount(a, edit.isNew))) && setEdit(null)}
          onDelete={async () => (await run(() => deleteAccount(edit.item.id))) && setEdit(null)}
        />
      )}
    </div>
  );
}

function AccountForm({ item, isNew, data, onClose, onSave, onDelete }: {
  item: FinAccount;
  isNew: boolean;
  data: FinanceProps["data"];
  onClose: () => void;
  onSave: (a: FinAccount) => void;
  onDelete: () => void;
}) {
  const [a, setA] = useState(item);
  const [opening, setOpening] = useState(centsToInput(item.openingCents));
  const [err, setErr] = useState<string | null>(null);
  function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseMoney(opening || "0");
    if (!a.name.trim()) return setErr("Dê um nome à conta.");
    if (cents == null) return setErr("Saldo inicial inválido.");
    onSave({ ...a, name: a.name.trim(), openingCents: cents });
  }
  return (
    <Modal title={isNew ? "Nova conta" : "Editar conta"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome"><input className="input" value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} placeholder="Ex.: Nubank Alinaka" autoFocus /></Field>
        <Field label="Tipo">
          <select className="input" value={a.kind} onChange={(e) => setA({ ...a, kind: e.target.value as AccountKind })}>
            {(Object.keys(ACCOUNT_KIND_LABEL) as AccountKind[]).map((k) => <option key={k} value={k}>{ACCOUNT_KIND_LABEL[k]}</option>)}
          </select>
        </Field>
        <Field label="Titular (opcional)">
          <select className="input" value={a.holderPartnerId ?? ""} onChange={(e) => setA({ ...a, holderPartnerId: e.target.value || null })}>
            <option value="">Da empresa</option>
            {data.partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Saldo inicial (R$)"><input className="input" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></Field>
          <Field label="Na data"><input type="date" className="input" value={a.openingDate} onChange={(e) => setA({ ...a, openingDate: e.target.value })} required /></Field>
        </div>
        <p className="text-xs text-ink/50">Lançamentos com data anterior à de abertura não mexem no saldo desta conta.</p>
        <label className="flex items-center gap-2 font-bold"><input type="checkbox" className="h-5 w-5 accent-brand" checked={a.active} onChange={(e) => setA({ ...a, active: e.target.checked })} /> Ativa</label>
        {err && <p className="text-sm font-bold text-brand">{err}</p>}
        <div className="flex gap-2">
          <button className="btn-primary flex-1">Salvar</button>
          {!isNew && <ConfirmButton onConfirm={onDelete} className="btn-outline"><Trash2 size={16} /> Excluir</ConfirmButton>}
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------

function Categories({ data, reload }: FinanceProps) {
  const [edit, setEdit] = useState<{ item: FinCategory; isNew: boolean } | null>(null);
  const { error, run } = useAction(reload);
  const kinds = Object.keys(CATEGORY_KIND_LABEL) as CategoryKind[];
  return (
    <div>
      <div className="flex items-center gap-3">
        <h2 className="mr-auto text-xl font-black">Categorias</h2>
        <button className="btn-outline py-2" onClick={() => setEdit({ item: { id: newId(), name: "", kind: "despesa_operacional", parentId: null, color: "#6b7280", active: true, systemKey: null }, isNew: true })}>
          <Plus size={16} /> Nova categoria
        </button>
      </div>
      <p className="text-sm text-ink/60">Investimento (impressora, móveis) aparece no painel, mas fica fora do resultado do mês.</p>
      <ErrorBox error={error} />
      <div className="mt-3 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {kinds.map((k) => (
          <div key={k} className="card p-4">
            <h3 className="text-sm font-black uppercase tracking-wide text-ink/50">{CATEGORY_KIND_LABEL[k]}</h3>
            <ul className="mt-2 space-y-1">
              {data.categories.filter((c) => c.kind === k).map((c) => (
                <li key={c.id}>
                  <button className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-ink/5 ${c.active ? "" : "opacity-50"}`} onClick={() => setEdit({ item: c, isNew: false })}>
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: c.color ?? "#999" }} />
                    <span className="flex-1">{c.name}</span>
                    {c.systemKey && <span className="text-[10px] font-bold uppercase text-ink/40">auto</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {edit && <CategoryForm {...edit} data={data} onClose={() => setEdit(null)}
        onSave={async (c) => (await run(() => saveCategory(c, edit.isNew))) && setEdit(null)}
        onDelete={async () => (await run(() => deleteCategory(edit.item))) && setEdit(null)} />}
    </div>
  );
}

function CategoryForm({ item, isNew, data, onClose, onSave, onDelete }: {
  item: FinCategory;
  isNew: boolean;
  data: FinanceProps["data"];
  onClose: () => void;
  onSave: (c: FinCategory) => void;
  onDelete: () => void;
}) {
  const [c, setC] = useState(item);
  const [err, setErr] = useState<string | null>(null);
  const parents = data.categories.filter((x) => x.kind === c.kind && x.id !== c.id && !x.parentId);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!c.name.trim()) return setErr("Dê um nome à categoria.");
    onSave({ ...c, name: c.name.trim() });
  }
  return (
    <Modal title={isNew ? "Nova categoria" : "Editar categoria"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome"><input className="input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} autoFocus /></Field>
        <Field label="Grupo">
          <select className="input" value={c.kind} disabled={!!c.systemKey} onChange={(e) => setC({ ...c, kind: e.target.value as CategoryKind, parentId: null })}>
            {(Object.keys(CATEGORY_KIND_LABEL) as CategoryKind[]).map((k) => <option key={k} value={k}>{CATEGORY_KIND_LABEL[k]}</option>)}
          </select>
        </Field>
        {parents.length > 0 && (
          <Field label="Dentro de (opcional)">
            <select className="input" value={c.parentId ?? ""} onChange={(e) => setC({ ...c, parentId: e.target.value || null })}>
              <option value="">—</option>
              {parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Cor"><input type="color" className="h-11 w-20 rounded-lg" value={c.color ?? "#6b7280"} onChange={(e) => setC({ ...c, color: e.target.value })} /></Field>
        <label className="flex items-center gap-2 font-bold"><input type="checkbox" className="h-5 w-5 accent-brand" checked={c.active} onChange={(e) => setC({ ...c, active: e.target.checked })} /> Ativa</label>
        {c.systemKey && <p className="text-xs text-ink/50">Usada pela automação (vendas, taxas, frete): pode renomear e mudar a cor, mas não mudar o grupo nem apagar.</p>}
        {err && <p className="text-sm font-bold text-brand">{err}</p>}
        <div className="flex gap-2">
          <button className="btn-primary flex-1">Salvar</button>
          {!isNew && !c.systemKey && <ConfirmButton onConfirm={onDelete} className="btn-outline"><Trash2 size={16} /> Excluir</ConfirmButton>}
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------

function Recurrences({ data, today, reload }: FinanceProps) {
  const [edit, setEdit] = useState<{ item: FinRecurrence; isNew: boolean } | null>(null);
  const { error, notice, run } = useAction(reload);
  const names = namesOf(data);
  const blank = (): FinRecurrence => ({ id: newId(), description: "", type: "despesa", amountCents: 0, categoryId: null, accountId: data.accounts.find((a) => a.active)?.id ?? null, dayOfMonth: Number(today.slice(8, 10)), startDate: today, endDate: null, active: true });

  async function generate() {
    let n = 0;
    await run(async () => (n = await generateRecurrences(3)));
    // a mensagem precisa do número: run já recarregou
    return n;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xl font-black">Recorrências</h2>
        <GenerateButton generate={generate} disabled={!data.recurrences.some((r) => r.active)} />
        <button className="btn-outline py-2" onClick={() => setEdit({ item: blank(), isNew: true })}><Plus size={16} /> Nova recorrência</button>
      </div>
      <p className="text-sm text-ink/60">Contas fixas (contador, DAS, software). “Gerar previstos” cria os lançamentos previstos dos próximos 3 meses, sem duplicar.</p>
      <ErrorBox error={error} />
      {notice && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-800">{notice}</p>}
      {data.recurrences.length === 0 ? (
        <p className="card mt-3 p-4 text-sm text-ink/60">Nenhuma recorrência cadastrada.</p>
      ) : (
        <ul className="mt-3 grid gap-2 md:grid-cols-2">
          {data.recurrences.map((r) => (
            <li key={r.id}>
              <button className={`card flex w-full items-center gap-3 p-3 text-left ${r.active ? "" : "opacity-60"}`} onClick={() => setEdit({ item: r, isNew: false })}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{r.description}</span>
                  <span className="block text-xs text-ink/50">
                    Todo dia {r.dayOfMonth} · {names.category(r.categoryId) || "sem categoria"}{r.accountId ? ` · ${names.account(r.accountId)}` : ""}
                    {r.endDate ? ` · até ${formatDay(r.endDate)}` : ""}{!r.active && " · pausada"}
                  </span>
                </span>
                <span className="font-black">{r.type === "receita" ? "+ " : "− "}{formatCents(r.amountCents)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {edit && <RecurrenceForm {...edit} data={data} onClose={() => setEdit(null)}
        onSave={async (r) => (await run(() => saveRecurrence(r, edit.isNew), "Recorrência salva. Use “Gerar previstos” para criar os próximos meses.")) && setEdit(null)}
        onDelete={async () => (await run(() => deleteRecurrence(edit.item.id))) && setEdit(null)} />}
    </div>
  );
}

function GenerateButton({ generate, disabled }: { generate: () => Promise<number>; disabled: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <span className="flex items-center gap-2">
      {msg && <span className="text-sm font-bold text-deal">{msg}</span>}
      <button className="btn-outline py-2" disabled={disabled || busy} onClick={async () => {
        setBusy(true);
        const n = await generate();
        setMsg(n === 0 ? "Nada novo para gerar." : `${n} ${n === 1 ? "previsto criado" : "previstos criados"}.`);
        setBusy(false);
      }}>
        <CalendarPlus size={16} /> Gerar previstos
      </button>
    </span>
  );
}

function RecurrenceForm({ item, isNew, data, onClose, onSave, onDelete }: {
  item: FinRecurrence;
  isNew: boolean;
  data: FinanceProps["data"];
  onClose: () => void;
  onSave: (r: FinRecurrence) => void;
  onDelete: () => void;
}) {
  const [r, setR] = useState(item);
  const [amount, setAmount] = useState(item.amountCents ? centsToInput(item.amountCents) : "");
  const [err, setErr] = useState<string | null>(null);
  const cats = data.categories.filter((c) => (r.type === "receita" ? c.kind === "receita" : c.kind !== "receita") && (c.active || c.id === r.categoryId));
  function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseMoney(amount);
    if (!r.description.trim()) return setErr("Descreva a conta (ex.: Contador).");
    if (!cents || cents <= 0) return setErr("Informe o valor.");
    if (r.endDate && r.endDate < r.startDate) return setErr("O fim não pode ser antes do início.");
    onSave({ ...r, description: r.description.trim(), amountCents: cents });
  }
  return (
    <Modal title={isNew ? "Nova recorrência" : "Editar recorrência"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface p-1 ring-1 ring-ink/10">
          {(["despesa", "receita"] as const).map((t) => (
            <button key={t} type="button" onClick={() => setR({ ...r, type: t, categoryId: null })} className={`rounded-lg py-2 text-sm font-extrabold ${r.type === t ? "bg-ink text-on-ink" : "text-ink/60"}`}>
              {t === "despesa" ? "Despesa" : "Receita"}
            </button>
          ))}
        </div>
        <Field label="Descrição"><input className="input" value={r.description} onChange={(e) => setR({ ...r, description: e.target.value })} placeholder="Ex.: Contador" autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor (R$)"><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" /></Field>
          <Field label="Dia do mês"><input type="number" min={1} max={31} className="input" value={r.dayOfMonth} onChange={(e) => setR({ ...r, dayOfMonth: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })} /></Field>
        </div>
        <Field label="Categoria">
          <select className="input" value={r.categoryId ?? ""} onChange={(e) => setR({ ...r, categoryId: e.target.value || null })}>
            <option value="">Sem categoria</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Conta">
          <select className="input" value={r.accountId ?? ""} onChange={(e) => setR({ ...r, accountId: e.target.value || null })}>
            <option value="">—</option>
            {data.accounts.filter((a) => a.active || a.id === r.accountId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Começa em"><input type="date" className="input" value={r.startDate} onChange={(e) => setR({ ...r, startDate: e.target.value })} required /></Field>
          <Field label="Termina em (opcional)"><input type="date" className="input" value={r.endDate ?? ""} onChange={(e) => setR({ ...r, endDate: e.target.value || null })} /></Field>
        </div>
        <p className="text-xs text-ink/50">Dia 31 em mês curto vira o último dia do mês.</p>
        <label className="flex items-center gap-2 font-bold"><input type="checkbox" className="h-5 w-5 accent-brand" checked={r.active} onChange={(e) => setR({ ...r, active: e.target.checked })} /> Ativa</label>
        {err && <p className="text-sm font-bold text-brand">{err}</p>}
        <div className="flex gap-2">
          <button className="btn-primary flex-1">Salvar</button>
          {!isNew && <ConfirmButton onConfirm={onDelete} className="btn-outline"><Trash2 size={16} /> Excluir</ConfirmButton>}
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------

function PartnerShares({ data, reload }: FinanceProps) {
  const [shares, setShares] = useState<Record<string, string>>(() => Object.fromEntries(data.partners.map((p) => [p.id, String(p.share)])));
  const { error, notice, run, setError } = useAction(reload);
  const total = data.partners.reduce((s, p) => s + (Number(shares[p.id]?.replace(",", ".")) || 0), 0);
  async function save() {
    if (Math.abs(total - 100) > 0.001) return setError("Os percentuais precisam somar 100%.");
    await run(() => savePartnerShares(data.partners.map((p) => ({ ...p, share: Number(shares[p.id].replace(",", ".")) }))), "Percentuais salvos.");
  }
  return (
    <div>
      <h2 className="text-xl font-black">Sócios</h2>
      <p className="text-sm text-ink/60">Percentual de cada um na sociedade (usado no acerto).</p>
      <div className="card mt-3 flex flex-wrap items-end gap-4 p-4">
        {data.partners.map((p) => (
          <Field key={p.id} label={p.name} className="w-32">
            <div className="flex items-center gap-1">
              <input className="input" inputMode="decimal" value={shares[p.id] ?? ""} onChange={(e) => setShares({ ...shares, [p.id]: e.target.value })} />
              <span className="font-bold">%</span>
            </div>
          </Field>
        ))}
        <button className="btn-outline" onClick={save}>Salvar percentuais</button>
        <span className={`text-sm ${Math.abs(total - 100) > 0.001 ? "font-bold text-brand" : "text-ink/50"}`}>Soma: {total}%</span>
      </div>
      <ErrorBox error={error} />
      {notice && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-800">{notice}</p>}
    </div>
  );
}
