/**
 * Modo escuro do painel (/painel). A loja pública é sempre clara: a classe "painel-escuro" só fica no <html>
 * enquanto o painel está montado. As cores escuras estão em src/index.css (html.painel-escuro).
 * Sem escolha salva, segue o tema do sistema.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface AdminThemeState {
  dark: boolean;
  toggle: () => void;
}

const systemPrefersDark = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;

export const useAdminTheme = create<AdminThemeState>()(
  persist((set) => ({ dark: systemPrefersDark(), toggle: () => set((s) => ({ dark: !s.dark })) }), { name: "alinaka-painel-tema" }),
);

/** Aplica o tema no <html> enquanto o componente estiver montado; ao sair do painel, volta ao claro. */
export function useApplyAdminTheme() {
  const dark = useAdminTheme((s) => s.dark);
  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle("painel-escuro", dark);
    return () => el.classList.remove("painel-escuro");
  }, [dark]);
  return dark;
}
