/** Cores com filamento em estoque (013, available_colors). Cache em memória por 5 min, como o catálogo. */
import { useEffect, useState } from "react";
import { fetchAvailableColors, type AvailableColors } from "./costs/api";

let cache: { at: number; data: AvailableColors } | null = null;
let pending: Promise<AvailableColors> | null = null;

export function useAvailableColors(): AvailableColors | null {
  const fresh = cache && Date.now() - cache.at < 5 * 60_000 ? cache.data : null;
  const [data, setData] = useState<AvailableColors | null>(fresh);
  useEffect(() => {
    if (fresh) return;
    pending ??= fetchAvailableColors()
      .catch(() => ({ configured: false, colors: [] }))
      .then((d) => {
        cache = { at: Date.now(), data: d };
        pending = null;
        return d;
      });
    pending.then(setData);
  }, [fresh]);
  return data;
}

/**
 * Cores do produto que dá para oferecer agora. Sem estoque cadastrado (ou sem a migration): todas as do produto.
 * hex vem do carretel, para a bolinha de cor.
 */
export function colorsInStock(productColors: string[] | undefined, avail: AvailableColors | null): { name: string; hex?: string }[] {
  const list = productColors ?? [];
  if (!avail?.configured) return list.map((name) => ({ name }));
  const byName = new Map(avail.colors.map((c) => [c.cor.trim().toLowerCase(), c.hex]));
  return list.filter((c) => byName.has(c.trim().toLowerCase())).map((name) => ({ name, hex: byName.get(name.trim().toLowerCase()) }));
}
