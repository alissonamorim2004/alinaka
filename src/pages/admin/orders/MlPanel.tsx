/** Conexão com o Mercado Livre: conectar (OAuth) e primeira carga dos últimos 60 dias. Só com Supabase. */
import { Link2, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { mlBackfill, mlConnectUrl, mlConnection, type BackfillResult, type MlConnection } from "../../../lib/orders/api";

const RETURN_MSG: Record<string, { ok: boolean; text: string }> = {
  conectado: { ok: true, text: "Conta do Mercado Livre conectada. Os pedidos novos entram sozinhos; use “Importar últimos 60 dias” para trazer os antigos." },
  erro: { ok: false, text: "Não foi possível conectar o Mercado Livre. Tente de novo; se repetir, confira o app no DevCenter." },
  "nao-configurado": { ok: false, text: "O servidor ainda não tem as credenciais do app do Mercado Livre (secrets ML_*)." },
};

export default function MlPanel({ onImported }: { onImported: () => Promise<void> }) {
  const [conn, setConn] = useState<MlConnection | null | undefined>(undefined);
  const [busy, setBusy] = useState<"conectar" | "importar" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BackfillResult | null>(null);
  const [returnMsg] = useState(() => RETURN_MSG[new URLSearchParams(window.location.search).get("ml") ?? ""]);

  useEffect(() => {
    if (returnMsg) window.history.replaceState(null, "", window.location.pathname); // tira o ?ml= da barra
    mlConnection().then(setConn).catch((e) => { setConn(null); setError(e.message); });
  }, [returnMsg]);

  async function connect() {
    setBusy("conectar");
    setError(null);
    try {
      window.location.href = await mlConnectUrl();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao conectar");
      setBusy(null);
    }
  }

  async function backfill() {
    setBusy("importar");
    setError(null);
    setResult(null);
    try {
      setResult(await mlBackfill(60));
      await onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao importar");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card mt-4 flex flex-wrap items-center gap-3 p-4">
      <span className="rounded bg-[#ffe600] px-2 py-1 text-xs font-black text-[#2d3277]">MERCADO LIVRE</span>
      <p className="mr-auto min-w-0 text-sm">
        {conn === undefined ? "Verificando conexão…" : conn ? <>Conectado como <b>{conn.nickname ?? conn.userId}</b>. Pedidos novos entram sozinhos.</> : "Não conectado."}
      </p>
      {conn ? (
        <button type="button" className="btn-outline py-2 text-sm" onClick={backfill} disabled={busy !== null}>
          <RefreshCw size={15} className={busy === "importar" ? "animate-spin" : ""} /> {busy === "importar" ? "Importando…" : "Importar últimos 60 dias"}
        </button>
      ) : (
        conn === null && (
          <button type="button" className="btn-outline py-2 text-sm" onClick={connect} disabled={busy !== null}>
            <Link2 size={15} /> {busy === "conectar" ? "Abrindo…" : "Conectar Mercado Livre"}
          </button>
        )
      )}
      {returnMsg && <p className={`w-full text-sm font-bold ${returnMsg.ok ? "text-deal" : "text-brand"}`}>{returnMsg.text}</p>}
      {error && <p className="w-full text-sm font-bold text-brand">{error}</p>}
      {result && (
        <p className="w-full text-sm text-ink/70">
          {result.found} pedidos encontrados, {result.saved} gravados{result.errors.length ? `, ${result.errors.length} com erro` : ""}.
          {result.truncated && ` O período tem ${result.total} pedidos; vieram os ${result.found} mais recentes.`}
        </p>
      )}
    </div>
  );
}
