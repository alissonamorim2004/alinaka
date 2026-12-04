import { test } from "node:test";
import assert from "node:assert/strict";
import { needFromSheet, planDeduction, sheetParts, type CostSheet, type SpoolLite, type SupplyLite } from "../src/lib/costs/stock.ts";

const sp = (id: string, cor: string, g: number, kg = 10000, material = "PLA"): SpoolLite => ({ id, cor, material, pesoRestanteG: g, custoKgCents: kg, ativo: true });
const argola: SupplyLite = { id: "arg", nome: "Argola", quantidade: 10, custoUnitCents: 30 };

test("baixa pela cor no carretel com mais peso", () => {
  const plan = planDeduction([{ label: "Chaveiro", filamentos: [{ cor: "preto", gramas: 50 }], insumos: [] }], [sp("a", "Preto", 300), sp("b", "Preto", 800), sp("c", "Branco", 900)], []);
  assert.deepEqual(plan.issues, []);
  assert.equal(plan.moves.length, 1);
  assert.equal(plan.moves[0].spoolId, "b");
  assert.equal(plan.moves[0].quantidade, 50);
  assert.equal(plan.filamentoCents, 500);
});

test("divide entre carretéis só quando um sozinho não dá", () => {
  const plan = planDeduction([{ label: "X", filamentos: [{ cor: "Preto", gramas: 500 }], insumos: [] }], [sp("a", "Preto", 300), sp("b", "Preto", 400)], []);
  assert.deepEqual(plan.issues, []);
  assert.deepEqual(plan.moves.map((m) => [m.spoolId, m.quantidade]), [["b", 400], ["a", 100]]);
});

test("falta de material vira aviso e não baixa aquela parte", () => {
  const plan = planDeduction([{ label: "Caminhão", filamentos: [{ cor: "Vermelho", gramas: 200 }], insumos: [] }], [sp("a", "Vermelho", 120)], []);
  assert.equal(plan.moves.length, 0);
  assert.match(plan.issues[0], /Vermelho tem 120 g em estoque, precisa de 200 g/);
  assert.equal(plan.short, true);
});

test("dois itens disputando o mesmo carretel não passam do saldo", () => {
  const plan = planDeduction(
    [
      { label: "A", filamentos: [{ cor: "Branco", gramas: 150 }], insumos: [] },
      { label: "B", filamentos: [{ cor: "Branco", gramas: 100 }], insumos: [] },
    ],
    [sp("w", "Branco", 200)],
    [],
  );
  assert.equal(plan.moves.length, 1);
  assert.equal(plan.issues.length, 1);
  assert.match(plan.issues[0], /^B:/);
});

test("carretel escolhido (orçamento) e insumos", () => {
  const plan = planDeduction(
    [{ label: "Orç", filamentos: [{ spoolId: "c", gramas: 30 }], insumos: [{ supplyId: "arg", quantidade: 4 }] }],
    [sp("b", "Preto", 900), sp("c", "Preto", 40, 12000)],
    [argola],
  );
  assert.deepEqual(plan.issues, []);
  assert.equal(plan.moves[0].spoolId, "c");
  assert.equal(plan.filamentoCents, 360);
  assert.equal(plan.insumosCents, 120);
  const sem = planDeduction([{ label: "Orç", filamentos: [], insumos: [{ supplyId: "arg", quantidade: 11 }] }], [], [argola]);
  assert.match(sem.issues[0], /Argola tem 10, precisa de 11/);
});

test("sem cor e carretel inativo viram aviso", () => {
  const inativo = { ...sp("z", "Azul", 900), ativo: false };
  const plan = planDeduction([{ label: "P", filamentos: [{ cor: null, gramas: 10 }, { cor: "Azul", gramas: 10 }], insumos: [] }], [inativo], []);
  assert.equal(plan.moves.length, 0);
  assert.equal(plan.issues.length, 2);
  assert.equal(plan.short, true); // cor só com carretel inativo = sem material
  const semCor = planDeduction([{ label: "P", filamentos: [{ cor: "", gramas: 10 }], insumos: [] }], [sp("a", "Azul", 900)], []);
  assert.equal(semCor.short, false); // falta de dado não é falta de material
  assert.equal(semCor.issues.length, 1);
});

test("ficha: peso por peça, cor escolhida + partes fixas, purga proporcional", () => {
  const sheet: CostSheet = { pesoG: 100, tempoH: 4, purgaG: 20, pecas: 2, acabamentoMin: 5, corPadrao: "Branco", fixas: [{ cor: "Preto", pesoG: 25 }], insumos: [{ supplyId: "arg", quantidade: 1 }] };
  assert.deepEqual(sheetParts(sheet, "Vermelho"), [{ cor: "Vermelho", pesoG: 75 }, { cor: "Preto", pesoG: 25 }]);
  const need = needFromSheet("Caminhão", sheet, 3, null); // sem cor no pedido: usa a padrão
  // (100 + 20) / 2 × 3 = 180 g → 135 g Branco + 45 g Preto
  assert.deepEqual(need.filamentos, [{ cor: "Branco", gramas: 135 }, { cor: "Preto", gramas: 45 }]);
  assert.deepEqual(need.insumos, [{ supplyId: "arg", quantidade: 3 }]);
});
