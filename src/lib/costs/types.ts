/** Tipos do estoque, orçamentos e fichas de custo (013). Dinheiro em centavos; peso em gramas. */
import type { Channel } from "../finance/types";
import type { Material, QuickInput } from "./pricing";

export interface Spool {
  id: string;
  marca: string;
  material: Material;
  cor: string;
  corHex: string;
  pesoInicialG: number;
  pesoRestanteG: number;
  custoTotalCents: number;
  custoKgCents: number;
  fornecedor: string | null;
  compradoEm: string;
  ativo: boolean;
  createdAt: string;
}

export interface Supply {
  id: string;
  nome: string;
  unidade: string;
  quantidade: number;
  /** Pode ter fração de centavo (ex.: argola a R$ 0,035). */
  custoUnitCents: number;
  estoqueMinimo: number;
  ativo: boolean;
}

export type MovementType = "entrada" | "consumo" | "ajuste" | "perda";

export interface StockMovement {
  id: string;
  tipo: MovementType;
  spoolId: string | null;
  supplyId: string | null;
  /** Ajuste = diferença com sinal; os outros, positivo. */
  quantidade: number;
  custoCents: number | null;
  motivo: string | null;
  orderRef: string | null;
  createdAt: string;
}

export interface MovementInput {
  tipo: MovementType;
  spoolId?: string;
  supplyId?: string;
  quantidade: number;
  custoCents?: number | null;
  motivo?: string | null;
  accountId?: string | null;
  partnerId?: string | null;
  orderRef?: string | null;
}

export interface StockAlert {
  tipo: "carretel" | "insumo";
  id: string;
  nome: string;
  restante: number;
  unidade: string;
  limite: number;
  corHex: string | null;
}

export interface SpoolInput {
  marca: string;
  material: Material;
  cor: string;
  corHex: string;
  pesoInicialG: number;
  pesoRestanteG: number;
  custoTotalCents: number;
  fornecedor: string | null;
  compradoEm: string;
}

export type QuoteStatus = "rascunho" | "enviado" | "aprovado" | "recusado";
export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  rascunho: "Rascunho",
  enviado: "Enviado",
  aprovado: "Aprovado",
  recusado: "Recusado",
};

export interface QuoteInputs {
  modo: "preciso" | "rapido";
  pesoG: number;
  tempoH: number;
  purgaG: number;
  pecas: number;
  acabamentoMin: number;
  /** Divisão do peso entre carretéis (gramas valem como proporção). */
  filamentos: { spoolId: string; gramas: number }[];
  /** Por peça. */
  insumos: { supplyId: string; quantidade: number }[];
  rapido?: QuickInput;
}

export interface Quote {
  id: string;
  cliente: string;
  telefone: string | null;
  titulo: string;
  quantidade: number;
  canal: Channel;
  precoUnitCents: number;
  custoUnitCents: number;
  inputs: QuoteInputs;
  resultado: Record<string, unknown> | null;
  validade: string;
  status: QuoteStatus;
  saleId: string | null;
  notes: string | null;
  createdAt: string;
}

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  entrada: "Entrada",
  consumo: "Consumo",
  ajuste: "Ajuste",
  perda: "Perda",
};
