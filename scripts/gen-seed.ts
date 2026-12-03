// Gera supabase/migrations/002_seed_products.sql a partir de src/data/catalog.ts
// (carga inicial: produtos que já existem no banco não são alterados — edite pelo /painel)
// Uso: node --experimental-strip-types scripts/gen-seed.ts
import { writeFileSync } from "node:fs";
import { products } from "../src/data/catalog.ts";

const q = (v: unknown) => (v === undefined || v === null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const j = (v: unknown) => (v === undefined ? "null" : `${q(JSON.stringify(v))}::jsonb`);

const rows = products.map(
  (p, i) =>
    `(${[
      q(p.id), q(p.slug), q(p.name), q(p.category), p.price, j(p.tiers), p.maxInstallments,
      q(p.shortDescription), q(p.description), p.productionDays, q(p.size), q(p.image), j(p.gallery), q(p.model),
      j(p.customization), p.featured ? "true" : "false", p.active ? "true" : "false", (i + 1) * 10,
    ].join(", ")})`,
);

const sql = `-- Gerado por scripts/gen-seed.ts — não editar à mão.
insert into products (id, slug, name, category, price, tiers, max_installments, short_description, description, production_days, size, image, gallery, model, customization, featured, active, sort)
values
${rows.join(",\n")}
-- Só insere o que ainda não existe: depois que o painel edita um produto, o seed não sobrescreve.
on conflict (id) do nothing;
`;

writeFileSync(new URL("../supabase/migrations/002_seed_products.sql", import.meta.url), sql);
console.log(`ok — ${products.length} produtos`);
