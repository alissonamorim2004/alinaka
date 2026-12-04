/**
 * Tipos do módulo financeiro (espelho das tabelas da 011_financeiro.sql).
 * Valores em CENTAVOS (inteiros) em todo o front; a conversão para reais acontece só na borda (api.ts).
 * Datas "dia" são strings YYYY-MM-DD no fuso America/Porto_Velho.
 */

export type TxType = "receita" | "despesa" | "transferencia" | "aporte" | "retirada";
export type TxStatus = "previsto" | "realizado";
export type AccountKind = "banco" | "carteira_mp" | "saldo_mercadolivre" | "saldo_shopee" | "saldo_tiktok" | "dinheiro" | "outro";
export type CategoryKind = "receita" | "despesa_operacional" | "custo_produto" | "investimento" | "imposto";
export type Channel = "site" | "mercadolivre" | "shopee" | "tiktok" | "direto" | "b2b" | "outro";
export type TxSource = "manual" | "site" | "import_csv" | "mercadolivre" | "shopee" | "tiktok";
export type SaleStatus = "pendente" | "paga" | "cancelada" | "reembolsada";
/** Status de PRODUÇÃO da venda (central de pedidos, 012). O status acima é o do PAGAMENTO. */
export type FulfillmentStatus = "novo" | "em_producao" | "pronto" | "enviado" | "entregue" | "cancelado";

export interface Partner {
  id: string;
  name: string;
  /** Percentual na sociedade (0–100). */
  share: number;
  active: boolean;
}

export interface FinAccount {
  id: string;
  name: string;
  kind: AccountKind;
  holderPartnerId: string | null;
  openingCents: number;
  openingDate: string;
  active: boolean;
  createdAt: string;
}

export interface FinCategory {
  id: string;
  name: string;
  kind: CategoryKind;
  parentId: string | null;
  color: string | null;
  active: boolean;
  /** Usada pela automação (vendas_site, taxas, frete_envio...): pode renomear, não apagar. */
  systemKey: string | null;
}

export interface FinRecurrence {
  id: string;
  description: string;
  type: "receita" | "despesa";
  amountCents: number;
  categoryId: string | null;
  accountId: string | null;
  dayOfMonth: number;
  startDate: string;
  endDate: string | null;
  active: boolean;
}

export interface FinTransaction {
  id: string;
  date: string;
  type: TxType;
  status: TxStatus;
  dueDate: string | null;
  amountCents: number;
  accountId: string | null;
  toAccountId: string | null;
  categoryId: string | null;
  partnerId: string | null;
  paidByPartnerPersonal: boolean;
  description: string;
  channel: Channel | null;
  orderRef: string | null;
  source: TxSource;
  externalId: string | null;
  recurrenceId: string | null;
  attachmentPath: string | null;
  createdAt: string;
}

export interface SaleItem {
  name: string;
  quantity: number;
  unit_price: number;
}

export interface ChannelSale {
  id: string;
  channel: Channel;
  externalId: string;
  soldAt: string;
  buyerName: string | null;
  items: SaleItem[];
  grossCents: number;
  feeCents: number;
  shippingCents: number;
  status: SaleStatus;
  raw: Record<string, unknown> | null;
  /** Campos da central de pedidos (012). Ausente = não mexe (upsert mantém o que está no banco). */
  fulfillment?: FulfillmentStatus;
  trackingCode?: string | null;
  shipDeadline?: string | null;
  notes?: string | null;
  customization?: string | null;
  /** Custo real de produção (013): gravado quando a venda entra em produção. Só leitura no front. */
  productionCents?: number | null;
  productionDetail?: ProductionDetail | null;
  stockIssue?: string | null;
  stockDeductedAt?: string | null;
  /** De onde veio o cliente (014). Ausente = não mexe. */
  customerOrigin?: string | null;
}

/** Quebra do custo real (channel_sales.production_detail), em centavos no front. */
export interface ProductionDetail {
  filamentoCents: number;
  energiaCents: number;
  maquinaCents: number;
  falhaCents: number;
  maoObraCents: number;
  insumosCents: number;
  estimado: boolean;
  parcial: boolean;
}

export interface FinanceData {
  partners: Partner[];
  accounts: FinAccount[];
  categories: FinCategory[];
  recurrences: FinRecurrence[];
  transactions: FinTransaction[];
  sales: ChannelSale[];
}

/** Campos editáveis de um lançamento (o resto o banco preenche). */
export type TxInput = Omit<FinTransaction, "id" | "createdAt"> & { id?: string };

export const TX_TYPE_LABEL: Record<TxType, string> = {
  receita: "Receita",
  despesa: "Despesa",
  transferencia: "Transferência",
  aporte: "Aporte de sócio",
  retirada: "Retirada de sócio",
};

export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  banco: "Banco",
  carteira_mp: "Carteira Mercado Pago",
  saldo_mercadolivre: "Saldo Mercado Livre",
  saldo_shopee: "Saldo Shopee",
  saldo_tiktok: "Saldo TikTok Shop",
  dinheiro: "Dinheiro",
  outro: "Outro",
};

export const CATEGORY_KIND_LABEL: Record<CategoryKind, string> = {
  receita: "Receita",
  despesa_operacional: "Despesa operacional",
  custo_produto: "Custo do produto",
  investimento: "Investimento",
  imposto: "Imposto",
};

export const CHANNEL_LABEL: Record<Channel, string> = {
  site: "Site",
  mercadolivre: "Mercado Livre",
  shopee: "Shopee",
  tiktok: "TikTok Shop",
  direto: "Venda direta",
  b2b: "B2B",
  outro: "Outro",
};

export const SOURCE_LABEL: Record<TxSource, string> = {
  manual: "Manual",
  site: "Site (automático)",
  import_csv: "Planilha importada",
  mercadolivre: "Mercado Livre",
  shopee: "Shopee",
  tiktok: "TikTok Shop",
};

/** Contas que são dinheiro disponível (caixa). As de marketplace são "a receber" até liberar. */
export const CASH_KINDS: AccountKind[] = ["banco", "carteira_mp", "dinheiro", "outro"];
export const MARKETPLACE_KINDS: AccountKind[] = ["saldo_mercadolivre", "saldo_shopee", "saldo_tiktok"];

/**
 * Lançamento importado ou gerado automaticamente (venda, taxa, frete, planilha):
 * só categoria e descrição podem mudar. Os previstos de recorrência continuam editáveis.
 */
export const isLocked = (t: Pick<FinTransaction, "source" | "externalId">) => t.source !== "manual" || t.externalId != null;

/**
 * Apagar: manual e importado de planilha (importação errada precisa ter volta).
 * Os automáticos de venda seguem a venda (cancelar a venda remove os lançamentos).
 */
export const canDelete = (t: Pick<FinTransaction, "source" | "externalId">) =>
  t.source === "import_csv" || (t.source === "manual" && t.externalId == null);
