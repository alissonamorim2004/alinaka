import { FileUp, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { importTransactions } from "../../../lib/finance/api";
import { detectDelimiter, parseCsv, parseTxKind, readTextFile, sha256Hex } from "../../../lib/finance/csv";
import { formatCents, formatDay, parseDay, parseMoney } from "../../../lib/finance/money";
import { CHANNEL_LABEL, type Channel, type TxInput } from "../../../lib/finance/types";
import { ErrorBox, Field, type FinanceProps } from "./ui";

interface Mapping {
  date: number;
  description: number;
  amount: number;
  /** -1 = pelo sinal do valor (negativo = despesa) */
  kind: number;
}

interface ParsedRow {
  line: number;
  raw: string[];
  date: string | null;
  description: string;
  cents: number | null;
  type: "receita" | "despesa" | null;
  error: string | null;
}

/** Adivinha as colunas pelo nome do cabeçalho. */
function guessMapping(header: string[]): Mapping {
  const norm = header.map((h) => h.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""));
  const find = (re: RegExp, fallback: number) => {
    const i = norm.findIndex((h) => re.test(h));
    return i >= 0 ? i : fallback;
  };
  return {
    date: find(/data|date/, 0),
    description: find(/descri|historico|lancamento|memo|detalhe/, Math.min(1, header.length - 1)),
    amount: find(/valor|amount|quantia|montante/, Math.min(2, header.length - 1)),
    kind: norm.findIndex((h) => /^tipo|natureza|d\/c|c\/d|credito\/debito/.test(h)),
  };
}

export default function ImportCsv({ data, reload }: FinanceProps) {
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [map, setMap] = useState<Mapping>({ date: 0, description: 1, amount: 2, kind: -1 });
  const [accountId, setAccountId] = useState(data.accounts.find((a) => a.active)?.id ?? "");
  const [channel, setChannel] = useState<Channel | "">("");
  const [catIn, setCatIn] = useState("");
  const [catOut, setCatOut] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setResult(null);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("Arquivo muito grande (máx. 5 MB).");
      const text = await readTextFile(file);
      const parsed = parseCsv(text, detectDelimiter(text));
      if (parsed.length < 1) throw new Error("Não encontrei linhas nesse arquivo.");
      setFileName(file.name);
      setRows(parsed);
      // cabeçalho = primeira linha sem nenhuma data
      setHasHeader(parsed.length > 1 && !parsed[0].some((c) => parseDay(c) != null));
      setMap(guessMapping(parsed[0]));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o arquivo. Salve como CSV.");
    }
  }

  const header = hasHeader ? rows[0] ?? [] : (rows[0] ?? []).map((_, i) => `Coluna ${i + 1}`);
  const body = hasHeader ? rows.slice(1) : rows;

  const parsed: ParsedRow[] = useMemo(
    () =>
      body.map((r, i) => {
        const date = parseDay(r[map.date] ?? "");
        const signedCents = parseMoney(r[map.amount] ?? "");
        let type: ParsedRow["type"] = null;
        if (map.kind >= 0) type = parseTxKind(r[map.kind] ?? "") ?? (signedCents != null && signedCents < 0 ? "despesa" : null);
        else if (signedCents != null) type = signedCents < 0 ? "despesa" : "receita";
        const description = (r[map.description] ?? "").slice(0, 300);
        const error = !date ? "data inválida" : signedCents == null || signedCents === 0 ? "valor inválido" : !type ? "tipo não reconhecido" : null;
        return { line: i + 1 + (hasHeader ? 1 : 0), raw: r, date, description, cents: signedCents == null ? null : Math.abs(signedCents), type, error };
      }),
    [body, map, hasHeader],
  );
  const valid = parsed.filter((p) => !p.error);
  const totalIn = valid.filter((p) => p.type === "receita").reduce((s, p) => s + p.cents!, 0);
  const totalOut = valid.filter((p) => p.type === "despesa").reduce((s, p) => s + p.cents!, 0);

  async function doImport() {
    if (!accountId) return setError("Escolha a conta do extrato.");
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      // external_id = hash(conta + linha original + nº da repetição): reimportar o mesmo arquivo não duplica,
      // e duas linhas idênticas no mesmo extrato (dois cafés de R$ 5 no dia) continuam sendo duas.
      const seen = new Map<string, number>();
      const items: TxInput[] = [];
      for (const p of valid) {
        const key = p.raw.join("\u001f");
        const n = (seen.get(key) ?? 0) + 1;
        seen.set(key, n);
        items.push({
          date: p.date!,
          type: p.type!,
          status: "realizado",
          dueDate: null,
          amountCents: p.cents!,
          accountId,
          toAccountId: null,
          categoryId: (p.type === "receita" ? catIn : catOut) || null,
          partnerId: null,
          paidByPartnerPersonal: false,
          description: p.description,
          channel: p.type === "receita" && channel ? channel : null,
          orderRef: null,
          source: "import_csv",
          externalId: await sha256Hex(`${accountId}|${key}|${n}`),
          recurrenceId: null,
          attachmentPath: null,
        });
      }
      const { inserted, skipped } = await importTransactions(items);
      await reload();
      setResult(`${inserted} ${inserted === 1 ? "lançamento importado" : "lançamentos importados"}${skipped ? `, ${skipped} já existiam (ignorados)` : ""}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao importar.");
    } finally {
      setBusy(false);
    }
  }

  const colSelect = (label: string, value: number, onChange: (v: number) => void, optional = false) => (
    <Field label={label}>
      <select className="input py-2 text-sm" value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {optional && <option value={-1}>Pelo sinal do valor (negativo = despesa)</option>}
        {header.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}
      </select>
    </Field>
  );

  return (
    <section className="pt-4">
      <div className="card p-5">
        <h2 className="text-xl font-black">Importar planilha (CSV)</h2>
        <p className="mt-1 text-sm text-ink/60">
          Extrato do banco, do Mercado Pago ou planilha antiga. No Excel/Google Planilhas: Arquivo → Salvar como → CSV.
          Pode importar o mesmo arquivo de novo: o que já entrou é ignorado.
        </p>
        <label className="btn-outline mt-4 cursor-pointer">
          <FileUp size={16} /> {fileName || "Escolher arquivo .csv"}
          <input type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
      </div>
      <ErrorBox error={error} />
      {result && <p className="mt-4 rounded-xl bg-emerald-50 p-3 font-bold text-emerald-800">{result}</p>}

      {rows.length > 0 && (
        <>
          <div className="card mt-4 grid gap-3 p-5 md:grid-cols-4">
            <label className="flex items-center gap-2 font-bold md:col-span-4">
              <input type="checkbox" className="h-5 w-5 accent-brand" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} /> A primeira linha é o cabeçalho
            </label>
            {colSelect("Coluna da data", map.date, (v) => setMap({ ...map, date: v }))}
            {colSelect("Coluna da descrição", map.description, (v) => setMap({ ...map, description: v }))}
            {colSelect("Coluna do valor", map.amount, (v) => setMap({ ...map, amount: v }))}
            {colSelect("Coluna do tipo", map.kind, (v) => setMap({ ...map, kind: v }), true)}
            <Field label="Conta do extrato">
              <select className="input py-2 text-sm" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Escolha…</option>
                {data.accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
            <Field label="Canal das receitas (opcional)">
              <select className="input py-2 text-sm" value={channel} onChange={(e) => setChannel(e.target.value as Channel | "")}>
                <option value="">—</option>
                {(Object.keys(CHANNEL_LABEL) as Channel[]).filter((c) => c !== "site").map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
              </select>
            </Field>
            <Field label="Categoria das receitas (opcional)">
              <select className="input py-2 text-sm" value={catIn} onChange={(e) => setCatIn(e.target.value)}>
                <option value="">Sem categoria</option>
                {data.categories.filter((c) => c.kind === "receita" && c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Categoria das despesas (opcional)">
              <select className="input py-2 text-sm" value={catOut} onChange={(e) => setCatOut(e.target.value)}>
                <option value="">Sem categoria</option>
                {data.categories.filter((c) => c.kind !== "receita" && c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          </div>

          <div className="card mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-ink/10 text-left text-xs uppercase tracking-wide text-ink/50">
                <tr><th className="px-3 py-2">Linha</th><th className="px-3 py-2">Data</th><th className="px-3 py-2">Descrição</th><th className="px-3 py-2">Tipo</th><th className="px-3 py-2 text-right">Valor</th><th className="px-3 py-2"></th></tr>
              </thead>
              <tbody>
                {parsed.slice(0, 50).map((p) => (
                  <tr key={p.line} className={`border-b border-ink/5 ${p.error ? "bg-brand-soft/50" : ""}`}>
                    <td className="px-3 py-1.5 text-ink/40">{p.line}</td>
                    <td className="px-3 py-1.5">{formatDay(p.date)}</td>
                    <td className="max-w-xs truncate px-3 py-1.5">{p.description}</td>
                    <td className="px-3 py-1.5">{p.type === "receita" ? "Receita" : p.type === "despesa" ? "Despesa" : ""}</td>
                    <td className="px-3 py-1.5 text-right font-bold">{p.cents != null ? formatCents(p.cents) : ""}</td>
                    <td className="px-3 py-1.5 text-xs font-bold text-brand">{p.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {parsed.length > 50 && <p className="p-3 text-xs text-ink/50">Mostrando 50 de {parsed.length} linhas.</p>}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p className="mr-auto text-sm text-ink/70">
              {valid.length} de {parsed.length} linhas prontas · receitas {formatCents(totalIn)} · despesas {formatCents(totalOut)}
              {parsed.length - valid.length > 0 && <span className="font-bold text-brand"> · {parsed.length - valid.length} com problema (não entram)</span>}
            </p>
            <button className="btn-primary" disabled={busy || !valid.length || !accountId} onClick={doImport}>
              <Upload size={16} /> {busy ? "Importando…" : `Importar ${valid.length} lançamentos`}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
