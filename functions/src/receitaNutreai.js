// registrarComida: quando a Tathiana diz ao bot do nutreai "comi X", a
// rotina do nutreai (Claude, na assinatura dela) chama esta função. Aqui não
// há IA nenhuma:
//   - se a receita já existe no app (receitaId, ou o nome da receita/do prato
//     sem acento/caixa), só anota a data em comidaEm (o "comemos", que o app
//     mostra e usa para ordenar sugestões); rejeitada não é recriada;
//   - senão, se veio a receita que o nutreai pesquisou, ela é conferida,
//     casada com o catálogo e gravada PENDENTE: só os admins veem até aprovar;
//   - sem receita, responde "precisa_receita" (o nutreai pesquisa e chama de novo).
//
//   POST, Authorization: Bearer <NUTREAI_LISTA_SEGREDO>
//   { "prato" | "nome", "data"?: "aaaa-mm-dd", "receitaId"?, "mensagemId"?,
//     "receita"?: { nome, porcoes?, tempoPreparo?, ingredientes: [{ produtoId?, produto?, nome, quantidade?, unidade?, observacao? }], passos: [], fonte?: { titulo?, url } } }
//   → 200 { status: ja_existe | criada | rejeitada | precisa_receita, receitaId, nome, statusReceita, ingredientesSemCadastro }
//   400 corpo ou receita inválidos, 401 segredo errado, 405 método.
//
// O texto que ela escreveu não é guardado (pode citar pessoas): receitas são
// legíveis por qualquer conta logada do app. Regras puras em receitas/montar.js.
import { onRequest } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { NUTREAI_LISTA_SEGREDO, NUTREAI_CASA_UID, autorizar, casaUid } from "./nutreai/autenticacao.js";
import { montarReceita, acharPorNome, lerCorpoComida, lerFonte } from "./receitas/montar.js";

// Dia de hoje no Brasil (aaaa-mm-dd), para quando o nutreai não manda a data.
const hojeEmSaoPaulo = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

class ReceitaInvalida extends Error {}

const resultado = (status, receita, extra = {}) => ({
  status,
  receitaId: receita?.id ?? null,
  nome: receita?.nome ?? null,
  statusReceita: null,
  ingredientesSemCadastro: [],
  ...extra,
});

async function anotarComida(db, receita, data) {
  if (receita.status === "rejeitada") return resultado("rejeitada", receita);
  // arrayUnion: a mesma data duas vezes fica uma só (chamada repetida não duplica).
  await db.collection("receitas").doc(receita.id).update({ comidaEm: FieldValue.arrayUnion(data) });
  return resultado("ja_existe", receita, { statusReceita: receita.status });
}

async function registrar(pedido) {
  const db = getFirestore();
  const receitas = (await db.collection("receitas").get()).docs.map((d) => ({ id: d.id, ...d.data() }));

  const existente =
    (pedido.receitaId && receitas.find((r) => r.id === pedido.receitaId)) ||
    acharPorNome(receitas, pedido.receita?.nome) ||
    acharPorNome(receitas, pedido.nome);
  if (existente) return anotarComida(db, existente, pedido.data);

  if (!pedido.receita) return resultado("precisa_receita", { nome: pedido.nome });

  const catalogo = (await db.collection("catalogo").get()).docs.map((d) => ({ id: d.id, nome: d.data().nome }));
  const montada = montarReceita(pedido.receita, catalogo);
  if (!montada) throw new ReceitaInvalida("a receita precisa de nome, ingredientes e passos");

  const ref = await db.collection("receitas").add({
    ...montada.receita,
    foto: null,
    status: "pendente",
    origem: "nutreai",
    fonte: lerFonte(pedido.receita.fonte),
    mensagemId: pedido.mensagemId,
    comidaEm: [pedido.data],
    criadaPor: casaUid(),
    criadaEm: FieldValue.serverTimestamp(),
  });
  return resultado("criada", { id: ref.id, nome: montada.receita.nome }, {
    statusReceita: "pendente",
    ingredientesSemCadastro: montada.semCadastro,
  });
}

export const registrarComida = onRequest(
  {
    region: "southamerica-east1",
    secrets: [NUTREAI_LISTA_SEGREDO, NUTREAI_CASA_UID],
    timeoutSeconds: 60,
    memory: "256MiB",
    maxInstances: 1,
  },
  async (req, res) => {
    if (!autorizar(req, res)) return;
    const pedido = lerCorpoComida(req.body, hojeEmSaoPaulo());
    if (!pedido) {
      res.status(400).json({ erro: 'corpo esperado: { "prato": "...", "data"?: "aaaa-mm-dd", "receitaId"?, "receita"? }' });
      return;
    }
    try {
      res.status(200).json(await registrar(pedido));
    } catch (e) {
      if (e instanceof ReceitaInvalida) {
        res.status(400).json({ erro: e.message });
        return;
      }
      console.error("registrarComida:", e);
      res.status(500).json({ erro: "falha ao gravar" });
    }
  },
);
