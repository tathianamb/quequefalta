import { test } from "node:test";
import assert from "node:assert/strict";
import { lerCorpoNota, resumoDoLote, TAMANHO_MAXIMO } from "./receber.js";

const NOTA = "Mercado: Max\nData: 02/12/2026\nPAO FRANCES KG; 0,5; kg; 15,90";

test("lerCorpoNota: aceita texto e id, tira o /nota do começo", () => {
  assert.deepEqual(lerCorpoNota({ id: "2026-12-02-1412", texto: NOTA }), { id: "2026-12-02-1412", texto: NOTA });
  assert.deepEqual(lerCorpoNota({ id: "a", texto: `/nota\n${NOTA}\n` }), { id: "a", texto: NOTA });
});

test("lerCorpoNota: recusa corpo sem texto, id estranho ou texto grande demais", () => {
  assert.equal(lerCorpoNota(null), null);
  assert.equal(lerCorpoNota({ id: "a" }), null);
  assert.equal(lerCorpoNota({ id: "a", texto: "/nota  " }), null);
  assert.equal(lerCorpoNota({ texto: NOTA }), null);
  assert.equal(lerCorpoNota({ id: "../x y", texto: NOTA }), null);
  assert.equal(lerCorpoNota({ id: "a", texto: "x".repeat(TAMANHO_MAXIMO + 1) }), null);
});

test("resumoDoLote: conta match, sem match, repetidos e o aviso do total", () => {
  const lote = {
    mercado: "Max",
    dataDaNota: "2026-12-02",
    totalNota: 30,
    somaItens: 20,
    linhasIgnoradas: ["???"],
    itens: [
      { statusMatch: "match", jaRegistrado: false },
      { statusMatch: "match", jaRegistrado: true },
      { statusMatch: "sem_match", jaRegistrado: false },
    ],
  };
  assert.deepEqual(resumoDoLote("L1", lote), {
    status: "lote_criado",
    loteId: "L1",
    mercado: "Max",
    data: "2026-12-02",
    itens: 3,
    comMatch: 2,
    semMatch: 1,
    jaRegistrados: 1,
    linhasIgnoradas: 1,
    avisoTotal: "⚠️ Soma dos itens R$ 20,00 ≠ total da nota R$ 30,00",
  });
  assert.equal(resumoDoLote("L2", { ...lote, somaItens: 30 }).avisoTotal, null);
});
