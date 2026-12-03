/**
 * Conectores de canais de venda (Mercado Livre, Shopee, TikTok Shop...) — AINDA NÃO IMPLEMENTADOS.
 *
 * Contrato: cada conector busca as vendas na API do canal, converte para NormalizedSale e chama recordSale().
 * channel_sales é a única porta de entrada: o banco (trigger da 011) gera a receita bruta e as despesas
 * de taxa e frete no financeiro, sem duplicar quando a mesma venda chega de novo.
 *
 * Quando forem implementados, os conectores devem rodar no servidor (edge function com o token do canal
 * em secret), nunca no navegador.
 */
import type { Channel, SaleItem, SaleStatus } from "../finance/types";

export interface NormalizedSale {
  channel: Exclude<Channel, "site">;
  /** Id do pedido no canal (único por canal). Reenviar a mesma venda atualiza em vez de duplicar. */
  externalId: string;
  /** Quando a venda foi paga/confirmada (ISO 8601). */
  soldAt: string;
  buyerName?: string | null;
  items: SaleItem[];
  /** Valor bruto pago pelo comprador, em centavos. */
  grossCents: number;
  /** Comissão + tarifa do canal, em centavos. */
  feeCents: number;
  /** Frete pago pelo vendedor, em centavos. */
  shippingCents: number;
  status: SaleStatus;
  /** Resposta original do canal (para auditoria). Sem dados sensíveis desnecessários. */
  raw?: Record<string, unknown>;
}

export interface SalesConnector {
  channel: NormalizedSale["channel"];
  /** Vendas alteradas desde `since` (ISO), já normalizadas. */
  fetchSales(since: string): Promise<NormalizedSale[]>;
}
