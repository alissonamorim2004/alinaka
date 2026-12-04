/**
 * /painel/clientes — quem registrou a peça pelo QR do cartão (/registro) e aceitou contato pelo WhatsApp.
 * Filtro por origem, busca, "comprou depois" (cruzando o WhatsApp com os pedidos do site/diretos) e exportar CSV.
 */
import { Download, MessageCircle, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { downloadCsv } from "../../../lib/finance/csv";
import { todayPV } from "../../../lib/finance/money";
import { formatPhone } from "../../../lib/format";
import { loadCentral } from "../../../lib/orders/api";
import type { CentralOrder } from "../../../lib/orders/types";
import { boughtAfter, deleteOptin, loadOptins, OPTIN_ORIGIN_LABEL, setOptinCancelled, type Optin, type OptinOrigin } from "../../../lib/optin";
import { ConfirmButton, ErrorBox, StatCard } from "../finance/ui";

const ORIGINS = Object.keys(OPTIN_ORIGIN_LABEL) as OptinOrigin[];
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Porto_Velho" });

export default function CustomersAdmin() {
  const [list, setList] = useState<Optin[]>([]);
  const [orders, setOrders] = useState<CentralOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [origem, setOrigem] = useState<OptinOrigin | "todas">("todas");
  const [q, setQ] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [o, c] = await Promise.all([loadOptins(), loadCentral().catch(() => [] as CentralOrder[])]);
      setList(o);
      setOrders(c);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const bought = useMemo(() => boughtAfter(list, orders), [list, orders]);
  const active = list.filter((o) => !o.canceladoEm);
  const visible = list.filter((o) => {
    if (!showCancelled && o.canceladoEm) return false;
    if (origem !== "todas" && o.origem !== origem) return false;
    const t = q.trim().toLowerCase();
    if (!t) return true;
    const d = t.replace(/\D/g, "");
    return o.nome.toLowerCase().includes(t) || (o.produto ?? "").toLowerCase().includes(t) || (d.length >= 4 && o.whatsapp.includes(d));
  });

  function exportCsv() {
    const rows = [
      ["nome", "whatsapp", "origem", "produto", "registrado_em", "cancelado_em", "comprou_depois"],
      ...visible.map((o) => [o.nome, `55${o.whatsapp}`, OPTIN_ORIGIN_LABEL[o.origem], o.produto ?? "", fmtDate(o.consentimentoEm), o.canceladoEm ? fmtDate(o.canceladoEm) : "", bought.has(o.id) ? "sim" : "não"]),
    ];
    downloadCsv(`alinaka-clientes-${origem}-${todayPV()}.csv`, rows);
  }

  return (
    <section className="pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-black">Clientes</h1>
        <a href="/registro" target="_blank" rel="noreferrer" className="btn-outline py-2">Ver página do QR</a>
        <button className="btn-primary py-2" onClick={exportCsv} disabled={!visible.length}><Download size={16} /> Exportar CSV</button>
      </div>
      <p className="mt-1 text-sm text-ink/60">
        Quem registrou a peça em <b>/registro</b> (QR do cartão nas embalagens) e aceitou contato pelo WhatsApp. Cancelados não entram na exportação padrão.
      </p>
      <ErrorBox error={error} />

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Registrados" text={String(active.length)} hint={`${bought.size} compraram depois`} />
        {ORIGINS.map((o) => {
          const of = active.filter((x) => x.origem === o);
          return <StatCard key={o} label={OPTIN_ORIGIN_LABEL[o]} text={String(of.length)} hint={`${of.filter((x) => bought.has(x.id)).length} compraram depois`} />;
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-60">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40" />
          <input className="input py-2 pl-9" placeholder="Buscar nome, produto ou WhatsApp" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar clientes" />
        </label>
        {(["todas", ...ORIGINS] as const).map((o) => (
          <button key={o} type="button" onClick={() => setOrigem(o)}
            className={`rounded-full px-3 py-1.5 text-sm font-extrabold ${origem === o ? "bg-ink text-on-ink" : "bg-surface text-ink/60 ring-1 ring-ink/5"}`}>
            {o === "todas" ? "Todas" : OPTIN_ORIGIN_LABEL[o]}
          </button>
        ))}
        <label className="flex items-center gap-2 text-sm font-bold text-ink/60">
          <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Mostrar cancelados
        </label>
      </div>

      {loading ? (
        <p className="mt-6 text-ink/50">Carregando…</p>
      ) : !list.length ? (
        <div className="card mt-4 p-8 text-center">
          <p className="text-lg font-black">Ninguém registrado ainda</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink/60">Imprima o QR de <b>{window.location.origin}/registro</b> no cartão de agradecimento das embalagens.</p>
        </div>
      ) : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-cream text-left text-xs uppercase tracking-wide text-ink/50">
              <tr><th className="px-3 py-2">Nome</th><th className="px-3 py-2">WhatsApp</th><th className="px-3 py-2">Origem</th><th className="px-3 py-2">Comprou</th><th className="px-3 py-2">Registro</th><th className="px-3 py-2">Situação</th><th className="px-3 py-2" /></tr>
            </thead>
            <tbody>
              {visible.map((o) => (
                <tr key={o.id} data-optin={o.whatsapp} className={`border-t border-ink/5 ${o.canceladoEm ? "opacity-60" : ""}`}>
                  <td className="px-3 py-2 font-bold">{o.nome}</td>
                  <td className="px-3 py-2">
                    <a href={`https://wa.me/55${o.whatsapp}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-brand">
                      <MessageCircle size={14} /> {formatPhone(o.whatsapp)}
                    </a>
                  </td>
                  <td className="px-3 py-2">{OPTIN_ORIGIN_LABEL[o.origem]}</td>
                  <td className="max-w-56 px-3 py-2">
                    <span className="block truncate">{o.produto || "—"}</span>
                    {bought.has(o.id) && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800">COMPROU DEPOIS</span>}
                  </td>
                  <td className="px-3 py-2">{fmtDate(o.consentimentoEm)}</td>
                  <td className="px-3 py-2">{o.canceladoEm ? `Cancelou em ${fmtDate(o.canceladoEm)}` : "Aceita contato"}</td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      {/* voltar a receber só com aceite novo: a pessoa registra de novo em /registro */}
                      {!o.canceladoEm && (
                        <button type="button" className="btn-outline px-2 py-1 text-xs"
                          onClick={async () => { try { await setOptinCancelled(o, true); await load(); } catch (e) { setError(e instanceof Error ? e.message : "Erro"); } }}>
                          Pediu para sair
                        </button>
                      )}
                      <ConfirmButton className="rounded-lg p-1.5 text-ink/40 hover:text-brand" confirmText="Apagar dados?"
                        onConfirm={async () => { try { await deleteOptin(o); await load(); } catch (e) { setError(e instanceof Error ? e.message : "Erro"); } }}>
                        <Trash2 size={15} />
                      </ConfirmButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length && <p className="p-4 text-sm text-ink/50">Ninguém com esse filtro.</p>}
        </div>
      )}
    </section>
  );
}
