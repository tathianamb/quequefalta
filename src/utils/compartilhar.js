// Copiar e compartilhar texto pelo navegador.

// Clipboard API exige contexto seguro; o fallback com textarea cobre o resto.
export async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = texto
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(area)
      return ok
    } catch {
      return false
    }
  }
}

// Folha de compartilhamento do sistema (celular): WhatsApp, app do Claude etc.
export const podeCompartilhar = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function'

// Devolve false se a pessoa cancelou ou o navegador recusou.
export async function compartilharTexto(texto) {
  try {
    await navigator.share({ text: texto })
    return true
  } catch {
    return false
  }
}

// Abre uma conversa nova no claude.ai com o texto no campo de mensagem. Copia
// antes, porque um texto longo pode não caber no endereço: aí é só colar.
// Precisa rodar no próprio toque (abrir aba depois de esperar é bloqueado).
export function abrirNoClaude(texto) {
  copiarTexto(texto)
  window.open(`https://claude.ai/new?q=${encodeURIComponent(texto)}`, '_blank', 'noopener')
}
