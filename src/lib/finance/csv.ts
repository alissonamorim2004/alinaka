/**
 * CSV de extratos/planilhas: leitura tolerante (; , ou tab, aspas, UTF-8 ou Latin-1 do Excel) e exportação
 * no formato que o Excel brasileiro abre direto (; e BOM).
 */

/** Lê o arquivo como texto. Se não for UTF-8 válido (planilha salva no Excel), relê como Windows-1252. */
export async function readTextFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

export function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 10).join("\n");
  const count = (d: string) => sample.split(d).length - 1;
  return [";", "\t", ","].sort((a, b) => count(b) - count(a))[0];
}

/** Linhas do CSV, já separadas em colunas. Linhas vazias são descartadas. */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

export async function sha256Hex(s: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const escapeCell = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Monta o CSV (separador ;) e baixa o arquivo. */
export function downloadCsv(filename: string, rows: string[][]) {
  const text = "﻿" + rows.map((r) => r.map(escapeCell).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "receita"/"despesa" a partir do texto da coluna tipo (Crédito, Débito, Entrada, Saída, C, D, +, −...). */
export function parseTxKind(v: string): "receita" | "despesa" | null {
  const s = v.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (!s) return null;
  if (/recebid|credito|entrada|receita|deposito|estorno/.test(s)) return "receita";
  if (/enviad|debito|saida|despesa|pagamento|pago|compra|tarifa/.test(s)) return "despesa";
  if (/^(c|e|r|\+)$/.test(s)) return "receita";
  if (/^(d|s|-)$/.test(s)) return "despesa";
  return null;
}
