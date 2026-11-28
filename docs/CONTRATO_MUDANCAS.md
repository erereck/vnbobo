# Mudanças, pedidos e propostas de contrato

> Registro de toda mudança em arquivos compartilhados (`packages/format/**`, `importer/src/context.ts`,
> `importer/src/pkg/{zip,xml}.ts`, `importer/test/support/**`, barris, configs da raiz, `scripts/`).
> Regras em `docs/PLANO_F0.md` §1. **Só o arquiteto (de plantão) escreve neste arquivo**; agentes pedem
> na seção "Pedidos" da própria parte do `CONTRACT.md`.

> **Até 24/10/2026 o projeto se chamava Novelo** (nome provisório); desde a W19 é **VNbobo** (decisão #23). Este
> arquivo é HISTÓRICO: as entradas de antes ficam com o nome de então (`@novelo/*`, `npm run novelo`, `Novelo.cmd`,
> `NOVELO_*`, `/__novelo/…`, `window.__novelo*`) — hoje `@vnbobo/*`, `npm run vnbobo`, `VNbobo.cmd`, `VNBOBO_*`,
> `/__vnbobo/…`, `window.__vnbobo*`. O que manteve o nome antigo de propósito (o formato `novelo/1`, as chaves gravadas
> no navegador, o canal da atualização…) e por quê: "W19 — rename", no fim de "Mudanças feitas".

## Mudanças feitas

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-12 | arquiteto | `packages/format/**` | versão inicial do formato `novelo/1` | F0 | — |
| 2026-10-12 | arquiteto | `format/types/{objects,paint,text}.ts`, `schemas.ts` | `ImageObject/MediaObject.fill` e `stretchInsets`; `RasterImage` (`raster` em shape/grupo); `ObjectOrigin.raw`/`SlideOrigin.raw`; `ObjectBase.ui`; `Scene3D` em `Effects` e `TextBody`; `ImageTile` em pt (troca `scaleX/scaleY`); `GradientFill.tileRect`; `Paragraph.tabSize/tabs`; `RESERVED_TAGS` | revisão adversarial (F1, F3–F5, F11–F13, R7) | aditivo, exceto `tile` (pré-congelamento, nenhum projeto existia) |
| 2026-10-12 | arquiteto | `format/types/timeline.ts`, `schemas.ts` | `tmFilter` (comportamento e efeito); semântica normativa de `$` em `fmla`, `iterate`, `fill` padrão; `InteractiveSequence.restart` | F2, F8–F10 | aditivo |
| 2026-10-12 | arquiteto | `format/types/slide.ts`, `schemas.ts` | `Transition.msSource/speed`; `ModuleRef/Challenge.outcomes/checkpoint`; `ChoiceMenu` (`Slide.choices`); `StartZone` (objeto, lista ou retângulo); regras normativas de avanço/música/módulos; campos da F5 RECUSADOS pelo validador | F6, F10, R7–R11, R15 | aditivo + recusa de campos que nenhum projeto usava |
| 2026-10-12 | arquiteto | `format/types/actions.ts`, `schemas.ts`, `walk.ts` | semântica de lista de ações (suspensões, acumulador, aborto, `onExit`, pausa); ações `resume`, `completeChapter`, `setFlag`; `gameOver.offerRetry`; `outcomes`/`checkpoint` em `startModule`/`challenge`; `SUSPENDING_ACTIONS`/`isSuspendingAction` | R2, R6, R9, R16 | aditivo |
| 2026-10-12 | arquiteto | `format/types/project.ts`, `schemas.ts`, `integrity.ts` | `VariableDef.chapter` (obrigatório em escopo `chapter`) e `aliases`; `Chapter.kind/pauseSlide/onEnd`; `unlockWhen` como expressão de perfil; `ModuleDecl.config`; `AssetEntry.dpi`; `ImportInfo` sem `importedAt`; `Project.contentVersion/redirects/saveFixups`; `LayoutDef.slots`; `storyMode` vira padrão da preferência (padrão `false`) | R4, R6, R9, R13, R16, R22 | `chapter` obrigatório e `importedAt` fora: pré-congelamento; resto aditivo |
| 2026-10-12 | arquiteto | `format/types/save.ts`, `schemas.ts`, `migrations`, `defaults.ts` | `CallFrame` na pilha; `SaveData.visited/returnTo/onEnterApplied/contentVersion`; `seen` sai do save; `CheckpointData.bgm/visited`; `WorldOverride.chapter`; `PlayerProfile` + `PROFILE_FORMAT_VERSION`/`PROFILE_MIGRATIONS`/`migratePlayerProfile`/`validatePlayerProfile`; slots `auto:<capítulo>` (`SAVE_SLOT_RE`) | R3, R4, R13, R16, R17, R19 | pré-congelamento (nenhum save existia), sem migração |
| 2026-10-12 | arquiteto | `format/types/import.ts`, `schemas.ts` | `WARNING_CODES` novos (`fill.groupGradient`, `effect.scene3d`, `text.symbolFont`, `anim.triggerMediaDropped`, `patch.testFailed`, `patch.convertedChanged`); `MacroRule.advance`; `ShapeRule.objectUi/objectHidden/objectIdentity/slideChoices`; `Patch` por ID estável (`PatchTarget`), `sourceHash`, ops `test`/`insert` com regra "test antes de índice" | R5, R7, R14, F4, F5, F10, F12 | `Patch.target` mudou de forma (pré-congelamento, nenhum patch existia) |
| 2026-10-12 | arquiteto | `format/types/build.ts`, `schemas.ts` | `sections` em pedaços + `chunkSlides`; `scripts?` | R20, R9 | pré-congelamento (nenhum build existia) |
| 2026-10-12 | arquiteto | `format/src/{ids,rules,game-functions,serialize,walk,constants}.ts` | IDs opacos (sem checagem de prefixo; `layout:<id>/<local>`; `autosaveSlot`); `transitionDurationMs`, `iterationUnits`, `countIterationUnits`, `isAutosaveEligible`, `sectionChunkIndex`; `GAME_FUNCTIONS`, `BUILTIN_ARITY`, `checkExpr` (validador recusa função desconhecida/aridade errada por contexto); `serializeDocument`; `forEachReference`, `remapIds`; constantes `TRANSITION_*_MS`, `SECTION_CHUNK_SLIDES`, `SYNTHETIC_SECTION_SLIDES`, `ORIGIN_RAW_MAX_CHARS` | R9, R12, R17, R20, R22, F6, F9 | aditivo |
| 2026-10-12 | arquiteto | `runtime/src/**` (interfaces e referências) | `keyframeValue`, `applyTimeFilter`, `behaviorProgress`, `effectNaturalDuration` implementados; `decodeSaveCode(code, projectId)`; `ActionHost`/`ActionContext`/`NavigationRequest` revistos; `GameState.entry/visited/returnTo`; `startChapterState`/`continueChapterState`; `snapshotSave(…, kind)`, `restoreSave(…, index)`; `InputEvent` semânticos; `DEFAULT_BINDINGS` com tecla única; `ModuleContext.config/prefs/go.end`; `planMorph(…, visible)`; `SaveStore` sobre `KeyValueBackend` com perfil; `AudioEngine` com carry e `AudioContext` injetável; `attachInput` com `startZone`; pré-carga `{url,w,h}`; testes divididos `core-*`/`dom-*` | R2–R5, R8–R11, R13, R16–R21, R23, F2, F7 | contrato de esqueleto (nada implementado dependia) |
| 2026-10-12 | arquiteto | `render/src/index.ts` | `HitTestOptions` normativo (`uiOnly`), `hitTest → HitResult`; regras de `raster`, `scene3d`, ladrilho, `fill` de imagem | R8, F1, F4, F5, F11 | contrato de esqueleto |
| 2026-10-12 | arquiteto | `importer/src/{context.ts,pkg/xml.ts,patches.ts,index.ts}`, `test/support/**`, perfis | `ImportContext.defer`/`deferred`, `ProjectDraft`, `ProjectPass`; `serializeXml`/`xmlHash`; stub `applyPatches` (T05); barril completo; perfis: `advance` nas setas de fala, `Despausar → resume`, `chapterKind`, escolhas do Salve com `slideChoices`, `generic.onEnd = loop`; testes divididos por dono | R1, R5, R6, R7, R14, R18 | aditivo |
| 2026-10-12 | arquiteto | `scripts/gate.ts`, `package.json` (`gate`), `cli/src/index.ts` (`main(…, commands)`), `cli/test/*` | portão por tarefa; despachante com comandos injetáveis (teste sem stub de outro dono) | R1 | aditivo |

### Fim da onda 1 — 1ª passada do arquiteto de plantão (12/10/2026, ~11 h; registrada na 2ª passada)

A 1ª passada aplicou os pedidos abaixo no código, mas foi interrompida antes de registrar; a 2ª passada
(abaixo) conferiu cada item no código atual e os registra aqui.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-12 | arquiteto | `format/src/rules.ts`, `runtime/src/core/state.ts`, `render/src/node.ts` | `effectiveOverride` (precedência ObjectId > identidade > base) MOVIDA para o formato; runtime e render só reexportam (a do render conferida contra a tabela da referência do runtime) | pedido do T08: o render não pode depender do runtime e mantinha uma cópia | aditivo (o export do runtime continua) |
| 2026-10-12 | arquiteto | `format/src/types/timeline.ts` (+ uso em `importer/src/timing/timeline.ts` e teste em `runtime/test/core-runtime.test.ts`) | `NUMERIC_ANIM_ATTRS` e `RENDERED_ANIM_FILTERS`: fonte única dos atributos numéricos (texto = expressão) e dos filtros que o runtime desenha | Pedido 8 do T04 (lista duplicada entre importador e runtime) | aditivo |
| 2026-10-12 | arquiteto | `format/src/types/import.ts`, `validate/schemas.ts`, `test/rules.test.ts` | `WARNING_CODES`: `project.integrity` (warn), `anim.targetMissing` (warn), `anim.approx` (info), `action.dropped` (info), `data.imageApprox` (info); `MacroUsage.byRule?` (validado, inteiros ≥ 0) | Pedido 5 do T02; Pedido 3 do T04; Pedido 2 do T05 | aditivo |
| 2026-10-12 | arquiteto | `format/src/types/objects.ts`, `text.ts`, `project.ts`, `build.ts` (comentários normativos) | escala COMPOSTA de grupo aninhado; `MediaSpec.trimEndMs` = ms cortados do FIM; 1ª versão da regra RELAXADA de ampliação do toque; link de TRECHO no teste de toque; aparência de link já resolvida no trecho; `AssetEntry.hasAlpha` = canal alfa DECLARADO; GIF animado em `BuildManifest.images` | Pedidos 3 e 4 do T02, 2 do T09, 5 do T03, 1 e 2 do T06 | documentação |
| 2026-10-12 | arquiteto | `format/src/rules.ts` (`iterationUnits`) | decisão: LETRA = grafema (desvio do PowerPoint, que conta code points, aceito e comentado) | Pedido 7 do T04 | sem mudança de comportamento |
| 2026-10-12 | arquiteto | `render/src/index.ts`, `runtime/src/core/input.ts`, `runtime/test/core-runtime.test.ts` | `HitResult.link?: RunLinkHit` + `export type { RunLinkHit, LinkedHitResult }` no barril do render; `InputEvent` `click`/`hoverEnter` com `link?: RunLinkRef`; testes do arquiteto (link no evento, fontes únicas de animação) | pedido do T08 (o link de trecho atingido precisa chegar ao jogo) | aditivo |
| 2026-10-12 | arquiteto | `importer/test/support/context.ts` | `fakeImportContext` usa o registro REAL de assets (`createAssetRegistry`: dimensões, DPI, dedupe); `memoryAssets()` continua disponível | Pedido 1 do T02, Pedido 4 do T03 | aditivo (testes) |

### Fim da onda 1 — 2ª passada do arquiteto de plantão (12/10/2026, ~16 h)

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-12 | arquiteto | `format/src/types/import.ts`, `test/rules.test.ts` | `WARNING_CODES`: `data.file` (warn), `data.ignored` (info), `fill.backgroundApprox` (info) | Pedido 6 do T05 (hoje `vba.parse`/`cleanup.removed`, que significam outra coisa); Pedido 6 do T02 (hoje `effect.unsupported`) | aditivo; a ADOÇÃO é dos donos (T05: 2 constantes em `actions/data.ts`; T02: o caso aproximado de `useBgFill`) |
| 2026-10-12 | arquiteto | `format/src/types/objects.ts`, `validate/schemas.ts`, `test/validate-review.test.ts` | `ObjectOrigin.rasterCandidate?: RasterReason` + tipo `RasterReason` (o mesmo de `RasterImage.reason`) | Pedido 2 do T03: candidato a raster sem imagem saía como `lost: ['raster:<motivo>']` | aditivo; a adoção é do T03 (hoje continua em `lost`) |
| 2026-10-12 | arquiteto | `format/src/constants.ts`, `rules.ts`, `types/slide.ts`, `test/rules.test.ts`; `importer/test/timing-convert.test.ts` (T04, correção mínima) | duração de transição sem `p14:dur` = `spd` em QUALQUER tipo: `TRANSITION_DEFAULT_MS` vazia (gancho de calibração), `transitionDurationMs` no caso `typeDefault` cai no `spd`; `OOXML_DEFAULTS.morphMs` removido (sem uso); o teste do T04 passa a esperar Morph `spd=slow` = 1.000 ms | Pedido 9 do T04 + pergunta 5 do PLANO: evidência dos 6 originais (1.985 `p14:dur` explícitos, nenhum em 500/750/1.000; Morph 2 s explícito ×23) | regra de runtime: projetos importados antes (`ms` = 2.000) tocam pelo `spd` sem reimportar; `{ morph: 2000 }` na tabela volta ao antigo |
| 2026-10-12 | arquiteto | `format/src/types/timeline.ts`, `expr/ast.ts`, FORMATO §7.1/§9 | NORMATIVO: `fill` ausente de comportamento = congelado até o fim do EFEITO e então removido; `#ppt_*` = base, `ppt_*` sem `#` = valor atual do próprio canal (base nos outros) | Pedido 3 do T07: o Bounce (26) só é contínuo assim; já implementado no núcleo (`BEHAVIOR_FILL_DEFAULT`, `BARE_PPT_IS_CURRENT`) | emenda de semântica; medido: só os 2 Bounces mudam, 0 estados finais |
| 2026-10-12 | arquiteto | `format/src/types/objects.ts`, `slide.ts`, `project.ts`, `actions.ts`, `text.ts` (comentários normativos) + FORMATO | texto EXATO da ampliação relaxada; campo de texto nativo (toque direto, nunca ampliado, não é "qualquer lugar"); quiosque ignora `advance.onClick`; `choices` + `tapAnywhere` → `confirm` das escolhas; pausa: avanço do `pauseSlide` não roda na sobreposição e navegação a partir do slide de baixo sem mexer na pilha; menus `title/chapters/load` = saída; pilha SUBSTITUÍDA em `retry`/`load`, `return` vazio → `fallback` normal; padrões omitidos do parágrafo (`lineSpacing` = 100 %, espaços = 0) | pedido do T08 (§6); Pedidos 2, 3 (a–h) e 6 do T09; Pedido 2 do T03 | documentação (era o que render, runtime e verificador já faziam) |
| 2026-10-12 | arquiteto | `render/src/index.ts` | `RenderContext.overlay?: boolean` (monta como sobreposição: sem fundo, raiz transparente); `AssetResolver.imageUrl(ref, displayPt)` = pt do PALCO (a doc dizia px de tela); doc do `HitTestOptions.touch` com a regra exata | pedidos do T08 (o render já lia `overlay` via `OverlayRenderContext`) | aditivo / documentação |
| 2026-10-12 | arquiteto | `assets/src/index.ts` | reexporta `planImages` e `ImagePlan` (plano com `unplaced`/`svgOnly`) | Pedido 8 do T06 (para o T11) | aditivo |
| 2026-10-12 | arquiteto | `importer/src/context.ts`, `importer/test/support/context.ts` | `FontCollector.has(family)`; comentário de `ImportContext.defer` com a ordem REAL do `importProject`; semântica de `ImportOptions.only`; apoio de testes com `has` e `byRule` | Pedido 6 do T03; Pedido 2 do T02 | aditivo |
| 2026-10-12 | arquiteto (correção mínima de integração) | `importer/src/import.ts` (T02), `importer/src/text/convert.ts` (T03) | `createFontCollector` implementa `has` (exigido pela interface); `createMacroCollector` preenche `byRule` (o relatório do T05 já mostrava `regra ×N`); `noteEmptyParagraphFonts` usa `has` (mesma regra, sem montar `usage()` por corpo) | interface nova + Pedido 7 do T05 (T05 → T02) + Pedido 6 do T03; nos 6 originais os testes do censo seguem verdes | aditivo |
| 2026-10-12 | arquiteto (correção mínima de integração) | `runtime/test/core-realdata.test.ts` (T07) | `timeout: 60_000` explícito nos 2 testes da parte 1 (protótipo) | no portão GLOBAL a "varredura" estourava os 5 s padrão do Vitest (5,2 s com os outros pacotes em paralelo); a parte 2 já usava `SLOW` | testes |
| 2026-10-12 | arquiteto (ratificação) | `geometry/src/index.ts` (T01), `render/src/index.ts` (T08), `verify/src/index.ts` (T09), `runtime/src/core/*` (T07) | barris reescritos pelos donos ratificados: geometria (reexportação + `GeometryFormulaError`), render (stubs → reexportação dos módulos; `SlideView.refresh()`), verificador (`VERIFY_CODES`, `VERIFY_CONFIG`, `isProprietaryFont`, `defaultMinTouchPt`, `hasBlockingIssues`, tipos `TouchCheckOptions`, `FlowOptions`, `ModuleOutcomeMode`, `ChapterFlowStats`), API nova do núcleo do runtime pelo `export *` (`sequentialRequest`, `enterSlide`, `createSlideClock`, `createInputRecorder`, `ActionHost.wait`…; tabela no CONTRACT do runtime) | Pedido 1 do T01; pedido de registro do T08; Pedido 4 do T09; Pedido 1 do T07 | aditivo |
| 2026-10-12 | arquiteto | `docs/FORMATO.md`, `ARQUITETURA.md` (§4, §7, §11), `VERIFICACAO.md`, `PLANO_F0.md`, `CHANGELOG.md`; seções gerais dos CONTRACT de `format`, `importer` (estado, fluxo, armadilhas 6 e 7) e `runtime` (API pública) | documentação de tudo acima; ordem real do `importProject`; armadilha 7 (contorno esboçado: ignorar o `a:prstGeom` de `ask:lineSketchStyleProps`); números de referência corrigidos (4.220 efeitos…) | Pedidos 2 do T02, 4 do T04, 2 do T07, 1–2 do T01 | documentação |

### Fim da onda 2 — T13 INTEGRAÇÃO da F0 (arquiteto de plantão, 13/10/2026)

Todas as mudanças abaixo são aditivas ou correções; nenhum projeto, save ou build existente fica inválido. Os
projetos dos 3 jogos foram REIMPORTADOS e os sites REFEITOS depois delas (a correção de cor muda 11 variantes de
imagem). Decisões sobre cada pedido: "Pedidos da onda 2", abaixo.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-13 | T13 | `format/src/types/project.ts`, `validate/schemas.ts`, `validate/integrity.ts`, `test/validate.test.ts`; FORMATO §4.1 | `Project.description?: string` e `Project.cover?: ProjectCover` (`{ slide?: SlideId; image?: AssetId }`); integridade: slide da capa existe, imagem da capa existe e é `kind: 'image'` | Pedido 1 do T11: descrição e capa ESCOLHIDAS pelo autor (prévia de link, PWA); a heurística da CLI vira só o padrão | aditivo |
| 2026-10-13 | T13 | `format/src/walk.ts`, `test/rules.test.ts` | `forEachReference` SÓ LEITURA e sem cópia: o percurso só escreve quando o visitante troca um ID (`remapIds` continua copiando) | Pedido 14 do editor: a cópia era ~75 % do índice de referências frio do SUB; slides congelados (immer) agora passam direto | mesma API e mesmo resultado |
| 2026-10-13 | T13 | `format/src/types/project.ts` (`redirects`), `types/build.ts` (layout publicado) — comentários; FORMATO §12 | `redirects` vale SÓ nos saves (a navegação do jogo não os segue); pedaço publicado = `SectionFile` só com os slides dele; `game/cover.<hash>.jpg` fora do `BuildManifest` | Pedido 9 do editor; Pedido 2 do T10; Pedido 5 do T11 | documentação (era o comportamento) |
| 2026-10-13 | T13 | `runtime/package.json` | subcaminho `@novelo/runtime/core` → `src/core/index.ts` (núcleo puro, sem DOM) | Pedido 4 do T12 (a ferramenta usa `effectNaturalDuration`/`RUNTIME_CONFIG` sem puxar o DOM) | aditivo |
| 2026-10-13 | T13 (em arquivo do T10) | `runtime/src/dom/module-host.ts`, `test/dom-runtime.test.ts` | `clone()` tira o `content-visibility` da cópia (a `visibility` fica: a cópia nasce com o estado do molde) | pedido do render (correção r3 da FOLLOWUPS): cópia de molde oculto não desenhava (0 de 3 724 px no Edge). Teste novo falha sem a linha (conferido) | correção |
| 2026-10-13 | T13 (em arquivo do T02) | `importer/src/theme/theme.ts`, `test/core-theme.test.ts` | `satMod`/`satOff`: saturação SEM limite em 1 antes de voltar para RGB (corte só nos canais) | Pedido 10 do T06 ao T02: ajuste por pixel nos duotons (`accent2` tint 45 % satMod 400 % = `#FFAB7C`, não `#FFCEBE`; `accent4` shade 45 % satMod 135 % = `#D29500`). 102 slides; no build, 11 variantes reassadas (SUB 5, JANTAR 6) | muda cor (reimportar) |
| 2026-10-13 | T13 (em arquivos do T11 e do T12) | `cli/src/index.ts`, `commands/{import,build,preview}.ts` (T11), `commands/fidelity.ts` (T12; `--concurrency` inválido = erro de uso), `cover.ts`, `commands/build.ts`, `test/cli.test.ts`, `test/commands.test.ts` | opções `import --force`, `build --site-url/--allow`, `preview --player-dist`, `fidelity --concurrency/--no-cache/--no-transitions` (as variáveis de ambiente continuam como padrão) e `--help` citando-as; barril exporta `importGame`, `buildSite`, `startPreviewServer`, `serveStatic`, `checkPublishable`; build usa `Project.description` e `Project.cover` (`authorCover`); `PUBLICAR.md` e a nota do build ensinam o `--site-url` | Pedidos 1 e 2 do T11; Pedido 3 do T12; Pedido 6 do editor (API por função) | aditivo |
| 2026-10-13 | T13 | `package.json` (raiz: `lint`/`format` com `.tsx`); `packages/{player,editor,cli}/package.json`, `tools/fidelity/package.json`, `package-lock.json` | dependências que o código já importava, agora DECLARADAS: player (dev) `@novelo/{assets,fonts,verify}` + `playwright-core` 1.64.0; editor `@novelo/{format,render,runtime,geometry,fonts}` (+ `@novelo/assets` dev); fidelidade `@novelo/importer`; CLI `sharp` 0.35.5 | Pedido 1 do player; Pedidos 1 e 2 do editor; Pedido 5 do T12; Pedido 10 do T11. Nada baixado: links do workspace e versões que já estavam no lock (lock editado à mão nas entradas dos 4 pacotes; `npm ls --workspaces` sem erro) | aditivo |
| 2026-10-13 | T13 (em arquivo do T10) | `player/vite.config.ts` | SW: `game/fonts/fonts.css` (nome fixo) em NetworkFirst, `*.woff2` e `game/media/` em CacheFirst; `sourcemap: 'hidden'` | Pedido 3 do T11: `fonts.css` em CacheFirst sem expiração deixava quem voltasse depois de um rebuild sem as `@font-face` novas; `sw.js.map` tinha caminhos absolutos | correção |
| 2026-10-13 | T13 (em arquivo do T06) | `assets/src/build.ts` | log do `buildAssets` com vírgula decimal | Pedido 6 do T11 (o resto da CLI é pt-BR) | cosmético |
| 2026-10-13 | T13 (portão GLOBAL) | `vitest.config.ts` (raiz), `packages/player/vitest.config.ts` + `vitest.e2e.config.ts` (novo), `tools/fidelity/vitest.config.ts` + `vitest.e2e.config.ts` (novo), `tsconfig.json` dos dois, `scripts/gate.ts`; `verify/test/verify.test.ts`; `player/test/e2e-{audio,fixture,system}.test.ts`; `tools/fidelity/test/e2e-fixture.test.ts` | os 6 arquivos de teste que abrem o Edge saíram para os projetos `player-e2e` e `fidelity-e2e` (`sequence.groupOrder` 1 e 2, `fileParallelism: false`): rodam DEPOIS do resto e um arquivo por vez; `npm run gate -- player`/`fidelity` roda os dois projetos do pacote. Desempenho do verificador medido pelo MENOR entre parede e CPU do processo; `afterAll` do Edge com 60 s; ponta a ponta da fidelidade com 300 s | o `npm test` inteiro (82 arquivos, Edge + censo do importador em paralelo) falhava só por TEMPO: estresse do verificador 2,15 s (sozinho ~0,3 s); `browser.close()` passando de 10 s e depois de 60 s; a fidelidade da fixture levando 170 s (sozinha < 60 s). Depois: 82/82 arquivos, 1.734 testes, 330 s. Nenhuma asserção de comportamento mudou | testes/config |

### Aceitação da F0 — rodada final de correção da T13 (arquiteto de plantão, 13/10/2026)

O revisor de aceitação (independente) aceitou a F0 com 1 achado maior (tela preta sem saída quando o 1º slide não
carrega) e 8 menores. Decisões: ARQUITETURA §13. Nenhum formato de projeto, save ou build muda; os 3 sites foram
refeitos (player novo).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-13 | T13 (em arquivos do T10) | `runtime/src/dom/game.ts`, `game-runtime.ts`; `test/dom-runtime.test.ts`, `test/dom-adapters.test.ts` | `GameStartError` (exportado por `dom/game.ts`, sai pelo barril); `Game.start`/`request` REJEITAM com ele quando terminam sem slide na tela (o jogo volta a ficar parado); `pause()` sem slide abre a pausa nativa; navegação abandonável (`halt`/`destroy`/novo `start`); `halt` emite `halt` também sem slide; tabela que falhou é buscada de novo; toast "Disponível numa próxima versão." no clique só com `unsupported`; `FetchSlideSourceOptions.retryDelaysMs` + novas tentativas em `createFetchSlideSource` | achado maior da aceitação (tela preta sem saída: `start` esperava um `navigate` que nunca rejeita e `pause()` exigia slide) e 1 menor (botões mudos); a tabela, achada nesta rodada no site construído | API aditiva; `start`/`request` passam a rejeitar só no caso que antes deixava a tela preta |
| 2026-10-13 | T13 (em arquivo do T07) | `runtime/src/core/config.ts` | `RUNTIME_CONFIG.fetchRetryDelaysMs = [500, 1500]` | constante em config (regra do Erick) | aditivo |
| 2026-10-13 | T13 (em arquivos do T10) | `player/src/app.ts`, `style.css`; `test/player.test.ts`, `test/e2e-network.test.ts` (novo), `test/e2e-system.test.ts` | tela de falha ao começar ("Sem conexão"/"Não foi possível carregar" + Tentar de novo/Voltar ao título), "Carregando…", pausa sem "Salvar" enquanto carrega, "Tentar de novo" no erro de abertura; véu + desfoque na pausa sobreposta; `backdrop-filter` só sem prefixo | achados maior e menor da aceitação; o minificador apagava o desfoque de todas as telas no site publicado | interface |

### W4 — minigames: esqueleto da F2b (arquiteto dos minigames, 13/10/2026)

Trilha dos minigames (F2b + acabamento F1), em paralelo com a do editor. Decisões: ARQUITETURA §14; tarefas:
`docs/PLANO_F2.md`. Nenhum formato de projeto, save ou build muda; nenhum projeto foi reimportado; com todos os módulos
em `stub`, o jogo publicado se comporta como antes (modo história).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-13 | arquiteto dos minigames | `packages/modules/**` (NOVO: `package.json`, `tsconfig.json` + `tsconfig.src.json` puro, `vitest.config.ts` — projeto `modules`, achado pelo `packages/*` da raiz e pelo `scripts/typecheck.ts` sem editar nenhum dos dois), `node_modules/@novelo/modules` (junção do workspace, como o npm faz — nada baixado), `package-lock.json` (entradas `packages/modules` e `node_modules/@novelo/modules`, à mão) | pacote dos minigames: registro `builtin:<nome>` (`BUILTIN_MODULES`, `modulesForProject`, `projectModules`, `parseModuleInclude`, status `stub`/`beta`/`ready`, `ModuleOption`), kit (`defineGame`, `readConfig`/`configFor`, `uniformInt`/`vbaRandomInt`/…, AABB, sprites e `createSpawner`, `Countdown`/`Interval`/`Cooldown`, `showControls`/`createDrag`/`tappedFirst`, `createBar`/`createCounter`/`createFlash`), hospedeiro falso `@novelo/modules/testing` (`startFakeModule`, `specsFromSlide`), esqueletos dos 8 módulos (G1–G6) e testes (registro, kit, falso, CONFORMIDADE com o hospedeiro do navegador, pureza, fumaça real `skipIf`, `todo` das tarefas) | F2b (ARQUITETURA §14 #1, #2, #7); `npm ls --workspaces` sem erro | aditivo |
| 2026-10-13 | arquiteto dos minigames (dono desde a W4) | `runtime/src/core/modules.ts` | `ObjectApi`: `brightness`, `children()`, `highlight(cor)`, `setClip(ClipInset)`; `InputApi`: `pointer().touch`, `taps()`, `tapped(obj)`; `ModuleContext`: `find`, `all(nome \| RegExp)`, `elapsed()`, `ui.toast`, `controls(spec, ControlsOptions)`; `go.end('skip')` documentado (= pular); tipos `ClipInset`, `TapSample`, `ControlsOptions`; função pura `clipInsetCss` | o que os minigames do SUB/Salve precisam (convenções por nome, filhos de clone, toque em interface sem ação, barras, retrato escurecendo, destaque da opção, avisos, controles de toque por disposição) | aditivo |
| 2026-10-13 | arquiteto dos minigames (em arquivo do T10; dono desde a W4) | `runtime/src/dom/module-host.ts` | implementação da API acima; `child()`/`children()` de CLONE = filhos da cópia (antes devolvia o filho do MOLDE); clone parte da pose base do molde (antes somava a translação do molde) e nasce no lugar atual dele; `fadeOut`/`moveTo` no relógio do JOGO (antes relógio de parede); filtro/recorte desfeitos na limpeza; falhas com nível `error` | ARQUITETURA §14 #6, #8, #9 | correção + aditivo |
| 2026-10-13 | arquiteto dos minigames (em arquivos do T10, trechos de módulo) | `runtime/src/dom/game-runtime.ts`, `game.ts` | `Slide.challenge.module` registrado roda o módulo (`startSlideModule`); `startOverlayModule` (módulo do `pauseSlide` na sobreposição, sem checkpoint, fora do modo história); toque só-`unsupported` com módulo rodando = do módulo; falha do módulo → erros do jogo; `ui.toast` e `controls(…, opts)` no hospedeiro; `GameUi.controls(spec, press, opts?)` (3º parâmetro aditivo); `Game.devWinModule()` | ARQUITETURA §14 #3–#6, #10, #11; FORMATO §5.5 já dizia "mesma semântica da ação `challenge`" | `devWinModule` é método novo da interface `Game` (só o `GameRuntime` a implementa); o resto aditivo. Com módulo NÃO registrado, nada muda |
| 2026-10-13 | arquiteto dos minigames | `runtime/test/dom-modules.test.ts` (novo) | 14 testes da API nova sobre o jogo de verdade (happy-dom) | teste para todo comportamento novo | testes |
| 2026-10-13 | arquiteto dos minigames (2ª passada) | `runtime/src/dom/game-runtime.ts` (`startOverlayModule`), `runtime/test/dom-modules.test.ts` | resultado com nome fora de `outcomes` no módulo da PAUSA: continua `onLose`, agora REGISTRADO como aviso (`warn`, vai para os erros do jogo), igual ao do slide | DIRECAO #20 (erro registrado, nunca calado); o caminho do slide já avisava. Teste novo falha sem a linha (conferido) | só log |
| 2026-10-13 | arquiteto dos minigames (em arquivos do T10) | `player/src/{app,index,types}.ts`, `player/package.json` (+ lock), `player/test/modules.test.ts` (novo) | o player registra os módulos PRONTOS do `@novelo/modules` (`builtinModules()` → `GameOptions.modules`); `PlayerUrlParams.modules` (`?dev=1&modules=<nomes>\|beta\|all`; sem `?dev=1` é ignorado) | ARQUITETURA §14 #2 | aditivo (contrato de URL ganha um parâmetro opcional) |
| 2026-10-13 | arquiteto dos minigames | `docs/PLANO_F2.md` (novo), ARQUITETURA §2/§7/§14, ROADMAP, VERIFICACAO §2, CONTRACT do runtime ("API de módulos da F2b") e do player, `packages/modules/{CONTRACT,README}.md`, CHANGELOG | documentação | — | — |

### W5 — consolidação da onda A do editor e dos minigames G1–G7 (arquiteto de plantão, editor + jogos, 15/10/2026)

Fim da W5: as tarefas da onda A do editor (E01–E05, E07, E09) e G1–G7 estão encerradas; o arquiteto de plantão
conferiu no CÓDIGO os pedidos pendentes de todas (decisões na tabela "Pedidos da W5" abaixo), aplicou os pequenos e
deixou o portão GLOBAL verde (15/10, ~04h: `npm run typecheck` 23 configurações, `npm test` 150 arquivos / 2.660
testes + 4 pulados em 504 s, `npm run lint` ok; logs em `local/.cache/w5/oncall/`). Nenhum formato de projeto, save
ou build muda; nenhum projeto foi reimportado.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-15 | arquiteto dos minigames (trecho de módulo do `frame`) | `runtime/src/dom/game-runtime.ts`, `runtime/test/dom-modules.test.ts` | `pausedAtStart`: o módulo do SLIDE não recebe o `tick` do quadro em que a pausa FECHA (o toque/clique no ⏵ do `pauseSlide`, ou Esc/P, não chega a `taps()`/`tapped()`/`pointer()`); 2 testes (pausa pelo ❚❚ e por tecla) — vermelhos sem a linha (conferido) | pedido 6 da G1 (medido no Edge: pausa sobre o overlay de vitória → ⏵ → a luta terminava sozinha); vale para todo módulo que lê toques | comportamento muda só nesse quadro (o seguinte tem `dt` 0, como antes); o contorno `createResumeGuard` da G1 pode sair |
| 2026-10-15 | arquiteto dos minigames | `player/test/modules.test.ts` | o teste aponta a declaração `battle` da fixture para um módulo ESQUELETO do registro (`status: 'stub'`, hoje o `hovermaze` reservado) — não depende mais do status da batalha; caso novo avisa se não houver esqueleto | portão GLOBAL vermelho desde 13/10 (a batalha implementada falha com "falta params.enemy"; pedidos 2 da G1 e 1 da G7) e o `ready` da batalha quebraria o 1º caso | testes |
| 2026-10-15 | arquiteto dos minigames | `modules/test/kit-core.test.ts`, `modules/test/registry.test.ts`, `modules/src/kit/timers.ts` | sorteios: os fora do intervalo CONTADOS no laço e um `expect` no fim + tempo-limite de 30 s (eram 60 000 `expect`, 9–15 s com a máquina dividida); opções do `maze` por `toContain` (a G2 pode acrescentar `mouseFollow`); `Countdown.wholeLeft` sem `-0` no fim (+ asserção) | pedidos G3.9/G4.5/G6 (portões vermelhos intermitentes), 2 da G2, G3.3 | testes; `-0` → `0` |
| 2026-10-15 | arquiteto de plantão (integrador do importador; `logic-*` é da G8 na F2b — aviso registrado) | `importer/test/integration-real.test.ts`, `importer/test/logic-real.test.ts` | reconciliação com o censo CIENTE dos patches aplicados (`patchedScope`: objetos/slides que um patch mexe usam o texto da conversão do CORE; objetos inseridos/tirados por patch explicados); no `logic-real`, os patches SÓ DE LAYOUT da G7 (caixa/tamanho de fonte) ficam para o `integration-real` (o conversor mínimo não reproduz a geometria) e a asserção lista os não aplicados | portão GLOBAL vermelho desde os patches da G5/G7 (13–14/10): menu −224 caracteres (disclaimer do VBE), Salve −1 ("10" → "5 segundos"), gêmeo do interruptor do ep1, 3 patches de caixa `skipped` no conversor mínimo | testes |
| 2026-10-15 | arquiteto de plantão (em arquivo da G7, encerrada) | `player/test/e2e-fixture.test.ts` | "100 trocas sem vazar": se a contagem de ouvintes passar da inicial, mede de novo depois de o jogo assentar (até ~1 s) — um vazamento de verdade persiste | portão GLOBAL: 58 → 61 ouvintes uma vez com a máquina cheia (3/3 verde sozinho; janela/documento e nós iguais) | testes |
| 2026-10-15 | arquiteto de plantão (em arquivo do T11) | `cli/src/commands/import.ts` (`editorStateOf`), `cli/src/index.ts` (ajuda do `--force`), `cli/test/commands.test.ts`, `cli/CONTRACT.md` | `novelo import` recusa só pasta com `editor.json` em `owned` (ou sem estado legível); em `migrating` reimporta — `editor.json` e `patches/` ficam e `patches/editor.json` é reaplicado — e avisa | pedido 2 do E02 / 6 do editor (EDITOR §8.4); o `io-reimport` do E02 já provava a reaplicação pelo `importProject` | `owned`/sem estado = como antes; `migrating` deixa de exigir `--force` |
| 2026-10-15 | arquiteto de plantão (em arquivo do T06) | `assets/package.json` (`exports["./color-ops"]`), `assets/tsconfig.src.json` (pureza), `assets/test/color-ops.test.ts`, `assets/CONTRACT.md` | entrada PURA `@novelo/assets/color-ops` (`applyColorOps` e cia., sem sharp) | pedido 5 do editor / 4 do E02: assar as cores no navegador (pasta do computador, E08) | aditivo |
| 2026-10-15 | arquiteto do editor | `editor/package.json` + `package-lock.json` (à mão: links do workspace, nada baixado) | `@novelo/modules` e `@novelo/verify` (deps) e `@novelo/cli` (dev) declarados | onda B: E12 monta o jogo com `modulesForProject(project, { include: 'beta' })`; E13 roda `verifyProject` num Worker e chama o build da CLI pelo servidor local | aditivo (`npm ls --workspaces` sem erro) |
| 2026-10-15 | arquiteto do editor | `editor/tsconfig.json` (`launcher`, `templates` no `include`), `editor/vitest.config.ts` (`testTimeout` 30 → 60 s), `editor/e2e/support.ts` (`INTERNAL_TEXT` com o MODELO `tarefa ${…}`/`(tarefa `) | configs e apoio do Edge | pedidos 3 do E02, 4 e 10 do E03 (+ sugestão do E04); build de produção varrido com o padrão novo: 0 achados | aditivo |
| 2026-10-15 | arquiteto do editor (em arquivos de tarefas encerradas) | `editor/src/thumbnails/find.ts` (`replaceCurrent`/`replaceAll`), `thumbnails/dialogs.overlay.tsx` (Substituir Fonte), `canvas/layers/text.tsx`, `test/text-session.test.ts` | `flushPending()` antes do despacho direto dos botões do Localizar/Substituir e do Substituir Fonte; "começar a digitar" ignora letras com as KeyTips na tela; testes do rebase passam a despachar DIRETO (o caso que ele cobre) + teste novo do `replaceAll` com digitação pendente | pedidos do E09 ao E04 (EDITOR §4.7) e 9 do E03 ao E09 (defesa) | interface |
| 2026-10-14/15 | G7 (registrado pelo arquiteto na W5 — pedido 2 da G7) | `player/src/**`, `player/vite.config.ts`, `runtime/src/dom/browser.ts` | aditivos do contrato do player: URL `?sw=1`; ganchos de teste `pauseSpot()`/`touchControls()`; nomes de cache `novelo-game-media`/`novelo-game-data`/`novelo-offline` (contrato com `offline.ts`); service worker `registerType: 'prompt'` + `clientsClaim`; controles `split`/`dpad` desenhados. Entrada (sem API nova; CONTRACT do runtime, seção G7): VARREDURA do hover pelo trajeto nos slides com `startZone`; o gesto VOLTA ao dedo que ficou quando um 2º dedo sai; ❚❚/"dev" respondendo a um 2º dedo | acabamento F1 (PLANO_F2 §G7) | aditivo (o contrato de URL ganha um parâmetro opcional; caches com nome próprio) |
| 2026-10-15 | arquiteto de plantão | `docs/EDITOR.md` §3.6 (medida do Ctrl+N/T/W do E03), `docs/PLANO_F4.md` §0/§2, `docs/PLANO_F2.md` §0/§2/§3/§4 (+ tarefa G7b), CHANGELOG, seções gerais dos CONTRACT do editor e dos módulos, CONTRACT do runtime/cli/assets | documentação | — | — |

### W6 — fim da onda B do editor e da G7b/G8 dos jogos (arquiteto de plantão, editor + jogos, 16/10/2026)

Fim da W6: as tarefas da onda B do editor (E06, E08, E10, E11, E12, E13, E15) e as dos jogos (G7b, G8) estão
encerradas, cada uma com implementação, verificação independente e correção final (relatórios em `local/.cache/w6/`).
O arquiteto de plantão conferiu no CÓDIGO os pedidos abertos de todas (decisões na tabela "Pedidos da W6" abaixo),
aplicou os que destravavam critério ou eram pequenos e deixou o portão GLOBAL verde (números em
`docs/PLANO_F4.md` §0 "Fim da ONDA B" e logs em `local/.cache/w6/oncall/`). Nenhum formato de projeto, save ou build
muda; nenhum projeto foi reimportado nesta passada (a G8 reimportou os 3 jogos na W6). A batalha de cartas virou
`ready`: o player foi reconstruído (`npm run build -w @novelo/player`) e o SUB também (`novelo build subteste`).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-15 | G7b (registrado pelo arquiteto na W6 — pedido 3 da G7b) | `runtime/src/dom/browser.ts`, `runtime/test/dom-adapters.test.ts`, `player/src/{touchcursor,app,types}.ts`, `player/src/style.css`, `player/test/touchcursor.test.ts` | ENTRADA (sem campo novo no formato): nos slides com `touch.startZone`, no toque/caneta o ponto do hover é um CURSOR que nasce no centro da zona, anda relativo ao dedo (ganho 1/4, preso no palco, varrido) — o "começar na zona" do FORMATO §6 passa a ser do cursor; com o mouse, o ponto fica PRESO no palco e o 1º ponto depois da troca de slide é varrido desde a última posição; 2º dedo CONVIDADO nos slides de módulo (não toma o gesto nem manda amostra); ❚❚ some com o mouse num minigame rodando. API aditiva: `AttachInputOptions.touchCursor`/`exclusiveDrag`/`coarsePointer`, `TouchCursorConfig`, `TOUCH_CURSOR`, `TOUCH_CURSOR_EVENT`, `TouchCursorDetail`; gancho `window.__novelo.touchCursor()` | pedidos 7/8 da G5, 6 da G2, 6(b)/7 da G4 (PLANO_F2 §G7b); medido no Edge (σ 4 px 16/16 nos 4 labirintos, Bird 0 px de salto) | comportamento muda só nos slides com `startZone` (toque e mouse) e nos de módulo (2º dedo); `touchCursor: false` volta ao de antes |
| 2026-10-15/16 | G8 (registrado pelo arquiteto) | `importer/src/{profiles,actions}/**`, `importer/test/logic-*.test.ts`, `local/projects/*/patches/**` (privado; inclusive `jantar/patches/g8-labirinto-215.json`), seção G8 do CONTRACT do importador | perfis dos minigames (`params.slides[…].module`/`hoverGoals`/`challenge.description`, `params.moduleControlled`, `params.mazes` → passo de projeto `applyMazeStructure`), patches do estado salvo, 3 jogos reimportados e construídos; caso novo no `logic-real` do JANTAR (o 214 só pelo ▶) | PLANO_F2 §G8 passos 1–3 | aditivo (parâmetros de perfil; o formato não muda) |
| 2026-10-16 | arquiteto de plantão (G8 encerrada) | `modules/src/battle/index.ts` | `status: 'beta'` → `'ready'` | pedido 1 da G8: aceitações medidas (G1 `edge.ts raw` 0 → 50; série inteira) e o remendo dos testes do player abaixo; no site PUBLICADO do SUB, sem parâmetro, tutorial, casa assombrada, encontro da rede e chefe do ep2 rodam o módulo (Android e PC, 0 erro — `local/.cache/w6/oncall/battles/`) | o publicado deixa de mostrar o cartão nas batalhas (modo história continua igual) |
| 2026-10-16 | arquiteto de plantão (em arquivos da G7, encerrada) | `player/test/{player,g7}.test.ts` | os 3 testes que usam o desafio `builtin:battle` da fixture como CARTÃO passam `deps.modules = []` (remendo da G8, `local/.cache/G8/pedido-player/`) | pedido 1 da G8 | testes |
| 2026-10-16 | arquiteto de plantão (em arquivo da G5, encerrada) | `modules/test/hovermaze-conferencia.test.ts` | lê a navegação do Assassinar no `onWin` quando o clique do pegador saiu; "VENCER a batalha… esconde o inimigo" deixa de ser pulado (exige 4/4); objetos controlados por módulo fora da conta de links mortos (remendo da G8) | pedido 2 da G8: o portão global estava vermelho nesses 2 casos com os dados reimportados (pelo próprio pedido da G5 atendido) | testes |
| 2026-10-16 | arquiteto de plantão (E05 encerrado) | `editor/src/canvas/tools/select.ts`, `editor/src/canvas/snap.ts` (novo, caminho do E06), `editor/e2e/E06-arrange-clipboard.ts` | a Selecionar lê os encaixes na 1ª vez que o gesto precisa (`SNAPS()` preguiçoso, não no carregamento); `snap.ts` reexporta o `SNAP` de `guides/snap.ts`; o plugin de ativação do cenário vira nada com o fonte já ativado | pedido 1 do E06: as GUIAS INTELIGENTES passam a encaixar no produto (antes, só no build do cenário) | interface (o arrasto encaixa; Alt = sem encaixe) |
| 2026-10-16 | arquiteto de plantão (T07 encerrado) | `runtime/src/core/morph.ts`, `runtime/test/core-morph.test.ts`, `editor/src/panes/selection/morph.ts` (comentário), `editor/test/selection-pane{,-model}.test.*` | `morphContentKey` de GRUPO com as partes ORDENADAS: a ordem de desenho dos filhos não entra no conteúdo que o Transformar compara | pedido 1 do E10 (= pedido 6 do E07): medido nos 3 jogos, 0 pares mudam em 1.010 conferências (`editor/test/transition-morph-key.test.ts`); reordenar dentro de um grupo deixa de fazê-lo esmaecer | 0 diferença nos importados; o aviso do Painel de Seleção ao reordenar DENTRO de um grupo deixa de aparecer (não muda nada) |
| 2026-10-16 | arquiteto de plantão (T11 encerrado) | `cli/src/site.ts` (novo), `cli/package.json` (`exports["./site"]`), `cli/test/site-entry.test.ts` (novo) | entrada `@novelo/cli/site` só com o gerador de sites (`buildSite`, `serveStatic`, `noveloPaths`, `checkPublishable`, erros), sem `import`/`preview`/`fidelity` nem `vite` estático (teste do grafo) | pedido 1 do E13 | aditivo |
| 2026-10-16 | arquiteto de plantão (E02/E13) | `editor/dev/publish-route.ts` (`importCli`), `editor/launcher/package.ts` (`vite` externo), `editor/e2e/E02-portable.ts` (passo Publicar) | o Publicar carrega `@novelo/cli/site` (o pacote portátil o embute no `server.mjs`; o `vite` fica de fora — o player vem pronto) | pedido 2 do E13: o pacote portátil não publicava | o Publicar passa a funcionar no pacote portátil (números no PLANO_F4 §0) |
| 2026-10-16 | arquiteto de plantão (E02 encerrado) | `editor/dev/project-server.ts`, `editor/test/dev-server.test.ts` | variante de imagem fora do plano ("variante desconhecida": cor nova ainda não gravada) NÃO fica lembrada em `failedVariants` e o original de reserva vai com `no-store` (miniatura também); projeto que só existe na raiz usa a própria pasta para os assets mesmo com `assetRoots` | pedido 1(a) do E08 (depois de gravar a cor o servidor continuava com o original em cache longo); pendência do E06 (projeto novo do cenário dava 404 nas miniaturas) | sim |
| 2026-10-16 | arquiteto de plantão (E02 encerrado) | `editor/src/io/open.ts`, `editor/test/io-journal.test.ts` | diário só com bytes de imagem/som que o documento gravado não usa = nada a recuperar: não pergunta "Recuperar…?" e o diário sai | pedido 6 do E08 (medido no Edge: Alterar Imagem… desfeito + Ctrl+B + recarregar perguntava sem nada a recuperar) | sim |
| 2026-10-16 | arquiteto de plantão (E08 encerrado) | `editor/src/panes/format/apply.ts`, `editor/test/{clipboard,similar}.test.ts` | Preenchimento/Contorno/Efeitos com o conjunto de "Selecionar Semelhantes em Todos os Slides" ativo aplicam SÓ a propriedade mexida em TODOS, numa entrada (`dispatchBatch`; a barra diz quantos) | pedido 5 do E06: o único caminho era o Pincel, que leva também o estilo do texto (como o PowerPoint); JANTAR: espessura nas 798 caixas em 520 ms, cor/preenchimento/texto das 798 iguais, 1 desfazer | interface |
| 2026-10-16 | arquiteto de plantão (E03 encerrado) | `editor/src/commands-ui/shortcuts.ts`, `editor/src/ribbon/tabs.ts`, `editor/src/app/backstage/Backstage.tsx`, `editor/test/{app.test.tsx,commands-ui.test.ts}` | Ctrl+1..Ctrl+9 em `RESERVED_BROWSER_KEYS`; "Ver como Celular" no grupo Iniciar Apresentação de Slides; Arquivo › Publicar (roda `game.publish`); testes: o "Layout" como botão planejado (o "Colar" é real), o F5 real (`not.toBe('none')`) e um planejado SINTÉTICO | pedidos 1 do E15, 3 do E12, 5 do E13, 2 do E06 e 1 do E12 (o portão de TODAS as tarefas do pacote estava vermelho nesses 3 testes) | interface + testes |
| 2026-10-16 | arquiteto de plantão (E10 encerrado) | `editor/src/commands-ui/animation.commands.ts`, `editor/test/commands-ui.test.ts` | `animation.cancelPainter`: Esc com o Pincel de Animação armado e nada selecionado desarma (escopo `slides`, como o Cancelar do Pincel de Formatação) | pedido 2 do E10 | interface |
| 2026-10-16 | arquiteto do editor | `editor/package.json` + `package-lock.json` (à mão: o pacote já estava na raiz, nada baixado), `editor/e2e/support.ts` | `fflate` 0.8.3 nas devDependencies do editor (`npm ls --workspaces` sem erro); `launchEdge({ args })` + `FOREGROUND_ARGS` (`--disable-features=UseEcoQoSForBackgroundProcess`), padrão igual | pedidos 6 e 8 do E13 | aditivo |
| 2026-10-16 | arquiteto de plantão | `docs/PLANO_F4.md` (§0 "Fim da ONDA B", §2, §3, E14 com a lista de entrada), `docs/PLANO_F2.md` (§0 "Estado no fim da W6", §4), `docs/ROADMAP.md`, `docs/FORMATO.md` §6/§7.4 (notas da entrada de toque e do conteúdo de grupo no Morph), `docs/DEPENDENCIAS.md` (`fflate` no editor), CHANGELOG, seções gerais dos CONTRACT do editor e dos módulos, CONTRACT do runtime (tabela "API pública"), do player ("Contratos externos") e do importador/CLI (pedidos), `local/F2_STATUS.md` (gerador da G8) | documentação | — | — |

### W7 — aceitação do editor (E14), guia de uso e aceitação final dos jogos (arquiteto de plantão, 16/10/2026)

Fim da W7: o **E14** (dono, na W7, de `packages/editor/**` inteiro + `docs/TESTE_COM_PESSOAS.md`), o **GUIDE** (guia de
uso: `docs/COMO_USAR.md`, seções do README e do README do editor, `local/PUBLICAR_SUBTESTE.md`) e o **integrador dos
jogos** (`packages/player/**`, `runtime/**`, patches privados) encerraram com implementação, verificação independente e
correção final (relatórios em `local/.cache/w7/`). O arquiteto de plantão conferiu os pedidos de todos no código
(decisões em "Pedidos da W7" abaixo), aplicou os pequenos e deixou o portão GLOBAL verde (números no
`docs/PLANO_F4.md` §0, "Fim da ONDA C"; logs em `local/.cache/w7/oncall/`). Nenhum formato de projeto, save ou build
muda; o SUB e o Salve foram REIMPORTADOS pelo integrador (patches novos de conteúdo), o player e os 3 sites foram
reconstruídos por ele; o arquiteto não reimportou nem reconstruiu nada.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-16 | E14 (dono do pacote na W7; registrado pelo arquiteto — pedido 1 do E14) | `editor/src/app/menus/{ContextMenu.tsx,contrib.ts}`, `app/extensions.tsx`, `commands-ui/{shortcuts,regions,thumbnails,canvas,game,text}.commands.ts`/`shortcuts.ts`, `thumbnails/{virtual.ts,ThumbnailPane.tsx,thumbnails.ribbon.tsx}`, `text/{session,format,use-text-format}.ts`, `text/{font,paragraph}.ribbon.tsx`, `text/text.menu.ts`, `canvas/canvas.ribbon.tsx`, `preview/{PhonePanel,PreviewWindow}.tsx`, `preview/legibility.ts`, `actions/{contrast.ts,controls.overlay.tsx,actions.menu.ts}`, `panes/actions/ActionsPane.tsx`, `doc/commands/{actions,text}.ts`, `app/backstage/{actions.ts,Forms.tsx}`, `io/recents.ts`, `{clipboard,insert,speech}/*.menu.ts`, `dev/{project-server,publish-route,preview-route}.ts`, `e2e/{smoke,run-all,E14-*}.ts`, `test/{e14-*,thumbnails-virtual,commands-ui,canvas-tools,publish-route}.test.*` | pendências da onda A (menu de contexto pelo teclado em todas as regiões e foco de volta; `TooltipGuard` — a dica não engole o 1º Esc de janela modal; `slide.selectAll`; Selecionar Tudo do texto em edição; assinantes da faixa medidos e estreitados); F6/Shift+F6 (`view.nextRegion`/`prevRegion`); faixa de miniaturas que perdia o ativo ao redimensionar; Link sem texto selecionado = link da forma; aviso "ainda não foi salvo" + Salvar agora no Jogar no Celular; correção final: Rótulo de Variável nasce preto/branco pelo contraste (`actions/contrast.ts`, WCAG) e a Página Inicial › Fonte grava `control.style`; Ctrl+B com o texto em edição salva (`yieldKeyToApp`/`EDITOR_CAPTURED_KEYS`, `flushPending` antes); menu do botão direito sem itens que não valem (`MenuItemDef.hideWhenDisabled`/`hideWhen`, `visibleMenuGroups`); "Nome do jogo" seleciona tudo no foco e `refreshRecent`; `ProjectServerOptions.cacheDir` → `RouteContext.cacheDir` no Publicar e na prévia; setas ▾ de Fonte/Tamanho com nome pt-BR | lista de entrada do E14 (PLANO_F4) e os 2 majors + 5 minors do verificador (`local/.cache/w7/E14.verify.json`) | contratos compartilhados com campos NOVOS opcionais (`contrib.ts`, `extensions.tsx`, `RouteContext`); comportamento: o roteador passa a receber a tecla que o ProseMirror segurou e não usou (Ctrl+B do pt salva com o texto em edição) |
| 2026-10-16 | integrador dos jogos (W7; registrado pelo arquiteto — pedidos 1 do player e 1 do runtime) | `player/src/{app,controlspot,offline,pausespot,touchcursor,ui,types}.ts`, `player/src/style.css`, `player/test/{controlspot,w7,touchcursor,pausespot,g7,e2e-mobile}.test.ts`; `runtime/src/dom/{audio,game-runtime}.ts`, `runtime/test/dom-{adapters,runtime}.test.ts`; privados: `local/projects/{subteste,salve}/patches/w7-*.json` | player: direcional da cirurgia fora do texto (faixa de baixo, compacto de 44 px); dica de 1ª vez do cursor de toque; aviso de imagens sem internet + nova tentativa no `online`; "Baixar capítulo" pergunta com o tamanho (ações `offline-confirm-<cap>`/`offline-later-<cap>`; `PlayerDeps.estimates`); slots opacos com o jogo pausado; ⚙/⛶ no canto livre do texto; rótulos dos saves com o episódio; pulso dos alvos quando o toque não acerta nada num slide só de botões. Ganchos de teste `touchControls().dpad`, `touchCursor().hint`, `missPulses()`. Runtime: a BGM que deu erro é tentada de novo (`AudioEngineOptions.network`; `BGM_RETRY_DELAYS_MS`/`BGM_RETRY_MAX`/`BGM_RETRY_SLIDE_MS`, pelo `export *` de `dom/audio.ts`); toast `NEXT_SLIDE_OFFLINE_TEXT` sem internet. Patches de conteúdo: tutoriais para os dois aparelhos, aviso da senha errada no PC do ep3, 249 caixas Desc das cartas | 4 majors + 9 minors da aceitação (`local/.cache/w7/GAMES.accept.json`) | aditivo (nada no barril do player; o do runtime não mudou); o 1º toque em `offline-download-<cap>` agora pergunta antes de baixar |
| 2026-10-16 | GUIDE (W7) | `docs/COMO_USAR.md` (novo), `README.md` ("Começar", "Links"), `packages/editor/README.md` ("Usar"), `local/PUBLICAR_SUBTESTE.md` (privado) | guia de uso em pt-BR (terminal, jogar no PC e no celular, editor, publicar — GitHub Pages/Vercel/.zip, público × privado, direitos —, pacote portátil, problemas comuns, PowerPoint → Novelo) com cada comando local rodado e os nomes de tela lidos do editor e do player | pedido do Erick (W7) | documentação |
| 2026-10-16 | arquiteto de plantão (T11 encerrado) | `cli/src/commands/build.ts` (`publishGuide`), `cli/test/commands.test.ts` | `PUBLICAR.md` do kit: `py -m http.server … --bind 127.0.0.1` (com o motivo); 1º push antes de ligar o Pages → Run workflow; repositório privado → Disable workflow | pedidos 4 e 5 do GUIDE: sem o `--bind` o site (músicas de terceiros, fotos de amigos) ficava aberto na rede local | texto do kit (sai no próximo `novelo build`) |
| 2026-10-16 | arquiteto de plantão (T11 encerrado) | `cli/src/site.ts`, `cli/test/site-entry.test.ts` | `@novelo/cli/site` exporta `resolvePlayerDist` e o tipo `PlayerDist` | pedido 2 do GUIDE: o lançador e o pacote portátil escolhem o player EM DIA como o `novelo build` (o grafo da entrada não muda: a função já estava em `commands/build.ts`) | aditivo |
| 2026-10-16 | arquiteto de plantão (E02 encerrado) | `editor/launcher/freshness.ts` (novo), `editor/launcher/novelo.ts`, `editor/launcher/package.ts`, `editor/test/launcher-freshness.test.ts` (novo) | lançador do repositório: monta o editor de novo quando o `dist/index.html` é mais velho que o código (editor + `src/` dos pacotes que ele usa) e passa ao "Jogar no Celular" o player do `resolvePlayerDist`; pacote portátil: o player do `resolvePlayerDist` (nunca um `packages/player/dist` velho) e o guia `COMO_USAR.txt` (CRLF + BOM, para o Bloco de Notas) com o `LEIA-ME.txt` apontando para ele | pedidos 1 e 2 do GUIDE (o major "o guia não chega ao amigo" tinha só o contorno da mensagem) | sim; medido: zip 55,1 MB / 534 arquivos em 14,5 s; lançador sem `dist` monta em 1,5 s e na 2ª vez não monta |
| 2026-10-16 | arquiteto de plantão | `package.json` (raiz) | scripts `npm run editor` (lançador) e `npm run portatil` (pacote portátil) | pedido 5 do GUIDE | aditivo |
| 2026-10-16 | arquiteto de plantão (portão GLOBAL; arquivo do E13/E14) | `editor/test/publish-route.test.ts` | o servidor do teste aceita `serverCacheDir`; o caso do JANTAR REAL (repositório de verdade) usa o cache privado de sempre (`local/.cache`) em vez de `<repo>/editor-cache`. A pasta `editor-cache/` que as rodadas da W7 deixaram na RAIZ do repositório (895 arquivos, inclusive variantes de imagem do JANTAR; fora do `.gitignore`) foi MOVIDA para `local/.cache/w7/oncall/editor-cache-da-raiz/` (nada apagado) | o portão global estava vermelho no `lint` (445 arquivos dessa pasta) e o caso real, depois do `RouteContext.cacheDir` do E14, gravava conteúdo privado do jogo numa pasta que iria para o git (CLAUDE.md, inegociável 2) | testes |
| 2026-10-16 | arquiteto de plantão (G8 encerrada) | `importer/test/logic-real.test.ts` | patches SÓ DE CAIXA DE TEXTO (`/text/autofit`, `/text/lineSpaceReduction`, `/text/fontScale`, `/text/insets…`, com `test /name`) contam como "de layout": o conversor mínimo não reproduz a caixa e o `integration-real` exige todos aplicados (como os de layout da G7, W5) | o portão global estava vermelho: as 249 caixas Desc das cartas (`w7-cartas-desc.json`, integrador dos jogos) davam "não aplicado" no conversor mínimo; o `novelo import` real aplicou 317/317 | testes |
| 2026-10-16 | arquiteto de plantão | `README.md` ("Situação", "Jogar", "Para quem desenvolve", "Estrutura", "Documentação"), `docs/COMO_USAR.md` (§0, §2.1, §4.1, §4.2, §4.4), `packages/editor/README.md`, `local/PUBLICAR_SUBTESTE.md`, `docs/PLANO_F4.md` (§0 "Fim da ONDA C", E14, perguntas), `docs/PLANO_F2.md` (§0 "Estado no fim da W7"), `docs/EDITOR.md` §6, `docs/ROADMAP.md`, `docs/DEPENDENCIAS.md` (pedido do ffmpeg), CHANGELOG, seção geral do CONTRACT do editor, `local/RELATORIO_W7.md` | documentação | — | — |

### W8 — F5: V01 no formato (arquiteto da F5, 16/10/2026)

O Erick mandou seguir para a F5 (DECISOES #20). O arquiteto da F5 (dono, na W8, de `packages/format/**`,
`docs/FORMATO.md`, `docs/PLANO_F5.md`, `docs/EDITOR.md` §12, `docs/ROADMAP.md` (F5), deste arquivo e do CONTRACT do
formato) LIBEROU os campos do slide vinculado com a semântica implementada uma vez no formato e escreveu o plano das
tarefas (`docs/PLANO_F5.md`). Em paralelo, a trilha de áudio (ffmpeg) trabalha em `@novelo/assets`/`@novelo/cli` —
nada daqui toca nesses pacotes. **Nenhum projeto, save ou build gravado muda** (sem `novelo/2`, sem migração,
`SAVE_FORMAT_VERSION` = 1); um slide sem campos da F5 resolve para a MESMA referência. Portão do formato verde (10
arquivos / 327 testes; rodada longa de propriedades `F5_SEEDS=2000`: 6.336 casos verdes) e GLOBAL verde (23 configurações de tipos; 196 arquivos / 3.362 testes + 3 pulados; logs em
`local/.cache/w8/F5ARCH.*.log`). O formato volta a ficar CONGELADO para a onda 1 da F5.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-16 | arquiteto da F5 | `format/src/types/{slide,project,common}.ts`, `validate/schemas.ts` | campos da F5 LIBERADOS (eram recusados desde a F0): `Slide.inherits` (`SlideInheritance`, com `ownBackground`), `line` (`DialogueLine`: `speaker`, `name`, `expression`, `side`, `runs: LineRun[]` — antes `Run[]` —, `clear`, `anchor`), `overrides` (`ObjectOverride` + `fill` e `line`; `text`/`line` aceitam `null`; chave DESCONHECIDA = erro), `removed`, `layout` (`LayoutId \| null`); `Character.side`; `LayoutDef.slots` (`LayoutSlot`: papéis + `box`/`advance`, `tint`, `side`), `typewriter`, `area`, `gap`; tipos `LayoutBehavior`, `LayoutSlotRole`, `LayoutTypewriter`, `LineRun`; regras do próprio slide (herdar de si, fundo gravado e ignorado, sobrescrita/remoção de objeto próprio, sobrescrita sem base nem layout, `\r`/`\v` na fala) | F5, V01 do PLANO_F5 (FORMATO §5.3.1–§5.3.4) | aditivo para todo dado gravado; `DialogueLine.runs` e as vagas mudaram de forma, mas eram RECUSADOS — nenhum projeto os tinha |
| 2026-10-16 | arquiteto da F5 | `format/src/resolve.ts` (novo), `index.ts` | resolvedor puro e determinístico: `resolveSlide(project, id, lookup)`, `createSlideResolver` (cache por versão: referências dos crus da cadeia e do contexto), `ResolvedSlide`/`ResolvedLine`/`InheritedObject`/`ResolveIssue`, `InheritanceError`, `inheritanceChain`, `buildDependentsIndex`, `hasF5Fields`, `isLinkedSlide`, `overrideApplies`, `characterImage`, `lineText`, `chatMessageId`, `stageBounds`; comportamentos `adv`/`nvl`/`chat`/`balloon`/`inline`, vagas com tinta e retrato, máquina de escrever sintetizada; operações puras `unlinkSlide` (Desvincular = congelar o resolvido) e `promoteDependent` (excluir a base sem perder palco) | a semântica UMA vez no formato (FORMATO §5.3) — nenhum consumidor reimplementa | aditivo |
| 2026-10-16 | arquiteto da F5 | `format/src/validate/integrity.ts` | integridade SOBRE O RESOLVIDO: base inexistente (`danglingSeverity`), ciclo, cadeia > 64; referências locais contra objetos herdados + do layout; órfãs, chave que não vale para o tipo, falante/âncora inexistentes, fala sem lugar (avisos); layouts (vaga no topo, tipo, texto modelo, ações, assets) e personagens (únicos, assets de imagem) uma vez cada; identidades dos objetos de layout contam | RT-15 (a integridade contradizia a herança) | aditivo (erros novos só em campos que eram recusados ou em IDs repetidos de personagem/layout, que nenhum projeto tem) |
| 2026-10-16 | arquiteto da F5 | `format/src/rules.ts` | `effectiveIdentity` (`identity ?? id`); `effectiveOverride` consulta também `world.objects[identidade efetiva]` (entre o por-ID e o por-identidade) | Desvincular: a cópia com ID novo e `identity` = o ID original segue o estado do mundo do original | regra de runtime; nos jogos importados nada muda (identidades `<capítulo>:<nome>` nunca têm forma de ObjectId) — portão global verde |
| 2026-10-16 | arquiteto da F5 | `format/src/walk.ts` | `forEachAction` e `collectImageRefs`/`collectAssetIds` veem o que vem por sobrescrita (links do texto, imagens, preenchimentos); `forEachReference`/`remapIds` visitam `line.anchor` e os links do texto sobrescrito (`inherits.from`, chaves de `overrides` e `removed` já eram visitados); `remapIdsWhere`; `forEachLayoutAction`, `collectLayoutAssetIds`, `forEachLayoutReference`, `remapLayoutIds` | copiar uma sequência, Duplicar layout, verificador e build | aditivo |
| 2026-10-16 | arquiteto da F5 | `format/src/constants.ts` | `INHERITANCE_MAX_DEPTH` (64), `OVERRIDABLE_KEYS` (12 chaves — lista ÚNICA; a do `editor/src/doc/slide-view.ts` tem 10 e passa a reexportar esta na V02), `CHAT_GAP_PT`, `BALLOON_GAP_PT`, `TYPEWRITER_FADE_MS`, `LINE_FALLBACK_STYLE` | constantes do formato num lugar só | aditivo |
| 2026-10-16 | arquiteto da F5 | `format/fixtures/vn/` (nova, SINTÉTICA), `format/test/{resolve,f5-validate,f5-properties}.test.ts` (novos), `test/fixture.ts` (`loadVn`), `test/validate-review.test.ts` (o caso "F5 recusado" vira "F5 liberado") | fixture e testes: propriedades com mundos sorteados (resolver = modelo ingênuo; independe da ordem/cache; desvincular = congelar; promover não muda palco; copiar a família preserva; renomear/trocar o ID da base) | V01 | testes |
| 2026-10-16 | arquiteto da F5 | `docs/FORMATO.md` §5.3 (reescrita: §5.3.1–§5.3.7, inclusive "animações da base não herdam" e "quem resolve, e quando"), `docs/PLANO_F5.md` (novo), `docs/EDITOR.md` §12, `docs/ROADMAP.md` (F5 e W8), `packages/format/CONTRACT.md` | documentação | — | — |

### W8 — F5: revisão adversarial da V01 aplicada (arquiteto da F5, 16/10/2026)

Dois revisores adversariais (formato/runtime e editor/UX) acharam 5 majors + 9 minors no formato e 18 majors + 3 minors
no plano. Todos aplicados no mesmo dia; as decisões que não seguem exatamente a sugestão estão em FORMATO §5.3.8 e
PLANO_F5 §6. Continua sem `novelo/2`, sem migração e com `SAVE_FORMAT_VERSION`/`PROFILE_FORMAT_VERSION` iguais; os 3
jogos importados não mudam (nenhum campo novo; `resolve` devolve a mesma referência). Portão do formato verde (11
arquivos / 360 testes) e GLOBAL verde (23 configurações de tipos; 197 arquivos / 3.396 testes + 3 pulados; `lint` verde;
logs em `local/.cache/w8/F5ARCH.rev.*.log`).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-16 | arquiteto da F5 | `format/src/validate/index.ts` | **guarda da F5**: `validateSlide`/`validateSectionFile`/`assertValidSlide`/`assertValidSectionFile` recusam por padrão `inherits`/`line`/`overrides`/`removed`/`layout` (mensagem clara; `f5FieldIssues`, `F5_SLIDE_FIELDS`); `{ f5: 'accept' }` para quem resolve | a V01 tinha tirado a única rede de segurança: player, `novelo build`/preview e editor validam com o mesmo validador e mostrariam só os objetos próprios em silêncio | sim: é o comportamento de antes da W8 para todo consumidor; só quem resolve passa `accept` (pedidos abaixo) |
| 2026-10-16 | arquiteto da F5 | `format/src/types/objects.ts`, `validate/schemas.ts`, `rules.ts`, `resolve.ts`, `validate/integrity.ts` | `ObjectBase.aliases` (linhagem da cópia desvinculada); `unlinkSlide` grava `aliases` em vez de inventar `identity`; `effectiveIdentity` = identity → raiz da linhagem → id; `effectiveOverride(world, id, identity, aliases?)` (por ID > linhagem do mais próximo para a raiz > identidade; o `world.objects[identity]` da V01 saiu); `effectiveOverrideOf`, `answersToId`; integridade aceita ação de mundo pelo ID da linhagem | major 2 e minor 6: com `identity` do importador ou na 2ª desvinculação, o mundo gravado por ID no original não chegava à cópia; apagar a base depois de desvincular tudo virava "objeto inexistente" | aditivo (campo opcional); a regra de mundo sem `aliases` volta a ser exatamente a de antes da F5 (render: tabela congelada verde) |
| 2026-10-16 | arquiteto da F5 | `format/src/resolve.ts` | `unlinkSlide`: `dependents` = TODOS os descendentes (os indiretos só trocam os IDs do palco) ou `slides` = o documento (a função acha o fecho); `collectDescendants`; um dependente direto NVL/chat com `clear` não é mais recusado | major 1 (os netos ficavam órfãos: pose voltava, timeline virava erro) e minor 10 | aditivo (opção nova; o comportamento com só os diretos continua igual para os diretos) |
| 2026-10-16 | arquiteto da F5 | `format/src/resolve.ts` | `promoteDependent` devolve `revived` (removidos do herdeiro que voltam ocultos); `pickHeir`; o grupo com filho assado fica com `raster.stale` | major 3 (oculto ≠ ausente: o mundo podia mostrar) | aditivo |
| 2026-10-16 | arquiteto da F5 | `format/src/resolve.ts` | resolvedor: limite de saltos e ciclos conferidos também no acerto de cache; slide sem F5 pedido direto fora do `Map` (resultado preso ao cru por `WeakMap`); `SlideResolver.forget(ids)`; `raster.stale` em toda mudança de aparência (texto, preenchimento, contorno, imagem; tamanho de raster com caixa; filho de grupo; tinta/retrato/texto do layout); âncora do balão conferida contra o PALCO na moldura (`anchor.missing` em qualquer comportamento); `slot.textRemoved` (sobrescrita que tira o texto modelo) separado de `slot.noText` (o do layout) | minors 7, 8, 9 e 11 | aditivo (`ResolveIssueCode` ganha um código; `SlideResolver` ganha `forget`) |
| 2026-10-16 | arquiteto da F5 | `format/src/types/{slide,project,save}.ts`, `validate/schemas.ts`, `resolve.ts` | emendas da revisão do plano: `DialogueLine.fit` (`LineFit`: ajuste por fala aplicado ao corpo da vaga); `LayoutTypewriter.custom` e `LayoutDef.entrances` (`LayoutEffect` = `Effect` sem alvo/tempo; `LayoutEntrance` com `after: start/text`), sintetizados pelo resolvedor (entradas → máquina de escrever → ▶ → entradas depois do texto); `PlayerPrefs.autoDelayMs`/`autoPerLetterMs`/`skipUnread`; integridade das entradas | majors do editor/UX: a fala longa transbordava sem saída; o layout não carregava as animações dos estilos (Expandir, Zoom, Wipe, cascata, Z); as preferências do Auto/pular não existiam e o formato fica congelado na onda 1 | aditivo (campos opcionais; perfil na mesma versão) |
| 2026-10-16 | arquiteto da F5 | `format/src/walk.ts` | `collectWorldTargets`/`collectLayoutWorldTargets`: o que o mundo alcança (ações por ID/identidade, `visible`/`textOf` literais em qualquer expressão e modelo de texto) | promover (`revived`), compactar (V07: nunca fundir objeto alvo do mundo), verificador (`vn.worldOnLayoutSlot`) | aditivo |
| 2026-10-16 | arquiteto da F5 | `format/test/f5-properties.test.ts` (reescrito), `format/test/f5-review.test.ts` (novo), `f5-validate`/`resolve`/`validate-review` (guarda e linhagem) | propriedades com 3 famílias de mundo (`plain`, `deco`, `vn` com vagas, falas, NVL/chat, máquina de escrever, entradas, `raster`, `identity` e MUNDO sorteado); a 3 confere o mundo INTEIRO + integridade + mundo/identidade efetiva da cópia, também na 2ª desvinculação; a 4 compara COM os ocultos (só os `revived` podem aparecer); limite de 64 com cache; desempenho com layout+fala; um teste por achado da revisão | minor 14 (as propriedades não cobriam o caso real da VN) | testes |
| 2026-10-16 | arquiteto da F5 | `docs/FORMATO.md` (§5.3 revisto, §5.3.8 novo, §6 `aliases`, §7.4 Morph regra 1 pela identidade efetiva, §10.3), `docs/PLANO_F5.md` (revisão: regras 3/7/8, I01 e V09 novas, P01 com ganchos e lista dos pontos do mundo, P02/P03/P04/V02–V08 com os critérios novos, matriz corrigida, §6 decisões e trade-offs), `docs/EDITOR.md` §12, `docs/ROADMAP.md` (F5), `packages/format/CONTRACT.md` | documentação | — | — |

### W8 — trilha de ÁUDIO e fechamento da W8 (arquiteto de plantão, 16/10/2026)

Fim da W8: a **trilha de ÁUDIO** (dona, na W8, de `packages/assets/**`, da correção mínima em
`cli/src/commands/build.ts` e dos trechos de `docs/COMO_USAR.md`/`docs/DEPENDENCIAS.md`) entregou a música em AAC com o
ffmpeg do `ffmpeg-static` (DECISOES #20) com verificação independente `pass` (2 minors, corrigidos aqui), e o **arquiteto
da F5** entregou e revisou a V01 (tabelas acima). O arquiteto de plantão conferiu os pedidos de todos no código
(decisões em "Pedidos da W8 — decisões do arquiteto de plantão", abaixo), aplicou os pequenos e deixou o portão GLOBAL
verde (16/10, 14h17–14h27: 23 configurações de tipos; 198 arquivos / 3.401 testes + 3 pulados em 555 s; Prettier; logs em `local/.cache/w8/CLOSE.*.log`). **O formato não mudou no fechamento** (continua CONGELADO para a
onda 1 da F5; nenhum código de aviso novo); nenhum save/perfil muda; os 3 sites foram reconstruídos pela trilha de áudio
(o arquiteto não reimportou nem reconstruiu nada). A trilha de áudio LIBEROU `@novelo/assets` e `@novelo/cli`: a P04 da
F5 pode começar.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-16 | trilha ÁUDIO (registrado pelo arquiteto) | `assets/src/audio.ts` (novo), `assets/src/build.ts` (`buildMedia`, `AssetBuildOptions.ffmpeg`, `AssetBuildReport.audio` = `AudioBuildStats`), `assets/src/config.ts` (`audioBitrateKbps` 96, `audioMaxSampleRate` 48 kHz, `audioMinSavings` 0,1, `audioDurationGuardMs` 250, `audioConcurrency`, `audioTimeoutMs`), `assets/src/cache.ts` (`CacheMeta.durationMs/channels/sampleRate`), `assets/test/{audio,build}.test.ts`, `assets/package.json` (devDependency `ffmpeg-static` 5.3.0), `package.json` da raiz (`allowScripts`), `package-lock.json` | música e efeitos → **AAC-LC 96 kbps `.m4a`** (edit list que tira o atraso do codificador, `faststart`, `bitexact`, sem metadados, mono → mono), escolhido por medição nas 65 faixas (AAC 112/128, MP3 V6/V7 e Opus recusados — `assets/CONTRACT.md` "W8"); o original fica quando o AAC não economiza 10 %; ffmpeg preguiçoso (opção → `NOVELO_FFMPEG` → `ffmpeg-static`), sem ele copia como está com nota; cache por SHA-256 + parâmetros + versão do ffmpeg | DECISOES #20; pedido GAMES (3) da W7 (o "Baixar capítulo" do ep2 pedia 90,9 MB) | aditivo: o manifesto passa a citar `media/<id>.<8hex>.m4a` (`audio/mp4`) — o runtime só recebe outro arquivo, nada no formato; SUB 174,33 → 140,14 MB, Salve 12,57 → 12,02, JANTAR 30,60 → 27,00; sem ffmpeg = o comportamento de antes |
| 2026-10-16 | trilha ÁUDIO (correção mínima fora do pacote; registrada pelo arquiteto) | `cli/src/commands/build.ts` | `notes.push(...(assets.report.audio?.notices ?? []))` logo depois do `buildAssets`; o terminal imprime as notas do assets e do build sem repetir (`new Set`) | o Publicar do editor mostra só as notas do BUILD e precisa dizer quando a música foi sem conversão (pacote portátil) | aditivo (uma nota a mais quando há áudio sem conversão) |
| 2026-10-16 | arquiteto de plantão (Pedido 11 do áudio) | `assets/src/index.ts` (barril) | reexporta `AUDIO_PIPELINE_VERSION`, `ffmpegStaticPath`, `findFfmpeg`, `FfmpegOption` (de `audio.ts`) e `AudioBuildStats` (de `build.ts`); o comentário do topo diz "áudio → AAC-LC `.m4a` com o ffmpeg do `ffmpeg-static` quando houver (W8)" | a CLI lia `report.audio` só pelo tipo estrutural; o comentário ainda dizia "WAV pendente, sem ffmpeg" | aditivo (o grafo do barril não muda: `build.ts` já importava `audio.ts`) |
| 2026-10-16 | arquiteto de plantão (verificação independente do áudio, minor 1) | `assets/src/audio.ts` (`locate`, `statOrNull`), `assets/test/audio.test.ts` | `findFfmpeg` recusa um caminho que é PASTA antes do `spawn` ("o caminho do ffmpeg (option) é uma pasta, não o programa") e tira o caminho da mensagem de erro do `spawn`; `stat` que nunca lança (a função continua sem lançar); teste novo com a opção e com `NOVELO_FFMPEG` | com a opção/`NOVELO_FFMPEG` apontando para uma pasta, o motivo levava o caminho absoluto local (`spawn C:/… ENOENT`) para as notas do terminal e do Publicar | sim (só o texto do motivo) |
| 2026-10-16 | arquiteto de plantão (Pedido 12 do áudio; arquivo do E13) | `editor/dev/publish-route.ts` (`userNotes`, `audioNote`), `editor/test/w8-publish-notes.test.ts` (novo) | as notas do áudio no Publicar em pt-BR sem jargão: "A música foi publicada sem compressão (N arquivo(s), X MB): este computador não tem o conversor de áudio — normal no pacote portátil. O jogo funciona igual…" (ou "a compressão de música está desligada"/"o conversor de áudio não funcionou", conforme o motivo do `findFfmpeg`) e "N música(s) não puderam ser comprimidas…" | o amigo do JANTAR (pacote portátil) via "áudio sem conversão — sem o conversor de áudio (pacote ffmpeg-static)…" | interface (texto); as outras notas como antes |
| 2026-10-16 | arquiteto de plantão | `docs/COMO_USAR.md` (§2.10: tempo do 1º Publicar "de 1 a 2 minutos conforme o PC" — minor 2 da verificação — e a frase nova da nota; §4.1/§4.2: zip de 58 MB), `docs/TESTE_COM_PESSOAS.md` (§5.6 nova: ouvir a 96 kbps no Android, iPhone/Safari com recorte e laço), `docs/PLANO_F5.md` (P04 pronta e a linha de base do "byte a byte" = sites da W8; esqueleto do arquiteto do editor antes da onda 1), `docs/ROADMAP.md`, CHANGELOG, `packages/assets/CONTRACT.md` (decisões, tempos conforme a máquina, sem nome de faixa real), `packages/cli/CONTRACT.md` (pendência do WAV resolvida), `packages/editor/CONTRACT.md` (estado W8), `local/RELATORIO_W8.md` | documentação | — | — |

### W9 — F5: fim da onda 1 (arquiteto da F5 de plantão, 17/10/2026)

A onda 1 da F5 (`docs/PLANO_F5.md` §2) terminou: **P01, P03, P04, I01, V02, V04, V05, V06 e V07a FEITAS**, cada uma
com verificação independente e correção final (resultados em `local/.cache/w9/<tarefa>.{impl,verify,finalfix}.json`).
Antes dela, o **esqueleto do arquiteto do editor** (W9, 16/10: pontos de extensão `ext.ts` de Animação/Formatar/Seleção/
faixa de miniaturas/barra de status, recolhidos por `import.meta.glob`; `packages/editor/CONTRACT.md` "Estado W9").
O arquiteto da F5 de plantão conferiu os pedidos de todos no código (decisões em "Pedidos da W9 onda 1", abaixo),
aplicou os do formato, dos barris/configs e os gerais do editor, e deixou o portão GLOBAL verde (números no fim desta
seção). **Nenhum save, perfil ou versão muda** (continua `novelo/1`, `SAVE_FORMAT_VERSION` 1,
`PROFILE_FORMAT_VERSION` igual); os 3 jogos REIMPORTADOS pela I01 só ganharam `text.role` nas caixas de fala; nenhum
slide dos 3 tem campo da F5 (o resolvedor devolve o próprio slide). **Os 4 consumidores aceitam a F5** (P01, P03, P04,
V02): a guarda continua `refuse` por padrão até o fechamento da F5 (V08 — FORMATO §5.3.7).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-16 | P01 (registrado pelo arquiteto; Pedido 1 do runtime) | `runtime/src/dom/source.ts` (novo; `dom/game.ts` reexporta), `dom/game.ts`, `dom/game-runtime.ts`, `dom/browser.ts`, `core/{actions,state,morph,config}.ts` | fonte que RESOLVE: `createFetchSlideSource` (mudou de arquivo; pedaços crus + UM `createSlideResolver`, cadeia em laço, pinos no LRU, `forget` ao despejar) devolve `ResolvingSlideSource`; `resolvingSlideSource(inner, project)` (fonte em memória); `SlideSource.resolved?`/`stats?`, `SlideSourceStats` (+ `recentResolves`/`ResolveSample`), `FetchSlideSourceOptions`; `GameEvent` `slide.line`/`slide.lines`, `lineComplete`, `swipe`; `GameOptions.canSkip`/`textScale`, `SkipInfo`, `AdvanceResult`; `Game.resolved`/`advance`/`snapshot`/`rollback`/`setTextScale`; `GameStats.source`; `AttachInputOptions.onSwipe`, `hasDragHover`, `RUNTIME_CONFIG.swipeMinPx`/`swipeAxisRatio`; linhagem (`effectiveOverrideOf`/`answersToId`/`effectiveIdentity`) nos pontos que leem o mundo e no Morph; guarda `{ f5: 'accept' }` na fonte (era `game.ts:411`) | P01 do PLANO_F5 (marco 1: fonte resolvida + ganchos do player de VN) | aditivo (o barril não mudou: `export *`); slide sem F5 = o MESMO objeto (`size` 0 nos 3 jogos) |
| 2026-10-16 | P01 (RATIFICADO pelo arquiteto; Pedido 1 do render) | `render/src/index.ts` (barril), `render/src/{node,slide}.ts` | `RenderContext.textScale?` e `SlideView.setTextScale?` (opcionais) nas interfaces do barril; escala do texto de FALA (`role` `dialogue`/`speaker`) com REAJUSTE medido no DOM; montagem com `effectiveOverrideOf` | tamanho do texto da P02; cópia desvinculada vê o mundo do original | aditivo (campos opcionais em interfaces que já moram no barril; mover os tipos para fora espalharia o contrato do render) |
| 2026-10-16 | P03 (registrado; Pedido 3 do verify) | `verify/src/**` (`collapse.ts`, `same.ts`, `vn.ts` novos; `model.ts`, `verify.ts`, `types.ts`, `config.ts`, `assets.ts`, `expr.ts`), `editor/src/verify/findings.ts` (fora do pacote, autorizado) | `buildModel` com UM resolvedor (`raw`, `resolutions`, `unresolved`…), tudo sobre o RESOLVIDO; achados AGRUPADOS POR CAUSA no slide que define o objeto, com `VerifyIssue.alsoIn?`; 8 códigos `vn.*` (`chainNearLimit`, `layoutUnused`, `characterUnused`, `portraitMissing`, `balloonNoAnchor`, `overrideNoop`, `worldOnLayoutSlot`, `worldPoseVsOverride`) no `VERIFY_CODES` e no `FINDING_TEXT`; `VERIFY_CONFIG.chainNearLimitHops`; carga com `{ f5: 'accept' }` | P03 do PLANO_F5 | aditivo; os 3 jogos dão o MESMO relatório (byte a byte) |
| 2026-10-16 | P04 (registrado; Pedido 1 da CLI) | `assets/src/plan.ts`, `cli/src/{config,server-preview,cover}.ts`, `cli/src/commands/{build,report}.ts`, `tools/fidelity/src/run.ts` | plano de imagens sobre o resolvido (+ imagens dos personagens, `ImagePlan.unresolved`); `loadProjectDir(dir, { f5? })` com `accept` (era `config.ts:416`), `resolveProject`, `VnStats`/`vnStatsLine`/`hasVnLayer`; build resolve depois da integridade, publica os pedaços CRUS (`BuildResult.vn`, `timings.resolve`); prévia da CLI com `accept` (era `server-preview.ts:189`); capa, `novelo report` (contagens da camada de VN, `alsoIn`) e fidelidade (`resolveSections`) sobre o resolvido | P04 do PLANO_F5 (tabela em `packages/cli/CONTRACT.md` "P04") | aditivo; os 3 jogos com manifesto e pedaços byte a byte iguais (fora `builtAt`) |
| 2026-10-16 | I01 (registrado; Pedido 5 do importador) | `importer/src/roles/{roles,role-patches}.ts` (novos), `src/import.ts` (passo 5b), `src/profiles/{generic,salve,subteste}.json`; projetos em `local/projects` (reimportados) | o importador marca `text.role` `dialogue`/`speaker` pelos perfis (`params.textRoles`, regras com filtro `projects`) e pela reserva do "semelhante"; guarda dos patches do editor antes do `applyPatches` (`guardRolePatches`: hash "com papel"; "Desmarcar fala" respeitado); reimportação dos 3 jogos (só `role` muda: SUB 1.657 + 1.494, Salve 825 + 624, JANTAR 799 + 733) | I01 do PLANO_F5 (pergunta 7, padrão novo) | dados de perfil e projeto; nenhum campo novo no formato |
| 2026-10-16/17 | V02 (registrado; arquivos fora da matriz RATIFICADOS) | `editor/src/{doc,link,preview,io}/**`, `src/publish/version.ts`, `dev/project-write.ts`, `src/canvas/layers/link-ghost.tsx`, `test/{doc-contract,app-window,f5-extension-points}.test.ts(x)` | slide visto resolvido (`viewSlide`/`resolvedOf`/`rawSlide`/`timelineSlide`), escrita com alcance, Nova Fala vinculada, Desvincular/Duplicar fala/excluir base, seletor de alcance; `rebaseOutsideHistory` no store (pedidos E13 (9)/E02 (8)); guarda `accept` em `io/open.ts`, `io/save.ts`, `preview/doc-source.ts`, `dev/project-write.ts` | V02 do PLANO_F5 (marco 1 + resto) | `LINKED_BY_DEFAULT = false`: nenhum produtor grava F5 fora de projeto que já usa a F5 |
| 2026-10-17 | V04, V05, V06 (RATIFICADOS) | `editor/src/commands-ui/{characters,layouts,music-zones}.commands.ts` (novos, dono pelo nome), `test/e14-integration.test.tsx` (3 linhas: planejados entregues) | o registro só recolhe `commands-ui/*.commands.ts`: os comandos reais com os IDs planejados precisam deles | entregas da V04/V05/V06 | aditivo |
| 2026-10-17 | arquiteto da F5 (Pedido 4 da P01) | `format/src/rules.ts` | `graphemes`: UM `Intl.Segmenter` por processo/página (preguiçoso) em vez de um por parágrafo | 41 % do tempo de resolver um slide de fala no Edge; mediana 0,3 → 0,2 ms e p95 0,5 → 0,3–0,4 ms com CPU 1× (medida da P01) — também a compilação de toda timeline com máquina de escrever | sim (mesmo resultado; teste) |
| 2026-10-17 | arquiteto da F5 (Pedido 1 da I01) | `format/src/types/import.ts` | `WARNING_CODES['text.roleAmbiguous']` (`info`) | a caixa ambígua saía como `action.badParameter` (`warn`); o contorno da I01 (`Object.hasOwn`) troca sozinho | aditivo (0 casos nos 3 jogos: reimportação igual) |
| 2026-10-17 | arquiteto da F5 (Pedido 1 da V05) | `format/src/walk.ts` | `visitLayoutIds` visita `entrances[].object` (`remapLayoutIds`, `forEachLayoutReference`) | Duplicar layout deixava a entrada da cópia no objeto do original (integridade: "entrada de objeto fora do topo"); o contorno do `layout.duplicate` saiu | sim (só layouts, que nenhum projeto gravado tem) |
| 2026-10-17 | arquiteto da F5 (Pedidos 1 e 2 da V07a) | `format/src/resolve.ts` | vaga `portrait` troca SÓ a imagem (o quadro do modelo fica: `mode`/`stretchInsets`/`tile`/`rotateWithShape`; `alpha`/`colorOps`; `crop`/`svg` do modelo saem) e ganha `alt` = o nome MOSTRADO quando o modelo não tem | os 555 retratos do Salve não podiam ser vaga; os ícones ficavam sem texto alternativo ("???" continua "???") | regra do resolvedor (nenhum projeto gravado tem layout); FORMATO §5.3.3 e §5.3.8 |
| 2026-10-17 | arquiteto da F5 | `format/test/f5-w9.test.ts` (novo), `format/test/f5-properties.test.ts` (invariante do retrato numa forma + `alt`) | um caso sintético por pedido da onda 1 | — | testes |
| 2026-10-17 | arquiteto (configs; Pedido 2 do runtime) | `vitest.config.ts` (raiz), `runtime/vitest.config.ts`, `runtime/vitest.e2e.config.ts` (novo), `runtime/tsconfig.json`, `runtime/test/e2e-f5.test.ts` (cabeçalho) | projeto `runtime-e2e` (`test/e2e-*`, grupo 1, um arquivo por vez, como o `player-e2e`); o `runtime` deixa de recolher os `e2e-*` | os testes do runtime no Edge ganham o grupo próprio; o `e2e-f5` CONTINUA opt-in (decisão abaixo) | testes |
| 2026-10-17 | arquiteto (Pedido 3 da P04) | `assets/src/build.ts` | `planFingerprint` inclui `project.characters` | trocar o sprite de um personagem sem mexer nas seções deixava o plano velho na prévia (`variantOnDemand`) | sim |
| 2026-10-17 | arquiteto (Pedido 7 da P04) | `assets/test/build.test.ts`, `cli/test/commands-server.test.ts` | `30_000` ms nos dois testes com sharp/servidor (2,2–3,0 s sozinhos) | estouravam os 5 s com a máquina carregada | testes |
| 2026-10-17 | arquiteto (Pedido 2 da P03) | `cli/src/commands/report.ts`, `cli/test/build-f5.test.ts` | `alsoInText` NEUTRO: "(também em N slide(s): …)" | "que herdam" estava errado para objeto do layout (os slides USAM o layout) e para `vn.portraitMissing` (falas do mesmo personagem) | texto do relatório |
| 2026-10-17 | arquiteto (Pedido 4 da V07a) | `tools/fidelity/src/run.ts` (`linkedSlideIds`), `tools/fidelity/test/f5.test.ts` | a camada ESTRUTURAL (casar por `origin.shapeId` com o XML) pula os slides com campos da F5 | um projeto compactado (V07) herda objetos com o `shapeId` da base/modelo: `objectMissing`/`objectExtra` falsos (SUB 7.402, JANTAR 2.856, Salve 2.166) | sim (os 3 jogos não têm F5: nada muda) |
| 2026-10-17 | arquiteto do editor (Pedido 2 da I01 = 12 da V02 = 7 da V05) | `editor/test/{similar,anim-commands,speech-commands}.test.ts` | o remendo v2 da I01: `jantarDoc(withRoles = false)` (o caso de antes, sem papel: 798 pela geometria) + 2 casos COM os papéis do disco (799) | os 4 casos do JANTAR real deixavam o portão global vermelho desde a reimportação | testes |
| 2026-10-17 | arquiteto do editor (Pedido 6 da I01) | `editor/src/doc/similar.ts`, `test/similar.test.ts` | regra 1 do "semelhante" = mesmo papel no MESMO KIT: mesmo tipo e geometria e a mesma LARGURA (caixa de fala) ou a mesma ALTURA (etiqueta: a largura segue o nome), ±1 pt | com os papéis da importação, só o papel juntava todos os kits (SUB: balão + caixas A e B = 1.657; Salve: as 4 caixas = 825). Medido: SUB A 1.291, balão 73; Salve caixa padrão 543; JANTAR 799 caixas e 733 etiquetas (pela largura só, a proposta da I01, seriam 640: as etiquetas do JANTAR têm 7 larguras e uma altura) | comportamento do editor; projeto do editor (um kit) igual |
| 2026-10-17 | arquiteto do editor (Pedido 3 da P01 = nota da verificação da V02) | `editor/src/preview/doc-source.ts`, `test/doc-link.test.ts` | a fonte da prévia entrega os slides CRUS e o invólucro do runtime (`resolvingSlideSource`) resolve: `resolved` (a fala no evento de slide e `Game.resolved` na prévia) e, numa cadeia que não fecha, o `InheritanceError` chega ao jogo (o aviso), em vez de "só os objetos próprios" | o MESMO código do player (P01 marco 1 "prévia do editor"); o histórico/Auto da P02 na prévia | sim (mesmo palco; slide sem F5 = a mesma referência) |
| 2026-10-17 | arquiteto do editor (Pedido 5 da V02) | `editor/dev/preview-route.ts` | "Jogar no Celular" valida as seções enviadas com `{ f5: 'accept' }` | o celular roda o player que resolve (os pedaços vão crus, como no build) | sim |
| 2026-10-17 | arquiteto do editor (Pedidos 6 da V02 e 5/8 da V05) | `editor/src/doc/store.ts` (`noteEntry`), `src/link/reach-watch.ts`, `test/{doc-store,doc-link-chains}.test.ts` | ação `noteEntry(historyId, nível, texto, botão?)`: junta à mensagem DAQUELA entrada da história, dentro ou depois do gesto (sai com o Ctrl+Z dela); o aviso de alcance passa por ela e a frase de uma edição do LAYOUT é calculada DEPOIS do quadro (`setTimeout`) | a frase do layout custava 77–96 ms no gesto (810 falas, Edge); uma janela que fecha no mesmo clique encerrava o gesto e a frase virava outra mensagem, escondendo o resultado | aditivo |
| 2026-10-17 | arquiteto do editor (Pedido 1 da P03) | `editor/src/verify/findings.ts` (`Finding.alsoIn`, `alsoInNote`), `src/panes/verify/VerifyPane.tsx`, `test/verify-engine.test.ts` | o painel Verificar mostra "Aparece também em mais N slides: corrigir aqui corrige todos." | o verificador agrupa por causa e cita uma vez; o painel descartava os outros slides | interface |
| 2026-10-17 | arquiteto do editor (Pedidos 7 da V02, 1 da V04, 4 da V05) | `editor/src/ribbon/tabs.ts` | Jogo › Fala ganha Novo passo de movimento; grupos novos **Vínculo** (Desvincular, Restaurar herança, Excluir base de falas…), **Personagens** (Personagens, Falante…, Expressão da fala…, Criar personagem a partir desta fala) e **Layouts de Jogo** (Slide Mestre, Criar layout a partir da seleção…) | os comandos existiam só nos menus de contexto e na pesquisa | interface (faixa adaptativa: os grupos encolhem) |
| 2026-10-17 | arquiteto do editor (Pedido 1 da V02) | `editor/src/thumbnails/delete.ts` (`deleteSlidesOrAsk`), `src/commands-ui/thumbnails.commands.ts`, `test/link-ui.test.tsx` | Excluir Slide (Delete) numa base cuja herdeira traria de volta, oculto, um objeto que o mundo alcança abre "Excluir base de falas…" | antes promovia a herdeira padrão e só avisava depois | interface |
| 2026-10-17 | arquiteto do editor (Pedido 4 da V02) | `editor/src/doc/refs.ts` (`refsOf`), `test/doc-link.test.ts` | a herança (`inherits.from`) não conta como referência de navegação | Morph ("quem leva a este slide"), links relativos e excluir contavam as falas que herdam | sim (projetos sem F5 iguais) |
| 2026-10-17 | arquiteto do editor (Pedido 1 da V06) | `editor/src/thumbnails/{ext,strip-layers}.ts(x)` (`StripLayerDef.useGutter?`, `useStripGutterOff`, `stripGeometry(…, off)`), `ThumbnailPane.tsx`, `src/music/zones/zones.strip.tsx`, `test/{f5-extension-points,music-zones-app}.test.tsx` | calha CONDICIONAL: a das zonas de música só existe com faixa no projeto | o Salve e o JANTAR (0 faixas) perdiam 12 px de miniatura | aditivo |
| 2026-10-17 | arquiteto do editor | `editor/src/doc/commands/layouts.ts` | o contorno das entradas no `layout.duplicate` saiu (o formato remapeia) | pedido 1 da V05 atendido | sim |
| 2026-10-17 | arquiteto do editor | `editor/test/characters-ui.test.tsx` | o 2º "Usar imagem do projeto…" espera a 1ª janela de escolha SAIR e acha o "Cancelar" pelo texto | com a máquina carregada o 2º `findByTestId` achava a janela velha (saindo) e a consulta por papel levava 15 s: vermelho intermitente no portão global (agora 0,4 s) | testes |
| 2026-10-17 | arquiteto da F5 | `docs/FORMATO.md` (§5.3.3 retrato, §5.3.5 layouts, §5.3.7 guarda no fim da onda 1, §5.3.8 linhas da W9), `docs/PLANO_F5.md` (§0 estado, §2 marcos, P01 (d) relido, §6 decisões da onda 1), `docs/ROADMAP.md`, CHANGELOG, `packages/format/CONTRACT.md`, `docs/CONTRATO_MUDANCAS.md`; arquiteto de plantão: `docs/EDITOR.md` §3 (aba Jogo), `docs/VERIFICACAO.md` §1 (`runtime-e2e` e as medidas opt-in), o topo do `packages/importer/CONTRACT.md` (módulos `roles/`, passo dos papéis, `params.textRoles`), o "Estado W9 fim da onda 1" do `packages/editor/CONTRACT.md` e as respostas nos CONTRACT de runtime, render, verify, cli, assets, fidelity e importer | documentação | — | — |

**Portão GLOBAL (fim da onda 1): VERDE** (17/10, 06h56–07h04: 23 configurações de tipos; 233 arquivos — 232 verdes + 1 pulado (o `e2e-f5`, opt-in) — / 3.874 testes + 6 pulados em 309 s; Prettier verde; logs em `local/.cache/w9/ONCALL/gate-{typecheck,test,lint}.log`). Antes das correções da W9 o mesmo portão tinha 6 vermelhos: os 4 do JANTAR
real (remendo da I01), o `characters-ui` intermitente e a fidelidade da fixture sob carga (verde sozinha e no portão final).
**Medido também:** formato 12 arquivos / 368 testes; `e2e-f5` no Edge (build de produção, Android 800×360, com o
`Segmenter` reaproveitado): CPU 4× troca p95 0,2 ms e a frio p95 1,9 ms (registrada; controle 0,9), CPU 1× a frio p95
0,3 ms (era 0,4) — o critério (d) relido está cumprido; `e2e/V05-master.ts` (Edge, 815 slides): 35 ok, 0 falha —
reestilizar a caixa das 800 falas no Slide Mestre **8 ms** no gesto (era 77–96 ms: a frase do alcance sai depois do quadro,
e continua à vista DENTRO do Slide Mestre), Shift+F5 com a caixa nova (a prévia agora pelo `resolvingSlideSource`); os 3
sites refeitos (abaixo, P04); 0 Edge deixado aberto.

### W9 — F5: fim da onda 2 (arquiteto da F5 de plantão, 17/10/2026)

A onda 2 da F5 (`docs/PLANO_F5.md` §2) terminou: **V03, P02, V09 e V07 FEITAS**, cada uma com verificação independente e
correção final (`local/.cache/w9/<tarefa>.{impl,verify,finalfix}.json`). O arquiteto da F5 de plantão conferiu os pedidos no
código (decisões em "Pedidos da W9 onda 2", abaixo), aplicou os do render, dos barris/configs, do verificador e os gerais
do editor, e consertou o portão (números no fim desta seção). **O formato NÃO mudou** (continua CONGELADO; nenhum save,
perfil ou versão muda — `novelo/1`, `SAVE_FORMAT_VERSION` 1). **A camada de VN está LIGADA nos projetos novos** (V03):
`LINKED_BY_DEFAULT = true` e o "Novela visual" do Novo projeto com layout; a guarda continua `refuse` por padrão (muda na
V08). Os 3 jogos importados continuam sem campo da F5 e com os MESMOS achados do verificador (a regra nova do alvo oculto
tem a exceção dos módulos — abaixo).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-17 | V03 (registrado; arquivos fora da matriz RATIFICADOS — desvio 1) | `editor/src/speech/{LinePane,LineEditor,fit,refit,runs,migrate.overlay,test-hooks}.ts(x)`, `src/script/**`, `src/doc/commands/speech.ts`, `src/commands-ui/speech.commands.ts`; fora da matriz: `src/doc/commands/link.ts` (só `LINKED_BY_DEFAULT = true`), `templates/novela-visual/**` (gerado: `novelaVisualVn`), `src/text/{session,active}.ts` + `src/canvas/layers/text.tsx` (`TextSessionOptions.appKey`: o Ctrl+Enter da sessão de texto pelo registro — E15 (3)), `src/actions/link.overlay.tsx` (`applyRunChange(…, before?)`: o Link de trecho = 1 entrada — E11 (2)), `src/commands-ui/layouts.commands.ts` (Criar layout a partir da seleção só com objeto do PALCO), `e2e/{E14-lib,E14-novice,E15-speech}.ts` e os testes de consequência; `src/speech/stage-keys.overlay.tsx` SAIU | Painel de Fala gravando `line` (falante, ênfases, "???", expressão, lado, página nova, âncora padrão = o sprite do falante) com o `line.fit` MEDIDO ao gravar e REFEITO na mesma entrada quando o texto mostrado muda sem digitar (`dispatchRefitting`/`refitAfter`); Modo Roteiro (`speech.script`, sobreposição sobre o palco); colar roteiro (`script/parse.ts` puro com a tabela de formatos, `plan.ts`, `paste.ts` = Nova Fala + preencher num LOTE, páginas NVL novas pelo `paginateLines`); "Concluir migração" antes da Nova Fala num importado em migração; Ctrl+1..9 numa fala com layout (`speech.lineSpeaker`); `speech.narration`, `speech.pasteScript` | V03 do PLANO_F5 + o passo "ligar a camada de VN" encaminhado no fim da onda 1 | o Novo projeto "Novela visual" passa a gravar campos da F5 (os 4 consumidores resolvem desde a onda 1); projetos sem layout = Fala v0 vinculada (regra 8) |
| 2026-10-17 | P02 (registrado; Pedido 4) | `player/src/{backlog,quickmenu,reading,screens,vn,vnreader,zoom}.ts` (novos), `app.ts`, `offline.ts` (`slideChunkFiles`, plano sobre a FAMÍLIA resolvida), `style.css`, `types.ts` (`PlayerTestHooks.vn()`/`vnMemory()`; `VnState` com `backTo`/`trailPassing`); `runtime/src/core/reader.ts` (novo, dono P02: `Backlog`, `slideLines`, `speechBlocks`, `roleBoxes`, `readerCanSkip`, `autoWaitMs`/`letterCount`, `RollbackTrail`, `trailKind`/`TrailKind`, `TrailEntry.passing`, `READER_CONFIG`); ações `data-nv-action` `quick-menu`/`quick-skip`/`quick-auto`/`quick-backlog`/`quick-back`/`backlog-close`/`zoom-close`/`text-size`/`auto-speed`/`skip-unread` | histórico, pular só o lido, Auto, voltar fala (paradas × passagens), tamanho do texto, modo leitura em retrato, lupa por toque longo, menu rápido recolhível fora das vagas, offline pela família, telas reaproveitáveis sem o boot | P02 do PLANO_F5 | aditivo; `SaveData` igual; slide sem F5 = o MESMO plano offline |
| 2026-10-17 | V09 (registrado; desvio 4 RATIFICADO) | `editor/src/thumbnails/blocks/{model,state,blocks.strip,blocks.menu}.ts(x)` (novos), `src/commands-ui/blocks.commands.ts` (novo, dono pelo nome), `test/thumbnail-blocks-support.ts` | selos "vinculada a N"/"base de N", realce da família, blocos recolhíveis (linha `custom`; estado de VISÃO por slide em `view.ext.blocks`, lembrado em `localStorage` `novelo.editor.blocks:<projeto>`), → / ← e ↓ / ↑ com `keyWhen` antes do `nav.down`/`nav.up` | V09 do PLANO_F5 | nada gravado (visão da herança) |
| 2026-10-17 | V07 (registrado) | `editor/src/compact/{apply,run,compact.overlay,state,compact.menu,test-hooks}.ts(x)` (novos), `src/compact/detect.ts` (compactar de novo reaproveita layouts/personagens: `adoptLayout`, `coversKit`, `charactersInUse`, `layoutNamer`, `LayoutProposal.existing`), `src/doc/commands/compact.ts` (`compact.section`, `COMPACT_STALE`), `src/commands-ui/compact.commands.ts` (`compact.open`) | Compactar falas… por seção/capítulo, só em projeto `owned`, com as 3 réguas da V07a antes de aplicar, uma entrada por seção, relatório e Desfazer a compactação | V07 do PLANO_F5 | opcional: nada muda sem a pessoa pedir |
| 2026-10-17 | arquiteto da F5 (Pedido 2 da P02) | `render/src/node.ts` (`fitSpeech`), `render/test/render-f5.test.ts` | PISO do reajuste: com a escala pedida > 1 e o texto não cabendo nela, mede também em 1; se cabe, 1 é o piso da busca (a fala nunca fica MENOR que no Normal); se nem em 1 cabe, o piso de antes (`SPEECH_FIT_FLOOR × pedida`) | Salve 57/57 caixas da amostra ficavam menores que no Normal com Grande/Muito grande (até 0,887×), SUB 3/61, JANTAR 2/59 — a preferência piorava a leitura | só com `textScale` > 1; uma medida a mais por caixa de fala que não cabe na escala pedida; teste com layout falso (degraus de quebra de linha) que falha sem o piso |
| 2026-10-17 | arquiteto (Pedido 1 da P02) | `runtime/src/core/index.ts` (barril), `player/src/vnreader.ts` | `export * from './reader.ts'`: o leitor puro no `@novelo/runtime/core`; o player importa pelo pacote (o ÚNICO import por caminho entre pacotes saiu) | — | aditivo (nomes sem colisão, conferidos) |
| 2026-10-17 | arquiteto (Pedido 3 da P02) | `player/package.json` | `exports["./screens"] = "./src/screens.ts"` (`@novelo/player/screens`) | as telas sem o boot para a prévia do editor | aditivo |
| 2026-10-17 | arquiteto (Pedido 4 da P02) | `player/CONTRACT.md` ("Contratos externos") | `vn()`/`vnMemory()`, as ações da camada de VN e `@novelo/player/screens` | a P02 tirou a edição que tinha feito fora da própria seção | registro |
| 2026-10-17 | arquiteto (pedido 3 da V07a = 2 da V07) | `verify/src/{touch,verify}.ts`, `verify/test/touch-world.test.ts` (novo) | `TouchCheckOptions.worldReaches`: um alvo com um objeto OCULTO na cadeia (ele ou um grupo acima) que o mundo não alcança (`collectWorldTargets`/`collectLayoutWorldTargets` por ID, linhagem ou identidade) não é alvo de toque (FORMATO §6); **exceção: slide com módulo ou desafio** (o módulo mexe em `ObjectApi.visible`) | o protótipo da V07 SEM a exceção tirava achados VERDADEIROS do SUB (os botões "Sair" 42×42 e "Tipo" 74×23 da loja do baralho, mostrados pelo módulo `deck` — ep1.s259, ep2.s2229, ep3.s2229) | achados dos 3 jogos IGUAIS (SUB 157, JANTAR 61, Salve 5 `touch.smallTarget`; nenhum outro código muda); compactados: SUB 144 → 143 (o caso da V07a, `ep1.s304`), JANTAR 17 = 17, Salve 5 = 5 |
| 2026-10-17 | arquiteto (pedidos 3 e 6 da V03) | `editor/src/characters/assign.overlay.tsx`, `src/speech/characters.overlay.tsx`, `test/characters-ui.test.tsx` | Falante… refaz o ajuste das falas na MESMA entrada (`dispatchRefitting`); renomear um personagem refaz o das falas dele cujo texto mostra o nome (inline/NVL, sem nome próprio — `linesShowingName` + `refitAfter`, coalescido com o nome); o rótulo Ctrl+N e a dica dos atalhos valem em toda fala | no inline/NVL o nome entra na vaga da fala: trocar o falante ou renomear deixava a fala transbordando; o Ctrl+1..9 troca o falante também numa fala com layout desde a V03 | interface; num projeto só com ADV/balão/chat, renomear não mede nada |
| 2026-10-17 | arquiteto (pedido 4 da V09) | `editor/src/doc/commands/link.ts` (`rechainMoved`), `test/doc-link.test.ts` | a recusa de mover uma página NVL/chat de que a página SEGUINTE da cena herda diz "As páginas seguintes desta cena herdam desta: mova a cena inteira (todas as páginas) ou desvincule." | quem arrastou o bloco da página inteira ouvia "mova a página inteira" | texto (a regra não muda) |
| 2026-10-17 | arquiteto do editor (pedidos 2, 6 e 8 da V09) | `editor/src/thumbnails/{ThumbnailPane,SlideSorter}.tsx`, `src/thumbnails/queue.ts` (`RenderQueue.hold`, `SCROLL_HOLD_MS` = 120), `test/thumbnails-virtual.test.ts` | os selos das camadas no NOME ACESSÍVEL da linha/célula ("Slide 12 (vinculada a 1)"); a fila das miniaturas fica SEGURA enquanto a faixa ou a Classificação ROLA (retoma sozinha 120 ms depois do último `scroll`); a linha `custom` selecionada pelo botão direito ou ao começar a arrastar tem o ativo no ÚLTIMO slide | o leitor de tela não ouvia os selos; um slide pesado montado dentro do quadro custava um quadro por miniatura nova (faixa recolhida do ep1 a 33 ms de p95 com a máquina carregada, com ou sem a camada); o que nasce depois de um bloco recolhido nascia no meio | interface; as miniaturas novas aparecem quando a rolagem para (o indicador de carregando já existia) |
| 2026-10-17 | arquiteto do editor (pedido 1 da V07) | `editor/src/ribbon/tabs.ts` | Jogo › Layouts de Jogo ganha **Compactar falas…** (`compact.open`) | só nos menus de contexto e na pesquisa | interface |
| 2026-10-17 | arquiteto do editor (pedido 4 da V07) | `editor/src/app/backstage/persistence.overlay.tsx` | os botões da pergunta "Concluir a migração…" com 44 px em `pointer: coarse` | 27–32 px no toque | interface |
| 2026-10-17 | arquiteto do editor (portão) | `editor/vitest.config.ts` (`setupFiles`), `editor/test/setup-dom.ts` (novo) | o `finished` de uma animação CANCELADA fica tratado (`Animation.prototype.cancel`), como manda a especificação | o happy-dom rejeita sem marcar a promessa; o Fluent cancela as animações de presença ao desmontar: 2 "Unhandled Rejection: AbortError" no `app.test.tsx` deixavam o portão de QUALQUER tarefa do editor vermelho com todos os testes verdes | testes |
| 2026-10-17 | arquiteto do editor (portão) | `editor/test/similar.test.ts` | os 2 limites de tempo do JANTAR real pela CPU do processo (`cpuMs`), o relógio no console | 3,3–5,0 s de relógio com a máquina disputada (1,1–1,4 s sozinho) | testes |
| 2026-10-17 | arquiteto (P02 Pedido 2, ao aplicar) | `player/test/e2e-vn-real.test.ts` | a asserção do piso (nenhuma caixa que cabia no Normal fica menor) SEMPRE ligada (era `NOVELO_E2E_TEXT_FLOOR=1`) | o piso entrou | testes (opt-in `NOVELO_E2E_VN_REAL=1`) |
| 2026-10-17 | arquiteto da F5 | `docs/PLANO_F5.md` (§0 fim da onda 2, §2, §6.2, V08 "Entrada"), `docs/EDITOR.md` §12, `docs/ROADMAP.md` (F5), CHANGELOG, `docs/CONTRATO_MUDANCAS.md`; as respostas nos CONTRACT do editor, player, render, runtime e verify | documentação | — | — |

**Portão GLOBAL (fim da onda 2): VERDE em TUDO o que é da F5 e do resto do monorepo; o vermelho é só dos pacotes que a
trilha da F7 está construindo AGORA** (17/10, 23h10–23h26, `local/.cache/w9/ONCALL2/gate-{typecheck,test,lint}.log`):
typecheck 24 de 25 configurações (a que falha é `packages/deploy/tsconfig.src.json`, pacote NOVO da F7 criado às 22h35);
vitest 265 arquivos — **258 verdes** + 1 pulado (o `e2e-f5`, opt-in) + 6 vermelhos, 4.139 testes (4.089 verdes, 8 pulados,
11 `todo`) em 875 s, **0 "unhandled error"** — os 31 testes vermelhos são TODOS de `@novelo/deploy` (5, o esqueleto dos
stubs que o D1/S0 da F7 está implementando) e de `@novelo/importer` (26, "openPackage is not a function": a refatoração do
S0 da F7 — `pipeline.ts`, `sources.ts`, `core.ts`, `worker*.ts` — sendo gravada entre 23h12 e 23h27, no meio da rodada);
Prettier: os 20 arquivos acusados são todos desses dois pacotes. Nenhum arquivo da F5 foi tocado por essa trilha, nem por
mim nos dela. **Antes das correções desta passada** o portão (22h46–22h55, `test0.log`) tinha, fora da F7, 1 vermelho
(o tempo do `similar.test` com a máquina disputada) e 2 "Unhandled Rejection" do Fluent — os dois consertados acima.
**Medido também** (Edge, build de produção): `e2e-vn-real` com o piso exigido 7/7 (313 s); `e2e/V09-blocks.ts` 30
conferências ok (rolagem e arrasto rápido ~17 ms); a regra do alvo oculto nos 3 jogos (iguais) e nos compactados;
os 3 sites `local/dist/<id>` refeitos com o player da onda 2 (SUB 140,4 MB, Salve 12,3, JANTAR 27,3; mesmas opções da
W9 — os pedaços iguais, só o player mudou); 0 Edge deixado aberto por esta passada.

### W9 — F5: fechamento (arquiteto da F5 de plantão, 18/10/2026)

A **onda 3 da F5 terminou**: a **V08** (aceitação) está FEITA, com verificação independente (`needs_fixes`: 2 majors +
9 minors) e correção final — os 2 majors (Recortar + Colar da base de uma cena; Recortar + Colar numa página NVL/chat)
corrigidos com teste, os minors baratos corrigidos e o resto com dono (decisões em "Pedidos da W9 — fechamento da F5",
abaixo; o que a V08 provou: `packages/editor/CONTRACT.md`, V08). O arquiteto da F5 de plantão conferiu os pedidos no
código, **tirou a GUARDA DA F5** (o padrão dos validadores passa a `accept` — FORMATO §5.3.7 e §5.3.8), registrou os
arquivos que a V08 tocou fora da matriz e rodou o portão GLOBAL (números no fim desta seção). **A F5 está FEITA no que é
automatizável**; o que falta é MANUAL (o Erick escrevendo a cena de verdade do Ato III, o amigo do JANTAR, o Android de
verdade — `docs/TESTE_COM_PESSOAS.md` §8). **Nenhum save, perfil ou versão muda** (`novelo/1`, `SAVE_FORMAT_VERSION` 1,
`PROFILE_FORMAT_VERSION` igual); nenhum projeto gravado muda; os 3 jogos importados continuam sem campo da F5.

**Pacotes LIBERADOS pela F5** (nenhuma tarefa da F5 continua aberta): `packages/format` (volta ao arquiteto do formato de
plantão — na F6, a L00), `runtime`/`render` (P01 encerrada), `player` e `runtime/src/core/reader.ts` (P02), `verify`
(P03), `assets/src/plan.ts` e os trechos da guarda/resolvido da `cli` (P04), a marcação de papéis do `importer` (I01; o
`importer/src/**` já estava cedido à I1 da F7), e no editor as pastas das V02–V09 (`src/{link,speech,script,characters,
layouts,music/zones,compact,thumbnails/blocks}/**`, `doc/commands/{link,speech,characters,layouts,music-zones,compact}.ts`,
`templates/**`, `e2e/V0*-*.ts`, `test/v08-*`) — voltam ao arquiteto do editor (na F6, a L01 enquanto aberta). A F6 pode
disparar (PLANO_F6 "Quando começa": V08 + portão global + guarda em `accept`).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-18 | V08 (registrado; arquivos fora da matriz RATIFICADOS — desvio 1 da V08, Pedido 2) | `editor/src/clipboard/{package,actions,state}.ts`, `src/doc/commands/{arrange,link,speech}.ts`, `src/doc/slide-view.ts`, `src/status/StatusBar.tsx`, `src/layouts/master.overlay.tsx`, `src/ribbon/tabs.ts` (1 item), `src/commands-ui/speech.commands.ts`, `src/speech/{fit,refit-all}.ts`, `src/speech/refit-all.overlay.tsx`; roteiros `e2e/{V05-master,E02-save-recover,E06-arrange-clipboard,E11-jantar-patterns,E14-engineering}.ts`; os dela: `e2e/V08-*.ts`, `test/v08-*`, `docs/TESTE_COM_PESSOAS.md` §8 | Recortar + Colar no MESMO projeto = ARRASTAR para depois do slide ativo (o pacote leva o CRU — `ClipPackage.raw`; o colar desfaz a promoção que o recorte de uma base fez — `cutRestores`/`ClipMemory.restores`/`pasteSlides.restores`, a base volta com os MESMOS IDs —, e aplica as regras do arrastar — `rechainMoved(…, before)`: página NVL/chat re-encadeada ou recusada; cena mudada entre recortar e colar = cena à parte); a Nova Fala depois de um PASSO de movimento espera o toque (`isMotionStep`; a Fala v0 dos importados continua copiando avanço e transição); "Daqui em diante" no fundo herdado; a mensagem de informação sai sozinha depois de 10 s e não engole o clique (`INFO_MESSAGE_MS`); Inserir modelo ▾ do Slide Mestre rola em 1366×768; o gesto **Reajustar o texto das falas** (`speech.refitLines`, Jogo › Layouts de Jogo e o Slide Mestre); os roteiros dos E* validam o disco com `{ f5: 'accept' }` e o E06 conta 799 caixas semelhantes (desde a I01) | V08 do PLANO_F5: os bugs que a aceitação achou, cada um com teste que falha sem a correção; o plantão da onda 3 liberou o editor para isso (a liberação não tinha sido registrada — o verificador conferiu) | sim (nenhum dado gravado muda de forma; Recortar/Colar e Nova Fala depois de um passo mudam de comportamento — EDITOR §12.2) |
| 2026-10-18 | arquiteto da F5 (Pedido 1 da V08; A.1 da "Entrada da V08") | `format/src/validate/index.ts` | **a guarda da F5 sai**: o padrão de `SlideValidationOptions.f5` passa a `accept` em `validateSlide`, `validateSectionFile`, `assertValidSlide` e `assertValidSectionFile` (`refusesF5`); a guarda só liga com `{ f5: 'refuse' }` explícito, com a MESMA mensagem (`f5FieldIssues`) | todo consumidor da engine resolve desde a W9 (P01 runtime/prévia/Jogar no Celular, P03 verificador, P04 build/CLI/fidelidade, V02 editor) e os roteiros que validam o disco já passavam `accept` (V08); manter o `refuse` por padrão obrigaria toda ferramenta nova (F6, F7) a lembrar do `accept` para ler um projeto comum do editor | sim para todo dado (só aceita mais); quem chamava SEM opção passa a aceitar campos da F5 — conferidos os 9 lugares de produção que chamavam sem opção: o importador (2, abaixo — pedido à I1), `cli/src/config.ts` (corrigido abaixo), `editor/templates/generate.ts` (sem mudança: decide por `hasF5Fields` do próprio modelo) e testes. Player/CLI construídos antes da F5 continuam recusando (levam o validador antigo) |
| 2026-10-18 | arquiteto da F5 (trecho da guarda da P04, encerrada) | `cli/src/config.ts` (`loadProjectDir`), `cli/test/build-f5.test.ts` | `loadProjectDir(dir, { f5: 'refuse' })` passa `{ f5: 'refuse' }` EXPLÍCITO ao validador (era `{}`, que com o padrão novo aceitaria); o teste da P04 confere a recusa explícita E que o padrão do validador agora aceita | sem isso a opção `refuse` da CLI teria ficado muda | sim |
| 2026-10-18 | arquiteto da F5 (testes que provam a guarda) | `format/test/{f5-review,resolve,validate-review,f5-properties}.test.ts`, `runtime/test/{core-f5,dom-f5}.test.ts` | `{ f5: 'refuse' }` explícito no "F5 recusado" do formato, no (f) da P01 (o "player antigo" valida com a guarda ligada) e no gerador sintético; caso NOVO em `f5-review`: o padrão = `{ f5: 'accept' }` nos 4 pontos de entrada, um erro por slide da F5 no caminho dele só com `refuse`, e as outras regras do slide valem com ou sem guarda; a propriedade do resolvido valida com a guarda LIGADA | os testes provavam o padrão antigo | testes |
| 2026-10-18 | arquiteto da F5 | `docs/FORMATO.md` (§5.3 título, §5.3.7 "Fechamento da F5", §5.3.8 linha da saída da guarda), `docs/PLANO_F5.md` (§0 fechamento, §2, §3 ratificação da V08, §4, §6.3, §7), `docs/EDITOR.md` §12 (estado, guarda, §12.2 recortar + colar = arrastar e a Nova Fala depois de um passo, §12.3 Reajustar o texto das falas) e, como arquiteto de plantão, §3 (Jogo › Layouts de Jogo com Compactar falas… e Reajustar) e §4.3 (o recortar + colar de slides da VN), `docs/ROADMAP.md` (F5), CHANGELOG, `packages/format/CONTRACT.md`, a resposta aos pedidos na seção V08 do `packages/editor/CONTRACT.md`, `docs/CONTRATO_MUDANCAS.md`; `local/RELATORIO_W9.md` | documentação | — | — |

**Portão GLOBAL do fechamento (18/10, 17h24–18h35, com o código FINAL da F5; logs em `local/.cache/w9/CLOSE/r2/`):
VERDE em tudo o que não é da W12.** A máquina estava disputada pela trilha da F7 (W12 — 25+ processos node, 17–23
Edge de outros agentes, 2,3 GB livres, CPU 22–53 %); por isso o vitest rodou com `--maxWorkers=6` (a 1ª tentativa, às
14h26, com o padrão, perdeu 286 workers na partida — "Worker exited unexpectedly", 0xC0000142 —, `CLOSE/gate-test.log`).
- **typecheck 26/26** configurações ok (17h24–17h25).
- **vitest** (17h25–18h31, 3.984 s): **330 arquivos** — 315 verdes + 3 pulados (opt-in) + 12 vermelhos —, **4.892
  testes** — 4.856 verdes, 15 vermelhos, 19 pulados, 2 todo —, **0 unhandled**.
- **Prettier**: 2 arquivos acusados, os dois da W12 escrevendo durante o portão (`editor/src/image-tools/{matte,segment}.ts`,
  a M1, gravados às 18h35) — não formatados por mim.

Os 15 vermelhos, um a um:
| Arquivo | Vermelhos | De quem | Por quê | Sozinho, MESMO código (18h35–18h53, `r2/rerun/`) |
|---|---|---|---|---|
| `editor/test/launcher-updatable.test.ts` | 3 (180 s esgotados; EPERM ao limpar a pasta temporária) | **W12 (U1)** — arquivo alterado às 18h26, durante o portão | Novelo.cmd + servidor de verdade com a máquina disputada | não refeito (não bloqueia a F5) |
| `editor/test/image-tools-segment.test.ts` | 1 (300 s esgotados, a grade de estresse da M1) | **W12 (M1)** — `segment.ts` gravado às 18h35 | teste de tempo de CPU | não refeito (não bloqueia a F5) |
| `editor/test/thumbnail-blocks.test.ts` | 3 (60 s esgotados) | V09 (F5) | carga (já registrado na V08: sozinho 23/23) | **verde** (com o app-window: 49/49) |
| `editor/test/app-window.test.tsx` | 1 (120 s esgotados) | arquiteto do editor | carga | **verde** (acima) |
| `runtime/test/dom-f5.test.ts` | 1 (5 s esgotados: o gerador de 1.000 falas) | P01 (F5) | carga (8,5 s e 6,4 s nas 2 rodadas cheias) | **27/27** (também às 17h23: 30/30 com o `dom-f5*`) |
| `verify/test/real-project.test.ts` | 1 ("ep3 isolado em < 2 s": 5 s esgotados; a verificação mediu 452 ms) | P03 (F5) | carga na carga do projeto | **7 verdes + 2 pulados** |
| `player-e2e` `test/e2e-real.test.ts` | 2 (`?still=` a frio 2.662 ms > 2 s; 87 > 86 ouvintes depois de 100 trocas) | T10/P01 (Edge) | medida no Edge com a máquina disputada | **3 verdes + 1 pulado** |
| `fidelity-e2e` `test/e2e-fixture.test.ts` | 1 (o fade de 100 ms visto como corte de 141 ms) | P04/fidelidade (Edge) | quadros perdidos com a máquina disputada | 1ª vez: só o TEMPO do comando (166 s > 60 s, Edge lento para abrir); **2ª: 2/2 em 33 s** |
| `importer/test/core-import.test.ts` | 1 (300 s esgotados: o censo nos 6 originais) | importador (F7) | carga | **20/20** |
| `deploy/test/{credentials,packages,hosts-real}.test.ts` | 1 + 2 ganchos (10 s esgotados; "o Windows demorou demais para abrir o cofre") | F7 (`@novelo/deploy`) | DPAPI/processos com a máquina disputada | **22/22** |
| 2026-10-18 | arquiteto de plantão (Claude) | `packages/cli/src/commands/build.ts` (`bundleScriptModule`), `packages/cli/test/build-security.test.ts` (novo) | **Correção de segurança** (Pedido URGENTE do PLANO_F6 §0): empacotar os scripts de um projeto recebido não executa mais código do projeto nem embute arquivos de fora — `css: { postcss: {} }`, `envDir` numa pasta temporária vazia, `root` = `scripts/`, entrada obrigatoriamente dentro de `scripts/` e plugin `novelo:scripts-confinados` (`resolveId`/`load` recusam qualquer arquivo fora de `scripts/`, inclusive pacotes). Reproduzido antes com a configuração antiga: `postcss.config.mjs` executou, `../segredo.txt?raw` e o `.env` foram embutidos no bundle; com a correção, os 3 casos são bloqueados (teste novo). Vale para `novelo build`, Publicar do editor e `novelo preview`. | um projeto (ou o amigo) pode mandar uma pasta com `postcss.config.*` e executar código no PC de quem constrói/publica | sim; o critério COMPLETO (relativos `.ts/.js/.mjs`, sem query `?raw/?url`, `novelo/kit` permitido) continua com a **L04 (h)** da F6 |

Antes, na mesma tarde: os testes que provam a guarda — `format` (`f5-review`, `resolve`, `validate-review`,
`f5-properties`) **257/257** (17h18), `cli` `build-f5` + `runtime` `core-f5` verdes (17h18–17h22; o `dom-f5` caiu por
tempo nessa rodada e passou sozinho às 17h23). Nenhum arquivo da F5 foi tocado por outra trilha durante o portão (os
gravados entre 17h24 e 18h53 são todos da W12: `editor/{launcher,src/import,src/image-tools,e2e/F7-*}`,
`runtime/src/dom/version-recovery.ts`, `player/test/*f7*`, `tools/privacy/src`). 0 Edge deixado aberto por esta passada
(os que abri são dos testes, que fecham os seus).

### W13 — F6: L00, o formato da lógica sem código e scripts (arquiteto da F6 de plantão, 18/10/2026)

A **L00 está FEITA** (PLANO_F6, onda 0; em paralelo com a L01 e a F7 B1/D2): o formato da F6 está no barril
`@novelo/format` e normativo em **FORMATO §5.9** (§5.9.1–§5.9.11; ponteiros em §4.1, §5.2, §6, §8 e §9). Tudo aditivo
para o dado gravado: nada de `novelo/2`, `SAVE_FORMAT_VERSION` 1, nenhum projeto/save/build gravado muda (os 3 jogos e as
fixtures `minimal`/`vn`: validação, integridade e o sha256 da `serializeDocument` IGUAIS aos de antes da L00). **A GUARDA
DA F6 está LIGADA** (os validadores recusam os campos com efeito no jogo por padrão); quem joga/edita/constrói passa
`ENGINE_ACCEPT`, no marco de cada dono (PLANO_F6 §1.1). Medidas e critérios: `packages/format/CONTRACT.md`, "L00 da F6".

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-18 | L00 (arquiteto da F6) | `format/src/types/{slide,project,objects,actions}.ts`, `format/src/ids.ts`, `format/src/validate/schemas.ts` | tipos e validadores da F6: `SlideTimer`, `Watch`, `Slide.timers/watches/showWhen/hud`, `Advance.when`, `Chapter.watches/hud` (`ChapterHud`), `Section.conditional`, `ControlSpec` `meter` (`MeterControl`), `ImageObject.imageExpr`, `ObjectBase.component` (`ComponentMark`; `params` PLANO — `ComponentParams`), `TableColumn`/`TableDef.columns`, `VariableDef.itemTable`, `SaveAction.label`; `LOGIC_ID_RE`, `TABLE_ID_RE`; validador `triggerExprV`, `slideTimerV`, `watchV` (afterMs > 0, `vars` ou `when`, IDs únicos no dono, `itemTable` só em lista, colunas sem repetição) | F6_DESENHO §D2 → FORMATO §5.9 | sim (campos opcionais) |
| 2026-10-18 | L00 | `format/src/game-functions.ts` | `slideTime()` em `GAME_FUNCTIONS` (`F6_FUNCTIONS`); contexto **`trigger`** no `checkExpr` (= `game` sem `slideTime()` nem `rand()` — `TRIGGER_FORBIDDEN_FUNCTIONS`, mensagem "use um temporizador (Após/A cada N segundos)") para `Watch.when`, `showWhen`, `Advance.when`, `Section.conditional` | regras dependem de MUDANÇAS; o tempo/o sorteio mudam sem "mudança" (§D2.7) | sim. **Efeito colateral conhecido**: o teste `runtime/test/core-actions.test.ts` "funções = EXATAMENTE GAME_FUNCTIONS" fica VERMELHO até a L02 m1a pôr `slideTime()` no `createEvalContext` (é critério da L02; o runtime é dela) |
| 2026-10-18 | L00 | `format/src/validate/index.ts` | **guarda da F6**: `F6_SLIDE_FIELDS`, `F6_PROJECT_FIELDS`, `F6_OBJECT_FIELDS` (slides e layouts), `F6_FUNCTIONS` (em qualquer expressão, pelo percurso); `f6GuardMessage`, `f6SlideFieldIssues`, `f6SectionFieldIssues`, `f6ProjectFieldIssues`; **`ENGINE_ACCEPT`** (`{ f5: 'accept', f6: 'accept' }`, congelada); `validateProject`/`assertValidProject` ganham opções (`ValidationOptions`); padrão da F6 = RECUSA (`{ f5: 'accept' }` sozinho também recusa); `tableRows` no barril | §D2.9; PLANO_F6 regra 4 | sim para o dado gravado (nada da F6 existe em disco); quem validava SEM opção continua igual para projeto sem F6 |
| 2026-10-18 | L00 | `format/src/validate/integrity.ts` | integridade da F6: `Section.conditional` exata; HUD (existe e ≠ pausa = erro; oculto, `kind: 'system'`, mesmo capítulo = aviso); `Watch.vars` declaradas; IDs únicos (também em documento em memória); ações das Regras do Capítulo conferidas; `itemTable` → tabela existente; `IntegrityOptions.tables` (colunas `slide`/`asset`/`track`, aviso) | §D2.1, §D2.3, §D2.6 | sim |
| 2026-10-18 | L00 | `format/src/walk.ts`, `format/src/project-index.ts` | percursos: `forEachAction`/`forEachReference`/`remapIds` visitam temporizadores e regras (`slide.timer:<id>`, `slide.watch:<id>`); `forEachChapterAction`; **`forEachProjectReference`/`remapProjectIds`** (`start`, `cover.slide`, `chapter.start/pauseSlide/hud`, ações de `Chapter.watches` com `IdReference.chapter`, destinos de `redirects`); **`forEachExprSite`/`rewriteExprSites`/`exprCalls`** (lista única de "onde há expressão"); `collectWorldTargets` pelo `forEachExprSite` (passa a ver também rótulos, barras, `prompt.title` e `save.label` — os 3 jogos não têm nenhum, nada muda neles); **`syncSectionCopies`**; `resolveSequential(…, { skip })`, `ProjectIndex.conditional`, `conditionalSkip`; **`collectDynamicAssetIds`** | §D2.1, §D2.2, §D2.4 — o editor, o verificador e o `sanitize` tratavam as referências de capítulo à mão | sim (`ProjectIndex` ganhou um campo: quem monta o índice à mão precisa dele — nenhum lugar de produção, typecheck conferido) |
| 2026-10-18 | L00 | `format/fixtures/logic/**` (nova, SINTÉTICA), `format/test/{fixture.ts,f6.test.ts,f6-expr-sites.test.ts,f6-properties.test.ts,f6-real.test.ts}` | fixture `logic` (HUD, inventário, QTE, `Advance.when`, `showWhen`, regras de slide e de capítulo, componente, minigame de script com `hud: 'show'`, "Executar macro", save com `label`) e os testes da L00 (portão do formato: 16 arquivos / 441 testes) | PLANO_F6 L00 (a)–(f) | testes |
| 2026-10-18 | L00 (contorno de compilação, FORA da matriz — pedido de ratificação à L05/L06) | `editor/src/doc/commands/variables.ts` (1 linha: `else` → `else if (c.type === 'textInput')`), `editor/src/panes/actions/ActionsPane.tsx` (2 linhas: a seção Rótulo/Campo não mostra nada para a Barra) | o `ControlSpec` ganhou `meter` e esses 2 lugares estreitavam por `!== 'label'` (TS2339 no typecheck do editor); sem comportamento novo para dado existente (nenhuma Barra existe) | sem isso o portão do editor (o da L01, em andamento) ficava vermelho por causa da L00; os donos (L05/L06) ainda não tinham começado | sim |
| 2026-10-18 | L00 | `docs/FORMATO.md` (§5.9 nova; §4.1, §5.2, §6, §8, §9), `docs/ARQUITETURA.md` §7 (3 linhas: regras/HUD, percursos, guarda), `docs/ROADMAP.md` (linha da F6 na tabela de fases e na situação), `packages/format/CONTRACT.md` (L00), este arquivo | documentação | — | — |
| 2026-10-18 | L00 (correção final, achados do verificador) | `format/src/walk.ts` | `collectDynamicAssetIds(slide, project)` passa a exigir `project.chapters` (`Pick<Project, 'assets' \| 'chapters'>`) e marca como dinâmico todo slide de um capítulo cuja Regra do Capítulo tenha `setImage {assetExpr}` (`forEachChapterAction`) | a regra do capítulo troca imagem em qualquer slide dele; sem isso o "Baixar capítulo" não levava as imagens possíveis | sim (ninguém fora do formato usava ainda; quem chamar com só `{ assets }` não compila — de propósito) |
| 2026-10-18 | L00 (correção final) | `format/src/validate/index.ts` | a mensagem da guarda cita cada campo pelo nome da INTERFACE pt-BR com a chave entre parênteses — `F6_FIELD_LABELS` (+ tipo `F6Field`), novos no barril: "Temporizadores (timers)", "Regras do Slide (watches)", "Mostrar na sequência só quando… (showWhen)", "HUD do Capítulo neste slide (hud)", "Só deixar avançar quando… (advance.when)", "Regras do Capítulo (watches)", "HUD do Capítulo (hud)", "Mostrar na sequência só quando… (conditional)", "Trocar imagem conforme… (imageExpr)", "Contador/Barra (meter)", "Tempo no slide (slideTime())" | antes misturava chaves cruas (slide) e rótulos (projeto); quem abre num Novelo antigo não reconhece `showWhen` | sim (só o texto da mensagem; o início "este projeto usa a lógica da F6 (" e o fim "— atualize o Novelo" não mudam; nenhum consumidor compara o texto) |
| 2026-10-18 | L00 (correção final) | `docs/FORMATO.md` §5.9.6, `docs/F6_DESENHO.md` §D2.5, `format/src/types/objects.ts` (comentário) | a marca das PARTES de um componente repete `type`/`version` da raiz + `part` (o texto dizia "nos filhos só `part`", mas o validador exige `type`/`version` em toda marca e a fixture já repetia) | alinhar o normativo ao validador sem mudar o tipo (sem união raiz/parte no `Immutable<SceneObject>` do editor) | sim (nada muda no validador) |
| 2026-10-18 | L00 (correção final) | `format/test/{f6,f6-expr-sites,f6-properties}.test.ts`, `packages/format/CONTRACT.md` (Prettier) | limites de tempo: a varredura do esquema 60 s (estourava os 5 s padrão com carga); os 2.000 mundos `max(120 s, 100 ms × F6_WORLDS)` — a rodada longa `F6_WORLDS=20000` cabe; testes novos: Regra do Capítulo em `collectDynamicAssetIds`, rótulos da guarda, marca das partes | portão frágil com a máquina carregada; o Prettier do CONTRACT quebrava o portão padrão do pacote | testes |

**Decisões da L00 que DIFEREM do F6_DESENHO** (FORMATO §5.9.11): `ComponentMark.params` PLANO (primitivos ou listas de
primitivos) em vez de `JsonObject` — o tipo recursivo dentro de `SceneObject` estourava o `Immutable<SceneObject>` do
editor (TS2589 em 4 lugares, reproduzido numa cópia do formato antes de mudar); `onEnd` fora do `forEachProjectReference`
(não é ID); `syncSectionCopies` mantém uma cópia vazia que já existia (como o `syncHidden`).

**Testes dos pacotes que consomem o formato** (18/10, 22h25–22h42, com a L01 e a F7 escrevendo; logs em
`local/.cache/w13/L00/`): `verify` + `runtime` + `render` 29 arquivos / 513 verdes + 2 vermelhos — `runtime`
"funções = EXATAMENTE GAME_FUNCTIONS" (o `slideTime()` da L02 m1a, pedido abaixo) e `verify` "ep3 isolado em < 2 s"
(tempo com a máquina disputada: sozinho, 7 verdes + 2 pulados); `importer` + `player` + `assets` + `modules` + `cli` 88
arquivos / 1.087 verdes; editor (variáveis, ações, Compactar, Verificar, comandos de slide/seção/arranjo) 12 arquivos /
248 verdes. **Typecheck GLOBAL 26/26 ok** no fim da L00 (antes, às 22h05, o editor acusava 2 arquivos em andamento da L01
(`doc/commands/project-files.ts`, `io/doc-files.ts` — `project.modules` é opcional desde a F0) e a `cli` 2 da F7
(`test/build-f7.test.ts`, `test/f7-world.ts`); o que a L00 quebrava no editor (TS2589 e a variante `meter`) foi corrigido).

### W13 onda 1 — F6: fim da onda 1 (arquiteto da F6 de plantão, 19/10/2026)

A **onda 1 da F6 está FECHADA** (PLANO_F6 §2): L00, L01, L02 (m1a, m1b, m2), L03 (m1), L04-A, L05 (m1) e L06 (m1) com
implementação, verificação independente e correção final (`local/.cache/w13/*.finalfix.json`). Este plantão decidiu os
pedidos pendentes das sete (tabela "Pedidos da W13 onda 1" abaixo), completou o que os marcos da onda 2 esperam (barris,
guarda do player, importador, prévia com as tabelas em memória) e **LIGOU a gravação da lógica da F6** (`F6_ON_DISK`) e
os patches da F6 nos importados (`F6_PATCHABLE`, regra 7) — as condições da regra 4 do PLANO_F6 estão cumpridas: L02
m1a+m1b, L03 e L04-A no portão global, e os 13 lugares que validam com a constante (só falta o `dev/import-route.ts` da
I2, que valida o que o importador GERA — sem campo da F6). A guarda do FORMATO continua `refuse` por padrão (vira
`accept` na L11). Nada de `novelo/2`; nenhum save/perfil/build muda.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-19 | arquiteto da F6 (Pedido 1 da L02) | `runtime/src/core/index.ts` | barril do núcleo: `export * from './logic.ts'` e `'./scripts.ts'` (o `@novelo/runtime/core`, puro, ganha `hudVisibleOn`, `sequenceSkip`, `testCondition`, `conditionNow`, `ChangeTracker`, `LogicSession`, `TimerRunner`, `scriptModule`, `scriptFunction`, `guardScriptApi`, `ScriptStoppedError`…) | o Worker do editor e o verificador usarem a lógica pura sem o DOM (o reexport do `dom/game.ts` continua — mesmo binding) | sim |
| 2026-10-19 | arquiteto da F6 (Pedido 1 da L03) | `verify/src/index.ts` | barril: `buildMapGraph` + `MapGraph`, `MapNode`, `MapEdge`, `MapSideEdge`, `MapNodeKind`, `MapBadge`, `MapOptions`; `ScriptVars` | o marco 1 da L03 que a L09 (Mapa) espera, pelo nome do pacote | sim |
| 2026-10-19 | arquiteto da F6 (Pedido 1 da L04-A) | `cli/src/site.ts` | a entrada `@novelo/cli/site` exporta `bundleScript`, `bundleScriptModule`, `checkScriptModuleIds`, `kitEntry`, `ScriptNeedsBundlerError`, `SCRIPT_BUNDLE_LIMITS`, `SCRIPT_MODULE_ID_RE`, `unsafeCodeWarnings` (+ tipos) e `PLAYER_CSP`, `withPlayerCsp`, `indexHtmlCspProblems` | a rota dos scripts da L10 e o editor empacotarem pelo empacotador SEGURO (o `vite` continua só sob demanda — `site-entry.test.ts` verde) | sim |
| 2026-10-19 | arquiteto da F6 (Pedido 2 da L04-A; configs) | `modules/package.json` | `exports["./kit"]: "./src/kit/index.ts"` | `novelo/kit` dos scripts pelo nome (o `kitEntry()` da CLI continua valendo) | sim |
| 2026-10-19 | arquiteto da F6 (Pedido 3 da L02; PLANO_F6 §1.1, marco m1b) | `player/src/app.ts`, `player/test/e2e-logic.test.ts` (NOVO) | `assertValidProject(pj, ENGINE_ACCEPT)`; e2e do PLAYER com a fixture `logic` no Edge (Android 800×360, toques reais): abre, HUD por cima, toques nos objetos e no botão do HUD, contador e barra no MESMO quadro do `setVar`, mochila pela tabela, Regra do Capítulo → falha com o HUD escondido, 0 erro — **1/1 verde (44 s)** | o player recusava a fixture na tela de erro com a mensagem da guarda (o critério COMUM L02 × L04) | sim (projeto sem F6: igual) |
| 2026-10-19 | arquiteto da F6 (dono do importador sem tarefa ativa — PLANO_F6 §1.1; pedido do fechamento da F5) | `importer/src/patches.ts`, `importer/src/pipeline.ts`, `importer/test/patches-guard.test.ts` (NOVO) | `IMPORT_GUARD` = `{ ...ENGINE_ACCEPT, f5: 'refuse' }` (congelada) no `slideError` e no patch de projeto (`patches.ts`) e na validação do passo 6 (`pipeline.ts`): a lógica da F6 de um patch do editor é ACEITA; campo da F5 é RECUSADO de propósito (o importador nunca gera; o editor não grava como patch) | um patch `set /timers` num slide importado caía com a mensagem da guarda da F6 (a reimportação de um projeto "em migração" lançaria `ImportValidationError`); a F6 vem da constante, nunca de um literal | sim para os 3 jogos (nenhum patch com F5/F6); teste: temporizador, regra, `advance.when` e `visibleWhen` com `slideTime()` APLICADOS; `set /layout` RECUSADO com a frase da F5 |
| 2026-10-19 | arquiteto da F6 (Pedido 1 da L05) | `editor/src/preview/doc-source.ts` | `table(id)`: a tabela LIDA no documento (`EditorDoc.data`, com o que não foi gravado e as tabelas novas) vence o disco | critério L05 (d): o preço novo NÃO salvo chega à prévia; tabela nova não dá mais 404 (`test/data-preview.test.ts` deixa de pular o caso sozinho; o aviso da janela Dados some sozinho — `previewUsesDocData`) | sim |
| 2026-10-19 | arquiteto da F6 (Pedido 4 da L05) | `editor/src/io/save.ts` (`f6RefusedMessage`) | só colunas dos Dados / itens da mochila: frase própria, sem prometer a prévia ("esta versão do Novelo ainda não grava esse recurso") | "ela já funciona na prévia" não era verdade para eles | sim (só a frase; vale com a chave desligada) |
| 2026-10-19 | arquiteto da F6 (PLANO_F6 regra 4 — a decisão do fechamento da onda 1) | `editor/src/io/save.ts` | **`F6_ON_DISK = true`**: o Salvar GRAVA campo da F6 (com efeito ou inerte); a recusa e as frases continuam no código (voltar = um lugar) | as condições da regra 4 cumpridas (L02 m1a+m1b, L03, L04-A no portão global; player e importador com a constante): a onda 2 (L07–L10) e a L11 trabalham com o disco (Salvar, Jogar no Celular, Publicar) | sim (nenhum projeto existente tem campo da F6; um Novelo antigo recusa com a mensagem da guarda — é para isso que ela existe) |
| 2026-10-19 | arquiteto da F6 (PLANO_F6 regra 7 — o pedido do importador atendido acima) | `editor/src/io/migration.ts` | **`F6_PATCHABLE = true`** com `F6_PATCH_KEYS`: num importado "em migração", `timers`/`watches`/`advance` (com `advance.when` e `slideTime()` dentro deles) de um slide que JÁ existe e as condições de OBJETO (`visibleWhen`/`enabledWhen`/`imageExpr`, `slideTime()` inclusive) viram PATCH; continuam ESTRUTURAIS: `showWhen` (a cópia `Section.conditional`), `Slide.hud`, HUD e Regras do Capítulo, variáveis, tabelas, scripts, componentes, barras e `slideTime()` em ações/rótulos | regra 7 ("depois do pedido atendido") — critério L06 (e) metade DEPOIS | sim (só muda o que era estrutural por causa do importador) |
| 2026-10-19 | arquiteto da F6 (Pedido 9a da L03; dono do painel Verificar) | `editor/src/verify/findings.ts`, `editor/test/verify-findings-f6.test.ts` | `fromIntegrity`: o "slide inexistente" de uma Regra do Capítulo (`$.chapters[i].watches chapter.watch:…`) não entra — é o MESMO `flow.deadLink` (sem slide) do verificador | o painel mostrava o link morto de uma Regra do Capítulo DUAS vezes | sim |
| 2026-10-19 | arquiteto da F6 (Pedido 1 da L06; dono do teste de contrato) | `editor/test/doc-fixture.ts`, `editor/src/doc/commands/logic.ts` (`CONTRACT_SAMPLES`) | `docProblems`/`validateChanged` validam com `ENGINE_ACCEPT`; amostras de `logic.setSlideConditions`, `setAdvanceTarget`, `setSlideRules`, `setChapterRules` no contrato GERAL (`setSlideModule` fica `'skip'`: o projeto sintético não declara minigame) | os comandos da F6 no teste de contrato de todos os comandos | testes |
| 2026-10-19 | arquiteto da F6 (Pedido 5 da L01; dono do E08) | `editor/test/format-ui.test.tsx` | o botão "OK" da janela "Reproduzir em Segundo Plano" por `findByRole` | vermelho intermitente sob carga | testes |
| 2026-10-19 | arquiteto da F6 (Pedido 8 da L02; dono do T10 sem tarefa ativa) | `player/test/e2e-real.test.ts` | "?still= < 2 s por slide": o slide que estourou é medido de novo UMA vez num contexto NOVO (cache vazio) e vale a melhor das duas medidas a frio — o critério "CADA slide < 2 s a frio" não muda | com a máquina disputada um slide isolado passava de 2 s nos DOIS players (antes 1/12, depois 2/12 — sempre um diferente) | testes |
| 2026-10-19 | arquiteto da F6 (Pedido 3 da L03) | `cli/src/commands/verify.ts` | `projectTables(loaded)` + `tables` no `verifyProject` do `novelo verify`/`build` (`logic.itemUnknown`, `logic.tableType`); sem `scriptVars` (o `'any'` é o certo para a CLI) | as regras das tabelas não rodavam na CLI | sim: os 3 jogos com os MESMOS achados (SUB 721, Salve 606, JANTAR 175; nenhum código novo); a fixture `logic`, `tables: ["itens"]`, sem achado novo |
| 2026-10-19 | arquiteto da F6 (ganchos G5, G9, G11, G12 do PLANO_F7 §2.2 — o dono L01/E08 fechou) | `editor/src/ribbon/tabs.ts` (trecho D), `editor/vite.config.ts` (`worker: { format: 'es' }`), `editor/src/doc/commands/format.ts` (trecho E), `editor/src/app/App.tsx` (`disposeFolderColorBake`), `editor/test/format-commands.test.ts` (+1 caso do G11) | Formato da Imagem › Ajustar ganha Cor Transparente / Restaurar a Original / Versões melhores e Tamanho a Proporção ▾; Jogo › Projeto ganha Trocar por versões melhores… (3ª linha da coluna pequena — sem largura nova); Workers no formato ES; Redefinir Imagem numa DERIVADA volta à original (asset e SVG); as cores assadas da pasta do computador saem com o resolvedor largado | "a W13 aplica quando o dono fechar" (W14) | sim (`commands-ui`, `image-tools-ui`, `art-swap-ui`, `e14-integration`, `import-worker-bundle`, `image-tools-bake` verdes) |
| 2026-10-19 | arquiteto da F6 (gancho G15 do PLANO_F7 §2.2, trecho G — dono L04-A fechado) | `cli/src/cover.ts` | `loadSharp()` resolve o `sharp` pela própria CLI e só depois pelo `@novelo/assets` | no pacote portátil o `@novelo/assets` vai empacotado e a capa nunca saía (site sem `og:image`) | sim (no repositório os dois caminhos dão o MESMO arquivo; projeto `cli` verde) |
| 2026-10-19 | arquiteto da F6 (consequência das duas chaves ligadas) | `editor/test/{f6-guard-sweep,data-commands,data-grid,doc-data,logic-commands}.test.ts(x)` | as provas "pela recusa" viraram provas "grava e reabre igual"; a ordem das colunas coladas passa a ser GUARDADA (`columns` escrito; sem `ORDER_NOT_KEPT`); Regras do Slide num importado = patch, Regra do Capítulo = estrutural; **L06 (e) metade DEPOIS provada**: os patches gerados pelo editor são APLICADOS pelo importador (`applyPatches`) e validam com `IMPORT_GUARD`, e o slide reimportado = o do editor | os testes eram do estado "chave desligada" (cada um continua cobrindo o ramo desligado onde fazia sentido) | testes |
| 2026-10-19 | arquiteto da F6 | `docs/FORMATO.md` (§5.9.1 o temporizador do "Avançar após… para" — Pedido 6 da L06; §5.9.4 `slideTime()` no HUD — Pedido 7a da L02; §5.9.9 a gravação ligada), `docs/ARQUITETURA.md` §7 (lógica pura, API e carregador de scripts, empacotador/CSP, grafo do Mapa — Pedido 4 da L02), `docs/PLANO_F6.md` (§0, §1.1, §2, entrada da onda 2), `docs/EDITOR.md` §13, `docs/ROADMAP.md`, `CHANGELOG.md`, este arquivo, os `CONTRACT.md` (respostas) | documentação | — | — |

**Registro das APIs da onda 1** (pedido de cada tarefa; o contrato detalhado mora no `CONTRACT.md` dela):
- **L01** (`editor/CONTRACT.md`, topo "Estado (18/10/2026, W13)" e seção L01): `EditorDoc.data`/`files`, `DocChanges.data/
  files/removedFiles`, `requireTable`/`requireScript`, `data.setTable`/`data.setCell`/`script.write`/`script.delete`,
  `loadTables`/`listScripts`/`loadScripts`, `MAX_SCRIPT_BYTES`; `F6_ON_DISK`/`f6RefusedMessage`/`f6FieldNames`/
  `f6FieldsOf{Slide,Project,SlideKey,ObjectKey,ChapterKey}`; `VIEW_MODES` (`ViewState.mode` → `ViewModeId`),
  `PREVIEW_HOOKS`, `usePreviewGame()`/`previewGame()`; `UiCommand.keywords`/`RibbonControlDef.keywords`; IDs planejados
  da F6 (`F6_PLANNED_COMMAND_IDS`/`F6_PLANNED_CONTROL_IDS`), `RibbonTabId` + `component`; `syncSectionCopiesAt`,
  `projectRefsTo`, `HUD_SLIDE_LOCKED`, `hudSlideSelected`, `openHudDelete`; `INTERNAL_TEXT` ampliado; a rota `fs/` com
  `scripts/**`, `dev/scripts-route.ts` (exemplo vazio). O Pedido 2 da M1 (`withFolderColorBake`) aplicado pela L01.
- **L02** (`runtime/CONTRACT.md`, `render/CONTRACT.md`, seções L02): `core/logic.ts` (pontos de avaliação, mudanças por
  diferença, cascata `RUNTIME_CONFIG.watchCascadeLimit` 8, temporizadores, `showWhen`/`Advance.when`, `slideTime()`),
  HUD (`RUNTIME_CONFIG.hudZIndex` 10 / `pauseZIndex` 20, `hudVisibleOn`, `AttachInputOptions.hud`), render `meter`/
  `imageExpr`/`renderSlide(…, { overlay })`, `GameOptions.scripts: ScriptLoader`, `ScriptApi`/`ScriptFactory`/
  `ScriptFunction`, `GameModule.mountBeforeTransition?`, `Game.evaluate`/`Game.reloadScripts`, `GameEvent 'log'.source`
  e `'trigger'`, `ActionHost.runScript(…, signal?)`, `ScriptStoppedError`/`guardScriptApi`; G1/G2 da R1.
- **L03** (`verify/CONTRACT.md`, seção L03): 17 códigos (`VERIFY_CODES`), `FlowEdge.rule`/`via: 'hud'`,
  `VerifyOptions.tables`/`scriptVars`, `VERIFY_CONFIG.phoneFramePx`/`minPhoneTextPx`, `buildMapGraph`; as 17 entradas do
  `FINDING_TEXT` do editor (RATIFICADAS, como na P03).
- **L04-A** (`cli/CONTRACT.md`, seção L04-A): `cli/src/scripts.ts` (`bundleScript`, `scanModuleSyntax`, `astFacts`,
  `astFactsOf`, `embeddedFileInOutput`, `importMetaUses`, `unsafeCodeWarnings`, `checkScriptModuleIds`,
  `SCRIPT_BUNDLE_LIMITS` — conferência num `worker_thread` de pilha grande, FALHA FECHADA, `maxDepth` 300, `maxChars` 1
  MiB, `envPrefix` impossível, saída sem comentários), `cli/src/csp.ts` (`PLAYER_CSP`), `ENGINE_ACCEPT` na CLI,
  contagens da F6 no `novelo report`; ganchos 2 e 3 da R1 no player.
- **L05** (`editor/CONTRACT.md`, seção L05): `data.*` (`createTable`, `deleteTable`, `renameTable`, `setDescription`,
  `setCells`, `insertRows`, `deleteRows`, `moveRows`, `addColumn`, `deleteColumn`, `renameColumn`, `moveColumn`,
  `setColumnType`, `setKeyField`, `paste`), `useTable`/`ensureTables`, `tableView`/`refCatalog`, `tableUses`/
  `MODULE_TABLES`, `variableUses` (`VariableUse.chapter/layout/module/moduleTitle/configKey/label/explicit`, `where:
  'module.config'`), `variableUseCounts`, `rewriteDocExprSites`, `usePlace`, `UpdateVariableArgs.itemTable`,
  `MODULE_VARS`, `renameVariable` escrevendo a config dos minigames, `DataGrid` (`GridCommit` `{ row }`, `lightCells`,
  `refocusKey`/`queueGridFocus`, `KeyAction.rowStep`, `followRow`), `ORDER_NOT_KEPT`, `decodeText`. **O pedido da L00
  à L05 (o contorno `meter` em `variables.ts`) está FEITO.**
- **L06** (`editor/CONTRACT.md`, seção L06, "Marco 1"): `ConditionField`, `ItemPicker`/`items.ts`, `RuleList`,
  `ActionList` com Se/Senão em blocos, `phrases.ts`, `logic.*` (`setObjectConditions`, `setSlideConditions`,
  `setAdvanceTarget`, `setSlideRules`, `setChapterRules`, `setSlideModule`), `advanceTimerOf`/`keepAsRules`, os selos
  (`slideLogicBadge`), o F2 da prévia (`debug.preview.ts`), `game.slideModule`, `logic.objectConditions`, a ponte
  `actions/rewrite.ts` e `logic/macros.ts` (o `src/code/exports.ts` da L10 por `import.meta.glob`).

**Portão GLOBAL** (19/10/2026; máquina com a W14 (F7) em correção final; logs em `local/.cache/w13/ONCALL1/`): **VERDE**
— `npm run typecheck` **27/27 ok**; `npx vitest run` (15h41–16h01, 19,6 min) **379 arquivos verdes + 3 pulados (os
opt-in) / 5.536 testes verdes, 21 pulados, 2 `todo`, 0 vermelhos, 0 "Unhandled"** (inclui o `player-e2e`, o
`runtime-e2e` e o `fidelity-e2e` no Edge, o `e2e-logic` novo do player e o T10 com a nova tentativa); `npm run lint`
**ok**. Depois do portão: G15 aplicado → projeto `cli` 14 arquivos / 188 testes verdes. Edge (build de produção):
`e2e/L01-skeleton.ts` **0 problema** (as 12 abas a 1280 × 650 e 1366 × 768 sem transbordo nem grupo recolhido — com o
G5 na aba Jogo); `e2e/L05-data.ts` com a chave LIGADA: **(d) "Preço: 777" na prévia sem salvar — OK**, salvar depois
de colar/importar grava (com `columns`), 1 item fora: (c) CPU por quadro rolando p95 17,2 ms (≤ 16) com o laço de
CONTROLE parado em p95 17,3 ms — a carga da máquina, não a grade (nada da grade mudou).

### W13 onda 2 — F6: fim da onda 2 (arquiteto da F6 de plantão, 21/10/2026)

A **onda 2 da F6 está FECHADA** (PLANO_F6 §2): L04-B, L07, L08, L09 e L10 com implementação, verificação independente e
correção final (`local/.cache/w13/*.finalfix.json`). Este plantão decidiu os pedidos pendentes das cinco (tabela
"Pedidos da W13 onda 2" abaixo) e aplicou os que caem em arquivos do arquiteto ou de donos ENCERRADOS — inclusive o
**bloqueador da L08** (o véu da pausa do player sobre o HUD: sem ele a F6 não podia publicar jogo com HUD), a regra do
service worker para os scripts (reabrir SEM rede um capítulo baixado joga o minigame de script), o nome do local no
slot (`SaveAction.label`), a regra "um toque não vale para dois slides" (V08 (4)) e o G14 da F7 com a **nova linha de
base dos 3 sites** em `local/dist`. Nada de `novelo/2`; `SAVE_FORMAT_VERSION` 1; o formato NÃO mudou (continua
congelado enquanto a F7 roda — G4/G13 e a função `left()` vão juntos para a próxima abertura). A guarda do FORMATO
continua `refuse` por padrão (vira `accept` na L11). Retomada depois do limite de uso: não havia `ONCALL.onda2.json`
nem trabalho parcial deste plantão na árvore (conferido pelas datas dos arquivos do arquiteto); nenhuma tarefa da F7
(W12/B1/D2) estava rodando (0 processo `node` do projeto às 11h50).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-21 | arquiteto da F6 (Pedido 1 da L08 — BLOQUEADOR; donos L02/L04-B encerrados) | `runtime/src/dom/game-runtime.ts` (montagem do HUD), `player/src/style.css`, `runtime/test/dom-hud.test.ts`, `player/test/{player,e2e-logic}.test.ts` | a raiz do HUD do capítulo ganha `data-nv-hud`; regra NOVA `.nvp-root .nv-slide.nv-overlay[data-nv-hud]::before { content: none }` (vence as 2 do véu pela especificidade) — o HUD não escurece nem desfoca o jogo por baixo | o player COMO ESTÁ punha o véu da pausa (`rgba(0,0,0,.5)` + `blur(4px)`) por baixo do HUD em todo slide (critério (h) da L08: diff cru 0,9493); com o CSS da L08 injetado, palco 0,27 % / miniatura 0,46 % | sim. **Desvio do patch da L08** (`pedido1-hud-veil.patch`): no lugar de `:not([data-nv-hud])` nos 2 seletores, uma regra a mais — o mesmo efeito, e os 2 testes que conferem o véu da PAUSA (`player.test.ts`, `e2e-system.test.ts`, que casam `.nv-overlay::before`) continuam valendo sem mudar |
| 2026-10-21 | arquiteto da F6 (Pedido 1 da L04-B; configs) | `player/vite.config.ts`, `player/src/scripts.ts` (`SW_SERVES_PROJECT_SCRIPTS = true`), `player/test/scripts.test.ts`, `cli/test/build-scripts-play-edge.test.ts` | o `novelo-game-data` (NetworkFirst) passa a servir também `game/scripts/<id>.js`: `/\/game\/(?:.*\.(?:json\|css)\|scripts\/[^/]+\.js)$/`; o fim do "Baixar capítulo" volta a dizer "dá para jogar sem internet" também com minigame de script; o teste do player cobra a constante pelo `urlPattern` (não por um comentário) e que a regra é a do cache de DADOS; o (f) do Edge EXIGE o minigame ao reabrir sem rede (só aceita o cartão com outro bundle do player — `NOVELO_L04B_PLAYER_DIST`) | reabrir SEM rede um capítulo baixado = o cartão "Não deu para carregar" (a chave do Cache Storage é o endereço `?v=<builtAt>`, o mesmo da 1ª tentativa — sem `ignoreSearch`) | sim; medido no Edge com o site CONSTRUÍDO: `(f) reaberto sem rede: {"swServesScripts":true}` e o minigame RODA (6/6 do arquivo) |
| 2026-10-21 | arquiteto da F6 (Pedido 1 da L07; donos L02/L04 encerrados) | `runtime/src/core/actions.ts` (`ActionHost.save(slot, label?)`, `case 'save'`), `runtime/src/core/save.ts` (`snapshotSave(…, place?)`), `runtime/src/dom/game-runtime.ts` (`saveFromAction`, `save(slot)`, `menuSavePlace`), `player/src/ui.ts` (`saveLabel`), `player/test/save-place.test.ts` (NOVO) | `SaveAction.label` (modelo `{…}` interpolado na hora do toque) vira o `SaveData.label` — o NOME DO LOCAL no slot ("Parque") no lugar da seção; `save { label }` SEM slot guarda o nome para o slot que o jogador escolher no seletor (a tela de slots do player e a prévia chamam `Game.save(slot)` — nada muda nelas); fechar o seletor/a pausa esquece (`closePause`); um menu aberto por outra ação não herda o nome; autosave nunca leva. A lista de saves do PLAYER (`saveLabel`, W7) relia a seção do projeto e ignorava o rótulo gravado: agora o rótulo que NÃO é o padrão do runtime (título da seção, ou do capítulo) vale como nome do local ("Episódio 1 · Parque"); custo aceito: um save de uma seção RENOMEADA depois mostra o nome antigo | critério (e) da L07 ("o slot mostra o nome do local") — o dado gravado já estava certo, o runtime ignorava | sim (parâmetros opcionais; FORMATO §5.9.8 já dizia isso; save sem `label` = o de antes) |
| 2026-10-21 | arquiteto da F6 (Pedido 2 da L04-B — V08 (4), decisão 7 da L04-B; dono L02 encerrado) | `runtime/src/dom/browser.ts` (`Gesture.startView`), `runtime/src/dom/game-runtime.ts` (`processInput`), `runtime/src/core/input.ts` (doc), `runtime/test/dom-runtime.test.ts` (o caso da transição, renomeado) | **um toque NÃO vale para dois slides**: (1) o toque/`confirm` DURANTE a transição de entrada a COMPLETA na hora (`transitionAbort`) e não conta para o slide novo (como o 1º toque na máquina de escrever — DECISOES #8); (2) o gesto que DESCEU na transição e subiu depois dela não vira clique — `Gesture.startView` (a visão em que o dedo desceu, nunca muda); antes o `Gesture.view` já tinha passado ao slide novo pelo laço do hover (`evaluateHover`, "trocou de slide") e o clique saía | reproduzido ANTES do conserto pelo teste novo (o 2º caso avançava para o slide seguinte: `expected 'demo.s3' to be 'demo.s2'`); é o "toque duplo no fim pula a tela final" da V08 | comportamento novo (decidido pela L04-B com o padrão da V08): a transição fica mais curta para quem toca; nada que antes contava deixa de contar, menos o toque que caía em DOIS slides |
| 2026-10-21 | arquiteto da F6 (Pedido 3 da L10; dono L02 encerrado) | `runtime/src/dom/module-host.ts` (`ModuleHostEnv.log(…, error?)`), `runtime/src/dom/game-runtime.ts` (`moduleEnv`) | a falha de um minigame de SCRIPT (`onEnter`/`onTick`/timer/animação/`onExit`) sai no registro com a POSIÇÃO no script (`scriptErrorPosition`: `{ script, line, column }`), como o `runScript` já fazia | o Console do editor (L10) punha só o arquivo nesses erros (contorno: embrulho no carregador da prévia) | sim (parâmetro opcional; módulo da engine continua sem `source`) |
| 2026-10-21 | arquiteto da F6 (Pedido 2 da L07; dono L06 encerrado) | `editor/src/commands-ui/game.commands.ts` (`game.choices`) | **Escolhas** sem objetos selecionados num slide SEM escolhas abre o formulário da Escolha ("Criar escolha…", `openNewComponent(env, CHOICE_TYPE)`); com objetos selecionados, o de sempre | PLANO_F6 L07: "o comando Escolhas de hoje, num slide sem botões, oferece Criar escolha…" | sim |
| 2026-10-21 | arquiteto da F6 (Pedido 5 da L08; L01 = este plantão) | `editor/src/commands-ui/thumbnails.commands.ts` (`slide.new`, `newSlidePlace`) | **Novo Slide** (Ctrl+M, Enter nas miniaturas, botão) com o slide do HUD do capítulo ativo (Editar HUD) entra DEPOIS do último slide da história (`slideAfterForNew` da L08 — a mesma regra dos slides novos de Mochila/Loja/Deck); fora do HUD, depois do ativo | o slide novo caía na seção OCULTA do HUD (a L08 só avisava depois, com "Levar para a história"); o vigia da L08 continua como rede de segurança (ex.: "Novo Slide ▾ › Slide com o layout", da V05) | sim |
| 2026-10-21 | arquiteto da F6 (Pedido 3 da L09; L01 = este plantão) | `editor/src/commands-ui/shortcuts.ts` (`isTaskViewMode`, `TASK_MODE_HIDDEN_SCOPES`) | num MODO DE EXIBIÇÃO de tarefa (`view.mode` ≠ `normal`/`sorter` — o Mapa do Jogo), os atalhos de escopo `slides`/`canvas`/`textEdit` não rodam (as miniaturas e o palco estão escondidos atrás do modo); prévia e janela modal seguem as regras de antes | o Mapa é só visão (pergunta 11) e o Delete/Ctrl+D/Tab chegavam ao palco escondido; a L09 tinha o contorno (ouvinte de captura com a lista branca `mapKeyVerdict`) — ele CONTINUA, porque os comandos de escopo `app` que agem na seleção (Ctrl+X/C/V/A) não têm escopo para a guarda ver | sim (fora de um modo de tarefa, nada muda) |
| 2026-10-21 | arquiteto da F6 (Pedido 5 da L09, opcional; L01 = este plantão) | `editor/src/app/view-modes.overlay.tsx` (`NORMAL_AREA_COVERED_CSS`) | com um modo de exibição de tarefa desenhado, as miniaturas, o palco e o painel de tarefas por baixo dele ficam `visibility: hidden` (um `<style>` dentro do modo — o precedente do Pincel de Formatação): o DOM continua em dia ("o slide ativo na faixa e no palco") e as medidas do `useMainArea` também; nada é pintado, focado ou tocado por baixo | a GPU pintava o Normal escondido a cada clique no Mapa (hipótese da L09); medido: os quadros lentos do SUB sumiram, o (c) não fecha só com isso (tabela de Pedidos) | sim (fora de um modo de tarefa, nada muda; a Classificação de Slides não passa por aqui) |
| 2026-10-21 | arquiteto da F6 (dono L02 encerrado; correção mínima de integração, como a do T10 na onda 1) | `runtime/test/e2e-logic.test.ts` ((b) e (h)), `runtime/test/e2e-logic/main.ts` (`fired()`) | os dois casos de TEMPORIZADOR no Edge passam a medir o critério da L02 (b) — "`afterMs` ± 1 quadro no RELÓGIO DO JOGO" — pelo `slideTime()` no instante do disparo (o ajudante da página guarda cada temporizador de slide que disparou); a barra do QTE é comparada com o `slideTime()` do MESMO quadro; a parede fica como sanidade larga (< `afterMs` + 400 ms no (b), + 1 s no QTE) | o portão global da onda 2 ficou vermelho SÓ neste arquivo (`expected 3362 to be less than 3200`); A/B: com as mudanças do runtime deste plantão DESLIGADAS, 6 de 12 rodadas do arquivo vermelhas pelo mesmo motivo (3218/3359 ms, barra 0,553/0,556, "Após 1 s" em 1.178/1.184 ms) — a parede somava a entrada e a saída do slide e as esperas de quadro do Edge sem tela; com o relógio do jogo, 7 de 8 verdes (o vermelho que sobrou é o do HUD, abaixo) | testes (o critério não muda; ficou o que ele diz) |
| 2026-10-21 | arquiteto da F6 (gancho G14 do PLANO_F7 §2.2, trecho F — dono L04-A fechado) | `cli/src/config.ts` (`PUBLISH_CONFIG.altFileName`), `cli/src/commands/build.ts` (`publishReplacer`, `publishedProject`), `cli/test/publish-alt.test.ts` (NOVO) | o `alt` que é só NOME de arquivo de mídia (`imagem3.png` — o PowerPoint grava o nome da imagem inserida) sai dos pedaços e dos objetos dos layouts publicados; descrição de verdade fica | F7 L1 4 (privacidade do site publicado) | sim para o jogo (o player só usa o `alt` como `aria-label`); **muda os pedaços publicados** do SUB (17 de 58) e do JANTAR (21 de 21) — por isso entrou junto com a nova linha de base (abaixo) |
| 2026-10-21 | arquiteto da F6 (PLANO_F7 §2.1 — a linha de base dos sites) | `local/dist/{salve,jantar,subteste}` (privado), `local/.cache/w13/ONCALL2/baseline.json` | os 3 sites REFEITOS com `novelo build <id>` (o de sempre, sem `--site-url`): Salve 33 s (o bundle do player gerado de novo: o `vite.config.ts` e o `style.css` mudaram), JANTAR 4 s, SUB 6 s; comparado com a linha de base do B1 (`local/.cache/w13/b1/baseline.json`): **`game/**` igual menos os pedaços com `alt` de arquivo** (Salve 0, JANTAR 21, SUB 17 pedaços com outro hash — mesmo número de arquivos) e o `build.json`; fora de `game/`, só o player (`index.html`, `sw.js`, `assets/*`). `alt` com nome de arquivo nos pedaços publicados: **1.551 → 0** (JANTAR 1.087, SUB 464, Salve 0) | o `cli/test/build-f5.test.ts` (P04, "pedaços byte a byte iguais aos do site da linha de base") compara com `local/dist` | verde: o P04 dos 3 jogos e o (f) do Edge com o site reconstruído |
| 2026-10-21 | arquiteto da F6 | `docs/PLANO_F6.md` (§0, §2 — situação e "Entrada da L11"), `docs/PLANO_F7.md` §2.2 (G3/G14/G16), `docs/ARQUITETURA.md` §7 (registros da L04-B e da onda 2), `docs/ROADMAP.md`, `docs/EDITOR.md` §13, `CHANGELOG.md`, este arquivo, os `CONTRACT.md` (respostas) | documentação | — | — |

**Varredura de privacidade dos 3 sites** (`node tools/privacy/src/cli.ts sites`, 21/10 12h13; relatório em
`local/.cache/privacy/sites-2026-10-21.md`): classe A que bloqueia — **JANTAR 0** (era 44 na de 18/10, antes do B1 e do
G14), **Salve 6** (era 56), **SUB 74** (era 193), classe B 0. Os que ficam são todos do tipo `file` e NÃO são nomes de
arquivo: palavras do CONTEÚDO que coincidem com o radical de um arquivo do jogo (falas, nomes de cartas na tabela
`cartas`/`inimigos`, uma descrição de imagem copiada da web) — o critério do G14 ("classe A `file` 0") não fecha só
pelo build. **ENCAMINHADO à L1/AC1 da F7** (dona da varredura): ou a regra do `file` deixa de casar o radical em texto
corrido/tabelas de conteúdo, ou entradas da allowlist aceitas pelo Erick (como as da DECISOES #22).

**Registro das APIs da onda 2** (pedido 3 da L04-B e de cada tarefa; o contrato detalhado mora no `CONTRACT.md` dela):
- **L04-B** (`player/CONTRACT.md` e `cli/CONTRACT.md`, seções L04-B): `PlayerDeps.importScript` e `scriptRetryMs`;
  `PlayerScripts` (`preload { retryFailed }`, `takeStale`, `loadFailed`, `status`), `scriptUrl` (`?v=<builtAt>`,
  `&r=<n>`), `SCRIPT_RETRY_MS`, `SCRIPT_FILE_RE`, `isNetworkImportError`, `SW_SERVES_PROJECT_SCRIPTS`;
  `ChapterPlan.scripts` e `collectDynamicAssetIds(slide, project)` no "Baixar capítulo"; o 3º parâmetro opcional de
  `PlayerScreens.challenge(card, signal, why?)` com `CARD_SCRIPT_FAILED_TEXT`/`CARD_NOT_YET_TEXT`;
  `OFFLINE_DONE_TEXT`/`OFFLINE_DONE_SCRIPTS_TEXT`; a CSP no `player/index.html`; a rota `/<token>/__live.js` do "Jogar
  no Celular" (`LIVE_RELOAD_FILE`, `liveReloadTag`); `withPlayerCspFirst` (CSP da prévia da CLI); `assets/src/plan.ts`
  com o objeto de `imageExpr` e o `setImage {assetExpr}` das Regras do Capítulo; o **G3 da R1 FEITO** (a fonte com
  versões no `app.ts`). Todas aditivas.
- **L07** (`editor/CONTRACT.md`, seção L07): o framework `ComponentDef<V>`/`defineComponent` (`form/def.ts`),
  `ComponentContext`/`ComponentOutput` (`kiosk`, `warnings`), `components.apply` (com `mergeText`), a galeria
  `insert.component`, a guia contextual Componente (`component.edit`/`component.convert`), `openNewComponent`, os 6
  componentes (Escolha, Teclado de senha, Campo de Texto, Contador, Ponto de save, Game over), `TOUCH_PX_PER_PT`/
  `MIN_TARGET_PT`, `colorName`, `freeSpot`.
- **L08** (seção L08): `hud.*` (`createHud`, `setSlidesHud`, `moveLayoutObjectsToHud`), `StateTable.fields` +
  `mergeStateTable`, `StateExtras.listMax`, `slideAfterForNew`, a camada do HUD no palco (`canvas/layers/hud.tsx`) e nas
  miniaturas (`hud.strip.tsx`), `watchHudSectionSlides`/`watchLayoutCounters`, Barra/Temporizador/Inventário/Deck/Loja
  (esquema de Deck/Loja conferido contra os `*_DEFAULTS` — o `BuiltinModule.form` continua ADIADO).
- **L09** (seção L09): o modo `map` pelo `VIEW_MODES`, o Worker do mapa (`map.worker.ts`), `mapKeyVerdict`/
  `MAP_APP_COMMANDS`, `view.ext.map.firstDrawMs`, `overlaps`.
- **L10** (seção L10): `src/code/**` (Editor de Scripts com CodeMirror 6, `drafts.ts`, `live.ts`
  `applyExternalChanges`/`requestAuthorScripts`, `exports.ts` `listScriptExports`/`scriptOutcomes`/
  `setMissingScriptsHandler`, lints pt-BR, confiança `trust.ts` `isProjectTrusted`/`trustQuestionNeeded`/
  `requestTrustQuestion`), `dev/scripts-route.ts`, o Console (`preview/console*`), a mensagem `options` (`tables`,
  `scriptVars`) no protocolo do Worker do Verificar (`src/verify/{protocol,engine,runner}.ts` — desvio RATIFICADO).

**Portão GLOBAL** (21/10/2026; máquina LIVRE — nenhum outro agente rodando; logs em `local/.cache/w13/ONCALL2/`):
`npm run typecheck` **27/27 ok** (3 rodadas, a última depois de todas as mudanças); `npm run lint` **ok** (2 rodadas);
`npx vitest run` (12h25–12h38, 809 s) **406 arquivos verdes + 3 pulados (os opt-in) / 5.803 testes verdes, 21
pulados, 2 `todo`, 1 vermelho** — o `runtime-e2e` `e2e-logic.test.ts` (h) (`expected 3362 to be less than 3200`):
frágil PRÉ-EXISTENTE (A/B acima: 6 de 12 rodadas vermelhas com as mudanças deste plantão desligadas), consertado pelo
relógio do jogo (tabela de mudanças); o que sobra no arquivo é o (d) Android (1º toque, pré-existente — tabela de
Pedidos). Depois das últimas mudanças (o `saveLabel` do player e os testes do runtime), os projetos tocados de novo:
`player` + `player-e2e` + `runtime` + `runtime-e2e` + `cli` **70 arquivos verdes + 2 pulados / 787 testes verdes, 1
vermelho** — `player/test/e2e-f7-version.test.ts` (c) (R1 da **F7**, arquivo da W12: a mensagem do `file://` ainda
não visível aos 2.000 ms; sozinho 2 de 3 verdes; verde no portão global das 12h25) — **não bloqueia** (F7 em andamento;
registrado à R1). Edge (build de produção): `e2e/L08-hud.ts` **53 ok, 0 problema** (o (h) "o player NÃO põe o véu da
pausa no HUD" ok; palco = player 0,27 %, miniatura = player 0,46 %); `e2e/L07-components.ts` **0 problema, 0
pendência** ("Slot 1 Parque · …" no PC e no Android); `e2e/L09-map.ts --skip-weight` 3 itens — o (c), acima;
`cli/test/build-scripts-play-edge.test.ts` (f) **reabrir sem rede = o minigame** (`swServesScripts: true`); o P04 do
`cli/test/build-f5.test.ts` verde contra a NOVA linha de base dos 3 sites.

### W13 — F6: fechamento (arquiteto da F6 de plantão, 21/10/2026)

A **onda 3 da F6 terminou**: a **L11** (aceitação) está FEITA, com verificação independente (`needs_fixes`: 3 majors + 3
minors — `local/.cache/w13/L11.verify.json`) e correção final (`L11.finalfix.json`: os 3 majors e os minors corrigidos
ou com dono; o que a L11 provou e mediu: `packages/editor/CONTRACT.md`, seção L11). O arquiteto da F6 de plantão
conferiu no código a saída da guarda que a L11 fez no formato, **ratificou** os arquivos que a L11 tocou fora da
matriz, fechou a guarda com um teste de contrato do REPOSITÓRIO inteiro (`format/test/f6-close.test.ts`), decidiu os
pedidos (tabela "Pedidos da W13 — fechamento da F6", abaixo) e rodou o portão GLOBAL (números no fim desta seção).
**A F6 está FEITA no que é automatizável**; o que falta é MANUAL (o T0 e o teste com pessoas — o critério do amigo
continua ABERTO —, o Android de verdade, o roteiro do VS Code, a migração do JANTAR dele — `docs/TESTE_COM_PESSOAS.md`
§9). **Nenhum save, perfil ou versão muda** (`novelo/1`, `SAVE_FORMAT_VERSION` 1, `PROFILE_FORMAT_VERSION` igual); os 3
jogos importados continuam sem campo da F6 (o `game/**` dos 3 sites igual byte a byte à linha de base G14 — conferido
pela verificação da L11). Retomada depois do limite de uso: não havia `CLOSE.f6.json` nem trabalho parcial deste
plantão na árvore; nenhum processo `node`/Edge do projeto rodando (19h).

**Pacotes LIBERADOS pela F6** (nenhuma tarefa da F6 continua aberta): `packages/format` volta ao arquiteto do formato de
plantão (a próxima abertura é a do **AC1 da F7**, com `ModuleDecl.id` de script, `left()`, G4 e G13 — "Pedidos" abaixo);
`runtime`/`render` (L02), `verify` (L03), `player` e os trechos da `cli`/`assets` (L04), e no editor as pastas das
L05–L11 (`src/{data,logic,actions,components,hud,map,code}/**`, `src/panes/{variables,data,actions}/**`,
`src/canvas/layers/{logic,hud}.tsx`, `src/doc/commands/{variables,data,actions,logic,components,hud}.ts`,
`src/commands-ui/{data,game,logic,components,hud,map,code}.commands.ts`, `src/preview/{scripts,console}*`,
`dev/scripts-route.ts`, `e2e/{L05,L06,L07,L08,L09,L10,L11}-*.ts`, `test/{l11-*,code*,map*,hud*,components*,logic*}`) —
voltam ao arquiteto do editor. A F7 (W12 e B1/D2) segue sem esperar nada da F6.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-21 | L11 (registrado; item 1 da "Entrada da L11" — PLANO_F6 regra 4) | `format/src/validate/index.ts` (`refusesF6`), `format/src/game-functions.ts` e `format/src/types/slide.ts` (comentários), `format/test/f6.test.ts`, `docs/FORMATO.md` §5.9/§5.9.9 | **a guarda da F6 sai**: o padrão de `ValidationOptions.f6` passa a `accept` em `validateProject`, `validateSectionFile`, `validateSlide` e nos 3 `assertValid*` (`refusesF6 = opts.f6 === 'refuse'`, como o `refusesF5` da W9); a guarda só liga com `{ f6: 'refuse' }` EXPLÍCITO, com a MESMA mensagem ("este projeto usa a lógica da F6 (…) — atualize o Novelo"); `ENGINE_ACCEPT` continua a constante de quem joga/edita/constrói | todo consumidor da engine joga a lógica desde a onda 2 (runtime/prévia, player, CLI, verificador, editor; o importador aceita a F6 de um patch do editor — `IMPORT_GUARD`); manter `refuse` por padrão obrigaria toda ferramenta nova (F7) a lembrar da constante para ler um projeto comum do editor | sim para todo dado (só aceita mais). Quem chamava SEM opção passa a aceitar a F6 — conferidos todos os lugares de produção pela varredura NOVA (linha abaixo): `cli/src/config.ts` (corrigido pela L11, abaixo), `tools/fidelity/src/run.ts` (corrigido aqui), `editor/dev/import-route.ts` (I2) e `runtime/src/dom/version-recovery.ts` (R1) — os dois da F7 aceitavam a F6 sem a constante (pedidos). Player/CLI construídos antes da F6 continuam recusando (levam o validador antigo) |
| 2026-10-21 | L11 (trecho da guarda da L04, encerrada) | `cli/src/config.ts` (`loadProjectDir`) | `f5: 'refuse'` EXPLÍCITO → `{ f5: 'refuse', f6: 'refuse' }` (o "comportamento de antes da P04" recusa as duas); o padrão é `ENGINE_ACCEPT` | sem isso a opção `refuse` da CLI deixaria passar a F6 | sim (`cli/test/build-scripts.test.ts` confere) |
| 2026-10-21 | L11 (dono L02 encerrado) | `runtime/test/dom-logic-fixture.test.ts` | o caso da guarda: recusa com `{ f6: 'refuse' }`, aceita sem opção | o portão global da L11 acusou (o teste conferia o padrão antigo) | testes |
| 2026-10-21 | arquiteto da F6 (fechamento) | `format/test/f6-close.test.ts` (NOVO) | **teste do fechamento**: (1) os 6 pontos de entrada com guarda aceitam a fixture `logic` SEM opção, igual a `ENGINE_ACCEPT` (os `assertValid*` devolvem o mesmo); (2) `{ f6: 'refuse' }` explícito recusa nos 6 com a frase; (3) as guardas da F5 e da F6 são independentes (fixtures `logic` e `vn`); (4) **VARREDURA DO REPOSITÓRIO** (código de produção de `packages/*/{src,dev,templates,launcher}` e `tools/*/src`, fora o formato): toda chamada de validador com guarda passa `ENGINE_ACCEPT` ou uma guarda DERIVADA dela e declarada como tal (`IMPORT_GUARD` do importador, `guard` da CLI — a declaração é conferida); os 13 lugares da PLANO_F6 §1.1 continuam com ela; nenhum literal que ACEITA a F6 (`f6: 'accept'` como valor) fora do formato; `PENDING` com os 2 da F7 (o teste não falha quando forem corrigidos); o teste do teste | a varredura `f6-guard-sweep` do editor só olhava o editor: a da fidelidade e a do R1 tinham escapado (achadas por esta). Com a guarda em `accept`, esquecer a constante não quebra nada HOJE — mas a próxima fase que mudar o padrão precisa de UMA linha só, e de todo lugar seguindo | testes |
| 2026-10-21 | arquiteto da F6 (fechamento; dono P04/fidelidade encerrado) | `tools/fidelity/src/run.ts` (`loadProjectFolder`) | `validateProject(…, ENGINE_ACCEPT)` e `validateSectionFile(…, ENGINE_ACCEPT)` (eram sem opção e `{ f5: 'accept' }`) | achado pela varredura nova; a ferramenta de fidelidade lê projetos gravados pelo editor | sim (com o padrão em `accept`, o mesmo resultado; `fidelity` 44/44) |
| 2026-10-21 | arquiteto da F6 (fechamento; L01 = este plantão) | `editor/test/f6-guard-sweep.test.ts` (só o cabeçalho) | o comentário dizia o HUD de exemplo "LIGADO desde a L11" — ele está DESLIGADO (decisão 2 da L11); aponta a varredura do repositório no formato | documentação do teste | — |
| 2026-10-21 | L11 (arquivos fora da matriz — **RATIFICADOS**; tabela "Mudanças fora do dono" da seção L11 do `editor/CONTRACT.md`) | `editor/dev/preview-route.ts`, `src/preview/{phone,phone-protocol}.ts`, `src/preview/PhonePanel.tsx` | **"Jogar no Celular" com os scripts do projeto** (Pedido 4 da L04-B): o editor manda o TEXTO dos scripts só com a confiança do navegador; o servidor empacota pelo empacotador SEGURO da CLI (`bundleScript` + `checkScriptModuleIds`) numa pasta temporária só com eles e serve `game/scripts/<id>.js` da memória — nunca lê `scripts/` do disco para o celular | pré-requisito do L11 (d) no Android; o `push` exige a escrita confiável do despachante | sim (sem o envio, o manifesto sai sem `scripts` — o cartão, como antes); `test/l11-phone-scripts.test.ts` (com `postcss.config.mjs`/`vite.config.*` em `scripts/` que NÃO rodam) |
| 2026-10-21 | L11 (RATIFICADO) | `editor/src/preview/PreviewWindow.tsx`, `src/code/{view.ts,ScriptsWindow.tsx}` | a prévia ENCOLHE com o Editor de Scripts encaixado (`scriptsDocked`/`SCRIPTS_DOCK_WIDTH`) | achado 1 da revisão adversarial (f): o "Fechar", o "Fogo" e a metade direita do jogo ficavam atrás do código | sim |
| 2026-10-21 | L11 (RATIFICADO) | `editor/dev/scripts-route.ts` | temporário ÚNICO na gravação dos tipos; o mesmo texto já no lugar não é erro | achado 2 da (f): dois "gravar os tipos" simultâneos davam HTTP 500 | sim (`test/l11-scripts-types.test.ts`: 8 simultâneos, antes 5 × 500 — A/B —, agora 8 × 200) |
| 2026-10-21 | L11 (RATIFICADO) | `editor/src/commands-ui/thumbnails.commands.ts` (`slide.toggleHidden`), `src/commands-ui/logic.commands.ts` (`game.slideRules`) | `keywords`: "esconder slide", "pular slide" no Ocultar Slide; "tempo", "contagem", "qte", "avançar após", "avançar sozinho" no Regras do Slide… | L11 (g): cada linha da PLANO_F6 §1.2 entre os 3 primeiros (teste GERADO da tabela, 57/57) | sim |
| 2026-10-21 | L11 (RATIFICADO — decisão 2 da L11) | `editor/src/hud/example.ts` (`NOVELA_VISUAL_HUD = false`), `test/{hud-search-template,layouts-templates,f6-guard-sweep}.test.ts` | o HUD de exemplo do "Novela visual" LIGADO, medido e DESLIGADO de novo; os testes dos modelos valem nos dois estados | ligado, o placar e a barra ficam por cima de TODA fala de uma novela visual e os roteiros do E14 (que leem o texto do palco) quebravam (from-scratch 4 checagens, portable 1); o outro motivo (a 1ª variável) foi corrigido (abaixo) | sim (os modelos continuam sem campo da F6); **pergunta ao Erick** (TESTE_COM_PESSOAS §9.7, 1) |
| 2026-10-21 | L11 correção final (RATIFICADO; donos L06/L07/L08 encerrados) | `editor/src/actions/default-variable.ts` (NOVO), `actions/{catalog,context}.ts`, `actions/ActionList.tsx`, `actions/controls.overlay.tsx`, `panes/actions/ActionsPane.tsx`, `logic/{ConditionField,RuleList}.tsx`, `components/form/{kit,def}.ts`, `components/form/component.overlay.tsx`, `components/{counter,inventory,textfield}/model.ts`, `src/app/env.tsx` (`useOptionalEditorEnv`) | **a variável PADRÃO** das caixas "☑ Mudar variável"/"☑ Dar item", do "Mudar variável…"/"Se… senão"/"Dar item…" da lista, do "Definir…"/"Senão, se…"/"Quando…", das regras "Quando variáveis mudarem", do Rótulo de Variável/Campo de Texto e do Contador/Inventário/Campo de Texto = a mais RECENTE na história de desfazer (só os textos que MUDARAM em cada patch), senão a que o HUD do capítulo mostra (Contador antes da Barra), senão a 1ª; listas: a da mochila primeiro | achado 3 do verificador (major): com [Vida, Placar], "Somar 1" caía em Vida e o "Se…" nascia "Vida >= 1" | sim (sem história = a 1ª, o de antes); `test/l11-variable-default.test.ts` (9) + L06/L07/L08 no Edge |
| 2026-10-21 | L11 correção final (RATIFICADO; dono **D2 da F7** — registrar no CONTRACT dela) | `editor/src/publish/flow.ts` (passo 0 do `preparePublish`) | **o Publicar pergunta pela confiança**: projeto com scripts sem resposta → a pergunta "Este projeto tem scripts" aparece SOZINHA (a janela do Publicar sai da frente e volta) e o Publicar espera; "Não confiar" (ou a resposta guardada) = `failed` com o motivo (`PUBLISH_UNTRUSTED`), nada gravado, empacotado nem publicado; "Confiar" = segue. Vale para "Só gerar a pasta" e "Publicar agora" | achado 2 do verificador (major): a regra 3 do PLANO_F6 ("projeto sem confiança não é empacotado pelo editor") valia no editor e no celular, não no Publicar | comportamento novo só para projeto RECEBIDO com scripts (o criado no PC já é de confiança); `test/l11-publish-trust.test.ts` (3) + `e2e/L11-heli.ts` item 6 |
| 2026-10-21 | L11 (G16 do PLANO_F7 §2.2 — ENCAMINHADO pela onda 2 ao fechamento da W13) | 17 arquivos de `importer`, `cli/test`, `editor/test/io-reimport`, `modules/test` (o patch `tools/privacy/pedidos/L1-perfis-para-local.patch`, tal como foi escrito) + `importer/src/profiles/{subteste,salve}.json` APAGADOS + `local/games.json` pela `catalogAfterMove` (privado) | os perfis dos jogos saem do repositório para `local/profiles/` (PASSO 0 `profiles-sync`/`profiles-check` na hora: "estado: antes" → "estado: depois", os 3 jogos iguais) | L1 1 da F7 (privacidade: os perfis tinham nomes estruturais dos jogos — "Decisões menores" do DECISOES) | sim (`npm run gate -- importer` 27/463, `modules`+`cli` 41/506, `io-reimport` verde; cópias do antes em `local/.cache/w13/L11/*.antes-G16`) |
| 2026-10-21 | L11 | `docs/TESTE_COM_PESSOAS.md` §9 (nova), `docs/COMO_USAR.md` §7 (nova) e o passo do "Mudar variável" da §2.5, `editor/CONTRACT.md` seção L11 | documentação | — | — |
| 2026-10-21 | arquiteto da F6 (fechamento) | `docs/PLANO_F6.md` (§0 "Fechamento", §2 situação), `docs/PLANO_F7.md` §2.2 (G16), `docs/ROADMAP.md` (F6), `docs/EDITOR.md` §13, `docs/ARQUITETURA.md` §7 (registro da L11), `CHANGELOG.md`, `packages/format/CONTRACT.md` (a linha da guarda e o "Fechamento da F6"), este arquivo; `local/RELATORIO_F6.md` (privado, para o Erick) | documentação | — | — |

**Registro das APIs da L11** (o contrato detalhado mora na seção L11 do `editor/CONTRACT.md`): a regra da variável
padrão (`src/actions/default-variable.ts`: `preferredVariable`, `recentVariables`, `hudVariables`, `inventoryLists`,
`ANY_VARIABLE`; `CatalogContext.prefer`, `ComponentContext.history`,
`suggestVariable(…, history)`), `useOptionalEditorEnv()` (`src/app/env.tsx`), o passo 0 do `preparePublish`
(`PUBLISH_UNTRUSTED`), o `push` com `scripts` do "Jogar no Celular" (`pushedScripts`, `bundlePhoneScripts`) e
`scriptsDocked`/`SCRIPTS_DOCK_WIDTH`. Todas aditivas.

**Portão GLOBAL do fechamento** (21/10/2026, 19h04–19h28, com o código FINAL da F6 e a máquina LIVRE — nenhum outro agente do projeto rodando; logs em `local/.cache/w13/CLOSE-f6/gate-{global,typecheck,test,lint}.log`): **VERDE em tudo, 0 vermelho** — nenhum vermelho de arquivo da F7 em andamento para registrar desta vez.
- `npm run typecheck` **27/27** configurações ok (19h04).
- `npx vitest run` (19h04–19h26, 1.332 s): **419 arquivos — 416 verdes + 3 pulados** (os opt-in) —, **5.923 testes — 5.900 verdes, 21 pulados, 2 `todo`, 0 vermelho** (inclusive os grupos do Edge: `player-e2e`, `runtime-e2e` — o `e2e-logic` (d) do 1º toque passou nesta rodada —, `fidelity-e2e`).
- `npm run lint` (Prettier do repositório) **ok** (19h28).
- Portão da tarefa: `npm run gate -- format --paths packages/format/test/f6-close.test.ts packages/format/CONTRACT.md` → **17 arquivos / 453 testes verdes, Prettier ok, "Portão da tarefa OK"** (19h28); Prettier conferido também em `tools/fidelity/src/run.ts`, `editor/test/f6-guard-sweep.test.ts` e `importer/CONTRACT.md`.
- Privacidade (`node tools/privacy/src/cli.ts scan` em cada arquivo mudado por este plantão): **0 classe A nova** — o teste novo, a fidelidade, o `format/CONTRACT.md`, o PLANO_F6, o ROADMAP, o EDITOR e a ARQUITETURA sem nenhum bloqueio; o CHANGELOG e este arquivo acusam 1 cada, em linhas ANTIGAS (já no commit `a89e8e8` — a descrição dos patches dos jogos da W7 e a seção da W7 aqui), fora do que este plantão escreveu.

### W14 — ganchos da F7 (arquiteto de plantão da F7, 19/10/2026)

Integração da PARTE SEGURA dos ganchos pedidos pela F7 (R1, U1, M1, L1, I2, A1, D1, B1, D2) enquanto a W13 roda a onda 1
da F6 e a D2. Cada pedido foi classificado em: aplicado (arquivo que o arquiteto da F7 pode editar agora), adiado
(arquivo de tarefa ATIVA da F6/D2 ou da futura L04-B — o trecho exato está no **`docs/PLANO_F7.md` §2.2**, "Ganchos da
F7 que esperam a F6", G1–G16, para a W13 aplicar quando o dono fechar), pendência da F7 sem dono ativo, ou pergunta ao
Erick. As respostas item a item estão nas seções de cada tarefa nos `CONTRACT.md` ("Respostas do arquiteto da F7 (W14)").

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-19 | arquiteto da F7 (S0 restante; pedidos U1 1, I2 1, D2 1a, L01 3, D1 9) | `editor/dev/project-server.ts` | **despachante**: `ROUTE_FILE`/`routeFileNames()`/`loadRouteFiles()` recolhem TODO `dev/*-route.ts` (hoje `deploy`, `import`, `preview`, `publish`, `scripts`, `update`; prefixo reservado ou repetido = ignorado com aviso); **nega por padrão** (todo pedido que não é GET/HEAD numa rota sem `isTrustedWrite` → 403 SEM chamar a rota; exceção só com `EditorRoute.untrustedWrites` — nenhuma); o `log` compartilhado (o das rotas também) e o `catch` genérico pelo `redact` (`@novelo/deploy/redact`) | F7_DESENHO §18; regra 12 do PLANO_F7 | sim: as rotas já conferiam `ctx.trusted`; o que muda para quem chama é só o 403 vir ANTES da rota (pedido de escrita sem a guarda a um prefixo que respondia 405/404 agora recebe 403) |
| 2026-10-19 | arquiteto da F7 (pedido 6 da A1) | `editor/dev/project-server.ts` | `SVG_CSP` (`sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'`) em toda resposta de arquivo `image/svg+xml`/`.svg` do projeto (imagem e mídia) | SVG aberto como documento não roda script nem busca nada (vale também para os `svgBlip` que o importador já grava); em `<img>` desenha igual | sim |
| 2026-10-19 | arquiteto da F7 (pedidos U1 2, L01 2, I2 1) | `editor/launcher/package.ts`, `editor/launcher/release.ts` | `entrySource()` = `updatableEntrySource(EDITOR_DIR)` (o pacote passa a ser o que se atualiza); `--init-key`/`--release` → `releaseMain` (só o Erick; nenhum agente roda); `serverRouteFiles()` = `routeFileNames()` (a MESMA lista do despachante: o pacote leva também `scripts`, `import` e `deploy`) | U1; a lista fixa de 3 rotas do `release.ts` deixava o pacote com versões sem a rota dos scripts (L01) e a da importação (I2) | sim; o `server.mjs` do pacote cresce com as rotas novas (medido no E02 abaixo) |
| 2026-10-19 | arquiteto da F7 (U1 3, I2 2–3, M1 1 e 3, A1 1) | NOVOS: `editor/src/update/update.{status,overlay,options}.tsx`, `editor/src/commands-ui/{update,import,image-tools,art-swap}.commands.ts`, `editor/src/import/import.overlay.tsx`, `editor/src/image-tools/image-tools.{overlay,format,ribbon}.tsx`, `editor/src/image-tools/image-tools.menu.ts`, `editor/src/art-swap/art-swap.{overlay.tsx,menu.ts}` | os arquivos de registro de 1 linha (+ comentário) que os pontos de extensão recolhem; `picture.removeBackground` deixa de ser planejado (o real vence); o controle `picture.cropRatio` registrado (os itens da faixa esperam: G5) | ligar a interface da U1, I2, M1 e A1 | sim (comandos/sobreposições/menus novos; IDs sem colisão — `f7-server-guard`, `commands-ui`, `import-hooks`) |
| 2026-10-19 | arquiteto da F7 (pedido 4 da I2; `src/app/backstage/**` cedido ao S0 pela §2.1 do PLANO_F7) | `editor/src/app/backstage/Backstage.tsx` | o trecho EXATO da I2: `import { ImportButton, ImportNavItems } from '../../import/backstage.tsx';`, `<ImportButton />` depois de "Abrir pasta…" e `<ImportNavItems className={styles.navItem} onClose={onClose} />` antes do Publicar | Arquivo › Abrir › **Importar do PowerPoint…**; com projeto importado, Reimportar e Relatório na coluna | sim; o plugin `e2e/F7-I2-hooks.ts` vira nada (as marcas estão no arquivo) |
| 2026-10-19 | arquiteto da F7 (consequência dos ganchos acima) | `editor/test/import-hooks.test.tsx`, `editor/test/art-swap-ui.test.tsx` | `appRegistry()`: com o gancho, o registro do app já traz `import.pptx`/`picture.betterVersionsOfImage` (antes os testes os passavam como extras — dois reais com o mesmo ID = erro); a sobreposição da A1 aparece UMA vez | os testes eram do estado "antes do gancho" | testes |
| 2026-10-19 | arquiteto da F7 (S0 — contrato das guardas) | `editor/test/f7-server-guard.test.ts` (NOVO, 12 casos) | a lista do servidor = os `*-route.ts` de `dev/`; cada um exporta ROUTE válido com prefixo único e sem exceção à guarda; pacote, versões e servidor com a MESMA lista; 4 jeitos de não ser confiável × 4 métodos × todas as rotas → 403 com espião NÃO chamado; com a guarda chega; `untrustedWrites` só a ação declarada; canário (formato conhecido + valor registrado) → `[token]` no log; rotas de verdade: escrita sem a guarda = 403 em todas, `GET update/status` = 200 `repo`, `GET import/profile/generic` = 200, SVG com a CSP | critérios (b)/(c) do S0 | testes |
| 2026-10-19 (2ª passada, 13h–14h) | arquiteto da F7 (consequência do gancho U1 3; vermelho achado pela L06 no `gate-3` dela) | `editor/src/update/update.overlay.tsx`, `editor/test/update-overlay-hook.test.tsx` (NOVO, 2 casos) | a ligação deixa de reexportar o `UPDATE_OVERLAYS` cru: `update.notes` passa a ser um invólucro que chama `model.start()` e expõe `__noveloEditor.update` ao montar (como o `UpdateDialog` fazia) e só MONTA o `UpdateDialog` com `notesOpen` — mesmos IDs e ordem | o `<Dialog open={false}>` do `UpdateDialog` sempre montado mantinha o tabster do Fluent vivo entre fechar e reabrir OUTRA janela e, no happy-dom, a janela Personagens reaberta ficava com `aria-hidden` na superfície (`characters-ui` "Fala v0: renomear…" VERMELHO também sozinho; bisseção: tirar só o `update.notes` = verde 2/2; pôr um `Dialog` fechado qualquer = vermelho 2/2; com a correção 3/3 verde). No Edge (app inteiro) não acontecia: abrir/fechar/reabrir Personagens 3× sem `aria-hidden`, antes E depois (`local/.cache/w14/reopen-{antes,depois}.json`) | sim (a janela fecha sem a animação de saída, como as outras sobreposições que só montam abertas); pedido à U1/arquiteto do editor: levar o "só monta aberta" para o `dialog.tsx` e a ligação volta a 1 linha |
| 2026-10-19 (3ª passada, 15h–16h) | arquiteto da F7 (achado major do verificador da W14; a U1 está fechada e o `e2e/F7-U1-*.ts` não tem dono ativo) | `editor/e2e/F7-U1-update.ts` | o roteiro monta o editor pelo build COMUM do `buildPortable` (com os ganchos de verdade) em vez do `buildEditorWithUpdateUi` (plugin `launcher/testing/activate-ui.ts`, que fica só para o teste `update-activation`); a meta da parte `app` numa constante (`APP_PART_MAX`, a do plano: 2 MB); a janela conferida contra o tamanho da parte (`formatMB` da própria interface — antes exigia "1,x MB"); a composição da parte (`appPart`: editor/servidor/player e os 5 maiores arquivos) no `update.json` | o critério U1 (a) não estava conferido com os ganchos ligados: o plugin trocava o editor inteiro por um build só com a ligação da U1, e a parte medida (1,72 MB em 18/10) não era a que o amigo baixa — com os ganchos é **2,21 MB** (abaixo, 3ª passada) | sim (só o roteiro; nenhum arquivo do editor muda) |
| 2026-10-19 | arquiteto da F7 (pedido 1 da R1) | `runtime/src/index.ts` | `export * from './dom/version-recovery.ts';` (só esta linha — o `runtime/src/**` é da L02) | o player poder usar `createVersionedSlideSource` (G3) | sim (nomes novos; typecheck 2/2) |
| 2026-10-19 | arquiteto da F7 (pedidos 1 e 3 do D1; D2 1b) | `deploy/src/index.ts`, `deploy/tsconfig.src.json`, `deploy/package.json` | exports NOMEADOS: `planDeploy`, `limitRefusals`, `PlanDeployInput`, `RemoteState`, `PublishedState`, `exclusionReason`, `partitionForTarget`, `citedPaths`, `parseBuildManifest`, `retainedPaths`, `KIT_FILES`, `targetHash`, `gitBlobSha`, `cloudflareAssetHash`, `listSiteFiles`, `defaultPagesUrl`; `plan.ts`/`rules.ts` na pureza; entrada `./redact` (o MESMO `src/redact.ts` do barril: o mesmo redator do processo, sem carregar o barril — ~145 ms a menos na partida do servidor) | B1/D2 usarem as regras sem o motorista; o despachante redigir sem pesar | sim. **Ratificados** (D1 2 e 11): `MIN_SECRET`, `secretVariants`, `processRedactor`, `RedactorOptions`, `MAX_SECRET_BYTES`, `DPAPI_PROTECT_SCRIPT`, `DPAPI_UNPROTECT_SCRIPT`, `ChildRecord`, `powershellEnv`, `powershellExe`, `HOST_LABEL`, `deployError`, `httpError`, `networkError`, `retryAtFrom`, `clockTime`, `HttpErrorContext`, `DEFAULT_USER_AGENT`, `ConnectInput`, `HOST_OF_KIND`, `siteUrlProblem`, as regex de `publish-file`, `externalText`, `HOST_MESSAGE_MAX`, `NETWORK_MESSAGE_MAX`; `PlanWarningCode` `publishedCopies` |
| 2026-10-19 | arquiteto da F7 (pedido 1 a/b da I1; A1 3; I2 6) | `importer/package.json`, `importer/tsconfig.src.json` (NOVO), `importer/core-globals.d.ts` (NOVO) | `exports` `./core` e `./worker`; o `tsconfig` de pureza do núcleo (ES2023, sem `@types/node`, só as 4 globais comuns ao Node ≥ 19 e ao Worker) achado pelo `scripts/typecheck.ts` | o lugar normativo da conferência que o `core-pure.test.ts` montava numa pasta temporária; o editor importar `@novelo/importer/core` pelo nome | sim (aditivo; o programa: 42 arquivos de `importer/src`, 0 de `@types/node`/`profiles/`) |
| 2026-10-19 | arquiteto da F7 (U1 4, A1 3, I2 6, D2 1b, B1 2, L1 2) | `editor/package.json`, `cli/package.json`, `package-lock.json`, `node_modules/@novelo/privacy` (junção) | editor: `@novelo/deploy` e `@novelo/importer` (`dependencies`), `@novelo/privacy` (`devDependencies`); CLI: `@novelo/deploy`. `npm install --offline --no-audit --no-fund`: NADA baixado; no lock só mudaram as entradas `packages/editor` e `packages/cli` (as do `@novelo/privacy` já estavam iguais ao pedido do L1, da instalação das 03h03); a junção do `@novelo/privacy` foi criada; `npm ls --workspaces` sem erro | dependências de workspace que o código já usava pela raiz | sim (nenhuma dependência EXTERNA nova; `DEPENDENCIAS.md` sem mudança) |
| 2026-10-19 | arquiteto da F7 (pedido 1 do B1) | `cli/src/index.ts` | `EXPORT_COMMAND` e `DEPLOY_COMMAND` em `COMMANDS` (depois de `build`); `--target <id>` no `build`; exports `exportCommand`, `deployCommand`, `readPublishSettings`, `neutralizeDanglingRefs`, `describeNeutralized`, `PUBLISH_CONFIG` | `novelo export`/`novelo deploy` pelo despachante (antes só por `node …/deploy.ts`); o `build` lia `values.target` sem a opção declarada | sim; o `deploy` continua só com TTY (ou `--yes` com o token por variável) |
| 2026-10-19 | arquiteto da F7 (pedido 4 do B1 — "D1 / arquiteto da F7"; o D1 está fechado) | `deploy/test/github-real.test.ts`, `deploy/test/packages.test.ts` | as contagens com o `game/retained.json` que o B1 passou a gravar SEMPRE: vai ao GitHub (+1 no `all` e no plano do SUB) e o itch e o `.zip` o excluem (−1) — pelo arquivo presente, vale para a linha de base velha e a nova | os 4 vermelhos previstos pelo B1 (medidos de novo: 964 × 963, 939 × 940, 520 × 521, 166 × 167) | testes |
| 2026-10-19 | arquiteto da F7 (pedido 3 do L1) | `package.json` (raiz) | `"publicar-engine": "node tools/privacy/src/export.ts --gate"` | PLANO_F7 §7 | sim (não rodado na W14: o `--gate` roda o portão global numa cópia) |
| 2026-10-19 | arquiteto da F7 | `docs/PLANO_F7.md` §2.2 (NOVA), `docs/COMO_USAR.md` (§2.10 publicar com destino, §2.12 importar, §2.13 remover fundo, §2.14 trocar artes, §4.4 versão nova do Novelo), `docs/EDITOR.md` (§8.8 rotas e "nega por padrão", §9 versão publicada, §13.1 NOVA), `docs/ARQUITETURA.md` (§2 `@novelo/deploy`, `@novelo/privacy`, importador `./core`; regra do navegador; §7 contratos da F7; §11 #13 resolvido), os `CONTRACT.md` (respostas) | documentação dos ganchos | — | — |

**Registros pedidos pelas tarefas** (sem mudança de código nesta passada): **R1** (player, pedido 4) — ações
`version-update` e `version-title`, classes `nvp-version-pill`, `nvp-version-removed-screen`, `nvp-file-notice`, o toast
"Jogo atualizado"; nenhum parâmetro de URL novo (o `createFetchSlideSource` sai do `app.ts` no G3 e continua no runtime
para a prévia e a fidelidade). **U1** — manifesto `novelo-update/1` assinado (Ed25519, `keyId` + reserva offline),
`app/update.json`, `instalada.json`, `atualizacao.json`; rota `update` (`GET status`; `POST check/apply/rollback/settings`
com a guarda); comando `app.update`. **I2** — comandos `import.pptx`, `import.reimport` (planejados) e `import.report`
(novo); rotas `/__novelo/import/…` (`GET profile/<nome>`, `POST begin`, `PUT file`, `POST finish/abort`); IndexedDB
`novelo-import` (originais lembrados, por origem). **M1** — comandos `picture.derive`, `picture.restoreOriginal`,
`picture.transparentColor`, `picture.markKeep`/`picture.markRemove`, `picture.cropRatio` (controle) e o
`picture.removeBackground` real. **A1** — comando de documento `asset.swapArt`; IDs `picture.betterVersions` (planejado)
e `picture.betterVersionsOfImage` (novo). **D2** — `PublishEvent.note`; `PublishPhase` + `setup | planning | confirm |
sending | live`; `PublishView.{destination, settings, setup, plan, send, outcome, failure}`; `PublishRouteDeps.{deploy,
playerDist}`; `runSiteBuild`/`claimSite`/`siteBusy` exportados; `neutralizedDescriber`; o editor grava o `publish.json`;
comandos `game.publish`, `deploy.publish`, `deploy.accounts`. **B1** — pedaços `<seção>.<n>.<hash8>.json`,
`game/retained.json` = `{ "files": [...] }`, `project.json` publicado sem `import`, `noindex` padrão, `publish.json`
fora do formato (o FORMATO §12/§4 fica com o arquiteto do formato — congelado). **I1** — contrato interno do importador
(`ImportContext.options`, `AssetRegistry.addAsync?`/`flush?`, `DataDirSource.readSync?`, `ImportResult.stats?`,
`writeProject(…, mapa | StagedAssets)`, `openPackage` para `import.ts`, `pkg/zip-core.ts` puro + `zip.ts` Node,
`createAssetRegistry` sem `node:crypto`, `importProjectCore`, `projectFiles`, `ImportCancelledError`, `NODE_DIGEST`,
`nodeDataDir`, `MEDIA_RETAIN_LIMIT`, `registerAssetAsync`); go/no-go do marco 1 = **Worker**. **S0** (W11) — o pacote
`@novelo/deploy`, a junção, as 2 entradas do lock, os tipos `DataDirSource`/`AssetSink`/`ImportOptions.sink` no
`importer/src/context.ts` e a CESSÃO de `context.ts` e `pkg/zip.ts` à I1 durante a F7.

**W14 — portões e roteiros** (19/10/2026, 08h50–10h40 e 2ª passada 13h20–14h30; máquina COMPARTILHADA com a W13 — CPU 31–100 %, ~3 GB livres,
20–25 processos `node`, ~30 `msedge`; logs em `local/.cache/w14/`):

- **editor** (`npm run gate -- editor --paths <os 22 caminhos da W14>`, `local/.cache/w14/editor-paths.txt`): typecheck
  2/2 OK, Prettier OK; vitest (1ª rodada, `gate-editor-1.log`) **175 arquivos / 2.094 testes — 2.087 verdes, 1 pulado, 6
  vermelhos em 5 arquivos, todos de TEMPO/CARGA e verdes sozinhos logo depois (5 arquivos / 57 testes, 170 s —
  `rerun-editor-1.log`)**: `launcher-updatable` ("aviso ≤ 5 s", U1), `update-activation` (importar os módulos do Fluent:
  180 s esgotados — o próprio teste registra 87 s com a máquina disputada), `image-tools-segment` (tempo de CPU, M1),
  `import-app` ×2 (`read ECONNRESET` — o intermitente do pedido 8 da L01) e `characters-ui` (Fala v0, 7,4 s). Nenhum é
  de tarefa ativa da W13; nenhum toca o que a W14 mudou além de carregar o editor. 2ª e 3ª rodadas: abaixo.
- **editor, 2ª rodada** (10h13–10h35, `gate-editor-2.log`): typecheck 2/2 e Prettier OK; 176 arquivos / 2.098 testes,
  **4 vermelhos**: `deploy-app` (o teste da D2 ATIVA mudou durante o portão — 10h22 — e o `panels.tsx` às 11h00;
  sozinho, depois: verde), `launcher-updatable` ("aviso ≤ 5 s": 5,5 s sob carga; sozinho verde), `thumbnail-blocks`
  (60 s esgotados sob carga; sozinho verde) e **`characters-ui` "Fala v0: renomear…" — vermelho também SOZINHO
  (`rerun-editor-2.log`: 6 arquivos / 78 testes, só este falha) e CAUSADO pela W14** (achado também pela L06 no
  `gate-3` dela): o `UpdateDialog` sempre montado da ligação da U1 → correção na tabela acima (2ª passada).
- **editor, 3ª rodada** (14h11–14h21, com a correção, 23 caminhos — `editor-paths.txt` + `test/update-overlay-hook`;
  `gate-editor-3.log`): **vitest 177 arquivos / 2.109 testes — 2.108 verdes, 1 pulado, 0 vermelhos**; Prettier OK;
  typecheck: `tsconfig.json` OK e o `tsconfig.src.json` acusou 3 erros em `runtime/src/dom/game-runtime.ts`
  (`guardScriptApi`, `ScriptStoppedError` — arquivo da **L02 ATIVA**, em edição: gravado de novo às 14h16:13);
  conferido logo depois (14h21): **typecheck do editor 2/2 OK**. Antes do portão: os 10 arquivos que montam
  `overlayDefs()` (+ `update-ui`, `update-activation`, `f7-server-guard`) **96/96 verdes** (`rerun-editor-3.log`).
- **Edge — reabrir janela** (`local/.cache/w14/reopen-{antes,depois}.json`, build de produção, fixture `minimal`):
  Personagens aberta/fechada/reaberta 3× — superfície sem `aria-hidden` e 3 botões acessíveis por papel, ANTES e
  DEPOIS da correção (o vermelho era só do happy-dom com as sobreposições montadas sozinhas); 0 erros.
- **Edge — `e2e/E02-portable.ts` de novo** (zip com a correção; `e2e-E02-portable-2.log`): **tudo verde** — zip 56,0 MB,
  570 arquivos, servidor pronto em 1,6 s, 1ª abertura 2,9 s, Publicar no pacote 6,8 s (33 arquivos), 0 erros; o aviso
  `INEFFECTIVE_DYNAMIC_IMPORT` do `deploy-route.ts` SUMIU (a D2 tirou o repasse — G7). Máquina bem menos cheia que
  às 09h48 (daí os tempos).
- **runtime, ganchos G1/G2 da L02**: `runtime/test/dom-f7-version.test.ts` **28/28** (`rerun-runtime-g1g2.log`).
- **`test/f7-server-guard.test.ts`** (novo): 12/12 (16 s).
- **cli**: VERDE — typecheck OK, 14 arquivos / 175 testes, Prettier OK (7 min 17 s); `novelo --help` lista `export` e
  `deploy`; `novelo deploy` sem projeto = o uso (nada publicado).
- **runtime**: VERDE — typecheck 2/2, `runtime` + `runtime-e2e` 23 arquivos / 364 testes (359 verdes, 5 pulados),
  Prettier OK (6 min 32 s).
- **importer**: typecheck 2/2 (com o `tsconfig.src.json` novo) e Prettier OK; vitest 27 arquivos / 469 testes com 4
  vermelhos de TEMPO (máquina cheia: `core-import` 5 s e 300 s esgotados, `integration-real` 120 s, `timing-real` 239 s
  > 120 s); os 3 arquivos sozinhos: **25/25 verdes** (3 min 16 s).
- **deploy**: typecheck 2/2 e Prettier OK; vitest 19 arquivos / 215 testes com os 4 vermelhos PREVISTOS pelo pedido 4 do
  B1 → corrigidos (tabela acima) → os 2 arquivos **11/11 verdes** (2 min 3 s); os outros 17 verdes no portão.
- **Edge — sonda da W14** (build de produção SEM plugin de ganchos, cópia da fixture `minimal`;
  `local/.cache/w14/probe.json` e `probe-*.png`): **13/13** — `GET /__novelo/update/status` 200 `repo`, `GET
  /__novelo/import/profile/generic` 200, escrita sem o cabeçalho 403, `Origin` de outro site 403; **botão direito na
  imagem desenhada no palco** → o menu tem "Trocar por versões melhores…", "Remover Plano de Fundo" e "Cor
  Transparente…"; Remover Plano de Fundo abre a janela da ferramenta; **Arquivo › Abrir › "Importar do PowerPoint…"** ao
  lado de "Abrir pasta…" abre a janela; Pesquisar comandos acha Importar/Reimportar/Relatório da importação e Trocar…;
  0 erros de console/página/HTTP. Build de produção 14,2 s.
- **Edge — `e2e/F7-I2-import.ts --only A,B`** (o plugin de ganchos da I2 vira nada — as marcas estão no código):
  **15/15** — A: `.pptx` sintético, 3 cliques do Arquivo › Abrir até o projeto aberto, "em migração", Relatório,
  `verify` sem erro, 0 tarefas longas; B: **CÓPIA do ep3** com "Arquivo de perfil…", 4 cliques, 0 tarefas longas > 100
  ms (máx 51 ms), verificador 0 erros, **editor = importador do Node (105 arquivos iguais, 0 diferentes)**, VBA de
  referência 18 módulos no Worker; F: original intacto (SHA-256 + data antes = depois). 2 min 44 s.
- **Edge — `e2e/E02-portable.ts` com o zip NOVO** (entrada que se atualiza + as 6 rotas): **tudo verde** — zip 56,0 MB
  (58.704.502 B, 573 arquivos; servidor 1,74 MB descompactado), servidor do PRÓPRIO pacote (PATH sem Node) pronto em
  8,5 s, 1ª abertura 11,7 s (meta < 30 s), Novo + Ctrl+B, **Publicar no pacote** 13,3 s (33 arquivos), 0 erros (4 min
  19 s). O empacotador avisa (inofensivo) que `deploy-route.ts` é importado de forma dinâmica pelo Publicar e estática
  pela entrada — some quando a D2 tirar o repasse (G7).
- **Dependências**: `npm install --offline` — nada baixado; `npm ls --workspaces` sem erro; `import('@novelo/privacy')`
  ok. Partida do servidor do editor: `@novelo/deploy/redact` em vez do barril (~145 ms a menos, medido 3×).

**W14 — 3ª passada** (19/10/2026, 15h–16h — correção do verificador independente, `local/.cache/w14/HOOKS.verify.json`:
`needs_fixes`, 1 major + 1 minor; logs em `local/.cache/w14/`):

- **Major — a parte `app` da U1 passa de 2 MB com os ganchos de verdade.** O roteiro `e2e/F7-U1-update.ts` montava o
  editor pelo plugin `activate-ui.ts` (só a ligação da U1), e a W14 só rodou o E02 (que não mede a parte). Agora o
  roteiro usa o build COMUM (tabela acima). Rodado no Edge (`e2e-U1-update-1.log`, 2 min 10 s, CPU 28–68 %):
  **2 FALHAS, as duas da meta** — parte `app` **2,21 MB** (2.214.807 B; meta ≤ 2 MB; 18/10: 1.722.272 B, +492 KB) e
  "baixou 2,21 MB". Todo o resto VERDE: aviso "Versão nova (0.9) — O que mudou · Atualizar" em 2,4 s (≤ 5 s); janela
  "Vai baixar 2,2 MB (só o editor)"; Atualizar → 0.9 em 5,7 s (≤ 30 s) na MESMA porta, o texto não salvo SALVO antes;
  0.10 com Node 41,69 MB em 6,2 s; 0.11 (2,21 MB) em 1,8 s; disco depois de 3 atualizações 146,3 MB ≤ 139,2 + 2 × 7,05;
  Voltar à 0.10 em 1,9 s; projetos iguais (sha256); 0 `Zone.Identifier` nos 61 arquivos gravados; varredura mínima
  0 achados; zip com o atualizador 58,76 MB (≤ 60); 0 erros. O `update.json` de 18/10 da U1 ficou guardado em
  `local/.cache/w14/F7-U1-antes-18-10/`; o novo, também em `local/.cache/w14/F7-U1-update-W14.json`.
- **De onde vêm os bytes** (`appPart`, deflate 6 por arquivo, sem os cabeçalhos do zip — a parte é ~3,7 % maior):
  editor **1,40 MB** (`index` 1,18; Worker de importação 0,16; Worker do verificador 0,05; Worker das ferramentas de
  imagem 0,01), servidor **0,52 MB** (o gerador de sites do Publicar 0,12; `server.mjs` 0,08; os analisadores do
  `music-metadata` ~0,11 em ~20 pedaços), player **0,21 MB**. Contrafactual do verificador (o mesmo código sem os
  ganchos I2/M1/A1 e com o servidor só com publicar/prévia/atualização): ≈ 1,97 MB na parte → **a W14 acrescenta
  ~240 KB** (Worker de importação 159 KB, interface I2/M1/A1 ~44 KB no `index`, rotas import/deploy/scripts ~36 KB);
  o resto dos +492 KB desde 18/10 é o crescimento da F6 no bundle do editor.
- **Cortar peso só no servidor NÃO chega a 2 MB** (medido nesta passada: o `deterministicZip` da U1 sobre a parte com
  o servidor de cada variante; nada no repositório mudou): servidor sem os comentários JSDoc (`output.comments:
  { legal: true, annotation: true, jsdoc: false }` — nenhuma mudança de comportamento) **2,10 MB** (−118 KB); + sem
  espaços (`output.minify: { compress: false, mangle: false, codegen: { removeWhitespace: true } }`) 2,06 MB;
  minificado inteiro 2,003 MB (−211 KB: ainda acima, e o registro de erros do amigo fica ilegível). E a F6 ainda soma
  o CodeMirror da L10 (F6_DESENHO §D7: ~129 KB gzip) — mesmo com o corte a meta de 2 MB não se sustenta.
- **Decisão: PERGUNTA ao Erick** ("Pedidos da W14", linha "U1 (a) — meta da parte `app`"). Até ele responder vale a
  meta do plano (≤ 2 MB): o roteiro mede contra ela e fica **VERMELHO nesses 2 itens — regressão conhecida e
  registrada** (o roteiro não está no portão; o COMO_USAR §4.4 e a seção U1 do CONTRACT do editor dizem o número de
  hoje). Proposta do arquiteto da F7: **(a)** meta da parte `app` ≤ 2,5 MB (≈ 4 % do zip de 58,8 MB; a 10 Mbit/s ≈ 2 s;
  o "reabre em ≤ 30 s" não muda — 5,7 s) e **(b)** o servidor do portátil sem JSDoc (−118 KB; menos texto de
  comentário no `server.mjs`, de onde veio o 3º bloqueio do L1 na U1 — CONTRACT do editor, U1, decisão 8) — os dois
  juntos deixam folga para o CodeMirror (≈ 2,10 + 0,13 ≈ 2,23 MB). O corte (b) mexe no `launcher/package.ts` (S0) e no
  `bundleUpdatableServer` do `launcher/release.ts` (U1) e muda a saída do pacote: NÃO aplicado — faz parte da decisão.
- **Minor — PLANO_F7 §2.2**: G14 e G15 ganharam o trecho EXATO (trechos F e G); G4, G6, G8, G10 e a regra de uso do
  G13 ficam marcados **desenho — o dono escreve** (não são trechos prontos). G14: a metade "origem dos slides" já está
  FEITA pelo B1 (`PUBLISH_CONFIG.slideOrigin: false`; o `publishReplacer` tira o `origin` com `sldId`) — falta só o
  `alt` que é nome de arquivo de mídia (trecho F).
- **Portões desta passada**: editor (`npm run gate -- editor --paths <os 23 caminhos da W14 + e2e/F7-U1-update.ts>`,
  `gate-editor-fix.log`, 15h13–15h22) **VERDE** — typecheck 2/2, vitest **178 arquivos / 2.126 testes, 0 vermelhos**, Prettier
  OK (8 min 57 s); `e2e/F7-U1-update.ts` com o build comum: só os 2 itens da meta vermelhos (acima); trechos F e G do
  PLANO_F7 §2.2: typecheck com o `tsconfig.base` + execução (`local/.cache/w14/snippet-check/`). Resultado:
  `local/.cache/w14/HOOKS.fix.json`.

### W15 — T2: arquiteto do editor da F7 (fechamento da F7 — editor, `@novelo/deploy`, importador; 21/10/2026)

Os ganchos G6, G8 e G10 do `docs/PLANO_F7.md` §2.2 e as pendências das tarefas autoras (seções "Pedidos da W14" e
"Pedidos da W13 — fechamento da F6") que caem no editor (menos `src/{image-tools,art-swap,components,io}/**`, da T1),
no `@novelo/deploy` e no importador. Detalhe, números e decisões: `packages/editor/CONTRACT.md` (seção "W15"),
`packages/deploy/CONTRACT.md` ("Respostas … W15") e `packages/importer/CONTRACT.md` ("W15"). Evidência (privada):
`local/.cache/w15/T2/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-21 | T2 (G6; S0 — ponto do Backstage) | NOVOS `editor/src/app/backstage/pages.ts`, `editor/src/deploy/{publish.ribbon.tsx,AccountsPanel.tsx,accounts.backstage.tsx}`, `editor/src/app/return-focus.ts`; `editor/src/app/backstage/Backstage.tsx`, `editor/src/deploy/accounts.overlay.tsx`, `editor/src/ribbon/{tabs,controls,search}.ts` | **Publicar ▾** em Jogo › Verificar e Publicar (controle `game.publishMenu`, `kind: 'split'`: o botão = `game.publish` — mesmo nome "Publicar" e `data-command` de antes, os roteiros não mudam —; a seta = "Publicar em" com os 6 `DESTINATIONS` (o lembrado marcado) → abre a janela do Publicar NELE pelo `chooseDestination`, nunca gera resumo nem envia; + "Contas de publicação…"); `RibbonControlDef.commands?` (os comandos que um controle mostra: a Pesquisar diz que moram onde ele mora e não lista o controle como um 2º "Publicar"); ponto **`*.backstage.tsx`** → `BACKSTAGE_PAGES` (`{ id, label, order, needsDoc?, component }`, ID repetido = erro, bloco de baixo da coluna antes de Opções; `BackstagePage` ganha `page:<id>`; `BackstageProps.pages?` para testes); **Arquivo › Contas de publicação** (o MESMO painel da janela, `AccountsPanel.tsx`; também na tela inicial); `useReturnFocus()` na janela das contas | G6 (D2 2); S0 (o ponto); janelas empilhadas (L11 3): sem devolver o foco, ao fechar as Contas por cima do Publicar o foco caía no `<body>`, o Publicar ficava `aria-hidden` e o Esc seguinte não o fechava (sonda A/B no Edge) | sim (aditivo; `L('game.publish')` → `CL('game.publishMenu')` na faixa) |
| 2026-10-21 | T2 (G8; S0 2) | `deploy/src/limits.ts`, `deploy/test/limits.test.ts`; `editor/src/publish/limits.ts` (APAGADO), `editor/src/publish/{protocol.ts,publish.overlay.tsx}`, `editor/dev/publish-route.ts`, `editor/test/publish-{core,route}.test.ts`; `editor/launcher/freshness.ts`, `editor/test/launcher-freshness.test.ts` | o passo a passo de ARRASTAR a pasta (E13: `HOSTS`, `HostInfo`, `checkHosts`, `recommendedHost`, `siteStats`, `SiteStats`, `HostCheck`, `HostStatus`, `formatBytes`) em `@novelo/deploy/limits` com `DRAG_HOSTS_CHECKED_AT` (`2026-10-15`, em cada `HostInfo.checkedAt`); o "perto do limite" = `LIMIT_WARN_FRACTION`; `EDITOR_SOURCE_PACKAGES` exportado, com `deploy` e `importer` (+1 caso: toda dependência `@novelo/*` do editor e todo import `../../../<pacote>/src` está na lista) | os limites das hospedagens num lugar só, com a data; sem `deploy`/`importer` na lista o lançador não percebia mudança ali e abria o editor velho | sim (mesmos nomes e números; `HostInfo.checkedAt` novo) |
| 2026-10-21 | T2 (G10) | `editor/src/ribbon/tabs.ts` | `S('import.reimport')` no fim de Jogo › Projeto (habilitado só "em migração") — **trocado na correção final** (abaixo: Acesso Rápido) | I2 9 (opcional) | sim |
| 2026-10-21 | T2 (I2 6) | `editor/src/import/{importer.ts,import.worker.ts}`, `editor/src/import/worker-env.ts` (APAGADO), `editor/test/import-worker-bundle.test.ts`, `importer/package.json` | imports por `@novelo/importer/core`; o contorno `worker-env.ts` saiu (os Workers são ES desde o G9); **`"sideEffects": ["./src/worker.ts"]`** no importador | pela entrada do pacote, sem a marca, o bundle PRINCIPAL do editor crescia **+71.349 B cru / +25,7 KB gzip** (3.570.378 × 3.499.029); com ela, 3.499.219 (+190 B). O Worker continua lendo o VBA no bundle de produção (`import-worker-bundle`) | sim |
| 2026-10-21 | T2 (L01 1 / L11 2) | `editor/dev/import-route.ts`, `editor/test/f6-guard-sweep.test.ts` | `validateProject(json, ENGINE_ACCEPT)` e `validateSectionFile(json, ENGINE_ACCEPT)` no `textIssue`; o `PENDING` da varredura do editor ficou VAZIO | a constante única da guarda (PLANO_F6 §1.1) | sim (o padrão já era `accept`) |
| 2026-10-21 | T2 (L01 8) | `editor/test/import-support.ts`, NOVO `editor/test/import-support.test.ts` | `nodeFetcher` com `agent: false` + `Connection: close`; o servidor do teste com `keepAliveTimeout` 60 s; o teste conta 1 conexão por pedido e uma ociosa que não cai aos 5 s | o `read ECONNRESET` intermitente do `import-app` sob carga (conexão mantida viva reusada no instante em que o servidor a fechava) | testes |
| 2026-10-21 | T2 (U1, pedido da W14) | `editor/src/update/{dialog.tsx,update.overlay.tsx}`, `editor/test/update-overlay-hook.test.tsx` | o `UpdateDialog` só MONTA a janela das notas aberta (`NotesDialog` interno); a ligação volta a 1 linha (`export { UPDATE_OVERLAYS as OVERLAYS } from './dialog.tsx';`) | o "só monta aberta" da 2ª passada da W14 mora no dono | sim |
| 2026-10-21 | T2 (D1 4, D2 4, B1 3) | `deploy/vitest.config.ts`; `deploy/testing/{fake-live,http}.ts`, NOVO `deploy/test/fake-live.test.ts`; `deploy/src/common.ts`, `deploy/test/cloudflare.test.ts` | `testTimeout`/`hookTimeout` 90 s no projeto; o "no ar" falso com `Content-Type` pela extensão (`siteContentType`, `SITE_CONTENT_TYPES`); "O token **da** Cloudflare/Vercel…" | pendências do D1 | sim (`testing/` e texto) |
| 2026-10-21 | T2 (S0 — devDeps do importador) | `importer/package.json`, `package-lock.json` (só a entrada `packages/importer`, À MÃO), `docs/DEPENDENCIAS.md` | `devDependencies` `vite` 8.3.4 e `playwright-core` 1.64.0 (as versões já içadas) | o `e2e-worker-real` os usa (pedido 1c da I1); nada baixado; `npm ls -w @novelo/importer` sem erro | sim |
| 2026-10-21 | T2 (pedido 10 da I2 — metade `file`) | `importer/src/{worker-protocol,worker-serve}.ts`, `importer/test/{core-worker.test.ts,e2e/worker-harness.ts}`; `editor/src/import/{host,writer}.ts` | `WorkerToHost` `file` = `{ path, bytes: Uint8Array }` (UTF-8, buffer TRANSFERIDO) no lugar de `{ path, text }`; `ImportWriter.putText` aceita `string` ou `Uint8Array`; +1 caso no `core-worker` | o (f) da I2 (tarefa longa na 2ª/3ª reimportação do SUB: a rajada de ~49 MB de seções como `string` recodificada na thread principal — `Worker.onmessage` 131–155 ms) | protocolo interno Worker↔editor (os dois lados mudam juntos; nenhum dado gravado muda) |
| 2026-10-21 | T2 (pedidos 1 e 2 da T1 — G13 no editor) | `editor/src/doc/commands/{assets,image-tools}.ts`, NOVO `editor/test/derivation-use.test.ts` | `unusedAssets` com `withDerivationSources` (a original de uma derivada usada não é "sem uso"); `derivationOf` lê o `derivedFrom` (`removeBackground`/`transparentColor`) sem a origem-contorno; a troca de arte (`replace`) NÃO é derivação para o Redefinir/Restaurar | a regra de USO do G13 no "Limpar mídia não usada"; o campo do formato como fonte da verdade | sim |
| 2026-10-21 | T2 (roteiro) | `editor/e2e/F7-I2-import.ts` | parte D: o perfil do SUB vai ABSOLUTO no catálogo temporário | desde o G16 o perfil é arquivo relativo a `local/`; o roteiro parava | roteiro |
| 2026-10-21 | T2 (D1 10) | `docs/PLANO_F7.md` (D1), `docs/F7_DESENHO.md` §3/§6/§7/§10 | a versão publicada vem do endereço que a HOSPEDAGEM informa (Cloudflare `<script>.<subdomínio da API>.workers.dev`; Vercel o domínio de produção do `GET /v9/projects`), nunca do `siteUrl` (só link e conferência "no ar"); o aviso `publishedCopies` no resumo | decisão 11 do D1 | docs |
| 2026-10-21 | T2 | `docs/PLANO_F7.md` §2.2 (G6, G8, G10 e as pendências sem dono), `docs/EDITOR.md` §4.4 e §13.1, `docs/COMO_USAR.md` §2.10 e §2.12, os 3 `CONTRACT.md` | registros | — | — |

**W15 — T2: portões e roteiros** (21/10/2026; máquina compartilhada com a T1, portões de outro processo e o
PowerPoint aberto por outra pessoa no fim; logs em `local/.cache/w15/T2/`):

- **editor**: VERDE ("Portão da tarefa OK", 22h36–22h47, 35 caminhos) — typecheck 2/2, Vitest 212 arquivos / 2.468
  testes, Prettier OK. (1ª rodada, 21h54–22h05: Vitest 212 arquivos / 2.468 testes TODOS verdes, Prettier
  OK; typecheck vermelho só no teste novo `derivation-use` — o `derivationOf` exigia `origin` → `Partial<…>`.)
- **deploy**: VERDE — typecheck 2/2, 20 arquivos / 216 testes + 2 `todo`, Prettier OK (72 s).
- **importer**: VERDE — typecheck 2/2, 27 arquivos (+1 pulado, opt-in) / 464 testes (+8 pulados), Prettier OK (2 min 7 s).
- **Edge — `e2e/F7-D2-publish.ts`**: VERDE 43/43 (com a parte 4b nova: Publicar ▾, janelas empilhadas, Arquivo ›
  Contas de publicação); do clique ao "No ar ✓" 40,8 s; canário 0 em 11 lugares.
- **Edge — `e2e/F7-U1-update.ts`**: TUDO VERDE 28/28 — parte `app` **2,46 MB** (meta ≤ 2,5 MB: 40 KB de folga — pedido
  acima; a W15 soma ~5 KB gzip ao editor, o resto é a F6); Atualizar → 0.9 em 6,8 s.
- **Edge — `e2e/F7-I2-import.ts` COMPLETO**: "Todas as 44 verificações OK" (4 min 18 s) — o roteiro parava no D desde o
  G16 (perfil relativo ao catálogo; corrigido) e o (f) da I2 (tarefa longa na 2ª/3ª reimportação do SUB) era PARCIAL
  desde 18/10: com o `file` em bytes transferidos, 0 > 100 ms nas 3 reimportações (máx 0 ms). Sob carga pesada
  (rodadas 3 e 4, conversões 2–4× mais lentas) ainda aparecem quadros longos — registrado no CONTRACT do editor.
- Originais: 145 arquivos com sha256 + data iguais antes e depois (parte F do roteiro da I2, em toda rodada).

### W15 — T2: correção final (achados do verificador da T2; 21–22/10/2026)

O verificador (veredito `needs_fixes`, logs em `local/.cache/w15/verify-T2/`) achou 1 major e 3 minors; detalhe em
`packages/editor/CONTRACT.md` ("W15 — … T2", "Correção final"). Evidência (privada): `local/.cache/w15/T2/finalfix-*`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-21 | T2 (correção final — MAJOR) | `editor/src/app/return-focus.ts`, `editor/src/publish/publish.overlay.tsx`, `editor/src/deploy/accounts.overlay.tsx` | `useKeepFocusInside()`: ref (de função) da `DialogSurface`; com o foco PERDIDO (`<body>`, fora da página ou num botão que ficou desabilitado) e a janela sendo a modal de cima, o foco volta à superfície (`tabIndex=-1`, o nome da janela) — conferido depois do quadro de tarefas, por um `MutationObserver` na página | "Publicar ▾ › <destino sem configuração>" (5 dos 6 itens para quem começa), "Mudar destino ▾ › …" e o "pronto" do botão Publicar deixavam o foco no `<body>`: o Esc não fechava a janela e o leitor de tela ficava fora dela | sim |
| 2026-10-21 | T2 (correção final — G10) | `editor/src/ribbon/tabs.ts`, `editor/src/app/Shell.tsx` | `import.reimport` sai de Jogo › Projeto; `QUICK_ACCESS` + `QUICK_ACCESS_WHEN` (NOVO): o ícone de **Reimportar do PowerPoint** no Acesso Rápido só num projeto "em migração", só o ícone | a coluna nova (+179 px na etapa 0) encolhia a aba Jogo (Projeto pequeno em 1.280–1.600 px; Personagens só ícone em 1.920 px — medido pelo verificador) por um comando desabilitado fora da migração | sim (a faixa volta às etapas de antes da W15; KeyTips 1–4 iguais) |
| 2026-10-21 | T2 (correção final — minor) | `editor/src/app/return-focus.ts` | `useReturnFocus`: aberta por um item de menu (que some), a janela devolve o foco ao GATILHO do menu (`aria-labelledby` do `MenuList` do Fluent) | "Publicar ▾ › Contas de publicação…" → Fechar deixava o foco no `<body>` (no Office volta ao botão) | sim |
| 2026-10-21 | T2 (correção final) | `editor/test/deploy-ribbon.test.tsx` (+5 casos), `editor/e2e/F7-D2-publish.ts` (4b +3 verificações) | o foco nos 3 caminhos + o Esc no elemento focado; Contas → seta; Reimportar no Acesso Rápido | regressão (A/B: sem o conserto, 2 casos do happy-dom vermelhos; o Edge reproduz os 3) | testes |
| 2026-10-21 | T2 (correção final) | `docs/EDITOR.md` (§3.2 Acesso Rápido; F7 Publicar e Importar), `docs/COMO_USAR.md` §2.12, `docs/PLANO_F7.md` §2.2 (G10), `packages/editor/CONTRACT.md` | registros | — | — |

**Medido** (21–22/10; logs em `local/.cache/w15/T2/finalfix-*`):

- **Sonda no Edge** (`finalfix-probe.ts` → `finalfix-probe-depois.json`; build de produção, `NOVELO_TEST=1`, fixture
  `minimal` sem `publish.json`, as condições do verificador): os 5 destinos sem configuração pelo "Publicar ▾" (teclado
  e mouse), "Mudar destino ▾ › No Cloudflare" (mouse e teclado), o pronto pelo botão Publicar (mouse e teclado) e por
  "Gerar de novo" (teclado): foco na janela e o Esc IMEDIATO fecha nos 10 (antes: `<body>` e o Esc morto); Contas pelo
  menu → Fechar/Esc → foco na seta; faixa Jogo: **Projeto com botões grandes (etapa 0) de 1.280 a 1.920 px** e
  Personagens na etapa 0 em 1.920 (com a coluna: 1 e 2); projeto importado (cópia do SUB): o Reimportar no Acesso
  Rápido, habilitado, 26 × 24 px, em 800 × 360 sem rolagem lateral; 0 erros.
- **Edge — `e2e/F7-D2-publish.ts`**: **VERDE 46/46** (3 min 18 s; as 3 verificações novas da 4b verdes); do clique ao
  "No ar ✓" 50,2 s (carga 38 %); canário 0 em 11 lugares; o site jogado no Android emulado.
- Unitários: `deploy-ribbon` 14/14 (+5); os 10 arquivos vizinhos (janela, KeyTips, Pesquisar, Publicar, importação)
  175/175.
- **Portão do editor** (`npm run gate -- editor --paths <os 35 caminhos da T2 + src/app/Shell.tsx>`): **"Portão da
  tarefa OK"** na 3ª rodada (22/10, 00h19–00h28, `finalfix-gate-editor-3.log`) — typecheck 2/2, Vitest **212 arquivos
  / 2.473 testes**, Prettier OK. As 2 rodadas antes tiveram 1 vermelho cada, em testes de OUTROS donos que o conserto
  não toca, e verdes sozinhos logo depois: `launcher-updatable` (o `afterEach` estourou 10 s — 194 s no arquivo, com a
  varredura de privacidade rodando junto; sozinho 10/10 em 74 s) e `code-app` (g) (a superfície da pergunta de
  confiança `aria-hidden` no happy-dom — o intermitente já registrado na F6; sozinho 4/4 duas vezes).
- Originais: 147 arquivos com sha256 + tamanho + data iguais antes e depois da sonda e do roteiro.
- Privacidade (`tools/privacy` `scan` nos 12 arquivos tocados): 0 classe A nova (`CONTRATO_MUDANCAS` 1 e o
  `editor/CONTRACT.md` 3 — as mesmas de antes).

Discordância registrada: nenhuma — os 4 achados conferem. O 4º (pendências da T2: `importer-e2e`, a meta da parte `app`
da U1, L11 4) continua como PEDIDO ao arquiteto de plantão (seção "Pedidos da W15 — T2"): a configuração da raiz e a
meta do AC1 não são da T2 e o L11 4 pede rodar de novo E12/E14/V08 no Edge.

### W15 — T1: arquiteto do formato + dono de cli/runtime/player (fechamento da F7 — G4, G13 e os pedidos da F6; 21/10/2026)

A abertura do formato que o fechamento da F6 ENCAMINHOU ao "AC1 da F7" (`ModuleDecl.id` de script, `left()`, G4, G13)
e os pedidos da F6 ao dono do player/R1, TUDO ADITIVO e OPCIONAL — **sem `novelo/2`, sem migração de dado** (o validador
aceita o projeto, a seção, o save e o `build.json` de antes; `SAVE_FORMAT_VERSION` e `PROFILE_FORMAT_VERSION` iguais).
Detalhe, decisões e números: `packages/{format,cli,runtime,player}/CONTRACT.md` (seções "W15") e a seção "W15 — T1" do
`packages/editor/CONTRACT.md`; normas em `docs/FORMATO.md` (§5.9.8, §6.1, §6.3, §9, §10.1, §12). Evidência (privada):
`local/.cache/w15/T1/`. Retomada: 2ª sessão (a 1ª parou depois do formato, do runtime e da CLI — `progress.md`).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-21 | T1 (G4 — R1 4) | `format/src/types/build.ts`, `validate/schemas.ts`, `hash.ts`; `cli/src/commands/build.ts`; `runtime/src/dom/version-recovery.ts`; `player/src/app.ts` | `BuildManifest.projectSha256?` (64 hex minúsculos; o validador recusa outro formato) = sha256 dos BYTES do `game/project.json` gravado; `sha256Hex` PURO no formato (= `node:crypto`; sem `crypto.subtle`, que falta em `http://` da rede local); o build grava; o runtime confere na recuperação de versão (`projectFileMismatch`, `versionMismatch(…, { projectText })`, `VersionFetchResponse.text?`) e o player na ABERTURA (par misturado → relê os dois com `no-store` uma vez; ainda misturado → segue e registra) | o par velho/novo com o mesmo nº de pedaços e sem asset novo passava pela conferência estrutural (LIMITE da R1) | sim (site sem o campo = a conferência de antes; o `build.json` cresce 83 B) |
| 2026-10-21 | T1 (G13 — M1 4 + A1 4) | `format/src/types/project.ts`, `validate/schemas.ts`, `validate/integrity.ts`, NOVO `format/src/derivation.ts`; `cli/src/commands/build.ts` (`publishedProject`) | `AssetEntry.derivedFrom?: AssetDerivation` — o TIPO exato do PLANO_F7 §2.2; a regra de USO `withDerivationSources` (a origem de uma derivada usada conta como usada, transitiva, sem laço); AVISOS `derivationIssues` na integridade (órfão, a si mesma, ciclo — nunca erro); o build tira o campo | o "Redefinir/Restaurar Imagem" e a poda de mídia precisam saber de onde a imagem saiu, no formato (era um contorno na `origin`) | sim |
| 2026-10-21 | T1 (M1 5) | `format/src/types/paint.ts`, `validate/schemas.ts` | `clrChange.tolerance?` (fração 0..1 POR CANAL; ausente = a do formato de origem) | "Cor Transparente com tolerância" como `ColorOp` (F7_DESENHO §14) | sim; o `@novelo/assets` ainda NÃO honra o campo — pedido abaixo; nenhum produtor o grava hoje |
| 2026-10-21 | T1 (L07 3) | `format/src/expr/eval.ts`, `game-functions.ts`; `runtime/src/core/logic.ts` | `left(x, n)` e `slice(x, a, b?)` (texto e lista) em `BUILTIN_FUNCTIONS`/`BUILTIN_ARITY` (todo contexto); puras para as regras (`BUILTIN_PURE`) | o ⌫ de um dígito do Teclado de senha | sim (um player/editor de antes RECUSA o projeto que as usa — função desconhecida: falha alta) |
| 2026-10-21 | T1 (L04-A 4) | NOVO `format/src/script-modules.ts`, `validate/integrity.ts`; `cli/src/scripts.ts` | o NOME dos módulos de script (padrão de arquivo, reservados do Windows, únicos ignorando maiúsculas) mora no formato; a integridade AVISA em `$.modules[i].id`, a CLI recusa com as MESMAS frases (`scriptModuleIdProblem`/`scriptModuleIdIssues`) | uma regra, um lugar; o editor avisa ANTES do build | sim (o esquema não muda: só avisos) |
| 2026-10-21 | T1 (privacidade) | `format/src/types/{project,slide}.ts` | exemplos de `origin.file` nos comentários sem nome de arquivo de jogo | regra 7 do PLANO_F7 | — |
| 2026-10-21 | T1 (varredura de guardas) | `runtime/src/dom/version-recovery.ts`, `format/test/f6-close.test.ts` | `assertValidProject(pj, ENGINE_ACCEPT)` na releitura da versão publicada; o `PENDING` da varredura do repositório VAZIO (com o `import-route` da T2) | PENDING do fechamento da F6 | — |
| 2026-10-21 | T1 (pedido 6 da L11) | `runtime/src/dom/game-runtime.ts`, `runtime/test/dom-runtime.test.ts` (ciclo normativo) | **"Continuar" depois de Carregar**: a entrada por um save CARREGADO (Carregar, Continuar, `load`, `retry` sem checkpoint — não o "voltar fala") grava o `auto:<capítulo>` com o ponto carregado NA HORA, nos slides elegíveis por tipo; o "ciclo normativo" do `dom-runtime` passou à regra nova (era "entrada via load não grava autosave") | carregar e recarregar a página logo depois voltava ao automático de ANTES (L11) — FORMATO §10.1 | sim (nenhum save muda de forma) |
| 2026-10-21 | T1 (R1, registrado no fechamento da F6) | `player/test/e2e-f7-version.test.ts` | o (c) `file://` mede da PRESENÇA do aviso no DOM (o atraso da animação começa aí), esperando até 2,1 s depois dela | 1 de 4 rodadas sem a mensagem aos 2.000 ms contados da navegação | testes |
| 2026-10-21 | T1 (G13 no editor; A1 3; L07 3) | `editor/src/image-tools/apply.ts`, NOVO `editor/src/io/derivations.ts`, `editor/src/io/open.ts`, `editor/src/art-swap/{apply,flow,zip-core}.ts`, `editor/src/components/keypad/{model.ts,component.tsx}` | "Manter Alterações" grava `derivedFrom` (+ a origem-contorno, que guarda `svg`/cores assadas); ABRIR migra a origem-contorno → `derivedFrom` (só com a origem existente; nada se perde); troca de artes com "Manter as antigas" → `derivedFrom` `replace`; `zip-core` por `@novelo/importer/core` (pedaço igual, mesmo hash); "Tecla de apagar" C (padrão) ou ⌫ (`left`) | G13 "a regra de USO passa do contorno ao formato"; pedidos A1 3 (T2) e L07 3 | sim (projeto sem contorno: nada muda) |
| 2026-10-21 | T1 | testes NOVOS `format/test/w15.test.ts` (11), `cli/test/build-w15.test.ts` (3), `runtime/test/{dom-w15-version,dom-w15-continue,core-w15-logic}.test.ts` (4+3+4), `player/test/version-w15.test.ts` (3), `player/test/e2e-w15-continue.test.ts` (Edge), `editor/test/w15-derived.test.ts` (6) | — | — | testes |
| 2026-10-21 | T1 | `docs/FORMATO.md`, `docs/PLANO_F7.md` §2.2 (G4, G13, A1 3), os 5 `CONTRACT.md` | registros | — | — |

**Medido** (21/10, 21h13–21h20; máquina compartilhada com a T2): os 3 jogos reconstruídos com o código da W15 (`--out`
em `local/.cache/w15/T1/dist`) contra a linha de base do B1/G14 e contra o `local/dist` de agora — em `game/**` SÓ o
`build.json` muda (Salve 161/162 iguais, JANTAR 519/520, SUB 950/951; nada a mais nem a menos) e o `build.json`
NORMALIZADO (sem `builtAt` e `projectSha256`, `totalBytes − 83`) é igual; `projectSha256` = sha256 dos bytes nos 3; fora
de `game/`, só o player. No Edge (Android emulado) os 3 sites novos abrem com 1 leitura de cada e nenhum aviso; com o
`project.json` trocado no servidor, 2 leituras (a 2ª sem cache), o aviso e a abertura segue (0 erro de página).
Originais: 147 arquivos, sha256 + data de modificação iguais antes/depois. "Continuar" depois de Carregar no Edge:
verde, e VERMELHO com o conserto desligado (A/B). `e2e-f7-version` 13/13.

**Portões** (21/10, 21h36–22h40, máquina compartilhada com a T2; logs em `local/.cache/w15/T1/gate-*.log`): `format` **OK** (18 arquivos / 464 testes); `cli` **OK** (17 / 201); `editor` com os caminhos da T1 **OK** (typecheck 2/2, 211 arquivos / 2.465 testes, Prettier dos caminhos ok — 14 min); `player` + `player-e2e` no Edge **OK** (34 arquivos + 1 pulado / 223 testes, 16 min); `runtime` + `runtime-e2e`: typecheck e **26 arquivos + 1 pulado / 382 testes verdes**, o passo do Prettier acusou SÓ o `runtime/CONTRACT.md` (fora do estilo desde antes — o Prettier renumera as listas de respostas; o código passa: `prettier --check` dos 7 caminhos ok); `verify` + `render` 20 arquivos / 311 testes. Typecheck dos 7 pacotes ok. Privacidade (`tools/privacy` `scan` em cada arquivo mudado e nas seções escritas): 0 classe A nova (o `FORMATO.md` tem 2, as MESMAS do HEAD, em linhas antigas).

### W15 — privacidade: limpeza da árvore pública, sites e pasta de pedidos (dono da limpeza de privacidade — L1; 22/10/2026)

O checklist da engine pública (PLANO_F7 L1) fechado no que é automatizável: **classe A 0** na árvore exportável (eram 39
em 21 arquivos), nos distribuídos e nos 3 sites dos jogos — **sem nenhuma entrada nova na lista de permissões** (todo
conteúdo real dos jogos saiu do código e virou exemplo inventado com o mesmo papel). Dono da limpeza com licença para
editar qualquer arquivo do repositório SÓ para isto. Detalhe, IDs (HMAC) do que foi trocado, decisões e números:
`tools/privacy/CONTRACT.md`, seção "W15 — limpeza de privacidade"; passo a passo do autor atualizado em
`docs/PUBLICAR_ENGINE.md`. Evidência (privada): `local/.cache/w15/PRIV/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-22 | privacidade (W15) | `CHANGELOG.md`, `docs/{CONTRATO_MUDANCAS,FORMATO,PLANO_F0,PLANO_F2,PLANO_F5,TESTE_COM_PESSOAS}.md`, `packages/{cli,editor,modules,player,runtime}/CONTRACT.md` | frases de slide, nomes de personagem, o nome do `.pptm` original, faixas de música e uma zona citados como exemplo → exemplos inventados ou descrição genérica | classe A na árvore (PLANO_F7 L1, checklist 1) e revisão manual (`--janela 5`, radicais de uma palavra) | documentação |
| 2026-10-22 | privacidade (W15) | `editor/test/{characters-commands,script-parse,data-commands,data-model,verify-engine,app}.test.ts(x)`, `editor/e2e/L05-data.ts`, `editor/src/doc/commands/assets.ts` (comentário), `player/test/{e2e-vn,zoom}.test.ts`, `runtime/test/{core-actions,core-save,core-state}.test.ts`, `runtime/test/core-support.ts`, `verify/test/checks.test.ts`, `deploy/test/redact.test.ts`, `format/src/types/{common,save}.ts` (comentários), `modules/src/heli/config.ts` (comentário) | os mesmos testes com valores INVENTADOS: falante, item de tabela, descrição de carta (mesmo número de caracteres), faixas de música, AssetIds, `.mp3` da `Data/`; o caminho de usuário do vazamento plantado usa o marcador `fulano` | idem | testes (o que cada teste prova não muda) |
| 2026-10-22 | privacidade (W15) | `tools/privacy/src/{dictionary,normalize,matcher,scan,config,api,cli}.ts` | **regra do SITE publicado** (`SITE_SCAN`): no `sites` (e no `scanFiles`/`scanPath` com `fileNamesOnly`), o tipo `file` conta só o NOME DE ARQUIVO escrito como nome de arquivo (a entrada com a extensão — `DictEntry.fileExt` — e a extensão logo depois de um ponto no texto — `WordStream.dots`/`Match.fileName`); as palavras dele sem essa forma (título do episódio = o `.pptm` sem a extensão, carta com o nome da imagem, id de faixa, descrição que diz "PNG") ficam contadas à parte (`ScanResult.fileStems`) | o G14 (W13 onda 2) ENCAMINHOU à L1 os 80 achados `file` dos sites que eram palavras do CONTEÚDO, não nomes de arquivo | sim (fora do site nada muda: as palavras de um nome de arquivo bloqueiam com ou sem o ponto) |
| 2026-10-22 | privacidade (W15) | `tools/privacy/src/{review,cli}.ts` | `cli.ts radicais [--reveal]`: revisão MANUAL dos radicais de UMA palavra da mídia dos jogos na árvore (o dicionário os pula de propósito); `--reveal --so-bloqueio` (`RevealItem.blocking`); `pedidos-diff` exige o nome | a busca manual desta limpeza ficar repetível | sim (aditivo) |
| 2026-10-22 | privacidade (W15) | `tools/privacy/pedidos/` (não versionada) → `local/.cache/w15/PRIV/pedidos-L1-obsoleto/` | a pasta do pedido do L1 saiu do repositório (MOVIDA para `local/`, privada, não apagada) | obsoleta com o G16 (o patch foi aplicado na W13); o diff carrega linhas dos perfis dos jogos | sim (a exportação funciona sem ela — medido) |
| 2026-10-22 | privacidade (W15) | `tools/privacy/test/{planted,tools}.test.ts`, `tools/privacy/CONTRACT.md`, `docs/PUBLICAR_ENGINE.md` | 3 casos do site + 2 da revisão dos radicais; registros | — | testes |

**Medido** (22/10, 00h30–02h, só esta tarefa rodando): árvore exportável (1.687 arquivos) classe A **39 em 21 → 0**,
classe B 1.121 → **1.114** (profile-name 401 em 72 arquivos, vba-name 712 em 180, table-name 1; só relatada — pergunta 13 = padrão "pode"); sites (`local/dist`, sem rebuild) JANTAR/Salve/SUB
**0/0/0** (eram 0/6/74 no G14); distribuídos (editor no disco e o de agora, player, portátil de 16/10, Worker do
importador, site sintético) classe A **0**; exportação SEM a pasta `pedidos/` (a final, 01h35): 1.688 arquivos, 676 junções, classe A
0, Vitest `privacy` na cópia sem `local/` 114 ✓ / 0 ✗, checklist 1–4, 6, 7 e 9 **ok** (5 manual; 8 — o portão GLOBAL
na cópia — não rodado: `npm run publicar-engine`, com a máquina livre). Testes do `@novelo/privacy`: 113 → **118**.

**Portões** (logs em `local/.cache/w15/PRIV/gate-*.log`): `privacy` **OK** (typecheck, 4 arquivos / **118 testes**, Prettier de `tools/privacy` e `docs/PUBLICAR_ENGINE.md` ok); `format` **OK** (18 / 464); `verify` **OK** (16 / 241 + 2 pulados); `deploy` **OK** (20 / 216 + 2 todo); `modules` **OK** (25 / 308); `runtime` + `runtime-e2e` **OK** (26 + 1 pulado / 382 + 5 pulados); `player` + `player-e2e` no Edge **OK** (34 + 1 pulado / 223 + 6 pulados, 475 s); `editor` **OK** (typecheck, 212 / 2.473, Prettier dos 8 caminhos ok, 622 s); `cli`: typecheck e 17 / 201 **verdes**, o passo do Prettier acusa SÓ o `cli/CONTRACT.md` (fora do estilo desde o HEAD: 78 linhas no HEAD e agora — o Prettier renumeraria listas de respostas e mexeria em código inline; Desvios). Em sequência, um por vez (22/10, 00h56–01h22). Roteiro `e2e/L05-data.ts` no Edge (`--skip-sub`, 2 rodadas): o passo trocado ((f) acentos digitados + Esc) **ok** nas duas; 1 item fora nas duas, ANTERIOR e independente desta tarefa — (c) CPU por quadro rolando a tabela de 1.000 linhas p95 16,2 / 17,9 ms (≤ 16; o laço de controle 1,2 ms), medido ANTES do passo trocado; a W13 onda 1 já registrou 17,2 ms. Originais: 147 arquivos com sha256 + data de modificação IGUAIS ao registro do fim da T1 (21/10) — nada desta tarefa os tocou.

### W15 — AC1: aceitação da F7 (dono da AC1; 22/10/2026)

A aceitação da F7 (`docs/PLANO_F7.md`, "AC1 ACEITAÇÃO DA F7") com roteiros NOVOS no Edge contra as hospedagens FALSAS
(nenhum token real, nada publicado de verdade), o pacote portátil NOVO, as regressões e o portão GLOBAL. Detalhe,
decisões e números: `packages/editor/CONTRACT.md`, seção "AC1 — ACEITAÇÃO DA F7"; o que fica para o Erick:
`docs/TESTE_COM_PESSOAS.md` §10. Evidência (privada): `local/.cache/w15/AC1/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-22 | AC1 | NOVOS `editor/e2e/F7-AC1-{lib,erick,friend,run}.ts`, `editor/test/f7-ac1-lib.test.ts` (4) | os roteiros da aceitação: (a) o caminho do Erick (cópia do SUB, GitHub falso, `--rounds 3` em processos novos), (b) o caminho do amigo (o zip do `npm run portatil` extraído FORA do repositório, sem Node/Git no PATH: importar o `.pptx` sintético e o ORIGINAL do JANTAR pelo catálogo, editar, Arquivo .zip e Pacote para o itch.io, jogar o zip do começo ao fim no Android emulado, o pacote do itch num iframe de OUTRA origem com o `sandbox` do itch), o espião dos processos filhos para o canário (`spyChildren`, `syncBuiltinESMExports`), as escritas "de fora" no servidor do pacote, e o placar (`F7-AC1-run.ts`: a, b, canário no servidor do pacote, atualizador, contratos, I2 A/G/H, E14, V08, L11) | AC1 (a)–(d) | roteiros |
| 2026-10-22 | AC1 (correção mínima — pedido 3 da T1, G13) | `assets/src/color-ops.ts`, `assets/test/color-ops.test.ts` (+1 caso), `assets/CONTRACT.md` | o `clrChange.tolerance` do PROJETO (fração 0..1 por canal → `round(× 255)`) vale mais que a tolerância do formato de origem | o formato aceitava o campo e o build o ignorava (publicava com a tolerância do formato de origem) | sim (sem o campo = como antes; nenhum produtor grava o campo — os 3 sites não mudam) |
| 2026-10-22 | AC1 (correção mínima — teste de outro dono) | `editor/test/scripts-route.test.ts` | `server.keepAliveTimeout = 60_000` no servidor do teste | o caso (g) caiu 1× no portão do editor com `read ECONNRESET` (verde 3/3 sozinho e no portão GLOBAL): a mesma corrida do L01 8 (a T2 consertou no `import-support.ts`) — o `fetch` reusava a conexão ociosa no instante em que o servidor a fechava aos 5 s | testes |
| 2026-10-22 | AC1 | `docs/TESTE_COM_PESSOAS.md` | §10 NOVA (o MANUAL da AC1 (d): repositório e token pelos botões — Contents + Pages bastam? —, publicar o SUB de verdade e o link num Android, `edge://settings/passwords`, Win+V, o cofre noutra conta do Windows, `--init-key` com a reserva offline, o amigo com o 1º zip atualizável; ficha, perguntas, já conhecidos); §9.8: os 2 "já conhecidos" que a W15 corrigiu (Continuar depois de Carregar; ⌫ no Teclado de senha) marcados; o Prettier realinhou 2 tabelas da §8 (só espaços — a troca de privacidade da W15 tinha mudado a largura de uma célula) | AC1 (d) | documentação |
| 2026-10-22 | AC1 | `docs/PLANO_F7.md` (§2.2 G13; situação da AC1), `docs/ROADMAP.md` (linha da F7 — ENCAMINHADA pela W13 ao arquiteto da F7), `packages/editor/CONTRACT.md` (seção AC1) | registros | — | — |
| 2026-10-22 | AC1 | `local/dist/novelo-editor/Novelo-portatil.zip` (privado, fora do git) | o pacote portátil NOVO (F6 + F7) pelo `launcher/package.ts` (= `npm run portatil`): 56,2 MB, 595 arquivos; o de 16/10 guardado em `local/.cache/w15/AC1/` (o "pacote antigo" do roteiro da U1) | tarefa 3 da W15 | — |

**Medido** (22/10, 02h50–04h; máquina compartilhada com outros programas — carga em cada JSON; placar inteiro em
`local/.cache/editor/F7-AC1/run-2026-10-22-05-50-03.json`, **15 partes verdes em 24 min**):

- **(a) o caminho do Erick — 3 rodadas verdes SEGUIDAS** (processos novos): **27/27 ×3**; **2 cliques** do Publicar ao
  envio; "No ar ✓" em 38,9 / 43,0 / 39,8 s contra o GitHub falso (resumo ~20 s + envio ~19 s); repositório = site local
  menos os excluídos (964 → 961, hashes de blob), 1 commit, `fsck` limpo; `og:image` absoluto + `noindex`; QR e Copiar
  link = o endereço; o 2º envio só com o que mudou (3 arquivos, 33.494 B; pack 32.822 B ≤ 41.836 B) e 1 commit; a
  confirmação não se pula (salvamento automático, Enter no resumo, Ctrl+B, reabrir a janela, duplo clique = 1 envio);
  **canário 0 em 12 lugares**, inclusive os 60 processos filhos (cofre DPAPI ×7, ffmpeg, Vite, o remoto falso). Na
  confirmação final (o código final, 04h05–04h13): mais 3 rodadas verdes — **6 seguidas** no total.
- **(b) o caminho do amigo**: **28/28** — o zip extraído fora do repositório, sem Node/Git; importar o sintético em 3
  cliques / ~3 s e o ORIGINAL do JANTAR em 3 cliques / ~17 s (sha256 + data + tamanho iguais antes e depois); Arquivo
  .zip e itch.io em 4 cliques cada (1ª vez); o zip jogado no Android emulado do começo ao fim (12 slides e a volta do
  "repetir até Esc"), a fala editada no 1º slide, 0 erro; o itch num iframe de outra origem: "Continuar" volta ao
  mesmo slide depois de recarregar; o zip do JANTAR (532 arquivos) começa o jogo no Android, 0 erro.
- **(c) sem regressão**: E14 **6/6**; V08 chapter 27/27, play 10/10, restyle 10/10, refit 5/5, salve 17/17, verify
  4/4; L11 friend 38/38, jantar 18/18, heli 21/21; os 3 jogos nos **10 roteiros da W7** (contra os sites refeitos agora,
  `game/**` = o build da T1 a menos do `builtAt`): 10/10, só as famílias de diferença já explicadas pela L02; guardas
  (S0) + "sem rede" + canário do `@novelo/deploy`: 6 arquivos / 36 testes + 2 `todo`; portão GLOBAL: **VERDE** (22/10, 03h37–04h02): `npm run typecheck` 27 configurações ok; `npm test` **428 arquivos (+3 pulados) / 5.965 testes** (+21 pulados, 2 `todo`) em 22,6 min; `npm run lint` ok.
- **(d) automatizável**: o canário também na saída do servidor do PACOTE (`F7-D2-portable.ts`, publicar no GitHub
  falso pelo portátil sem Node/Git: 0 em 7 lugares); as escritas "de fora" no servidor do PACOTE — 99 pedidos nas 6 rotas e na criação de projeto
  + 18 nos arquivos do projeto — todas **403** (o `project.json` intacto); originais somente leitura no navegador
  (`F7-I2-import.ts --only A,G,H`): **18/18**; o atualizador (`F7-U1-update.ts`) com o pacote NOVO e o zip de 16/10
  como o antigo: **tudo verde**, parte `app` **2,46 MB** (meta ≤ 2,5 MB); varredura de privacidade do zip novo: classe A
  bloqueando **0**.
- **Originais**: 147 arquivos com sha256 + data de modificação iguais no começo e no fim (02h14 e 04h57 — `local/.cache/w15/AC1/originals-{antes,fim}.json`); o JANTAR original lido pelo navegador nas 3 rodadas do (b) com sha256 + data + tamanho iguais.
- **Registro corrigido (achado de privacidade da revisão):** o "checklist 9 ok" do `npm run publicar-engine` de 22/10
  veio do relatório de distribuídos das **01h34** — que varreu o zip ANTIGO (16/10), não o de 02h15; o zip novo foi
  varrido À PARTE pela AC1 (`privacy-portatil.log`: classe A bloqueando 0, classe B 238). O `export.ts` agora recusa
  esse reaproveitamento (correção final, abaixo).

### W15 — AC1: correção final (achados das revisões de segurança, privacidade e produto; 22/10/2026)

As 3 revisões independentes da AC1 (segurança, privacidade, produto) acharam **1 major** (privacidade: o pacote
portátil distribuído sem os avisos de licença) e **13 minors**. Todos reproduzidos; todos corrigidos (o "~4 s sem
responder" do Publicar no JANTAR fica medido e registrado como já conhecido). A tarefa podia corrigir em qualquer arquivo;
cada troca fora do dono está aqui. Evidência (privada): `local/.cache/w15/AC1-final/`.

| Data | Achado (lente) | Arquivo(s) | O quê | Compatível? |
|---|---|---|---|---|
| 2026-10-22 | **major** (privacidade): portátil sem avisos de licença | NOVOS `editor/launcher/licenses.ts`, `editor/launcher/licenses/{node-v26.7.0-LICENSE,LGPL-3.0,GPL-3.0}.txt`; `editor/launcher/package.ts`, `editor/launcher/release.ts`; NOVO `tools/privacy/src/notices.ts`; `editor/vite.config.ts`, `player/vite.config.ts` (arquivos do arquiteto — configs) | `node/LICENSE` = o texto OFICIAL do Node.js da MESMA versão (cópia versionada, baixada do nodejs.org e conferida pelo `SHASUMS256.txt` + `node.exe` idêntico ao instalado; versão sem cópia e sem `LICENSE` ao lado do `node.exe` = o empacotador FALHA com o passo a passo); o `copyPackage` nunca tira `LICENSE*`/`COPYING*`/`NOTICE*` nem o `README.md` dos `@img/*` (a tabela da libvips); avisos GERADOS no build: `app/web/THIRD_PARTY.txt` (editor + Workers), `app/THIRD_PARTY.txt` (servidor + índice), `app/node_modules/THIRD_PARTY.txt` (sharp, libvips com versões e código-fonte, fontes, + os textos da LGPL-3.0 e da GPL-3.0 do gnu.org), `app/player/LICENSES.txt`; o LEIA-ME ganhou "LICENÇAS"; `portableNoticeProblems` confere tudo ANTES do zip (falha) e o `--release` confere a pasta montada antes de assinar | sim (só arquivos a mais; a parte `app` da atualização: 2.474.219 B ≤ 2,5 MB) |
| 2026-10-22 | minor (privacidade): sites sem aviso de licença | `player/vite.config.ts` (`noticesPlugin` + `WORKBOX_SW_PACKAGES`), `cli/src/config.ts` (`playerSources` + `notices.ts` e `LICENSE`) | `LICENSES.txt` na raiz do player e, por isso, de TODO site (pasta, .zip, itch, GitHub/Cloudflare/Vercel): o MIT do Novelo + fflate + Workbox (os módulos do `sw.js` conferidos pelas marcas `workbox:<módulo>:` em teste) | sim (arquivo a mais na raiz) |
| 2026-10-22 | minor (privacidade): item 9 com relatório velho | `tools/privacy/src/{distributed,export,checklist}.ts` | o relatório de distribuídos do dia só vale se NENHUM alvo do disco (builds do editor/player, o zip) mudou depois dele — senão a exportação varre de novo; o item 9 leva o sha256 e a data de cada alvo | sim |
| 2026-10-22 | minor (privacidade): nome do arquivo de artes num doc | `docs/CONTRATO_MUDANCAS.md` (pedido da AC1), `docs/ROADMAP.md` l. 16 | o pedido reescrito sem o nome; a troca do ROADMAP feita ("o PowerPoint de artes do SUB") | — |
| 2026-10-22 | — (consequência) | `tools/privacy/src/{sources,third-party}.ts`, `THIRD_PARTY.md` (regerado) | os avisos gerados, o `node/LICENSE` e `launcher/licenses/*.txt` contam como TERCEIROS na varredura; o `THIRD_PARTY.md` diz onde está cada aviso (e pegou o lock atual: 770 pacotes) | sim |
| 2026-10-22 | minor (segurança): espera longa aberta a outro site | `editor/dev/scripts-route.ts`, `editor/src/code/client.ts` | `GET scripts/watch/…` exige a guarda de gravação (o cliente manda o cabeçalho) e tem teto de 16 esperas por processo (429) | sim (o cliente do editor é o único que chama) |
| 2026-10-22 | minor (segurança): documentação defasada | `editor/dev/update-route.ts`, `docs/F7_DESENHO.md` §18 | "o despachante nega por padrão desde a W14" | — |
| 2026-10-22 | minor (produto): "Publicar ▾" só ícone | `editor/src/ribbon/{tabs.ts,Ribbon.tsx}` | o grupo "Verificar e Publicar" é o ÚLTIMO a encolher (`collapseFirst: -2`) e os 2 itens têm `keepLabel` (nunca só ícone) | sim |
| 2026-10-22 | minor (produto): relatório da importação técnico | `editor/src/import/{report.ts,ReportPanel.tsx}`, `importer/src/report/report.ts`, `cli/src/commands/report.ts` | `WARNING_TEXTS`: um texto para quem não programa por código (os 63, conferido por teste; o técnico vai na dica); plural certo; "relatório técnico completo"; o HTML sem `novelo verify … --json`, sem "report.json", sem "módulo ainda não portado" | sim (o formato congelado não muda) |
| 2026-10-22 | minor (produto): log cru e inglês na janela do Publicar | `editor/src/publish/publish.overlay.tsx`, `editor/src/deploy/panels.tsx`, `deploy/src/{errors,github}.ts` | as linhas do build/envio em "Detalhes técnicos"; "fetch failed" some e os códigos de rede viram pt-BR (`networkCause`); a resposta da hospedagem vai como "detalhe técnico" e some quando só repete o código ("Not Found"); bytes formatados | sim (as frases mudam; códigos iguais) |
| 2026-10-22 | minor (produto): PUBLICAR.md de programador | `cli/src/commands/build.ts` (`publishGuide`), `editor/dev/publish-route.ts`, `editor/src/publish/publish.overlay.tsx` | o `PUBLICAR.md` abre com "Sem programar (pelo editor do Novelo)" e cita o `LICENSES.txt`; sem "DECISOES #2"; as notas do editor mandam publicar por um destino, nunca para o PUBLICAR.md | sim |
| 2026-10-22 | minor (produto): capa do modelo "não pôde ser preparada neste computador" | `editor/dev/publish-route.ts` | a nota diz a causa (o slide da capa sem imagem que sirva) e o que fazer; o modelo mantém a capa no slide 1 (com imagem nele, a prévia sai) | sim |
| 2026-10-22 | minor (produto): "Publicando… -5 s" | `editor/src/publish/publish.overlay.tsx` | o relógio acerta no começo e nunca fica negativo | sim |
| 2026-10-22 | minor (produto): Opções › Atualizações se contradizia | `editor/src/update/options-section.tsx` | "Este Novelo não se atualiza sozinho… zip novo… guia, seção 4.4" | sim |
| 2026-10-22 | minor (produto): guia velho | `docs/COMO_USAR.md` (data, 2.10, 3.5, 3.6), `docs/TESTE_COM_PESSOAS.md` §10.9 | o Publicar por um destino lembra o endereço e põe a imagem; onde fica o "Publicar ▾"; 3 "já conhecidos" | — |
| 2026-10-22 | testes | NOVOS `tools/privacy/test/{notices,distributed-w15}.test.ts`, `editor/test/{launcher-licenses,w15-ribbon-publish,w15-import-report-texts}.test.ts(x)`, `deploy/test/errors-w15.test.ts`, `cli/test/licenses-w15.test.ts`; `editor/test/{scripts-route,update-ui,w8-publish-notes,deploy-ribbon}.test.ts(x)` (o `deploy-ribbon` esperava os itens do grupo sem `keepLabel`); `editor/e2e/F7-AC1-friend.ts` (+2 conferências: as licenças no pacote extraído; o `LICENSES.txt` no .zip e no itch) | — | — |

**Desvios:** (1) `packages/editor` (launcher, vite.config) e `packages/player/vite.config.ts` importam
`tools/privacy/src/notices.ts` por caminho relativo (o `@novelo/privacy` só exporta o barril, que carrega o dicionário
de `local/`) — pedido ao arquiteto abaixo; (2) o "~4 s sem responder" no começo do Publicar do JANTAR (1.042 slides)
não foi atacado — fica em `TESTE_COM_PESSOAS` §10.9 (já conhecidos) e nos pendentes do editor.

**Medido** (correção final, 22/10):

- Pacote portátil NOVO (`npm run portatil`, 07h48): **56,3 MB, 603 arquivos** (8 a mais: os avisos), 38 s, sha256
  `574331a2…`; varredura de privacidade do zip: **classe A bloqueando 0**, classe B 239; as 3 partes da atualização
  com os avisos (`portableNoticeProblems` = 0 problema): `app` **2.474.219 B** (≤ 2,5 MB), fonts-sharp 17,0 MB, node
  39,5 MB. Árvore exportável: 1.705 arquivos, classe A bloqueando 0, classe B 1.122.
- Placar `local/.cache/editor/F7-AC1/run-2026-10-22-10-49-55.json` (07h49–08h07): **6 partes, todas verdes** —
  (a) **3 rodadas verdes SEGUIDAS** (27/27 ×3; 2 cliques; "No ar ✓" em 43,7 / 41,5 / 37,8 s; o repositório =
  site (965, com o `LICENSES.txt`) menos os excluídos = 962, hashes de blob, 1 commit; 2º envio 1 novo + 2 alterados,
  33.534 B / pack 32.855 B ≤ 41.836 B; canário 0 em 12 lugares com 60 processos filhos); (b) **30/30** (as 28 de antes
  + as licenças no pacote extraído + o `LICENSES.txt` na raiz do .zip e do itch; o JANTAR original em 3 cliques /
  17,4 s, sha256 + data + tamanho iguais); `F7-D2-portable` verde (canário 0 em 7 lugares); `F7-U1-update` tudo verde
  (parte `app` 2,47 MB ≤ 2,5; zip com o atualizador 59,08 MB; Atualizar → 0.9 em 5,8 s); guardas + sem rede +
  canário 6 arquivos / 36 testes + 2 `todo`; E14 **6/6** (engineering 10/10, from-scratch 20/20, keyboard 15/15,
  novice 11/11, portable 12/12).
- A faixa no servidor do pacote novo: "Publicar ▾" COM rótulo (etapa 1) nas 9 larguras de 1024×768 a 1920×1080
  (antes: só ícone de 1280×720 a 1920×1080).
- Originais: 147 arquivos com sha256 + data iguais aos de `local/.cache/w15/AC1/originals-antes.json` (07h55 e
  08h59).
- Portão GLOBAL: **VERDE** (22/10, 08h33–08h58, sem roteiro do Edge ao mesmo tempo): `npm run typecheck` 27 configurações ok; `npm test` **436 arquivos (+3 pulados) / 5.995 testes** (+21 pulados, 2 `todo`) em 23,2 min; `npm run lint` ok. A 1ª rodada (08h08–08h32) teve 1 vermelho, consequência desta correção: `editor/test/deploy-ribbon.test.tsx` esperava os itens do grupo sem `keepLabel` — atualizado (14/14) e o portão rodado de novo inteiro. Prettier `--check` nos caminhos desta correção: ok (os `.md` de registro que já estavam fora do estilo não foram reformatados). Logs: `local/.cache/w15/AC1-final/gate-global*.log` (e `gate1/`).

### W15 — fechamento da F7 (arquiteto de plantão da F7, 22/10/2026)

A **F7 está FEITA no que é automatizável**: todas as tarefas (S0; D1, B1, R1, I1, U1, M1, L1, A1, I2; D2; os ganchos
G1–G16; as pendências da W15 — T1, T2, privacidade) e a **AC1** com 3 revisões independentes e correção final (as duas
seções acima). Este plantão conferiu a saída das guardas da F7, decidiu os pedidos que restavam (tabela "Pedidos da
W15 — fechamento da F7", abaixo), conferiu o guia na interface real do pacote portátil, remontou o pacote e rodou o
portão GLOBAL. Retomada: não havia `CLOSE.f7.json` nem trabalho parcial deste plantão (`local/.cache/w15/CLOSE/` não
existia; 09h05). **Nenhum save, perfil ou versão do formato mudou** (`novelo/1`, `SAVE_FORMAT_VERSION` 1,
`PROFILE_FORMAT_VERSION` igual) e nenhuma linha de `packages/format/src` mudou. Evidência (privada):
`local/.cache/w15/CLOSE/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-22 | arquiteto da F7 (saída das guardas) | NOVO `format/test/f7-close.test.ts` (8) | a F7 **não criou guarda de campo** (G4, G13, `clrChange.tolerance`, `left`/`slice` e os avisos do nome dos módulos de script são aditivos e aceitos por padrão desde que entraram; `ENGINE_ACCEPT` continua `{ f5, f6 }`); o teste prende: a constante e as listas das guardas sem nada da F7; a fixture `minimal` com TODO campo da F7 aceita igual sem opção, com `ENGINE_ACCEPT` e com F5 e F6 recusadas nos 6 pontos de entrada; o manifesto com `projectSha256` sem opção de guarda (`@ts-expect-error`); o `PENDING` das duas varreduras (`format/test/f6-close.test.ts`, `editor/test/f6-guard-sweep.test.ts`) VAZIO; nenhuma guarda de campo da F7 (`f7: 'refuse'`, `refusesF7`, `F7_*_FIELDS`, `F7_ON_DISK`) no código de produção; o teste do teste | item 1 do fechamento: "aceitar por padrão se o AC1 passou" — não havia o que trocar; o teste impede que uma guarda nasça sem ser vista e que a varredura volte a ter pendência | testes |
| 2026-10-22 | arquiteto da F7 (pedido B1 5 — dono do `@novelo/assets`) | `assets/src/audio.ts`, `assets/test/audio.test.ts` (+3) | `ffmpegEnv(env?, platform?)`: o processo do ffmpeg (e o `-version` da procura) recebe um ambiente EXPLÍCITO e mínimo — Windows: `SystemRoot`/`windir`, `PATH` do sistema, `TEMP`/`TMP`; fora dele: `PATH` padrão e `TMPDIR` | regra 3 do PLANO_F7 (nada do ambiente do editor/CLI no filho — 2ª camada; o `@novelo/deploy` já apaga as variáveis dele) | sim (saída e cache do áudio iguais; a conversão de verdade com o `ffmpeg-static` verde COM o ambiente mínimo) |
| 2026-10-22 | arquiteto da F7 (pedido 1d da I1 / "Pedidos da W15 — T2") | NOVO `importer/vitest.e2e.config.ts`, `importer/vitest.config.ts` (`exclude`), `vitest.config.ts` (raiz), `importer/test/e2e-worker-real.test.ts` (só o cabeçalho) | projeto opt-in **`importer-e2e`** (o `e2e-worker-real` no Edge sai do projeto `importer`; pulado sem `NOVELO_E2E_I1=1`) — as 3 partes juntas, como a T2 deixou escrito | o `npm run gate -- importer` passa a incluir o projeto `-e2e` (o `scripts/gate.ts` já sabia); o teste de MEDIDA fica fora do projeto de conferência | sim (`importer` 27 arquivos + `importer-e2e` 1 pulado) |
| 2026-10-22 | arquiteto da F7 | `CHANGELOG.md` | a entrada **F7 — Publicação com 1 clique e extras** (pedido da AC1) | registro para o Erick e para quem ler a engine pública | — |
| 2026-10-22 | arquiteto da F7 (guia conferido na interface real) | `docs/COMO_USAR.md` (cabeçalho, §2.12, §2.13, §2.14, §4.1, §4.2, §4.4) | sonda no pacote portátil extraído (servidor do próprio pacote, `NOVELO_TEST=1`, cópia da fixture sintética; `local/.cache/w15/CLOSE/como-usar-probe.ts`): **54/54** — o que mudou no guia: §2.12 os nomes dos botões (Escolher pasta do jogo…/Escolher arquivos…), "Genérico — recomendado" e **Onde salvar**; §2.13 a guia **Formato da Imagem › Ajustar** (e onde fica o Restaurar Imagem Original); §2.14 **Jogo › Projeto** e os botões **Pasta de imagens…**/**Arquivo do PowerPoint…**; §4.1 `zip 56.3 MB`, os avisos de licença e a parada do empacotador sem a licença do Node; §4.2 "uns 56 MB"; §4.4 o zip do `npm run portatil` não se atualiza sozinho (como a Opções › Atualizações diz) e o 1º zip com o atualizador é o `--release` do Erick; "uns 2,5 MB" (era 2,1) | item 3 do fechamento ("COMO_USAR conferido com a interface real") | documentação |
| 2026-10-22 | arquiteto da F7 | `local/dist/novelo-editor/Novelo-portatil.zip` (privado) | **pacote portátil remontado** com o guia final (`npm run portatil`, 09h21, 33 s): 56,3 MB, 603 arquivos, sha256 `b02af82d…`; em relação ao da AC1 (`574331a2…`, guardado em `local/.cache/w15/CLOSE/`) mudaram só o servidor (5 pedaços do `app/chunks` e o `server.mjs` — o ambiente do ffmpeg) e o `COMO_USAR.txt`; varredura de privacidade do zip: classe A bloqueando 0, B 239; parte `app` da atualização 2.474.428 B (era 2.474.219; ≤ 2,5 MB); a sonda de 54 no pacote novo: 54/54 | o amigo recebe o guia conferido | — |
| 2026-10-22 | arquiteto da F7 | `docs/PLANO_F7.md` (aviso no topo, §0 "FECHAMENTO da F7", tabela do §2, pendências do §2.2, nota no §5), `docs/ROADMAP.md` (W10–W15, "Situação por fase" F6 e F7), `docs/TESTE_COM_PESSOAS.md` (o zip de referência do §10), `packages/{format,importer,assets}/CONTRACT.md`, este arquivo; `local/RELATORIO_F7.md` (privado, para o Erick) | documentação | — | — |

**Incidente (registrado):** às 09h26, um comando de edição deste plantão (um `node -e` entre aspas duplas, com crases no
texto) fez o shell rodar `npm run publicar-engine` por substituição de comando. A exportação refez a cópia da engine em
`local/.cache/publicar-engine/2026-10-22/novelo` (a da AC1, com o `fflate` copiado à mão, foi substituída) e começou o
`typecheck` NA CÓPIA (≈ 3 min) enquanto o `npm test` do portão GLOBAL deste plantão rodava; parada às 09h30 (`taskkill` da árvore). Conferido
depois: `git status` = o de antes + só os caminhos deste plantão, `node_modules` intacto (as junções do workspace e os
pacotes), o `CHANGELOG.md` não foi tocado pelo comando parado. Nada saiu da máquina (a exportação só copia e roda o
portão na cópia). Os scripts de edição deste plantão passaram a ser arquivos com heredoc entre aspas simples.

**Portão GLOBAL do fechamento:** **VERDE em tudo, 0 vermelho** (22/10, 09h25–09h51; logs em
`local/.cache/w15/CLOSE/gate-global*.log`): `npm run typecheck` **27 configurações ok** (09h25); `npm test` (09h25–09h49,
1.438 s): **440 arquivos — 437 verdes + 3 pulados** (os opt-in; o `importer-e2e` novo entre eles), **6.029 testes —
6.006 verdes, 21 pulados, 2 `todo`, 0 vermelho** (+1 arquivo e +11 testes desde a correção final da AC1: `f7-close` 8 e
`audio` 3), inclusive os grupos do Edge; `npm run lint` **ok** (09h51). Rodou com ~3 min do `typecheck` da cópia da engine
ao mesmo tempo (incidente acima) — nenhum vermelho. Depois do portão, a constante de teste do `audio.test.ts` passou
a um valor SEM o formato de token (a varredura de privacidade dos caminhos deste plantão acusou classe A `secret` no
`ghp_…` sintético); `npm run gate -- assets` verde de novo (10 / 80).

**Portões das tarefas** (logs em `local/.cache/w15/CLOSE/gate-*.log`): `format` **OK** (19 arquivos / 472 testes,
Prettier); `assets` **OK** (10 / 80); `importer` **OK** (27 + 1 pulado / 464 + 8 pulados — o `importer-e2e` dentro).
Prettier `--check` nos caminhos de código deste plantão: ok; `docs/COMO_USAR.md`, `CHANGELOG.md` e os 3 `CONTRACT.md`
continuam no estilo; o `ROADMAP`, o `PLANO_F7` e este arquivo já estavam fora do estilo antes e não foram
reformatados (as linhas novas seguem o estilo de cada um).

**Originais**: 147 arquivos com sha256 + data de modificação iguais aos do fim da AC1 no começo deste plantão (09h05)
e no fim (09h51): **0 diferente em 147** (`local/.cache/w15/CLOSE/originals-{inicio,fim}.json`). Nenhum token real e
nenhuma publicação de verdade (este plantão não rodou roteiro de publicação; a sonda do guia usou o servidor do pacote
com `NOVELO_TEST=1` e o Publicar só gerou a pasta, numa pasta temporária); nada de `local/` no repositório; nenhum
commit/push/stash/checkout/reset/clean/restore. Privacidade (`tools/privacy` `scan` em cada caminho deste plantão):
classe A bloqueando **0** em todos (depois da troca da constante do teste).

### W16 — tarefa C: toque no celular e casos do player (dono de player/runtime/render nesta onda, 22/10/2026)

Pendências da F6/F7 no player e no runtime: o "1º toque que não chega" no Android emulado (RELATORIO_F6 §4.4; "Pedidos
da W13 — fechamento da F6", L11) e os dois slides SEGUIDOS com o mesmo minigame de script que falhou sem internet
(L04-B). Retomada: havia trabalho parcial desta tarefa (`local/.cache/w16/C/progress.md`). Nenhum save, perfil ou versão
do formato mudou; nenhuma linha de `packages/format` nem de `packages/render` mudou. Detalhes, decisões e números:
`runtime/CONTRACT.md` e `player/CONTRACT.md`, seções W16. Evidência (privada, só IDs e números): `local/.cache/w16/C/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-22 | tarefa C (W16) | `runtime/src/dom/game-runtime.ts` (`scriptFailed`, `forgetScriptFailures` no `enter`, guarda "só a carga em uso", `reloadScripts` limpa a marca), `runtime/src/dom/game.ts` (doc do `GameOptions.scripts`), NOVO `runtime/test/dom-w16-scripts.test.ts` (5) | a falha de CARGA de um script do projeto vale só para a ENTRADA de slide em que aconteceu: o slide seguinte que usar o módulo pede de novo ao carregador. Decisão (DECISOES #5/#19): o cartão Vencer/Perder/Pular é a queda do minigame DAQUELE slide e cada slide de minigame é um desafio com os destinos dele — o cartão já respondido NÃO vale para o 2º; sem internet, o cartão DELE; com ela de volta, o minigame | antes, a falha ficava guardada até o player pedir `reloadScripts` no evento `slide` — que vem DEPOIS de o slide novo resolver o módulo: o 2º de dois slides seguidos com o mesmo minigame mostrava o cartão sem tentar, mesmo com a internet de volta. A/B: sem o `forgetScriptFailures`, 3 vermelhos; sem a guarda, 1 | sim — carga boa continua 1× por módulo; dentro da mesma entrada a falha continua guardada; sem internet, 1 pedido a mais por slide (falha em ms) |
| 2026-10-22 | tarefa C (W16) | `player/src/scripts.ts` (`PlayerScripts.loader` desmarca a falha quando a carga dá certo; comentário do módulo), `player/src/app.ts` (comentário do `forgetFailedScripts`), `player/test/scripts.test.ts` (bloco W16, 3) | o lado do player do item acima: o app inteiro com o `importScript` falso — ainda sem internet o 2º pede de novo (`&r=<n>`) e mostra o cartão DELE, que decide os destinos DELE; a internet volta com o 1º cartão na tela → respondido, o 2º JOGA; a marca `stale` de uma falha velha sai quando a carga seguinte dá certo | sem o desmarcar, `loadFailed` continuava verdadeiro e o app esquecia no runtime um módulo já carregado. A/B: sem o conserto do runtime, 2 vermelhos; sem o desmarcar, 1 | sim |
| 2026-10-22 | tarefa C (W16) | `runtime/test/e2e-logic.test.ts` ((d) e (h)), `runtime/test/e2e-logic/main.ts` (`__l02.inputs()`) | o "1º toque que não chega" (~1 de 7 no portão da W13): **é do roteiro sob carga, não do player nem do runtime** — o toque SEMPRE chega à janela e ao alvo e o jogo SEMPRE conta (0 perdido em mais de 1.000 toques medidos em sessões novas: o roteiro (d) com e sem carga, CPU 6× mais lenta e o PLAYER de verdade — 50 sessões × 6 toques desde o "Toque para jogar"); o roteiro lia o `Placar` 150 ms depois do `tap()` e numa sessão nova com a máquina cheia a confirmação do toque e os quadros variam muito (medido: `tap()` até 5,6 s; página 1,5 s sem quadro). Agora espera a condição (`waitPlacar`, até 2 s, com o diagnóstico de janela × alvo × quadros na falha); as asserções do "NÃO" esperam 2 quadros | prazo fixo × quadro atrasado; um toque perdido de verdade continua vermelho (2 s) e diz onde parou | sim (só teste) |
| 2026-10-22 | tarefa C (W16) | `runtime/CONTRACT.md`, `player/CONTRACT.md` (seções W16), este arquivo | registro | — | — |

**Item 3 da tarefa** (pendências do player/runtime em "Pedidos da W15 — fechamento da F7"): nenhuma cabe em
`packages/{player,runtime,render}` — as da tabela são da CLI, do editor, do importador, das configs, da exportação ou do
Erick; as do player/runtime da F6/F7 já estavam feitas (conferido no código).

**Sem regressão:** portão `runtime` **OK** (runtime + runtime-e2e no Edge: 28 arquivos — 27 + o `e2e-f5` opt-in —, 392
testes — 387 + 5 pulados; 263 s); portão `player` **OK** (player + player-e2e no Edge: 35 arquivos — 34 + 1 pulado —,
232 testes — 226 + 6 pulados; 930 s); os 3 jogos nos **10 roteiros da W7** (o driver da AC1, `local/.cache/w16/C/w7/`)
contra sites ESPELHO = o player de HOJE (build de produção com a W16) + o `game/**` publicado de `local/dist/<jogo>`
(junção só leitura; nada escrito lá): **10/10 ok**; contra os resultados da AC1 (W15) só as famílias de diferença já
conhecidas (o passeio sem rede do `22-bgm` anda 1 slide a mais/menos conforme as imagens que falham; datas dos slots e
um `ERR_ABORTED` do vídeo no `27-pause`) — as mesmas que a AC1 viu contra a L02. O `runtime/test/e2e-logic.test.ts` 20×
seguidas (Edge novo por rodada) com 8 processos queimando CPU além das outras tarefas: os toques **20/20**; 3 vermelhos
no relógio de PAREDE do QTE do (h) (`:541`, até 23,8 s para 3 s de jogo; o tempo de jogo certo) — CPU esgotada, asserção
mantida (registrado no `runtime/CONTRACT.md`). Privacidade: `tools/privacy` `scan` em cada caminho desta tarefa — classe
A bloqueando **0**; `cli.ts tree`: 1.717 arquivos, classe A bloqueando **0** (classe B 1.123, só relatada). Nenhum
commit/push/stash/checkout/reset/clean/restore; nenhuma publicação, rede ou token reais; originais não abertos.

### W16 — tarefa D: pequenos de forma e acabamento (dono de cli, importer, assets, `editor/src/{map,import}` nesta onda, 22/10/2026)

As pendências pequenas do fechamento da F7 (RELATORIO_F7 §5) e da F6 (RELATORIO_F6 §6). Retomada: havia trabalho
parcial desta tarefa (`local/.cache/w16/D/progress.md`). Nenhum save, perfil ou versão do formato mudou; nenhuma linha
de `packages/format` mudou. Detalhes, decisões e números: `cli/CONTRACT.md`, `importer/CONTRACT.md`,
`assets/CONTRACT.md` e `editor/CONTRACT.md`, seções "W16 — D". Evidência (privada, só IDs e números):
`local/.cache/w16/D/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-22 | tarefa D (W16) | `cli/src/config.ts` (`CLI_CONFIG.publish.catalogOrigin: false`), `cli/src/commands/build.ts` (`publishedProject`), NOVO `cli/test/build-w16.test.ts` (3) | item 1: o `project.json` PUBLICADO (e o da prévia) sai sem a `origin` das faixas (músicas), tabelas e variáveis | pedido da limpeza de privacidade da W15: o site não precisa saber de que arquivo do original cada uma saiu; o player não lê. Controle: com `catalogOrigin: true` os 3 testes ficam vermelhos | sim — campo opcional no formato; os 3 sites ANTES × DEPOIS: Salve e JANTAR com `game/**` igual (só o `builtAt` do `build.json`; não tinham o campo), SUB `project.json` 215.339 → 213.496 B (−1.843 B) = o de antes sem 46 `origin` de faixa, 4 de tabela e 7 de variável, o resto igual; o projeto em `local/projects` continua com o campo |
| 2026-10-22 | tarefa D (W16) | `importer/src/{media/media.ts,pipeline.ts,worker-protocol.ts,worker-serve.ts}`, `editor/src/import/host.ts`, NOVOS `importer/test/have-w16.test.ts` (6) e `editor/test/import-have-w16.test.ts` (2), `editor/test/import-core.test.ts` (o Worker antigo) | item 2a: `start.have` (`<id>.<ext>` → bytes): o que o destino já tem não vai ao `sink` (nem é relido da pasta de dados); `AssetStreamStats.have/haveBytes`; `CoreImportOptions.have`; `haveOf` (só `<16 hex>.<ext>` → inteiro ≥ 0); o hospedeiro manda o `have` e soma `skippedInWorker` | pedido 10 da I2: numa reimportação cada asset ia à página só para voltar no `ack`. JANTAR (CÓPIA, Edge, Worker de produção): 460 mensagens / 149 MiB a menos por reimportação (0 / 0); tratadores da página 34–44 → 17–19 ms; `start`→`done` 5,60 → 5,27 s (mediana) | sim — aditivo; Worker sem `have` = o de antes (o hospedeiro confirma sem enviar); o projeto sai igual |
| 2026-10-22 | tarefa D (W16) | `importer/src/vba/vba.ts` (`VbaReaderMissingError`, `assertCfbReader`), `importer/src/pipeline.ts`, NOVO `importer/test/vba-reader-w16.test.ts` (4) | item 2b: sem o leitor de CFB (`cfb` vazio no empacotamento) a importação PARA com a mensagem do ambiente | pedido 7 da I2 (a): antes, um aviso `vba.parse` por arquivo, como se o original estivesse estragado, e o projeto sem macros nem músicas, em silêncio | sim — só muda o caso do ambiente quebrado |
| 2026-10-22 | tarefa D (W16) | NOVO `editor/src/map/preload.ts`, `editor/src/map/MapView.tsx`, NOVO `editor/test/map-preload-w16.test.tsx` (8) | item 4: pré-carga das imagens do slide dos blocos prováveis (o ponteiro entrando; os ligados ao selecionado; os à vista com o mapa parado), baixadas e decodificadas, com `focus` no clique (cancela o resto, o palco tem a vez) | pendência da L09 (c): o palco esperava as imagens no clique num bloco. Mediana do clique → slide visível (Edge, build de produção, A/B intercalado): Salve 155–436 → 31–37 ms, JANTAR 490–518 → 24–34 ms, SUB 686–711 → 40–57 ms (a cauda que sobra é a fila da faixa de miniaturas/servidor: pedido abaixo) | sim — só visão |
| 2026-10-22 | tarefa D (W16) | `assets/src/variant.ts` (`AssetIdentity`, `VariantContext.identity?`, `projectFileIdentity`, `VARIANT_DIGEST_MEMO`), `assets/src/build.ts` (contexto padrão com identidade; `planFingerprint` em paralelo), `assets/src/index.ts`, NOVO `assets/test/variant-warm-w16.test.ts` (6) | o pedido de variante QUENTE não relê o original nem refaz o SHA-256 dele (lembrado por identidade do arquivo) e consulta as seções em paralelo | achado ao medir o item 4: o servidor do editor pede variante por imagem do palco e por miniatura; o pedido quente custava a leitura inteira do original + uma ida ao disco por seção. 2× por pedido, rajada de 20 de 2 a 3,5× | sim — a CHAVE do cache é a mesma (caches existentes valem); numa conversão os bytes lidos mandam; os 3 sites reconstruídos com o pacote novo: `game/**` IDÊNTICO arquivo a arquivo |
| 2026-10-22 | tarefa D (W16) | `assets/CONTRACT.md` | item 3: desenho (NÃO aplicado) da entrada própria dos avisos de licença: `@novelo/assets/notices` | os arquivos que mudariam (`tools/privacy/src/notices.ts`, os dois `vite.config.ts`, o lançador) são de outras tarefas nesta onda; grafo conferido: 0 ciclos hoje e com o desenho, 1 com o subcaminho `@novelo/privacy/notices` | — (pedido abaixo) |
| 2026-10-22 | tarefa D (W16) | `editor/test/import-route.test.ts` (1 asserção) | o caso "perfil do catálogo" lê o corpo do `report.html` | vermelho nas 2 rodadas completas do portão do editor (e na exportação da tarefa A): 58,0 s dos 60 s do caso eram o `s.close()` esperando o `keepAliveTimeout` de 60 s do servidor do teste (W15, L01 8) por causa do corpo não lido; agora 0,4 s | sim (só teste) |
| 2026-10-22 | tarefa D (W16) | — | item 5: a entrada `@novelo/deploy/browser` e o `startEditor` com o player em dia AINDA faltam; nenhum dos dois arquivos é desta tarefa (a tarefa B mexeu em `editor/src/deploy/flow.ts` e `editor/src/publish/**`, não nos imports nem em `packages/deploy`) | — | — (pedidos abaixo) |
| 2026-10-22 | tarefa D (W16) | `cli/CONTRACT.md`, `importer/CONTRACT.md`, `assets/CONTRACT.md`, `editor/CONTRACT.md` (seções W16 — D), este arquivo | registro | — | — |

**Sem regressão:** portões `importer` **OK** (`importer` + `importer-e2e`: 29 arquivos + 1 pulado / 474 testes + 8
pulados, 168 s), `assets` **OK** (11 / 86), `cli` **OK** (19 / 207) e `editor` **OK** (219 / 2.507, 592 s) — todos com
typecheck e o Prettier dos caminhos desta tarefa. Privacidade: `cli.ts tree` 1.717 arquivos, classe A bloqueando **0**
(classe B 1.123, só relatada). Originais: 147 arquivos com sha256 + data de modificação iguais antes (10h00) e depois
(18h30) — **0 diferente** (o JANTAR medido numa CÓPIA). Nenhum commit/push/stash/checkout/reset/clean/restore; nenhuma
publicação, rede ou token reais. A linha de base dos sites em `local/dist` NÃO foi regravada (outras tarefas usam a
pasta): o próximo `novelo build`/Publicar já sai sem a origem do catálogo.

### W16 — B: o começo do Publicar de projeto grande (dono do Publicar no editor; 22/10/2026)

O "~4 s sem responder" no começo do Publicar do JANTAR (revisão de produto da AC1; `TESTE_COM_PESSOAS` §10.9) foi
MEDIDO no Edge (build de produção, cópia do JANTAR, servidor do pacote portátil): o thread principal **não trava**
(nenhuma long task > 200 ms no começo do Publicar com a máquina normal); a janela ficava parada em "Gerar o site"
esperando o pedido das configurações de publicação, que ficava na FILA do navegador (6 conexões) atrás das imagens da
abertura — 0,07–26,6 s, mediana 4,2 s em 18 rodadas. Correção no cliente: o clique já mostra o progresso (1–3 ms),
1 pedido em vez de 2, nota explicando a espera > 1,5 s. Nada mudou no que é publicado (site do JANTAR igual byte a
byte, menos a hora do `build.json`) nem nas garantias (planId de uso único, confirmação, token só no servidor).
Detalhes e números: `packages/editor/CONTRACT.md`, seção "W16 — B". Evidência (privada): `local/.cache/w16/B/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-22 | W16 — B | `editor/src/publish/flow.ts` | `beginPublish(store)` + `publishStarting(store, start)` (NOVOS, exportados); `preparePublish(env, keep?, start?)` e `publishProject(env, start?)` com o 3º/2º parâmetro OPCIONAL (continuam o começo já mostrado, sem recusar por "ocupado"); `PlannedView.clientMs.start?` e `Prepared.ms.start` (medida) | a janela responder NO CLIQUE | sim (parâmetros opcionais; sem eles = como antes) |
| 2026-10-22 | W16 — B | `editor/src/deploy/flow.ts` | `startPublish` chama `beginPublish` antes de esperar as configurações; `SLOW_SETTINGS_MS` (1,5 s) + `PUBLISH_WAITING_NOTE` (NOVA, exportada); outro projeto aberto na espera = nada gravado nem gerado; `planDestination(env, id, start?)` | idem | sim |
| 2026-10-22 | W16 — B | `editor/src/publish/publish.overlay.tsx` | sem o 2º GET de configurações com um Publicar em andamento; "Preparando a publicação…" até o destino ser conhecido; `data-testid="publish-elapsed"` | 1 pedido na fila em vez de 2; não prometer "Publicando…" sem saber o destino | sim |
| 2026-10-22 | W16 — B | NOVO `editor/test/w16-publish-start.test.tsx` (7) | o clique já em progresso antes das configurações; 1 pedido; nota; relógio do clique e nunca negativo; configurar/outro projeto/começo velho como antes; `clientMs.start` | prende a correção | testes |
| 2026-10-22 | W16 — B | `editor/e2e/F7-D2-lib.ts` (`waitPhase`) | para NA HORA quando a janela cai numa fase final não pedida (`failed`/`refused`) e, no tempo esgotado, diz a fase e a falha da janela | uma rodada da AC1 com a máquina sem CPU esgotou 600 s sem dizer onde estava | sim (só roteiro) |
| 2026-10-22 | W16 — B | `editor/CONTRACT.md` (seção "W16 — B"), este arquivo | registro | — | — |

Roteiros no Edge, árvore inteira da W16: `F7-AC1-erick.ts --rounds 3` (AC1 (a)) **VERDE, 3 × 27/27**; `F7-D2-publish.ts`
**VERDE 46/46, 2 vezes** (1º Publicar 39,4 / 41,2 s; do clique ao começo do preparo 64 / 51 ms). Dois vermelhos antes
(45/46, só a meta de 3 min com a etapa "site" do SERVIDOR lenta e a máquina carregada) e uma rodada da AC1 parada 600 s
com 100 % de carga — a D2 numa árvore ISOLADA (HEAD + só a B) deu 37,7 s / 31,1 s, e a mesma árvore inteira variou de
131,8 s a 35,8 s na 2ª publicação em meia hora: carga das tarefas simultâneas, não código (detalhes no `CONTRACT.md`).

### W16 — tarefa A: a engine pública pronta para quando o Erick quiser publicar (dono da exportação; 22–23/10/2026)

Pendência da AC1 ("Pedidos da W15 — AC1" → dono da exportação): o item 8 do `npm run publicar-engine` (portão GLOBAL na
CÓPIA) ficava vermelho só na cópia — 6 testes da CLI. **Causa medida:** o `node_modules` da cópia era de JUNÇÕES para o
do repositório; o `realpath` do `fflate` (que o kit dos scripts puxa via `runtime/src/core/save.ts`) saía da cópia e a
confinação `novelo:kit-so-engine` da CLI (`engineDirs()` = `realpath` de `<raiz>/packages` e `<raiz>/node_modules`)
recusava ("o kit importou fflate, que não é da engine"). Sonda (`local/.cache/w16/A/probe-kit.mjs`): no repositório tudo
dentro; na cópia de junções, só o `fflate` fora. **Nada a mudar na CLI nem nos testes** (num `npm ci` o `node_modules` é
real). Detalhes, decisões e a tabela das 6 rodadas: `tools/privacy/CONTRACT.md`, seção "W16 — A". Evidência (privada):
`local/.cache/w16/A/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-22 | tarefa A (W16) | `tools/privacy/src/export.ts` (`mountNodeModules`, `thirdPartyOutside`, `resolveCheck`) | o `node_modules` da cópia como o de um `npm ci`, sem instalar nem baixar: terceiros em pastas REAIS com os arquivos por LINK FÍSICO (0 byte copiado), `@novelo/*` junção para os pacotes EXPORTADOS, aninhados idem; terceiro com `realpath` fora da cópia → "não pronta" | a causa acima. Os 6 da CLI VERDES na cópia nova em todas as rodadas completas (run2–run5) | sim — só a pasta da exportação (em `local/.cache`) |
| 2026-10-22 | tarefa A (W16) | idem (`nodeModulesStamp`, `recordMirror`, `takeMirror`, `MirrorRecord.scope`, `NodeModulesMount.rootMirror`) | reuso do espelho (mesmo carimbo do lockfile do npm): MOVIDO para a exportação nova em 2 s (montar: 160–232 s); um espelho por vez; o registro conta só a raiz (o 1º contava os aninhados de novo a cada reuso: 660 → 661) | 82 mil links por exportação | sim |
| 2026-10-22 | tarefa A (W16) | idem (`runGate`, `retryOneByOne`, `isStarved`, `parseVitestErrors`, `untilStarted`, `GATE_STARVED_*`) | ≤ 10 arquivos que falham repetem UMA vez, cada um SOZINHO; rodada perdida porque a máquina não iniciou processos (0xC0000142) roda de novo INTEIRA; rodada com erros não tratados do Vitest nunca vira repetição por arquivo (vermelho); logs velhos do portão apagados | run1: 426 erros não tratados com 22 de ~430 arquivos rodados — a repetição por arquivo daria VERDE FALSO; run3: repetidos juntos, o `f6-close` disputava a CPU com o `integration-real` | sim |
| 2026-10-22 | tarefa A (W16) | idem (`--com-local` + `--gate`, `exportVerdict`, `renderExportReport`, `treeDrift`) | o `npm test` INTEIRO de novo com o `local/` simulado; veredito "pronta"/"não pronta" com os passos do Erick (pasta NOVA sem `node_modules`, `git init`, 1 commit noreply, repositório NOVO e VAZIO, o push dele) no terminal e em `relatorio.md`; NOTA quando o repositório muda durante a exportação | o critério do L1; run3: a cópia pegou um arquivo da tarefa B no meio da edição (o `lint` da cópia vermelho, o do repositório verde) | sim |
| 2026-10-22 | tarefa A (W16) | `tools/privacy/src/checklist.ts`, `package.json` (descrição), `test/tools.test.ts`, NOVO `test/export-gate.test.ts` (17) | item 8 com as duas rodadas, a repetição, as rodadas perdidas e os erros não tratados | — | sim |
| 2026-10-22 | tarefa A (W16) | `tools/privacy/CONTRACT.md` (seção "W16 — A"), este arquivo | registro | — | — |

**Medido** (`npm run publicar-engine -- --com-local`, cópia nova em `local/.cache/publicar-engine/<data UTC>/novelo`;
nada no repositório, nada de rede): **run6 (23/10, 02h40–03h20, máquina livre): `ENGINE PÚBLICA: PRONTA`, saída 0, 40
min 25 s** — checklist 1–4 e 6–9 ok, 5 manual (o 1º commit é do Erick); sem `local/`: typecheck 29 s, 5.714 testes em
989 s (0 ✗, 344 pulados — dados reais), lint 76 s; COM `local/`: 6.069 testes em 1.293 s (0 ✗); nenhuma repetição; o
repositório não mudou durante a rodada. O relatório (`local/.cache/publicar-engine/2026-10-23/relatorio.md`) lista o
que o Erick faz. Antes, com a máquina disputada (as tarefas B/C/D e, à noite, um lote de cálculo de fora da engine —
6–15 processos `node` de cálculo pesado), as rodadas run2–run5 ficaram "não pronta" só por orçamentos de TEMPO; A/B: o
`fidelity/e2e-fixture` "< 60 s" (que nem usa `local/`) falhou IGUAL no REPOSITÓRIO no mesmo momento (184 s às 01h15). Tempo
de uma exportação: 40 min com a máquina livre (montagem do espelho do zero 160–232 s; reaproveitada 2 s; cópia 11–16 s;
varredura 16–25 s); 93–128 min com ela disputada. Portão `tools/privacy` **OK** (145 testes); privacidade: classe A
**0** na cópia (1.717 arquivos) e nos distribuídos. Nenhum commit/push/stash/checkout/reset/clean/restore; nada
publicado; originais não abertos.

### W16 — fechamento (arquiteto de plantão; 23/10/2026)

A **W16 está FEITA**: as 4 tarefas — A (a engine pública pronta), B (o começo do Publicar de projeto grande), C (o
toque no celular e o minigame de script que falhou sem rede), D (pequenos de forma e acabamento) — com verificação
independente (as 4 `pass`, só achados menores: `local/.cache/w16/{A,B,C,D}.verify.json`). Este plantão aplicou os
pedidos que ficaram ENTRE as tarefas (os arquivos eram de outra tarefa na mesma onda), os achados menores dos
verificadores que pediam código, rodou no Edge os roteiros que o `startEditor` novo pedia e o portão GLOBAL. Retomada:
não havia `CLOSE.w16.json` nem trabalho parcial deste plantão (`local/.cache/w16/CLOSE/` não existia; 04h16). **Nenhum
save, perfil ou versão do formato mudou** (`novelo/1`, `SAVE_FORMAT_VERSION` 1, `PROFILE_FORMAT_VERSION` igual) e
nenhuma linha de `packages/format/src` mudou. Evidência (privada): `local/.cache/w16/CLOSE/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-23 | arquiteto (pedido da D; AC1) | NOVO `assets/src/notices.ts`, `assets/package.json` (`"./notices"`; `vite` 8.3.4 nas `devDependencies`, só o tipo), `tools/privacy/src/notices.ts` (só reexporta), `tools/privacy/package.json` (+`@novelo/assets`), `package-lock.json` (as 2 linhas, à mão — nada instalado), `player/vite.config.ts`, `editor/vite.config.ts`, `editor/launcher/package.ts`, `cli/src/config.ts` (`playerSources`) | os avisos de licença por entrada própria, **`@novelo/assets/notices`** — o desenho da D (`assets/CONTRACT.md`), como estava | os 3 consumidores importavam `tools/privacy/src/notices.ts` por caminho relativo (o subcaminho `@novelo/privacy/notices` fecharia o ciclo player → privacy → cli → player); grafo com 0 ciclos | sim — o `LICENSES.txt` do player igual byte a byte; um `npm run portatil` seco (fora de `local/dist`): os 34 arquivos de licença iguais aos do zip da W15 |
| 2026-10-23 | arquiteto (D2 1b / S0; desenho da D) | NOVO `deploy/src/browser.ts`, `deploy/package.json` (`"./browser"`), `deploy/tsconfig.src.json`, `deploy/test/limits.test.ts` (+1), `editor/src/deploy/{protocol,targets}.ts` | a entrada pura **`@novelo/deploy/browser`** (tipos, `config`, `publish-file`, `limits`, plano e regras; o `redact` fica fora: usa `Buffer`); os 4 imports relativos do editor trocados | — | sim |
| 2026-10-23 | arquiteto (L11 4) | `editor/e2e/support.ts` (`StartEditorOptions.freshPlayer`, `serverWithPlayer`) | o `startEditor` dos roteiros com o player EM DIA por padrão (o `resolvePlayerDist` da CLI quando não vem `server.playerDist`) | os roteiros serviam o `packages/player/dist` como estivesse (o de 16/10 recusava layouts da F5) | sim (só roteiro; `freshPlayer: false` = o de antes) — no Edge: `E12-preview` ok, `run-all` (smoke, engineering, from-scratch, keyboard, novice) 5/5, `V08-chapter` 27/27, `V08-play` 10/10 |
| 2026-10-23 | arquiteto (verificador da B, achado 1) | `editor/src/deploy/flow.ts` (`PUBLISH_WAIT` — `slowMs` 1,5 s, `giveUpMs` 120 s —, `SETTINGS_TIMEOUT_FAILURE`, `failWith(store, f, extra?)`), `editor/test/w16-publish-start.test.tsx` (+4) | o Publicar DESISTE se as configurações não chegarem em 120 s: fase `failed` com o que fazer, nada gravado/gerado/enviado; o clique seguinte tenta de novo; com a janela fechada na espera, aviso na barra e o próximo Publicar abre na falha | desde a W16 o clique já põe a janela em progresso (botão desabilitado) antes de esperar o servidor — um pedido que nunca respondesse deixava a janela presa sem "tentar de novo"; o prazo fica muito acima da fila medida (≤ 40,6 s) | sim |
| 2026-10-23 | arquiteto (verificador da C, achado 1) | `editor/src/code/live.ts` (`refused`), `editor/test/code-preview.test.tsx` (+1) | o carregador da prévia guarda a RECUSA do empacotador pela impressão digital dos scripts + a entrada: o mesmo erro sem outro POST; script mudado ou falha da rota pede de novo | o `forgetScriptFailures` da tarefa C (o 2º slide seguido tenta de novo) fazia a prévia do editor reempacotar um script quebrado a cada entrada de slide. A/B: sem a guarda, 2 empacotamentos em vez de 1 | sim (o runtime não mudou) |
| 2026-10-23 | arquiteto (verificador da D, achado 1) | `editor/src/map/preload.ts` (`revivableSlidePreloader`), `editor/src/map/MapView.tsx`, `editor/test/map-preload-w16.test.tsx` (+2) | a pré-carga do Mapa sobrevive à montagem dupla do `<StrictMode>` (nasce no 1º uso e de novo depois de cada `dispose`) | no desenvolvimento (`npm run dev`, roteiros sem build) a pré-carga ficava desligada depois da 1ª montagem. A/B: sem o conserto, o caso do StrictMode vermelho | sim (na produção = o de antes) |
| 2026-10-23 | arquiteto (verificador da A, achados 2 e 1) | `tools/privacy/src/export.ts` (`exportVerdict`, passo 4), `tools/privacy/test/export-gate.test.ts` (+2 asserções), `tools/privacy/CONTRACT.md` ("W16 — A"), este arquivo (seção "W16 — tarefa A") | a versão SEGUINTE da engine pública por `robocopy <cópia nova> <pasta pública> /MIR /XD node_modules .git`; o modelo da CPU, a memória e o outro projeto da máquina fora da árvore pública | o `/E` deixaria na pasta pública (e no commit) o que saiu da engine | sim |
| 2026-10-23 | arquiteto (pedidos da D e da A) | `editor/test/import-support.ts` (`CLOSE_GRACE_MS`), `editor/test/code-app.test.tsx` ((g) com `hidden: true`), `format/test/f6-close.test.ts` (`SWEEP_TIMEOUT_MS` 30 s) | testes mais firmes sob carga: o `close()` do servidor de teste não espera os 60 s do `keepAliveTimeout`; o botão do diálogo de confiança achado mesmo com a superfície `aria-hidden` (Tabster do Fluent no happy-dom); a varredura de texto do formato com prazo de 30 s | vermelhos intermitentes do portão do editor e da exportação | só testes |
| 2026-10-23 | arquiteto (verificador da D, achado 2) | `assets/src/index.ts` | o barril editado pela D (`projectFileIdentity`, `VARIANT_DIGEST_MEMO`, `type AssetIdentity`) **RATIFICADO** | aditivo; o barril é do arquiteto | sim |
| 2026-10-23 | arquiteto | `docs/TESTE_COM_PESSOAS.md` (§9.4, §9.8, §10.9), `docs/PLANO_F6.md` (§0, nota 5), `docs/F7_DESENHO.md` §11, `docs/PLANO_F7.md` (topo, §2.2), `docs/PUBLICAR_ENGINE.md` (§4 item 8, §6, §7), `docs/DEPENDENCIAS.md`, `docs/ROADMAP.md`, `CHANGELOG.md` (entrada W16), os `CONTRACT.md` de assets/privacy/deploy/cli/player/format/runtime/editor (seções "W16 — fechamento"), este arquivo (a situação dos pedidos das W13–W16); `local/RELATORIO_F7.md` (apêndice W16, privado) | documentação | os pedidos de docs das 4 tarefas | — |

**Achados menores sem mudança de código** (registrados nos CONTRACTs): B 2–4 — fechar a janela durante a espera das
configurações faz o "Só gerar a pasta" terminar sem aviso na barra (como antes, fechado depois de começar); a troca
de destino pelo "Publicar ▾" durante a espera é ignorada; "Salvando o projeto" aparece enquanto espera — próxima fase
do Publicar (`editor/CONTRACT.md`). D 3 — a medida no TOQUE (mediana 114 → 39 / 149 → 31 / 899 → 67 ms) e o Mapa sem
bloco tocável no celular deitado (800 × 360, layout da L09) — próxima fase do editor. C 2 — a linha "m2 com 10
queimadores" ganhou o caso que reproduz o mecanismo (293 ms > 150 ms; `runtime/CONTRACT.md`). C 3 — o relógio de
PAREDE do QTE do (h) sob CPU esgotada: observar no portão global (abaixo).

**Portão GLOBAL do fechamento:** **VERDE, 0 vermelho** (23/10, 04h44–05h07; logs em `local/.cache/w16/CLOSE/gate-global*.log`): `npm run typecheck` **27 configurações ok** (16 s); `npm test` (1.249 s): **449 arquivos — 446 verdes + 3 pulados** (os opt-in), **6.100 testes — 6.077 verdes, 21 pulados, 2 `todo`, 0 vermelho** (+9 arquivos e +71 testes desde o fechamento da F7: os testes novos das 4 tarefas e deste plantão), inclusive os grupos do Edge — o relógio de parede do QTE do (h) e o (g) do `code-app` verdes; `npm run lint` **ok** (81 s). Antes do portão, no Edge (`local/.cache/w16/CLOSE/e2e/`): `E12-preview` tudo certo, `run-all --rounds 1` (smoke, engineering, from-scratch, keyboard, novice) 5/5, `V08-chapter` 27/27, `V08-play` 10/10. Prettier: os caminhos de código deste plantão ok; os `.md` que estavam no estilo continuam (`PUBLICAR_ENGINE`, `TESTE_COM_PESSOAS`, `CHANGELOG`, os CONTRACTs de assets/privacy/deploy/format); os que já estavam fora do estilo não foram reformatados.

**Privacidade:** `node tools/privacy/src/cli.ts tree` (05h07, depois do portão): **1.719 arquivos** (+2: `assets/src/notices.ts`, `deploy/src/browser.ts`), **classe A bloqueando 0** (classe B 1.123, só relatada); este arquivo e os CONTRACTs de novo pelo `scan` depois desta seção: classe A bloqueando 0. Nenhum token real, nenhuma publicação de verdade (os roteiros usam a pasta temporária e as hospedagens falsas), nada de `local/` no repositório; nenhum commit/push/stash/checkout/reset/clean/restore.

**Originais:** 147 arquivos com sha256 + data de modificação iguais no começo (04h16) e no fim (05h08) deste plantão — **0 diferente** (e iguais aos do fim da W15; `local/.cache/w16/CLOSE/originals-{inicio,fim}.json`).

### W17 — conserto do grupo pipeline (dono de format, importer, assets, cli, deploy, verify, geometry, fonts e tools nesta onda; 23/10/2026)

Os 3 bugs CONFIRMADOS do grupo pipeline na caça pelo uso real (`local/.cache/w17/CONFIRM.*.json`). Retomada: não havia
`FIX.pipeline.json` nem trabalho parcial (`local/.cache/w17/FIX/` não existia; 12h03). **Nenhum save, perfil ou versão
do formato mudou** (`novelo/1`); a linha de `packages/format/src` que mudou é a formatação de número para TEXTO
(`formatValue`). Detalhes, decisões e números: `format/CONTRACT.md`, `deploy/CONTRACT.md` e `verify/CONTRACT.md`,
seções "W17". Evidência (privada, só IDs e números): `local/.cache/w17/FIX/pipeline/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-23 | pipeline (W17) | `format/src/expr/eval.ts` (`formatValue`, `SCALED_SAFE`), NOVO `format/test/w17.test.ts` (8) | **codigo-10**: inteiro sai ele mesmo; com \|v\| ≥ 2^53/1e9 as 9 casas vêm do valor decimal exato (`toFixed`); abaixo, a conta de antes | `Math.round(v * 1e9)` passava de 2^53: `9876543210` → `"9876543209.999998"` (36,4 % dos inteiros em [4e9, 1e10), 9,2 % em [1e10, 1e11); agora 0 %), `1915206709.25` → `"…2499998"`, `-1e300` → `"-Infinity"`. Com a fórmula antiga: 4 dos 8 casos VERMELHOS | sim — só o texto de números grandes; abaixo de ~9 milhões IGUAL dígito a dígito (500 mil sorteados) |
| 2026-10-23 | pipeline (W17) | `deploy/src/github.ts` (`planDomain`, `domainChangeWarning`, `CNAME` no `preserve`, `siteUrl` pelo domínio de depois), `deploy/src/types.ts` (`PlanWarningCode` + `domainChange`; `GitHubPagesTarget.cname` normativo), `deploy/testing/fake-github.ts` (`cnameFromBranch`), NOVO `deploy/test/github-cname-w17.test.ts` (10) | **codigo-04**: alvo SEM `cname` não mexe no domínio (o `CNAME` do repositório FICA); `cname: null` continua desligando, mas o plano AVISA antes (`domainChange`, o 1º aviso, com o domínio e o que fazer); mesmo domínio = o `CNAME` remoto fica; troca/ligar com site no ar = aviso | o plano tirava o `CNAME` que o GitHub grava ao ligar o domínio (só `.github/**` ficava) e o `PUT …/pages {cname:null}` desligava o domínio sem aviso. Com o `github.ts` antigo: 6 dos 8 casos de integração VERMELHOS. No Edge (build de produção, hospedagens falsas, `c04/e04-edge.ts`): o resumo mostra o aviso em 1º; com o domínio no destino, sem aviso → "No ar" e o domínio continua — VERDE, 0 pedido para fora do PC | sim — aditivo (o editor mostra avisos pelo `data-code`) |
| 2026-10-23 | pipeline (W17) | `verify/src/flow.ts` (`unreachableCauses`, `causeText`), `verify/src/types.ts` (`VerifyIssue.cause?`, `UnreachableCause`), NOVO `verify/test/w17-unreachable-cause.test.ts` (7) | **erick-08**: cada `flow.unreachable` de slide VISÍVEL leva a CAUSA — o slide alcançável logo antes da sequência (o lugar da correção), `endsGame`/`jumpsAway`/`deadEnd`, a sequência inteira e as saídas dele; a mensagem diz a causa | 12 achados iguais "nenhum caminho chega" para os slides novos depois do 820 do Salve, nada apontava o 820. Na cópia do confirmador: 821–832 com `endsGame` em 820 (`endShow` no toque); os 3 jogos importados: SUB 15 (ocultos, sem causa), Salve 1 e JANTAR 2 (`jumpsAway`); verificador da CLI 92–493 ms | sim — aditivo; resumo, contagens e número de achados iguais. A frase e o clique do PAINEL = pedido ao editor (abaixo) |
| 2026-10-23 | pipeline (W17) | `format/CONTRACT.md`, `deploy/CONTRACT.md`, `verify/CONTRACT.md` (seções W17), este arquivo | registro | — | — |
| 2026-10-23 | pipeline (W17, correção final) | `deploy/src/github.ts` (`planDomain`: `null` = ausente; NOVA `domainKeptNotice`; `commit` sem `PUT …/pages {cname:null}`), `deploy/src/types.ts` (`PlanWarningCode` + `domainKept`; `cname` normativo), `deploy/test/github-cname-w17.test.ts` (12) | **codigo-04**: o Novelo só LIGA ou TROCA o domínio, nunca o desliga sozinho — `cname: null` (o "Domínio próprio" vazio do editor) não mexe: o `CNAME` do repositório FICA, nenhum `PUT`, e o plano INFORMA (`domainKept`, o 1º) que o domínio continua e como desligar no GitHub (Settings › Pages › Custom domain › Remove); `domainChange` fica para troca, ligar com o site no ar e o `CNAME` do site VAZIO (o aviso diz como manter) | o verificador independente: o aviso do 1º conserto mandava "escrever o domínio no Domínio próprio deste destino", e o editor não tem como fazer isso num destino já configurado — publicar pelo editor desligava o domínio. Com o `github.ts` do 1º conserto: 6 dos 12 VERMELHOS; o teste do confirmador (editor-null preserva) agora VERDE; Edge + build de produção, SÓ PELA INTERFACE, 2 publicações: domínio e `CNAME` mantidos, 0 `PUT`, 0 pedido para fora do PC | sim — aditivo (código de aviso novo; a regra do `null` fica MAIS conservadora: nada é desligado) |
| 2026-10-23 | pipeline (W17, correção final) | `verify/src/flow.ts` (`isDynamicJump`, `ENDING_DYNAMIC_VIA`), `verify/src/types.ts` (`UnreachableCause.kind` + `jumpsDynamic`), `verify/test/w17-unreachable-cause.test.ts` (11) | **erick-08**: a saída `dynamic` que CONTINUA o jogo ("Tentar de novo" → o checkpoint, o "Continuar" de capítulo) não é mais "termina o jogo": `jumpsDynamic` (só ela) ou citada no `jumpsAway`; `endsGame` fica para `endShow`, menus do título/capítulos, `gameOver` sem slide e Carregar | o verificador independente: `retry` como única saída dava "termina o jogo (retry em object.click)". Com o `flow.ts` do 1º conserto: 3 dos 11 VERMELHOS; os 3 projetos importados com as mesmas contagens e `kind` | sim — aditivo (um `kind` a mais; quem mostra trata o desconhecido como "não segue"). O PAINEL do editor = proposta pronta e testada (pedido 1) |

**Sem regressão:** portões `format` **OK** (20 arquivos / 480 testes), `verify` **OK** (17 / 248 + 2 pulados) e
`deploy` **OK** (22 / 229 + 2 `todo`) — todos com typecheck e o Prettier dos caminhos desta tarefa. Consumidores
rodados à parte, sem mudança: `editor/test/{verify-engine,deploy-core,deploy-route,deploy-route-hosts}.test.ts`,
`editor/test/{deploy-app,deploy-ribbon,w16-publish-start}.test.tsx`, `cli/test/{commands,build-f7}.test.ts` — 148
verdes. Os testes dos achados (`local/.cache/w17/codigo/{format-bignum,deploy-cname}.test.ts`) passam. Privacidade:
`tools/privacy` `scan` em cada arquivo desta tarefa — classe A bloqueando **0**, classe B **0**. Originais: 147 arquivos
com sha256 + data de modificação iguais antes (12h03) e depois (12h33) — **0 diferente**. Nenhum
commit/push/stash/checkout/reset/clean/restore; nenhuma publicação, rede ou token reais (hospedagens falsas, canário).

**Correção final (13h10–13h35):** portões `verify` **OK** (17 arquivos / 252 testes + 2 pulados) e `deploy` **OK** (22
/ 231 + 2 `todo`), com typecheck e o Prettier dos caminhos; consumidores sem mudança (os mesmos 9 arquivos do editor e
da CLI: **148/148**) e typecheck de `packages/editor` e `packages/cli` OK; os testes do achado e do confirmador
(cópias com a saída redirecionada, `local/.cache/w17/FIX/pipeline-final/confirm/`) **5/5**; regressão do Publicar no Edge (`editor/e2e/F7-D2-publish.ts`, build de produção, hospedagens falsas) **VERDE 46/46**; originais 147 arquivos com sha256 + data iguais antes (13h13) e depois (13h33) — **0 diferente**. Evidência:
`local/.cache/w17/FIX/pipeline-final/`.

### W17 — conserto do grupo player (dono de player, runtime, render e modules nesta onda; 23/10/2026)

Os 16 bugs CONFIRMADOS do grupo player na caça pelo uso real (`local/.cache/w17/CONFIRM.*.json`). Retomada: não havia
`FIX.player.json` nem trabalho parcial (`local/.cache/w17/FIX/` não existia; 12h03). **Nenhum save, perfil ou versão do
formato mudou**; nenhuma linha de `packages/format` nem do `player/vite.config.ts` (configs) mudou — as regras novas
que o FORMATO ainda não diz e a regra do service worker estão em "Pedidos da W17 — conserto do grupo player".
Detalhes, decisões e números: `runtime/CONTRACT.md`, `player/CONTRACT.md` e `render/CONTRACT.md`, seções "W17".
Evidência e A/B (privados): `local/.cache/w17/FIX/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-23 | player (W17) | `runtime/src/dom/game-runtime.ts` (`SlideRun.moduleBusy`, `moduleBlocks`), NOVO `runtime/test/dom-w17.test.ts` | **erick-01 (blocker)**: com o minigame/cartão do slide em andamento (da carga ao resultado), o toque fora de objeto, o `confirm` (Enter, o "Fogo" da tela), o pular, o `Game.advance()` e o `lineComplete` não rodam o pipeline do toque — só o resultado do módulo navega | num slide de FALA (`tapAnywhere`, o que o "Novo Slide" de uma fala cria) 1 toque no palco — ou atirar — levava ao slide SEGUINTE sem vencer nem perder (F5, Jogar no Celular, site). A/B: 5 de 6 vermelhos | sim (o módulo continua recebendo a entrada; terminado sem navegar, o toque volta a avançar) |
| 2026-10-23 | player (W17) | `render/src/node.ts` (`buildMedia`), `runtime/src/dom/game-runtime.ts` (`still`), NOVO `render/test/render-w17.test.ts` | **erick-06 (major)**: `hideWhenStopped` só esconde no modo `player`; no editor e nas miniaturas o ícone do áudio aparece; a captura do jogo parado continua escondendo | o áudio inserido ficava invisível no palco e na miniatura (só as alças). A/B: 2 de 3 | sim (os 7 ícones assim dos 3 jogos estão fora do palco) |
| 2026-10-23 | player (W17) | `runtime/src/dom/game-runtime.ts` (`settleEntry`, `entryAutosave`, `queueAutosave`, `chainCheckpoint`, `revertDoomedCheckpoint`) | **AMIGO-01 (blocker)**: o autosave (o instantâneo de ENTRADA de sempre) é GRAVADO quando a entrada assenta (o `onEnter` terminou sem sair do slide); a cadeia de entradas que não assentam e chega a uma derrota (slide `system`, `gameOver`) desfaz o checkpoint dela | a derrota decidida no "Ao entrar" (receita §7.1) prendia: "Tentar de novo", "O último save" e "Continuar" (também depois de recarregar) voltavam sempre à derrota. A/B: 4 de 6 (os 2 verdes são os controles) | sim — o formato do save não muda; muda QUANDO o automático é gravado (FORMATO §10.1: pedido de texto) |
| 2026-10-23 | player (W17) | `runtime/src/core/save.ts` (`restoreSave` passos 4–6: `conformToType`, `withoutRepeats`, histórico; `RestoredSave.relocated`), `runtime/src/dom/game-runtime.ts` (`SAVE_RELOCATED_TEXT`), NOVO `runtime/test/core-w17.test.ts`; `runtime/test/{core-save,dom-f7-version}.test.ts` (expectativas do achado) | **J01 (major)**: slide do save apagado sem redirecionamento → o último do histórico (mesmo capítulo) que existe, com aviso; **codigo-03 (major)**: o valor salvo no tipo declarado hoje (`"30"` → 30; o que não converte → `initial`, com nota); **codigo-07 (minor)**: histórico sem a mesma entrada repetida em seguida, visitados sem duplicata | o Continuar recomeçava o jogo (1 capítulo) e o automático apagava o progresso; somas e comparações da variável que mudou de tipo falhavam para sempre; o "Voltar ao último slide visto" ficava preso. A/B: 7 de 10 (core) | sim — o `SaveData` não muda; FORMATO §10.4 (pedido de texto) |
| 2026-10-23 | player (W17) | `runtime/src/core/state.ts` (`enterSlide`) | **J04 (minor)**: o `endShow` que entra no `returnTo` o apaga | o "Sair" do menu do SUB depois de voltar de um episódio voltava para o próprio menu | sim |
| 2026-10-23 | player (W17) | `runtime/src/dom/game-runtime.ts` (`restoreCarry`, `carryFromSave`, `mediaObjectsOf`, `startsOnEntry`), `runtime/src/core/config.ts` (`carryRestoreLookback`) | **J05 (minor)**: ao carregar, a música "tocar entre slides" (em repetição, que o slide toca sozinho) que ainda tocaria ali volta, pelo histórico salvo | ~10 slides de silêncio depois de Carregar/Continuar (o carry não entra no save) | sim — sem mudar o `SaveData`; FORMATO §6 (pedido de texto) |
| 2026-10-23 | player (W17) | `runtime/src/dom/game-runtime.ts` (`storyModeNow` no `resume`, `SlideRun.toCard`) | **J07 (minor)**: "Pular minigames" ligado no meio do minigame → ao voltar da pausa, o cartão no lugar dele | a opção só valia no próximo minigame, sem aviso | sim |
| 2026-10-23 | player (W17) | `runtime/src/dom/game.ts` + `game-runtime.ts` (`Game.save(slot, { current? })`), `player/src/version/recovery.ts` | **codigo-02 (minor)**: o "Versão nova do jogo — Atualizar" grava o estado de AGORA no automático | a compra feita no slide sumia com a recarga | sim — parâmetro opcional |
| 2026-10-23 | player (W17) | `runtime/src/core/logic.ts` (`LogicSession.rebaseline`), `game-runtime.ts` (`adoptProject`) | **codigo-08 (minor)**: a troca de versão no meio da partida faz a linha de base das Regras | a Regra disparava por uma variável RENOMEADA na versão nova | sim |
| 2026-10-23 | player (W17) | `player/src/offline.ts` (`PIN_CACHE`, `pinKey`, `pinPair`, `pinnedPair`, `staleDownloads`, `progressPercent`, `DownloadProgress.plannedDone/plannedTotal`), `player/src/app.ts` (`usePinnedIfOffline`, `reachable`, `staleNotice`, `gameData`, `watchServiceWorker`, `PlayerDeps.dataTimeoutMs/reachTimeoutMs`), NOVO `player/src/netcache.ts`, `player/src/style.css`, NOVOS `player/test/{w17,e2e-w17}.test.ts` | **J02 (major)**: o download guarda a cópia do par `project.json`/`build.json`; sem internet, com um capítulo baixado de outro build, o jogo abre a versão BAIXADA; o título avisa; **J03 (major)**: pedaços com hash do cache sem rede, nome fixo espera a rede ≤ 3 s (`gameDataFetch`); **J06 (minor)**: `controllerchange` redesenha o título com "Capítulos"; **J08 (minor)**: porcentagem pelos bytes | "Sem conexão" no capítulo baixado depois de uma visita online à versão nova; 25 s por pedido com a rede ruim; "Capítulos" faltando na 1ª visita; "96 % · 4 MB" de 25 MB. Edge com SW: Continuar sem internet → s2 → s3 em 0,7 s; título 4,0 s e 1º slide 0,2 s com 25 s por JSON. A/B: 8 de 12 (happy-dom), 3 de 3 (Edge) | sim — cache NOVO `novelo-offline-pins` (só da página; o SW não o vê); os nomes de cache do SW não mudaram |
| 2026-10-23 | player (W17) | `player/index.html` (`#nvp-boot` + `<style>`), `player/src/main.ts` (`removeBootNotice`), `player/src/version/file-notice.ts` (`BOOT_NOTICE_*`) | **J09 (minor)**: "Carregando…" estático na 1ª pintura, antes do JavaScript do player; o `main.ts` o tira quando o player monta o dele | tela preta 12 s no Slow 3G | sim — HTML + estilo, sem script (CSP); o aviso do `file://` igual |
| 2026-10-23 | player (W17) | `runtime/CONTRACT.md`, `player/CONTRACT.md`, `render/CONTRACT.md` (seções W17), este arquivo | registro | — | — |

**Sem regressão:** portões `render` **OK** (5 arquivos / 73 testes), `runtime` **OK** (runtime + runtime-e2e no Edge:
30 arquivos — 29 + 1 pulado —, 425 testes — 420 + 5 pulados; 42 s) e `player` **OK** (player + player-e2e no Edge: 37 arquivos — 36 + 1 pulado —, 247 testes — 241 + 6 pulados; 462 s). Consumidores conferidos
sem mudança: typecheck de `editor`, `cli` e `modules` ok. Privacidade: `tools/privacy` `scan` em cada arquivo desta
tarefa — classe A bloqueando **0**. Originais: 147 arquivos com sha256 + data iguais aos de antes (o retrato das
06h46 dos verificadores) — **0 diferente**; nenhum original aberto. Nenhum commit/push/stash/checkout/reset/clean/
restore; nenhuma publicação, rede ou token reais (servidores de teste em 127.0.0.1, o jogo sintético da R1).

### W17 — conserto do grupo editor (dono de `packages/editor/**` nesta onda; 23/10/2026)

Os 27 bugs CONFIRMADOS do grupo editor na caça pelo uso real (`local/.cache/w17/CONFIRM.*.json`) e os pedidos dos
grupos pipeline e player ao dono do editor. Retomada: não havia `FIX.editor.json` nem trabalho parcial (12h04).
**Nenhum save, perfil ou versão do formato mudou** (`novelo/1`) e nenhuma linha fora de `packages/editor` mudou.
Detalhes, decisões, números e o A/B contra o HEAD: `editor/CONTRACT.md`, seção "W17 — conserto do grupo editor".
Evidência (privada): `local/.cache/w17/FIX/editor/` e `local/.cache/editor/W17/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-23 | editor (W17) | `editor/src/io/{lock,save,journal,open,dev-source}.ts`, NOVOS `editor/src/io/{errors,server-watch}.ts` + `server-watch.overlay.tsx`, `editor/dev/{project-server,project-write}.ts` (`GET /__novelo/api/projects/ignored`, `diskErrorText`) | AMIGO-02/ROB-07 (trava ao reabrir o mesmo projeto; a somente leitura fica sabendo), ROB-01/ROB-02 (gravação sem resposta; o erro velho sai), erick-10/AMIGO-03/ROB-04 (erros em pt-BR com o que fazer), ROB-03 (pastas com projeto deixadas de fora), ROB-06 (servidor fora do ar), erick-02 (rascunho do script no diário) | uso real (amigo, robustez, Erick) | sim — rota nova só de LEITURA; a lista de projetos e as URLs não mudaram |
| 2026-10-23 | editor (W17) | `editor/src/doc/{command,transaction,store}.ts` (`ApplyContext.info`, `CommandResult.notes`), `editor/src/doc/commands/{link,slides,arrange,variables,data,layouts}.ts`, NOVO `editor/src/doc/commands/visited-refs.ts`, `editor/src/actions/condition.ts` | erick-03 (Nova Fala depois da Escolha), erick-11 (confirmação = informação), codigo-01 (`visited("excluído")` vai ao destino dos saves), codigo-05 (o tipo da variável leva as comparações), codigo-06 (uso por script conta), codigo-09 (milhar pt-BR) | uso real (Erick, código) | sim — `info` é aditivo; `notes` acompanha `messages` |
| 2026-10-23 | editor (W17) | `editor/src/app/{App.tsx,backstage/Backstage.tsx,backstage/actions.ts}`, `editor/src/{script/ScriptView,layouts/master.overlay,status/StatusBar,components/form/component.overlay,components/inventory/model,import/report,import/ReportPanel,canvas/SlideCanvas,canvas/host,canvas/layers/hud,hud/hud.strip,thumbnails/*}.tsx?`, NOVO `editor/src/components/preview.ts`, `editor/src/commands-ui/thumbnails.commands.ts` | erick-04 (Novo/Renomear Capítulo), erick-05/09 (Modo Roteiro), erick-07 (Ctrl+A no Slide Mestre), AMIGO-04..09, ROB-05 (o vazamento das miniaturas: 576 → 2.681 nós em 6 ciclos no HEAD → 210 constantes), ROB-08/09 (Backstage) | uso real (Erick, amigo, robustez) | sim |
| 2026-10-23 | editor (W17; pedidos do pipeline e do player) | `editor/src/verify/findings.ts` (a proposta pronta do pipeline), `editor/src/deploy/panels.tsx` ("Mudar a configuração deste destino…"), `editor/src/components/gameover/model.ts` (checkpoint fora do slide que decide a derrota) | erick-08 (o Verificar aponta o slide da causa), codigo-04 3a, AMIGO-01 (lado do editor) | pedidos ao dono do editor | sim |
| 2026-10-23 | editor (W17) | NOVOS `editor/test/w17-*.test.ts(x)` (10 arquivos, 51 casos), `editor/test/deploy-ribbon.test.tsx` (+1), NOVOS `editor/e2e/W17-editor.ts` (roteiro no Edge) e `editor/e2e/W17-leak-probe.ts` (sonda), `editor/CONTRACT.md` (seção W17), este arquivo | registro e testes | — | — |
| 2026-10-23 | editor (W17, correção final) | `editor/src/thumbnails/dialogs.overlay.tsx` (`NewChapterDialog`: `setCurrentSection(env, null)` depois do `chapter.add`), `editor/test/w17-chapter.test.tsx` (+2) | **erick-04**: depois de um clique (direito ou esquerdo) num cabeçalho de seção, Novo Capítulo… selecionava o slide do capítulo novo mas a "seção atual" continuava a do cabeçalho — Renomear Capítulo… abria e renomeava o capítulo ANTERIOR; agora a seção atual segue o slide novo (Cancelar não solta o cabeçalho) | verificador independente (issue 1). Sem o conserto: 1 dos 2 casos novos VERMELHO (`expected 'demo' to be 'ato-iv'`). Edge + build de produção, cópia do Salve em TEMP, o roteiro do verificador (botão direito no cabeçalho da 1ª seção → Seção ▾): hoje o Renomear abre "Ato IV verificador" e renomeia o novo; grava (Concluir migração) e reabre com integridade 0; o build de antes renomeia o "salve" | sim |
| 2026-10-23 | editor (W17, correção final) | `editor/src/doc/store.ts` (`EditorMessage.epoch?`, gravado no `post`), `editor/src/status/StatusBar.tsx` (a informação de OUTRA época não aparece), `editor/src/app/backstage/Backstage.tsx` (NOVO `BackstageNotice`, `data-testid="backstage-message"`), `editor/test/w17-messages.test.tsx` (+3) | **AMIGO-04**: Arquivo › Concluir migração com o Backstage aberto respondia só na barra de status (escondida atrás dele) e, abrindo logo OUTRO projeto, a confirmação aparecia ~10 s por cima do outro; agora o Backstage mostra a última mensagem que saiu enquanto ele está aberto (do mesmo documento, com ✕) e a barra não mostra informação de outra época. A regra do store (a mensagem solta atravessa a troca — `doc-links`) NÃO mudou: a época só decide o que se MOSTRA | verificador independente (issue 2). Sem o conserto: 2 dos 3 casos novos VERMELHOS (sem só a época: 1). Edge + build de produção, 2 projetos importados de um .pptx SINTÉTICO: hoje a confirmação aparece no Backstage, 0 aviso nas 3 trocas Trava Dois → Trava Tres → Trava Dois → Trava Tres, Voltar mostra a confirmação, 0 erro de console/HTTP; o build de antes leva "…\"Trava Dois\"…" para o Trava Tres | sim — `epoch` é aditivo e opcional |

**Sem regressão:** portão `editor` **OK** (typecheck 2 configurações; **229 arquivos / 2.566 testes**, 0 vermelho; Prettier
dos 67 caminhos desta tarefa). Consumidores rodados à parte, sem mudança:
`format/test/{f6-close,f7-close}.test.ts`, `deploy/test/no-network.test.ts`, `tools/privacy/test/{distributed-w15,
notices}.test.ts` — verdes. **A/B:** com as fontes do editor de volta ao HEAD, os testes W17 falham (os de módulo novo
passam por existirem) e o roteiro no Edge dá 8/8 vermelhos; com o conserto, 8/8 verdes no BUILD DE PRODUÇÃO.
Privacidade: `tools/privacy` `scan` dos 67 arquivos desta tarefa (+ o CONTRACT) — classe A bloqueando **0** (classe B 25, todas de
antes desta onda). Originais: 147 arquivos com sha256 + data iguais aos de antes (o retrato das 12h03 do pipeline) —
**0 diferente**. Nenhum commit/push/stash/checkout/reset/clean/restore; nenhuma publicação, rede ou token reais
(servidores de teste em 127.0.0.1, rotas de publicação falsas).

**Correção final (verificador independente, `needs_fixes`, 3 minor):** issues 1 (erick-04) e 2 (AMIGO-04) consertados
nas 2 linhas acima. O issue 3 (codigo-01/codigo-06: `visited("slide inexistente")` escrito à mão sem achado no
Verificar; script que escreve variável NÃO declarada sem achado nem aviso do `vars.set` no F2) é do `verify`/`runtime`,
como o próprio verificador conclui ("nada a fazer no editor"): continua nos Pedidos 1 e 3 abaixo — reescrever a regra
no editor duplicaria a semântica do catálogo (`GAME_FUNCTIONS`) que mora no verify. Portão `editor` **OK** de novo:
typecheck, **229 arquivos / 2.571 testes** (+5), Prettier dos 67 caminhos; consumidores (`format` f6/f7-close,
`deploy` no-network, `privacy` distributed-w15/export-gate/notices) 6 arquivos / 46 testes verdes; privacidade dos 6
arquivos tocados + o CONTRACT + este arquivo: classe A bloqueando 0. Regressão no Edge (build de produção, projetos
sintéticos): `W17-editor` 8/8, `V08-chapter` 27/27, `run-all --rounds 1` 6/6. Evidência (privada):
`local/.cache/w17/FIX/editor-final/`.

### W17 — fechamento (arquiteto de plantão; 23/10/2026)

A **W17 (caça a bugs pelo uso real) está FEITA**. Cinco personas usaram o Novelo como de verdade (o Erick, o amigo, o
jogador no celular, quem programa e quem testa robustez) e relataram **48 achados — os 48 reproduzidos** por um
confirmador independente (3 bloqueadores, 15 sérios, 30 menores pela severidade confirmada; por persona: Erick 11,
amigo 9, código 10, jogador 9, robustez 9). Os 3 grupos de conserto (pipeline 3, player 16, editor **29** — a seção do
conserto do editor diz 27, mas a lista dela, como a do `FIX.editor.json`, tem 29) consertaram cada um com teste que
falha sem o conserto, passaram pelo verificador independente (player `pass`; pipeline e editor `needs_fixes` → correção
final) e deixaram pedidos ENTRE os grupos. Este plantão aplicou os pedidos que eram para código ou docs, decidiu os
outros (abaixo), aplicou os 2 achados menores do verificador do grupo player e rodou o portão GLOBAL. Retomada: não
havia `CLOSE.w17.json` nem trabalho parcial deste plantão (`local/.cache/w17/CLOSE/` não existia; 15h12). **Nenhum
save, perfil ou versão do formato mudou** (`novelo/1`, `SAVE_FORMAT_VERSION` 1) e nenhuma linha de código de
`packages/format/src` mudou neste plantão (só o comentário do `MediaSpec.playAcrossSlides`). Evidência (privada):
`local/.cache/w17/CLOSE/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-23 | arquiteto (pedido 1 do grupo editor; codigo-01) | `verify/src/expr.ts` (`checkSlideRefs`, `forEachCall`, `SLIDE_PARAMS` pelo `GAME_FUNCTIONS`), `verify/src/verify.ts`, `verify/src/config.ts` (descrição) | `visited("<slide que não existe>")` — o parâmetro `slideId` do catálogo — escrito à mão → `expr.unknownRef` (aviso), em slides e nas Regras do Capítulo; com `redirects`, a mensagem cita o destino dos saves | o runtime procura o ID nos visitados como está (não segue `redirects`): a condição ficava sempre falsa e o hub travava sem aviso. O Excluir do editor já levava a condição ao destino; faltava a escrita à mão | sim — aditivo |
| 2026-10-23 | arquiteto (pedido 2 do grupo editor; codigo-05) | `verify/src/expr.ts` (`checkTypeMismatch`, `variableComparisons`, `exprLiteral`, `COMPARE_OPS`), `verify/src/types.ts` + `config.ts` (código NOVO `expr.typeMismatch`, aviso), `verify/src/index.ts` (barril), `editor/src/actions/condition.ts` (usa o `variableComparisons` do verify) | comparação `variável <op> literal` com o literal de OUTRO tipo: `==` nunca é verdadeira, `!=` sempre, `<`/`>` param a ação | o construtor do editor já acusava; a expressão escrita à mão (e as de antes da troca de tipo), não. Uma implementação só para o verificador e o construtor | sim — código novo; o painel conhece |
| 2026-10-23 | arquiteto (pedido 3 do grupo editor; codigo-06) | `verify/src/logic.ts`, `types.ts`, `config.ts` (código NOVO `script.varUndeclared`, aviso), `runtime/src/dom/game-runtime.ts` (`moduleEnv` `vars.set`), `editor/src/verify/state.ts` (`runVerify` lê os scripts de módulo que faltam antes — só o texto) | o script que grava (`ctx.vars.set`) uma variável não declarada: achado no Verificar (pelos literais de `scriptVars`) e aviso no registro do jogo (F2/Console, 1× por nome, com o arquivo do script) | o valor valia na partida e sumia ao carregar (o `restoreSave` descarta variável não declarada), sem nenhum aviso | sim — o valor continua valendo na partida; os módulos da engine não avisam |
| 2026-10-23 | arquiteto (pedidos 1 e 2a do pipeline) | `verify/src/index.ts` (`type UnreachableCause`), `editor/src/verify/findings.ts` (do barril; frases dos 3 achados novos; título "Condição com objeto ou slide que não existe") | o painel do Verificar com o tipo do barril e as frases novas | o painel do erick-08 já estava aplicado pelo grupo editor (a proposta pronta do pipeline) | sim |
| 2026-10-23 | arquiteto (pedido 3c do pipeline) | `editor/src/deploy/panels.tsx` | a dica do "Domínio próprio" vazio: "deixe vazio para não mexer no domínio (sem domínio, o endereço do GitHub)" | a regra nova do `@novelo/deploy` (`cname` vazio não desliga mais o domínio) | sim |
| 2026-10-23 | arquiteto (pedido do grupo player ao Publicar; codigo-03) | `editor/src/publish/saves.ts` (`ContentIds.variableTypes`, `SavesImpact.retypedVariables`, `savesWhyText`), `editor/src/publish/flow.ts` | a variável que continua com o MESMO nome e mudou de TIPO afeta os saves: sobe a versão do conteúdo e a nota do Publicar diz qual mudou de tipo | o tipo JÁ estava no `project.json` publicado que o Publicar lê — o pedido ao "dono do manifesto" (pôr o tipo no manifesto) não foi preciso | sim — campos opcionais; sem troca de tipo, a frase de antes |
| 2026-10-23 | arquiteto (pedido 1 do grupo player; J03) | `player/vite.config.ts` | `runtimeCaching`: os pedaços com hash no nome em **CacheFirst** (`novelo-game-data`) ANTES da NetworkFirst; `networkTimeoutSeconds: 5` na NetworkFirst | os pedaços com hash são imutáveis: do cache sem ir à rede; com a rede parada, a cópia em 5 s. O contorno da página (`netcache.ts`) continua | sim — os nomes de cache não mudaram |
| 2026-10-23 | arquiteto (verificador do grupo player, achados menores) | `player/src/style.css` (`.nvp-offline-stale`), `runtime/src/core/config.ts` (`relocatedNoticeMs` 6 s) + `game-runtime.ts` | J02: a linha do aviso do capítulo baixado CENTRADA no celular deitado (Edge 800×360: centro 400 px = o do menu; antes 264); J01: o aviso do save relocado fica 6 s (antes 2,5 s, ~1,2 s sobre o slide) | os 2 achados menores do verificador do grupo player | sim |
| 2026-10-23 | arquiteto (docs; pedidos do player e do pipeline) | `docs/FORMATO.md` (§5.1, §5.5, §6, §10.1, §10.4), `format/src/types/objects.ts` (só o comentário do `playAcrossSlides`), `docs/COMO_USAR.md` (§2.10 domínio e "Mudar a configuração deste destino…", §5 jogar sem internet, §7.1 "Placar que decide o fim"), `docs/F7_DESENHO.md` §4 (regra do domínio, normativa) | as regras novas da W17 escritas no formato e no guia | os textos pedidos pelos grupos | — |
| 2026-10-23 | arquiteto | NOVOS `verify/test/w17-close.test.ts` (8), `editor/test/w17-close-verify.test.ts` (5), `editor/test/w17-close-saves.test.ts` (4), `runtime/test/dom-w17-close.test.ts` (3), `player/test/w17-close.test.ts` (3); `verify/test/verify.test.ts` ("cobrem CADA código"), `player/test/e2e-w17.test.ts` (a posição do aviso no Edge) | os testes do fechamento | — | só testes |
| 2026-10-23 | arquiteto | os `CONTRACT.md` de verify, editor, runtime, player, format, deploy, render e importer (seções "W17 — fechamento"), este arquivo (as situações dos pedidos da W17), `CHANGELOG.md`, `docs/ROADMAP.md`; `local/RELATORIO_W17.md` (privado) | registro | — | — |

**A/B** (troca de TRECHO, cada conserto desligado, fontes restauradas iguais por sha256 — `local/.cache/w17/CLOSE/ab/`):
verify `visited`+tipos 4 de 6 vermelhos (2 controles), `script.varUndeclared` 1 de 2, runtime `vars.set` 1 de 2, J01
6 s 1 de 1, regra do SW 2 de 3 (o 3º é o controle do padrão), painel do editor 4 de 5 (o controle: o objeto que não
existe continua com a frase de antes), J02 no Edge vermelho (aviso a 264 px × menu a 400). **Os 3 jogos importados**
(verificador da CLI, só leitura): SUB 721 = 721, Salve 606 = 606, JANTAR 175 = 175 achados — **0 achado novo**.

**Portão GLOBAL do fechamento:** **VERDE, 0 vermelho** (23/10, 15h37–15h52; logs em `local/.cache/w17/CLOSE/logs/gate-*.log`): `npm run typecheck` **27 configurações ok** (12 s); `npm test` (828 s): **472 arquivos — 469 verdes + 3 pulados** (os opt-in), **6.262 testes — 6.239 verdes, 21 pulados, 2 `todo`, 0 vermelho** (+23 arquivos e +162 testes desde o fechamento da W16: os testes dos 3 grupos da W17 e deste plantão), inclusive os grupos do Edge; `npm run lint` **ok** (36 s). Depois do portão, um achado do roteiro do Edge deste plantão (o painel só acusava o `script.varUndeclared` com o script já aberto no Editor de Scripts) levou ao `runVerify` que lê os scripts de módulo antes (`editor/src/verify/state.ts`): portão `editor` de novo **OK** (typecheck 2 configurações; **231 arquivos / 2.580 testes**; Prettier dos caminhos do editor; 3 min 59 s). O nome da frase do Publicar ficou `savesWhyText` (o anterior coincidia com o nome de uma macro dos jogos — classe B da varredura): typecheck e os testes do Publicar de novo verdes.

**No Edge (build de produção, projetos sintéticos):** o roteiro do fechamento (`local/.cache/w17/CLOSE/edge/close-verify.ts`: os 3 achados novos no painel, com a frase, o clique que leva ao botão e 0 erro de console/HTTP) **7/7** (sem a leitura dos scripts: o grupo do script não aparece — A/B); `e2e/W17-editor.ts` **8/8** (nós constantes 212 em 6 ciclos); `e2e/L06-logic.ts` **43/43** (o construtor de condições com o `variableComparisons` do verify); `e2e/F7-D2-publish.ts` **46/46** (o Publicar com as hospedagens falsas, a nota da versão do conteúdo); `e2e/V08-verify.ts` **4/4** (os 3 jogos com os mesmos `touch.smallTarget` 157/61/5); player-e2e `e2e-w17` + `e2e-network` **7/7** (o service worker com a regra nova) e a posição do aviso do J02 (centro 400 = o do menu, 800×360).

**Privacidade:** `tools/privacy` `scan` em cada arquivo deste plantão (24 de código e teste + 14 documentos): classe A bloqueando **0**; `tree` (16h03): **1.750 arquivos**, classe A bloqueando **0** (classe B 1.133, só relatada). Nenhum token real, nenhuma publicação de verdade (hospedagens falsas, `NOVELO_TEST=1`, 127.0.0.1), nada de `local/` no repositório; HEAD `c1d57e2`, 0 stash, nenhum commit/push/stash/checkout/reset/clean/restore.

**Originais:** 147 arquivos com sha256 + data de modificação + tamanho iguais no começo (15h12) e no fim (16h05) deste plantão — **0 diferente** (`local/.cache/w17/CLOSE/originals-{inicio,fim}.json`).

### W18 — conserto do grupo pipeline (dono de format, importer, assets, cli, deploy, verify, geometry, fonts e tools nesta onda; 23/10/2026)

Os 3 bugs CONFIRMADOS do grupo pipeline na 2ª caça pelo uso real (`local/.cache/w18/CONFIRM.*.json`). Retomada: não
havia `FIX.pipeline.json` nem trabalho parcial (`local/.cache/w18/FIX/` não existia; 18h13). **Nenhum save, perfil ou
versão do formato mudou** (`novelo/1`); nenhum dado gravado muda. Detalhes, decisões e números: `cli/CONTRACT.md` e
`format/CONTRACT.md`, seções "W18". Evidência (privada, só nomes de arquivo e contagens): `local/.cache/w18/FIX/pipeline/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-23 | pipeline (W18) | NOVO `cli/src/html.ts` (`replaceLiteral`), `cli/src/commands/build.ts` (`injectHead`), `cli/src/commands/report.ts` (`renderCliReportHtml`), NOVO `cli/test/build-w18.test.ts` (4 casos do MAL-01) | **MAL-01**: toda troca que leva dado do autor no `index.html` publicado (título, descrição, idioma) e no relatório HTML da CLI é LITERAL — função de substituição, nenhum `$'`/`` $` ``/`$&`/`$$`/`$1`/`$<n>` interpretado. Varredura de todo `replace`/`replaceAll` com texto não-literal nos caminhos do grupo: os que sobram não levam dado do autor | o `String.replace` com TEXTO interpreta os padrões: título `O Tesouro $' do Pirata` publicava um `<title>` com o resto do documento (15.017 B; o site preso em "Carregando…", build sem aviso); `` $` `` dava 12 metas CSP (build recusado); `$$` sumia um cifrão. Agora `index.html` de 2.633 B, "Toque para jogar" e "Novo jogo" no Edge (Android emulado) nos 5 títulos do achado. Sem o conserto: **4 de 4 VERMELHOS** | sim — o `index.html` de títulos sem `$` sai IGUAL |
| 2026-10-23 | pipeline (W18) | `cli/src/config.ts` (`PUBLISH_CONFIG.slideNotes`), `cli/src/commands/build.ts` (`publishReplacer`, NOVA `chunkHasSlideNotes`, `retainPublishedChunks`, `RetainedReport.withNotes?`), `cli/test/build-w18.test.ts` (4 casos do avancado-01) | **avancado-01**: as Anotações do slide (`Slide.notes`) não vão para os pedaços publicados (build e prévia — o mesmo replacer); um pedaço da versão PUBLICADA que ainda as leve não é retido no site (contado em `retained.withNotes`, com nota) | a anotação do autor saía em texto aberto no JSON do pedaço (qualquer um com o link lia; a varredura de privacidade não pega texto livre); o player, o render e o runtime não leem `notes`. Cópia do Salve do confirmador: 0 arquivo com o texto (antes 1). Sem o conserto: **3 de 4 VERMELHOS** (o 4º é o controle da retenção) | sim — os 3 jogos importados têm 0 anotações: nenhum pedaço muda (nada a reenviar); campo opcional novo no resultado do build |
| 2026-10-23 | pipeline (W18) | `format/src/resolve.ts` (caso `advance` do `instantiateLayout`, NOVA `tapAdvances` — sai pelo `export *` do barril, sem mudar o `src/index.ts`), NOVO `format/test/w18.test.ts` (9), `format/test/f5-review.test.ts` (2 falas sintéticas viram de TOQUE) | **celular-06**: a vaga `advance` (o ▶) SOME — e não ganha o "aparecer" — onde tocar não avança: com `tapAnywhere` + `choices` (o toque é das escolhas) ou sem `tapAnywhere` nem `onClick` (o menu do editor). O ▶ com clique próprio fica (é botão); o minigame fica (pedido 1) | o ▶ "toque para continuar" aparecia na fala com Escolha e tocar nele não fazia nada. Medido: 0 layouts nos 3 jogos importados (nada muda), 0 mudança nas cópias migradas do Salve, 1 no `celtest` do achado (a Escolha); no Edge 640×360 o ▶ some na Escolha e a fala comum continua com ele. Sem o conserto: **4 de 9 VERMELHOS** | sim — é o RESOLVIDO (nada gravado muda); consumidores verdes (runtime, verify, render, player, modules: 102 arquivos / 1.239 testes; editor: os 3 vermelhos do momento não são desta mudança — ver `format/CONTRACT.md`; player-e2e `e2e-vn` 12/12) |
| 2026-10-23 | pipeline (W18) | `format/test/f7-close.test.ts` | a varredura "nenhum código de produção tem guarda de campo da F7" com prazo de 30 s (`SWEEP_TIMEOUT_MS`, o do `f6-close`) | estourou os 5 s padrão no portão com a máquina cheia (7,9 s) | só teste |
| 2026-10-23 | pipeline (W18) | `cli/CONTRACT.md`, `format/CONTRACT.md` (seções W18), este arquivo | registro | — | — |
| 2026-10-23 | pipeline (W18, correção final) | `format/src/resolve.ts` (`ResolveContext.player?`, NOVO tipo `TapSettings`, `tapAdvances(slide, player?)`, chave do cache com as regras do toque, `unlinkSlide` sem `player`), `format/test/w18.test.ts` (+9; o caso "fora do quiosque" com `kiosk: false`), `format/CONTRACT.md` | **celular-06**: o ▶ da vaga `advance` segue a regra EFETIVA do toque do projeto — some com "Tocar na tela avança a fala" desmarcado (`dialogueTapAdvance: false`) e, no quiosque, na fala só com `onClick`; a mesma regra do runtime e do verificador. Desvincular e o palco do editor ficam com a regra do slide | o verificador do conserto: com a opção desmarcada o ▶ ficava em TODA fala sem efeito ao tocar (anterior à W18). Medido: 0 diferença nos 3 jogos, nas cópias migradas do Salve e nos modelos com as configurações deles; no Edge 640×360 o ▶ some com a opção desmarcada e no quiosque com `onClick`, e fica (e o toque avança) nos controles. Sem a correção: **5 de 9 VERMELHOS** | sim — campo opcional; sem `player` é o comportamento anterior; nada gravado muda |

**Sem regressão:** portões `format` **OK** (21 arquivos / 489 testes) e `cli` **OK** (20 / 215), com typecheck e o
Prettier dos caminhos desta tarefa; typecheck de runtime, player, verify, render, deploy e editor OK. **A/B** num
worktree de HEAD com os arquivos desta tarefa (removido no fim; o repositório principal não foi tocado):
`local/.cache/w18/FIX/pipeline/ab/ab-result.json`. **No Edge** (build de produção do player, `playwright-core` +
`msedge`, Android emulado com toque, 127.0.0.1): MAL-01 + anotação `mal01/e2e-result.json` (6 sites, 0 erro de página
ou HTTP); celular-06 `c06/edge/ev-fix06.json` + `shots/`. Privacidade: `tools/privacy` `scan` em cada arquivo desta
tarefa — classe A bloqueando **0** (as classes B e as A permitidas estão em linhas antigas). Originais: 147 arquivos
com sha256 + data + tamanho iguais antes (18h13) e depois (18h57) — **0 diferente**. Nenhuma publicação, rede ou token
reais; nenhum commit/push/stash/checkout/reset/clean/restore.

**Correção final (o verificador do conserto, `local/.cache/w18/FIX.pipeline-verify.json`; 20h24–):** dos 3 apontados,
o 2 (o ▶ ignorava "Tocar na tela avança a fala" e o quiosque) é do formato e foi corrigido (linha "correção final"
acima; detalhes em `format/CONTRACT.md`, "W18 — correção final do grupo pipeline"). O 1 (o ▶ no minigame enquanto ele
segura o toque) é do `runtime` e o 3 (`phoneJsonReplacer` do "Jogar no Celular" com `Slide.notes`) é do `editor` —
fora dos caminhos deste grupo (CLAUDE.md, regra 6): confirmados no código e no Edge e registrados como pedidos 1
(reforçado, ABERTO) e 5 abaixo. Evidência: `local/.cache/w18/FIX/pipeline-final/`.

### W18 — conserto do grupo editor (dono de `packages/editor/**` nesta onda; 23/10/2026)

Os 11 bugs CONFIRMADOS do grupo editor na 2ª caça pelo uso real (`local/.cache/w18/CONFIRM.{avancado,versoes}.json`)
e o pedido 4 do grupo pipeline. Retomada: não havia `FIX.editor.json` nem trabalho parcial (18h12). **Nenhum save,
perfil ou versão do formato mudou** (`novelo/1`) e nenhuma linha fora de `packages/editor` mudou. Detalhes, decisões,
números e o A/B: `editor/CONTRACT.md`, seção "W18 — conserto do grupo editor". Evidência (privada):
`local/.cache/w18/FIX/` e `local/.cache/editor/W18/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-23 | editor (W18) | `editor/src/doc/slide-view.ts` (NOVAS `fixedOrderOf`, `orderRefusalText`), `editor/src/doc/commands/objects.ts` | **avancado-02**: Trazer para a Frente/Enviar para Trás/Avançar/Recuar num slide com layout (também o slide-BASE) ou vinculado reordenam só entre os objetos PRÓPRIOS; vaga/herdado selecionado = recusa com a frase certa | o "frente" ia para depois das vagas e era recusado com a frase da "fala vinculada"; o objeto mandado para trás não voltava | sim |
| 2026-10-23 | editor (W18) | `editor/src/text/{plugins,session}.ts` | **avancado-03**: Home/Shift+Home num item com marcador vai ao começo do texto; o cursor do DOM dentro do marcador volta ao começo do texto antes de cada tecla | o Home punha o cursor dentro do número: o digitado sumia, o Enter quebrava a palavra, o Backspace apagava a palavra selecionada | sim |
| 2026-10-23 | editor (W18) | `editor/src/doc/commands/link.ts` (`copiesTransition`) | **avancado-04**: a Nova Fala não copia a Transformação (Morph) nem a transição do slide-base de uma cena com layout (a entrada da cena); o resto da §12.2 fica | cada fala nova ficava ~2 s parada antes de escrever | sim — só falas NOVAS; nada gravado muda |
| 2026-10-23 | editor (W18) | `editor/src/link/reach.ts` | **avancado-05**: a frase do alcance só conta o que muda o PALCO (no slide e no layout) | "Aplicar a Todos" dizia "Só nesta fala: os N slides que herdam deste…" e a máquina de escrever do layout dizia "esta fala não mudou… valor próprio" | sim |
| 2026-10-23 | editor (W18) | `editor/src/io/{assets,source,dev-source,directory-source,switchable}.ts` (`watchProjectFonts`, `fontCssUrlFor?`), `editor/src/app/App.tsx` | **avancado-06**: a família de fonte nova do documento (modelo de layout, fonte da faixa) ganha o `@font-face` na hora (a rota `/__novelo/api/fonts.css?f=…` que já existia) | palco e F5 na fonte genérica até salvar e reabrir | sim — `fontCssUrlFor` é opcional |
| 2026-10-23 | editor (W18) | `editor/src/doc/commands/text.ts` (`ParagraphChange.listIndent`), `editor/src/text/{paragraph.ribbon.tsx,session.ts}`, `editor/src/commands-ui/{text.commands,icons}.ts` (`text.listIndent`/`text.listOutdent`), `editor/src/ribbon/tabs.ts` | **avancado-07**: marcador com recuo deslocado padrão (27 pt); Aumentar/Diminuir Nível da Lista (31,5 pt por nível; faixa, Alt+Shift+→/←, Pesquisar "recuo"/"nível"); Tab/Shift+Tab no item | lacuna (paridade com o PowerPoint): a linha quebrada ficava sob o número | sim — `Paragraph.level/marginLeft/indent` já existiam no formato e no render |
| 2026-10-23 | editor (W18) | `editor/src/doc/commands/animation.ts` (NOVO `animation.trigger`), `editor/src/animation/animation.ribbon.tsx` (NOVO controle Gatilho ▾), `editor/src/ribbon/tabs.ts` | **avancado-08**: Animações › Gatilho › Ao Clicar em <objeto> (sequência interativa; o objeto ganha "Recebe Toque" num slide de toque em qualquer lugar) e "Na Sequência de Cliques" | lacuna: não havia como criar gatilho (o formato e o player já tocavam `timeline.interactive`) | sim — `timeline.interactive` é do formato |
| 2026-10-23 | editor (W18) | `editor/src/speech/LinePane.tsx` | **avancado-09**: passo de encenação na aba Fala com os botões primeiro e o painel rolando | a 1366×768 com o painel de tarefas o botão ficava sob a barra de status (o clique abria "Aplicar a ▾") | sim |
| 2026-10-23 | editor (W18) | `editor/launcher/update/layout.ts` (`OLD_LAYOUT` com `THIRD_PARTY.txt`, NOVA `oldLayoutProblems`), `editor/launcher/package.ts` | **VER-01**: a faxina do 1º pacote com o atualizador apaga `node\` e `app\` do pacote de hoje; o gerador recusa arquivo novo na raiz deles fora da lista | ~140 MB ficavam no PC do amigo ("kept-unknown-files") | sim |
| 2026-10-23 | editor (W18) | `editor/launcher/{release,package}.ts` (`SERVER_MINIFY`) | **VER-02**: o servidor empacotado sai sem os espaços (sem compressão nem nomes trocados): servidor 394.857 → 359.239 B; parte app **2.477.658 B** (meta ≤ 2.500.000) | a W17 tinha passado da meta (2.504.601 B) | sim — o mesmo código, as mesmas licenças |
| 2026-10-23 | editor (W18) | `editor/launcher/{server,main,novelo}.ts` (NOVA rota `GET /__novelo/launcher`: `{ novelo, build, dist }`) | **VER-03**: o lançador só reaproveita o Novelo aberto se ele serve o MESMO build (ou outra pasta, no portátil); a mesma pasta com outro build — e, no repositório, um Novelo de antes da W18 ou com o servidor mudado — = aviso "Já há um Novelo de OUTRA versão aberto… feche aquela janela preta", sem janela | `npm run editor` depois de atualizar o código abria a interface nova no servidor velho (recurso novo some; Ctrl+B recusado com 422) | sim — rota nova só de LEITURA (loopback + Host local); o caminho da pasta não sai (hash) |
| 2026-10-23 | editor (W18; pedido 4 do pipeline) | `editor/src/panes/NotesPane.tsx` | a dica das Anotações: "só você vê: não vão para o site publicado" | o build tira `notes` (W18 do pipeline) | sim |
| 2026-10-23 | editor (W18) | NOVOS `editor/test/w18-editor.test.ts` (26), `editor/test/w18-ui.test.tsx` (7), `editor/e2e/W18-editor.ts` (roteiro no Edge), `editor/CONTRACT.md` (seção W18), este arquivo | registro e testes | — | — |
| 2026-10-23 | editor (W18, correção final) | `editor/src/text/plugins.ts` (o widget `.nv-ebu` com `text-indent: 0`), `editor/src/doc/commands/text.ts` (NOVOS `DEFAULT_LIST_HANG_PT` = 0 e `ParagraphChange.listHang`; `listMargin(level, hang)`), `editor/src/text/paragraph.ribbon.tsx` (comentário) | **avancado-07 (major do verificador)**: o marcador volta para DENTRO da caixa — o F2 desenha o glifo na margem; ligar o marcador e os níveis da lista NÃO gravam o recuo deslocado até o render zerar o `text-indent` do `.nv-bu` (pedido 4 abaixo); o recuo dos importados fica e anda por nível | o span `inline-block` do marcador herda o `text-indent` negativo do parágrafo: com o recuo deslocado que o conserto gravava em toda lista nova, o número saía 27 pt à esquerda, FORA da caixa, no palco, no F2, no F5 e no site | sim — nada novo no formato; listas novas voltam a gravar só `bullet` (como antes da W18) |
| 2026-10-23 | editor (W18, correção final) | `editor/src/doc/commands/objects.ts` (`reorderObjects`, NOVA `fixedEdge`), `editor/src/doc/slide-view.ts` (NOVA `orderEdgeText`) | **avancado-02 (minor do verificador)**: Trazer para a Frente/Avançar (Enviar para Trás/Recuar) que não muda nada porque o próprio já encosta nas vagas do layout (nos herdados) = recusa com a frase "Já está na frente… as vagas… Exibir › Slide Mestre" ("Já está atrás… os herdados ficam sempre embaixo…"); no fim da pilha toda, sem mensagem (PowerPoint) | o clique ficava mudo (o único próprio de uma fala vinculada; o de cima no slide-base) | sim |
| 2026-10-23 | editor (W18, correção final) | `editor/test/w18-editor.test.ts` (+3), `editor/test/w18-ui.test.tsx` (+2), `editor/e2e/W18-editor.ts` (o GLIFO por Range no palco/F2/F5; a mensagem na barra de MENSAGENS), `editor/CONTRACT.md` (W18, "Correção final"), este arquivo | registro e testes | — | — |
| 2026-10-23 | editor (W18, correção final) | `editor/test/w17-verify-cause.test.ts` (os imports do caso da Tela de derrota no topo do arquivo, não `await import` dentro do caso) | portão do editor estável: a carga do `component.overlay.tsx` (~35 s no Node) não conta mais no `testTimeout` de 60 s | com a máquina disputada o caso passava dos 60 s em todas as rodadas do portão do editor desta onda (nada errado no código) | sim — só teste |

**Correção final — sem regressão:** portão `editor` **OK** (typecheck 2 configurações; **233 arquivos / 2.618 testes**,
0 vermelho; Prettier dos 31 caminhos). Os passos do verificador numa CÓPIA do Salve no Edge (build de produção,
1366×768): **17/17** — a Numeração/Marcadores grava só o `bullet`; o glifo na área de texto no palco (x806,1 = área
x806), no F2 e no F5 (x692,5, área x693); as 4 ordens na fala vinculada com 1 próprio e o de cima no slide-base dizem
o que segura. `e2e/W18-editor.ts` **16/16** (no código de antes da correção final, 6 de 16 vermelhos); A/B dos testes
W18: **6 de 38 vermelhos** antes, 38/38 com ela. `e2e/run-all.ts --rounds 1` **6/6**; `W17-editor` e `E06` ok; `E07`
vermelho IGUAL no código de antes e no de HEAD (o roteiro espera o aviso que a W6 tirou — pendência do roteiro).
Privacidade: classe A bloqueando **0**. Originais: 147 arquivos iguais ao retrato das 20h29 — **0 diferente**.

**Sem regressão:** portão `editor` **OK** (typecheck 2 configurações; **233 arquivos / 2.613 testes**, 0 vermelho;
Prettier dos 30 caminhos desta tarefa). **A/B** num worktree de HEAD `be2f7f2` (removido no fim; o repositório
principal não foi tocado): os testes W18 **29 de 33 VERMELHOS** (os 4 verdes são controles); o roteiro
`e2e/W18-editor.ts` no Edge (build de produção, projeto sintético, 1366×768) **10 de 11 vermelhos** no código de antes e
**12/12 verdes** com o conserto. **Atualização do portátil** (`e2e/F7-U1-update.ts`): **tudo verde** — parte app
2.477.658 B (meta ≤ 2,5 MB) e as pastas `node\` e `app\` do pacote antigo apagadas; VER-01 também no zip REAL de
23/10 (só lido, sha256 igual): `removed`; VER-03 com o `launcher/server.ts` de HEAD de verdade na porta: o aviso, sem
janela. Regressão no Edge: `e2e/run-all.ts --rounds 1` **6/6** (fumaça 0 problema, engenharia 10/10, do zero 20/20, teclado 15/15, novatos 11/11, portátil 12/12 — o pacote montado com a conferência da faxina e o servidor sem espaços). Privacidade: `tools/privacy` `scan` dos 30 arquivos + o CONTRACT — classe A
bloqueando **0** (as 14 classe B em linhas de antes desta onda). Originais: 147 arquivos com sha256 + tamanho + data
iguais ao retrato das 17h43 — **0 diferente**. Nenhum commit/push/stash/checkout/reset/clean/restore; nenhuma
publicação, rede ou token reais.

### W18 — conserto do grupo player (dono de player, runtime, render e modules nesta onda; 23/10/2026)

Os 8 bugs CONFIRMADOS do grupo player na 2ª caça pelo uso real (`local/.cache/w18/CONFIRM.*.json`). Retomada: não
havia `FIX.player.json` nem trabalho parcial (`local/.cache/w18/FIX/` não existia; 18h15). **Nenhum save, perfil,
versão do formato ou nome de cache mudou**; nenhuma linha de `packages/format`, do `vite.config.ts` nem dos barris.
Detalhes, decisões e números: `player/CONTRACT.md` e `runtime/CONTRACT.md`, seções "W18". Evidência, A/B e as
reproduções dos verificadores com os sites de verdade (privados): `local/.cache/w18/FIX/player/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-23 | player (W18) | `player/src/offline.ts` (NOVOS `adoptUnchangedDownloads`, `missingFromCache`, `reusableFromCache`, `staleDownloadInfo`; `HASHED_CHUNK_RE` mudou de casa; `downloadChapter` reaproveita os pedaços com hash), `player/src/app.ts` (`adoptDownloads`, `staleNotice`, `OFFLINE_STALE_TEXT`), `player/src/netcache.ts` (reexporta), NOVO `player/test/w18.test.ts`, `player/test/g7.test.ts` | **REG-01 (major)**: o capítulo baixado de outro build com o MESMO conteúdo (pedaços com hash e mídia no cache) é adotado pelo build atual — sem aviso, sem baixar mídia nem pedaços; mudou de verdade: o aviso diz que sem internet abre a versão baixada, e o "Baixar de novo" pergunta só o que falta | todo `novelo build` troca o `builtAt`: o título mandava baixar de novo 57 MB "para continuar jogando sem internet" (falso; o "Baixar de novo" trafegava 0,7 MB). Salve de verdade: republicado sem mudança → sem aviso, "Baixado", sem internet s258 → s261; com 1 pedaço mudado → "Baixar 60 KB" (antes 10,6 MB), 60.977 bytes no fio | sim — o registro do capítulo e o cache das cópias do par são os mesmos (só o `builtAt`/arquivos do registro adotado mudam); nomes de cache iguais |
| 2026-10-23 | player (W18) | `player/src/app.ts` (`OFFLINE_STALE_OLD_TEXT`, `START_ERROR_OLD_DOWNLOAD_TEXT`, `showStartError(…, from)`, `chapterOfStart`), `player/src/offline.ts` (`staleDownloadInfo.unpinned`) | **VER-04 (minor)**: download de antes da W17 (sem a cópia do par) de um capítulo que mudou: o título e a falha da abertura sem internet dizem que ele foi baixado numa versão anterior e precisa ser baixado de novo com internet (com o conteúdo igual, é adotado e joga) | "Sem conexão — Esta parte do jogo ainda não foi baixada" com o capítulo baixado (noutra versão) | sim |
| 2026-10-23 | player (W18) | `player/src/app.ts` (`leaveChapters`, `offlineJob`, `offlineRow`) | **celular-02 (major)**: o Voltar do Android em Capítulos cancela o download como o botão Voltar; o download que segue (saiu por "Começar") aparece com progresso e Cancelar na tela reaberta | o download de 51 MB seguia escondido gastando dados e a tela reaberta oferecia baixar de novo. SUB: 0 pedido em 5 s depois do Voltar (antes 98–109) | sim |
| 2026-10-23 | player (W18) | `runtime/src/dom/game.ts` + `game-runtime.ts` (`Game.hudView`, aditivo), `player/src/pausespot.ts` (NOVA `hudRects`), `player/src/app.ts` (`placePauseButton`), `player/src/vn.ts` (menu rápido) | **celular-03 (major)**: o ❚❚ (e o menu rápido) evitam os objetos com toque do HUD do capítulo | a Mochila do Inventário nasce no canto do ❚❚: no celular 16:9 tocar nela abria a pausa. invtest/celtest 640×360 e 360×640: `tl`, 0 % coberto (antes `tr`, 27–53 %) | sim — campo novo no `Game` |
| 2026-10-23 | player (W18) | `player/src/ui.ts` (`dialog(…, { back })`, `back`, `refocus`), `player/src/app.ts` (`popstate` do jogo, fim da pausa) | **celular-04 (minor)**: o Voltar do Android fecha a caixa de texto/mensagem do slide (como o Cancelar/OK); a pausa que fecha devolve o foco ao campo da caixa | a pausa abria por cima da caixa e o teclado não voltava | sim — opção nova no `dialog` |
| 2026-10-23 | player (W18) | `player/src/screens.ts` (`range`, `RANGE_SLOP_PX`) | **celular-05 (minor)**: no toque, a barra de volume só muda num toque parado ou num arrasto horizontal; virou rolagem, o valor volta | rolar as Configurações com o dedo na barra da Música a deixava em 20 (gravado). celtest: 100 → 100 | sim |
| 2026-10-23 | player (W18) | `runtime/src/dom/game-runtime.ts` (`startingFromHalt`, `pauseOnStart`), `player/src/app.ts` (`startGame`), NOVO `runtime/test/dom-w18.test.ts` | **celular-01 (major)**: a pausa pedida com o capítulo ainda carregando (app em segundo plano, ❚❚, Voltar) vale quando o `start` navega — o 1º slide entra pausado; o player confere a visibilidade no fim do `start` | o jogo começava rodando escondido, com o áudio tocando em segundo plano. SUB Slow 3G: `ep1.s260` pausado, 0 mídia, não avança (antes despausado, áudio, s262/s263) | sim |
| 2026-10-23 | player (W18) | `runtime/src/core/save.ts` (`inflateCapped`, `fromBase64Url`), `runtime/src/core/config.ts` (`saveMaxBytes`, `saveCodeMaxChars`), `player/src/savecode.ts` (`SAVE_TEXT_MAX_CHARS`, `SAVE_TOO_BIG_TEXT`, motivo `tooBig`), `player/src/screens.ts` (`importFile`), NOVO `runtime/test/core-w18.test.ts` | **MAL-02 (minor)**: teto do código (6 M caracteres), do JSON inflado (4 MiB, inflate em passos que PARA no teto), do texto colado e do arquivo (pelo tamanho, sem ler) | um código de 68 KB inflava 50 MB; o de 1,4 MB, 1 GB (aba travada 10,7 s). Agora +1 a +22 MB e a recusa curta | sim — todo save que o jogo grava cabe (o teto do código cabe o JSON máximo sem compressão) |
| 2026-10-23 | player (W18) | `player/CONTRACT.md`, `runtime/CONTRACT.md` (seções W18), este arquivo | registro | — | — |
| 2026-10-23 | player (W18, correção final) | `player/test/e2e-w17.test.ts` (`noticeText`), `player/src/app.ts` (`staleNotice`) | **e2e-w17 vermelho (major do verificador)**: o teste espera o aviso do título (assíncrono desde o REG-01) em vez de ler na hora; o app só espera a conferência quando há capítulo baixado de outro build | o J02 lia o aviso 18 ms antes de ele chegar: 4 de 4 vermelhos sozinho e o portão do player vermelho. Agora `e2e-w17` sozinho **3 de 3 verdes** | sim — só o tempo do aviso |
| 2026-10-23 | player (W18, correção final) | `runtime/test/core-w18.test.ts`, `player/test/w18.test.ts` | os testes do MAL-02 medem COMPORTAMENTO (o `Inflate` contado: para entre 4 e 6 MiB inflados; o `JSON.parse` que não roda) com uma rede de 3 s só contra travar | os tetos de 400/500 ms quebravam com a máquina cheia (677 ms no portão). Contra o HEAD sem o MAL-02: 3 de 3 e 4 de 5 vermelhos (o verde é controle) | só teste |
| 2026-10-23 | player (W18, correção final) | `player/src/offline.ts` (`adoptUnchangedDownloads`: NOVA `chunksAllCached`, `fetchOnce`, tamanhos do cache; `planChapter(…, opts.probeSizes)` aditivo; `downloadChapter` soma o tamanho DEPOIS de lê-lo), `player/src/app.ts` (`adoptionPending`, `offlineRow.refresh`/`remove`) | **REG-01, custo da adoção**: sem `HEAD` dos tamanhos, cada arquivo de nome fixo uma vez, nenhum pedido quando um pedaço mudou; Capítulos mostra logo "Baixado (N MB) · conferindo se há versão nova…" com o Remover e redesenha no fim. Achado no caminho: `bytes += await …` com 4 em paralelo perdia somas no registro | SUB ep1 republicado, Slow 3G no Edge: a linha em 1.639 ms (final em 2.150 ms) e 13 pedidos (1 `HEAD`) contra 18.245 ms e 145 (128 `HEAD`); o tamanho fica "51,4 MB" (antes virava "57,1 MB") | sim — mesmo registro, mesmos caches; `probeSizes` opcional |
| 2026-10-23 | player (W18, correção final) | `player/src/pausespot.ts` (`pauseSpot(…, soft)`, `PauseSpot.covered?`), `player/src/quickmenu.ts` (`quickSpot(…, soft)`, `QuickSpot.covered?`), `player/src/controlspot.ts` (NOVA `hudContentRects`), `player/src/app.ts` (`placePauseButton`), `player/src/vn.ts`, `player/src/types.ts` (gancho `pauseSpot().covered?`) | **celular-03, o placar**: obstáculos de 2ª ordem — o que o HUD mostra sem toque (e, para o ❚❚, as caixas de fala/vagas do slide): vence o canto livre de tudo; sem ele, o livre de toque que tapa menos | o ❚❚ saía da Mochila para cima do "0 pts". celtest 640×360 e 360×640: `mr`, 0 tocado e 0 coberto; invtest `tl` como antes; a Mochila abre. 3 jogos a 640×360: 3 de 4.335 slides mudam de canto (uma caixa de fala do SUB no canto) | sim — parâmetros e campos opcionais |
| 2026-10-23 | player (W18, correção final) | NOVO `player/test/w18-final.test.ts` (7), `player/CONTRACT.md`, `runtime/CONTRACT.md` (W18, "Correção final"), este arquivo | registro e testes; A/B num `git worktree` (o repositório principal não foi tocado) | — | — |

**Sem regressão:** portões `runtime` **OK** (runtime + runtime-e2e no Edge: 33 arquivos — 32 + 1 pulado —, 437 testes
— 432 + 5 pulados; 108 s) e `player` **OK** (player + player-e2e no Edge: 40 arquivos — 39 + 1 pulado —, 274 testes —
268 + 6 pulados; 1.944 s com os outros grupos rodando). Consumidores conferidos: typecheck de `editor`, `cli`,
`modules` e `render` ok. **A/B** contra o HEAD (os arquivos desta tarefa pelo `git show HEAD:`, restaurados no fim):
`player/test/w18.test.ts` **16 de 18 vermelhos** (os 2 verdes: a função pura `hudRects` e o controle do toque na
barra); `player/test/e2e-w18.test.ts` (Edge, o player construído com os arquivos do HEAD) **6 de 6**; `runtime`
`core-w18` 4 de 5 e `dom-w18` 2 de 4 (os verdes são controles). **No Edge com os sites de verdade** (o `buildSite` com o
player de agora sobre as cópias dos verificadores; os roteiros deles): ver `player/CONTRACT.md`, W18, "Testes".
Privacidade: `tools/privacy` `scan` em cada arquivo desta tarefa — classe A bloqueando **0** (as classes B de
`pausespot.ts`/`vn.ts` são de linhas antigas). Originais: 147 arquivos com sha256 + data + tamanho iguais antes
(18h15) e depois (19h40) — **0 diferente**; nenhum original aberto. Nenhuma publicação, rede ou token reais (sites em
127.0.0.1); nenhum commit/push/stash/checkout/reset/clean/restore.

**Correção final (o verificador do conserto, `local/.cache/w18/FIX.player-verify.json`; 21h31–):** os 5 apontados
foram confirmados e corrigidos (linhas "correção final" acima; detalhes em `player/CONTRACT.md` e
`runtime/CONTRACT.md`, W18, "Correção final"). O desvio de processo da 1ª rodada (o A/B trocando arquivos no
repositório principal) não se repetiu: o A/B desta vez foi num `git worktree` de `be2f7f2`
(`local/.cache/w18/old-be2f7f2-pfinal`, com os arquivos do grupo do início desta correção por cima e os
`node_modules` por junção — junções desfeitas e worktree REMOVIDO no fim): `player/test/w18-final.test.ts` **7 de 7
VERMELHOS** com o código de antes, **25/25 + 5/5 verdes** com o de agora (`w18-final` + `w18`; `core-w18`).
Portão `player` (player + player-e2e no Edge) **OK** — 41 arquivos (40 + 1 pulado), 281 testes (275 + 6 pulados),
521 s; `e2e-w17` sozinho **3 de 3 verdes**. Portão `runtime` **OK** (32 + 1 pulado arquivos, 432 + 5 pulados testes, 199 s). Typecheck de
`editor`, `cli`, `modules`, `render` e `verify` ok. No Edge (build de produção pelo `buildSite`, Android
emulado): ver `player/CONTRACT.md`. Privacidade: `tools/privacy` `scan` em cada arquivo desta correção — classe A
bloqueando **0**. Originais: 147 arquivos com sha256 + data + tamanho iguais antes (21h31) e depois (22h14) — **0 diferente**; nenhum
original aberto. Nenhuma publicação, rede ou token reais (sites em 127.0.0.1); nenhum
commit/push/stash/checkout/reset/clean/restore no repositório principal. Evidência: `local/.cache/w18/FIX/player-final/`.

### W18 — fechamento (arquiteto de plantão; 23/10/2026)

A **W18 (2ª rodada da caça a bugs pelo uso real) está FEITA**. Cinco lentes (avançado, celular, malicioso, regressão,
versões) relataram **22 achados — os 22 reproduzidos** pelo confirmador (0 bloqueador, 8 sérios, 14 menores pela
severidade confirmada; por lente: avançado 9, celular 6, versões 4, malicioso 2, regressão 1). Os 3 grupos (pipeline 3,
editor 11, player 8) consertaram com teste que falha sem o conserto; os 3 verificadores deram `needs_fixes` → correção
final de cada grupo. Este plantão aplicou os pedidos ENTRE os grupos (abaixo), decidiu os outros ("Pedidos da W18 —
fechamento") e rodou o portão GLOBAL. Retomada: não havia `CLOSE.w18.json` nem trabalho parcial
(`local/.cache/w18/CLOSE/` não existia; 22h24). **Nenhum save, perfil ou versão do formato mudou** (`novelo/1`,
`SAVE_FORMAT_VERSION` 1) e nenhuma linha de `packages/format/src` mudou neste plantão. Evidência (privada):
`local/.cache/w18/CLOSE/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-23 | arquiteto (pedido 1 do pipeline ao player — celular-06, o MINIGAME; ABERTO até aqui) | `runtime/src/dom/game-runtime.ts` (NOVO `syncAdvanceSlots`, `SlideRun.advanceHeld`; o quadro, a montagem e o `visibleIn` do Morph), NOVO `runtime/test/dom-w18-close.test.ts` (6) | o ▶ da vaga `advance` SOME enquanto o minigame/cartão do slide segura o toque (e da montagem ao começo, no slide que vai começar um) e VOLTA quando ele termina sem navegar, só onde tocar avança (`tapAdvances(run.slide, project.player)`), com a visibilidade do mundo; o ▶-botão fica | no `celtest` 640×360 o ▶ ficava sob o "Fogo" e tocar nele não fazia nada (a metade do celular-06 que sobrou). Edge: some no minigame `tiro`; a fala comum continua com ▶ e avança. A/B **2 de 6** vermelhos (4 controles) | sim — só o que é desenhado; nada gravado muda |
| 2026-10-23 | arquiteto (pedido 2 do pipeline ao player) | `modules/src/deck/index.ts`, `modules/src/shop/view.ts`, `modules/test/{deck,shop}.test.ts` (+1 cada) | `replaceAll('{card}', () => card)`: o nome da carta com `$&`/`$'`/`` $` ``/`$$` entra LITERAL nos avisos de apagar e de comprar | o mesmo defeito do MAL-01 com dado do autor. Varredura dos `replace` não-literais de 10 pacotes: nenhum outro leva dado do autor. A/B **1 de 1** em cada | sim |
| 2026-10-23 | arquiteto (pedido 5 do pipeline ao editor) | `editor/src/preview/phone-protocol.ts` (`phoneJsonReplacer`), `editor/test/preview-core.test.ts` (+1) | o "Jogar no Celular" não manda mais as Anotações do slide (`notes` de um SLIDE; o `params.notes` de um módulo fica) | as anotações do autor iam em texto aberto para o aparelho (o site publicado já estava consertado na CLI). A/B **1 de 22** | sim |
| 2026-10-23 | arquiteto (pedido 4 do editor ao render + ACHADO deste plantão) | `render/src/css.ts` (`BASE_CSS`: `text-indent:0` no `.nv-bu` E no `.nv-w`/`.nv-ch`), NOVOS `runtime/test/e2e-w18-text.test.ts` + `runtime/test/e2e-w18-text/{index.html,main.ts}` (Edge, render de produção) | o glifo do marcador com recuo deslocado fica na margem da área de texto (antes 27 pt FORA da caixa numa lista; no SUB, 102 marcadores em 34 slides com o glifo fora da forma — num deles: 831,8 px com a forma em 840,9 → 845,0); o texto DIVIDIDO (máquina de escrever, efeito por letra) de um parágrafo com recuo não anda mais o recuo em cada parte (medido: até −161 px numa lista, +36 px num recuo de 1ª linha) | o `inline-block` aplica o `text-indent` HERDADO à própria 1ª linha. Nos 3 jogos, 0 objeto dividido tem recuo (por isso ninguém viu), mas a lista nova do editor grava o recuo deslocado (abaixo). A/B **2 de 2** | sim — fidelidade melhor (o PowerPoint põe o marcador em margem + recuo); nada gravado muda |
| 2026-10-23 | arquiteto (o "atendido" do pedido 4) | `editor/src/doc/commands/text.ts` (`DEFAULT_LIST_HANG_PT = LIST_HANG_PT`), `editor/src/text/paragraph.ribbon.tsx` (comentário), `editor/test/w18-editor.test.ts`, `editor/test/w18-ui.test.tsx`, `editor/e2e/W18-editor.ts` (o recuo deslocado verificado no palco/F5 e a variante sem recuo) | ligar Marcadores/Numeração grava o recuo deslocado padrão (27 pt) — a linha quebrada alinha com o texto, como no PowerPoint (avancado-07 completo) | a correção final deixou 0 até o render desenhar o marcador na margem. Edge: `W18-editor` **18/18** (glifo na margem, texto 27 pt depois, palco/F2/F5) | sim — só listas NOVAS; nada gravado muda |
| 2026-10-23 | arquiteto (pedido 3 do editor ao verify, opcional) | `verify/src/{types,config,slide-rules}.ts` (código NOVO `anim.triggerNotUi`, aviso), `editor/src/verify/findings.ts` (título e frase), NOVOS `verify/test/w18-close.test.ts` (4) e `editor/test/w18-close-verify.test.ts` (2), `verify/test/verify.test.ts` (cada código) | gatilho de sequência interativa sem "Recebe Toque" num slide de toque EFETIVO = aviso no objeto: o toque nele avança o slide e a animação nunca toca | o editor liga o "Recebe Toque" ao criar o gatilho; faltava o slide que vira de toque depois, o tirado à mão e o importado. 3 jogos: 721/606/175 = W17, **0 novo**. A/B **2 de 11** | sim — código novo; o painel conhece |
| 2026-10-23 | arquiteto (pendência do roteiro E07, da correção final do editor) | `editor/e2e/E07-selection-pane.ts` | o reordenar no grupo casado não espera mais o aviso que a W6 tirou (o `morphContentKey` ignora a ordem dos filhos); reclama só se o aviso velho aparecer | vermelho igual em HEAD; agora `E07 --only-w5` **OK** | só roteiro |
| 2026-10-23 | arquiteto (observação do verificador do editor; configs) | `.gitignore` (`/tmp/`) | a pasta `tmp/` da raiz fora do git e do Prettier | o código usa `os.tmpdir()`, que vira `<repo>/tmp` quando um agente aponta TMP/TEMP para lá; o `npm run lint` (Prettier 3 lê o `.gitignore`) checava os `.ts` que ficaram lá | — |
| 2026-10-23 | arquiteto (docs; pedidos dos 3 grupos) | `docs/FORMATO.md` (§5 `notes`; §5.3 `ResolveContext.player?`; §5.3.3 a vaga `advance`), `format/CONTRACT.md` (API: `tapAdvances`, `TapSettings`), `docs/EDITOR.md` (§7 item 12 Listas; §10 Gatilho; §12.2 Nova Fala), `docs/COMO_USAR.md` (§2.1 o aviso de OUTRA versão; §2.7 Gatilho; §2.9 Anotações; §2.15 NOVA Listas; §3.0 Anotações; §5 Jogar sem internet), `docs/VERIFICACAO.md` (§4, os códigos da W17–W18) | as regras novas da W18 escritas no formato e nos guias | os textos pedidos pelos grupos | — |
| 2026-10-23 | arquiteto | os `CONTRACT.md` de runtime, render, modules, verify, editor, player e format (seções "W18 — fechamento"), este arquivo (a seção e as situações dos pedidos da W18), `CHANGELOG.md`, `docs/ROADMAP.md`; `local/RELATORIO_W18.md` (privado) | registro | — | — |

**Portão GLOBAL do fechamento:** **VERDE, 0 vermelho** (23/10, 22h54–23h22; logs em `local/.cache/w18/CLOSE/logs/gate-*.log`): `npm run typecheck` **27 configurações ok** (17 s); `npm test` (1.558 s): **485 arquivos — 482 verdes + 3 pulados** (os opt-in), **6.382 testes — 6.359 verdes, 21 pulados, 2 `todo`, 0 vermelho** (+13 arquivos e +120 testes desde o fechamento da W17: os testes dos 3 grupos da W18 e deste plantão), inclusive os grupos do Edge (player-e2e, runtime-e2e com o `e2e-w18-text` novo, fidelity-e2e); `npm run lint` **ok** (106 s). Nenhum arquivo de código mudou depois do portão (só `.md`).

**A/B** (troca de TRECHO, cada conserto desligado, fontes restauradas iguais por sha256 — `local/.cache/w18/CLOSE/ab/ab.json`): runtime `syncAdvanceSlots` **2 de 6** vermelhos (4 controles), modules deck **1 de 17** e shop **1 de 13** (o caso novo de cada), `phoneJsonReplacer` **1 de 22**, render `text-indent:0` **2 de 2** (Edge), verify `anim.triggerNotUi` **2 de 11**. **Os 3 jogos importados** (verificador da CLI, só leitura): SUB 721 = 721, Salve 606 = 606, JANTAR 175 = 175 achados — **0 achado novo**.

**No Edge (build de produção):** `e2e/W18-editor.ts` **18/18** (a numeração grava 27/−27; o glifo na margem e o texto 27 pt depois no palco, no F2 e no F5, com e sem recuo deslocado); `e2e/E07-selection-pane.ts --only-w5` **OK** (cópia do SUB); o `celtest` do confirmador a 640×360 com toque (`local/.cache/w18/CLOSE/edge/c06close.mjs`): no minigame `tiro` o ▶ **some** (o player da correção final do pipeline: visível e sem efeito), a fala comum mantém o ▶ e avança, a Escolha e "Tocar na tela avança a fala" desmarcado sem ▶, 0 erro de página/HTTP; o render de produção (`runtime/test/e2e-w18-text.test.ts`) com o glifo do marcador na margem e o texto dividido sem mover glifo (pior caso 0,1 px).

**Privacidade:** `tools/privacy` `scan` em cada arquivo deste plantão (25 de código e teste + 16 documentos e configs): classe A bloqueando **0**; classe B igual à de HEAD arquivo a arquivo (nenhuma linha nova); `tree` (23h23): **1.767 arquivos**, classe A bloqueando **0** (classe B 1.123, só relatada). Nenhum token real, nenhuma publicação de verdade (hospedagens falsas, `NOVELO_TEST=1`, 127.0.0.1), nada de `local/` no repositório; HEAD `be2f7f2`, 0 stash, `git worktree list` só com o principal; nenhum commit/push/stash/checkout/reset/clean/restore.

**Originais:** 147 arquivos com sha256 + data de modificação + tamanho iguais no começo (22h24) e no fim (23h23) deste plantão — **0 diferente** (`local/.cache/w18/CLOSE/originals-{inicio,fim}.json`).

### W19 — rename "Novelo" → "VNbobo" (arquiteto do rename; 24/10/2026)

**Decisão #23 do Erick:** o projeto passa a se chamar **VNbobo** (V e N maiúsculos, "bobo" minúsculo; `vnbobo` em
identificadores e minúsculas; `VNBOBO` em constantes e variáveis de ambiente). Regra de ouro: tudo o que se vê e o que o
desenvolvedor usa muda; **nada antigo para de funcionar**. Nenhuma outra tarefa rodou junto (o arquiteto do rename editou
o repositório inteiro). Retomada: não havia `RENAME.impl.json` nem `local/.cache/w19/RENAME/`. Evidência (privada):
`local/.cache/w19/RENAME/` (`progress.md`, `logs/`, os roteiros).

**Como:** linha de base ANTES de mexer (os 3 sites + o sintético `w18sint` gerados com o código de 479044e; o pacote
portátil "Novelo" 0.9.0 COM o atualizador, chaves de TESTE, canal falso `http://127.0.0.1:47190/novelo-update.json`);
depois um **codemod** (`local/.cache/w19/RENAME/codemod.mjs` + `codemod2.mjs`) sobre os arquivos versionados — escopo
`@novelo/` → `@vnbobo/`, `NOVELO` → `VNBOBO`, `Novelo` em identificador → `Vnbobo` (`NoveloPaths` → `VnboboPaths`),
`Novelo` palavra → `VNbobo`, `novelo` → `vnbobo` — com os identificadores PERSISTIDOS protegidos (a tabela abaixo);
fora dele o histórico (este arquivo, o CHANGELOG antigo, a `DECISOES.md`), o lock (regravado pelo `npm install
--offline --ignore-scripts`: `node_modules/@vnbobo/*` com as junções, `npm ls` sem erro) e os planos/desenhos (só uma
nota no cabeçalho). **1.298 arquivos, 6.032 trocas**; revisão linha a linha das 370 linhas de código fora de teste em que
uma minúscula mudou; depois os consertos À MÃO de compatibilidade. `packages/editor/launcher/novelo.ts` virou
`vnbobo.ts` (o `novelo.ts` ficou como apelido de 1 linha).

**Inventário do que é PERSISTIDO (decisão de cada um, com teste):**

| Identificador | Onde fica gravado | Decisão | Por quê / como | Teste |
|---|---|---|---|---|
| `novelo/1` (`FORMAT_ID`) e `novelo/N` das migrações | todo `project.json` e seção, todo site (`game/`) | **MANTER** | id técnico congelado: players e editores instalados conferem literal; trocar = migração que nada ganha e quebra pacote antigo e site em cache (`docs/FORMATO.md`, topo). `vnbobo/1` NÃO é aceito | testes do formato inalterados; Edge: editor e site com dados de antes |
| ids de esquema `novelo-build/1`, `-profile/1`, `-patches/1`, `-import-report/1`, `-cli-import/1`, `-save/1`, `-offline/1`, `-clipboard/1`, `-export/1`, `-privacy-allowlist/1`, `-privacy-report/1`, `-sanity/1` | `build.json`, perfis, `patches/editor.json`, relatórios, `.novelo-save.json`, registro do capítulo baixado, área de transferência, marcadores | **MANTER** | gravados em disco/sites; quem lê confere literal | inalterados (passam) |
| `novelo-update/1`, `novelo-update-config/1`, `novelo-instalada/1`, `novelo-atualizacao/1` | manifesto do canal, `app/update.json`, `instalada.json`, `atualizacao.json` do pacote | **MANTER** | o atualizador do pacote ANTIGO valida o manifesto novo por eles | Edge: Novelo 0.9.0 → VNbobo 0.10.0 |
| canal `novelo-update.json` (+ `.sig`) | endereço embutido no `app/update.json` de todo pacote instalado | **MANTER** | o pacote antigo só acha a versão nova por esse nome | Edge (idem) |
| banco IndexedDB `novelo` (store `kv`), chaves `novelo:<projeto>:save:<slot>`, `:profile`, `:offline-size:…` (`RUNTIME_CONFIG.storagePrefix`) | navegador do jogador, na origem do site publicado | **MANTER** | saves e perfil de quem já joga | Edge: site VNbobo carrega TODOS os saves do site Novelo (`edge/saves.mjs`, 0 problema) |
| caches `novelo-game-media`, `novelo-game-data`, `novelo-offline`, `novelo-offline-pins`; chaves `../__novelo-offline/…`, `../__novelo-offline-pin/…` | Cache Storage (capítulos baixados) | **MANTER** | jogar sem internet o que já foi baixado; o site regerado tem o MESMO conteúdo (`build.json` igual a menos da data) | comparação dos sites |
| `createRng('novelo')` | (semente) | **MANTER** | mudar mudaria a sorte das partidas e dos saves | — |
| sentinela do histórico `{ novelo: true }` | `history.state` das abas abertas | **MANTER** | a aba aberta antes de republicar já tem a entrada | — |
| localStorage do editor `novelo.editor.prefs`, `.keyboardProfile`, `.guides.<id>`, `.colorBake`, `.recentShapes`, `.blocks:<p>`, `.linkScope:<p>`, `novelo.scripts.trust.v1`, `novelo.journal:<…>` | navegador, origem do editor (porta 5177) | **MANTER** | preferências e o diário de recuperação | Edge: preferência de antes continua; diário do Novelo recuperado no VNbobo |
| IndexedDB `novelo-editor` (Recentes, diário), `novelo-import`; `BroadcastChannel('novelo-editor')`; `navigator.locks` `novelo:<chave>` | navegador | **MANTER** | Recentes/diário; uma aba antiga e uma nova se enxergam | Edge: Recentes de antes aparecem no VNbobo |
| `editor.json` `editedBy: "novelo-editor"` | todo projeto | **MANTER** | editores antigos conferem literal | Edge: o VNbobo grava e mantém |
| `.novelo-save.json` (gravação em 2 fases) | pasta do projeto, durante a gravação | **MANTER** | recuperar uma gravação interrompida por um editor de antes | inalterados |
| `novelo-derived:<op>:…` | `project.json` (origem de imagem derivada) | **MANTER** | dado do projeto | inalterados |
| ids do seletor de pastas `novelo-salvar-como`, `-novo`, `-artes`, `-jogo`, `-destino`, `-projeto` | navegador (última pasta por id) | **MANTER** | a pasta lembrada continua | — |
| `application/x-novelo+json` | área de transferência | **MANTER** | colar entre uma janela antiga e uma nova | — |
| `%LOCALAPPDATA%\Novelo\credentials` (cofre) | disco do usuário | **MIGRAR** | novo `VNbobo\credentials`; sem `accounts.json` nele, as contas do antigo são COPIADAS na 1ª operação (DPAPI da conta, sem entropia: abre igual); o antigo não muda | `credentials.test.ts` (DPAPI real) |
| `%LOCALAPPDATA%\Novelo\signing` (chaves de quem publica) | disco do Erick | **MIGRAR** | `defaultKeysDir`: a nova; sem ela e com a antiga, a antiga (as chaves nunca mudam de lugar sozinhas); keyIds iguais | `update-release.test.ts` |
| `Documentos\Novelo` (projetos do portátil) | disco do amigo | **MIGRAR** | `defaultProjectsDir`: `Documentos\VNbobo`; sem ela e com a antiga, a antiga (nada é movido). Correção final: a nova VAZIA e a antiga com jogos → a antiga; as duas com jogos → a nova + aviso na janela preta e na tela Abrir (`chooseProjectsDir`, motivo `legacy`) | `dev-server-launcher.test.ts`, `w19-rename.test.ts`; Edge/pacote: `finalfix/pdirs.mjs`, `edge-abrir.mjs` |
| `%LOCALAPPDATA%\Novelo\cache` | disco | **RENOMEAR** sem migrar | é cache (o antigo fica sem uso; pode ser apagado) | — |
| `Novelo.cmd` na raiz de um pacote que se atualizou | pasta do amigo (atalhos, a janela que roda) | **MANTER** + `VNbobo.cmd` ao lado | `ensureLauncherCmd` na 1ª abertura do VNbobo; zips novos: `VNbobo/VNbobo.cmd`, `VNbobo-portatil.zip` | `w19-rename.test.ts`; Edge |
| `LEIA-ME.txt` / `COMO_USAR.txt` na raiz de um pacote que se atualizou | pasta do amigo | **TROCAR** o LEIA-ME gerado; **NOTA** no guia do Novelo | correção final: a versão leva `app/LEIA-ME.txt` (os bytes da raiz do zip) e `refreshRootDocs` o põe na raiz quando lá está o gerado (o do Novelo ou do VNbobo); o guia do Novelo ganha a nota do nome novo depois do título (o guia inteiro na parte app passaria a meta de 2,5 MB) | `w19-rename.test.ts`; Edge: `finalfix/upd-test.mjs` |
| rotas `/__novelo/…`, cabeçalho `X-Novelo-Editor` | a página do editor aberta antes de atualizar | **RENOMEAR com apelido** | o servidor aceita os dois (`LEGACY_PREFIX`, `LEGACY_EDITOR_WRITE_HEADER`) | `dev-server-launcher.test.ts`; Edge: a página antiga esperou pela rota antiga |
| identidade do lançador `/__novelo/launcher` `{ novelo: true }` | o lançador de outra versão aberto na porta | **RENOMEAR com apelido** | responde nas 2 rotas com `{ vnbobo, novelo }`; a sondagem pergunta pelas 2 | `dev-server-launcher.test.ts` |
| status da atualização na página | "Voltar à versão anterior" para uma versão de antes do rename | **compat** | o `status` cai em `/__novelo/update/status` quando a rota nova responde a página | `w19-rename.test.ts`; Edge: voltou ao Novelo 0.9.0 |
| variáveis `NOVELO_*` | scripts, CI, janelas pretas | **RENOMEAR, lendo a antiga** | `brandEnv`; `NOVELO_TEST` continua marcando teste; tokens antigos lidos e APAGADOS do ambiente; o vitest espelha `NOVELO_*` → `VNBOBO_*` | `credentials-guard.test.ts`; build com `NOVELO_SITE_URL` (roteiro) |
| comando `novelo` | atalhos, docs antigos | **RENOMEAR com apelido** | `npm run novelo` e o `bin` `novelo` continuam | — |
| scripts `import type … from 'novelo'`, `'novelo/kit'`; `scripts/novelo.d.ts`, `novelo-kit.d.ts` | projetos dos autores | **RENOMEAR, aceitando o antigo** | empacotador, lint e `tsconfig.json` aceitam os 2 nomes; os tipos gerados antes (com "NÃO EDITE") saem ao regravar | `build-scripts` (Heli antigo = novo), `bundle-security`, `code-pure`, `scripts-route` |
| etiqueta `novelo` dos Workers da Cloudflare | conta Cloudflare do usuário | **MANTER** (gravada) | reconhece `novelo` e `vnbobo` | `cloudflare.test.ts` |
| `node_modules/.novelo-export.json`; `Documentos\novelo-publico`; exportações `<data>/novelo` | cópias exportadas, a pasta pública | **MANTER** o marcador; **compat** nas pastas | `defaultPublicDir`, as exportações antigas reaproveitadas | — |
| `local/dist/novelo-editor/Novelo-portatil.zip` | `local/` | **RENOMEAR** | `local/dist/vnbobo-editor/VNbobo-portatil.zip`; a varredura acha o antigo se o novo não existe (`portableZipRel`) | — |
| `.<nome>.novelo-tmp-<pid>`, `<!--novelo:head-->`, `.novelo-player.json` | saída de builds, player em cache | **RENOMEAR, aceitando o antigo** | faxina, marcador e carimbo reconhecem os 2 | inalterados + comparação dos sites |
| ganchos `window.__novelo`, `__noveloEditor`, `__noveloImport`; CSS `--novelo-*`; User-Agent; nomes de plugin, pastas temporárias e prefixos de log | — | **RENOMEAR** | nada gravado depende deles (só testes e roteiros, renomeados juntos) | — |

**Medido:**

- **Edge — o pacote "Novelo" antigo se atualiza para o VNbobo** (`local/.cache/w19/RENAME/upd-test.mjs`, 28 conferências,
  0 problema): o editor ANTIGO cria e grava um projeto e deixa uma alteração só no diário; a tela inicial antiga mostra
  "Versão nova (0.10)"; Atualizar → o VNbobo 0.10.0 abre na MESMA porta em 5,6 s, saído do laço do `Novelo.cmd` ANTIGO
  (que só define `NOVELO_TEST`/`NOVELO_JANELA`); a página antiga esperou pela rota antiga (`/__novelo/update/status`) e
  recarregou na interface nova (título "VNbobo — Editor", nenhum "Novelo"); o `VNbobo.cmd` apareceu ao lado do
  `Novelo.cmd` (intacto); Recentes e preferência de antes estão lá; o diário do Novelo é oferecido e gravado; o projeto e
  uma CÓPIA do Salve (salva antes) abrem e gravam (`editedBy` e `novelo/1` mantidos); "Procurar agora" no VNbobo vai ao
  servidor falso com `User-Agent: VNbobo/0.10.0` (o modo de teste veio do `NOVELO_TEST`); **Voltar à versão anterior** →
  o Novelo 0.9.0 volta e abre o projeto gravado pelo VNbobo. Custo único: esta 1ª atualização baixa também a parte
  `fonts` (17,0 MB; o `THIRD_PARTY.txt` de `app/node_modules` mudou o nome) além da `app` (2,48 MB).
- **Edge — saves do site** (`edge/saves.mjs base after`, Android emulado): o site do sintético gerado ANTES (player
  Novelo, `window.__novelo`) e o gerado DEPOIS (player VNbobo, `window.__vnbobo`) na MESMA origem e perfil: Continuar,
  slots 1–3, automáticos, código colado, arquivo importado, preferências e perfil — **0 problema**.
- **Pacote portátil novo** (`portable-test.mjs`, 14 conferências): `VNbobo-portatil.zip` (606 arquivos) e o 1º zip com o
  atualizador (`VNbobo-portatil-0.10.0.zip`, 609) com UMA pasta `VNbobo/`, `VNbobo.cmd`, LEIA-ME/licenças/`.cmd` sem
  "Novelo" (o guia só na seção 4.6, de propósito); os dois abrem no Edge como VNbobo e criam/gravam projeto; o com
  versões abre pelo `VNbobo.cmd`.
- **Os 3 sites gerados de novo** (`compare-sites.mjs`; SUB 965, Salve 176, JANTAR 534 e o sintético 21 arquivos): 0
  arquivo a mais ou a menos; só 9 arquivos diferem e TODOS ficam iguais trocando a marca de volta (`deploy.yml`,
  `LICENSES.txt`, `PUBLICAR.md`, o CSS e o JS do player, `build.json`, `fonts.css`, `index.html`, `sw.js` — mais o hash
  dos nomes, o `builtAt`/revisões e 1 nome de variável local do `sw.js` do Workbox): o JS do player é o MESMO byte a byte
  depois da troca.
- **CLI:** `npm run vnbobo -- --help` e `npm run novelo -- --help` (apelido) iguais; `NOVELO_SITE_URL` sozinha vale no
  build e `VNBOBO_SITE_URL` vence quando as duas existem (`env-test.mjs`).
- **Busca final** (`final-search.mjs`): fora do histórico sobram 813 linhas com "novelo" em arquivos versionados, TODAS de
  propósito: ids de formato/esquema (329), código de compatibilidade que lê/aceita o antigo (155), editor no navegador
  (78), arquivos do projeto (69), saves/travas (50), caches offline (45), texto que explica o rename (39+2), canal da
  atualização (21), testes da compatibilidade (16), marcador da exportação (5), apelido do comando (4). Visível ao usuário
  só a seção 4.6 do guia, o aviso do README e as notas de rename (todas explicando o nome antigo).

**Portão GLOBAL:** **VERDE, 0 vermelho** (24/10, 02h09–02h35; logs em `local/.cache/w19/RENAME/logs/gate-*.log`):
`npm run typecheck` **27 configurações ok** (30 s); `npm test` (1.403 s): **486 arquivos — 483 verdes + 3 pulados**,
**6.403 testes — 6.380 verdes, 21 pulados, 2 `todo`, 0 vermelho** (+1 arquivo e +21 testes desde a W18: o novo
`editor/test/w19-rename.test.ts` e os casos W19 em `dev-server-launcher`, `credentials`, `credentials-guard`,
`update-release`, `cloudflare`, `build-scripts`, `bundle-security`, `code-pure` e `scripts-route`); `npm run lint`
**ok** (98 s). Uma 1ª rodada do portão teve 1 vermelho instável num arquivo que o rename NÃO mexeu
(`selection-pane.test.tsx`, o histórico do Desfazer com a máquina cheia: verde 3/3 sozinho e na rodada anterior);
como dois textos do LEIA-ME mudaram depois do início dela, o portão rodou de novo inteiro — o resultado acima.

**Privacidade:** `tools/privacy` `tree`: **1.769 arquivos, classe A bloqueando 0** (classe B 1.123, igual à W18; o
token do canário renomeado continua permitido); `scan` dos distribuídos novos: `VNbobo-portatil.zip` (606 arquivos),
o 1º zip com o atualizador (609) e o site do sintético — classe A **0** (classe B 223 contra 224 do zip antigo).

**Originais:** 147 arquivos com sha256 + data de modificação + tamanho iguais no começo (00h35) e no fim (02h36) — **0
diferente** (`local/.cache/w19/RENAME/originals-{inicio,fim}.json`). Nenhum commit, push, stash ou worktree.

**Pendências:** nenhuma de código. Manuais (do Erick): conferir num PC de verdade um pacote "Novelo" atualizando para o
VNbobo (o `VNbobo.cmd` aparece; o atalho antigo continua abrindo); quando publicar a próxima versão do portátil, usar o
MESMO canal (`novelo-update.json`) e a mesma chave — a 1ª atualização baixa ~19,5 MB (app + fonts). O cache antigo em
`%LOCALAPPDATA%\Novelo\cache` pode ser apagado à mão (é só cache). A linha da decisão #23 na `DECISOES.md` é do Erick (já
escrita por ele, fora do commit).

#### W19 — rename: correção final (arquiteto do rename; achados das verificações de compatibilidade e completude)

As duas verificações independentes (lentes COMPATIBILIDADE e COMPLETUDE, 02h40–03h50) deram **pass**, sem blocker nem
major; 6 achados **minor**. Evidência (privada): `local/.cache/w19/RENAME/finalfix/` (`progress.md`, roteiros,
`*-result.json`, `upd-test.log`, `shot-abrir-duas-pastas.png`).

| # | Achado | O que foi feito | Arquivos | Teste / medida |
|---|---|---|---|---|
| 1 | LEIA-ME do zip com atualizador e janela "precisa do pacote novo" mandavam descompactar "por cima da pasta antiga" — a raiz do zip agora é `VNbobo/` e, sobre uma pasta `Novelo`, cria outra ao lado; "o VNbobo antigo" | LEIA-ME: "por cima" só para um VNbobo sem o atualizador; do Novelo: descompactar em qualquer pasta, abrir pelo `VNbobo.cmd`, apagar depois a pasta do Novelo antigo e **NÃO** a `Documentos\Novelo`. Janela: "descompacte-o e abra pelo VNbobo.cmd da pasta nova" | `editor/launcher/update/package-files.ts` (`readmeText`), `editor/src/update/dialog.tsx` | `w19-rename.test.ts`, `update-ui.test.tsx` |
| 2 | `Documentos\VNbobo` e `Documentos\Novelo` existindo: a nova vencia em silêncio (os jogos da antiga sumiam da tela) | `chooseProjectsDir`: a nova VAZIA e a antiga com jogos → a antiga; as duas com jogos → a nova + `legacyWithGames`: a janela preta avisa (sem `--projects`) e `GET /__vnbobo/api/projects/ignored` lista os jogos da antiga com o motivo novo `legacy` (nome sugerido livre na raiz), que a tela Abrir mostra com o que fazer (mover). LEIA-ME dos 2 zips: a linha para quem vem do Novelo (`README_LEGACY_PROJECTS`) | `editor/launcher/{portable,updatable,main,server,package}.ts`, `editor/dev/project-server.ts` (`legacyLocal`, `IgnoredFolder.reason`), `editor/src/io/dev-source.ts`, `editor/src/app/backstage/Backstage.tsx` (chave da lista) | `w19-rename.test.ts` (8 combinações; lançador de verdade com e sem `--projects`); pacote novo com Documentos FALSO (`pdirs.mjs`: a, b, c, d — 6/6); Edge (`edge-abrir.mjs`: o aviso na tela Abrir, 0 erro de página) |
| 3 | Com `NOVELO_BUILD_ALLOW=bogus` o erro citava `VNBOBO_BUILD_ALLOW` | `brandEnvName` (o nome da variável lida); `parseBuildAllow(valor, origem)`; o `--allow` cita `--allow`; o mesmo no motivo do ffmpeg (`NOVELO_FFMPEG=off`) | `deploy/src/guards.ts`, `cli/src/config.ts`, `cli/src/commands/build.ts`, `assets/src/audio.ts` | `credentials-guard`, `commands`, `audio`; CLI de verdade: `NOVELO_BUILD_ALLOW=bogus` → "NOVELO_BUILD_ALLOW: "bogus" desconhecido"; `--allow bogus` → "--allow: …"; as duas → a nova |
| 4 | `PUBLICAR_ENGINE.md:153` "Copie a pasta `vnbobo/`" | **Discordância (sem erro):** a frase fala da CÓPIA exportada no passo 1, que AGORA se chama `local/.cache/publicar-engine/<data>/vnbobo/` (`tools/privacy/src/export.ts`, `PRIVACY_PATHS.exports/<data>/vnbobo`) — não da pasta do repositório. A ambiguidade foi desfeita no texto (o caminho inteiro e "não a do repositório, que continua `novelo/`") | `docs/PUBLICAR_ENGINE.md` | — |
| 5 | Pacote Novelo atualizado: `LEIA-ME.txt` ("NOVELO — editor… Novelo.cmd") e `COMO_USAR.txt` antigos na raiz | A versão leva `app/LEIA-ME.txt` (os bytes da raiz do zip; +2,9 KB na parte app) e `refreshRootDocs` (na abertura, `runUpdatable`) o põe na raiz quando lá está o gerado; o guia do Novelo ganha a nota do nome novo depois do título (idempotente; o resto fica). **Parcial de propósito:** o guia INTEIRO na parte app custaria ~21 KB comprimidos e a parte (2.482.806 B) passaria a meta de 2,5 MB da `DECISOES.md` — pedido ao Erick abaixo | `editor/launcher/update/{package-files,release-core}.ts`, `editor/launcher/updatable.ts` | `w19-rename.test.ts`; Edge (`finalfix/upd-test.mjs`: Novelo 0.9.0 → VNbobo 0.10.0 montada AGORA → Voltar, **34/34**, 0 erro de página; LEIA-ME da raiz = o da 0.10.0, a nota no guia, o resto igual; de volta no Novelo os textos ficam os do VNbobo); parte app **2.485.679 B** (≤ 2,5 MB) |
| 6 | Textos fixos com "Documentos\VNbobo" para quem usa a `Documentos\Novelo` | Janela "Versão nova": "Seus jogos (a pasta de projetos, em Documentos)"; Opções › Atualizações fora do pacote com versões: as duas pastas; LEIA-ME: a linha do Novelo | `editor/src/update/{dialog,options-section}.tsx`, LEIA-ME | `update-ui.test.tsx` |

Guia: `docs/COMO_USAR.md` §4.4 (aponta a 4.6) e §4.6 (o zip novo no lugar de um Novelo sem atualizador; as duas pastas
com jogos; o LEIA-ME/guia do pacote atualizado). CONTRACTs: editor, cli, deploy, assets (seção W19). CHANGELOG (W19).

**Pedido ao Erick** (`docs/DECISOES.md`, "Decisões menores", a meta da parte app): para o `COMO_USAR.txt` do pacote
acompanhar cada versão (hoje só muda com o zip completo — vale também fora do rename), a parte app precisa de ~21 KB a
mais → rever a meta para ~2,6 MB (a pergunta da meta já está aberta: TESTE_COM_PESSOAS §10.8, 7).

**Portão GLOBAL da correção final:** **VERDE, 0 vermelho** (logs em `local/.cache/w19/RENAME/finalfix/logs/`):
`npm run typecheck` **27 configurações ok** (22 s); `npm run lint` **ok** (90 s); `npm test` (04h37–05h01, 1.437 s):
**486 arquivos — 483 verdes + 3 pulados**, **6.412 testes — 6.389 verdes, 21 pulados, 2 `todo`, 0 vermelho** (+9 desde o
rename: 7 em `w19-rename`, 1 em `audio`, 1 em `credentials-guard`). A 1ª rodada do `npm test` (04h11–04h35) teve 2
vermelhos INSTÁVEIS em caminhos que a correção não toca — `cli/test/build-f7.test.ts` ("checkPublishable…" estourou os
5 s) e `deploy/test/hosts-real.test.ts` (ENOENT/EPERM na pasta temporária do site real, arquivo preso no Windows) —,
verdes sozinhos (31/31) e na rodada inteira seguinte (o log da 1ª guardado em `gate-test-1.log`). Depois do portão só mudou o
NOME sintético de um projeto num teste novo (`w19-rename.test.ts`, 13/13 de novo, prettier ok) — para não usar o nome de
um jogo.

**Privacidade:** `tree` **1.769 arquivos, classe A bloqueando 0** (classe B 1.123; os 7 achados "name" a mais são
menções PERMITIDAS ao Erick nos textos novos — conferido por recortes); `scan` do zip novo sem atualizador (606
arquivos) e do 1º zip com o atualizador (610): classe A **0** (B 224 cada). **Originais:** 147 arquivos iguais (sha256,
data e tamanho) no começo e no fim da correção e contra o começo do rename (00h35). `git status`: as mesmas 1.312
entradas; 0 stash; só o worktree principal; HEAD 479044e; nenhuma pasta real `Documentos\VNbobo`/`Novelo` nem
`%LOCALAPPDATA%\VNbobo` criada.

### W19 — conserto do grupo player (dono de player, runtime, render e modules nesta onda; 24/10/2026)

Os 5 bugs CONFIRMADOS do grupo player na 3ª caça (`local/.cache/w19/CONFIRM.*.json`). Retomada: não havia
`FIX.player.json` nem trabalho parcial (`local/.cache/w19/FIX/` não existia; 09h20). **Nenhum save, perfil, versão do
formato ou nome de cache mudou**; nenhuma linha de `packages/format` nem dos barris. Detalhes, decisões e números:
`runtime/CONTRACT.md`, `render/CONTRACT.md` e `player/CONTRACT.md`, seções "W19". Evidência e roteiros (privados):
`local/.cache/w19/FIX/player/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-24 | player (W19) | `runtime/src/core/timeline.ts` (NOVO `SlideClock.clickStep`), `runtime/src/dom/game-runtime.ts` (`onClick`), NOVOS `runtime/test/core-w19.test.ts` e `dom-w19.test.ts` | **PPTX-01 (blocker)**: fora do quiosque (`player.kiosk` falso — a apresentação COMUM) com `Advance.onClick`, o toque/clique fora de objeto dispara antes o próximo grupo "Ao Clicar" pendente (completando o que ainda entra); só sem pendente troca de slide | o 1º toque pulava para o slide seguinte e o conteúdo "Ao Clicar" (o início padrão de toda animação do PowerPoint) nunca aparecia — também no F5 do editor. "A Ilha do Farol" (Edge, Android): s259 → 2 toques mostram os 2 parágrafos e o 3º vai ao s262 (antes: 1º toque → s262); s304 → 3 toques no slide e o 4º ao s305 (antes: 1º → s305) | sim — quiosque e `tapAnywhere` iguais |
| 2026-10-24 | player (W19) | `runtime/src/dom/audio.ts` (`CarryOptions.key`, `stopCarry(key?)`, aditivos), `runtime/src/dom/game-runtime.ts` (`carryMedia`, `carryFromSave`, `playMedia`) | **PPTX-02 (major)**: o carry tem UMA cópia por arquivo — começar a tocar a mesma mídia (voltar ao slide 1, "Jogar de novo") para a que seguia no carry; levar outra com a mesma chave troca a antiga. Só a mídia do slide de baixo para o carry (a da pausa sobreposta não cala a música) | cada volta ao slide que inicia a música somava mais uma cópia (1 → 2 → 3 no Edge). Depois: 1 cópia tocando em todas as 7 paradas do roteiro | sim — sem chave, o carry é o de antes |
| 2026-10-24 | player (W19) | `render/src/node.ts` (`buildMedia`, `rebuildPaint`), NOVO `render/test/render-w19.test.ts`, `render/test/render.test.ts` | **PPTX-11 (minor)**: no jogo, o ÁUDIO com `hideWhenStopped` ("Ocultar durante a apresentação") fica escondido e fora do toque o tempo todo; o vídeo continua sumindo só parado | o ícone aparecia com a música tocando e um toque nele a pausava (Edge: antes visível 21×21 e o toque pausou; depois `hidden` e a música segue) | sim — os 7 ícones assim nos 3 jogos ficam fora do palco |
| 2026-10-24 | player (W19) | `runtime/src/dom/game-runtime.ts` (`syncAdvanceSlots` + NOVO `advanceWhenHolds`), `player/src/app.ts` (NOVOS `pulseIfHeld`, `pulseTargets`, `HELD_TAP_WINDOW_MS`), NOVO `player/test/w19.test.ts` | **REG3-02 (minor)**: o ▶ da vaga `advance` some enquanto o "Só deixar avançar quando…" está falso e volta quando ele vale; o toque no palco que a condição segurou faz os botões `ui` do slide pulsarem | o ▶ prometia o toque e tocar nele ou no palco não fazia nada, sem explicação ("Teste dois" no Edge: antes visível em 664,312; depois `hidden`) | sim |
| 2026-10-24 | player (W19) | `runtime/src/dom/audio.ts` (cache com teto, `releaseSounds`, `soundCacheBytes`, `AudioEngineOptions.sfxCacheBytes` — aditivos), `runtime/src/core/config.ts` (NOVO `sfxCacheBytes` = 16 MiB), `runtime/src/dom/game-runtime.ts` (`halt`, fim no título, falha do `start`, `destroy`) | **SES-01 (major)**: o cache dos sons decodificados (`sfx()`: "Tocar som…", scripts, minigames) tem teto em bytes (saem os usados há mais tempo) e esvazia ao sair para o título | cada som diferente somava ~1,8 MB para sempre. Roteiro do achado (100 falas, som diferente de 10 s, Edge Android CPU 4×): renderizador 53 → 257 MB e 257 MB no título → **54 → 80 MB e 74 MB** no título (buffers vivos: 100/183 MB → 8/14,6 MB no jogo e 0 no título) | sim |
| 2026-10-24 | player (W19) | `runtime/CONTRACT.md`, `render/CONTRACT.md`, `player/CONTRACT.md` (seções W19), este arquivo | registro | — | — |

**Sem regressão:** portões `runtime` **OK** (runtime + runtime-e2e no Edge: 37 arquivos — 36 + 1 pulado —, 465 testes
— 460 + 5 pulados; 48 s), `render` **OK** (6 arquivos, 78 testes; 30 s) e `player` **OK** (player + player-e2e no Edge: 42
arquivos — 41 + 1 pulado —, 283 testes — 277 + 6 pulados; 470 s, e de novo no código FINAL — depois da guarda da pausa no PPTX-02 —, 476 s). A 1ª rodada do portão do player caiu em `e2e-vn` (9
testes com "Target page, context or browser has been closed") porque o Edge foi FECHADO POR FORA às 09h57 — a medida
de controle do SES-01 que rodava ao mesmo tempo morreu igual; a 2ª rodada, inteira, verde. Typecheck de `editor`,
`cli`, `modules`, `verify` e `render` ok. **A/B** (os consertos desligados por troca de trecho, restaurados no fim):
`runtime/test/core-w19` **5 de 5** vermelhos, `dom-w19` **10 de 15** (os 5 verdes são controles), `render/test/render-w19`
**2 de 5**, `player/test/w19` **1 de 2** (o verde é o controle). **No Edge** (build de PRODUÇÃO pelo `buildSite` sobre
CÓPIAS dos projetos sintéticos dos confirmadores, Android emulado 800×360 com toque; os sites de ANTES são os dos
confirmadores): os números estão na tabela e em `runtime/CONTRACT.md`, W19, "Medido". Privacidade: `tools/privacy`
`scan` em cada arquivo desta tarefa — classe A bloqueando **0** (as 11 classe B de `render/src/node.ts` e
`render/test/render.test.ts` são linhas antigas). Originais: 147 arquivos com sha256 + data + tamanho iguais antes
(09h40) e depois (10h18) — **0 diferente**; nenhum original aberto. Nenhuma publicação, rede ou token reais (sites em
127.0.0.1); nenhum commit/push/stash/checkout/reset/clean/restore.

### W19 — conserto do grupo pipeline (dono de format, importer, assets, cli, deploy, verify, geometry, fonts e tools nesta onda; 24/10/2026)

Os 9 bugs CONFIRMADOS do grupo pipeline na 3ª caça pelo uso real (`local/.cache/w19/CONFIRM.{pptx,autor}.json`): 8 da
lente PPTX (um `.pptm` SINTÉTICO do caçador — `local/.cache/w19/pptx/gen-rich.mjs`) e 1 da lente autor. Retomada: não
havia `FIX.pipeline.json` nem `local/.cache/w19/FIX/` (09h35). **Nenhum save, perfil gravado ou versão do formato mudou**
(`novelo/1`); dois campos OPCIONAIS no perfil de regras (`projects`). **Os 3 jogos importam IGUAIS** (sem gravar, perfil e
patches do catálogo: `project.json` e as 41 seções com o mesmo sha256 serializado, os mesmos avisos por código —
`local/.cache/w19/FIX/real/`). Detalhes: CONTRACTs de importer, format, cli, verify e assets, seções "W19 — conserto do
grupo pipeline". Evidência (privada): `local/.cache/w19/FIX/` (`progress.md`, `e2e/`, `real/`, `map/`, `ab/`, `logs/`).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-24 | pipeline (W19) | `importer/src/actions/hyperlink.ts` (`hyperlinkSound`), `importer/src/shapes/paint.ts` (`slideAssetOfRel`), NOVOS `importer/src/media/{playable,effect-sound}.ts`, `importer/src/timing/{timeline,timing,transition}.ts` (`TimingOptions.effectSound`), `importer/src/pipeline.ts` | **PPTX-04**: "Tocar som" do link → `{ do: 'sound' }` antes da ação (`endSnd` → `stopAll`); "Som" do efeito (`p:subTnLst/p:audio/p:sndTgt`) → objeto de ÁUDIO fora do palco ("Som da animação: …", `hit: 'none'`, `hideWhenStopped`) tocado pelo efeito (`cmd playFrom(0.0)`); som que o navegador não toca (link, efeito, transição) → sem som + `media.unsupportedFormat` | o som virava `unsupported` ("Disponível numa próxima versão" no jogo) e o relatório dizia "convertido"; o do efeito sumia sob "detalhe de tempo aproximado". Edge: o `clique.wav` toca nos dois botões e na entrada do slide. A/B **6 de 6** (com o PPTX-03) | sim — formato e runtime iguais (o runtime já toca `sound` e `cmd` em `media`) |
| 2026-10-24 | pipeline (W19) | `assets/src/sniff.ts`, `importer/src/shapes/shapes.ts` (`convertPic`, `image.vector`), `format/src/validate/{integrity,index}.ts` (NOVOS `isWebAsset`, `webFormatIssue`, `WEB_FORMAT_ISSUE_RE`), `importer/src/pipeline.ts` (`reportIntegrityWarnings` não repete), NOVO `cli/src/unpublishable.ts`, `cli/src/commands/build.ts`, `cli/src/server-preview.ts` | **PPTX-03/12**: o `sniff` reconhece ASF/AVI/MIDI/AIFF (`other`); WMV/MIDI num objeto → `media.unsupportedFormat`; a integridade AVISA objeto/ação com asset que o navegador não mostra/toca (o Verificar Jogo mostra em "Outros avisos do projeto"); a versão PUBLICADA (e a prévia) não cita o que não foi publicado: vídeo → a imagem parada, imagem → forma vazia, ações de som/troca de imagem → saem, + nota no build | o build deixava o arquivo de fora mas a referência ia para o site: 404, ícone de imagem quebrada, vídeo parado que nunca tocava; nenhum aviso na importação nem no Verificar. Edge: 0 resposta ≥ 400, 0 imagem quebrada. A/B: build **1 de 4**, prévia **1 de 5**, sniff **1 de 2** | sim — os 3 jogos não citam asset `other` (nada muda); o asset WMV reimportado vira `.asf` |
| 2026-10-24 | pipeline (W19) | NOVO `importer/src/actions/zoom.ts`, `importer/src/actions/hyperlink.ts`, `importer/src/pkg/package.ts` (`sections[].id`, `customShows`) | **PPTX-05**: Zoom de Seção/Slide com "Voltar ao Zoom" → `call` + `return` no fim da seção (pilha vazia = `next`); **PPTX-10**: apresentação personalizada → `call`/`goto` ao 1º slide (com volta quando os slides são uma sequência do arquivo; fora de sequência, `goto` + aviso específico) — não é mais "arquivo ou programa do computador" | no fim da seção o jogo seguia para a seguinte (o jogador caía num final); a galeria mostrava "Disponível numa próxima versão". Edge: Zoom → seção → 2º toque no fim → menu; galeria → slide 62. A/B **6 de 11** (com o PPTX-06) | sim — `call`/`return` são do formato desde a F2; os avisos que sobram usam `project.integrity` (contorno: pedido 2) |
| 2026-10-24 | pipeline (W19) | `importer/src/shapes/shapes.ts` (`placeholderLookLost`, `warnMasterShapes`), `format/src/types/import.ts` (descrição de `slide.placeholder`) | **PPTX-06**: espaço reservado importado certo não avisa; avisa só a APARÊNCIA herdada que ficou de fora e, em português simples com os nomes, as formas do Slide Mestre/layout ("Slide Mestre: 2 formas («Faixa do tema» e «Logo da ilha») não aparecem em nenhum slide…") | o grupo "ficou de fora" tinha 47 itens, 45 importados certo, e a perda real escondida com caminho de arquivo. 47 → 2 no arquivo do achado; 0 mudança nos 3 jogos | sim — só o relatório; a importação das formas do mestre é pedido (4) |
| 2026-10-24 | pipeline (W19) | `format/src/types/import.ts` + `format/src/validate/schemas.ts` (`MacroRule.projects`, `ShapeRule.projects`), `importer/src/profiles/generic.json`, `importer/src/actions/{macros,shape-rules,params}.ts` | **PPTX-09/13**: as regras do JANTAR no perfil `generic` (seta `Triângulo isósceles N` → tocar-em-qualquer-lugar, o `Label1` do save, `Slide215.*`, os `params.slides` 215/525) só valem no projeto `jantar` | num jogo novo, tocar na areia do quebra-cabeça = "desistir" e o rótulo ActiveX sumia (contado duas vezes no relatório). Edge: tocar na areia não faz nada; o `Label1` aparece. A/B **4 de 98** | sim — JANTAR igual (o projeto é `jantar`); campo opcional no perfil |
| 2026-10-24 | pipeline (W19) | `verify/src/map.ts` (`overlayReturnSides`), `verify/test/map-graph.test.ts` | **autor-03**: a volta (`return`) de uma região aberta SÓ pela pausa/HUD (a Mochila) vai para as laterais e, no desenho, para `dynamic` | o Mapa virava 1 bloco por slide com um "Voltar" para cada fala (17 blocos / 31 ligações → 5 / 5 no projeto do achado). Os 3 jogos: mapa igual, mesmo tempo. A/B **4 de 9** | sim — só o desenho do mapa; o fluxo (becos, alcançáveis) é o mesmo |
| 2026-10-24 | pipeline (W19) | os CONTRACTs de importer, format, cli, verify e assets (seções W19), este arquivo | registro | — | — |

**Portões dos pacotes tocados** (`npm run gate -- <pacote> --paths <caminhos desta tarefa>`, logs em
`local/.cache/w19/FIX/logs/`): `format` OK (22 arquivos / 502 testes), `importer` OK (30 + 1 pulado / 490 + 8 pulados,
com o `integration-real` dos 3 jogos), `assets` OK (12 / 89), `cli` OK (21 / 223), `verify` OK (19 / 266 + 2 pulados). Typecheck de
editor, runtime, player, render, deploy e modules OK; testes do editor que usam o importador, o Mapa e o Verificar (13
arquivos / 108) e os de `tools` (12 / 189) verdes. **No Edge** (player de PRODUÇÃO, Android emulado 800×360 com toque,
site do arquivo do achado publicado pela CLI, 127.0.0.1): os 9 casos conferidos, 0 erro de página, 0 resposta ≥ 400
(`local/.cache/w19/FIX/e2e/edge-result.json` + `shots/`). **Privacidade:** `tools/privacy` `scan` em cada arquivo desta
tarefa — classe A bloqueando **0**. **Originais:** sha256 + data + tamanho dos 147 arquivos iguais antes e depois.
Nenhuma publicação de verdade, rede ou token reais; nenhum commit/push/stash/checkout/reset/clean/restore.

### W19 — correção final do grupo pipeline (achados da verificação independente; 24/10/2026)

A verificação do conserto (`local/.cache/w19/FIX.pipeline-verify.json`, `needs_fixes`) confirmou os 9 bugs consertados
e achou **uma regressão criada pelo conserto** (major) e duas pendências (minor). **Nenhum save, perfil gravado,
validador ou versão do formato mudou**; o perfil embutido `generic` ganha `params.projectMarks` (JSON livre para o
formato). **Os 3 jogos importam IGUAIS ao estado do 1º conserto** (41 seções, `project.json` e avisos por código —
`local/.cache/w19/FIX/finalfix/real/after.json`). Evidência (privada): `local/.cache/w19/FIX/finalfix/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-24 | pipeline (W19, correção final) | NOVO `importer/src/actions/project-marks.ts` (`fileIsProject`, `appliesToFile`), `importer/src/actions/params.ts` (`ProfileParams.projectMarks`, `slideParam(…, inProject?)`), `importer/src/actions/macros.ts` (`findMacroRule(…, inProject?)`), `importer/src/actions/shape-rules.ts`, `importer/src/profiles/generic.json` (`params.projectMarks.jantar.vba` = `Slide215.Save`/`Continuar`/`NovoJogo`), `format/src/types/import.ts` (doc de `projects`) | **PPTX-09/13, regressão do 1º conserto (major)**: as regras de UM jogo (`projects`) valem pela MARCA do arquivo — os procedimentos do VBA que só ele tem — quando o perfil declara uma; o ID da importação só conta sem marca | o 1º conserto filtrava por `projectId === 'jantar'`; pelo editor o ID sai do nome do arquivo e o JANTAR perdia a seta de toque (quiosque: só o triângulo avançava), o Salvar/Continuar/Novo jogo ("próxima versão") e a remoção do `Label1`. JANTAR real com o ID do editor: 0 / 0 / 0 / 8 unsupported → **773 slides de toque / 6 save / 1 load / 0**, igual ao ID `jantar`; um jogo SEM a marca não ganha as regras nem com o ID `jantar` | sim — a CLI (`jantar` + a marca) dá o mesmo; papéis de fala continuam pelo ID (pedido 9) |
| 2026-10-24 | pipeline (W19, correção final) | NOVO `importer/src/shapes/activex.ts` (`readLabelCaption`, `labelControlCaption`, `formsControlStream`, `guidBytes`, `literalTemplate`), `importer/src/shapes/shapes.ts` (`convertControls`) | **PPTX-13 (minor)**: a legenda do rótulo ActiveX é lida da persistência do controle ([MS-OFORMS] §2.2.4 LabelControl — CFB `contents`, stream com o CLSID, ou `ax:ocxPr`); ilegível → rótulo vazio + `control.unsupported` (AVISO: "o texto dele não foi importado… escreva o texto no editor") em vez do "convertido" | o rótulo entrava sempre vazio e o relatório só dizia "convertido". Edge: o rótulo de um `.pptm` gerado mostra o texto; o do arquivo do caçador (binário sem legenda) fica vazio COM o aviso | sim — o `Label1` do JANTAR (lido) continua removido pela regra |
| 2026-10-24 | pipeline (W19, correção final) | testes: NOVOS `importer/test/w19-finalfix.test.ts`, `importer/test/gen/{vba,jantar}.ts`; `importer/test/logic-rules.test.ts` (bloco W19 refeito), `logic-actions.test.ts`, `logic-vba.test.ts` (usa o `gen/vba.ts`) | — | A/B com as 5 fontes do 1º conserto: **17 vermelhos** | — |
| 2026-10-24 | pipeline (W19, correção final) | CONTRACTs de importer e format (seção W19), este arquivo (pedidos 7–10) | registro | — | — |

**Não feito aqui (dono: grupo editor + arquiteto) — achado 3 (minor), "Jogar no Celular"**: conferido pela leitura de
`editor/dev/preview-route.ts` (697–708: o `media` só com áudio/vídeo; 760 e 852: o projeto e os pedaços saem pelo
`phoneJsonReplacer` sem `withoutUnpublishedAssets`) — o WMV/EMF continuam citados lá. O arquivo é do grupo editor e a
função pura está em `cli/src/unpublishable.ts`, que a entrada `@vnbobo/cli/site` (do arquiteto) não exporta: pedido 8
reescrito com os dois passos.

**Portões** (`npm run gate -- <pacote> --paths <caminhos desta correção>`, logs em
`local/.cache/w19/FIX/finalfix/logs/`): `importer` OK (31 + 1 pulado / 498 + 8 pulados, com o `integration-real` e o
`logic-real`), `format` OK (22 / 502), `cli` OK (21 / 223), `verify` OK (19 / 266 + 2 pulados), `assets` OK (12 / 89);
typecheck de editor, runtime e player OK; testes do editor que importam (`import-app`, `io-reimport`,
`import-worker-bundle`) verdes. **No Edge** (player de PRODUÇÃO, Android emulado 800×360 com toque, sites publicados
pelo `buildSite` com `danglingRefs: 'warning'`, 127.0.0.1): o `.pptm` gerado no estilo do JANTAR, importado com o ID que
o editor daria — tocar longe do triângulo avança, Lixeira abre os espaços e grava, Novo jogo vai ao slide 3, Continuar
carrega; o mesmo sem o VBA — o rótulo mostra o texto e tocar longe não avança; 0 erro, 0 resposta ≥ 400
(`e2e/edge-result.json` + `shots/`). **Privacidade:** `tools/privacy scan` em cada arquivo desta correção — classe A
**0** (o nome real do arquivo do JANTAR, que o 1º rascunho dos testes citava, foi trocado por um exemplo inventado).
**Originais:** os 147 com sha256 + data + tamanho iguais no começo e no fim. Nenhuma publicação, rede ou token reais;
nenhum commit/push/stash/checkout/reset/clean/restore.

### W19 — correção final do grupo editor (achados da verificação independente; 24/10/2026)

A verificação do conserto (`local/.cache/w19/FIX.editor-verify.json`, `needs_fixes`) confirmou os 14 bugs consertados e
achou **1 major e 3 minor no próprio conserto** (autor-02 e autor-08). Os 4 foram refeitos e consertados na raiz. A
regressão achou mais um caso do major (o passo de movimento no fim), também consertado. **Nenhum campo do formato, save
ou perfil mudou.** Detalhes: `packages/editor/CONTRACT.md`, "W19 — correção final do grupo editor". Evidência
(privada): `local/.cache/w19/FIX/editor-finalfix/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-24 | editor (W19, correção final) | NOVO `editor/src/doc/chapter-ends.ts` (`followChapterEnds`, `isEndLink`, `isPlainTap`, `isPassThrough`, `chapterEndSlide`), `editor/src/doc/command.ts` (`runCommand`), `editor/src/doc/commands/chapter-flow.ts` | **autor-02 (major)**: a ligação do fim do capítulo (`[completeChapter, goto/next/endShow]`) ACOMPANHA o último slide visível depois de qualquer comando (Novo Slide, Nova Fala, Novo passo, Modo Roteiro, Duplicar, colar, mover, ocultar, excluir), na mesma entrada de desfazer. O passo de movimento no fim GUARDA a ligação (inerte) até a fala seguinte. O fim antigo e as cópias novas voltam a `[next]`. O fim novo de menu recebe o aviso | no fluxo do achado (2 Novo Capítulo e só depois as falas), a ligação ficava no slide em branco, as falas copiavam o avanço dele e o 1º toque pulava o capítulo inteiro. Na regressão (V08-salve: falas, passo, falas), a ligação se perdia no passo. Edge: os 9 de A Travessia antes de O Retorno; A/B **9 de 9** vermelhos | sim: só se move a ligação com a forma da do editor ("Marcar concluído" + 1 navegação, sem condição); ações do autor ficam. O fim de um jogo importado com essa forma também acompanha (o Salve: `flow.unreachable` 23 → 1 no V08-salve) |
| 2026-10-24 | editor (W19, correção final) | `editor/src/doc/commands/chapter-flow.ts` (`chapterExitOf`, `chapterExitLabel` — via `endShowDestination` do runtime), `editor/src/thumbnails/dialogs.overlay.tsx` | **autor-02**: "Voltar à tela de título" só no capítulo do começo do jogo. Nos outros: "Voltar ao começo do jogo (slide 1 de "Capítulo 1")" (ou "Recomeçar este capítulo" com `onEnd: 'loop'`). Com um passo no fim, a janela diz que a ligação fica guardada nele | a janela prometia a tela de título, e o fim de O Retorno ia ao slide 1 do Capítulo 1 | sim |
| 2026-10-24 | editor (W19, correção final) | `editor/src/preview/session.ts` (`previewChapterRows`), `editor/src/preview/ui.ts` | **autor-02 (trava)**: a tela Capítulos da PRÉVIA avalia `unlockWhen` no perfil da prévia, como o player. O travado fica "(bloqueado)" desligado, com "Abrir mesmo assim (prévia)" | a prévia mostrava o capítulo travado como botão ativo, e o autor que testa por ela não via a trava | sim |
| 2026-10-24 | editor (W19, correção final) | `editor/src/components/inventory/model.ts` (`NAME_H` 28 → 50, `itemNameFits`, avisos) | **autor-08**: o nome do item com 2 linhas reservadas (e o espaço entre as fileiras acompanhando). A barra avisa o nome que não cabe e a grade que passa da altura | "Chave dourada" (118 pt em 19 pt na casa de 96) quebrava, e a 2ª linha cobria as casas de baixo. Edge: os 4 nomes dentro da etiqueta | sim: só posições do componente; o estilo ajustado fica |
| 2026-10-24 | editor (W19, correção final) | NOVOS `editor/test/w19-editor-final.test.ts`, `editor/e2e/W19-editor-final.ts`; `editor/e2e/V08-salve.ts` (critério F: as seções de antes iguais A MENOS do fim do capítulo, que passa para a seção nova, e `flow.unreachable` não sobe); `editor/CONTRACT.md`, este arquivo | testes e registro | — | — |

**Portão** (`npm run gate -- editor --paths <os 10 caminhos desta correção>`): **verde** (typecheck ok; 238 arquivos e 2.676 testes; prettier ok). **No Edge** (BUILD DE
PRODUÇÃO, "Novela visual" sintético, 1366×768): `e2e/W19-editor-final.ts` **12/12**. **Regressão** (depois da última mudança de código): AC1 `--only erick,friend,i2,e14,v08,l11` com as 13 partes verdes (erick 3×27/27, friend 30/30, i2 18/18, V08-salve 18/18…), `W17-editor` 8/8, `W18-editor` 18/18, `W19-editor` 20/20.
**Privacidade:** classe A = 0 nos 10 caminhos desta correção, no `packages/editor/CONTRACT.md` e no `docs/CONTRATO_MUDANCAS.md`. **Originais:** os 147 com sha256, data e tamanho iguais no começo e no fim. Nenhuma
publicação, rede ou token reais. Nenhum commit, push, stash, checkout, reset, clean ou restore.

### W19 — conserto do grupo editor (dono de `packages/editor/**` nesta onda; 24/10/2026)

Os 14 bugs CONFIRMADOS do grupo editor na 3ª caça (`local/.cache/w19/CONFIRM.{regressao,pptx,autor}.json`). Retomada:
não havia `FIX.editor.json` nem trabalho parcial. **Nenhum campo do formato, save ou perfil mudou**: tudo pelo que o
formato já tinha (`goto`, `completeChapter`, `unlockWhen`/`completed()`, `advance.onClick`, `itemTable`). Detalhes:
`packages/editor/CONTRACT.md`, "W19 — conserto do grupo editor". Evidência (privada): `local/.cache/w19/FIX/editor/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-24 | editor (W19) | `logic/ConditionField.tsx`, `actions/fields.tsx` (`SlidesField`), `doc/commands/visited-refs.ts` | **REG3-01**: "Já visitou os slides…" escolhido fica (com "Adicionar slide…"); **REG3-04**: excluir um slide citado tira o repetido da cadeia `visited(…) and …` | o modo voltava sozinho para "o slide…" (sem como montar o hub sem código); "Escolha e Escolha" depois de excluir | sim |
| 2026-10-24 | editor (W19) | `doc/slide-view.ts` (`lineSlotRole`), `text/format.ts`, `text/paragraph.ribbon.tsx` | **REG3-03**: na vaga de fala/nome do layout, o grupo Parágrafo desliga com o motivo; atalho/menu avisam | o marcador aparecia na edição e sumia ao sair, sem aviso (`DialogueLine` não tem parágrafo) | sim |
| 2026-10-24 | editor (W19) | `panes/actions/ActionsPane.tsx` (`replaceWithOption`), `doc/commands/transition.ts` (`setAdvance.onClick`), `transitions/transition.ribbon.tsx`, `ribbon/{tabs,controls}.ts` | **PPTX-07**: o rádio substitui a lista com a macro "Ignorada pelo jogo" (a barra diz o que saiu); **PPTX-08**: Transições › "Ao clicar com o mouse" (`advance.onClick`, fora do quiosque) e a caixa na aba Slide | o clique no rádio não fazia nada; o avanço por clique do PowerPoint era invisível e não saía | sim |
| 2026-10-24 | editor (W19) | NOVO `doc/commands/chapter-flow.ts`, `doc/commands/sections.ts` (`chapter.set` `atEnd`/`locked`, `chapter.add` `linkPrevious`/`lockUntilPrevious`), `thumbnails/dialogs.overlay.tsx` | **autor-02**: "Ao terminar este capítulo" (título ou próximo capítulo — `[completeChapter, goto <início>]`) e "liberar só depois de terminar o anterior" (`unlockWhen = completed(…)`) | o fim do capítulo 1 voltava ao título (laço do Continuar) e nada ligava/travava os capítulos | sim — só dados que o formato já tinha |
| 2026-10-24 | editor (W19) | `doc/commands/hud.ts` (`StateExtras.listTable`), `components/inventory/{model,component}.tsx` (`NAME_PT`), `characters/ProjectImagePicker.tsx` (`importable`) | **autor-01**: a lista criada antes ganha a tabela do Inventário; **autor-05**: "Do computador…" na imagem do item; **autor-08**: nome do item em 19 pt | "Dar item" sem os itens e a Mochila com a imagem errada; OK desabilitado num projeto novo; "Texto pequeno no celular" em toda Mochila nova | sim |
| 2026-10-24 | editor (W19) | `speech/LinePane.tsx`, `link/reach.ts`, `thumbnails/{text-index.ts,FindPane.tsx}`, `components/form/{kit.ts,fields.tsx}`, `actions/default-variable.ts`, NOVO `speech/palette.ts`, `script/plan.ts` | **autor-04** (foco na fala, também depois do modo compacto), **autor-06** (sem "também vinculados" no Substituir Tudo; capítulos separados nos números), **autor-07** (Ctrl+L pelo título), **autor-09** (variável que vale no capítulo), **autor-10** (cores sem repetir) | os achados da lente autor | sim |
| 2026-10-24 | editor (W19) | `panes/format/FormatPane.tsx`, `import/report.ts` | pedidos 4 do grupo player e 3 do grupo pipeline (textos) | ver os pedidos deles | sim |

**Portão** `npm run gate -- editor --paths <caminhos desta tarefa>`: typecheck ok, **237 arquivos / 2.667 testes** verdes,
prettier dos caminhos ok. **A/B** (os testes novos num worktree de `479044e`, removido): 24 de 26 vermelhos (os 2 verdes
são controles). **No Edge** (BUILD DE PRODUÇÃO, "Novela visual" sintético, 1366×768): `packages/editor/e2e/W19-editor.ts`
**20/20**, 0 erro de console/página/HTTP. **Medido** (Substituir Tudo em 1.060 falas sintéticas, mesmo roteiro antes e
depois): a frase do alcance 74–100 ms → 1–3 ms. **Privacidade:** `tools/privacy scan` do `src`/`test`/`e2e` do editor —
classe A **0**. Nenhum original lido; nenhuma publicação, rede ou token reais; nenhum commit/push/stash/checkout/reset/
clean/restore.

### W19 — fechamento (arquiteto de plantão; 24–25/10/2026)

A **W19 está FEITA**: o rename (decisão #23, seções acima) e a **3ª rodada da caça a bugs pelo uso real**. Quatro
lentes (autor — um jogo grande feito do zero no editor —, PowerPoint novo, regressão da W18, sessão longa) relataram
**29 achados — 28 reproduzidos** pelo confirmador (1 bloqueador, 12 sérios, 15 menores; por lente: PowerPoint 13,
autor 10, regressão 4, sessão 1 de 2 — o SES-02 era do instrumento). Os 3 grupos (editor 14, pipeline 9, player 5)
consertaram com teste que falha sem o conserto; verificadores: player `pass`, pipeline e editor `needs_fixes` → correção
final (cada um com uma regressão séria criada pelo próprio conserto: as regras do JANTAR presas ao ID do projeto; a
ligação do fim do capítulo presa ao slide que era o último no momento). Este plantão aplicou os pedidos ENTRE os grupos
(abaixo), decidiu os outros ("Pedidos da W19 — fechamento"), montou o pacote portátil e rodou o portão GLOBAL.
Retomada: a 1ª sessão (25/10, 00h35–00h55) fez os pedidos, o Edge e o pacote (`local/.cache/w19/CLOSE/progress.md`); a
2ª (09h40) conferiu o trabalho parcial, rodou o portão e escreveu os registros. **Nenhum save, perfil ou versão do
formato mudou** (`novelo/1`, `SAVE_FORMAT_VERSION` 1): em `packages/format/src` mudaram só o catálogo (`WARNING_CODES`
ganha `action.approx`), a função pura `webActionIssue` (nova) e comentários. Evidência (privada): `local/.cache/w19/CLOSE/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-25 | arquiteto (pedido 8 do pipeline, os 2 passos — achado 3 da verificação do pipeline) | `cli/src/site.ts` (exporta `withoutUnpublishedAssets`, `unpublishedAssetIds`, `describeUnpublished`, `UnpublishedRef` de `unpublishable.ts`), `cli/test/site-entry.test.ts` (o grafo da entrada continua puro), `editor/dev/preview-route.ts` (`unpublishFor`: com asset `kind: 'other'` no projeto, o `project.json` e CADA pedaço passam por `withoutUnpublishedAssets` antes do `phoneJsonReplacer`; sem nenhum, a entrada da CLI nem é carregada), `editor/test/preview-route.test.ts` (+1) | o "Jogar no Celular" tira o que o build não publica (EMF, WMV, MIDI…), como a versão publicada e a prévia da CLI: vídeo → a imagem parada, imagem → forma vazia, ações de som/troca de imagem saem | o aparelho do autor pedia o arquivo (vídeo que nunca tocava, ícone de imagem quebrada — o sintoma do PPTX-03/12). A/B **1 de 1** | sim — só o que o celular recebe |
| 2026-10-25 | arquiteto (pedido 1 do pipeline, com o editor) | `format/src/validate/integrity.ts` (NOVA `webActionIssue`; a integridade NÃO avisa mais o formato que o navegador não mostra — `WEB_FORMAT_ISSUE_RE` fica exportada), `format/src/validate/index.ts`, `verify/src/{types,config,assets}.ts` (código NOVO **`asset.unsupportedFormat`**, aviso, no objeto e na ação, no slide cru e no layout), `importer/src/pipeline.ts` (o filtro do contorno sai), `editor/src/verify/findings.ts` (grupo "Imagens, sons ou vídeos que o navegador não mostra" + ajuda; a frase sem o tipo técnico), NOVOS `verify/test/w19-close.test.ts` (4) e `editor/test/w19-close-verify.test.ts` (2), `verify/test/verify.test.ts` (cada código), `format/test/w19.test.ts` (ajustado) | o aviso do arquivo que o navegador não mostra/toca sai da integridade ("Outros avisos do projeto") para o verificador, com grupo, título e ajuda no painel | o contorno do 1º conserto escondia o aviso num grupo genérico. Os 3 jogos: 0 asset `other` → **0 achado novo**. A/B (`CLOSE/ab/ab2.json`): emissão desligada → **4 de 14** vermelhos (o "cada código", 2 de 4 do `w19-close`, 1 de 2 do painel) | sim — código novo; o painel conhece |
| 2026-10-25 | arquiteto (pedido 2 do pipeline, com o editor) | `format/src/types/import.ts` (`WARNING_CODES` ganha **`action.approx`**, aviso), `importer/src/actions/zoom.ts` (3 lugares), `importer/test/w19-pipeline.test.ts`, `editor/src/import/report.ts` (título "Link do PowerPoint convertido em parte: confira o caminho no jogo.") | o Zoom com "Voltar ao Zoom" cujo último slide avança sozinho/sem avanço genérico e a apresentação personalizada fora de sequência saem com o código próprio | antes o contorno `project.integrity` ("Referência a algo que ficou de fora…") — título errado no relatório | sim — código novo no catálogo |
| 2026-10-25 | arquiteto (pedido 10 do pipeline) | `editor/src/import/report.ts` | título de `control.unsupported` → "Controle do PowerPoint (ou o texto dele) que ficou de fora." | cobre o rótulo ActiveX que entra SEM o texto (correção final do pipeline). A/B: o título antigo → **1 de 2** | sim |
| 2026-10-25 | arquiteto (pedido 3 do conserto do editor ao runtime — o laço do "Continuar") | `runtime/src/dom/game-runtime.ts` (o plano `title` leva `finished`; NOVO `forgetFinishedAutosave`), NOVO `runtime/test/dom-w19-close.test.ts` (4), `player/test/e2e-fixture.test.ts` (player-e2e, Edge: prendia o comportamento ANTIGO — o "Continuar" na tela de título depois do fim do fixture `minimal`; o portão global da 2ª sessão pegou; agora espera 0, o `auto:demo` apagado do IndexedDB real e o "Novo jogo") | quando o `endShow` do FIM de um capítulo volta à TELA DE TÍTULO, o autosave daquele capítulo (`auto:<cap>`, pendente ou gravado — o slide do fim) é apagado ANTES de a tela de título ler os saves: o "Continuar" vai ao save mais recente que sobrar, ou some. Saves manuais, `quick` e automáticos de outros capítulos ficam; sair ao título pela pausa não apaga nada | Continuar → fim → título → Continuar… (laço). Edge (produção, Android 800×360 com toque, `CLOSE/edge/fim.mjs`): ANTES a tela de título depois do fim tinha "Continuar" → `cap1.s5` (Fim) → toque → título; DEPOIS sem "Continuar", "Novo jogo" → `cap1.s1`; 0 erro. A/B **3 de 4** (1 controle) | sim — o formato do save não muda (FORMATO §5.2, §10.2) |
| 2026-10-25 | arquiteto (docs; pedidos 1–3 e 5 do player, 7 do pipeline, 1–2 do editor) | `format/src/types/{slide,objects}.ts` e `format/src/resolve.ts` (comentários de `Advance.onClick`/`when`, `tapAdvances`, `MediaSpec.hideWhenStopped`/`playAcrossSlides`); `docs/FORMATO.md` §5.1 (o clique fora do quiosque; a pergunta do teclado), §5.2 (o `endShow` → título apaga o `auto:<cap>`; a pergunta do último capítulo), §5.9.3 (o ▶ some), §6 (uma cópia por arquivo no carry; `hideWhenStopped` no áudio; o "Som" das Opções de Efeito), §10.2, §11.1 (`projects` + `projectMarks`), §11.3 (`action.approx`, `asset.unsupportedFormat`); `docs/VERIFICACAO.md` §4; `docs/COMO_USAR.md` §2.5, 2.7, 2.9, 2.10, 2.12, 2.15, **NOVA 2.16 Capítulos**, 7.1 (Mochila), 7.3; `docs/EDITOR.md` §10 e o bloco W19 do §13 | as regras novas da W19 escritas no formato e nos guias | os textos pedidos pelos grupos | — |
| 2026-10-25 | arquiteto | `local/dist/vnbobo-editor/VNbobo-portatil.zip` (`npm run portatil`, 29,8 s) | o pacote portátil novo, com o código do fechamento: **56,3 MB, 606 arquivos** (339 de fonte); conferido (`CLOSE/portatil/check.mjs`, **10/10**): uma pasta `VNbobo/`; `VNbobo.cmd`, `LEIA-ME.txt`, `COMO_USAR.txt` e nenhum arquivo "novelo"; o guia com a 2.16; o editor do pacote com os consertos da W19 e o servidor com `withoutUnpublishedAssets`; abre pelo `node.exe` do pacote (sem Node no PATH) em 1,4 s, a janela preta e o título dizem VNbobo, cria e grava "Jogo Novo" (`novelo/1`), 0 erro de página | a entrega da W19 | — |
| 2026-10-25 | arquiteto | os `CONTRACT.md` de format, importer, verify, editor, cli e runtime (seções "W19 — fechamento"), este arquivo (a seção e "Pedidos da W19 — fechamento"), `CHANGELOG.md`, `docs/ROADMAP.md`; `local/RELATORIO_W19.md` (privado) | registro | — | — |

**Portão GLOBAL do fechamento:** **VERDE, 0 vermelho** na 2ª rodada (25/10, 10h01–10h16; logs em `local/.cache/w19/CLOSE/logs/r2/`): `npm run typecheck` **27 configurações ok** (13 s); `npm test` (798 s): **501 arquivos — 498 verdes + 3 pulados** (os opt-in), **6.525 testes — 6.502 verdes, 21 pulados, 2 `todo`, 0 vermelho** (+16 arquivos e +143 testes desde o fechamento da W18: o rename, os 3 grupos e este plantão), inclusive os grupos do Edge (player-e2e, runtime-e2e, fidelity-e2e, os do editor e da CLI); `npm run lint` **ok** (42 s). A 1ª rodada (09h44–10h00, `logs/r1/`) teve 2 arquivos vermelhos: `cli/test/build-scripts-play-edge.test.ts` (5 de 6, "Target crashed" — o Edge caiu sob carga; verde sozinho 6/6 às 09h45 e na 2ª rodada) e `player/test/e2e-fixture.test.ts` (1 de 3 — um teste que PRENDIA o laço do "Continuar" consertado neste plantão; atualizado, verde sozinho 3/3 e na 2ª rodada). Depois do portão só mudaram `.md`.

**Os 3 jogos importados** (verificador da CLI, só leitura — `CLOSE/games/real-games.ts`): SUB 721 = 721, Salve 606 = 606, JANTAR 175 = 175 achados, por código iguais aos de antes do fechamento (e aos da W18) — **0 achado novo**; 0 asset `kind: 'other'` nos 3 (o aviso novo não tem onde aparecer).

**Privacidade:** `tools/privacy` `scan` em cada arquivo deste plantão (25 de código e teste + 13 documentos): classe A bloqueando **0** (o `docs/FORMATO.md` §11.1 tinha 1 — um ID de projeto derivado do nome real de um arquivo de jogo, escrito na 1ª sessão — e virou um exemplo inventado); `tree` (10h16): **1.797 arquivos**, classe A bloqueando **0** (classe B 1.142, só relatada). Nenhum token real, nenhuma publicação de verdade (só `127.0.0.1`), nada de `local/` no repositório; HEAD `479044e`, 0 stash, `git worktree list` só com o principal; nenhum commit/push/stash/checkout/reset/clean/restore.

**Originais:** 147 arquivos com sha256 + data de modificação + tamanho iguais no começo (25/10, 00h35) e no fim (10h16) deste plantão — **0 diferente** (`local/.cache/w19/CLOSE/originals-{inicio,fim}.json`).

### F8 — plano da fase (arquiteto da F8; 25/10/2026)

**A F8 está ABERTA** (decisão #24: o jogo grande de teste e vitrine, que mora FORA do repositório). Esta entrada é só
de PLANO: nenhum código, teste, config ou campo do formato mudou (`novelo/1`, `SAVE_FORMAT_VERSION` 1,
`PROFILE_FORMAT_VERSION` igual). Entradas lidas (só leitura, fora do repositório): o rascunho da F8 feito na análise do
jogo e o diário de necessidades (170 entradas, 18 de reforço), mais `docs/ROADMAP.md`, `FORMATO.md`, `ARQUITETURA.md`,
`EDITOR.md`, `local/RELATORIO_W17/W18/W19.md` e os "Pedidos da W19 — fechamento". A triagem do diário (67 temas
genéricos: 53 entram na F8 — 13 com um pedaço na F9 —, 10 vão para a F9, 4 não valem) está no `docs/PLANO_F8.md`,
Anexo A. Tarefas NOVAS em relação ao rascunho: **F8.03d** (encenação de vitrine no roteiro), **F8.13a/b** (prova sem
jogar: snapshot, folha de revisão, caminhos e cobertura), **F8.14** (estado de passagem), **F8.15** (conteúdo sensível
e avisos de conteúdo), **F8.16** (avisos novos do Verificar); a F8.02 entra já na onda 2 (o gerador faz uma seção por
cena). As decisões menores da W19 viraram tarefa: o fim do último capítulo (`lastChapterEnd`, S0 + F8.04) e o teclado
espaço/→/PageDown (F8.07); a meta de ≤ 3 MB vale para as tarefas que mexem no editor.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-25 | arquiteto da F8 | `docs/PLANO_F8.md` (NOVO) | o plano: estado de partida (medido em 24/10 com projeto sintético e conferido no código em 25/10), regras (nada do jogo no repositório; os agentes não escrevem na pasta do jogo), ondas (1; 2-pipeline; 2a; 2b; 3), arquivos que mudam de dono entre ondas (§2.1), matriz de propriedade sem dois donos ao mesmo tempo (§3), as 23 tarefas (com S0, S1 e a AC) com critérios medidos, o projeto SINTÉTICO de aceitação, riscos, decisões menores e perguntas com padrão (§5), backlog da F9 (§8), triagem (Anexo A) e a verificação de privacidade (Anexo B) | DECISOES #24 | — (só documento) |
| 2026-10-25 | arquiteto da F8 | `docs/F8_DESENHO.md` (NOVO) | o desenho normativo: os campos do formato da F8 (todos aditivos e opcionais, com o comportamento de um consumidor antigo), o estado de passagem, o gerador de roteiro (arquivos, ROTEIRO v0, semântica de palco, IDs, trava, escopo, "em migração", relatórios, regras como dados, encenação de vitrine), a prova sem jogar, as telas do player, o pacote Windows, `--dir` e as fontes privadas externas da varredura | as tarefas precisam do MESMO desenho antes de escrever código | — |
| 2026-10-25 | arquiteto da F8 | `docs/ROADMAP.md` | linha F8 na tabela das fases, parágrafo "F8 (25/10/2026) — EM ANDAMENTO: plano escrito" e a F8 na "Situação por fase" | registro | — |
| 2026-10-25 | arquiteto da F8 | este arquivo | esta seção e "Pedidos da F8 — abertura" | registro | — |

**Cessões previstas** (o S0 registra aqui quando as fizer, no marco 0): `cli/src/commands/roteiro.ts` → F8.03a;
`snapshot.ts` e `revisao.ts` → F8.13a; `caminhos.ts` → F8.13b (stubs do S0); `package-lock.json` → F8.11 só para a
instalação da Gelasio; os módulos extraídos pelo S1 → as tarefas da matriz; os arquivos que trocam de dono entre a 2a
e a 2b (`runtime/src/core/{reader,input,logic}.ts`) e entre as ondas (`cli/src/commands/export.ts`, `docs/ROTEIRO.md`)
— `docs/PLANO_F8.md` §2.1.

**Privacidade:** `node tools/privacy/src/cli.ts tree` (25/10, 13,5 s): **1.799 arquivos** (os 1.797 da W19 + os 2
documentos novos), classe A bloqueando **0** (classe B 1.142, igual à W19, só relatada). `scan` de cada documento
novo/mudado: `docs/PLANO_F8.md` 0, `docs/F8_DESENHO.md` 0, o trecho novo do `docs/ROADMAP.md` 0 (as 2 de classe B do
ROADMAP já estavam no `HEAD`). A 1ª varredura pegou um nome de exemplo inventado que existe num dos jogos importados
(classe A, `name`, 3 ocorrências nos dois documentos novos) — trocado por outro conferido contra os dois dicionários.
**Busca manual contra o jogo grande** (a varredura ainda não o conhece — F8.12): um script no diretório temporário da
sessão leu, só para comparar, os nomes e chaves do elenco, os IDs/famílias/nomes do catálogo (com as dimensões), os IDs
e títulos de unidades, extras, roteiro, escolhas e regras, os números medidos do checkpoint do jogo e os padrões de ID
de cena e de capítulo, e procurou nos 4 textos novos (alguns milhares de termos e algumas centenas de números): **0 nome de personagem ou lugar, 0
ID ou padrão de cena, 0 alias de imagem, 0 contagem ou dimensão do jogo, 0 caminho do PC**; as ocorrências que o
script listou são palavras comuns da língua e da engine ("Novo", "Depois", "fundo", "personagens", "extras",
"Galeria") e números da própria engine ("SHA-256", "800×360", "1280×720", medidas do projeto sintético) — conferidas uma
a uma no terminal; nenhum termo foi gravado em arquivo. Nenhum original lido; nenhum commit/push/stash/checkout/reset/
clean/restore. **Correção (mesmo dia, "F8 — correção do plano", abaixo):** o "0" acima valia para TERMOS; a revisão de
privacidade achou nos exemplos 3 MOTIVOS do jogo (uma mecânica com o número dela, um figurino de continuidade, um quadro
com o total e um evento de item) e uma coincidência de nome de lugar, que a busca por termos não pega. Foram trocados, e
a regra 2 do plano ganhou a "checagem de motivos".

### F8 — correção do plano (arquiteto da F8; 25/10/2026)

Duas revisões independentes do plano: **viabilidade** (12 achados: 4 major, 8 minor — conferidos no código de
`bd4012c` + a árvore atual) e **privacidade/genericidade** (7 achados: 3 major, 4 minor). Cada achado foi conferido
(no código ou, só para comparar, nos arquivos do jogo) e corrigido em `docs/PLANO_F8.md` e `docs/F8_DESENHO.md`; só
documentos mudaram (nenhum código, teste, config ou campo do formato). Nada gravado na pasta do jogo.

| Achado | Decisão | Onde |
|---|---|---|
| V1 (major) S0 m1 não fecha sem editar `core/actions.ts`, que é do S1; as funções do jogo moram em `actions.ts`, não em `logic.ts` | **adotado** (as duas saídas juntas): o formato anda com o S1, o marco 1 FECHA depois do portão do S1 com a "janela no runtime" feita pelo S0 como plantão (tipo de `startChapter.mode`, provedor `saves?`, stubs inertes); o S1 extrai `core/eval-functions.ts`; `passage.ts` → F8.14, `eval-functions.ts` → F8.04, `logic.ts` só `exprDeps` | DESENHO §1; PLANO §2, §2.1, §3, S0, S1 |
| V2 (major) F8.13b dependia só do S0 m1 e o "runtime em Node" não existia | **adotado**: fase 1 sem funções de passagem, fase 2 depois do portão da F8.14 (e AC 8); a reprodução é o runtime DE VERDADE (`createGame`) sob o happy-dom em Node e a transcrição é o registro do que ele apresentou; `@vnbobo/runtime` e `happy-dom` (a versão da raiz) na CLI pelo S0 m0; a meta de tempo passa a contar a reprodução
(≤ 60 s num capítulo sintético de 1.000 caixas, no lugar dos 10 s só da transcrição). Não escolhi o condutor sem DOM (reescreveria o `game-runtime.ts`, regra 8) nem o Edge (o Pular a 120 ms por caixa é lento demais para todos os caminhos) | DESENHO §4; PLANO F8.13b, S0, §5 (decisão 13), §6 |
| V3 (major) contrato 03a × 03d × 03b e faixas sobrepostas | **adotado**: contrato de extensão (registro de diretivas e de atributos das diretivas do núcleo e da linha de opção; contexto com `breakSlide`/`hideBoxFor`; `CompileResult.frames`) preso num teste do marco B; `@tremor` (palco e personagem) só da 03a; a vitrine escreve `docs/ROTEIRO_VITRINE.md` (o `ROTEIRO.md` fica com a 03a); a 03b começa no marco B e o critério de CLI espera o marco C | DESENHO §3.1, §3.4, §3.11, §3.12; PLANO §2, §2.1, §3, F8.03a/b/d |
| V4 (major) campos faltando para a F8.06 e a F8.15 | **adotado**: `BuildManifest.thumbs`, `PlayerPrefs.contentWarnings`, `PlayerProfile.warningsSeen`; a etapa da miniatura é da F8.06 (`assets/src/thumb.ts`, `build.ts` na 2a, `player/src/assets.ts`) e o Publicar do editor a ganha pelo mesmo `buildSite` | DESENHO §1, §5.3, §5.6; PLANO §2.1, §3, F8.06, F8.15 |
| V5 tempo da 03a | **adotado**: puro ≤ 5 s / um capítulo ≤ 1 s; comando com cache quente ≤ 15 s; validação e `verifyProject` à parte | PLANO F8.03a |
| V6 chaves de passos sem caixa e de opções, forma do `ids.json`, redirects, saída com escopo | **adotado** | DESENHO §3.5, §3.6 |
| V7 `join` | **adotado**: o S0 implementa e testa em `expr/eval.ts`; a 03d só emite | DESENHO §1; PLANO S0 |
| V8 matriz (5 lacunas) | **adotado** nas 5: "menos `io/open.ts`"; `server-preview.ts`/`config.ts` (resolução) na F8.01; `core/state.ts` no S1 → F8.14; `player/src/reading.ts` na F8.07; TODAS as opções declaradas no S0 m0 | PLANO §2.1, §3, S0, F8.01 |
| V9 critérios que dependiam de tarefas posteriores | **adotado**: F8.14 com `Capítulos › Começar` (o replay vai à F8.09/AC 3); "Sair" do pacote é da F8.10 (a F8.04 testa com hospedeiro falso); teclado em todas as telas → AC 10 | PLANO F8.14, F8.04, F8.07, AC |
| V10 o que é "último capítulo" | **adotado**: regra normativa (sem `returnTo`: `'title'` → título de qualquer capítulo; `'start'` = a função de hoje) e 16 casos de teste | DESENHO §1, §5.1; PLANO F8.04 |
| V11 `--vincular` e edição no lugar | **adotado**: a marca lista os vinculados com SHA-256; `checkLinkedAssets` (03a) chamado por `build`/`verify` — gancho do plantão no portão da onda 1 | DESENHO §3.1, §3.8; PLANO §2.1, §7, F8.03a |
| V12 interface do editor para os campos novos; linha de corte da 03d | **adotado**: item da F9 + pedido ao arquiteto do editor; diretivas obrigatórias × cortáveis | PLANO §8, §7, F8.03d; DESENHO §3.12 |
| P1 (major) medidor com o nome e o limite de um recurso do enredo | **adotado**: `@medidor bateria max=5` (0 ocorrência nos arquivos do jogo) | DESENHO §3.12 |
| P2 (major) "nunca `flipH`" como regra fixa da engine | **adotado**: espelhar é opção do roteiro (`@entra … espelhar`, por vaga), permitida por padrão; a proibição é dado (`sem_espelhar`), violação de erro na 03b; critérios novos na 03a, 03b e 03d; decisão menor 12 | DESENHO §3.2, §3.4, §3.11; PLANO F8.03a/b/d, §5, Anexo A |
| P3 (major) o gerador exigia um pipeline externo de catálogo e palco | **adotado**: `vnbobo roteiro --catalogar <pasta>` (alias, SHA-256, tamanho, alfa, caixa da arte útil pelo alfa; preserva o editado à mão) no marco C; padrões sem `roteiro.json`, elenco, palco e calibração; critério dos 10 PNGs + um `.vnr` com 0 edição | DESENHO §3.1, §3.4, §3.8; PLANO F8.03a |
| P4 figurino com troca de estado que repete um motivo | **adotado**: `cachecol` (`usando` → `guardado`) | DESENHO §3.1, §3.2, §3.11 |
| P5 quadro com o total, contador e item do enredo; AC com a forma de um capítulo | **adaptado**: `@quadro conchas "Conchas: {len(conchas)} de {total_conchas}"` (o total numa variável, sem número); NÃO usei dois dos substitutos sugeridos (a palavra do quadro e o contador), porque também aparecem nos arquivos do jogo — o `@alvo` diz "N de M"; item `mochila`; a AC virou "4 pontos clicáveis, um menu de ordem livre de 5 opções, uma contagem com template e uma variável de seção" | DESENHO §3.2, §3.12; PLANO F8.03d, AC, Anexo A |
| P6 processo (motivos) e o nome de lugar dos exemplos | **adotado**: "checagem de motivos" na regra 2, no Anexo B e no risco 8 (continua manual depois da F8.12); o lugar sintético dos exemplos virou `parque` | PLANO regra 2, §4, Anexo B; DESENHO cabeçalho |
| P7 partida da F8.02 de outro projeto | **adotado**: a F8.02 mede a partida no MESMO projeto sintético antes de mexer; meta absoluta ≤ 3,0 s | PLANO F8.02 |

**Checagem de motivos do próprio arquiteto** (além dos achados): mais dez pontos trocados por ecoarem uma entrada do
diário ou um nome dos arquivos do jogo — o exemplo de `@anima` (agora `catavento_01 rotacao=180`), a região do ponto
clicável (`chafariz`), o de `@troca` (`semaforo_01`), o de `@som` (`campainha`), a variável do exemplo de escolha
(`simpatia`), a decoração (`parque_outono`), os laços de ordem livre da F8.14 e da F8.13b (5 opções), os pontos
clicáveis da AC (4), o prefixo da marcação de vistos (`galeria.{alias}`) e o nome de uma pasta de marcadores privados
citada no §0. Cada substituto conferido com contagem 0 nos arquivos do jogo (script que só imprime contagens); os
nomes antigos não ficam em nenhum arquivo do repositório.

**Novas no plano:** decisões menores 12 (espelhar) e 13 (substrato do `caminhos`); riscos 8 (motivos) e 14
(genericidade); AC com 10 roteiros; F8.03a com esforço 6–9 rodadas. **Discordâncias:** nenhuma de mérito; as duas
adaptações (P5: os substitutos; V2: a escolha entre as duas saídas propostas) estão na tabela com o motivo.

**Privacidade (depois da correção):** `node tools/privacy/src/cli.ts tree` (25/10, 14,0 s): **1.799 arquivos**, classe A
bloqueando **0**, classe B **1.142** (igual à W19; uma versão intermediária desta correção subiu a 1.143 por um nome de
função de exemplo que coincide com um nome de macro de um jogo importado — trocado). `scan`: `docs/PLANO_F8.md` e
`docs/F8_DESENHO.md` classe A bloqueando 0 e classe B 0; nos trechos da F8 do `docs/ROADMAP.md` e deste arquivo, 0 (as
ocorrências de classe B desses dois arquivos são todas de antes, fora das seções da F8). **Busca manual** contra o jogo
grande (script no diretório temporário da sessão, que lê o jogo só para comparar e imprime só no terminal): toda a
pasta do jogo — os termos dos JSON (chaves e valores: elenco, catálogo, unidades, extras, escolhas, regras,
calibração), os nomes de arquivo e os nomes próprios da prosa narrativa (roteiros, documento de continuidade, fontes,
revisões): milhares de termos e de números e centenas de pares de dimensões — contra os 2 documentos e os trechos da
F8 do `ROADMAP` e deste arquivo, descontado o vocabulário que já existe no resto do repositório: **0 nome de
personagem ou lugar, 0 ID ou padrão de cena/capítulo/fase/imagem, 0 caminho do PC, 0 par de dimensões, 0 contagem do
jogo, 0 trecho de história**; os termos que sobram são palavras comuns e de VN ("elenco", "figurino", "lampejo",
"multidão"…) e chaves do formato de regras que espelham a FERRAMENTA do jogo (aceito: risco 13 do plano); os números
que coincidem são da engine e das medidas sintéticas; os 4-gramas em comum são vocabulário de VN, da engine e da
sintaxe do roteiro.
**Checagem de motivos:** as 170 entradas do diário relidas e cada exemplo dos 2 documentos conferido contra a entrada
que o motivou — 0 motivo restante depois das trocas. Nenhum termo do jogo gravado em arquivo; nada escrito na pasta do
jogo; nenhum commit/push/stash/checkout/reset/clean/restore.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-25 | arquiteto da F8 | `docs/PLANO_F8.md`, `docs/F8_DESENHO.md` | a correção acima (19 achados) | revisões de viabilidade e de privacidade | — (só documento) |
| 2026-10-25 | arquiteto da F8 | `docs/ROADMAP.md` | uma frase: plano revisto por duas revisões independentes | registro | — |
| 2026-10-25 | arquiteto da F8 | este arquivo | esta seção, a correção no parágrafo de privacidade de "F8 — plano da fase" e os pedidos novos/mudados em "Pedidos da F8 — abertura" | registro | — |

### F8 — S0 marco 0: esqueleto (arquiteto da F8; 25/10/2026)

O esqueleto que libera a onda 1 (`docs/PLANO_F8.md`, S0). **Nenhum campo do formato mudou** (o marco 1 é o próximo).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-25 | S0 | `packages/screenplay/**` (NOVO: `package.json`, `tsconfig.json` + `tsconfig.src.json` puro, `vitest.config.ts` — projeto `screenplay`, achado pelo `packages/*` da raiz, pelo `scripts/typecheck.ts` e pelo `scripts/gate.ts` sem editar nenhum dos três —, `README.md`, `CONTRACT.md` geral com os donos, barril `src/index.ts` com `export *`, stubs `NotImplementedError` em `src/{types,parse,compile,extension,ids,report}.ts` e `src/rules/index.ts`, `test/s0-package.test.ts`: pureza + determinismo + o contrato de extensão no barril) | o pacote `@vnbobo/screenplay` vazio | F8_DESENHO §3.1 | aditivo |
| 2026-10-25 | S0 | `node_modules/@vnbobo/screenplay` (junção do workspace, como o npm faz — nada baixado) | a junção | o pacote resolvido pelo nome | — |
| 2026-10-25 | S0 | `packages/cli/src/index.ts` | `F8_COMMANDS`: `roteiro`, `snapshot`, `revisao`, `caminhos` registrados com uso e TODAS as opções da F8_DESENHO §3.1/§4/§6/§7 (`--dir`/`--cache`/`--out` nos 6 comandos de antes — `build`, `verify`, `export`, `preview`, `report`, `fidelity`; `--windows` no `export`; as 11 do `roteiro`; `--slide`, `--slides`, `--t`, `--capitulo`, `--celular` no `snapshot`; `--capitulo` no `revisao`/`caminhos`); os comandos da F8 carregados SOB DEMANDA (`lazy`): o `caminhos` traz o runtime e o happy-dom, fora da partida da CLI e do grafo do `@vnbobo/cli/site` | `parseArgs` estrito: opção esquecida viraria pedido | aditivo (as opções de antes iguais; até a F8.01 ligar, `--dir` é aceito e ignorado) |
| 2026-10-25 | S0 | `packages/cli/src/commands/{roteiro,snapshot,revisao,caminhos}.ts` (NOVOS, stubs: "ainda não implementado", código 3) | os stubs nos arquivos das tarefas | PLANO_F8 §2.1 | — |
| 2026-10-25 | S0 | `packages/cli/package.json`, `package-lock.json`, `docs/DEPENDENCIAS.md` | CLI: `@vnbobo/runtime` e `@vnbobo/screenplay` (workspace) e `happy-dom` 21.0.1 (a MESMA da raiz). Lock recalculado com `npm install --package-lock-only --offline` numa cópia SÓ dos `package.json` (o `node_modules` do repositório intocado): 38 linhas de diferença — a entrada `packages/screenplay`, o link, as 3 dependências da CLI e a marca `dev` tirada do happy-dom e das dependências dele (agora de execução, pela CLI). `npm ls --workspaces` sem erro | F8_DESENHO §4, decisão menor 13 | sim (nada baixado; o `THIRD_PARTY.md` muda de categoria o happy-dom e as dependências dele quando for regerado — a F8.11 regera depois da Gelasio) |
| 2026-10-25 | S0 | `packages/cli/test/f8-s0-commands.test.ts` (NOVO) | cada opção da F8 aceita pelo comando dela e entregue ao `run`; tipos (booleana não come o argumento; texto exige valor); os 4 comandos na ajuda, com uso, respondendo "ainda não implementado" (≠ 0); as opções de antes iguais; o grafo do `@vnbobo/cli/site` sem os comandos da F8, o runtime, o screenplay e o happy-dom | critério (a) do S0 | — |

**Cessões feitas** (PLANO_F8 §2.1): `cli/src/commands/roteiro.ts` → **F8.03a**; `snapshot.ts` e `revisao.ts` →
**F8.13a**; `caminhos.ts` → **F8.13b**; `packages/screenplay/src/**` (menos o barril, `rules/**` e `directives/vitrine/**`)
e `test/**` (menos `rules-*`, `vitrine-*`, `fixtures/aceitacao/**` e `s0-package.test.ts`) → **F8.03a**;
`src/rules/**` → **F8.03b**; `src/directives/vitrine/**` → **F8.03d**; `package-lock.json` → **F8.11** só para a
instalação da Gelasio (devolve ao S0 depois). O barril do `screenplay` reexporta cada módulo por inteiro: a tarefa
dona acrescenta exportações sem pedido (`packages/screenplay/CONTRACT.md`).

### F8.S1 — extração mecânica do player e do runtime (registro do arquiteto de plantão; 26/10/2026)

O S1 FECHOU (26/10 08h20; ele não escreve aqui — pedido 2 dele): a extração sem mudar comportamento, os ganchos vazios
e os donos novos estão em `packages/player/CONTRACT.md` e `packages/runtime/CONTRACT.md`, "F8.S1" (mapa, ganchos,
decisões, medidas, testes, privacidade). Portões: `runtime` OK (40/486), `player` OK (43/289, com o player-e2e no Edge);
global de 26/10 07h43–08h18 verde em tudo o que é do S1 (2 vermelhos fora dele: `format/test/f6-close`, pela F8.03a, e
`editor/test/deploy-app` sob carga — sozinho, 9/9). Nenhuma linha do formato nem dos barris mudou.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-25 | S1 | `player/src/{title,saves,settings,chapters}/**`, `player/src/quickmenu.css` (NOVOS); `player/src/{app,screens,main}.ts`, `style.css` | o título, os menus, os saves, as Configurações (com `settings/audio.ts` à parte) e os capítulos em módulos com hospedeiro por interface; o CSS de cada módulo no seu arquivo; `PlayerDeps.host` | um dono por arquivo nas ondas 2a/2b | sim (A/B no Edge: 36 de 36 paradas com estilo e caixas iguais) |
| 2026-10-25 | S1 | `runtime/src/core/{eval-functions,expr-cache,menu,passage,chapter-start,end,effect-filter,sensitive}.ts`, `runtime/src/dom/{saves,revisit,effect-prefs}.ts` (NOVOS); `core/{actions,state,timeline}.ts`, `dom/{game-runtime,game}.ts` | o ramo `menu`, a tabela de funções, o `startChapter`, o `endShowDestination`, os saves, o "Reduzir flashes" e os ganchos vazios (`transformResolvedSlide`, `effectAllowed`/`opts.allow`, `onSlideEntered`, `onChoiceActivated`, `menuEffect`, `host.capabilities`, `replayState`, `passageFunctions`) | idem | sim (os 98 testes de antes com hash igual; API só aditiva) |

**Cessões** (PLANO_F8 §2.1/§3): `player/src/app.ts`, `player/src/screens.ts`, `runtime/src/core/actions.ts`,
`runtime/src/dom/game-runtime.ts` e `runtime/src/core/{timeline,expr-cache}.ts` → **arquiteto de plantão** (gancho novo =
pedido); `core/state.ts` → **F8.14**; os módulos novos → a tarefa da §3 (`title/**`, `core/{menu,end,eval-functions}.ts`
→ F8.04; `saves/**`, `dom/saves.ts` → F8.06; `settings/**` menos `audio.ts`, `dom/effect-prefs.ts`,
`core/effect-filter.ts` → F8.07 — inclusive `settings/controls.ts`, fora da lista do plano; `settings/audio.ts` → F8.08;
`chapters/**`, `dom/revisit.ts`, `core/chapter-start.ts` → F8.09; `core/passage.ts` → F8.14; `core/sensitive.ts` →
F8.15; `quickmenu.css`, `style.css` → F8.05). Os stubs da janela do S0 (seção abaixo) entraram nesses arquivos ANTES de
a onda 2 começar.

### F8 — S0 marco 1: os campos do formato e a janela no runtime (arquiteto da F8; 25–26/10/2026)

Os campos da F8_DESENHO §1 de uma vez, TODOS aditivos e opcionais: `novelo/1`, `SAVE_FORMAT_VERSION` e
`PROFILE_FORMAT_VERSION` iguais, nenhuma migração, nenhuma guarda nova (`ENGINE_ACCEPT` continua `{ f5, f6 }`). Em duas
fases, para nenhum arquivo ter dois donos ao mesmo tempo: a **fase A** (25/10, durante a onda 1) entrou só com o que
não quebra o runtime; a **fase B** (valores novos de enum de ação e funções novas, que o runtime recusaria — o tipo do
pedido de `startChapter` e o teste de paridade "funções = EXATAMENTE `GAME_FUNCTIONS`") entrou JUNTO com a janela no
runtime, DEPOIS do portão do S1 (PLANO_F8 §2, V1). Ensaio antes da fase B: cópias do formato e do runtime com a fase B
aplicada (`local/.cache/f8a/S0.impl/dry*`) e o typecheck + os testes de TODOS os pacotes apontados para elas
(26/10 07h45–07h55: 0 erro de tipos fora dos testes no Edge do runtime — que importam o player por caminho
relativo, fora do ensaio por construção —; os testes da janela e do formato nas cópias verdes: runtime 4 arquivos / 46
testes, formato 4 / 102). Um ensaio anterior (26/10, madrugada) achou as duas correções do editor da linha "plantão" de
26/10. A fase B entrou no repositório às 08h21 (`local/.cache/f8a/S0.impl/aplicar-fase-b.mjs`, uma vez).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-25 | S0 (fase A) | `format/src/types/{project,save,slide,objects,timeline,build,common}.ts`, `types/theme.ts` (NOVO) | `Project.titleSlide`; `PlayerSettings.{lastChapterEnd,theme,minBoxOpacity,options,autoFitSpeech,idleHintMs}` + `GameOption`; `PlayerTheme` (paletas, fontes, raio, imagens); `Chapter.{lockedTitle,contentWarning}`; `VariableDef.scope` + `'section'` e `section`; `Slide.{autoStop,autoHoldMs}`; `DialogueLine.portrait` (`AssetId \| null`); `ImageObject.sensitive { alt? }`; `Effect.intensity` (e `LayoutEffect.intensity`); `SaveData.{thumb,passage}`, `CallFrame.passage`, `CheckpointData.passage`, `PassageState`; `PlayerPrefs.{boxOpacity,highContrast,fullscreen,reduceMotion,reduceShake,vibrate,contentWarnings}`; `PlayerProfile.warningsSeen`; `BuildManifest.{thumbs,engine}` | F8_DESENHO §1 | sim (campo opcional; `scope: 'section'` é valor novo — um consumidor de antes RECUSA) |
| 2026-10-25 | S0 (fase A) | `format/src/{ids,constants}.ts` | `SAVE_SLOT_RE` `1`..`99` (sem zero à esquerda; era `1`..`9`); `MAX_SAVE_SLOTS` 99, `DEFAULT_MIN_BOX_OPACITY` 0,7, `THEME_MIN_CONTRAST` 4,5 | F8.06, F8.07, F8.05 | sim (um player de antes ignora os slots `10`..`99`) |
| 2026-10-25 | S0 (fase A) | `format/src/validate/{schemas,integrity,schema,index}.ts` | validadores de todos os campos (faixas, enums, `PassageState` com `<capítulo>/<seção>`, opções do jogo únicas e no máximo uma `sensitive`, `warningsSeen` sem repetição, commit de 40 hex); integridade: `titleSlide` existe (erro) e é de capítulo `launcher` (aviso `title.notLauncher`), seção da variável no capítulo, retrato/alternativa/imagens do tema são imagens, contraste do tema (aviso `theme.lowContrast`), famílias do tema (aviso `theme.font`, só com `IntegrityOptions.fontFamilies`); `Issue.code` + `INTEGRITY_CODES` (título e ajuda) | F8_DESENHO §1 | sim (`Issue.code` opcional; os problemas de antes continuam sem código) |
| 2026-10-25 | S0 (fase A) | `format/src/settings.ts` (NOVO), `color.ts`, `resolve.ts`, `walk.ts`, `index.ts` | regras compartilhadas: `lastChapterEndOf`, `minBoxOpacityOf`, `sensitiveOptionOf`, `themeAssetIds`/`playerSettingsAssetIds`, `themeContrastIssues`, `themeUnknownFonts`, `valueFitsVariableType`, `passageSectionKey`; `contrastRatio` (WCAG); o resolvedor honra `DialogueLine.portrait` (`null` esconde a vaga do retrato; um asset vence a expressão); `collectAssetIds` conta o retrato explícito e a alternativa sensível; `forEachProjectReference`/`remapProjectIds` visitam `titleSlide` | regra 8 do PLANO_F8 (use, não reescreva) | sim |
| 2026-10-25 | S0 (fase A) | `format/fixtures/f8/**` (NOVA, SINTÉTICA), `format/test/{fixture.ts,f8-format.test.ts}` (NOVO), `rules.test.ts` | a fixture com TODOS os campos (título desenhado num capítulo `launcher`, tema, opções, 24 slots, retrato explícito e placa sem retrato, imagem sensível, aviso de conteúdo, variável de seção, save com miniatura e passagem, perfil com preferências e avisos vistos); o teste que PRENDE a tabela do F8_DESENHO §1 (critério (g)) e os negativos de cada regra; `rules.test.ts`: os slots `10`..`99` passam a valer (o caso `'10'` era negativo) | critérios (c)–(g) | — |
| 2026-10-25 | S0 (plantão) | `editor/src/doc/commands/variables.ts`, `editor/test/f8-format-roundtrip.test.ts` (NOVO) | "Editar Variável" PRESERVA `section` (antes, uma variável `scope: 'section'` perdia `chapter` e `section` ao trocar a descrição — o projeto ficava inválido); o teste de ida e volta da fixture `f8` no editor (critério (f): abrir, editar coisa sem relação, gravar → 0 campo perdido; arquivos não regravados com os mesmos bytes) | regra 7 do PLANO_F8; pedido "teste de ida e volta" ao arquiteto do editor, feito pelo plantão | sim |
| 2026-10-26 | S0 (plantão) | `editor/src/doc/commands/assets.ts`, `editor/src/doc/commands/arrange.ts` (+ 2 casos no teste de ida e volta) | "Limpar mídia não usada" conta as imagens do TEMA como usadas (`playerSettingsAssetIds`) — antes as apagaria; colar de outro projeto um objeto/slide que usa uma variável local da SEÇÃO a traz como variável do capítulo de destino, com aviso — antes ela vinha sem `chapter` e sem `section` (projeto inválido) | o editor preserva o que não edita; achados do ensaio | sim |
| 2026-10-26 | S0 | `cli/test/f8-s0-commands.test.ts` | o "ainda não implementado" só é cobrado enquanto o arquivo do comando é o esqueleto (a F8.03a ligou o `roteiro`): depois, a pasta inexistente é recusada (código ≠ 0) e nada é gravado | o teste do marco 0 travaria as tarefas donas | — |
| 2026-10-26 | S0 (fase B) | `format/src/types/actions.ts`, `validate/{schemas,integrity}.ts`, `walk.ts`, `game-functions.ts`, `expr/eval.ts` | `MenuAction.menu` + `backlog`/`quit` (`MenuKind`); `StartChapterAction.mode` + `replay` com `at?`/`set?` (só com `replay`: recusa; integridade: `at` existe e é do capítulo, `set` só com variáveis declaradas e valores do tipo); `forEachReference`/`remapIds` visitam `at`; `forEachExprSite`/`rewriteExprSites` visitam as CHAVES de `set` como nomes de variável (escrita; renomear troca a chave); funções do jogo `here`/`times`/`chosen` (game, trigger) e `hasSave()` (game, profile); a embutida `join(lista, separador)` implementada e testada (`BUILTIN_FUNCTIONS` + `BUILTIN_ARITY`) | F8_DESENHO §1 (V7) | sim (valor novo de enum e função nova: um consumidor de antes RECUSA — falha alta) |
| 2026-10-26 | S0 (fase B) | `format/fixtures/f8/**`, `format/test/f8-format.test.ts` | a fixture com a fase B (botões `backlog`, `quit` e "Rever o parque" com `replay`+`at`+`set`; `enabledWhen: "hasSave()"`; `here`/`times`/`chosen`/`join` em rótulos); as 5 linhas da tabela e os negativos (enum fora, `at`/`set` sem `replay`, `at` inexistente e de outro capítulo, `set` com variável não declarada e tipo errado, aridade e contexto das funções novas, `join` com tipos errados) | critérios (c), (g) | — |
| 2026-10-26 | S0 (janela no runtime, plantão) | `runtime/src/core/{passage,eval-functions,actions,menu,logic}.ts`, `runtime/src/dom/{revisit,saves,game-runtime}.ts`, `runtime/test/{core,dom}-f8-s0-window.test.ts` (NOVOS), `runtime/test/core-f8-s1.test.ts` | stubs INERTES (`here` falso, `times` 0, `chosen` nulo; `hasSave()` sobre o provedor `saves` do jogo, falso sem ele); o pedido de `startChapter` com o modo do formato + `at`/`set`; a revisita e os menus `backlog`/`quit` registrados e ignorados (sem congelar o jogo); `join` pura nas regras. Detalhe em `runtime/CONTRACT.md`, "F8 — S0 marco 1" | F8_DESENHO §1, critério (h) | sim (projeto de antes: o mesmo jogo) |
| 2026-10-26 | S0 | `docs/FORMATO.md` | §4.1, §4.2, §4.4 (NOVA), §5.1, §5.2 (fim do capítulo — `lastChapterEnd`, normativo), §5.3.2 (`portrait`), §6.4 (NOVA), §7.5 (NOVA), §8, §9, §10, §10.2, §10.3, §10.5 (NOVA), §12 | o documento normativo | — |
| 2026-10-26 | S0 | `packages/screenplay/CONTRACT.md` (cabeçalho, do S0) | regra "validar com `ENGINE_ACCEPT`" (a varredura de `format/test/f6-close` cobra o código de produção do `screenplay` e de `cli/src/screenplay/**`; ela roda no portão do `format` e no global, não no do `screenplay`) | a varredura achou 8 chamadas sem opção no código novo da F8.03a | — |
| 2026-10-26 | S0 | `packages/{format,runtime,editor}/CONTRACT.md` | seções "F8 — S0" (formato), "F8 — S0 marco 1: a janela no runtime" (runtime) e "F8 — S0: o editor preserva os campos da F8" (editor) | registro | — |

**Critérios (PLANO_F8, S0) — medido:**
- **(a) marco 0** (25/10; reconferido em 26/10): `vnbobo --help` lista `roteiro`, `snapshot`, `revisao` e `caminhos`;
  `snapshot`/`revisao`/`caminhos` respondem "ainda não foi implementado" com código 3 (o `roteiro` já é da F8.03a);
  `cli/test/f8-s0-commands.test.ts` 5/5 (cada opção da F8 aceita pelo comando dela; nenhuma recusada como
  desconhecida); `screenplay/test/s0-package.test.ts` 2/2; `npm ls --workspaces` sem erro.
- **(b)** as fixtures `minimal`, `vn`, `logic` e os 3 projetos de `local/projects`: a contagem por código (validador,
  integridade e `verifyProject`) é IGUAL antes (25/10 14h49), depois da fase A (26/10 03h00) e depois da fase B (26/10
  08h2x) — 6 de 6 (`local/.cache/f8a/S0.impl/{antes,depois-a2,depois-b}.json`, privados).
- **(c)** a fixture `f8`: projeto, 4 seções, save e perfil com 0 erro e 0 aviso; integridade vazia; `verifyProject`:
  1 `info` (`logic.varNeverWritten` — o total da contagem do quadro é constante de propósito). Um negativo POR REGRA
  com a mensagem em `format/test/f8-format.test.ts` (faixas; enums; slots; `titleSlide` e `at` inexistentes e `at` de
  outro capítulo; variável de seção sem `section`; `set` com variável não declarada e com tipo errado; aridade e
  contexto das funções novas; `join` com tipos errados; passagem, `warningsSeen`, build, retrato, tema).
- **(d)** saves e perfis de antes (slots `1`..`9`, `quick`, `auto`) carregam; o save do slot 24 com `passage` e `thumb`
  (também na pilha e no checkpoint) valida.
- **(e)** `forEachReference`/`remapIds` visitam `startChapter.at`, `thumb`, `portrait`, `sensitive.alt`;
  `forEachProjectReference`/`remapProjectIds` visitam `titleSlide`; `forEachExprSite`/`rewriteExprSites`, as chaves de
  `set` (escrita; renomear troca a chave).
- **(f)** `editor/test/f8-format-roundtrip.test.ts`: abrir a `f8`, editar coisa sem relação, gravar → 0 campo perdido,
  `project.json` com os mesmos bytes; editor (o teste e os de variáveis, arranjo, área de transferência e recorta/cola)
  10 arquivos / 90 testes verdes depois da fase B.
- **(g)** `f8-format.test.ts` (52 testes) PRENDE as 23 linhas da tabela do F8_DESENHO §1, na ordem.
- **(h)** `runtime/test/{core,dom}-f8-s0-window.test.ts` (6 + 4): `here` falso, `times` 0, `chosen` nulo, `hasSave()`
  falso sem provedor (e o provedor LIGADO no jogo); `startChapter { mode: 'replay' }` vai ao registro e é ignorado (o
  slide segue jogável); `backlog`/`quit` registrados e ignorados sem congelar. Os testes de paridade verdes SEM edição:
  o do runtime (`core-actions.test.ts`, "funções = EXATAMENTE `GAME_FUNCTIONS`") e o do formato
  (`rules.test.ts`, "toda embutida tem aridade"). Portões: `runtime` **OK** (42 arquivos / 496 testes, com o
  runtime-e2e no Edge); `format` 553 de 554 (o vermelho é a varredura de `f6-close` sobre código da F8.03a — pedido
  abaixo). **Portão global** depois da fase B (máquina com a F8.03a trabalhando ao mesmo tempo): `npm run typecheck`
  **OK, 29 configurações** (09h06; às 08h22, 28 de 29 — `cli/test/roteiro-tremor-edge.test.ts`, da 03a, em andamento);
  `npm test -- --maxWorkers=4` (08h28–09h04, 2.262 s): **528 arquivos (522 + 3 pulados + 3 vermelhos), 6.805 testes
  (6.780 + 21 pulados + 2 `todo` + 2 vermelhos), 0 processo perdido** — os 3 vermelhos são TODOS da F8.03a em andamento:
  `format/test/f6-close` (as 8 chamadas sem `ENGINE_ACCEPT`, pedido abaixo), `cli/test/roteiro-escala` (o limite de
  15 s com a máquina disputada: 207 s) e `cli/test/roteiro-tremor-edge` (gancho com 10 s esgotado ao montar o site no
  Edge); `npm run lint` **OK** (09h06, 0 arquivo fora do Prettier). Verde em tudo o que é do S0 e do S1; o global fecha
  com a F8.03a (arquiteto de plantão, fechamento da onda 1). Registro: `local/.cache/f8a/S0.impl/global-*-b.log`.

**Cessões:** `runtime/src/core/actions.ts` e `dom/game-runtime.ts` ficam com o arquiteto de plantão (gancho novo =
pedido); `core/passage.ts` → **F8.14**; `core/eval-functions.ts` → **F8.04**; `core/menu.ts` → **F8.04**;
`dom/revisit.ts` → **F8.09**; `dom/saves.ts` → **F8.06**; `core/logic.ts` → **F8.14** (2a) → **F8.04** (2b) — PLANO_F8
§2.1/§3. Cada stub está no arquivo da tarefa que o troca, sem pedido.

**Privacidade:** varredura (`node tools/privacy/src/cli.ts scan`, com as 7 fontes extras da F8.12) em cada caminho do S0
(`format/src`, `fixtures/f8`, os testes do formato, os 8 arquivos da janela no runtime e os 3 testes, os 3 comandos e o
teste do editor, `cli/test/f8-s0-commands.test.ts`, `screenplay/CONTRACT.md`, `docs/FORMATO.md`): **classe A bloqueando
0** em todos; classe B só em linhas de antes da F8 (13 em `format/src`, 4 no `FORMATO.md`: exemplos de VBA/perfil dos
jogos importados nos comentários); nas linhas da F8, a única classe A "permitida" é o nome do Erick ("decisão do
Erick"). Registro: `local/.cache/f8a/S0.impl/privacy-scan.log`. **Checagem de motivos:** a fixture e os testes usam o
vocabulário do PLANO_F8 (ANA, CAIO, `parque`, `abertura`, `simpatia`, `conchas`, `mochila` — conferidos pelo plano) e
valores inventados (24 slots, raio 12, cores e tempos sem origem no jogo); um script privado contou, nos arquivos do
jogo, cada palavra dos arquivos do S0 (e das linhas acrescentadas ao formato e ao `FORMATO.md`) que não aparece no resto
do repositório: só palavras comuns da língua e dois nomes de tipo da própria engine.

### F8 — onda 1: fechamento (arquiteto de plantão; 26/10/2026)

Onda 1 fechada: S0 (marcos 0 e 1), S1, F8.01, F8.03a, F8.11 e F8.12, cada uma com verificação independente (03a, 11
e 12 com correção final). Pedidos aplicados pelo plantão:

| Pedido | O quê | Teste |
|---|---|---|
| Abertura / F8.03a 4 / S0 2 | gancho dos assets vinculados: `vnbobo build` e `vnbobo verify` chamam `checkLinkedAssets(pasta do projeto)` depois de achar o projeto e saem com código 1 (`CliError` com a lista) se a arte de origem de um asset vinculado (`--vincular`) mudou ou sumiu. Import TARDIO de `cli/src/screenplay/mark.ts` dentro do `run`: o grafo estático do `@vnbobo/cli/site` não pode alcançar o `@vnbobo/screenplay` (`f8-s0-commands`) | `cli/test/roteiro-gerar.test.ts` "pelos comandos" deixou de ser pulado (14/14) |
| S0 2 / S1 4 | `vitest.config.ts`: `VNBOBO_MAX_WORKERS=<n>` limita os processos do Vitest; sem a variável o padrão é o de antes. Recomendado `VNBOBO_MAX_WORKERS=4` (ou `npx vitest run --maxWorkers=4`) com a máquina dividida | portão global desta entrada rodado com 4 |
| privacidade (varredura desta entrada) | `screenplay/test/ids.test.ts`: as 4 palavras sintéticas do teste "inserir antes de uma editada" casavam com um texto dos jogos importados (classe A, 5 ocorrências): trocadas por `alfa/beta/gama/delta` | 13/13; classe A bloqueando 0 |
| F8.03a 1 (S0 1) | `ENGINE_ACCEPT` nas 8 chamadas de validador — já aplicado pela própria F8.03a na correção final | `format/test/f6-close` |

Decididos e NÃO aplicados agora: `vnbobo deploy --dir` (pedido da F8.01) fica para a onda 2, com o dono do
`deploy.ts` (F7) — o jogo de fora já gera site e `.zip`; os pedidos de folga de tempo dos testes sensíveis a carga
(`player/test/e2e-network`, `editor/test/deploy-app`, `cli/test/roteiro-tremor-edge`) seguem com os donos; o texto de
`docs/PUBLICAR_ENGINE.md` §2 e do Anexo B pedido pela F8.12 (fontes extras, `minifiedPatternMinChars`, `--reveal`)
entra no fechamento da onda 2 junto com a F8.16.

**Portão global:** `npm run typecheck` verde; `vitest run --maxWorkers=4` (26/10, 13h31–14h01, máquina dividida): 528 arquivos (523 verdes, 3 pulados, 2 vermelhos) / 6.812 testes (6.787 verdes, 21 pulados, 2 todo, 2 vermelhos); `npm run lint` verde. Os 2 vermelhos rodados de novo sozinhos: **11/11 verdes** — `cli/test/f8-s0-commands` (o import estático do gancho no `build.ts`; corrigido para import tardio no meio da rodada) e `cli/test/roteiro-tremor-edge` (Edge sob carga, já conhecido). Em relação à W19: +27 arquivos e +287 testes.

**Privacidade:** `tools/privacy` `tree` (com as 7 fontes extras da lista privada): 1.926 arquivos, **classe A
bloqueando 0**, classe B 1.147 (todas pré-existentes). Busca manual nos arquivos mudados (pacotes, ferramentas e docs)
por nome do jogo, caminho do PC e padrões de ID de cena do jogo: **0** (os acertos de padrão são nomes de tarefas
antigas do editor, `E02-…`, `E14-…`).

### F8 — onda 2: abertura (arquiteto de plantão; 26/10/2026)

**Pré-condição da onda 2a conferida de novo** (o registro está nas seções "F8.S1" e "F8 — S0 marco 1" acima; aqui, a
reconferência na árvore do commit da onda 1 + as mudanças desta entrada, 26/10 ~16h45–17h05, `VNBOBO_MAX_WORKERS=4`,
máquina sem outra tarefa da F8):

| Portão | Typecheck | Testes | Prettier do pacote inteiro | Leitura |
|---|---|---|---|---|
| `runtime` (com `runtime-e2e` no Edge) | OK | 41 arquivos + 1 pulado / 491 + 5 pulados — os MESMOS 42/496 do S0 m1 | só `packages/runtime/CONTRACT.md` | portão do S1 e janela do S0 m1 (stubs inertes, paridade de funções) verdes |
| `player` (com `player-e2e` no Edge) | OK | 42 + 1 pulado / 283 + 6 pulados — os MESMOS 43/289 do S1 | só `packages/player/CONTRACT.md` | portão do S1 verde |
| `format` | OK (2 configurações) | 23 / 554 — inclusive `f6-close` (era o vermelho do S0 m1) e `f8-format` | só `packages/format/CONTRACT.md` | marco 1 do S0 fechado |
| `cli` (`--paths packages/cli/src/index.ts`) | OK | 29 / 280 | OK | portão OK |

Os 3 "FALHOU" do `gate` sem `--paths` são SÓ o Prettier dos `CONTRACT.md` (documentos de vários donos; o `npm run lint`
global não confere `*.md`, como a F8.03a já registrou); nenhum teste vermelho. Não reformatei os documentos dos outros
donos: quem fechar uma tarefa da onda 2 roda o portão com `--paths` dos seus arquivos. **Conclusão: S1 e S0 marco 1
fechados — a onda 2a (F8.05, F8.06, F8.14) pode começar; a onda 2-pipeline também.** Registros:
`local/.cache/f8b/ONCALL.pre/gate-*.log` (privados).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-26 | plantão | `docs/PLANO_F8.md` | seção "Pedidos do jogo de teste (PE01–PE13)": os 13 pedidos do jogo de teste reescritos de forma genérica, com dono; tarefa NOVA **F8.03a-fix** (onda 2-pipeline, dona dos arquivos da 03a: PE10 primeiro, PE01, PE03, PE05, PE06, PE09 núcleo, PE11, PE12 e os ganchos da 03d); PE07/PE08/PE09 (vitrine) → F8.03d; PE13 → F8.02; PE04 → onda 2b (F8.09), registrado; PE02 → **F9** (decidido: contorno estável, risco para a regra de posição pela arte útil); o lado do Verificar do PE10 (`flow.inescapableLoop`) → F8.16; §0 (nota da abertura), §2 (a 03a-fix no desenho das ondas), §3 (a linha da 03a passa à 03a-fix; F8.02 ganha a parte do lançador do editor para o PE13; F8.16 ganha o código do PE10) — nenhum arquivo com dois donos | pedidos do jogo de teste (DECISOES #24) | — |
| 2026-10-26 | plantão (S0) | `packages/cli/src/index.ts` | `vnbobo roteiro` declara `--com-dependencias` (PE03) e `--json` (PE11) no `parseArgs` estrito; até a 03a-fix implementar, o comando as aceita e as ignora | sem isso cada uma viraria pedido ao S0 no meio da 03a-fix | sim (opções novas) |
| 2026-10-26 | plantão | `packages/{editor,player}/dist` (gerados, fora do git) | `npm run build` (76 s; editor 28 s, player 0,7 s): o dist do editor era de 23/10, de antes do rename (título "Novelo — Editor"); agora "VNbobo — Editor" e `window.__vnboboEditor` presente. Conferido no Edge com servidor estático próprio (porta própria, encerrado): o editor abre na tela inicial (os únicos 404 são as rotas da API do lançador, que o servidor estático não tem); um site da fixture `minimal` gerado com o player novo (`vnbobo build --dir`, saída fora do repositório) abre, mostra o título e entra no 1º slide | PE13 e o lançador "build velho" | — |

**Privacidade:** `tools/privacy` `scan` (7 fontes extras) em `docs/PLANO_F8.md`: classe A bloqueando **0** (as 12 "name"
permitidas são o nome do Erick), classe B 0. Os exemplos novos usam só o vocabulário do plano e os substitutos já
conferidos pela 03a (ANA, `#menu`, `coreto`); nenhum ID de cena, contagem, nome de arquivo ou caminho do jogo de teste
— os números citados nos pedidos originais (cópias, slides, cenas, avisos) NÃO foram trazidos.

### Efeitos artísticos e filtro do slide — arquiteto, 27/10

Pedido do Erick (a pedido de um amigo): aba "Efeitos Artísticos". Desenho normativo: `docs/EFEITOS_ARTISTICOS.md`.
TUDO aditivo e opcional: `novelo/1`, saves e perfis iguais; nenhuma migração; projetos antigos validam igual e a
chave do cache do build não muda para eles.

| Arquivo | O quê | Compatível? |
|---|---|---|
| `format/src/artistic.ts` (NOVO) | `ARTISTIC_EFFECT_IDS` (64: 22 do PowerPoint + 42 novos), `ArtisticEffectId`, `isArtisticEffectId`, `ARTISTIC_LIMITS` (3 por imagem, 12 parâmetros, semente 0..2³¹−1); `SLIDE_FILTER_PRESET_IDS`/`SLIDE_FILTER_PRESETS` (14, pt-BR), `slideFilterPreset`, `NEUTRAL_SLIDE_FILTER`, `resolveSlideFilter` (regra única preset ← ajustes ← intensidade) | aditivo |
| `format/src/types/paint.ts` | `ColorOp` + `{ op: 'artistic'; effect; amount?; params?; seed? }`; `ArtisticParams` | valor NOVO de enum: consumidor antigo recusa (falha alta) |
| `format/src/types/slide.ts` | `Slide.filter?: SlideFilter` (do próprio slide; não herda), `SlideFilter`, `SlideFilterPresetId`, `SlideFilterBlend` | aditivo |
| `format/src/validate/schemas.ts` | `colorOpV.artistic` (ID conhecido, `amount` 0..1, parâmetros camelCase/curtos, semente inteira), `colorOps` com no máximo 3 artísticos, `slideFilterV` com faixas fechadas | aditivo |
| `format/src/index.ts` (barril) | `export * from './artistic.ts'` | aditivo |
| `assets/src/effects/{types,kit,index}.ts` (NOVOS) | registro (metadados pt-BR, categorias, parâmetros), kit puro (PRNG, ruído, desfoque ponderado pelo alfa, Sobel, Kuwahara, Voronoi, distância, misturas, amostragem), despacho `applyArtistic` (tamanho de trabalho por custo, alfa por modo, mistura `amount`), `artisticKernelTag` | novo |
| `assets/src/effects/{pp-sketch,pp-paint,cinema,retro,art}.ts` (NOVOS) | esqueletos das 5 famílias (`pending: true`, imagem igual) | novo |
| `assets/src/color-ops.ts` | `ColorOpsOptions.{width,height,frames}`; `artistic` despachado (exige o tamanho) | as outras ops iguais |
| `assets/src/variant.ts` | passa o tamanho a `applyColorOps`; chave do cache + `fx` (versões dos kernels) SÓ com efeito artístico | cache dos projetos de antes intacto |
| `assets/src/index.ts`, `assets/package.json`, `assets/tsconfig.src.json` | barril (registro), export `./effects`, pureza conferida em `src/effects/**` | aditivo |
| `render/src/index.ts` | `RenderContext.motion?: 'full' | 'reduced'` (granulação do filtro estática) | aditivo |

Testes: `format/test/efx-format.test.ts` (9), `assets/test/effects-registry.test.ts` (23) e o contrato
`assets/test/effects-support.ts` chamado pelos 5 testes de família. Matriz de propriedade das tarefas seguintes:
`docs/EFEITOS_ARTISTICOS.md` §5.

### Efeitos artísticos — fechamento (arquiteto, 28/10/2026)

O formato não mudou. Tudo aditivo; projetos sem efeitos publicam igual (docs/EFEITOS_ARTISTICOS.md §7).

| Arquivo | O quê | Motivo | Compatível? |
|---|---|---|---|
| `assets/test/effects-support.ts` | orçamento = 1 aquecimento + mínimo de 3 (`minRunMs`), folga 5× fora do `EFX_BENCH` (era 2,5×); tempo-limite 60 s nos testes pesados do contrato | pedido das 5 famílias (disparo frio oscilava 2–5× sob carga) | só testes |
| `assets/src/effects/art.ts` | `blueprint`: custo médio → pesado, `version: 2` | 368 ms/MP na máquina livre (> 350); pedido da família art | variante refeita só para quem usa Planta Azul (> 2 MP muda) |
| `render/src/index.ts` (barril) | `export { FILTER_CLASS, inFilterScope }` | pedido da tarefa do filtro | aditivo |
| `runtime/src/dom/browser.ts` | o Morph usa `FILTER_CLASS`/`inFilterScope` do render (o critério não é mais copiado) | idem | mesmo comportamento (`runtime/test/dom-slide-filter` verde) |
| `render/test/render-filter.test.ts` | teste do barril | — | só testes |
| `docs/EFEITOS_ARTISTICOS.md` | catálogo §1.4 regerado do registro com o tempo medido; §1.3 item 6; §5 pesados; §7 fechamento | custos reclassificados pelas famílias | documentação |
| `docs/COMO_USAR.md` §2.17, `docs/PLANO_F8.md` §8 (pedido genérico: roteiro → efeitos/filtro), CONTRACT.md de format/assets/render/editor | registro | — | documentação |

**Portão GLOBAL:** `npm run typecheck` 28 de 29 configurações ok — a que falha é a da linha de base da F8-B (`player/test/saves-f8.test.ts`); `npx vitest run --maxWorkers=4` (1.452 s): **565 arquivos — 559 verdes, 3 pulados, 3 vermelhos; 7.756 testes — 7.727 verdes, 23 pulados, 2 todo, 4 vermelhos**: 2 da F8-B (`screenplay/test/conformidade`: 4 avisos `object.underDialogue` do `verify/src/f8-content.ts` novo; `player/test/e2e-system`: a tela de saves com 21 botões em vez de 14, de `player/src/saves/**`) e 2 de orçamento de tempo do contrato (`art` silhouette/ghost a 3,4× sob a carga do portão) — corrigidos com a folga 5× e re-rodados: assets + render + filtro do runtime + formato **28 arquivos / 850 testes verdes**; `npm run lint` **ok**. Logs: `local/.cache/efx/ACCEPT/gate-*.log`.

### F8 — onda 2a e 2-pipeline: fechamento (arquiteto de plantão; 28/10/2026)

Tarefas fechadas (cada uma com o seu verificador; os resultados ficam nos `CONTRACT.md`): **2a** — F8.05 (tema), F8.06
(saves completos), F8.14 (estado de passagem); **2-pipeline** — F8.02 (abrir projeto grande + PE13), F8.03a-fix (PE10 e
os outros pedidos do núcleo), F8.03b (regras de continuidade), F8.03d (vitrine, ligada no registro padrão), F8.13a
(snapshot e folha de revisão), F8.13b (caminhos, fase 1), F8.16 (10 avisos novos do Verificar). Pedidos entre as
tarefas aplicados pelo plantão (todos aditivos; nenhum campo do formato mudou):

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-28 | plantão | `player/src/app.ts` | o tema do `project.json` aplicado no boot (`applyPlayerTheme` logo depois do resolvedor, handle em `PlayerApp.theme`, `update` na versão nova publicada, `dispose` na limpeza) e os saves ligados (`attachSaves`: F5/F9, miniatura do slot, histórico reconstruído; `afterLoad(save)` depois do `game.start` com save) | pedido 1 da F8.05 e pedido 1 da F8.06 (o blocker do verificador) | sem tema = igual (o handle não toca em nada) |
| 2026-10-28 | plantão | `runtime/src/dom/game-runtime.ts` | no `new GameSaves`: `replaying: () => this.revisit.state().active` e `visibleWhen` avaliado no slide na tela | pedidos da F8.06 ao runtime (major do verificador + aditivo) | revisita hoje sempre inativa: igual até a F8.09 |
| 2026-10-28 | plantão | `assets/src/index.ts` (barril), `cli/src/commands/build.ts` | `THUMB_CONFIG`, `ThumbTooLargeError`, `buildThumbs`, `isThumbFullscreenObject`, `makeThumb`, `thumbCandidates`, `ThumbBuildResult` exportados; a CLI importa do barril (o contorno relativo saiu) | pedido da F8.06 | aditivo |
| 2026-10-28 | plantão | `player/src/saves/saves.css`, `player/src/style.css`, `player/test/theme-css.test.ts` | `.nvp-error` → `var(--vnbobo-danger)` e a caixa de confirmação com `--vnbobo-screen-opaque` no dono; os dois contornos do `style.css` saíram; o teste aceita a variável usada em qualquer folha do player | pedidos 3 da F8.05 e da F8.06 | o mesmo valor padrão: sem tema, pixel igual |
| 2026-10-28 | plantão | `player/test/e2e-system.test.ts`, `player/test/e2e-f8-saves.test.ts` | `toBe(14)` → `toBe(21)` (slot + Código + Apagar em 7 linhas); o caso ligado do `e2e-f8-saves` vai à última página (24 slots: o rápido vem depois dos manuais) — agora roda sem pulo | pedido da F8.06; o caso ligado nunca tinha rodado | só testes |
| 2026-10-28 | plantão | `runtime/test/dom-f8-s0-window.test.ts` | `hasSave()` fixado em verdadeiro depois do save (era `hasSave() ? 1 : 2`). **Aceita** a troca dos 3 testes do plantão pela F8.14 (`core-f8-s1`, `core-f8-s0-window`, `dom-f8-s0-window`): passaram dos valores inertes aos de verdade | pedido 4 da F8.14 | só testes |
| 2026-10-28 | plantão | `verify/src/f8-content.ts`, `screenplay/test/conformidade.test.ts` | `object.underDialogue` não roda num layout `nvl` (o painel cobre a tela e é translúcido por desenho); a conformidade do roteiro volta a exigir 0 aviso (era "até 4 `object.underDialogue` no NVL") | pedido da F8.03a-fix à F8.16 (fechada) | menos avisos falsos |
| 2026-10-28 | plantão | `editor/dev/project-server.ts` | a miniatura `?w=` de um asset SEM variante de cor sai do original, sem o `variantOnDemand` (que monta o plano de variantes do projeto inteiro e segurava a leitura das seções ao abrir um projeto grande) | pedido da F8.02 | a mesma imagem reduzida; variantes de cor iguais |
| 2026-10-28 | plantão (S0) | `docs/FORMATO.md` §10.5 | "`retry` SEM checkpoint = carregar o save mais recente (restaura a passagem dele; sem save, começa)" — saiu da lista do que COMEÇA passagem | pedido 3 da F8.14 (é o caminho real do jogo) | texto |
| 2026-10-28 | plantão | `packages/{screenplay,player,runtime,format,cli}/CONTRACT.md` | `prettier --write` (o portão sem `--paths` falhava só neles); os de `editor`, `assets`, `importer` e `modules` ficaram (trabalho em andamento de outros donos) | pedido 7 da F8.03d e o da F8.05 | texto |
| 2026-10-28 | plantão | `docs/PLANO_F8.md` (§0 e "Fechamento da onda 2a"), `docs/ROADMAP.md` | situação, trocas de dono no portão da 2a e o que a 2b herda | portão da 2a | texto |

**Desvios aceitos.** F8.16: ajustes mínimos comentados "F8.16" em testes antigos do verify que prendem catálogo e
contagens (`verify.test.ts` + os projetos de `f8-build.ts`, `f5-rules.test.ts`, `flow.test.ts`, `f5-property.test.ts`,
`f5-perf.test.ts`) e o `case` novo em `friendlyMessage` (`editor/src/verify/findings.ts`) só com os 10 códigos da F8.16.
F8.03a-fix: `conformidade.test.ts` com a tolerância provisória (agora retirada, acima).

**Testes novos do plantão:** `runtime/test/dom-f8-oncall-saves` (revisita ativa: o manual recusa com
`ReplaySaveRefusedError`, a ação `save` e o automático não gravam; miniatura com `visibleWhen` verdadeiro/falso),
`player/test/e2e-f8-oncall-theme` (Edge: o `#app` com a classe e as variáveis do tema do `project.json`, o texto herda a
cor), `verify/test/f8-oncall-nvl` (NVL não acusa; ADV acusa), `editor/test/dev-server-oncall-thumb` (a miniatura não
chama o `variantOnDemand`; a imagem inteira chama — prova por mutação: sem a troca, vermelho).

**Adiados, com dono** (lista completa no `docs/PLANO_F8.md`, "Fechamento da onda 2a"): pedido 1 da F8.14 (reavaliar a
visão depois de `onSlideEntered`; o contorno `pendingPassage` fica e está testado) → plantão junto da F8.09; publicar
imagens e famílias do tema e dos estilos da vitrine no build → dono de `assets/src/{build,fonts}.ts`; F8.13b fase 2;
início de capítulo condicional e `StageItem.offsetY` (`dy=`) → compilador do roteiro; `registerFinalizer` dentro do
`registerVitrine` (opcional); laço com "hub de cliques" no explorador da F8.13b (limite conhecido); meta de 3,0 s da
F8.02 e a parte `app` do portátil → AC com a máquina parada.

**Portão GLOBAL** (28/10, ~03h40–04h15, `VNBOBO_MAX_WORKERS=4`):
`npm run typecheck` **29/29 configurações ok**; `npm test` (1.714 s): **571 arquivos — 567 verdes, 3 pulados, 1
vermelho; 7.807 testes — 7.782 verdes, 22 pulados, 2 todo, 1 vermelho**. O vermelho era consequência da ligação dos
saves: `player/test/quickmenu` esperava 4 itens no menu rápido e agora há 6 (Gravação e Carga rápidas) — a asserção foi
atualizada e o projeto `player` re-rodado: **33 arquivos / 241 testes verdes**; typecheck e `npm run lint` re-rodados
depois: **ok**. Portanto: verde. Os 2 vermelhos que o fechamento dos Efeitos Artísticos tinha deixado para a F8-B
(`conformidade` e `e2e-system`) estão verdes.

**Build** (`npm run build`, 27 s): `packages/{editor,player}/dist` remontados (04h16) com o tema e os saves ligados
(conferido no pacote do player); o jogo de teste usa a engine nova no próximo `vnbobo build`/editor.

**Privacidade:** `tools/privacy` `tree` com as 7 fontes extras: 2.042 arquivos, **classe A bloqueando 0**, classe B
1.176 (nenhuma bloqueando). Busca manual (script fora do repositório que lê os nomes de personagem, capítulos, seções e
variáveis do projeto gerado do jogo de teste só para comparar e imprime contagens) nos 24 arquivos tocados por este
fechamento: **0 termo do jogo** (a única coincidência é uma palavra portuguesa comum que já estava nos documentos).
Checagem de motivos: os exemplos novos usam só o vocabulário sintético do plano (ANA, coreto, `demo.s*`). Logs:
`local/.cache/f8b/ONCALL.pos/*.log` (privados).

### F8 — onda 2b: fechamento (arquiteto de plantão; 28/10/2026)

Tarefas fechadas (cada uma com o seu verificador; resultados nos `CONTRACT.md`): **2b** — F8.04 (título desenhado e
saída), F8.07 (leitura, intensidade, teclado, acessibilidade), F8.08 (volume geral e estado vazio), F8.09 (revisita e
capítulos sem spoiler), F8.15 (conteúdo sensível e avisos de conteúdo); **2-pipeline, continuação** — F8.13b fase 2
(funções de passagem nos caminhos), F8.03a-fix rodada 3 (início real da cena), BUILD (imagens do tema e famílias
diretas no build). Ganchos e pedidos aplicados pelo plantão (nenhum campo do `project.json` mudou):

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-28 | plantão | `runtime/src/dom/game-runtime.ts`, `dom/game.ts` | `transformResolvedSlide(…, opts)` com `quitlessSlide` (capacidades do hospedeiro), `sensitiveContextOf` (registro de cada troca) e o mínimo de opacidade do projeto; `effectAllowed` com o padrão do projeto; `motion: 'reduced'` também por "Reduzir movimento"; `hasSave` na `LogicSession`; os 3 ganchos da `RevisitSession` (`intercept`/`entered`/`halted`); `Game.start` aceita `mode: 'replay'`; `refresh()` da visão depois de `onSlideEntered` quando a passagem mudou; `resume()` reavalia a visão e re-seleciona a escolha que ficou desabilitada | pedidos 1–3 da F8.04, 1/2/4 da F8.07, 1/2 da F8.09, 1 da F8.14, 1 da F8.15 | sem os campos novos, igual; no site o botão desenhado `menu: 'quit'` deixa de montar (antes tocar só retomava) |
| 2026-10-28 | plantão | `player/src/app.ts`, `player/src/screens.ts`, `title/title.ts`, `chapters/chapters.ts` | `seedGameOptions` + `bindHighContrast` depois de carregar o perfil; `ScreensHost.audioChannels?`/`profile?` ligados; `backlogEntries`, `note` e `canReplay` no `shell`; `attachContentWarnings` (com `game`) depois do `game.on`; o tipo `'replay'` no `StartFrom`/`startGame` | pedidos da F8.04, F8.07, F8.08, F8.09, F8.15 | projeto sem áudio passa a mostrar o aviso no lugar das barras (critério da F8.08) |
| 2026-10-28 | plantão | `player/src/style.css` | saíram os contornos `.nvp-themed .nvp-version-pill .nvp-btn` e `.nvp-themed .nvp-chapter` (os donos já usam a variável) | pedido 1 do BUILD; pedido 3 da F8.05 atendido pela F8.09 | mesmo valor |
| 2026-10-28 | plantão | `cli/src/commands/build.ts`, `cli/src/server-preview.ts` | a descrição gerada do site não lista capítulos com `unlockWhen`; a prévia passa `{ sections }` ao `buildFonts` | pedido 4 da F8.09; pedido 3 do BUILD | aditivo |
| 2026-10-28 | plantão | `screenplay/src/{extension,scene}.ts`, `directives/vitrine/{attributes,stage}.ts` | `StageItem.offsetY` (pt): o `dy=` sobrevive à troca de expressão na vaga | pedido 4 da F8.03d / item 2 da rodada 3 | tipo interno do compilador; não é campo do `project.json` (nenhuma validação nem migração) |
| 2026-10-28 | plantão | testes: `runtime/test/{dom-f8-s0-window,dom-f8-title,dom-f8-revisit}`, `player/test/{title-f8,warnings-f8,g7,w18,e2e-w18,e2e-f8-sensitive}`, `editor/e2e/W19-editor-final.ts` | as asserções que descreviam o jogo ANTES da ligação passam a descrever o jogo ligado (revisita entra; "Sair" some sem a capacidade; barras de volume só com áudio — faixa sintética nos testes da barra; caixa de aviso fechada antes da foto; "Voltar à tela de título" nos 3 capítulos) | consequência das ligações (pedido 5 da F8.04 ao editor) | só testes |

**Decisão:** o contorno `pendingPassage` (F8.14) fica: o slide novo aparece na transição antes do `commitEntry`; o
`refresh()` pedido cobre os limites conhecidos dele. **Adiados para a F9** (motivo no `runtime/CONTRACT.md`): confirmar
o Novo jogo com progresso no título desenhado; vibração no início real do grupo; `flag(id)` com o `default` no
avaliador; refazer o slide ao trocar a opção sensível e o `Game.hold`; miniatura/mundo sem a imagem sensível.

**Testes novos do plantão:** `runtime/test/dom-f8-oncall-2b` (voltar do Salvar reavalia `hasSave()` e re-seleciona a
escolha desabilitada — prova por mutação; troca sensível registrada; `times()` do próprio slide depois da entrada),
`player/test/e2e-f8-oncall-2b` (integração no Edge, build de produção, projeto SINTÉTICO — roteiro na seção F8 do
`player/CONTRACT.md`), `screenplay/test/vitrine-atributos` ("a troca de expressão mantém o dy=", prova por mutação),
`cli/test/commands` (descrição sem capítulo bloqueado).

**Portão GLOBAL** (28/10, ~07h15–07h45, `--maxWorkers=4`): `npm run typecheck` **29/29 configurações ok**; `npm test`
(1.633 s): **596 arquivos — 593 verdes, 3 pulados; 7.991 testes — 7.967 verdes, 22 pulados, 2 todo; 0 vermelho**;
`npm run lint` **ok**. **Build** (`npm run build`): `packages/{editor,player}/dist` remontados às 07h47 com os ganchos
ligados (o aviso de conteúdo conferido no pacote do player).

**Privacidade:** `tools/privacy` `tree` (7 fontes extras): 2.071 arquivos, **classe A bloqueando 0**, classe B 1.177
(nenhuma bloqueando; nenhuma nas linhas novas). Busca manual (script em `local/`, lê os títulos, seções, personagens,
variáveis e opções do projeto do jogo de teste e o elenco, só imprime contagens) nas linhas acrescentadas e nos arquivos
novos da árvore: só palavras portuguesas comuns; a única coincidência de nome no meu teste novo ("praça") foi trocada.
Checagem de motivos: os exemplos novos usam só mecânica genérica (título, aviso, Auto, revisita).

### F8 — onda 3 e fechamento da F8 (arquiteto de plantão; 28/10/2026)

Tarefas fechadas na onda 3: **F8.10** (pacote Windows do jogo — `vnbobo export --windows`; verificação + correção final:
a espera pelo banco dos saves solto antes de reabrir) e **F8.AC** (aceitação: projeto SINTÉTICO, roteiros (1)–(10),
verificação + correção final). **F8.03c** (opcional) fica ABERTA. O plantão consertou o que as duas pediram:

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-28 | plantão | `runtime/src/dom/game-runtime.ts` | escolhas da SOBREPOSIÇÃO da pausa no teclado (`onAction` sem o `!run.overlay`; `initChoices` no `openOverlay`) | AC (10): a pausa desenhada não andava pelo teclado | a pausa desenhada ganha seleção inicial e ↑/↓/Enter; sem `choices`, igual |
| 2026-10-28 | plantão | `runtime/src/dom/{game,game-runtime}.ts` | `GameEvent` novo `saveLoaded { slot, save }`: a AÇÃO `load` (slot ou `latest`) avisa antes de entrar | AC (2): o Continuar do título desenhado vinha com 1 fala no Histórico | aditivo (membro novo da união; quem faz `switch` com `default` não muda) |
| 2026-10-28 | plantão | `runtime/src/dom/storage.ts`, `core/config.ts` | IndexedDB: `UnknownError` ao abrir tenta de novo (`idbOpenRetries` 5 × `idbOpenRetryMs` 500) | pedido da F8.10 (rede de segurança) | só o caso de erro muda |
| 2026-10-28 | plantão | `player/src/{app,backlog,quickmenu}.ts`, `chapters/chapters.ts`, `saves/slots.ts` | foco inicial em Capítulos e Salvar/Carregar; foco de volta (≡ do menu rápido, Histórico, cadeia de telas do `trackSub`); Esc numa tela por cima do jogo = o Voltar dela; a pausa desenhada tira o foco de um controle do player; `saveLoaded` → `vn.reset()` + `afterLoad`; `deps.host ?? packageHost(doc)` | AC (10)/(2); pedido 1 da F8.10 | Esc numa tela aberta da pausa volta à PAUSA (antes, ao jogo) |
| 2026-10-28 | plantão | `screenplay/src/build.ts` | o fim da última cena de um capítulo `story` emite `completeChapter` | pedido da AC (F8.03a-fix): `unlockWhen: completed(…)` nunca abria num projeto gerado | muda só o `tapActions` do último slide de cada capítulo de história (IDs iguais) |
| 2026-10-28 | plantão | `cli/package.json`, `package-lock.json` | `fflate` 0.8.3 declarado na CLI (já resolvido pela raiz) | herdado da F8.10 | mesma versão, nada instalado |
| 2026-10-28 | plantão | testes: `player/test/e2e-f8-ac-roteiros` (`KNOWN_DEFECTS` VAZIO; Salvar/Carregar abertos pelo teclado; o foco do menu rápido volta ao ≡; esperas de 1 quadro), `player/test/e2e-f8-theme` (espera o aviso passageiro sumir antes do print) | os 8 defeitos consertados; um intermitente achado no portão | só testes |

**Testes novos:** `runtime/test/dom-f8-close` (4), `player/test/f8-close-focus` (4), `screenplay/test/fix-fim-capitulo` (1).
**Aceitação ESTRITA** (`VNBOBO_AC_STRICT=1`, Edge, build de produção): `e2e-f8-ac-roteiros` (1)(2)(3)(4)(6) e (10)
verdes — (2) Histórico 60/60/60 (antes, pelo Continuar, 1); (10) Capítulos/Salvar/Carregar com foco inicial, foco de
volta no ≡ depois da gravação rápida e do Histórico, Esc no Carregar volta à pausa com a seleção no lugar, ↓ anda na
pausa desenhada. `cli/test/f8-ac-pacote` (7): abrir mediana 1.531 ms (3 perfis novos; limite 5 s cumprido); logo
depois do X 4.452 ms; `windows-edge` (F8.10) verde. Roteiro do editor `editor/e2e/W19-editor-final.ts` (ajustado na
2b, não tinha rodado): **12/12 ok**, 0 erro de console/HTTP.

**Para a F9 (com motivo):** a sintaxe nova do ROTEIRO pedida pela AC — ação `resume`, "tela de menu" (sem
tocar-em-qualquer-lugar e com `choices`), campos para `titleSlide`/`contentWarning`/`sensitive`, `@escolha` ≥ 66 pt,
pausa única compartilhada sem aviso — é desenho de linguagem com conversor, não conserto (hoje: `patches/editor.json`,
como a aceitação faz); `flow.tapAnywhereMenu` com falsos positivos nos slides que herdam de trecho com `@alvo`
(verify); a ocupação do cache de pré-carga num gancho de teste (diagnóstico). **Dívidas:** `cli/test/roteiro-tremor-edge`
instável sob carga (dono do `vnbobo roteiro`); medir a F8.02 (3,0 s) e o pacote com a máquina PARADA (Erick).

**Portão GLOBAL** (28/10, 14h03–15h15, `--maxWorkers=4`, máquina disputada — o editor do Erick aberto): `npm run
typecheck` **29/29 ok**; `npm test` (4.339 s): **606 arquivos — 595 verdes, 3 pulados, 8 vermelhos; 8.040 testes —
8.004 verdes, 22 pulados, 2 todo, 12 vermelhos**, todos de tempo sob carga (orçamentos ms/MP dos efeitos e o
`variant` do `assets`, os do Edge da CLI e do player); **rodados sozinhos logo depois, os 8 arquivos ficaram verdes**
(6 arquivos/288 testes; `e2e-vn` 13/13; `e2e-f8-theme` 3/3 depois de esperar o aviso passageiro — o único
intermitente com causa no próprio teste); `npm run lint` **ok**. **Build** (`npm run build`): `packages/{player,editor}/dist`
remontados às 15h33 (o `saveLoaded` e o hospedeiro do pacote conferidos no bundle do player).

**Privacidade:** `tools/privacy` `tree` (7 fontes extras): 2.121 arquivos, **classe A bloqueando 0**, classe B 1.183
(nenhuma bloqueando). Busca manual nos arquivos novos/mudados do plantão: só termos genéricos da engine e textos
INVENTADOS; nenhum nome, cena, contagem ou motivo do jogo de teste (que não foi aberto nesta onda). O projeto de
aceitação mora em `local/.cache/f8-aceitacao/` (fora de `local/projects/`, que o dicionário lê como jogo privado —
PLANO_F8 §3 e §F8.AC corrigidos).

**Propostas da §7 do PLANO_F8 para o Erick** (só ele altera): `docs/DECISOES.md` — as 13 decisões menores da §5;
`CLAUDE.md` — "projetos de jogo que moram fora do repositório: nada deles entra aqui; agentes da engine não escrevem na
pasta do jogo" (e, do fechamento: "projeto sintético de teste nunca em `local/projects/`").

### F8 — depois do fechamento: PE14 e F8.03c (arquiteto de plantão e do editor; 29/10/2026)

Duas tarefas depois do fechamento da F8, ambas verificadas: **PE14** (`aoTerminar` no `roteiro.json`, capítulo e topo:
`titulo` | `proximo` | ID — o fim do capítulo story emite `[completeChapter, goto <início do destino>]`; sem a chave,
nada muda; `docs/ROTEIRO.md` §9.1/§13, `packages/screenplay/CONTRACT.md`) e **F8.03c** (Arquivo › Atualizar do
roteiro no editor: a rota `dev/screenplay-route.ts` chama o MESMO núcleo da CLI sobre a pasta aberta e reaplica
`patches/editor.json`; `packages/editor/CONTRACT.md`). O plantão ligou o que as duas pediram:

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-29 | plantão | `cli/package.json` (`exports` `./screenplay`), `cli/src/screenplay/index.ts` (novo barril) | `@vnbobo/cli/screenplay`: `generateFromScreenplay`, `diagnosticLines`, `violationLine`, `RoteiroUsageError`, `acquireFolderLock`, `LOCK_FILE`, `readMark`, `editorState`, `MARK_FILE`, `CliError` (+ tipos); a rota e os testes do editor importam por ele | pedido 1 da F8.03c: o editor importava o fonte da CLI por caminho relativo; o barril `.` puxaria a CLI inteira para o servidor do portátil | aditivo |
| 2026-10-29 | arquiteto do editor | `editor/dev/project-server.ts`, `src/io/dev-source.ts`, `src/app/backstage/{Backstage,Forms}.tsx`, `src/screenplay/generated.ts` (novo) | `ProjectSummary.generated` (marca `.vnbobo-roteiro.json` na raiz `local`); cartão "gerado do roteiro, em migração"; Informações com o texto do GERADO; uma consulta do estado do roteiro por projeto aberto, compartilhada | pedido 2 da F8.03c: o gerado aparecia com o texto do importado | aditivo (campo opcional) |
| 2026-10-29 | arquiteto do editor | `src/app/backstage/pages.ts`, `Backstage.tsx`, `App.tsx`, `src/screenplay/{commands.ts,screenplay.backstage.tsx,screenplay.status.tsx}`, `src/commands-ui/screenplay.commands.ts` | ponto do Arquivo: `BackstagePageDef.when?(env)` (`boolean` ou `Promise`; escondida até responder) e `requestBackstagePage`/`onBackstageRequest` (um comando abre o Arquivo numa página); "Atualizar do roteiro" só em projeto gerado; comando `file.screenplayUpdate` (Pesquisar comandos, Acesso Rápido) | pedido 3 da F8.03c | aditivo (sem `when`, igual) |
| 2026-10-29 | plantão | `runtime/src/dom/game-runtime.ts` | o `completeChapter` seguido de uma entrada em OUTRO capítulo (o fim que encadeia por `goto`) apaga o automático do capítulo concluído (`forgetFinishedAutosave`, como o `endShow` do fim); nada na revisita, ao carregar ou num estado novo | pedido do PE14: a tela Capítulos oferecia "Continuar" num capítulo concluído (vale também para o encadeamento do editor W19) | muda só o fim que encadeia; o resto, igual |
| 2026-10-29 | arquiteto do editor | `editor/launcher/main.ts` (`measureOpenInEdge`) | só a saída COM ERRO do processo aberto encerra a espera; saída 0 = o Edge 156 se reabrindo noutro processo (o `DevToolsActivePort` vem depois; os processos do perfil continuam encerrados no fim) | `launcher-medir` falhava até sozinho ("o Edge fechou antes de abrir a página") — achado da verificação da F8.03c | só o caso do Edge que se reabre |
| 2026-10-29 | plantão | `packages/editor/CONTRACT.md` (prettier no arquivo inteiro), `packages/screenplay/CONTRACT.md` (uma frase de exemplo tirada) | formatação das tabelas antigas; o exemplo da linha do PE14 casava com a lista privada (classe A) | o portão de quem põe o CONTRACT nos `--paths` ficava vermelho; privacidade | só texto |
| 2026-10-29 | plantão | testes: `editor/test/screenplay-wiring.test.tsx` (novo, 4), `screenplay-route.test.ts` (+1, a lista marca o gerado), `screenplay-edge.test.ts` (cartão, Informações, a página na coluna, Atualizar pela Pesquisar comandos), `cli/test/roteiro-ao-terminar.test.ts` (o automático do cap1 sai), `player/test/e2e-f8-ao-terminar.test.ts` (novo, Edge, portas 6150–6159) | — | — | só testes |

**e2e no Edge (build de produção, projetos SINTÉTICOS):** editor (`VNBOBO_E2E_EDGE=1`, porta 6410): cartão "gerado do
roteiro, em migração", barra "Gerado do roteiro · em migração", Informações com o texto do gerado, a página na coluna;
mover a ANA (x 140 → 150) → editar o `.vnr` → "Atualizar do roteiro" digitado na Pesquisar comandos → recarregado em
**1,0 s** com a fala nova, sem a velha, x 150 e o MESMO ID; a CLI depois não muda nenhum dos 7 arquivos; trava →
"O roteiro está sendo gerado agora" (3,4 s); 44/44 px; 0 problema. Player (`e2e-f8-ao-terminar`): Novo jogo → fim do
cap1 → "Dois começa." em **0,8 s**, 0 `halt`, a tela de título nunca apareceu; no fim do cap2 volta ao título; em
Capítulos os dois abertos e NENHUM "Continuar" (sem o conserto do runtime, o do cap1 aparece — conferido).

**Portões:** `runtime` OK (57 arquivos, 633 testes); `cli` 363 verdes e 1 vermelho (de 365) — `review-sheet-edge`, PNG de duas
execuções sob carga, verde sozinho (6 + 1 pulado); `editor` 2.755 verdes e 1 vermelho (de 2.757) — `launcher-medir`, consertado acima e verde
sozinho (7/7); prettier ok nos caminhos. `npm run typecheck` **29/29 ok**; `npm run lint` **ok**. O `npm test` GLOBAL
fica para a máquina parada. **Build:** `packages/{player,editor}/dist` remontados (05h37). **Parte app do portátil:**
**2.760.912 B** ≤ 3 MB (web 1.971.805, servidor 531.859, player 254.311; 0 pedaço do roteiro no navegador).
**Privacidade:** `tools/privacy` `tree`: 2.137 arquivos, **classe A bloqueando 0** (1 antes do conserto do exemplo),
classe B 1.183.

**Pendente (com dono):** F8.03a — a marca guardar os IDs gerados (ou um hash) para recusar estrutura mudada no editor
JUNTO de um ajuste (hoje a conferência é pulada e a estrutura some calada; pedido 4 da F8.03c). Opcional do PE14: nota
quando `aoTerminar` aponta para um launcher ou para o próprio capítulo.

### Depois da F8: guarda de estrutura e pedidos do jogo de teste (PE15–PE21) (arquiteto de plantão; 29/10/2026)

Três frentes, todas verificadas: a **guarda de estrutura** do gerador (o pendente acima: a marca guarda os IDs; dono
F8.03a, `packages/cli/CONTRACT.md`), o **lote A do compilador** (PE14-nota, PE15, PE17–PE21 — ROTEIRO **v0.4**;
`packages/screenplay/CONTRACT.md`) e o **PE16** no player (`packages/runtime/CONTRACT.md`). **Nenhum campo novo no
formato** (`packages/format/**` intocado): o PE18 usa o gancho `placeMenu` que o gerador já tinha; o PE20 usa
`effects.softEdge`; o PE15 usa `line.anchor`, que já podia apontar para qualquer objeto. O plantão ligou:

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-29 | dono F8.03a | `cli/src/screenplay/structure.ts` (novo), `mark.ts`, `generate.ts` (2 edições) | marca `.vnbobo-roteiro.json` ganha, no fim, `estrutura` (por arquivo de seção, os IDs de slide e de objeto ordenados, separados por espaço; formato continua `vnbobo-roteiro/1`); `checkOverwrite(…, next)`: com os patches MUDADOS e sem `--force`, relê só as seções com SHA diferente da marca e recusa "incluído no editor" (no disco, fora da marca e da geração nova) / "apagado no editor" (na marca e na geração nova, fora do disco) — código 1, nada gravado, até 10 linhas (slides primeiro, "… e mais N") e o que fazer | pedido 4 da F8.03c: o slide/objeto incluído ou apagado no editor JUNTO de um ajuste sumia calado na regeneração | sim: bytes do projeto e IDs iguais (34 de 36 arquivos iguais byte a byte à CLI de `b1e03f2`; diferem a marca e o `uid` aleatório do `editor.json`); marca antiga sem `estrutura` = guarda pulada uma vez |
| 2026-10-29 | plantão | `cli/src/screenplay/index.ts` (barril) | exporta `STRUCTURE_REFUSAL` (a frase da recusa) | pedido opcional da guarda: o editor classificava por regex no trecho da mensagem | aditivo |
| 2026-10-29 | arquiteto do editor / plantão | `editor/src/screenplay/protocol.ts`, `editor/dev/screenplay-route.ts` | código de recusa `structure-changed` ("Há slides ou objetos incluídos ou apagados aqui", sem jargão); a rota classifica por `STRUCTURE_REFUSAL`; os detalhes são as linhas da CLI sem a do `--force` | a mesma recusa no Arquivo › Atualizar do roteiro | aditivo (código novo) |
| 2026-10-29 | dono do screenplay | `screenplay/src/{scene,build,data,constants}.ts`, `directives/vitrine/attributes.ts` | ROTEIRO v0.4 (marca `"versao": 5`): PE15 `ancora=<instância>` de `@objeto imagem/texto`/`@fx`; PE17 erro `roteiro.instancia`; PE18 `@escolha faixa=`; PE19 aviso `roteiro.camada`; PE20 `palco*.json > bustos > esfumar` (`softEdge`); PE21 sem o respiro de `@expr` antes do `@junta` (aviso `roteiro.semEfeito`); nota `roteiro.aoTerminar` (próprio capítulo/launcher). Correção final: a "1ª declaração" é a do 1º SLIDE do trecho que mostra a identidade | pedidos do jogo de teste | **correções declaradas** no ROTEIRO §13 (PE15, PE17, PE21); o resto, sem usar = mesmos bytes |
| 2026-10-29 | plantão (ligação do PE16) | `runtime/src/dom/choice-targets.ts` (novo), `game-runtime.ts` (1 import + a chamada no `mount`) | no modo player, projeto NÃO importado: as opções de `Slide.choices` ganham altura de toque ≥ 44 px na escala do host, reempilhadas mantendo ordem, vãos e centro, dentro do palco e fora das caixas de texto; nada a fazer = o MESMO `Slide` | pedido PE16 (menu de escolha a 19,5–34,7 px no celular) | sim: bytes do projeto gerado inalterados; PC 1280×720 idêntico; importados intocados |
| 2026-10-29 | plantão | `docs/ROTEIRO.md` (§4, §6, §9.1, §9.4, §10.1, §10.3, §11.2, §11.3, §13), `ROTEIRO_VITRINE.md` (§8.3, §13), `COMO_USAR.md`, `EDITOR.md` §8.4, `ROADMAP.md` | o texto da guarda no §11.3 (o da seção do `packages/cli/CONTRACT.md`) e as linhas do histórico v0.4; para quem não programa: o que a recusa de estrutura quer dizer e o que fazer, balão num figurante, faixa do menu, borda do retrato | documentação | só texto |

**Medido.** Guarda: marca de 3.708 → 8.875 bytes no roteiro sintético de conformidade (10 seções, 53 slides, 43
objetos); gerar 572 × 306 ms, regenerar 139 × 114 ms (ruído da máquina). Compilador (HEAD × novo, só leitura):
conformidade e aceitação **byte a byte iguais** e 0 diagnóstico novo; pastas adaptadas do jogo de teste (fora do
repositório) iguais salvo a única fala de balão ancorada numa multidão (`line.anchor`, o pedido). PE16 no Edge (build
de produção, projeto SINTÉTICO): 800×360 e 640×360 34,7 → 44,1 px; 360×640 19,5 → 44,0 px; 1280×720 inalterado;
16/16 toques em cada viewport, 0 erro.

**Portões** (máquina CARREGADA pela outra frente — ~110 processos do Edge): `screenplay` OK (22 arquivos, 215
testes); `runtime` 58 arquivos, 647 verdes (5 pulados), prettier ok nos `.ts` (o `CONTRACT.md` do runtime já não
passava no prettier em `b1e03f2` — a tabela antiga "Pedido | O que mudou | Prova"; não reformatado, regra de não
reescrever `.md` inteiro); `cli` 365 verdes e 7 vermelhos de 373, todos por TEMPO e verdes sozinhos (`build-f7` 25,
`dir-engine` 7, `f8-ac-pacote` 1, `roteiro-escala` 1, `windows-edge` 3, `review-sheet-edge` 6 + 1 pulado na 2ª
rodada sozinho); `editor` 2.756 de 2.757 — `format-ui` por tempo, verde sozinho (4/4); prettier ok nos caminhos.
`npm run typecheck` **29/29 ok**; `npm run lint` **ok**. O `npm test` GLOBAL fica para a máquina parada. **Build:**
`packages/{player,editor}/dist` remontados (09h18). **Parte app do portátil:** **2.765.980 B** ≤ 3 MB (web 1.973.018,
servidor 534.609, player 255.416, outros 2.937; 0 pedaço do roteiro no navegador). **Privacidade:** `tools/privacy`
`tree`: 2.143 arquivos, **classe A bloqueando 0**, classe B 1.183.

**Pendente (com dono):** (1) a guarda cobre só os arquivos de seção — não os objetos do slide-base/layout no
`project.json` nem seções inteiras criadas no editor; com patches iguais, a mudança de estrutura cai na recusa antiga
("mudou: …"), sem a lista de IDs (dono F8.03a). (2) PE16: a escala é lida na montagem — girar/redimensionar com o
menu aberto só refaz o menu no próximo slide; os botões do TÍTULO DESENHADO (`ui: true`, `@botao`) ficam a 28,3 px a
360×640 (PC em janela em pé) — estender `choiceTargetSlide` a objetos `ui` com clique é opcional (runtime + dono do
screenplay). (3) O jogo de teste real não foi remedido com a correção final do PE17/PE19 (fora do repositório; a
mudança só afeta redeclaração antes do 1º slide, que agora volta a ser como na v0.3).

### Depois da F8: pedidos do lote B do jogo de teste (PE22–PE24) e o menu de escolha (arquiteto de plantão; 29/10/2026)

Três frentes, todas verificadas: **PE22** no compilador (ROTEIRO **v0.5**, `packages/screenplay/CONTRACT.md`),
**PE24** na publicação de projeto gerado (`packages/cli/CONTRACT.md`) e **PE23** + o limite do PE16 no player
(`packages/runtime/CONTRACT.md`). **Nenhum campo novo no formato** (`packages/format/**` intocado: o PE22 usa
`Chapter.contentWarning`, que já existia desde a F8.15). O plantão ligou:

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-29 | dono do screenplay | `screenplay/src/config-keys.ts` (novo), `data.ts`, `build.ts`, `compile.ts`, `constants.ts`, `features.ts`, `types.ts` | ROTEIRO v0.5 (marca `"versao": 6`): `capitulos[].contentWarning` → `Chapter.contentWarning` (aviso `roteiro.contentWarning` se vazio/tipo errado; vale num `launcher`; formato sem o campo = nota `roteiro.f8`); aviso `roteiro.chave` de chave desconhecida (topo, `projeto`, `arquivos`, cada capítulo; "quis dizer" por Damerau até 1/2 erros; `_`/`$` no começo = comentário) | PE22: a chave era ignorada calada e o aviso de conteúdo nunca aparecia num jogo do roteiro | sim: sem usar, os MESMOS bytes e IDs (conformidade 53 slides e aceitação 1.055 slides iguais byte a byte); diagnóstico novo só para chave fora da §9.1 |
| 2026-10-29 | dono F8.03a (cli) | `cli/src/screenplay/patch-status.ts` (novo, folha), `mark.ts`, `generate.ts`, `config.ts` | marca ganha `situacaoPatches` (só com patch próprio em `patches/`); `checkPublishable` confere projeto GERADO pela marca (patch igual e `applied` = publica; novo/alterado → "gere de novo"; não aplicado → bloqueia com o motivo); importados como antes | PE24: projeto gerado com patch próprio era recusado ("reimporte") | **correção declarada** (ROTEIRO §11.3, histórico v0.5); marca sem patch próprio igual byte a byte |
| 2026-10-29 | plantão (pedido da cli) | `editor/dev/publish-route.ts` (`friendlyBlocker`), `editor/test/publish-route.test.ts` | o motivo amigável do bloqueio de projeto gerado diz "gerado de novo a partir do roteiro (Arquivo › Atualizar do roteiro)", não "importado de novo" | o texto falava só de importação | só texto (importados iguais) |
| 2026-10-29 | dono do runtime | `runtime/src/dom/choice-targets.ts`, `game-runtime.ts` | PE23: só as opções VISÍVEIS são empilhadas (mesma ordem, vãos, centradas onde a pilha inteira estava, piso de 44 px sobre as visíveis); `ChoiceRefit` refaz o menu MONTADO sem remontar em variável trocada, `show`/`hide` e `resize`/`visualViewport`; `choiceFitApplies`: slide com ID do PowerPoint (sldId em dígitos) fica intacto | PE23 (buraco da opção escondida) + limite do PE16 (giro com o menu aberto); defeito achado: o `build` tira `Project.import` e o jogo PUBLICADO ajustava menus importados | **correção declarada** do PE16 (ROTEIRO histórico v0.5); bytes do projeto inalterados; PC 1280×720 idêntico |
| 2026-10-29 | plantão (pedido do runtime) | `render/src/index.ts` (`ObjectHandle.setSize`), `render/src/node.ts`, `render/test/render.test.ts`; teste do jogo em `runtime/test/dom-choice-targets.test.ts` | `setSize(w, h)`: troca `object` por cópia com a caixa nova e refaz caixa, geometria, pintura, texto e o reajuste da fala (grupo/medida inválida/igual = nada); o `ChoiceRefit` passa a refazer as ALTURAS ao girar/redimensionar | sem ele a arte das opções ficava com a altura da montagem (só o alvo do toque crescia) | aditivo no render; nada muda sem o reajuste |
| 2026-10-29 | plantão | — | **não feito (decisão):** manter um `import` vazio no projeto publicado (`cli` `publishedProject`) | pedido opcional do runtime | mudaria os bytes de todo jogo importado publicado e criaria um marcador que o formato não define; o contorno pelo sldId basta |
| 2026-10-29 | plantão | `docs/ROTEIRO.md` (§11.2, §11.3, histórico v0.5 + PE24/PE23), `COMO_USAR.md` §8.1, `EDITOR.md` §8.4, `ROADMAP.md` | texto do PE24 (o do `packages/cli/CONTRACT.md`) e linha do histórico com as correções declaradas; para quem não programa: aviso de conteúdo, "chave desconhecida — quis dizer", publicar com `patches/` e "gere de novo", menu sem buracos e o giro do celular (o §9.1 do PE22 foi escrito pela tarefa AVISO) | documentação | só texto |

**Medido.** PE22 (HEAD × novo, só leitura): conformidade (53 slides) e aceitação (1.055 slides) **byte a byte iguais**
(projeto, seções e travas), diagnósticos 25 = 25 e 2 = 2; Edge (build de produção, projeto SINTÉTICO): caixa "Aviso
de conteúdo" só ao entrar no cap2, "Continuar" 103 × 44 px, 0 erro. PE24 (repro sintético): antes `publish.blocked`;
depois `blocked: false` e `build` código 0; patch editado → bloqueia com "gere de novo"; alvo inexistente → avisa na
geração e bloqueia; sem patch → marca com as chaves de antes. PE23: toque do título ≥ 44 px em 800×360/640×360
(54,5 px) e 1280×720 (108,5 px); a 360×640 (janela em pé de PC, mouse) 41/44/41 px — limitado pela grade 2×2, não
corrigido (pendente abaixo).

**Portões** (máquina CARREGADA pela outra frente): `render` 7 arquivos / 91 testes; `runtime` 57 arquivos (1
pulado) / 656 testes (5 pulados); `screenplay` 23 / 223; `editor` 249 (1 pulado) / 2.757 (1 pulado); `cli` 375 de 377
— os 2 vermelhos (`roteiro-integrar` "leitor ao MESMO tempo", contagem de leituras na janela de tempo; `windows-edge`
"Sair do título") por TEMPO, verdes sozinhos (8/8); prettier ok em todos os caminhos de código. `npm run typecheck`
**29/29 ok**; `npm run lint` **ok**. O `npm test` GLOBAL fica para a máquina parada. **Build:**
`packages/{player,editor}/dist` remontados (32 s). **Parte app do portátil:** **2.770.621 B** ≤ 3 MB (web 1.973.921,
servidor 537.301, player 256.462, outros 2.937; 0 pedaço do roteiro no navegador). **Privacidade:** `tools/privacy`
`tree`: 2.147 arquivos, **classe A bloqueando 0**, classe B 1.183.

**Pendente (com dono):** (1) toque do título desenhado a 360×640 em janela em pé de PC: 41 px (a grade 2×2 limita a
38,5 px entre linhas) — estender o ajuste a objetos `ui` com clique é opcional (runtime + dono do screenplay). (2) Um
projeto gerado ANTES do PE24 com patch próprio precisa de uma geração para publicar ("sem registro na marca"). (3) A
dica "gere de novo" diz `<pasta-do-roteiro>` (a marca não guarda a pasta do roteiro; dono F8.03a). (4) O `setSize`
descarta a imagem pronta do PowerPoint do nó redimensionado (só acontece em projeto não importado, que não a tem).

### Depois da F8: pedidos das telas desenhadas e do jogador (PE25–PE37) (arquiteto de plantão, S0; 30/10/2026)

Desenho, formato e divisão de donos dos pedidos PE25–PE37 do jogo de teste (fora do repositório; lidos como DADOS — os
repros abaixo foram reescritos com nomes SINTÉTICOS). Base: `fb4b3dd` (ROTEIRO v0.5), árvore limpa. Cinco trilhas
depois deste S0: **COMP1** e **COMP2** (compilador, uma depois da outra nos mesmos arquivos), **PLAYER**, **RUNTIME** e
**RENDER** (estas três em paralelo com a COMP1).

**Confirmado no código (repro sintético, compilador de `fb4b3dd`, só leitura):**

| Pedido | Repro sintético | Resultado medido | Onde mora |
|---|---|---|---|
| PE25 | `> antes` / `#r` / `@se flag("a")` / `@flag b` / `@fim` / `@flag c` / `> texto` | `onEnter` de "texto" = `[setFlag b, setFlag c]` — o `setFlag b` SEM a condição (o toque de "antes" faz `if flag("a") → next / senão next`, vazio) | `screenplay/src/build.ts`: `preludeOf` e o prelúdio do slide (`for (q = pc - 1; … op === 'act'; q--)`) atravessam o alvo do `if` (`elseAt`) |
| PE26 | página `@objeto texto` + 2 `@botao` + `@clique` | `advance: { onClick: false, tapAnywhere: true, tapActions: [next] }` — não há sintaxe para desligar o toque | `build.ts` (passo sem caixa) |
| PE28 | `@botao "X" acao=retomar` | erro `roteiro.botao` "desconhecida" (o formato já tem `resume`) | `build.ts#buttonActions` |
| PE30 | capítulo `cap1` com `um`, `dois`, `tres`; `acao=revisitar:um` | `startChapter { mode: replay, at: <1º slide de um> }` sem alcance: a revisita segue a história | `build.ts#buttonActions`; `runtime/src/dom/revisit.ts` |
| PE31 | `acao=menu:salvar_rapido` / `menu:carregar_rapido` | erro `roteiro.botao` "menu desconhecido"; `menu:titulo`/`novo_jogo` sem pergunta | `build.ts` (`BUTTON_MENUS`); `runtime/src/core/actions.ts` |
| PE34 | `#i` → `ir:#p2`; `#p2` → `ir:#i`; `voltar` | `voltar` = `lastViewed`; `chamar:…`/`retornar` = erro "desconhecida" | `build.ts#buttonActions` |
| PE27 | `roteiro.json` com `titulo`, `player.idleHintMs` | 3 avisos `roteiro.chave`; `titleSlide` e `idleHintMs` ausentes no projeto | `screenplay/src/{config-keys,data,compile}.ts` |
| PE35 | `cap1.pausa` = cena de um `launcher` | `pauseSlide` gravado; integridade: aviso "slide de pausa … está em outro capítulo" | `format/src/validate/integrity.ts` (CORRIGIDO neste S0) |
| PE36 | (lido) `title/title.ts`, `app.ts#updatePauseButton`, `quickmenu.ts`, `saves/wire.ts` | Esc no título desenhado já não abre a pausa; o ❚❚ e o ≡ aparecem em todo slide `game` (inclusive o `titleSlide`); a gravação não olha o slide | `player/src/{app,quickmenu}.ts`, `player/src/saves/**`, `runtime/src/dom/saves.ts` |
| PE37 | (lido) `runtime/src/dom/choice-targets.ts` | o piso de 44 px vale só para `Slide.choices`; objetos `ui` com `on.click` ficam no tamanho da arte (~28 px a 360×640 — a pendência do PE23) | `runtime/src/dom/choice-targets.ts` |
| PE32 | (lido) `render/src/node.ts#speechTarget` | a escala do jogador só vale para `text.role` `dialogue`/`speaker` | `render/src/{node,slide}.ts` |
| PE33 | (lido) `choice-targets.ts` | visíveis sempre centradas onde a pilha inteira estava | `choice-targets.ts`; `screenplay` (`@escolha faixa=`) |
| PE29 | (lido) `format/src/resolve.ts#withImage` | a vaga `portrait` troca só o asset e estica (`crop` sai) | `format/src/resolve.ts` (encaixe feito neste S0); layouts padrão do `screenplay` |

**Formato (feito neste S0 — todos OPCIONAIS; ausentes = hoje; nada que um importado grava muda; FORMATO §8.3):**
`ReturnAction.else` (PE34), `MenuAction.confirm` e `NewGameAction.confirm` (PE31), `StartChapterAction.until` e
`PlayerSettings.replayUntil` (PE30), `ChoiceMenu.align` (PE33), `TextBody.readingScale` (PE32), `LayoutSlot.fit`,
`AssetEntry.focus` e `ResolveContext.assets` + `portraitFitCrop` e o encaixe no resolvedor (PE29); integridade: pausa
de capítulo `launcher` sem aviso (PE35), `fit` fora da vaga `portrait` = aviso. No runtime, só o TIPO do gancho
`GameUi.confirm(req: ConfirmRequest, signal?)` em `runtime/src/dom/game.ts` (plantão), para PLAYER e RUNTIME
trabalharem em paralelo. **Escolha do PE30:** o ALCANCE (`until`) e não a função `replaying()` — resolve o caso sem a
dedução do jogo, cobre a revisita aberta por botão E a da lista nativa de Capítulos (`replayUntil`), não abre a tabela
`GAME_FUNCTIONS` (paridade do runtime, listas do editor e do Verificar); sem alcance, a F8.09 fica como está.
**Não feito (decisão):** esconder ≡/❚❚ em "slides de sistema" (`kind: 'system'`) — os importados marcam assim título,
menus e game over, e mudariam; só o `titleSlide`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-30 | plantão (S0) | `format/src/types/{actions,project,slide,text}.ts`, `validate/schemas.ts`, `validate/integrity.ts`, `walk.ts` (`childActionLists` + `return`), `resolve.ts` (`portraitFitCrop`, `withPortraitFit`, `ResolveContext.assets`), `test/pos-f8-pe25-37.test.ts` (novo, 8 testes), `docs/FORMATO.md` §8 e §8.3 (nova) | os campos acima | PE29–PE35 | sim: campos opcionais; a mensagem antiga de `at`/`set` sem `replay` mantida (o `until` tem a sua); a fixture f8 valida e resolve igual; screenplay + verify 518 testes verdes sem mudança; ida e volta da F8 no editor verde |
| 2026-10-30 | plantão (S0) | `runtime/src/dom/game.ts` | tipo `ConfirmRequest` e `GameUi.confirm?` (só tipo) | gancho do PE31 para PLAYER e RUNTIME | aditivo, opcional |

#### ROTEIRO v0.6 — o desenho (normativo para COMP1 e COMP2; a COMP2 escreve o `docs/ROTEIRO.md` inteiro)

| Pedido | Sintaxe (ROTEIRO v0.6) | Compila para (formato) | Dono | Critério de aceite medido |
|---|---|---|---|---|
| PE25 (correção, sem sintaxe) | — | o prelúdio do slide (as ações `act` antes dele que viram `onEnter`) PARA no alvo de um desvio: um índice que é `elseAt` de um `if`, `to` de um `jmp` ou um rótulo/alvo de salto nunca é atravessado para trás; as ações antes dele ficam no fluxo de quem chega (dentro do ramo do `if`) | COMP1 | repro do PE25: `onEnter` de "texto" = `[setFlag c]` e o toque de "antes" = `if flag("a") → [setFlag b, next] / senão [next]`; a "família" (ações de ENTRADA de uma página de tela separadas por `@se`/`@fim` antes de `@clique`): cada uma sob a sua condição; conformidade e aceitação: SHA-256 do projeto e das seções antes/depois — iguais, ou cada slide que muda listado e explicado (só o padrão do bug); **correção declarada** no histórico v0.6 |
| PE26 | `@clique botoes` — passo sem caixa que só sai pelos botões (`@clique` sozinho: igual a hoje) | `advance: { onClick: false }` (sem `tapAnywhere`, `tapActions`, `afterMs`) | COMP1 | página com `@botao` + `@clique botoes`: o `advance` acima; `verifyProject` dá 0 `flow.tapAnywhereMenu` nela (antes ≥ 1); sem nenhum `@botao` com ação no passo = aviso `roteiro.semSaida` (arquivo:linha); `@clique` sem argumento: mesmos bytes |
| PE28 | `acao=retomar` | `[{ do: 'resume' }]` | COMP1 (+ COMP2 estende o aviso à pausa do projeto) | o botão compila para `resume`; `acao=voltar` num `@botao` de uma cena usada como `pausa` (do capítulo; com a COMP2, também a do projeto) = aviso `roteiro.voltarNaPausa` ("na pausa, voltar volta um slide do jogo; use acao=retomar") |
| PE34 | `acao=chamar:<alvo>` (alvo como no `ir:` — `#rotulo`, `CENA`, `CENA#rotulo`); `acao=retornar` · `acao=retornar:titulo` · `acao=retornar:<alvo>` | `chamar` = o fluxo do `ir:` com o `goto` final trocado por `{ do: 'call', slide }` (as ações antes dele, e os `if` do caminho, iguais); `retornar` = `{ do: 'return', fallback: 'none' }`; com reserva: `+ else: [{ do: 'menu', menu: 'title' }]` ou `else: <fluxo do ir:<alvo>>` | COMP1 | repro do PE34 (launcher `#a` → `chamar:tela#i`; `#i` ↔ `#p2` por `ir:`; Voltar = `retornar`) compila; `validateProject`/integridade 0 erro; no `verifyProject` nenhum aviso novo de região chamada sem `return`; alvo desconhecido = erro `roteiro.botao` como no `ir:` |
| PE30 (roteiro) | `acao=revisitar:<cena>:cena` · `acao=revisitar:<cena>:capitulo` (`revisitar:<cena>` sozinho: igual a hoje) | `startChapter { mode: 'replay', at, until: 'section' \| 'chapter' }` | COMP1 (o padrão do projeto vem pela chave `jogador` da COMP2) | os três botões compilam como acima; com `granularidade: "capitulo"` o `:cena` vira `until: 'chapter'` com aviso `roteiro.revisita` ("a cena não é uma seção nesta granularidade"); alcance desconhecido = erro `roteiro.botao` |
| PE31 (roteiro) | `acao=menu:salvar_rapido` · `acao=menu:carregar_rapido`; atributo posicional `confirmar` no `@botao` (só com `menu:titulo`, `menu:capitulos`, `novo_jogo`) | `{ do: 'save', slot: 'quick' }` · `{ do: 'load', slot: 'quick' }`; `confirm: true` em `menu`/`newGame` | COMP1 | compila como acima; `confirmar` com outra ação = aviso `roteiro.botao` (ignorado); sem usar = mesmos bytes |
| PE27 | `roteiro.json > "titulo": "<cena>"`; `roteiro.json > "jogador": { … }` — as preferências do player SEM efeito de história, com os nomes do formato (como `variaveis`/`opcoes`): `idleHintMs`, `autoFitSpeech`, `minBoxOpacity`, `saveSlots`, `theme`, `letterboxColor`, `lastChapterEnd`, `replayUntil` | `Project.titleSlide` = o 1º slide da cena (a entrada condicional, §5.3, quando houver); `PlayerSettings.<chave>` sobre os padrões | COMP2 | projeto sintético com as duas chaves: `titleSlide` e `player.idleHintMs` gravados e `validateProject` ok; aviso `roteiro.titulo` (cena desconhecida, fora do projeto gerado ou fora de um `launcher` — vale o que foi escrito, como o `title.notLauncher`); chave fora da lista em `jogador` = `roteiro.chave` com o "quis dizer"; valor inválido = aviso com a mensagem do validador do formato, chave ignorada; sem as chaves: mesmos bytes |
| PE35 | `roteiro.json > "pausa": "<cena>"` no TOPO = a pausa padrão dos capítulos `story` sem `pausa` própria; `"pausa": null` no capítulo = pausa nativa | `Chapter.pauseSlide` | COMP2 (+ o formato, feito: integridade sem aviso para pausa de `launcher`) | 3 capítulos `story` + 1 `launcher` com a cena da pausa: os 3 `pauseSlide` iguais, o `launcher` sem; `verifyProject`: 0 aviso de pausa (antes 3); cena desconhecida = aviso `roteiro.pausa`; o aviso `roteiro.voltarNaPausa` da COMP1 vale também nela |
| PE29 (roteiro) | `palco*.json > "retrato": { "encaixe": "cobrir" \| "conter" }` (ou `true` = `cobrir`; ausente/`false` = sem retrato, como hoje) | os layouts padrão `fala` e `pensamento` ganham a vaga `portrait` (placa com retrato, ao lado do nome, `side` pelo lado do falante) com `fit`; `AssetEntry.focus` SÓ nas imagens usadas como retrato num layout com `cover`: `y` = `olhos`/`altura` do catálogo (sem `olhos`: a regra dos 20 % da arte útil, §10), `x` = o centro da `arteUtil` | COMP2 | projeto sintético com `retrato`: as vagas, `fit` e `focus` gravados; `resolveSlide` (com `project` como contexto) dá `crop` não-nulo e proporção da imagem visível igual à da caixa ±1 %; `COD [sem-retrato]` continua escondendo a vaga; layout próprio do `palco*.json` pode pôr `fit` na vaga (passa direto); sem a chave: mesmos bytes |
| PE32 (roteiro) | `palco*.json > estilos.<nome>.escalaLeitura: true` | `TextBody.readingScale: true` nos `@objeto texto` com esse estilo (não nos `@botao`) | COMP2 | o objeto do estilo tem o campo; os outros não; sem a chave: mesmos bytes |
| PE33 (roteiro) | `@escolha pilha=topo\|centro\|base` e `palco*.json > menu > pilha` (o `@escolha` vence) | `ChoiceMenu.align` = `top`/`center`/`bottom`; com `topo`/`base` a pilha INTEIRA também encosta no alto/pé da faixa (`faixa=`/`posicao=`/`menu`) em vez de centrar nela | COMP2 | menu de 4 opções numa faixa maior que a pilha: o `y` da 1ª opção = topo da faixa com `topo`; `align` gravado; `centro` ou sem a chave: mesmos bytes |
| v0.6 | — | marca `"versao": 7`, `"sintaxe": "ROTEIRO v0.6"` (a COMP1 sobe; a COMP2 continua nela) | COMP1 → COMP2 | — |

#### Os pedidos sem sintaxe (player, runtime, render)

| Pedido | O quê | Dono | Critério de aceite medido |
|---|---|---|---|
| PE36 | no `Project.titleSlide` (o jogo andando NELE): sem ≡ (`quick-menu`) nem ❚❚ (`pause`); Esc não abre a pausa (já era); a gravação (manual, rápida — F5 e ≡ —, e a ação `save` de um botão) NÃO grava um save cujo slide é o `titleSlide` (aviso curto "No título não há o que gravar"; nenhum slot escrito) | PLAYER | Edge (perfil e porta próprios), projeto SINTÉTICO com `titleSlide`, 1280×720 e 800×360: `[data-nv-action]` visíveis no título = 0 de `quick-menu`/`pause` (antes 2); Esc no título: `game.paused` false; F5 no título: `SaveStore` sem slot novo; num slide de história: ❚❚ e ≡ como antes; projeto sem `titleSlide`: igual |
| PE31 (player) | `GameUi.confirm`: diálogo nativo (`role="alertdialog"`, foco no "Não", Esc = Não, botões ≥ 44 px, tema F8.05) com o texto pelo `kind` no idioma do jogo (pt-BR: "Voltar ao título? O progresso não salvo será perdido." / "Ir para Capítulos? O progresso não salvo será perdido." / "Começar um jogo novo? O progresso não salvo será perdido."); aviso "Gravação rápida feita" também para o `save { slot: 'quick' }` de um botão (evento `saved`) | PLAYER | e2e sintético: pausa desenhada com `menu: title, confirm` → diálogo; Não = a pausa continua aberta e o jogo no mesmo slide; Sim = título; `newGame confirm` idem; sem `confirm`: sem diálogo (igual); botão `save quick` na pausa desenhada → slot `quick` com o slide de BAIXO e o aviso |
| PE31/PE34 (runtime) | no intérprete (`core/actions.ts`): `menu` `title`/`chapters` e `newGame` com `confirm` perguntam a `host.confirm` (no jogo: `GameUi.confirm`; ausente = segue); Não = nada acontece; `return` com pilha vazia e `else` roda o `else` no lugar do `fallback` | RUNTIME | testes do core: `confirm` Sim/Não/ausente; `return` com pilha cheia ignora `else`; vazia roda `else` (goto/menu); repro do PE34: Ver → P2 → Índice → Voltar volta a `#a` (pilha 1 → 0); da pausa desenhada, `chamar` + `retornar` volta ao MESMO slide do jogo, sem pausa |
| PE30 (runtime) | `until` e `PlayerSettings.replayUntil` na revisita (`dom/revisit.ts` + o gancho de entrada): a revisita termina (como o `endShow` dela: partida devolvida, `replayState` inativo, quem abriu na tela) quando o jogo ENTRARIA num slide fora da seção (`section`) ou do capítulo (`chapter`) do começo; a sobreposição de pausa não conta; vale para a lista nativa de Capítulos pelo `replayUntil` | RUNTIME | sintético: capítulos `a` (seções `a1`, `a2`, `a3`) e `b`, `a` termina em `[completeChapter, goto b.start]`: `until: 'section'` em `a1` → no fim de `a1`, de volta ao botão com `active: false`; `'chapter'` → joga `a1..a3` e volta, NUNCA entra em `b`; sem `until` e sem `replayUntil` → entra em `b` como hoje (testes da F8.09 intocados); `replayUntil: 'chapter'` + `startChapter replay` sem `until` → como `'chapter'` |
| PE33 (runtime) | `ChoiceMenu.align` no reempilhamento das visíveis (`choice-targets.ts`): `top` a partir do alto da pilha inteira, `bottom` encostadas no pé, `center` como hoje | RUNTIME | menu de 4 com 2 escondidas: `top` → 1ª visível no `y` da 1ª da pilha inteira (±0,5 px); `bottom` → última no pé; sem `align`: o `Slide` igual ao de hoje (teste do PE23 intocado) |
| PE37 | o mesmo ajuste de alvo das opções (PE16/PE23) para objetos `ui: true` com `on.click` em projeto NÃO importado: alvo de toque ≥ `minTouchPx` (44 px) na escala do host, sem mexer na arte, dentro do vão livre (sem cobrir outro alvo) | RUNTIME | Edge (perfil/porta próprios), sintético 960×540 com botão `ui` de 67,5 pt: 360×640 → alvo ≥ 44 px medido por toques a cada 1 px (antes ~28 px); 800×360 e 1280×720 idênticos; slide com ID do PowerPoint (sldId em dígitos) intacto |
| PE32 (render) | `speechTarget` também para `TextBody.readingScale: true` (forma com texto horizontal): a escala do jogador aumenta a letra e o reajuste encolhe até caber (o mesmo `fitSpeech`); `setTextScale` refaz | RENDER | render sintético: objeto 20 pt com `readingScale`, escala 1,5 → altura da letra ×1,5 (±2 %) quando cabe; texto longo → encolhe e `scrollHeight ≤ clientHeight` em TODAS as escalas de `TEXT_SCALES`; sem o campo ou escala 1: o mesmo DOM de hoje |
| PE29 (render) | o recorte NEGATIVO (`contain`) e o positivo (`cover`) do `ImageRef.crop` no objeto imagem e no preenchimento de imagem de forma: a imagem desenhada na proporção natural, centrada, com sobra transparente | RENDER | render sintético (imagem 400×800 numa caixa 80×80): `contain` → caixa da `<img>` 40×80 centrada (±0,5 px); `cover` com foco → 80×160 deslocada pelo recorte; crop ausente: o mesmo DOM de hoje |

#### Donos (sem arquivo com dois donos ao mesmo tempo)

Continuam do plantão: os barris `src/index.ts`, configs, `test/support`, `packages/format/**`, `docs/FORMATO.md`,
`docs/CONTRATO_MUDANCAS.md` e `runtime/src/dom/game.ts` — precisou? "Pedidos" no `CONTRACT.md` do pacote e um contorno.

- **COMP1** (rodada 1; começa já): `packages/screenplay/src/**` MENOS `index.ts` e `src/rules/**`;
  `screenplay/test/pe25-*`, `pe26-*`, `pe28-*`, `pe30-*`, `pe31-*`, `pe34-*` (novos); `packages/screenplay/CONTRACT.md`
  (a sua seção, com o texto pronto para o ROTEIRO §4/§5/§13). NÃO toca: `docs/ROTEIRO.md` (é da COMP2),
  `packages/cli/**`, `packages/verify/**`, player/runtime/render, as fixtures de conformidade/aceitação (só LÊ para
  medir). Ordem: funções novas com testes primeiro; a ligação no `build.ts` em poucas edições no fim (a CLI segue
  funcionando a cada momento).
- **COMP2** (rodada 2; começa DEPOIS do portão da COMP1, nos mesmos arquivos): os caminhos da COMP1 (inclusive
  `src/directives/vitrine/**`, `config-keys.ts`, `data.ts`, `layouts.ts`), `screenplay/test/pe27-*`, `pe29-*`,
  `pe32-*`, `pe33-*`, `pe35-*` (novos), `docs/ROTEIRO.md` (v0.6 INTEIRA: §4, §4.1, §5, §9.1, §9.4, §10, §13, com as
  linhas da COMP1), `docs/ROTEIRO_VITRINE.md` (§8.3, só o `pilha=`), `packages/verify/src/**` (só se o PE35 precisar
  além da integridade, que já não avisa). NÃO toca: `packages/cli/**`, player/runtime/render, `packages/format/**`.
- **PLAYER** (já, em paralelo): `player/src/app.ts` (só `updatePauseButton`, a visibilidade do ≡ e a ligação do
  `GameUi.confirm`), `player/src/quickmenu.ts`, `player/src/title/**`, `player/src/saves/**`, `player/src/confirm.ts`
  (novo), `player/src/offline.ts` (só `assets: project.assets` no contexto do resolvedor, para o encaixe do PE29 nas
  miniaturas), `runtime/src/dom/saves.ts` (a guarda do `titleSlide`), `player/test/pe36-*`, `pe31-*` (novos, inclusive
  e2e). NÃO toca: `runtime/src/core/**`, `runtime/src/dom/{game-runtime,revisit,choice-targets,game}.ts`, `render/**`,
  `screenplay/**`.
- **RUNTIME** (já, em paralelo): `runtime/src/core/actions.ts` (confirm, `return.else`), `runtime/src/core/menu.ts`,
  `runtime/src/core/chapter-start.ts`, `runtime/src/dom/revisit.ts`, `runtime/src/dom/game-runtime.ts` (o
  `host.confirm` pelo `ui.confirm`, o gancho do alcance na entrada, a ligação do PE37), `runtime/src/dom/choice-targets.ts`,
  `runtime/test/pe30-*`, `pe31-*`, `pe33-*`, `pe34-*`, `pe37-*` (novos). NÃO toca: `runtime/src/dom/{saves,game}.ts`,
  `player/**`, `render/**`.
- **RENDER** (já, em paralelo): `render/src/{node,slide,paint}.ts`, `render/test/pe29-*`, `pe32-*` (novos). NÃO toca:
  `render/src/index.ts` (barril), `format/**`, `runtime/**`, `player/**`.

Regras para as cinco (além do `CLAUDE.md` e do PLANO_F8 §1): nada de NENHUM jogo de verdade no repositório (repros
reescritos com ANA/CAIO, `cap1`, `abertura`…); regenerar um roteiro que não usa nada novo dá os MESMOS bytes e IDs
(salvo o PE25, declarado); projetos importados: comportamento igual; Edge (`channel: 'msedge'`) e servidores com
perfil e porta PRÓPRIOS (PLAYER 6710–6719, RUNTIME 6720–6729, RENDER 6730–6739, COMP1/COMP2 6740–6749); teste que
falhar por TEMPO roda de novo sozinho antes de virar defeito; portão `npm run gate -- <pacote> --paths <seus caminhos>`
verde; ao terminar, o `CONTRACT.md` do pacote.

**Medido neste S0.** Portão do `format` verde (25 arquivos, 571 testes; prettier ok); `npm run typecheck` **29/29
ok**; `screenplay` + `verify` 45 arquivos / 518 testes verdes (2 pulados) sem mudança; ida e volta da F8 no editor
(`f8-format-roundtrip`) 5/5.

**Pendente (com dono):** (1) o palco do editor (`editor/src/doc/slide-view.ts`) monta o contexto do resolvedor sem
`assets`: o retrato com `fit` aparece esticado no editor (no jogo, encaixado) — pedido ao arquiteto do editor; (2) a
mensagem nova da integridade (`vaga …: "fit" só vale na vaga portrait`) sem título amigável em
`editor/src/verify/findings.ts` — idem; (3) o Verificar medindo o transbordo de `readingScale` na escala máxima (pedido
no PE32): não feito — o reajuste do render garante "sem transbordo"; fica para quando houver medida de texto no
Verificar.

#### Estado final (arquiteto de plantão, fechamento; 30/10/2026)

**As cinco trilhas** (verificadas; as três com achados corrigidas na "correção final" de cada uma): **COMP1** (PE25
correção declarada, PE26, PE28, PE34, PE30/PE31 no roteiro; `src/prelude.ts` e `src/button-actions.ts` novos),
**COMP2** (PE27, PE29, PE32, PE33, PE35 no roteiro; `src/screens-config.ts` novo; `docs/ROTEIRO.md` v0.6 e
`ROTEIRO_VITRINE.md` §8.3), **PLAYER** (PE36 título desenhado sem ≡/❚❚, sem gravar e com o Voltar da raiz; PE31
`confirm.ts`, o diálogo nativo ligado em `GameUi.confirm`), **RUNTIME** (PE31/PE34 no intérprete, PE30 alcance da
revisita, PE33 `align`, PE37 alvo ≥ 44 px dos botões `ui` com obstáculos) e **RENDER** (PE32 `readingScale` no
`speechTarget`; PE29 sem código, fixado por teste). Detalhes e medidas no `CONTRACT.md` de cada pacote.

**Pedidos das trilhas atendidos neste fechamento:**

| Pedido (de quem) | Feito | Prova |
|---|---|---|
| evento próprio da gravação recusada (PLAYER) | `GameEvent` `{ type: 'saveRefused', slot, reason: 'title' \| 'replay' }` (aditivo), logo depois do `warn` de sempre; `SavesHost.refused?` (opcional) ligado no `game-runtime.ts`; o player (`saves/wire.ts`) mostra o aviso do título por ele, não mais pelo texto do registro | `runtime/test/oncall-pe36-save-refused.test.ts` (3): título → `saveRefused title` depois do `warn`, nada gravado; revisita → `replay`; fora dos dois grava e não recusa; `player/test/pe36-title` 6/6 |
| `TITLE_SAVE_REFUSED_TEXT`/`TitleSaveRefusedError` no barril do runtime (PLAYER) | exportados (e `ReplaySaveRefusedError`); `TITLE_SAVE_TEXT` do player = o do barril | o mesmo teste (importa do barril) |
| ligar `GameUi.confirm` (RUNTIME → PLAYER) | já ligado pela trilha PLAYER (`app.ts` → `confirm.ts#gameConfirm`) | `player/test/pe31-confirm` 3/3, `e2e-pe31-pe36` |
| `core-f8-passage` (F8.14 g, TEMPO) no grupo serial (RUNTIME) | sai do projeto `runtime` e entra no `runtime-e2e` (grupo 1, um arquivo por vez); limites iguais | sozinho 13/13; portão do runtime verde |
| a doc de `RenderContext.textScale`/`SlideView.setTextScale` cita `readingScale` (RENDER) | `render/src/index.ts` (só comentário) | — |
| `pauseScenes` para a pausa do topo e o ROTEIRO §4/§5/§13 (COMP1 → COMP2) | feitos pela COMP2 | `screenplay/test/pe35-pausa-topo` |

**Privacidade.** A varredura (`tools/privacy` `tree`) acusou neste dia 603 ocorrências de classe A que NÃO vêm destes
pedidos, mais 11 que vinham: (1) 592 de uma palavra comum do português que entrou como nome por uma fonte extra da
lista privada (usada pela engine desde as primeiras fases, em 261 arquivos) e (2) 1 do cabeçalho da licença OFL da
Gelasio no `DEPENDENCIAS.md` — as duas na `tools/privacy/allowlist.json` (por ID, `accepted: "regra"`, a mesma regra
das palavras comuns, DECISOES #22; **o Erick confirma** e troca para `"autor"`); (3) 10 da frase do diálogo de
confirmação do PE31, que coincidia com um texto de jogo da lista privada (veio da descrição do pedido) — TROCADA no
player, no runtime e nos docs por "O progresso não salvo será perdido.". Depois: **classe A bloqueando 0** (2.176
arquivos; classe B 1.184).

**Medido neste fechamento.** Portões: `runtime` **65 arquivos (+1 pulado) / 702 testes (+5 pulados)** (agora sem a
falha de tempo do `core-f8-passage`), `player` **69 (+1) / 405 (+6)** (1.274 s, máquina carregada), `render` **9 /
100**; `npm run typecheck` **29/29 ok**; `npm run lint` **ok**; das trilhas: `format` 25 / 571 (S0), `screenplay`
34 / 270 (COMP2, portão do pacote inteiro). Regenerar sem nada novo: conformidade (53) e aceitação (1.055) com o
SHA-256 do projeto, das seções e de cada slide IGUAL à v0.5 (COMP1/COMP2; só o aviso novo `roteiro.voltarNaPausa` na
aceitação). **Build:** `packages/{player,editor}/dist` remontados (47 s). **Parte app do portátil:** **2.781.402 B**
≤ 3 MB (web 1.977.521, servidor 541.726, player 259.218, outros 2.937; 0 pedaço do roteiro no navegador). O `npm
test` GLOBAL fica para a máquina parada.

**Pendente (com dono):** (1) e (2) do S0 acima (o palco do editor sem `assets` no resolvedor — retrato com `fit`
esticado só no editor; título amigável da mensagem nova da integridade) — arquiteto do editor; (3) o Verificar medindo
o transbordo de `readingScale` — sem medida de texto no Verificar ainda; (4) as duas entradas novas da
`allowlist.json` — o Erick confirma; (5) PE37 vale só no toque (no mouse, o desenho), como decidido na trilha RUNTIME.

### Pedidos da adoção da v0.6 (PE38–PE42) (arquiteto de plantão, S0; 30/10/2026)

Desenho, formato e divisão de donos dos pedidos PE38–PE42 do jogo de teste (fora do repositório; lidos como DADOS — os
repros abaixo foram reescritos com nomes SINTÉTICOS). Base: `69eb6f8` (ROTEIRO v0.6), árvore limpa. Três trilhas
depois deste S0, em paralelo (sem arquivo com dois donos): **RUNTIME**, **PLAYER** e **COMP**.

**Confirmado (repro sintético, medido neste S0 com testes temporários — apagados depois):**

| Pedido | Repro sintético | Resultado medido | Onde mora |
|---|---|---|---|
| PE40 (ALTA) | capítulo `launcher` com `titleSlide` = `demo.s1`; `demo.s1` → `goto demo.s2`; em `demo.s2` um botão `save { slot: 'quick' }` | `quick` gravado com `slideId = demo.s2`; `storage.latest()` = `demo.s2` (o Continuar cai na tela de menu) | `runtime/src/dom/saves.ts` (só `isTitleSlide`); `player/src/app.ts` (`canQuick` só olha a tela e a pausa); `player/src/title/**` (Continuar = `latest()`) |
| PE41 (ALTA) | `completeChapter` por um botão com a revisita ativa (`RevisitSession#state().active`) | `profile.completedChapters` = `['demo']` | `runtime/src/dom/game-runtime.ts` (o `completeChapter` do host não olha a revisita); `player/src/chapters/chapters.ts` ("Revisitar" para todo capítulo liberado com partida) |
| PE42 (média) | `titleSlide` com `call demo.s2`; `halt('title')` + `start({ slide: titleSlide })`, 3 ciclos | `callStack.length` no título = **1, 2, 3** | `runtime/src/dom/game-runtime.ts` (`startAt` reaproveita o estado vivo: `cur ?? newGameState`); `core/state.ts` (só `gameOver` zera) |
| PE38 (baixa) | `@botao "Novo" acao=ir:aviso#inicio confirmar` (a cena `aviso` termina em `novo_jogo`) | aviso `roteiro.botao` "confirmar sem efeito"; nenhuma pergunta | `screenplay/src/button-actions.ts` (`confirmar` só em `menu:titulo`/`menu:capitulos`/`novo_jogo`); o formato não tinha a pergunta no objeto |
| PE39 (baixa) | página `#menu` com `@botao` + `@espera 99999` → `@clique botoes` → + `@objeto texto` (o travamento de cada geração passado à seguinte) | 3 IDs diferentes; chaves `menu\|fundo:fundo_a,botao:novo,espera\|1` → `…,clique\|1` → `…,texto:nota,clique\|1`; o ID velho vira redirect ao começo da cena | `screenplay/src/scene.ts#stepKey` (a chave do passo leva a assinatura inteira); `build.ts` (passos só pela chave EXATA do travamento) |

**Formato (feito neste S0 — todos OPCIONAIS; ausentes = hoje; nada que um importado grava muda; FORMATO §8.4 nova):**
`Chapter.saveable?: boolean` e as regras puras `isChapterSaveable`/`isSaveablePlace` (`format/src/rules.ts`, PE40);
`Interactions.confirm?: ConfirmKind` e o tipo `ConfirmKind = 'title' | 'chapters' | 'newGame'` (PE38); a função
`replaying()` em `GAME_FUNCTIONS` (contexto `game`, PE41 — o verificador, o editor e o compilador a conhecem pelo
catálogo). **Escolha do PE40:** a regra PADRÃO e não só um campo — um `launcher` num projeto com `Project.titleSlide`
não grava (o formato já dizia do `launcher` "não é alvo de Continuar", e as telas de menu de um título desenhado só
existem em projeto gerado); `saveable` escrito vence nos dois sentidos. Importados (sem `titleSlide`): iguais. O jogo
de teste ganha o conserto SEM regenerar (nenhum byte do projeto muda). **Escolha do PE38:** a pergunta no OBJETO
(`on.confirm`, antes de qualquer ação do clique) e não uma ação nova — uma ação nova abriria os `switch` exaustivos de
9 arquivos (editor, verify, cli, runtime), e a pergunta no fim do fluxo inverteria a ordem.

**Runtime (tipos e o mínimo para as trilhas trabalharem em paralelo — feito neste S0):** `SaveRefusalReason =
'title' | 'replay' | 'place'` e `Game.saveBlock?(): SaveRefusalReason | null` (`dom/game.ts`); `GameEvent
saveRefused.reason` com `'place'` (aditivo); `PLACE_SAVE_REFUSED_TEXT` ("Nesta tela não há o que gravar") e
`PlaceSaveRefusedError` (`dom/saves.ts`, no barril); `SaveStore.latest({ accept })` IMPLEMENTADO (`dom/storage.ts`,
filtro aditivo; ausente = todos); `GameEvalEnv.replaying?` e a função `replaying()` no contexto do jogo
(`core/eval-functions.ts`; sem o provedor = `false` — a paridade "funções = EXATAMENTE `GAME_FUNCTIONS`" continua
verde). Nenhuma regra de gravação mudou ainda: a trilha RUNTIME liga.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-30 | plantão (S0) | `format/src/types/{actions,objects,project}.ts`, `validate/schemas.ts`, `rules.ts`, `game-functions.ts`, `test/pos-f8-pe38-42.test.ts` (novo, 5 testes), `docs/FORMATO.md` §8.4 (nova) e §9 (linha de `replaying()`) | os campos e as regras acima | PE38, PE40, PE41 | sim: campos opcionais; a fixture f8 valida igual; sem `titleSlide` a regra do PE40 dá "grava" sempre |
| 2026-10-30 | plantão (S0) | `runtime/src/dom/{game,saves,storage}.ts`, `runtime/src/core/eval-functions.ts`, `runtime/src/index.ts` | tipos, texto/erro da recusa, filtro do `latest`, provedor de `replaying()` | interfaces RUNTIME ↔ PLAYER | aditivo |

#### ROTEIRO v0.7 — o desenho (normativo para a COMP; a COMP escreve o `docs/ROTEIRO.md`)

| Pedido | Sintaxe (ROTEIRO v0.7) | Compila para (formato) | Dono | Critério de aceite medido |
|---|---|---|---|---|
| PE40 (roteiro) | `roteiro.json > capitulos[].gravar: true \| false` (ausente = a regra padrão do formato) | `Chapter.saveable` | COMP | os dois valores gravados; valor não booleano = aviso `roteiro.chave` (chave ignorada); sem a chave: mesmos bytes (conformidade e aceitação com o SHA-256 do projeto, das seções e de cada slide iguais aos da v0.6) |
| PE38 | `@botao … confirmar=novo_jogo \| titulo \| capitulos` em QUALQUER `@botao` (o `confirmar` posicional da v0.6 continua igual) | `on.confirm` = `'newGame'`/`'title'`/`'chapters'` no objeto do botão; com `confirmar=` a ação da lista NÃO leva `confirm: true` (uma pergunta só) | COMP | repro do PE38 com `confirmar=novo_jogo`: `on.confirm: 'newGame'`, 0 aviso `roteiro.botao`, `validateProject`/seções 0 erro; valor desconhecido = erro `roteiro.botao` com o "quis dizer"; `confirmar` e `confirmar=` juntos = aviso, vale o `=`; sem usar: mesmos bytes |
| PE39 (correção declarada, sem sintaxe) | — | IDs de PASSOS (slides sem caixa): depois da busca EXATA no travamento (como hoje), os passos que não acharam a sua chave HERDAM o ID de uma chave ÓRFÃ do travamento (que nenhum passo desta geração usou) do MESMO rótulo (`labelAbove`, a parte antes do 1º `\|`), 1:1 e na ordem, SÓ quando o número de órfãs e o de novos do rótulo são IGUAIS; o travamento grava a chave nova com o ID herdado e o ID não vira redirect. Caixas, objetos e opções: como hoje | COMP | repro do PE39 (`@espera` → `@clique botoes` → + `@objeto`): os 3 IDs iguais, 0 redirect novo, os objetos antigos com o mesmo ID e o novo com o prefixo do slide herdado; dois passos novos num rótulo com UMA órfã = nenhum herda (como hoje); regenerar sem mudança: mesmos bytes E o mesmo travamento (conformidade 53, aceitação 1.055); declarada no histórico v0.7 ("só muda o que hoje ganharia ID novo") |
| PE41 (roteiro) | `replaying()` nas condições (`@se`, `se`, …) — sem sintaxe nova; o ROTEIRO lista a função | a expressão como escrita | COMP (doc + teste) | `@se replaying()` compila sem aviso de função; um projeto que não a usa: mesmos bytes |
| v0.7 | — | `SCREENPLAY_GENERATOR` `version: 8`, `syntax: 'ROTEIRO v0.7'` (a marca do `vnbobo roteiro`, fora do projeto) | COMP | — |

#### Os pedidos sem sintaxe (runtime, player)

| Pedido | O quê | Dono | Critério de aceite medido |
|---|---|---|---|
| PE40 (runtime) | a regra `isSaveablePlace(project, { slideId, chapterId })` (o estado do jogo; com a pausa, o slide de BAIXO) em TODA gravação: o `save` manual lança `PlaceSaveRefusedError`; a ação `save` com slot registra `warn` (com `PLACE_SAVE_REFUSED_TEXT`) e emite `saveRefused { reason: 'place' }`; o autosave e o `writeSave` não gravam; `Game.saveBlock()` = a mesma decisão (`replay` > `title` > `place`); o Continuar ignora save em lugar que não grava: `GameSaves.latest()` (o `load latest` e a base da revisita) com `accept`, e `hasSave()` sobre o índice (`storage.indexed()`) filtrado pela mesma regra | RUNTIME | sintético (o repro do PE40): ação `save quick` em `demo.s2` → nada gravado, evento `place` depois do `warn`; `Game.save` lança `PlaceSaveRefusedError`; `saveBlock()` = `'place'` lá, `'title'` no título, `null` num `story`; com um `quick` ANTIGO em `demo.s2` e um automático de história mais velho: `load latest` vai à história e `hasSave()` = true; só o antigo: `hasSave()` = false; `saveable: true` no `launcher` = grava (como hoje); projeto sem `titleSlide`: os testes de saves de antes intocados |
| PE41 (runtime) | com a revisita ativa, `completeChapter` não escreve no perfil (nem `completedChapters` nem a versão; registro `info`); o `justCompleted` e o resto do fim do capítulo como hoje; `replaying()` ligado (`GameEvalEnv.replaying` = `RevisitSession#state().active`) e a versão das expressões sobe quando a revisita começa e acaba (um `visibleWhen: "replaying()"` reavalia) | RUNTIME | o repro do PE41: `completedChapters` = `[]`; o repro do pedido (`a`, `b` com `unlockWhen: completed("a")`, `revisitar` de `a` com alcance `chapter` e `a` não concluído, até o fim de `a`) → `completed("a")` falso e `b` bloqueado; fora da revisita: concluído como hoje (testes da F8.09 e do PE30 intocados); objeto com `visibleWhen: "replaying()"` visível só na revisita |
| PE42 | entrar no `titleSlide` por qualquer via que não seja `call` deixa `callStack = []` (FORMATO §8.4) | RUNTIME | o repro do PE42 com 10 ciclos → `callStack.length` no título = 0 em todos (antes 1..10); `call` a partir do título e `return` (o Voltar das telas) como hoje (testes do PE34 intocados); sem `titleSlide`: igual |
| PE38 (runtime) | `on.confirm` no clique de um objeto (o toque, o teclado e o `browser.ts`): pergunta a `GameUi.confirm({ kind })` ANTES de qualquer ação; Não = nada; Sim = a lista inteira; sem `ui.confirm` = segue | RUNTIME | sintético: botão `on: { confirm: 'newGame', click: [setVar, goto] }`: Não → variável e slide iguais; Sim → as duas; sem `confirm`: sem pergunta (igual) |
| PE40 (player) | F5, o Salvar do ≡ e o Salvar da pausa NATIVA olham `game.saveBlock?.()` (ausente = a regra do PE36 de hoje): com `'place'` não gravam e mostram `PLACE_SAVE_REFUSED_TEXT` (o aviso do evento `saveRefused 'place'` também); a tela de saves aberta ali: Salvar desligado (Carregar segue); o Continuar do título NATIVO e o F9 no título usam a regra: `latest({ accept: (i) => isSaveablePlace(project, i) })` e, no F9, um `quick` em lugar que não grava = "sem gravação rápida" (o aviso de slot vazio) | PLAYER | Edge (perfil e porta próprios), projeto SINTÉTICO com título desenhado e um `launcher` de menu, 1280×720 e 800×360: na tela de menu, F5 → aviso e `SaveStore` sem slot novo; ≡ e pausa nativa: Salvar desligado; num slide de história: tudo como antes; com um `quick` antigo na tela de menu, F9 no título não a abre e o Continuar vai à história |
| PE41 (player) | a lista NATIVA de Capítulos: com partida, "Revisitar" LIGADO só para capítulo em `profile.completedChapters`; capítulo liberado e não concluído: o botão desligado com a nota "Revisitar abre quando o capítulo for concluído" (alvo ≥ 44 px); sem partida: "Começar" como hoje | PLAYER | sintético (c1 concluído, c2 liberado e não concluído, partida gravada): `chapter-start-c1` ligado ("Revisitar"), `chapter-start-c2` desligado com a nota; sem partida: os dois "Começar" ligados (testes da F8.09 do player ajustados SÓ no que esta regra muda, declarado) |

#### Interfaces RUNTIME ↔ PLAYER (criadas neste S0 — os dois trabalham em paralelo contra elas)

- `@vnbobo/format`: `isChapterSaveable(project, chapter)`, `isSaveablePlace(project, { slideId, chapterId? })`,
  `Chapter.saveable`, `Interactions.confirm`, `ConfirmKind`, `replaying()` em `GAME_FUNCTIONS`.
- `@vnbobo/runtime`: `type SaveRefusalReason = 'title' | 'replay' | 'place'`; `Game.saveBlock?(): SaveRefusalReason |
  null` (a RUNTIME implementa; o PLAYER trata ausente como hoje); `GameEvent { type: 'saveRefused'; slot; reason:
  SaveRefusalReason }`; `PLACE_SAVE_REFUSED_TEXT`, `PlaceSaveRefusedError` (o player compara por `err.name`, como o
  do título); `SaveStore.latest({ chapter?, accept? })` (já implementado); `GameUi.confirm({ kind })` (de antes — o
  PE38 só chama com o `kind` do objeto; os textos do diálogo já existem); `Game.replayState()` (de antes).

#### Donos (sem arquivo com dois donos ao mesmo tempo)

Continuam do plantão: os barris `src/index.ts`, configs, `test/support`, `packages/format/**`, `docs/FORMATO.md`,
`docs/CONTRATO_MUDANCAS.md`, `runtime/src/dom/game.ts` — precisou? "Pedidos" no `CONTRACT.md` do pacote e um contorno.

- **RUNTIME**: `runtime/src/dom/{saves,storage,game-runtime,revisit,browser}.ts`,
  `runtime/src/core/{state,actions,eval-functions,logic}.ts`, `runtime/test/pe38-*`, `pe40-*`, `pe41-*`, `pe42-*`
  (novos), `packages/runtime/CONTRACT.md` (a sua seção). NÃO toca: `runtime/src/dom/game.ts`, `runtime/src/index.ts`,
  `player/**`, `format/**`, `screenplay/**`.
- **PLAYER**: `player/src/app.ts` (só F5/F9, `canQuick` e o Salvar da pausa nativa), `player/src/quickmenu.ts`,
  `player/src/saves/**`, `player/src/title/**`, `player/src/chapters/**`, `player/src/screens.ts` (só o item Salvar
  da pausa nativa), `player/test/pe40-*`, `pe41-*` (novos, inclusive e2e), `packages/player/CONTRACT.md` (a sua
  seção). NÃO toca: `runtime/**`, `render/**`, `format/**`, `screenplay/**`.
- **COMP**: `packages/screenplay/src/**` MENOS `index.ts` e `src/rules/**`; `screenplay/test/pe38-*`, `pe39-*`,
  `pe40-*`, `pe41-*` (novos); `docs/ROTEIRO.md` (v0.7: o histórico de versões com a correção do PE39, `gravar`,
  `confirmar=`, `replaying()`); `packages/screenplay/CONTRACT.md` (a sua seção). NÃO toca: `packages/cli/**`,
  `packages/verify/**`, player/runtime, `format/**`, as fixtures de conformidade/aceitação (só LÊ para medir). Ordem:
  funções novas com testes primeiro; a ligação no `build.ts` em poucas edições no fim (a CLI segue funcionando a cada
  momento — um jogo de teste a usa).

Regras para as três (além do `CLAUDE.md` e do PLANO_F8 §1): nada de NENHUM jogo de verdade no repositório (repros
reescritos com ANA/CAIO, `cap1`, `demo`…); regenerar um roteiro que não usa nada novo dá os MESMOS bytes e IDs (salvo
o PE39, declarado — e ele só muda o que hoje ganharia ID novo); projetos importados: comportamento igual; saves antigos
carregam (nenhum campo de save muda); Edge (`channel: 'msedge'`) e servidores com perfil e porta PRÓPRIOS (RUNTIME
6810–6819, PLAYER 6820–6829, COMP 6830–6839; a 5930 é do Erick); teste que falhar por TEMPO roda de novo sozinho
antes de virar defeito; portão `npm run gate -- <pacote> --paths <seus caminhos>` verde; ao terminar, o `CONTRACT.md`
do pacote.

**Medido neste S0.** Os 5 pedidos confirmados (tabela acima). Portão do `format` verde (26 arquivos, 576 testes;
prettier ok); `npm run typecheck` **29/29 ok**; `runtime` (core-actions, f8-s1, f8-s0-window, pe36, pe30, saves) 7
arquivos / 66 testes verdes; `screenplay` + `verify` 56 arquivos / 565 testes verdes (2 pulados; os 2 de escala
falharam por TEMPO com a máquina carregada e passaram sozinhos).

**Pendente (com dono):** (1) o editor não mostra nem edita `Interactions.confirm` e `Chapter.saveable` (passam
direto no documento) — pedido ao arquiteto do editor; (2) `setFlag` numa revisita também escreve no perfil (não
pedido; anotado — mesma família do PE41, decidir com o jogo); (3) a descrição de `hasSave()` no catálogo diz "algum
save" — com o filtro do lugar da RUNTIME, o texto se ajusta no fechamento.

#### Fechamento do plantão (PE38–PE42; 30/10/2026)

**Estado final.** As três trilhas verificadas (RUNTIME, PLAYER, COMP: "pass"). Feito pelo plantão no fechamento:

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-30 | plantão (fechamento) | `runtime/src/dom/game-runtime.ts` (`commitEntry`), `runtime/test/pe42-title-callstack.test.ts` (+1 teste) | PE42: o `return` ao título também NÃO zera a pilha (só vias que não sejam `call` nem `return`) | achado da verificação: história `call` título `call` tela `return` perdia o quadro da história (o `return` do título caía no `next`); o Voltar de uma tela chamada pelo título já chega com a pilha vazia — o PE42 segue consertado | sim (FORMATO §8.4 ajustada) |
| 2026-10-30 | plantão (fechamento) | `player/src/screens.ts`, `player/test/pe40-place.test.ts` | a pausa nativa numa tela de menu: nota "Nesta tela não há o que gravar." (`#pause-save-note`, `role=note`) e `aria-describedby` no Salvar desligado | achado da verificação (o Tab pula o botão desligado; nada dizia o motivo) | aditivo |
| 2026-10-30 | plantão (fechamento) | `player/test/e2e-oncall-pe38-42.test.ts` (novo; portas 6890–6899) | PE38+PE40+PE41+PE42 juntos no Edge (build de produção, projeto sintético com título desenhado, tela `launcher` chamada, revisita e Capítulos; 1280×720 e 800×360) | critério de aceite do conjunto | teste |
| 2026-10-30 | plantão (fechamento) | `format/src/game-functions.ts` | a descrição de `hasSave()`: com `titleSlide` ou `saveable: false`, só conta save num lugar que grava | pedido da RUNTIME (pendente 3 do S0) | texto |

Docs: `docs/FORMATO.md` §8.4 (PE42 com o `return`), `docs/ROTEIRO.md` v0.7 (da COMP; conferida contra o implementado:
`confirmar=` e os textos das perguntas, `gravar`, `replaying()`, o PE39 e a marca `versao: 8` / `ROTEIRO v0.7` batem
com `screenplay/src` e `player/src/confirm.ts`), `docs/COMO_USAR.md` (bloco "Telas de menu, revisita e IDs"),
`docs/ROADMAP.md`, os `CONTRACT.md` de runtime e player. `docs/EDITOR.md`: o editor não mudou.

**Medido.** e2e do conjunto no Edge: **2/2 verdes**, 0 `pageerror` — pilha `[1,0]` nas 3 voltas (`goto`, `menu:
'title'`, `return`); na tela de menu `saveBlock()` = `place`, F5 e a ação `save` = aviso e IndexedDB igual, Salvar da
pausa desligado com a nota (44 px); a pergunta do PE38 (Não fica no título, Sim vai ao aviso); Capítulos aberto do
título desenhado: Revisitar do `c1` ligado, do `c2` desligado com a nota (44 px, sem rolagem lateral); na revisita
`replaying()` verdadeiro, o selo `visibleWhen: "replaying()"` à mostra, `saveBlock()` = `replay`, concluir o `c2`
dentro dela não marca o perfil e nenhum save novo. Portões: `format` (26 arquivos/576 testes), `runtime` (69 + 1
pulado / 720 + 5 pulados), `player` + `player-e2e` **73 arquivos (+1 pulado) / 420 testes (+6 pulados)** (a 1ª passada do portão reprovou só no typecheck de um `as SceneObject` do teste novo; consertado, typecheck e prettier do pacote verdes e o e2e novo de novo 2/2); `npm run typecheck` 29/29 (depois de um conserto de tipo no teste novo);
`npm run lint` ok; privacidade `tree`: classe A bloqueando **0** (nenhuma entrada nova na lista de permissões).
**Build:** `packages/{player,editor}/dist` remontados. **Parte app do portátil:** **2.785.392 B** ≤ 3 MB (web
1.978.971, servidor 542.818, player 260.666, outros 2.937; 0 pedaço do roteiro no navegador). O `npm test` GLOBAL fica
para o arquiteto (máquina parada).

**Pendente (com dono):** (1) o editor não mostra nem edita `Interactions.confirm` e `Chapter.saveable` (passam
direto no documento) — arquiteto do editor; (2) `setFlag` numa revisita ainda escreve no perfil (não pedido; o jogo
pode guardar com `se !replaying()`) — decidir com o jogo; (3) `e2e-pe40-pe41.test.ts` usa as portas 6830–6839 (a
faixa de verificação desta rodada; nenhum teste permanente as divide) — mantido.

### Pedidos da validação D7 (PE43–PE46) (arquiteto de plantão, S0; 31/10/2026)

Desenho, formato e divisão de donos dos pedidos PE43–PE46 do jogo de teste (fora do repositório; lidos como DADOS — os
repros abaixo são SINTÉTICOS: a fixture `minimal` com uma imagem de ruído e uma pausa desenhada). Base: `c9995c1`
(ROTEIRO v0.7), árvore limpa. Três trilhas depois deste S0, em paralelo (sem arquivo com dois donos): **PACK** (PE43),
**BOOT** (PE44 + PE45) e **REVEAL** (PE46).

**Confirmado (repro sintético medido neste S0 — script e saídas em `local/.cache/f8j/repro/`, privado):**

| Pedido | Repro sintético | Resultado medido | Onde mora |
|---|---|---|---|
| PE43 (média) | build de produção da fixture + 1.100 imagens WebP 8×8 distintas no `build.json` → `itchZipDriver.plan` | RECUSA `limit.over`: "O site tem 1130 arquivos e o itch.io aceita até 1000." | `deploy/src/packages.ts` (`planPackage`: os arquivos do site 1:1 no zip), `deploy/src/limits.ts` (`maxFiles: 1000`) |
| PE44 (baixa) | o mesmo site no Edge (perfil novo, 800×360, `?sw=1`), UMA visita até o service worker controlar (`clientsClaim`) → sem rede (CDP + `setOffline`) → recarregar | depois da visita os caches têm SÓ o precache da casca (6 arquivos); `novelo-game-data`/`novelo-game-media` nem existem; recarregar = tela "Não foi possível abrir o jogo. Failed to fetch" | `player/src/main.ts` (o boot busca `project.json`/`build.json`/`fonts.css` antes de o SW controlar), `vite.config.ts` (`runtimeCaching` só guarda o que passa pelo SW); o erro repetido: `runtime/src/dom/game-runtime.ts#enter` registra "slide … não carregou" a cada tentativa e o player só avisa falha de IMAGEM (`watchBrokenImages`) — por leitura do código (o jogo mediu 76 repetições) |
| PE45 (baixa) | 800×360 Android emulado, slide de fala `tapAnywhere` + `pauseSlide` desenhada; pausa aberta → 360×800 | `.nvp-reading` LIGADO, "Gire o celular" = `none`, botão da pausa **113×30 px** (deitado 200×53); sem a pausa, em pé, o modo leitura (esperado) | `player/src/reading.ts` (`wanted()`/`update()` olham `g.slide` — o de BAIXO — e ignoram a pausa desenhada); `app.ts#pauseIfPortrait` |
| PE46 (baixa–média) | imagem de ruído 1920×1080 (WebP 1.404.972 B) de fundo; entrada fria `?slide=demo.s257` em Slow 4G (CDP: 562,5 ms, 180.000 B/s, cache desligado) | o teto venceu ("imagens/fontes não ficaram prontas em 4000 ms"); o slide entrou em **4.948 ms** com a imagem baixando de 793 a **9.467 ms** (≈ 48 % ao entrar: ~4,5 s de imagem pintando em faixas); a raiz nova já estava no DOM antes da entrada | `runtime/src/dom/game-runtime.ts#enter` (monta → `ready` com teto → transição; a raiz monta visível), `render/src/slide.ts` (nada segura imagem não decodificada) |

Os quatro confirmados. O "quadro anterior volta antes do fade" do PE46 (com um cartão de capítulo do JOGO — um slide
desenhado, não há cartão da engine) não foi reproduzido neste S0: a REVEAL reproduz primeiro (repro abaixo) e só
conserta o que medir.

**Formato (feito neste S0 — OPCIONAL; ausente = hoje; FORMATO §12, "Pacotes de mídia"):** `BuiltFile.pack?: { file,
offset }` (o arquivo mora DENTRO de um pacote: os bytes `[offset, offset + bytes)` são os do arquivo solto; `file` vira
o nome LÓGICO), `BuildManifest.packs?: Record<caminho, { bytes, sha256 }>`, os tipos `BuiltFilePackRef`/`MediaPackInfo`,
`MEDIA_PACK_DIR = 'media/packs/'` e as regras puras `builtFileFetchPath` (a URL de rede: o pacote ou o próprio arquivo),
`builtFilesOf` e `mediaPackIssues` (pacote citado existe, cabe, sem sobreposição, soma = `bytes`, pacote sem arquivo) em
`format/src/build-media.ts` (no barril).

**Interfaces (feitas neste S0 — as trilhas trabalham contra elas):**

- `@vnbobo/render`: `AssetResolver.prepare?(assets: ReadonlySet<AssetId>, signal?): Promise<void>` — garante que as URLs
  destes assets carregam (o PACK implementa no player); `SlideView.holdUndecoded?({ fadeMs }): number` — segura cada
  imagem ainda não decodificada até o `decode()` e a revela com fade (a REVEAL implementa no `render/src/slide.ts`).
- `@vnbobo/runtime` (`dom/game-runtime.ts`, LIGADO neste S0): `loadResolved` chama `assets.prepare` com
  `mountAssetIds(resolvido, mundo)` (= `collectAssetIds` do slide resolvido — o layout já está nele — + `WorldOverride.image`
  do mundo) ANTES de montar (entrada, pausa desenhada, HUD, captura); a pré-carga também (`load` do `createPreloader`).
  Rejeitar = o slide não carrega (o caminho do pedaço que não veio). Sem `prepare`: nada muda (nem o conjunto é montado).
- `GameEvent { type: 'loadFailed'; slide; network: boolean }` (`dom/game.ts`; emitido no `enter`, junto do registro
  `error`, a cada tentativa; não sai para slide apagado da versão nova): `network` = `navigator.onLine === false` ou o
  `fetch` que não respondeu ("Failed to fetch" / "NetworkError" / "Load failed"). A BOOT decide o aviso por ele.
- `@vnbobo/player`: `src/media-packs.ts` (novo; do PACK depois deste S0) com `bootAssetIds(project)` = as imagens do
  tema; o boot (`app.ts`) já chama `resolver.prepare?.(bootAssetIds(project))` antes de aplicar o tema.

#### Os pedidos — desenho (normativo para as trilhas)

| Pedido | Desenho | Dono | Critério de aceite medido |
|---|---|---|---|
| PE43 — onde | Só no pacote do **itch.io** (`itchZipDriver`), AUTOMÁTICO quando a lista final passaria de `maxFiles` (`ItchZipTarget.packMedia?: 'auto' \| 'always' \| 'never'`, padrão `auto`; CLI `vnbobo export --itch --agrupar-midia` = `always`, `--sem-agrupar` = `never`). O site comum, o `.zip`, GitHub/Cloudflare/Vercel e o `vnbobo build`: IGUAIS. O Publicar do editor (itch) ganha o `auto` sem mudar a interface | PACK | site com ≤ 1.000 arquivos: zip com o MESMO sha256 do de hoje (`auto` = `never`); o build comum sem `packs` (bytes do `build.json` iguais) |
| PE43 — o quê | Agrupa SÓ as imagens de `images` citadas por algum slide pela MESMA conta do runtime (`collectAssetIds` dos slides crus dos pedaços + objetos de layout; todas as variantes do asset) e menores que `PACK_MAX_FILE_BYTES` (1 MB). Ficam SOLTOS: áudio, vídeo, fontes, JSON, miniaturas (`thumbs`) e toda imagem citada FORA dos slides — tema (`bootAssetIds`), tabelas (`tableImageAssets`), parâmetros de módulo/desafio (varredura de strings que são asset) — mesmo que um slide também a cite — assim todo arquivo agrupado passa por um `prepare` antes de ser pedido. Ordem do 1º uso (capítulos/seções/slides na ordem do projeto); fecha o pacote em `PACK_TARGET_BYTES` (512 KB; o PACK pode ajustar com medida) ou na troca de capítulo; arquivo lógico repetido entra uma vez. Nome `game/media/packs/<n>.<hash8>.bin` (hash do conteúdo — imutável; o `CacheFirst` de `/game/media/` do SW já vale; no zip, sem deflate) | PACK | `mediaPackIssues` = []; para TODO arquivo agrupado, sha256 do recorte = sha256 do arquivo solto (sem perda); mesmo site = mesmos bytes do zip (2 rodadas) |
| PE43 — limite | O `build.json` DO PACOTE é reescrito (`packs` + `BuiltFile.pack`; o resto igual) e a conferência (`checkTargetLimits`) roda sobre a lista FINAL antes de gravar. Ainda acima: recusa clara "Mesmo com as imagens agrupadas em N pacotes, o site tem X arquivos e o itch.io aceita até 1000." + o que fazer; o resumo/registro diz "Imagens agrupadas: A arquivos em N pacotes (X arquivos no pacote)" | PACK | sintético com 1.100 imagens citadas em slides → zip com ≤ 1.000 arquivos (medir: arquivos, pacotes, maior pacote); 1.100 ÁUDIOS → recusa com o texto novo e NENHUM arquivo gravado |
| PE43 — player | `versionedAssetResolver` (`version/assets.ts`) com `manifest.packs`: um `MediaPackStore` (`media-packs.ts`). `prepare(assets)`: asset → arquivos (as chaves de `images` do asset e `media`) → pacotes que faltam; `fetch` do pacote INTEIRO (sem Range — o servidor do itch não é garantido), um por vez por pacote (pedidos iguais juntos), `blob()`, e por arquivo `URL.createObjectURL(blob.slice(offset, offset + bytes, mime))`, guardada pelo arquivo lógico. `imageUrl`/`mediaUrl` devolvem a `blob:` (ESTÁVEL enquanto o pacote vive: a pré-carga e o `seen` comparam URL). Pedido sem `prepare` (não deveria acontecer): começa a baixar, devolve um PNG 1×1 transparente em `data:` e conta `misses` (registro `warn`). Memória: LRU de pacotes por bytes (`PACK_MEMORY_BYTES` = 48 MB de Blobs); os dos 2 últimos `prepare` (o slide e a pré-carga) nunca saem; sair = `revokeObjectURL` de todas as URLs dele (a imagem já desenhada continua; montar de novo faz outro `prepare`, que vem do cache do SW/HTTP). `swap` (versão nova): loja nova, a velha revoga tudo. Decodificado: a pré-carga de sempre (`maxDecodedMB`). "Baixar capítulo" (`offline.ts`): o plano usa `builtFileFetchPath` (os PACOTES, sem repetir; bytes = os do pacote) em vez das URLs do resolvedor | PACK | Edge (perfil e porta próprios), o zip do itch DESCOMPACTADO e servido: todos os slides do sintético jogados, toda imagem com `naturalWidth > 0` (ou o `<image>` SVG carregado), **0 misses**, 0 `pageerror`; Blobs vivos ≤ 48 MB depois de atravessar tudo e URLs revogadas = as dos pacotes que saíram; entrada fria em Slow 4G: tempo até o slide com pacote ≤ o do arquivo solto + o tempo de UM pacote (medir os dois); "Baixar capítulo" num site com pacotes → sem rede o capítulo joga com 0 requisição falha; o site comum: e2e de antes verdes |
| PE44 — 1ª visita | Quando o SW passa a CONTROLAR a página nesta visita (1ª instalação, `clientsClaim` → `controllerchange` sem controlador antes), `warmFirstVisit` (`player/src/sw-warm.ts`, novo) busca DE NOVO, agora pelo SW, cada URL de `game/` que a página já buscou (`performance.getEntriesByType('resource')`, mesma origem) + `project.json`/`build.json` com a MESMA URL do boot + o `fonts.css` e as fontes citadas nele: o `NetworkFirst`/`CacheFirst` de sempre os guarda (a revisão é a da build aberta — o par é o que o boot conferiu; o HTTP cache costuma responder). Uma vez por instalação; sem SW (automação sem `?sw=1`, `file://`, captura): nada. Rejeitado: precache na instalação — o `sw.js` é o MESMO para todo jogo (`globIgnores: ['game/**']`) e não conhece a revisão da build | BOOT | Edge, perfil novo, `?sw=1`, UMA visita → sem rede → recarregar: o título abre (medir: ≤ 3 s) e o Novo jogo/Continuar entra no 1º slide (o pedaço e as imagens dele vieram na visita); 2 visitas: igual a hoje; sem SW: nenhuma requisição a mais (medir) |
| PE44 — sem conexão | `GameEvent loadFailed` com `network: true` → toast `OFFLINE_SECTION_TEXT` ("Sem conexão: esta parte do jogo ainda não foi baixada. Ela abre quando a internet voltar — ou baixe o capítulo em Capítulos.") UMA vez por queda: de novo só depois de `online` ou de uma entrada que deu certo; registro `info` uma vez. Na volta da rede: nada automático (o próximo toque tenta, como hoje). O registro `error` do runtime continua (diagnóstico) | BOOT | sem rede, numa seção nunca baixada, 5 toques: 1 aviso na tela; a rede volta → o toque seguinte entra; o aviso não aparece com rede (falha que não é de rede: como hoje) |
| PE45 | Com a pausa DESENHADA aberta (evento `pause` com `overlay: true`), o modo leitura NÃO vale: `ReadingMode.wanted()`/`update()` desligam (o `ReadingHost` ganha `pauseOverlay(): boolean`, alimentado pelo `app.ts`); a classe `.nvp-reading` sai e o "Gire o celular" de sempre cobre a tela (o jogo já está pausado). Fechar a pausa em pé (Voltar do Android) = o modo leitura volta se o slide for de fala; deitar = a pausa como antes. A pausa NATIVA (HTML, usável em pé) não muda | BOOT | Edge 800×360 → pausa desenhada → 360×800: `.nvp-reading` falso, "Gire o celular" visível, nenhum botão do player por cima; → 800×360: mesmo slide, a pausa com botões ≥ 44 px; sem pausa em pé: modo leitura como hoje (testes da P02 intocados) |
| PE46 — sem imagem pela metade | (a) A visão nova fica INVISÍVEL (`visibility: hidden` na raiz) da montagem até o `ready`/teto; volta logo antes da transição (que cuida da opacidade). (b) Teto vencido: `view.holdUndecoded({ fadeMs: REVEAL_FADE_MS })` (200 ms) antes de revelar — `<img>` e as imagens dos padrões SVG (fundo, preenchimentos) não decodificados ficam com opacidade 0 e aparecem só depois do `decode()` (o do próprio elemento; no SVG, um `Image` da mesma URL), com o fade; o resto do slide (cores, formas, texto) entra. (c) O "quadro anterior volta": reproduzir (slide-cartão sólido → slide frio com fade, Slow 4G) e consertar no `enter`/`runTransition` só o que medir. Indicador de carregamento: NÃO (o pedido aceitava um ou outro) | REVEAL | o repro deste S0 (1,4 MB, Slow 4G, entrada fria): amostrando a cada quadro, **0 quadros** com a imagem visível antes do `decode()` e a raiz nova invisível até a revelação; a imagem aparece em ≤ `fadeMs` + 1 quadro depois do decode; o cartão: a raiz antiga nunca volta a aparecer depois de começar a sair (opacidade monótona) |
| PE46 — teto por rede | `readyTimeoutMs` efetivo: `GameOptions.readyTimeoutMs` explícito vence (testes iguais); senão 4.000 ms, ou `READY_TIMEOUT_SLOW_MS` = 8.000 ms quando `navigator.connection` diz rede lenta (`effectiveType` `slow-2g`/`2g`/`3g`, `saveData`, ou `downlink` < 1,5 Mbps) — constantes em `runtime/src/core/config.ts` | REVEAL | unitário com `navigator.connection` falso (3g → 8 s; 4g → 4 s; sem a API → 4 s; explícito vence); rede normal: `timing.totalMs` de 20 entradas aquecidas, p50/p95 antes × depois, diferença ≤ 16 ms |

#### Donos (sem arquivo com dois donos ao mesmo tempo)

Continuam do plantão: os barris `src/index.ts`, configs, `test/support`, `packages/format/**`, `docs/FORMATO.md`,
`docs/CONTRATO_MUDANCAS.md`, `render/src/index.ts`, `runtime/src/dom/game.ts`, `deploy/src/{index,limits}.ts` — precisou?
"Pedidos" no `CONTRACT.md` do pacote e um contorno.

- **PACK** (portas 6720–6729): `deploy/src/packages.ts`, `deploy/src/media-packs.ts` (novo), `deploy/src/site.ts` (só o
  conjunto de comprimidos para `media/packs/*.bin`), `deploy/src/types.ts` (só `ItchZipTarget.packMedia`),
  `deploy/src/config.ts` (só as constantes `PACK_*`), `deploy/test/pe43-*`, `packages/deploy/CONTRACT.md`;
  `cli/src/commands/export.ts` (as opções e a linha do resumo), `cli/test/pe43-*`; `player/src/media-packs.ts`,
  `player/src/assets.ts`, `player/src/version/assets.ts`, `player/src/offline.ts`, `player/test/pe43-*` (inclusive e2e).
  A seção do player no `CONTRACT.md` vai no relatório (o plantão copia no fechamento). NÃO toca: `format/**`,
  `render/**`, `runtime/**`, `player/src/{app,main,reading,vn}.ts`, `vite.config.ts`, `deploy/src/{index,limits}.ts`.
- **BOOT** (portas 6730–6739): `player/src/app.ts`, `player/src/main.ts`, `player/src/sw-warm.ts` (novo),
  `player/src/reading.ts`, `player/src/vn.ts` (só o que o `ReadingHost` pedir), `player/src/style.css` (só as regras do
  girar/leitura, se preciso), `player/vite.config.ts` (só `runtimeCaching`, e só com medida), `player/test/pe44-*`,
  `pe45-*` (inclusive e2e), `packages/player/CONTRACT.md` (a sua seção). NÃO toca: `runtime/**`, `render/**`,
  `format/**`, os arquivos do PACK.
- **REVEAL** (portas 6740–6749): `runtime/src/dom/game-runtime.ts` (o `enter`, a escolha do teto e o começo da
  transição), `runtime/src/dom/browser.ts` (`runTransition`, se o repro pedir), `runtime/src/core/config.ts` (as
  constantes `REVEAL_*`/`READY_TIMEOUT_SLOW_MS`), `render/src/slide.ts` (+ `node.ts`/`paint.ts` só para o
  `holdUndecoded`), `runtime/test/pe46-*`, `render/test/pe46-*`, `player/test/e2e-pe46-*`, `packages/runtime/CONTRACT.md`
  e `packages/render/CONTRACT.md` (as suas seções). NÃO toca: `player/src/**`, `format/**`, `deploy/**`, `cli/**`,
  `render/src/index.ts`, `runtime/src/dom/game.ts`.

Regras para as três (além do `CLAUDE.md` e do PLANO_F8 §1): nada de NENHUM jogo de verdade no repositório (repros com
`demo`, ANA/CAIO, imagens geradas); um site que não usa nada novo: mesma saída funcional (o pacote web comum IGUAL);
projetos importados: comportamento igual; saves antigos carregam (nenhum campo de save muda); a CLI e o build
funcionando a cada momento (um jogo de teste os usa): código novo primeiro, a ligação no fim em poucas edições; Edge
(`channel: 'msedge'`), perfis e portas PRÓPRIOS (a 5930 é do Erick; não tocar nos `AppData\Local\Temp\sbr*` de outra
sessão); rede lenta/offline pela emulação do CDP; teste que falhar por TEMPO roda de novo sozinho antes de virar defeito;
portão `npm run gate -- <pacote> --paths <seus caminhos>` verde; apagar os temporários grandes no fim; ao terminar, o
`CONTRACT.md`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-31 | plantão (S0) | `format/src/types/build.ts`, `validate/schemas.ts`, `build-media.ts` (novo), `src/index.ts`, `test/pos-f8-pe43-46.test.ts` (novo, 5 testes), `docs/FORMATO.md` §12 | `BuiltFile.pack`, `BuildManifest.packs`, `builtFileFetchPath`/`builtFilesOf`/`mediaPackIssues`, `MEDIA_PACK_DIR` | PE43 | sim: opcionais; sem os campos o validador e as regras dão o de hoje |
| 2026-10-31 | plantão (S0) | `render/src/index.ts` | `AssetResolver.prepare?`, `SlideView.holdUndecoded?` | interfaces PACK/REVEAL | aditivo (opcionais) |
| 2026-10-31 | plantão (S0) | `runtime/src/dom/{game,game-runtime}.ts`, `runtime/test/pe43-44-s0-hooks.test.ts` (novo, 3 testes) | `prepare` antes de montar e na pré-carga (`mountAssetIds`); `GameEvent loadFailed` (`isNetworkFailure`) | PE43, PE44 | aditivo: sem `prepare` nada muda; evento novo |
| 2026-10-31 | plantão (S0) | `player/src/media-packs.ts` (novo), `player/src/app.ts` (1 chamada) | `bootAssetIds` e o `prepare` do tema no boot | PE43 | sem `prepare` no resolvedor (hoje): nada |

**Medido neste S0.** Os 4 pedidos confirmados (tabela acima; o "quadro anterior volta" do PE46 fica para a REVEAL
reproduzir). Portões: `format` 27 arquivos / 581 testes; `runtime` 70 (+1 pulado) / 723 (+5 pulados); `render` 9 / 100;
`player` 73 (+1 pulado) / 420 (+6 pulados); prettier dos arquivos tocados ok; `npm run typecheck` **29/29 ok**. O
`packages/player/dist` NÃO foi remontado neste S0 (a única mudança do player — o `prepare` do tema — não faz nada sem
pacotes; a CLI segue copiando o dist de antes); as trilhas remontam.

#### Fechamento do plantão (PE43–PE46; 31/10/2026)

**Estado final.** As três trilhas verificadas: BOOT e REVEAL "pass"; PACK "needs_fixes" → os 3 achados corrigidos pela
própria trilha (a recusa sem a marca do leitor voltou a ser a de SEMPRE do limite — o `packages.test.ts` de 1.001
arquivos verde de novo; a recusa cita o slide que troca imagem por expressão). O `e2e-w18` celular-02 (pedido da
REVEAL: o aquecimento repetia o download cancelado) já estava consertado pela BOOT com `controlledAt` (só entram os
pedidos que COMEÇARAM antes de o SW assumir) — verde no portão do player abaixo. Feito pelo plantão no fechamento:

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-31 | plantão (fechamento) | `packages/player/dist`, `packages/editor/dist` (`npm run build`) | o bundle do player com o leitor (`vnbobo-media-packs/1`) | pedido da PACK: sem a marca o `export --itch` acima de 1.000 arquivos recusava (a recusa de sempre) | sim: sem pacotes o player faz o de antes |
| 2026-10-31 | plantão (fechamento) | `deploy/src/index.ts` | o barril exporta `mediaPacksLine`, `planMediaPacksData`, `MediaPacksPlanData` | pedido da PACK (o Publicar do editor pode mostrar "Imagens agrupadas") | aditivo |
| 2026-10-31 | plantão (fechamento) | `deploy/src/publish-file.ts`, `deploy/test/oncall-pe43-publish-file.test.ts` (novo, 3 testes) | o alvo `itch-zip` do `publish.json` aceita `packMedia` (`auto`/`always`/`never`; errado = erro; a serialização o mantém, depois de `page`) | pedido da PACK (antes o validador o descartava com aviso) | sim: ausente = `auto`, como antes |
| 2026-10-31 | plantão (fechamento) | `player/test/e2e-oncall-pe43-46.test.ts` (novo; portas 6790–6799) | as três trilhas juntas no Edge: sintético com 1.060 imagens → `vnbobo build` → `itchZipDriver` → zip DESCOMPACTADO e servido; Slow 4G entrada fria; SW, UMA visita → offline; pausa desenhada em pé | critério de aceite do conjunto | teste |
| 2026-10-31 | plantão (fechamento) | `docs/FORMATO.md` §12 | o que vai para pacote (só imagens dos SLIDES < 1 MB; miniaturas SOLTAS) e a regra da imagem por expressão | pedido da PACK (a frase "imagens e miniaturas agrupadas" não batia com o desenho) | texto |
| 2026-10-31 | plantão (fechamento) | `packages/player/CONTRACT.md`, `packages/deploy/CONTRACT.md` | a seção PE43 do player (texto da PACK) e a do fechamento | pedido da PACK | texto |

Pedido da PACK NÃO atendido (com motivo): mandar o aviso de miss do leitor ao registro do player (`{ fetch, log }` no
`versionedAssetResolver` do `app.ts`) — o `deps.fetch` do app não tem `blob()` e o e2e do PACK conta o miss pelo
console; nenhum miss foi medido em nenhuma rodada. Fica no `console.warn`.

Ligações conferidas (PACK ↔ BOOT ↔ REVEAL): os pacotes moram em `game/media/packs/` → o `CacheFirst` de `game/media/`
do SW os guarda (nada novo no `vite.config.ts`); o aquecimento da 1ª visita (PE44) re-busca pelo SW os pacotes do
resource timing e o `bootUrls` prepara os do 1º slide; o `prepare` termina ANTES de montar, então a visão nova só
espera o `decode()` das `blob:` (da memória) e o `holdUndecoded` (PE46) segura a imagem grande solta; o pacote que
falta sem rede falha com `TypeError` → `loadFailed` com `network` → o aviso "sem conexão" (PE44).

Docs: `docs/FORMATO.md` §12, `docs/COMO_USAR.md` ("Pacote do itch.io com muitas imagens", "Sem internet depois de uma
visita só", "Rede lenta"), `docs/ROADMAP.md`, os `CONTRACT.md` de player e deploy. `docs/EDITOR.md`: o editor não
mudou (o Publicar no itch.io ganha o `auto` sem mudar a interface).

**Medido** (Edge headless instalado, build de PRODUÇÃO, máquina carregada). e2e do conjunto **4/4 verdes** (65 s):
zip do itch com **50 arquivos** (1.060 imagens em pacotes + o fundo grande solto; sem agrupar seriam 1.093), **17 pacotes**, maior
472.116 B, o fundo de 1,4 MB SOLTO, `mediaPackIssues` = []. **Slow 4G** (CDP 562,5 ms / 180.000 B/s; o Edge informa
`effectiveType` `3g` → teto de 8 s), entrada FRIA num slide com 10 imagens agrupadas + o fundo solto, 803 quadros
amostrados: **0 quadros** com imagem visível antes do `decode()`, **0 `<img>` incompleto visível**, 0 miss, 11/11
imagens inteiras; a visão entrou 12.221 ms depois do `goto` (≈ 3,4 s do pacote + o teto de 8 s), a última imagem
decodificou em 12.634 ms. **SW, perfil novo, UMA visita** (título → Novo jogo → 3 slides): 17 arquivos de `game/` no
cache (1 pacote); sem rede → recarregar: título em **265 ms**, **Continuar** volta ao `cap1.s3` com 10/10 imagens por
`blob:` vindas do pacote do cache, o toque seguinte entra no `cap1.s4` (10/10); o capítulo nunca baixado: 3
tentativas = **1 aviso** "sem conexão" e o jogo fica no slide; 0 `pageerror`. **Pausa desenhada em pé**: `.nvp-reading`
falso, "↻ Gire o celular" por cima de todo botão, pausado; deitado de novo: o mesmo slide e o botão da pausa com 53 px
(≥ 44). **Build:** `packages/{player,editor}/dist` remontados (bundle do player 796.459 B, +10 KB). **Parte app do
portátil:** **2.792.659 B** ≤ 3 MB (web 1.979.722, servidor 545.859, player 264.141, outros 2.937).
Portões: `format` 27 / 581; `render` 10 / 104; `runtime` 71 (+1 pulado) / 726 (+5 pulados); `deploy` 24 / 249 (+2 todo, com o teste novo); `player` + `player-e2e` **80 (+1 pulado) / 452 (+6 pulados)** (inclusive `e2e-w18`, os e2e das trilhas e o do conjunto); `cli` 43 arquivos / 377 + 1 pulado com 2 falhas de TEMPO/carga (`roteiro-integrar` EPERM no rename do Windows e `roteiro-tremor-edge` 1 px) que passaram rodados de novo sozinhos (2/2, 11 testes); prettier dos arquivos tocados ok; `npm run typecheck` **29/29 ok**; `npm run lint` **ok**; privacidade `tree`: classe A bloqueando **0** (2.208 arquivos; classe B 1.185; nenhuma entrada nova na lista de permissões).

**Pendente (com dono):** (1) o `prepare` dos pacotes NÃO entra no teto do `ready()` (a visão só monta depois do
pacote; em Slow 4G um pacote de ~0,5 MB soma ~3 s ao teto — medido acima): aceitável (nunca imagem pela metade; o
quadro anterior fica parado) — rever com o Android de verdade no E5 (runtime); (2) a raiz invisível usa `visibility`:
uma parte de texto com `visible: true` explícito em t=0 apareceria entre o `prepareTimeline` e a revelação se um HUD
ou módulo de script demorar (achado menor da verificação da REVEAL; não reproduzido; não é regressão) — runtime;
(3) depois de visitar COM rede uma revisão nova, o Continuar sem rede de um save numa seção que mudou de hash e nunca
foi buscada volta ao título (achado menor da verificação da BOOT; igual a antes do PE44) — player; (4) o aviso de miss
do leitor no `console.warn` (acima). O `npm test` GLOBAL fica para o arquiteto (máquina parada).

### Pedidos da adoção do itch.io (PE47–PE50) (arquiteto de plantão, S0; 31/10/2026)

Desenho, formato e divisão de donos dos pedidos PE47–PE50 do jogo de teste (fora do repositório; lidos como DADOS — os
repros abaixo são SINTÉTICOS: a fixture `minimal`, o título desenhado de `player/test/f8-title-fixture.ts`, imagens de
ruído, capítulos `cap1`…`cap3`). Base: `ed26260` (PE43–PE46), árvore limpa. Duas trilhas depois deste S0, em paralelo
(sem arquivo com dois donos): **LOAD** (PE47 + R1-06) e **PACKER** (PE48 + PE49 + PE50).

**Confirmado (repro sintético medido neste S0 — scripts e saídas em `local/.cache/f8k/repro/`, privado):**

| Pedido | Repro sintético | Resultado medido | Onde mora |
|---|---|---|---|
| PE47 (média) | `minimal` + título desenhado + `cap1` com 36 PNG de ruído 400×400 (um por slide); o slide frio `cap1.s36` cita 8 imagens de 8 slides diferentes → `vnbobo build` → `itchZipDriver` com `packMedia: 'always'` (10 pacotes; o slide frio pede **8 pacotes = 3.526.810 B** × 881.606 B das 8 imagens soltas). Edge, Slow 4G (CDP 562,5 ms / 180.000 B/s), cache desligado | entrada fria `?slide=` (do "Toque para jogar" ao slide): **21.918 ms com pacotes × 7.373 ms solto**; **Continuar do título desenhado** (save no slide frio): **21.958 × 7.116 ms**; `.nvp-busy` NUNCA apareceu (nem no site solto); o 2º toque no Continuar aos 2,1 s foi descartado pelo runtime (`navigating`) sem nenhum sinal na tela | `runtime/src/dom/game-runtime.ts#loadResolved` (o `await prepare` inteiro antes de montar, fora do teto do `enter`) e `createPreloader.load` (a pré-carga disputa a rede); `player/src/media-packs.ts` (sem prioridade); `player/src/app.ts#showBusy` (só com `!game.slide` — no título desenhado há slide); `deploy/src/media-packs.ts` (imagem reusada mora no pacote do 1º uso) |
| R1-06 (baixo) | `MediaPackStore` (node) atravessando 6 seções de 3 capítulos (150 imagens, 14 pacotes, 6 MB), um `prepare` por slide | URLs `blob:` vivas **49 → 70 → 96 → 110 → 136 → 150**, **0 revogadas** (o LRU de 48 MB nunca chega) | `player/src/media-packs.ts` (só o LRU por bytes revoga) |
| PE48 (baixa) | `planMediaPacks` (node) com `characters[0].icon` e `sprites.feliz` mostrados por uma fala (`line.speaker` + `expression`) | as duas imagens **SOLTAS** (o `walkImageStrings` do `project.json` fora de `assets` as conta como "fora dos slides"; o slide CRU não as cita — só o RESOLVIDO) | `deploy/src/media-packs.ts` (passos 1 e 2: slides crus + varredura de `characters`/`layouts`) |
| PE49 (baixa) | o mesmo `planMediaPacks`: 3 capítulos × 2 seções, 120 imagens próprias + 30 compartilhadas (cada seção reusa algumas) | "Baixar capítulo" de `cap2`/`cap3` (o plano por asset → `builtFileFetchPath`): **4.400.000 B × 2.800.000 B soltos (+57,1 %)**, 10 pacotes dos quais 6 trazem imagens de outro capítulo; um slide frio de `cap3` pede 2 pacotes (1.040.000 B) por 2 imagens (80.000 B) | `deploy/src/media-packs.ts` (a imagem compartilhada mora no pacote do 1º capítulo que a usa) |
| PE50 (baixa) | leitura do código + o `build` comum | o `.zip` e o itch saem SEM `game/retained.json` (`deploy/src/packages.ts`, de propósito desde o D1); o player com service worker o pede a cada recuperação/limpeza (`player/src/version/recovery.ts#pruneNow` → `caches.ts#readRetained`, `cache: 'no-store'`) → 404. O `vnbobo build` sempre o grava (`cli/src/commands/build.ts`): só o export falta. O 404 no console não foi medido no Edge neste S0 (o PACKER mede o "0 404") | `deploy/src/packages.ts` |

Os cinco confirmados. Nota do PE47: no site SOLTO o título desenhado também não mostra sinal de carga (7,1 s parado) —
o sinal vale para os dois.

**Formato (feito neste S0 — OPCIONAL; ausente = PE43; FORMATO §12, "Pacotes de mídia"):** `MediaPackInfo.sections?:
string[]` (as seções `"<cap>/<seção>"` cujos slides RESOLVIDOS citam arquivos do pacote, ordem do projeto, sem
repetir), validador (`array(nonEmpty)`), a regra cruzada em `mediaPackIssues` (seção existe em `sections`, sem
repetir) e o atalho `mediaPacksForSections(manifest, seções)` (pacotes COM índice que citam alguma das seções) em
`format/src/build-media.ts`. **A marca do leitor continua `vnbobo-media-packs/1`**: nada muda em COMO se lê um pacote
(o leitor de antes ignora `sections` — o validador só avisa campo desconhecido; o runtime de `ed26260` já prepara o
slide RESOLVIDO, então as poses do PE48 agrupadas funcionam também num player de `ed26260`).

**Interfaces (feitas neste S0 — as trilhas trabalham contra elas):**

- `@vnbobo/render`: `AssetResolver.prepare?(assets, signal?, opts?: PrepareOptions)` com `PrepareOptions.background?:
  boolean` (a pré-carga: o leitor só começa a buscar o que ela pede depois que nenhum `prepare` de primeiro plano
  estiver pendente) e `SlideView.rebindImages?({ fadeMs }): number` (pede de novo as URLs ao resolvedor e troca as que
  mudaram, com a regra do `holdUndecoded`). Os dois a implementar pela LOAD.
- `@vnbobo/runtime` (`dom/game.ts` + `game-runtime.ts#navigate`, LIGADO neste S0): `GameEvent { type: 'navigation';
  active: boolean }` — o par começo/fim de toda navegação aceita (a descartada não emite; a que falha fecha o par).
  Durante a navegação o runtime já ignora a entrada do jogador no slide da tela (`processInput`); o player usa o par
  para o sinal de carga e a guarda das telas de menu.

#### Os pedidos — desenho (normativo para as trilhas)

| Pedido | Desenho | Dono | Critério de aceite medido |
|---|---|---|---|
| PE47 — teto (runtime) | Só na ENTRADA (`enter`; o Continuar, o Carregar, os Capítulos e o `?slide=` passam por ela): `loadResolved` ganha um prazo. O teto `entryReadyTimeoutMs` (4 s; 8 s em rede lenta — PE46) passa a contar do COMEÇO do `prepare` (depois do pedaço e da resolução, que já tinham o caminho deles): espera o `prepare` (primeiro plano) até o teto; rejeitou ANTES = o slide não entra (como hoje: `loadFailed`); não acabou no teto = monta assim mesmo, o `ready()` recebe o que sobra do teto (≥ 0) e vem o `holdUndecoded`; quando o `prepare` termina, `view.rebindImages({ fadeMs: revealFadeMs })` (cada imagem aparece com o fade quando o pacote dela chega); rejeitou DEPOIS de entrar = registro `warn` + `loadFailed { network }` (o aviso do PE44) e as imagens ficam vazias até a próxima entrada (que prepara de novo). Pré-carga: `createPreloader.load` chama `prepare` com `{ background: true }`. Pausa desenhada, HUD e captura (`still`): como hoje (esperam o `prepare`) | LOAD | o repro deste S0 (8 imagens em 8 pacotes, Slow 4G, cache desligado): do toque ao slide revelado **≤ o tempo do site solto + 3,5 s** (≈ o de UM pacote de 512 KB nesta rede) **no `?slide=` E no Continuar do título desenhado** (hoje 21,9 × 7,4 s e 22,0 × 7,1 s); depois da revelação, toda imagem completa (`naturalWidth > 1`) quando o pacote chega, **0 quadros** com imagem pela metade (a amostragem do PE46), **0 misses**; o fim de todas as imagens ≤ o de hoje + 1 s; rede normal: `timing.totalMs` de 20 entradas aquecidas, p50/p95 antes × depois, diferença ≤ 16 ms |
| PE47 — leitor (player) | `MediaPackStore`: fila com prioridade — o pacote pedido só por `prepare` de FUNDO espera não haver `prepare` de primeiro plano pendente (não cancela o que já baixa); um arquivo agrupado cujo pacote está A CAMINHO por um `prepare` de primeiro plano que venceu o teto devolve a URL provisória (`MISS_IMAGE_URL`, PNG 1×1 transparente) e conta `stats.pending` (sem aviso); o miss de verdade (sem `prepare` nenhum) continua como no PE43. O `versionedAssetResolver` repassa `opts` | LOAD | unitário: `prepare` de fundo não busca enquanto há primeiro plano pendente (ordem dos `fetch` medida); `pending` ≠ `misses`; o e2e do PE43 e o do plantão PE43–46 verdes |
| PE47 — sinal e guarda (player) | Numa TELA DE MENU — o título desenhado (`onTitleSlide`) e as telas nativas Carregar/Capítulos —, `navigation { active: true }` → depois de `BUSY_DELAY_MS` (400 ms) o MESMO `.nvp-busy` "Carregando…" (`role="status"`) dos Capítulos, e a guarda: nenhum botão da tela de menu reage (o runtime já ignora a entrada no slide; o player ignora os slots/linhas das telas nativas e as teclas do título — `attachTitleKeys`) até `navigation { active: false }` (qualquer desfecho) ou `loadFailed`. Fora das telas de menu: como hoje (o `showBusy` do 1º slide) | LOAD | Edge, o repro deste S0, Continuar do título desenhado e Carregar (slot) em Slow 4G: o "Carregando…" visível **≤ 1 s** depois do toque e até a revelação; **3 toques** em outros botões da tela durante a entrada → **0 ação** (nenhum `menu`/`saveLoaded`/navegação nova; o slide final é o do save); a entrada que falha (sem rede) libera a tela (o toque seguinte funciona); os testes do título (`title-f8`, `pe36-title`) intocados |
| R1-06 — memória | Política por SEÇÃO no `MediaPackStore`: o player avisa a troca de seção (`enterSection("<cap>/<seção>")`, a partir do evento `slide` e das listas de slides do projeto de navegação); na troca, revoga os pacotes que nenhum `prepare`/`urlFor` usou desde o COMEÇO da seção anterior — ficam os da seção atual e da vizinha (a anterior; a seguinte entra pela pré-carga), os dos 2 últimos `prepare` e, havendo índice, os de `MediaPackInfo.sections` que citam a atual ou a seguinte. O LRU de 48 MB continua como teto. Galeria, histórico e voltar: toda montagem faz `prepare` → recria sob demanda (do cache do SW/HTTP) | LOAD | node (o repro deste S0) e Edge: atravessando 6 seções, URLs vivas a cada troca **≤ as dos pacotes da seção atual + a anterior** (hoje sobem até 150), revogadas > 0; voltar 2 seções e reabrir a galeria: **0 misses**, toda imagem completa; Blobs vivos no fim ≤ os de 2 seções |
| PE48 — o quê | `planMediaPacks` conta o slide RESOLVIDO (`createSlideResolver` com o contexto do projeto — personagens, layouts, assets — e todos os pedaços lidos): o conjunto de cada slide = `collectAssetIds(resolvido.slide)` (a mesma conta do `mountAssetIds` do runtime, menos o mundo — as imagens trocadas por ação já estão nas ações). A varredura "fora dos slides" deixa de olhar `characters` e `layouts` (cobertos pela resolução); continuam soltos tema/telas (`player`), tabelas, scripts, parâmetros de módulo/desafio, expressão, ≥ 1 MB, não-raster. Slide que não resolve: as imagens dele soltas. `MediaPackLayout.loose` = `{ reason, files, bytes }[]` com os motivos `tema` · `tabela` · `script` · `parametro` · `expressao` · `grande` · `formato` · `fora-dos-slides` · `compartilhada` (PE49) · `nao-resolvido`; o resumo do export ganha "Imagens soltas: N (X MB) — tema: a, grande: b, …" | PACKER | node/deploy: o sintético do S0 com fala → `icon` e `sprites` AGRUPADOS; uma imagem só citada em `characters` (nenhuma fala a usa) fica solta com `fora-dos-slides`; Edge (zip do itch servido): slide com fala e retrato → retrato por `blob:`, **0 misses**; o resumo do export lista as soltas por motivo (teste da CLI); `mediaPackIssues` = []; os testes do PE43 verdes |
| PE49 — pacotes por capítulo | Para cada arquivo agrupável: o conjunto de CAPÍTULOS que o usa (slides resolvidos) e o 1º uso (capítulo → seção → pedaço → slide → asset → variante). Grupo = `ch:<id>` (um capítulo só) ou `set:<ids ordenados>` (mais de um — inclusive `launcher`). Pacotes por grupo na ordem do 1º uso do grupo, fechando em `PACK_TARGET_BYTES` (a regra "o slide não se divide" vale dentro do grupo); grupo `set:` com UM arquivo fica solto (`compartilhada`). Se a lista final passar de `maxFiles`, os grupos `set:` voltam para o pacote do 1º capítulo (o PE43), do menor para o maior, até caber — e o resumo diz quantas. `MediaPackInfo.sections` preenchido. "Baixar capítulo": o plano por asset (`builtFileFetchPath`) já pede só os pacotes que têm imagens do capítulo — com grupos por capítulo, sem sobra; `offline.ts` só muda se a medida mandar | PACKER | o sintético do S0 (ou equivalente em `deploy/test`): "Baixar capítulo" **≤ +3 % dos bytes soltos** (hoje +57,1 %) e 0 pacote com imagem de capítulo que não é baixado junto; o slide frio do repro PE47 pede ≤ 2 pacotes; o sintético de 1.060 imagens do plantão PE43–46 continua ≤ 1.000 arquivos (medir arquivos e pacotes antes × depois, aumento ≤ 5 %); Edge: "Baixar capítulo" num site com pacotes → sem rede o capítulo joga com 0 requisição falha; `mediaPackIssues` = []; mesmo site = mesmos bytes do zip (2 rodadas) |
| PE50 | `deploy/src/packages.ts`: o `.zip` e o pacote do itch.io gravam `game/retained.json` com os bytes exatos `{"files":[]}` (num envio que substitui tudo não há pedaço retido; o arquivo existe para o player não receber 404). Conta no limite (+1 arquivo). O `vnbobo build` e o site comum: iguais | PACKER | os dois pacotes contêm o arquivo com esses bytes (teste do deploy); Edge com service worker (`?sw=1`) no zip do itch servido: título → Novo jogo → 3 slides → recarregar: **0 respostas 404** e 0 "Failed to load resource" no console; o critério do PE43 "zip com o MESMO sha256 de hoje" passa a ser "mesmo site = mesmos bytes (2 rodadas)" (o arquivo novo muda o hash uma vez) |

**Compatibilidade (COMMON):** formato só com campo OPCIONAL (`sections`); marca do leitor `/1` (o player novo lê os
pacotes do PE43; o player de `ed26260` lê os pacotes novos); build/export de projeto sem pacotes: igual (o pacote web
ganha só o `retained.json` vazio); imagens: bytes iguais (concatenação crua); projetos IMPORTADOS: o agrupamento só
roda no export do itch — iguais; saves: nenhum campo muda; sem dependência nova.

#### Donos (sem arquivo com dois donos ao mesmo tempo)

Continuam do plantão: os barris `src/index.ts`, configs, `test/support`, `packages/format/**`, `docs/FORMATO.md`,
`docs/CONTRATO_MUDANCAS.md`, `render/src/index.ts`, `runtime/src/dom/game.ts`, `deploy/src/{index,limits,types}.ts`,
`player/vite.config.ts`, `packages/player/dist` (remontado no fechamento; as trilhas usam o `buildPlayerOnce` nos e2e)
— precisou? "Pedidos" no `CONTRACT.md` do pacote e um contorno.

- **LOAD** (portas 6210–6219): `runtime/src/dom/game-runtime.ts` (`loadResolved`/`enter`/pré-carga/`rebindImages`; o
  `emit` do par `navigation` pode mudar de lugar, sem mudar o contrato), `runtime/src/core/config.ts` (só constantes
  novas `LOAD_*`), `runtime/test/pe47-*`, `render/src/slide.ts` (+ `node.ts`/`paint.ts` só para o `rebindImages`),
  `render/test/pe47-*`, `player/src/media-packs.ts`, `player/src/version/assets.ts`, `player/src/assets.ts`,
  `player/src/app.ts` (sinal, guarda, `enterSection`), `player/src/title/{title,menus}.ts` e `player/src/saves/slots.ts`
  (só a guarda), `player/src/style.css` (só a regra do sinal, se preciso), `player/test/pe47-*`, `r106-*`,
  `e2e-pe47-*`, as seções LOAD de `packages/{runtime,render}/CONTRACT.md` (a do player vai no relatório). NÃO toca:
  `format/**`, `render/src/index.ts`, `runtime/src/dom/game.ts`, `deploy/**`, `cli/**`, `player/src/offline.ts`,
  `player/src/main.ts`, `vite.config.ts`.
- **PACKER** (portas 6220–6229): `deploy/src/media-packs.ts`, `deploy/src/packages.ts`, `deploy/src/config.ts` (só
  constantes `PACK_*`), `deploy/test/pe48-*`, `pe49-*`, `pe50-*`, a seção PACKER de `packages/deploy/CONTRACT.md`;
  `cli/src/commands/export.ts` (as linhas do resumo), `cli/test/pe48-*`, `pe50-*`; `player/src/offline.ts` (SÓ se a
  medida do PE49 mandar) e `player/test/pe49-*`, `e2e-pe49-*`, `e2e-pe50-*`. NÃO toca: `format/**`, `render/**`,
  `runtime/**`, `player/src/**` fora do `offline.ts`, `deploy/src/{index,limits,types}.ts`, `vite.config.ts`.

Regras para as duas (além do `CLAUDE.md` e do PLANO_F8 §1): nada de NENHUM jogo de verdade no repositório (repros com
`demo`/`cap1`…, imagens geradas); a CLI e o build funcionando a cada momento (um jogo de teste os usa): código novo
primeiro, a ligação no fim em poucas edições; Edge (`channel: 'msedge'`), perfis e portas PRÓPRIOS (a 5930 é do Erick;
não tocar nos `AppData\Local\Temp\sbr*` de outra sessão); rede lenta/offline pela emulação do CDP; teste que falhar por
TEMPO roda de novo sozinho antes de virar defeito (o `e2e-w18` celular-02 é instável sob carga); portão
`npm run gate -- <pacote> --paths <seus caminhos>` verde; apagar os temporários grandes no fim; ao terminar, o
`CONTRACT.md`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-31 | plantão (S0) | `format/src/types/build.ts`, `validate/schemas.ts`, `build-media.ts`, `test/pos-f8-pe47-50.test.ts` (novo, 3 testes), `docs/FORMATO.md` §12 | `MediaPackInfo.sections`, regra cruzada em `mediaPackIssues`, `mediaPacksForSections`; §12: conta do slide resolvido (PE48), pacotes por capítulo (PE49), `retained.json` vazio no export (PE50) | PE48, PE49, PE50 | sim: opcional; sem o campo, o de antes |
| 2026-10-31 | plantão (S0) | `render/src/index.ts` | `PrepareOptions` (`background`), 3º parâmetro de `AssetResolver.prepare?`, `SlideView.rebindImages?` | interfaces da LOAD | aditivo (opcionais) |
| 2026-10-31 | plantão (S0) | `runtime/src/dom/{game,game-runtime}.ts`, `runtime/test/pe47-s0-navigation-event.test.ts` (novo, 2 testes) | `GameEvent { type: 'navigation'; active }` emitido em par por `navigate` | PE47 (sinal e guarda) | aditivo: evento novo |

**Medido neste S0.** Os 5 confirmados (tabela acima). Portões: `format` 28 arquivos / 584 testes; `render` (só o
barril) verde; `runtime` 72 (+1 pulado) / 728 (+5 pulados); `player` (unitários) 46 arquivos / 324 testes (o `npm run gate -- player` com os e2e fica para as trilhas; nenhum arquivo do player mudou); prettier dos arquivos
tocados ok; `npm run typecheck` **29/29 ok**. O `packages/player/dist` NÃO foi remontado (nada do player mudou).

#### Fechamento (arquiteto de plantão; 31/10/2026)

As duas trilhas feitas e verificadas (LOAD: verificação `pass` com 4 achados menores; PACKER: `pass` com 2 menores),
sem commit. **Estado final por pedido:**

| Pedido | Estado | Medido (Edge, Slow 4G 562,5 ms / 180.000 B/s, cache desligado; repros SINTÉTICOS) |
|---|---|---|
| PE47 | feito | repro do S0 (8 imagens em 8 pacotes, montados à mão no formato `/1`): `?slide=` **21.941 → 9.050 ms** (solto 7.239); Continuar do título desenhado **21.894 → 9.025 ms** (solto 7.148); Carregar → slot 21.952 → 9.057 ms; fim de todas as imagens +0,12 s; 0 quadros pela metade em 782; 0 misses; "Carregando…" aos 448–491 ms sem buraco; 3 toques = 0 ação; sem rede a guarda sai; rede normal p50/p95 309,6/317,4 → 310,3/317,6 ms. Projeto do plantão (1.080 imagens, pacotes do PE49): Continuar frio **4.445 ms** ≤ teto + 1 pacote (8.000 + 3.745 + 2.000 de folga do pedaço); o slide frio pede 1 pacote; "Carregando…" aos 539 ms; toque duplo + 3 toques = 1 navegação |
| R1-06 | feito | projeto do plantão, 6 seções: URLs vivas 222/362/431/361/430/360 ≤ as dos pacotes do índice da anterior+atual+seguinte (362/578/571/571/575/360); 718 revogadas; voltar 2 seções e a "galeria" (imagens de 2 capítulos): 0 miss, 40/40 `blob:` completas |
| PE48 | feito | poses e retratos citados por fala AGRUPADOS (Edge: a fala fria com o retrato por `blob:`); a pose sem fala solta (`fora-dos-slides`); resumo "Imagens soltas: N (X) — motivo: n" |
| PE49 | feito | "Baixar capítulo" **+0,0 %** dos bytes soltos (antes +56,5–57,1 %); Edge com SW: o download do `cap2` guardou **exatamente** os 6 pacotes do índice do `cap2` (0 a mais, 0 a menos); slide frio do repro PE47: 8 → 2 pacotes |
| PE50 | feito | `.zip` e itch com `game/retained.json` = `{"files":[]}`; Edge com SW: **0 respostas 404**, 0 "Failed to load resource" (sem o arquivo: o 404 de antes) |

**Ligações e achados resolvidos no fechamento:**

- Barril do deploy: `mediaPacksLooseLine`, `RETAINED_EMPTY`, `LOOSE_REASONS`, `LooseReason`, `LooseImages`; a CLI usa a
  linha do deploy (a cópia saiu). FORMATO §12: pacotes de reuso (`PACK_REUSE_GAP_SLIDES` = 4), solto `compartilhada`
  e os motivos.
- Player (achado 1 da verificação da LOAD): a guarda e o "Carregando…" valem também para um `startGame` das telas
  NATIVAS com um slide na tela (pausa → Carregar/Capítulos); sem slide na tela (título nativo → jogo) continua o
  caminho de sempre (a pausa com "Sair para o título" durante o 1º slide não é bloqueada).
- Runtime (achado 3): a rejeição tardia do `prepare` não chama mais `rebind()` (evitava um miss com recarga muda).
- Declarados nos CONTRACTs: o HUD com imagens agrupadas e o `carryRestore` ainda esperam o `prepare` inteiro (achado 2
  — pendente, sem repro: nenhum projeto sintético tem HUD agrupado); o limite da entrada fria é **teto + um pacote**
  (achado 4).
- `e2e-pe49-pe50` passou para as portas da PACKER (6220–6229). E2e de ponta a ponta novo:
  `player/test/e2e-oncall-pe47-50.test.ts` (portas 6290–6299; 5 testes verdes; zip com 62 arquivos, 17 pacotes, 2
  soltas).

**Compatibilidade:** marca do leitor `vnbobo-media-packs/1` (o player novo lê os pacotes do PE43; o de `ed26260` lê os
novos — `sections` é opcional); build/export sem pacotes iguais (o `.zip`/itch só ganham o `retained.json` vazio);
imagens com os mesmos bytes; projetos importados e saves: nada muda; sem dependência nova.

**Portões e peso (fechamento):** `deploy` 27 / 259 (+2 todo); `cli` 45 / 383 (+1 pulado); `runtime` +e2e 73 (+1
pulado) / 733 (+5 pulados); `player` + `player-e2e` 86 / 475 (+6 pulados) com 1 falha de PIXEL sob carga
(`e2e-f8-sensitive`, 1.129 px num quadro — só `goto`/`?slide=`, nada que a guarda toque) que passou rodada de novo
sozinha (2/2); `e2e-oncall-pe47-50` 5/5; `npm run typecheck` **29/29 ok**; `npm run lint` **ok**; privacidade `tree`:
classe A bloqueando **0** (2.224 arquivos; nenhuma entrada nova na lista de permissões). **Build:**
`packages/{player,editor}/dist` remontados (bundle do player 802.874 B, +6,4 KB). **Parte app do portátil:**
**2.797.871 B** ≤ 3 MB (web 1.980.783, servidor 547.843, player 266.308, outros 2.937).

**Pendentes:** (1) HUD/`carryRestore` dentro do teto (acima); (2) o `npm test` GLOBAL fica para o arquiteto (máquina
parada); (3) o jogo de teste: exportar de novo para o itch.io e conferir (relatório do plantão).

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-31 | plantão (fechamento) | `deploy/src/index.ts`, `cli/src/commands/export.ts` | exports do PE48–PE50 no barril; a CLI usa `mediaPacksLooseLine` | pedido 1 da PACKER | aditivo |
| 2026-10-31 | plantão (fechamento) | `player/src/app.ts`, `runtime/src/dom/game-runtime.ts` | guarda nas telas nativas com slide; sem `rebind()` na rejeição tardia | achados 1 e 3 da verificação da LOAD | sim |
| 2026-10-31 | plantão (fechamento) | `player/test/e2e-oncall-pe47-50.test.ts` (novo), `e2e-pe49-pe50.test.ts` (portas) | e2e de ponta a ponta | fechamento | — |

### Pedidos da adoção da 90f5214 (PE51–PE53) (arquiteto de plantão, S0; 31/10/2026)

Desenho, formato e divisão de donos dos pedidos PE51–PE53 e dos achados R1-01 (= PE52), R1-02 (= PE53) e R1-04 da
revisão da adoção da `90f5214` pelo jogo de teste (fora do repositório; lidos como DADOS — os repros abaixo são
SINTÉTICOS: a fixture `minimal`, o título desenhado de `player/test/f8-title-fixture.ts`, imagens de ruído, capítulos
`cap1`/`cap2`, lançadores `menu`/`bonus`, personagem `ana`). Base: `90f5214`, árvore limpa. Duas trilhas depois
deste S0, em paralelo (sem arquivo com dois donos): **VIEW** (PE52 + R1-04) e **OFFLINE** (PE53 + PE51).

**Confirmado (repro sintético medido neste S0 — scripts e saídas em `local/.cache/f8l/repro/`, privado):**

| Pedido | Repro sintético | Resultado medido | Onde mora |
|---|---|---|---|
| PE52 (média) | (1) o PNG de `MISS_IMAGE_URL` decodificado (zlib): o único pixel é **RGBA 0,0,255,127** (azul 50 %), não transparente — o comentário diz "transparente". (2) `edge-pe52.mjs`: `minimal` + título desenhado + `cap1` com 36 PNG de ruído 400×400; o slide frio tem FUNDO de imagem + 15 imagens (16 arquivos em **4 pacotes**) → `itchZipDriver` `packMedia: 'always'`; Edge, Slow 4G (562,5 ms / 180.000 B/s), cache desligado; Continuar do título desenhado com o save no slide frio; amostra a cada 100 ms | slide frio revelado a **9.091 ms** com o teto vencido; **22 quadros** (de 8.768 a 11.041 ms) com elemento de imagem na URL provisória (`data:image/png…#arquivo`) VISÍVEL (opacidade efetiva > 0); todas as imagens `blob:` a 11.366 ms; "Carregando…" **0 quadros** depois da revelação (some na revelação: a fala/▶ correm sobre o palco com as provisórias). O render não segura a provisória: `<img>` `complete` com `naturalWidth` 1 e o `<image>` SVG cuja URL o `ready()` já decodificou ficam fora do `holdUndecoded` | `player/src/media-packs.ts` (`MISS_IMAGE_URL`, `pendingImageUrl`, `miss`); `runtime/src/dom/game-runtime.ts#loadEntry`/`enter` (o slide revela no teto sem esperar o fundo); `render/src/slide.ts#holdUndecoded` (critério `complete && naturalWidth > 0` e `decodedUrls`) |
| R1-04 (baixo) | `edge-pe52.mjs`, mesmo site: de um slide COMUM já na tela (`cap1.s1`), navegação de jogo para o slide frio em Slow 4G com cache desligado | **8.369 ms** parado no slide de antes, `.nvp-busy` **nunca** apareceu (78 amostras) | `player/src/app.ts#beginMenuEntry` (o sinal do PE47 só numa TELA DE MENU: título desenhado, telas nativas com slide); a navegação comum passa pelo mesmo `enter` com teto |
| PE53 (baixa) — tamanho | `node-pe53-pe51.mjs` (node, sem rede): `makeSynthSite` do deploy com lançador leve `menu` (2 slides, 60 KB), lançador PESADO `bonus` (3 seções × 20 slides × 200 KB = 12 MB), `cap1` e `cap2` (10 slides × 40 KB cada) → pacote do itch (`always`, 33 pacotes) → `planChapter` do player | "Baixar capítulo" do `cap1`: **12,52 MB de mídia**, dos quais **12,06 MB** (31 de 33 pacotes) são pacotes que só os lançadores citam; o capítulo em si ≈ 0,46 MB. `cap2`: 12,89 MB (inclui o pacote do `cap1` que tem a pose, abaixo) | `player/src/offline.ts#planChapter` (`chapters` = o pedido + TODOS os `launcher`, inteiros) |
| PE53 (baixa) — conta | o mesmo repro: a pose `brava` de `ana` está no palco de um slide do `cap1` e é citada só pela FALA de um slide do `cap2` (layout `fala` sem vaga de retrato) | o pacote da pose tem `sections` = **`["cap1/a"]`** (sem `cap2/a`), mas o plano offline do `cap2` a conta (`characterImage(l.character, l.expression)`) e baixa o pacote do `cap1` | `deploy/src/media-packs.ts` (passo 2: `collectAssetIds(resolvido)`) × `player/src/offline.ts` (`collectImageRefs` + `collectAssetIds` + `l.portrait` + `characterImage`) — duas contas |
| PE51 (baixa) | o mesmo repro, `site/game/retained.json` com um pedaço retido → `plan` do itch-zip | `summary.excluded` = **`["game/retained.json"]`** e o zip TEM `game/retained.json` = `{"files":[]}` (PE50); a CLI imprime `summary.excluded` como "Fica fora do envio: …" (`cli/src/commands/deploy.ts#summaryLines`, usada pelo `export`) e o editor também (`editor/src/deploy/targets.ts`) | `deploy/src/packages.ts` (o `excluded` do site vai inteiro para o resumo); `cli/src/commands/export.ts` |

Os cinco confirmados.

**Formato (feito neste S0 — sem campo novo; FORMATO §12, parágrafo "PE53"):** `playAssetIds(resolvido, projeto):
{ shown, dynamic }` em `format/src/play-assets.ts` (barril; teste `format/test/pos-f8-pe51-53.test.ts`, 2 testes) —
`shown` = `collectAssetIds(resolvido.slide)` + `ResolvedLine.portrait` de cada fala visível (a pose de
`line.expression` conta mesmo sem vaga de retrato; superconjunto do `mountAssetIds` do runtime, que não muda);
`dynamic` = `collectDynamicAssetIds` (cada consumidor tem a política dele). É A conta do plano offline E do
planejador dos pacotes (uso por capítulo e `sections`). O `MediaPackInfo.sections` muda só de CONTEÚDO (passa a ter
as seções das poses citadas pela fala): pacotes exportados antes continuam válidos (o "Baixar capítulo" planeja por
arquivo — `builtFileFetchPath` — e não lê o índice; o R1-06 só o usa para segurar pacotes: sem a seção, o pacote é
recriado sob demanda). Marca do leitor `vnbobo-media-packs/1`.

**Interfaces (feitas neste S0 — as trilhas trabalham contra elas):**

- `@vnbobo/runtime` (`dom/game.ts` + `game-runtime.ts#enter`, LIGADO): `GameEvent { type: 'reveal'; slide }` — a
  visão do slide que entra ficou visível (logo antes do 1º quadro da transição), sempre DENTRO do par `navigation`; a
  navegação que falha não revela (teste `runtime/test/pe51-s0-reveal-event.test.ts`, 2 testes).
- `player/src/offline.ts#downloadQuestion(plan, missing): { text, confirm }` — o texto da pergunta do 1º "Baixar
  capítulo" e o rótulo do botão (hoje, o texto de sempre); o `app.ts` (o bloco do download) só o chama. Assim a OFFLINE
  muda a pergunta sem tocar o `app.ts` (que é da VIEW).

#### Os pedidos — desenho (normativo para as trilhas)

| Pedido | Desenho | Dono | Critério de aceite medido |
|---|---|---|---|
| PE52 — a provisória | `player/src/media-packs.ts`: `MISS_IMAGE_URL` passa a ser um PNG 1×1 de fato TRANSPARENTE (RGBA 0,0,0,0; o texto do `data:` muda, o nome não); `pendingImageUrl` continua `MISS_IMAGE_URL + '#arquivo'`. Com a provisória transparente, o elemento fica vazio até o `rebindImages` trocar a URL — e o `rebindImages` já segura em opacidade 0 até o `decode()` da certa e esmaece em `revealFadeMs` (PE46/PE47): o mesmo efeito de "segurar como não decodificada", sem mexer no render. O MISS de pacote (pedido sem `prepare`) fica transparente também e continua DIAGNOSTICÁVEL onde sempre foi: `packStats().misses`, o registro `warn` "imagem de pacote pedida antes de pronta" (uma vez por arquivo) e os testes/e2e que contam miss. O "miss de verdade" (asset que o manifesto não tem) não passa por aqui: segue para `media/<id>` (404, imagem quebrada) + `onUnknown` — como hoje. Editor e `verify` não usam esta URL (conferido por busca: só o player) | VIEW | teste unitário que DECODIFICA os dois PNG (zlib, como neste S0) e lê alfa 0; Edge, `edge-pe52.mjs` (ou e2e equivalente em `player/test/e2e-pe52-*`): em cada quadro amostrado do Continuar frio (a cada ≤ 100 ms, captura do palco), **0 pixel azul** (B ≥ 150, R ≤ 60, G ≤ 60); 0 misses; os testes do PE43/PE47 que comparam com a constante verdes |
| PE52 — a fala espera o fundo | Runtime (`game-runtime.ts#loadEntry`): o FUNDO do slide = a imagem de `Slide.background` (`type: 'image'`) do resolvido e as de objetos de imagem que cobrem ≥ 95 % do palco (função local `backgroundAssetIds(slide, stage)`). Havendo fundo e `prepare`, ele é pedido ANTES do resto (`prepare(fundo)` e depois `prepare(todos)`, os dois de primeiro plano — a VIEW confere no `MediaPackStore` que a fila de primeiro plano é FIFO e que o pacote do fundo baixa primeiro). Venceu o teto e o `prepare(todos)` não acabou: em vez de revelar já, espera o `prepare(fundo)` até MAIS um teto (o mesmo `entryReadyTimeoutMs`, contado do vencimento) — só então monta/revela (a revelação, a fala, o ▶ e a linha do tempo começam com o fundo). Durante essa espera o par `navigation` continua aberto (o "Carregando…" do PE47 numa tela de menu segue; numa navegação comum, o sinal do R1-04). Os outros objetos (personagem etc.) entram com a provisória e aparecem com o esmaecer quando o pacote deles chega (o vigia do PE47). O fundo que falha (rejeição) = como hoje (`loadFailed`). Sem `prepare` (site solto): nada muda | VIEW | Edge, o repro deste S0 (Continuar do título desenhado, Slow 4G, cache desligado): na 1ª amostra com o slide frio revelado, o fundo já é `blob:` completo (`naturalWidth > 1` ou o `<image>` decodificado); a revelação ≤ o fim de todas as imagens de hoje (11.366 ms) + 500 ms; "Carregando…" visível do ≤ 1 s após o toque até a revelação, sem buraco; depois da revelação, 0 quadro com imagem pela metade (a amostragem do PE46); rede normal: `timing.totalMs` de 20 entradas aquecidas p50/p95 antes × depois ≤ 16 ms; os e2e do PE46/PE47 verdes (o `e2e-pe46-reveal` é instável sob carga: rodar de novo sozinho) |
| R1-04 — sinal na navegação comum | `player/src/app.ts`: `navigation { active: true }` FORA de uma tela de menu (um slide comum do jogo na tela) → depois de `BUSY_DELAY_GAME_MS` (1.000 ms, constante nova no `app.ts`) o MESMO `.nvp-busy` "Carregando…" (`role="status"`), que some no `reveal` (evento novo deste S0), no `navigation { active: false }`, no `loadFailed` e no `halt`. Sem guarda nova (o runtime já ignora a entrada no slide durante a navegação; o ❚❚ continua). Nas telas de menu: o caminho do PE47, intocado | VIEW | Edge, o repro deste S0 (de `cap1.s1` para o slide frio, Slow 4G, cache desligado): "Carregando…" visível **≤ 1,5 s** depois do começo da navegação e até a revelação (hoje 8,4 s sem sinal); rede normal, 20 navegações seguidas (inclusive com transição de 1 s): **0** vezes o sinal; os testes do título (`title-f8`, `pe36-title`) e o e2e do PE47 verdes |
| PE53 — plano do offline | `player/src/offline.ts#planChapter`: os capítulos `launcher` deixam de entrar INTEIROS. Do lançador entra só o "retorno mínimo": as seções de cada `launcher` que contêm (a) o `start` dele, (b) um slide com ação que leva ao capítulo baixado (destino num slide do capítulo ou o capítulo — pelas ações, `forEachAction`/`forEachReference`) e (c) a seção do `project.titleSlide` (se houver); mais o que já entra hoje para elas (bases de herança, HUD, layouts, scripts). `ChapterPlan` ganha os OPCIONAIS `chapterBytes` e `returnBytes` (arquivos comuns, como `project.json`, contam no capítulo) e `PlannedFile` o opcional `part?: 'chapter' \| 'return'`. A pergunta (`downloadQuestion`) diz as duas partes: "Baixar N para jogar sem internet? (capítulo X + volta ao menu Y; use o Wi-Fi se puder)" (uma parte só quando a outra é 0). Extras/galeria do lançador NÃO entram: sem rede, abrir uma parte não baixada dá o aviso do PE44 (como qualquer parte não baixada); um "Baixar extras e galeria" à parte fica PENDENTE (exige linha nova na tela de Capítulos = `app.ts`; não nesta rodada). Registros de download de antes (com os lançadores inteiros) continuam "baixado" (não "versão nova"): o plano novo é um SUBCONJUNTO — a OFFLINE confere `chapterOfflineState`/`adoptUnchangedDownloads`/`missingFromCache` com um registro antigo | OFFLINE | node, `node-pe53-pe51.mjs` (ou o equivalente em `player/test/pe53-*`): "Baixar capítulo" do `cap1` **≤ mídia do `cap1` + a do `menu` + 5 %** (hoje 12,52 MB; esperado ≈ 0,52 MB) e **0 pacote** que só o `bonus` cita; a pergunta mostra as duas partes (teste do texto); Edge com service worker num site com pacotes: baixar o `cap1`, sem rede jogar até o fim e voltar ao lançador: **0 requisição falha**; registro de download antigo: estado `done` (teste) |
| PE53 — a conta única | `player/src/offline.ts` e `deploy/src/media-packs.ts` passam a usar `playAssetIds` (formato, deste S0) no lugar das contas próprias: offline = `shown` ∪ `dynamic` (+ trilhas de áudio, módulos, tabelas como hoje; sai o `characterImage(l.character, l.expression)` solto, que o `ResolvedLine.portrait` já cobre); planejador = `shown` para o uso por capítulo/seção/slide e o `sections`, `dynamic` marcado `expressao` como hoje. Consequência declarada: uma pose citada só pela fala entra no uso do capítulo dela (pode mudar o agrupamento — `set:` de capítulos — de projetos com poses assim; as imagens continuam com os mesmos bytes) | OFFLINE | node (o repro deste S0): o pacote da pose tem `sections` ⊇ `["cap1/a","cap2/a"]`; para TODO slide do repro e do sintético do PE49, todo arquivo agrupado de `playAssetIds(resolvido).shown` está num pacote cujo `sections` contém a seção do slide (**0 imagem citada fora do `sections`**); o plano offline e o índice concordam (teste que compara os dois conjuntos por capítulo); `mediaPackIssues` = []; os testes do PE48/PE49 verdes (ajustar só o que a conta nova muda de propósito, declarando) |
| PE51 | `deploy/src/packages.ts`: nos pacotes `.zip` e itch, o `game/retained.json` sai do `summary.excluded` (o pacote leva um arquivo com esse caminho — o vazio do PE50), e o `cli/src/commands/export.ts` acrescenta ao resumo a linha "game/retained.json: vazio (nenhum pedaço retido)". Os alvos de hospedagem (GitHub/Cloudflare/Vercel) e o `vnbobo deploy`: iguais | OFFLINE | teste do deploy: para zip e itch, nenhum caminho de "Fica fora do envio" existe no zip e o `retained.json` vazio está nele; teste da CLI: o resumo do `export --zip`/`--itch` tem a linha nova e não lista o `retained.json` como fora; o resumo do `deploy` (alvos remotos) igual ao de hoje |

**Compatibilidade (COMMON):** formato sem campo novo (`playAssetIds` é função; `sections` só ganha conteúdo); marca do
leitor `/1` (o player novo lê os pacotes da `90f5214`; o da `90f5214` lê os novos); a provisória/o miss mudam só a
imagem `data:` (nada gravado); o evento `reveal` é aditivo (quem não o conhece ignora); build/export: imagens com os
mesmos bytes (concatenação crua), projetos IMPORTADOS iguais (nada disso toca o importador), o `.zip`/itch muda só onde
a conta nova agrupa diferente; saves: nenhum campo muda; registros de download antigos continuam valendo; sem
dependência nova.

#### Donos (sem arquivo com dois donos ao mesmo tempo)

Continuam do plantão: os barris `src/index.ts`, configs, `test/support`, `packages/format/**`, `docs/FORMATO.md`,
`docs/CONTRATO_MUDANCAS.md`, `render/src/index.ts`, `runtime/src/dom/game.ts`, `deploy/src/{index,limits,types}.ts`,
`player/vite.config.ts`, `packages/player/dist` (remontado no fechamento; as trilhas usam o `buildPlayerOnce` nos e2e)
— precisou? "Pedidos" no `CONTRACT.md` do pacote e um contorno.

- **VIEW** (portas 6910–6919): `player/src/media-packs.ts` (as URLs provisória/miss e o que a fila FIFO pedir),
  `runtime/src/dom/game-runtime.ts` (`loadEntry`/`enter`: o fundo primeiro e a espera dele; o `emit` do `reveal` pode
  mudar de lugar sem mudar o contrato), `runtime/src/core/config.ts` (só constantes novas `LOAD_*`, se precisar),
  `render/src/slide.ts` (SÓ se a medida mostrar elemento provisório visível com o PNG transparente),
  `player/src/app.ts` (o sinal do R1-04; NÃO mexe no bloco do download além da chamada a `downloadQuestion` que já
  existe), `player/src/style.css` (só a regra do sinal, se preciso), testes `player/test/pe52-*`, `r104-*`,
  `e2e-pe52-*`, `e2e-pe47-entry.test.ts` (SÓ a constante `MISS` copiada do PNG azul — passar a importar `MISS_IMAGE_URL`), `runtime/test/pe52-*`, `render/test/pe52-*`, as seções VIEW de `packages/{runtime,render}/CONTRACT.md`
  (a do player vai no relatório). NÃO toca: `format/**`, `render/src/index.ts`, `runtime/src/dom/game.ts`, `deploy/**`,
  `cli/**`, `player/src/offline.ts`, `player/src/main.ts`, `vite.config.ts`.
- **OFFLINE** (portas 6920–6929): `player/src/offline.ts` (`planChapter`, `downloadQuestion`, tipos `ChapterPlan`/
  `PlannedFile`, estado dos registros), `deploy/src/media-packs.ts` (a conta pelo `playAssetIds`),
  `deploy/src/packages.ts` (o `excluded` dos pacotes), `deploy/src/config.ts` (só constantes `PACK_*`, se precisar),
  `cli/src/commands/export.ts` (a linha do resumo), testes `player/test/pe53-*`, `e2e-pe53-*`, `deploy/test/pe51-*`,
  `pe53-*`, `cli/test/pe51-*`, e os ajustes DECLARADOS em `deploy/test/pe48-*`/`pe49-*` e `player/test/pe49-*` se a
  conta nova os mudar; a seção OFFLINE de `packages/deploy/CONTRACT.md` e da CLI. NÃO toca: `format/**`, `render/**`,
  `runtime/**`, `player/src/**` fora do `offline.ts`, `cli/src/commands/deploy.ts`, `deploy/src/{index,limits,types}.ts`,
  `vite.config.ts`.

Regras para as duas (além do `CLAUDE.md` e do PLANO_F8 §1): nada de NENHUM jogo de verdade no repositório (repros com
`demo`/`cap1`/`menu`/`bonus`/`ana`, imagens geradas); a CLI e o build funcionando a cada momento (um jogo de teste os
usa): código novo primeiro, a ligação no fim em poucas edições; Edge (`channel: 'msedge'`), perfis e portas PRÓPRIOS (a
5930 é do Erick; não tocar nos `AppData\Local\Temp\sbr*` de outra sessão); rede lenta/offline/cache desligado pelo CDP;
teste que falhar por TEMPO roda de novo sozinho antes de virar defeito (o `e2e-w18` celular-02 e o `e2e-pe46-reveal`
são instáveis sob carga; não afrouxar limites dos testes dos outros); portão `npm run gate -- <pacote> --paths <seus
caminhos>` verde; apagar os temporários grandes no fim; ao terminar, o `CONTRACT.md`. Os repros deste S0 podem ser
copiados (com as portas da trilha) de `local/.cache/f8l/repro/`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-31 | plantão (S0) | `format/src/play-assets.ts` (novo), `format/src/index.ts`, `format/test/pos-f8-pe51-53.test.ts` (novo, 2 testes), `docs/FORMATO.md` §12 | `playAssetIds` — a conta única de imagens do slide resolvido (com as poses da fala) | PE53 | sim: função nova; nenhum tipo muda |
| 2026-10-31 | plantão (S0) | `runtime/src/dom/{game,game-runtime}.ts`, `runtime/test/pe51-s0-reveal-event.test.ts` (novo, 2 testes) | `GameEvent { type: 'reveal'; slide }` emitido na revelação | R1-04 (sinal na navegação comum) e PE52 | aditivo: evento novo |
| 2026-10-31 | plantão (S0) | `player/src/offline.ts`, `player/src/app.ts` | `downloadQuestion` (texto de sempre) e o `app.ts` chamando-o | PE53 (a pergunta é da OFFLINE; o `app.ts` é da VIEW) | sim: mesmo texto |

**Medido neste S0.** Os 5 confirmados (tabela acima). Portões: `format` 29 arquivos / 586 testes; `runtime` 74 (+1 pulado) / 735 (+5 pulados); `player` (unitários) 49 arquivos / 333 testes (o `npm run gate -- player` com os e2e fica para as trilhas: o `app.ts` só passou a chamar `downloadQuestion`, com o mesmo texto); prettier dos arquivos tocados ok; `npm run typecheck` **29/29 ok**. O `packages/player/dist` NÃO foi remontado.

#### Estado final (fechamento do plantão, 31/10/2026; sem commit)

As duas trilhas fecharam (VIEW: verificação "pass"; OFFLINE: verificação "needs_fixes" com os 2 achados maiores
corrigidos — `local/.cache/f8l/*.json`, privado). **O que ficou:**

- **PE52 (VIEW):** `MISS_IMAGE_URL` = PNG 1×1 RGBA 0,0,0,0 (o miss e a provisória `#arquivo`); o miss de pacote segue
  diagnosticável (`stats.misses` + `warn`); o miss de verdade (asset fora do manifesto) segue a `media/<id>` (404) +
  `onUnknown`. Runtime: `backgroundAssetIds` (o `Slide.background` + imagem de 1º nível visível cobrindo ≥
  `LOAD_BACKGROUND_MIN_COVER` = 0,95 do palco) → `prepare(fundo)` antes de `prepare(todos)`; vencido o teto, espera o
  fundo até MAIS um teto (par `navigation` aberto). `MediaPackStore`: fila de 1º plano FIFO + `follow` (o resto do
  slide espera o pacote do fundo; `prepare` de outro slide segue em paralelo, como no PE47). Render: sem mudança.
- **R1-04 (VIEW):** `app.ts#BUSY_DELAY_GAME_MS` = 1.000 ms; `navigation` ativa num slide comum → o mesmo `.nvp-busy`,
  que some no `reveal`, no fim da navegação, no `loadFailed` e no `halt`; sem guarda nova.
- **PE53 (OFFLINE):** `planChapter` leva do lançador só o RETORNO MÍNIMO; a conta é `playAssetIds` no offline e no
  planejador dos pacotes; `OfflineRecord.returnSections`/`skippedChunks` e `ChapterPlan.skippedChunks` (aditivos) para a
  adoção W18 (a seção do menu que abre o capítulo mudou → não adota; só a galeria mudou → adota lendo só o JSON); a
  falha de leitura na inspeção LANÇA (não grava "Baixado" sem a seção). `downloadQuestion` diz "capítulo X + volta ao
  menu Y" quando falta algo do menu.
- **PE51 (OFFLINE):** `packages.ts` tira `game/retained.json` do `excluded` do zip/itch; `export.ts` imprime
  `RETAINED_EMPTY_LINE`.
- **Fechamento (plantão):** `MediaPackStore.prepare` sem pacote (fundo SOLTO) não entra entre os fixos (achado menor da
  verificação da VIEW; teste novo em `pe52-transparent-pending`); e2e de ponta a ponta
  `player/test/e2e-oncall-pe51-53.test.ts` (portas 6990–6999).

**Desvios do desenho deste S0 (declarados pela OFFLINE, aceitos):** (1) o `start` próprio de cada lançador NÃO entra
no retorno (não é destino do fim do capítulo); entram `project.start`, `titleSlide` e `cover.slide`; (2) só
`startChapter` `start`/`continue` para o capítulo puxa a seção (`replay` — a galeria — e `goto` não); (3) entram também
as seções de lançador aonde um slide do capítulo leva e as refs do `project.json` do capítulo (pausa/HUD/regras); (4) o
tamanho lembrado passa a `offline-size2` (o de antes contava os lançadores inteiros); (5) a pergunta mostra a parte
"volta ao menu" só quando falta algo do menu no cache (o título costuma já tê-lo trazido) — a conta vem do que falta,
não do plano; (6) a inspeção do retorno lê os pedaços JSON de TODOS os lançadores (o SW os guarda no cache de dados,
NetworkFirst, fora do registro); (7) `cli/test/export-f7.test.ts` mudou a asserção que o PE51 muda de propósito.
**Troca declarada (VIEW):** na entrada fria, o pacote do fundo baixa sozinho primeiro — a última imagem pode chegar ~1
latência depois (repro: 11.028 → 11.587 ms), em troca de revelar com o fundo; numa navegação comum fria a revelação
pode vir até um teto mais tarde (repro da verificação: 8.116 → 9.600 ms, com 315 → 0 quadros azuis).

**Medido no fechamento** (`e2e-oncall-pe51-53`, Edge, pacote do itch feito pelo `exportCommand` com mídia agrupada,
servido sem Range; `local/.cache/f8l/oncall-e2e.ndjson`): export 54 arquivos, 9 pacotes, `mediaPackIssues` = [], "Fica
fora do envio" com 8 caminhos e 0 deles no zip, a linha do `retained.json` vazio presente e o arquivo `{"files":[]}`;
39 arquivos agrupados conferidos por `playAssetIds(resolvido).shown`, **0 fora do `sections`**; a pose citada só pela
fala do `cap2` num pacote com `sections` = [`cap2/a`]. Carregar frio (Continuar do título desenhado, Slow 4G, cache
desligado; 263 amostras, mediana 32 ms): revelado a 8.346 ms, **0 quadro azul**, **0 amostra revelada sem o fundo
`blob:`** (a fala aparece a 8.346 ms, junto com o fundo), "Carregando…" a 467 ms e sem buraco, 0 miss, 0 aviso. Baixar
capítulo do `cap1`: 4 arquivos de mídia, 95.358 B = o permitido (capítulo + retorno: 95.358 B), 0 pacote do `bonus`
(988.832 B só dele); sem rede: Novo jogo → `menu.s2` → `cap1` inteiro → `menu.s2`, 0 requisição falha, 7 imagens
completas. A pergunta neste repro saiu com uma parte só (o título já tinha trazido o menu): desvio (5). Repetido em
01/11 (depois da remontagem): revelado a 8.368 ms, 0 quadro azul, 0 sem fundo, "Carregando…" a 470 ms, 0 miss; o
download do `cap1` igual (95.358 B).

**Portões do fechamento (01/11/2026, máquina carregada por outra sessão com o Edge):** `format` 29/586 e `runtime`
74/735 verdes; `deploy` 263/264 — o `pe50-retained` "conta no limite do itch" passou dos 120 s e, sozinho, 4/4 (92 s);
`cli` 384/386 — `build-scripts` (CPU do empacotador 188 > 150 ms) e `windows-edge` por TEMPO, sozinhos verdes (o
`windows-edge` 3/3 numa 2ª rodada sozinha; a 1ª sozinha caiu de novo no "Sair do título" por tempo, como na W19); o
`export` só mexe na linha do resumo do zip/itch (o caminho do pacote Windows retorna antes). `player` (com os e2e): 252
de 279 (17 pulados) — os 10 vermelhos são TODOS por tempo (`Hook/Test timed out`, `page.goto` 30 s) e, rodados sozinhos,
verdes: unitários `pe49-offline-plan`/`dom-f8-reading`/`scripts` 29/29; `e2e-pe47-entry` 6/6, `e2e-pe44-pe45` 4/4,
`e2e-w18` 6/6, `e2e-f8-ac-regenerar` 1/1, `e2e-vn-real` 5/5 (+2 pulados); e também `e2e-oncall-pe43-46` 4/4,
`e2e-oncall-pe47-50` 5/5, `e2e-pe46-reveal` 2/2, `e2e-oncall-pe51-53`, `e2e-pe52-view` e `e2e-pe53-offline` verdes no
portão. Prettier dos arquivos tocados ok; `npm run typecheck` **29/29 ok**; `npm run lint` **ok**. **Privacidade**
(`tools/privacy` `tree`): 2.238 arquivos, **classe A bloqueando 0**, classe B 1.186, sem entrada nova na lista de
permissões. **Build:** `packages/{player,editor}/dist` remontados (player 811.322 B). **Parte app do portátil:**
**2.800.972 B** ≤ 3 MB (web 1.981.244, servidor 547.928, player 268.863, outros 2.937; 0 pedaço do roteiro no navegador).

**Pendentes:** "Baixar extras e galeria" à parte (linha nova na tela de Capítulos — hoje, sem rede, abrir uma parte do
lançador nunca aberta dá o aviso do PE44); no planejador dos pacotes, não misturar seção de lançador do retorno com
outra seção no mesmo pacote (o retorno mínimo é por PACOTE: medido +350 KB num repro da verificação); limitar a
espera extra do fundo abaixo de um teto inteiro (opcional); o portão COMPLETO do player com todos os e2e numa máquina
menos carregada.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-10-31 | VIEW | `player/src/{media-packs,app}.ts`, `runtime/src/dom/game-runtime.ts`, `runtime/src/core/config.ts` (`LOAD_BACKGROUND_MIN_COVER`) + testes `pe52-*`, `r104-*`, `e2e-pe52-view` | provisória/miss transparentes, fundo primeiro, FIFO/`follow`, sinal R1-04 | PE52, R1-04 | sim: só a imagem `data:` muda; evento/constantes aditivos |
| 2026-10-31 | OFFLINE | `player/src/offline.ts`, `deploy/src/{media-packs,packages}.ts`, `cli/src/commands/export.ts` + testes `pe53-*`, `pe51-*`, `e2e-pe53-offline`, ajuste em `cli/test/export-f7` | retorno mínimo, conta única, registro com `returnSections`/`skippedChunks`, resumo do export | PE53, PE51 | sim: campos opcionais; registros antigos valem; `sections` só ganha conteúdo |
| 2026-10-31 | plantão (fechamento) | `player/src/media-packs.ts`, `player/test/pe52-transparent-pending.test.ts`, `player/test/e2e-oncall-pe51-53.test.ts` (novo) | `prepare` sem pacote fora dos fixos; e2e de ponta a ponta | verificação da VIEW; fechamento | sim |

### Pedido da adoção da e8f44aa (PE54) (arquiteto de plantão, S0; 02/11/2026)

Desenho e divisão de donos do PE54 e das notas R1-02 (opcional no mesmo desenho) e R1-03 (investigar) da adoção da
`e8f44aa` pelo jogo de teste (fora do repositório; lidos como DADOS — os repros abaixo são SINTÉTICOS: a fixture
`minimal`, o título desenhado de `player/test/f8-title-fixture.ts`, imagens de ruído, capítulo `cap1`, personagem
`ana`). Base: `e8f44aa`, árvore limpa. Duas trilhas depois deste S0, em paralelo (sem arquivo com dois donos):
**STAGE** (PE54 + R1-02) e **TETO** (R1-03).

**Repro (scripts e saídas em `local/.cache/f8m/repro/`, privado; `edge-s0.mjs`, portas 7000–7003).** Projeto sintético:
`cap1` com slides comuns, o slide do PE54 (`Slide.background` sólido preto; 21 imagens 300×300 de carga e um grupo
"palco" de 1.017,6 × 572,4 pt em (−28,8; −16,2) com a imagem de fundo 960×540 cobrindo o grupo, um fundo alternativo
OCULTO no mesmo lugar e a `ana`), o slide do R1-02 (fundo sólido, 21 imagens de carga e uma CG de 760 × 410 pt = 60 % do
palco) e 16 slides PESADOS (fundo de imagem de 1º nível 960×540 + 4 imagens). `buildSite` + `itchZipDriver`
`packMedia: 'always'` (25 pacotes; fundo 356.848 B, CG 213.826 B). Edge headless, Slow 4G (562,5 ms / 180.000 B/s),
cache desligado, Continuar do título desenhado com o save no slide frio; amostra a cada 100 ms; "revelado" = o objeto
com `visibility` ≠ `hidden`; "pronto" = `blob:`, `complete`, opacidade > 0,5.

| Pedido | Resultado medido | Onde mora |
|---|---|---|
| PE54 (média) | **confirmado**: revelado a **9.079 ms** (teto vencido), fundo-em-grupo pronto a 9.734 ms → **6 amostras** com o slide revelado sem o fundo (outra rodada: 9.151 → 9.477 ms, 3 amostras). Menor que no jogo (4,7 s) porque aqui o pacote do fundo não fica atrás de muitos outros, mas o mecanismo é o mesmo: o grupo não é reconhecido como fundo, então nem vai primeiro na fila nem segura a revelação | `runtime/src/dom/game-runtime.ts#backgroundAssetIds` (só `Slide.background` e imagem de 1º nível) → `loadEntry` |
| R1-02 (baixo) | **confirmado**: revelado a **9.151 ms**, a CG pronta a **13.177 ms** → **37 amostras** (~4 s) com a fala sem a CG (a CG por último na ordem do slide, como uma CG por cima) | o mesmo `loadEntry`: só o fundo segura |
| R1-03 (baixo) | **NÃO confirmado**: 16 entradas diretas por `goto` em rede normal (servidor local), nos sites `itch` (pacotes) e comum, com o player da `e8f44aa` (`dist-new`, bundle 811.327 B = o do repositório) e o da `90f5214` (montado a partir de `git archive 90f5214` em `local/.cache/f8m/old/`, bundle 802.874 B = o declarado na adoção da 90f5214): **0 aviso de teto e 0 imagem incompleta nos 4 sites**, mediana 317–387 ms por entrada, máximo 719 ms — também com a CPU estrangulada 6× pelo CDP e com 8 processos ocupando a CPU (itch novo × antigo: 0 × 0). Leitura do código: no site comum (sem pacotes) o `resolver.prepare` não existe e o `loadEntry` volta na 1ª linha — o caminho da entrada é o MESMO da `90f5214` (a `e8f44aa` só acrescentou o `reveal` e o sinal do R1-04); o aviso aparecer também no site comum aponta para CARGA, não para a fila FIFO/`follow` | `game-runtime.ts#enter` (aviso "imagens/fontes não ficaram prontas em `limit` ms"; com pacotes o `ready()` tem só o que SOBRA do teto contado do começo do `prepare` — já era assim na `90f5214`) |

Sem desenho de conserto para o R1-03 (não confirmado): a trilha TETO investiga com o plano abaixo e só conserta se o
critério de "regressão real" for atendido.

**Formato:** sem campo novo e sem mudança no FORMATO (o fundo/o que segura a revelação é comportamento do runtime; o
PE52 também não está no FORMATO). A geometria é a do formato (`format/src/transform.ts`: `objectMatrix`, `multiply`,
`applyToPoint`, `transformedBounds`; a convenção de grupos de `types/objects.ts`) e a precedência do mundo é a de
`effectiveOverrideOf` — REUSAR, não reescrever.

#### Os pedidos — desenho (normativo para as trilhas)

| Pedido | Desenho | Dono | Critério de aceite medido |
|---|---|---|---|
| PE54 — o fundo dentro de grupos | `runtime/src/dom/game-runtime.ts`: `backgroundAssetIds(slide, stage, world)` (mesma assinatura e exportação; resultado ⊇ o de hoje) passa a andar a ÁRVORE (uma passada, O(objetos), sem alocação por pixel) com a matriz acumulada `multiply(pai, objectMatrix(o))` — posição, rotação e espelho de cada grupo; a escala de grupos já vem resolvida pelo importador (filhos em pt do grupo). A posição do mundo (`WorldOverride.x/y`) entra no `Placement` do objeto. **Visível na entrada** = ele e TODOS os grupos acima visíveis por `effectiveOverrideOf(world, o)?.visible ?? !o.hidden` (objeto, identidade e linhagem — hoje só `world.objects[id]`); objeto com `visibleWhen` e sem mudança no mundo NÃO conta (não há contexto de avaliação antes de montar; a mesma regra do `saveThumbAsset` sem avaliador — declarado). Grupo com `raster` (não `stale`) conta como UMA imagem (`raster.asset`, caixa do grupo) e não desce nos filhos. **Cobertura** = área da interseção do quadrilátero transformado (4 cantos por `applyToPoint`) com o retângulo do palco ÷ área do palco: sem rotação/espelho que gire (matriz alinhada aos eixos) pelo `transformedBounds`; girado, recorte do polígono convexo pelas 4 bordas do palco (Sutherland–Hodgman, função local pequena). Conta como fundo a imagem (`ov.image ?? o.image.asset`) com cobertura ≥ `LOAD_BACKGROUND_MIN_COVER` (0,95, inalterado). Vários candidatos no mesmo lugar: entram TODOS os VISÍVEIS (o oculto fica fora) — a mesma regra de hoje no 1º nível | STAGE | (1) repro deste S0 (`edge-s0.mjs pe54`, portas da STAGE) com o player novo: **0 amostra** com o slide do grupo revelado sem o fundo, Continuar frio em Slow 4G com cache desligado (e pausa › Carregar frio: 0); "Carregando…" até a revelação; (2) rede normal sem atraso a mais: no mesmo site sem estrangular, entrada fria no slide do grupo e em 10 slides comuns com mediana ≤ a da `e8f44aa` + 10 % (mesma máquina, mesma rodada); (3) unitários: grupo do tamanho do palco e um pouco maior (o do repro), grupo aninhado deslocado, grupo girado 90° e 30° (cobertura certa), grupo oculto, filho oculto com irmão visível no mesmo lugar (só o visível), troca pelo mundo (`show`/`hide` por identidade e `setImage`), `raster`, `visibleWhen`; os de `runtime/test/pe52-background-first.test.ts` verdes SEM mudança; (4) importados: teste com dados reais (`it.skipIf(!existsSync(local/projects/…))`) que, para cada slide resolvido, confere `novo ⊇ antigo` e CONTA quantos slides ganham fundo por grupo (número no relatório, nenhum conteúdo); o build/export não muda (o `vnbobo build` não usa o runtime: site idêntico salvo o bundle do player) |
| R1-02 — segurar a maior imagem | Opcional, ADOTADO com limite. Função nova `entryHoldAssetIds(slide, stage, world): { background: Set<AssetId>; hold: AssetId \| null }` (a mesma passada do PE54; `backgroundAssetIds` passa a delegar a ela). `hold` = a imagem VISÍVEL (mesma regra) de MAIOR cobertura que não é fundo, se a cobertura ≥ **`LOAD_HOLD_MIN_COVER` = 0,4** (constante nova em `runtime/src/core/config.ts`), UMA só (empate: a de cima na ordem de desenho). `loadEntry`: o `prepare` que abre a leva (o `lead` do `MediaPackStore`) passa a ser `fundo ∪ {hold}` (fundo primeiro na ordem do conjunto); a espera depois do teto vencido é por esse MESMO `prepare`, dentro do MESMO teto extra do PE52 (nenhum teto a mais; `readyBy` igual). Sem `prepare` (site comum) nada muda. Rede boa: o `prepare(todos)` chega antes do teto e nada espera — o comportamento só muda com o teto vencido. Declarado: com CG, o fundo divide a banda com ela no 1º lote (medir) | STAGE | repro (`edge-s0.mjs r102`): **0 amostra** com a CG ausente depois da revelação (hoje 37); a revelação no máximo **2 × teto** depois do toque (≤ 16 s em Slow 4G — o limite do PE52); o PE54 do mesmo repro continua com 0 amostra e o fundo pronto no máximo 1 s mais tarde que só com o PE54; rede normal: o critério (2) do PE54; unitários: CG de 60 % → `hold`; personagem de 30 % → nada; fundo + CG → os dois; duas grandes → só a maior |
| R1-03 — investigar | Não confirmado neste S0 (acima). Plano: (a) repetir o `edge-s0.mjs r103` com a máquina o mais livre possível e com o perfil do jogo (mais slides pesados: 40 entradas, fundos 1920×1080, 2–3 fontes do `@vnbobo/fonts`), `e8f44aa` × `90f5214` (os dois players já montados em `local/.cache/f8m/`), site comum e itch, CPU livre / estrangulada 4× / ocupada; (b) medir por entrada `prepare` (ms), o orçamento do `ready()` (`readyBy − agora`) e o tempo do `ready()` — por um registro `debug` LOCAL ao script (sem mexer no runtime) ou pelo `timings()` do player; (c) olhar a pré-carga de fundo (`background: true`) e a fila FIFO/`follow` do `MediaPackStore` com um `goto` logo depois de outro (`follow` que espera um `lead` de OUTRO slide?). **Regressão real** = no MESMO repro e máquina, a `e8f44aa` dá avisos de teto ou imagens incompletas em rede normal em mais entradas que a `90f5214` em pelo menos 2 de 3 rodadas, com a diferença explicada por uma linha de código da `e8f44aa`. Senão: documentar a causa medida (carga/CPU) e fechar | TETO | relatório com a tabela das rodadas (avisos e incompletas por site × player × carga); se regressão: teste que falha na `e8f44aa` e passa com o conserto, e avisos em rede normal ≤ os da `90f5214` no mesmo repro; se não: 0 mudança de código e a causa no `CONTRACT.md` do player |

**Compatibilidade (COMMON):** formato sem mudança; saves, `build.json`, pacotes (`vnbobo-media-packs/1`) e
`retained.json` iguais; imagens com os mesmos bytes; projetos IMPORTADOS iguais (nada toca o importador; no runtime só
muda QUAIS assets vão primeiro e seguram a revelação); o site comum (sem pacotes) não muda nada (sem `prepare`); sem
dependência nova.

#### Donos (sem arquivo com dois donos ao mesmo tempo)

Continuam do plantão: os barris `src/index.ts`, configs, `test/support`, `packages/format/**`, `docs/FORMATO.md`,
`docs/CONTRATO_MUDANCAS.md`, `render/**`, `runtime/src/dom/game.ts`, `deploy/**`, `cli/**`, `player/vite.config.ts`,
`packages/player/dist` (remontado no fechamento; as trilhas usam `buildPlayerOnce` nos e2e ou um `--outDir` em
`local/.cache/`) — precisou? "Pedidos" no `CONTRACT.md` do pacote e um contorno.

- **STAGE** (portas 7010–7019): `runtime/src/dom/game-runtime.ts` (`backgroundAssetIds`, `entryHoldAssetIds` e funções
  locais de cobertura; `loadEntry`; e, se o TETO pedir, só o TEXTO do aviso de teto em `enter`), `runtime/src/core/config.ts`
  (só `LOAD_HOLD_MIN_COVER`), testes novos `runtime/test/pe54-*`, `runtime/test/r102-*`, `player/test/e2e-pe54-*`
  (Edge, portas da STAGE), a seção STAGE de `packages/runtime/CONTRACT.md`. NÃO toca: `format/**` (usa
  `objectMatrix`/`multiply`/`applyToPoint`/`transformedBounds`/`effectiveOverrideOf` como estão), `render/**`,
  `player/src/**`, `deploy/**`, `cli/**`, `importer/**`, `runtime/src/dom/game.ts`, os testes `pe52-*`/`pe46-*`/`pe47-*`
  existentes (devem passar sem mudança). Critérios: os da tabela (PE54 e R1-02).
- **TETO** (portas 7020–7029): investigação (scripts em `local/.cache/f8m/teto/`, privados; os dois players em
  `local/.cache/f8m/{dist-new,old}` — não remontar o `packages/player/dist`); SÓ se houver regressão real:
  `player/src/media-packs.ts` (fila FIFO/`follow`/pré-carga) e testes novos `player/test/r103-*`, `e2e-r103-*`; uma mudança
  no runtime vira pedido à STAGE (o `game-runtime.ts` é dela); a seção TETO do `packages/player/CONTRACT.md`. NÃO toca:
  `runtime/**`, `render/**`, `format/**`, `player/src/{app,offline,main}.ts`, `deploy/**`, `cli/**`, os limites dos testes
  de outros (`e2e-w18` celular-02, `e2e-pe46-reveal`, `effects-*`). Critérios: os da tabela (R1-03).

Regras para as duas (além do `CLAUDE.md` e do PLANO_F8 §1): nada de NENHUM jogo de verdade no repositório (repros com
`cap1`/`ana`, imagens geradas); a CLI e o build funcionando a cada momento; Edge (`channel: 'msedge'`), perfis e portas
PRÓPRIOS (a 5930 é do Erick; não tocar nos `AppData\Local\Temp\sbr*` de outra sessão); CPU ocupada por processos
próprios só em poucas rodadas curtas (atrapalha a outra sessão) e encerrando só os seus PIDs; teste que falhar por TEMPO
roda de novo sozinho antes de virar defeito; portão `npm run gate -- <pacote> --paths <seus caminhos>` verde; apagar os
temporários grandes no fim; ao terminar, o `CONTRACT.md`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-11-02 | plantão (S0) | `docs/CONTRATO_MUDANCAS.md` | desenho do PE54/R1-02/R1-03 e donos | adoção da `e8f44aa` | — (sem código) |
| 2026-11-02 | STAGE | `runtime/src/dom/game-runtime.ts` (`stageImages`, `coverOf`, `entryHoldAssetIds`, `backgroundAssetIds` delegando, `loadEntry`), `runtime/src/core/config.ts` (`LOAD_HOLD_MIN_COVER` 0,4), testes `pe54-group-background`, `r102-hold-image`, `e2e-pe54-stage`; UMA asserção de `pe52-background-first.test.ts` | fundo em grupos (qualquer nível, matriz acumulada, cobertura por recorte) + a maior imagem não-fundo ≥ 40 % no `prepare` que abre a leva | PE54, R1-02 | sim: mesma assinatura; resultado ⊇ o de antes; nenhum teto a mais |
| 2026-11-02 | TETO | `packages/player/CONTRACT.md` (seção TETO) | investigação do R1-03, 0 código | R1-03 | — |
| 2026-11-02 | plantão (fechamento) | `runtime/src/dom/game-runtime.ts` (empate do `hold` = a de cima), `runtime/test/r102-hold-image.test.ts` (+1 caso), `player/test/e2e-oncall-pe54.test.ts` (novo), docs | e2e de ponta a ponta; pedidos das trilhas | fechamento | sim |

#### Fechamento do plantão (02/11/2026) — estado final

**Feito.** PE54 e R1-02 no runtime (trilha STAGE, verificada: `pass`); R1-03 investigado (trilha TETO, verificada:
`pass`) e fechado como **carga, não regressão** — 0 mudança de código para ele. Formato, importador, deploy, CLI,
saves, `build.json`, pacotes e `retained.json` sem mudança; nenhuma dependência nova.

**Desvio registrado (pedido da STAGE).** Uma asserção de `runtime/test/pe52-background-first.test.ts` mudou: o caso
"imagem de ≥ 95 % dentro de grupo não conta" passou a "conta" — contradiz o próprio PE54 (o critério (3) do desenho
dizia "verdes SEM mudança"; aceito pelo plantão por ser exatamente o comportamento pedido). Os demais casos do PE52
continuam iguais.

**Decisões do fechamento.**
- Empate de cobertura no `hold` (R1-02): fica a de CIMA na ordem de desenho (a última achada), como no desenho; a STAGE
  ficava com a de baixo (achado da verificação) — corrigido, com teste.
- Pedido opcional da STAGE ("`follow` só em rede lenta", +76 ms no slide do grupo em rede boa): **não feito**. Medido
  no e2e de fechamento em rede normal: o slide do grupo entra em ~420 ms (os comuns 310–420 ms), dentro do critério
  (2) do desenho por margem; mexer no `MediaPackStore` reabriria a fila do PE47/PE52. Fica pendente se o jogo sentir.
- Limite declarado do "visível na entrada" (achado da verificação, menor): `stageImages` não olha a linha do tempo nem
  avalia `visibleWhen` com o mundo `visible: true`. Uma imagem que só aparece por efeito de ENTRADA num clique depois
  pode contar como fundo/`hold` e a 1ª fala espera por ela — sempre DENTRO do teto extra (nunca trava). No 1º nível
  isso já acontecia no PE52. Medido nos importados (só números): `hold` com efeito de entrada em 1 slide do subteste e
  2 do salve; fundo com efeito de entrada em 6 do salve. Pendente: tirar do `hold` (e do fundo) os alvos de um efeito
  `entr` em grupo de CLIQUE (os de grupo automático entram na abertura e devem continuar contando).
- Importados (dados reais em `local/`, só contagens): novo ⊇ antigo em todo slide; ganham fundo por grupo 5 de 2.473
  (subteste), 0 de 820 (salve), 0 de 1.042 (jantar); passam a segurar uma imagem grande (`hold`) 199, 150 e 18 slides.
  Nada muda neles além de QUAIS imagens vão primeiro e seguram a revelação com o teto vencido.

**Medidas (Edge `msedge`, Slow 4G 562,5 ms / 180.000 B/s, cache desligado, pacote do itch.io, título desenhado).**
- STAGE, 3 rodadas × Continuar/Carregar frio: PE54 amostras reveladas sem o fundo 3–9 → **0** (6/6); R1-02 33–38 →
  **0**; fundo + CG: CG 45–57 → 0, fundo no máximo +0,3 s; revelação ≤ 9,9 s (limite 16 s).
- Rede normal (STAGE): mediana de 11 entradas itch 349/333/332 → 331/328/336 ms; site comum igual; slide do grupo
  sozinho 612 → 688 ms (+12 %, o `follow` do PE52 agora também para o fundo no grupo).
- e2e de fechamento `player/test/e2e-oncall-pe54.test.ts` (build de produção pelo `vnbobo export --itch
  --agrupar-midia`, servido sem Range, portas 7090–7099): pausa › Carregar frio no slide do grupo palco → revelado a
  7.532 ms, fundo pronto a 6.690 ms, **0** amostra revelada (fala/▶) sem o fundo, **0** com a fala sem o fundo, **0**
  bloco azul 2×2, "Carregando…" a 483 ms e **0** buraco (233 amostras, 32 ms de mediana); slide da CG → revelado a
  7.168 ms, CG a 6.353 ms, os mesmos zeros; rede normal, entrada direta em 13 slides: **0** aviso de teto, **0**
  imagem incompleta, `totalMs` 309–421 ms (limite declarado no teste: mediana ≤ 1.500 ms, folga para máquina carregada).
- R1-03 (TETO, repro com 40 slides de fundo 1920×1080 + 4 imagens + 5 fontes livres, 45 rodadas por site/player):
  `e8f44aa` com aviso em 2 de 23 rodadas itch (as duas no 1º contexto da rodada, Edge frio logo após encerrar
  processos), 0 no site comum; `90f5214` 0 em 22; 0 imagem incompleta em todas. Nas entradas com aviso o `prepare`
  levou ≤ 28 ms (o tempo ficou no `ready()` do render: decode e fontes, sem mudança na `e8f44aa`), com o timer de 4 s
  disparando 235 ms atrasado (máquina parada). Com a ordem dos sites em rodízio completo (verificação): 0 aviso nos 4
  sites em 17 rodadas. Causa: carga. Se reaparecer com a máquina LIVRE, olhar `__vnbobo.timings()` do slide:
  `fetchMs` alto → fila de pacotes (player); `readyMs` alto → `ready()` do render/fontes.

**Portões.** `npm run gate -- runtime --paths …` verde (77 arquivos + 1 pulado, 764 testes; os 3 `skipIf` dos
importados rodaram); `r102-hold-image` 9/9 depois do caso do empate. `npm run gate -- player --paths
packages/player/test/e2e-oncall-pe54.test.ts packages/player/test/e2e-pe54-stage.test.ts`: a 1ª passada reprovou num
teste do Edge com a máquina carregada (a saída ficou cortada; typecheck do repositório e prettier verdes), e a mesma
suíte (`player` + `player-e2e`) rodada de novo em seguida passou inteira: **94 arquivos (+1 pulado) / 504 testes (+6
pulados)**, inclusive o `e2e-oncall-pe54` (3/3) e o `e2e-pe54-stage` (2/2). `npm run typecheck` **29/29 ok**; `npm run
lint` **ok**; privacidade (`tools/privacy` `tree`): **classe A bloqueando 0**, sem entrada nova na lista de permissões.
O `npm test` GLOBAL fica para o arquiteto. **Build:** `packages/{player,editor}/dist` remontados (bundle do player
812.914 B, +1,6 KB). **Parte app do portátil:** **2.802.112 B** ≤ 3 MB (web 1.981.810, servidor 547.928, player
269.437, outros 2.937).

**Pendentes.** (1) excluir do `hold`/fundo os alvos de efeito de entrada de clique (acima); (2) `follow` só em rede
lenta, se o jogo sentir os ~+76 ms em rede boa; (3) "Baixar extras e galeria" à parte (de antes).

### Pedido da adoção da dcde9df (PE55) (arquiteto de plantão, S0; 02/11/2026)

Desenho e divisão de donos do PE55 (média), da nota R1-04 (baixo) e da pendência (1) do PE54 (alvos de efeito de
entrada), pedidos pelo jogo de teste na adoção da `dcde9df` (fora do repositório; lidos como DADOS — o repro abaixo é
SINTÉTICO: a fixture `minimal`, o título desenhado de `player/test/f8-title-fixture.ts`, o layout `fala` da fixture
`vn`, capítulos `cap1`/`cap2`/`cap3`, personagem `ana`, imagens de ruído sem azul). Base: `dcde9df`, árvore limpa.
UMA trilha depois deste S0: **WAIT**. O export fica como está (`EXPORT` = nenhum, motivo medido abaixo).

**Onde mora (leitura do código).**
- A espera da revelação é `runtime/src/dom/game-runtime.ts#loadEntry` + `#enter`. Com pacotes: `prepare(fundo ∪
  {hold})` (o `lead` do `MediaPackStore`) e `prepare(todos)`; o teto `limit` (8 s em rede lenta) conta do começo do
  `prepare`. Se o `prepare(todos)` acaba DENTRO do teto, `readyBy = t0 + limit` e o `ready()` do render recebe só o que
  sobra; se não acaba, espera o `prepare` do fundo e `readyBy = t0 + 2·limit`. O `prepare` de um conjunto SEM pacote
  (fundo solto) resolve na hora (`player/src/media-packs.ts#prepare`), então não segura nada. Sem pacotes (site comum)
  não há `prepare`: `readyBy = null` e o `ready()` tem um teto contado da montagem; não há espera extra pelo fundo.
- O `<img>` de uma imagem SOLTA só começa a baixar na MONTAGEM, que vem depois do `prepare(todos)` — no itch, perto
  do teto. Esse é o mecanismo do PE55: o `prepare` termina perto dos 8 s, o `ready()` fica com ~0 ms, o slide revela
  e o fundo solto ainda nem começou a baixar.
- Vencido o `ready()`, `holdUndecoded` deixa invisível cada imagem não decodificada e a revela (`reveal`). A fala e o ▶
  correm sobre o palco preto.
- O sinal "Carregando…": `player/src/app.ts` (`showBusy`/`hideBusy`/`beginMenuEntry`/`endNavBusy`; os eventos
  `navigation` e `reveal`). O par `navigation` de `game-runtime.ts#navigate` envolve a entrada inteira, e o `reveal` é
  emitido em `enter` logo antes da transição.
- O export: `deploy/src/media-packs.ts#planMediaPacks`. Um arquivo cujo CONJUNTO de capítulos (`set:<ids>`) tem um
  arquivo só fica solto, com o motivo `compartilhada` (`groupOf`: `files > 1 ? k : null`).
- A pendência do PE54: `stageImages`/`entryHoldAssetIds` não olham `slide.timeline`. O laço do PE52 (1º nível)
  também não. Um alvo de `entr` conta como visível na entrada. `visibleWhen` sem mudança no mundo faz o objeto não
  contar nunca; com o mundo mostrando, `visibleWhen` é ignorado, ao contrário de `baseVisible`, em que
  `visibleWhen === false` vence.
- Achado vizinho (por leitura): `loadEntry` usa o mundo ANTERIOR à entrada (`this.gameState?.world`, porque o
  `setState(e.state)` vem depois). No Carregar/Continuar, então, o `prepare` e o fundo/`hold` não veem as trocas de
  imagem (`WorldOverride.image`/`visible`) do SAVE.

**Repro (scripts e saídas em `local/.cache/f8n/repro/`, privado; `edge-s0.mjs` e `dup.mjs`, portas 7100–7102).**
- O projeto:
  - `cap1.s100` (a): grupo "palco" de 1.017,6 × 572,4 pt em (−28,8; −16,2) com o fundo SOLTO dentro e 12 imagens
    400×400 exibidas a 220 × 220 pt.
  - `cap1.s101` (c): fundo de 1º nível em pacote, 12 imagens e uma CG SOLTA de 760 × 410 pt (60 %).
  - O fundo solto também é usado em `cap2.s1`, e a CG também em `cap3.s1`. Os dois saem `compartilhada` no
    `planMediaPacks`.
- Como roda: `buildSite` e `itch-zip` `packMedia: 'always'` (3 pacotes; fundo solto 960×540 webp ≈ 350 KB). Edge
  headless, Android emulado, Slow 4G (562,5 ms / 180.000 B/s), cache desligado.
- A entrada: Continuar frio do título desenhado com o save no slide.
- A medida: um gravador por `requestAnimationFrame` na página. "Revelado" = a raiz do slide com `visibility` ≠
  `hidden`. "Fala sobre o palco preto" = um quadro com a fala revelada e o `<img>` alvo ainda não carregado
  (`complete`/`naturalWidth`; não conta o esmaecer). O sinal é `.nvp-busy`.
- 2 rodadas por caso (as duas iguais a ±50 ms).

| Pedido | Resultado medido (`dcde9df`) | Onde mora |
|---|---|---|
| PE55 (a) itch, fundo solto num grupo palco | **confirmado**: revelado a **8,66–8,68 s** (`fetchMs` 8,46 s; `ready()` 160 ms: só o que sobrou do teto); fundo carregado a **17,9–18,0 s** → **~9,3 s de fala sobre o palco preto** (555–557 quadros), 2 avisos de teto. Com o fundo 1920×1080: 21,8 s de fala sobre o preto | `loadEntry` (o `prepare` do fundo solto resolve na hora; o `<img>` só começa na montagem) |
| PE55 (b) site comum, fundo solto | **confirmado**: revelado a **8,67–8,69 s** (o `ready()` venceu os 8 s); fundo a 10,75 s → **~2,1 s de fala sobre o palco preto** (124–125 quadros) | `enter` (sem `prepare`, sem espera extra) |
| PE55 (c) `hold` solto (CG ≥ 40 %) | **confirmado no site comum** (CG 1520×820: 6,7 s de fala sem a CG, 401 quadros; CG 760×410: 50–64 ms, 3–4 quadros). **Não reproduzido no itch**: 0 quadro nas 3 rodadas, porque aqui o `prepare(todos)` passou do teto e o `ready()` ganhou o 2º teto. O mecanismo do (a) vale quando o `prepare` acaba dentro do teto | os mesmos |
| PE55: baixar duas vezes? | **medido** (`dup.mjs`, Edge, Slow 4G). Um `new Image()` mantido vivo + o `<img>` depois, na mesma URL = **1 requisição** com o cache ligado ou desligado, durante ou depois da carga. `fetch()` + `<img>` = **2 requisições**, salvo com o cache ligado e `immutable`. No app: 1 requisição do arquivo solto por entrada, em todos os casos | — |
| PE55: o desenho simulado | **medido**: com a pré-carga da URL solta (Image + `decode()`) começando no TOQUE (injetada pelo script), a mesma série dá **0 quadro** de fala sem o alvo nos 4 casos × 2 rodadas. Fundo decodificado a 6,6 s (itch) e 8,2 s (comum), CG a 2,3 s (itch) e 4,3 s (comum), revelação 8,7–9,9 s, 1 requisição | — |
| R1-04 — o sinal | **não confirmado**: em 16 entradas frias, "Carregando…" de 0,44–0,47 s do toque até a revelação, **0 buraco** pelo gravador rAF. O Continuar acima de ~16 s também não apareceu (máximo de 12,6 s) | — |
| Pendência do PE54 (efeito de entrada) | **confirmado por leitura**: nenhuma linha do `stageImages`/`entryHoldAssetIds`/laço do PE52 lê `slide.timeline`. Nos importados, o f8m contou alvo de `entr` no `hold` em 1 + 2 slides e no fundo em 6 | `game-runtime.ts#stageImages`, `#entryHoldAssetIds` |

Sem desenho de conserto para o R1-04 (não confirmado). A WAIT só garante que a espera nova não abre buraco: ela fica
DENTRO do par `navigation` e antes do `reveal`, e o critério mede isso. Se o jogo trouxer um repro do buraco, vira
pedido novo.

**EXPORT — NONE (medido).** O desenho simulado já zera os quadros no itch e no site comum, que nem tem pacotes, com
a mesma requisição única. Pôr o arquivo `compartilhada` num pacote de 1 membro não mudaria a contagem de arquivos nem
os bytes, mas o número do pacote é a ordem de abertura (`<n>.<hash8>.bin`). Os pacotes seguintes mudariam de nome,
e quem volta ao jogo baixaria tudo de novo, inclusive o que guardou com o "Baixar capítulo". O ganho seria só a
prioridade na fila, e o fundo solto, pré-carregado desde o começo, já chega dentro do teto. Fica pendente, se o jogo
medir o fundo solto chegando DEPOIS do 2º teto, um pacote de 1 membro numerado no FIM, sem renomear os outros.

**Formato:** sem campo novo e sem mudança no FORMATO. O que segura a revelação é comportamento do runtime. A WAIT
REUSA `effectiveOverrideOf`/`baseVisible`, as primitivas de `format/src/transform.ts` e a semântica de grupos da
`Timeline` (`types/timeline.ts`: o 1º grupo `auto` começa sozinho; os `click` esperam um passo).

#### O pedido — desenho (normativo para a WAIT)

| Pedido | Desenho | Dono | Critério de aceite medido |
|---|---|---|---|
| PE55 — a espera cobre a imagem SOLTA | Em `loadEntry`, a partir de `entryHoldAssetIds` (com o mundo da ENTRADA, linha abaixo), as `ImageRef` do fundo e do `hold`, com a `ref` do objeto (`colorOps`; a troca do mundo só muda o `asset`). PRÉ-CARGA com a MESMA URL que a montagem vai pedir: `this.assets.imageUrl(ref)` → `new win.Image()` (`decoding = 'async'`) → `decode()` (com o fallback `load`/`error` do `decodeImage` do render). **Não usar `fetch`**: medido, baixa duas vezes. **Quando:** sem `prepare` (site comum), logo no começo do `loadEntry`; com `prepare`, quando o `prepare` do fundo (`bgPrep`) resolver — na hora, se tudo for solto. Antes disso o `imageUrl` de um asset em pacote daria a URL provisória e um pedido sem `prepare`; o caso misto (fundo em pacote + `hold` solto) começa a pré-carga do solto depois do pacote do fundo, e isso é declarado. As `Image` ficam presas no `SlideRun` (ou no resultado da entrada) até a revelação e o `<img>` do slide completar, ou até o `dispose` — só assim o cache de memória do navegador dá a mesma requisição ao `<img>`. **Espera:** em `enter`, se o `ready()` venceu (`!ok`), antes do `holdUndecoded`/`reveal`, espera as pré-cargas até `t0 + 2·limit` (o `t0` do `loadEntry`, o MESMO teto extra do PE52, nenhum teto novo); depois, uma última volta curta do `ready()` dentro do mesmo prazo, para o `<img>` do slide (que acabou de chegar pelo cache) decodificar e não esmaecer à toa. Vale nos dois sites. Com o `ready()` dentro do teto, nada muda, e em rede boa a pré-carga é só a mesma requisição começando mais cedo. Offline/SW: a pré-carga passa pelo SW como o `<img>`. Sem fundo/`hold` não pré-carrega nada. **Mundo da entrada:** `loadEntry` recebe o estado da entrada (`e.state`) e usa `e.state.world` no `mountAssetIds` e no `entryHoldAssetIds` (no lugar de `this.gameState?.world`) | WAIT | (1) repro deste S0 (`edge-s0.mjs`, copiado para as portas da WAIT, `BGW=960 NS=12`, 3 rodadas, mais o (c) com `CGW=1520`), com o player novo: **0 quadro** com fala revelada e o alvo não carregado em (a)/(b)/(c), no itch e no site comum (hoje 555–557, 124–125 e 401). **1 requisição** do arquivo alvo por entrada. Revelação ≤ `t0 + 2·limit`, que no repro dá ≤ **16,7 s do toque** (o `resolveRaw` da seção antes do `t0` ≈ 0,2–0,7 s). (2) rede normal, a entrada direta do `e2e-oncall-pe54` (13 slides): **0** aviso de teto e mediana ≤ a da `dcde9df` + 10 % (mesma máquina e rodada); `e2e-oncall-pe54`, `e2e-pe52-view`, `e2e-pe53-offline` e `e2e-pe54-stage` verdes **sem mudança**. (3) unitários (`runtime/test/pe55-*`, `happy-dom` com `Image` falso controlado): site comum com fundo solto → espera o `decode` até `t0 + 2·limit` e só então revela; com `prepare` dentro do teto e o fundo solto → idem; pacote → `imageUrl` só depois do `bgPrep` (0 pedido provisório a mais); misto; prazo vencido → revela com `holdUndecoded` como hoje; `dispose` no meio → solta as `Image` e nada vaza; Carregar com `setImage` no mundo do save → o `prepare` e o fundo usam a imagem do save. (4) importados (`skipIf`): só números — quantos slides mudam de fundo/`hold` |
| Pendência do PE54 — efeito de entrada e `visibleWhen` | `stageImages` e o laço do PE52 passam a usar o MESMO predicado de visível na entrada. (i) **`visibleWhen`:** com avaliador, `baseVisible(o, mundo, avaliado)` (`visibleWhen === false` vence até o mundo mostrando; verdadeiro conta). Sem avaliador, a regra de hoje. Assinatura: `entryHoldAssetIds(slide, stage, world, opts?: { evaluate?(expr: string): boolean })`, opcional e retrocompatível; `backgroundAssetIds` repassa. O avaliador vem de `makeEvalContext(e.state, slide)` **sem consumir o RNG do jogo** (cópia do RNG ou contexto próprio): o mesmo save e a mesma semente dão o mesmo jogo. Expressão que falha = conta como hoje (não visível). (ii) **efeito de entrada:** fora do fundo e do `hold` a imagem que é alvo (`Effect.target.object`), ela ou um GRUPO acima, de um efeito `class: 'entr'` que só toca depois de um PASSO: os grupos de `timeline.main` a partir do 1º `trigger: 'click'` e todo `timeline.interactive`. Os alvos de `entr` da ABERTURA automática (os grupos `auto` antes do 1º `click`) CONTINUAM contando: entram logo depois da transição, e sem a espera a imagem pularia no meio da fala. É a regra da pendência do f8m. O resumo "tirar todo `entr`" do pedido foi ajustado por isso, e o jogo (644 linhas do tempo, todas `auto`) não muda de comportamento | WAIT | unitários (`runtime/test/pe55-*`): `entr` num grupo de clique → fora (no objeto e num grupo acima); `entr` na abertura `auto` → continua; `entr` numa sequência interativa → fora; `visibleWhen` verdadeiro → conta, falso com o mundo mostrando → fora, sem avaliador → como hoje; o RNG do jogo igual antes e depois. `runtime/test/{pe52-background-first,pe54-group-background,r102-hold-image}.test.ts` verdes **sem mudança**: os casos de hoje não têm avaliador nem linha do tempo, e se algum mudar, é desvio declarado. Importados: quantos slides perdem fundo/`hold` por (ii) e mudam por (i), só números |
| R1-04 — o sinal | Sem conserto (não confirmado). A espera nova fica dentro do par `navigation` e antes do `reveal`: não abre buraco | WAIT | no repro do (1): "Carregando…" ≤ 1 s do toque e **0 buraco > 150 ms** até a revelação (gravador rAF), em todas as entradas |
| EXPORT | NONE (acima) | — | — |

**Compatibilidade (COMMON):** formato sem mudança; saves, `build.json`, pacotes (`vnbobo-media-packs/1`) e
`retained.json` iguais; imagens com os mesmos bytes; projetos IMPORTADOS iguais (nada toca o importador ou o export);
o player novo lê os sites de antes sem diferença de bytes; sem dependência nova. O que muda no runtime é só QUANDO a
imagem solta do fundo/`hold` começa a baixar e QUANTO a revelação espera por ela, dentro do mesmo teto extra.

#### Dono (um só; sem arquivo com dois donos)

Continuam do plantão: os barris `src/index.ts`, configs, `test/support`, `packages/format/**`, `docs/FORMATO.md`,
`docs/CONTRATO_MUDANCAS.md`, `render/**`, `runtime/src/dom/game.ts` (o evento `reveal` não muda), `runtime/src/core/**`,
`deploy/**`, `cli/**`, `player/src/**`, `player/vite.config.ts` e `packages/player/dist` (remontado no fechamento; os
e2e usam `buildPlayerOnce` ou um `--outDir` em `local/.cache/`). Precisou? "Pedidos" no `CONTRACT.md` do pacote e um
contorno.

- **WAIT** (portas 7110–7119):
  - Pode tocar: `runtime/src/dom/game-runtime.ts` (`loadEntry`, o trecho de `enter` entre o `ready()` e o `reveal`,
    `stageImages`, `entryHoldAssetIds`, `backgroundAssetIds`, ajudantes locais da pré-carga e do predicado); testes novos
    `runtime/test/pe55-*.test.ts` e `player/test/e2e-pe55-*.test.ts` (Edge, portas da WAIT); scripts privados em
    `local/.cache/f8n/wait/`; a seção WAIT de `packages/runtime/CONTRACT.md`.
  - NÃO toca: `format/**`, `render/**`, `player/src/**` (fila de pacotes, `offline.ts`, sinal), `deploy/**`, `cli/**`,
    `importer/**`, `runtime/src/dom/game.ts`, `runtime/src/core/**`, os testes existentes (devem passar sem mudança; um
    que contradiga o desenho é desvio declarado) e os limites dos testes de outros (`e2e-w18` celular-02,
    `e2e-pe46-reveal`, `effects-*`).
  - Critérios: os da tabela.

Regras (além do `CLAUDE.md` e do PLANO_F8 §1): nada de NENHUM jogo de verdade no repositório (repros com
`cap1`/`ana`, imagens geradas); a CLI e o build funcionando a cada momento; Edge (`channel: 'msedge'`), perfil e
portas PRÓPRIOS (a 5930 é do Erick; não tocar nos `AppData\Local\Temp\sbr*` de outra sessão); encerrar só os seus
PIDs; teste que falhar por TEMPO roda de novo sozinho antes de virar defeito; portão `npm run gate -- runtime --paths
<seus caminhos>` e `npm run gate -- player --paths <seus e2e>` verdes; apagar os temporários grandes no fim; ao
terminar, o `CONTRACT.md`.

| Data | Quem | Arquivo(s) | O quê | Por quê | Compatível? |
|---|---|---|---|---|---|
| 2026-11-02 | plantão (S0) | `docs/CONTRATO_MUDANCAS.md` | desenho do PE55/R1-04/pendência do efeito de entrada e dono; EXPORT = NONE | adoção da `dcde9df` | — (sem código) |
| 2026-11-03 | WAIT | `runtime/src/dom/game-runtime.ts` (`EntryPreload`, `loadEntry(e, limit)` com `e.state.world`, espera em `enter`, `entryVisible`, `steppedEntranceTargets`, `entryHoldAssetIds`/`backgroundAssetIds` com `opts?: { evaluate }`), testes `runtime/test/pe55-*`, `player/test/e2e-pe55-loose-wait` | pré-carga Image+`decode()` do fundo/`hold` soltos no teto extra do PE52; mundo do save; efeito de entrada/`visibleWhen` | PE55, pendência (1) do PE54 | sim: assinaturas com opcional; mesmo teto |
| 2026-11-07 | plantão (fechamento) | `player/test/e2e-oncall-pe55.test.ts` (novo), UMA asserção de `player/test/e2e-pe46-reveal.test.ts`, docs | e2e de ponta a ponta; pedido da WAIT | fechamento | sim |

#### Fechamento do plantão (07/11/2026) — estado final

**Feito.** PE55 (a)/(b)/(c) e a pendência (1) do PE54 no runtime (trilha WAIT, verificada); R1-04 medido de novo, sem
conserto (não confirmado). EXPORT = NONE: formato, importador, deploy, CLI, saves, `build.json`, pacotes
(`vnbobo-media-packs/1`) e `retained.json` sem mudança; nenhuma dependência nova. O fundo "compartilhado" continua
solto no export (a pré-carga resolve o caso sem mexer nos pacotes; "pôr num pacote" fica pendente se o jogo sentir).

**Desvio registrado (pedido da WAIT).** `player/test/e2e-pe46-reveal.test.ts` (linha 306): "`lag` não vazio" deixou de
valer — o slide dele é o PE55 (b) e o fundo solto agora decodifica antes da revelação. A asserção passou a exigir `lag`
só das imagens decodificadas DEPOIS da revelação (+ a transição); o limite `≤ fadeMs + 1 quadro` continua para todas.
Consequência declarada: o caminho "revela e esmaece depois" do PE46 fica sem cobertura no Edge nesse slide (continua
nos unitários do PE46 e no `e2e-pe55-loose-wait` quando o prazo vence).

**Menores do verificador (declarados, sem código).** (i) Fundo solto cujo servidor nunca responde segura a revelação
até `t0 + 2·limit` também em rede normal (dentro do teto extra). (ii) Arquivo solto com 404 é pedido 2 vezes no itch
(pré-carga + `<img>`; 404 não fica em cache), 1 vez no site comum. (iii) No itch a pré-carga solta começa depois do
`prepare` do fundo e disputa banda com os pacotes (revelação ~0,9 s depois da base, sem palco preto, dentro do teto).
(iv) `itch.gap` = 1 do `e2e-pe47-entry` no portão completo: ver Portões.

**Medidas.** WAIT e verificador (citadas, não refeitas): repro do S0, 3 rodadas, Slow 4G, cache desligado, Continuar
frio → **0** quadro de fala sem o alvo em (a)/(c) no itch e no site comum (antes 555–557 / 124–125 / 401), 1 requisição,
revelação ≤ 16,14 s do toque, "Carregando…" a 0,44–0,46 s e 0 buraco (rAF, 40 entradas lentas); rede normal mediana
`dcde9df` 315,5/318,9 ms × WAIT 316,4/319,5 ms, 0 aviso de teto; importados: 0 slide muda de fundo/`hold` (9 têm alvo
de `entr` da abertura, que continua). e2e de fechamento `player/test/e2e-oncall-pe55.test.ts` (build de produção pelo
`vnbobo export --itch --agrupar-midia` + o site comum do mesmo comando, sem Range, portas 7190–7199), 6/6:
- frio, Slow 4G, cache desligado — itch Continuar (fundo solto no grupo palco): revelado a 9.894 ms, fundo a 9.095 ms;
  itch Carregar (CG solta 60 %): 16.088 / 15.953 ms; comum Carregar (grupo): 10.546 / 10.229 ms; comum Continuar
  (CG): 15.489 / 15.373 ms. Em todos: **0** quadro com fala/▶ e palco preto, **0** bloco azul 2×2, "Carregando…" a
  458–472 ms e **0** buraco, **1** requisição do alvo, revelação ≤ 16,7 s do toque. No site comum o aviso de teto
  aparece (1) — esperado: o `ready()` vence e a espera nova segura;
- rede normal: entrada direta em 5 slides, mediana 308,6 ms (itch) / 312,2 ms (comum), máx 357 ms; Continuar
  revelado a 262 / 336 ms; **0** aviso de teto, **0** imagem incompleta.

**Portões.** `npm run gate -- runtime --paths …` verde (80 arquivos + 1 pulado, 789 testes + 5 pulados). `npm run gate
-- player --paths <e2e-oncall-pe55, e2e-pe55-loose-wait, e2e-pe46-reveal>`: 93 arquivos verdes, 3 vermelhos com a
máquina carregada — `e2e-f8-ac-roteiros` (2) (timeout; verde rodado sozinho), `e2e-pe47-entry` Continuar
(`itch.gap` = 1, uma amostra a 100 ms sem o sinal; o mesmo do verificador) — sozinho: 1 vermelho em 4 passadas (no
Carregar), 3 verdes; o gravador rAF dos e2e do PE55 deu 0 buraco em todas as entradas — e `e2e-f8-reading` "tela
cheia" (linha 458: o `requestFullscreen` do Edge não liga; falha também sozinho; o caminho não passa pelo runtime de
entrada — ambiente do Edge, a conferir pelo arquiteto no portão global). `npm run typecheck` **29/29 ok**; `npm run
lint` **ok**; privacidade (`tools/privacy` `tree`): **classe A bloqueando 0**, sem entrada nova na lista de permissões.
O `npm test` GLOBAL fica para o arquiteto. **Build:** `packages/{player,editor}/dist` remontados (bundle do player
816.138 B, +3,2 KB). **Parte app do portátil** (zip, comprimido): **2.896.520 B** ≤ 3 MB (web 2.052.238, servidor +
chunks 560.848, player 280.464, outros 2.970).

**Pendentes.** (1) fundo "compartilhado" num pacote no export (opcional; hoje a pré-carga cobre); (2) `itch.gap` do
`e2e-pe47-entry` sob carga (amostragem de 100 ms com dois `evaluate` separados); (3) `e2e-f8-reading` tela cheia no
Edge desta máquina; (4) `follow` só em rede lenta e "Baixar extras e galeria" (de antes).

## Pedidos (de um agente para o dono de um arquivo)

### Pedidos da F8 — abertura (arquiteto da F8, 25/10/2026)

| Para | Pedido | Situação |
|---|---|---|
| S0 (arquiteto da F8) | marco 0: pacote `@vnbobo/screenplay` vazio (puro), junção e `package-lock.json`, projetos do Vitest e do `gate`, os comandos `roteiro`/`snapshot`/`revisao`/`caminhos` com stubs, TODAS as opções da F8 declaradas (lista no `docs/PLANO_F8.md`, S0), `@vnbobo/runtime` e `happy-dom` (versão da raiz) no `cli/package.json` com registro no `docs/DEPENDENCIAS.md`; marco 1: os campos do F8_DESENHO §1 (inclusive `thumbs`, `contentWarnings`, `warningsSeen` e a embutida `join`) com a fixture `f8`, fechando DEPOIS do portão do S1 com a janela no runtime (tipo de `startChapter.mode`, provedor `saves?`, stubs inertes em `core/{passage,eval-functions}.ts`) | **FEITO** — marco 0 (25/10) e marco 1 (fase A 25/10; fase B + janela no runtime 26/10, depois do portão do S1) — "F8 — S0 marco 1" |
| arquiteto de plantão (S0) | no portão da onda 1: o gancho de `checkLinkedAssets` (F8.03a) em `cli/src/commands/{build,verify}.ts`, antes de ler os assets, só quando a marca do gerador lista vínculos (F8_DESENHO §3.8); depois, `build.ts` passa à F8.06 | **ABERTO** — portão da onda 1 |
| arquiteto do editor | teste de ida e volta da fixture `f8` (0 campo perdido) e os textos de "em migração" para projeto GERADO pelo roteiro (marca `.vnbobo-roteiro.json`) | ida e volta: **FEITO** pelo S0 (plantão, `editor/test/f8-format-roundtrip.test.ts` + 3 correções do editor — `editor/CONTRACT.md`, "F8 — S0"); textos de "em migração": **ABERTO** — F8.03c |
| arquiteto do editor | interface do editor para os campos da F8 (`titleSlide`, tema, opções do jogo, menu `quit`/`backlog`, `startChapter` `replay`/`at`/`set`, variáveis de seção, `sensitive`, `contentWarning`, `autoStop`/`autoHoldMs`, `lastChapterEnd`) — na F8 o editor só os preserva | **F9** (backlog, `docs/PLANO_F8.md` §8) |
| o Erick | as 13 decisões menores da F8 (`docs/PLANO_F8.md` §5) para a tabela "Decisões menores" do `docs/DECISOES.md` (só ele altera) | **ERICK** |
| o Erick | regra nova no `CLAUDE.md`: "projetos de jogo que moram fora do repositório: nada deles entra aqui; agentes da engine não escrevem na pasta do jogo" | **ERICK** |
| o Erick | as 4 perguntas do `docs/PLANO_F8.md` §5 (ordem, liberação na engine pública, 03c antes/depois da AC, testes manuais) | **ERICK** — valem os padrões |
| verify | W19, editor (conserto) 2 — aviso `chapter.endsAtTitle` | **NA F8** — F8.16 (info) |
| runtime/player | W19, editor (correção final) 1 — o fim do último capítulo (decidido: tela de título nos jogos do editor) | **NA F8** — S0 (`lastChapterEnd`) + F8.04 |
| runtime/player | W19, player 6 — o teclado numa apresentação comum (decidido: espaço/→/PageDown = clique) | **NA F8** — F8.07 |
| editor | W19, rename — meta da parte `app` ≤ 3 MB (decidida) | **NA F8** — critério das tarefas que mexem no editor (F8.02, F8.03c, F8.16) |
| o Erick | W19, pipeline 4 — formas do Slide Mestre | **ADIADO** (decisão do Erick, W19) |
| importer/player | W19, pipeline 5, 6 e 9 — apresentação personalizada na ordem, "Após" com Zoom, papéis de fala pela marca | **F9** — nenhum é do jogo grande; os 3 seguem avisados como na W19 |
| — | W19, rename — os roteiros `editor/e2e/*.ts` só leem `VNBOBO_*` de depuração | **DÍVIDA** (sem urgência) |

### Pedidos da F8 — S0 marco 1 (arquiteto da F8, 26/10/2026)

| Para | Pedido | Situação |
|---|---|---|
| F8.03a | `format/test/f6-close` VERMELHO: 8 chamadas de validador sem `ENGINE_ACCEPT` no código de produção novo — `packages/screenplay/src/features.ts` (6: `validateSlide` ×3, `validateProject` ×3) e `packages/cli/src/screenplay/generate.ts` (`validateProject`, `validateSectionFile`). Conserto: passar a constante como 2º argumento (`validateSlide(s, ENGINE_ACCEPT)`); a varredura roda no portão do `format` e no global, não no do `screenplay` (regra no cabeçalho de `screenplay/CONTRACT.md`) | **ABERTO** — antes do portão da onda 1 |
| F8.03a | o `npm run lint` acusa os arquivos novos da 03a fora do Prettier (`packages/screenplay/**`, `cli/src/commands/roteiro.ts`, `cli/src/screenplay/**`, `cli/test/roteiro-*` — 40 na rodada do S1) e o typecheck da CLI acusa `cli/test/roteiro-tremor-edge.test.ts` (`document`/`HTMLElement` sem a biblioteca DOM no `tsconfig` da CLI: use o tipo do retorno do `page.evaluate` ou um `// @ts-expect-error` documentado) | **ATENDIDO** pela própria 03a (26/10 09h06: `npm run lint` e `npm run typecheck` verdes) |
| arquiteto de plantão (fechamento da onda 1) | portão global com as tarefas em paralelo: `npm test -- --maxWorkers=4` (a rodada com o padrão perdeu ~146 arquivos por processos que não abriram, 0xC0000142 — pedido 4 do S1); decidir se vira padrão no `vitest.config.ts` (do S0) por variável de ambiente | **ABERTO** — fechamento da onda 1 (hoje: a opção na linha de comando) |
| donos dos testes (player, editor) | testes sensíveis a carga observados nos portões globais: `player/test/e2e-network` ("imagens/fontes não ficaram prontas em 4000 ms") e `editor/test/deploy-app` (aba "Jogo" não achada); passam sozinhos — folga de tempo | **DÍVIDA** (pedido 5 do S1) |
| F8.04, F8.06, F8.09, F8.14 | trocar os stubs INERTES da janela do S0 pelos de verdade, cada um no SEU arquivo (`runtime/CONTRACT.md`, "F8 — S0 marco 1"): `core/menu.ts` (`backlog`/`quit`) e `core/eval-functions.ts` (`hasSave`; o player passa `saves` ao `createProfileEvalContext`) → F8.04; `dom/saves.ts#hasSave` (o índice síncrono) → F8.06; `dom/revisit.ts` (`replay`, `at`, `set`) → F8.09; `core/passage.ts` (`here`/`times`/`chosen`) e `core/logic.ts#exprDeps` → F8.14 | **NA F8** — ondas 2a/2b |

### Pedidos da W19 — fechamento (arquiteto de plantão, 25/10/2026)

A situação de CADA pedido da W19 (rename, conserto e correção final dos 3 grupos), com o motivo e o dono:

| Para | Pedido | Situação |
|---|---|---|
| arquiteto + editor | pipeline 8 — "Jogar no Celular" sem o que não é publicado | **FEITO** (fechamento; os 2 passos) |
| arquiteto + editor | pipeline 1 — código `asset.unsupportedFormat` do verificador | **FEITO** (fechamento) |
| arquiteto + editor | pipeline 2 — código `action.approx` do importador | **FEITO** (fechamento) |
| editor | pipeline 3 — título de `slide.placeholder` | **FEITO** pelo grupo editor (1º conserto) |
| editor | pipeline 10 — título de `control.unsupported` | **FEITO** (fechamento) |
| arquiteto (docs) | pipeline 7 — FORMATO §11.1 (`projects` e `projectMarks`) e o "Som" das Opções de Efeito | **FEITO** (fechamento) |
| o Erick / arquiteto | pipeline 4 — importar as formas do Slide Mestre/layout (GRANDE DEMAIS) | **ERICK** — decisão de produto (todo slide importado viraria "vinculado" a um slide-base oculto); hoje avisado com os nomes |
| arquiteto + player | pipeline 5 — apresentação personalizada FORA de sequência na ordem dela | **ADIADO** — pede um campo novo no formato (ex. `call` com lista de slides) e o runtime percorrendo; hoje vai ao 1º slide dela com `action.approx` |
| arquiteto (FORMATO §5.1) | pipeline 6 — "Após" no fim de seção com Zoom fazer `return` | **ADIADO** — muda a regra normativa "o avanço automático é sempre `next`" e, junto, o grafo do verificador, o Mapa, as previsões do editor e o `putReturn` do importador. Censo (`CLOSE/games/census-return.mjs`): **0 slide** dos 3 jogos tem avanço automático com `tapActions` só `return` (SUB 582 slides com "Após", Salve 86, JANTAR 148) — a regra é segura quando entrar; hoje o caso sai com `action.approx` |
| arquiteto / importer (próxima onda) | pipeline 9 — papéis de fala (`textRoles`) pela marca do arquivo | **ADIADO** — precisa guardar os procedimentos do VBA por capítulo no contexto (`importer/src/context.ts`) e conferir os patches de papel de um projeto já importado; o JANTAR importado pelo editor com o ID padrão sai sem as 1.532 caixas de fala/nomes, IGUAL a antes da W19 (não é regressão) |
| arquiteto (docs) | player 1, 2, 3, 5 — FORMATO §5.1, §5.9.3, §6, os comentários em `slide.ts`/`objects.ts`/`resolve.ts` e COMO_USAR §2.7/§7.3 | **FEITO** (fechamento) |
| editor | player 4 — os rótulos "Ocultar…" do áudio e do vídeo | **FEITO** pelo grupo editor (1º conserto) |
| o Erick | player 6 — o teclado (Enter/espaço) numa apresentação comum agir como o clique | **ERICK** — pergunta aberta (FORMATO §5.1) |
| arquiteto (docs) | editor (conserto) 1 e editor (correção final) 2 — capítulos, "Ao clicar com o mouse", "Do computador…", Ctrl+L, a fala sem marcadores, o "Ao terminar" que acompanha o último slide, a prévia com o capítulo travado, o nome do item em 2 linhas | **FEITO** (fechamento: COMO_USAR §2.7, §2.16, §7.1; EDITOR §10, §13) |
| verify (opcional) | editor (conserto) 2 — aviso `chapter.endsAtTitle` | **ADIADO** (era opcional) — com a ligação que acompanha o fim (correção final do editor), o Novo Capítulo ligado por padrão e a janela que diz o destino, o caso só sobra quando o autor escolhe "Voltar à tela de título"; rever com o jogo grande |
| runtime | editor (conserto) 3 — o laço do "Continuar" no fim do jogo | **FEITO** (fechamento: o `endShow` → título apaga o `auto:<cap>`) |
| o Erick | editor (correção final) 1 — no fim do ÚLTIMO capítulo que não é o de `project.start`, o `endShow` vai ao slide 1 do jogo, sem a tela de título | **ERICK** — pergunta aberta (FORMATO §5.2): a regra é da F0, pensada para os importados (o slide 1 é o menu); o editor já diz o destino e acompanha se mudar (`chapterExitOf` usa `endShowDestination`) |
| — | editor (correção final) 3 — projetos gravados com o conserto ANTERIOR (nunca publicado) com a ligação copiada nas falas | **REGISTRADO** — o Verificar aponta "Slides que o jogador nunca alcança" e Renomear Capítulo › "Ao terminar" regrava o fim |
| o Erick | rename (correção final) — rever a meta de 2,5 MB da parte app (`DECISOES.md`, "Decisões menores") para o `COMO_USAR.txt` acompanhar a atualização (~2,6 MB) | **ERICK** |
| o Erick | rename — num PC de verdade, atualizar um pacote "Novelo" para o VNbobo e conferir as duas pastas de jogos; publicar o portátil pelo MESMO canal e com a MESMA chave; apagar à mão os caches antigos (opcional) | **MANUAL** (`local/RELATORIO_W19.md`, seções 1.3 e 6) |
| — | rename — os roteiros e2e rodados direto pelo node (`editor/e2e/*.ts`) só leem as variáveis `VNBOBO_*` de depuração | **DÍVIDA** pequena, sem urgência |
| o Erick | testar à mão o que a W19 mudou (`local/RELATORIO_W19.md`, "O que testar à mão primeiro") | **MANUAL** |

### Pedidos da W19 — correção final do grupo editor (24/10/2026)

1. **runtime/player (junto do pedido 3 do conserto do editor)**: no fim do ÚLTIMO capítulo que não é o do começo, o
   `endShow` vai ao `project.start` (o slide 1 do Capítulo 1) sem passar pela tela de título. O editor agora diz isso
   ("Voltar ao começo do jogo (slide 1 de "Capítulo 1")"). Se o player passar a voltar à tela de título nesse caso, o
   texto acompanha sozinho, porque `chapterExitOf` (`editor/src/doc/commands/chapter-flow.ts`) usa o
   `endShowDestination` do runtime.
2. **Arquiteto (docs)**: em `docs/COMO_USAR.md`/`docs/EDITOR.md`, junto do pedido 1 do conserto, registrar que:
   - "Ao terminar este capítulo" é do último slide visível e acompanha os slides novos (Novo Slide, Modo Roteiro,
     colar, mover); um passo de movimento no fim guarda a ligação até a fala seguinte;
   - a janela diz para onde o jogo vai ao terminar;
   - a tela Capítulos da prévia mostra o capítulo travado ("Abrir mesmo assim" só na prévia);
   - o nome do item do Inventário tem 2 linhas, cerca de 10 letras por palavra.

### Pedidos da W19 — conserto do grupo editor (24/10/2026)

1. **Arquiteto (docs)** — `docs/COMO_USAR.md`/`docs/EDITOR.md`: capítulos (Novo Capítulo "Ao terminar <anterior>,
   seguir para este" e "Na tela Capítulos, liberar só depois de terminar <anterior>"; Renomear Capítulo › "Ao terminar
   este capítulo"); Transições › "Ao clicar com o mouse" (só fora do quiosque); "Do computador…" no "Imagem do item…"
   do Inventário; Ctrl+L pelo título do capítulo ("A Travessia 50"); a fala sem marcadores (lista = caixa de texto).
2. **verify (opcional)** — aviso `chapter.endsAtTitle` (info): capítulo de história cujo fim volta à tela de título e
   que tem um próximo capítulo de história ("o jogador só segue pela tela Capítulos"). A regra do editor:
   `chapterFlowOf` (`editor/src/doc/commands/chapter-flow.ts`, pura).
3. **runtime (grupo player)** — "Continuar" depois do `endShow` do fim de um capítulo: o autosave fica no slide do fim
   e Continuar → fim → título (laço; com a ligação nova só sobra no último capítulo). Sugestão: o `endShow` do fim do
   capítulo grava o Continuar no início do próximo capítulo de história, ou some com o Continuar quando não há próximo.

### Pedidos da W19 — conserto do grupo pipeline (24/10/2026)

1. **Arquiteto + grupo editor — código novo do verificador `asset.unsupportedFormat`** (aviso): hoje o Verificar Jogo
   lembra do arquivo que o navegador não mostra/toca pela INTEGRIDADE (`webFormatIssue` do formato; no painel: "Outros
   avisos do projeto" › "Problema nos dados do projeto: imagem «…» … num formato que o navegador não mostra…"). Um
   `VerifyCode` novo quebraria o `FINDING_TEXT: Record<FindingCode, …>` do editor (outro grupo) — por isso o contorno.
   Proposta: `verify/src/assets.ts` emite `asset.unsupportedFormat` com `webFormatIssue`/`isWebAsset` (no objeto), a
   integridade deixa de emitir (`WEB_FORMAT_ISSUE_RE` sai do `reportIntegrityWarnings` do importador junto) e o editor
   ganha o título "Imagens, sons ou vídeos que o navegador não mostra" + a ajuda "Na internet eles não aparecem (a
   imagem fica vazia, o vídeo só com a imagem parada, o som mudo). Troque por PNG, MP3 ou MP4.".
2. **Arquiteto + grupo editor — código novo do importador `action.approx`** (aviso, "Link do PowerPoint convertido em
   parte: confira o caminho no jogo."): os casos que o Zoom com "Voltar ao Zoom" e a Apresentação Personalizada não
   reproduzem inteiros (último slide da seção com "Após" ou grupo "Ao Clicar"; apresentação fora de sequência) usam
   hoje `project.integrity` (o título do painel — "Referência a algo que ficou de fora da importação" — é o menos
   errado; um `WarningCode` novo quebraria o `WARNING_TEXTS: Record<WarningCode, …>` do editor). Trocar em
   `importer/src/actions/zoom.ts` (2 lugares).
3. **Grupo editor — `editor/src/import/report.ts`**: título de `slide.placeholder` → "Parte do Slide Mestre ou do layout
   (formas, logotipo, aparência de um espaço reservado) que ficou de fora." (o catálogo do formato já diz isso; os itens
   agora são só as perdas reais, com os nomes).
4. **Erick/arquiteto — GRANDE DEMAIS para o conserto: importar as formas do Slide Mestre e do layout** (a perda real do
   PPTX-06: faixa, logotipo, moldura somem de todos os slides; hoje só avisadas). Os layouts de jogo da F5 desenham POR
   CIMA do slide (FORMATO §5.3.3) — servem errado; o caminho fiel é um slide-base OCULTO por (mestre, layout) com as
   formas e todos os slides `inherits` dele (a herança desenha POR BAIXO). Muda o modelo de edição de todo slide
   importado (todos viram "vinculados") — decisão de produto.
5. **Arquiteto + grupo player — Apresentação Personalizada fora de sequência** (PPTX-10, o resto): tocar os slides NA
   ORDEM da apresentação e voltar pede um campo no formato (ex. `call` com lista de slides) e o runtime percorrendo-a;
   hoje vai ao 1º slide dela com aviso.
6. **Arquiteto (FORMATO §5.1) — "Após" no fim de uma seção com Zoom**: o avanço automático é sempre `next` (nunca
   `tapActions`), então o último slide da seção que avança sozinho não volta ao Zoom (hoje avisado). Uma regra "auto-
   avanço de um slide cujo `tapActions` é só `return` faz `return`" resolveria sem campo novo.
7. **Arquiteto (docs)** — `docs/FORMATO.md` §11.1: `MacroRule.projects` / `ShapeRule.projects` (e `projects` em
   `params.slides[cap][n]` do `generic`): a regra de UM jogo num perfil compartilhado só vale nesse jogo; o capítulo
   sozinho não filtra (o editor dá `cap1` a todo 1º capítulo). **Correção final:** o jogo é reconhecido pela marca do
   arquivo (`params.projectMarks.<id>.vba` — procedimentos do VBA que só ele tem; o `generic` declara a do JANTAR); sem
   marca, pelo `ImportSettings.projectId` — o ID sozinho não serve quando o editor o tira do nome do arquivo. E, no
   §6/§7, a convenção do importador para o "Som" das Opções de Efeito (objeto de áudio fora do palco tocado por
   `cmd playFrom`).
8. **Arquiteto + grupo editor — "Jogar no Celular" sem o que não é publicado** (achado 3 da verificação, minor;
   conferido pela leitura do código, não no aparelho): `editor/dev/preview-route.ts` monta o `media` só com áudio/vídeo
   (697–708) e serve o `project.json` (760) e os pedaços (852) pelo `phoneJsonReplacer`, sem tirar as referências aos
   assets `kind: 'other'` (WMV/ASF, EMF…): no aparelho do autor, o mesmo sintoma do PPTX-03/12 (vídeo que não toca,
   imagem quebrada). Passo 1 (arquiteto, `cli/src/site.ts`): exportar `withoutUnpublishedAssets` e `unpublishedAssetIds`
   de `cli/src/unpublishable.ts` (puro, só `@vnbobo/format` — o grafo do `site-entry.test.ts` não ganha nada proibido).
   Passo 2 (grupo editor): como o `server-preview.ts` da CLI (344–353 e 397) — o conjunto dos assets `kind: 'other'`,
   `withoutUnpublishedAssets(project, [], conjunto).project` antes do `phoneJsonReplacer` e
   `withoutUnpublishedAssets(project, [pedaço], conjunto).sections[0]` em cada pedaço.
9. **Arquiteto/importer (próxima onda) — papéis de fala (`params.textRoles.rules[].projects`, I01) também pela marca**:
   continuam pelo ID desde a F5, então o JANTAR importado pelo editor com o ID padrão sai sem as 1.532 caixas de fala e
   nomes (o mesmo de antes da W19 — não é regressão; com o ID `jantar` saem). O passo é de projeto e a conta dos
   patches (`planTextRoles`, `role-patches.ts`) não vê os arquivos: guardar os procedimentos do VBA por capítulo no
   contexto (`context.ts`, do arquiteto) e conferir o efeito nos patches de papel de um projeto já importado sem eles.
10. **Grupo editor — `editor/src/import/report.ts`**: o título de `control.unsupported` ("Controle do PowerPoint que o
    VNbobo não tem: ficou de fora.") agora também cobre o rótulo ActiveX que entra SEM o texto (o item diz "o texto dele
    não foi importado… escreva o texto no editor"). Sugestão: "Controle do PowerPoint (ou o texto dele) que ficou de
    fora."

### Pedidos da W19 — conserto do grupo player (24/10/2026)

1. **Arquiteto — FORMATO §5.1 e `Advance.onClick` (`format/src/types/slide.ts`)**: definir o clique genérico FORA do
   quiosque — "com `player.kiosk` falso e `onClick`, o clique/toque fora de objeto dispara o próximo grupo `click`
   pendente de `timeline.main` (um passo novo, completando o que ainda roda); só sem pendente o slide avança
   (`resolveSequential(next)`, valendo o `Advance.when`)". Hoje o §5.1 só descreve o quiosque.
2. **Arquiteto — FORMATO §5.9.3 e o comentário de `Advance.when`** (`slide.ts`) **e de `tapAdvances`** (`resolve.ts`):
   trocar "(o ▶ pulsa)" por "o ▶ das vagas `advance` some enquanto a condição está falsa (o runtime); o toque no palco
   que ela segurou faz os botões `ui` do slide pulsarem (o player)".
3. **Arquiteto — FORMATO §6 e `MediaSpec.hideWhenStopped`/`playAcrossSlides`** (`format/src/types/objects.ts`):
   "`hideWhenStopped` num ÁUDIO = nunca aparece no jogo (o "Ocultar durante a apresentação" do PowerPoint); num vídeo,
   some parado" e "o carry tem uma cópia por arquivo: a mídia do slide que começa a tocar o MESMO arquivo para a cópia
   do carry".
4. **Grupo editor — `editor/src/panes/format/FormatPane.tsx`** (a caixa "Ocultar durante a apresentação (quando
   parado)"): para ÁUDIO o "(quando parado)" deixou de valer (o ícone some sempre no jogo). Sugestão: "Ocultar durante a
   apresentação" para áudio e "Ocultar quando não estiver tocando" para vídeo.
5. **Arquiteto — `docs/COMO_USAR.md`**: §7.3 (a linha do **Só deixar avançar quando…**, ~l. 750) — "enquanto ela segura, o ▶
   da fala some; tocar no palco faz os botões do slide pulsarem"; §2.7 — "numa apresentação importada que não é
   quiosque, cada toque mostra a próxima animação Ao Clicar e só depois troca de slide (como no PowerPoint)".
6. **Pendência (sem dono nesta onda)**: o teclado (Enter/espaço — `confirm`) num slide `onClick` fora do quiosque
   continua indo para o `input.confirm` do slide (regra de sempre); o PowerPoint avança com espaço/setas. Pedir ao
   Erick se quer o teclado igual ao clique nas apresentações comuns.

### Pedidos da W18 — fechamento (arquiteto de plantão, 23/10/2026)

O que os grupos pediram e não virou código neste plantão, com o motivo e o dono:

| Para | Pedido | Situação |
|---|---|---|
| o Erick (`docs/DECISOES.md`, "Decisões menores", a linha da meta da atualização do portátil) | pedido 2 do grupo editor (VER-02): "o servidor do portátil sai sem JSDoc e sem espaços (licenças mantidas) → 2.477.658 B medidos (W18)" | **FEITO pelo Claude (arquiteto principal, 23/10)** — a linha é das "Decisões menores tomadas pelo Claude"; atualizada com 2.477.658 B e o aviso de que está perto do limite |
| editor (`backpackPlace`) | pedido 2 do grupo player: a Mochila do Inventário nascer longe do canto do ❚❚ | **DESNECESSÁRIO** (era opcional) — o ❚❚ já desvia da Mochila e do placar (celular-03 e a correção final do player) |
| editor (próxima fase) | a janela Parágrafo… (recuo e espaçamento com valores livres) e o Gatilho › Ao Marcador de mídia (precisa de campo no formato) | **ADIADO** (lacunas, não bugs; do `FIX.editor.json`) |
| o Erick | testar à mão o que a W18 mudou (`local/RELATORIO_W18.md`, "O que testar primeiro") e os manuais da W17 e da F7 (`docs/TESTE_COM_PESSOAS.md` §10) | **MANUAL** |

### Pedidos da W18 — conserto do grupo player (23/10/2026)

1. **Arquiteto — `docs/COMO_USAR.md` §5 ("Jogar sem internet")**: republicar sem mudar o capítulo não pede mais para
   baixar de novo (o capítulo baixado continua valendo); quando ele mudou, o título diz "Há uma versão nova do jogo:
   baixe o capítulo de novo em Capítulos. Sem internet, abre a versão baixada." e o "Baixar de novo" pergunta só o que
   falta; um download feito antes da W17 não abre sem internet depois de uma versão nova ("O capítulo baixado é de uma
   versão anterior do jogo…"); o Voltar do Android em Capítulos cancela o download.
   **Fechamento: FEITO** (`docs/COMO_USAR.md` §5, com a linha "conferindo se há versão nova…" da correção final).
2. **Editor (opcional)** — `backpackPlace`: a Mochila do Inventário poderia nascer longe do canto do ❚❚ (cima à
   direita). Não é preciso para o conserto (o ❚❚ agora sai de cima dela). **Fechamento: DESNECESSÁRIO.**
3. **Recebidos do grupo pipeline (os 2 primeiros "Pedidos da W18 — conserto do grupo pipeline", endereçados ao grupo
   player) — NÃO feitos nesta tarefa**: estão fora da lista de achados confirmados que esta tarefa recebeu (o ▶ da vaga
   `advance` num slide com minigame, em `runtime`, e o `replaceAll('{card}', …)` com o nome da carta em `modules`
   `deck`/`shop`). Ficam para o fechamento decidir (a quem atribuir). **Fechamento: os 2 FEITOS pelo arquiteto**
   ("W18 — fechamento").

### Pedidos da W18 — conserto do grupo pipeline (23/10/2026)

1. **Grupo player — runtime** (`runtime/src/dom/game-runtime.ts`) — celular-06, o caso do MINIGAME: num slide com
   `module` (ou cartão de desafio) o ▶ da vaga `advance` continua desenhado enquanto o minigame segura o toque
   (`moduleBlocks(run)`) e tocar nele não avança (no `celtest` 640×360 ele fica por baixo do botão "Fogo"). O resolvedor
   não pode decidir (o toque VOLTA a avançar quando o minigame termina sem navegar — W17). Proposta: os IDs do ▶ são
   `run.resolved.layout?.slots` com `role === 'advance'`; escondê-los enquanto `moduleBlocks(run)` e mostrá-los quando o
   módulo terminar sem navegar (com `tapAdvances(run.slide)` do formato, que já diz se o toque avança pelo slide).
   Caso: `local/.cache/w18/confirm-celular/projects/celtest`, slide do minigame `tiro`.
   **Correção final: CONTINUA ABERTO** (o conserto do grupo player não o pegou — ver "Pedidos da W18 — conserto do
   grupo player", 3; o verificador do pipeline o mantém aberto). Reconfirmado no Edge (build de produção, Android
   640×360, `local/.cache/w18/FIX/pipeline-final/edge/c06final-result.json`, `control-atual-module-tiro`): ▶ visível,
   tocar nele não muda o slide. Use `tapAdvances(run.slide, this.project.player)` (a regra efetiva, igual ao
   `tapAnywhere()` do runtime) para decidir se o ▶ volta quando o módulo termina; teste em `runtime/test` que falhe sem
   o conserto e a conferência no Edge com o `celtest` 640×360.
   **Fechamento: FEITO** (`syncAdvanceSlots`; `runtime/test/dom-w18-close.test.ts`; Edge com o `celtest`: o ▶ some no
   minigame `tiro`).
2. **Grupo player — modules** (`modules/src/deck/index.ts:225`, `modules/src/shop/view.ts:83`) — o MESMO defeito do
   MAL-01 com dado do autor: `messages.deleted.replaceAll('{card}', r.card)` e `t.replaceAll('{card}', card)`
   interpretam `$&`/`$'` no NOME da carta (`'Removida: {card}'.replaceAll('{card}', 'Ca$&ta')` →
   `'Removida: Ca{card}ta'`; com `$'`, `'Cata'`). Conserto: `replaceAll('{card}', () => card)`. **Fechamento: FEITO.**
3. **Arquiteto (docs)** — (a) `docs/FORMATO.md` §5.3.3 (vagas): "a vaga `advance` some onde tocar não avança
   (`tapAdvances`: com `tapAnywhere`, salvo com `choices`; sem ele, só com `onClick`); um ▶ com clique próprio fica; no
   minigame é o runtime"; e `Slide.notes` = anotações do AUTOR, nunca publicadas; (b) `format/CONTRACT.md`, tabela
   "API pública", linha `resolve.ts`: `tapAdvances`; (c) `docs/COMO_USAR.md` §3.0 (o que fica público): "as Anotações
   dos slides NÃO vão para o site". **Correção final:** em (a), a regra é a EFETIVA do projeto
   (`ResolveContext.player`: com "Tocar na tela avança a fala" desligado o `tapAnywhere` não vale; no quiosque o
   `onClick` não avança) — o palco do editor e o Desvincular usam a regra do slide; em (b), também `TapSettings` e o
   2º argumento de `tapAdvances`; em §5.3 (a tabela do `ResolveContext`), o campo `player?`. **Fechamento: FEITO**
   (FORMATO §5, §5.3, §5.3.3; `format/CONTRACT.md`; COMO_USAR §3.0 e §2.9).
4. **Grupo editor (opcional)** — na aba Anotações, uma dica curta: "Só você vê — não vai para o site publicado".
   (Feito pelo grupo editor no conserto.)
5. **Grupo editor — `editor/src/preview/phone-protocol.ts` (`phoneJsonReplacer`)** (correção final; apontado pelo
   verificador do pipeline): o "Jogar no Celular" (`editor/dev/preview-route.ts`, `project.json` e os pedaços) ainda
   manda as Anotações do slide (`Slide.notes`) em texto aberto para o aparelho — o replacer só tira `origin`. Não é o
   site publicado (o avancado-01 está consertado na CLI), mas é o mesmo dado privado do autor indo para outro aparelho
   por um link. Conserto: tirar `notes` quando `this` é um SLIDE (`id` string + `objects` array — o mesmo teste do
   `publishReplacer` da CLI, `PUBLISH_CONFIG.slideNotes`; um `notes` do `params` de um módulo fica), com teste.
   **Fechamento: FEITO** (`editor/test/preview-core.test.ts`).

### Pedidos da W18 — conserto do grupo editor (23/10/2026)

1. **Arquiteto (docs)** — `docs/EDITOR.md` §12.2: a Nova Fala "copia `bgm` explícito, `transition` e `advance` —
   menos a Transformação (Morph) e a transição do slide-base de uma cena com layout (a entrada da cena)" (avancado-04);
   §7 (texto): Aumentar/Diminuir Nível da Lista (31,5 pt por nível), Tab/Shift+Tab no item — e o recuo deslocado
   padrão (27 pt) SÓ depois do pedido 4 (correção final: até lá o marcador liga sem recuo deslocado) (avancado-07);
   §10: Animações › Gatilho › Ao Clicar em (e o "Recebe Toque" automático no slide de toque em qualquer lugar)
   (avancado-08); `docs/COMO_USAR.md`: o Gatilho, os níveis da lista e o aviso "Já há um Novelo de OUTRA versão
   aberto" do `npm run editor` (VER-03). **Fechamento: FEITO** (EDITOR §7 item 12, §10, §12.2; COMO_USAR §2.1, §2.7,
   §2.15).
2. **Arquiteto (`docs/DECISOES.md`, "Decisões menores", a linha da meta da atualização)** — "o servidor do portátil sai
   sem JSDoc e sem espaços (licenças mantidas) → 2.477.658 B medidos (W18)" (VER-02). **Fechamento: PARA O ERICK**
   (a `DECISOES.md` é dele — CLAUDE.md, regra 7).
3. **verify (opcional)** — achado para o gatilho de sequência interativa SEM "Recebe Toque" num slide "Ao tocar em
   qualquer lugar" (feito à mão ou importado): o toque nele avança em vez de disparar a animação (o editor já liga o
   "Recebe Toque" ao criar o gatilho — `animation.trigger`). **Fechamento: FEITO** (`anim.triggerNotUi`, aviso).
4. **Grupo player — render** (`render/src/css.ts`, a regra `.nv-bu` do `BASE_CSS`; correção final do editor,
   avancado-07) — acrescentar `text-indent:0` ao `.nv-bu`. O span do marcador é `inline-block` e HERDA o
   `text-indent` do parágrafo (`render/src/text.ts`: `css['text-indent'] = px(p.indent)`): com recuo NEGATIVO (o recuo
   deslocado do PowerPoint, margem 27 / recuo -27) o glifo sai `-indent` à esquerda da própria caixa — FORA da caixa
   de texto — no palco, nas miniaturas, no F5 e no site; com recuo positivo, anda o recuo DUAS vezes. Já acontece
   hoje nos IMPORTADOS com recuo deslocado (o verificador mediu, num jogo do catálogo com margem 13,5 / recuo -13,5,
   o glifo 8 px à esquerda da forma). O F2 do editor (`.nv-ebu`) já zera. **Atendido**, o dono do editor liga o
   recuo deslocado padrão — `DEFAULT_LIST_HANG_PT = LIST_HANG_PT` em `editor/src/doc/commands/text.ts` (1 linha; os
   testes com `listHang: LIST_HANG_PT` já cobrem esse caminho) — e troca o `false` de
   `listGlyphs(…, 'recuo deslocado', false)` em `editor/e2e/W18-editor.ts` por `true` (o palco e o F5 com recuo
   deslocado viram verificação; hoje saem como "PENDENTE do pedido ao render"). **Fechamento: FEITO** — e também nas
   partes divididas (`.nv-w`/`.nv-ch`, achado do plantão); `DEFAULT_LIST_HANG_PT = LIST_HANG_PT`; `W18-editor` 18/18.

### Pedidos da W17 — fechamento (arquiteto de plantão, 23/10/2026)

O que os grupos pediram e não virou código neste plantão, com o motivo e o dono:

| Para | Pedido | Situação |
|---|---|---|
| próxima fase do verificador | AMIGO-01: aviso "a derrota é decidida no Ao entrar de X" | **ADIADO** — o runtime desfaz o checkpoint da cadeia que leva à derrota (o "Tentar de novo" volta ao ponto jogável) e o componente da Tela de derrota põe o checkpoint no slide jogável antes e avisa; o aviso do Verificar só ajudaria o padrão montado à mão |
| próxima fase do verificador | AMIGO-05: objeto do HUD por cima do CONTEÚDO dos slides | **ADIADO** — o editor já põe a Mochila no canto que cobre menos (`backpackPlace`); a regra precisa medir o ruído nos 3 jogos (HUD por cima do cenário é o normal) antes |
| dono do render (próxima fase) | ROB-05: soltar as imagens no `SlideView.dispose` | **ADIADO** — o contorno do editor resolve (nós constantes); no player, pendurar a raiz no documento a cada navegação custa um recálculo de estilo por slide: medir no Android 800×360 antes |
| dono do render + player | ROB-06: pedir a imagem de novo no `error` | **ADIADO** — o editor resolve pelo vigia do servidor; no player a falha de rede tem caminho próprio (capítulo baixado, recuperação de versão): desenhar junto |
| dono do importador | AMIGO-09: mensagem do `macroUnresolved`/`macroMissing` em português simples | **NÃO APLICADO** (opcional) — o relatório do importador é também o da CLI (o Erick precisa do nome técnico); o editor já mostra a frase simples (`layItemText`) |
| dono do manifesto publicado | codigo-03: o tipo das variáveis no manifesto | **DESNECESSÁRIO** — o `project.json` publicado já traz o tipo; o `savesImpact` passou a usá-lo (acima) |
| arquiteto (F7_DESENHO §18) | ROB-03: botão "Arrumar o nome da pasta" na tela Abrir | **ADIADO** — rota de ESCRITA nova no servidor (renomear pasta na raiz `local`): revisão de segurança antes; hoje a tela diz o nome que serve e o que fazer |
| próxima fase do Publicar | pipeline 3b: mostrar no formulário do destino o domínio que o GitHub já tem (`driverData.pagesCname`) | **ADIADO** (melhoria) — o domínio não cai mais com o campo vazio; precisa de uma ida ao GitHub antes do resumo |
| o Erick | testar à mão o que a W17 mudou (`local/RELATORIO_W17.md`, "O que testar primeiro") e o manual da F7 (`docs/TESTE_COM_PESSOAS.md` §10) | **MANUAL** |

### Pedidos da W17 — conserto do grupo pipeline (23/10/2026)

1. **Dono do painel do Verificar no editor** (`editor/src/verify/findings.ts`) — erick-08: para `flow.unreachable` com
   `cause`, UM achado por causa no slide `cause.slideId` (o clique leva ao 820), `alsoIn` = `cause.run`, frase por
   `cause.kind` (texto sugerido e caso em `verify/CONTRACT.md`, "Pedidos da W17"). **Correção final: PROPOSTA PRONTA E
   TESTADA** fora do repositório — `local/.cache/w17/FIX/pipeline-final/e08-editor/findings.diff` (só `findings.ts`) +
   `e08-panel.test.ts` (4/4: o original dá 13 achados com 1 frase; o proposto, 1 por causa, no slide dela).
   **APLICADO** pelo grupo editor (`editor/src/verify/findings.ts`, `test/w17-verify-cause.test.ts`); o tipo do barril no fechamento.
2. **Arquiteto**: (a) barril `verify/src/index.ts` — exportar `type UnreachableCause` (até lá:
   `NonNullable<VerifyIssue['cause']>`); (b) `docs/F7_DESENHO.md` §4 ("Mantidos: … `CNAME` (quando há domínio)") e
   `docs/COMO_USAR.md` (Publicar no GitHub) — a regra do domínio (**correção final**): o Novelo só LIGA ou TROCA;
   `cname` ausente ou `null` = não mexe (o `CNAME` do repositório fica; o plano informa `domainKept`; desligar é no
   GitHub, Settings › Pages), texto = esse domínio. **APLICADO no fechamento** ((a) o barril; (b) `F7_DESENHO` §4 e
   `COMO_USAR` §2.10).
3. **Dono do Publicar no editor** (`editor/src/deploy/**`) — codigo-04, achados no roteiro do Edge: (a) não há como
   reabrir a configuração de um destino JÁ PRONTO ("Mudar destino › No GitHub Pages" só seleciona; `openSetup` de
   `flow.ts` não tem quem chame) — o aviso `domainChange` manda escrever o domínio no "Domínio próprio" deste destino;
   (b) sugerir o domínio que o GitHub já tem (`driverData.pagesCname`) quando o campo está vazio. Caso e detalhes em
   `deploy/CONTRACT.md`, "Pedidos da W17". **Correção final:** (a) e (b) viraram melhoria (o domínio não cai mais com
   o campo vazio); NOVO (c): a dica do campo (`editor/src/deploy/panels.tsx`, "deixe vazio para usar o endereço do
   GitHub") deve dizer "deixe vazio para não mexer no domínio (sem domínio, o endereço do GitHub)". **Fechamento:** (a)
   APLICADO pelo grupo editor ("Mudar destino ▾ › Mudar a configuração deste destino…"); (c) APLICADO no fechamento;
   (b) ADIADO (melhoria — "Pedidos da W17 — fechamento").

### Pedidos da W17 — conserto do grupo player (23/10/2026)

| Para | Pedido | Situação |
|---|---|---|
| arquiteto (dono do formato e de `docs/`) | **FORMATO §10.1** (AMIGO-01) — acrescentar: "O autosave é GRAVADO quando a entrada ASSENTA (o `onEnter` e as Regras da entrada terminaram sem sair do slide); a entrada que navega pelo `onEnter` não vira autosave. Uma cadeia de entradas que não assentam e chega a uma derrota (slide `system`, `gameOver` com ou sem slide) desfaz o `checkpoint` marcado na cadeia (volta o de quando o jogo saiu do último slide que assentou)." | APLICADO (fechamento: `FORMATO` §10.1, "Quando o autosave é gravado") |
| arquiteto | **FORMATO §10.4** (J01, codigo-03, codigo-07) — trocar o fim da lista por: "… → descarta variáveis inexistentes e dá `initial` às novas; o valor salvo vai para o TIPO declarado (converte o que tem sentido — `"30"` → 30, 30 → `"30"`, `"sim"` → verdadeiro —; senão `initial`, com nota) → filtra pilha/histórico/visitados/checkpoint sem os slides que não existem mais; o histórico fica sem a MESMA entrada repetida em seguida e os visitados sem duplicata → slide inexistente vai ao ÚLTIMO slide do histórico (do mesmo capítulo) que ainda existe; sem nenhum, ao início do capítulo (com nota; o jogo avisa o jogador)." | APLICADO (fechamento) |
| arquiteto | **FORMATO §6 / `MediaSpec.playAcrossSlides`** (J05) — depois de "Para também em … `load` …; NÃO entra no save": "Ao carregar um save (não no voltar fala), o runtime a reconstrói pelo histórico salvo: a mídia de áudio em repetição (`loop`) que o slide k entradas atrás toca sozinho e com N − 1 ≥ k volta (do começo do recorte), pelas N − 1 − k entradas que faltam." (o comentário de `format/src/types/objects.ts` diz o mesmo) | APLICADO (fechamento: `FORMATO` §6 e o comentário em `objects.ts`) |
| arquiteto | **FORMATO §5.1 e §5.5** (erick-01) — §5.1, na lista do `tapAnywhere`: "com o módulo/desafio do slide EM ANDAMENTO (carregando, rodando, cartão na tela), o toque, o `confirm` e o `skip` não rodam o pipeline: só o resultado do módulo navega"; §5.5: a mesma frase, do lado do módulo | APLICADO (fechamento) |
| arquiteto (configs) | **`player/vite.config.ts`** (J03) — na `runtimeCaching`, ANTES da NetworkFirst: `{ urlPattern: ({ url }) => /\/game\/chapters\/.+\.\d+\.[0-9a-f]{8}\.json$/.test(url.pathname), handler: 'CacheFirst', options: { cacheName: 'novelo-game-data' } }` (pedaços com hash = imutáveis) e `networkTimeoutSeconds: 5` nas `options` da NetworkFirst. O contorno da página (`player/src/netcache.ts`) já resolve para quem tem o capítulo baixado; a regra no SW tira também o pedido à rede dos pedaços imutáveis visitados online. Detalhes em `player/CONTRACT.md`, "W17 › Pedidos" | APLICADO (fechamento; `player/test/w17-close.test.ts`, `e2e-w17` no Edge) |
| arquiteto (docs) | `docs/COMO_USAR.md` §7.1 ("Placar que decide o fim") — uma nota: "o Tentar de novo volta ao último ponto JOGÁVEL antes da decisão; ponha a decisão no FIM da cena (ou o checkpoint num slide jogável antes dela), para o jogador poder mudar o placar"; e o "Baixar capítulo": o título avisa a versão nova do capítulo baixado e, sem internet, abre a versão baixada | APLICADO (fechamento: §7.1 e §5 "Jogar sem internet") |
| dono do editor (componentes) | `editor/src/components/gameover/model.ts` (`sceneCheckpoint`, AMIGO-01): quando o 1º slide da seção é o PRÓPRIO slide que decide a derrota pelo "Ao entrar", o checkpoint ali não tem saída (o runtime agora o desfaz e o "Tentar de novo" volta ao ponto jogável de antes) — avisar no formulário ou pôr o checkpoint no slide jogável anterior | APLICADO pelo grupo editor (`checkpointSlide` + aviso) |
| dono do Verificar (pipeline nesta onda) | `verify` (AMIGO-01): aviso "a derrota é decidida no Ao entrar de X, antes de o jogador jogar o slide: Tentar de novo volta a um ponto ANTES da decisão" quando o `onEnter` de um slide leva (sem toque) a uma tela de derrota — hoje "Nenhum erro nem aviso" | ADIADO (fechamento — "Pedidos da W17 — fechamento") |
| dono do Publicar no editor | `editor/src/publish/saves.ts` (codigo-03, secundário): o `savesImpact` compara só NOMES de variáveis — a troca de TIPO também afeta saves (o runtime agora converte; o aviso ajuda o autor) | APLICADO (fechamento: `retypedVariables`, pelo `project.json` publicado) |
| dono do editor (código/lógica) | erick-01, secundário: `code.useOnSlide` (`editor/src/code/doc-commands.ts`) e `logic.setSlideModule` (`editor/src/doc/commands/logic.ts`) deixam `advance.tapAnywhere` no slide — NÃO é mais preciso mudar (o runtime para o toque com o módulo rodando e, terminado sem navegar, a fala segue); registrar só se o editor quiser `kind: 'minigame'` nesses slides | INFORMATIVO |

### Pedidos da W17 — conserto do grupo editor (23/10/2026)

| Para | Pedido | Situação |
|---|---|---|
| dono do Verificar (`verify`) | codigo-01: `visited("<slide inexistente>")` — o parâmetro `slideId` do `GAME_FUNCTIONS` — como `expr.unknownRef` (hoje só `visible`/`textOf`) | APLICADO (fechamento: `expr.unknownRef`) |
| dono do Verificar (`verify`) | codigo-05: comparação de variável com literal de OUTRO tipo (`pontos == "10"` com `pontos` Número) — sempre falsa; o editor já acusa no construtor (`typeMismatch`, `editor/src/actions/condition.ts`) | APLICADO (fechamento: `expr.typeMismatch`, novo) |
| dono do Verificar + runtime | codigo-06: script que ESCREVE variável não declarada (`scriptVars.writes` fora de `project.variables`) — achado no Verificar; e o `vars.set` do runtime avisar no F2 | APLICADO (fechamento: `script.varUndeclared`, novo, e o aviso do `vars.set`) |
| dono do Verificar (`verify`) | AMIGO-05: objeto do HUD do capítulo por cima de conteúdo dos slides — aviso (o editor já põe o botão Mochila no canto que cobre menos, `backpackPlace`) | ADIADO (fechamento) |
| dono do render | ROB-05: soltar as imagens (`src` fora, com a `<img>` AINDA no documento — medido: fora do documento não solta) no `SlideView.dispose` (`render/src/slide.ts`); o editor contorna em `editor/src/thumbnails/thumb-cache.ts` (`disposeView`) | ADIADO (fechamento) |
| dono do render | ROB-06: pedir a imagem de novo no `error` (uma vez, com espera); o editor contorna pelo vigia do servidor | ADIADO (fechamento) |
| dono do importador | AMIGO-09 (opcional): a mensagem de `action.macroUnresolved`/`macroMissing` em português simples (o editor reescreve por enquanto — `layItemText`, `editor/src/import/report.ts`) | NÃO APLICADO (fechamento — o editor já mostra a frase simples) |
| dono do manifesto publicado (cli/deploy) | pedido do player (codigo-03): o TIPO de cada variável no manifesto (`ContentIds.variables`) para o `savesImpact` do editor avisar a troca de tipo | DESNECESSÁRIO (fechamento — o tipo vem do `project.json` publicado) |
| arquiteto (F7_DESENHO §18) | ROB-03: um botão "Arrumar o nome da pasta" na tela Abrir pediria uma rota de ESCRITA nova no servidor (renomear a pasta na raiz `local`) — revisão antes | ADIADO (fechamento — revisão de segurança antes) |

### Pedidos da W16 — fechamento (arquiteto de plantão, 23/10/2026)

Tudo o que as tarefas da W16 pediram está na situação de cada tabela abaixo (APLICADO/ADIADO); as pendências pós-F7
das W13/W15 que a W16 fechou estão marcadas nas tabelas delas ("W16: …"). O que sobra, com dono:

| Para | Pedido | Situação |
|---|---|---|
| próxima fase do editor — donos do servidor do editor (`dev/project-server.ts`) e do `@novelo/assets` | a FILA da abertura (B): as rotas `/__novelo/*` esperam as 6 conexões do navegador atrás das imagens da abertura (1,3–40,6 s com o cache frio) — pré-aquecer as variantes da abertura ou tirar as rotas da fila das imagens | **ADIADO** (o Publicar já mostra a espera e desiste em 2 min) |
| próxima fase do editor — donos da faixa de slides e do servidor | a cauda do clique no Mapa (D): miniaturas da faixa com `fetchpriority="low"` (ou seguradas) e, no servidor, a imagem do palco na frente das miniaturas + pedido já fechado sai da fila | **ADIADO** |
| próxima fase do editor — dono do Mapa (L09) | o Mapa do Jogo no celular deitado (800 × 360) sem bloco tocável (barra do mapa compacta / painel recolhível) | **ADIADO** (layout; não é regressão) |
| próxima fase do Publicar (editor) | aviso na barra quando o "Só gerar a pasta" termina com a janela fechada; aceitar "Mudar destino" durante a espera das configurações; um passo "Esperando o servidor do Novelo" na lista (verificador da B, 2–4) | **ADIADO** |
| dono do servidor de DESENVOLVIMENTO do editor | o `npm run dev -w @novelo/editor` ainda serve o "Jogar no Celular" com o `packages/player/dist` como estiver (os roteiros e o `npm run editor` já usam o player em dia) | **ADIADO** (contorno no `TESTE_COM_PESSOAS` §9.8) |
| dono do runtime | o relógio de PAREDE do QTE do (h) (`runtime/test/e2e-logic.test.ts:541`, < 4 s) fica vermelho com a CPU esgotada (3/20 com 8 queimadores) | **OBSERVAR** (se aparecer no portão global, o `[L02] (h) QTE` do log diz se foi carga) |
| o Erick | publicar a engine quando quiser: a cópia da run6 está PRONTA em `local/.cache/publicar-engine/2026-10-23/novelo` (sem as mudanças deste fechamento); para levar tudo de hoje, `npm run publicar-engine -- --com-local` com a máquina LIVRE (~40 min) e os 4 passos do `relatorio.md` | **MANUAL** |
| o Erick | o MANUAL da F7 (`docs/TESTE_COM_PESSOAS.md` §10), o Android de verdade (o "+1" do placar, §9.4), os testes com pessoas da F4–F6; as perguntas de sempre (as regras da F7 no `CLAUDE.md`/`DIRECAO.md`, o ⌫ dos teclados novos, as 15 do PLANO_F7 §5) | **MANUAL** / **PERGUNTA** |
| o Erick (aviso) | o modelo da CPU desta máquina aparece em medidas antigas (`editor/CONTRACT.md`, `importer/CONTRACT.md`) e em 2 roteiros (`e2e/E13-publish.ts`; `e2e/F7-M1-remove-bg.ts` usa o nome para a afinidade dos núcleos) — não é classe A; a seção da tarefa A foi generalizada (verificador da A). Generalizar o resto antes de publicar a engine, se quiser | **AVISO** |

### Pedidos da W16 — B (dono do Publicar no editor nesta onda, 22/10/2026)

| Para | Pedido | Situação |
|---|---|---|
| arquiteto (dono de `docs/`) | `docs/TESTE_COM_PESSOAS.md` §10.9 (~l. 536–538, "No JANTAR (1.042 slides), o clique em Publicar deixa a página ~4 s sem responder…"): corrigido na W16 (tarefa B). Texto proposto: "~~No JANTAR… ~4 s sem responder…~~ — **corrigido na W16** (tarefa B): o clique já mostra "Preparando a publicação… 0 s" com o botão desabilitado. Não era a página travada (nenhuma tarefa longa no começo do Publicar): a janela esperava as configurações de publicação, cujo pedido ficava na fila do navegador atrás das imagens da abertura do projeto. Logo depois de abrir um projeto grande essa espera ainda acontece — agora com a nota "Esperando o servidor do Novelo responder…" — e o contador já conta desde o clique." O mesmo vale para a linha do `local/RELATORIO_F7.md` §5 (privado), se o arquiteto quiser | **APLICADO** (fechamento da W16: o §10.9 riscado com o texto proposto, mais o prazo de 2 min; o `local/RELATORIO_F7.md` no apêndice W16) |
| dono do servidor do editor (`dev/project-server.ts`) e de `@novelo/assets` | a FILA da abertura: logo depois de abrir um projeto grande com o cache de variantes frio, as rotas do editor (configurações, saves, plano) esperam as 6 conexões HTTP/1.1 do navegador ocupadas pelas imagens que o servidor ainda converte (medido: 13–17 pedidos na frente; 1,3–40 s conforme a carga). Caminhos possíveis, fora dos meus: imagens da abertura mais rápidas (pré-aquecer as variantes — a tarefa D da W16 mexeu nisso em `@novelo/assets`) ou as rotas `/__novelo/*` fora da fila das imagens (outra origem/porta = mexe na guarda de origem do servidor). O Publicar já não fica parado sem dizer por quê | **ADIADO** (próxima fase do editor — donos do servidor do editor e do `@novelo/assets`; o Publicar já diz por que espera e, desde o fechamento, desiste em 2 min com o que fazer) |

### Pedidos da W16 — tarefa C (dono de player/runtime/render nesta onda, 22/10/2026)

| Para | Pedido | Situação |
|---|---|---|
| arquiteto (dono de `docs/`) | `docs/TESTE_COM_PESSOAS.md` §9.4, item 3, e a lista de "conhecidos" (~l. 386–391): o "1º toque emulado que às vezes não chega" e os "dois slides SEGUIDOS com o mesmo minigame de script" estão resolvidos na W16 — riscar como nos outros itens corrigidos. Texto proposto: "~~O 1º toque emulado num contexto novo…~~ — **resolvido na W16** (tarefa C): o toque sempre chega e conta (0 perdido em mais de 1.000 toques medidos, 300 no player de verdade); era o prazo fixo do roteiro sob carga — no Android de verdade o "+1" continua a conferir" e "~~Dois slides SEGUIDOS…~~ — **corrigido na W16** (tarefa C): o 2º tenta carregar de novo; sem internet mostra o cartão DELE, com a internet de volta joga". O mesmo vale para a nota do `docs/PLANO_F6.md` (~l. 445) se o arquiteto quiser | **APLICADO** (fechamento da W16: o §9.4 item 3 e os dois itens do §9.8 riscados; a nota do `docs/PLANO_F6.md` §0 também) |

### Pedidos da W16 — tarefa D (dono de cli, importer, assets, `editor/src/{map,import}` nesta onda, 22/10/2026)

| Para | Pedido | Situação |
|---|---|---|
| (registro) "Pedidos da W15 — privacidade" → dono da CLI | a `origin` das faixas, tabelas e variáveis fora do `publishedProject` | **APLICADO** (W16 D; `CLI_CONFIG.publish.catalogOrigin`) |
| (registro) "Pedidos da W15 — fechamento", I2 10 / I2 7 → dono do importador | `start.have` no protocolo do Worker; o `vba.ts` falhar alto sem o leitor de CFB | **APLICADOS** (W16 D) |
| arquiteto (configs) + donos de `tools/privacy` e do editor, na MESMA onda | avisos de licença por entrada própria (AC1, correção final): mover `tools/privacy/src/notices.ts` INTEIRO para `packages/assets/src/notices.ts` + `"./notices"` no `exports` do `@novelo/assets` (+ `"vite": "8.3.4"` nas `devDependencies` dele, a mesma versão do resto); `tools/privacy/src/notices.ts` vira `export * from '@novelo/assets/notices'` (e `@novelo/assets` nas dependências da privacidade); os 3 imports trocam (`player/vite.config.ts:26`, `editor/vite.config.ts:14`, `editor/launcher/package.ts:52`); o `CLI_CONFIG.playerSources` troca `tools/privacy/src/notices.ts` por `packages/assets/src/notices.ts` (1 linha da CLI). Conferir: portões `assets`, `privacy` (`notices.test.ts`), `editor` (`launcher-licenses`), `cli` (`licenses-w15`) e um `npm run portatil` seco (o `THIRD_PARTY.txt` igual). Desenho completo e o grafo (0 ciclos) em `assets/CONTRACT.md`, "W16 — D: desenho" | **APLICADO** (fechamento da W16, como o desenho; o `LICENSES.txt` do player e os 34 arquivos de licença do portátil seco IGUAIS aos de antes) |
| arquiteto do editor (`e2e/support.ts`) | L11 4, ainda faltando: `startEditor` com o player EM DIA por padrão — sem `opts.server.playerDist`, `const { noveloPaths, resolvePlayerDist } = await import('@novelo/cli/site')` e `playerDist: (await resolvePlayerDist(noveloPaths(REPO_ROOT), log)).dir` nas opções do servidor (o que o `E14-novice.ts`, o `F7-AC1-erick.ts` e o `F7-D2-publish.ts` já fazem à mão); custo: um `vite build` do player (~10–20 s, em cache em `local/.cache/player/<impressão>`) no 1º roteiro depois de mudar o player; rodar E12/E14/V08 de novo no Edge | **APLICADO** (fechamento da W16: `freshPlayer` por padrão; no Edge E12 ok, E14 5/5, V08-chapter 27/27, V08-play 10/10) |
| arquiteto / dono do `@novelo/deploy` | D2 1b / S0, ainda faltando: a entrada pura `@novelo/deploy/browser` — NOVO `src/browser.ts` reexportando os módulos puros (`types.ts`, `config.ts` (`DEPLOY_CONFIG`), `publish-file.ts`, `limits.ts`, `redact.ts`, `plan.ts`, `rules.ts` — todos já no `tsconfig.src.json` ou só com imports deles), `"./browser": "./src/browser.ts"` no `exports` e o arquivo no `tsconfig.src.json` (a checagem "sem Node"); trocar os 4 imports relativos `../../../deploy/src/{types,config,publish-file}.ts` de `editor/src/deploy/{protocol,targets}.ts`. A tarefa B desta onda mexeu em `editor/src/deploy/flow.ts` e em `editor/src/publish/**`, NÃO nesses imports nem em `packages/deploy` | **APLICADO** (fechamento da W16) |
| dono da faixa de slides do editor + dono do servidor (`editor/dev/project-server.ts`) | a cauda do clique no Mapa (SUB, o 1º slide de um capítulo): no clique a faixa do capítulo novo pede ~20 miniaturas (`?w=96/240/320`) no mesmo instante e as imagens do palco entram atrás delas — na fila do navegador (6 conexões por servidor, HTTP/1.1) e na do servidor (3 conversões, ordem de chegada): começam 0,2–0,8 s depois do clique. Propostas: (a) as `<img>` das miniaturas da faixa com `fetchpriority="low"` (ou seguradas até o palco ficar pronto); (b) no servidor, a imagem do palco (sem `?w=`) na frente das miniaturas no limitador, e um pedido já FECHADO pelo navegador (`req` `close` antes de começar) sai da fila. Medida e linha do tempo: `editor/CONTRACT.md`, "W16 — D" | **ADIADO** (próxima fase do editor — donos da faixa de slides e do servidor) |
| dono de `editor/test/import-support.ts` (arquiteto do editor) | o `close()` do servidor de teste espera o `keepAliveTimeout` de 60 s quando um caso deixa um corpo de resposta sem ler (achado no `import-route`, corrigido NO CASO pela tarefa D): `server.closeIdleConnections()` não basta (a conexão com corpo não lido não está ociosa); proposta: no `close()`, `server.closeAllConnections()` depois de um prazo curto (ex.: 2 s) ou um aviso no teste que deixar corpo sem ler — para o próximo caso não ficar no limite de 60 s | **APLICADO** (fechamento da W16: ociosas na hora, todas depois de 2 s — `CLOSE_GRACE_MS`) |
| dono do `test/code-app.test.tsx` (guia Desenvolvedor, L10) | o (g) caiu 1× em 3 portões do editor nesta onda: `getByRole('button', {name: 'Não confiar (só ler)'})` com o diálogo `code-trust` ainda `aria-hidden="true"` (o Fluent ainda abrindo/fechando o modal sob carga); verde nas outras rodadas. Proposta: esperar o diálogo sem `aria-hidden` (`findByRole` com `hidden: false` dentro de um `waitFor`) antes do clique | **APLICADO de outro jeito** (fechamento da W16): o log mostra a superfície `aria-hidden` por mais que os 30 s da espera — esperar o diálogo acessível esgotaria o mesmo prazo; o botão procurado com `hidden: true` |
| arquiteto (docs) | `docs/F7_DESENHO.md` §11 (linha do Worker): `start` com `have?` e `file {path, bytes}` (bytes UTF-8 transferidos desde a W15); `docs/PLANO_F7.md` §2.2: I2 7 e I2 10 FEITOS na W16 | **APLICADO** (fechamento da W16) |

### Pedidos da W16 — tarefa A (dono da exportação, `tools/privacy`, nesta onda, 22–23/10/2026)

| Para | Pedido | Situação |
|---|---|---|
| arquiteto | "Pedidos da W15 — AC1", as duas linhas para o dono da exportação (o `fflate` por cópia e o `build-scripts-edge` no item 8): **RESOLVIDAS na W16 (tarefa A)** — a montagem por links físicos põe o `realpath` de todo terceiro dentro da cópia, sem cópia especial de pacote; os 6 da CLI verdes na cópia nova (run2–run6); run6 PRONTA | **APLICADO** (fechamento da W16: as duas linhas marcadas RESOLVIDAS) |
| arquiteto (dono de `docs/`) | `docs/PUBLICAR_ENGINE.md`, item 8 da tabela (~l. 107) e o §7: o `node_modules` da cópia é por LINKS FÍSICOS (terceiros) + junções `@novelo/*` (não "por junções"); `npm run publicar-engine -- --com-local` roda o `npm test` de novo com o `local/` simulado; o veredito e os passos do autor saem no terminal e em `relatorio.md` ao lado do `export.json`; rodar com a máquina LIVRE (~40 min com `--com-local`; os orçamentos de tempo do `fidelity` 60 s, do `integration-real` 120 s e do `core-import` 300 s falham sob carga até no repositório). Medida para a tabela: run6 (23/10, 02h40), PRONTA em 40 min — sem `local/` 18 min (typecheck 29 s, 5.714 testes em 989 s, lint 76 s), com `local/` 22 min (6.069 testes) | **APLICADO** (fechamento da W16: o item 8, o §6 e o §7 — e o `/MIR` na versão seguinte) |
| dono de `packages/format` (arquiteto; formato congelado) | `test/f6-close.test.ts`, os dois casos da "varredura do repositório": timeout explícito (ex. 30 s) — varredura de texto de ~900 arquivos/10 MB sem semântica de tempo; o padrão de 5 s estourou com a CPU disputada (9,7–31,9 s; livre: 0,7 s) | **APLICADO** (fechamento da W16: `SWEEP_TIMEOUT_MS` = 30 s) |
| o Erick | publicar quando quiser: a cópia da run6 está PRONTA em `local/.cache/publicar-engine/2026-10-23/novelo` (com os registros desta tarefa de antes do resultado); para levar tudo de hoje, `npm run publicar-engine -- --com-local` com a máquina LIVRE (~40 min) e, com "ENGINE PÚBLICA: PRONTA", os 4 passos do relatório (pasta NOVA sem `node_modules`, `git init -b main`, 1 commit com o e-mail noreply, repositório NOVO e VAZIO no GitHub, o push é dele) | **MANUAL** |

### Pedidos da W15 — fechamento da F7 (arquiteto de plantão da F7, 22/10/2026)

Tudo o que restava aberto da F7 (seções "Pedidos da W15 — AC1/privacidade/T2/T1", "Pedidos da W14" e as pendências
do PLANO_F7 §2.2), conferido no código. Etiquetas de sempre: **APLICADO**, **ATENDIDO**, **ADIADO** (com motivo e dono),
**RECUSADO**, **PERGUNTA** (só o Erick responde; o padrão vale até lá). Sem tarefa da F7 aberta, o que sobra vai para a
próxima fase (com o dono) ou para o Erick (manual).

| De | Pedido | Situação |
|---|---|---|
| AC1 → arquiteto | a entrada da F7 no `CHANGELOG.md` | **APLICADO** (tabela "W15 — fechamento da F7") |
| I1 1d / T2 → arquiteto | o projeto opt-in `importer-e2e` (3 partes juntas) | **APLICADO** |
| B1 5 → dono do `@novelo/assets` (arquiteto) | `spawn` do ffmpeg com `env` explícito e mínimo | **APLICADO** (`ffmpegEnv`) |
| fechamento (item 1) | saída das guardas da F7; varreduras sem `PENDING` | **ATENDIDO** — não havia guarda de campo da F7 a trocar; `format/test/f7-close.test.ts` prende isso e o `PENDING` vazio das duas varreduras |
| AC1 (correção final) → arquiteto | `tools/privacy/src/notices.ts` por subcaminho `@novelo/privacy/notices` (ou num pacote de build compartilhado) | **ADIADO** (próxima abertura das configs, arquiteto): o subcaminho exige o `@novelo/privacy` nas dependências do player e fecha o ciclo player → privacy → cli → player no workspace; o certo é mover o módulo (só `node:fs`/`node:path` e o tipo do Vite) para um pacote de build sem dependência da engine e trocar os 3 imports juntos. O import relativo funciona e está coberto (`notices.test.ts`, `launcher-licenses`, `licenses-w15`) — **W16 (fechamento): APLICADO** como `@novelo/assets/notices` (o pacote de build, sem ciclo) |
| AC1 (correção final) → dono do editor | o "~4 s sem responder" no começo do Publicar de projeto grande (JANTAR, 1.042 slides) | **ADIADO** para a próxima fase do editor (medir no trace o salvar/comparar antes da janela mostrar os passos); já conhecido no `TESTE_COM_PESSOAS` §10.9 — **W16: FEITO** (tarefa B; o prazo de 2 min no fechamento) |
| AC1 → dono da exportação (L1) | a cópia da engine pública com o `fflate` por CÓPIA e o `build-scripts-edge` (item 8 do `npm run publicar-engine`) | **ADIADO** (dono da exportação, ANTES de o Erick publicar a engine): o item 8 continua vermelho só na cópia (6 da CLI: 5 pelo `realpath` das junções — o `fflate` do kit fora da cópia — e o `build-scripts-edge`, cuja prévia serve só a raiz do workspace); no repositório tudo verde. Não bloqueia a F7 (a publicação da engine é passo do Erick — pergunta 6) — **W16: RESOLVIDO** (tarefa A: links físicos; run6 PRONTA) |
| L11 4 → arquiteto do editor | `e2e/support.ts` `startEditor` com o player em dia por padrão | **ADIADO** (muda todos os roteiros e pede rodar E12/E14/V08 de novo no Edge; o contorno do TESTE_COM_PESSOAS §9.8 vale) — **W16: APLICADO** (fechamento; E12/E14/V08 verdes no Edge) |
| I2 10 / I2 7 → dono do importador | `start.have` no protocolo do Worker; o `vba.ts` falhar alto sem o leitor de CFB | **ADIADOS** (otimização; o `cfb` sempre carrega desde o G9) — **W16: FEITOS** (tarefa D) |
| privacidade (W15) → dono da CLI | tirar a `origin` das faixas, tabelas e variáveis no `publishedProject` | **ADIADO** (muda o `project.json` dos 3 sites e a linha de base em `local/dist`; a varredura dos sites já dá classe A 0; o id da faixa já é o mesmo nome) — **W16: FEITO** (tarefa D) |
| D2 1b / S0 → arquiteto | a entrada pura `@novelo/deploy/browser` | **ADIADO** (sem consumidor: a D2 usa os módulos puros por caminho relativo) — **W16: APLICADO** (fechamento) |
| AC1 → Erick | as regras da F7 no `CLAUDE.md` e no `docs/DIRECAO.md` (PLANO_F7 §7) | **PERGUNTA** (o comportamento já está no código e nos testes) |
| T1 → Erick | ⌫ como padrão dos teclados novos | **PERGUNTA** (fica C) |
| PLANO_F7 §5 → Erick | as 15 perguntas | **PERGUNTA** — todas com o padrão (nota no topo do §5) |
| AC1 → Erick | o MANUAL da AC1 (d) | `docs/TESTE_COM_PESSOAS.md` §10 — **ABERTO** (manual) |
| AC1 → Erick (aviso) | o `npm run portatil` para se o Node.js do PC mudar de versão sem o `LICENSE` dela em `launcher/licenses/` | **AVISO** (de propósito; passo a passo no erro e no `docs/DEPENDENCIAS.md`) |
| L1 (privacidade) → autor | o 1º commit/push do repositório NOVO da engine | **MANUAL** (`docs/PUBLICAR_ENGINE.md` §7; depois do item 8 acima) — a cópia está PRONTA desde a W16 (tarefa A) |

### Pedidos da W15 — AC1 (dono da aceitação da F7, 22/10/2026)

Situação do que foi endereçado à AC1 e os pedidos NOVOS dela.

| De / para | Pedido | Situação |
|---|---|---|
| T1 → dono do `@novelo/assets` (3) | `clrChange.tolerance` no `color-ops.ts` | **FEITO pela AC1** (correção mínima — tabela "W15 — AC1") |
| T2 (novo) → arquiteto / AC1 | a parte `app` da U1 a 40 KB da meta | **MEDIDO de novo** no pacote NOVO: 2,46 MB (verde); a meta fica ≤ 2,5 MB — **pergunta ao Erick** (TESTE_COM_PESSOAS §10.8, 7) |
| privacidade (W15) → arquiteto / AC1 | portão GLOBAL na árvore exportada (`npm run publicar-engine`) | **RODADO pela AC1** (22/10, 04h34–04h52): checklist 1–4, 6, 7, 9 ok (5 manual); **8 VERMELHO na cópia** — 8 de 5.608 testes: 6 da CLI = a montagem por junções (o `fflate` do kit fora da cópia pelo `realpath`; com ele COPIADO, 54/54), 2 intermitentes conhecidos verdes de novo; o `build-scripts-edge` (prévia da CLI no Vite de desenvolvimento) ainda vermelho na cópia → **PEDIDO ao dono da exportação** (linha abaixo) — **W16: verde na cópia** (tarefa A, run6 PRONTA) |
| AC1 → **Erick** | regras novas do PLANO_F7 §7 ainda fora dos documentos dele: `CLAUDE.md` ("nunca publicar de verdade nem usar token real; nunca criar, ler ou usar a chave de assinatura — `--init-key`/`--release` são do Erick; token nunca em log, projeto, site, argumento ou ambiente de processo") e `docs/DIRECAO.md` ("publicar só com confirmação explícita mostrando o destino; tokens só do próprio usuário, guardados cifrados no PC dele; o site sai escondido dos buscadores por padrão") | **PERGUNTA** (só o Erick altera; o comportamento já está no código e nos testes) |
| AC1 → **dono da exportação (L1, `tools/privacy/src/export.ts`)** | na cópia exportada, montar como CÓPIA (não junção) os pacotes de terceiros que a engine empacota no kit dos scripts (`fflate` — o que `packages/*/src` importa e o `engineDirs()` da CLI exige DENTRO da engine) e conferir de novo o `build-scripts-edge` (a prévia da CLI no Vite de desenvolvimento, que só serve a raiz do workspace); alternativa (muda o produto, pedido ao dono da CLI): o `engineDirs()` aceitar o `realpath` de cada pacote de `node_modules`. Caso: `npm run publicar-engine` de 22/10 — `bundle-security` 4 vermelhos na cópia, 0 com o `fflate` copiado (a cópia de `local/.cache/publicar-engine/2026-10-22/novelo` ficou com o `fflate` copiado — sonda; refeita sem ele em 22/10 09h26 — incidente na "W15 — fechamento da F7") | **ADIADO no fechamento da F7** (dono da exportação, antes de publicar a engine; não bloqueia a F7) — **RESOLVIDA na W16 (tarefa A)**: a montagem por links físicos põe o `realpath` de todo terceiro dentro da cópia; os 6 da CLI (o `build-scripts-edge` entre eles) verdes na cópia; run6 PRONTA |
| AC1 → **arquiteto de plantão da F7** | a entrada da F7 no `CHANGELOG.md` (como a da F6, no fechamento) e, na linha 16 do `docs/ROADMAP.md`, trocar o nome do arquivo de artes por "o PowerPoint de artes do SUB" (proposta do PLANO_F7 §7; a linha da F7 na "Situação por fase" a AC1 já atualizou) | a troca da linha 16 do ROADMAP **FEITA** na correção final da AC1 (W15); a entrada do `CHANGELOG.md` **FEITA no fechamento da F7** (W15) |
| AC1 → **Erick** | o MANUAL da AC1 (d) | `docs/TESTE_COM_PESSOAS.md` §10 |
| AC1 (correção final) → **arquiteto de plantão** | `tools/privacy/src/notices.ts` (avisos de licença no build) é importado por caminho relativo pelo `launcher/package.ts` e pelos `vite.config.ts` do editor e do player: exportar um subcaminho `@novelo/privacy/notices` (sem o barril, que lê `local/`) ou mover o módulo para um pacote de build compartilhado, e trocar os 3 imports | **ADIADO no fechamento da F7** (ciclo no workspace — "Pedidos da W15 — fechamento da F7") — **W16: APLICADO** (`@novelo/assets/notices`) |
| AC1 (correção final) → **dono do editor** | medir e atacar o "~4 s sem responder" no começo do Publicar de projeto grande (JANTAR, 1.042 slides: salvar/comparar antes da janela mostrar os passos — revisão de produto da AC1, `build-capture/jantar-timeline.json`) | **ADIADO no fechamento da F7** (próxima fase do editor; já conhecido em `TESTE_COM_PESSOAS` §10.9) — **W16: FEITO** (tarefa B) |
| AC1 (correção final) → **Erick** | ao atualizar o Node.js do PC: o `npm run portatil` passa a FALHAR até o `LICENSE` da versão nova entrar em `packages/editor/launcher/licenses/` (o passo a passo sai no erro; registro em `docs/DEPENDENCIAS.md`) | **AVISO** (de propósito: o pacote nunca sai sem o aviso) |


### Pedidos da W15 — privacidade (dono da limpeza de privacidade — L1, 22/10/2026)

| Para | Pedido | Situação |
|---|---|---|
| dono da CLI (B1/T1) — opcional | o `project.json` publicado leva a `origin` de importação das faixas (`Data/Musicas/<faixa>`), tabelas e variáveis: tirar no `publishedProject` (`for (const t of p.tracks) delete t.origin;` e o mesmo em `p.tables` e `p.variables`) — o player não lê; muda o `project.json` dos 3 sites (nova linha de base em `local/dist`) | **APLICADO na W16** (tarefa D: `CLI_CONFIG.publish.catalogOrigin`) |
| arquiteto de plantão / AC1 | portão GLOBAL na árvore exportada (checklist 8): `npm run publicar-engine` com a máquina livre | **RODADO pela AC1** (22/10): item 8 VERMELHO na cópia por causa da montagem por junções (o `fflate` fora da cópia) — pedido NOVO ao dono da exportação em "Pedidos da W15 — AC1" — **W16: PRONTA** (tarefa A, run6) |
| autor | 1º commit/push do repositório NOVO (`docs/PUBLICAR_ENGINE.md` §7); o próximo zip portátil passa pelo `cli.ts scan <zip>` antes de sair | MANUAL |

### Pedidos da W15 — T2 (arquiteto do editor da F7, 21/10/2026)

Situação de cada pendência que a W15 deu à T2 (seções "Pedidos da W14" e "Pedidos da W13 — fechamento da F6") e os
pedidos NOVOS da T2 (caminhos de outro dono nesta onda).

| De | Pedido | Situação |
|---|---|---|
| D2 2 / G6 | "Publicar ▾" na faixa + Arquivo › Contas de publicação | **FEITO** (T2) — tabela "W15 — T2" |
| S0 2 / G8 | limites do E13 para `@novelo/deploy/limits` + `'deploy'` em `EDITOR_SOURCE_PACKAGES` | **FEITO** (T2; também `'importer'`) |
| I2 9 / G10 | `import.reimport` na faixa ou no Acesso Rápido | **FEITO** (T2; na correção final saiu de Jogo › Projeto para o Acesso Rápido, só "em migração" — a coluna nova encolhia a aba Jogo) |
| I2 6 | imports por `@novelo/importer/core` | **FEITO** (T2; + `sideEffects` no importador) |
| A1 3 | `src/art-swap/zip-core.ts` por `@novelo/importer/core` | **FEITO pela T1** na mesma onda (o pedido da T2 era este: (dona de `src/art-swap/**` nesta onda) ou ao arquiteto depois dela: a linha 14 vira `import { blobByteSource, ZipReader } from '@novelo/importer/core';` (o `core.ts` reexporta os dois) e o comentário das linhas 7–9 sai; teste: `art-swap-*`) |
| L01 1 / L11 2 | `dev/import-route.ts` com `ENGINE_ACCEPT` | **FEITO** (T2; `PENDING` do `f6-guard-sweep` vazio) — a linha do `format/test/f6-close.test.ts` (da T1) pode sair |
| L01 8 | ECONNRESET do `import-app` | **FEITO** (T2; `test/import-support.test.ts`) |
| U1 (W14, 2ª passada) | "só monta aberta" no `dialog.tsx`; a ligação volta a 1 linha | **FEITO** (T2) |
| D1 4 · D1 10 · D2 4 · B1 3 | `testTimeout`; docs da versão publicada; `Content-Type` no "no ar" falso; "O token da Cloudflare" | **FEITOS** (T2) |
| S0 (restante) | ponto `*.backstage.tsx`; devDeps do importador; projeto `importer-e2e` | ponto e devDeps **FEITOS** (T2); `importer-e2e` **APLICADO no fechamento da F7** (W15, 22/10). O pedido era: aplicar JUNTOS (1) `packages/importer/vitest.e2e.config.ts` (texto em `local/.cache/w15/T2/importer-e2e.vitest.e2e.config.ts`), (2) `exclude: ['test/e2e-*.test.ts', '**/node_modules/**']` no `packages/importer/vitest.config.ts` e (3) `'packages/importer/vitest.e2e.config.ts',` no `vitest.config.ts` da raiz (o `scripts/gate.ts` inclui `importer-e2e` sozinho quando o arquivo existe — só o arquivo do pacote quebraria o portão). Conferido com uma configuração equivalente em `local/.cache/w15/T2/importer-e2e/` (27 arquivos × 1) |
| L11 3 (D2) | registrar o passo 0 do `preparePublish`; conferir as janelas EMPILHADAS | **FEITOS** (T2; registro na seção D2 do `editor/CONTRACT.md`; janelas: `useReturnFocus` + Edge 4b) |
| T1 → T2 1 e 2 (G13 no editor) | `unusedAssets` com `withDerivationSources`; `derivationOf` pelo `derivedFrom` | **FEITOS** (T2; `test/derivation-use.test.ts`); decisão: a troca de arte (`replace`) não é derivação para o Redefinir/Restaurar |
| T1 (opcional, produto) | ⌫ como padrão dos teclados novos | **fica C** (padrão de antes) até o Erick responder — nenhum teste da T2 muda |
| I2 10 (à I1) | `file` como bytes UTF-8 transferidos; `start.have` | `file` **FEITO** (T2); `start.have` e o I2 7 continuam pendências (otimização) |
| T2 (novo) | parte `app` da U1 com 2,46 MB (meta ≤ 2,5 MB; W14: 2,10 MB — o crescimento é do editor na F6; a W15 soma ~5 KB gzip) | **PEDIDO ao arquiteto de plantão / AC1**: rever a meta ou cortar peso no editor do pacote ANTES da próxima fase que crescer o editor (o `e2e/F7-U1-update.ts` está verde hoje, com 40 KB de folga) · **AC1 (22/10)**: medido de novo no pacote NOVO, 2,46 MB, verde; meta mantida — pergunta ao Erick (TESTE_COM_PESSOAS §10.8, 7) |
| L11 4 | `e2e/support.ts` `startEditor` com o player em dia por padrão | **ADIADO** (T2): muda TODOS os roteiros e pede rodar E12/E14/V08 de novo no Edge — fora desta onda; contorno de sempre (TESTE_COM_PESSOAS §9.8) |

### Pedidos da W15 — T1 (arquiteto do formato + dono de cli/runtime/player, 21/10/2026)

Situação do que a W15 deu à T1 (seções "Pedidos da W13 — fechamento da F6", "Pedidos da W13 onda 2" e "Pedidos da
W14" — o que foi ENCAMINHADO ao "AC1 do formato", ao dono do player ou à R1) e os pedidos NOVOS da T1 (caminhos de
outro dono nesta onda).

| De | Pedido | Situação |
|---|---|---|
| W14 G4 / R1 4 | `BuildManifest.projectSha256` + a conferência no `versionMismatch` | **FEITO** (T1) — tabela "W15 — T1"; e também na abertura do player |
| W14 B1 3 (formato) | FORMATO §12/§4 e o comentário de `types/build.ts`: pedaço `<seção>.<n>.<hash8>.json`, `game/retained.json`, o publicado sem `import` e sem a origem do slide, `publish.json` fora do formato | **FEITO** (T1: o comentário de `types/build.ts` e FORMATO §4 e §12) |
| W14 G13 / M1 4 + 5 / A1 4 | `AssetEntry.derivedFrom` + regra de USO; `clrChange.tolerance` | **FEITO** no formato, na CLI e nas pastas da T1 no editor; **falta** o que cai em caminhos de outro dono (pedidos 1–3 abaixo) |
| L07 3 | `left`/`slice` (o ⌫ do Teclado de senha) | **FEITO** (formato + runtime + o formulário: "Tecla de apagar") |
| L04-A 4 / L11 (formato) | `ModuleDecl.id` de script no formato | **FEITO** como AVISO da integridade + a mesma regra/frases na CLI (o esquema não muda: um ID ruim continua abrindo no editor para renomear) |
| L11 6 (player) | "Continuar" depois de Carregar | **FEITO** no runtime (FORMATO §10.1), com o roteiro no Edge |
| fechamento da F6 (varredura) | `version-recovery.ts` com `ENGINE_ACCEPT` | **FEITO**; o `PENDING` do `f6-close` VAZIO (o `import-route` saiu com a T2) |
| W13 onda 2 (plantão, registrado à R1) | `e2e-f7-version` (c) `file://` frágil aos 2.000 ms | **FEITO** (medido da presença do aviso) |
| T2 1 (A1 3) | `src/art-swap/zip-core.ts` por `@novelo/importer/core` | **FEITO** (T1; o pedaço do build igual, mesmo hash) |
| **T1 → T2 / arquiteto do editor** 1 | `editor/src/doc/commands/assets.ts` (`unusedAssets`, ~l. 222): `withDerivationSources(used, doc.project.assets);` depois do laço dos textos de `external` (+ o import) | **ATENDIDO pela T2** (tabela "W15 — T2"; `test/derivation-use.test.ts`). O pedido: a regra de USO do G13 — antes, "Limpar mídia não usada" apagava a ORIGINAL de uma derivada usada e o Restaurar responde "A imagem original não está mais no projeto". Caso: original citada só pelo `derivedFrom` de uma derivada que está num slide → fora de `unusedAssets`. A troca de artes sem "Manter as antigas" não é afetada (não grava o campo) |
| **T1 → T2 / arquiteto do editor** 2 | `editor/src/doc/commands/image-tools.ts` (`derivationOf`): sem a origem-contorno, ler `{ op, source }` do `derivedFrom` (`removeBackground`/`transparentColor`); decidir se o Redefinir Imagem (`format.ts`, G11) volta também de uma troca `replace` | **ATENDIDO pela T2** (decisão dela: a troca `replace` NÃO é derivação para o Redefinir/Restaurar — FORMATO §6.3 registra). O pedido: hoje todo `derivedFrom` gravado pelo editor vem com a origem-contorno (e a abertura migra os antigos), então nada quebra; o pedido é para o campo ser a fonte da verdade. Caso: asset só com `derivedFrom: { op: 'removeBackground' }` → Restaurar volta |
| **T1 → dono do `@novelo/assets` (arquiteto de plantão)** 3 | `assets/src/color-ops.ts`, `case 'clrChange'`: `const tol = op.tolerance !== undefined ? Math.round(op.tolerance * 255) : (opts.clrChangeTolerance ?? clrChangeToleranceFor(undefined));` + 1 caso no teste do pacote (`tolerance: 0.1` = 26 por canal: pega Δ 26 e não Δ 27) | **FEITO pela AC1** (22/10, correção mínima: `assets/src/color-ops.ts` + 1 caso no `color-ops.test.ts` — tabela "W15 — AC1"). Antes: PEDIDO — sem isso um `clrChange` com `tolerance` publicava com a tolerância do formato de origem (nenhum produtor grava o campo hoje: FORMATO §6.1) |
| T1 (opcional, produto) | ⌫ como padrão dos teclados novos (`createKeypad`, 1 linha) + `test/components-framework.test.ts` e `e2e/L07-components.ts` (T2) | **PERGUNTA ao Erick** (a T2 manteve C até a resposta) — padrão até lá: C (o de antes) |

### Pedidos da W13 — fechamento da F6 (arquiteto da F6 de plantão, 21/10/2026)

Os pedidos da L11 (`local/.cache/w13/L11.{impl,finalfix}.json` e a seção "Pedidos" da L11 no `editor/CONTRACT.md`), os
que a onda 2 deixou "para o fechamento" e os que a varredura nova achou, conferidos no código. Etiquetas de sempre:
**APLICADO**, **ATENDIDO**, **RATIFICADO**, **ENCAMINHADO** (vai com o dono — a F7 recebe no PLANO_F7 §2.2 ou na
tarefa dela), **ADIADO** (com motivo), **RECUSADO** (com motivo). Sem tarefa da F6 aberta, tudo o que sobra vai para
a F7 (dona ativa do editor/player nesta rodada) ou para o Erick (manual).

| De | Pedido | Situação |
|---|---|---|
| L11 1 | registrar a guarda → `accept`, as decisões 2 e 8 e as mudanças fora do dono (inclusive as da correção final); a linha da guarda do `format/CONTRACT.md` (~209); PLANO_F6 §0/§2, ROADMAP (critério do amigo ABERTO) e CHANGELOG | **APLICADO** (tabela "W13 — F6: fechamento"; `format/CONTRACT.md` linhas da guarda e "Fechamento da F6"; PLANO_F6 §0 "Fechamento" e §2; ROADMAP; CHANGELOG) |
| L11 decisão 2 | HUD de exemplo do "Novela visual" DESLIGADO (`NOVELA_VISUAL_HUD = false`; o PLANO_F6 pedia ligar com a guarda em `accept`) | **RATIFICADO** (o defeito da 1ª variável foi corrigido na correção final; fica o motivo de produto: placar e barra por cima de TODA fala de uma novela visual) — **pergunta ao Erick** (TESTE_COM_PESSOAS §9.7, 1; padrão: desligado; ligar = a constante + `node packages/editor/templates/generate.ts`) |
| L11 decisão 8 | o `L11-heli.ts` passa o player EM DIA (`resolvePlayerDist`); `packages/player/dist` reconstruído (artefato fora do git) | **RATIFICADO** |
| L11 2 / L01 1 (onda 1) | `editor/dev/import-route.ts` com `ENGINE_ACCEPT` (no lugar de `{ f5: 'accept' }` e da chamada sem opção) | **ENCAMINHADO à I2 (F7)** — arquivo da W12, não editado; continua no `PENDING` das DUAS varreduras (`editor/test/f6-guard-sweep.test.ts` e o novo `format/test/f6-close.test.ts`); com o padrão em `accept` nada quebra até a troca |
| varredura nova (fechamento) | `runtime/src/dom/version-recovery.ts:521` — `assertValidProject(pj)` SEM opção (a releitura da versão nova publicada, R1) | **ENCAMINHADO à R1 (F7)** — arquivo da W12, não editado; trocar por `assertValidProject(pj, ENGINE_ACCEPT)` (com o padrão em `accept` já aceita a F6: o caso é a PRÓXIMA fase que mudar o padrão); no `PENDING` do `format/test/f6-close.test.ts` |
| varredura nova (fechamento) | `tools/fidelity/src/run.ts` sem a constante | **APLICADO** (tabela de mudanças; `fidelity` 44/44) |
| L11 3 (D2) | registrar no CONTRACT da D2 o passo 0 do `preparePublish` (a confiança — feito pela L11 em `src/publish/flow.ts`, arquivo da D2); conferir as janelas EMPILHADAS (Contas de publicação… por cima do Publicar): com a pergunta de confiança por cima, a do Publicar ficava `aria-hidden` depois de a de cima fechar (o tabster do Fluent não devolveu — a L11 contornou tirando o Publicar da frente durante a pergunta); opcional: a mesma conferência da confiança no servidor | a mudança **RATIFICADA** (tabela de mudanças) · o registro e a conferência das janelas empilhadas **ENCAMINHADOS à D2 (F7)** · a conferência no servidor **ADIADA** (a confiança mora no navegador, como a do `dev/scripts-route.ts`; o empacotador é seguro — nada roda no Node) |
| L11 4 | `e2e/support.ts` `startEditor` com o player EM DIA por padrão (`resolvePlayerDist`) | **ENCAMINHADO ao arquiteto do editor da F7** (mudar o padrão de TODOS os roteiros pede rodar de novo E12/E14/V08 no Edge — fora do fechamento; o `npm run editor` e os roteiros da L11 já usam o player em dia; contorno registrado: `npm run build -w @novelo/player` depois de mudar o player — TESTE_COM_PESSOAS §9.8) — **W16: APLICADO** (fechamento; E12/E14/V08 verdes no Edge) |
| L11 5 | formatar o `packages/importer/CONTRACT.md` (Prettier; o `npm run gate -- importer` acusava só ele) | **APLICADO** (o importador não tem tarefa ativa; só espaços das tabelas — nenhuma palavra mudou, conferido palavra a palavra contra a cópia de antes em `local/.cache/w13/CLOSE-f6/`; a linha "4. … 5. …" das respostas da W14 virou duas para o Prettier não renumerar as respostas 6 e 7; o `npm run lint` não olha `.md`) |
| L11 6 (player) | Carregar um slot deve ATUALIZAR o autosave (ou o "Continuar" preferir o save carregado por último): recarregando a página logo depois de Pausa › Carregar, "Continuar" volta ao automático de ANTES (medido: carregado jogo.s7/Placar 2 → "Continuar" → jogo.s9/Placar 3) | **ENCAMINHADO ao dono do player** (F2/F3, sem tarefa ativa — candidato à próxima tarefa do player na F7, junto da R1): não é da F6 (nada da lógica no save) e mexe na regra de saves/autosave (DECISOES #9) — conhecido no TESTE_COM_PESSOAS §9.8 até lá |
| L11 (formato) / L04-A 4 / L07 3 / W14 G4, G13 | `ModuleDecl.id` de script no validador; `left(s, n)`/`slice` (o ⌫ do Teclado de senha); `BuildManifest.projectSha256` (G4); `AssetEntry.derivedFrom` (G13) | **ENCAMINHADOS ao AC1 da F7** (a próxima abertura do formato; a F6 fecha sem mudar o formato além da guarda) |
| W14 G16 | perfis dos jogos para `local/profiles/` | **ATENDIDO** pela L11 (PASSO 0 na hora; tabela de mudanças) — PLANO_F7 §2.2 atualizado |
| S0 6 (`deploy/CONTRACT.md`) e importador 7 (`importer/CONTRACT.md`) | o portão GLOBAL com os pacotes novos da F7, "no fechamento da W13" | **ATENDIDO** (portão global deste fechamento, acima: verde, com `@novelo/deploy`, `tools/privacy`, o importador em Worker e os arquivos da F7 dentro) |
| L11 (conferências sem dono ativo) | o (c) da L09 (5 de 30 cliques > 100 ms — o palco espera as imagens; perfilar no trace); dois slides SEGUIDOS com o mesmo minigame de script que falhou sem rede (L04-B); `runtime/test/e2e-logic.test.ts` (d) — o 1º toque emulado de um contexto novo (~1 de 7); `test/doc-performance.test.ts` e o `selection-pane` do E07 frágeis sob carga; os tempos da L06 na prévia (1 amostra fora dos ±50 ms com o Vitest ao lado); `fidelity-e2e` `e2e-fixture` (fade de 100 ms visto como corte); o embrulho `takeErrorPosition` da prévia (pode sair — o runtime dá a linha); o mapa de código no `bundleScript` (L10 Pedido 2); a faixa de aviso por cima do mapa (L09 Pedido 1); a varredura de privacidade dos sites (classe A `file` em palavras do conteúdo — L1/AC1) | **REGISTRADOS** (nenhum bloqueia o critério; cada um com o caso no `CONTRACT.md` da tarefa de origem) — os do editor vão para o arquiteto do editor da F7; o `e2e-logic` (d) é conferido no Android de verdade (TESTE_COM_PESSOAS §9.4, 3) — **W16**: o (c) da L09 melhorado (pré-carga, tarefa D), o L04-B corrigido e o 1º toque explicado e o roteiro robusto (tarefa C) |
| L11 (manual) | T0 e teste com pessoas (TESTE_COM_PESSOAS §9), Android de verdade, o roteiro do VS Code da L10 (e), a migração do JANTAR dele (pergunta 12) e, se quiser, a reforma à mão (`node packages/editor/e2e/L11-jantar.ts --after <pasta>`) | **ENCAMINHADOS ao Erick** (`local/RELATORIO_F6.md`) — sem as pessoas, o critério do amigo fica ABERTO no ROADMAP |
| arquiteto da F6 → F7 | a linha da F7 na "Situação por fase" do ROADMAP ainda diz "não começada" (a F7 está em andamento desde a W12/W14) | **ENCAMINHADO ao arquiteto de plantão da F7** (a linha é dele; a da F6 foi atualizada) |

### Pedidos da W14 — ganchos da F7 (arquiteto de plantão da F7, 19/10/2026)

Classificação de cada pedido (o trecho exato dos ADIADOS está no `docs/PLANO_F7.md` §2.2, pela etiqueta G#).

| De | Pedido | Situação |
|---|---|---|
| R1 (runtime) | 1 barril · 2 `game.ts` · 3 `game-runtime.ts` · 4 `projectSha256` | 1 **APLICADO** · 2 e 3 **FEITOS pela L02** (dona; G1/G2 no código às 09h40 — conferido na 2ª passada: `dom-f7-version.test.ts` 28/28, 13h2x) · 4 **ADIADO** G4 (formato + L04-A) |
| R1 (player) | 1 `app.ts` · 2 `main.ts` · 3 `index.html` · 4 registro | 1 **ADIADO** G3 (L04-B) · 2 e 3 aplicados pela L04-A · 4 **REGISTRADO** |
| U1 | 1 rota · 2 pacote · 3 ligação (4 arquivos) · 4 `@novelo/privacy` · 5 achados classe A · 6 docs | 1–4 **APLICADOS** (3: na 2ª passada a ligação da sobreposição só MONTA a janela das notas aberta — pedido de volta à U1/arquiteto do editor para levar isso ao `dialog.tsx`; o roteiro `F7-U1-update` largou o plugin `activate-ui` na 3ª passada) · 5 **PERGUNTA** ao Erick · 6 **APLICADO** |
| I2 | 1 rota · 2 sobreposição · 3 comandos · 4 Backstage · 5 `vite.config.ts` · 6 `@novelo/importer` · 7/10 importador · 8 docs · 9 faixa | 1–4 **APLICADOS** · 5 **ADIADO** G9 · 6 parte do arquiteto aplicada, a troca de imports = **pendência da I2** · 7/10 **pendências da I1** · 8 **APLICADO** · 9 **ADIADO** G10 |
| M1 | 1 4 arquivos · 3 faixa · 4/5 formato · 6 docs · 7 `format.ts` · 8 `App.tsx` | 1 **APLICADO** (o `e14-integration` não precisou mudar) · 3 `.ribbon.tsx` **APLICADO**, `tabs.ts` **ADIADO** G5 · 4/5 **ADIADOS** G13 · 6 **APLICADO** · 7 **ADIADO** G11 · 8 **ADIADO** G12 |
| A1 | 1 3 arquivos · 2 faixa · 3 `@novelo/importer` · 4 formato · 5 docs · 6 SVG | 1 **APLICADO** · 2 **ADIADO** G5 · 3 parte do arquiteto aplicada, `zip-core.ts` = **pendência da A1** · 4 **ADIADO** G13 · 5 e 6 **APLICADOS** |
| L1 | 1 perfis para `local/` · 2 junção/lock · 3 `publicar-engine` · 4 replacer do build · 5 donos · 6 autor | 1 **ADIADO** G16 (fechamento da W13) · 2 e 3 **APLICADOS** · 4 **ADIADO** G14 (L04-A) · 5 dos donos · 6 **PERGUNTA** ao Erick |
| D1 | 1 barril · 2/11 ratificar · 3 pureza · 4 timeout · 5 registro · 9 redator · 10 docs da F7 | 1, 3, 9 **APLICADOS** · 2/11 **RATIFICADOS** · 4 não aplicado (opcional) · 5 **REGISTRADO** · 10 **pendência** (F7_DESENHO e a seção D1 do PLANO_F7 ficaram fora desta passada) |
| B1 | 1 barril da CLI · 2 `@novelo/deploy` · 3 formato · 4 testes reais do D1 · 5 ffmpeg · 9 registro | 1, 2 **APLICADOS** · 3 **ADIADO** (formato) · 4 **APLICADO** (D1 fechado; 11/11) · 5 **pendência** (dono do `@novelo/assets`) · 9 **REGISTRADO** |
| D2 | 1a despachante · 1b `@novelo/deploy` · 2 faixa/Backstage · 3 `cover.ts` · 4 `fake-live.ts` · 5 docs | 1a **APLICADO** (a parte da D2 — `DEPLOY_API` = `${DEV_API}/deploy` e sem o repasse no `publish-route.ts` — **FEITA pela D2**, G7; `deploy-route.test.ts` verde na 2ª passada) · 1b **APLICADO** (+ `./redact`; `./browser` não) · 2 **ADIADO** G6 · 3 **ADIADO** G15 · 4 **pendência do D1** · 5 **APLICADO** |
| L01 → F7 | 1 `import-route` `ENGINE_ACCEPT` · 2 `release.ts` · 3 despachante · 8 `import-app` | 2 e 3 **APLICADOS** · 1 e 8 **pendências da I2** |
| U1 (a) — meta da parte `app` (3ª passada) | com os ganchos ligados a parte `app` tem **2,21 MB** (meta do PLANO_F7 U1 (a): "só o editor mudado baixa ≤ 2 MB"; 18/10, sem os ganchos: 1,72 MB) — rever a meta ou cortar peso? | **RESOLVIDA (19/10, arquiteto):** meta ≤ 2,5 MB + servidor do portátil sem JSDoc (`comments: { legal: true, annotation: true, jsdoc: false }` nos dois builds do servidor) → 2,10 MB; `e2e/F7-U1-update.ts` todo verde no Edge; registrada nas "Decisões menores" do `docs/DECISOES.md`. Antes: Proposta: meta ≤ 2,5 MB + servidor do portátil sem JSDoc (−118 KB → 2,10 MB). Cortar só o servidor não chega a 2 MB (minificado inteiro: 2,003 MB) e a F6 ainda soma o CodeMirror (~129 KB). Números na "W14 — 3ª passada" acima |
| S0 (pendências próprias) | despachante, guarda, redator, teste de contrato, rotas no portátil, dependências, junção, `./core`, script | **FEITOS**; ficam: ponto `*.backstage.tsx` (consumidor só na D2 ativa), limites do E13 para `@novelo/deploy/limits` (G8, D2), `importer-e2e` e devDeps do importador, portão GLOBAL (fechamento da W13) |

### Pedidos da W13 onda 2 — decisões do arquiteto da F6 de plantão (fim da onda 2 da F6, 21/10/2026)

Os pedidos dos resultados finais da onda 2 (L04-B, L07, L08, L09, L10 — `local/.cache/w13/*.finalfix.json`) e das
seções "Pedidos" dos `CONTRACT.md`, conferidos no código. Etiquetas de sempre (onda 1): **APLICADO**, **ATENDIDO**,
**RATIFICADO**, **ENCAMINHADO** (vai com o dono — a L11 recebe na "Entrada da L11" do PLANO_F6 §2), **ADIADO** (com
motivo), **RECUSADO** (com motivo).

| De | Pedido | Situação |
|---|---|---|
| L04-B 1 | regra do service worker para `game/scripts/*.js` + `SW_SERVES_PROJECT_SCRIPTS = true` + o (f) do Edge exigindo o minigame | **APLICADO** (tabela de mudanças); o critério "major 2" da L04-B FECHA: reabrir sem rede joga o minigame no site construído |
| L04-B 2 | V08 (4): o toque na transição de entrada não vale para o slide novo | **APLICADO** (`processInput` + `Gesture.startView`; o caso falhava antes do conserto) — a V08 (4) passa de ENCAMINHADO a DECIDIDO E FEITO |
| L04-B 3 | registrar `PlayerDeps.scriptRetryMs`, o 3º parâmetro de `PlayerScreens.challenge`, `CARD_*_TEXT`/`OFFLINE_DONE_*_TEXT`/`SW_SERVES_PROJECT_SCRIPTS`/`isNetworkImportError` e o resto da L04-B (ARQUITETURA §7, este arquivo, PLANO_F6) | **APLICADO** ("Registro das APIs da onda 2" acima; ARQUITETURA §7 — a linha da R1 deixa de dizer "espera a L04-B"); o pedido da L00 à L04 (`format/CONTRACT.md`: "Baixar capítulo" com `collectDynamicAssetIds` e o `plan.ts` com o `setImage` das Regras do Capítulo) **ATENDIDO** pela L04-B |
| L04-B (opcional) | um `GameEvent` antes de montar o slide novo, ou o `reloadScripts` sem reentrar quando o slide da tela mostra o CARTÃO (o 2º de dois slides seguidos com o mesmo minigame que falhou) | **ADIADO** (limite documentado e raro: dois slides SEGUIDOS com o MESMO minigame que falhou sem rede; sair e voltar resolve) — candidato à L11 se o roteiro do Heli tropeçar nele |
| L04-B 4 | "Jogar no Celular" com os scripts do projeto (`scripts` no manifesto sintetizado da `preview-route.ts`) | **ENCAMINHADO à L11** (a L10 fechou sem isso; a prévia da CLI já joga; é 1 trecho do `dev/preview-route.ts`, arquivo do arquiteto do editor — a L11 pode pedir com o caso do Heli no Android) |
| L04-B 5 | L11: o Android de verdade com um minigame de script; o roteiro do Heli a partir do `build-scripts-play-edge.test.ts` (`prepareLogic`) | **ENCAMINHADO à L11** (manual com o Erick) |
| L07 1 | runtime honrar `SaveAction.label` | **APLICADO** (tabela de mudanças); o `slotShowsPlace` do `e2e/L07-components.ts` deixa de ser pendência (rodado abaixo) |
| L07 2 | `game.choices` sem seleção e sem escolhas → o formulário da Escolha | **APLICADO** (dono L06 encerrado; `test/f6-oncall.test.ts`) |
| L07 3 | função de texto `left(s, n)`/`slice` na linguagem de expressões (o ⌫ de um dígito do teclado) | **ADIADO** para a próxima abertura do formato (junto com G4/G13 — o formato continua congelado enquanto a F7 roda; uma função embutida vale também para as fórmulas de animação, `anim`, e precisaria da guarda da F6 e da implementação no `createEvalContext` no mesmo passo). Contorno da L07 em uso: "C" limpa tudo |
| L07 4 | `app-window.test.tsx` sem comando planejado | **ATENDIDO** (verde desde 21/10 09h05) |
| L08 1 | o HUD sem o véu da pausa (BLOQUEADOR) | **APLICADO** (com o desvio registrado na tabela de mudanças: regra a mais em vez de `:not(...)`) — a F6 pode publicar jogo com HUD; `e2e/L08-hud.ts` rodado abaixo |
| L08 2 | ponto de extensão na faixa do Slide Mestre (`MASTER_ENTRIES`) para a entrada "HUD do Capítulo (aparece em TODOS os slides)" sair do portal | **ADIADO** (o Slide Mestre é da V05/F5, encerrada; a entrada da L08 por portal funciona e é testada — `MasterHudEntry`); volta quando alguém mexer na janela do Slide Mestre |
| L08 3 | Inserir Contador/Rótulo de Variável no Slide Mestre (o (k) literal) | **ADIADO** (idem; o (k) passa pelo "Criar layout a partir da seleção…" e o vigia da L08 oferece "Mover para o HUD" em qualquer caminho) |
| L08 5 | `slide.new` com o HUD ativo: depois do último slide da história | **APLICADO** (`newSlidePlace` com a regra `slideAfterForNew`; o vigia da L08 continua para o "Slide com o layout" da V05) |
| L08 6 | o `dblclick` nativo do palco (`canvas/layers/text.tsx`, E09) ignorar alvos com `CANVAS_INTERACTIVE_ATTR` | **ADIADO** (o contorno de CAPTURA da L08 em `canvas/layers/hud.tsx` cobre os DOIS ouvintes — o do texto (E09) e o do Rótulo de Variável (L07) —; mexer só na origem não tiraria o contorno) |
| L08 (anotado) | `test/doc-performance.test.ts` "aviso de links relativos… Ctrl+M" (cpu 62 > 50 ms com 199 arquivos em paralelo; sozinho 6/6) | **REGISTRADO** (frágil só sob carga; no portão global abaixo) |
| plantão (achado no portão) | `runtime/test/e2e-logic.test.ts` (d) no Edge: o 1º toque no botão do HUD 100 ms depois de o slide aparecer às vezes não conta (`:252`, `Placar` 0) e o 2º toque na "Dica" às vezes não repete o hover (`:293`) | **REGISTRADO e ENCAMINHADO à L11** (frágil PRÉ-EXISTENTE: A/B com as mudanças deste plantão desligadas, 2 de 14 rodadas vermelhas; com elas, 2 de 10 — SÓ no Android, sempre o 1º toque do contexto). Descartado: "o toque cai antes do fim da entrada" (esperar `slideTime() > 0` antes de tocar NÃO mudou nada — desfeito). Hipótese que fica: o 1º toque emulado de um contexto novo do Edge. A L11 confere no Android de verdade (o "+1" do placar no HUD é o critério (a)) e com um contador de `pointerdown`/`click` no harness |
| plantão (achado no portão) | `player/test/e2e-f7-version.test.ts` (c) — a mensagem do `file://` não visível aos 2.000 ms (1 de 4 rodadas; verde no portão global) | **REGISTRADO à R1** (F7, arquivo da W12 — não editado); nada do bloco estático/`index.html` mudou neste plantão |
| L08 (anotado) | a varredura `doc-contract` acusar `doc/commands/components.ts` "atribui .objects/.children" | conferido no portão global abaixo (`doc-contract` verde) — **sem ação** |
| L09 1 | a faixa de aviso do arquivo (`file-banner`) por cima do topo do mapa a 1366 × 768 | **ADIADO** (opcional; contorno: fechar com OK — o roteiro faz) |
| L09 2 | `app-window.test.tsx` sem comando planejado | **ATENDIDO** (o mesmo da L07 4) |
| L09 3 | guarda por ESCOPO nos modos de exibição de tarefa | **APLICADO** em parte: os atalhos de escopo `slides`/`canvas`/`textEdit` não rodam num modo de tarefa (`shortcuts.ts`); o "foco não vai para `canvas`" fica no MODO (o `MapView` desfaz na hora — a regra geral no `setView` do store mudaria o foco de todo comando que muda de modo e foco juntos); o filtro da L09 (`mapKeyVerdict`) continua para os comandos de escopo `app` que agem na seleção |
| L09 4 | Exibir › Zoom e o zoom da barra de status mexerem no MODO ATIVO (`ViewModeDef.zoom`) | **ADIADO** (o contorno da L09 — a mudança de zoom do palco com o mapa aberto volta atrás e vira o gesto no mapa — funciona e é conferido pelo `e2e/L09-map.ts`); volta quando houver um 2º modo de tarefa |
| L09 5 (opcional) | não pintar a área do Normal por baixo de um modo de tarefa | **APLICADO** (`app/view-modes.overlay.tsx`, `NORMAL_AREA_COVERED_CSS`: miniaturas, palco e painel de tarefas com `visibility: hidden` enquanto o modo os cobre — no DOM e em dia, sem pintura, foco nem toque); medido: os quadros lentos do SUB sumiram (clique frio, faixa/palco montado: máx. 232 → 37 ms), (b) igual (CPU p95 10,7 → 10,6 ms arrastando; 10,3 → 12,7 com o jogo inteiro à vista, ≤ 20) — mas o (c) não fecha só com isso (linha abaixo) |
| L09 / plantão | remedir o (c) da L09 com a máquina/placa de vídeo livres | **FEITO** (21/10, 12h16 e 12h21; `node packages/editor/e2e/L09-map.ts --skip-weight`, carga 8–35 %, NENHUM outro agente; logs `local/.cache/w13/ONCALL2/e2e-L09-map{,-2}.log`): com a máquina LIVRE o (c) continua vermelho — **antes da cobertura 6 de 30 cliques > 100 ms, depois 5 de 30** (SUB 1, Salve 2, JANTAR 2; seleção no documento sempre 2–12 ms). NÃO é a máquina: os longos são (1) o palco só mostrar o slide com as imagens PRONTAS (`stageVisible` 136–489 ms com a faixa em 20–35 ms — a mesma espera existiria clicando na miniatura no Normal; hipótese a conferir) e (2) 1 quadro lento por passada no JANTAR/Salve (136–238 ms). (a) SUB 589 / Salve 396 / JANTAR 403 ms, (d), (f), (g), (h) e o resto do roteiro verdes. **ENCAMINHADO à L11** (perfil do quadro lento no trace do Edge — JANTAR `cap1.s766` frio, `cap1.s768` quente — e decidir se o critério conta o palco "montado" ou "com as imagens") |
| L10 1 | ratificar os desvios (`src/verify/{protocol,engine,runner}.ts`, `test/dev-server-f6.test.ts`, `test/app-window.test.tsx`) | **RATIFICADOS** (a mensagem `options` era o Pedido 2 da L03 encaminhado à L10 pelo plantão da onda 1; o exemplo VAZIO da rota virou a rota de verdade, como o arquivo já previa; o caso do planejado roda quando houver um) |
| L10 2 | `bundleScript(…, { sourcemap })` ou um modo sem minificar para a prévia (a LINHA nos erros de scripts com import) | **ADIADO** para a L11/F7 (o empacotador seguro da L04-A confere a SAÍDA — `embeddedFileInOutput`, `importMetaUses` — e um mapa de código entra nessa conferência; não é 1 linha). Contorno: o arquivo sem a linha |
| L10 3 | o registro do erro do hospedeiro de módulos com `scriptErrorPosition` | **APLICADO** (tabela de mudanças; o embrulho da prévia — `takeErrorPosition` — pode sair quando a L10/L11 quiser) |
| L10 4 | o Publicar perguntar pela confiança antes de empacotar um projeto com scripts | **ENCAMINHADO à D2** (F7, dona de `src/publish/**`; o `trust.ts` exporta `isProjectTrusted`/`trustQuestionNeeded`/`requestTrustQuestion`); contorno: o empacotador seguro da L04-A (nada roda no Node) |
| L10 5 | um lugar para PAINÉIS ao lado do jogo nos `PREVIEW_HOOKS` | **ADIADO** (contorno da L10: encaixe à direita; o Console solto some com o Editor de Scripts encaixado) |
| L10 (manual) | o roteiro do VS Code (critério (e)) | **ENCAMINHADO ao Erick** (L11, manual) |
| W14 (PLANO_F7 §2.2) | G3 (trecho C, `player/src/app.ts`) | **ATENDIDO** pela L04-B (o trecho C inteiro; `version.test.ts` e `e2e-f7-version.test.ts` verdes) |
| W14 (PLANO_F7 §2.2) | G5, G9, G11, G12, G15 | **APLICADOS** na onda 1 (sem mudança) |
| W14 (PLANO_F7 §2.2) | G10 (opcional, `import.reimport` na faixa ou no Acesso Rápido) | **ADIADO** (opcional; o comando é da I2 e ela não pediu com o caso; a Reimportação continua pelo Backstage) |
| W14 (PLANO_F7 §2.2) | G14 (trecho F — `alt` de nome de arquivo) | **APLICADO** com a nova linha de base dos 3 sites (tabela de mudanças); o resto da classe A `file` da varredura (palavras do conteúdo) **ENCAMINHADO à L1/AC1** |
| W14 (PLANO_F7 §2.2) | G4 (`BuildManifest.projectSha256`), G13 (`AssetEntry.derivedFrom` + regra de uso) — formato | **ENCAMINHADOS ao AC1 da F7** (o formato continua congelado enquanto a F7 roda; o G4 precisa da conferência no `versionMismatch` da R1 e o G13 é "desenho — o dono escreve") |
| W14 (PLANO_F7 §2.2) | G16 (perfis para `local/` — `git apply` do patch da L1 em 17 arquivos de 4 pacotes + PASSO 0 `profiles-sync`/`profiles-check`) | **ENCAMINHADO ao fechamento da W13 (L11)**: o patch mexe em testes de 4 pacotes e o PASSO 0 é feito NA HORA — junto do portão global da L11 (que já reconstrói o que precisar) |

### Pedidos da W13 onda 1 — decisões do arquiteto da F6 de plantão (fim da onda 1 da F6, 19/10/2026)

Os pedidos dos resultados finais da onda 1 (L00, L01, L02, L03, L04-A, L05, L06 — `local/.cache/w13/*.finalfix.json`) e
das seções "Pedidos" dos `CONTRACT.md`, conferidos no código. Etiquetas: **APLICADO** (feito aqui, com teste),
**ATENDIDO** (o dono fez), **RATIFICADO**, **ENCAMINHADO** (vai com o dono — a tarefa da onda 2 recebe na "Entrada da
onda 2" do PLANO_F6 §2), **ADIADO** (com motivo), **RECUSADO** (com motivo).

| De | Pedido | Situação |
|---|---|---|
| L00 → L02 | `slideTime()` no `createEvalContext` (o vermelho "funções = EXATAMENTE GAME_FUNCTIONS") | **ATENDIDO** pela L02 (m1a, `core/actions.ts`); o (g) da L00 fecha com o portão global abaixo |
| L00 → importador | `ENGINE_ACCEPT` em `pipeline.ts`/`patches.ts` | **APLICADO** (`IMPORT_GUARD`; tabela de mudanças) — junto o pedido do fechamento da F5 (`f5: 'refuse'` no que o importador valida) |
| L00 → L05/L06 | ratificar o contorno `meter` e trocá-lo pelo definitivo; lacuna "renomear não troca a Barra" | **ATENDIDO** pela L05 (`variables.ts` pelo `forEachExprSite`; teste (h) troca `control.meter.*`) · **RATIFICADO** o contorno de 2 linhas do `ActionsPane.tsx` (a seção Rótulo/Campo não mostra nada para a Barra — o formulário é da L08) |
| L00 → L01 | `doc/f6.ts` pelas funções do formato; `sanitize` pelo `forEachProjectReference` | **ATENDIDO** pela L01 (decisão 1; `publish/sanitize.ts` só as referências de capítulo) |
| L00 → L03 | `actionExprs` e `logic.*` pelos percursos; aresta `rule` | **ATENDIDO** pela L03 |
| L00 → L04 | `ENGINE_ACCEPT` na CLI e no player; `collectDynamicAssetIds` no "Baixar capítulo"; `plan.ts` com o `setImage {assetExpr}` das Regras do Capítulo | CLI **ATENDIDO** (L04-A) · player **APLICADO** (tabela de mudanças) · o resto **ENCAMINHADO à L04-B** (é do dono dela: `player/src/offline.ts` e `assets/src/plan.ts`, com o caso da L00) |
| L01 1, 8 | `dev/import-route.ts` com `ENGINE_ACCEPT`; `import-app.test.tsx` `read ECONNRESET` | **ENCAMINHADOS à I2** (F7; arquivos da W12 — "Pendências da F7 sem dono ativo" do PLANO_F7 §2.2); a varredura `f6-guard-sweep` continua conhecendo o `import-route.ts` (`PENDING`) — o que ele valida é o que o importador GERA (sem campo da F6) |
| L01 2, 3 | `release.ts` com a rota dos scripts; despachante de `dev/*-route.ts` | **APLICADOS** pela W14 |
| L01 4 | registrar a L01 | **FEITO** ("Registro das APIs da onda 1", acima) |
| L01 5 | `format-ui.test.tsx:308` por `findByRole` | **APLICADO** |
| L01 6 | palavras "minigame, resultado" | **ATENDIDO** pela L06 (o comando `game.slideModule`, "Minigame deste Slide…") |
| L01 7 | ratificar o desvio da decisão 12 (arquivos fora da matriz: `compact/detect.ts`, `commands-ui/helpers.ts`, `commands-ui/{thumbnails,clipboard}.commands.ts`, `thumbnails/delete.ts`, `ribbon/search.ts`, `ribbon/SearchBox.tsx`, `clipboard/actions.ts`, `thumbnails/sections.ts`, `test/thumbnail-blocks.test.ts`) | **RATIFICADO** (trechos pequenos, só parâmetros OPCIONAIS novos; a proteção do HUD e as `keywords` eram da L01 e as donas daqueles arquivos estavam encerradas) |
| L01 9 | `publish-route.test.ts` vermelho com a rota nova | **ATENDIDO** pela D2 (correção final; verde no portão da W14 e no global abaixo) |
| V08 (3) (herdado do fechamento da F5) | canal de RESULTADO nos comandos (`ctx.note`) | continua **ADIADO** (a frase aparece e é verdadeira; só o ícone é o de aviso) — candidato a qualquer tarefa do editor que precise de "resultado" (L07/L08) |
| L02 1 | barril do núcleo com `logic.ts`/`scripts.ts` | **APLICADO** |
| L02 2 | confirmar `GameModule.mountBeforeTransition?` | **RATIFICADO** pelo plantão (aditivo, opcional, padrão `false`; sem arquiteto dos minigames ativo — ligar nos módulos que precisarem é de quem tiver o caso: G6 (8)) |
| L02 3 | `ENGINE_ACCEPT` no `player/src/app.ts` + e2e do player com a fixture `logic` | **APLICADO** (`player/test/e2e-logic.test.ts`, 1/1 no Edge); `GameOptions.scripts` = o `import()` de `game/scripts/<id>.js` → **ENCAMINHADO à L04-B** |
| L02 4 | ARQUITETURA §7 (carregador e API de scripts) | **APLICADO** (+ lógica pura, empacotador/CSP e grafo do Mapa) |
| L02 5 | `browser.close()` de 60–80 s | **REGISTRADO** (o teste novo do player espera no máximo 15 s, como a L02) |
| L02 6 | G1/G2 marcados como feitos | **ATENDIDO** pela W14 |
| L02 7a | FORMATO §5.9.4: `slideTime()` no HUD = o do slide de baixo | **APLICADO** |
| L02 7b | `player.kiosk: false` na fixture `logic` | **RECUSADO**: a fixture é a base medida da L03 (achados), L05 (usos), L06 (roteiro) e do formato (guarda caso a caso); trocar o quiosque muda o fluxo do verificador e os números já medidos — o teste do Edge desliga na CÓPIA (é o certo para ele). Volta se a L11 quiser a fixture como jogo jogável inteiro (junto com o Pedido 7 da L03) |
| L02 8 | T10 "?still= < 2 s por slide" estourando na máquina disputada | **APLICADO** (o slide que estourou é medido de novo 1× num contexto novo; o critério não muda) |
| L02 9 | `ScriptStoppedError` como `log` `info`; `ActionHost.runScript(…, signal?)` | **REGISTRADO** para a L10 (Console: "interrompida") e a L04-B |
| L03 1 | barril do verificador (`buildMapGraph` e tipos, `ScriptVars`) | **APLICADO** (o marco 1 da L03 que a L09 espera) |
| L03 2 | `tables`/`scriptVars` no motor do Verificar do editor; ratificar as 17 entradas do `FINDING_TEXT` | as 17 entradas **RATIFICADAS** · `tables` + `scriptVars` **ENCAMINHADOS à L10** (uma mensagem nova no protocolo do Worker — `options: { tables, scriptVars }` —, com os literais de `ctx.vars.get/set` que só a L10 extrai; até lá o editor verifica sem eles: projeto com script = `'any'`) |
| L03 3 | `tables` no `verifyProject` da CLI | **APLICADO** (`cli/src/commands/verify.ts`) |
| L03 4 / L05 2 / L06 4 | `BuiltinModule.vars`/`tables`/`outcomes` (e o `form` da L08) em `@novelo/modules` | **ADIADOS** (sem arquiteto dos minigames ativo; os contornos estão em uso e conferidos por teste contra os `*_DEFAULTS`/o código dos módulos — `verify/src/module-vars.ts`, `editor/src/data/{module-vars,uses}.ts`; a L08 segue o mesmo molde para o `form` de Deck/Loja) |
| L03 5 | o editor usar o `flow.tapAnywhereMenu` do verificador | **ATENDIDO** pela L06 (decisão 12: `actions/lint.ts` só como oráculo de teste) |
| L03 6 | painel cheio de `text.smallOnPhone` (Salve 600) | **ENCAMINHADO à L09** (o mapa conta por `slideId`) e ao dono do painel — resumir por seção se a L11 achar barulhento |
| L03 7 | fixture `logic`: 3 inalcançáveis verdadeiros e o link para o bônus condicional | **MANTIDO** de propósito (são casos de teste; ver L02 7b) |
| L03 8 | registrar a L03 | **FEITO** |
| L03 9a | `fromIntegrity` sem o "slide inexistente" de Regra do Capítulo | **APLICADO** (+ teste em `verify-findings-f6`) |
| L03 9b | `whereText` das frases antigas com "num temporizador"/"numa regra" | **ADIADO** (opcional; a frase sai com o objeto/slide) |
| L04-A 1 | exports pela `@novelo/cli/site` | **APLICADO** (+ `checkScriptModuleIds`, `SCRIPT_BUNDLE_LIMITS`, `SCRIPT_MODULE_ID_RE`) |
| L04-A 2 | `exports["./kit"]` em `@novelo/modules` | **APLICADO** |
| L04-A 3 | o "Jogar no Celular" com o script de recarga em ARQUIVO e a CSP do site | **ENCAMINHADO à L04-B** (com a meta da CSP no `player/index.html`; a L04-B recebe os trechos de `editor/src/preview/phone-protocol.ts` e `dev/preview-route.ts` — "só a recarga e a CSP") |
| L04-A 4 | registrar a L04-A; proposta: `ModuleDecl.id` de script com padrão de nome de arquivo, sem nome reservado do Windows e único sem caixa NO FORMATO | registro **FEITO** · proposta **ADIADA**: o formato está congelado na onda 1, e a regra no validador recusaria ANTES (com outra frase) os casos que a CLI já recusa — quebraria a conferência da L04-A; a regra fica UMA (`checkScriptModuleIds`, agora pela `@novelo/cli/site`), chamada pela L10 no Novo Script e na rota. Volta na L11 com a guarda → `accept` |
| L04-A 5 | a L10 empacota só com confiança e pelo `bundleScript`, com `checkScriptModuleIds` antes | **ENCAMINHADO à L10** |
| L04-A 6 | `page.waitForFunction('texto')` falha num site com a CSP | **REGISTRADO** (L11, AC1, R1 e quem roda os roteiros da W7 contra um site publicado) |
| L04-A 7 / B1 | `build-f7.test.ts` "só patches do editor não aplicados → publica" sem prazo explícito (5,2 s no pico) | **REGISTRADO** ao B1 (encerrado — o arquivo é dele; prazo explícito na próxima passada da F7) |
| L05 1 | `preview/doc-source.ts`: a tabela do documento vence o disco | **APLICADO** — o critério L05 (d) FECHA (o caso de `test/data-preview.test.ts` roda sozinho) |
| L05 3 | registrar a L05 e marcar FEITO o pedido da L00 | **FEITO** |
| L05 4 | `f6RefusedMessage` para colunas/itens | **APLICADO** (vale enquanto a chave estiver desligada — agora LIGADA) |
| L06 1 | `docProblems` com `ENGINE_ACCEPT` | **APLICADO** (+ amostras de 4 comandos da lógica no contrato geral) |
| L06 2 | ratificar o desvio 1 (`test/layouts-ui.test.tsx:246`, `e2e/E14-from-scratch.ts:327`) | **RATIFICADO** |
| L06 3 | `src/code/exports.ts` (`listScriptExports`, `scriptOutcomes`) e o `dev.rewriteMacro` lendo `takeRewriteRequest()` | **ENCAMINHADO à L10** |
| L06 5 | `ENGINE_ACCEPT` no importador → metade DEPOIS do critério (e) | **ATENDIDO** aqui (`IMPORT_GUARD` + `F6_PATCHABLE`): `test/logic-commands.test.ts` prova o patch que SOBREVIVE à reimportação |
| L06 6 | FORMATO §5.9.1 (o temporizador do controle) | **APLICADO** |
| L06 (W14) | `characters-ui` "Atualizar falas já escritas" vermelho pelas sobreposições da F7 | **ATENDIDO** pela W14 (2ª passada: a ligação da U1 só monta a janela das notas aberta; portão do editor da W14 com 0 vermelhos às 15h22) |
| arquiteto da F6 (decisão do plantão) | `F6_ON_DISK` e `F6_PATCHABLE` | **LIGADAS** (tabela de mudanças; regras 4 e 7 do PLANO_F6) — a L08 continua com o HUD de exemplo do "Novela visual" DESLIGADO até a guarda virar `accept` (L11) |
| W14 (PLANO_F7 §2.2) | ganchos G5, G9, G11, G12 (dono L01/E08 encerrado) | **APLICADOS** (tabela de mudanças) |
| W14 (PLANO_F7 §2.2) | G4 (`BuildManifest.projectSha256`), G13 (`AssetEntry.derivedFrom` + regra de uso) — formato | **ADIADOS**: o formato está congelado durante a onda 2 da F6 também (L04-B/L07–L10 dependem dele); o G4 precisa da conferência no `versionMismatch` (R1, arquivo da W12) e o G13 está em desenho ("o dono escreve") — no fechamento da W13 com o trecho escrito |
| W14 (PLANO_F7 §2.2) | G16 (perfis para `local/`) | **ADIADO** para o fechamento da W13 (como o próprio G16 pede: mexe em testes de 4 pacotes e o PASSO 0 é na hora) |
| W14 (PLANO_F7 §2.2, 3ª passada) | G15 (trecho G — `loadSharp` pela própria CLI antes do `@novelo/assets`; a capa/`og:image` no pacote portátil) | **APLICADO** (`cli/src/cover.ts`; dono L04-A fechado) — projeto `cli` 14 arquivos / 188 testes verdes; o roteiro `e2e/F7-D2-portable.ts` passar a EXIGIR o `og:image` é da D2/F7 |
| W14 (PLANO_F7 §2.2, 3ª passada) | G14 (trecho F — `alt` que é nome de arquivo de mídia fora do site publicado) | **ADIADO** para o fechamento da W13: aplicado e DESFEITO neste plantão — ele muda os pedaços publicados dos 3 jogos e o `cli/test/build-f5.test.ts` (P04: "pedaços byte a byte iguais aos do site da linha de base") fica vermelho no SUB e no JANTAR, como esperado. Entra junto com a reconstrução da linha de base dos 3 sites em `local/dist` (e a conferência `node tools/privacy/src/cli.ts sites`), no mesmo passo do G16 |

### Pedidos da W13 — L00, formato da F6 (arquiteto da F6 de plantão, 18/10/2026)

O formato da F6 entrou (FORMATO §5.9) com a GUARDA LIGADA. Estes são os pedidos que ele cria para outros donos, com o caso
que falha. Etiquetas de sempre.

| De | Para | Pedido | Situação |
|---|---|---|---|
| L00 | **L02** (dona do `runtime/src/**`) | `slideTime()` no `createEvalContext` (marco 1a): o teste existente `runtime/test/core-actions.test.ts` "funções = EXATAMENTE GAME_FUNCTIONS" está VERMELHO desde a L00 (a função entrou em `GAME_FUNCTIONS`, o runtime ainda não a implementa) — é o caso que falha | **ATENDIDO** pela L02 (m1a) — W13 onda 1 |
| L00 | dono do importador (I1 da F7 / arquiteto de plantão) | `importer/src/pipeline.ts:1273/1276` (validação do que foi gerado, DEPOIS dos patches) e `importer/src/patches.ts:182/285` (`slideError` e o patch de projeto) validam com `ENGINE_ACCEPT` (PLANO_F6 §1.1 — o plano ainda cita `import.ts:1078/1081`, que virou `pipeline.ts` na refatoração da I1); caso: um patch `set /timers` (ou `/advance/when`) num slide importado cai hoje com a mensagem da guarda | **APLICADO** na W13 onda 1 (`IMPORT_GUARD`) |
| L00 | **L05** (`doc/commands/variables.ts`) e **L06** (`panes/actions/ActionsPane.tsx`) | ratificar o contorno de compilação da L00 (a variante `meter` do `ControlSpec`; tabela acima) e trocá-lo pelo definitivo: o renomear/usos pelo `forEachExprSite` (L05 (h)) e o formulário da Barra (L08). **Lacuna conhecida do contorno** (verificador da L00): renomear uma variável NÃO troca as expressões de uma Barra (`control.meter.value/max/min/label`) — caso: Barra com `value: 'Vida'`, renomear `Vida` → `Energia` deixa `'Vida'`; o `rewriteExprSites` do formato já troca. Tem de estar fechada ANTES de qualquer Barra poder ir para o disco (`F6_ON_DISK`) | **ATENDIDO** pela L05 (lacuna fechada) · contorno do `ActionsPane.tsx` **RATIFICADO** — W13 onda 1 |
| L00 | **L01** | trocar o contorno `editor/src/doc/f6.ts` pelas funções do formato (agora no barril: `ENGINE_ACCEPT`, `syncSectionCopies` — já em uso —, `forEachProjectReference`/`remapProjectIds`, `forEachChapterAction`, `f6SlideFieldIssues`/`f6ProjectFieldIssues`); o `sanitize` do Publicar pelo `forEachProjectReference` (coordenar com a D2 da F7) | **ATENDIDO** pela L01 — W13 onda 1 |
| L00 | **L03** | `actionExprs` do verificador e as regras `logic.*` pelos percursos do formato (`forEachExprSite`, `forEachProjectReference`, `forEachChapterAction`); a aresta `rule` das Regras do Capítulo | **ATENDIDO** pela L03 — W13 onda 1 |
| L00 | **L04** | `ENGINE_ACCEPT` em `cli/src/config.ts`/`server-preview.ts` (L04-A) e no `player/src/app.ts` (no marco da L02 m1b); `collectDynamicAssetIds(slide, project)` (com `chapters`) no "Baixar capítulo" (L04-B); **`assets/src/plan.ts`**: os `setImage` das Regras do Capítulo (`forEachChapterAction`) entram na 2ª passada como os dos slides (FORMATO §5.9.5; caso: `Chapter.watches[0].actions = [setImage {target: 'jogo.s3/1', assetExpr: 'str(Placar)'}]` na fixture `logic` → hoje o plano não vê a ação e a caixa de `jogo.s3/1` não pede as outras imagens) | CLI **ATENDIDO** (L04-A) · player **APLICADO** (W13 onda 1) · "Baixar capítulo" e `plan.ts` **ENCAMINHADOS à L04-B** |

### Pedidos da W9 — fechamento da F5 (arquiteto da F5 de plantão, 18/10/2026)

Os pedidos do resultado final da V08 (`local/.cache/w9/V08.finalfix.json`) e da seção "Pedidos" da V08 no
`packages/editor/CONTRACT.md`, conferidos no código, e o item de SAÍDA da F5. Etiquetas de sempre.

| De | Para | Pedido | Situação |
|---|---|---|---|
| V08 (1), arquiteto da F5 (item de SAÍDA) | arquiteto da F5 + I1 (F7) | padrão da guarda → `accept`; `refuse` explícito em quem recusa de propósito; os testes da guarda com `refuse` | **ACEITO** no formato, na CLI e nos testes (tabela acima). **ENCAMINHADO à I1 da F7** (dona do `importer/src/**` desde o S0 da F7; a I1 tem verificação `pass` e ainda pode ter correção final — por isso o arquiteto da F5 não edita o importador): `importer/src/pipeline.ts` (passo 6, validação das seções que o importador gera: `validateSectionFile(f, { f5: 'refuse' })` — era `import.ts` antes da refatoração) e `importer/src/patches.ts` (`slideError`: `validateSlide(s, { f5: 'refuse' })` — patch do editor sobre um importado), com um caso SINTÉTICO em `importer/test` (um patch `set /layout` num slide importado cai com a mensagem da guarda). Até lá o importador ACEITA o que nunca gera: não há efeito prático — o importador não produz campo da F5 e o editor, num projeto "em migração", pede **Concluir migração** antes de todo gesto que grava um (Nova Fala, Compactar; layouts e o Layout ▾ dependem de `Project.layouts`, que é mudança estrutural — `io/migration.ts`) |
| V08 (2) | arquiteto (CONTRATO_MUDANCAS, PLANO_F5 §3, EDITOR §12) | registrar/ratificar os arquivos que a V08 tocou fora da matriz; EDITOR §12.2 (recortar + colar = arrastar; a Nova Fala depois de um passo) e o gesto Reajustar; PLANO_F5 §0/§2 e ROADMAP | **ACEITO** (RATIFICADOS na tabela acima e no PLANO_F5 §3; EDITOR §12.2 (i)/(ii) e §12.3; PLANO_F5 §0, §2, §6.3; ROADMAP) |
| V08 (3) | arquiteto do editor | um canal de RESULTADO nos comandos (`ctx.note`) para "Layout … criado…" em vez do `ctx.warn` | **ADIADO** (pós-F5, arquiteto do editor — a L01 da F6 enquanto aberta, que já mexe no esqueleto): a frase aparece e é verdadeira; só o ícone é o de aviso |
| V08 (4) | P02 (encerrada) → dono do player/runtime na F6 (L02/L04) | um toque NÃO vale para dois slides: o que chega durante a transição de ENTRADA de um slide (o "Fim" do capítulo) não deveria avançá-lo | **ENCAMINHADO** (pós-F5, com o caso: `V08-play` I antes da correção do roteiro; a sonda `offline.mts` do verificador, 2 de 3 rodadas). Padrão proposto: o toque durante a transição de entrada COMPLETA a transição (como o 1º toque completa a máquina de escrever, DECISOES #8) e não avança. Hoje: um toque duplo no fim pula a tela final (TESTE_COM_PESSOAS §8.7 manda observar) |
| V08 (5) | V07 (encerrada) → arquiteto do editor | medir/gravar `line.fit` AO COMPACTAR (25 falas do JANTAR transbordam logo depois); fundir variantes de cor (10 falas em 2 layouts) | **ADIADO** com contorno registrado: depois de **Compactar falas…**, rodar **Jogo › Layouts de Jogo › Reajustar o texto das falas** (V08: 0 transbordando, 1 entrada) — escrito no EDITOR §12.3 e no relatório ao Erick. "Fundir variantes" continua ADIADO (onda 2: renomear resolve; fundir muda a tinta das falas da variante) |
| V08 (6) | P02/P01 (encerradas) → dono do player/runtime na F6 | ⏩ pular lidos em ritmo de quadro (hoje 120 ms × 2 passos por fala: 57 lidas em ~20 s; 346 em 87 s) | **ENCAMINHADO** (pós-F5, com os números): o ⏩ para onde deve (escolha, módulo, 1º não lido) e o "pular tudo" existe; é velocidade, não erro. TESTE_COM_PESSOAS §8.7 manda observar |
| V08 (ADIADO) | arquiteto do editor | "Jogar no Celular" com os bytes de imagens/sons ainda não gravados (E14, pendência da W8) | **continua ADIADO** (contorno: a janela avisa e oferece **Salvar agora**; nenhum critério da F5 depende) |
| V08 (portão) | arquiteto de plantão | o portão GLOBAL com o código final | **FEITO** (fim da seção "W9 — F5: fechamento") |
| arquiteto da F5 (portão do fechamento) | W12 da F7 (U1, M1) | os vermelhos DELES no portão global de 18/10: `editor/test/launcher-updatable.test.ts` (3 × 180 s esgotados + EPERM ao limpar a pasta temporária; arquivo alterado durante o portão), `editor/test/image-tools-segment.test.ts` (a grade de estresse, 300 s esgotados) e o Prettier de `editor/src/image-tools/{matte,segment}.ts` (gravados às 18h35) | **REGISTRADO** (não bloqueia a F5 — a W12 fecha os dela no portão da tarefa dela; o arquiteto da F5 não formata nem edita arquivo da W12) |
| V09, V03 (perguntas), PLANO_F5 §5 | Erick | blocos recolhidos por padrão; Modo Roteiro como modo; blocos na Classificação; perguntas 1–7 da F5 | **ABERTO** (padrões valendo: blocos abertos; Modo Roteiro em janela; Classificação só com os selos; §5 — no `local/RELATORIO_W9.md` e no TESTE_COM_PESSOAS §8.6) |
| ondas 1 e 2 (ADIADOS) | — | colar a família pelo cru (V02-2, agora só para a CÓPIA), links relativos herdados (V02-3), menores da V02, submenu (V04-5), Slide Mestre no palco do editor (V05-2), blocos na Classificação (V09-1), âncora da rolagem (V09-3), Modo Roteiro como modo (V03-2), seletor no toque (V03-4), menu da v0 (V03-5), colar O(N) (V03-7/8), prévia F5 com as telas do player (P02), opcional do `build.ts` (P04-3), barris CLI/importador (P04-6, I01-3), I01-4/7/8 | **continuam ADIADOS** (pós-F5; nenhum voltou com um caso na aceitação — o colar de 210 falas mediu 615 ms, meta 2 s) |

### Pedidos da W9 onda 2 — decisões do arquiteto da F5 de plantão (17/10/2026)

Todos os pedidos dos resultados finais da onda 2 (V03, P02, V09, V07 — `local/.cache/w9/*.{impl,finalfix}.json`) e das
seções "Pedidos" dos CONTRACT, conferidos no código. Etiquetas de sempre (ACEITO = aplicado, tabela "W9 — F5: fim da onda
2"; DECIDIDO; ENCAMINHADO; ADIADO = fica o contorno, com o motivo; ABERTO = item de saída).

| De | Para | Pedido | Situação |
|---|---|---|---|
| P02 (2) | arquiteto de plantão (render `fitSpeech`) | o PISO do reajuste com escala > 1 | **ACEITO** (o protótipo da P02, com teste de layout falso que falha sem ele). Medido no Edge (`e2e-vn-real` com `NOVELO_E2E_VN_REAL=1 NOVELO_E2E_TEXT_FLOOR=1`, 7/7 em 313 s; `local/.cache/w9/ONCALL2/e2e-vn-real-floor.log`): caixas que cabiam no Normal e ficavam MENORES com Grande/Muito grande — SUB 3/61 → **0**, Salve 57/57 → **0**, JANTAR 2/59 → **0** (as 30 do JANTAR abaixo do original são só as que JÁ transbordavam no Normal, encolhendo até caber); transbordo igual (SUB/Salve 0 pt, JANTAR ≤ 0,17 pt); nenhuma caixa transborda mais que no Normal. O `TEXT_FLOOR` virou sempre ligado. O critério "3 tamanhos nos 3 jogos" da P02 FECHA |
| P02 (1) | arquiteto (barril `runtime/src/core/index.ts`) | `export * from './reader.ts'` | **ACEITO** (sem colisão; o `player/src/vnreader.ts` importa de `@novelo/runtime/core`) |
| P02 (3) | arquiteto (configs) | `exports["./screens"]` no `player/package.json` | **ACEITO** (`@novelo/player/screens` resolve). Usar as telas na prévia F5 do editor: **ADIADO** (abaixo) |
| P02 (4) | arquiteto (registros) | `vn()`/`vnMemory()`, ações, `screens.ts`, `offline.ts`, `reader.ts` (`trailKind`, `TrailEntry.passing`, `VnState.backTo`/`trailPassing`) | **ACEITO** (tabela acima e "Contratos externos" do `player/CONTRACT.md`) |
| P02 (5) | V08 | `window.__novelo.vn()` e as medidas opt-in no roteiro do Android | **ENCAMINHADO à V08** (PLANO_F5 V08, "Entrada da V08") |
| P02 (pendência) | editor (E12 (5)) | a prévia F5 do editor com as telas e a camada de VN do player | **ADIADO** (pós-F5, arquiteto do editor): a prévia já toca o RESOLVIDO pelo `resolvingSlideSource` (a fala no evento, `Game.resolved`) e o "Jogar no Celular"/o site têm a camada inteira; trocar a pausa própria da prévia pelas `PlayerScreens` mexe no E12 sem critério da F5 que peça |
| V03 (1), V09 (5) | arquiteto do editor | ratificar os arquivos fora da matriz (desvio 1 da V03; `commands-ui/blocks.commands.ts` e `test/thumbnail-blocks-support.ts` da V09) | **ACEITO** (RATIFICADOS — tabela acima) |
| V03 (6) | V04 → arquiteto (V04 encerrada) | Falante… e renomear refazerem o ajuste na MESMA entrada | **ACEITO** (`dispatchRefitting` no Falante…; renomear refaz as falas inline/NVL do personagem sem nome próprio, coalescido com o nome). Sem roteiro no Edge ainda: conferência na V08 |
| V03 (3) | V04 → arquiteto | rótulo Ctrl+N no Falante… e a dica da janela Personagens | **ACEITO** (valem em toda fala; o teste do `characters-ui` agora exige o rótulo) |
| V03 (7) | arquiteto do editor (`doc/transaction.ts`) | lote de N passos = O(N × documento) no Immer | **ADIADO**: o critério (a) passa com folga (210 falas em 685 ms no Edge; colar 30 = a V08); 1.000 falas num colar = 2,1 s (Node), caso raro; um lote num rascunho só muda o desfazer universal (cada passo lê o documento DEPOIS do anterior). Volta se a V08 ou o teste com pessoas medir colar grande no caminho |
| V03 (8) | V02 → arquiteto (`insertLinkedLine`/`repointFollowers`) | O(seção) por Nova Fala no colar | **ADIADO** (mesmo motivo; a Nova Fala de uma tecla está em p95 1,6–1,8 ms) |
| V03 (2) | arquiteto do editor | Modo Roteiro como modo de exibição de verdade (`ViewState.mode 'script'`) | **ADIADO**: a sobreposição sobre a área do palco (não modal, acompanha os painéis) cumpre os critérios (a)–(f); um modo novo mexe no `Shell` e em todos os painéis. Pergunta ao teste com pessoas (V08 (e)) |
| V03 (4) | V02 → arquiteto (`ScopeMenu.tsx` `coarseStatus`) | a área de toque estendida do seletor da barra cobre a linha de cima | **ADIADO** (o editor é do PC — DECISOES #6; o contorno da V03, botões da aba Fala por cima no toque, está medido; volta com o pedido 4 do E15) |
| V03 (5) | arquiteto do editor (menus) | menu da caixa da Fala v0 com 18 itens no laptop | **ADIADO** (opcional; estimado ~40 px de rolagem a 1340×675, nenhum item escondido) |
| V03 (pendência) | — | "Reajustar o texto das falas" depois de reestilizar o layout (o ajuste gravado não é refeito: o critério (d) pede 0 seções regravadas) | **ENCAMINHADO à V08** (medir no (b): falas que passam a transbordar depois da reestilização do JANTAR compactado; se > 0, o gesto entra com o arquiteto de plantão da onda 3 — `refitLines` já mede uma lista, com progresso por seção) |
| V09 (7) | arquiteto da F5 | ratificar o desvio 1: bloco = a cena do plano + a junção SÓ da compactação (`origin` seguido + mesmo fundo) | **ACEITO (RATIFICADO)**: a junção lê o que o projeto REGISTRA (origem e fundo), não heurística de conteúdo, só existe em slides importados e nunca em página NVL/chat; reproduz a cena do jogo original que a V07a partiu em bases a cada sprite/caixa trocados (83 blocos no ep1 × 120 pela regra pura × 68 pela "conversa") — a propriedade confere que todo bloco da regra pura está inteiro num bloco daqui |
| V09 (8) | arquiteto do editor | ratificar ↓/↑ da V09 antes do `nav.down`/`nav.up` (ordem do registro, `keyWhen`) e a linha `custom` selecionar com o ativo no ÚLTIMO slide | **ACEITO**: ↓/↑ RATIFICADOS (fora de um bloco recolhido a tecla é a de sempre; o teste de colisão aceita os dois com `keyWhen`); o botão direito e o começo do arrasto numa linha `custom` selecionam com o ativo no último (`ThumbnailPane.renderCustom`) |
| V09 (2) | arquiteto do editor | selos no nome acessível | **ACEITO** (faixa e Classificação: "Slide 12 (vinculada a 1)") |
| V09 (6) | arquiteto do editor (`thumbnails/queue.ts`) | a fila das miniaturas não montar slide pesado durante a rolagem | **ACEITO** (`RenderQueue.hold`, 120 ms depois do último `scroll` da faixa ou da Classificação; o protótipo da V09 mediu 33,3 → 16,8–16,9 ms com a máquina carregada). `e2e/V09-blocks.ts --runs 1` de novo (Edge, build de produção, carga 4–26 %; `local/.cache/w9/ONCALL2/V09-blocks.log`): **30 conferências ok, 0 falha**; rolagem no ritmo da roda abertos 17,0 × sem a camada 17,0 ms, recolhidos 17,1 × as mesmas linhas sem a camada 17,0 ms; **arrasto rápido do E14 16,9–17,1 ms** (era 33 ms, sem camada nenhuma); recolher/abrir p95 30,9 ms (seções da F4 59,6) |
| V09 (4) | arquiteto de plantão (`doc/commands/link.ts`) | a frase da recusa ao mover a página de que a seguinte herda | **ACEITO** ("mova a cena inteira (todas as páginas)") |
| V09 (1) | arquiteto do editor (`SlideSorter.tsx`, `sorter-layout.ts`) | CÉLULAS de camada na Classificação de Slides (blocos recolhidos na grade) | **ADIADO** (pós-F5, arquiteto do editor, com o caso registrado: 83 blocos, 1.071 → 278 células): é um ponto de extensão NOVO em dois donos (grade virtualizada, alvos de soltar, setas, seleção) sem critério da V08 que dependa; a faixa — o lugar onde se escreve — tem os blocos e a Classificação tem os selos (também no nome acessível). O critério "o Classificação mostra os mesmos blocos" da V09 fica PARCIAL, registrado |
| V09 (3) | arquiteto do editor (`thumbnails/ext.ts`) | API para a camada ancorar a rolagem ao reescrever as linhas | **ADIADO** (o contorno da V09 — o ▸/▾ de volta no lugar um quadro depois — está medido; sem 2º consumidor) |
| V09 (pergunta) | Erick | blocos recolhidos por padrão em projeto grande compactado? | **ABERTO** (padrão: abertos, recolher lembrado por projeto — teste com pessoas) |
| V07 (1) | arquiteto do editor (`ribbon/tabs.ts`) | Compactar falas… na faixa | **ACEITO** (Jogo › Layouts de Jogo) |
| V07 (2) | P03 / arquiteto de plantão (`verify/src/{touch,verify}.ts`) | alvo de toque OCULTO que o mundo não alcança não conta | **ACEITO com ajuste**: o protótipo tirava 6 achados VERDADEIROS do SUB (os botões da loja do baralho, ocultos na base e mostrados pelo MÓDULO `deck`); a regra vale fora de slide com módulo/desafio. Medido (`local/.cache/w9/ONCALL2/touch-rule.log`, antes = cópia do verificador de antes): os 3 jogos IGUAIS (157 / 61 / 5), SUB compactado 144 → 143 (o `ep1.s304` da V07a), nenhum outro código muda |
| V07 (3) | arquiteto da F5 | o critério "seção JSON ≥ 5× menor" | **DECIDIDO — critério RELIDO**: "as falas compactadas ≥ 5× menores (medido no ep1 do SUB: estilo A 6,2×; o estilo A inteiro 5,1×); a SEÇÃO inteira REGISTRADA" — SUB ep1 1,7×, JANTAR 2,9×, Salve 3,7×. Motivo: as seções guardam minigames, menus, cenas e slides sem fala que a compactação não toca (e não deve: a regra do mundo); a meta "5×" do plano supunha seções só de fala. O que o jogador baixa também cai (JSON publicado JANTAR 3.800 → 1.535 K, Salve 4.032 → 1.297 K). PLANO_F5 V07 atualizado |
| V07 (4) | arquiteto do editor (`persistence.overlay.tsx`) | Confirmar de 44 px no toque | **ACEITO** (os dois botões da pergunta) |
| V07, V09, V03 (portão) | arquiteto do editor | as 2 rejeições do Fluent (`AbortError`) do `app.test.tsx`; o tempo do `similar.test` sob carga | **ACEITO** (`test/setup-dom.ts`: o `finished` da animação cancelada fica tratado, como manda a especificação; `similar.test` pela CPU do processo) |
| V07 (pendência) | — | fundir variantes de cor ("??? (2)" no "???") | **ADIADO** (renomear resolve; fundir muda a tinta das falas da variante — exige detectar pelo nome) |
| arquiteto da F5 (item de SAÍDA) | V08 + arquiteto da F5 | padrão da guarda → `accept` | **ABERTO** (lista exata dos lugares no PLANO_F5 V08, "Entrada da V08") |
| onda 1 (ADIADOS) | — | colar a família pelo cru (V02-2), links relativos herdados (V02-3), menores da V02 (9), submenu (V04-5), Slide Mestre no palco do editor (V05-2), opcional do `build.ts` (P04-3), barris da CLI/importador (P04-6, I01-3), I01-4/7/8 | **continuam ADIADOS** (nenhum voltou com um caso na onda 2: a V09 arrasta a família pelo `moveSlides`, não pela área de transferência) |

### Pedidos da W9 onda 1 — decisões do arquiteto da F5 de plantão (17/10/2026)

Todos os pedidos dos resultados finais da onda 1 (P01, P03, P04, I01, V02, V04, V05, V06, V07a — `local/.cache/w9/*.finalfix.json`
/ `*.impl.json`) e das seções "Pedidos" dos CONTRACT, conferidos no código. Etiquetas de sempre: **ACEITO** = aplicado
(tabela "W9 — F5: fim da onda 1", acima); **DECIDIDO** = decisão de contrato/critério, com o motivo; **ENCAMINHADO** = vai
a uma tarefa da onda 2/3 (`docs/PLANO_F5.md`); **ADIADO** = fica o contorno, com o motivo; **ABERTO** = item de saída.

| De | Para | Pedido | Situação |
|---|---|---|---|
| P01 (1), render (1) | arquiteto | registrar a API da P01; ratificar `RenderContext.textScale?`/`SlideView.setTextScale?` no barril do render | **ACEITO** (registrado; barril RATIFICADO — os campos são membros opcionais de interfaces que já moram nele) |
| P01 (4) | arquiteto da F5 | critério (d) "resolver ≤ 1 ms p95 no Android emulado" a frio com CPU 4× não cabe | **DECIDIDO — caminho A, com o 1º passo do B**: o critério passa a ser "resolução NA TROCA ≤ 1 ms p95 com CPU 4× e A FRIO ≤ 1 ms p95 com CPU 1× (o custo de resolver), com a frio com 4× REGISTRADA ao lado do laço de controle" (PLANO_F5 P01 (d), reescrito). Motivo: a emulação de 4× do Edge pausa a thread em fatias e o p95 de QUALQUER tarefa curta passa de 1 ms (laço fixo de ~0,1 ms com 1× = 1,0–1,4 ms com 4×); a troca, que é o que o jogador sente, está em 0,1–0,2 ms. O `Segmenter` reaproveitado (`format/src/rules.ts`) entrou mesmo assim (−1/3 do custo no navegador; os jogos também pagam a máquina de escrever na compilação). Rodada com o formato novo: ver "Medido" da P01 no `runtime/CONTRACT.md` |
| P01 (2) | arquiteto (configs) | projeto `runtime-e2e` e tirar o opt-in do `e2e-f5` | **ACEITO em parte**: o projeto `runtime-e2e` existe (grupo 1, um arquivo por vez; o `npm run gate -- runtime` o inclui). **DECIDIDO: o `e2e-f5` continua OPT-IN** (`NOVELO_E2E_F5=1`): é MEDIDA de ~330 s com CPU emulada (p95 por slide) — no portão global, com os 230 arquivos disputando a máquina, mediria a carga; a conferência "montado = resolvido" já roda no portão em happy-dom (1.062 slides, `dom-f5`). Roda na V08 e em toda mudança do resolvedor/fonte |
| P01 (3), verificação da V02 | V02 → arquiteto do editor | a prévia do editor resolver pelo `resolvingSlideSource` (fala no evento; cadeia que não fecha = aviso) | **ACEITO** (a V02 está encerrada: aplicado pelo arquiteto; `doc-source.ts` + 2 testes) |
| P01 (5) | P02 | como usar os ganchos (`canSkip`, `lineComplete`, `advance`, `snapshot`/`rollback`, `swipe`, `textScale`, `resolved`) | **ENCAMINHADO à P02** (está no `runtime/CONTRACT.md`, Pedido 5) |
| P01 (pendência), I01 (pendência) | dono do player | o playthrough longo do ep3 (`e2e-real`, opt-in) para no `endShow` do `ep3.s2880` — ANTES e DEPOIS da P01/I01 | **ENCAMINHADO à P02** (dona do `player/src/**`: o "quem abriu o capítulo" do `endShow`) |
| I01 (2), V02 (12), V04 (4), V05 (7), V06, V07a | arquiteto do editor | remendo dos 4 testes do JANTAR real (798 → 799 com os papéis) | **ACEITO** (o v2 da I01, conferido: 40/40; portão global verde) |
| I01 (6) | arquiteto do editor | regra 1 do "semelhante" = mesmo papel E mesmo kit (geometria + largura) | **ACEITO com ajuste**: a etiqueta do NOME (`speaker`) casa pela ALTURA, não pela largura — medido nos 3 jogos: o JANTAR tem um kit de etiqueta (altura 34 pt) com 7 larguras (o nome); pela largura seriam 640 das 733. Caixa de fala pela largura (a proposta). V07/E15 avisados pelo `similar.ts` |
| I01 (1) | arquiteto da F5 | `WARNING_CODES['text.roleAmbiguous']` (`info`) | **ACEITO** (o contorno troca sozinho; 0 casos nos 3 jogos) |
| I01 (5) | arquiteto | registrar `params.textRoles`, o passo 5b e os módulos `roles/` (e o topo do CONTRACT do importador) | **ACEITO** (tabela acima; topo do `importer/CONTRACT.md`) |
| I01 (3) | arquiteto (barril do importador) | reexportar `markTextRoles`, `textRoleParams`… | **ADIADO** (sem consumidor; a V07 marca "as caixas que sobram" no editor — se precisar do mesmo passo, pede com o caso) |
| I01 (4) | arquiteto/E06 | a regra 2 do "semelhante" no formato | **ADIADO** (dois lugares com as MESMAS constantes, conferidos por teste; mover é refatoração sem efeito para o usuário) |
| I01 (7) | arquiteto do editor (`io/migration.ts`) | "Desmarcar fala" num objeto com patch gravado ANTES da I01 | **ADIADO** (0 casos: os 3 jogos não têm `patches/editor.json`; volta com o 1º caso real — o roteiro do JANTAR da V08) |
| I01 (8) | arquiteto do importador | `PatchExtra.acceptHash?` | **ADIADO** (o contorno do `role-patches.ts` — cópias com o hash do convertido — está testado; sem 2º consumidor) |
| I01 (P01/P02) | P02 | `fitSpeech` com escala > 1 encolhe parte do texto ABAIXO do original (piso ≥ 1 quando a escala pedida é > 1) | **ENCAMINHADO à P02** (o critério "3 tamanhos sem transbordo nos 3 jogos" é dela; a mudança é uma linha do render — `SPEECH_FIT_FLOOR` — e o arquiteto de plantão aplica com a medida dela) |
| P03 (1) | arquiteto do editor | ratificar o `FINDING_TEXT` dos `vn.*`; mostrar `alsoIn` no painel | **ACEITO** ("Aparece também em mais N slides: corrigir aqui corrige todos.") |
| P03 (2) | P04 → arquiteto | `alsoInText` neutro | **ACEITO** ("(também em N slide(s): …)") |
| P03 (3), P04 (1) | arquiteto da F5 | registrar a P03 e a P04; contar as aceitações da guarda | **ACEITO** (tabela acima; 4/4 — ver o item de saída) |
| P03 (nota) | — | `app-window.test.tsx` "botão direito numa miniatura" vermelho | **RESOLVIDO** (era a V02 em andamento; verde no portão global) |
| P04 (3) | arquiteto (`assets/src/build.ts`) | `planFingerprint` com `project.characters`; opcional: `referencedMedia`/`unpublishableImages` resolverem sozinhos | **ACEITO** (impressão digital); o opcional **ADIADO** (o `buildSite` passa as seções resolvidas; sem outro consumidor) |
| P04 (7) | arquiteto | `timeout` nos 2 testes lentos com a máquina carregada | **ACEITO** (30 s) |
| P04 (5) | V02/arquiteto do editor | `dev/preview-route.ts:871` e `dev/project-write.ts:121` com a guarda padrão | **ACEITO** (o `preview-route` aceita; o `project-write` já aceitava desde a V02) |
| P04 (6) | arquiteto (barril da CLI) | exportar `resolveProject`, `vnStatsLine`, `VnStats` | **ADIADO** (sem consumidor: o Publicar recebe `BuildResult.vn`) |
| P04 (pendência) | quem publica | refazer os sites `local/dist/<id>` depois da reimportação da I01 | **ACEITO** (arquiteto, 17/10): os 3 sites refeitos com o código da W9 (player com a P01; pedaços com `text.role`; mesmas opções — sem `--site-url`, como antes): SUB 140,14 → 140,38 MB, Salve 12,02 → 12,23, JANTAR 27,00 → 27,21 (todas as variantes e o áudio do cache; 5,6 / 1,9 / 3,7 s). A "linha de base" do `cli/test/build-f5` volta a rodar |
| V02 (1) | arquiteto do editor (`thumbnails/delete.ts`) | Delete numa base com objeto do mundo que volta oculto = a janela da base | **ACEITO** |
| V02 (2) | arquiteto (`clipboard/package.ts`) | copiar o CRU e colar a família com um mapa; colar SOZINHO noutro capítulo pergunta | **ADIADO** (contorno seguro: colar slides = cópia CONGELADA do resolvido — mesmo palco, nada se perde; Duplicar/arrastar pelas miniaturas mantém o vínculo; volta com a V09, que arrasta famílias, ou com o teste com pessoas) |
| V02 (3) | arquiteto (`doc/commands/verify.ts`, `verify/relative.ts`) | Converter links relativos sobre o cru, no slide que define | **ADIADO** (nenhum projeto com F5 tem link relativo herdado — os importados não têm F5; a recusa explicada fora de "Sequência toda" protege) |
| V02 (4) | arquiteto (`doc/refs.ts`) | herança não é referência de navegação | **ACEITO** |
| V02 (6), V05 (5), V05 (8) | arquiteto (store × `reach-watch.ts`) | gancho "depois de aplicar"; a frase do alcance de uma edição do LAYOUT fora do gesto; a frase não esconder o resultado quando a janela fecha no mesmo clique | **ACEITO** (`store.noteEntry`; a frase do layout calculada depois do quadro; o contorno da V05 — fechar numa microtarefa, layouts por `push` — continua valendo e pode sair quando a V05 for mexida) |
| V02 (7), V04 (1), V05 (4) | arquiteto do editor (faixa) | Desvincular/Restaurar herança/Novo passo/Excluir base; Falante…/Expressão da fala…/Criar personagem; Criar layout a partir da seleção | **ACEITO** (Jogo › Fala, Vínculo, Personagens, Layouts de Jogo). "Fechar Modo de Exibição Mestre" na faixa: **DESNECESSÁRIO** (o Slide Mestre é uma janela modal com o Fechar dela; a faixa fica atrás) |
| V02 (8), V04 (3), V02 pendência (g) | V03 | `speech.newLine` num passo com layout; "Concluir migração antes" num projeto em migração; Ctrl+1..9/Falante ▾/expressão/lado da fala com `line`; as 30 no Modo Roteiro | **ENCAMINHADO à V03** |
| V02 (9) | arquiteto (menores) | `transition.ts` com `rawSlide`; lint/índice de texto/links relativos contarem o herdado uma vez | **ADIADO** (cosméticos: os campos próprios são iguais no visto; as contagens repetidas só existem em projeto com F5 — revisitar com a V09/V08) |
| V02 (10), V04 (2), V05 (3), V06 | arquiteto | ratificar os arquivos fora da matriz | **ACEITO** (tabela acima) |
| V02 (11), V05 (6) | arquiteto de plantão | `LINKED_BY_DEFAULT = true` e o "Novela visual" com layout (marco 2 da V05) quando a P01 entrar no portão global | **ENCAMINHADO à V03 (onda 2)**: a P01 está no portão global, mas ligar a chave muda o que o Ctrl+Enter faz em TODO projeto — inclusive nos importados "em migração", onde o "Concluir migração antes da Nova Fala vinculada" é da V03 (pedido 8 da V02) — e o Novo projeto passa a sair com layout, o que pede trocar os roteiros do E14 que escrevem na caixa da Fala v0 (rodados no Edge). A V03 liga a chave junto com o Painel de Fala gravando `line` (o critério (b) dela já é "gravando `line` em slides vinculados"), regenera o modelo (`templates/generate.ts`), atualiza `doc-link-contract`, `io-templates`, `layouts-templates` e os roteiros do E14. Até lá a Nova Fala só grava vinculados em projeto que já usa a F5 |
| V04 (5) | arquiteto do editor (opcional) | submenu em `MenuItemDef` | **ADIADO** (a janela Expressão da fala… já dá a troca em 1 ação; submenu mexe no menu de contexto de todas as áreas) |
| V05 (1) | arquiteto da F5 (`walk.ts`) | `entrances[].object` no `remapLayoutIds` | **ACEITO** (o contorno do `layout.duplicate` saiu) |
| V05 (2) | arquiteto do editor (`doc/selection.ts`, `format.ts`) | o pseudo-slide `layout:<id>` como slide ativo (o Slide Mestre no palco do editor) | **ADIADO** (o palco próprio do Slide Mestre cumpre o critério (a) — 1 edição = todas as falas; trocar o modelo de seleção afeta todos os painéis e comandos — volta se o teste com pessoas pedir alças/Formatar inteiro no Slide Mestre) |
| V06 (1) | arquiteto do editor (`thumbnails/ext.ts`) | calha condicional | **ACEITO** (`useGutter?`) |
| V06 (2) | arquiteto do editor (`SlideSorter.tsx`) | camadas `component` na Classificação de Slides | **ENCAMINHADO à V09**: o ponto de extensão da Classificação (grade, não lista) sai junto com o caso que a V09 precisa ("o Classificação mostra os mesmos blocos"); o arquiteto de plantão da onda 2 entrega quando a V09 pedir com o caso; até lá, os selos |
| V06 (3) | arquiteto do editor | a meta "p95 ≤ 20 ms rolando 1.071 slides" no arrasto rápido do E14 | **DECIDIDO**: a meta das camadas (V06, V09) é no RITMO DA RODA (120 px a cada 2 quadros, A/B com e sem a camada, build de produção) — como a V06 mediu (16,8 × 16,9 ms); o arrasto rápido do E14 (33 ms, sem camada nenhuma) é a fila das miniaturas da F4 e fica registrado (mudar a fila é fora da F5) |
| V07a (1), (2) | arquiteto da F5 (`resolve.ts`) | retrato mantém o quadro do modelo; `alt` da vaga | **ACEITO** |
| V07a (3) | P03 (`verify/src/touch.ts`) | não contar como alvo de toque o objeto oculto que o mundo não alcança | **ENCAMINHADO à V07** (com o arquiteto de plantão): a regra muda os achados dos 3 jogos importados (hoje iguais byte a byte) — entra medida antes/depois quando a compactação aplicar e o caso (SUB `ep1.s304`) existir no projeto |
| V07a (4) | P04 (`tools/fidelity`) | pular a camada estrutural nos slides com F5 | **ACEITO** |
| V07a (5) | P01 | o Morph pega a visibilidade de um ID compartilhado do slide ANTERIOR | **registrado** (regra mantida; a V07a a reproduz num lugar só, `morphVisibility`) |
| V07a (desvio 11) | arquiteto da F5 | padrão de `redirects.objects` = `none` (o PLANO pedia gravar os dos fundidos) | **DECIDIDO: `none`** — a regra do MUNDO da V07 nunca funde objeto que o mundo alcança, então nenhum save tem estado num objeto fundido; o mapa só espalharia estado velho para a base e as irmãs (e pesaria: `project.json` do SUB 575 K → 1.327 K, parse 2,9 → 13,4 ms). `merged` fica opcional. PLANO_F5 V07a atualizado |
| arquiteto da F5 (item de SAÍDA) | arquiteto da F5 | padrão da guarda → `accept` quando P01, P03, P04 e V02 aceitarem | **ABERTO, 4/4 aceitam** (W9): muda no fechamento da F5 (V08), depois de conferir quem ainda valida sem resolver (importador e patches — de propósito —, `templates/generate.ts`) |

### Pedidos da W8 — decisões do arquiteto de plantão (fechamento, 16/10/2026)

Todos os pedidos dos resultados finais da W8 (trilha de ÁUDIO e arquiteto da F5) e da verificação independente do
áudio (`local/.cache/w8/AUDIO.verify.json`), conferidos no código. Mesmas etiquetas da W6/W7 (**ACEITO** = aplicado,
tabela "W8 — trilha de ÁUDIO e fechamento" acima; **ENCAMINHADO** = vai a uma tarefa do `docs/PLANO_F5.md`; **ADIADO** =
fica com o contorno, com o motivo; **PERGUNTA** = ao Erick, o padrão vale; **MANUAL** = pessoa/aparelho real).

| De | Para | Pedido | Situação |
|---|---|---|---|
| ÁUDIO (11) | arquiteto | barril do `@novelo/assets`: `findFfmpeg`, `FfmpegOption`, `AUDIO_PIPELINE_VERSION`, `ffmpegStaticPath`, `AudioBuildStats`; comentário do topo | **ACEITO** |
| ÁUDIO (12) | editor (via arquiteto) | `userNotes` do Publicar com a frase do guia, sem jargão | **ACEITO** (as duas notas do áudio: sem conversor e conversão que falhou; o guia §2.10 cita a frase nova) |
| ÁUDIO (correção) | arquiteto / dono da CLI | registrar `notices` nas notas do build + `new Set` em `cli/src/commands/build.ts` | **ACEITO** (tabela acima e `packages/cli/CONTRACT.md` "Pendências"); a P04 da F5 parte do arquivo assim |
| ÁUDIO (pendência) | Erick | tocar no iPhone (Safari) um recorte e um laço; ouvir a 96 kbps no celular | **MANUAL** (`docs/TESTE_COM_PESSOAS.md` §5.6; padrão: 96 kbps — se incomodar, `audioBitrateKbps: 112`, uma constante, e o cache refaz sozinho; o SUB fica ~16 MB maior) |
| ÁUDIO (informativo) | arquiteto (guia) | o zip do pacote portátil tem 58 MB (o guia dizia 55) | **ACEITO** (guia §4.1/§4.2) |
| verificação do áudio (minor 1) | arquiteto | o motivo do `findFfmpeg` com uma PASTA levava o caminho local | **ACEITO** (corrigido + teste) |
| verificação do áudio (minor 2) | arquiteto (guia, CONTRACT) | o tempo frio depende da máquina (127,5 s com o PC ocupado × 51,0 s) | **ACEITO** (guia: "de 1 a 2 minutos conforme o PC"; CONTRACT do assets com as duas medições). O aviso "convertendo músicas (só na 1ª vez)" no Publicar fica **ADIADO** para a F7 (publicar com 1 clique; o guia já explica) |
| (fechamento) | arquiteto (formato) | código de aviso de mídia no formato (`WARNING_CODES`) para "áudio sem conversão"/"conversão falhou" | **DESNECESSÁRIO** — `WARNING_CODES` são da IMPORTAÇÃO (o "nada é descartado em silêncio" vale lá); no build nada é descartado (o áudio vai como está) e as notas são texto (`report.notes`, `report.audio.notices`), como as de imagem; o formato continua congelado para a onda 1 da F5 |
| arquiteto da F5 (revisão) | P01, P03, P04, V02, I01 | guarda `{ f5: 'accept' }` junto com o resolvido; pontos do mundo pela linhagem; ganchos do player; `rawSlide` + auditoria; papéis de fala nos importados | **ENCAMINHADOS** (tabela "Pedidos da W8 — F5", abaixo, e as tarefas do PLANO_F5); a **P04** deixa de esperar: a trilha de áudio liberou `assets`/`cli` |
| arquiteto da F5 (revisão) | arquiteto do editor | pontos de extensão: linha fixa da máquina de escrever (Painel de Animação), Pose ▾ (Formatar), papéis (Painel de Seleção), camada da faixa de miniaturas, seletor de alcance | **ADIADO para o esqueleto da onda 1 da F5** (PLANO_F5 §2): sem os consumidores (o `rawSlide` e a auditoria do marco 1 da V02 ainda não existem) a forma seria palpite; cada tarefa tem contorno documentado (menu de contexto, camada própria por cima da lista virtualizada); o arquiteto do editor entrega no molde do E00 quando a onda 1 for disparada |
| arquiteto da F5 (revisão) | arquiteto do editor | `FINDING_TEXT` dos códigos `vn.*` | **ADIADO para a P03** (os códigos nascem lá; o texto entra junto) |
| arquiteto da F5 (revisão) | Erick | perguntas 2 (alcance), 5 (narração do Salve como NVL), 7 (importador marca os papéis) do PLANO_F5 §5 | **PERGUNTA** (padrões valendo; `local/RELATORIO_W8.md` §4) |
| arquiteto da F5 | arquiteto da F5 | padrão da guarda → `accept` quando P01, P03, P04 e V02 aceitarem | **ABERTO** (item de saída da F5) |

### Pedidos da W8 — F5 (arquiteto da F5, 16/10/2026)

Os pedidos que estavam ADIADOS "para a F5" (W6, W7), conferidos no código e encaminhados às tarefas do
`docs/PLANO_F5.md` (lista de entrada no §0 de lá).

| De | Para | Pedido | Situação |
|---|---|---|---|
| E15 (3), E11 (2) | V03 | Ctrl+Enter roteado pelo registro na sessão de texto; `applyRunChange` com passos extras no mesmo commit | **ENCAMINHADO à V03** (mexe na sessão de texto; os contornos continuam até lá) |
| E13 (9), E02 (8) | V02 | ação do store para mudar o documento fora da história | **ENCAMINHADO à V02** (troca o store junto com o slide visto) |
| E06 (4), E15 (2) | V07 (+ dono do importador, opcional) | `TextBody.role` nas caixas dos importados | **ENCAMINHADO à V07** (a compactação marca; o histórico da P02 usa) |
| E12 (5), GAMES (5) | P02 | telas do player reaproveitáveis; ampliar carta com toque longo | **ENCAMINHADO à P02** |
| E14 (pendência) | V08 / arquiteto do editor | mandar ao celular os bytes ainda não gravados | **ENCAMINHADO à V08** (a janela continua avisando e oferecendo "Salvar agora") |
| E08 (3), editor (8) | arquiteto (formato) + render | `Fill { type: 'background' }` para o `useBgFill` | **ADIADO de novo** — não entrou na V01: tipo novo de preenchimento exige render + migração por `origin.raw` e não é da VN; fica como emenda 2 opcional da F5 (PLANO_F5 §6), com o critério "Aplicar a Todos" do E08 pendente |
| E06 (3) | arquiteto (formato) | guias de desenho no projeto | **ADIADO** (ninguém pediu de novo; continua no navegador por projeto) |
| arquiteto da F5 (revisão) | P01 (runtime) | trocar a validação de `runtime/src/dom/game.ts:411` (e a da fonte em memória da prévia) para `{ f5: 'accept' }` NO MESMO commit em que a fonte resolve; `effectiveOverrideOf`/`answersToId`/`effectiveIdentity` nos pontos listados no PLANO_F5 P01 (`render/src/node.ts:216`, `core/state.ts:400`, `core/actions.ts:842` e `:880-890`, `handlesFor` e `prepareTimeline` de `dom/game-runtime.ts`, `core/morph.ts:75`); `resolver.forget` ao despejar pedaço | **ENCAMINHADO à P01** (até lá a guarda recusa projeto com campos da F5 — é o seguro) |
| arquiteto da F5 (revisão) | P04 (CLI/build) | `{ f5: 'accept' }` em `cli/src/config.ts:416` e `cli/src/server-preview.ts:189` junto com o build sobre o resolvido | **ENCAMINHADO à P04** (a trilha de áudio LIBEROU `assets`/`cli` no fechamento da W8: a P04 está pronta) |
| arquiteto da F5 (revisão) | V02 (editor) | `{ f5: 'accept' }` em `io/{open,save,fs}.ts` e `preview/doc-source.ts` junto com o `viewSlide` resolvido; `duplicateObjects` (`doc/ids.ts`) tira `aliases` junto com `identity`; `rawSlide` + auditoria dos 44 consumidores de `viewSlide` | **ENCAMINHADO à V02** |
| arquiteto da F5 (revisão) | P03 (verificador) | `{ f5: 'accept' }` no carregamento; códigos `vn.worldOnLayoutSlot` e `vn.worldPoseVsOverride` (com `collectWorldTargets`) | **ENCAMINHADO à P03** |
| arquiteto da F5 (revisão) | dono do importador (I01) | marcar `text.role` `dialogue`/`speaker` pelos perfis (kits A–E do SUB, 4 caixas do Salve, pílula do JANTAR) na onda 1 | **ENCAMINHADO à I01** (padrão novo da pergunta 7 do PLANO_F5; reimportação vale — os 3 estão "em migração") |
| arquiteto da F5 (revisão) | arquiteto do editor | pontos de extensão: linha fixa da máquina de escrever no Painel de Animação (`panes/animation/typewriter-row.tsx`, V02), Pose ▾ no Formatar (`panes/format/pose.tsx`, V04), papéis no Painel de Seleção (`panes/selection/roles*`, V05), camada da faixa de miniaturas (V06 e V09), seletor de alcance na barra de status/faixa (V02); `FINDING_TEXT` dos códigos `vn.*` (P03) | **PEDIDO** (contornos: menu de contexto e camada própria por cima da lista virtualizada) |
| arquiteto da F5 (item de SAÍDA da F5) | arquiteto da F5 | mudar o padrão da guarda para `accept` quando P01, P03, P04 e V02 aceitarem | **ABERTO** (FORMATO §5.3.7; PLANO_F5 §7) |

### Pedidos da W7 — decisões do arquiteto de plantão (16/10/2026)

Todos os pedidos dos resultados finais e das seções "Pedidos" dos CONTRACT da W7 (E14, GUIDE, integrador dos jogos —
player e runtime), conferidos no código. Mesmas etiquetas da W6 (**ACEITO** = aplicado, tabela "W7" acima; **ADIADO**
= fica com o contorno, com o motivo; **PERGUNTA** = ao Erick, o padrão vale; **MANUAL** = pessoa/aparelho real).

| De | Para | Pedido | Situação |
|---|---|---|---|
| E14 (1) | arquiteto | registrar o fim do E14 (PLANO_F4 §0 e E14, EDITOR §6, ROADMAP, CHANGELOG) com a correção final, e o portão GLOBAL | **ACEITO** |
| E14 (2) | Erick | aplicar `docs/TESTE_COM_PESSOAS.md` (5 tarefas × 2 pessoas + registros manuais do §5: QR num Android real, hospedagem real com a pasta e com o .zip, PC sem Node pelo `Novelo.cmd`, pasta real do computador) | **MANUAL** |
| E14 (2) | Erick | pergunta 6 do PLANO_F4 (Ctrl+N × Ctrl+B) | **PERGUNTA** (padrão: perfil português — agora o Ctrl+B salva também com o texto em edição) |
| E14 (pendência) | editor (F5) | mandar ao celular os bytes de imagens/sons ainda não gravados | **ADIADO para a F5** (a janela avisa e oferece "Salvar agora"; a rota da prévia lê do disco) |
| E14 (pendência) | render/editor | Rótulo de Variável sem duplo clique nem cor no menu; Campo de Texto (`<input>`) sem itálico/sublinhado | **ADIADO para a F6** (L03 componentes por formulário; a Página Inicial › Fonte já age no rótulo) |
| GUIDE (1) | E02/arquiteto | guia legível dentro do zip e o `LEIA-ME.txt` apontando para ele | **ACEITO** (`COMO_USAR.txt`) |
| GUIDE (2) | E02/arquiteto | player e editor em dia no pacote e no lançador (checagem do `resolvePlayerDist`) | **ACEITO** (`launcher/freshness.ts` + `resolvePlayerDist` pelo `@novelo/cli/site`; a prévia da CLI com `--player-dist packages/player/dist` continua servindo a pasta como está — é o que a opção pede, e o guia avisa) |
| GUIDE (3) | arquiteto | README: "Situação" (F0), "Jogar" ("não há jogo"), o comentário do `npm run build`, a tabela que falhava no Prettier | **ACEITO** |
| GUIDE (4) | T11 | `PUBLICAR.md` do kit com `--bind 127.0.0.1` | **ACEITO** |
| GUIDE (5) | T11 | `PUBLICAR.md`: 1º push antes de ligar o Pages; fluxo desligado em repositório privado/Vercel | **ACEITO** |
| GUIDE (5) | T11 + E13 | o build lembrar o `--site-url` (ou um campo "Endereço do site" no Publicar) | **ADIADO para a F7** (publicação com 1 clique; contorno: o guia e o `PUBLICAR_SUBTESTE` mandam reconstruir sempre com o mesmo `--site-url`) |
| GUIDE (5) | T11 | comando de zip para jogos grandes | **ADIADO para a F7** (contorno medido: Exportar .zip do editor — SUB 159,7 MB em 2,9 s, caminhos com `/`) |
| GUIDE (5) | player/CLI | mensagem no `index.html` aberto por `file://` | **ADIADO para a F7** (mexer no `index.html` do player pede reconstruir o player e os 3 sites; o guia §3.4/§5 explica) |
| GUIDE (5) | arquiteto | scripts `npm run editor` e `npm run portatil` | **ACEITO** |
| GUIDE (build) | dono do teste | `canvas-tools.test.ts:572` vermelho | **RESOLVIDO** pelo E14 (comportamento novo do Selecionar Tudo; verde no portão do pacote e no global) |
| GUIDE (6), GAMES (4) | Erick | git `user.name`/`user.email` com o e-mail noreply no repositório do site; criar o repositório e ligar o Pages (ou a Vercel); Wi-Fi como Privada + Node no firewall; QR e link publicado num Android de verdade; no PC do amigo, Desbloquear/aviso do Windows/`COMO_USAR.txt`; direcional compacto, dica do cursor, pulso do ▶ e a pergunta do "Baixar capítulo" no aparelho | **MANUAL** (`local/RELATORIO_W7.md`) |
| player (1), runtime (1) | arquiteto | registrar a API aditiva e os ganchos da W7 | **ACEITO** (tabela "W7") |
| GAMES (2) | Erick | pergunta 8 do PLANO_F2 (JANTAR 214 só pelo ▶) | **PERGUNTA** (padrão: o patch da G8 fica; o pulso do ▶ dá o retorno com qualquer resposta) |
| GAMES (3) | dependência | ffmpeg para reencodar a música do SUB (Opus/AAC ~96 kbps) e os 3 WAV | **ADIADO** (pedido de dependência em `docs/DEPENDENCIAS.md` "Pedidos pendentes" — decisão do Erick; o "Baixar capítulo" já diz o tamanho antes) |
| GAMES (5) | player (F5) | legibilidade das cartas no celular (toque longo / ampliar carta) | **ADIADO para a F5** (as 249 descrições já não transbordam: 0/66) |

### Pedidos da W6 — decisões do arquiteto de plantão (16/10/2026)

Todos os pedidos abertos nos resultados finais e nas seções dos CONTRACT da onda B (E06, E08, E10, E11, E12, E13, E15)
e dos jogos (G7b, G8), conferidos no código. Mesmas etiquetas da W5: **ACEITO** = aplicado (tabela "W6" acima);
**ENCAMINHADO** = vai para a tarefa que o usa (o E14 recebe a lista exata no PLANO_F4, seção E14); **ADIADO** = fica com
o contorno da tarefa, com o motivo; **PERGUNTA** = ao Erick (o padrão vale); **MANUAL** = registro com pessoa/aparelho
real. Pedidos a tarefas ENCERRADAS (todas, menos o E14) vão ao arquiteto de plantão.

| De | Para | Pedido | Situação |
|---|---|---|---|
| E06 (1) | arquiteto (E05) | ativar as guias inteligentes (`SNAPS()` preguiçoso + `canvas/snap.ts`) | **ACEITO** |
| E06 (2), E11 (4), E12 (1), E10 | arquiteto (E03) | `app.test.tsx` ("Colar" planejado) e `commands-ui.test.ts` (F5 planejado) | **ACEITO** ("Layout" e um planejado sintético) |
| E06 (3) | arquiteto (formato) | lugar no projeto para as guias de desenho | **ADIADO** (formato congelado; hoje no navegador por projeto — volta com a F5/V01 se alguém pedir) |
| E06 (4), E15 (2), editor (12) | T03/T05 (importador) | `TextBody.role` `dialogue`/`speaker` nos importados | **ADIADO** (o "semelhante" acha as 798 do JANTAR e o "Marcar como Caixa de Fala" do E15 marca com um clique; volta na F5/V04 Personagens) |
| E06 (5) | E08 | Formatar em TODOS os semelhantes só com a propriedade mexida | **ACEITO** (aplicado pelo arquiteto em `panes/format/apply.ts`) |
| E06 | arquiteto do editor (`e2e/support.ts`) | projeto NOVO gravado no cenário dava 404 nas imagens (`assetRoots`) | **ACEITO** (no servidor: projeto que só existe na raiz usa a própria pasta) |
| E08 (1) | E02/arquiteto | (a) variante de cor desconhecida não lembrada + original com `no-store`; (c) levar o `color-bake` ao `io/assets.ts` | (a) **ACEITO**; (c) **ADIADO** (o contorno do E08 assa no navegador e foi medido no Edge, antes e depois de gravar e recarregar; mover é refatoração sem efeito para o usuário — as cores do disco na PASTA DO COMPUTADOR continuam "aproximadas", pendência do E08 para a F7) |
| E08 (2) | arquiteto do editor (matriz) | camada `canvas/layers/insert.tsx` para a prévia das ferramentas | **ACEITO na matriz** (PLANO_F4 §3: o caminho é do E08; o `<g data-insert-preview>` de hoje funciona e fica até alguém mexer) |
| E08 (3), editor (8) | arquiteto (formato) + render | `Fill { type: 'background' }` para o `useBgFill` | **ADIADO** (formato congelado na F4; entra com a liberação do formato da F5/V01 — o critério "Aplicar a Todos atualiza as formas `useBgFill`" fica pendente, registrado no E08) |
| E08 (4) | E06 | Ctrl+V de imagem de fora pelo `insertImageFiles` | **ADIADO** (o `pasteImage` do E06 já faz asset pelo hash + `PendingAssets` + tamanho natural limitado ao slide; unificar quando um dos dois mudar) |
| E08 (5), E12 (2), E03 (1) | E14 (`e2e/smoke.ts`) | a fumaça fechar as janelas do F5/Shift+F5/F12 (Esc) antes do PageDown — CONFIRMADO: para na linha 188 | **ENCAMINHADO ao E14** |
| E08 (6) | E02/arquiteto | "Recuperar…?" só com bytes de imagem sem uso | **ACEITO** |
| E10 (1), E07 (6) | runtime (T07) | `morphContentKey` de grupo com as partes ordenadas | **ACEITO** (0 pares mudam nos 3 jogos) |
| E10 (2) | E05/arquiteto | Esc desarma o Pincel de Animação | **ACEITO** (`animation.cancelPainter`; com objeto selecionado o Esc do palco limpa e o pincel desarma junto, como antes) |
| E11 (1), E12 (6), editor (10) | dono do `@novelo/verify` | `flow.tapAnywhereMenu`, "grupo Ao Clicar que nunca toca num slide de fala", texto < 12 px no projeto inteiro | **ADIADO para a F6** (L-tarefa do Verificar: código novo no `VerifyCode` exige título/explicação no `FINDING_TEXT` do E13 — de propósito); até lá o editor avisa pela regra local (`actions/lint.ts`) e a prévia confere o slide da tela (`preview/legibility.ts`) |
| E11 (2) | arquiteto (E09) | `applyRunChange` com passos extras no MESMO commit (link de trecho + regras = 1 entrada) | **ADIADO** (hoje 2 entradas, cada Ctrl+Z deixa estado coerente — testado; a F5/V02–V03 mexe na sessão de texto) |
| E11 (5), E04 | E03/arquiteto | a dica do Fluent aberta na faixa engole o 1º Esc de qualquer janela modal | **ENCAMINHADO ao E14** (pendência da onda A; correção geral em `openModal`; as janelas do E11 têm o contorno `closeOnEscape`) |
| E12 (3) | E03/arquiteto | "Ver como Celular" na faixa | **ACEITO** |
| E12 (4), editor (6) | T11 (CLI) | `novelo preview --host` com token/sobreposição/SSE | **ADIADO para a F7** (a rota do E12 faz tudo isso dentro do editor; a CLI só precisa quando houver QR fora do editor) |
| E12 (5) | player (T10/G7) | telas do player reaproveitáveis (pausa, slots, cartão, controles) num ponto de entrada sem o boot | **ADIADO para a F5** (histórico/pular lidos/caixa em retrato mexem nessas telas) |
| E12, G7b, G8 | Erick | QR no Android de verdade (rede Privada + permitir o Node); cursor de toque e a série num Android de verdade | **MANUAL** (E14 para o QR; PLANO_F2 §4 para os jogos) |
| E13 (1), (2) | arquiteto/T11 + E02 | entrada só do build na CLI + empacotar no pacote portátil com o `vite` de fora | **ACEITO** (`@novelo/cli/site`; Publicar medido no pacote — PLANO_F4 §0) |
| E13 (3) | T11 (CLI) | `BuildOptions.danglingRefs: 'warning'` e `checkPublishable` reconhecer `patches/editor.json` | **ADIADO** (o contorno do E13 — cópia de trabalho com os links quebrados tirados e a liberação dos patches do editor — está medido e testado; mexer no build da CLI fica para quando outro cliente precisar) |
| E13 (4), (7) | arquiteto | ratificar `src/doc/commands/verify.ts` como do E13 | **ACEITO** (PLANO_F4 §3) |
| E13 (5) | arquiteto (E02) | Arquivo › Publicar no Backstage | **ACEITO** |
| E13 (6) | arquiteto (dependências) | `fflate` nas devDependencies do editor | **ACEITO** |
| E13 (8) | arquiteto do editor | `launchEdge` com `--disable-features=UseEcoQoSForBackgroundProcess` | **ACEITO** (opção `args` + `FOREGROUND_ARGS`; o E14 mede com ela) |
| E13 (9), E02 (8) | E01/arquiteto | ação do store para mudar o documento FORA da história reescrevendo as entradas | **ADIADO** (os 2 contornos — `rebaseProjectId` e `raiseContentVersion` — estão testados com desfazer/refazer; a F5/V02 troca a implementação do store) |
| E15 (1) | E03/arquiteto | Ctrl+1..9 nas teclas do navegador seguradas | **ACEITO** |
| E15 (3) | E09/arquiteto | a sessão de texto rotear o Ctrl+Enter ao registro | **ADIADO** (o contorno `speech/stage-keys.overlay.tsx` é testado com `keyCode` 13 e no Edge com teclado de verdade; sai quando a F5/V03 mexer na sessão) |
| E15 (4) | E03/arquiteto | área inferior com alvo de 44 px no toque | **ADIADO** (o editor é do PC — DECISOES #6 — e a pergunta 9 do PLANO_F4 diz sem "modo toque" na F4; os botões da aba Fala têm a altura da aba e foram tocados no Edge emulado) |
| G7b (1) | arquiteto (`game-runtime.ts`) | `exclusiveDrag` = módulo RODANDO (não o dado do slide) | **ADIADO** (a diferença só existe num slide de módulo não registrado e sem cartão) |
| G7b (2), G4 (6a), G7 (6) | arquiteto (API) | dica do módulo para o ❚❚ (`ctx.ui.pauseButton('touch')`) | **ADIADO** (hoje o ❚❚ some no mouse em TODO minigame rodando; Esc e a pausa do slide continuam) |
| G7b (3) | arquiteto | registros (CONTRATO_MUDANCAS, API do runtime, ganchos do player, pedidos ATENDIDOS nos módulos) | **ACEITO** |
| G7b | G5 | remedir os labirintos de hover sem emulação depois da reimportação da G8 | **FEITO pelo arquiteto** (números no PLANO_F2 §0, "Estado no fim da W6") |
| G8 (1) | arquiteto (G7) | remendo dos 3 testes do player + batalha `ready` + reconstruir + medir no publicado | **ACEITO** |
| G8 (2) | arquiteto/G5 | remendo do `hovermaze-conferencia` | **ACEITO** |
| G8 (3) | arquiteto (G7) | robustez do bot de fluxo (`objectPoint` com folga, sair do laço na troca de slide, `solveCondition` em qualquer `if`) | **ADIADO** (não é defeito do jogo; os contornos estão nos roteiros privados da G8; volta se outro roteiro precisar do `FlowBot`) |
| G8 (4) | G7b/arquiteto (opcional) | mouse inerte no labirinto até entrar na zona (o "tocar em qualquer lugar" do JANTAR 214 de volta no toque) | **PERGUNTA** (PLANO_F2 §4, item 8; padrão: o patch da G8 — o 214 só avança pelo ▶, como no original) |
| G1 (pergunta 6), G2 (pergunta 7) | Erick | chefe do ep2; "menos encontros" | **PERGUNTA** (padrões escritos valem: números do original; só os aleatórios) |

### Pedidos da W5 — decisões do arquiteto de plantão (15/10/2026)

Todos os pedidos abertos nas seções dos CONTRACT (editor, módulos, player) e nos relatórios finais da W5, conferidos
no código. **ACEITO** = aplicado (tabela "W5" acima); **ENCAMINHADO** = vai para a tarefa que o usa (PLANO_F4 /
PLANO_F2 W6); **ADIADO** = fica com o contorno da tarefa, com o motivo; **PERGUNTA** = ao Erick (o padrão vale).
Durante a onda B do editor e a W6 dos jogos, pedidos a tarefas ENCERRADAS (E01–E05, E07, E09, G1–G7) vão ao
arquiteto de plantão.

| De | Para | Pedido | Situação |
|---|---|---|---|
| G1 (2), G7 (1) | arquiteto dos minigames | `player/test/modules.test.ts` vermelho | **ACEITO** (esqueleto do registro; independe do status da batalha) |
| G1 (6) | arquiteto dos minigames | o toque que fecha a pausa chega ao módulo do slide | **ACEITO** (remendo da G1 aplicado + 2 testes) |
| G1 (3) | arquiteto | `setClip`/`createBar` em objeto espelhado | **ADIADO** (contorno `hpAnchor: 'right'` basta ao SUB; volta com jogo novo do editor que precise) |
| G1 (4) | arquiteto | objeto com a timeline terminada numa saída | **ACEITO como norma documentada** (CONTRACT do runtime); `ObjectApi.show()` adiado |
| G1 (5) | arquiteto | `TapSample` com o objeto do hit-test do player | **ADIADO** (contorno `battle/touch.ts`, mínimo de 44 px medido) |
| G1 | Erick | balanceamento do chefe do ep2 | **PERGUNTA** (PLANO_F2 §4, item 6) |
| G2 (2) | arquiteto | `registry.test.ts` aceitar `mouseFollow` | **ACEITO** (`toContain`) |
| G2 (4) | arquiteto | `maze` → `ready` depois da G8 | **ENCAMINHADO à G8** (W6: a troca de status é dela depois da aceitação) |
| G2 (5) | arquiteto/Erick | "Menos encontros" reduz só os ALEATÓRIOS em DECISOES | **PERGUNTA** (PLANO_F2 §4, item 7; o arquiteto não edita a DECISOES) |
| G2 (6), G4 (7) | arquiteto + G7 | 2º dedo durante o arrasto | **ENCAMINHADO à G7b** (tarefa nova da W6: entrada de toque no runtime) |
| G3.3 | arquiteto | `Countdown.wholeLeft` dá `-0` | **ACEITO** |
| G3.9, G4 (5), G6 | arquiteto | `kit-core` 'sorteios' estoura o tempo | **ACEITO** |
| G3.10 | arquiteto | cópias do `createSpawner` na própria camada do compositor | **ADIADO** (não bloqueia; o jogo real cabe — 16,8–17,0 ms; remedir no playthrough da G8) |
| G4 (1) | arquiteto | ordem de desenho (`toFront`/`clone({ below })`) | **ADIADO** (contorno: canos a 0,3 na morte) |
| G4 (6a) | arquiteto | sinal de "a pausa fechou" | **ADIADO**: com o pedido 6 da G1 o quadro do ⏵ não chega ao módulo e o seguinte tem `dt` 0 (o sinal que o Bird usa) — documentado no CONTRACT do runtime |
| G4 (6b) | G7/arquiteto | ❚❚ por cima do palco com o MOUSE em módulo de cursor | **ENCAMINHADO à G7b** |
| G5 (5) | arquiteto | exportar o planejador do labirinto de hover | **RECUSADO por ora** (sem consumidor; se vier, por `@novelo/modules/testing`) |
| G5 (6) | arquiteto | `builtin:hovermaze` no registro | **DECIDIDO: fica como esqueleto RESERVADO** (o teste do player usa o esqueleto do registro; vira o módulo de verdade só no plano B) |
| G5 (7), (8) | G7 | cursor de toque nos slides com `startZone`; mouse fora do palco | **ENCAMINHADO à G7b** (a G7 encerrou sem responder) |
| G5 (9) | arquiteto | plano B (`ctx.hoverAt`) | condicional — só se a G7b recusar o 7 |
| G7 (2) | arquiteto | registrar os aditivos do player/entrada (W4–W5) e tirar a pendência do desenho dos controles no CONTRACT do runtime | **ACEITO** (linha "G7" na tabela W5 acima) |
| G7 (5) | arquiteto | exportar o planejador da G5 para o `FlowBot` | **RECUSADO por ora** (= G5 (5)) |
| G7 (6) | arquiteto | dica do módulo para o ❚❚ no mouse e sinal "a pausa fechou" | = G4 (6): (b) **ENCAMINHADO à G7b**, (a) **ADIADO** |
| G6 (3) | arquiteto | pintar o PREENCHIMENTO pela API | **ADIADO** (o patch de dados da G6 resolve o Salve) |
| G6 (6) | arquiteto | manter pose/cópias até a saída do slide | **ADIADO** (contorno da G6: a seta some no `exit`) |
| G6 (8) | arquiteto | montar o módulo antes da transição de entrada | **ADIADO para a F6** (jogos novos do editor; o Salve se resolve pelo dado) |
| G6 (1), (7); G7 | G7 → G8 | adotar `local/.cache/G6/proposta/salve-cirurgias.json`; reimportar SUB e Salve | **ENCAMINHADO à G8** (W6: `local/projects/*/patches/**` passa à G8) |
| E02 (2) | T11 | `import` em `migrating` | **ACEITO** |
| E02 (3) | arquiteto do editor | `launcher`/`templates` no `tsconfig` | **ACEITO** |
| E02 (4) / editor (5) | T06 | `@novelo/assets/color-ops` | **ACEITO** |
| E02 (8) | E01 | `rebaseProject(id)` no store | **ADIADO**: o contorno do E02 (`rebaseProjectId`, testado também com transação aberta) fica até a F5 mexer no store (V02) |
| E02 (5), E03 (7) | E03 / controles reais | assinantes largos do store (`s.view`, `s.view.ext`) | **ENCAMINHADO** às tarefas que trocam esses controles (E08 Formatar, E09 já entregue → arquiteto) e à medida do E14 |
| E02 (6) | E03/Erick | atalho de Abrir no perfil pt | **PERGUNTA** 6 (PLANO_F4) |
| E03 (1) | E14 | a fumaça fecha as janelas depois do F12 | **ENCAMINHADO ao E14** (dono do `smoke.ts`) |
| E03 (2) | E06 | ícones de Organizar | **ENCAMINHADO ao E06** (onda B) |
| E03 (3), (4), (10) | arquiteto do editor | docs §3.6, `testTimeout`, `INTERNAL_TEXT` | **ACEITOS** |
| E03 (9) | E09 | "começar a digitar" com as KeyTips | **ACEITO** (defesa de uma linha) |
| E04 | E03 | menu de contexto pelo teclado reconhecido pela TECLA; foco de volta depois do Esc; dica que engole o 1º Esc | **ENCAMINHADO** (pendência da onda A: arquiteto de plantão na onda B ou E14; `thumbnails/keyboard-menu.ts` é o modelo) |
| E05 | E04 | "Selecionar todos os slides" com o foco nas miniaturas | **ENCAMINHADO** (idem; o contorno do palco segura a tecla) |
| E05 | T01, T08 | `presetAdjustHandles`; `SlideView.paintedAt` | **ADIADOS** (contornos locais conferidos — 40/40 no Edge; sobem quando outra tarefa precisar) |
| E07 (6) | runtime | `morphContentKey` depende da ordem dos filhos | **ENCAMINHADO ao E10** (transições): decidir medindo nos 3 jogos — mudar a chave muda pares do Transformar nos importados |
| E09 | E04 | `flushPending` no Substituir | **ACEITO** |
| E09 | E05 | Selecionar Tudo da faixa seleciona o TEXTO em edição | **ENCAMINHADO ao E14**: o item fica no menu "Selecionar ▾" a 1280 px e o menu do Fluent devolve o foco ao botão ao fechar — conferir no Edge junto; hoje a edição fecha e grava (estado coerente) |
| E09 | T08 | `measureTextHeight`; `runCss` pelo barril | **ADIADO** (o editor mantém `text/measure.ts`/`text/css.ts`, conferidos no round trip dos 3 jogos) |
| E02, E14 | E14 | remedir o Salvar do SUB com a máquina ociosa; registros MANUAIS (PC sem Node, pessoa sem terminal, pasta real) | **ENCAMINHADO ao E14** |
| W4 | E12 | declarar `@novelo/modules` no editor | **ACEITO** (antecipado) |

### Pedidos da onda 2 — decisões da T13 (13/10/2026)

**ACEITO** = aplicado (tabela acima); **JÁ ATENDIDO** = conferido no código; **ENCAMINHADO** = vai para a
tarefa/fase dona (PLANO_F0 §3, PLANO_F4); **ADIADO**/**RECUSADO** com o motivo.

| De | Para | Pedido | Situação |
|---|---|---|---|
| T10 | arquiteto | (1) registrar a API pública nova de `dom/*` | **ACEITO** (a tabela "API pública" do CONTRACT do runtime já a lista; nada mudou no barril) |
| T10 | arquiteto + T11 | (2) forma do pedaço publicado | **ACEITO**: `SectionFile` só com os slides do pedaço (o player aceita também uma lista) — `types/build.ts`, FORMATO §12 |
| T10 | T08 | (3) `preload = 'metadata'` na mídia do modo `player` | **RECUSADO por ora**, com medida: os vídeos dos 3 jogos têm 0,3–0,6 MB (4 vídeos, 1,7 MB no total) e a mídia do launcher soma 1,5 MB; o "~19 MB" não se reproduz nos projetos atuais. `auto` mantém o áudio sincronizado com a animação na 1ª vez. Reavaliar na F1 com bytes por sessão medidos no Android |
| T10 | T11 | (4) `Range` (206) na prévia | **JÁ ATENDIDO** (`cli/src/server.ts`, `sendFile`) |
| T10 | T08/T12 | (5), (7) informativos | registrados (o pedaço continua com revalidação: ver Pedido 8 do T11) |
| T10 | T08 | (6) comentário falso sobre mídia desanexada | **JÁ ATENDIDO** pelo T08 (FOLLOWUPS r3) |
| T08 (FOLLOWUPS r3) | T10 | `clone()` do hospedeiro de módulos sem `content-visibility` | **ACEITO** (linha + teste; tabela acima) |
| T06 | T02 | (10) `satMod`/`satOff` sem limite | **ACEITO** (tabela acima). O brilho `accent4` satMod 175 % (`#FFC000` → `#FFF000`) segue a mesma regra, conferida com S = 1 no ep2 s1122 |
| T11 | arquiteto | (1) `Project.description`/`Project.cover` | **ACEITO** (formato + CLI) |
| T11 | arquiteto | (2) opções da linha de comando; barril da CLI | **ACEITO** |
| T11 | T10 | (3) `sourcemap: 'hidden'`; `fonts.css` fora do CacheFirst | **ACEITO** (`vite.config.ts`) |
| T11 | T12 | (4) `serveStatic`/`startPreviewServer` com `port: 0`; pasta `.parcial` | informativo (a T12 já usa) |
| T11 | arquiteto | (5) docs (ARQUITETURA §5, VERIFICACAO §5, FORMATO §12) | **ACEITO** |
| T11 | T06 | (6) vírgula decimal no log | **ACEITO** |
| T11 | T06 | (7) `fonts.<hash>.css` | **DESNECESSÁRIO** com o (3): o `fonts.css` agora revalida na rede |
| T11 | arquiteto | (8) pedaços com hash do conteúdo no nome | **ADIADO para a F1, junto com o (9)**: com nome por hash, um jogador com o `build.json` velho na memória pede um pedaço que o build novo APAGOU (404); sem a recuperação do (9) isso troca a mistura silenciosa de versões (slides com IDs estáveis, quase sempre inofensiva) por uma tela de erro. Os dois entram juntos no fluxo de atualização do PWA (F1); até lá o `PUBLICAR.md` explica a janela de 10 min e manda recarregar |
| T11 | T10 | (9) recuperação de versão (reler `build.json` sem cache no 404) | **ADIADO para a F1** (com o 8) |
| T11 | arquiteto | (10) declarar `sharp` na CLI | **ACEITO** (`loadSharp` continua resolvendo pelo `@novelo/assets`: mesma instância do libvips) |
| T12 | T10 | (1) gancho PÚBLICO de amostragem da timeline em `window.__novelo` | **ADIADO para a F1**: a sonda funciona e um nome trocado vira o achado `anim.probe` em todo slide com efeito (não passa em silêncio) |
| T12 | T10 | (2) congelar GIF/WebP animado no `?still=` | **ADIADO para a F1** (a ferramenta já congela com `ImageDecoder`) |
| T12 | arquiteto | (3) opções da CLI da fidelidade | **ACEITO** |
| T12 | arquiteto | (4) `@novelo/runtime/core` | **ACEITO** (a adoção — trocar as cópias conferidas por teste — é do T12) |
| T12 | arquiteto | (5) declarar `@novelo/importer` | **ACEITO** |
| T12 | arquiteto | (6) VERIFICACAO §3 e ARQUITETURA como checagem de sanidade | **ACEITO** |
| T12 | T06/T13 | (7) informativo; (8) número oficial sem filtro | (8) feito: `novelo fidelity` completo dos 3 jogos (VERIFICACAO §3) |
| editor | arquiteto | (1) lint/format com `.tsx` | **ACEITO** |
| editor | arquiteto | (2) declarar `@novelo/*` no editor | **ACEITO** |
| editor | T01, T08, T06 | (3) alças `ahLst`; (4) `paintedAt`; (5) `color-ops` puro e miniaturas | **ENCAMINHADOS** às tarefas da F4 que os usam (E05, E05/E06, E02/E04/E08) — o dono implementa quando a tarefa chegar |
| editor | T11 | (6) `import` recusa pasta com `editor.json`; `build` por função; prévia `--host` com token/SSE | recusa sem `--force` e `build` por função: **JÁ ATENDIDOS** (agora com `--force` e `buildSite` no barril); prévia com token, sobreposição e SSE: **ENCAMINHADA** ao E12 (F4) |
| editor | T10 | (7) `createGame` com fonte em memória; começar no início de um capítulo | **JÁ ATENDIDO** no runtime (`createGame({ slides })` aceita qualquer `SlideSource`; `start({ chapter: { id, mode: 'start' } })`); o resto é do E12 |
| editor | arquiteto + T10 + render | (8) `Project.titleSlide`; `Fill { type: 'background' }` | **ENCAMINHADO à F4** (E08/E11): tipo + migração + render juntos, quando o editor precisar |
| editor | arquiteto | (9) `goto` não segue `redirects` | **DECIDIDO: não segue** (comentário normativo em `Project.redirects`; o runtime já era assim) |
| editor | T09 | (10) `flow.tapAnywhereMenu` e as outras regras | **ENCAMINHADO** à F4 (E11) |
| editor | arquiteto | (11) docs (ARQUITETURA/ROADMAP apontarem para EDITOR/PLANO_F4) | **ACEITO** |
| editor | T03/T05 | (12) `TextBody.role` de fala/falante | **ENCAMINHADO** à F4 (E06/E15): muda a importação dos 3 jogos; entra com a tarefa que usa |
| editor | T08 | (13) `measureTextHeight` | **ENCAMINHADO** à F4 (E09) |
| editor | arquiteto | (14) `forEachReference` sem cópia | **ACEITO** |
| player | arquiteto | (1) dependências de teste do player | **ACEITO** |

### Pedidos da onda 1

Decisões do arquiteto de plantão no fim da onda 1 (12/10/2026) sobre TODOS os pedidos das seções
"Pedidos" dos `CONTRACT.md` e dos relatórios finais. **ACEITO** = aplicado (ver "Mudanças feitas");
**JÁ ATENDIDO** = conferido no código atual; **ENCAMINHADO** = vai para o dono/onda seguinte (PLANO_F0
"Estado da onda 1"); **ADIADO**/**RECUSADO** com o motivo. Pendências de ADOÇÃO pelos donos estão em
PLANO_F0.

| Data | De | Para | Pedido | Situação |
|---|---|---|---|---|
| 2026-10-12 | T01 | arquiteto | registrar `GeometryFormulaError` (aditivo) e que `evaluateCustomGeometry` já cobre a armadilha 6 do importador | **ACEITO** (ratificado; armadilha 6 aponta para o T01) |
| 2026-10-12 | T01 | T02/T08 | o `a:prstGeom` de `a:ln/a:extLst/ask:lineSketchStyleProps` (contorno esboçado) é só o preset ORIGINAL; a geometria é o filho direto de `p:spPr` | **ACEITO** como armadilha 7 do importador; o T02 já lê só filhos diretos de `p:spPr` (conferido em `shapes/geometry.ts`) |
| 2026-10-12 | T02 | arquiteto | (1) `fakeImportContext` com `createAssetRegistry` | **JÁ ATENDIDO** (1ª passada) |
| 2026-10-12 | T02 | arquiteto | (2) documentar a ordem real do `importProject` e a semântica de `only` | **ACEITO** (`context.ts`, ARQUITETURA §4, CONTRACT do importador) |
| 2026-10-12 | T02 | arquiteto | (3) escala composta de grupo aninhado; (4) `trimEndMs` = cortado do fim; (5) código `project.integrity` | **JÁ ATENDIDOS** (1ª passada); agora também em FORMATO §2.2/§6 |
| 2026-10-12 | T02 | arquiteto | (6) `Fill { type: 'background' }` para `useBgFill` + código para o caso aproximado | código `fill.backgroundApprox` **ACEITO**; o tipo de preenchimento **ADIADO para a F4** (a emulação é exata no player: 83 casos, ~2 %; o tipo novo exige render + migração e só serve ao editor). Migração prevista a partir de `origin.raw['p:sp@useBgFill']` |
| 2026-10-12 | T03 | arquiteto | (2) `ObjectOrigin.rasterCandidate` + padrões omitidos no FORMATO §6.2 | **ACEITO** (adoção pelo T03 pendente) |
| 2026-10-12 | T03 | arquiteto | (3) expor `convertTextBodyDetailed`/`textInheritanceFor` no barril | **RECUSADO por ora**: sem consumidor fora do pacote (o CORE importa por caminho relativo). Reabrir quando o editor/CLI precisar (F4/F7) |
| 2026-10-12 | T03 | arquiteto | (4) `fakeImportContext` sem dimensões | **JÁ ATENDIDO** (= Pedido 1 do T02) |
| 2026-10-12 | T03 | arquiteto | (5) FORMATO §6.2: aparência de link resolvida no trecho | **ACEITO** (`text.ts` na 1ª passada; FORMATO §6.2 agora) |
| 2026-10-12 | T03 | arquiteto + T02 | (6) `FontCollector.has` | **ACEITO** e integrado (`import.ts`, apoio de testes, `text/convert.ts`) |
| 2026-10-12 | T03 | arquiteto/T05 | (7) passo de projeto que poda corpos de texto vazios sem alvo | **RECUSADO na F0**: gzip ~5 KB por capítulo, `JSON.parse` ~6 ms, seções em pedaços de 50 slides; o editor pode querer as caixas. Reavaliar na F1 com medida no Android, de preferência no BUILD (projeto intacto) |
| 2026-10-12 | T04 | arquiteto | (3) códigos `anim.targetMissing`/`anim.approx`; `resolveTransitionSound`/`pruneTimeline` no barril? | códigos **JÁ ATENDIDOS** (1ª passada; adoção pelo T04 pendente). Barril: **RECUSADO** (só T02/T05 usam, dentro do pacote) |
| 2026-10-12 | T04 | arquiteto/T13 | (4) números de referência do PLANO T04 (4.220 efeitos, 5.945 anim, 4.044 set, 62 animMotion, 180 fade sem dur) | **ACEITO** (PLANO_F0 T04, VERIFICACAO §5) |
| 2026-10-12 | T04 | T07/T08 | (5) FYI: números com expoente/ponto inicial nos caminhos; `tmFilter` não monótono | informativo (T07 e T08 já tratam; nada a mudar) |
| 2026-10-12 | T04 | arquiteto | (7) regra de LETRA do typewriter (grafema × code point) | **DECIDIDO: grafema** (1ª passada), desvio do PowerPoint registrado em FORMATO §7.3 (2 typewriters em 6 jogos terminam até 300 ms antes; nada se sobrepõe). `KNOWN_LETTER_DIVERGENCES` do teste do T04 continua |
| 2026-10-12 | T04 | arquiteto + Erick | (9) duração de transição sem `p14:dur` | **ACEITO, opção (b) na regra do formato** (sem reimportar): sem `p14:dur` vale o `spd` em qualquer tipo; `TRANSITION_DEFAULT_MS` vazia. As 185 Morph sem dur passam de 2 s para 0,5/0,75/1 s. Reversível pela tabela; fica como confirmação para o Erick (pergunta 5 do PLANO) |
| 2026-10-12 | T05 | T11 | (3) CLI `import`: ler `patches/*.json` e passar `dataDir` | **ENCAMINHADO ao T11** (onda 2) |
| 2026-10-12 | T05 | arquiteto/Erick | (4) privacidade: identificadores estruturais nos perfis embutidos | **MANTIDO na F0** + pergunta ao Erick (PLANO, pergunta 6): antes de qualquer push público, decidir se `subteste.json`/`salve.json` vão para `local/` (o catálogo já aceita caminho de perfil) |
| 2026-10-12 | T05 | arquiteto | (6) códigos de DADOS | **ACEITO** (`data.file`, `data.ignored`; adoção pelo T05 pendente: `DATA_PARSE`/`DATA_IGNORED`) |
| 2026-10-12 | T05 | T02 | (7) `createMacroCollector` preencher `byRule` | **ACEITO** e aplicado pelo arquiteto como integração (`import.ts` + apoio de testes) |
| 2026-10-12 | T06 | arquiteto | (1) comentário de `BuildManifest.media` (GIF); (2) `AssetEntry.hasAlpha` | **JÁ ATENDIDOS** (1ª passada) |
| 2026-10-12 | T06 | arquiteto | (3) leitores ZIP/XML do importador num lugar compartilhado | **RECUSADO na F0**: só scripts/testes do T06 os importam por caminho (somente leitura, typecheck verde). Pacote `ooxml` comum quando o editor importar no navegador (F7) |
| 2026-10-12 | T06 | T02 | (4) `readImageHeader` no registro; (6) WMF/EOT no `sniff` | **JÁ ATENDIDOS** pelo T02 (`probeImageHeader` = invólucro; `image.vector` volta a disparar) |
| 2026-10-12 | T06 | T11 | (5) uso de `buildAssets`/`variantOnDemand`; `game/media` e `game/fonts` são do `buildAssets` | **ENCAMINHADO ao T11** |
| 2026-10-12 | T06 | arquiteto | (7) FORMATO §6.1: `a14:imgEffect` assado e ICC aplicado são MEDIDOS | **ACEITO** (FORMATO §6.1) |
| 2026-10-12 | T06 | arquiteto | (8) reexportar `planImages`/`ImagePlan` | **ACEITO** |
| 2026-10-12 | T06 | T05/T10/T11 | (9) imagens só das tabelas em `images[<AssetId>]` | informativo; **ENCAMINHADO** a T10/T11 |
| 2026-10-12 | T07 | arquiteto | (1) ratificar a API nova do núcleo | **ACEITO** (tabela "API pública" do CONTRACT do runtime) |
| 2026-10-12 | T07 | arquiteto | (2) "o núcleo grava o estado, o host só reflete" no CONTRACT e na ARQUITETURA §7 | **ACEITO** |
| 2026-10-12 | T07 | arquiteto | (3) `fill` ausente = congelado até o fim do efeito; `ppt_*` sem `#` = valor atual | **ACEITO** como emenda normativa (FORMATO §7.1, §9). As chaves `BEHAVIOR_FILL_DEFAULT`/`BARE_PPT_IS_CURRENT` do núcleo deixam de ser desvio (o T07 atualiza os comentários que ainda dizem "desvio") |
| 2026-10-12 | T07 | arquiteto | (4) prettier em `core-runtime.test.ts` | informativo (o arquivo é do T07) |
| 2026-10-12 | T08 | arquiteto | emendar a regra de ampliação do FORMATO §6 com o texto exato | **ACEITO** (FORMATO §6, `objects.ts`, `HitTestOptions`); avisar T09 (já usa) e T10 (PLANO) |
| 2026-10-12 | T08 | arquiteto | `RenderContext.overlay?: boolean` no barril | **ACEITO**; T10 monta o `pauseSlide` com `overlay: true`; o T08 pode trocar o `OverlayRenderContext` local pelo campo do barril |
| 2026-10-12 | T08 | arquiteto | doc de `AssetResolver.imageUrl`: pt do palco | **ACEITO** (parâmetro renomeado `displayPt` na interface) |
| 2026-10-12 | T08 | T10 | canal carry: tirar o `<audio>`/`<video>` da raiz do slide ANTES de `SlideView.dispose()` | **ENCAMINHADO ao T10** |
| 2026-10-12 | T08 | arquiteto | contorno de imagem plana por fora (`Line.align: 'out'` em `p:pic` sem `sp3d`) | **ADIADO para a F1** (T12 confirma com mais casos; hoje só ep2 s668, 2,5 %; DECISOES #19) |
| 2026-10-12 | T08 | arquiteto | registrar a mudança em `render/src/index.ts` (stubs → reexportação; `refresh()`; `HitResult.link`) | **ACEITO** (registrado acima) |
| 2026-10-12 | T08 | arquiteto | `Scene3D` não distingue `a:rot` 0/0/0 explícito de ausente | **RECUSADO até aparecer caso real** (nenhum nos jogos) |
| 2026-10-12 | T08 | T02 | `useBgFill` (83 formas) | **JÁ ATENDIDO** pelo T02 (rodada 3: ep1 ~38 % → 1,9 %, ep2 s693 65 % → 2,5 %) |
| 2026-10-12 | T08 | T05 | regra `df-of` apagava a fala do arco 771–858 do ep1 | **JÁ ATENDIDO** pelo T05 (regra removida; `logic-real` cobra) |
| 2026-10-12 | T08 | T06 | `duotone` assado difere do PowerPoint (~35 % em ~45 slides: ep1 s796–814/839–841, ep2 s419–443) | **ENCAMINHADO** ao T06 com a T12 (conferir a fórmula; o T06 só mediu o ep1 s625) |
| 2026-10-12 | T09 | T11 | (1) CLI: `hasBlockingIssues` no `build`, `report.summary` em `ImportReport.flow`, `files` e `freeFontFamilies` no `verifyProject`; agrupar `VERIFY_CODES` no relatório | **ENCAMINHADO ao T11**; `VERIFY_CODES` ficam separados de `WARNING_CODES` (FORMATO §11.3), o relatório mostra os dois e `flow.incomplete` no topo |
| 2026-10-12 | T09 | arquiteto | (2) registrar a regra relaxada de ampliação | **ACEITO** (= pedido do T08) |
| 2026-10-12 | T09 | arquiteto/T07 | (3 a–h) confirmar a semântica assumida | **CONFIRMADA** e escrita no formato (FORMATO §5.1, §5.6, §5.7, §8.2; `slide.ts`, `project.ts`, `actions.ts`); (h): `retry` SUBSTITUI a pilha pela do checkpoint — o texto "limpa em retry" estava ambíguo |
| 2026-10-12 | T09 | arquiteto | (4) ratificar os exports aditivos do barril do verificador | **ACEITO** |
| 2026-10-12 | T09 | T08 | (5) `uiOnly` na ampliação | **JÁ ATENDIDO** pelo T08 (`uiReaches`) |
| 2026-10-12 | T09 | T10/T08 | (6) campo de texto nativo não dispara o "tocar em qualquer lugar" | **ACEITO** no formato (§5.1, §6); **ENCAMINHADO ao T10** (garantir no jogo) |

## Propostas (revisão adversarial T14 — 12/10/2026)

Revisores: **FID** = fidelidade do importador; **RT** = runtime/editor. Detalhes das divergências em
ARQUITETURA §10.

| # | Proposta (resumo) | Evidência (resumo) | Prioridade | Decisão |
|---|---|---|---|---|
| FID-1 | preenchimento próprio de `p:pic`; `fillRect` | 54 `p:pic` com `solidFill` (ep1 9, ep2 45) | maior | **adotada**: `ImageObject/MediaObject.fill` + `stretchInsets` (composição em `crop` não é exata) |
| FID-2 | `$` em `fmla` é o valor interpolado | Bounce de ep2 (s864/s896/s962) invertido pelo protótipo | maior | **adotada**: FORMATO §7.2, `keyframeValue` implementado e testado com os números do Bounce, bug anotado no protótipo |
| FID-3 | ladrilho "100 %" ambíguo | 92 ladrilhos; DPIs 75–150; `dpi="0"` nos 2.477 `blipFill` | maior | **adotada**: `ImageTile` em pt, `AssetEntry.dpi`, caixa do texto = retângulo de texto (a confirmar na fidelidade) |
| FID-4 | 3D descartado perde dados | câmera em 182+114+42 slides; grupos isométricos; 2.673 extrusões | maior | **adotada**: `Scene3D` (forma, grupo, texto), `origin.raw`, `effect.3d` + `raster` |
| FID-5 | imagem pronta mantendo o vetor | Algerian, Blackadder, Candy Beans; Webdings/Wingdings PUA | maior | **adotada**: `RasterImage`, regra de fontes de símbolos, `text.symbolFont` |
| FID-6 | origem da duração da transição | 185 Morph e 178 fade sem `p14:dur` | maior | **adotada**: `msSource`, `speed`, tabelas no formato, `transitionDurationMs` |
| FID-7 | semântica de `numSld` | launcher s1 (numSld 9), ep3 s120 (999) | maior | **adotada (opção B)**: canal carry por entradas de slide; sem conversão em BGM |
| FID-8 | `tmFilter` | 12 comportamentos | menor | **adotada**: campo + validador + ordem p→smilEase→tmFilter; `applyTimeFilter` (sem código de aviso) |
| FID-9 | regras do `iterate` e `fill` padrão | Salve s72: 925 ms | menor | **adotada**: `iterationUnits`, `effectNaturalDuration`, teste com os números |
| FID-10 | `afterMs` × grupos `click`; gatilho interativo | ep1 s197; 243 Morph com advTm 0; 4 gatilhos com `ppaction://media` | menor | **adotada com ajuste**: passos de `afterMs`; clique do gatilho não chega ao slide; `on.click` roda depois; `ppaction://media` redundante descartado |
| FID-11 | `hit: auto` por tipo; ampliação só de clique | 51 `hlinkHover` em PNGs do JANTAR | menor | **adotada** |
| FID-12 | `tileRect`, `Line.width 0`, `grpFill` | 12 `tileRect`; `w="0"` no Salve | menor | **adotada** (`fill.groupGradient`) |
| FID-13 | tabulação | 31 trechos com `\t` no ep2 | menor | **adotada**: `tabSize` (72) e `tabs` |
| FID-14 | `first` com slide 1 oculto; `loop` | ep2/ep3 slide 4; `loop="1"` nos 6 | menor | **parcial**: `Chapter.onEnd` (pelo perfil, não pelo XML); `first` mantido + pergunta ao Erick |
| FID-15 | armadilhas do importador | `Target="NULL"`, expoentes `E-6`, fórmulas `.3` | menor | **adotada**: CONTRACT (T02/T04), testes `todo` e teste do lexer |
| FID-16 | exemplo de grupo e `custGeom w/h` | ep3 s7 "Next"; 4.084 `custGeom` | menor | **adotada**: exemplo com coordenada negativa; `w/h > 0` obrigatório |
| RT-1 | paralelismo real (worktrees, portão por tarefa, donos) | árvore única sem commit; testes de stub em arquivos sem dono | **bloqueio** | **adotada exceto o commit** (pede autorização do Erick): `npm run gate`, testes por dono, barris, seções de CONTRACT, só arquiteto no formato, T14 antes da onda 1 |
| RT-2 | semântica de lista de ações | `ActionRunResult` sem navegação intermediária | maior | **adotada** (FORMATO §8.1) |
| RT-3 | instantâneo de entrada e autosave elegível | game over do ep1 com "Retornar ao último save" | maior | **adotada**: `entry`, `onEnterApplied`, `isAutosaveEligible`, `latest`, `retry` |
| RT-4 | série × capítulo | `ComeçarEp`/`ContinuarEp`; P1/P2/P3.lab | maior | **adotada com ajuste**: slots `auto:<cap>`, `latest({chapter})`, `VariableDef.chapter`, mundo desfeito por `WorldOverride.chapter`; confirmação com o Erick |
| RT-5 | estado do mundo entre slides | `ChecarSeMorreu`; `Assassinar` | maior | **adotada com ajuste**: `visible`/`textOf`, precedência, `defer`, `objectHidden/objectIdentity`, `<capítulo>:<nome>`; base de outro slide = `true` + aviso |
| RT-6 | pausa como sobreposição com conteúdo | pausa do SUB por capítulo; `Despausar → lastViewed` | maior | **adotada**: `Chapter.pauseSlide`, `resume` |
| RT-7 | toque avança fala no SUB | 2.405 `PassarDlg`; `Dial` | maior | **adotada**: `MacroRule.advance`, `ui`, pipeline único; pergunta sobre o teclado |
| RT-8 | hit test e hover por arrasto | labirinto do ep3; JANTAR 446–461 | maior | **adotada**: regra normativa, `HitResult`, `uiOnly`, hover por quadro, `StartZone` |
| RT-9 | contrato de módulos | ordem de porte da F2b; `RecomeçarBatalha` | maior | **adotada com ajuste**: `outcomes` extras, sem `go.to/next`, `checkpoint`, `config`, `offerRetry`, precedência, `scripts` no build, `storyMode` como preferência |
| RT-10 | música por caminho | a música do game over após "Recomeçar batalha"; a faixa final sem loop | maior | **adotada exceto item 6** (carry no lugar de converter `numSld` em BGM) |
| RT-11 | modelo de entrada | Esc em duas ações; Ctrl numa escolha | maior | **adotada**: teclas únicas, `skip`, eventos semânticos, `Slide.choices`, botão de toque condicional |
| RT-12 | IDs carregam localização | integridade de prefixo; Ctrl+D | maior | **adotada**: IDs opacos, `layout:`, `forEachReference`/`remapIds`; checagem de prefixo removida |
| RT-13 | migração de CONTEÚDO em saves | nomes de cartas; origem compartilhada | maior | **adotada**: `redirects`, `aliases`, `contentVersion`, `saveFixups`, `decodeSaveCode(…, projectId)` |
| RT-14 | patches sobrevivem ao importador | hash do JSON convertido; índices | maior | **adotada**: `sourceHash`, `test`/`insert`, alvos por ID, ordem |
| RT-15 | campos da F5 sem semântica | integridade contradiz herança | maior | **adotada (W8, V01)**: campos liberados com `resolveSlide` puro e integridade sobre o slide resolvido (FORMATO §5.3); até a F4 o validador recusava |
| RT-16 | estado persistente fora dos slots | DECISOES #8, #10, #18d | maior | **adotada**: `PlayerProfile` + migrações, `completeChapter`, `setFlag`, `unlockWhen` contra o perfil |
| RT-17 | histórico, visitados, catálogo de funções | `HISTORY_LIMIT = 100`; `functions` livre | menor | **adotada** (`seen` no perfil em vez do `GameState`) |
| RT-18 | fim de capítulo e auto-avanço | JANTAR créditos → slide 1; launcher | menor | **adotada** (`onEnd` via perfil; `endShow → returnTo`; pergunta do `first`) |
| RT-19 | pilha de chamadas | ficha 391 do Salve | menor | **adotada** (`CallFrame`, limpeza, estouro, reentrada) |
| RT-20 | pedaços de seção e pré-carga | JANTAR sem seções; ~14 MB de JSON | menor | **adotada** (`chunkSlides`, seções sintéticas, `{url,w,h}`) |
| RT-21 | `planMorph` com visibilidade | 251 Morph | menor | **adotada** (`sameId`, grupos como unidade) |
| RT-22 | projeto amigo do git | `importedAt`; ordem duplicada | menor | **parcial**: `serializeDocument`, `importedAt` no relatório; operações de seção na F4 |
| RT-23 | testes de IndexedDB/Web Audio | happy-dom sem as APIs | menor | **adotada** por injeção (sem dependência nova) |
