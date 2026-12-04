/**
 * /painel/estoque — carretéis de filamento e insumos. O saldo só muda por movimento (entrada, consumo, ajuste, perda);
 * a compra entra como despesa no financeiro. Carregado sob demanda pelo Admin.tsx.
 */
import { History, Minus, Pencil, Plus, Scale, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  addMovement,
  costsLocalMode,
  loadCostSettings,
  notifyStockChanged,
  loadMovements,
  loadStock,
  registerSpool,
  saveSupply,
  updateSpool,
  type StockData,
} from "../../../lib/costs/api";
import { MATERIALS, type CostSettings, type Material } from "../../../lib/costs/pricing";
import { MOVEMENT_LABEL, type MovementType, type Spool, type StockMovement, type Supply } from "../../../lib/costs/types";
import { loadFinance } from "../../../lib/finance/api";
import { centsToInput, formatCents, parseMoney, todayPV } from "../../../lib/finance/money";
import type { FinAccount, Partner } from "../../../lib/finance/types";
import { ErrorBox, Field, Modal } from "../finance/ui";

export const parseNum = (s: string): number | null => {
  const t = s.trim().replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
export const fmtNum = (n: number, max = 1) => n.toLocaleString("pt-BR", { maximumFractionDigits: max });

type Target = { kind: "spool"; spool: Spool } | { kind: "supply"; supply: Supply };

export default function StockAdmin() {
  const [data, setData] = useState<StockData>({ spools: [], supplies: [] });
  const [settings, setSettings] = useState<CostSettings | null>(null);
  const [payers, setPayers] = useState<{ accounts: FinAccount[]; partners: Partner[] }>({ accounts: [], partners: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [material, setMaterial] = useState<Material | "todos">("todos");
  const [cor, setCor] = useState("todas");
  const [inactive, setInactive] = useState(false);
  const [move, setMove] = useState<{ target: Target; tipo: MovementType } | null>(null);
  const [history, setHistory] = useState<Target | null>(null);
  const [spoolForm, setSpoolForm] = useState<Spool | "novo" | null>(null);
  const [supplyForm, setSupplyForm] = useState<Supply | "novo" | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [d, s] = await Promise.all([loadStock(), loadCostSettings()]);
      setData(d);
      setSettings(s);
      notifyStockChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar o estoque");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadFinance()
      .then((f) => setPayers({ accounts: f.accounts.filter((a) => a.active), partners: f.partners.filter((p) => p.active) }))
      .catch(() => undefined); // sem financeiro: compra entra sem conta
  }, [load]);

  const limit = settings?.alertaCarretelG ?? 150;
  const colors = useMemo(() => [...new Set(data.spools.map((s) => s.cor.trim()))].sort((a, b) => a.localeCompare(b)), [data.spools]);
  const spools = data.spools.filter(
    (s) => (inactive || s.ativo) && (material === "todos" || s.material === material) && (cor === "todas" || s.cor.trim().toLowerCase() === cor.toLowerCase()),
  );
  const supplies = data.supplies.filter((s) => inactive || s.ativo);
  const totalByColor = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of data.spools) if (s.ativo) m.set(`${s.material} ${s.cor.trim()}`, (m.get(`${s.material} ${s.cor.trim()}`) ?? 0) + s.pesoRestanteG);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [data.spools]);

  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-black">Estoque</h1>
        {costsLocalMode && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800">Modo local: dados só neste navegador</span>}
        <button className="btn-primary py-2" onClick={() => setSpoolForm("novo")}><Plus size={16} /> Novo carretel</button>
        <button className="btn-outline py-2" onClick={() => setSupplyForm("novo")}><Plus size={16} /> Novo insumo</button>
      </div>
      <p className="mt-1 text-sm text-ink/60">
        Carretel abaixo de {fmtNum(limit)} g gera alerta e a cor some da loja. A baixa de produção é automática quando o pedido entra em “Em produção”.
      </p>
      <ErrorBox error={error} />

      {totalByColor.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          {totalByColor.map(([k, g]) => (
            <span key={k} className="rounded-full bg-surface px-3 py-1 ring-1 ring-ink/5"><b>{k}</b> {fmtNum(g / 1000, 2)} kg</span>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {(["todos", ...MATERIALS] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMaterial(m)}
            className={`rounded-full px-3 py-1.5 text-sm font-extrabold ${material === m ? "bg-ink text-on-ink" : "bg-surface text-ink/60 ring-1 ring-ink/5"}`}>
            {m === "todos" ? "Todos" : m}
          </button>
        ))}
        <select className="input w-auto py-1.5 text-sm" value={cor} onChange={(e) => setCor(e.target.value)} aria-label="Filtrar por cor">
          <option value="todas">Todas as cores</option>
          {colors.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <label className="ml-auto flex items-center gap-2 text-sm font-bold text-ink/60">
          <input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Mostrar inativos
        </label>
      </div>

      {loading ? (
        <p className="mt-6 text-ink/50">Carregando…</p>
      ) : !data.spools.length ? (
        <div className="card mt-4 p-8 text-center">
          <p className="text-lg font-black">Nenhum carretel cadastrado</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink/60">Cadastre os carretéis que estão na prateleira: a calculadora passa a usar o custo real do filamento e a loja só mostra cores que existem.</p>
        </div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {spools.map((s) => {
            const pct = Math.max(0, Math.min(100, (s.pesoRestanteG / s.pesoInicialG) * 100));
            const low = s.ativo && s.pesoRestanteG < limit;
            return (
              <div key={s.id} data-spool={s.cor} className={`card p-4 ${s.ativo ? "" : "opacity-60"} ${low ? "ring-2 ring-brand" : ""}`}>
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 h-9 w-9 shrink-0 rounded-full ring-2 ring-ink/10" style={{ background: s.corHex }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-black">{s.material} {s.cor}</p>
                    <p className="truncate text-xs text-ink/50">{[s.marca, s.fornecedor].filter(Boolean).join(" · ") || "—"}{!s.ativo && " · inativo"}</p>
                  </div>
                  <button type="button" className="rounded-lg p-1.5 text-ink/40 hover:bg-ink/5 hover:text-ink" onClick={() => setSpoolForm(s)} aria-label={`Editar carretel ${s.cor}`}><Pencil size={15} /></button>
                </div>
                <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-ink/10" role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Peso restante">
                  <div className={`h-full rounded-full ${low ? "bg-brand" : "bg-deal"}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-1.5 flex items-baseline justify-between text-sm">
                  <span className={low ? "font-black text-brand" : "font-bold"}>{low && <TriangleAlert size={13} className="mr-1 inline" />}{fmtNum(s.pesoRestanteG)} g <span className="font-normal text-ink/50">de {fmtNum(s.pesoInicialG)} g</span></span>
                  <span className="text-xs text-ink/50">{formatCents(s.custoKgCents)}/kg</span>
                </div>
                {s.ativo && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button type="button" className="btn-outline px-2.5 py-1 text-xs" onClick={() => setMove({ target: { kind: "spool", spool: s }, tipo: "entrada" })}><Plus size={13} /> Entrada</button>
                    <button type="button" className="btn-outline px-2.5 py-1 text-xs" onClick={() => setMove({ target: { kind: "spool", spool: s }, tipo: "ajuste" })}><Scale size={13} /> Ajuste</button>
                    <button type="button" className="btn-outline px-2.5 py-1 text-xs" onClick={() => setMove({ target: { kind: "spool", spool: s }, tipo: "perda" })}><Minus size={13} /> Perda</button>
                    <button type="button" className="btn-outline px-2.5 py-1 text-xs" onClick={() => setHistory({ kind: "spool", spool: s })}><History size={13} /> Histórico</button>
                  </div>
                )}
              </div>
            );
          })}
          {!spools.length && <p className="text-sm text-ink/50">Nenhum carretel com esse filtro.</p>}
        </div>
      )}

      <h2 className="mt-8 text-xl font-black">Insumos</h2>
      {!supplies.length ? (
        <p className="mt-2 text-sm text-ink/60">Argolas, tags NFC, ímãs, embalagens… Cadastre para entrarem no custo e na baixa automática.</p>
      ) : (
        <div className="card mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-cream text-left text-xs uppercase tracking-wide text-ink/50">
              <tr><th className="px-3 py-2">Insumo</th><th className="px-3 py-2 text-right">Em estoque</th><th className="px-3 py-2 text-right">Mínimo</th><th className="px-3 py-2 text-right">Custo unit.</th><th className="px-3 py-2" /></tr>
            </thead>
            <tbody>
              {supplies.map((u) => {
                const low = u.ativo && u.estoqueMinimo > 0 && u.quantidade < u.estoqueMinimo;
                return (
                  <tr key={u.id} className={`border-t border-ink/5 ${u.ativo ? "" : "opacity-60"}`}>
                    <td className="px-3 py-2 font-bold">{u.nome}{!u.ativo && <span className="font-normal text-ink/50"> · inativo</span>}</td>
                    <td className={`px-3 py-2 text-right ${low ? "font-black text-brand" : ""}`}>{low && <TriangleAlert size={13} className="mr-1 inline" />}{fmtNum(u.quantidade, 2)} {u.unidade}</td>
                    <td className="px-3 py-2 text-right text-ink/60">{u.estoqueMinimo ? `${fmtNum(u.estoqueMinimo, 2)} ${u.unidade}` : "—"}</td>
                    <td className="px-3 py-2 text-right">{formatCents(u.custoUnitCents)}</td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        {u.ativo && (["entrada", "ajuste", "perda"] as const).map((t) => (
                          <button key={t} type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => setMove({ target: { kind: "supply", supply: u }, tipo: t })}>{MOVEMENT_LABEL[t]}</button>
                        ))}
                        <button type="button" className="rounded-lg p-1.5 text-ink/40 hover:bg-ink/5" onClick={() => setHistory({ kind: "supply", supply: u })} aria-label={`Histórico de ${u.nome}`}><History size={15} /></button>
                        <button type="button" className="rounded-lg p-1.5 text-ink/40 hover:bg-ink/5" onClick={() => setSupplyForm(u)} aria-label={`Editar ${u.nome}`}><Pencil size={15} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {move && <MovementModal {...move} payers={payers} onClose={() => setMove(null)} onSaved={async () => { setMove(null); await load(); }} />}
      {history && <HistoryModal target={history} onClose={() => setHistory(null)} />}
      {spoolForm && <SpoolForm spool={spoolForm === "novo" ? null : spoolForm} colors={colors} payers={payers} onClose={() => setSpoolForm(null)} onSaved={async () => { setSpoolForm(null); await load(); }} />}
      {supplyForm && <SupplyForm supply={supplyForm === "novo" ? null : supplyForm} payers={payers} onClose={() => setSupplyForm(null)} onSaved={async () => { setSupplyForm(null); await load(); }} />}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
type Payers = { accounts: FinAccount[]; partners: Partner[] };

/** "Quem pagou": conta da empresa ou sócio do bolso (valor "s:<id>"). Vazio = sem conta. */
function PayerSelect({ value, onChange, payers }: { value: string; onChange: (v: string) => void; payers: Payers }) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— não lançar em conta —</option>
      {payers.accounts.length > 0 && (
        <optgroup label="Conta da empresa">
          {payers.accounts.map((a) => <option key={a.id} value={`a:${a.id}`}>{a.name}</option>)}
        </optgroup>
      )}
      {payers.partners.length > 0 && (
        <optgroup label="Sócio pagou do bolso">
          {payers.partners.map((p) => <option key={p.id} value={`s:${p.id}`}>{p.name}</option>)}
        </optgroup>
      )}
    </select>
  );
}
const payerIds = (v: string) => ({ accountId: v.startsWith("a:") ? v.slice(2) : null, partnerId: v.startsWith("s:") ? v.slice(2) : null });

function MovementModal({ target, tipo, payers, onClose, onSaved }: { target: Target; tipo: MovementType; payers: Payers; onClose: () => void; onSaved: () => Promise<void> }) {
  const isSpool = target.kind === "spool";
  const name = isSpool ? `${target.spool.material} ${target.spool.cor}` : target.supply.nome;
  const unit = isSpool ? "g" : target.supply.unidade;
  const have = isSpool ? target.spool.pesoRestanteG : target.supply.quantidade;
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [payer, setPayer] = useState("");
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = parseNum(qty);
  // ajuste: informa quanto TEM agora (balança/contagem); o movimento é a diferença
  const delta = n == null ? null : tipo === "ajuste" ? Math.round((n - have) * 100) / 100 : n;
  const after = delta == null ? null : tipo === "entrada" || tipo === "ajuste" ? have + delta : have - delta;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (delta == null || (tipo === "ajuste" ? delta === 0 : delta <= 0)) return setError(tipo === "ajuste" ? "Informe um valor diferente do atual." : "Informe a quantidade.");
    if (after! < 0) return setError(`Estoque insuficiente: ${name} tem ${fmtNum(have, 2)} ${unit}.`);
    const custo = cost.trim() ? parseMoney(cost) : null;
    if (cost.trim() && custo == null) return setError("Valor pago inválido.");
    setBusy(true);
    try {
      await addMovement({
        tipo,
        ...(isSpool ? { spoolId: target.spool.id } : { supplyId: target.supply.id }),
        quantidade: delta,
        custoCents: tipo === "entrada" ? custo : null,
        motivo: motivo.trim() || null,
        ...(tipo === "entrada" ? payerIds(payer) : {}),
      });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
      setBusy(false);
    }
  }

  return (
    <Modal title={`${MOVEMENT_LABEL[tipo]} — ${name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-ink/60">Em estoque agora: <b>{fmtNum(have, 2)} {unit}</b></p>
        <Field label={tipo === "ajuste" ? `Quanto tem de verdade (${unit}) — ${isSpool ? "pese o carretel sem o tubo" : "conte"}` : `Quantidade (${unit})`}>
          <input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus required />
        </Field>
        {tipo === "entrada" && (
          <>
            <Field label="Valor pago (opcional — vira despesa no financeiro)">
              <input className="input" inputMode="decimal" placeholder="0,00" value={cost} onChange={(e) => setCost(e.target.value)} />
            </Field>
            {cost.trim() && <Field label="Quem pagou"><PayerSelect value={payer} onChange={setPayer} payers={payers} /></Field>}
          </>
        )}
        <Field label="Motivo (opcional)">
          <input className="input" maxLength={300} placeholder={tipo === "perda" ? "Ex.: impressão falhou, carretel úmido" : ""} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        </Field>
        {after != null && <p className={`text-sm font-bold ${after < 0 ? "text-brand" : "text-ink/70"}`}>Fica com {fmtNum(after, 2)} {unit}{tipo === "ajuste" && delta ? ` (${delta > 0 ? "+" : ""}${fmtNum(delta, 2)})` : ""}</p>}
        <ErrorBox error={error} />
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
      </form>
    </Modal>
  );
}

function HistoryModal({ target, onClose }: { target: Target; onClose: () => void }) {
  const [rows, setRows] = useState<StockMovement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unit = target.kind === "spool" ? "g" : target.supply.unidade;
  useEffect(() => {
    loadMovements(target.kind === "spool" ? { spoolId: target.spool.id } : { supplyId: target.supply.id }).then(setRows).catch((e) => setError(e.message));
  }, [target]);
  const sign = (m: StockMovement) => (m.tipo === "entrada" ? m.quantidade : m.tipo === "ajuste" ? m.quantidade : -m.quantidade);
  return (
    <Modal title={`Histórico — ${target.kind === "spool" ? `${target.spool.material} ${target.spool.cor}` : target.supply.nome}`} onClose={onClose} wide>
      <ErrorBox error={error} />
      {!rows ? (
        <p className="text-ink/50">Carregando…</p>
      ) : !rows.length ? (
        <p className="text-ink/50">Sem movimentos.</p>
      ) : (
        <ul className="divide-y divide-ink/5 text-sm">
          {rows.map((m) => (
            <li key={m.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
              <span className="w-28 shrink-0 text-xs text-ink/50">{new Date(m.createdAt).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", dateStyle: "short", timeStyle: "short" })}</span>
              <span className="w-20 font-bold">{MOVEMENT_LABEL[m.tipo]}</span>
              <span className={`w-24 text-right font-black ${sign(m) < 0 ? "text-brand" : "text-deal"}`}>{sign(m) > 0 ? "+" : ""}{fmtNum(sign(m), 2)} {unit}</span>
              <span className="min-w-0 flex-1 truncate text-ink/60">{[m.motivo, m.orderRef && `pedido ${m.orderRef.split(":").slice(1).join(":")}`, m.custoCents != null && formatCents(m.custoCents)].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function SpoolForm({ spool, colors, payers, onClose, onSaved }: { spool: Spool | null; colors: string[]; payers: Payers; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({
    marca: spool?.marca ?? "",
    material: (spool?.material ?? "PLA") as Material,
    cor: spool?.cor ?? "",
    corHex: spool?.corHex ?? "#cccccc",
    pesoInicial: spool ? String(spool.pesoInicialG) : "1000",
    pesoRestante: "",
    custo: spool ? centsToInput(spool.custoTotalCents) : "",
    fornecedor: spool?.fornecedor ?? "",
    compradoEm: spool?.compradoEm ?? todayPV(),
    ativo: spool?.ativo ?? true,
  });
  const [payer, setPayer] = useState(payers.accounts[0] ? `a:${payers.accounts[0].id}` : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.cor.trim()) return setError("Informe a cor.");
    setBusy(true);
    try {
      if (spool) {
        await updateSpool({ ...spool, marca: f.marca.trim(), material: f.material, cor: f.cor.trim(), corHex: f.corHex, fornecedor: f.fornecedor.trim() || null, ativo: f.ativo });
      } else {
        const inicial = parseNum(f.pesoInicial);
        const restante = f.pesoRestante.trim() ? parseNum(f.pesoRestante) : inicial;
        const custo = f.custo.trim() ? parseMoney(f.custo) : 0;
        if (!inicial || inicial <= 0) throw new Error("Peso inicial inválido.");
        if (restante == null || restante <= 0 || restante > inicial) throw new Error("Peso restante tem que ser entre 0 e o peso inicial.");
        if (custo == null) throw new Error("Valor pago inválido.");
        const { accountId, partnerId } = payerIds(payer);
        await registerSpool(
          { marca: f.marca.trim(), material: f.material, cor: f.cor.trim(), corHex: f.corHex, pesoInicialG: inicial, pesoRestanteG: restante, custoTotalCents: custo, fornecedor: f.fornecedor.trim() || null, compradoEm: f.compradoEm },
          custo > 0 ? accountId : null,
          custo > 0 ? partnerId : null,
        );
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
      setBusy(false);
    }
  }

  return (
    <Modal title={spool ? "Editar carretel" : "Novo carretel"} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Cor">
          <input className="input" list="spool-colors" maxLength={40} value={f.cor} onChange={set("cor")} placeholder="Ex.: Preto" required />
          <datalist id="spool-colors">{colors.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Cor na tela">
          <div className="flex gap-2">
            <input type="color" className="h-10 w-12 cursor-pointer rounded-lg border border-ink/10 bg-surface" value={f.corHex} onChange={set("corHex")} aria-label="Escolher cor" />
            <input className="input" value={f.corHex} onChange={set("corHex")} pattern="#[0-9a-fA-F]{6}" />
          </div>
        </Field>
        <Field label="Material">
          <select className="input" value={f.material} onChange={set("material")}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</select>
        </Field>
        <Field label="Marca"><input className="input" maxLength={60} value={f.marca} onChange={set("marca")} placeholder="Ex.: Voolt3D" /></Field>
        {!spool && (
          <>
            <Field label="Peso do carretel novo (g)"><input className="input" inputMode="decimal" value={f.pesoInicial} onChange={set("pesoInicial")} required /></Field>
            <Field label="Peso restante (g) — se já foi usado"><input className="input" inputMode="decimal" placeholder={f.pesoInicial} value={f.pesoRestante} onChange={set("pesoRestante")} /></Field>
            <Field label="Valor pago no carretel"><input className="input" inputMode="decimal" placeholder="0,00" value={f.custo} onChange={set("custo")} /></Field>
            <Field label="Comprado em"><input className="input" type="date" value={f.compradoEm} onChange={set("compradoEm")} /></Field>
            {f.custo.trim() && <Field label="Quem pagou (vira despesa em Filamento)" className="sm:col-span-2"><PayerSelect value={payer} onChange={setPayer} payers={payers} /></Field>}
          </>
        )}
        <Field label="Fornecedor" className={spool ? "" : "sm:col-span-2"}><input className="input" maxLength={80} value={f.fornecedor} onChange={set("fornecedor")} /></Field>
        {spool && (
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-bold">
            <input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> Ativo (acabou? desmarque)
          </label>
        )}
        {spool && <p className="text-xs text-ink/50 sm:col-span-2">O peso só muda por movimento (entrada, ajuste, perda ou baixa de produção), para o histórico fechar.</p>}
        <div className="sm:col-span-2"><ErrorBox error={error} /></div>
        <button className="btn-primary sm:col-span-2" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
      </form>
    </Modal>
  );
}

function SupplyForm({ supply, payers, onClose, onSaved }: { supply: Supply | null; payers: Payers; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({
    nome: supply?.nome ?? "",
    unidade: supply?.unidade ?? "un",
    custo: supply ? (supply.custoUnitCents / 100).toLocaleString("pt-BR", { maximumFractionDigits: 4 }) : "",
    minimo: supply ? String(supply.estoqueMinimo) : "0",
    ativo: supply?.ativo ?? true,
    qtd: "",
    pago: "",
  });
  const [payer, setPayer] = useState(payers.accounts[0] ? `a:${payers.accounts[0].id}` : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const custoUnit = parseNum(f.custo) ?? 0;
    const minimo = parseNum(f.minimo) ?? 0;
    const qtd = parseNum(f.qtd) ?? 0;
    const pago = f.pago.trim() ? parseMoney(f.pago) : null;
    if (!f.nome.trim()) return setError("Informe o nome.");
    if (custoUnit < 0 || minimo < 0 || qtd < 0) return setError("Valores não podem ser negativos.");
    setBusy(true);
    try {
      await saveSupply(
        { id: supply?.id ?? "", nome: f.nome, unidade: f.unidade, quantidade: supply?.quantidade ?? 0, custoUnitCents: Math.round(custoUnit * 10000) / 100, estoqueMinimo: minimo, ativo: f.ativo },
        !supply,
        supply ? undefined : { quantidade: qtd, custoCents: pago, ...payerIds(pago ? payer : "") },
      );
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
      setBusy(false);
    }
  }

  return (
    <Modal title={supply ? "Editar insumo" : "Novo insumo"} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome" className="sm:col-span-2"><input className="input" maxLength={80} value={f.nome} onChange={set("nome")} placeholder="Ex.: Argola de chaveiro" required /></Field>
        <Field label="Unidade"><input className="input" maxLength={12} value={f.unidade} onChange={set("unidade")} placeholder="un, m, ml…" /></Field>
        <Field label="Custo por unidade (R$)"><input className="input" inputMode="decimal" value={f.custo} onChange={set("custo")} placeholder="0,30" /></Field>
        <Field label="Estoque mínimo (alerta)"><input className="input" inputMode="decimal" value={f.minimo} onChange={set("minimo")} /></Field>
        {supply ? (
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-bold"><input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> Ativo</label>
        ) : (
          <>
            <Field label="Quantidade em estoque"><input className="input" inputMode="decimal" value={f.qtd} onChange={set("qtd")} placeholder="0" /></Field>
            <Field label="Valor pago (opcional)"><input className="input" inputMode="decimal" value={f.pago} onChange={set("pago")} placeholder="0,00" /></Field>
            {f.pago.trim() && <Field label="Quem pagou (vira despesa em Insumos)"><PayerSelect value={payer} onChange={setPayer} payers={payers} /></Field>}
          </>
        )}
        <div className="sm:col-span-2"><ErrorBox error={error} /></div>
        <button className="btn-primary sm:col-span-2" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button>
      </form>
    </Modal>
  );
}
