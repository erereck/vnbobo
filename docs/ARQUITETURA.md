# Arquitetura

> Leia antes: `docs/DECISOES.md` (decisões do Erick — obrigatórias) e `docs/FORMATO.md` (o contrato).
> A análise completa que originou tudo está em `local/analise/analise-engine-vn.md` (privado).

## 1. Visão geral

```
.pptm/.ppsm (SOMENTE LEITURA)
   │  @vnbobo/importer  (Node; perfis de regras como dados; patches)
   ▼
PROJETO novelo/1  ── local/projects/<id>/  (project.json + 1 JSON por seção + assets por hash)
   │                     ▲
   │ @vnbobo/assets      │ lê/grava (F4+)
   │ @vnbobo/cli build   │
   ▼                     │
SITE ESTÁTICO ─ local/dist/<id>/        EDITOR (F4, React) ── usa o MESMO @vnbobo/render
   │  (player + game/ + PWA)
   ▼
@vnbobo/player  (navegador: celular Android primeiro, PC também)
   ├─ @vnbobo/runtime  (simulação pura + adaptadores de navegador)
   └─ @vnbobo/render   (DOM/SVG/CSS — idêntico no editor)

Verificação: @vnbobo/verify (fluxo), tools/fidelity (checagem de SANIDADE contra os renders do PowerPoint —
DECISOES #19: objeto faltando, caixa errada, animação/transição trocada, texto cortado; pixel só ordena),
testes vitest, playthrough no Edge (bot do player).
```

## 2. Pacotes e dependências

| Pacote | Ambiente | Depende de | Responsabilidade |
|---|---|---|---|
| `@vnbobo/format` | puro (ES2023) | — | tipos, validador, IDs, unidades, cores, transformações, expressões, migrações, helpers de percurso, navegação sequencial |
| `@vnbobo/geometry` | puro | format | presets OOXML + custGeom → caminhos SVG; fórmulas de guias |
| `@vnbobo/fonts` | puro (`.`) + Node (`./node`) | format, @fontsource/* | tabela de substituição; localizar .woff2 livres |
| `@vnbobo/render` | navegador (DOM) | format, geometry, fonts | montar slides; handles por objeto; palco escalado; hit test |
| `@vnbobo/runtime` | `core/` puro; `dom/` navegador | format, render (tipos), fflate | navegação, ações, timeline, Morph, entrada, saves, áudio, módulos |
| `@vnbobo/player` | navegador (Vite + PWA) | format, render, runtime, modules | o app do jogador (telas, pausa, slots, launcher) |
| `@vnbobo/importer` | Node (`.`); puro (`./core`, `./worker` — F7, checado por `tsconfig.src.json`) | format, geometry, fonts, assets (`./sniff`), saxes, fflate, cfb | .pptm → projeto; relatório; o núcleo puro roda num Worker do editor (I1/I2) e a entrada Node lê arquivo/pasta e grava |
| `@vnbobo/assets` | Node (`./sniff` puro) | format, fonts, sharp, music-metadata | pipeline de imagens/mídia/fontes do build |
| `@vnbobo/verify` | puro | format | verificador de fluxo + checagens estáticas |
| `@vnbobo/screenplay` | puro (F8) | format | roteiro em texto (`.vnr`, `docs/ROTEIRO.md`) → projeto: compilador, IDs estáveis (alinhamento + âncoras), encenação de vitrine (`docs/ROTEIRO_VITRINE.md`), regras de continuidade como dados (`regras.json`); sem disco — o Node fica na CLI |
| `@vnbobo/cli` | Node | todos (inclusive `runtime` + `happy-dom` para o `caminhos`) | `vnbobo import/build/preview/verify/fidelity/report/export/deploy` e, na F8, `roteiro` (gerar, `--verificar`, `--integrar`, `--catalogar`), `snapshot`, `revisao`, `caminhos` e `export --windows` (pacote Windows do jogo: `cli/src/windows/**`); `--dir` aceita projeto em qualquer pasta |
| `@vnbobo/fidelity` (`tools/`) | Node | format, importer (só o leitor XML), playwright-core, pixelmatch, pngjs, sharp | checagem de sanidade contra os renders do PowerPoint (DECISOES #19) |
| `@vnbobo/editor` | navegador (Vite + React) + servidor local (Node) | format, render, runtime, geometry, fonts | editor tipo PowerPoint (F4, em andamento): `docs/EDITOR.md`, `docs/PLANO_F4.md` |
| `@vnbobo/deploy` | Node (`./limits` puro; `./testing` = hospedagens FALSAS em `127.0.0.1`) | format, fflate | publicação com 1 clique (F7): `publish.json`, plano → confirmação → envio (GitHub Pages por git HTTP inteligente, Cloudflare Workers com estáticos, Vercel, pacote do itch.io, .zip), cofre de credenciais (DPAPI), transporte com hosts fixos, redator (`redact`) — `docs/F7_DESENHO.md` |
| `@vnbobo/privacy` (`tools/`) | Node (nunca vai para o site nem para o portátil) | cli, fflate | varredura de privacidade (classes A/B), conferência do que é distribuído, exportação pública da engine (`npm run publicar-engine`), `THIRD_PARTY.md` |
| `@vnbobo/modules` | puro (ES2023) | format, runtime (`./core`) | minigames da engine (batalha, deck, loja, labirinto, Heli, Bird, labirinto de hover, cirurgia) escritos só com a API de módulos, registro `builtin:<nome>`, kit comum e hospedeiro falso de testes (`./testing`) — F2b, `docs/PLANO_F2.md` |

Regras de dependência:
- `format` não depende de nada. Puro = sem `node:*`, sem DOM (checado por `tsconfig.src.json`).
- `runtime/src/core` não pode importar DOM nem Node (checado). `dom/` pode.
- Nada no navegador importa `sharp`, `node:*`, `@vnbobo/importer` (exceto `./core`/`./worker`, puros — F7),
  `@vnbobo/assets` (exceto `./sniff`) nem o barril do `@vnbobo/deploy` (só `./limits`, puro).
- Pacotes são consumidos **pelo código-fonte** (`exports` → `./src/index.ts`): sem etapa de build
  interna. Node 26 executa `.ts` direto (remoção de tipos); Vite/Vitest também.

## 3. Convenções de código

- TypeScript 7 estrito (`strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`,
  `verbatimModuleSyntax`, `erasableSyntaxOnly`). Sem `enum`, sem `namespace`, sem parameter properties
  (Node só remove tipos). Imports relativos COM extensão `.ts`.
- ESM puro (`"type": "module"`). Identificadores em inglês; comentários e docs em pt-BR.
- Constantes em config (`format/constants.ts`, `runtime/core/config.ts`, `assets` `ASSET_PIPELINE_DEFAULTS`…).
- RNG sempre com semente (`createRng`); entrada como ações gravadas (`InputEvent`); simulação separada
  da renderização; ciclo de vida de cena com limpeza total (`dispose()` em tudo que monta algo); debug no F2.
- Stubs lançam `NotImplementedError` (de `@vnbobo/format`), e seus testes verificam isso até serem trocados.
- Formatação: Prettier (`npm run format` / `npm run lint`) em `.ts/.tsx/.json/.css/.html`.

## 4. Fluxo de importação

1. `vnbobo import <jogo>` lê `local/games.json` (catálogo privado: título, perfil, fontes, `Data/`).
2. Para cada fonte (um `.pptm` = um capítulo): `openPackage` (ZIP com acesso aleatório, leitura só),
   tema, slides (`sldId`, oculto, seção), VBA (`vbaProject.bin`: procedimentos, tabela de músicas).
3. Para cada slide (`convertSlide`): shapes → texto → ações (hyperlinks + perfil) → timing/transição
   → regras de shape do perfil (convenções, marcadores, lixo) → `Slide`. Edições que atravessam
   slides (ex. `assassinar` atribuindo `identity` em outros slides) são agendadas com
   `ImportContext.defer`.
4. Projeto (ordem REAL, `importProject` do T02; também no comentário de `ImportContext.defer`): passos
   agendados (`ctx.deferred`, na ordem; um passo pode agendar outro) → passo de lógica do T05
   (`runLogicProjectPasses`: parâmetros do perfil, zonas de música com `bgm` explícito em toda a zona +
   faixas, tabelas `.lab` + variáveis) → módulos usados (`builtin:<id>`) → fontes substitutas → limpeza
   de privacidade (alt text com caminho local já sai na conversão; rascunhos ocultos inalcançáveis) →
   patches (`applyPatches(…, { tables })`: alvo por ID estável, `sourceHash` do XML de origem) → poda de
   assets sem referência → `checkProjectIntegrity` (os AVISOS vão para o relatório como
   `project.integrity`) → relatório (`buildReport`).
5. Validação completa (`validateProject` + `validateSectionFile` + erros de integridade). Projeto inválido
   nunca é gravado (`ImportValidationError`, com o rascunho).
6. Grava `local/projects/<id>/` com `serializeDocument` + `import/report.{json,html}` (com a data) +
   `import/vba/…`. A guarda do `outDir` recusa qualquer pasta dentro/contendo um original ou o `Data/`.

`ImportOptions.only` (depuração): capítulo ausente não é importado; referências a slides, objetos e
capítulos deixados de fora viram avisos `project.integrity` (não erros); rascunhos não são removidos.

IDs estáveis e opacos garantem que reimportar não quebra saves, patches nem links.

## 5. Fluxo de build e publicação

`vnbobo build <id>`:
1. Carrega e valida o projeto; roda o verificador de fluxo (erros bloqueiam o build).
2. `@vnbobo/assets`: planeja variantes (maior tamanho exibido), converte (WebP q80, JPEG mantido se
   menor, alpha removido se opaco, operações de cor assadas, GIF → WebP animado), copia mídia, copia
   fontes livres + gera `fonts.css`. Cache em `local/.cache/assets`.
3. Copia o bundle do player (`packages/player/dist`, construído com `npm run build`), injeta título,
   descrição e Open Graph no `index.html` e no `manifest.webmanifest`.
4. Escreve `game/` (project.json sem campos privados, seções, dados, `build.json`).
5. O resultado é um site estático genérico: GitHub Pages, Vercel ou Cloudflare Pages (DECISOES #2).
   `base: './'` → funciona em subpasta. O build já sai com o kit de publicação: `.github/workflows/` (GitHub
   Pages), `_headers` (Cloudflare), `vercel.json`, `.nojekyll` e `PUBLICAR.md` (passo a passo); capa da prévia de
   link `game/cover.<hash>.jpg` (escolha do autor em `Project.cover`, senão a 1ª imagem com conteúdo na ordem em
   que o jogador vê os slides). Na F1: testar o deploy de verdade num link.

**Produção em texto (F8):** `vnbobo roteiro <roteiro> --dir <projeto>` gera/regenera o projeto (IDs estáveis: saves e
"já lido" sobrevivem; `patches/editor.json` reaplicado) → **revisar sem jogar** (`vnbobo revisao`: folha com cada
caixa ao lado do quadro; `vnbobo caminhos`: transcrição por caminho e cobertura das escolhas no runtime de verdade sob
o happy-dom; `vnbobo snapshot`: um slide em PNG pelo render do player no Edge) → `vnbobo build` → publicar (acima) ou
**pacote Windows** (`vnbobo export --windows`): o site + `app/jogo.mjs` (servidor estático SÓ LEITURA em `127.0.0.1`,
porta fixa derivada do ID — a origem dos saves) + `node/node.exe` + licenças; `<Jogo>.cmd` abre o Edge `--app` com
perfil próprio em `%LOCALAPPDATA%VNbobojogos<id>`; fechar pelo X ou pelo "Sair" (`HostCapabilities.quit`,
`POST /__vnbobo/sair`) encerra o servidor; reabrir espera o banco dos saves ser solto (`F8_DESENHO.md` §6).

## 6. Ciclo de um slide no player

Normativo no comentário de `packages/runtime/src/dom/game.ts` e em FORMATO §5, §8.1 e §10. Resumo:
pedido de navegação (fim de lista de ações — a navegação é acumulada até o fim da lista de nível mais
alto —, toque, auto-avanço; entrada ignorada durante transição) → **`onExit` do antigo** (navegação lá
dentro é ignorada) → resolver o destino (pedaço da seção) e montar a visão nova com o mundo já
atualizado → `ready()` (imagens decodificadas, fontes) → transição (`transitionDurationMs`; Morph casa
por mesmo ID > `identity` > `!!nome` > nome+conteúdo > conteúdo, só objetos visíveis) → histórico,
visitados, `seen` no perfil, música (`bgm`), carry de `numSld` → **instantâneo de entrada + autosave**
(`isAutosaveEligible`, slot `auto:<capítulo>`) → `onEnter` (pulado uma vez se veio de save manual),
módulo/desafio (checkpoint implícito), timeline → esperar toque (`tapAnywhere`: só `ui` recebe clique)
/ ações / escolhas / auto-avanço em passos (`afterMs` dispara grupos `click` pendentes, depois `next`)
→ pré-carga. A pausa é sobreposição (`Chapter.pauseSlide` ou nativa) por cima do slide congelado.

## 7. Contratos entre pacotes (onde cada um está)

| Contrato | Definido em | Produz | Consome |
|---|---|---|---|
| Formato do projeto | `format/src/types/*`, `docs/FORMATO.md` | importer, editor | todos |
| Relatório de importação | `format/src/types/import.ts` | importer, verify, fidelity | cli, editor |
| Perfil de regras / patches | `format/src/types/import.ts` | autor (JSON) | importer |
| Contexto interno do importador | `importer/src/context.ts` | importer-core | módulos do importador |
| Manifesto de build | `format/src/types/build.ts` | assets + cli | player |
| Geometria resolvida | `geometry/src/index.ts` (`ResolvedGeometry`) | geometry | render, importer, editor |
| Visão do slide / handles | `render/src/index.ts` (`SlideView`, `ObjectHandle`, `VisualState`) | render | runtime, editor, fidelity |
| Timeline amostrada | `runtime/src/core/timeline.ts` (`SampledVisual`) | runtime core | runtime dom → render |
| Ações → efeitos | `runtime/src/core/actions.ts` (`ActionHost`): o NÚCLEO grava o estado (variáveis, mundo com `WorldOverride.chapter`, `bgm`, checkpoint explícito e implícito, RNG); o host só reflete na visão/áudio/interface | runtime core | runtime dom (jogo) |
| Estado efetivo do mundo | `format/src/rules.ts` (`effectiveOverride`: ObjectId > identidade > base) | format | runtime, render, editor |
| Atributos/filtros de animação | `format/src/types/timeline.ts` (`NUMERIC_ANIM_ATTRS`, `RENDERED_ANIM_FILTERS`) | format | importer (avisos), runtime (canais, recortes) |
| Toque → link de trecho | `render/src/index.ts` (`HitResult.link`) → `runtime/src/core/input.ts` (`InputEvent.link`) | render | runtime dom (jogo) |
| API de módulos | `runtime/src/core/modules.ts` (`ModuleContext`) | runtime (arquiteto dos minigames) | `@vnbobo/modules`, scripts |
| Registro de módulos | `modules/src/registry.ts` (`modulesForProject`, `projectModules`) | modules | player (`GameOptions.modules`, Configurações), prévia do editor |
| URL do player / ganchos de teste | `player/src/index.ts` (`PlayerUrlParams`, `window.__vnbobo`) | player | cli preview, fidelity, bot |
| Caminhos `local/` | `cli/src/paths.ts` | — | cli, fidelity |
| Regras normativas compartilhadas | `format/src/rules.ts` (`transitionDurationMs`, `iterationUnits`, `isAutosaveEligible`, `sectionChunkIndex`), `project-index.ts` (`resolveSequential`) | format | runtime, render, verify, editor |
| Funções das expressões | `format/src/game-functions.ts` (`GAME_FUNCTIONS`, `BUILTIN_ARITY`, `checkExpr`) | format | validador, runtime (`createEvalContext`), verify, editor |
| Referências a IDs | `format/src/walk.ts` (`forEachReference`, `remapIds`) | format | editor (Ctrl+D, colar), verify, patches |
| Regras/temporizadores/HUD (F6) | `format/src/types/{slide,project,objects}.ts` (`SlideTimer`, `Watch`, `Chapter.hud`/`watches`, `Slide.showWhen`/`hud`, `Advance.when`, `MeterControl`, `imageExpr`), FORMATO §5.9 | editor (L05–L08) | runtime/render (L02), verify (L03), player/CLI (L04), editor |
| Percursos de projeto e de expressões (F6) | `format/src/walk.ts` (`forEachProjectReference`, `remapProjectIds`, `forEachExprSite`, `rewriteExprSites`, `forEachChapterAction`, `collectDynamicAssetIds`), `project-index.ts` (`syncSectionCopies`, `resolveSequential` com `skip`, `conditionalSkip`), `validate/integrity.ts` (`tableRows`) | format (L00) | editor (comandos estruturais, Variáveis, Publicar), verify, importador, runtime, player (offline) |
| Guarda da F6 | `format/src/validate/index.ts` (`ENGINE_ACCEPT`, `F6_*_FIELDS`, `F6_FUNCTIONS`, `f6*FieldIssues`) — padrão `accept` desde o fechamento da F6 (W13, 21/10; `{ f6: 'refuse' }` só explícito); a varredura do repositório em `format/test/f6-close.test.ts` cobra a constante em todo lugar que valida | format (L00) | os 13 lugares que validam (PLANO_F6 §1.1; o importador por `IMPORT_GUARD` = `ENGINE_ACCEPT` + `f5: 'refuse'`, `importer/src/patches.ts`) e a fidelidade |
| Lógica da F6 no jogo (puro) | `runtime/src/core/logic.ts` (`ChangeTracker`, `LogicSession`, `TimerRunner`, `sequenceSkip`, `testCondition`, `conditionNow`, `hudVisibleOn` — a regra do HUD em slide de minigame) — no barril `@vnbobo/runtime/core` desde a W13 onda 1 | runtime (L02) | runtime dom, editor (F2 da prévia, Testar agora, o HUD no palco — L08) |
| API de scripts (F6) | `runtime/src/core/modules.ts` (`ScriptApi`, `ScriptFactory`, `ScriptFunction`, `GameModule.mountBeforeTransition?`), `runtime/src/core/scripts.ts` (`scriptModule`, `scriptFunction`, `isScriptDecl`, `guardScriptApi`, `ScriptStoppedError`, `scriptErrorPosition`), FORMATO §5.9.8 | autor (`scripts/` do projeto) | runtime (`runScript`, `Slide.module`), editor (L10: tipos, autocomplete, lints) |
| Carregador de scripts (F6) | `runtime/src/dom/game.ts` (`GameOptions.scripts: ScriptLoader` — `(decl) => Promise<exportações>`, injetado; nunca chamado para `builtin:`) | player (L04-B: `player/src/scripts.ts` — `PlayerScripts`, `import()` de `game/scripts/<id>.js?v=<builtAt>` do `BuildManifest.scripts`, pré-carga com os pedaços, 1 nova tentativa sozinha com internet `&r=<n>` (`SCRIPT_RETRY_MS`, `PlayerDeps.scriptRetryMs`, `isNetworkImportError`), as falhas esquecidas no runtime por `takeStale` → `Game.reloadScripts`; "Baixar capítulo" com `ChapterPlan.scripts`; o service worker serve os scripts do cache de dados — `SW_SERVES_PROJECT_SCRIPTS`, W13 onda 2), prévia do editor (L10: a rota `dev/scripts-route.ts`) | runtime |
| Cartões e avisos do player (F6) | `player/src/screens.ts` (`PlayerScreens.challenge(card, signal, why?)`, `CARD_SCRIPT_FAILED_TEXT`, `CARD_NOT_YET_TEXT`), `player/src/app.ts` (`OFFLINE_DONE_TEXT`, `OFFLINE_DONE_SCRIPTS_TEXT`) — L04-B | player | testes do player e da CLI (os roteiros no Edge procuram as frases) |
| Entrada no jogo (F6, W13 onda 2) | `runtime/src/dom/browser.ts` (`Gesture.startView`: o clique só sai na visão em que o dedo desceu), `runtime/src/dom/game-runtime.ts` (`processInput`: o toque/`confirm` na transição de entrada a COMPLETA) — V08 (4) | runtime | player, prévia, roteiros no Edge |
| Nome do local no save (F6, W13 onda 2) | `runtime/src/core/actions.ts` (`ActionHost.save(slot, label?)`), `runtime/src/core/save.ts` (`snapshotSave(…, place?)`) — `SaveAction.label` → `SaveData.label`; sem slot, vale para o `Game.save(slot)` do seletor aberto pela ação | runtime | player e prévia (a tela de slots mostra `SaveData.label`), editor (Ponto de save — L07) |
| HUD no player (F6, W13 onda 2) | a raiz do HUD com `data-nv-hud` (`game-runtime.ts`); `player/src/style.css` (`.nv-overlay[data-nv-hud]::before { content: none }` — o HUD sem o véu da pausa) | runtime/player | editor (o mesmo quadro no palco e nas miniaturas — L08 (h)) |
| Componentes (F6) | `editor/src/components/form/def.ts` (`ComponentDef<V>`, `defineComponent`, `ComponentContext`, `ComponentOutput`), `editor/src/doc/commands/components.ts` (`components.apply`) — L07; Barra/Temporizador/Inventário/Deck/Loja e o HUD (`editor/src/doc/commands/hud.ts`, `StateTable`/`mergeStateTable`) — L08 | editor (L07, L08) | galeria Componentes, guia contextual Componente, Editar HUD |
| Modos de exibição de tarefa (F6) | `editor/src/app/view-modes.ts` (`VIEW_MODES`, `ViewModeDef`), `editor/src/commands-ui/shortcuts.ts` (`isTaskViewMode`, `TASK_MODE_HIDDEN_SCOPES` — os atalhos do palco/miniaturas não rodam num modo de tarefa, W13 onda 2) | editor (L01) | Mapa do Jogo (L09: `src/map/**`, `mapKeyVerdict`) |
| Editor de Scripts (F6) | `editor/src/code/**` (CodeMirror 6, `drafts.ts`, `live.ts`, `exports.ts` — `listScriptExports`/`scriptOutcomes`, `trust.ts`), `editor/dev/scripts-route.ts` (empacota só com confiança, pela `@vnbobo/cli/site`), `editor/src/preview/console*`, a mensagem `options` (`tables`, `scriptVars`) no protocolo do Worker do Verificar | editor (L10) | Executar macro:/Outros resultados (L06), Verificar, prévia |
| Empacotador de scripts e CSP (F6) | `cli/src/scripts.ts` (`bundleScript`, `checkScriptModuleIds`, `SCRIPT_BUNDLE_LIMITS`, `ScriptNeedsBundlerError`), `cli/src/csp.ts` (`PLAYER_CSP`, `withPlayerCsp`, `indexHtmlCspProblems`) — pela entrada `@vnbobo/cli/site` desde a W13 onda 1 | cli (L04-A) | `vnbobo build`/prévia da CLI, editor (Publicar; rota dos scripts da L10) |
| Grafo do Mapa (F6) | `verify/src/map.ts` (`buildMapGraph`, `MapGraph`/`MapNode`/`MapEdge`/`MapSideEdge`) — no barril `@vnbobo/verify` desde a W13 onda 1 | verify (L03) | editor (Mapa do Jogo — L09) |
| Variável padrão (F6, L11) | `editor/src/actions/default-variable.ts` (`preferredVariable`, `recentVariables`, `hudVariables`, `inventoryLists`): a mais RECENTE na história de desfazer, senão a que o HUD mostra, senão a 1ª | editor (L11, correção final) | caixas "Mudar variável"/"Dar item", catálogo da lista (`CatalogContext.prefer`), condições/regras, componentes (`ComponentContext.history`) |
| Confiança nos scripts (F6, L10/L11) | `editor/src/code/trust.ts` (`isProjectTrusted`, `requestTrustQuestion`); o passo 0 do `preparePublish` (`editor/src/publish/flow.ts`, `PUBLISH_UNTRUSTED`); o `push` com `scripts` do "Jogar no Celular" (`editor/dev/preview-route.ts`: `pushedScripts`, `bundlePhoneScripts` — empacota só o texto mandado, pela `@vnbobo/cli/site`) | editor (L10, L11) | Editor de Scripts e prévia, Publicar (D2/F7), Jogar no Celular |
| Serialização canônica | `format/src/serialize.ts` (`serializeDocument`) | format | importer, editor |
| Referências da timeline | `runtime/src/core/timeline.ts` (`smilEase`, `applyTimeFilter`, `keyframeValue`, `effectNaturalDuration`) | arquiteto | T07 (sampler) |
| Perfil do jogador | `format/src/types/save.ts` (`PlayerProfile`) + `runtime/src/dom/storage.ts` (`SaveStore.profile`) | runtime | player, módulos (`ctx.prefs`) |
| Passos de projeto do importador | `importer/src/context.ts` (`ImportContext.defer`, `ProjectDraft`) | tratadores (T05) | `importProject` (T02) |
| XML canônico / hash de origem | `importer/src/pkg/xml.ts` (`serializeXml`, `xmlHash`) | arquiteto | `origin.raw`, `Patch.sourceHash` |
| Portão por tarefa | `scripts/gate.ts` (`npm run gate -- <pacote> [--paths …]`) | arquiteto | agentes das ondas |
| Publicação (F7) | `deploy/src/types.ts` (`DeployTarget`, `DeployPlan`, `PlanSummary.destination`, `PublishFile`), `deploy/src/publish-file.ts` (`validatePublishFile` — o `publish.json` é dado NÃO confiável), `deploy/src/driver.ts` (`DeployDriver`: `plan` → `commit` com `planId`) | `@vnbobo/deploy` (D1) | editor (`dev/deploy-route.ts`, D2), cli (`vnbobo deploy/export`, B1) |
| Rotas do servidor local (F7) | `editor/dev/project-server.ts` (`EditorRoute` + `untrustedWrites`, `RouteContext`, `ROUTE_FILE`/`routeFileNames`: todo `dev/*-route.ts`; o despachante nega por padrão e redige o log) | arquiteto da F7 (S0, ligado na W14) | as rotas das tarefas, `launcher/package.ts` e `launcher/release.ts` (a mesma lista no portátil) |
| Atualização do portátil (F7) | `editor/launcher/update/manifest.ts` (`novelo-update/1`, assinado Ed25519 com `keyId` + reserva), `app/update.json`, `instalada.json`, `atualizacao.json` (F7_DESENHO §12) | `launcher/release.ts` (só o Erick: `--init-key`, `--release`) | `launcher/updatable.ts`, `dev/update-route.ts`, `src/update/**` |
| Importar no navegador (F7) | `importer/src/core.ts` (`importProject` puro, `AssetSink`, `DataDirSource`), `importer/src/worker-protocol.ts` | importer (I1) | editor (`src/import/**`, `dev/import-route.ts`, I2) |
| Republicar sem misturar versões (F7) | `runtime/src/dom/version-recovery.ts` (`createVersionedSlideSource`, `versionMismatch`, `bridgeProject`, `adoptVersionState` — no barril desde a W14), `player/src/version/**` | runtime/player (R1) | player (`app.ts` — gancho G3 do PLANO_F7 §2.2, FEITO pela L04-B: a fonte com versões, `versionedAssetResolver`, `attachVersionToApp`) |

## 8. Convenções de coordenadas e de tempo (resumo)

- Palco 960 × 540 pt; no DOM, 1 px CSS = 1 pt, e o palco inteiro é escalado (`createStage`, `fitStage`).
- Objetos no referencial do pai; matriz local `T·R·S·T` (FORMATO §2.2).
- Timeline: `Effect.delay` absoluto no grupo; `Behavior.delay` relativo ao efeito; `ppt_*` em frações do slide.
- Áudio: ms; `trimStartMs/trimEndMs`; volume 0..1 com GainNode.
- Toque: alvo mínimo 44 px CSS (`PlayerSettings.minTouchPx`); o render converte para pt pela escala.

## 9. Decisões técnicas da F0 (com justificativa)

| Decisão | Por quê |
|---|---|
| **TypeScript 7.0** (compilador nativo) | versão estável mais recente; checagem muito rápida no monorepo. Consequência: sem `typescript-eslint` (exige TS < 6.1) → lint = Prettier + `tsc` estrito |
| **Pacotes consumidos pelo fonte** (`exports` → `.ts`), sem build interno | Node 26 executa TS por remoção de tipos; Vite/Vitest também. Zero etapa de compilação, zero `dist/` desatualizado. Exige `erasableSyntaxOnly` e imports com `.ts` |
| `moduleResolution: nodenext` em tudo | é o que o Node faz de verdade; obriga extensões nos imports relativos |
| `tsconfig.src.json` por pacote puro | garante que `format`, `geometry`, `render/src`, `runtime/src/core`, `verify` não usem Node/DOM indevidos (os testes usam `@types/node` via Vitest) |
| **saxes + árvore própria** como parser XML | preserva ordem e resolve namespaces por URI (necessário para `mc:AlternateContent`); igual em Node e Web Worker (sem `DOMParser`); árvore mínima tipada. `@xmldom/xmldom` (DOM completo, mais pesado e histórico de CVEs) e `fast-xml-parser` (namespaces só por prefixo, estrutura `preserveOrder` desajeitada) foram descartados |
| ZIP próprio sobre `fflate` (acesso aleatório) | arquivos de até 293 MB sem carregar tudo; fflate é puro JS (serve no navegador depois) |
| Validador próprio tipado (sem zod/ajv) | leve (requisito), sem dependência; os validadores são verificados pelo compilador contra as interfaces (não divergem) |
| Cores resolvidas, sem tema | migração só de ida (DECISOES #3); simplifica renderer e editor |
| Operações de cor assadas no build | o player não processa pixels; variantes por `imageVariantKey` |
| Fidelidade em modo `static` por padrão | os PNGs do PowerPoint são o slide "em repouso" (export não aplica animações); `end` existe como complemento |
| Fontes via `@fontsource/*` | arquivos OFL/Apache instalados por npm (sem downloads soltos); Microsoft nunca hospedada |
| `presetShapeDefinitions` via `modern-openxml` (MIT, devDependency) | traz o XML do ECMA-376 sem baixar arquivos; um gerador converte em dados TS commitados |
| Catálogo de jogos em `local/games.json` | caminhos dos originais são privados (nome do usuário) e não vão para o git |
| Expressões validadas por CONTEXTO (`checkExpr`) | função inexistente ou com aridade errada é erro de validação, não surpresa em runtime; `unlockWhen` só vê o perfil |
| IDs opacos (prefixo = origem) | editor pode mover/colar/fundir sem quebrar saves, links e patches (FORMATO §3) |
| Referências implementadas de semântica fina | `keyframeValue`, `applyTimeFilter`, `iterationUnits`, `transitionDurationMs` foram escritas e testadas pelo arquiteto ANTES das ondas: são os pontos em que o protótipo errava ou em que dois pacotes precisam concordar |

## 10. Decisões e trade-offs (revisão adversarial do formato, 12/10/2026)

Duas revisões adversariais (fidelidade do importador; runtime/editor) apontaram 1 bloqueio, 22 problemas
maiores e 16 menores. Todos os bloqueios e maiores foram aplicados (com os ajustes e adiamentos da tabela
abaixo); os menores, quando baratos. A lista
completa (item → decisão) está em `docs/CONTRATO_MUDANCAS.md` ("Propostas"). Aqui ficam os pontos em que
a correção aplicada DIFERE da sugerida, foi adiada ou depende do Erick — com o porquê.

| # | Tema | Sugestão do revisor | O que foi feito | Por quê |
|---|---|---|---|---|
| 1 | Paralelismo (bloqueio) | commit de base + um worktree por agente | Portão por tarefa (`npm run gate`), testes separados por dono, barris completos, `CONTRACT.md` com seções por tarefa, só o arquiteto edita `format/**`, formato congelado antes da onda 1. **O commit de base NÃO foi feito** | commit/push só com pedido do Erick (CLAUDE.md #7). Pré-requisito registrado em PLANO_F0 §1: o Erick (ou o arquiteto com autorização) faz um commit LOCAL de base; sem ele, as ondas rodam com pacotes disjuntos e integração serializada |
| 2 | Mídia "entre slides" (`numSld`) | (A) converter em faixa + `bgm` nos slides cobertos, ou (B) canal carry | **(B) canal carry** no runtime, contando ENTRADAS de slide; o importador NÃO converte em BGM (recusa o item 6 da revisão de música) | no PowerPoint a mídia toca POR CIMA de outros áudios e a contagem segue o caminho do jogador (saltos, ocultos); gravar `bgm` em "N slides seguintes" erraria nos saltos e cortaria a sobreposição |
| 3 | Campos da F5 | `resolveSlide` puro + integridade no slide resolvido + `SlideSource` resolvido agora | Validador **recusa** `inherits/line/overrides/removed/layout`; tabela normativa de herança e política de desvínculo escritas (FORMATO §5.3); `resolveSlide` fica para a F5 | o risco real era o player ignorar a herança em silêncio; recusar elimina o risco sem código sem consumidor. A semântica está decidida, então implementar na F5 não muda nada que a F0–F4 grave |
| 4 | IDs opacos | rebaixar a checagem de prefixo para "info" | checagem de prefixo **removida** (só unicidade) | `Issue` só tem `error`/`warning`; um aviso permanente em todo objeto colado seria ruído |
| 5 | Mundo ao reiniciar capítulo | apagar `world.objects` cujo slide é do capítulo (via `ProjectIndex`) e identidades só dele | `WorldOverride.chapter` = capítulo em que a mudança foi FEITA; `startChapter start` desfaz essas | com IDs opacos não há como saber o slide de um objeto sem carregar todas as seções; "mudanças feitas jogando o ep1" é exatamente o que rejogar o ep1 deve desfazer |
| 6 | `visible(ref)` de objeto de outro slide | base do objeto | mundo > base no slide ATUAL > `true`; verificador avisa `expr.crossSlideBase` | expressões são síncronas e não há índice objeto→slide; o caso real (`ChecarSeMorreu`) é estado do mundo por identidade |
| 7 | Gatilho de sequência interativa | o clique é consumido e o `on.click` do gatilho não roda | o clique não chega ao SLIDE (não avança, não é "qualquer lugar"); o `on.click` roda depois do passo; o importador descarta o `ppaction://media` redundante (`anim.triggerMediaDropped`) | o caso evidenciado (mídia alternando duas vezes) é resolvido pela deduplicação; para outras ações não há evidência de que o PowerPoint as suprima [A VERIFICAR] |
| 8 | `confirm` em slide de fala | teclado igual ao toque | adotado: Enter/Espaço também completam o typewriter primeiro | consistência teclado/toque; difere do Salve original (Enter pulava direto). **Pergunta ao Erick** (DECISOES #8 diz "no PC, teclado e mouse como antes"); se ele quiser o comportamento antigo, entra um `PlayerSettings` opcional |
| 9 | `first` com o slide 1 oculto | verificar ou decidir em DECISOES | mantido "primeiro VISÍVEL"; o perfil deve mapear o "Voltar ao menu inicial" da pausa para `endShow`. **Pergunta ao Erick** | não dá para verificar sem abrir o PowerPoint (proibido); DECISOES só o Erick altera |
| 10 | `showPr loop` → `Chapter.onEnd` | importador preenche a partir do `loop` | `Chapter.onEnd` adotado, mas vem do PARÂMETRO do perfil (`onEnd`; `generic` = `loop`) | o modo quiosque força `loop="1"` nos 6 arquivos: o XML não distingue a intenção |
| 11 | Pausa | `Chapter.pauseOverlay` ou `PlayerSettings.pause` | `Chapter.pauseSlide` + ações `pause`/`resume` | a pausa do SUB é diferente por capítulo |
| 12 | Resultados de módulo | `outcomes` com `win`/`lose` obrigatórios | `onWin`/`onLose` continuam; `outcomes` só para nomes extras (o validador recusa `win/lose/skip` em `outcomes`); `go.to` E `go.next` saíram da API | menos churn em perfis/fixture; o verificador vê todas as saídas igual |
| 13 | `storyMode` | virar preferência do jogador | `PlayerProfile.prefs.storyMode`; `PlayerSettings.storyMode` virou o PADRÃO dela (agora `false`) | mantém o campo do projeto com significado claro |
| 14 | Autosave em game over/menus | pular destinos de `gameOver`, capítulo do launcher | `isAutosaveEligible`: `kind` system/minigame, `Chapter.kind: launcher`, entradas via gameOver/retry/load | o runtime não conhece estaticamente "destinos de gameOver"; a forma de chegar e a marcação do slide resolvem |
| 15 | `seen` | no `GameState` | removido do `SaveData`; mora no `PlayerProfile` (global) | "pular só o lido" é global em VN; nenhum save existia |
| 16 | `fillRect` de `p:pic` | compor em `crop` ou `stretchInsets` | `ImageObject.stretchInsets` (e `MediaObject`) | a composição em `crop` NÃO é exata quando recorte e `fillRect` positivos caem no mesmo lado (mostraria pixels recortados) |
| 17 | `custGeom` com `w/h = 0` | exigir > 0 ou definir 0 = pt da caixa | exigido > 0; sem `w/h` o importador grava a caixa em EMU | uma regra só para o renderer; os 4.084 casos reais têm `w/h` |
| 18 | `tmFilter` sem implementação | código `anim.tmFilter` | sem código novo | `applyTimeFilter` já é referência implementada no runtime |
| 19 | Serializador canônico | ordem de chaves do esquema | prioridade fixa (`id` primeiro, geometria) + alfabética | os validadores não expõem ordem confiável para uniões; o que importa é ser determinístico |
| 20 | Operações puras de seção (`insertSlide`…) | criar agora | **adiado para a F4** (sem editor ainda); `Section.hidden` continua duplicado (com checagem de integridade) | sem consumidor antes da F4; a duplicação é o que permite `next/prev` sem carregar seções |
| 21 | IndexedDB/Web Audio nos testes | `fake-indexeddb` ou injeção | injeção (`KeyValueBackend`, `AudioContextLike`) | nenhuma dependência nova; IndexedDB/áudio reais testados no Edge |
| 22 | Mudanças incompatíveis antes do congelamento | migração | ladrilho em pt, `callStack` com quadros, `importedAt` fora do projeto, seções em pedaços: feitas in-place, sem migração | nenhum projeto, save ou build existia |
| 23 | Caixa do preenchimento de TEXTO | decidir e testar com o título do launcher | decidido: retângulo de texto da forma; teste de fidelidade fica com T08/T12 | só dá para confirmar com o renderer pronto |
| 24 | Série × capítulo | "fechar com o Erick" | regra escrita em FORMATO §4.2 (série = jogo em andamento > save mais novo do projeto > `initial`) | é a leitura direta da DECISOES #9; fica registrada como **pergunta de confirmação** ao Erick |

## 11. Decisões do fim da onda 1 (arquiteto de plantão, 12/10/2026)

Os 9 agentes da onda 1 (T01–T09) entregaram com o portão da tarefa verde e passaram por duas revisões
adversariais cada. O arquiteto leu todos os pedidos (seções "Pedidos" dos `CONTRACT.md` e relatórios
finais), decidiu cada um e aplicou os aceitos; a lista completa (aceitos, recusados, adiados, com
motivo) está em `docs/CONTRATO_MUDANCAS.md`. Aqui ficam as decisões que mudam regra NORMATIVA ou que
diferem do pedido.

| # | Tema | Pedido | Decisão | Por quê |
|---|---|---|---|---|
| 1 | Duração de transição sem `p14:dur` (T04, Pedido 9; pergunta 5 do PLANO) | "sem `p14:dur` → `spd` em qualquer tipo", no importador (a) ou no runtime (b) | **(b) na regra do formato**: `transitionDurationMs` cai no `spd` quando o tipo não está em `TRANSITION_DEFAULT_MS`, agora VAZIA (o Morph deixa de ter 2 s). O importador já grava `ms` = `spd` para tipos fora da tabela; `msSource` continua `typeDefault` | evidência interna dos originais (1.985 `p14:dur` explícitos: nenhum em 500/750/1.000; `spd` = faixa da duração; Morph de 2 s explícito ×23). (b) corrige também o que já foi importado, sem reimportar; a tabela por tipo continua como gancho de calibração (`{ morph: 2000 }` volta ao antigo). Fica como **confirmação** para o Erick (vídeo do PowerPoint, se quiser) |
| 2 | `fill` ausente de comportamento (T07, Pedido 3a) | "congelado até o fim do EFEITO, depois removido" | **aceito** como emenda normativa (FORMATO §7.1, `timeline.ts`) | o Bounce (preset 26) só é contínuo assim; impacto medido: só os 2 Bounces mudam, 0 estados finais. "Depois removido" (e não "mantido") preserva o padrão das saídas do PowerPoint |
| 3 | `ppt_*` sem `#` (T07, Pedido 3b) | "`#ppt_*` = base; `ppt_*` = valor atual do canal" | **aceito** (FORMATO §9, `expr/ast.ts`); o parser continua descartando o `#` e o núcleo distingue no texto | o PowerPoint só grava `ppt_*` sem `#` nas saídas (194), que partem de onde o objeto está. Mudar o parser mexeria em `freeIdentifiers`/`checkExpr` sem ganho |
| 4 | LETRA do typewriter (T04, Pedido 7) | grafema × code point | **grafema** (mantido), com o desvio do PowerPoint registrado (FORMATO §7.3) | 2 typewriters em 6 jogos terminam até 300 ms antes; o efeito seguinte só espera mais. Dividir por code point quebraria o emoji no DOM e é a unidade errada para o editor |
| 5 | Ampliação do toque (T08, T09 Pedido 2) | emendar a regra literal | **aceito** com o texto exato do T08 (FORMATO §6, `objects.ts`, `HitTestOptions`) | a literal nunca amplia nada no SUB (cenário = imagem do tamanho do slide); render e verificador já usam a relaxada |
| 6 | Semântica que o verificador assumiu (T09, Pedido 3 a–h) | confirmar | **confirmada** e escrita no formato: quiosque ignora `onClick`; `newGame` sem capítulo → `project.start`; navegação na pausa a partir do slide de baixo, sem mexer na pilha; menus `title/chapters/load` são saída; avanço do `pauseSlide` não roda na sobreposição; `choices` + `tapAnywhere` → `confirm` das escolhas; `return` vazio → `fallback` normal; `retry`/`load` SUBSTITUEM a pilha | era a leitura do runtime (T07) e do verificador; o texto do formato ("limpa em retry") era ambíguo |
| 7 | Campo de texto nativo (T09, Pedido 6) | registrar | **aceito** (FORMATO §5.1/§6): recebe o toque direto, nunca é ampliado, não conta como "qualquer lugar" | é o que o render faz (`<input>` com `pointer-events: auto`); T10 garante o lado do jogo |
| 8 | Preenchimento "fundo do slide" (T02, Pedido 6) | `Fill { type: 'background' }` | **adiado para a F4** (editor); código `fill.backgroundApprox` criado já | a emulação do T02 é exata no player (83 casos, ~2 % de diferença); o tipo novo exige render + migração e só serve ao editor |
| 9 | Candidato a raster (T03, Pedido 2) | campo em vez de `lost: 'raster:<motivo>'` | **aceito**: `ObjectOrigin.rasterCandidate?: RasterReason` | a ferramenta de rasterização (F1) precisa achar os candidatos sem interpretar texto livre |
| 10 | Podar corpos de texto vazios (T03, Pedido 7) | passo de projeto | **recusado na F0** | gzip ~5 KB por capítulo e `JSON.parse` ~6 ms (seções em pedaços de 50 slides); o editor pode querer as caixas. Reavaliar na F1 com medida no Android, de preferência no BUILD (o projeto fica intacto) |
| 11 | Perfis com nomes do jogo (T05, Pedido 4) | tirar do repositório? | **mantidos na F0** + pergunta ao Erick | são identificadores estruturais que as regras casam (macros, nomes de shape); textos de mensagem já são lidos do VBA. O repositório não tem commit nem push; antes de publicar, decidir se `subteste.json`/`salve.json` vão para `local/` (o catálogo já aceita caminho de perfil) |
| 12 | Contorno de imagem por fora (T08) | `Line.align: 'out'` em `p:pic` sem `sp3d` | **adiado para a F1** (com a fidelidade, T12) | 1 caso medido (ep2 s668, 2,5 %); DECISOES #19 aceita diferença de pixel |
| 13 | Leitores ZIP/XML compartilhados (T06, Pedido 3) | pacote comum | **recusado na F0**; **resolvido na F7 sem pacote novo** | só scripts/testes do T06 importam por caminho; na F7 o importador ganhou a entrada pura `@vnbobo/importer/core` (`ZipReader`, `blobByteSource`, `openPackageFromSource`), usada pelo Worker de importação do editor e pela troca de artes (PLANO_F7 §6; `exports` + `tsconfig.src.json` na W14) |
| 14 | Integração entre donos | — | o arquiteto aplicou **correções mínimas** em arquivos de dono só onde a integração exigia: `FontCollector.has` (interface nova) implementado em `import.ts` e usado em `text/convert.ts`; `MacroUsage.byRule` preenchido no coletor do T02 (o relatório do T05 já o mostrava); teste do T04 com a duração nova do Morph; timeout explícito no teste de dados reais do T07 (estourava no portão global). Adoção dos códigos de aviso novos fica com os donos (muda contagens que os testes deles conferem) | registro em `CONTRATO_MUDANCAS.md` |

## 12. Decisões do fim da onda 2 (T13 — integração da F0, 13/10/2026)

A onda 2 (T10 player, T11 CLI, T12 fidelidade) e a trilha do editor (E00) entregaram com duas revisões
adversariais cada. A T13 decidiu todos os pedidos pendentes (lista completa em `docs/CONTRATO_MUDANCAS.md`,
"Pedidos da onda 2"), reimportou e refez os 3 jogos pela CLI e conferiu os critérios da F0 (VERIFICACAO §8).
Aqui ficam as decisões que mudam regra ou que diferem do pedido.

| # | Tema | Pedido | Decisão | Por quê |
|---|---|---|---|---|
| 1 | Descrição e capa do jogo (T11, Pedido 1) | campos no formato | **aceito**: `Project.description?`, `Project.cover?: { slide?, image? }` (integridade confere as referências); o build usa a escolha do autor e cai na heurística (1ª imagem com conteúdo na ordem do jogador) | é a escolha que o editor (F4) vai oferecer; aditivo e barato |
| 2 | `satMod`/`satOff` (T06, Pedido 10 ao T02) | não limitar a saturação a 1 | **aceito** no importador; 3 jogos reimportados | ajuste por pixel nos duotons contra o render do PowerPoint (4 famílias, inclusive cor que já tinha S = 1); 102 slides mudam de cor, 11 variantes de imagem reassadas |
| 3 | `forEachReference` (editor, Pedido 14) | visitante só de leitura | **aceito sem API nova**: o percurso só escreve quando o visitante troca um ID, então `forEachReference` não copia mais o slide | a cópia era ~75 % do índice frio do SUB; slide congelado (immer) passa direto |
| 4 | `redirects` × `goto` (editor, Pedido 9) | seguir ou não | **não segue**: `redirects` vale só nos saves | o editor redireciona os links ao apagar; link que sobrar quebrado tem de aparecer no verificador, não ser escondido |
| 5 | Pedaços com hash no nome + recuperação de versão (T11, Pedidos 8 e 9) | aplicar agora | **adiados para a F1, juntos** | um sem o outro troca a mistura silenciosa de versões (IDs estáveis: quase sempre inofensiva) por 404 na tela; os dois entram com o fluxo de atualização do PWA |
| 6 | `preload` da mídia (T10, Pedido 3) | `metadata` | **mantido `auto`** | medido: vídeos dos 3 jogos com 0,3–0,6 MB, mídia do launcher 1,5 MB; `auto` mantém o som sincronizado com a animação na 1ª vez. Reavaliar na F1 com bytes por sessão no Android |
| 7 | Dependências não declaradas (player, editor, CLI, fidelidade) | declarar | **aceito sem `npm install`**: entradas dos 4 pacotes no `package-lock.json` editadas à mão (links do workspace e versões que o lock já tinha); `npm ls --workspaces` sem erro | regra "não instale dependências" (CLAUDE.md #5): nada novo foi baixado |
| 8 | Portão GLOBAL sob carga | — | testes que abrem o Edge em projetos próprios (`player-e2e`, `fidelity-e2e`) que rodam DEPOIS do resto (`sequence.groupOrder`) e um arquivo por vez; asserção de desempenho do verificador pelo MENOR entre tempo de parede e CPU do processo | o `npm test` inteiro roda 82 arquivos em paralelo (Edge, censo do importador): só os TEMPOS estouravam (fechar o Edge > 60 s, fidelidade da fixture 170 s, estresse do verificador 2,15 s × ~0,3 s sozinho); nenhuma asserção de comportamento mudou. Depois: 82/82 arquivos verdes em 330 s |
| 9 | Gancho público de amostragem e GIF congelado no `?still=` (T12, Pedidos 1 e 2) | no player agora | **adiados para a F1** | a sonda da ferramenta funciona; um membro privado renomeado vira o achado `anim.probe` (não passa em silêncio) |

## 13. Decisões da aceitação da F0 (T13 — rodada final de correção, 13/10/2026)

Um revisor independente aceitou a F0 (critérios do ROADMAP e portão global reproduzidos) com 1 achado maior e 8
menores (tabela completa em `local/F0_STATUS.md` §6, privado). A rodada final corrigiu o maior e os menores que não
dependem de aparelho real nem de escolha do Erick.

| # | Tema | Decisão | Por quê |
|---|---|---|---|
| 1 | 1º slide que não carrega (achado maior: tela preta sem saída) | `Game.start`/`request` **rejeitam** com `GameStartError` quando terminam sem slide na tela, e o jogo volta a ficar parado; o player mostra "Tentar de novo"/"Voltar ao título". `navigate` interno continua sem rejeitar (devolve como terminou) | rejeitar é o que um chamador de `start` espera (o `catch` do player já existia e nunca disparava); devolver `false` deixaria o erro calado em quem esquecesse de olhar. Com slide na tela, nada muda: o antigo segue jogável |
| 2 | Pausa sem slide | `pause()` com o 1º slide carregando abre a pausa NATIVA na hora (não a sobreposição do capítulo, que também precisaria carregar); o slide que chegar entra congelado por baixo | o jogador precisa de uma saída enquanto a rede demora; montar o slide por baixo (em vez de descartar) não perde o carregamento de quem só queria pausar |
| 3 | Navegação abandonável | cada navegação tem um `AbortSignal`: `halt`/`destroy` abortam e um novo `start` substitui a anterior; abandonar não é falha | "Sair para o título"/"Carregar" durante o carregamento não podem montar o slide velho depois nem disparar a tela de falha |
| 4 | Novas tentativas | pedaço e tabela: 2 novas tentativas (0,5 s e 1,5 s; `RUNTIME_CONFIG.fetchRetryDelaysMs`) em falha de rede, corpo cortado e HTTP 408/425/429/5xx; 404 é definitivo | rede de celular perde uma requisição de vez em quando (o revisor reproduziu com UMA requisição abortada); 404 é versão trocada (recuperação de versão: F1, com os pedaços com hash) |
| 5 | Tabela que falhou | buscada de novo no próximo `start`/`request` (o resultado bom fica) | offline → "Tentar de novo" seguia SEM as tabelas de cartas/loja depois de a rede voltar (achado desta rodada, no site construído) |
| 6 | Toque em recurso que não existe ainda | lista de clique só com `unsupported` → toast "Disponível numa próxima versão." | o toque mudo parece travamento; nos 3 jogos só os botões das interfaces dos módulos da F2b caem aqui (as pausas do SUB não marcam esses botões como `ui`, então a regra não depende disso) |
| 7 | Pausa sobreposta legível | véu (50 % preto + desfoque de 4 px) no `::before` da raiz `.nv-overlay`, no CSS do PLAYER; o render continua com a raiz transparente | é apresentação do player (o editor e a fidelidade montam a mesma sobreposição sem véu); o slide de baixo continua congelado, então o desfoque custa uma composição |
| 8 | `backdrop-filter` no CSS | escrever SÓ a forma sem prefixo | com as duas formas escritas à mão, o minificador do build ficava só com `-webkit-backdrop-filter`, que o Chrome/Edge ignora: o desfoque das telas do player nunca tinha chegado ao site publicado |
| 9 | Peso por capítulo × `preload` (revisão do #6 da §12) | o peso publicado passa a somar as faixas de música (SUB: ep1 +46,2 MiB em 19 faixas, ep2 +71,0 MiB em 27, ep3 +18,5 MiB em 7); a decisão do `preload` fica para a F1 com bytes por sessão medidos no Android, junto com transcodificar a música (64–96 kbps) e não baixar de novo uma faixa abortada | a decisão #6 foi medida só com os vídeos; a música é a maior parte dos dados de quem joga |

## 14. Decisões da W4 — minigames (arquiteto dos minigames, 13/10/2026)

A F2b (minigames de verdade) começou em paralelo com a trilha do editor. O esqueleto do arquiteto (pacote
`@vnbobo/modules`, API ampliada, registro no runtime e no player) está em `docs/PLANO_F2.md` §0; as mudanças, em
`docs/CONTRATO_MUDANCAS.md` ("W4 — minigames"). Aqui ficam as decisões que mudam regra ou desenho, com o porquê.

| # | Tema | Decisão | Por quê |
|---|---|---|---|
| 1 | Onde moram os minigames | pacote PURO `@vnbobo/modules` (registro `builtin:<nome>` + kit + hospedeiro falso), consumido pelo player via `modulesForProject(project)` → `GameOptions.modules`; o runtime continua sem conhecer módulo nenhum | a ARQUITETURA já previa "módulos escritos só com a API" (prova de que ela basta); o player monta a lista porque o ID do projeto (`ModuleDecl.id`) pode diferir do nome builtin (`entry`) e o mesmo builtin pode ser declarado duas vezes com `config` diferente |
| 2 | Maturidade | `status` por módulo (`stub` → `beta` → `ready`), só os `ready` no player publicado; `?dev=1&modules=…` registra os outros | módulo registrado roda NO LUGAR do cartão; registrar um esqueleto quebraria o modo história que a série tem hoje (DECISOES #5). Quem troca o status é a tarefa dona, com o critério medido |
| 3 | `Slide.challenge.module` | roda o módulo quando declarado + registrado + fora do modo história (antes, só `Slide.module` rodava) | o FORMATO já dizia "mesma semântica da ação `challenge`" e a ação fazia isso; com a correção, os desafios que o importador já gera (batalha, Heli, Bird, cirurgia) viram minigame no dia em que o módulo fica pronto, e o cartão continua como queda do modo história |
| 4 | Módulo na pausa | `Slide.module` do `pauseSlide` roda na SOBREPOSIÇÃO: sem checkpoint, sem olhar o modo história, relógio real; `skip` = `onWin` | deck e loja são interface, não minigame: "Pular minigames" não pode tirar a loja, e abrir a pausa não pode mover o alvo do `retry` (a ação `startModule` na pausa moveria) |
| 5 | Toque na interface do minigame | com um módulo rodando, toque em objeto cujas ações são TODAS `unsupported` vai para o módulo, sem o aviso "Disponível numa próxima versão." | o importador marca a interface dos módulos (cartas, botões da loja) como `unsupported`; o módulo lê o toque por `input.taps()`/`tapped()` (em qualquer objeto, com ou sem ação) |
| 6 | Falha de módulo | onEnter/onTick/timer que lança vai para os ERROS do jogo; `create` do kit que lança termina o módulo como PULADO no quadro seguinte | DIRECAO #20 (o jogo nunca trava) sem esconder o defeito: bot, painel dev e testes veem o erro; pular = vencer é o mesmo do cartão |
| 7 | Hospedeiro falso | `@vnbobo/modules/testing` espelha o do navegador regra a regra, com um teste de CONFORMIDADE (mesmo rastro nos dois) | as tarefas G1–G6 testam regra e ligação sem DOM e confiam no resultado; quem mexe no hospedeiro do navegador roda a conformidade |
| 8 | Animações utilitárias | `fadeOut`/`moveTo` andam no relógio do JOGO | antes usavam o relógio de parede: a pausa não as congelava e os testes não as controlavam |
| 9 | Clone de molde movido | a cópia parte da pose BASE do molde (o estilo inline de transformação do molde não vai junto) e nasce no lugar ATUAL dele | a cópia herdava a translação do molde no `transform` e somava a dela (deslocamento em dobro, medido no teste) |
| 10 | Controles de toque | `controls(spec, { layout })` com `row`/`split`/`dpad` — dica de disposição; o desenho é do player | DECISOES #8 pede ↑ ↓ Fogo (Heli) e direcional (cirurgia); a API não deve saber de CSS |
| 11 | Cheat oficial | `Game.devWinModule()` só no modo dev | DECISOES #16 (cheats só no modo dev); o bot do playthrough da série precisa vencer minigames que não joga |
| 12 | Quadro em que a pausa FECHA (W5) | o módulo do SLIDE não recebe o `tick` desse quadro (`pausedAtStart` no `frame`); o seguinte tem `dt` 0 | o toque/clique no ⏵ do `pauseSlide` (ou o Esc/P) chegava ao módulo como toque dele — medido: pausa sobre o overlay de vitória → ⏵ → a batalha terminava sozinha. Vale para todo módulo que lê toques; o "a pausa fechou" fica implícito no `dt` 0 (sem API nova) |
| 13 | `hovermaze` no registro (W5) | fica como esqueleto RESERVADO (`stub`), não declarado por nenhum projeto | o labirinto de hover é regra de dados (`hoverGoals`) + cursor de toque do RUNTIME (G7b), para valer também nos labirintos que o editor criar e no modo história; o módulo só existiria no plano B (pedido 9 da G5). O teste do player usa um esqueleto do registro para provar o registro sem depender do status de um módulo real |
| 14 | Entrada de toque nos módulos (W5 → W6) | cursor de toque, 2º dedo e ❚❚ no mouse ficam no runtime (`dom/browser.ts`, tarefa G7b), não em cada módulo | o módulo só vê UM ponteiro: os contornos por módulo (salto > 60 pt = outro dedo, espera do cursor) cobrem parte dos casos; a regra no runtime vale para todos e para os slides sem módulo |
