import { Cross, Egg, Home, KeyRound, PawPrint, Truck, type LucideIcon } from "lucide-react";
import type { CategorySlug } from "../types";

export const categoryIcons: Record<CategorySlug, LucideIcon> = {
  caminhoes: Truck,
  religiosos: Cross,
  chaveiros: KeyRound,
  pascoa: Egg,
  pets: PawPrint,
  decoracao: Home,
};
