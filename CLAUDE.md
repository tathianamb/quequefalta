# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**QueQueFalta** is a shared grocery list PWA for home use, built with React 19 + Vite and Firebase (Firestore + Google Auth). It is hosted on GitHub Pages under the path `/quequefalta/`. Mobile-first (max-width 480px). The frontend has no automated tests; `functions/` has a few (`node --test`).

A second, separate codebase lives in `functions/`: Firebase Cloud Functions (Node 22, ESM; the runtime is set in both `firebase.json` and `functions/package.json` `engines`) implementing a Telegram bot that lets a user paste a grocery receipt (as pasted table text) and register prices into the same Firestore catalog without opening the app, plus `pedirNaLista` and `registrarComida`, used by the nutreai, and `receberNota`, used by the right-arm (see the right-arm section). No AI API is used anywhere in this repo (the in-app chat and Gemini were removed in 11/2026). `functions/src/precos/variacao.js` is also imported by the app (no dependencies allowed there).

## Commands

### Frontend (repo root)

```bash
npm install --legacy-peer-deps       # install dependencies (legacy flag required)
npm run dev                          # dev server (Vite HMR)
npm run build                        # production build → ./dist
npm run preview                      # preview production build locally
npm run lint                         # ESLint
```

### Cloud Functions (`functions/`)

No `lint`/`test`/`build` scripts exist in `functions/package.json`. Validate changes before deploying (test files: `src/parser/*.test.js`, `src/precos/variacao.test.js`, `src/lista/decidir.test.js`, `src/receitas/montar.test.js`, `src/notas/receber.test.js`):

```bash
cd functions
node --check src/path/to/file.js                                       # syntax check a changed file
node -e "import('./index.js').then(()=>console.log('OK'))"              # verify the module graph loads
node --test src/parser/*.test.js src/precos/*.test.js src/lista/*.test.js src/receitas/*.test.js src/notas/*.test.js   # run the tests
firebase deploy --only functions:telegramWebhook                        # deploy one function (see functions/index.js for all exports)
```

Firestore security rules live in `firestore.rules` and are published separately with `firebase deploy --only firestore:rules`. Client writes to a collection without a `match` block fail; collections used only by the bot (Admin SDK) don't need one.

On Windows, `npm`/`firebase` subprocesses sometimes fail to resolve `node` even when it's on the interactive shell's PATH — prefix commands with `C:\Program Files\nodejs` (PowerShell) or `/c/Program Files/nodejs` (Git Bash) if that happens.

## Git

Commit and push directly to `main` (no feature branch, no pull request), unless the user asks otherwise. A push to `main` triggers `.github/workflows/deploy.yml`, which publishes the frontend to GitHub Pages; Cloud Functions are not deployed by it (use `firebase deploy`).

## Environment

Requires a `.env` at the root with Firebase credentials:

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

In CI/CD (`.github/workflows/deploy.yml`), these are injected from GitHub repository secrets on every push to `main`.

`functions/` uses Firebase secrets instead (`defineSecret`), provisioned via `firebase functions:secrets:set`: `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` (bot), `NUTREAI_LISTA_SEGREDO` and `NUTREAI_CASA_UID` (the nutreai door, see the nutreai section), and `RIGHTARM_NOTA_SEGREDO` (the right-arm door). Values set via the Firebase CLI on Windows can pick up a trailing `\r\n` or BOM; the code strips this at read time via `limpar()` (`functions/src/segredos.js`) — keep that in mind if secrets ever appear invalid despite being set correctly.

## Architecture — Frontend

### Entry point & routing

`src/App.jsx` is the central coordinator: Firebase auth state, active list selection, URL param `?lista=<id>` for shared list joining, and routing between `Login` and `Home` screens. There is no router library and no global state — everything flows via props.

`src/hooks/useBackStack.js` fakes Android/browser back-button navigation for this router-less SPA: the whole stack takes a single collapsed `history.pushState` entry, and `pushBack(fn, chave)` registers a closure that reverses the current UI transition (e.g. closing a modal) when the user presses back. In-app "← Voltar" buttons call `voltar()` (same as the device back). Anything closed another way (X, backdrop, save, tab switch) must call `descartar(chave)` so its entry leaves the stack — otherwise the next device back is a dead tap or reopens a closed screen. `trocar(chave, fn)` replaces a flow's entries (e.g. after a recipe is sent). Keys in use: `produto`, `menu` (also the Menu's inner screens), `sugestoes`, `ordenacao`, `filtro`, `receita`, `dica`. Used throughout `Home.jsx`, and passed as props to `Menu` and `FiltroCategoria`.

### Real-time data hooks

All Firestore reads use `onSnapshot` listeners inside custom hooks:

- `src/hooks/useLista.js` — items in the active list (`listas/{listaId}/lista/`). Exposes `adicionarItem`, `adicionarItemComprado`, `alternarEmCasa`, `toggleComprado`, `removerItem`, `erro`, `avisoGravacao`. Writes never wait for the server (a Firestore write promise only resolves on server ack, which hangs on weak signal in the market): each function decides synchronously from local state, returns the decision right away, and handles the promise's error itself. Duplicate protection lives here: refs with the last snapshot's produtoIds plus the ones being created, checked synchronously before `addDoc` — never rely on the render-time `lista` for this.
- `src/hooks/useCatalogo.js` — global product catalog (`catalogo/`), auto-sorted pt-BR.
- `src/hooks/useSugestoes.js` — product suggestions + one-admin approval flow. Exposes `pendentes`, `aprovar`, `rejeitar`, `atualizar`.
- `src/hooks/useReceitas.js` — recipes (`receitas/`) with a similar approval flow. Exposes `aprovadas`, `pendentes`, `sugerir`, `aprovar`, `rejeitar`, `atualizar`. `sugerir()` auto-approves unless an ingredient references an uncatalogued product (`nomeTemp`) or `dados.status` is `pendente` ("Salvar rascunho"), in which case it goes to `pendente`. There is no UI to delete a recipe.
- `src/hooks/useDicas.js` — blog-style tips (`dicas/`), newest first. Exposes `dicas`, `criar`, `atualizar`, `deletar`. Admin-only writes, no approval flow.
- `src/hooks/useTelegramVinculo.js` — watches `usuarios/{uid}.telegramChatId` to reflect Telegram account linking in real time. Exposes `vinculado`, `gerarCodigo()`, `desvincular()`.
- `src/hooks/useTema.js` — light/dark/system theme; persists to localStorage (`tema`: `claro` | `escuro` | absent = Auto) and sets `data-tema` on `<html>`. Both palettes live in `src/index.css`; `src/main.jsx` applies the saved theme before the first render (no light flash).

### Firestore schema

```js
catalogo/{produtoId}
  ├── nome, categoria, subcategoria, receitas[]
  ├── grupoSubstituicao[] # tags (strings) of interchangeable products, e.g. "Carne moída"
  ├── generico            # true = só ingrediente de receita ("Óleo"): fora do catálogo do app (exceto modo admin) e do match do bot
  ├── marcaPreferida      # optional; shown next to the name, searchable, and "onde comprar" only uses its prices when it has any
  └── historico[]         # price records: mercado, preco (list unit price), data, observacao, listaAtiva (+ quantidade, unidade 'un'|'kg', precoPago when discounted — from bot notes; + marca, tamanho, medida 'g'|'ml'|'un'|'m' when known — see "Marca e tamanho")

listas/{listaId}          # listaId == uid of the list owner
  ├── criadaPor, participantes[]
  └── lista/{itemId}      # subcollection: items on this list
      ├── produtoId        # referência ao catalogo/{produtoId}
      └── comprado
      # nome, categoria, subcategoria, grupoSubstituicao são lidos do catálogo em tempo de renderização via produtoId

usuarios/{uid}
  ├── nome, email, listaAtiva
  ├── listas[]            # array of listaIds the user belongs to
  └── telegramChatId       # set once the Telegram bot is linked (see Telegram bot section)

sugestoes/{sugestaoId}
  ├── nome, categoria, subcategoria, sugeridoPor, listaAtiva
  ├── precoSugerido, mercadoSugerido, dataSugerida   # set by the bot; the price is recorded on approval
  ├── nomeNota, quantidadeSugerida, unidadeSugerida, precoPagoSugerido, marcaSugerida, tamanhoSugerido, medidaSugerida  # also from the bot
  ├── produtoId, apelidoPendente   # set on approval; the bot then learns nomeNota → produtoId (aprenderSugestoesAprovadas)
  ├── status: 'pendente' → 'aprovado' | 'rejeitado'
  └── aprovadores[]       # uid of the admin who approved

receitas/{receitaId}
  ├── nome, foto, tempoPreparo, porcoes
  ├── ingredientes[]      # each: produtoId OR nomeTemp, + nome, quantidade, unidade, observacao (_qtdErro in drafts)
  ├── passos[]
  ├── status: 'pendente' | 'aprovada' | 'rejeitada'
  ├── comidaEm[]          # 'aaaa-mm-dd' days the house ate it (registrarComida); shown on the card, used by "relevância"
  ├── origem, fonte, mensagemId   # origem 'nutreai' = researched by the nutreai routine, saved by registrarComida; fonte { titulo, url }
  └── criadaPor/criadaEm, aprovadoPor/aprovadoEm, rejeitadoPor/rejeitadoEm  # single admin uid, not an array

dicas/{dicaId}
  ├── titulo, texto       # texto uses a light Markdown subset (see src/utils/textoDica.js)
  └── criadaPor, autorNome, criadaEm, atualizadaEm

codigosVinculo/{codigo}   # 6-digit code generated in-app to link a Telegram chat, 10-min expiry
telegramVinculos/{chatId} # ativo boolean, set by desvincularTelegram

lotesNotaFiscal/{loteId}       # in-progress receipt batch: mercado, dataDaNota, totalNota, somaItens, linhasIgnoradas, itens[] (with marca, semMarca, tamanho, medida), aguardandoMarcas (bot-only, see Telegram bot section)
filaRevisaoNotas/{itemId}      # global queue of unmatched receipt items awaiting review (bot-only)
apelidosNota/{nomeNormalizado} # learned "receipt text → produtoId" memory: produtoId, usos, nomeNota, + marca/semMarca/tamanho/medida of that text (bot-only)
idasMercado/{loteId}           # planned vs. bought per trip: planejados, compradosDaLista[], extras[], esquecidos[], valorTotal (sum of lines), totalNota, valorExtras (bot-only)
```

### Firestore operations outside hooks

`src/config/lista.js` contains non-realtime list operations (create, join, switch active list, leave) used by `Menu.jsx` and `App.jsx`.

`src/config/sugestoes.js` — `sugerirProduto()`, the single place the app creates a `sugestoes` doc (deduped by normalized name against pending ones, like the bot).

`src/config/telegram.js` contains the app-side half of Telegram account linking: `gerarCodigoVinculo(usuario)` creates the 6-digit code doc; `desvincularTelegram(usuario, chatId)` clears the link on both `usuarios/{uid}` and `telegramVinculos/{chatId}`.

### Pages

- `src/pages/Home.jsx` — main screen after login, a thin coordinator: data hooks, the single `useBackStack` instance (passed down as props — never call it in children), modal state (produto, menu, sugestões do mês, ordenação) and shared memos. **Four-tab** bottom nav (`lista` / `catalogo` / `receitas` / `dicas`) — labels must stay short to fit 4 across at 360px. The parts live in `src/components/home/`: `CabecalhoHome`, `AbaLista`, `AbaCatalogo`, `AbaReceitas`, `AbaDicas`, `NavInferior`, `SugestoesPendentesAdmin`, `ReceitasPendentesAdmin`, `OrdenacaoReceitas`, `EstadoVazio`, `AvisoErro`. Navigation state lives in hooks called by Home: `useAbasHome` (aba, busca, grupoFiltro, tab switching), `useNavegacaoReceitas` (`telaReceita`: lista/detalhe/texto/formulario) and `useNavegacaoDicas` (`telaDica`: lista/detalhe/formulario); plus `useAvisoErro` and `useAgrupamentoLista`. Pure list helpers (filter, group by category/market, sort recipes, filter tips) are in `src/utils/listagens.js`. Rare screens (SugestoesMes, ReceitaTexto, ReceitaFormulario, DicaFormulario) are `React.lazy`.
- `src/pages/Login.jsx` — Google sign-in via `signInWithPopup`.

### Key components

- `Menu.jsx` — bottom-sheet with profile, theme toggle, list management (share/switch/leave), suggestion form, Telegram account linking, admin access, and sign-out. It keeps the current inner screen (`tela`) and routes to `src/components/menu/`: `SugerirProduto`, `VincularTelegram`, `ExportarEmCasa`, `GruposFamiliares`, `SeletorTema`, `ItemMenu`.
- Shared UI: `Folha` (bottom sheet: overlay, header with close, Esc, `role="dialog"`), `BotaoIcone` (40px icon button with `aria-label`), `Confirmacao` (confirm dialog, `destrutiva` variant), `CaixaMarcacao` (the 28px square toggle used for "na lista"/"tem em casa" everywhere), `useTeclaEsc` (Esc stack so only the topmost sheet/dialog reacts). Use these instead of hand-rolling overlays, icon buttons or `window.confirm`.
- `ProdutoItem.jsx` — single product card. Behavior differs by `contexto` prop: `'lista'` toggles `comprado`; `'catalogo'` adds/removes from active list via the checkbox, and a house button on the right toggles "tem em casa" (`alternarEmCasa` in `useLista`: creates the item already bought, or flips `comprado`; turning it off leaves the item on the list to buy).
- `CategoriaGrupo.jsx` — collapsible category section; auto-expands when `busca` is non-empty.
- `DetalhesProduto.jsx` — product detail modal with price history, price registration form (list context only, blocks duplicate mercado+data registration), and admin attribute/name/category editing.
- `FiltroCategoria.jsx` — multi-select category filter modal with optional `botoesExtras` slot.
- `dicas/DicaLista.jsx`, `DicaDetalhe.jsx`, `DicaFormulario.jsx` — tips list, reading view, and admin write/edit form with preview. Text formatting (`## subtítulo`, `- item`, `1. passo`, `**negrito**`, `[texto](https://...)` and bare `https://` URLs) is parsed by `src/utils/textoDica.js` and rendered as React elements (no `dangerouslySetInnerHTML`). Only `http(s)` URLs become links.
- `receitas/ReceitaLista.jsx`, `ReceitaDetalhe.jsx`, `ReceitaFormulario.jsx`, `ReceitaTexto.jsx` — recipe browsing, detail (ingredient checklist with substitution-group support, "add missing to list"), creation/edit form, and a paste-to-parse screen (`src/utils/parseReceita.js` pre-fills the form from free text).

### Design tokens & styling

All components use **inline styles only** — no CSS modules, no Tailwind. Constants come from:

- `src/utils/estilos.js` — `FONTE`, `RAIO`, `COR`, `TIPOGRAFIA`, `BOTAO_PRIMARIO`, `BOTAO_SECUNDARIO`
- `src/utils/categorias.js` — `COR_CATEGORIA` (19 categories with hex colors), `ORDEM_CATEGORIAS`, `corDaCategoria()`
- `src/index.css` — CSS custom properties (`--text`, `--bg`, `--card`, `--amarelo`, `--laranja`, `--verde`, etc.); dark mode overrides these at runtime via `useTema`.

### Admins

Defined by email in `src/config/admins.js` (`isAdmin(email)` helper) and mirrored in `firestore.rules` (`ehAdmin()`): change both together. One admin approval is enough for a suggestion to enter the catalog.

### Key behaviors

- **Grupo familiar** (antes "lista compartilhada"): `?lista=<id>` adds that list to the user's `listas[]` right away (the in-app modal only asks whether to switch to it), and quem entra passa a fazer parte da casa do dono. A casa é a lista ativa: a exportação lê os itens em casa dela, e trocar a lista ativa troca de casa.
- **Ingrediente "em casa" nas receitas**: regra única em `src/utils/ingredientesEmCasa.js`, usada pelo detalhe, pelo cartão ("faltam N de M") e pela ordenação por relevância. Um ingrediente-produto conta como em casa se o próprio produto estiver em casa **ou qualquer item em casa compartilhar um `grupoSubstituicao` com ele** (nomes comparados sem acento/caixa). Os grupos são substituição por uso: nas proteínas são usos do corte ("Bife", "Carne moída"…, mistura de animais é aceita); nos demais, variantes intercambiáveis ("Óleo", "Vinagre", "Leite"…). Integral/baixo índice glicêmico nunca entra no mesmo grupo do refinado. Produto `generico` (Óleo, Sal, Leite) não entra na lista de compras: "Adicionar faltantes" troca pela variante do grupo que a casa mais registrou preço (`escolherVariante`) ou, sem pista, abre o catálogo filtrado pelo grupo. O bot carrega o catálogo sem genéricos via `carregarCatalogoParaMatch` (`functions/src/firestore/catalogo.js`).
- **Exportar o que tem em casa** (Menu, ou o ícone no grupo "Tem em casa" da lista; `src/components/menu/ExportarEmCasa.jsx`): escolhe categorias e leva a lista como texto livre — uma linha por categoria, com a marca preferida, e uma instrução curta para o Claude considerar esses itens nas perguntas seguintes (`montarTextoEmCasa` em `src/utils/exportarCasa.js`) — para compartilhar (Web Share), copiar ou abrir no claude.ai (`src/utils/compartilhar.js`), ou baixa um CSV. Substitui o antigo chat do app: não há IA no app nem no servidor, e o único contexto exportado são os itens em casa (sem pessoas, restrições ou observações).
- **Marca e tamanho** (`functions/src/precos/variacao.js`, importado também pelo app via `src/utils/precos.js`, então tem de seguir sem dependências): o nome do produto é só o produto ("Biscoito doce"); marca e tamanho da embalagem ficam em cada registro do `historico`. O mesmo arquivo define os mercados equivalentes (`mercadoCanonico`: "Max Muffato"/"Max atacadista" → "Max", "Casa Avenida" → "Avenida"), o preço por kg/L/un (`precoPorMedida`; `unidade: 'kg'` = a peso) e o preço repetido (`jaRegistrado`: mesmo mercado e dia, e nada que diferencie — marca e tamanho iguais quando os dois lados sabem; sem eles, no bot o preço decide e no app o registro é barrado).
- **Onde comprar / Sugestões do mês** (aba Lista): um seletor "Categoria | Mercado" agrupa os itens a comprar pelo mercado com o menor preço *atual* (`precosAtuais`: o registro mais recente de cada mercado e variação — um registro substitui os mais velhos que ele não contradiz; ignora preços com mais de 120 dias se houver algum mais novo; com `marcaPreferida`, só os preços dela; compara por kg/L quando todos os candidatos têm tamanho na mesma medida, senão pelo preço; `ondeComprar` em `src/utils/precos.js`); a escolha fica no `localStorage` do aparelho. "Sugestões do mês" (`src/components/SugestoesMes.jsx`, regra em `src/utils/sugestoesMes.js`) lê o `historico` dos últimos 60 dias com o `listaAtiva` da casa, agrupa em idas (mercado + dia) e sugere marcados os recorrentes (2+ idas, ou presentes numa ida com 8+ produtos); os comprados uma vez numa ida pequena vão para "Avulsos", desmarcados. A lista não tem quantidade, então nada disso estima total.
- **Offline**: Firestore uses the default in-memory cache (no persistent cache — opening the app with no network is not supported, by choice); the Service Worker (via `vite-plugin-pwa`, `registerType: 'autoUpdate'`) caches assets. Writes made while the app is open without signal are queued and synced on reconnect, which is why the UI never awaits write promises.
- **Base path**: `vite.config.js` sets `base: '/quequefalta/'` — required for GitHub Pages and the PWA manifest's `start_url`.

## Architecture — Telegram bot (`functions/`)

`functions/index.js` exports four functions: `telegramWebhook` (the bot, prices only, no AI), `pedirNaLista` and `registrarComida` (the nutreai writing to the house list and asking for recipes, see the nutreai section), and `receberNota` (the right-arm sending a receipt read from a photo, see the right-arm section). `telegramWebhook` (`functions/src/telegramWebhook.js`, region `southamerica-east1`) receives Telegram updates via webhook, validates the `X-Telegram-Bot-Api-Secret-Token` header, and **always** responds `200 ok` at the end regardless of outcome — a past bug had an early `return` inside the handler's `try/catch` skip that response and hang the connection until Cloud Run's 60s timeout, so any change to the routing logic must preserve that invariant (business logic lives in a separate `processarUpdate()` so no code path can bypass the final `res.send`).

### Directory layout

- `comandos/` — Telegram command handlers: `callback.js` (inline-button callback router, largest file), `vincular.js` (`/vincular <code>`), `tabela.js` (handles a pasted price table), `revisar.js` (item-by-item review mechanic, shared by the global queue and the batch flow), `etapasLote.js` (renders the 4 fixed steps of a batch), `resumoLote.js` (line/button text formatting shared across steps), `help.js`.
- `firestore/` — data-access helpers: `vinculos.js` (chatId↔uid links), `lotes.js` (`lotesNotaFiscal` CRUD), `revisao.js` (`filaRevisaoNotas` CRUD), `historico.js` (`registrarPreco`, `produtoJaTemRegistro` duplicate check), `sugestoes.js` (`criarSugestaoDeProduto`, dedupes against pending suggestions by normalized name), `catalogo.js` (catalog for matching, without generics), `apelidos.js` (learned receipt-name memory, see below), `emCasa.js` (marks bought products as "tem em casa", see below), `idas.js` (planned vs. bought per trip, see below).- `matching/fuzzyMatch.js` — fuzzy-matches a parsed item name against the catalog (token-based scoring, excludes function words like "de/do/da", weighted substring matching). Two thresholds: auto-match vs. suggestion.
- `parser/nota.js` — parses the `/nota` text (format documented in `docs/template-nota.md`, which is also the user-facing reference — keep both in sync, plus `TEMPLATE_CURTO` shown by `/help`). The header has `Mercado:`, `Data:` and an optional `Total:`. Each item line is `item; qtd; un; unit; desc; pago; marca; tam`, separated by `;` or tab; empty `desc` means 0 and empty `pago` means qtd × unit − desc; `marca` and `tam` are optional (`-` = sem marca).
- `parser/marcaTamanho.js` — fills brand and package size per item: note columns > the `apelidosNota` memory of that text > the name (size like "473ML", or a brand already seen in the catalog). Also parses the reply to the "🏷️ Marca e tamanho" button (steps 1 and 4): one line per item, `número; marca; tamanho`. Like "✏️ Corrigir nome", the question and the reply are deleted and the original screen is edited (`lote.aguardandoMarcas`). It returns `{ formato, mercado, data, totalNota, somaItens, linhasIgnoradas[], itens[] }`, and `avisoDeTotal` flags a sum that differs from the total by more than R$ 0,05; step 1 shows that warning and the unread lines. Text without a `Chave:` header falls back to `parser/tabela.js`, the old undocumented format (mercado+date first line, space/tab rows).
- `telegram/` — Bot API client layer: `api.js` (`criarClienteTelegram`: sendMessage/editMessageText/answerCallbackQuery/deleteMessage), `enviarOuEditar.js` (send-or-edit helper — pass a `messageId` to edit an existing message instead of sending a new one), `teclados.js` (inline keyboard builders; `callback_data` values are kept short — see below).

### Batch confirmation flow (4 fixed steps)

Sending `/nota` with a pasted table creates a `lotesNotaFiscal` document and walks the user through 4 fixed steps via `etapasLote.js`, navigable freely forward/back (`lote_ant`/`lote_prox` callbacks), each step always shown even when empty:

1. **Resumo** — every item with its match status.
2. **Revisão dos itens com match** — one button per matched item; tapping it removes that match (`lote_rm`), sending it to step 3.
3. **Revisão dos itens sem match** — reuses the same item-by-item mechanic as `/revisar`/`/adiados` (see below), scoped to `lote.itens[]` instead of the global queue.
4. **Finalizar** — preview of how many prices will be recorded vs. sent to the review queue, then `lote_fin` commits.

All button-driven navigation **edits the existing message** (via `enviarOuEditar` + `messageId`) instead of sending a new one, to avoid flooding the chat. One-off confirmations (e.g. "✅ Preço registrado!") are no longer sent as separate messages either — they're passed as a `prefixo` string that gets prepended to the next screen's text in the same edit (`mostrarEtapa`/`mostrarEtapa3`/`mostrarProximoDaMesmaLista` all take an optional trailing `prefixo` arg). The one case that still requires a free-text reply ("✏️ Corrigir nome") necessarily sends the question as a new message (Telegram can't "edit and await a reply"), but once the user answers, `telegramWebhook.js` deletes both the question and the user's answer (`telegram.apagarMensagem`, best-effort) and edits the original screen — so a rename leaves no trace in the chat history, matching every other revision action.

### Duplicate-price protection

Before a batch is created, each matched item is checked against the target product's `historico` for an existing entry with the same `mercado`+`data` and nothing that tells them apart (brand, size or, when either side doesn't know those, the price — `jaRegistrado` in `precos/variacao.js`, via `produtoJaTemRegistro`); matches are flagged `jaRegistrado` and shown with a ⚠️ instead of ✅. Advancing past step 2 without manually removing (❌) a flagged item auto-discards it (`statusMatch: "descartado"`) so it's silently skipped at finalize — that's the implicit "yes, this is really a duplicate" confirmation. Clicking ❌ on a flagged item instead routes it into normal step-3 review (it may be a false positive: same mercado/data, different product).

The same check runs again when a product is chosen manually in step 3 or via `/revisar`/`/adiados`; if it would duplicate, the bot offers an explicit "✅ Aceitar (não gravar de novo)" button rather than silently registering — accepting marks the item resolved without writing a new `historico` entry (`revisao.duplicataAceita: true`), which `finalizarLote` and the step-4 preview count both special-case to exclude from "will be recorded."

Every `registrarPreco()` call also takes an optional `nomeNota`, written into the `historico` entry's `observacao` (e.g. `Registrado via Telegram — nota: "Queijo Prato Lanche Frimesa"`) — the catalog product name is often more generic than what's printed on the receipt, so this preserves the exact wording/brand from the note. It is always the original receipt text (`nomeOriginalDoItem`), never the "✏️ Corrigir nome" one. `registrarPreco` also writes `marca`/`tamanho`/`medida` when known and stores the canonical market name.

### Global review queue (`/revisar`, `/adiados`)

Items with no catalog match that aren't resolved during a batch land in `filaRevisaoNotas` (status `pendente` or `ignorado`) and can be resolved later, independent of the batch that created them. `revisar.js` abstracts the item-by-item mechanic behind a "source" interface (`buscarProximo()`/`contar()`) so the same UI code serves both this global queue and step 3 of the batch flow.

Item-by-item review offers: pick a suggested catalog match, correct the parsed name (free-text reply), suggest it as a brand-new product, or defer it.

**Undo (`rv_desf`).** In the global queue, picking a product writes the price immediately; the exact `historico` entry is saved on the queue item (`registro`, plus `statusAnterior`) and the next screen carries a "↩️ Desfazer" button that `arrayRemove`s that entry and returns the item to its original list. Inside a batch, step 3 never writes — `produtoIdResolvido` is only committed by `finalizarLote` — so step 3 lists every already-decided item with a "↩️" button that just clears its `revisao`. For anything older, admins can delete individual `historico` entries in the app (trash icon in `DetalhesProduto`, admin mode).

**"Suggest new product" timing differs by context.** In the global queue, tapping it creates the `sugestoes` doc immediately (deduped by normalized name against existing pending suggestions). Inside a batch (step 3), it's deferred: the tap only marks `revisao.sugestaoPendente: true` on the lote item (reversible — nothing is written outside the lote yet) and the item drops out of step-3 review. The `sugestoes` doc is only actually created inside `finalizarLote` when the batch is confirmed at step 4, alongside registering the other items' prices. This exists because an accidental tap (e.g. meaning to hit "Corrigir nome") used to leave an orphaned suggestion in Firestore with no easy undo; canceling the whole batch (`/cancelar`) is currently the only way to back out of a pending one before finalizing.

### Learned matches (`apelidosNota`)

Every item keeps `nomeOriginal` (the text as printed on the receipt) next to `nomeExtraido` (which "✏️ Corrigir nome" overwrites). Whenever an item ends up tied to a product — kept in step 2 (including auto-discarded duplicates), chosen in step 3 (learned at `finalizarLote`), or resolved in the global queue — `aprenderApelido(nomeOriginal, produtoId)` records it (same product → `usos+1`; different product → latest decision wins). When a new table is parsed, `tratarTabela` looks up each name in `apelidosNota` **before** the fuzzy match; a hit becomes the match with `origemMatch: "apelido"`, shown with 🧠. ❌ on a 🧠 match deletes the alias; "↩️ Desfazer" in the global queue decrements it. Learning is best-effort (`aprenderSemFalhar`) and must never break `finalizarLote`. Items created before this existed have no `nomeOriginal`; `nomeOriginalDoItem()` falls back to `nomeExtraido`.

### Bought items go to "tem em casa" (`emCasa.js`)

A note dated within the last `DIAS_NOTA_RECENTE` (7) days counts as a purchase made now. `finalizarLote` marks every item that ended tied to a product as em casa in the house's `listaAtiva`, including duplicates whose price was already recorded. Products not yet on the list are created with `comprado: true`, and products waiting to be bought are flipped to `comprado: true`. The same applies when an item is resolved in the global queue. There, the change is saved on the queue item (`emCasa: { listaAtiva, efeito, itemId }`) so that "↩️ Desfazer" can revert it. Older notes only record prices. Failures are logged and never block the price writes (`marcarEmCasaSemFalhar`).

### Planned vs. bought (`idasMercado`)

For a recent note, `finalizarLote` compares the note with the house list **before** marking anything em casa, and writes `idasMercado/{loteId}`:
- `compradosDaLista`: note lines whose product was on the list to buy.
- `extras`: every other line. These are products not on the list, repurchases of something already em casa, and lines without a catalog product. Each line carries its value: the note's total, or price × quantity.
- `esquecidos`: products that stayed on the list without being bought. The list is shared across markets, so this also includes what was meant for another market.

A re-sent note, where every linked product is a duplicate price, is skipped. The bot's final message shows a one-line summary of the trip.

The parser now keeps `quantidade` and `total` per line. Repeated lines in a note are summed. Quantity and unit flow from the lote and the review queue into `historico` through `registrarPreco`.

A local, gitignored script, `functions/scripts/relatorioAderencia.mjs`, exports a month to CSV for the household spending sheet. It is read-only, uses a gcloud token, and its output stays outside the repo.

### `callback_data` size constraint

Telegram limits inline-button `callback_data` to 64 bytes. Action names are kept short (`lote_ant`, `rv_res`, `rv_dup`, etc.) and Firestore doc IDs (~20 chars) are the dominant cost — when a callback needs to reference more state than fits, persist it on the Firestore document instead of embedding it in `callback_data` (e.g. `duplicataCandidata` on the item, rather than passing the candidate product ID and origin message ID through the button).

## Cardápio e nutrição: nutreai (`tathianamb/nutreai`, privado)

**Cardápio e nutrição ficam fora deste repositório**, no nutreai (rotina do Claude, antes `cardapio-ai`): pessoas, restrições, cardápio diário e ajustes de cardápio, com bot do Telegram próprio. O bot deste repositório não tem mais `/casa`, `/cardapio`, `/pergunta` nem feedback de cardápio, e a coleção `perfilCasa` não é mais usada. Não traga isso de volta para cá; a exportação do app só leva os itens em casa.

A coleta do nutreai (GitHub Actions, disparada pela rotina das 17h30; o agendamento das 17h fica de reserva) lê o Firestore pela API REST com a conta de serviço `cardapio-leitor@quequefalta.iam.gserviceaccount.com` (papel `roles/datastore.viewer`, só leitura; não depende de faturamento). Ela exporta o que tem em casa, a lista de compras, as receitas aprovadas e o catálogo inteiro (`dados/catalogo.json`, com ids, `grupoSubstituicao`, `generico` e `marcaPreferida`). Ela lê `usuarios/{uid}.listaAtiva`, `listas/{id}/lista`, `catalogo` e `receitas`: ao mudar o nome ou o formato desses campos, ajuste também `coleta/exportar.mjs` lá. Dados da casa nunca entram neste repositório, que é público. Ela substitui a antiga API `despensaJornal` (Cloud Function), removida em 19/11/2026.

O nutreai também **grava** na lista da casa, só pela function `pedirNaLista` (`functions/src/listaNutreai.js`, regras em `functions/src/lista/decidir.js`): quando alguém diz ao bot dele que algo acabou, o `lista/aplicar.mjs` de lá chama a função, que cria `{ produtoId, comprado: false }` ou passa `comprado` de `true` para `false`. Ela nunca apaga e não mexe em outra coleção, e produto genérico vira uma variante do grupo. A autenticação é um segredo compartilhado (`NUTREAI_LISTA_SEGREDO` aqui, `QQF_LISTA_SEGREDO` no nutreai, com a URL em `QQF_LISTA_URL`), e a casa vem do secret `NUTREAI_CASA_UID`, nunca da requisição. Ao mudar o formato dos itens da lista ou o contrato da função (corpo `{ itens: [{ produtoId, nome }] }`, resposta `{ resultados: [{ produtoId, aplicadoEm, nome, status }] }`), ajuste também `lista/aplicar.mjs` lá.

Quando ela diz ao bot do nutreai "comi X" (só pratos com preparo), o `comida.yml` de lá chama `registrarComida` (`functions/src/receitaNutreai.js`, regras em `functions/src/receitas/montar.js`; URL em `QQF_RECEITA_URL`, mesmo segredo e autenticação de `functions/src/nutreai/autenticacao.js`). A função não usa IA: quem pesquisa a receita na web é a rotina do nutreai (Claude, na assinatura dela). Corpo `{ prato | nome, data?, receitaId?, mensagemId?, receita? }`, com `receita = { nome, porcoes?, tempoPreparo?, ingredientes: [{ produtoId?, produto?, nome, quantidade?, unidade?, observacao? }], passos: [], fonte?: { titulo?, url } }`; resposta `{ status: ja_existe | criada | rejeitada | precisa_receita, receitaId, nome, statusReceita, ingredientesSemCadastro }`, 400 com receita incompleta. A receita já existente (por id, ou pelo nome da receita ou do prato, sem acento/caixa) só ganha a data em `comidaEm`; uma rejeitada não é recriada. Sem receita existente e sem `receita` no corpo, a resposta é `precisa_receita` (o nutreai pesquisa e chama de novo). Com `receita`, ela é conferida e casada com o catálogo (`produtoId`, nome do produto ou do ingrediente; `nomeTemp` no que não casar) e entra **pendente**: só aparece para os admins até ser aprovada. O texto que ela escreveu não é guardado, e o nutreai não manda pessoa nem dado de saúde, porque receitas são legíveis por todas as contas. As unidades e apelidos de `montar.js` copiam os de `ReceitaFormulario.jsx`: mude os dois juntos. Ao mudar o contrato, ajuste também o `comida.yml` lá.

## Nota por foto: right-arm (`tathianamb/right-arm`, privado)

A Tathiana manda a foto da nota ao bot do right-arm. A rotina de lá (Claude, na assinatura dela) transcreve a foto no formato do `/nota` (`docs/template-nota.md`) e um workflow chama `receberNota` (`functions/src/notaRightArm.js`, regras em `functions/src/notas/receber.js`). A função não usa IA nem grava preço: o texto passa por `tratarTabela`, igual ao `/nota` colado, e o bot do QQF mostra o lote no chat dela (o `telegramChatId` de `NUTREAI_CASA_UID`), com uma linha "📸" no começo. Ela confere e finaliza nos 4 passos de sempre. O lote guarda `origem: { tipo: "right-arm", id }`; o mesmo id não abre outro lote (`ja_recebida`). Com um lote em aberto, a nota não entra (`lote_em_aberto`) e o bot do QQF avisa no chat. Autenticação: `RIGHTARM_NOTA_SEGREDO` aqui (Bearer, `autorizar` de `nutreai/autenticacao.js`), `QQF_NOTA_SEGREDO` e `QQF_NOTA_URL` nos secrets do GitHub de lá. Corpo `{ id, texto }`; resposta `{ status: lote_criado | ja_recebida | lote_em_aberto | nota_invalida | sem_vinculo, ... }`. Ao mudar o formato do `/nota` ou esse contrato, ajuste também `qqf/nota.mjs` e a skill de lá.
