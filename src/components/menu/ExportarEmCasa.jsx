import { useEffect, useRef, useState } from "react";
import { X, Download, Check, Copy, Share2, ExternalLink } from "lucide-react";
import BotaoIcone from "../BotaoIcone";
import { baixarCsv } from "../../utils/csv";
import { CATEGORIAS_NAO_ALIMENTARES } from "../../utils/categorias";
import { montarTextoEmCasa, linhasCsvEmCasa, posicaoCategoria } from "../../utils/exportarCasa";
import { copiarTexto, podeCompartilhar, compartilharTexto, abrirNoClaude } from "../../utils/compartilhar";
import { TIPOGRAFIA, FONTE, RAIO, BORDA, BOTAO_PRIMARIO, BOTAO_SECUNDARIO } from "../../utils/estilos";

// Última seleção de categorias da exportação "em casa" — conveniência por
// aparelho, para não ter que remarcar tudo a cada exportação.
const CHAVE_CATEGORIAS_EXPORTAR = "quequefalta:exportarCasa:categorias";

function lerCategoriasExportar() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_CATEGORIAS_EXPORTAR));
    return Array.isArray(salvo) ? salvo : [];
  } catch {
    return [];
  }
}

function salvarCategoriasExportar(categorias) {
  try {
    localStorage.setItem(CHAVE_CATEGORIAS_EXPORTAR, JSON.stringify(categorias));
  } catch {
    // sem storage (aba anônima etc.) — só não lembra a seleção
  }
}

const mesmasCategorias = (a, b) => a.length === b.length && a.every((c) => b.includes(c));

// Tela interna "Exportar o que tem em casa": escolhe categorias e leva a lista
// como texto (compartilhar, copiar, abrir no claude.ai) ou como CSV.
function ExportarEmCasa({ voltarTela, itensEmCasa }) {
  const [categoriasExportar, setCategoriasExportar] = useState(lerCategoriasExportar);
  const [pergunta, setPergunta] = useState("");
  const [aviso, setAviso] = useState(null);
  const timerAvisoRef = useRef(null);
  useEffect(() => () => clearTimeout(timerAvisoRef.current), []);

  const categoriasEmCasa = [
    ...new Set(itensEmCasa.map((i) => i.categoria).filter(Boolean)),
  ].sort((a, b) => posicaoCategoria(a) - posicaoCategoria(b) || a.localeCompare(b, "pt-BR"));

  const alimentosEmCasa = categoriasEmCasa.filter((c) => !CATEGORIAS_NAO_ALIMENTARES.includes(c));
  const naoAlimentosEmCasa = categoriasEmCasa.filter((c) => CATEGORIAS_NAO_ALIMENTARES.includes(c));

  // A seleção lembrada pode citar categorias que hoje não têm item em casa —
  // só as presentes contam (rótulos e filtro).
  const selecionadasExportar = categoriasExportar.filter((c) => categoriasEmCasa.includes(c));

  const toggleCategoriaExportar = (cat) => {
    setCategoriasExportar(
      selecionadasExportar.includes(cat)
        ? selecionadasExportar.filter((c) => c !== cat)
        : [...selecionadasExportar, cat],
    );
  };

  const itensSelecionados =
    selecionadasExportar.length === 0
      ? itensEmCasa
      : itensEmCasa.filter((i) => selecionadasExportar.includes(i.categoria));
  const texto = montarTextoEmCasa(itensSelecionados, pergunta);

  const mostrarAviso = (mensagem) => {
    setAviso(mensagem);
    clearTimeout(timerAvisoRef.current);
    timerAvisoRef.current = setTimeout(() => setAviso(null), 4000);
  };
  const lembrarSelecao = () => salvarCategoriasExportar(selecionadasExportar);

  const compartilhar = async () => {
    lembrarSelecao();
    await compartilharTexto(texto);
  };
  const copiar = async () => {
    lembrarSelecao();
    mostrarAviso((await copiarTexto(texto)) ? "Texto copiado." : "Não consegui copiar. Selecione o texto acima e copie.");
  };
  const levarAoClaude = () => {
    lembrarSelecao();
    abrirNoClaude(texto);
    mostrarAviso("Abri o claude.ai com o texto. Se não aparecer, é só colar: ele já está copiado.");
  };
  const baixar = () => {
    lembrarSelecao();
    const { cabecalho, linhas } = linhasCsvEmCasa(itensSelecionados);
    baixarCsv("em-casa.csv", cabecalho, linhas);
  };

  const estiloAcao = {
    ...BOTAO_SECUNDARIO,
    padding: "12px 10px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    color: "var(--text)",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "4px",
        }}
      >
        <p style={{ ...TIPOGRAFIA.h2, color: "var(--text)" }}>
          Exportar o que tem em casa
        </p>
        <BotaoIcone
          icone={X}
          tamanho={22}
          rotulo="Fechar"
          onClick={voltarTela /* aberta direto pelo atalho do "Tem em casa": fecha o menu */}
          style={{ margin: "-6px -10px -6px 0" }}
        />
      </div>

      {itensEmCasa.length === 0 ? (
        <p style={{ color: "var(--text-soft)", ...TIPOGRAFIA.corpo, marginBottom: "4px" }}>
          Nenhum item marcado como tem em casa ainda.
        </p>
      ) : (
        <>
          <p style={{ color: "var(--text-soft)", ...TIPOGRAFIA.corpo, marginBottom: "4px" }}>
            Escolha as categorias. Sem seleção, vai tudo. Dá para levar como
            texto (para o claude.ai ou para alguém) ou baixar um CSV.
          </p>

          {/* Atalhos: marcam um conjunto de categorias de uma vez */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {[
              { rotulo: "🍎 Só alimentos", categorias: alimentosEmCasa },
              { rotulo: "🧴 Limpeza e higiene", categorias: naoAlimentosEmCasa },
            ]
              .filter((a) => a.categorias.length > 0)
              .map(({ rotulo, categorias }) => {
                const ativo = mesmasCategorias(selecionadasExportar, categorias);
                return (
                  <button
                    key={rotulo}
                    onClick={() => setCategoriasExportar(ativo ? [] : categorias)}
                    style={{
                      flex: 1,
                      whiteSpace: "nowrap",
                      padding: "10px",
                      border: `1.5px solid ${ativo ? "var(--laranja)" : "var(--borda-suave)"}`,
                      background: ativo ? "var(--amarelo-suave)" : "var(--bg)",
                      color: "var(--text)",
                      borderRadius: RAIO.md,
                      fontFamily: "Nunito, sans-serif",
                      fontWeight: FONTE.bold,
                      fontSize: FONTE.md,
                      cursor: "pointer",
                    }}
                  >
                    {rotulo}
                  </button>
                );
              })}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
            {categoriasEmCasa.map((cat) => {
              const selecionado = selecionadasExportar.includes(cat);
              return (
                <button
                  key={cat}
                  onClick={() => toggleCategoriaExportar(cat)}
                  style={{
                    padding: "8px 10px",
                    border: `1.5px solid ${selecionado ? "var(--amarelo-borda)" : "var(--borda-suave)"}`,
                    background: selecionado ? "var(--amarelo-suave)" : "var(--card)",
                    color: selecionado ? "var(--text)" : "var(--text-soft)",
                    borderRadius: RAIO.pill,
                    fontFamily: "Nunito, sans-serif",
                    fontWeight: FONTE.medio,
                    fontSize: FONTE.md,
                    cursor: "pointer",
                    transition: "all 0.2s",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    letterSpacing: "0.5px",
                  }}
                >
                  {selecionado && <Check size={14} color="var(--laranja)" />}
                  {cat}
                </button>
              );
            })}
          </div>

          <label htmlFor="exportar-pergunta" style={{ ...TIPOGRAFIA.label, color: "var(--text-soft)", marginTop: "4px" }}>
            Pergunta (opcional)
          </label>
          <textarea
            id="exportar-pergunta"
            value={pergunta}
            onChange={(e) => setPergunta(e.target.value)}
            rows={2}
            placeholder="Ex.: o que faço para o jantar com isso?"
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "10px 14px",
              borderRadius: RAIO.sm,
              border: BORDA,
              background: "var(--bg)",
              color: "var(--text)",
              fontFamily: "Nunito, sans-serif",
              fontSize: FONTE.campo,
              resize: "vertical",
            }}
          />

          {/* Prévia do texto que será levado */}
          <pre
            aria-label="Texto que será exportado"
            style={{
              margin: 0,
              maxHeight: "160px",
              overflowY: "auto",
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              padding: "10px 12px",
              borderRadius: RAIO.sm,
              background: "var(--bg)",
              color: "var(--text-soft)",
              fontFamily: "Nunito, sans-serif",
              fontSize: FONTE.sm,
              userSelect: "text",
            }}
          >
            {texto}
          </pre>

          {podeCompartilhar() && (
            <button
              onClick={compartilhar}
              style={{ padding: "14px", ...BOTAO_PRIMARIO, display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}
            >
              <Share2 size={18} /> Compartilhar texto
            </button>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            <button onClick={copiar} style={estiloAcao}>
              <Copy size={16} /> Copiar
            </button>
            <button onClick={levarAoClaude} style={estiloAcao}>
              <ExternalLink size={16} /> claude.ai
            </button>
            <button onClick={baixar} style={{ ...estiloAcao, gridColumn: "1 / -1" }}>
              <Download size={16} /> Baixar CSV
            </button>
          </div>
          {aviso && (
            <p role="status" style={{ ...TIPOGRAFIA.subcategoria, color: "var(--text-soft)", margin: 0 }}>
              {aviso}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default ExportarEmCasa;
