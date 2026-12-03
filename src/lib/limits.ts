/**
 * Limites de tamanho dos campos do pedido. Os mesmos valores estão na create_order
 * (supabase/migrations/008_limites_pedido.sql), que recusa o que passar. Mudou um, mude o outro.
 */
export const LIMITS = {
  /** customization.text (nome na porta, nome no chaveiro...) */
  text: 60,
  /** customization.notes (observações do item) */
  itemNotes: 300,
  /** observações do pedido (p_notes) */
  orderNotes: 500,
  name: 120,
  email: 160,
  address: 250,
  city: 80,
} as const;
