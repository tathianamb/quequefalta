// Texto e CSV do "Exportar o que tem em casa" (Menu): uma lista simples, por
// categoria, pensada para colar no claude.ai ou mandar para alguém.
import { ORDEM_CATEGORIAS } from './categorias'

// Mesma ordem da lista (alimentos primeiro, limpeza/higiene no fim).
export const posicaoCategoria = (cat) => {
  const i = ORDEM_CATEGORIAS.indexOf(cat)
  return i === -1 ? ORDEM_CATEGORIAS.length : i
}

const porNome = (a, b) => (a.nome ?? '').localeCompare(b.nome ?? '', 'pt-BR')
const nomeComMarca = (i) => (i.marcaPreferida ? `${i.nome} (${i.marcaPreferida})` : i.nome)

/**
 * "O que tenho em casa…" + uma linha por categoria + a pergunta, se houver.
 * @param {Array<{ nome, categoria, marcaPreferida? }>} itens
 * @param {string} pergunta
 */
export function montarTextoEmCasa(itens, pergunta = '') {
  const grupos = new Map()
  for (const item of [...itens].sort(porNome)) {
    const cat = item.categoria || 'Outros'
    if (!grupos.has(cat)) grupos.set(cat, [])
    grupos.get(cat).push(nomeComMarca(item))
  }
  const categorias = [...grupos.keys()].sort((a, b) => posicaoCategoria(a) - posicaoCategoria(b) || a.localeCompare(b, 'pt-BR'))
  const linhas = [
    'O que tenho em casa (lista do app QueQueFalta):',
    '',
    ...(categorias.length ? categorias.map((c) => `${c}: ${grupos.get(c).join(', ')}`) : ['(nada marcado como tem em casa)']),
  ]
  const p = pergunta.trim()
  if (p) linhas.push('', p)
  return linhas.join('\n')
}

export function linhasCsvEmCasa(itens) {
  return {
    cabecalho: ['nome', 'categoria', 'subcategoria', 'marca_preferida'],
    linhas: [...itens].sort(porNome).map((p) => [p.nome, p.categoria, p.subcategoria, p.marcaPreferida ?? '']),
  }
}
