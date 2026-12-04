// node --experimental-strip-types --test tests/   (npm test)
import { test } from "node:test";
import assert from "node:assert/strict";
import { b2bTiers, costBreakdown, DEFAULT_SETTINGS as S, feeFor, priceWith, profitAt, quickEstimate, suggestedPrice, type ChannelFee } from "../src/lib/costs/pricing.ts";

const fee = (p: Partial<ChannelFee>): ChannelFee => ({ id: Math.random().toString(36), canal: "shopee", nome: "", percentual: 0, tarifaFixaCents: 0, precoMinCents: null, precoMaxCents: null, ativo: true, ...p });

test("custo por peça com os valores padrão", () => {
  // 100 g + 10 g purga, 5 h, 1 peça, 10 min de acabamento, filamento R$ 100/kg, 1 argola de R$ 0,50
  const c = costBreakdown({ pesoG: 100, tempoH: 5, purgaG: 10, pecas: 1, acabamentoMin: 10, filamentos: [{ gramas: 100, custoKgCents: 10000 }], insumos: [{ custoUnitCents: 50, quantidade: 1 }] }, S);
  assert.equal(c.filamentoCents, 1100); // 110 g × R$ 100/kg
  assert.equal(c.energiaCents, 50); // 5 h × 0,1 kW × R$ 1
  assert.equal(c.maquinaCents, 550); // 5 h × (4000/5000 + 0,30) = 5 × 1,10
  assert.equal(c.falhaCents, 170); // 10% de (11 + 0,50 + 5,50)
  assert.equal(c.maoObraCents, 500); // 10/60 × R$ 30
  assert.equal(c.insumosCents, 50);
  assert.equal(c.unitCents, 2420);
});

test("várias peças por impressão dividem peso e tempo; lote = unitário × quantidade", () => {
  const job = { pesoG: 80, tempoH: 4, purgaG: 0, pecas: 8, acabamentoMin: 0, filamentos: [], insumos: [] };
  const c = costBreakdown(job, S, 50);
  assert.equal(c.gramasPorPeca, 10);
  assert.equal(c.filamentoCents, 110); // 10 g × padrão R$ 110/kg
  assert.equal(c.lotCents, c.unitCents * 50);
});

test("divisão entre cores pondera o custo por kg", () => {
  const c = costBreakdown({ pesoG: 100, tempoH: 0, purgaG: 0, pecas: 1, acabamentoMin: 0, filamentos: [{ gramas: 75, custoKgCents: 8000 }, { gramas: 25, custoKgCents: 16000 }], insumos: [] }, S);
  assert.equal(c.filamentoCents, 1000); // 75×80 + 25×160 = 10000 / 1000 = R$ 10
});

test("preço sugerido = custo / (1 − taxa − margem) + fixa", () => {
  assert.equal(priceWith(1000, { percentual: 20, tarifaFixaCents: 400 }, 50), Math.ceil(1000 / 0.3 + 400)); // 3734
  assert.equal(priceWith(1000, { percentual: 0, tarifaFixaCents: 0 }, 50), 2000);
  assert.equal(priceWith(1000, { percentual: 60, tarifaFixaCents: 0 }, 40), null); // 100%: impossível
});

test("faixa de preço: taxa fixa abaixo de R$ 79 só vale se o preço ficar abaixo", () => {
  const fees = [
    fee({ canal: "mercadolivre", percentual: 13, tarifaFixaCents: 625, precoMaxCents: 7900 }),
    fee({ canal: "mercadolivre", percentual: 13, tarifaFixaCents: 0, precoMinCents: 7900 }),
  ];
  const barato = suggestedPrice(1000, fees, "mercadolivre", 50);
  assert.equal(barato.priceCents, Math.ceil(1000 / 0.37 + 625));
  assert.equal(barato.rule.tarifaFixaCents, 625);
  const caro = suggestedPrice(5000, fees, "mercadolivre", 50);
  assert.equal(caro.priceCents, Math.ceil(5000 / 0.37)); // 13514 > 7900: sem fixa
  assert.equal(caro.rule.tarifaFixaCents, 0);
  assert.equal(feeFor(fees, "mercadolivre", 7899).tarifaFixaCents, 625);
  assert.equal(feeFor(fees, "mercadolivre", 7900).tarifaFixaCents, 0);
  assert.equal(feeFor(fees, "direto", 100).percentual, 0); // canal sem taxa
});

test("taxa inativa não conta", () => {
  assert.equal(feeFor([fee({ percentual: 20, ativo: false })], "shopee", 1000).percentual, 0);
});

test("lucro e margem no preço cobrado; prejuízo fica negativo", () => {
  const fees = [fee({ percentual: 20, tarifaFixaCents: 400 })];
  const p = profitAt(5000, 2000, fees, "shopee");
  assert.equal(p.feesCents, 1400);
  assert.equal(p.profitCents, 1600);
  assert.equal(Math.round(p.marginPct), 32);
  assert.ok(profitAt(2500, 2000, fees, "shopee").profitCents < 0);
});

test("preço sugerido entrega a margem pedida quando não há tarifa fixa", () => {
  const fees = [fee({ canal: "site", percentual: 4.99 })];
  const price = suggestedPrice(2420, fees, "site", 50).priceCents!;
  const p = profitAt(price, 2420, fees, "site");
  assert.ok(Math.abs(p.marginPct - 50) < 0.1, `margem ${p.marginPct}`);
});

test("faixas B2B: mais quantidade, preço unitário menor", () => {
  const t = b2bTiers(1000, S, []);
  assert.deepEqual(t.map((x) => x.min), [10, 50, 100, 200]);
  for (let i = 1; i < t.length; i++) assert.ok(t[i].priceCents! < t[i - 1].priceCents!);
  assert.equal(t[0].priceCents, Math.ceil(1000 / 0.55));
});

test("modo rápido: caixa × densidade × (casca + resto × preenchimento)", () => {
  const e = quickEstimate({ larguraCm: 5, alturaCm: 4, profundidadeCm: 2, infillPct: 20, material: "PLA" }, S);
  assert.equal(e.pesoG, Math.round(40 * 1.24 * (0.25 + 0.75 * 0.2) * 10) / 10); // 19,8 g
  assert.equal(e.tempoH, Math.round((e.pesoG / 15) * 100) / 100);
});
