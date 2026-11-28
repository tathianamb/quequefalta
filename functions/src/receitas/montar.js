// "Comi X" → receita pendente (registrarComida, receitaNutreai.js). Funções
// puras: a leitura do corpo e a conversão da receita que o nutreai pesquisou
// para o formato do app (src/components/receitas/ReceitaFormulario.jsx).
// Nada aqui usa IA: quem pesquisa e escreve a receita é a rotina do nutreai.

const simplificar = (t) =>
  String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// Mesmas unidades e apelidos do formulário de receita do app
// (ReceitaFormulario.jsx): ao mudar lá, mude aqui.
export const UNIDADES = ["", "un.", "g", "kg", "mL", "L", "xíc.", "cl. sopa", "cl. chá", "cl. café", "pitada", "lata", "pacote", "dente", "fatia", "ramo"];
const ALIAS_UNIDADE = {
  xicara: "xíc.", xicaras: "xíc.", "xícara": "xíc.", "xícaras": "xíc.", xic: "xíc.", "xíc": "xíc.",
  ml: "mL", mililitro: "mL", mililitros: "mL", l: "L", litro: "L", litros: "L",
  grama: "g", gramas: "g", quilo: "kg", quilos: "kg", quilograma: "kg",
  "colher de sopa": "cl. sopa", "colheres de sopa": "cl. sopa", "colher de chá": "cl. chá", "colheres de chá": "cl. chá",
  "colher de café": "cl. café", "colheres de café": "cl. café",
  unidade: "un.", unidades: "un.", und: "un.", un: "un.",
  pitadas: "pitada", latas: "lata", pacotes: "pacote", dentes: "dente", fatias: "fatia", ramos: "ramo",
};

export function normalizarUnidade(valor) {
  if (!valor) return "";
  const v = String(valor).toLowerCase().trim();
  return ALIAS_UNIDADE[v] ?? (UNIDADES.includes(valor) ? valor : "");
}

// Quantidade como o formulário aceita: "200", "1,5", "1/2", "1 1/2", "½".
const FRACOES = { "¼": "1/4", "½": "1/2", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅛": "1/8" };
const RE_QTD = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)$/;
export function normalizarQuantidade(valor) {
  if (valor == null || valor === "") return null;
  let s = String(valor).trim();
  for (const [f, r] of Object.entries(FRACOES)) s = s.split(f).join(` ${r}`).trim();
  s = s.replace(/\s+/g, " ");
  return RE_QTD.test(s) ? s.replace(",", ".") : null;
}

export const LIMITES = { nome: 120, ingredientes: 40, passos: 30, passo: 1000, observacao: 200, url: 500 };

const texto = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const inteiro = (v, min, max) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

/** Fonte { titulo, url } só com URL http(s); senão null. */
export function lerFonte(fonte) {
  const url = texto(fonte?.url, LIMITES.url);
  if (!/^https?:\/\/\S+$/i.test(url)) return null;
  return { titulo: texto(fonte?.titulo, LIMITES.nome) || null, url };
}

/**
 * Converte a receita que o nutreai mandou para o formato do app. Cada
 * ingrediente casa com o catálogo pelo produtoId (se existir), pelo nome do
 * produto ("produto") ou pelo próprio nome; o resto vira nomeTemp ("sem
 * cadastro"), que o app obriga a resolver antes de aprovar.
 * @param {object} bruta  { nome, porcoes?, tempoPreparo?, ingredientes: [{ produtoId?, produto?, nome, quantidade?, unidade?, observacao? }], passos: [], fonte? }
 * @param {Array<{ id, nome }>} catalogo
 * @returns {{ receita, semCadastro: string[] } | null}  null se faltar nome, ingrediente ou passo
 */
export function montarReceita(bruta, catalogo) {
  const porId = new Map(catalogo.map((p) => [p.id, p]));
  const porNome = new Map(catalogo.map((p) => [simplificar(p.nome), p]));
  const nome = texto(bruta?.nome, LIMITES.nome);
  const ingredientes = [];
  const semCadastro = [];
  for (const ing of (Array.isArray(bruta?.ingredientes) ? bruta.ingredientes : []).slice(0, LIMITES.ingredientes)) {
    const nomeIng = texto(ing?.nome, LIMITES.nome) || texto(ing?.produto, LIMITES.nome);
    if (!nomeIng) continue;
    const produto =
      (typeof ing?.produtoId === "string" && porId.get(ing.produtoId)) ||
      porNome.get(simplificar(ing?.produto)) ||
      porNome.get(simplificar(nomeIng));
    const comum = {
      quantidade: normalizarQuantidade(ing?.quantidade),
      unidade: normalizarUnidade(ing?.unidade),
      observacao: texto(ing?.observacao, LIMITES.observacao) || null,
    };
    if (produto) ingredientes.push({ produtoId: produto.id, nome: produto.nome, ...comum });
    else {
      ingredientes.push({ nomeTemp: nomeIng, nome: nomeIng, ...comum });
      semCadastro.push(nomeIng);
    }
  }
  const passos = (Array.isArray(bruta?.passos) ? bruta.passos : [])
    .map((p) => texto(p, LIMITES.passo))
    .filter(Boolean)
    .slice(0, LIMITES.passos);
  if (!nome || !ingredientes.length || !passos.length) return null;
  return {
    receita: {
      nome: nome.charAt(0).toUpperCase() + nome.slice(1),
      porcoes: inteiro(bruta?.porcoes, 1, 50),
      tempoPreparo: inteiro(bruta?.tempoPreparo, 1, 1440),
      ingredientes,
      passos,
    },
    semCadastro,
  };
}

/** Receita já existente com o mesmo nome (sem acento/caixa); não rejeitada vence. */
export function acharPorNome(receitas, nome) {
  const alvo = simplificar(nome);
  if (!alvo) return null;
  const iguais = receitas.filter((r) => simplificar(r.nome) === alvo);
  return iguais.find((r) => r.status !== "rejeitada") || iguais[0] || null;
}

const RE_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Corpo { prato|nome, data?, receitaId?, mensagemId?, receita? } → pedido, ou
 * null se inválido. `receita` é a receita pesquisada pelo nutreai (opcional:
 * sem ela, a função só reconhece receitas que já existem).
 */
export function lerCorpoComida(corpo, hoje) {
  const nome = texto(corpo?.prato ?? corpo?.nome, LIMITES.nome);
  if (!nome) return null;
  let data = hoje;
  if (corpo?.data != null) {
    const m = String(corpo.data).match(RE_DATA);
    const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (!m || d.getUTCDate() !== +m[3] || d.getUTCMonth() !== +m[2] - 1) return null;
    data = corpo.data;
  }
  const receitaId = typeof corpo?.receitaId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(corpo.receitaId) ? corpo.receitaId : null;
  const mensagemId = corpo?.mensagemId != null ? String(corpo.mensagemId).slice(0, 64) : null;
  const receita = corpo?.receita && typeof corpo.receita === "object" ? corpo.receita : null;
  return { nome, data, receitaId, mensagemId, receita };
}
