/**
 * Registro de peça (/registro) e origem do cliente (014). As telas não sabem qual backend está ativo.
 * - Supabase: register_optin() (anon, com limite por IP); leitura/cancelamento só admin.
 * - Local: localStorage.
 */
import { supabase } from "./supabase";

export type OptinOrigin = "shopee" | "mercadolivre" | "tiktok" | "outro";
export const OPTIN_ORIGIN_LABEL: Record<OptinOrigin, string> = {
  shopee: "Shopee",
  mercadolivre: "Mercado Livre",
  tiktok: "TikTok",
  outro: "Outro",
};

/** De onde veio o cliente (pedidos e vendas manuais). */
export type CustomerOrigin = "instagram" | "grupo_whatsapp" | "indicacao" | "qr_cartao" | "shopee" | "mercadolivre" | "tiktok" | "site" | "outro";
export const CUSTOMER_ORIGIN_LABEL: Record<CustomerOrigin, string> = {
  instagram: "Instagram",
  grupo_whatsapp: "Grupo de WhatsApp",
  indicacao: "Indicação",
  qr_cartao: "QR do cartão (registro)",
  shopee: "Shopee",
  mercadolivre: "Mercado Livre",
  tiktok: "TikTok",
  site: "Achou o site",
  outro: "Outro",
};

/** Texto exato do aceite (vai gravado junto com o registro, como prova). Mudou o texto, os registros novos guardam o novo. */
export const CONSENT_TEXT = "Aceito receber da Alinaka cuidados, novidades e ofertas pelo WhatsApp. Posso cancelar quando quiser.";

export interface Optin {
  id: string;
  nome: string;
  whatsapp: string;
  origem: OptinOrigin;
  produto: string | null;
  consentimentoEm: string;
  canceladoEm: string | null;
}

/** DDD + número, sem o 55 (igual a orders.customer.phone). */
export function normalizePhone(v: string | null | undefined): string {
  const d = (v ?? "").replace(/\D/g, "");
  return (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d;
}

const LOCAL_KEY = "alinaka-optins-local";
const readLocal = (): Optin[] => {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]");
  } catch {
    return [];
  }
};

export interface OptinInput {
  nome: string;
  whatsapp: string;
  origem: OptinOrigin;
  produto: string;
}

export async function registerOptin(input: OptinInput): Promise<void> {
  const phone = normalizePhone(input.whatsapp);
  if (!/^\d{10,11}$/.test(phone)) throw new Error("WhatsApp inválido: use DDD + número.");
  if (!input.nome.trim()) throw new Error("Informe seu nome.");
  if (!supabase) {
    const list = readLocal().filter((o) => o.whatsapp !== phone);
    list.unshift({
      id: crypto.randomUUID(),
      nome: input.nome.trim().slice(0, 120),
      whatsapp: phone,
      origem: input.origem,
      produto: input.produto.trim().slice(0, 160) || null,
      consentimentoEm: new Date().toISOString(),
      canceladoEm: null,
    });
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
    return;
  }
  const { error } = await supabase.rpc("register_optin", {
    p_nome: input.nome,
    p_whatsapp: phone,
    p_origem: input.origem,
    p_produto: input.produto,
    p_consent: true,
    p_consent_text: CONSENT_TEXT,
  });
  if (error) {
    // Mensagens da função já vêm em português; o resto vira genérica
    throw new Error(/register_optin|schema cache/i.test(error.message) ? "O registro está fora do ar agora. Fale com a gente no WhatsApp." : error.message);
  }
}

export async function loadOptins(): Promise<Optin[]> {
  if (!supabase) return readLocal();
  const { data, error } = await supabase.from("customers_optin").select("id,nome,whatsapp,origem,produto,consentimento_em,cancelado_em").order("consentimento_em", { ascending: false });
  if (error) throw new Error(/customers_optin/.test(error.message) && /does not exist|schema cache/i.test(error.message) ? "Rode a migration 014_registro_clientes.sql no Supabase." : error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    nome: r.nome,
    whatsapp: r.whatsapp,
    origem: r.origem,
    produto: r.produto,
    consentimentoEm: r.consentimento_em,
    canceladoEm: r.cancelado_em,
  }));
}

/** Cliente pediu para sair: para de receber (o registro fica, com a data do cancelamento). */
export async function setOptinCancelled(o: Optin, cancelled: boolean): Promise<void> {
  const at = cancelled ? new Date().toISOString() : null;
  if (!supabase) {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(readLocal().map((x) => (x.id === o.id ? { ...x, canceladoEm: at } : x))));
    return;
  }
  const { error } = await supabase.from("customers_optin").update({ cancelado_em: at }).eq("id", o.id);
  if (error) throw new Error(error.message);
}

/** Pedido de exclusão (LGPD): apaga o registro. */
export async function deleteOptin(o: Optin): Promise<void> {
  if (!supabase) {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(readLocal().filter((x) => x.id !== o.id)));
    return;
  }
  const { error } = await supabase.from("customers_optin").delete().eq("id", o.id);
  if (error) throw new Error(error.message);
}

/**
 * Registrados que compraram DEPOIS do registro pelo site ou direto/WhatsApp (cruzando pelo WhatsApp).
 * `sales`: pedidos da central (canal, telefone, data, pagamento).
 */
export function boughtAfter(
  optins: Optin[],
  sales: { channel: string; buyerPhone: string | null; soldAt: string; paymentStatus: string }[],
): Set<string> {
  const byPhone = new Map<string, number[]>();
  for (const s of sales) {
    if (!["site", "direto", "b2b"].includes(s.channel) || s.paymentStatus !== "paga") continue;
    const p = normalizePhone(s.buyerPhone);
    if (p.length < 10) continue;
    byPhone.set(p, [...(byPhone.get(p) ?? []), new Date(s.soldAt).getTime()]);
  }
  const out = new Set<string>();
  for (const o of optins) {
    const t = new Date(o.consentimentoEm).getTime();
    if (byPhone.get(o.whatsapp)?.some((x) => x > t)) out.add(o.id);
  }
  return out;
}
