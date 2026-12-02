// Regras puras da porta receberNota (notaRightArm.js), sem Firestore.
import { avisoDeTotal } from "../parser/nota.js";

// O id vem do nome do arquivo no right-arm (ex.: "2026-12-02-1412"): serve para
// a mesma nota não abrir dois lotes se o envio for repetido.
export const ID_NOTA = /^[A-Za-z0-9._-]{1,80}$/;
export const TAMANHO_MAXIMO = 20000;

/** { texto, id } ou null. O texto é o do /nota, sem o comando. */
export function lerCorpoNota(corpo) {
  if (!corpo || typeof corpo !== "object") return null;
  const id = typeof corpo.id === "string" ? corpo.id.trim() : "";
  const texto = typeof corpo.texto === "string" ? corpo.texto.replace(/^\s*\/nota\b/, "").trim() : "";
  if (!ID_NOTA.test(id) || !texto || texto.length > TAMANHO_MAXIMO) return null;
  return { id, texto };
}

/** O que o right-arm precisa saber do lote criado, para contar a ela numa linha. */
export function resumoDoLote(loteId, lote) {
  const itens = lote.itens || [];
  const comMatch = itens.filter((i) => i.statusMatch === "match");
  return {
    status: "lote_criado",
    loteId,
    mercado: lote.mercado ?? null,
    data: lote.dataDaNota ?? null,
    itens: itens.length,
    comMatch: comMatch.length,
    semMatch: itens.length - comMatch.length,
    jaRegistrados: comMatch.filter((i) => i.jaRegistrado).length,
    linhasIgnoradas: (lote.linhasIgnoradas || []).length,
    avisoTotal: avisoDeTotal(lote),
  };
}
