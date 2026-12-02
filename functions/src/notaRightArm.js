// receberNota: a Tathiana manda a foto da nota ao bot do right-arm (repositório
// privado tathianamb/right-arm); a rotina de lá (Claude, na assinatura dela)
// transcreve a foto no formato do /nota e um workflow chama esta função. Aqui
// não há IA: o texto segue o mesmo caminho do /nota colado no chat
// (comandos/tabela.js) e o bot do QQF mostra o lote a ela, com os 4 passos de
// sempre. Nada é gravado no catálogo até ela tocar em Finalizar.
//
//   POST, Authorization: Bearer <RIGHTARM_NOTA_SEGREDO>
//   { "id": "2026-12-02-1412", "texto": "Mercado: Max\nData: 02/12/2026\nTotal: ...\nitem; qtd; ..." }
//   → 200 { status: lote_criado, loteId, mercado, data, itens, comMatch, semMatch, jaRegistrados, linhasIgnoradas, avisoTotal }
//   → 200 { status: ja_recebida, loteId }      mesmo id de antes: não abre outro lote
//   → 200 { status: lote_em_aberto, loteId }   há um lote esperando por ela; a nota não entrou
//   → 200 { status: nota_invalida, erro }      o parser não leu (o erro vai também ao chat do QQF)
//   → 200 { status: sem_vinculo }              a conta da casa não tem Telegram vinculado
//   400 corpo inválido, 401 segredo errado, 405 método.
//
// A casa é NUTREAI_CASA_UID (a mesma do nutreai), nunca da requisição; o chat
// é o telegramChatId dessa conta. Regras puras em notas/receber.js.
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { getFirestore } from "firebase-admin/firestore";
import { NUTREAI_CASA_UID, autorizar, casaUid } from "./nutreai/autenticacao.js";
import { TELEGRAM_BOT_TOKEN } from "./telegramWebhook.js";
import { limpar } from "./segredos.js";
import { criarClienteTelegram } from "./telegram/api.js";
import { tratarTabela } from "./comandos/tabela.js";
import { buscarLoteEmAberto, buscarLotePorOrigem } from "./firestore/lotes.js";
import { tecladoLotePendente } from "./telegram/teclados.js";
import { lerCorpoNota, resumoDoLote } from "./notas/receber.js";

export const RIGHTARM_NOTA_SEGREDO = defineSecret("RIGHTARM_NOTA_SEGREDO");

const ORIGEM = "right-arm";
const PREFIXO = "📸 Nota da foto que você mandou ao right-arm.\n\n";

async function receber({ id, texto }) {
  const uid = casaUid();
  const chatId = (await getFirestore().collection("usuarios").doc(uid).get()).data()?.telegramChatId;
  if (!chatId) return { status: "sem_vinculo" };

  const repetida = await buscarLotePorOrigem(ORIGEM, id);
  if (repetida) return { status: "ja_recebida", loteId: repetida.id };

  const telegram = criarClienteTelegram(limpar(TELEGRAM_BOT_TOKEN.value()));
  const emAberto = await buscarLoteEmAberto(chatId);
  if (emAberto) {
    await telegram.enviarMensagem(
      chatId,
      "📸 Chegou uma nota do right-arm, mas ainda tem um lote aguardando sua confirmação. Finalize ou /cancelar e peça ao right-arm para mandar de novo.",
      { reply_markup: tecladoLotePendente(emAberto.id) },
    );
    return { status: "lote_em_aberto", loteId: emAberto.id };
  }

  const criado = await tratarTabela(telegram, chatId, uid, texto, { origem: { tipo: ORIGEM, id }, prefixo: PREFIXO });
  if (!criado) return { status: "nota_invalida", erro: "o QueQueFalta não conseguiu ler a nota (o motivo foi ao chat dele)" };
  return resumoDoLote(criado.loteId, criado.lote);
}

export const receberNota = onRequest(
  {
    region: "southamerica-east1",
    secrets: [RIGHTARM_NOTA_SEGREDO, NUTREAI_CASA_UID, TELEGRAM_BOT_TOKEN],
    timeoutSeconds: 120,
    memory: "256MiB",
    maxInstances: 1,
  },
  async (req, res) => {
    if (!autorizar(req, res, RIGHTARM_NOTA_SEGREDO)) return;
    const corpo = lerCorpoNota(req.body);
    if (!corpo) {
      res.status(400).json({ erro: 'corpo esperado: { "id": "aaaa-mm-dd-hhmm", "texto": "<texto do /nota>" }' });
      return;
    }
    try {
      res.status(200).json(await receber(corpo));
    } catch (e) {
      console.error("receberNota:", e);
      res.status(500).json({ erro: "falha ao abrir o lote" });
    }
  },
);
