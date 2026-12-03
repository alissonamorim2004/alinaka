import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { CartCustomization, CartItem } from "../types";

interface CartState {
  items: CartItem[];
  add: (productId: string, quantity: number, customization: CartCustomization) => void;
  setQuantity: (key: string, quantity: number) => void;
  remove: (key: string) => void;
  clear: () => void;
}

const keyFor = (productId: string, c: CartCustomization) =>
  [productId, c.text ?? "", c.color ?? "", c.notes ?? "", (c.images ?? []).join(",")].join("|");

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      add: (productId, quantity, customization) =>
        set((s) => {
          const key = keyFor(productId, customization);
          const existing = s.items.find((i) => i.key === key);
          if (existing) {
            return {
              items: s.items.map((i) => (i.key === key ? { ...i, quantity: i.quantity + quantity } : i)),
            };
          }
          return { items: [...s.items, { key, productId, quantity, customization }] };
        }),
      setQuantity: (key, quantity) =>
        set((s) => ({
          items: s.items.map((i) => (i.key === key ? { ...i, quantity: Math.max(1, quantity) } : i)),
        })),
      remove: (key) => set((s) => ({ items: s.items.filter((i) => i.key !== key) })),
      clear: () => set({ items: [] }),
    }),
    { name: "alinaka-carrinho" },
  ),
);

export const useCartCount = () => useCart((s) => s.items.reduce((n, i) => n + i.quantity, 0));
