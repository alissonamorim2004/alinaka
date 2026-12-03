/**
 * Dinheiro em centavos e datas no fuso de Vilhena (America/Porto_Velho, UTC−4, sem horário de verão).
 * Nada de somar reais em ponto flutuante: tudo vira inteiro antes da conta.
 */
import { formatBRL } from "../format";

export const TZ = "America/Porto_Velho";

/** Reais (número ou string do Postgres) → centavos inteiros. */
export const toCents = (reais: number | string | null | undefined): number => Math.round(Number(reais ?? 0) * 100);

/** Centavos → reais, para gravar no banco (numeric(12,2)). */
export const fromCents = (cents: number): number => Math.round(cents) / 100;

export const formatCents = (cents: number): string => formatBRL(cents / 100);

/**
 * Lê um valor digitado ou vindo de planilha: "1.234,56", "1234.56", "R$ -12,30", "(45,00)", "12,3-".
 * Retorna centavos (com sinal) ou null se não der para entender.
 */
export function parseMoney(input: string): number | null {
  let s = input.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/R\$|\s/gi, "");
  if (s.endsWith("-")) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s)) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let normalized: string;
  if (lastComma > lastDot) {
    // vírgula é o decimal (padrão BR): pontos são milhar
    normalized = s.replace(/\./g, "").replace(",", ".");
  } else if (lastDot > lastComma) {
    const decimals = s.length - lastDot - 1;
    // "1.234" sem vírgula: com 3 casas depois do ponto é milhar; senão é decimal
    normalized = lastComma === -1 && decimals === 3 && s.split(".").length >= 2 ? s.replace(/\./g, "") : s.replace(/,/g, "");
  } else normalized = s;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  const cents = Math.round(n * 100);
  return negative ? -cents : cents;
}

/** Centavos → texto para o campo de valor ("1234,50"). */
export const centsToInput = (cents: number): string => (cents / 100).toFixed(2).replace(".", ",");

// ---------------------------------------------------------------------------------------------
// Datas
// ---------------------------------------------------------------------------------------------

const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** Hoje em Vilhena, YYYY-MM-DD. */
export const todayPV = (): string => ymd.format(new Date());

/** Dia (YYYY-MM-DD) de um instante (ISO), no fuso de Vilhena. */
export const dayOf = (iso: string): string => ymd.format(new Date(iso));

const parts = (d: string) => d.split("-").map(Number) as [number, number, number];

export const lastDayOfMonth = (year: number, month1: number): number => new Date(Date.UTC(year, month1, 0)).getUTCDate();

/** Soma dias a uma data YYYY-MM-DD (aritmética em UTC, sem fuso). */
export function addDays(d: string, n: number): string {
  const [y, m, day] = parts(d);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

/** Primeiro dia do mês de d, deslocado em n meses. */
export function monthStart(d: string, n = 0): string {
  const [y, m] = parts(d);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}

export function monthEnd(d: string, n = 0): string {
  const start = monthStart(d, n);
  const [y, m] = parts(start);
  return `${start.slice(0, 8)}${String(lastDayOfMonth(y, m)).padStart(2, "0")}`;
}

/** "2026-12" */
export const monthKey = (d: string) => d.slice(0, 7);

const monthFmt = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" });
/** "dez/26" */
export const monthLabel = (key: string) => monthFmt.format(new Date(`${key}-01T12:00:00Z`)).replace(". de ", "/").replace(" de ", "/").replace(".", "");

/** "02/12/2026" */
export const formatDay = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");

/** Lê "dd/mm/aaaa", "dd/mm/aa", "aaaa-mm-dd" ou "dd-mm-aaaa" (opcionalmente com hora) → YYYY-MM-DD. */
export function parseDay(input: string): string | null {
  const s = input.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (r) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s))) {
    [d, m, y] = [+r[1], +r[2], +r[3]];
    if (y < 100) y += 2000;
  } else return null;
  if (m < 1 || m > 12 || d < 1 || d > lastDayOfMonth(y, m)) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
