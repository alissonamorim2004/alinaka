import { useEffect, useState } from "react";
import type { Product } from "../types";
import { fetchProducts } from "./api";

let cache: Product[] | null = null;

/** Chamar depois de salvar/excluir no painel: a loja recarrega o catálogo na próxima página. */
export function invalidateProducts() {
  cache = null;
}

/** Carrega o catálogo uma vez por sessão. */
export function useProducts() {
  const [products, setProducts] = useState<Product[]>(cache ?? []);
  const [loading, setLoading] = useState(cache === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cache) return;
    let alive = true;
    fetchProducts()
      .then((p) => {
        cache = p;
        if (alive) setProducts(p);
      })
      .catch((e) => alive && setError(e.message ?? "Erro ao carregar produtos"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  return { products, loading, error };
}
