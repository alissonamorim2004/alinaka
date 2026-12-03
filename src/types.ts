export type CategorySlug =
  | "caminhoes"
  | "religiosos"
  | "chaveiros"
  | "pascoa"
  | "pets"
  | "decoracao";

export interface Category {
  slug: CategorySlug;
  name: string;
  description: string;
}

/** Faixa de preço por quantidade (atacado / B2B). */
export interface PriceTier {
  min: number;
  price: number;
}

/** O que o cliente pode personalizar no produto. */
export interface Customization {
  /** Campo de texto (nome, frase, nome da empresa). */
  text?: { label: string; placeholder?: string; maxLength: number; required: boolean };
  /** Cores disponíveis (filamentos em estoque). */
  colors?: string[];
  /** Pede foto de referência (ex.: o caminhão do cliente): upload no pedido (Supabase) ou pelo WhatsApp (modo local). */
  photoReference?: boolean;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  category: CategorySlug;
  /** Preço unitário de varejo, em reais. */
  price: number;
  tiers?: PriceTier[];
  /** Parcelas sem juros permitidas no cartão (1 = só à vista). */
  maxInstallments: number;
  shortDescription: string;
  description: string;
  /** Prazo de produção em dias úteis. */
  productionDays: number;
  /** Medidas aproximadas, texto livre. */
  size?: string;
  /** Foto principal (capa, usada nos cards). */
  image?: string;
  /** Fotos extras, mostradas na página do produto. */
  gallery?: string[];
  /** Modelo 3D (.glb) para o cliente girar e aproximar na página do produto. */
  model?: string;
  customization: Customization;
  featured?: boolean;
  active: boolean;
  /** Ordem na vitrine (menor primeiro). */
  sort?: number;
}

export interface CartCustomization {
  text?: string;
  color?: string;
  notes?: string;
  /** Fotos de referência: caminhos no bucket privado ("referencias/<uuid>.jpg"), nunca URL pública. */
  images?: string[];
}

export interface CartItem {
  /** Chave única = produto + personalização. */
  key: string;
  productId: string;
  quantity: number;
  customization: CartCustomization;
}

export type DeliveryMethod = "retirada" | "entrega_vilhena" | "envio";

export interface Customer {
  name: string;
  phone: string;
  email?: string;
  document?: string;
  address?: string;
  city?: string;
}

export type OrderStatus =
  | "aguardando_pagamento"
  | "pago"
  | "em_producao"
  | "pronto"
  | "enviado"
  | "entregue"
  | "cancelado";

export interface OrderItemSnapshot {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  customization: CartCustomization;
}

export interface Order {
  id: string;
  code: string;
  createdAt: string;
  status: OrderStatus;
  customer: Customer;
  delivery: DeliveryMethod;
  deliveryFee: number;
  items: OrderItemSnapshot[];
  subtotal: number;
  total: number;
  notes?: string;
  /** Motivo do cancelamento automático (estorno/chargeback no Mercado Pago). */
  cancelReason?: string;
}

export interface QuoteRequest {
  company: string;
  contactName: string;
  phone: string;
  email?: string;
  occasion: string;
  quantity: number;
  deadline?: string;
  message?: string;
  /** Links das imagens enviadas (logo, referência). */
  images?: string[];
}

/** O que a página de acompanhamento pode ver de um pedido (sem endereço, e-mail nem fotos). */
export interface PublicOrder {
  code: string;
  status: OrderStatus;
  createdAt: string;
  paidAt?: string;
  delivery: DeliveryMethod;
  total: number;
  items: { name: string; quantity: number }[];
}
