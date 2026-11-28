# @vnbobo/runtime — contrato

**Responsabilidade:** o motor do jogo, dividido em:

- `src/core/` — SIMULAÇÃO PURA (sem DOM, sem Node; `tsconfig.src.json` checa): estado, intérprete de
  ações, contexto de expressões, timeline compilada/amostrada, plano de Morph, entrada por ações,
  saves, RNG, API de módulos. Dono: **T07 RUNTIME-CORE**.
- `src/dom/` — adaptadores de navegador: orquestrador `createGame`, fonte de slides por `fetch`,
  transições, entrada (teclado/ponteiro/toque/arrasto), áudio (Web Audio), armazenamento, pré-carga.
  Dono: **T10 PLAYER**.
- `src/index.ts` e `src/core/index.ts` (barris, já com todos os exports): **arquiteto**.
- **W4 (13/10/2026):** `src/core/modules.ts` (a API de módulos), `src/dom/module-host.ts` e os trechos de
  módulo de `src/dom/game-runtime.ts` (`runModule`, `startSlideModule`, `startOverlayModule`, `devWinModule`, toque
  `unsupported` com módulo) + `test/dom-modules.test.ts`: **arquiteto dos minigames** (`docs/PLANO_F2.md` §3). O resto
  de `src/dom/**`: **G7** (acabamento F1). Seção "API de módulos da F2b" abaixo.

Cada dono edita só a SUA seção abaixo (e a lista de "Pedidos" dela).

## Partes implementadas pelo arquiteto (referências — não mude o comportamento sem pedido)

`createRng`/`restoreRng` (sfc32, uniforme), `encodeSaveCode`/`decodeSaveCode(código, projectId)`
(`NV1.` + base64url(deflate); recusa save de outro jogo), `smilEase`, `applyTimeFilter`,
`behaviorProgress`, **`keyframeValue`** (`$` na `fmla` = valor interpolado — o protótipo errava),
`effectNaturalDuration`, `DEFAULT_BINDINGS` (uma tecla = uma ação), `RUNTIME_CONFIG`, `defineModule`.
Testes em `test/core-runtime.test.ts`. `effectiveOverride` mudou-se para `@vnbobo/format` (`rules.ts`)
no fim da onda 1 — render, runtime e editor usam a mesma; `core/state.ts` só a reexporta.

## API pública

Tudo o que `src/core/*.ts` exporta sai pelo `export *` dos barris (`src/core/index.ts`, `src/index.ts`).
Ratificado no fim da onda 1 (Pedido 1 do T07; registro em `docs/CONTRATO_MUDANCAS.md`). **O núcleo grava
o estado; o host só reflete**: variáveis, mundo (com `WorldOverride.chapter`), `bgm` da ação `music`,
checkpoint explícito e o IMPLÍCITO de `startModule`/`challenge`, RNG — o host atualiza visão, áudio e
interface (ARQUITETURA §7).

| Arquivo            | Itens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/state.ts`    | `GameState` (`entry`, `visited`, `returnTo`, `callStack: CallFrame[]`), `StateLog`, `newGameState`, `startChapterState`, `continueChapterState`, `retryState`, `cloneState`, `initialVars`, `enterSlide` (histórico/visitados/pilha), `takeEntrySnapshot`, `makeCheckpoint`, `endShowDestination`, `writeWorld`, `baseVisible`, `effectiveOverride` (reexportada do formato)                                                                                                                                  |
| `core/actions.ts`  | `ActionHost` (efeitos: mundo, mídia, áudio, `message`, `prompt`, `pause`/`resume`, `save`, `checkpoint`, `completeChapter`, `setFlag`, `startModule`/`challenge` → `ModuleOutcome`, `runScript`, **`wait(ms, signal)`**, `log`), `ActionContext` (`context: slide/onExit/pauseOverlay`), `CancelSignal`, `runActions` → `{ navigation, executed, failed, aborted }`, `NavigationRequest`, `sequentialRequest`, `GameEvalEnv` (+ `tableDefs?`), `createEvalContext`, `createProfileEvalContext`, `plainTextOf` |
| `core/timeline.ts` | `compileTimeline` → `CompiledTimeline` (`main`/`interactive`/`warnings`; `CompiledGroup`, `CompiledInteractive`), `sampleTimeline` (7º parâmetro opcional `SampleOptions`), `TriggerState` (+ `priority?`), `TimelineSample`, `SampledVisual`, `TargetKey`, `createSlideClock`/`SlideClock`/`SlideClockUpdate` (`cmd` uma vez por disparo), referências `smilEase`, `applyTimeFilter`, `behaviorProgress`, `keyframeValue`, `effectNaturalDuration`                                                           |
| `core/morph.ts`    | `planMorph(from, to, visible)` → pares (`sameId` > `identity` > `!!nome` > nome+conteúdo > conteúdo; grupos como unidade — o conteúdo de um grupo é o dos filhos SEM a ordem, W6, pedido 1 do E10), fadeIn/fadeOut; `morphContentKey`                                                                                                                                                                                                                                                                         |
| `core/input.ts`    | `InputEvent` (ação, ponteiro e SEMÂNTICOS: `click`/`hoverEnter` com `link?: RunLinkRef` do trecho, `text`, `promptAnswer`), `InputFrame.events`, `createInputState`, `InputRecording`, `createInputRecorder`/`InputRecorder`/`replayInput`, `createActionRepeater`/`ActionRepeater` (`skip`)                                                                                                                                                                                                                  |
| `core/save.ts`     | `snapshotSave(state, project, slot, now, 'entry' \| 'current')`, `restoreSave(save, project, index)` → `{ state, runOnEnter, notes }`, `encodeSaveCode`, `decodeSaveCode`                                                                                                                                                                                                                                                                                                                                     |
| `core/modules.ts`  | `GameModule`, `ModuleContext` (`config`, `prefs`, obj, `find`, `all`, tagged, input (+ `taps`/`tapped`), rand, vars, table, audio, ui (+ `toast`), `go.end/win/lose`, `elapsed`, every/after, overlaps, controls + `ControlsOptions`), `ObjectApi` (+ `brightness`, `children`, `highlight`, `setClip`), `ClipInset`, `TapSample`, `clipInsetCss`, `defineModule` — F2b: seção "API de módulos da F2b"                                                                                                        |
| `dom/game.ts`      | `createGame(opts)` (`profile` obrigatório): `start`, `goto`, `pause`/`resume`, `save`, `still`, `on`, `destroy`; `SlideSource` (pedaços; na F5 devolve o slide resolvido), `createFetchSlideSource`                                                                                                                                                                                                                                                                                                           |
| `dom/audio.ts`     | `AudioEngine` (BGM com rampa, SFX, **carry** de `playAcrossSlides`), `AudioContextLike`, `createAudioEngine({ context })`                                                                                                                                                                                                                                                                                                                                                                                     |
| `dom/storage.ts`   | `KeyValueBackend`, `SaveStore` (`latest({chapter})`, `profile`, `saveProfile`), `SaveSlotInfo.chapterId`, `createSaveStore`, `createIndexedDbBackend`, `createMemoryBackend`                                                                                                                                                                                                                                                                                                                                  |
| `dom/browser.ts`   | `attachInput(stage, bindings, sink, { view, startZone, uiOnly, minTargetPt, touchCursor, exclusiveDrag, coarsePointer })` (G7b, W6: cursor de toque nos labirintos, mouse preso no palco, 2º dedo convidado nos slides de módulo — `TouchCursorConfig`, `TOUCH_CURSOR`, `TOUCH_CURSOR_EVENT`, `TouchCursorDetail`), `runTransition`, `createPreloader({ maxDecodedMB, images: slide → {url,w,h}[] })`                                                                                                         |

`core/motion-path.ts` (caminhos de movimento) é interno do núcleo (não sai no barril).

**F8 (S1, 25/10/2026):** a extração mecânica criou módulos internos com UM dono cada
(`core/{eval-functions,expr-cache,menu,passage,chapter-start,end,effect-filter,sensitive}.ts`,
`dom/{saves,revisit,effect-prefs}.ts`) e os ganchos da F8; a API de antes sai pelos mesmos arquivos (reexportações).
Mapa, ganchos e aditivos: seção "F8.S1" no fim.

**Subcaminho `@vnbobo/runtime/core`** (T13, Pedido 4 do T12): o núcleo PURO sozinho (`src/core/index.ts`),
para ferramentas em Node que não podem puxar o DOM (fidelidade, CLI). O barril principal continua igual.

## Semânticas obrigatórias (normativas em FORMATO §5, §7, §8, §10 e no topo de cada arquivo)

- Lista de ações: suspensões (`isSuspendingAction`); navegação acumulada até o fim da lista de nível
  mais alto (wait não a dispara; vale a última; listas aninhadas no mesmo acumulador); aborto descarta;
  `onExit` ignora navegação; falha registrada e ignorada; `unsupported` ignorada.
- `next`/`prev`/`first`/`last` SEMPRE via `resolveSequential`; fim de capítulo = `Chapter.onEnd`.
- Ciclo do slide (`dom/game.ts`): `onExit` → montar → transição → histórico/música/carry → instantâneo
  de entrada + autosave (`isAutosaveEligible`) → `onEnter` (pulado uma vez após save manual) →
  módulo/desafio → timeline → espera. Entrada ignorada durante a transição.
- Avanço: passos de `afterMs` (desde o fim da transição) disparam grupos `click` pendentes e depois
  `next`; `tapAnywhere`: só `ui` recebe clique, 1º toque/confirm completa a timeline, o seguinte roda
  `tapActions`; toque não dispara grupos `click`; `skip` repete a cada `skipRepeatMs`.
- Música (`BgmCue`): ausente continua e nunca herda; `null` silencia; faixa atual = tocando e não
  terminada; volume = faixa × cue com rampa. Carry de `numSld` por entradas de slide, fora do save.
- Pausa = sobreposição (`pauseSlide` ou nativa), congela tudo, nada reinicia; `resume` fecha.
- Mundo: `WorldOverride.chapter` = capítulo atual em toda escrita; `visible:false`/`visibleWhen` vencem a timeline.
- Módulos: rodam se declarados + registrados + `storyMode` desligado (`Slide.module`, `Slide.challenge.module`
  e as ações `startModule`/`challenge`); no `pauseSlide` montado como sobreposição, `Slide.module` roda sem
  checkpoint e fora do modo história; resultado por `go.end` (`skip` = pular); nunca aplicam recompensa;
  checkpoint implícito; tudo que criam é destruído no fim (clones, timers, animações, filtros, recortes,
  controles); `dt` limitado; falha = erro do jogo, nunca trava.
- Determinismo: RNG do estado; relógio injetável; entrada gravável/reproduzível sem DOM.

## T07 — núcleo (`src/core/**`, `test/core-*.test.ts`)

**Estado:** IMPLEMENTADO, conferido nos 3 jogos importados e CORRIGIDO após DUAS revisões adversariais
(12/10/2026). 1ª: direção do Wipe na entrada, prioridade depois do toque, `animBg` por parágrafo,
subcaminhos de movimento, testes de dados reais. 2ª: caminhos de movimento encadeados, Bounce de saída
(`fill` ausente e `ppt_*` sem `#` — Pedido 3, ACEITO pelo arquiteto como emenda normativa de FORMATO
§7.1/§9 no fim da onda 1: deixou de ser desvio), Wipe na saída, custo por quadro,
Prettier de `core-runtime.test.ts` — ver "Correções da 2ª revisão". Zero `NotImplementedError` em
`src/core`. Portão da tarefa verde (`npm run gate -- runtime --paths <src/core/*.ts menos o barril,
test/core-*.ts, este CONTRACT>`): typecheck (inclusive a pureza de `tsconfig.src.json`), vitest do pacote
(97 testes sem projetos importados + 15 `todo` de `dom-*`, T10; com `local/projects/*` mais 21 de dados
reais), Prettier.

### Feito

| Arquivo                         | O quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `core/actions.ts`               | `runActions` (FORMATO §8.1 completo: `when`, suspensões, acumulador ÚNICO de navegação com "vale a última" + aviso, aborto que descarta, `onExit` ignora navegação, `pauseOverlay` devolve a navegação, falha registrada e ignorada, `unsupported` ignorada, profundidade máx. 32); todas as 42 ações; `sequentialRequest` (next/prev/first/last por `resolveSequential`, `next` no último = `Chapter.onEnd`); `createEvalContext` (EXATAMENTE `GAME_FUNCTIONS`) e `createProfileEvalContext` (`completed`/`flag`, sem variáveis); `plainTextOf` |
| `core/state.ts`                 | `newGameState`, `startChapterState`, `continueChapterState`, `enterSlide` (histórico/visitados/pilha por `via`), `takeEntrySnapshot`, `makeCheckpoint`, `retryState`, `endShowDestination`, `writeWorld`, `baseVisible`, `cloneState`, `initialVars`                                                                                                                                                                                                                                                                                             |
| `core/timeline.ts`              | `compileTimeline`/`sampleTimeline` (7 primitivas; iterate letra/palavra/elemento por `iterationUnits`, `backwards`, `pRg`/`charRg`, `animBg`; repeat/autoReverse/accel/decel/tmFilter/speed nos dois níveis via as referências; `fill` padrão; composição "sanduíche" com canal próprio de MOVIMENTO; `ppt_*` sem `#` = valor atual; visibilidade; `cmd`; memória por alvo assentado); `createSlideClock` (passos de `afterMs`, grupos `auto` encadeados, pipeline do toque, sequências interativas com `restart`, `commands(t)` exato)          |
| `core/motion-path.ts` (interno) | caminho M/L/C/Z/H/V (+ relativos), expoentes, `E` final; ponto por COMPRIMENTO DE ARCO em pt; `rAng`                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `core/morph.ts`                 | `planMorph` em passadas globais por regra (sameId > identity > !!nome > nome+conteúdo > conteúdo), só topo, grupos como unidade, só visíveis; `morphContentKey`                                                                                                                                                                                                                                                                                                                                                                                  |
| `core/input.ts`                 | `createInputState` (bordas por quadro, toque rápido não se perde, ponteiro persiste, semânticos em ordem), `createInputRecorder`, `replayInput` (sem DOM, determinístico), `createActionRepeater` (o `skip`)                                                                                                                                                                                                                                                                                                                                     |
| `core/save.ts`                  | `snapshotSave` (`entry`/`current`, `contentVersion`, rótulo = título da seção) e `restoreSave` (redirects com cadeias → aliases → saveFixups → variáveis declaradas → filtros → slide inexistente; tudo também no checkpoint do save)                                                                                                                                                                                                                                                                                                            |

Testes: `core-actions` (intérprete e expressões), `core-state`, `core-save`, `core-timeline`, `core-morph`,
`core-input`, `core-runtime` (referências do arquiteto) e `core-realdata` (dados reais lidos de `local/` em
tempo de execução, `skipIf` sem eles; mensagens só com IDs). Apoio sintético em `test/core-support.ts`
(projeto/host falso; nada de conteúdo real).

`core-realdata` tem duas partes: (1) a cena do protótipo (`local/prototipo/out/scene.json`); (2) os
projetos importados em `local/projects/<id>/` (o que `vnbobo import` grava; outra pasta com a variável
`VNBOBO_PROJECTS_DIR`), 7 testes por jogo: timeline + relógio em todos os slides; toque × fim natural
(estado VISUAL depois do toque = amostra depois do fim natural, tocando a 10/50/90 % de cada slide com
timeline finita); **continuidade** (passo 5 ms em todo slide com posição/tamanho/escala animados: nenhum
salto > 25 pt ou > 0,25 de escala com o alvo visível, fora o recomeço de um `repeat` do próprio objeto);
typewriter em todos os efeitos `iterate`; planos de Morph; todas as listas de ações E cada lista aninhada
sozinha (`else`, `onFull`, `onLose`, `outcomes`… que o estado de Novo Jogo não alcança) com um host
automático; saves de ida e volta. A parte 2 roda sozinha assim que a T13 importar os jogos (~50 s com os 3; o pacote inteiro com eles, 53 s).

### Como o jogo (T10) usa o núcleo

1. Uma navegação aplicada: `enterSlide(state, destino, index, via)` (o `via` do `NavigationRequest`, ou
   `auto`/`tap`/`gameOver`/`retry`/`load`/`startChapter`/`newGame`/`endShow`). `call` empilha e `return`
   desempilha AQUI (não no intérprete: a navegação só vale se for a última da lista).
2. `takeEntrySnapshot(state)` antes do `onEnter` — **não** tire o instantâneo quando o `onEnter` for
   pulado (save manual carregado): sem `entry`, `snapshotSave(…, 'entry')` grava o estado atual com
   `onEnterApplied: true`.
3. Um `createEvalContext` POR SLIDE (lê `env.slide`) e de novo se o objeto `GameState` for trocado
   (load, retry, startChapter); o intérprete muta o estado VIVO.
4. Timeline: `compileTimeline(slide, contagens do render)` + `createSlideClock(tl, slide.advance)`;
   a cada quadro: `clock.update(t)` (`exit` → `sequentialRequest(…, 'next')`), depois
   `sampleTimeline(tl, t, clock.triggers, geometria, palco, undefined, opções)` com
   `opções = { hiddenObjects: (id) => !baseVisible(…) }`, e `clock.commands(t)` para a mídia.
   Passe `clock.triggers` INTEIRO (traz `priority`; montar `{ started }` à mão perde a ordem do
   sanduíche depois de um toque). Toque/`confirm` em `tapAnywhere`: `clock.tap(t)` → `'actions'` roda
   `tapActions`. Visibilidade final = `baseVisible(...) && (amostra.visible ?? true)`.
   Economia (celular): JÁ é do núcleo — o estado de cada alvo cujas trilhas disparadas terminaram é
   reaproveitado (até outro disparo, outro palco ou outra caixa base); pode chamar `sampleTimeline` a
   cada quadro. A `geometria` continua sendo chamada por quadro para os alvos com posição/tamanho
   animados (é como a memória confere a caixa base): mantenha-a barata (caixas em cache no handle). A
   amostra devolvida é nova a cada chamada (pode mexer nela).
5. `ActionHost.wait` usa o relógio do JOGO (a pausa congela a espera).

### Decisões e desvios (com motivo)

- **O núcleo grava o estado; o host só reflete.** O comentário original dizia que o host atualizava o
  estado do mundo. Agora `runActions` grava variáveis, mundo (`WorldOverride.chapter`), `bgm` (ação
  `music`), checkpoint (explícito e o IMPLÍCITO de `startModule`/`challenge`) e o RNG; o host atualiza a
  visão/áudio/interface. Motivo: simulação separada da renderização (regra do Erick) — replay e bot em
  Node chegam ao mesmo estado sem DOM.
- **`ActionHost.wait(ms, signal)` novo** (obrigatório): o núcleo é puro (sem `setTimeout`) e a pausa
  precisa congelar a espera.
- **`GameEvalEnv.tableDefs?` novo** (opcional): campo-chave de tabelas que são listas de objetos
  (`TableDef.key`, padrão `id`). `table()` aceita tabela-objeto, lista de objetos e lista de listas
  (`linha[0]` = chave; campo numérico = coluna) — as formas dos `.lab`.
- **`visible(ref)`/`textOf(ref)`**: `ref` é ObjectId OU nome de identidade (expressões não têm objetos);
  a base no slide atual inclui `hidden`, `visibleWhen` e grupos ancestrais.
- **Composição de animações = sanduíche do SMIL** (substitui × soma × multiplica, por prioridade de
  início), com o MOVIMENTO num canal próprio: como o `animateMotion` do SMIL (transformação
  suplementar), o caminho mais recente SUBSTITUI os de baixo (`additive: sum` soma; nenhum nos jogos) e
  o deslocamento resultante soma por cima de `ppt_x`/`ppt_y` (Fly In etc. continuam por baixo). O
  protótipo somava tudo, e a 1ª versão do núcleo somava os caminhos entre si: dois caminhos encadeados
  davam um salto de 250 pt (o PowerPoint grava o 2º a partir do FIM do 1º, relativo à posição original —
  ver "Correções da 2ª revisão"). Nos presets dos jogos, "o mais recente vence" dá o mesmo que o
  protótipo (os valores mantidos voltam à base).
- **`fill` AUSENTE no comportamento = congelado até o fim do EFEITO, e então sai** — hoje a regra
  NORMATIVA de FORMATO §7.1 (emenda do fim da onda 1, Pedido 3 ACEITO; antes era desvio do texto
  antigo, que dizia `remove`). A chave `BEHAVIOR_FILL_DEFAULT` em `core/timeline.ts` ficou só como gancho
  de calibração (`'remove'` = o texto antigo). Com `remove` no fim do próprio comportamento, o Bounce (entrada e saída 26) salta no meio:
  o achatamento `to [1, 0,6]` some antes do `to [1, 1]` que parte dele, e a queda da saída volta ao lugar
  antes dos quiques. "E então sai" (e não "mantido depois do efeito", a alternativa do revisor) foi a
  mudança MÍNIMA do texto do formato e preserva o padrão do PowerPoint de gravar a posição das SAÍDAS
  sem `fill` (o objeto que sai e volta por outra entrada reaparece no lugar); as duas leituras dão o
  MESMO resultado visível nos 3 jogos (medido, ver "Números").
- **`ppt_*` SEM `#` = valor ATUAL do canal** (o de baixo no sanduíche; `#ppt_*` = base) — hoje a regra
  NORMATIVA de FORMATO §9 (emenda do fim da onda 1, Pedido 3 ACEITO; o texto antigo dizia
  `#ppt_x ≡ ppt_x`). A chave `BARE_PPT_IS_CURRENT` ficou só como gancho de calibração. O PowerPoint só grava `ppt_*`
  sem `#` nas SAÍDAS (194 efeitos), que partem de onde o objeto está; a saída Bounce só faz sentido
  assim (`ppt_y` → `ppt_y-0.111` → `ppt_y` quica a partir do chão; `ppt_x` → `ppt_x` só mantém o
  deslocamento). Para OUTRO canal na mesma fórmula (`ppt_y+ppt_h`) vale a base. O parser descarta o
  `#`, então o núcleo troca o nome SEM `#` (`cur_ppt_x`) antes de compilar a fórmula; o valor é lido na
  dobra do canal (contínuo, como o "valor de baixo" do SMIL).
- **Prioridade × toque (`TriggerState.priority`, novo, opcional).** `complete` puxa o `started` de
  cada grupo inacabado para `t − fim` — quantias diferentes por grupo —, então um grupo POSTERIOR
  completado podia ficar com início menor que um anterior e perder a substituição (o toque não levava
  ao estado final). Agora a prioridade usa o início NATURAL (`priority`, mantido pelo relógio; sem ele,
  `started` como antes) e cada `complete` empurra a escala de prioridade para que o que disparar DEPOIS
  do toque fique acima de tudo o que foi completado. Sem toque, nada muda (prioridade = `started`).
  Limite conhecido: uma sequência interativa AINDA rodando no toque não é completada nem re-escalada.
- **`animEffect` só age enquanto ativo** (como o protótipo); `circle/box/diamond` crescem do centro
  para `in` e `out` (aproximação do protótipo; na saída, o inverso no tempo); filtros sem implementação →
  opacidade.
- **`wipe(lado)`: a borda anda A PARTIR desse lado, nas duas direções** — na entrada o lado nomeado
  APARECE primeiro, na saída ele SOME primeiro (o protótipo invertia a entrada; a 1ª versão do núcleo
  tratava a saída como o inverso no tempo, que esconde o lado OPOSTO primeiro). Entrada: o PowerPoint
  grava o Wipe "Da esquerda" (presetID 22, presetSubtype 8 — o subtype do Fly In que parte de fora da
  borda esquerda) como `wipe(left)`: são as 32 "caixas de RPG digitando" do ep1; com 20 % do progresso,
  só os 20 % da ESQUERDA aparecem. Saída: o único caso dos jogos é o Bounce (26), com `wipe(down)` out de
  180 ms e accel 0,5 no MESMO intervalo e curva da queda `ppt_y` → `ppt_y+ppt_h` — esconder a faixa de
  BAIXO mantém a borda visível parada no "chão" (o objeto afunda nele); o inverso no tempo escondia o
  topo e o objeto era comido por cima enquanto caía. Cima/baixo e a saída: a T12 confirma no
  vídeo/render. Avisar T08 (o recorte chega pronto em `clip`, nada a mudar lá) e T12.
- **`animBg` só acompanha a iteração por letra/palavra** (como `expandTracks` do protótipo). Num build
  por parágrafo o PowerPoint grava o fundo num efeito próprio (alvo `<p:bg/>`); o núcleo animava o
  fundo de novo em cada parágrafo e ele piscava. 0 casos nos jogos (nenhum `build="p"`).
- **Caminho de movimento com vários subcaminhos**: o salto de um `M` no meio do caminho não é
  percorrido nem conta no comprimento (como `getPointAtLength` do SVG). 0 casos nos jogos.
- **Memória por alvo assentado em `sampleTimeline`** (interna, sem API nova): um alvo cujas trilhas
  disparadas terminaram todas (sem repetição infinita) tem o estado reaproveitado; a memória é por
  timeline compilada, esvaziada quando gatilhos (`started`/`priority`) ou palco mudam, e a caixa base é
  conferida a cada uso. Motivo: o estado mais caro era a timeline JÁ terminada (o slide esperando o
  toque) e, durante um typewriter, as letras já escritas. Conferido: o mesmo resultado que recalcular em
  todas as 368.105 amostras da comparação (ver "Números").
- **`createSlideClock` e `SlideClock.commands(t)` novos.** Completar a timeline (toque) desloca os
  inícios dos grupos para trás; a janela `(prevT, t]` de `TimelineSample.commands` perderia `cmd`s
  ainda não disparados — o relógio os dispara uma vez por disparo do grupo (teste no `core-timeline`).
- **`continueChapterState`**: mundo/visitados DESTE capítulo vêm do save do capítulo; os dos OUTROS
  capítulos, do jogo em andamento (mais novo para eles). Sem `base`, tudo do save.
- **Histórico**: reentrar no MESMO slide não duplica a última entrada (senão `lastViewed` ficaria
  parado no próprio slide).
- **`retry`**: a pilha do checkpoint SUBSTITUI a atual ("limpa" = a atual não sobrevive).
- **`prompt` cancelado**: variável mantida e `then` não roda. **`url`**: só `http:`, `https:`,
  `mailto:`. **`giveItem`**: duplicata é ignorada antes de checar a capacidade.
- **`restoreSave`**: sem `rng` no save, semente derivada de projeto+slot+data (determinística).
- **Fim de um passo de `afterMs` inclui o escalonamento do `iterate`** (a última letra precisa terminar,
  como o `delay` que o PowerPoint grava no efeito seguinte, FORMATO §7.3). O protótipo ignorava o
  escalonamento: nos jogos reais isso só muda 9 slides do Salve (typewriter + `advTm`), que agora saem
  quando a última letra termina (ex.: 1.383 ms em vez de 250 ms).
- **Morph × protótipo** (248 de 251 planos iguais): as 3 diferenças são escolhas do formato —
  (a) regra forte antes da fraca em passadas globais (o protótipo deixava um casamento só por conteúdo
  "roubar" o objeto de mesmo nome); (b) forma com preenchimento de imagem casa pelo asset (o protótipo
  comparava o JSON inteiro do preenchimento e perdia a barra de HP cujo `stretchInsets` mudou); (c) grupo casa
  pelo conteúdo dos filhos (no protótipo QUALQUER grupo tinha o mesmo "conteúdo" e casava com qualquer
  grupo de mesmo nome). Não dá para conferir o PowerPoint sem abri-lo; a fidelidade (T12) pode reavaliar (c).

### Correções da 1ª revisão adversarial (12/10/2026)

Cada achado foi conferido antes de corrigir (scripts do revisor em `local/.cache/review-T07/`):

1. **Wipe invertido na entrada (major)** — confirmado (32 `wipe(left)` com subtype 8 no XML; recorte
   antigo mostrava os 20 % da DIREITA). `filterClip` corrigido; teste do caso real e das quatro direções.
2. **Prioridade depois do toque (minor)** — confirmado (tx 0 em vez de 96). `TriggerState.priority` +
   escala empurrada por `complete`; testes com toque no meio do grupo 1 e com sequência interativa.
3. **`animBg` por parágrafo (minor)** — confirmado (fundo 1,0 → 0,2 → 1,0). Fundo só com iteração por
   letra/palavra; teste.
4. **Subcaminhos de movimento (minor)** — confirmado. Tabela por trecho com o próprio ponto de partida;
   teste.
5. **Testes de dados reais fracos (minor)** — "toque × fim natural" (estado visual) e listas aninhadas
   rodadas sozinhas.
6. **Números do CONTRACT (minor)** — trocados pelos que o teste imprime, com a origem de cada número.

### Correções da 2ª revisão adversarial (12/10/2026)

Cada achado foi reproduzido numa importação NOVA com o importador atual (`local/.cache/T07-fix2/`,
`write: false`, originais só leitura; o detector de saltos do revisor deu os mesmos 17 saltos) e no XML
cru antes de corrigir:

1. **Caminhos de movimento somavam entre si (major)** — confirmado: no objeto do ep2 com dois caminhos
   (o 2º grava `M 0.25963 -0.03773`, o fim do 1º), salto de 250 pt em 5 ms e fim em (+499,5; +141) pt em
   vez de (+250; +161). Correção: canal próprio de movimento com substituição (ver Decisões). Teste
   "dois caminhos encadeados" (sem salto; fim = fim do 2º; `additive: sum` soma) no lugar de "movimento
   soma por cima" (o movimento por cima de `ppt_x` continua testado); continuidade em `core-realdata`.
   Os outros 4 objetos dos jogos com dois caminhos (o 1º termina em ~0,0) não mudam.
2. **Bounce de saída quebrado (major)** — confirmado no XML cru (`ppt_y` → `ppt_y+0.333` sem `fill`,
   quiques `ppt_y` → `ppt_y-0.111` → `ppt_y`, `ppt_x` → `ppt_x` em 1.822–2.000 ms): sobe 181 pt em 3 ms
   aos 665 ms e volta 240 pt aos 1.822 ms. Causa: duas regras do formato. Correção como contorno no
   núcleo (reversível por duas constantes) + Pedido 3 reescrito com a evidência; teste sintético com os
   números do PRESET (sem salto > 2 pt a cada 1 ms; chão em +1/3 do slide; +0,25 do slide em x até a
   queda final; achatamento contínuo) e o achatamento contínuo também na entrada. Com isso o critério
   "Bounce conferido com a semântica CERTA do `$`" vale para entrada E saída (o Pedido 3 foi ACEITO
   no fim da onda 1: as duas regras viraram texto normativo do formato).
3. **Wipe na saída invertido (minor)** — confirmado pelo par queda + `wipe(down)` out com a mesma curva.
   Saída esconde a partir do lado nomeado; entrada inalterada; teste das quatro direções na saída e da
   borda de baixo parada no chão durante a queda.
4. **Prettier de `core-runtime.test.ts` (minor)** — confirmado (edição do arquiteto às 11:12, arquivo
   T07 pela matriz). `prettier --write` só nesse arquivo: só quebras de linha (204 e 211), igual à cópia
   formatada do revisor; o portão agora passa com TODOS os caminhos `core-*`.
5. **Custo por quadro subestimado (minor)** — confirmado (o estado "terminado" custava mais que o
   animando). Memória por alvo assentado no núcleo (ver Decisões) e números refeitos com o pior caso
   (média, p99 e terminada; antes e depois, na mesma máquina).

### Números medidos

Cena do protótipo (`local/prototipo/out/scene.json`):

- Typewriter (Zoom por letra do ep3): 7 efeitos, 368 letras, `iterationUnits` = nº de `.ch` do protótipo
  em 7/7; 939 instantes (passo 5 ms) com nº de letras visíveis e escala de cada letra IGUAIS à regra do
  protótipo.
- Varredura: os 43 efeitos dos 37 slides da cena compilam e amostram (>1.000 amostras) sem lançar, sem
  NaN, opacidade em [0, 1].
- Bounce com os números do preset (ep2): começa 180 pt (1/3 de 540) ACIMA e quica 60/20/6,7 pt.

Os 3 jogos importados com o importador ATUAL na 2ª rodada de correção (`local/.cache/T07-fix2/import.ts`;
`write: false`, originais só leitura, patches de `local/projects/<id>/patches`; SUB 2.473 slides, Salve
820, JANTAR 1.042).

**Impressos pela parte 2 do `core-realdata`** (`VNBOBO_PROJECTS_DIR=<pasta>`; SUB + Salve + JANTAR; ~50 s):

- Timeline: 4.218 efeitos (2.416 + 1.723 + 79) compilam sem NENHUM aviso; 131.856 quadros (passo
  50 ms; relógio + amostra + `commands`) sem NaN e com opacidade em [0, 1]; os 816 slides com `afterMs`
  saem (582 + 86 + 148); o 1º toque completa a timeline nos 2.804 slides `tapAnywhere` (1.316 + 715 + 773).
- Toque × fim natural: 6.882 toques (4.503 + 2.310 + 69) em 2.300 slides com timeline finita; estado
  visual IGUAL ao do fim natural em todos.
- Continuidade (nova): 2.244 slides com posição/escala animadas (1.474 + 745 + 25), 467.655 amostras a
  cada 5 ms: **0 saltos**; 12 recomeços de `repeat` legítimos (4 + 0 + 8: os letreiros em repeat
  infinito do menu/ep1 e o caminho em repeat do JANTAR).
- Typewriter: os 2.084 efeitos `iterate` (1.370 + 714) conferidos nas fronteiras exatas de cada letra
  (138.950 instantes; o `set` cai no tempo LOCAL do efeito, remapeado por accel/decel): 0 divergências.
- Morph: 251 transições (248 + 3 = censo), 1.531 pares (1.439 nome+conteúdo, 92 conteúdo); plano igual
  ao do protótipo em 248/251 (ver Decisões).
- Ações: 8.380 listas de nível mais alto (5.613 + 878 + 1.889; 8.169 ações executadas = 5.395 + 885 +
  1.889) **e 127 listas aninhadas rodadas sozinhas** (159 ações; só o SUB tem listas aninhadas) com um
  host automático: **0 falhas**.
- Saves: 870 idas e voltas (496 + 164 + 210; instantâneo → código → restauração → instantâneo)
  idênticas; código mais longo: 3.519 caracteres.

**Por scripts fora do repositório** (`local/.cache/T07-fix2/`; saída só com IDs e contagens):

- `survey.ts`: comportamentos SEM `fill`: 458 `anim` (`ppt_x` 113, `ppt_y` 119, `ppt_w` 96, `ppt_h` 96,
  `style.rotation` 34), 16 `animScale`, 1.986 `animEffect` (só agem enquanto ativos: não mudam); nenhum
  `set` sem `fill`. `ppt_*` sem `#`: 194 efeitos, TODOS saídas (Fly Out 96, presets 50/49/17/55 com
  41/34/13/8, Bounce 1, 47 1). `additive`: só `base` (1.502 `anim`). 5 objetos com dois caminhos.
- `jumps.ts` (passo 5 ms, todos os slides): antes 17 saltos (12 recomeços de repeat + caminho encadeado
  - Bounce de saída ×2 + achatamento da entrada e da saída); agora 12 (só os recomeços).
- `compare.ts` (antes × agora, 2.367 slides com timeline, 368.105 amostras a cada 10 ms + o estado
  final): SÓ 3 alvos mudam — o caminho encadeado (único estado FINAL diferente: +250,2/+161,4 pt em vez
  de +499,5/+141,0), o achatamento do Bounce de entrada e o Bounce de saída. `compare.ts varA` ("sem
  `fill` = mantido também depois do efeito" × "sai no fim do efeito"): 0 diferenças visíveis.
- A revisão confirmou de forma independente, antes desta rodada: typewriter contra uma porta fiel de
  `tick`/`expandTracks` do protótipo (295.617 instantes, única divergência = o bug do `$` do protótipo
  no Fade Swivel) e o objeto inteiro em 494 mil amostras (divergências só as explicadas).

**Wipe** (`local/.cache/T07-fix/wipe-real.ts` + teste): os 32 `wipe(left)` (preset 22/8, entrada) com
20 % do progresso dão `inset(0% 80% 0% 0%)` (só os 20 % da ESQUERDA) e nada no fim; o `wipe(down)` da
entrada Bounce (26) revela a partir de baixo; o da saída (accel 0,5) esconde a faixa de BAIXO com a
mesma curva da queda (borda visível parada no chão).

**Custo de `sampleTimeline` por quadro** (`local/.cache/T07-fix2/perf.ts`; Node no desktop, máquina
dividida com outros agentes, passo 16 ms, grupos `click` disparados por `afterMs: 0`, 3–4 rodadas de antes
e depois na mesma sessão):

| Slide (alvos)       | Antes: média / p99 / terminada       | Agora: média / p99 / terminada         |
| ------------------- | ------------------------------------ | -------------------------------------- |
| pior do Salve (446) | 0,75–0,87 / 2,8–3,9 / 1,2–1,5 ms     | 0,055–0,070 / 0,29–0,32 / 0,04–0,06 ms |
| 2º do Salve (152)   | 0,26–0,29 / 1,2–1,6 / 0,40–0,43 ms   | 0,05 / 0,22–0,25 / 0,02 ms             |
| pior do ep2 (364)   | 0,23–0,26 / 0,85–0,95 / 0,34–0,39 ms | 0,04 / 0,11–0,17 / 0,03 ms             |

A revisão mediu o "antes" mais alto no mesmo pior slide (média 1,3–1,5 ms, p99 7–11 ms, terminada
2,3–2,4 ms, máquina mais carregada). Pelo p99 da ANIMAÇÃO (slides com ≥ 30 alvos): antes até 9,2 ms
(5–6 ms em vários), agora ≤ 2,6 ms — séries curtas, dominadas por pausas da máquina; médias animando
≤ 0,12 ms. Num Android intermediário (algumas vezes mais lento), o pior p99 fica bem abaixo dos 16 ms.

### Pendências

- Os `todo` de `dom-*` são do T10. `checkpoint` de `Slide.module/challenge` NA ENTRADA é do jogo
  (`makeCheckpoint(state, ref.checkpoint ?? slide)`); o das AÇÕES já é do núcleo.
- Escolhas (`Slide.choices`), hover por arrasto e botão de toque de ações extras são do T10.
- T13: depois de `vnbobo import`, a parte 2 do `core-realdata` roda sozinha no `npm test` (~50 s com
  os 3 jogos; a continuidade a 5 ms é ~16 s disso).
- **Desempenho no celular** (medir no Android — T12/T13): se ainda pedir, no núcleo: contribuições como
  DADOS em vez de fechamentos por quadro (o que anima ainda cria um fechamento por comportamento).
- **T12 (fidelidade)**: confirmar `wipe(up)`/`wipe(down)` e a SAÍDA do Wipe (só a entrada esquerda/
  direita está comprovada pelos dados); o Bounce de entrada e de saída (quiques a partir do chão,
  afundando no fim) e o objeto do ep2 com dois caminhos (o 2º parte do fim do 1º); reavaliar o caso (c)
  do Morph (grupos). Aviso para T10/T12: a transição de SLIDE `wipe` (2 no XML: `<p:wipe dir="r"/>` e
  `<p:wipe/>`) é de `dom/browser.ts`; o mapa de transições do protótipo pode ter a mesma inversão — NÃO
  verificado aqui.

**Pedidos:**

Situação (onda 2, 12/10/2026): os 4 pedidos abaixo foram DECIDIDOS pelo arquiteto no fim da onda 1
(`docs/CONTRATO_MUDANCAS.md`, "Pedidos", linhas do T07) e ficam aqui só como histórico — nenhum está
aberto. 1 **ACEITO** (tabela "API pública" acima, ratificada); 2 **ACEITO** (tabela acima e ARQUITETURA
§7, "Ações → efeitos"); 3 **ACEITO como emenda normativa** (FORMATO §7.1 e §9, `format/src/types/
timeline.ts`, `expr/ast.ts`): as duas constantes de `core/timeline.ts` deixaram de ser desvio e os
comentários delas foram atualizados nesta rodada (ficam como gancho de calibração); 4 informativo (o
arquivo é do T07). Nenhum pedido novo.

1. ~~(arquiteto) API pública nova que já sai pelo `export *` do barril de `core` — registrar/aceitar:~~
   **ACEITO.**
   `sequentialRequest`, `plainTextOf`, `enterSlide`, `takeEntrySnapshot`, `makeCheckpoint`, `retryState`,
   `endShowDestination`, `writeWorld`, `baseVisible`, `cloneState`, `initialVars`, `StateLog`,
   `createSlideClock`/`SlideClock`/`SlideClockUpdate`, `SampleOptions` (7º parâmetro opcional de
   `sampleTimeline`), `TriggerState.priority` (opcional: início natural para a prioridade do sanduíche;
   o relógio preenche), `CompiledGroup`/`CompiledInteractive` (+ `main`/`interactive`/`warnings` em
   `CompiledTimeline`), `morphContentKey`, `createInputRecorder`/`InputRecorder`/`replayInput`,
   `createActionRepeater`/`ActionRepeater`, `ActionHost.wait`, `GameEvalEnv.tableDefs`. (Nada novo na 2ª
   rodada: a memória por alvo é interna.)
2. ~~(arquiteto) Atualizar a tabela "API pública" deste CONTRACT e ARQUITETURA §7 ("Ações → efeitos"):
   o núcleo grava o estado, o host só reflete (ver Decisões).~~ **ACEITO** (feito pelo arquiteto).
3. ~~(arquiteto, formato — DECISÃO; já aplicado no núcleo como contorno reversível)~~ **ACEITO como
   emenda normativa** (FORMATO §7.1/§9; ARQUITETURA §11 #2 e #3). Texto original do pedido: Duas regras
   normativas contradizem o PowerPoint nos dados e quebram o Bounce (26). Proposta de texto:
   (a) FORMATO §7.1 e o comentário de `BehaviorBase.fill` em `format/src/types/timeline.ts`: "`fill`
   ausente: comportamento = valor final CONGELADO até o fim do seu EFEITO, e então removido (volta ao
   valor de baixo); efeito = `hold`"; (b) FORMATO §9 (`"#ppt_x" ≡ "ppt_x"`) e `format/src/expr/ast.ts`:
   "nas fórmulas de animação, `#ppt_x/y/w/h` = geometria BASE do alvo; `ppt_x/y/w/h` SEM `#` = valor
   ATUAL do atributo (o de baixo no sanduíche) no próprio canal, base nos outros". Evidência: XML cru da
   saída Bounce (preset 26) — `ppt_y` → `ppt_y+0.333` (0–664 ms, sem `fill`), quiques `ppt_y` →
   `ppt_y-0.111` → `ppt_y` (sem `fill`) e `ppt_x` → `ppt_x` (1.822–2.000 ms) só fazem sentido com (a)+(b):
   com as regras literais o objeto sobe 181 pt em 3 ms aos 665 ms e volta 240 pt aos 1.822 ms; na
   entrada 26, o achatamento `to [1, 0,6]` → `to [1, 1]` (ambos sem `fill`) salta de 0,6 para 1. `ppt_*`
   sem `#` aparece SÓ em saídas (194 efeitos; as entradas usam `#`). Impacto medido em todos os slides:
   só os 2 Bounces mudam (0 estados finais); (a) com "mantido depois do efeito" em vez de "removido" dá
   0 diferenças visíveis — "removido" é o desvio mínimo e mantém o padrão das saídas (posição sem
   `fill` → o objeto volta ao lugar depois de sair). O parser pode continuar descartando o `#` se o
   núcleo puder distinguir (hoje ele troca o nome sem `#` antes de compilar). Se a decisão for manter o
   formato, `BEHAVIOR_FILL_DEFAULT = 'remove'` e `BARE_PPT_IS_CURRENT = false` em `core/timeline.ts`
   voltam à regra literal (os testes do Bounce de saída e de `ppt_*` sem `#` passam a falhar, de
   propósito). Confirmar o visual com a fidelidade (T12).
4. (arquiteto, informativo) `test/core-runtime.test.ts` (T07 pela matriz) recebeu testes do arquiteto
   às 11:12 sem Prettier; formatei só esse arquivo (quebras de linha nas linhas 204 e 211, nenhuma
   mudança de conteúdo). **Encerrado** (informativo).

## T10 — navegador (`src/dom/**`, `test/dom-*.test.ts`)

**Estado: IMPLEMENTADO** (12/10/2026, onda 2) e **CORRIGIDO após duas revisões adversariais e a aceitação da F0** (seções abaixo; a 2ª revisão e a aceitação em 13/10/2026). Zero `NotImplementedError` em `src/dom`. Testes `dom-*`
(happy-dom; relógio do jogo manual, áudio falso, saves em memória) + testes do player no **Edge real**
(Playwright, `channel: 'msedge'`, Android emulado) — ver `packages/player/CONTRACT.md`. Portão da tarefa:
`npm run gate -- runtime --paths packages/runtime/src/dom packages/runtime/test/dom-runtime.test.ts
packages/runtime/test/dom-adapters.test.ts packages/runtime/test/dom-support.ts packages/runtime/CONTRACT.md`.

### Feito

| Arquivo                         | O quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dom/game.ts`                   | API pública: `createGame`, `createFetchSlideSource` (pedaços de seção pelo `BuildManifest`, ou o `Section.file` inteiro sem manifesto — pasta crua do projeto; LRU de pedaços; slides VALIDADOS na chegada), tipos (`GameOptions`, `Game`, `GameEvent`, `GameUi`, `GameScheduler`, `SlideTiming`, `GameStats`…)                                                                                                                                                                                                                  |
| `dom/game-runtime.ts` (interno) | o orquestrador: ciclo normativo da navegação, relógio do JOGO (congela na pausa), entrada, listas de ações (`ActionHost` completo), timeline por quadro (amostra só quando anima/mudou; diferença por alvo antes de `setVisual`), mídia de slide (`cmd`, ação `media`, `trimStartMs`/`trimEndMs`, carry), música por `BgmCue`, pausa (sobreposição `pauseSlide` com relógio próprio, ou nativa), escolhas, módulo × cartão, autosave com limite de frequência, perfil (`seen`, `completeChapter`, `setFlag`), pré-carga, `still` |
| `dom/module-host.ts` (interno)  | `ModuleContext` sobre a visão (objetos por nome/ID, clones, entrada do quadro, RNG do jogo, variáveis, tabelas, áudio, interface, `every`/`after` no relógio do JOGO, colisão, controles de toque); limpeza total no fim                                                                                                                                                                                                                                                                                                         |
| `dom/frame.ts` (interno)        | quadro (`requestAnimationFrame` com queda para `setTimeout`), `tween`, curva                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `dom/audio.ts`                  | `createAudioEngine`: destravamento no gesto, BGM em vozes REAPROVEITADAS (`<audio>` → MediaElementSource → ganho → canal → mestre), rampa de volume, troca de faixa com rampa, SFX decodificados (cache por URL), carry por entradas de slide (elemento MOVIDO para `[data-nv-carry]` no documento, com o recorte do fim), `suspend`/`resume`, volumes mestre/canal, `navigator.audioSession`                                                                                                                                    |
| `dom/storage.ts`                | `createSaveStore` (prefixo `novelo:<projectId>:`; saves e perfil MIGRADOS e VALIDADOS na leitura; registro estragado ou de outro jogo é ignorado), `createIndexedDbBackend` (banco `novelo`, store `kv`; `navigator.storage.persist()`), `createMemoryBackend`                                                                                                                                                                                                                                                                   |
| `dom/browser.ts`                | `attachInput` (teclas, toque/mouse, hover por quadro com `startZone` e varredura da reta entre quadros nos labirintos — G7, campo de texto nativo, AJUSTE DE TOQUE do navegador), `runTransition` (corte, esmaecer, via preto, Morph, push/cover/pull, wipe, split, circle, zoom, flash/reduzir flashes, `other` → esmaecer), `createPreloader` (Σ w×h×4 ≤ `maxDecodedMB`, por prioridade)                                                                                                                                       |

### Ciclo (como ficou; normativo no topo de `dom/game.ts`)

pedido → (descartado se outra navegação estiver em andamento; a pausa vai para a fila) → plano do destino
(saves lidos ANTES, sem efeito colateral; "nada a fazer" não roda `onExit`) → fecha a pausa → aborta as
listas e o módulo do slide antigo → `onExit` (uma vez por slide) → monta a visão nova com o mundo atual →
`ready()` (teto `readyTimeoutMs`, padrão 4 s, com aviso) → amostra t=0 (entradas começam ocultas) →
transição (Morph: `planMorph` com a visibilidade efetiva) → carry da mídia que toca (`numSld − 1`
entradas) e descarte da visão antiga → `enterSlide` + `seen` + música (`bgm`; estado novo sem `bgm` no
slide toca a música do estado) + `slideEntered` → instantâneo + autosave (`isAutosaveEligible`; no
máximo uma escrita a cada `autosaveThrottleMs`, a última vence) → evento `slide` (com tempos) →
`onEnter` (a navegação dele vale depois) → escolhas → o relógio do slide começa → pré-carga → checkpoint
implícito + módulo/cartão.

### API nova (aditiva; Pedido 1)

- `GameOptions`: `ui` (`GameUi`: mensagem modal/toast, `prompt`, cartão de desafio, controles de
  módulo), `preloadImages`, `scheduler` (relógio injetável), `readyTimeoutMs`, `skipTransitions`,
  `bindings`, `attachInput`, `clock`.
- `Game`: `paused`, `halted`, `slide`, `view`, `request(NavigationRequest)` (retry/load/newGame/
  startChapter/endShow pela interface), `halt(reason)` (telas do player), `input(InputEvent)`, `tap()`,
  `flush()`, `errors()`, `stats()`, `setVar()` (dev); `start({ chapter: { id, mode } })`.
- `GameEvent`: `pause` (aberta/fechada, sobreposição?), `gameOver` (sem slide → tela nativa), `halt`
  (título/capítulos/carregar), `slide.timing` (`SlideTiming`).
- `createFetchSlideSource(base, project, { manifest, fetch, validate, maxChunks, retryDelaysMs })`
  (`retryDelaysMs`: aceitação da F0).
- `GameStartError` (aceitação da F0; sai pelo `export *` de `dom/game.ts`): rejeição de `start`/`request` quando
  nada entra e não há slide na tela.
- `GameUi` (correção da revisão): cada método recebe o `signal` do slide que pediu (aborta quando ele
  sai: a interface fecha a tela e resolve como cancelada); `challenge` pode resolver `null` = fechado
  sem escolha (nenhum resultado roda).
- `AudioEngine`: `setChannelVolume`, `channelVolume`, `carrying`; `carry(el, n, CarryOptions)` (`fadeOutMs`,
  `trimStartMs`, `trimEndMs`, e da 2ª revisão `volume`/`channel`: o motor reaplica o volume no elemento
  levado quando o volume muda); `onVolumeChange(listener)` (opcional na interface; 2ª revisão);
  `AudioEngineOptions` (`createAudio`, `fetch`, `log`). `createSaveStore(id, backend, { log })`, `StorageLog`.
- `AttachInputOptions` (`uiOnly`, `minTargetPt`, `now`, `keyTarget`), `pointInStartZone`,
  `PreloaderOptions` (`load`, `createImage`).

### Decisões e desvios (com motivo)

- **Interface com resposta = `GameOptions.ui`**; menus e game over nativo = eventos. O contrato tinha só
  eventos; mensagem modal, `prompt` e cartão de desafio precisam devolver valor (a lista de ações espera).
- **Menu `load` (ação `menu`) não sai do slide na hora**: congela o jogo e abre a tela de slots; escolher
  um slot carrega (sai), "Voltar" retoma. `title`/`chapters` saem (`halt`). Motivo: um toque por engano
  não joga fora a cena; as saídas que o verificador vê são as mesmas.
- **`onExit` roda uma vez por slide**: o game over nativo (sem slide) roda o `onExit` e deixa o slide
  montado e parado atrás da tela; o `retry` não roda de novo. Slide que não carrega (rede): o antigo
  continua jogável (sinal novo) e o jogador é avisado.
- **Relógio do slide** começa depois do `onEnter` (t = 0 ≈ fim da transição quando o `onEnter` é
  síncrono; um `onEnter` que espera — `prompt`, mensagem modal — não consome o `afterMs`). A sobreposição
  de pausa tem relógio próprio (tempo real); o do jogo fica congelado (timeline, `afterMs`, `wait`,
  módulos), e nada reinicia ao voltar.
- **Velocidade do texto** (`PlayerPrefs.typewriterSpeed`, padrão `player.typewriterSpeed`, 0,25–4):
  escala o relógio INTEIRO dos slides `tapAnywhere` (o typewriter e o resto da timeline da fala juntos).
- **Campo de texto nativo**: o texto CONFIRMADO vira `{ type: 'text' }` (uma vez por valor) no `change`,
  no Enter e quando um toque no palco tira o foco — ANTES do clique, para o botão "ok" ler a variável
  (nem todo teclado de celular dispara `change` no blur). Número em variável `number`; texto em `string`.
- **Ajuste de toque do Chromium** (achado no ep3 real): os objetos do slide têm `pointer-events: none`,
  então um toque PERTO de um campo nativo é puxado para ele (o "ok" logo abaixo da senha do PC focava o
  campo e nada acontecia; o mesmo vale no Android). Toque com alvo = campo mas FORA da caixa dele é
  tratado como toque no palco, e o clique sintético (que abriria o teclado) é cancelado.
- **Pré-carga solta só a referência** (não tira o `src`): `<img>` com `decode()` pendente e `src`
  removido fica vivo no Chromium (medido: +21 nós por troca entre os slides do PC do ep3).
- **BGM em até 3 vozes reaproveitadas**: no Chromium um `<audio>` capturado por
  `createMediaElementSource` não é coletado (medido no ep3: +1 ouvinte e +2 nós por troca de faixa entre slides).
  As vozes trocam de `src`; os nós ficam ligados.
- **Transições** (DECISOES #19): `dir` = sentido do MOVIMENTO (`push dir="u"`: o slide novo sobe de
  baixo; `wipe dir="r"`: revela da esquerda para a direita) [A VERIFICAR com a T12; ver o aviso do T07];
  Morph sobe os objetos novos casados para uma camada por cima e os leva da pose antiga à nova (centro,
  tamanho, rotação) enquanto o resto esmaece; `other`/`dissolve` esmaecem.
- **Escolhas**: destaque do selecionado por brilho na cor de `selectedFill` (o preenchimento trocado de
  verdade fica para a F3, Salve); bloqueados ficam translúcidos.
- **`runScript`**: registrado e ignorado (scripts são F2b).
- **Carry = MOVER, nunca desanexar**: a mídia que toca entre slides vai para um contêiner oculto do motor
  (`[data-nv-carry]`, filho do `<body>`) num só `appendChild`, ANTES do `dispose` da visão. Pela
  especificação HTML, mídia removida do documento é pausada (medido no Edge: desanexada parava na hora;
  movida continua). O recorte do fim (`trimEndMs`, com `loop` volta ao `trimStartMs`) continua valendo
  no carry (`timeupdate` + temporizador curto perto do fim); `fadeInMs` da mídia de slide faz rampa de
  volume quando ela começa do início.
- **Interface abandonada nunca trava**: cartão, prompt e mensagem modal recebem o `signal` do slide; o
  jogo também para de esperar sozinho quando o sinal aborta (`settleOnAbort`). Cartão fechado sem escolha
  (`null`) e módulo descartado (`ModuleRun.outcome` → `null`) NÃO rodam resultado: o módulo/cartão do
  próprio slide termina em silêncio; o de uma ação só termina quando o slide sai (o intérprete descarta),
  para nenhuma ação depois dele rodar por engano.
- **Tempo de jogo** (`SaveData.playtimeMs`): soma o relógio do JOGO (`dt` limitado por quadro); pausa,
  telas do player, título e segundo plano não contam.
- **`skip` segurado para no fim do capítulo** (FORMATO §5.1): com a fala completa, se as `tapActions`
  (padrão `next`) tiverem `endShow`/`completeChapter` ou `next` no último slide do capítulo, o pipeline
  não roda; o toque de verdade continua saindo. Para também com cartão/prompt/mensagem modal abertos.
- **Mouse em cima de um item de `choices` seleciona** (FORMATO §5.7), mesmo sem `on.hover` (os itens do
  Salve só têm `click`): o hover do mouse também testa como clique e, se o alvo é item de `choices`, sai
  `hoverEnter` dele. Toque não seleciona (ativa direto).
- **Navegação nunca rejeita**: `navigate` captura tudo. A entrada tem duas fases: a REVERSÍVEL (estado
  novo, montagem, `ready`, timeline, transição) — uma exceção nela devolve o estado e o RNG anteriores,
  descarta a visão nova e o slide antigo continua jogável (como "slide não carregou") — e a EFETIVA
  (descarte do antigo, histórico, música, autosave), em que falhas são registradas e o slide novo começa
  mesmo assim. A pré-carga ignora slide estragado (nunca rejeita).
- **Pedaços de seção com `cache: 'no-cache'`** (revalidação 304) e índice pelo `sectionChunkIndex` do
  formato: os nomes dos pedaços não têm hash, e um pedaço velho do cache HTTP (GitHub Pages: `max-age=600`)
  com um `project.json` novo daria "slide ausente". Cada pedaço é pedido uma vez por sessão (LRU).
- **Um laço de quadros só**: `ensureLoop` não agenda nada DENTRO de um quadro (o próprio quadro se
  reagenda no fim, e só se ninguém agendou no meio).
- **Canal da mídia de SLIDE** (2ª revisão; no Salve e no JANTAR TODA a música é mídia de slide — 0 `bgm`,
  0 ações `music`): `loop` = **Música**; `playAcrossSlides > 1` com duração ≥ 30 s
  (`MEDIA_MUSIC_MIN_S`, decidido quando os metadados chegam) = **Música**; o resto = **Efeitos**. Censo
  dos 3 jogos: os efeitos levados entre slides têm ≤ 15 s (ep1 s265/s299/s308, ep2 s2235, ep3 s2724) e as
  músicas sem `loop` ≥ 60 s (ep1 s260, JANTAR cap1 s1793). Volume do elemento = `MediaSpec.volume` ×
  mestre × canal, REAPLICADO quando o volume muda nas Configurações: visões montadas (slide e
  sobreposição de pausa) pelo jogo (`onVolumeChange`), carry pelo motor; a rampa do `fadeInMs`
  recalcula o alvo a cada quadro.
- **Teclado com o foco num controle** (2ª revisão; DECISOES #8, PC com teclado): se o alvo do `keydown` é
  um controle (`[data-nv-ui]`, `button`, `a[href]`, `input`, `select`, `textarea`), a tecla é DELE — sem
  ação e sem `preventDefault` (Enter/Espaço ativam o botão do player, setas mexem na faixa de volume);
  só `pause` e `dev` valem por cima (Esc fecha a pausa com o foco no "Continuar"). Antes, toda tecla
  ligada a uma ação era cancelada na janela, até com o jogo parado no título.

### Correções da revisão adversarial da onda 2 (12/10/2026)

Cada achado foi reproduzido ANTES (scripts do revisor em `local/.cache/review-T10_PLAYER/`, Edge real sem
a flag de autoplay) e conferido DEPOIS com os mesmos scripts + testes novos que falham no código antigo.

| Achado (gravidade)                                                              | Veredito                     | Correção                                                                                                                                                          | Antes → depois (medido)                                                                                                                                  |
| ------------------------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Carry não funciona no navegador (maior)                                         | CONFIRMADO                   | elemento MOVIDO para `[data-nv-carry]`; recorte do fim e `fadeInMs` valem                                                                                         | launcher `menu.s257/5`: em `menu.s259` `paused:true, connected:false`, t parado em 2,18 s → tocando, t 2,37 → 7,50 s em 5 s, volume em rampa 0,03 → 0,15 |
| `resume` dentro do quadro abre outro laço (maior)                               | CONFIRMADO                   | `inFrame` + reagendar só se ninguém agendou                                                                                                                       | quadros do jogo/s depois de 1/5/10 "Despausar" + 5 Esc/Esc: 120/359/661/964 → 60/60/60/60 (rAF 60/s)                                                     |
| "Salvar" da pausa retoma o jogo; Voltar do Android deixa slots por cima (menor) | CONFIRMADO (player)          | ver `packages/player/CONTRACT.md`                                                                                                                                 | ep3 `ep3.s2229/55` → slot 1: `paused:false`, sobreposição fechada → `paused:true`, sobreposição de volta                                                 |
| `playtimeMs` sempre 0 (menor)                                                   | CONFIRMADO                   | soma o relógio do jogo no quadro                                                                                                                                  | `save:1` 0 → 13 297 ms; `save:auto:ep3` 0 → 10 797 ms (~25 s de jogo)                                                                                    |
| Mouse não seleciona escolha; `skip` não para no fim do capítulo (menor)         | CONFIRMADOS                  | hover do mouse testa como clique nos itens de `choices`; `tapEndsChapter`                                                                                         | `salve.s261`: mouse em `/15` mantinha `/26` → seleciona `/15`; teste: `skip` segurado para no último slide (antes saía para o título)                    |
| Promessas abandonadas (módulo, cartão, modal, prompt) (menor)                   | CONFIRMADO (leitura + teste) | `signal` na `GameUi`, `settleOnAbort`, `ModuleRun.outcome` → `null`, `UiLayer.clear()` cancela                                                                    | teste: 3 telas nunca respondidas + slide trocado → 0 listas rodando, nada navegou                                                                        |
| Exceção depois do `setState` escapa do `navigate` (menor)                       | CONFIRMADO (leitura + teste) | `navigate` nunca rejeita; fase reversível                                                                                                                         | teste: slide com `objects` estragado → estado/histórico iguais, antigo jogável, 0 rejeições (a pré-carga também rejeitava: corrigido)                    |
| Índice do pedaço reescrito; pedaço com cache HTTP (menor)                       | CONFIRMADO                   | `sectionChunkIndex`; `cache: 'no-cache'`                                                                                                                          | teste do `fetch` padrão                                                                                                                                  |
| Testes fracos onde estavam os maiores (menor)                                   | CONFIRMADO                   | e2e SEM a flag de autoplay (`e2e-audio`), carry real no `e2e-real`, teste de laços com agendador injetado, falso do carry com a regra "fora do documento = pausa" | os três testes novos FALHAM com o código antigo (conferido revertendo localmente)                                                                        |

Nenhuma discordância: todos os achados se confirmaram. O comentário do render (`render/src/slide.ts`,
T08) diz que "um `<audio>` desanexado continua tocando" — não continua (Pedido 6).

### Correções da 2ª revisão adversarial (13/10/2026)

Cada achado foi reproduzido ANTES com os scripts do revisor (`local/.cache/review-T10_PLAYER/r2/`, Edge
real) e conferido DEPOIS com os mesmos scripts + testes novos (`dom-*` e `packages/player/test/e2e-system.test.ts`).
Scripts e capturas desta rodada: `local/.cache/t10fix/`.

| Achado (gravidade)                                                   | Veredito   | Correção                                                                                                                                                                                                          | Antes → depois (medido)                                                                                                                                                                    |
| -------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Voltar do Android fecha o jogo depois de um Voltar no título (maior) | CONFIRMADO | player: sentinela decidida pelo `history.state`, recolocada sempre; Voltar em capítulos/slots/configurações do título; toast na raiz                                                                              | `r2/backtitle.ts`: "jogo após Voltar" `url about:blank, slide null` → `url` do jogo, `menu.s257`, `paused:true`                                                                            |
| Portão do player vermelho: `?still=` 2018 ms (maior)                 | CONFIRMADO | servidor de TESTE: plano do build montado na subida (bloqueava o laço de eventos ~1 s no 1º pedido de variante, até as fontes esperavam) + `warm(amostra)`; o teste mede navegador a frio com o servidor aquecido | `r2/still.ts` 1ª rodada: CPU 1× máx. 1 589 ms (`s2619`) → 525 ms (`s2619` 256 ms); CPU 4× máx. 2 316 ms (pico 3 894) → 756 ms                                                              |
| Jogo começado em retrato roda atrás do aviso (menor)                 | CONFIRMADO | player: pausa a cada slide novo, ao começar, ao girar e se a pausa fechar ainda em retrato (mesma consulta do CSS do aviso)                                                                                       | `r2/portrait.ts` (360×800): `menu.s257/false … menu.s259/false` (vídeo tocando, slide avançando) → `menu.s257/true` ×12                                                                    |
| Volumes das Configurações não chegam à mídia de slide (menor)        | CONFIRMADO | canal da mídia de slide (Música/Efeitos) + reaplicar ao mudar: jogo (`onVolumeChange`) e carry (motor)                                                                                                            | `r2/volume.ts` (Salve): vídeo `s256` 0,8 → 0 com Efeitos = 0; `t10fix/volume2.ts`: música `salve.s258/8` 0,8 → 0,24 com Música = 0,3 (Efeitos = 0 não mexe), no carry 0,4 com Música = 0,5 |
| Enter/Espaço não ativam botões do player no PC (menor)               | CONFIRMADO | `attachInput`: tecla num controle focado é do controle (só `pause`/`dev` valem por cima)                                                                                                                          | `r2/portrait.ts` (b) 1280×720: Enter/Espaço no "Novo jogo" focado → tela `title` → `game`                                                                                                  |
| "Voltar" dos slots fora da tela em 360 px de altura (menor)          | CONFIRMADO | player (CSS): o meio do painel rola, título e "Voltar" fixos; slots em 2 colunas ≥ 600 px                                                                                                                         | `slotsui.ts` 800×360, 7 linhas: "Voltar" em 408–452 (fora) → 295–339, as 7 linhas à vista sem rolar; 568×320: lista rola com o dedo até o último slot, "Voltar" em 268–312                 |

Nenhuma discordância.

### Correções da aceitação da F0 (T13, rodada final, 13/10/2026)

O revisor de aceitação (independente) aceitou a F0 com 1 achado MAIOR do runtime/player: **o 1º slide que não
carrega deixava uma tela preta sem saída** (Novo jogo/Começar/Continuar/Carregar com rede instável ou offline: sem
mensagem; o ❚❚ e o Voltar do Android não faziam nada, porque `pause()` exigia slide; `start` esperava um
`navigate` que nunca rejeita e a recuperação "o antigo continua jogável" só existe quando HÁ slide antigo).
Reproduzido no site construído do SUB antes da correção (`local/.cache/t13/accept-fix.ts`).

| Regra nova                                    | Como                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`/`request` avisam a falha              | terminam sem slide na tela (o 1º não carregou, não existe ou não montou) → o jogo volta a ficar PARADO (`halted`, laço de quadros parado, sem evento `halt`) e a promessa REJEITA com `GameStartError` (`slide`, motivo na mensagem). Com slide na tela, `request` continua como antes (o antigo segue jogável + toast). O player mostra "Tentar de novo".     |
| pausa sem slide                               | `pause()` (❚❚, Esc/P na fila da navegação, Voltar do Android) com o 1º slide ainda carregando abre a pausa NATIVA na hora; o slide que chegar entra CONGELADO por baixo dela (a mídia que o `onEnter` tocou espera o Continuar); a pausa aberta ANTES de uma navegação (ex.: "Carregar") fecha quando ela segue, como sempre.                                  |
| navegação abandonável                         | cada navegação tem um sinal: `halt` (ex.: "Sair para o título" da pausa durante o carregamento) e `destroy` abortam; um novo `start` SUBSTITUI a navegação em andamento. O pedaço que chegar depois não monta nada; abandonar não é falha (nenhum aviso, nenhuma rejeição). `halt` emite `halt` também quando o jogo andava sem slide.                         |
| rede instável                                 | `createFetchSlideSource` tenta de novo pedaço e tabela depois de falha de rede, corpo cortado (JSON inválido) e HTTP 408/425/429/5xx (`retryDelaysMs`, padrão `RUNTIME_CONFIG.fetchRetryDelaysMs` = 0,5 s e 1,5 s); 404 falha na hora. Tabela que falhou é buscada de novo no próximo `start`/`request` (antes o jogo seguia SEM ela depois de a rede voltar). |
| toque em recurso que ainda não existe (menor) | clique num objeto cujas ações são TODAS `unsupported` mostra o toast "Disponível numa próxima versão." (`GameUi.message` + evento `message`) e não roda a lista — nos 3 jogos são só os botões das interfaces dos módulos da F2b (327 objetos, todos no SUB).                                                                                                  |

Testes novos: `dom-runtime.test.ts` ("aceitação da F0": rejeição + novo começo, `request` parado × com slide, pausa
sem slide + `halt` abandona, slide que chega por baixo da pausa congelado, "Carregar" substituindo o começo,
tabela buscada de novo, toast do `unsupported`); `dom-adapters.test.ts` (novas tentativas: 1 abortada, corpo
cortado + 503, 404 sem repetir, offline desiste depois de 3 e sai do cache, `[]`); no Edge,
`packages/player/test/e2e-network.test.ts` (`route.abort` UMA vez, offline com `setOffline`, rede lenta com o ❚❚ e o
Voltar). Medido no site construído do SUB (Android emulado, CPU 4×): 1 requisição abortada do pedaço do ep3 → o ep3
começa em ~1,5 s com 2 pedidos e 0 erros; pedaço sempre falhando → tela de falha em ~2,6 s; offline → "Sem conexão"
em ~4,6 s (pedaço + 4 tabelas, 3 tentativas cada) e, de volta online, "Tentar de novo" → launcher com as 4 tabelas.

### Números medidos

Todas no Microsoft Edge instalado (headless), contexto Android emulado (800×360 paisagem, `isMobile`,
`hasTouch`, toques de verdade), servidor de teste local (`packages/player/test/support/serve.ts`: player
buildado + `game/` sintetizado com pedaços de 50 slides, `Range` e as VARIANTES de imagem do build).

- **Playthrough do ep3 real** (`packages/player/test/e2e-real.test.ts`, `VNBOBO_E2E_REAL=1`, CPU 4× mais
  lenta; relatório só com IDs e números em `local/.cache/t10/`): "Toque para jogar" → título → Novo jogo →
  launcher (vídeo + botões animados) → `startChapter ep3` → ~230 passos no ep3, **222–228 dos 272 slides**
  visitados (os outros: pausa, `secreto` oculto e ramos do PC não tomados), incluindo pausa pelo botão
  ❚❚ (sobreposição `ep3.s2229` aberta, "Despausar" volta ao MESMO slide), teclado numérico (código lido do
  slide), palavra-senha e senha final digitadas no campo nativo, labirinto (fase 1) e o fim:
  `completeChapter` + save + `endShow` → de volta ao launcher (`menu.s2229`, quem abriu o capítulo);
  `completedChapters: ["ep3"]` no IndexedDB. **0 travas, 0 slides forçados, 0 erros de console, 0
  exceções, 0 erros do jogo** (nas três rodadas finais); requisições "falhas" só as 3–4 `ERR_ABORTED` de mídia que o render baixa com
  `preload = auto` e que param ao sair do slide (Pedido 3). 4,5–5 min de relógio.
- **Tempo por troca de slide** (do pedido ao slide novo pronto; ~232 trocas no ep3, CPU 4×; três
  rodadas completas com o código final): sem a transição mediana **14–19 ms**, p90 32–39 ms, máx.
  217–243 ms (`ready` da 1ª visita com imagens novas); com a transição (a duração é a do slide: esmaecer
  0,5–1 s, Morph até 3 s) mediana 160–168 ms, p90 1,0 s, máx. 3,2 s (`ep3.s2607`, transição de 3 s).
  Montagem mediana 9–10 ms (p90 22–24, máx. 54), pedaço da seção já em memória (p90 < 1 ms; ao carregar
  um pedaço novo, máx. 132 ms). Sem limitar a CPU: sem transição mediana 5 ms, p90 8 ms. Abertura até
  "Toque para jogar": 0,5–0,9 s.
- **Typewriter**: em 119 das 145 falas o 1º toque completou o texto e o 2º avançou (nas outras o texto já
  tinha terminado antes do toque).
- **Memória ao longo do ep3** (a cada 25 passos, com a página assentada 2,5 s e o lixo coletado): nós
  217–499 sem tendência (356 no launcher → 203 no fim), ouvintes 52–54 (56 → 53), heap 4,4 → 9,0 MB (os
  pedaços de seção em cache). Sem assentar, as amostras pegam cargas/decodificações em andamento
  (~1,8 mil nós, também sem tendência).
- **`?still=`** (página nova, a frio, desde a navegação até `ready`): fixture 150–550 ms; ep3 real
  (19 slides) mediana 413 ms, máx. 1,4 s — todos < 2 s.
- **100 trocas de slide** (métricas do Chromium depois de coletar o lixo): fixture 49 → 49 ouvintes, 180 →
  180 nós; ep3 real (ciclo de 10 slides) 54 → 54 ouvintes, 362 → 362 nós, heap +0,5 MB. Em happy-dom
  (`dom-runtime`): ouvintes nos alvos conectados iguais antes/depois, 1 visão montada, 0 listas, 0 timers.
- **Rede no ep3**: 160 pedidos, 24 MB (19 MB são o vídeo/áudio do launcher — Pedido 3; imagens 2,8 MB em
  108 variantes; JSON das seções 1,9 MB em 8 pedaços).
- **Depois das correções da revisão** (mesmo ambiente; rodada completa com o código final):
  - playthrough do ep3: **222/272 slides**, 225 passos, 0 travas, 0 forçados, 0 erros de console, 0
    exceções, 0 erros do jogo, `completedChapters: ["ep3"]`, 4,9 min; troca sem transição mediana
    **16 ms**, p90 33 ms, máx. 248 ms; com transição mediana 160 ms, p90 1,0 s, máx. 3,2 s; montagem
    mediana 10 ms; nós 356 → 204, ouvintes 56 → 53;
  - `?still=` ep3 (19 slides, a frio): mediana 251 ms, máx. 949 ms; 100 trocas reais: 54 → 54 ouvintes,
    362 → 362 nós, heap +0,5 MB;
  - laço de quadros (Edge, sem a flag de autoplay): 60 quadros do jogo/s = rAF 60/s antes e depois de 10
    ciclos de pausa (5 "Despausar" + 5 Esc/Esc) — fixture sintética e ep3 real (1/5/10 "Despausar" + 5
    Esc/Esc: 60/60/60/60);
  - carry: sintético (`playAcrossSlides = 3`) tocando em s2 (t 1,77 s) e s3 (t 2,54 s), parado e fora do
    documento em s4; real (launcher, `playAcrossSlides = 9`) de `menu.s257` a `menu.s259`, t 2,26 → 3,48 s
    em 1,2 s, conectado, no contêiner do carry;
  - `playtimeMs` ~25 s de jogo no ep3: `save:1` 13 297 ms, `save:auto:ep3` 10 797 ms (antes 0).
- **Depois das correções da 2ª revisão** (13/10/2026, mesmo ambiente):
  - playthrough do ep3: **222/272 slides**, 230 passos, 0 travas, 0 forçados, 0 erros de console, 0
    exceções, 0 erros do jogo, `completedChapters: ["ep3"]`, 4,8 min; troca sem transição mediana
    **16,5 ms**, p90 32 ms, máx. 201 ms; com transição mediana 165 ms, p90 1,0 s, máx. 3,2 s
    (`ep3.s2607`, transição de 3 s); montagem mediana 10,5 ms; nós 356 → 204, ouvintes 56 → 53;
  - `?still=` ep3 (19 slides, navegador a frio, servidor de teste aquecido; 3 execuções): mediana
    142–234 ms, máx. 194–369 ms. Detalhes em `packages/player/CONTRACT.md` ("Correções da 2ª revisão").
- Testes: `dom-runtime` 24 + `dom-adapters` 22 (happy-dom, ~3 s) — os 3 novos da 2ª revisão: volume da
  mídia de slide (Música/Efeitos, reaplicado; carry), carry com `volume`/`channel` + `onVolumeChange`,
  teclado com foco num controle.

### Pendências (F1/F2b)

- Módulos de verdade (F2b): a API e o hospedeiro existem e são testados com módulos sintéticos.
- ~~Código de save na interface, exportar/importar arquivo, PWA "baixar capítulo" (F1/F3).~~ FEITO no player
  (G7, W4 — `player/CONTRACT.md`, seção G7); o runtime não mudou.
- Destaque das escolhas pelo `selectedFill` real (F3, Salve); `fadeMs` de `show`/`hide` (hoje instantâneo).
- ~~Labirinto de hover no toque (ep3 s2745–s2751): o ALVO final é um botão de clique, então tocar direto
  nele passa a fase sem arrastar desde a zona de início (o bot do teste real fez isso).~~ W4: o alvo vira hover
  por arrasto pela regra `hoverGoals` do perfil (G5 → G8, ainda não importada) e o PETELECO não atravessa mais
  as paredes (varredura do hover — G7, seção abaixo).

### Pedidos

**Decisões da T13 (13/10/2026; registro em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da onda 2"):** 1 e 2
**ACEITOS** (API já listada; forma do pedaço escrita em FORMATO §12 e `types/build.ts`); 3 **RECUSADO por ora**
(vídeos dos 3 jogos com 0,3–0,6 MB, mídia do launcher 1,5 MB — reavaliar na F1 com bytes por sessão no
Android); 4 **JÁ ATENDIDO** (`cli/src/server.ts` responde `Range`); 5 e 7 informativos (pedaço com nome por
hash + recuperação de versão: F1); 6 **ATENDIDO** pelo T08. **Recebido do render (FOLLOWUPS r3) e aplicado pela
T13:** `clone()` de `dom/module-host.ts` tira o `content-visibility` da cópia (a `visibility` fica) + teste
"clone de molde OCULTO" em `test/dom-runtime.test.ts` (falha sem a linha — conferido).

1. (arquiteto) Registrar a API pública nova (lista acima) e atualizar a tabela "API pública" deste
   CONTRACT (`dom/*`). Tudo sai pelo `export *` dos barris; nada foi acrescentado ao barril.
2. (arquiteto + T11) **Formato do pedaço publicado** `game/chapters/<cap>/<seção>.<n>.json`: o player
   aceita um `SectionFile` com SÓ os slides do pedaço (forma preferida; validado com
   `assertValidSectionFile`) ou uma lista de slides. Fixar no FORMATO §12 / `build.ts`.
3. (T08) Mídia de slide com `preload = 'auto'` no modo `player` baixa o vídeo/áudio inteiro mesmo sem
   tocar (vídeo do launcher do SUB: ~19 MB por sessão, e `ERR_ABORTED` ao sair do slide). Sugestão:
   `preload = 'metadata'` (o runtime chama `play()`).
4. (T11) O servidor de prévia precisa responder `Range` (206) para áudio/vídeo: sem isso o Chromium não
   busca posição (`currentTime`, `trimStartMs`). O servidor de teste do player
   (`packages/player/test/support/serve.ts`) faz e serve de referência.
5. (T08/T12, informativo) Ajuste de toque: ver "Decisões"; alvo de toque do render perto de um campo
   nativo depende desse contorno do runtime.
6. (T08) Corrigir o comentário de `SlideView.dispose()` em `render/src/slide.ts`: "um `<audio>` desanexado
   continua tocando" é falso no navegador (HTML: mídia removida do documento é pausada; medido no Edge).
   A regra certa para o runtime é MOVER para outro contêiner no documento (é o que o T10 faz agora). O
   comportamento do render (parar só o que ficou dentro da raiz) está certo.
7. (T11, informativo) Os pedaços `game/chapters/<cap>/<seção>.<n>.json` não têm hash no nome: o runtime
   agora os pede com `cache: 'no-cache'` (revalidação). Se o build passar a usar nomes com hash do
   conteúdo no `BuildManifest.sections`, dá para voltar ao cache HTTP normal.

## API de módulos da F2b (arquiteto dos minigames, W4 — 13/10/2026)

Dono: arquiteto dos minigames (`docs/PLANO_F2.md` §3). Registro: `docs/CONTRATO_MUDANCAS.md` ("W4 — minigames");
decisões: ARQUITETURA §14. Os módulos de verdade moram em `@vnbobo/modules` (registro + kit + hospedeiro falso).

### Feito

- `core/modules.ts` (aditivo): `ObjectApi.brightness`, `children()`, `highlight(cor)`, `setClip(inset)`;
  `InputApi.pointer().touch`, `taps()`, `tapped(obj)`; `ModuleContext.find`, `all(nome ou RegExp)` (com filhos e
  clones), `elapsed()`, `ui.toast`, `controls(spec, { layout: 'row' | 'split' | 'dpad' })`; `go.end('skip')` = pular;
  `clipInsetCss` (puro).
- `dom/module-host.ts`: a API acima; filhos de CLONE são os da cópia (caixa com o deslocamento dela; visibilidade
  própria tirando as duas propriedades de oculto do render); clone parte da pose BASE do molde e nasce no lugar atual
  dele; `fadeOut`/`moveTo` no relógio do JOGO (completam quando o módulo termina); filtros/recortes/pose desfeitos na
  limpeza; falhas com nível `error`.
- `dom/game-runtime.ts`: `Slide.challenge.module` registrado roda o módulo (antes só `Slide.module`); módulo do
  `pauseSlide` na sobreposição (`startOverlayModule`: sem checkpoint, fora do modo história, relógio real; `win`/`skip`
  → `onWin`; nome fora de `outcomes` → `onLose` com AVISO registrado, como no slide); toque em objeto
  só-`unsupported` com módulo rodando vai para o módulo (sem o aviso); `ui.toast` (evento
  `message` + `GameUi.message(…, 'toast')`); `GameUi.controls(spec, press, opts?)`; `Game.devWinModule()` (só modo dev).
- **W5 (15/10, arquiteto de plantão — pedido 6 da G1):** no `frame`, o módulo do SLIDE não recebe o `tick` do quadro
  em que a pausa FECHA (`pausedAtStart`): o toque/clique no ⏵ do `pauseSlide` (ou o Esc/P) não chega a
  `taps()`/`tapped()`/`pointer()` do módulo e o relógio do jogo não andou nesse quadro. O quadro seguinte tem `dt` 0
  (o `resume` zera o relógio do quadro) — o sinal de "a pausa fechou" que o Bird já usa. Testes: 2 em
  `test/dom-modules.test.ts` (pausa pelo ❚❚ e por tecla; vermelhos sem a linha — conferido). Contornos que podem sair:
  `battle/touch.ts#createResumeGuard` (G1).
- **Normativo (documentado na W5, pedido 4 da G1):** um objeto cuja timeline TERMINOU numa saída fica oculto mesmo
  com `visible = true` escrito pelo módulo, até o módulo escrever pose ou opacidade (o `setVisual` do hospedeiro tira
  o estado da timeline do objeto). Módulo que mostra um objeto já "saído" escreve também `opacity`/`x`.

### Números medidos

- `test/dom-modules.test.ts` (happy-dom): 14 testes (16 desde a W5, com os 2 do quadro em que a pausa fecha) — `find`/`all`/filhos de clone, clone de molde movido (antes:
  deslocamento em dobro), toques e `tapped`, `pointer().touch`, toque `unsupported` com/sem módulo, brilho/destaque/
  recorte desfeitos, `clipInsetCss`, `elapsed`/`fadeOut`/`moveTo` congelados na pausa, `toast` e `controls` com
  disposição, falhas nos erros do jogo, `devWinModule`, `Slide.challenge.module` (módulo × modo história × não
  registrado), módulo do `pauseSlide` (sem checkpoint, no modo história, resultado `resume`, descarte ao fechar,
  resultado desconhecido → `onLose` + aviso nos erros).
- Conformidade com o hospedeiro FALSO do `@vnbobo/modules` (`modules/test/conformance.test.ts`): rastro de 33
  entradas igual nos dois.
- Projeto `runtime` inteiro: 11 arquivos verdes depois da mudança (os 10 de antes sem alteração de asserção).

### Pendências

- ~~Dica de disposição dos controles (`split`/`dpad`): o desenho é do player (G7)~~ — FEITO pela G7 (W4; pedido 2
  da G7, registrado na W5).
- `x/y` escritos continuam só na VISÃO (o mundo salvo não muda) — módulos guardam o que precisa atravessar em
  variáveis declaradas.

### Pedidos

(das tarefas G1–G8 para a API/hospedeiro: abrir aqui `#### <tarefa>`)

## G7 — `src/dom/**` no acabamento F1 (W4, 14/10/2026)

Dono: G7 (`docs/PLANO_F2.md` §G7) — o resto de `src/dom/**` fora dos trechos de módulo do arquiteto dos
minigames. Detalhes, decisões e números: `player/CONTRACT.md`, seção "G7 — acabamento F1 no celular".

- **Os itens do PLANO não precisaram de mudança no runtime.** O player usa só o que já existia:
  `GameUi.controls(spec, press, opts)` com a dica `opts.layout` (`row`/`split`/`dpad` desenhados em
  `player/src/controls.ts`; `press` empurra a ação no relógio do jogo como uma tecla); o evento `change` dos
  campos `.nv-input` (a folha de texto do celular escreve o valor no campo do slide e dispara `change` →
  `{ type: 'text' }` do `attachInput`, o mesmo caminho do teclado do PC); o evento `pause` (`overlay`) para
  esconder/soltar os controles e pôr o botão de tela cheia na sobreposição; `Game.view` (a da sobreposição quando
  aberta) para a regra do ❚❚; `Game.devWinModule()` para o "Vencer minigame" do painel dev; e
  `encodeSaveCode`/`decodeSaveCode` para o código de save.
- **Varredura do hover nos labirintos** (`dom/browser.ts`, `attachInput` — pedido 4 da G5, 14/10 05h30). Antes o
  hover era testado só no PONTO de cada quadro: um peteleco (o dedo sai da zona e chega ao alvo em 1–6 eventos —
  um arrasto rápido de verdade dá 60–120 eventos/s) atravessava as paredes. Agora, nos slides com
  `touch.startZone` (os labirintos de hover do ep3 e os "desvie" do JANTAR), a reta entre o último ponto avaliado e
  o atual é testada a cada ≤ 2 pt (`HOVER_SWEEP_STEP_PT`; teto de 800 amostras por quadro) e o 1º objeto de hover
  em que ela ENTRA dispara (`hoverEnter`) — a parede que está no caminho vence o alvo que está depois dela; a
  varredura para ali (a ação da parede troca de slide) e o resto da reta, se o slide não trocou, é varrido no
  quadro seguinte. O ponto de partida vale só no MESMO gesto (ou no mesmo trajeto do mouse DENTRO do palco): toque
  novo, fim do gesto, troca de slide e o mouse saindo do palco recomeçam do ponto atual (o dedo que levanta e desce
  noutro lugar não "anda"; a zona de início continua sendo a regra do toque). Fora dos slides com `startZone`, nada
  muda (hover no ponto de cada quadro). De quebra: o mouse que arrasta COM o botão volta ao hover sem botão a partir
  do ponto onde soltou (antes ficava com o ponto de antes do clique até o próximo movimento).
  - Testes (`test/dom-adapters.test.ts`, happy-dom): peteleco de UM evento da zona ao alvo → `hoverEnter` da PAREDE
    primeiro (toque e mouse); o mouse que sai do palco e volta noutro ponto recomeça dali; sem `startZone` só o alvo
    (nada muda); toque novo não varre desde o último ponto; arrasto devagar dispara a parede uma vez. Conferido
    que falham sem a varredura e sem o recomeço no toque novo (mutação desfeita).
  - Edge (14/10 05h35–05h55; roteiro da G5 copiado para `local/.cache/g7/g5-edge.ts`, player construído da fonte
    atual, regra `hoverGoals` + patches da G5 aplicados NA REDE — `--fix` —, Android 800×360 com toque e CPU 4× / PC
    1280×720 com mouse; relatório `local/.cache/g7/g5-out/`): **peteleco atravessa 0/12 no Android e 0/12 no PC**
    (era 8/12 nos dois — 1 e 4 eventos da zona ao centro de cada um dos 6 alvos; todos voltam ao s2743); arrasto
    pelo caminho 6/6 + 2/2 do JANTAR por aparelho; paredes 56/56 por aparelho (40 do SUB + 16 do JANTAR); toque
    direto no alvo 0/6 no Android; labirinto inteiro do ep3 (título → JOGAR → 3 fases → FINAL RUIM e → FINAL BOM)
    nos dois; quadros com CPU 4× p95 18,2–18,6 ms (Android) e 18,1–18,4 ms (PC); 0 erros de jogo e de console. No
    PC o `mouse.click` direto no alvo (o cursor "teletransportado" de fora do palco) ainda passa 6/6 — sem zona de
    início no mouse, "como antes" (PLANO §G5); um mouse que ANDA pelo palco até o alvo é varrido.
- Portão `npm run gate -- runtime --paths <browser.ts, dom-adapters.test.ts, este CONTRACT>` (14/10, 05:36):
  **11/11 arquivos, 188/188** (185 + os 3 novos). Rodada anterior (01:50, sem a varredura): 11/11, 185/185; numa de
  00:52 (máquina com 40+ Edge de outros agentes) o "vazamentos — 100 trocas de slide" de `dom-runtime.test.ts`
  falhou uma vez e passou sozinho logo depois — sensível a carga.
- Pedido ao arquiteto: registrar a varredura no `docs/CONTRATO_MUDANCAS.md` (W4) — comportamento de entrada
  (FORMATO §6, `on.hoverTouch: drag`: "nos slides com `startZone`, a reta entre dois quadros também conta"), sem
  mudança de API nem de formato.

### Consolidação W5 (14/10 22h30 – 15/10, G7)

Conferido no CÓDIGO (os relatórios da W4 foram sobrescritos por re-execuções). Mudou no `attachInput`
(`src/dom/browser.ts`), sem API nova nem mudança de formato:

- **A varredura segue o TRAJETO reportado** (achado da revisão da G7, 14/10 06h): nos slides com `startZone`, o
  hover varre os pontos que o navegador ENTREGOU desde o último quadro — cada `pointermove` e os agrupados dele
  (`getCoalescedEvents`; teto `HOVER_ROUTE_MAX_POINTS` = 1024 por quadro) — em vez da corda entre dois quadros. Com a
  CPU lenta chegam vários eventos por quadro, e a corda de um arrasto rápido pela CURVA do corredor cortava o canto e
  "encostava" na parede sem o dedo ter passado ali. O peteleco (1–4 eventos em linha reta) continua pego. Quando a
  varredura para numa parede, os pontos depois dela ficam para o quadro seguinte (a ação da parede troca de slide).
- **2º dedo no arrasto** (pedido 7 da G4 — `packages/modules/CONTRACT.md`, limite 2 da seção G4): um mapa de dedos
  na tela. O dedo que DESCE por último continua ficando com o gesto (o toque do 2º dedo no placar/botão do slide age,
  como antes). Novo: quando o dono do gesto SAI e outro dedo continua no palco, o gesto VOLTA para o último que
  desceu, sem clique ao soltar (`moved`); a posição dele vai no próximo movimento ou depois de 2 quadros — nunca no
  mesmo quadro do clique do dedo que saiu (os `taps()` dos módulos usam o ponteiro do quadro). Nos labirintos o dedo
  que volta fica SEM hover (andou sem ser avaliado: recomeça na zona). O 1º dedo primário que desce limpa restos de
  dedos que não avisaram a saída. Antes, o dedo que ficou não guiava mais até ser solto e posto de novo (o Bird
  morria com um 2º dedo acidental).
- Testes (`test/dom-adapters.test.ts`, happy-dom): "a varredura segue o TRAJETO reportado (vários eventos num
  quadro, e os agrupados)…", "2º dedo: assume o gesto…; ao sair, o gesto VOLTA ao dedo que ficou…" e "labirinto: o
  dedo que recebe o gesto de volta NÃO tem hover". **Mutação** (cópias mutadas do `browser.ts` em
  `local/.cache/g7/w5b/mut/`, sem tocar no fonte; os 29 testes do arquivo): original 29/29; sem a devolução do gesto →
  o teste do 2º dedo falha; só a corda (sem o trajeto) → o do trajeto falha; sem a varredura → o do peteleco e o do
  trajeto falham.
- `test/dom-runtime.test.ts`, "vazamentos — 100 trocas de slide": tempo explícito de 30 s. Estourava os 5 s padrão
  com a máquina cheia (5,1 s no portão de 15/10 00:56; já tinha acontecido em 14/10 00:52) sem vazamento nenhum — o
  critério é a CONTAGEM de ouvintes/visões/listas/timers, não o tempo.
- **Edge** (site construído pelo `buildSite` sobre o `player/dist` de 15/10 01:01, servido em subpasta; Android
  800×360 com toque real do CDP e PC 1280×720; roteiros `local/.cache/g7/w5b/site-real.ts` e
  `local/.cache/g7/w5/maze.ts`):
  - 2º dedo no Bird (ep2 s1910, `ready`, sem `?dev`): dedo A guiando em y 140 → dedo B toca o palco em y 290 (longe
    do placar) e sai → o submarino volta a 140 e segue A até 230: **3/3**. O player de 14/10 05:52 (sem a devolução),
    mesmo roteiro: **0/3** (fica em 290 e não segue mais A). Eventos de ponteiro conferidos: B solto sozinho, não
    primário. 0 erros. O 2º dedo no PLACAR (`Pontos`, a pausa do slide) com o 1º guiando (roteiro da G4,
    `pause-touch.ts second`): pausa 3/3, submarino parado (0 px), volta sem morrer — a devolução não atrapalha o
    toque do 2º dedo.
  - Labirintos do ep3 (s2745, s2746, s2750): peteleco de 1, 2 e 4 eventos da zona ao alvo → parede **9/9**; arrasto
    pelo caminho (folga 6 pt) com um ponto a cada 16 ms a 400 e 800 px/s → sem parede **6/6**; rajadas (vários eventos
    por quadro, agrupados pelo navegador) com pontos a cada 6 e 12 px (330–700 px/s) → sem parede **6/6**; PC: mouse
    pelo caminho → sem parede 3/3; mouse em UM passo da zona ao alvo → parede 3/3. 0 erros.
  - Limite medido (não é defeito): pontos a cada **24 px** (1500 px/s com só 60 pontos/s) no caminho de folga 6 pt do
    s2750 → parede (s2745 e s2746 passam). A própria polilinha REPORTADA atravessa a parede `ep3.s2750/10` no 4º
    segmento (26 pt; teste de toque ao longo dela, `local/.cache/g7/w5/diag-maze.ts`): a varredura dispara pelo dado
    que recebeu. Com pontos a cada 6–10 px (1500 e 2500 px/s com 4 ms entre pontos, rodada de 14/10 22:50) os 3
    passam; um aparelho de verdade entrega os pontos agrupados do digitalizador (≥ 120 Hz).
- Portão `npm run gate -- runtime --paths <src/dom, test/dom-adapters.test.ts, test/dom-runtime.test.ts, este
CONTRACT>` (15/10 01:37): **OK** — typecheck nas 2 configurações, **11/11 arquivos, 191/191 testes** (188 + os 3
  da W5), prettier OK. O das 00:56 (antes do tempo explícito) tinha falhado só no "vazamentos" por tempo (5,1 s).

## G7b — entrada de toque no runtime (W6, 15/10/2026)

Dono: G7b (`docs/PLANO_F2.md` §G7b e §3, W6) — `src/dom/browser.ts` (entrada: ponteiros, hover, gesto),
`test/dom-adapters.test.ts` (casos de entrada) e, no player, só o desenho do cursor e a regra do ❚❚ (seção "G7b" do
`player/CONTRACT.md`). Responde aos pedidos 7 e 8 da G5, 6 da G2 e 6(b) e 7 da G4 (`packages/modules/CONTRACT.md`,
"Pedidos"). Sem campo novo no formato; `game-runtime.ts`, `module-host.ts`, núcleo e barris NÃO foram tocados.

### Feito (item a item do PLANO)

1. **Cursor de toque nos slides com `touch.startZone`** (G5, pedido 7 — DECISOES #8 "labirinto com avatar
   arrastado"; modelo de referência `modules/src/hovermaze/cursor.ts`). No toque/caneta, o ponto do HOVER deixa de ser
   o dedo e passa a ser um cursor:
   - nasce no CENTRO da zona de início a cada entrada no slide (zona = retângulo, ou o 1º objeto da lista que existir
     — caixa medida); trocar de slide o põe no centro da zona nova e só um dedo que DESCER nele o conduz (o arrasto
     que vinha do slide anterior acaba, como o gesto já acabava — FORMATO §6);
   - anda RELATIVO ao dedo: Δcursor = ganho × Δdedo em pt do palco (`TOUCH_CURSOR.gain` = 1/4, o medido pela G5),
     preso no palco (0…w × 0…h), a cada ponto que o navegador reporta (os agrupados também); o dedo que desce em
     QUALQUER lugar não o move, levantar não o move e o próximo traço continua dele; o trajeto do cursor é contínuo
     entre os traços e VARRIDO como o do dedo era (passo ≤ 2 pt — sem teletransporte); um 2º dedo que assume o gesto
     o conduz do mesmo jeito (relativo: nada salta);
   - avaliado a CADA quadro, com ou sem dedo na tela (o fantasma do 143 pega o cursor parado, como pegava o mouse);
   - ACELERAÇÃO opcional (`touchCursor: { maxGain }`, até 1/2 com o dedo rápido — `slowPxPerMs`/`fastPxPerMs`);
     padrão DESLIGADA (a G5 mediu 1/4 sem aceleração; o intestino do JANTAR pede 46 traços — se o Erick achar demais,
     é a opção a ligar, medindo de novo);
   - o toque SEM arrasto (≤ 12 px) continua sendo CLIQUE no ponto do DEDO (botões de sair do 141–143, a pausa); a zona
     de início deixa de ser alvo do dedo (a do SUB tinha 25 px no Android);
   - DESENHADO pelo player: o runtime despacha `TOUCH_CURSOR_EVENT` (`'nv-touchcursor'`, `CustomEvent` no
     `stage.host`, `detail` = `{ x, y }` em pt do palco ou `null`) só quando muda; o player desenha um anel ≥ 44 px
     com o ponto de teste no centro. Escondido na pausa (a sobreposição não tem zona) e de volta no MESMO lugar. Outro
     hospedeiro do `createGame` (a prévia do editor) que quiser o desenho ouve o mesmo evento;
   - liga com o 1º toque/caneta em qualquer lugar da página — ou já na entrada do labirinto num aparelho
     `(pointer: coarse)` (opção `coarsePointer`); o MOUSE o desliga (no mouse nada muda). `touchCursor: false` volta
     ao comportamento anterior (hover no dedo que começa na zona — os testes antigos usam assim).
2. **Mouse nos slides com `touch.startZone`** (G5, pedido 8): o ponto do hover fica PRESO no palco — fora dele (faixas,
   botões do player, outras partes da página — a janela é ouvida enquanto o mouse está fora do `host`) vale o ponto da
   BORDA mais próximo, varrido como os outros; sair do palco (ou da janela) não zera o trajeto. O 1º ponto depois de
   carregar/trocar de slide é varrido desde a ÚLTIMA posição conhecida do mouse (a janela guarda a posição também
   sobre as telas do player); sem nenhuma (página aberta direto no labirinto, sem mexer no mouse), desde o centro da
   zona de início. O botão do mouse apertado num labirinto também não recomeça o trajeto (um `mouse.click`
   "teletransportado" é varrido).
3. **2º dedo durante um arrasto num slide de MÓDULO** (G2 pedido 6, G4 pedido 7) — **opção (b)**, toda no runtime (o
   módulo continua vendo UM ponteiro; nenhuma mudança na `InputApi` nem no `createDrag`): com o dono do gesto
   ARRASTANDO (andou mais de 12 px, ou está na tela há ≥ 250 ms — `DRAG_HOLD_MS`: o dedo PARADO que segura o submarino
   também conta) num slide com `Slide.module`/`Slide.challenge.module` (opção `exclusiveDrag`; padrão = o dado do
   slide), o 2º dedo vira CONVIDADO: não toma o gesto, não manda amostra de ponteiro (0 saltos) e o toque dele (sem
   arrasto) só vira `click` num objeto com ação de clique de verdade (o placar `Pontos` que pausa) — nada para
   "qualquer lugar" nem para objeto só `unsupported` (a interface do módulo); o 1º continua guiando, inclusive depois
   que o 2º sai; se o 1º sai antes, o convidado não herda o gesto. Dois toques RÁPIDOS sobrepostos (o 1º sem arrastar,
   < 250 ms — os polegares na batalha) seguem a regra de antes (o 2º assume). Os botões do player (❚❚, controles) nem
   passam por aqui (ficam fora do `host`). Fora dos slides de módulo nada muda (a devolução do gesto da W5 continua).
4. **❚❚ com o MOUSE num módulo** (G4, pedido 6b) — no player (`app.ts#updatePauseButton`, seção G7b do
   `player/CONTRACT.md`): com o mouse em uso e um minigame RODANDO no slide, o ❚❚ não aparece (nem no palco nem na
   faixa); Esc continua pausando, e a pausa do próprio slide (o placar).

### API (aditiva, `dom/browser.ts` — sai pelo `export *` do barril, que não mudou)

`AttachInputOptions.touchCursor?: Partial<TouchCursorConfig> | false`, `.exclusiveDrag?: () => boolean`,
`.coarsePointer?: () => boolean`; `TouchCursorConfig` (`gain`, `maxGain`, `slowPxPerMs`, `fastPxPerMs`),
`TOUCH_CURSOR` (padrão: 1/4, sem aceleração), `TOUCH_CURSOR_EVENT`, `TouchCursorDetail`. O jogo não passa nenhuma
opção nova (valem os padrões — pedido 1 para o `exclusiveDrag` exato).

### Decisões (com motivo)

- **2º dedo = opção (b) no runtime**, não (a) um contador de gesto na `InputApi`: (b) não muda a API dos módulos nem o
  kit, vale para qualquer módulo de arrasto (e os do editor) e o módulo não vê salto NENHUM — com (a) o `createDrag`
  encerraria o arrasto a cada 2º dedo (o avatar pararia até um toque novo). Os contornos dos módulos (`touchJumpPt` da
  G2, a espera da G4) ficam inofensivos.
- **"Slide de módulo" pelo DADO do slide** (contorno do pedido 1): o `attachInput` não sabe se o módulo RODA; no modo
  história o cartão cobre o palco (o toque nem chega aqui), então a diferença só existe num slide de módulo não
  registrado e sem cartão — o 2º dedo só perderia o toque "qualquer lugar" enquanto o 1º arrasta.
- **Arrasto = 12 px OU 250 ms na tela**: o Bird segura o submarino com o dedo PARADO; sem o tempo, um 2º dedo com o 1º
  parado tomaria o gesto (o salto medido na W5). Toques rápidos sobrepostos continuam sendo dois toques.
- **O cursor nasce sempre no centro da zona e o dedo do slide anterior não o conduz**: na troca o jogador não vê o
  labirinto novo durante a transição; continuar o traço levaria o cursor a uma parede do slide novo.
- **Mouse sem posição conhecida parte do centro da zona**: é onde o labirinto começa (como o cursor de toque); no jogo
  a posição é sempre conhecida (o clique que levou ao labirinto, o "Toque para jogar").
- **A borda livre do JANTAR 215** (medido, abaixo): a borda ESQUERDA não tem parede entre o ponto de saída mais perto
  da zona (y 118) e o de entrada mais perto do alvo (y 424); com o mouse PRESO na borda, contornar pela faixa ainda
  chega ao alvo (trajeto de 1 154 pt, contra 830 pt do traçado do bot) — é o que o cursor do PowerPoint em tela cheia
  faz deslizando pela borda (DECISOES #19: mesma finalidade; não é atalho). O atalho que FECHOU é o de sair da janela e
  voltar por outra borda (o caso da G5) e o do 1º ponto "teletransportado".

### Testes (`test/dom-adapters.test.ts`, happy-dom — 10 novos; 39 no arquivo)

Cursor: nasce no centro da zona; ganho 1/4; descer/levantar não move; traço seguinte continua; preso no palco; o
evento de desenho; toque direto no alvo sem efeito; toque sem arrasto = clique no DEDO; a parede no caminho do cursor
dispara antes do alvo (varredura); `(pointer: coarse)` mostra na entrada e um alvo que anda até o cursor parado
dispara; troca de slide → centro da zona nova e o dedo antigo não conduz; a pausa esconde e ele volta no mesmo lugar;
mouse desliga e toque liga; aceleração opcional. Mouse: fora do palco = borda varrida (sair por um lado e voltar por
outro passa pela parede encostada na borda); 1º ponto depois da troca de slide varrido desde a última posição; sem
posição, desde o centro da zona; clique "teletransportado". 2º dedo num módulo: longe, perto, arrastando, no botão só
`unsupported` (nada), no placar (clique, sem amostra), o 1º segue guiando, o 2º não herda; o 1º parado ≥ 250 ms; dois
toques rápidos sobrepostos como antes; o 1º vindo do slide anterior. Os 6 testes antigos de labirinto no DEDO passaram
a usar `touchCursor: false` (o comportamento continua existindo com a opção) e o trecho "o mouse que sai do palco
recomeça dali" virou o contrário (pedido 8). **Mutação** (cópias de `browser.ts` em `local/.cache/G7b/mut/`,
`local/.cache/G7b/mutate.sh`, sem tocar no fonte; os 24 testes do `attachInput`): original 24/24; sem o cursor → 6
falham; mouse sem borda → 1; mouse zerando na troca de slide → 2; sem o convidado → 2; cursor sem voltar ao centro
na troca → 1; trajeto do cursor zerando ao levantar → 1; botão do mouse recomeçando sem o centro da zona → 1.

### Números medidos (Edge — `local/.cache/G7b/edge.ts`, relatórios em `local/.cache/G7b/out/` e `out-before/`)

Player construído da fonte atual (pasta temporária; `packages/player/dist` intocado), `/game/*` pela prévia da CLI
sobre os projetos IMPORTADOS, a regra `hoverGoals` (G8, ainda não importada) EMULADA na rede como a G5 fazia
(`g5/edge4.ts`); o cursor é o do runtime (nenhum script emulando). Android 800×360 `isMobile`/`hasTouch`, CPU 4×,
toques reais do CDP (`touchEnd` lista os pontos que SAEM); PC 1280×720 (e 1280×600, com faixas). "Antes" = player da
W5 (`local/.cache/g5/player-dist4`, só leitura). Duas rodadas completas (15/10, 11h32 e 11h44 — a 2ª com o código final), mesmos resultados; "antes" às 11h42:

| Critério (PLANO §G7b)                                                                                       | Depois (G7b)                                                                                                                                 | Antes (W5)                                                           |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Dedo com erro σ 4 px nos 4 labirintos (SUB 141, 146→147; JANTAR 215, 525)                                   | **16/16** nas duas rodadas (4 por labirinto); runtime = previsão da grade 16/16 (97–100 %); 7/16/12/46 traços                                | (σ 4 px sem cursor: 0/12 na verificação W5)                          |
| Tocar direto no alvo (os 8 alvos dos 7 labirintos)                                                          | **8/8 sem efeito**, cursor parado no centro da zona                                                                                          | com a regra, 0/8 também (G5); sem ela (os dados de hoje), 6/6 passam |
| Reta do dedo zona → alvo (pelo cursor)                                                                      | **8/8 voltam ao início** (SUB → 2743, JANTAR → 962/1277)                                                                                     | —                                                                    |
| Toque sem arrasto no botão de sair (141–143)                                                                | **3/3 navegam** (→ 2730)                                                                                                                     | —                                                                    |
| Cursor na entrada (aparelho de toque)                                                                       | 4/4 no centro da zona antes de qualquer toque, desenho 44×44 px                                                                              | não existia                                                          |
| Mouse: sair da JANELA e voltar pela borda perto do alvo (JANTAR 215)                                        | **0/3 chegam, 3/3 voltam ao 962**                                                                                                            | **3/3 chegavam**                                                     |
| Mouse: o 1º ponto "teletransportado" (`mouse.click` no alvo)                                                | **0/3 passam** (voltam ao 962)                                                                                                               | 3/3 passavam                                                         |
| Mouse: contornar pela faixa (borda esquerda LIVRE)                                                          | chega (1 154 pt) — igual ao cursor preso do original                                                                                         | chega                                                                |
| Mouse: o traçado de verdade (215 e SUB 141)                                                                 | 2/2 passam                                                                                                                                   | 2/2                                                                  |
| Bird (ep2 s1910) com o 1º dedo guiando em y 140: 2º dedo longe (y 290) e perto (30 px)                      | **0 px** de desvio do submarino em todas as tentativas (7 válidas, sem morte, nas 2 rodadas); o 1º segue até 230; o 2º no placar pausa 12/12 | **4/4 com salto**: 160 px (longe), 30 px (perto)                     |
| Labirinto da G2 (ep1 s1087, cópia com a estrutura da G8): 2º dedo longe / no caminho a < 60 pt; o 1º retoma | **10/10 · 10/10 · 10/10** (nas 2 rodadas)                                                                                                    | 0/10 · 10/10 · 0/10                                                  |
| ❚❚ no Bird: PC com mouse / Android                                                                          | **nenhum** (Esc pausa) / na faixa direita, como antes; num slide comum, os dois têm ❚❚                                                       | PC: no palco (canto `tr`)                                            |
| Erros                                                                                                       | `errors()` do jogo e console **vazios** em todos os cenários                                                                                 | idem                                                                 |

Quadros durante o arrasto (1ª tentativa de cada labirinto, Android CPU 4×): p95 16,8–16,9 ms nos 4 (1ª rodada); na 2ª,
16,8–16,9 ms em 3 e 33,4 ms no 215, com um engasgo de 4,5 s no 525 — máquina disputada por outros agentes (G4 já tinha
medido que o quadro desta máquina varia com a carga; o laço do cursor é uma chamada de `hitTest` por quadro, a mesma
do dedo parado de antes).

### Pendências

- ~~**G8:** com o cursor no runtime, a regra `hoverGoals` (pedido 1 da G5; "Para a G8" da seção G5 dos módulos) pode
  entrar nos DOIS jogos — era a condição ("SÓ junto com o cursor da G7b"). Até lá, no jogo o alvo continua sendo
  clique (o toque direto passa) — o cursor já vale, mas sem a regra ele não muda o resultado.~~ **FEITO pela G8 (W6)**:
  `hoverGoals` no ep3 141–146 e no JANTAR 215/525, projetos reimportados.
- ~~**G5:** remedir sem emulação do cursor (`edge4.ts`/`cursor/edge-cursor.ts` sem o `CURSOR_SCRIPT`; o gancho
  `window.__vnbobo.touchCursor()` dá onde o cursor está) depois da reimportação da G8.~~ **FEITO pelo arquiteto de
  plantão (W6, 16/10)**: este roteiro com a regra lida dos dados reimportados (nada emulado) — σ 4 px 16/16, toque
  direto 8/8 sem efeito, reta até a parede 8/8 voltam, botão de sair 3/3, mouse pela janela 0/3, 1º ponto
  "teletransportado" 0/3, traçado de verdade 2/2, p95 16,8–16,9 ms, 0 erro (`local/.cache/w6/oncall/g5/`).
- Teste no Android de VERDADE (ganho, desenho, cansaço do intestino com 46 traços) fica para o Erick (PLANO §G8).

### Pedidos

1. **[W6: ADIADO pelo arquiteto de plantão — o contorno (o dado do slide) fica; a diferença só existe num slide de módulo NÃO registrado e sem cartão]** **Arquiteto (`game-runtime.ts`, opcional):** passar `exclusiveDrag: () => !!this.cur?.module && !this.cur.module.ended`
   (o módulo RODANDO, não o dado do slide) e `coarsePointer` vindo do player se ele tiver a regra própria. Contorno: o
   dado do slide (decisão acima).
2. **[W6: ADIADO — = G4 6(a); contorno: Esc e a pausa do slide]** **Arquiteto (API, opcional — = G4 6(a)/G7 6):** uma dica do módulo para o ❚❚ (`ctx.ui.pauseButton('touch')`) para o
   player esconder o ❚❚ no mouse SÓ nos módulos em que o cursor é o avatar (Bird, labirinto com "seguir o mouse");
   hoje ele some no mouse em todo minigame rodando. Contorno: Esc e a pausa do slide.
3. **[W6: ATENDIDO — `docs/CONTRATO_MUDANCAS.md` "W6", tabela "API pública" acima, `player/CONTRACT.md` "Contratos externos", pedidos marcados no `modules/CONTRACT.md`]** **Arquiteto — registros:** `docs/CONTRATO_MUDANCAS.md` (W6): o comportamento de entrada novo (cursor de toque nos
   slides com `startZone` — FORMATO §6 diz "exige começar na `Slide.touch.startZone`": com o cursor, o cursor SEMPRE
   começa nela; o mouse preso no palco nos labirintos; o 2º dedo convidado nos slides de módulo), a API aditiva acima, o
   gancho `touchCursor()` e a regra do ❚❚ no `player/CONTRACT.md` ("Contratos externos"); na tabela "API pública"
   deste CONTRACT, a linha `dom/browser.ts`. E marcar ATENDIDOS os pedidos 7 e 8 da G5, 6 da G2 e 6(b)/7 da G4 no
   `packages/modules/CONTRACT.md` (seções de tarefas encerradas); o plano B da G5 (pedido 9, `ctx.hoverAt`) não é
   acionado.

## W7 — correção final dos jogos: rede caindo (aceitação, 16/10/2026)

Dono: integrador dos jogos (W7). Achados do revisor de aceitação (`local/.cache/w7/GAMES.accept.json`); o resto da
W7 (direcional, dica do cursor, imagens offline, "Baixar capítulo", pausa) está no `player/CONTRACT.md`, seção "W7".

### Feito

- **BGM depois de uma queda de rede** (`dom/audio.ts`): a faixa que começava sem internet deixava o `<audio>` em ERRO
  (`error.code` 4, `readyState` 0) e a mesma faixa não reinicia por regra — a música sumia até a zona trocar de
  faixa, mesmo com a rede de volta. Agora o `error` da voz ATUAL marca a faixa como falha e ela é TENTADA DE NOVO
  (fonte recarregada com `load()`, toca de onde estava): no evento `online`, na entrada de slide (no máximo a cada
  `BGM_RETRY_SLIDE_MS` = 3 s), na volta da pausa e por tempo, em espera crescente (`BGM_RETRY_DELAYS_MS` = 2, 5, 10,
  20, 30 s; até `BGM_RETRY_MAX` = 12 por tempo, zerado quando toca ou num `online`); pedir a mesma faixa em falha
  também tenta. Trocar de faixa cancela a tentativa; na pausa a tentativa não toca. Os SFX que falharam ao baixar
  saem do cache de decodificação (o próximo pedido baixa de novo).
- **Aviso do slide que não carregou sem internet** (`dom/game-runtime.ts`, `NEXT_SLIDE_OFFLINE_TEXT`): com
  `navigator.onLine === false` o toast diz "Sem internet: o próximo slide não carregou. Tente de novo quando a conexão
  voltar — ou baixe o capítulo em Capítulos para jogar sem internet." (antes, só "Não foi possível carregar o
  próximo slide."); com rede, o texto antigo.

### API (aditiva; sai pelo `export *` de `dom/audio.ts` no barril, que não mudou)

`AudioEngineOptions.network` (de onde vem o `online`; padrão a janela; `null` = não ouvir) e as constantes
`BGM_RETRY_DELAYS_MS`, `BGM_RETRY_MAX`, `BGM_RETRY_SLIDE_MS`.

### Medido (Edge, SUB ep1 pelo site construído, contexto sem service worker)

Offline a partir de ep1.s268 por 25 toques; a zona de música seguinte começa sem rede no s283: o elemento da faixa fica com `error.code` 4,
`readyState` 0, tempo 0 (o achado). Rede de volta no s286: em menos de 1 s `error` nulo, `readyState` 4 e o tempo
andando (0,65 s → 5,72 s em 6 amostras de 1 s), sem mudar de slide; dois slides depois, 9,0 s. 0 erro de página.
Slide cujo pedaço não veio (salto offline): o toast novo; com a rede de volta o jogo avança.

### Testes (`npm run gate -- runtime` verde, 208)

`test/dom-adapters.test.ts`: a faixa com erro é tentada de novo no `online` (mesma URL, toca) e para quando toca;
sem `online`, por tempo (espera crescente) e na entrada de slide, trocar de faixa cancela, a pausa não toca a
tentativa; o SFX que não baixou baixa de novo. `test/dom-runtime.test.ts`: o aviso do slide sem internet.

### Pedidos da W7

1. **[W7: ACEITO — registrado]** **Arquiteto — registro (`docs/CONTRATO_MUDANCAS.md`):** a API aditiva acima e o texto novo do toast offline.
   Contorno: nenhum necessário.

## P01 — runtime resolve o slide vinculado (F5, W9, 16/10/2026)

Dono: P01 (`docs/PLANO_F5.md` §P01 e §3) — `src/**` (menos `core/reader.ts`, da P02), `test/*f5*` e esta seção (a do
render está em `render/CONTRACT.md`, "P01"). Contrato: FORMATO §5.3 (§5.3.7 = a tabela do runtime). Sem campo novo no
formato; barril `src/index.ts` NÃO mudou (tudo sai pelo `export *` de `dom/game.ts`/`dom/browser.ts`/`core/*`).

**MARCO 1 da P01 — PRONTO (W9, 16/10/2026)**: `SlideSource` resolvido no player e na fonte em memória
(`resolvingSlideSource`, o mesmo código) e os ganchos do player de VN (`canSkip`, `lineComplete`, `advance()`,
`snapshot()`/`rollback()`, `swipe`, `textScale`), com a fala no evento de slide. A P02 e o critério "F5 = mesmo palco"
das tarefas do editor podem construir em cima. **A guarda saiu no runtime** (`{ f5: 'accept' }` onde a fonte valida):
1 das 4 aceitações do item de saída "padrão da guarda → `accept`" (com a P03 e a P04 feitas, falta a V02).

### Feito (item a item do PLANO)

1. **Fonte resolvida** (`dom/source.ts`, novo; `dom/game.ts` reexporta — a API pública de antes continua): os
   pedaços guardam os slides CRUS e a fonte devolve o RESOLVIDO por UM `createSlideResolver` dela. `get(id)` busca a
   CADEIA em laço (`inheritanceChain(id).missing` = o próximo pedaço; a base pode estar noutro pedaço, seção ou
   capítulo); enquanto resolve, os pedaços da cadeia ficam PRESOS (o LRU não os despeja no meio — conferido com LRU de
   2 e cadeias de 30 que atravessam pedaços); `prefetch(ids)` traz as cadeias; despejar um pedaço chama
   `resolver.forget(slides do pedaço)` (o cache nunca guarda mais que os slides dos pedaços vivos). Slide sem campo da
   F5 = o MESMO objeto cru e nenhuma entrada no cache (`size` 0 nos 3 jogos). Aditivos: `SlideSource.resolved?(id)`
   (o `ResolvedSlide` completo: fala, falas da página, cadeia, objetos do layout) e `stats?()` (`SlideSourceStats`:
   `resolverSize`, pedaços, slides vivos, tempo da última resolução, as últimas a FRIO e as últimas de todas com o slide e se foi a frio — `recentResolves`), `ResolvingSlideSource`,
   `resolvingSlideSource(inner, project)` — o invólucro para a fonte EM MEMÓRIA que devolve crus (prévia, testes).
   **Guarda**: `assertValidSectionFile`/`validateSlide` da fonte com `{ f5: 'accept' }` (era `game.ts:411`) no
   MESMO arquivo e na mesma mudança em que a fonte resolve.
2. **`InheritanceError` na carga = slide que não carrega** (ARQUITETURA §13): base inexistente/ausente
   (`InheritanceError('missing')`), ciclo, profundidade — a navegação avisa ("Não foi possível carregar o próximo
   slide") e o slide anterior continua jogável; no começo, `GameStartError`. Falha de REDE ao buscar a base sai como o
   erro da rede (o aviso "sem internet" da W7 depende disso). **Rede de segurança do jogo**: uma fonte SEM `resolved`
   (antiga, de outro hospedeiro) que entregue um slide ainda com campos da F5 é RECUSADA (`loadResolved`: nunca
   monta só os objetos próprios de um vinculado); a que entrega slides já resolvidos (a prévia do editor da V02,
   `viewSlide`) passa, como slide sem fala.
3. **Linhagem e identidade efetiva nos pontos que leem o mundo** (a lista do PLANO, conferida no código):
   `render/src/node.ts` (montagem) e `core/state.ts` `baseVisible` → `effectiveOverrideOf`; `core/actions.ts`
   `visible()`/`textOf()` → `answersToId` (o ID do original acha a cópia desvinculada no slide) + `effectiveOverrideOf`;
   `handlesFor` do `dom/game-runtime.ts` → as cópias pela linhagem (`aliases`, índice preguiçoso por slide) — a ação de
   mundo pelo ID do original que roda NO slide desvinculado atualiza a VISÃO da cópia na hora (com o valor EFETIVO: o
   mundo gravado no ID da própria cópia vence, como na montagem); `prepareTimeline` → `effectiveOverrideOf`; **Morph
   regra 1** (`core/morph.ts`) → `effectiveIdentity(a) === effectiveIdentity(b)` (sem `identity` nem `aliases` é o
   próprio ID: a regra 0 já casou — os importados não mudam).
4. **Mundo**: `hide`/`setPos`/`setText` num objeto HERDADO valem em toda a família e nas cópias desvinculadas (e na
   cópia de cópia); save/carga no meio da sequência = o mesmo palco.
5. **Efeitos do layout são efeitos comuns** (confirmado com teste): máquina de escrever (`appear`/`fade`/`custom`),
   entradas `start`/`text` e o ▶ padrão no fim do texto seguem a velocidade do jogador (`typewriterSpeed`), o "1º
   toque completa" (§5.1) e o pular.
6. **Evento de slide com a fala** (aditivo): `GameEvent 'slide'` ganha `line?: ResolvedLine` (a fala DESTE slide) e
   `lines?` (as falas no palco, da mais antiga para a atual: NVL/chat acumulam a página; ADV = `[line]`); a pré-carga
   das imagens usa o RESOLVIDO (o `load` do pré-carregador é o `get` da fonte: retratos das vagas e sprites por
   `overrides.image` entram).
7. **Ganchos do player de VN (a P02 não edita `game-runtime.ts`)** — `GameOptions`/`Game` (aditivos):
   - `canSkip?(slide, info: SkipInfo)` — consultado pelo pipeline do pular (`onSkip`) ANTES de cada passo, DEPOIS das
     paradas de sempre (escolha, módulo, tela que espera resposta, fim do capítulo, slide sem `tapAnywhere`); `false` =
     o pular para ali. `SkipInfo`: `seenBefore` (visto ANTES desta entrada — `PlayerProfile.seen`), `line`, `slide`
     (resolvido), `hasTextInput`. Gancho que lança = não pula (aviso no log).
   - `GameEvent 'lineComplete'` `{ slide, line?, byTap }` — fim da máquina de escrever/entradas (o grupo automático),
     sozinha ou pelo toque que completa; uma vez por entrada, só em slide de fala (`tapAnywhere`), no relógio do JOGO
     (a pausa congela).
   - `Game.advance(): 'completed' | 'advanced' | 'blocked'` — o MESMO pipeline do toque "em qualquer lugar" sem a fila
     de entrada (o Auto); bloqueado fora de slide de fala, com escolhas, módulo, tela que espera resposta, pausa,
     navegação ou antes do relógio do slide.
   - `Game.snapshot(): SaveData | null` (o instantâneo de ENTRADA do slide atual, o mesmo do autosave, slot
     `rollback`, sem gravar) e `Game.rollback(snapshot)` (restaura TUDO como um carregar — `restoreSave`; o `onEnter`
     roda de novo sobre o estado de antes dele; o tempo de jogo continua contando).
   - `GameEvent 'swipe'` `{ direction, distance, slide }` — arbitragem toque × arrasto (`AttachInputOptions.onSwipe`):
     arrasto VERTICAL do dedo ≥ `RUNTIME_CONFIG.swipeMinPx` (64 px de tela) e ≥ `swipeAxisRatio` (2) × o horizontal,
     no `pointerup` (nunca vira clique); nunca num slide com hover por arrasto (`hasDragHover`: `on.hover` ou trecho
     com `link.hover` de toque `drag`), com zona de início, de módulo, com 2 dedos, na pausa ou numa navegação. "2
     dedos" vale para o gesto INTEIRO (correção final): o gesto ganha a marca `multi` quando outro dedo desce durante
     ele (convidado ou não) e o gesto devolvido pelo `handBack` já nasce marcado — a pinça/rolagem com 2 dedos nunca
     vira `swipe`, solte o 1º ou o 2º antes, ou os dois juntos (`touchend` sem pontos); a marca some com o palco vazio.
   - `Game.resolved: ResolvedSlide | null` (o slide atual resolvido completo — a P02 lê as vagas daqui) e
     `GameStats.source` (o diagnóstico da fonte).
   - `GameOptions.textScale` / `Game.setTextScale(s)` (0,5–3) — a escala do texto de fala do jogador, repassada ao
     render (`RenderContext.textScale`, seção P01 do `render/CONTRACT.md`); só no modo `player`.
8. **Render**: nada da F5 entra no render (recebe o resolvido); `effectiveOverrideOf` na montagem e a escala do texto
   de fala (seção P01 do `render/CONTRACT.md`).

### Decisões e desvios (com motivo)

- **A fonte que resolve mora em `dom/source.ts`** (arquivo novo, reexportado por `dom/game.ts`): `game.ts` fica com a
  API do jogo; o nome `createFetchSlideSource` e a forma dos pedaços não mudaram (o player e a CLI não precisaram mudar).
- **Pinos no LRU durante a resolução**: sem eles, uma cadeia que atravessa mais pedaços que o LRU (NVL de 64 em
  pedaços de 50, LRU 8) despejaria a base no meio do laço e o `lookup` síncrono do resolvedor falharia. O pedaço que
  chega depois de despejado (pedido em voo) volta enquanto é usado.
- **`resolvingSlideSource` trata o documento como IMUTÁVEL** (um instantâneo; mudou o documento, outra fonte): é o
  caso da prévia (o documento não muda com ela aberta) e evita um índice de versões aqui. A prévia do editor (V02) hoje
  resolve SOZINHA (`viewSlide`) e entrega slides já resolvidos — vale (rede de segurança acima), mas sem `resolved` o
  evento de slide da prévia sai sem `line` (Pedido 3).
- **`lineComplete` pelo relógio do slide** (`isComplete` do grupo automático), não por um evento do render: é o que
  "1º toque completa" já usa, então as duas coisas nunca discordam.
- **`advance()` devolve o que fez** (`completed`/`advanced`/`blocked`) em vez de `void`: o Auto da P02 precisa saber se
  completou (espera o próximo `lineComplete`) ou avançou.
- **`rollback` reaproveita a navegação de carregar save** (`Req kind 'save'`): uma só semântica de restauração
  (variáveis, mundo, pilha, histórico, música); a regra de QUAIS slides o "voltar fala" atravessa é da P02.
- **Limiar do arrasto em px de TELA** (64; o toque perdido é 12): o histórico abre por um gesto claro, nunca por um
  toque que escorrega; a regra do eixo (2×) tira as diagonais.
- **Escala do texto entre 0,5 e 3** no jogo (o render aceita qualquer > 0): fora disso o reajuste vira ruído.

### Testes (`test/core-f5.test.ts`, `test/dom-f5.test.ts` — happy-dom —, `test/dom-f5-real.test.ts`, `test/e2e-f5.test.ts`; apoio `test/f5-support.ts`)

- **Apoio**: a fixture `vn` do formato e um GERADOR com semente de N falas (bases com palco próprio, sprites com e sem
  `identity`, grupo; falas ADV irmãs com pose/expressão/ocultar por sobrescrita, passos de movimento com Morph, balões
  ancorados, páginas NVL ENCADEADAS de 30, chat encadeado, layout `custom` + entradas, falas longas de ~300
  caracteres, cópias DESVINCULADAS por `unlinkSlide` e cópia de cópia; famílias atravessando seções e pedaços).
  Nada real.
- `core-f5` (6): `baseVisible`/`visible()`/`textOf()` pela linhagem (cópia e cópia de cópia); Morph entre falas irmãs
  (só o sprite sobrescrito anda; o resto casa pelo ID com a mesma pose); cópia e cópia de cópia casam pela identidade
  efetiva; sem `identity`/`aliases` a regra 1 não casa nada a mais; o gerador de 1.000 falas é válido
  (`validateProject` + `validateSectionFile(…, { f5: 'accept' })`), íntegro e toda família resolve.
- `dom-f5` (27): fonte resolvida (cadeia em outros pedaços, `prefetch`, LRU que esquece com `size` ≤ slides vivos,
  LRU de 2 com pinos, slide sem F5 = mesmo objeto e `size` 0, em memória = por fetch, base inexistente × rede);
  guarda (f) e rede de segurança; `InheritanceError` na carga; pré-carga sobre o resolvido; **(a)** a fixture `vn`
  inteira e 1.000+ falas sintéticas: cada slide montado = o resolvido (DOM das handles: ordem, caixa, transformação,
  oculto, imagem, texto); **(b)** 50 slides sorteados: direto (goto) = vindo do anterior pelo toque = carregar save =
  começar no slide (`?slide=`, 10 jogos novos); mundo num herdado e na cópia (e cópia de cópia), ação de mundo pelo ID
  do original no slide desvinculado, save no meio com o mundo mudado; efeitos do layout (tempo do formato, velocidade
  2 = metade, 1º toque completa + `byTap`, ▶ só no fim, `custom` e entradas com a velocidade e o pular); ganchos
  (`canSkip` para na 51ª de 100 com 50 lidas, nunca passa por escolha; `lineComplete` uma vez; `advance` completa →
  avança, bloqueado na pausa e em escolha; voltar 10 falas e avançar de novo = o MESMO mundo `toEqual`); arbitragem
  (arrasto além do limiar = `swipe`, curto = toque, hover por arrasto = nada; 2 dedos na vertical = nenhum `swipe`
  soltando o 1º antes, o 2º antes ou o 2º e depois o 1º sozinho, e o gesto seguinte de 1 dedo volta a ser `swipe`).
- `dom-f5-real` (3, `skipIf` sem `local/projects`): **(e)** cada slide dos 3 jogos pela fonte por fetch (pedaços como
  os do build) = o MESMO objeto cru, igual ao JSON, sem campo da F5; resolvedor `size` 0.
- `e2e-f5` (3, Edge, OPT-IN `VNBOBO_E2E_F5=1` — o runtime não tem projeto de e2e, Pedido 2): build de produção do
  player + 1.062 slides sintéticos em pedaços de 50, Android emulado 800×360. (1) CPU 4×: os 1.062 montados = o
  resolvido; a resolução da TROCA (a do destino pedida pela navegação, lida no anel `recentResolves`, não mais o
  `lastResolveMs`) p95 ≤ 1 ms; a frio REGISTRADA com o laço de controle ao lado; `size` ≤ vivos. (2) CPU 1×, 400
  slides: a frio p95 ≤ 1 ms (guarda de regressão do custo de resolver) e a troca p95 ≤ 1 ms. (3) `textScale`.

**Portão da tarefa** (`npm run gate -- runtime --paths <caminhos da P01>`): VERDE — typecheck (2 configurações), 14
arquivos / 244 testes (+ o `e2e-f5` opt-in pulado: 1 arquivo, 3 testes), Prettier dos caminhos da P01
(`local/.cache/w9/P01fix/gate-runtime.log`, correção final; antes 241 em `local/.cache/w9/P01/gate-runtime.log`). Na
correção final também: typecheck de player/editor/cli/modules sem erro e `--project player` 8/78. Consumidores do runtime rodados também: `--project player` 8/78,
`--project modules` + `--project fidelity` 30/351, `--project player-e2e` 6/29 (+1 opt-in).

### Números medidos (critérios de pronto da P01)

Máquina compartilhada com outras tarefas da W9 (carga anotada em cada rodada, 7–82 % de CPU em 12 núcleos). Edge
instalado (`playwright-core`, `channel: 'msedge'`), build de PRODUÇÃO do player, Android emulado = 800×360, toque,
`isMobile`, CPU 4× (a emulação usada no projeto); roteiros privados em `local/.cache/w9/P01/` (`measure.ts`,
`touch.ts`, `vnsite.ts`, `scale.ts`; resultados em `out/`).

- **(a) palco montado = resolvido**: happy-dom — a fixture `vn` inteira (12 slides: ADV, passo, balão, NVL, chat) e
  1.062 slides sintéticos (10 bases, NVL de 30, 8 cópias desvinculadas), comparando as handles no DOM (ordem, caixa,
  transformação, oculto, imagem, texto); **Edge** (`e2e-f5`) — os 1.062 slides em pedaços de 50 = o resolvido, 0 erro
  de página/console (165 s); **site PUBLICADO da `vn`** (o `vnbobo build` da P04: pedaços CRUS + variantes) com o
  player da P01 — o cenário que a P04 deixou para depois da P01: 12/12 slides = o resolvido no PC 1280×720 e no
  Android (CPU 4×), 0 imagem quebrada, 0 erro de console/HTTP, a fala no `Game.resolved`, e o capítulo jogado do
  começo ao fim por TOQUES (Android) e cliques (PC).
- **(b) direto no meio = em sequência**: 50 slides sorteados (semente 5, projeto de 600 falas): goto = vindo do
  anterior pelo toque = carregar save = começar no slide (10 jogos novos) — iguais (`toEqual`).
- **(c) Morph**: entre falas irmãs só o sprite sobrescrito anda (o resto casa pela regra 0 com a mesma pose); a
  cópia desvinculada e a cópia de cópia casam com o original pela regra 1 (identidade efetiva).
- **(d) desempenho e memória** (Android 4× salvo indicação; mediana das rodadas):
  - resolução **na troca de slide**: p95 **0,1–0,2 ms** (CPU 1×: 0,0–0,1) — o slide já foi resolvido na pré-carga;
  - resolução **a frio** (na pré-carga, fora da troca): p95 **0,4 ms com CPU 1×** e **1,6–1,9 ms com CPU 4×** nas
    rodadas da P01 (a verificação mediu 2,9–3,0). **O critério (d) a frio com 4× NÃO está cumprido** e espera a decisão
    do arquiteto da F5 (Pedido 4). O que se mediu para ele está em "Correção final", abaixo: com 4× a emulação domina o
    p95 de tarefa curta (um laço FIXO de ~0,1 ms com 1× dá p95 1,0–1,4 ms com 4×), e o resolvedor do formato custa
    0,3 ms (mediana) no Edge com 1×;
  - **troca de um vinculado × a de um slide comum** (as MESMAS 300 falas "assadas" — cada slide = o resolvido, sem
    campo da F5): rodada de 5 — preparo (busca + montagem + pronto) p95 **9,6 × 9,6 ms (Δ 0)**, total com a transição
    p95 324,7 × 326,0 ms (Δ −1,3); rodada de 3 — preparo 12,1 × 10,1 (Δ +2,0), total 329,4 × 324,2 (Δ +5,2, dentro da
    dispersão do próprio braço "comum": 323,1–331,4). ≤ +5 ms;
  - **memória**: cache do resolvedor `size` ≤ slides dos pedaços vivos em TODOS os slides (máx. 299 com 300 slides
    andados; 397 nos 1.062 do `e2e-f5`); o projeto vinculado usa MENOS heap que o assado (7,4 × 7,7 MB);
  - **os 3 jogos, player ANTES (HEAD, sem a P01) × DEPOIS** (300 slides do ep1 do SUB, 150 do Salve e do JANTAR em
    sequência, 3 rodadas alternadas): `resolver.size` = **0** em todos; heap depois do GC SUB 9,97 → 10,06 MB
    (**+0,9 %**), Salve 6,68 → 6,77 (**+1,3 %**), JANTAR 6,38 → 6,50 (**+1,9 %**) — ±5 %; troca total p95 SUB 1.031,9 →
    1.035,1 ms, Salve 272,7 → 267,1, JANTAR 1.022,9 → 1.021,8; preparo p95 37,7 → 27,9 / 13,2 → 12,3 / 12,7 → 14,9 ms
    (rodadas se sobrepõem: dentro do ruído); 0 erro.
- **(e) os 3 jogos sem nenhuma diferença**: `dom-f5-real` — SUB 2.473, Salve 820 e JANTAR 1.042 slides pela fonte por
  fetch = o MESMO objeto cru (0 cópias), `resolverSize` 0, resolução 0,0003–0,0004 ms/slide; **e2e do player**
  (`vitest run --project player-e2e`, Edge, contra os 3 projetos — já reimportados pela I01): **6 arquivos, 29 verdes
  - 1 pulado** (o playthrough longo, opt-in), 134 s; `--project player` 8 arquivos / 78 verdes. O playthrough longo do
    ep3 (`VNBOBO_E2E_REAL=1`, fora dos portões) joga do launcher até o fim do ep3 por toques e para no ÚLTIMO passo
    (`ep3.s2880` → `endShow` → esperar `menu.*` por 30 s) — e para IGUAL com o player do HEAD, SEM a P01 (o mesmo teste
    com só o `buildPlayerOnce` trocado: `local/.cache/w9/P01/vitest.head.config.ts`, `playthrough-head.log`): não é da
    P01 (a I01 achou o mesmo antes da reimportação; a última rodada verde é de 13/10). Pendência abaixo.
- **(f) guarda**: uma fonte com o validador padrão (o player de antes) recusa a fixture `vn` com a mensagem da guarda
  ("ainda não resolve slides vinculados") — `GameStartError`, nenhuma visão montada.
- **Toques reais** (`touch.ts`, CDP `Input.dispatchTouchEvent`, Android 4×, fixture `vn` + um objeto de hover por
  arrasto): arrasto vertical de 120/110 px = `swipe` para baixo/cima sem trocar de slide; arrasto curto (30 px) e
  diagonal (100×80) = nada; toque curto com a fala completa avança; o 1º toque durante a máquina de escrever completa
  (`lineComplete` com `byTap`) sem avançar; no slide com hover por arrasto o arrasto vertical não vira `swipe`;
  `advance()` → `'advanced'` e `rollback(snapshot())` volta ao slide; 0 erro.

### Correção final (verificação da W9, 16/10/2026)

A verificação da P01 (veredito `needs_fixes`) achou 1 major e 2 minors; os três foram conferidos aqui.

1. **(major, confirmado) critério (d) a frio e o que o `e2e-f5` media.** O teste afirmava `lastResolveMs ≤ 1` lido logo
   depois do `goto`. Esse valor é um acerto do cache (ou a resolução do PRÓXIMO slide pela pré-carga), não o custo de
   resolver. **Feito (no dono da P01):** `SlideSourceStats.recentResolves` (aditivo: as últimas 256 resoluções, com
   o slide, o tempo e se foi a frio), e o `e2e-f5` passou a medir pelo anel. A troca é a resolução do DESTINO pedida
   durante o `goto`. A frio são todas as `cold` desde o fim do passo anterior, sem perder a pré-carga que termina entre
   dois passos. São 3 testes (lista em "Testes"). **Rodada** (Edge, build de produção, Android 800×360, carga
   34 % no começo; `local/.cache/w9/P01fix/e2e-f5.log`):
   - **CPU 4×**, 1.062 slides: troca p95 **0,2 ms** (máx. 5,8; 1.062 medidas); a frio 1.052 medidas, mediana 0,8,
     **p95 1,9 ms**, máx. 18; laço de controle (~0,1 ms com 1×) p95 **1,0 ms** na mesma página; `size` máx. 398.
   - **CPU 1×**, 400 slides: a frio 396 medidas, mediana 0,2, **p95 0,4 ms** (um único máx. de 263 ms: pausa da
     máquina, fora do p95); troca p95 0,1 ms; controle p95 0,1 ms.
   - `textScale`: 255 caixas, 0 pt de transbordo. 3/3 verdes, 326 s.

   **O resolvedor sozinho no Edge** (`local/.cache/w9/P01fix/bench.ts`): só o `createSlideResolver` do formato, numa
   página do build de produção, os 1.062 slides na ordem do jogo, cada um a frio uma vez, 5 ms entre as resoluções, 3
   rodadas (`bench-repo+opt1.json`). Formato do repositório: com 1×, mediana 0,3 ms e p95 0,5; com 4×, mediana 1,2–1,6
   e p95 3,3–4,7. Com o `Segmenter` reaproveitado (cópia em `opt1/`): com 1×, 0,2 e 0,3–0,4; com 4×, 0,9–1,2 e
   3,0–3,7. Num laço sem pausa, o perfil dá ~62 µs por resolução (41 % em `graphemes`): as pausas de 5 ms, como no
   jogo, deixam a CPU fria e custam ~5×.

   **Controle da emulação** (`--control`, mesma página, laço de CPU FIXO, 400 amostras, 5 ms entre elas, 2 rodadas;
   `bench-control.json`):

   | laço                                    | 1×: mediana / p95 (ms) | 4×: p95 (ms)                    |
   | --------------------------------------- | ---------------------- | ------------------------------- |
   | 2.000 iterações                         | 0,0 / 0,1              | 0,7–0,8                         |
   | 5.000                                   | 0,1 / 0,1–0,2          | 1,2–1,4                         |
   | 10.000                                  | 0,1 / 0,2–0,3          | 2,0                             |
   | 20.000 (= o custo do resolvedor com 1×) | 0,3 / 0,4              | 2,8–3,3 (o resolvedor: 3,3–4,7) |

   A emulação de CPU do Edge pausa a thread em fatias, e a tarefa curta paga uma pausa inteira de vez em quando: o p95
   com 4× fica 6–14× o p95 com 1×, não 4×. O `performance.now()` da página tem resolução de 0,1 ms (sem isolamento
   entre origens). Conclusão: com 4×, o resolvedor se comporta como uma tarefa de CPU pura do mesmo custo (um pouco pior:
   alocação e GC). O p95 ≤ 1 ms a frio com 4× pede ≤ ~0,05–0,07 ms por slide com 1× no Edge (entre os laços de 2.000 e
   5.000), 4–6× menos que hoje, e nem o `Segmenter` reaproveitado
   chega lá. **Discordância registrada:** a P01 não consegue cumprir esse número pelo runtime (a semântica mora no
   formato, PLANO_F5 §1.1), e com a emulação ele mede a emulação. A decisão é do arquiteto da F5 (Pedido 4, caminhos A
   e B). A troca, que é o que o jogador sente, está em 0,1–0,2 ms p95.

2. **(minor, confirmado) `swipe` com 2 dedos.** Quando o 1º dedo levantava antes do 2º (ou os dois saíam juntos), o
   2º dedo era o dono do gesto e o `maybeSwipe` só olhava `fingers.size`. **Corrigido** (`dom/browser.ts`): o gesto
   ganha a marca `multi` quando outro dedo desce durante ele, inclusive o convidado. O gesto devolvido pelo `handBack`
   já nasce marcado, e o `maybeSwipe` recusa gesto marcado. Gesto novo com o palco vazio nasce sem a marca. Teste:
   `dom-f5`, `attachInput` direto, 3 ordens de soltar + o gesto seguinte de 1 dedo (o caso "1º dedo solta antes"
   falhava com o código de antes: `["down"]`).
3. **(minor, confirmado) edição no barril do render** (`render/src/index.ts`, 2 campos opcionais): sem código. O
   Pedido 1 do render foi reescrito para RATIFICAR (seção P01 do `render/CONTRACT.md`).

Nota da verificação para a V02 (fora da P01): a prévia com cadeia que não fecha. Está no Pedido 3, abaixo.

### Pendências

- **Aparelho Android de verdade**: MANUAL, com o Erick (PLANO_F5 §1.11) — os números acima são do Edge emulado.
- **Critério (d), resolução a frio com CPU 4× ≤ 1 ms p95: NÃO cumprido** (1,6–1,9 ms nas rodadas da P01, 2,9–3,0 na
  verificação), fora da troca (na troca: 0,1–0,2 ms p95). Depende de uma decisão do arquiteto da F5 (Pedido 4: reler o
  critério para a troca + a frio com 1×, ou otimizar o resolvedor do formato 4–6× no navegador). O `e2e-f5` mede as
  duas coisas e afirma o que a P01 controla.
- **`e2e-f5` é OPT-IN** (`VNBOBO_E2E_F5=1`) até o runtime ter um projeto de e2e (Pedido 2): os números do Edge acima
  foram rodados à mão nesta tarefa.
- **Prévia do editor sem a fala nos eventos**: a fonte da prévia (V02) entrega slides já resolvidos por `get`, sem
  `resolved` — o jogo trata como slide sem fala (`line` ausente, `Game.resolved.line` nulo). Pedido 3.
- **Playthrough longo do ep3 vermelho no último passo** (`player/test/e2e-real.test.ts`, opt-in): `endShow` depois do
  `ep3.s2880` não volta a um `menu.*` em 30 s — ANTES e DEPOIS da P01 (provado com o bundle do HEAD). Não investigado
  aqui (fora da P01; o teste é do player): fica para o dono do player (P02) / arquiteto de plantão.
- O "voltar fala" que NÃO atravessa minigame/desafio/entrada de capítulo, o "só o lido", o Auto, o histórico e o
  tamanho do texto no menu são da P02 (os ganchos estão aqui).

### Pedidos da P01

1. **Arquiteto de plantão — registro** (`docs/CONTRATO_MUDANCAS.md`, W9): a API aditiva desta seção —
   `dom/source.ts` (novo; `createFetchSlideSource` mudou de arquivo e devolve `ResolvingSlideSource`;
   `resolvingSlideSource`, `SlideSource.resolved?`/`stats?`, `SlideSourceStats` (com `recentResolves`/`ResolveSample`, da correção final), `FetchSlideSourceOptions` agora daqui),
   `GameEvent` `slide.line`/`slide.lines`/`lineComplete`/`swipe`, `GameOptions.canSkip`/`textScale`, `SkipInfo`,
   `AdvanceResult`, `Game.resolved`/`advance`/`snapshot`/`rollback`/`setTextScale`, `GameStats.source`,
   `AttachInputOptions.onSwipe`, `hasDragHover`, `RUNTIME_CONFIG.swipeMinPx`/`swipeAxisRatio`; e a guarda
   `{ f5: 'accept' }` na fonte — **a P01 é 1 das 4 aceitações** do item de saída "padrão da guarda → `accept`" (com a
   P03 e a P04, falta a V02). Contorno: nenhum (o barril não mudou).
2. **Arquiteto (configs)**: registrar `packages/runtime/vitest.e2e.config.ts` (projeto `runtime-e2e`, grupo 1, um
   arquivo por vez, como o `player-e2e`) com `test/e2e-*.test.ts`, e tirar o opt-in `VNBOBO_E2E_F5` do
   `test/e2e-f5.test.ts` (a P01 tira na mesma hora). Contorno: opt-in, rodado à mão (números acima).
3. **V02 (informativo)**: na prévia, embrulhar a fonte de slides CRUS do documento com
   `resolvingSlideSource(inner, doc.project)` (o MESMO código do player; documento tratado como instantâneo) dá
   `Game.resolved` e a fala nos eventos (o histórico/Auto da P02 na prévia). O `createDocSlideSource` de hoje (resolve
   com `viewSlide`) continua valendo — slide sem fala para o jogo. Nota da verificação da W9: quando a cadeia NÃO fecha
   (ciclo ou profundidade, `missing` indefinido), o `doc-source.ts` (~linha 91) cai no `viewSlide` "só os objetos
   próprios", já SEM os campos da F5 — a rede de segurança do jogo não vê esse caso, e a prévia mostraria só os objetos
   próprios em vez do aviso "Não foi possível carregar". Com o invólucro, o `InheritanceError` chega ao jogo (o aviso).
4. **Arquiteto da F5 — DECISÃO sobre o critério (d) a frio (com registro no `docs/CONTRATO_MUDANCAS.md`) e
   desempenho do resolvedor (`packages/format`)**. A verificação da W9 (major) confirmou: a resolução A FRIO com CPU 4×
   tem p95 acima de 1 ms, e o `e2e-f5` de antes não media isso (ver "Correção final"). A P01 não edita o formato nem o
   PLANO; dois caminhos, com os números de "Correção final":
   - **(A, recomendado pela P01)** reler o critério (d): "resolução **na troca** ≤ 1 ms p95 no Android emulado (4×), e
     **a frio** ≤ 1 ms p95 com CPU 1× (o custo de resolver, sem as fatias da emulação), com a frio com 4× REGISTRADA ao
     lado do laço de controle". É o que o `e2e-f5` já afirma. Motivo: com a emulação de 4× do Edge nesta máquina, o p95
     de QUALQUER tarefa de ~0,1 ms com 1× já passa de 1 ms (laço fixo: 1,0–1,4 ms). Para caber em 1 ms a frio com 4×,
     o resolvedor teria de custar ≤ ~0,05–0,07 ms por slide no Edge com 1×, ou seja, 4–6× menos que hoje (0,3 ms).
   - **(B)** otimizar o resolvedor do formato com perfil NO NAVEGADOR. O primeiro passo é barato e vale nos dois
     caminhos: `graphemes` (`rules.ts:119`) cria um `Intl.Segmenter` a cada parágrafo e é 41 % do tempo da resolução
     no Edge (perfil por CDP, 1×). Com um `Segmenter` reaproveitado (preguiçoso, no módulo; 6 linhas, protótipo numa
     CÓPIA do formato: `local/.cache/w9/P01fix/opt1/src/rules.ts`), a mediana no Edge com 1× cai de 0,3 para 0,2 ms e
     o p95 de 0,5 para 0,3–0,4. Com 4×, o p95 passa de 3,3–4,7 para 3,0–3,7 ms: ainda longe de 1 ms. O mesmo
     `iterationUnits` roda na compilação de toda timeline com máquina de escrever (os 3 jogos também pagam). Depois do
     `graphemes`, o perfil se espalha (`buildResult` 6 %, `instantiateLayout` 3 %, `layoutEffects` 3 %,
     `computeFrame` 2 %, GC 4 %). Não há um segundo gargalo que dê os 5×.
     Caso sintético (só o gerador): `local/.cache/w9/P01fix/bench.ts` (resolvedor sozinho no Edge, variantes por alias
     de uma cópia do formato, `--profile`, `--control`), `bench-*.json`; antes, `local/.cache/w9/P01/seg-bench.ts` /
     `cold-prof.ts` (Node).
5. **P02 (informativo — como usar os ganchos)**: "só o lido" = `canSkip: (_, i) => i.seenBefore` (e `false` com
   `i.hasTextInput`); Auto = no `lineComplete`, esperar `autoDelayMs + letras × autoPerLetterMs` e chamar
   `game.advance()` (`'completed'` = espere o próximo `lineComplete`); voltar fala = guardar `game.snapshot()` a cada
   evento `slide` e `game.rollback(snap)`; histórico = `slide.lines`/`slide.line` e abrir no `swipe` `down`; tamanho do
   texto = `GameOptions.textScale` / `game.setTextScale`; vagas do layout para o menu rápido = `game.resolved`
   (`layoutObjects`, `slide.objects`).

### Respostas do arquiteto da F5 (W9, fim da onda 1 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 onda 1")

1. **ACEITO** (API registrada). 2. **ACEITO em parte**: projeto `runtime-e2e` (`vitest.e2e.config.ts`, grupo 1, um
   arquivo por vez; o `runtime` não recolhe mais os `e2e-*`); o `e2e-f5` CONTINUA opt-in (é medida de ~330 s com CPU
   emulada): `VNBOBO_E2E_F5=1 npx vitest run --project runtime-e2e`. 3. **ACEITO** (a prévia do editor embrulha os crus
   com `resolvingSlideSource`). 4. **DECIDIDO — caminho A** (critério (d) relido no PLANO_F5: troca com 4× + a frio com
   1×; a frio com 4× registrada ao lado do controle) **com o 1º passo do B** (o `Segmenter` reaproveitado no formato).
2. **ENCAMINHADO à P02**. Pendência do playthrough longo do ep3: **ENCAMINHADA à P02** (dona do player).

**Medido no fim da onda 1 (arquiteto, 17/10, com o `Segmenter` reaproveitado no formato; Edge, build de produção,
Android 800×360, máquina sem outras tarefas; `local/.cache/w9/ONCALL/e2e-f5{,b}.log`):** `e2e-f5` 3/3 verdes (390 s,
`textScale` com 0 pt de transbordo). CPU 4×, 1.062 slides: troca p95 **0,2 ms** (máx. 1,6), a frio mediana 0,6 / p95
**1,9 ms** (registrada; controle p95 0,9), `size` máx. 398. CPU 1×, 400 slides: a frio mediana 0,2 / p95 **0,3 ms** (era
0,4), troca p95 0,1. O critério (d) relido (PLANO_F5 P01) está CUMPRIDO.

### Barril `core/index.ts` (arquiteto, W9, fim da onda 2 — Pedido 1 da P02)

`export * from './reader.ts'`: o leitor de VN puro da P02 (`Backlog`, `slideLines`, `speechBlocks`, `roleBoxes`,
`shapeText`, `opaqueColor`, `speakerColor`, `lineEntry`, `readerCanSkip`, `letterCount`, `autoWaitMs`, `RollbackTrail`,
`trailKind`/`TrailKind`, `TrailEntry` (com `passing`), `READER_CONFIG` e os tipos) entra no `@vnbobo/runtime/core` (e,
pelo barril principal, no `@vnbobo/runtime`) — nomes conferidos, sem colisão. O `player/src/vnreader.ts` importa daqui (o
import por caminho entre pacotes saiu). Dono do `reader.ts`: P02 (`player/CONTRACT.md`, "P02"). O `e2e-f5` continua
opt-in (`VNBOBO_E2E_F5=1 npx vitest run --project runtime-e2e`) — roda na aceitação (V08).

## R1 — republicar sem misturar versões (F7, W12, 18/10/2026)

Dono (PLANO_F7 §3): `src/dom/version-recovery.ts` (novo) e `test/dom-f7-version*.ts` (testes, apoio e os ganchos
escritos como dados). Os ganchos no barril (`src/index.ts`, arquiteto) e no jogo (`src/dom/game.ts`,
`src/dom/game-runtime.ts`: L02 da F6, hoje a F5) são **PEDIDOS** (abaixo, com o trecho exato): o código da R1 está
pronto atrás deles e é testado numa CÓPIA de `src/` com os ganchos aplicados. O lado do player (resolvedor que troca de
versão, toast, slide apagado, caches, "Atualizar" no jogo, aviso do `file://`) está no `player/CONTRACT.md`, seção "R1".

### Feito (item a item do PLANO_F7 R1)

- **Fonte que se recupera** — `createVersionedSlideSource(baseUrl, project, opts)` (opções: `manifest`, `fetch?`,
  `fetchFresh?`, `now?` e as de `createFetchSlideSource`) → `VersionedSlideSource` (a mesma `ResolvingSlideSource` +
  `version()`, `on(listener)`, `check()`, `navigationProject(slide)`, `stats().versions`). Por dentro é o
  `createFetchSlideSource` de sempre (um por versão).
  - **Sintoma** de versão trocada: HTTP 404/410 num pedaço ou tabela, slide ausente no pedaço que devia tê-lo
    (`MissingSlideError` — os nomes FIXOS de hoje), slide fora do projeto, base de herança ausente (F5). Falha de REDE e
    5xx NÃO são sintoma (ficam com as novas tentativas e o aviso "sem internet" de sempre).
  - Com o sintoma: relê `build.json` **e** `project.json` com `cache: 'no-store'`, em paralelo, **uma vez por troca**
    (pedidos que falham juntos — navegação + pré-carga — esperam a MESMA releitura; o mesmo sintoma na mesma versão só
    relê de novo depois de `VERSION_RECOVERY_CONFIG.recheckMs` = 30 s). Versão nova = `versionKey` diferente
    (`builtAt` + `chunkSlides` + lista dos pedaços).
  - O par relido só vale se for COERENTE (`versionMismatch`: mesmo `projectId`; as seções do projeto = as do manifesto;
    `ceil(slides / chunkSlides)` pedaços por seção; **toda imagem — `<asset>` ou `<asset>-<hash das colorOps>` — e toda
    mídia do manifesto são de um asset do projeto**) — um `project.json` de uma publicação com o `build.json` de outra
    (cache da hospedagem no meio da troca) é recusado e o erro original continua. Limite em "Pendências".
  - Troca: fonte interna nova, evento `version` **síncrono** (o player troca o resolvedor de imagens e o projeto ANTES de
    o slide ser montado) e a mesma operação de novo, na versão nova. Pedaços de A já na memória continuam valendo até a
    troca; com a retenção do B1 o pedaço de A continua no ar e nada é relido.
  - **Slide que não existe mais**: `SlideRemovedError` + evento `removed` com o destino de `Project.redirects.slides` da
    versão nova (cadeias, sem ciclo, só destino que existe — `redirectedSlide`), como no save. A fonte NUNCA devolve um
    slide com outro ID; o jogo trata como "slide que não carrega" (o anterior continua na tela — nunca tela preta), **sem
    o toast "Não foi possível carregar o próximo slide." e registrado como `info`, não `error`** (ganchos no
    `game-runtime.ts`), e o player navega para o destino ou mostra "Voltar ao título". Um slide que uma versão ANTERIOR
    tinha e a atual não tem é "apagado" na hora, sem reler.
  - Pré-carga que acha 404 troca a versão FORA da navegação (o próximo slide já vem da nova, sem pedido a mais).
  - **O slide da TELA é de uma versão anterior** (troca pela pré-carga ou por `check()`, com o slide da tela apagado na
    versão nova ou não): `navigationProject(slide da tela)` devolve a **PONTE** (`bridgeProject(versão de onde ele veio,
versão atual, slide)`, pura): a versão nova com os slides que a anterior tinha e a nova não tem DE VOLTA na ordem —
    cada um logo antes do 1º slide que vinha depois dele e continua na versão nova (sem nenhum depois: logo depois do
    último de antes; sem nenhum: no fim do capítulo) —, OCULTOS (menos o da tela, que fica como era), e sem os
    `redirects` deles. O jogo navega por ela até um slide da versão nova entrar: o "próximo" do slide da tela é o 1º que
    vinha depois dele e continua na versão nova, e um `goto` dele para um slide apagado passa pelo jogo e chega à fonte
    (`removed`). Sem isso o jogador ficava PRESO no slide da tela (cada toque = "next: slide atual fora do índice" —
    achado major da verificação). A fonte guarda até `keepVersions` = 4 versões anteriores (só projeto e índice) e de
    qual versão veio cada slide entregue; a ponte nunca vai para a fonte nem para um save.
- **Mesmo estado na versão nova** — `adoptVersionState(state, previous, next, index?)` (puro): passa o estado VIVO para
  o projeto novo NO LUGAR, pelas MESMAS regras do carregar (`snapshotSave` → `restoreSave`: `redirects`, `aliases`,
  `saveFixups` pelo `contentVersion`, variável nova com o `initial`, a que sumiu sai, slide apagado sai da pilha,
  do histórico, dos visitados e do checkpoint), MENOS a posição: o slide da tela continua o atual; `entry` passa pelas
  mesmas regras; RNG e relógio intactos; o que não mudou mantém a identidade (quem guarda referência continua vendo o
  objeto certo). Usado pelo `Game.adoptProject` (gancho pedido) — com a versão nova ou com a ponte.

### Decisões e desvios (com motivo)

- **A fonte é um módulo NOVO que o player escolhe** (gancho de 1 linha no `app.ts`), não um gancho dentro do
  `source.ts`/`game.ts`: a fonte de hoje não muda (prévia, editor e fidelidade seguem com ela) e a troca de versão só
  existe num site publicado (precisa do `build.json`). No `game.ts` entra só o tipo `adoptProject?` (aditivo).
- **Relê os dois arquivos juntos**: o manifesto sozinho não traz a ORDEM dos slides nem o índice; o par incoerente é
  recusado em vez de "consertado".
- **A ponte em vez de "adiar a troca até o próximo slide"** (as duas saídas do achado major): adiar só cobre o slide
  da tela AUSENTE na versão nova. Com o slide da tela presente nas duas mas vindo da anterior, o jogo passaria a navegar
  pelo índice da nova e um botão dele com `goto`/`call` para um slide que a nova apagou falharia na checagem do jogo
  ("goto: slide inexistente" — botão morto). A ponte tem os slides das duas versões: o slide da tela sai pela ordem de
  antes e todo destino apagado chega à fonte (`removed` → destino do `redirects` ou a tela "Este jogo foi atualizado").
  Tudo isso mora no `version-recovery.ts` e no player: o gancho `adoptProject` não mudou.
- **Sem o gancho `adoptProject`** a recuperação já funciona para mudança de CONTEÚDO (o slide vem da versão nova; o jogo
  navega pela ordem da versão aberta) — provado no teste "sem gancho nenhum". Mudança de ESTRUTURA (slide novo, apagado,
  variável nova) precisa do gancho.
- Os ganchos do `game-runtime.ts` (7): `adoptProject` soma 9 linhas (comentário + 7 do método + 1 em branco — PLANO_F7
  §2.1 pede ≤ 5 por gancho; desvio declarado: `project`, `index` e `varDefs` precisam deixar de ser `readonly` e o jogo
  precisa do índice novo; as regras do estado moram no `version-recovery.ts`); os outros 6 têm ≤ 3 linhas cada (1
  import, 3 `readonly` a menos, o tipo `removed?` do `lastFailure`, o `info` no lugar do `error` e o toast suprimido para
  `SlideRemovedError`).

### Testes (`test/dom-f7-version.test.ts`, happy-dom, 28; apoio `dom-f7-version-support.ts`, `dom-f7-version-hooks.ts`)

Jogo SINTÉTICO em várias versões (`makeVersion`: falas, imagens, variáveis, `redirects`, `contentVersion`, slides de
botão), o site publicado de cada uma (`publish`: pedaços com hash do B1 ou nome fixo; `withRetention`: os pedaços da
anterior + `retained.json`) e um `fetch` que troca de versão no meio (`switchableSite`). Fonte: 404 com hash → 1
releitura e o slide de B; retenção → serve A e 0 releitura; nomes fixos → `missingInChunk`; slide apagado com e sem
`redirects`; 404 sem versão nova (janela de 30 s); falhas simultâneas = 1 releitura; troca na pré-carga; sem rede, par
incoerente e outro jogo = sem troca; `check()`; `versionMismatch` (pedaços, outro jogo, imagem/mídia só no
`build.json`, variante de `colorOps`); `redirectedSlide`; `adoptVersionState` (identidade mantida; variável nova, slide
apagado, `redirects`, pilha); **`bridgeProject`** (nada apagado = o mesmo objeto; slide da tela antes do 1º que vinha
depois, os outros ocultos, `redirects` deles fora, as versões intactas; slide da tela oculto continua oculto; sem
vizinho, no fim) e **`navigationProject`** (versão atual × ponte, guardada; apagado depois da troca = `removed` sem
reler). Jogo: sem gancho, a partida com a troca no s3 chega ao s5 de B com o estado `toEqual` ao da partida de controle
só em A, 0 erros, 0 mensagens. Com os ganchos (cópia temporária de `src/` em `packages/runtime/.cache/r1-hooked-*`,
ignorada pelo git e pelo prettier, apagada no fim — `loadHookedRuntime`; gancho já aplicado no código é pulado; o
"player" do teste segue as regras de `player/src/version/recovery.ts`, com a ponte): trocas na pré-carga e na navegação
seguem a ORDEM de B (slide novo, apagado, variável nova); slide apagado pedido pela ordem de A vai para o `redirects`
**sem toast e sem erro**; **slide da TELA apagado com a troca pela pré-carga e por `check()`, sem e com `redirects`
(4 casos): o toque vai ao s5 e ao s6 de B, `pontos` 5 e 6, 0 erro, 0 mensagem, o s4 fora do histórico e dos visitados,
1 releitura**; botão do slide da tela (de A) depois da troca por `check()`: `next` com o slide da tela e o seguinte
apagados vai ao s6 (0 `removed`) e `goto` para um slide apagado, com o slide da tela presente nas duas versões, vai ao
destino do `redirects` (1 `removed`). Conferido nesta correção trocando o `navigationProject` pela versão atual (sem a
ponte): os 4 casos do slide da tela e o do `next` ficam no s4 ("slide atual: cap.s4") e os 2 do botão falham.

### Números medidos (18/10/2026, máquina compartilhada com a F5 e outras tarefas da F7)

- happy-dom: 28/28 (~33 s com a cópia do runtime; os casos em si, ~3 s). Releituras por troca: **1** (`build.json` +
  `project.json`) em todos os casos; 0 com a retenção.
- Edge (player com os ganchos, `player/test/e2e-f7-version.test.ts`, 13/13 às 17h25): troca na navegação = o slide de B
  em 61–78 ms do toque (`fetchMs` 19,9–24,5 ms com o 404 + a releitura + o pedaço novo; `totalMs` 26,7–36,2 ms);
  slide da TELA apagado + troca pela pré-carga: o toque leva ao s5 de B em 61–75 ms, `pontos` 6 no s6, 0 erro, só o
  toast "Jogo atualizado"; apagado com destino na navegação: chega ao s6, toasts = `["Jogo atualizado"]`, 0 erro.
- Dados dos 3 jogos (`player/test/version-real.test.ts`, 17h30): a fonte versionada devolve o MESMO resolvido que a de
  hoje em **4.335/4.335 slides** (Salve 820, JANTAR 1.042, SUB 2.473), 0 releitura, 0 404, os mesmos pedidos
  (24/21/58); `versionMismatch(project.json, build.json)` = `null` nos 3 sites de `local/dist` também com a conferência
  das imagens e mídias.
- Os 9 ganchos do runtime (e os 13 do player) se aplicam ao código de 18/10 ~17h15 (22 aplicados, 0 já presentes);
  `src/` do runtime + do player com os ganchos passa no `tsc` (exit 0) e os 6 arquivos com ganchos passam no prettier
  (conferência por script no scratchpad da sessão: `r1/hooked-tc.ts`, `r1/hooked-files.ts`).

### Correção final (verificação independente da R1, 18/10/2026 13h25–14h05)

| Achado                                                                                                                          | O que mudou                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **major** — slide da TELA ausente na versão nova + troca pela pré-carga/`check()`: jogador preso ("slide atual fora do índice") | a PONTE (`bridgeProject`/`navigationProject`, acima) + o player adota a ponte e só a versão "pura" quando um slide dela entra; 4 casos happy-dom (pré-carga e `check()`, sem e com `redirects`) + 2 (botão do slide da tela: `next` e `goto` para apagado) + 2 no Edge |
| minor — slide apagado COM destino na navegação mostrava o toast de falha e 2 `error`                                            | ganchos `game-runtime-failure-type`, `-removed-log`, `-removed-toast` (Pedido 3): `SlideRemovedError` = `info`, sem toast; o teste agora exige `messages = []` e `errors() = []` (antes fixava o toast)                                                                |
| minor — coerência do par relido só estrutural                                                                                   | `versionMismatch` também confere imagens e mídias do manifesto contra os assets do projeto (pega o par velho/novo com asset novo); o resto do limite ficou nas Pendências + Pedido 4 (hash do `project.json` no `build.json`)                                          |

### Portão da tarefa (correção final, 18/10 17h58 e 18h01; máquina com outras tarefas da F7 rodando Edge e portões)

`npm run gate -- runtime --paths <os 4 arquivos da R1>`: typecheck OK (2 configurações), prettier OK, **271/272
testes** (3 pulados) nas duas rodadas — os 28 da R1 passam. O único vermelho é `test/dom-f5.test.ts` › "devolve o
RESOLVIDO buscando a cadeia em outros pedaços…" (P01, NÃO é da R1) por **tempo esgotado de 5 s** (5,7 s e 7,3 s no
portão, com ~25 processos do Edge de outras tarefas abertos; **passa sozinho** logo depois) — o mesmo vermelho de tempo
das rodadas anteriores (o verificador o viu verde às 13h26). Uma 1ª rodada às 17h36, com o e2e dos 3 jogos desta
correção rodando junto, estourou o limite de 10 min com 6 testes de tempo de outros donos (`core-f5`, `dom-adapters`,
`dom-runtime`, `dom-f5`) — não repetida sem a carga. Pedido ao dono do `dom-f5.test.ts` (P01/F5): um `timeout`
explícito nesse caso (ex.: `, 30_000`), como os outros testes longos do arquivo.

### Pendências

- **Coerência do par relido** (`versionMismatch`): sem um hash do `project.json` no `build.json`, um `project.json`
  velho do cache da hospedagem (GitHub Pages: `max-age=600`) com o `build.json` novo passa quando as duas versões têm o
  mesmo número de pedaços por seção e nenhuma imagem/mídia nova (ex.: só textos trocados). O `cache: 'no-store'` pula o
  cache do navegador, não o do CDN. Consequência: o jogo navega pela ordem do projeto velho com os pedaços novos até a
  próxima releitura (o slide pedido vem certo, pelo ID). Pedido 4.
- Tabelas (`project.tables`, lidas no `start`), `fonts.css` e os módulos registrados continuam os da versão ABERTA até
  recarregar (raro mudar numa republicação; zerar `tablesLoaded` no `adoptProject` faria o próximo `start` reler as
  tabelas da versão nova — fora do gancho mínimo, decisão do dono).
- O formato do `game/retained.json` não está fixado no FORMATO §12 (B1): o player lê `{files}`, `{sections}` ou lista.
- Com os nomes FIXOS de hoje (antes do B1 marco 1), um pedaço de mesmo nome já trocado chega com o conteúdo de B: o
  sintoma é "slide ausente no pedaço" ou o asset desconhecido (o player pede `check()`) — coberto; o resto da mistura
  (slide presente, conteúdo de B com o projeto de A) só some com os nomes por hash do B1.
- A ponte guarda 4 versões anteriores: um slide da tela de uma versão mais velha que isso (5 publicações durante o
  mesmo slide) cai na versão mais nova que o tem, ou na atual (raro; o pior caso é o comportamento de antes da ponte).

### Pedidos da R1

1. **Arquiteto — barril `src/index.ts`** (1 linha, depois de `export * from './dom/browser.ts';`):
   `export * from './dom/version-recovery.ts';` — nomes novos, sem colisão (conferido): `createVersionedSlideSource`,
   `adoptVersionState`, `bridgeProject`, `versionKey`, `versionMismatch`, `redirectedSlide`, `SlideRemovedError`,
   `VERSION_RECOVERY_CONFIG` e os tipos `VersionedSlideSource`, `VersionedSlideSourceOptions`, `VersionEvent`,
   `VersionChange`, `VersionTrigger`, `GameVersion`, `VersionStats`, `VersionFetch`, `VersionFetchResponse`. Registro
   em `docs/CONTRATO_MUDANCAS.md`. Contorno: até lá o player não usa a fonte nova (os testes usam a cópia com o gancho).
2. **Dono do `src/dom/game.ts`** (L02 da F6 / F5) — na interface `Game`, depois de `setTextScale(scale: number): void;`:

   ```ts
     /**
      * R1 (F7, aditivo): versão nova publicada no meio do jogo (`version-recovery.ts`) — o jogo passa a navegar pelo
      * projeto novo (índice, variáveis); o estado vivo é reconciliado NO LUGAR como num carregar (`adoptVersionState`),
      * sem trocar o slide que está na tela.
      */
     adoptProject?(project: Project): void;
   ```

3. **Dono do `src/dom/game-runtime.ts`** — (a) `import { SlideRemovedError, adoptVersionState } from
'./version-recovery.ts';` logo depois de `import type { SlideSource } from './source.ts';`; (b) sem `readonly` em
   `project`, `index` e `varDefs` (`private project: Project;`, `private index: ProjectIndex;`,
   `private varDefs: Map<string, VariableDef>;`); (c) `private lastFailure: { slide: SlideId | null; why: string;
removed?: true } | null = null;`; (d) no `enter`, no `catch` do `loadResolved` (slide apagado na versão nova não é
   falha — o player vai ao destino ou à tela):

   ```ts
   this.lastFailure = { slide: e.target, why: `slide ${e.target} não carregou: ${errorText(err)}` };
   // R1 (F7): slide apagado na versão nova não é falha — o player vai ao destino (`redirects`) ou à tela
   if (err instanceof SlideRemovedError) this.lastFailure.removed = true;
   this.log(this.lastFailure.removed ? 'info' : 'error', this.lastFailure.why);
   ```

   (e) no `navigateInner`, o toast da navegação que falhou:

   ```ts
   const text = offline ? NEXT_SLIDE_OFFLINE_TEXT : 'Não foi possível carregar o próximo slide.';
   // R1 (F7): slide apagado na versão nova — sem o toast de falha (o player cuida)
   if (!this.lastFailure?.removed) {
     this.emit({ type: 'message', text, style: 'toast' });
     void this.ui.message?.(text, 'toast');
   }
   ```

   (f) antes de `setTextScale(scale: number): void {`:

   ```ts
     /** R1 (F7): versão nova publicada — navega pelo projeto novo; o estado vivo é reconciliado no lugar. */
     adoptProject(project: Project): void {
       const index = buildProjectIndex(project);
       if (this.gameState) adoptVersionState(this.gameState, this.project, project, index);
       this.project = project;
       this.index = index;
       this.varDefs = new Map(project.variables.map((d) => [d.name, d]));
     }
   ```

   Teste: `test/dom-f7-version.test.ts` ("com o GANCHO `Game.adoptProject`") — depois de aplicado, o `loadHookedRuntime`
   acha os marcadores e roda os mesmos casos sobre o código de verdade (a cópia pode sair depois). A lista exata, como
   dados, é `R1_RUNTIME_HOOKS` (`test/dom-f7-version-hooks.ts`, 9 ganchos); âncora mudada = erro com o nome do gancho.

4. **Arquiteto do formato (F6) / B1 — `BuildManifest`**: um campo com o hash do `project.json` publicado (ex.:
   `projectSha256`, 64 hex do arquivo que o build grava; ou o `versionKey` no `project.json`). A R1 passa a conferir
   `sha256(project.json relido) = build.json.projectSha256` na releitura (`versionMismatch`, 1 condição) e recusa o par
   do cache da hospedagem no meio da troca, que hoje passa quando o número de pedaços e os assets não mudam
   (Pendências). Aditivo e opcional (ausente = a conferência de hoje); teste: o caso "par INCOERENTE" do
   `dom-f7-version.test.ts` com o mesmo número de pedaços.

### Respostas do arquiteto da F7 (W14, 19/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "W14 — ganchos da F7")

1. **APLICADO**: `export * from './dom/version-recovery.ts';` no barril, logo depois de `./dom/browser.ts` (nenhuma
   colisão: typecheck das 2 configurações do runtime verde). O player já pode importar `createVersionedSlideSource`.
2. e 3. **ADIADOS** — `src/dom/game.ts` e `src/dom/game-runtime.ts` são da **L02 (F6, ativa)**: os trechos exatos
   estão no `docs/PLANO_F7.md` §2.2 (G1 = trecho A, G2 = trecho B); a W13 aplica quando a L02 fechar, com o
   `dom-f7-version.test.ts` ("com o GANCHO") como prova.
3. **ADIADO** (G4): o `BuildManifest` é do formato (congelado na onda 1 da F6) e o `build.ts` está dividido com a L04-A.

## L02 — lógica da F6 no runtime (W13, 19/10/2026) — dono: L02 (`runtime/src/**`, `render/src/**`)

> Plano: `docs/PLANO_F6.md` §L02; semântica normativa: FORMATO §5.9 (`docs/F6_DESENHO.md` §D2–§D3). Esta seção é
> atualizada a cada marco (anúncio para L04, L06, L08, L10).

### Marcos

- **m1a** (L06 espera) — **PRONTO (19/10, 03h45)**: `core/logic.ts` (regras por diferença, pontos de avaliação, cascata,
  temporizadores, `showWhen`, `Advance.when`); `slideTime()` no `createEvalContext`; o jogo (`createGame`) joga a
  lógica; `ENGINE_ACCEPT` em `dom/source.ts`; `GameEvent 'trigger'` e `'log'.source`
- **m1b** (L08 e L04-player esperam) — **PRONTO (19/10, 03h52)**: HUD do capítulo no jogo (camada própria `z-index` 10
  acima do slide e abaixo da pausa `z-index` 20; toque só em objeto do HUD com interação; navegação do slide de baixo;
  `hud: 'hide'`/padrão oculto em slide com módulo — `hudVisibleOn`, pública pelo `@vnbobo/runtime`); render:
  `control meter`, `imageExpr` (precedência sobre o mundo), Campo de Texto com itálico/sublinhado; o desenho do HUD =
  `renderSlide(…, { overlay: true })` (o MESMO do jogo) + `hudVisibleOn`. **L04: pode trocar a guarda do
  `player/src/app.ts` para `ENGINE_ACCEPT`**
- **m2** (L04-B e L10 esperam) — **PRONTO (19/10, 04h00)**: `GameOptions.scripts` (carregador INJETADO:
  `(decl: ModuleDecl) => Promise<exportações>` — a padrão = minigame `GameModule` ou FÁBRICA `(ctx) => controlador`; as
  nomeadas = funções do `runScript` `(api: ScriptApi, ...args)`); `runScript` de verdade (espera a promessa; erro =
  registro com o arquivo e segue); `ctx.obj('X')` sem o objeto = `objeto "X" não existe neste slide`; sem
  carregador/script que não carrega = cartão + registro; `GameModule.mountBeforeTransition` (G6 (8));
  `Game.evaluate(expr)` (o Console, só a linguagem do formato) e `Game.reloadScripts(ids?)` (recarga: reentra o slide
  pelo instantâneo de entrada); `GameEvent 'log'.source` (`{ slide, site }` ou `{ script, line, column }`) e
  `'trigger'`; puros pelo `@vnbobo/runtime`: `scriptModule`, `scriptFunction`, `isScriptDecl`, `scriptErrorPosition`

**Tarefa COMPLETA** (19/10, 10h30): os critérios (a)–(h) medidos abaixo, portões do runtime e do render verdes,
ganchos G1/G2 da R1 aplicados. O que fica com outros donos está em "Pendências" e "Pedidos da L02". **Correção final**
(19/10, 14h40 — seção "Correção final" abaixo): animação dentro do "Executar macro:" anda e a função interrompida pela
saída do slide não escreve mais; hover do MOUSE nos objetos do HUD.

### Feito (item a item do PLANO_F6 §L02)

**Marco 1a — semântica pura** (`src/core/logic.ts`, novo, puro — sem DOM nem Node; o cabeçalho do arquivo é o resumo
normativo):

- **Mudanças por DIFERENÇA** (`ChangeTracker`): instantâneo RASO de `state.vars` (os valores são TROCADOS, nunca
  mutados; com `GameOptions.devMode` as listas guardadas nas variáveis são CONGELADAS — uma mutação no lugar lança e
  prova a regra) + versão do MUNDO (`worldVersion(world)`, `core/state.ts`: o `writeWorld` soma 1; fica num `WeakMap`
  fora do `WorldState` — não vai ao save) + visitados (referência + tamanho) + versão do PERFIL (`setFlag`/
  `completeChapter`) + posição. Nenhuma das escritas diretas de hoje foi instrumentada.
- **Pontos de avaliação** (`LogicHooks` no intérprete — `core/actions.ts` — + `LogicSession` no jogo): (i) fim de cada
  lista de NÍVEL MAIS ALTO (as ações da regra entram no fim da MESMA lista: o mesmo acumulador de navegação — "vale a
  última", com aviso); (ii) ANTES de cada suspensão (`wait`, `message` modal, `prompt`, `save`, `runScript`,
  `startModule`, `challenge`) — a regra roda como lista PRÓPRIA e, se navegar, a suspensa é ABORTADA; (iii) no ABORTO
  da lista (as mudanças ficam no conjunto global e a entrada seguinte as consome); (iv) fim de quadro de módulo que
  escreveu variável (e, pelo mesmo caminho, a escrita do campo de texto e o `setVar` do modo dev); (v) a ENTRADA do
  slide, depois da linha de base. O conjunto de mudanças é GLOBAL (um por partida) e o 1º ponto o consome; durante uma
  navegação a avaliação espera a entrada.
- **Candidatas por dependência** (`vars`; senão as variáveis livres do `when`; `visible()`/`textOf()` = mundo +
  variáveis + posição; `visited()`, `flag()`/`completed()`, `slide()`/`chapter()`); ordem CAPÍTULO → SLIDE; disparo com
  `vars` = valor mudou E `when`; só `when` = SUBIDA (não repete enquanto verdadeira); `when` que falha = falsa,
  registrada 1× por regra.
- **Cascata** (`Cascade`, compartilhada pelas suspensões dentro das ações das regras): até
  `RUNTIME_CONFIG.watchCascadeLimit` (**8**) rodadas, cada regra no máximo 1× por cascata; estourou = para e registra
  ERRO.
- **Linha de base sem disparo**: regras do slide na entrada (antes do `onEnter`, que PODE disparar); do capítulo em
  `startChapter`, `newGame`, `load`, `retry`, no começo e no 1º slide de outro capítulo. Carregar NÃO dispara.
- **Temporizadores** (`TimerRunner`): relógio do JOGO desde o fim da transição de entrada (o mesmo instante do
  `advance.afterMs`; a pausa congela); `repeat` reagenda pela GRADE (sem deriva) e NÃO dispara enquanto a lista anterior
  DELE roda; quadro engasgado = um disparo só; `when` avaliada em cada disparo; `afterMs` inválido ignorado; sair do
  slide cancela.
- **"Mostrar na sequência só quando…"** (`sequenceSkip`): o predicado `skip` do `resolveSequential` do formato,
  avaliando a cópia `Section.conditional` no estado ATUAL (condição que falha = registrada 1× e o slide NÃO é pulado);
  `goto` entra mesmo com a condição falsa; a pré-carga pede os candidatos até o 1º que não pula (o pulado não é pedido).
  Projeto sem `showWhen` = nenhum predicado (custo zero).
- **"Só deixar avançar quando…"** (`Advance.when`): no pipeline do toque/confirmar (falsa = o toque NÃO roda as
  `tapActions`; sai o evento `trigger` com o que espera) e nos passos do `afterMs` (falsa = o auto-avanço ESPERA e
  registra `warn` 1× — não trava calado; avança quando ficar verdadeira).
- **`slideTime()`** no `createEvalContext` (`core/actions.ts`): ms no relógio do jogo desde o fim da transição (0 antes;
  a pausa e o HUD olham o slide de baixo); o que depende dele (barras, rótulos, condições, `imageExpr`) é reavaliado a
  cada quadro, o resto só quando algo muda.
- **Ligação no jogo** (`dom/game-runtime.ts`): `createGame` joga a lógica (a fonte em memória da prévia —
  `resolvingSlideSource` — e a por `fetch`); **`ENGINE_ACCEPT` em `dom/source.ts`** (as duas validações); eventos
  `GameEvent 'trigger'` (`fired`/`waiting`/`now`, `kind: 'advance'` — o painel F2 e o Console) e `'log'.source`
  (`{ slide, chapter?, site }` — `object.click:<id>`, `slide.timer:<id>`, `chapter.watch:<id>`, `hud.click:<id>`… — ou
  `{ script, line, column }`). Na pausa sobreposta as regras do capítulo e do slide de baixo rodam; navegar ali fecha a
  pausa (a partir do slide de baixo).

**Marco 1b — HUD e controles** (dom + render; o render na seção "L02" do `render/CONTRACT.md`):

- HUD do capítulo (`Chapter.hud.slide`): montado na 1ª entrada de um slide do capítulo (e de novo depois de carregar/
  `retry`/`startChapter`/Novo Jogo), mantido entre slides, desmontado ao sair do capítulo; numa camada própria
  (`RUNTIME_CONFIG.hudZIndex` = 10) acima do slide e abaixo da pausa/menus (`pauseZIndex` = 20); montado/escondido ANTES
  da transição — fora dela e do Morph (o par Morph do slide não muda); anda no relógio do jogo; `onEnter` do HUD a CADA
  montagem; reavaliado nas mudanças (o contador muda no MESMO quadro do `setVar`); pedaço do HUD dos capítulos
  seguintes na pré-carga; `goto` para o próprio slide do HUD = slide comum (sem a camada).
- Visibilidade: `hud: 'hide'` esconde SEM desmontar; **slide com `module` = oculto por padrão** (`hud: 'show'` mostra)
  — `hudVisibleOn(slide)`, puro e público (o player e o editor usam a MESMA regra).
- Toque (`dom/browser.ts`, `AttachInputOptions.hud`): o HUD é testado ANTES do slide e só um objeto do HUD COM
  interação (`on.click` ou `on.hover`) recebe o toque/clique — o resto do HUD é transparente; alvo EXATO (sem a
  ampliação dos alvos pequenos). Num slide de fala, tocar num botão do HUD NÃO conta como "qualquer lugar"; a lista roda
  no HUD mas é do slide de BAIXO (sinal, navegação — `call`/`goto` partem dele). Com pausa/menu aberto o HUD não recebe
  toque. **Hover** (correção final): o do MOUSE também testa o HUD antes do slide (`hudHoverAt`) — o objeto do HUD com
  `on.hover` dispara ao o mouse chegar (parado nele, trocar de slide não repete: o HUD fica entre os slides), um botão
  do HUD só de clique COBRE o hover do slide de baixo, e o clique do mouse num objeto do HUD só com hover é do HUD (não
  avança a fala); no toque, o hover do objeto do HUD sai pelo TOQUE nele (sem arrasto — o arrasto do dedo não faz hover
  no HUD) e o HUD também cobre o hover do slide de baixo.
- `imageExpr` inválida: a imagem BASE e `warn` 1× por objeto e valor (`site: object.imageExpr:<id>`).

**Marco 2 — scripts e eventos** (`core/scripts.ts` novo, `core/modules.ts`, `dom/game.ts`, `dom/game-runtime.ts`,
`dom/module-host.ts`):

- **Carregador INJETADO** `GameOptions.scripts?: ScriptLoader` (`(decl: ModuleDecl) => Promise<exportações>`; o player
  — L04-B — importa `game/scripts/<id>.js` do `BuildManifest.scripts`; a prévia — L10 — usa a rota do servidor local;
  nunca chamado para `builtin:`; 1× por módulo). Exportação PADRÃO = o minigame: `GameModule` (objeto) ou **fábrica**
  `(ctx) => controlador` (`ScriptFactory`: estado novo a cada execução, como o `defineGame` do kit; controlador
  `{ tick?, exit?, devWin? }`); NOMEADAS = funções do "Executar macro:" (`ScriptFunction`: `fn(api, ...args)`).
  Sem carregador ou script que não carrega = o cartão Vencer/Perder/Pular + registro com o arquivo.
- **`runScript`** de verdade: `fn(api: ScriptApi, ...args)` com os `args` POSICIONAIS (`JsonValue[]`, como o formato
  grava), ESPERA a promessa (é ponto de suspensão — regras antes), erro = registro com o arquivo:linha e a lista SEGUE;
  função inexistente = aviso; **nunca navega**. `ScriptApi` = o `ModuleContext` SEM quadro nem entrada
  (`stage`, `prefs`, `obj`, `find`, `all`, `tagged`, `rand`, `vars`, `table`, `audio`, `ui`, `log` — objetos do slide
  ATUAL; o que cria some quando o slide sai). **Correção final:** as animações do `api.obj(…)` (`fadeOut`/`moveTo`)
  ANDAM — o hospedeiro das funções recebe quadro (`tickScriptHosts`: relógio do JOGO no slide, no HUD e no slide que
  está saindo — o `onExit` —, relógio real na pausa sobreposta; a pausa congela) —, e a API é da CHAMADA
  (`guardScriptApi`, `core/scripts.ts`): com o slide desmontado, a lista que chamou abortada (`ActionHost.runScript`
  recebe o `signal` dela, parâmetro opcional novo) ou o hospedeiro trocado (`reloadScripts`), tudo o que lê ou muda o
  jogo LANÇA `ScriptStoppedError` — a função para ali, nada dela é escrito no slide seguinte, e o jogo registra
  `info` "`<fn>` interrompida: o slide saiu…" (não é erro).
- `ctx.obj('X')` sem o objeto = erro pt-BR **`objeto "X" não existe neste slide`** (`module-host.ts`) — o módulo
  pulado (`onSkip ?? onWin`) DIZ por quê no registro, com o arquivo.
- **`GameModule.mountBeforeTransition?: boolean`** (G6 (8); aditivo, padrão `false`; também como propriedade da
  fábrica): o módulo do `Slide.module` é montado ANTES da transição de entrada — o `onEnter` roda sobre o slide montado
  e o objeto que ele mexe já está no lugar no 1º quadro da transição; o `tick` só começa com o slide na tela; o
  checkpoint implícito continua na entrada. Só `Slide.module` (o `startModule` roda quando a lista chega nele).
- **`Game.evaluate(expr)`** (o Console: a linguagem do FORMATO no estado de agora, contexto do slide atual — lança se
  inválida; nunca JS) e **`Game.reloadScripts(ids?)`** (recarga da prévia: esquece os módulos e, se o slide atual usa
  um deles, REENTRA pelo instantâneo de entrada). Puros públicos: `scriptModule`, `scriptFunction`, `isScriptDecl`,
  `scriptErrorPosition` (+ `ChangeTracker`, `LogicSession`, `TimerRunner`, `sequenceSkip`, `conditionNow`,
  `testCondition`, `newCascade`, `hudVisibleOn` e os tipos — reexportados por `dom/game.ts`, Pedido 1).

**Ganchos da R1 (F7) — G1 e G2 do PLANO_F7 §2.2 JÁ APLICADOS** pela L02 (dona de `game.ts`/`game-runtime.ts`), com
os trechos A e B exatos (`Game.adoptProject?`, o `import` de `version-recovery.ts`, `project`/`index`/`varDefs` sem
`readonly`, `lastFailure.removed`, o `info` no lugar do `error` e sem o toast para `SlideRemovedError`) + 1 linha da
F6 no `adoptProject` (`this.skip = this.makeSkip()` — o `showWhen` do índice novo). Conferido: `dom-f7-version.test.ts`
28/28 com os ganchos no código de verdade (19/10 09h40). **A W13/W14 não precisa reaplicar G1/G2.**

### Critérios de pronto — medidos

- **(a) semântica no Node (`core-logic.test.ts`, 35)** — um teste por regra do §D3.1–§D3.3: ordem capítulo → slide;
  "Somar 1; Somar 1" com "Quando Placar = 2" dispara **1×** (e "= 1", o do meio, nunca); a subida não repete; cascata de
  8 PARA com erro; ping-pong A↔B termina; navegação da regra e da lista = a última, com aviso; `load` não dispara; "Vida
  −10; mensagem modal" dispara o Game over ANTES da mensagem (e ela não aparece); "…; esperar 5 s" dispara antes da
  espera; lista abortada pela saída dispara 1× na entrada seguinte; duas listas concorrentes não perdem nem repetem;
  **10 caminhos de escrita** na tabela (setVar, somar, giveItem, removeItem, prompt, campo de texto, `ctx.vars.set`,
  `setVar` do modo dev, mundo, perfil) + correções do save + o congelamento do modo dev. No jogo (`dom-logic.test.ts`):
  regra dentro da pausa que navega FECHA a pausa; módulo, campo de texto e `setVar` do modo dev disparam regras;
  carregar não dispara.
- **(b) temporizadores** — Node (`TimerRunner`): `afterMs` ± 1 quadro; `repeat` 5× em 5 × `afterMs` ± 1 quadro sem
  deriva; `repeat` de 16 ms com lista de 100 ms não empilha. Jogo (happy-dom): "Após 1 s" em 1.000 ms ± 1 quadro depois
  do fim da transição; pausa de 3 s = +3 s; sair cancela. **Edge** (relógio de verdade): 1.000 ms ± 1 quadro (limite
  983–1.044 ms) e o QTE da fixture em 3.000 ms (+ < 200 ms).
- **(c) `showWhen`/`Advance.when`** — **1.000 sequências sorteadas** (semente 20261019; > 4.000 navegações
  `next/prev/first/last`, > 500 a partir de slide pulado, > 300 até o fim) = o modelo ingênuo, também pela AÇÃO `next`
  do intérprete; `goto` entra com a condição falsa; a pré-carga não pede o pulado; `Advance.when` falsa com `afterMs` =
  **1 `warn`** e avança quando fica verdadeira.
- **(d) HUD (happy-dom `dom-hud.test.ts`, 9 + Edge)** — botão do HUD num slide de fala roda a ação e NÃO avança; toque
  fora dos botões avança; `hide` esconde sem desmontar (a marca no nó sobrevive); módulo sem `show` = oculto, com `show`
  = visível; contador muda no MESMO quadro (0 quadro); HUD não entra no Morph (Edge: transform/opacity/clip da raiz do
  HUD e as caixas dos objetos IGUAIS em todos os quadros da transição Morph; a camada do Morph existiu); camadas HUD <
  pausa; a navegação parte do slide de baixo; objeto do HUD só com "Ao passar o mouse" (correção final): o mouse
  dispara 1× (parado nele, trocar de slide não repete), o clique do mouse nele não avança a fala, o botão do HUD cobre
  o hover do slide de baixo, o hover do slide descoberto dispara, o toque nele dispara 1× e não avança. **Edge Android
  800×360 com toques reais e PC com mouse**: o mesmo roteiro (com a "Dica" do HUD: mouse chegando = +100, clique = não
  avança, sem repetir; toque = +100 a cada toque, não avança), 0 erro de página.
- **(e) `meter` e `imageExpr`** — render (`render-meter.test.ts`, 7): 4 sentidos, segmentos, `max ≤ min` = 0, valor não
  numérico = 0, precedência; runtime: asset inválido = base + **1 aviso** por objeto e valor (`dom-logic.test.ts`);
  Edge: a barra segmentada da fixture cai 1 segmento no MESMO quadro do `setVar` e as casas da mochila mostram a imagem
  da tabela.
- **(f) scripts (`dom-scripts.test.ts`, 16)** — a MESMA fábrica dá o MESMO rastro no hospedeiro do navegador e no falso
  (`@vnbobo/modules/testing` — conformidade); `runScript` com `args` posicionais, espera a promessa e segue; erro =
  registro com o arquivo e a lista segue; objeto inexistente = `objeto "X" não existe neste slide` e o módulo PULADO;
  sem carregador = cartão + aviso 1×; `mountBeforeTransition` = o objeto movido pelo `onEnter` JÁ está no lugar no 1º
  quadro da transição (pose pelas handles); `reloadScripts` reentra pelo instantâneo; `evaluate`. Correção final: o
  `fadeOut`/`moveTo` de 300 ms dentro do "Executar macro:" termina em **304 ms** (300 + < 1 quadro; limite 300–316) cada
  um, a opacidade no meio está entre 0,2 e 0,8, a pose final é a pedida e a ação SEGUINTE roda; pausa de 1 s no meio =
  1,3 s (limite 1.300–1.332 ms); o slide que sai no meio interrompe a função (o `vars.set` depois da saída NÃO vale; 1
  registro `info`, 0 erro); no HUD a animação do objeto do HUD anda e a lista segue; `guardScriptApi` puro.
- **(g) desempenho (Edge, build de produção, `e2e-logic.test.ts` opt-in `VNBOBO_E2E_L02_PERF=1`)** — ver "Números
  medidos".
- **(h) os 3 jogos** — ver "Números medidos".

### Números medidos

**(g) Desempenho** — Edge, build de PRODUÇÃO (a página `test/e2e-logic/`, com COOP/COEP: `performance.now()` de
5 µs), Android 800×360, `VNBOBO_E2E_L02_PERF=1`; duas rodadas (04h15 e 09h52 de 19/10, máquina com outras tarefas da
W13 — o laço de CONTROLE mostra a carga):

|                                                                                                    | CPU 1× (critério)                                                | CPU 4× (registrado)            |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------ |
| avaliar as regras depois de um `setVar` — slide com 200 regras + 50 temporizadores (p95 / mediana) | **0,10 / 0,04 ms** (09h52); 0,175 / 0,04 ms (04h15) — limite 0,2 | 1,17 / 0,21 ms; 1,01 / 0,22 ms |
| troca de slide COM HUD de 20 objetos × SEM HUD, 60 pares intercalados — mediana das razões         | **1,066** (09h52); 1,049 (04h15) — limite 1,10                   | 1,095; 1,015                   |
| p95 absoluto da troca com HUD (sem HUD)                                                            | **2,35 ms** (3,72); 2,3 ms (2,0) — limite 16,7                   | 30,8 ms (13,0); 14,8 ms (13,8) |
| laço de controle (3 medidas)                                                                       | 86–95 ms (09h52); 26–29 ms (04h15)                               | 163–185 ms; 152–156 ms         |

O preparo da troca por fase (busca / montagem / pronto / transição, medianas, 1×, 09h52): com HUD 0,07 / 1,11 / 0,11 /
0,03 ms, sem HUD 0,07 / 1,13 / 0,12 / 0,03 ms — o HUD montado não custa na troca (ele não é remontado; só a
visibilidade).

**(h) Os 3 jogos** (`local/projects` e `local/dist`, PRIVADO; scripts em `local/.cache/w13/L02/`):

- **Troca de slide antes × depois** (`ab.ts`, `ab.json`): o player com o runtime/render do HEAD (`a89e8e8`, fontes
  copiadas e conferidas = HEAD, por alias no build) × a árvore; build de produção; Edge Android 800×360 CPU 1×; os 60
  primeiros slides não ocultos de cada jogo (SUB ep1, Salve, JANTAR) por `goto`; **11 pares intercalados** (a ordem
  alterna); amostra = mediana do PREPARO (busca + montagem + pronto) da rota; a página do par fica estacionada no 1º
  slide enquanto a outra mede. **Mediana das razões depois/antes: SUB 0,857, Salve 1,000, JANTAR 0,933** (limite 1,05);
  preparo mediano antes → depois: SUB 1,1 → 1,2 ms, Salve 0,5 → 0,5 ms, JANTAR 1,4 → 1,4 ms; troca TOTAL dos slides sem
  transição: Salve (59 slides) 1,000, JANTAR (47) 0,947 (o SUB não tem slide sem transição na rota); 0 erro de página e
  de jogo nos dois. Carga 35–100 %. A 1ª rodada (04h28, sem estacionar) deu SUB 1,133 com pares de 0,058 a 30 — o
  SEGUNDO de cada par era sempre o lento: a página que tinha acabado de medir ficava num minigame rodando; estacionada,
  o efeito sumiu.
- **Roteiros da W7** (os 10 da correção final, como a P02 rodou: `local/.cache/w7/games-fix/cmd` — setup, direcional ×
  respostas nas 13 cirurgias em 800×360 e 960×540, hover/labirintos, música sem internet, imagens sem internet ×2,
  pausa/slots/Continuar no PC e no Android, textos, JANTAR 214, chave mestra do ep3) contra espelhos dos 3 sites de
  `local/dist` (o bundle do player + `game/` por junção), com o player DEPOIS e com o ANTES: **10/10 `ok` nos dois**.
  Diferenças antes × depois, todas explicadas: direcional da `salve.s1025` em 960×540 com 2 caixas de texto em vez de 6
  na rodada (sonda com 4 repetições em cada player: **6/6 em todas** no depois; o ANTES também falha às vezes — 1 de 4
  na `salve.s1046` mostrou 1 caixa em vez de 3: é o tempo de as falas aparecerem, não a L02); 2 avisos "imagens/fontes
  não ficaram prontas em 4000 ms" no depois (rodada com os testes da L02 rodando junto; repetidos SEM a carga: 0 avisos
  e os mesmos registros do antes); a música/slides do roteiro sem internet um slide adiante (toques sobre slides que
  avançam sozinhos — o ANTES também difere da rodada da P02); um pedido de mídia abortado a mais na pausa; 2 px numa
  pulsação medida no meio. Contra a rodada da P02 (W9), as mesmas famílias de diferença aparecem também no
  ANTES (não são da L02), e o 404 do `sw.js` sumiu (o espelho agora tem o `sw.js`).
- **Guarda** (`guard.ts`, `guard.json`): a fixture `logic` (campos da F6 no PROJETO) nos dois players = tela "Não foi
  possível abrir o jogo." com **"este projeto usa a lógica da F6 (Regras do Capítulo (watches), HUD do Capítulo (hud))
  — atualize o VNbobo"** (o `app.ts`, da L04, ainda valida sem `ENGINE_ACCEPT`); uma cópia da `minimal` com UM
  temporizador (campo da F6 só na SEÇÃO — a guarda da fonte do runtime): **ANTES** = o slide não carrega e o registro
  traz `slide demo.s256 não carregou: … este projeto usa a lógica da F6 (Temporizadores (timers)) — atualize o VNbobo`;
  **DEPOIS** = joga, o temporizador de 600 ms leva ao `demo.s259`, 0 erro.
- **e2e do player** (`npx vitest run --project player-e2e`, 19/10 10h01–10h39, com o portão do editor de outra
  tarefa rodando junto): **58 passados, 6 pulados, 1 vermelho** — `e2e-real.test.ts` (T10) "?still= resolve ready em
  < 2 s por slide (página nova, navegador a frio)": 4.338 ms num slide do ep3; repetido sozinho, 2.961 ms em OUTRO
  slide. Antes × depois intercalados (`still-ab.ts`, a mesma amostra de 19 slides do ep3, contexto novo a cada
  passada, 12 passadas de cada player): mediana das medianas **575 ms antes × 580 ms depois** (razão 1,007); passadas
  com algum slide ≥ 2 s: antes 1/12 (2.801 ms), depois 2/12 (5.386 e 3.097 ms) — sempre num slide diferente. É o
  limite "cada slide < 2 s a frio" na máquina disputada, não a L02 (o `still()` não mudou; a montagem só ganhou o
  memorando da lógica do slide). Registro ao dono do T10 (player) — Pedido 8.

### Decisões e desvios (com motivo)

- **A semântica mora num arquivo puro novo** (`core/logic.ts`, testável no Node) e o `game-runtime.ts` só a liga ao
  relógio, às listas e à navegação — o caminho crítico do plano (o `game-runtime.ts` passou de 2.888 para 3.677 linhas,
  com os ganchos da R1).
- **Pontos (ii)/(iii)**: a regra disparada ANTES de uma suspensão roda como lista própria (se navegar, aborta a
  suspensa); no ABORTO as mudanças NÃO são avaliadas ali — ficam no conjunto global e a entrada seguinte as consome
  (quem aborta é uma navegação em andamento: uma regra que navegasse ali seria descartada). O critério "lista abortada
  avalia no aborto" é cumprido assim (nenhum disparo se perde — teste).
- **`onExit` não é ponto de avaliação** (navegação de regra ali seria ignorada): a entrada seguinte consome.
- **Toque no HUD sem ampliação** dos alvos pequenos (ampliar no HUD roubaria o toque de um objeto do slide de baixo,
  que o teste do HUD não vê). O HUD é testado ANTES do slide e é transparente fora dos objetos com interação.
- **HUD oculto por padrão em slide com `module`** e montado antes da transição (fora do Morph): o plano pede; a regra é
  pública (`hudVisibleOn`) para o editor não reimplementar.
- **Exportações**: o barril (`src/index.ts`, `core/index.ts`) é do arquiteto — a parte pública da lógica e dos scripts
  sai pelo `dom/game.ts` (que o barril já reexporta com `export *`); Pedido 1 (a mesma ligação no barril do núcleo).
- **`GameModule.mountBeforeTransition?`** entrou em `core/modules.ts` (aditivo, padrão `false`): o arquivo é da L02, a
  API dos módulos é do arquiteto dos minigames — confirmação no Pedido 2.
- `RUNTIME_CONFIG` ganhou `watchCascadeLimit` (8), `hudZIndex` (10) e `pauseZIndex` (20 — antes a pausa ficava por
  cima só pela ordem no DOM; com o HUD em `z-index` 10 — acima dos slides, que usam `auto`/1 nas transições — a pausa
  precisa do dela).
- Testes do jogo da L02 com `describe(…, { timeout: 30_000 })` e o das 1.000 sequências com 60 s: com a máquina
  disputada (portões e Edge de outras tarefas) o de 1–2 s passou de 5 s (11 s numa rodada).
- `e2e-logic.test.ts`: o `afterAll` espera o `browser.close()` no máximo 15 s — **o Edge desta máquina leva 60–80 s
  para fechar** (19/10, script à parte: abrir 1,2 s, fechar o contexto 0,4 s, `browser.close()` 60,5 s e 81,8 s), o
  que estourava o limite de 60 s do gancho em TODA rodada (também nos testes antigos do arquivo). O processo fecha
  sozinho depois. Afeta todo `afterAll` com `browser.close()` dos outros pacotes (registro abaixo).

### Testes

`test/core-logic.test.ts` (35), `test/core-logic-timers.test.ts` (8), `test/dom-logic.test.ts` (16),
`test/dom-hud.test.ts` (9), `test/dom-logic-fixture.test.ts` (4 — a fixture `logic` pela fonte que valida com
`ENGINE_ACCEPT`), `test/dom-scripts.test.ts` (16), apoio `test/logic-support.ts`; `test/dom-modules.test.ts` (a
mensagem pt-BR do objeto inexistente); `test/e2e-logic.test.ts` (Edge, build de produção, página `test/e2e-logic/`:
(d) Android com toques reais e PC com mouse, (d) Morph, (b) relógio de verdade, **(h) a fixture `logic` pela fonte de
VERDADE com toques reais** — hub com "Só deixar avançar quando…", Lugar A/B, aviso da Regra do Slide, barra segmentada
no mesmo quadro, mochila pelo botão do HUD com as imagens da tabela, Game over pela Regra do Capítulo com o HUD
escondido, QTE com a barra de tempo e o temporizador de 3 s, 0 erro — e o opt-in (g)); render:
`render/test/render-meter.test.ts` (7).

### Portão da tarefa

- **runtime** (19/10, 09h59): `npm run gate -- runtime --paths <os arquivos da L02>` (em `src/core/`: `logic`, `scripts`, `actions`,
  `config`, `modules`, `state`; em `src/dom/`: `browser`, `game-runtime`, `game`, `module-host`, `source`; em `test/`:
  `core-logic`, `core-logic-timers`, `dom-hud`, `dom-logic-fixture`, `dom-logic`, `dom-scripts`, `e2e-logic`,
  `dom-modules`, `dom-f5`, a pasta `e2e-logic/` e `logic-support.ts`): typecheck OK (2 configurações), **359 passados + 5 pulados (364), 22
  arquivos + 1 pulado** (`runtime` + `runtime-e2e` — os 5 testes da L02 no Edge inclusos; pulados = os 2 opt-in da (g)
  e o `e2e-f5` opt-in), prettier OK — 137 s. A 1ª rodada (09h56) teve 1 vermelho de TEMPO no `dom-f5.test.ts` ("devolve
  o RESOLVIDO buscando a cadeia…", 6,9 s × limite de 5 s — o mesmo que a R1 registrou): limite explícito de 30 s nesse
  caso (era o pedido da R1 ao dono do arquivo; o `runtime/test/**` existente é da L02 na F6).
- **render** (10h01): `npm run gate -- render --paths src/node.ts src/css.ts test/render-meter.test.ts`: typecheck OK,
  **70/70** (4 arquivos), prettier OK — 103 s.
- Os `CONTRACT.md` ficam FORA do `--paths`: o `prettier --check` do arquivo inteiro já falha no HEAD (seções de outros
  donos — P01, R1); as seções da L02 passam sozinhas (`--stdin-filepath`).
- **runtime — correção final** (19/10, 14h22, a MESMA lista de caminhos): typecheck OK (2 configurações), **365
  passados + 5 pulados (370)**, 22 arquivos + 1 pulado (`runtime` + `runtime-e2e`, os testes da L02 no Edge inclusos),
  prettier OK — 72 s. O render não mudou na correção final (o portão das 10h01 vale).

### Correção final (verificação independente da L02, 19/10/2026 14h05–14h40)

O verificador (`local/.cache/w13/L02.verify.json`, `needs_fixes`) achou 1 major e 3 minors; cada um conferido aqui:

1. **MAJOR — animação dentro do "Executar macro:" travava a lista** (CONFIRMADO: o teste do verificador
   `local/.cache/verify13-L02/adv-script-tween.test.ts` dava "travou: Passo=1 Ok=false"). O hospedeiro das FUNÇÕES
   (`SlideRun.scriptHosts`) nunca recebia quadro: a promessa do `fadeOut`/`moveTo` ficava pendente, a lista que esperava
   o `runScript` parava (o `goto` seguinte não rodava) e, quando o slide saía, o `cleanup` resolvia a animação e a
   função CONTINUAVA escrevendo variáveis no slide seguinte. **Corrigido** (`dom/game-runtime.ts`, `core/scripts.ts`,
   `core/actions.ts`): (a) `tickScriptHosts` no laço do quadro — os slides com hospedeiro de funções ficam num conjunto
   (`scriptRuns`, criado no 1º `runScript`, tirado no `disposeRun`): relógio do JOGO fora da pausa/telas do player para o
   slide atual, o HUD e o slide que está SAINDO (o `onExit` roda com ele fora de `cur` — um `runScript` animado no
   `onExit` do `halt` travaria o "Sair para o título"); relógio real para a pausa sobreposta (os mesmos do módulo do
   slide e do da pausa); (b) a API é da CHAMADA (`guardScriptApi`): viva enquanto o slide está montado, a lista que
   chamou não foi abortada (o `ActionHost.runScript` ganhou o 4º parâmetro OPCIONAL `signal`, o da lista — no HUD é o do
   slide de BAIXO) e o hospedeiro é o mesmo (a recarga troca); depois, `vars`/`table`/`rand`/`audio`/`ui`/`obj`/`find`/
   `all`/`tagged` e os objetos que eles devolveram (propriedade escrita ou método — um `Proxy` por objeto, o mesmo objeto
   guardado para o mesmo objeto do hospedeiro) LANÇAM `ScriptStoppedError`; `stage`/`prefs`/`log` e ler a pose
   continuam; o jogo registra `info` "script `<arquivo>`: `<fn>` interrompida: o slide saiu…" (não vai para
   `errors()`). Teste do verificador: agora passa. Testes novos em `dom-scripts.test.ts` (5): 300 ms ± 1 quadro (medido
   **304 ms** em cada animação, opacidade 0,47 no meio, pose final `translate(300px, 200px)`, a ação seguinte roda, 0
   erro); pausa de 1 s no meio = **1.320 ms** (limite 1.300–1.332); o slide sai no meio = `Placar` fica em 1, a lista
   abortada não segue, 1 `info`, 0 erro; no HUD; `guardScriptApi` puro. **Mutações**: sem o `tickScriptHosts` 3 dos 5
   ficam vermelhos (o do relógio, o da pausa, o do HUD); sem a guarda (sempre viva) o da saída fica vermelho
   ("expected 2 to be 1").
2. **minor — objeto do HUD só com "Ao passar o mouse" no PC** (CONFIRMADO no código: `hudTap` só tratava o hover no
   toque e o `evaluateHover` só olhava o slide). **Corrigido** (`dom/browser.ts`, a opção 1 do verificador, que segue o
   §D2.3 — "objetos do HUD com `on.click`/`on.hover` recebem o toque" — sem desvio a registrar): `hudHoverAt` testa o
   HUD ANTES do slide no hover — mouse: o hover do objeto do HUD dispara e um botão do HUD só de clique COBRE o hover do
   slide de baixo; toque: o HUD não faz hover por arrasto (o toque nele dispara, no `pointerup`, como antes) e também
   cobre o slide; o clique do MOUSE num objeto do HUD só com hover é do HUD (não avança a fala); o mouse PARADO num objeto
   do HUD não dispara de novo a cada troca de slide (`hoverOnHud` — o HUD fica entre os slides; o slide continua
   recomeçando o hover a cada slide). Teste novo em `dom-hud.test.ts` (happy-dom, mouse e toque de verdade pelo
   `attachInput`) e no Edge (`e2e-logic.test.ts`, (d) Android e PC: a "Dica" do HUD) — **Edge 3/3** (Android, PC,
   Morph, 29 s). **Mutações**: sem o `hudHoverAt` o happy-dom fica vermelho ("expected +0 to be 100") e o PC no Edge
   também (o hover nunca chega — `waitForFunction` estoura); sem consumir o clique, "expected 'demo.s2' to be 'demo.s1'"
   (avançou a fala); sem o `hoverOnHud`, "expected 200 to be 100" (repetiu na troca de slide). Os 3 jogos não têm HUD:
   sem HUD o `hudHoverAt` devolve na hora (o `attachInput` dos 3 é o de antes; `dom-adapters.test.ts` — labirintos,
   varredura, cursor de toque — verde no portão).
3. **minor — T10 vermelho de TEMPO no e2e do player** (CONFIRMADO que é do T10, não da L02: o `still()` não tem código
   da F6; os dados do verificador — 58 passados, 6 pulados, 1 falho com 2.282 ms no `ep3.s2229`; still A/B ≥ 2 s antes
   0/6 × depois 1/6, e o ANTES chegando a 2.801 ms nos dados da L02 — são os da máquina disputada). Nada a mudar no
   runtime: o Pedido 8 continua, com os números do verificador. A correção final não toca no caminho do `?still=`.
4. **minor — o player recusa a fixture `logic`** (CONFIRMADO: `player/src/app.ts:292` sem `ENGINE_ACCEPT`; arquivo da
   L04, sem mudança desde 17/10). Não é defeito da L02 nem arquivo dela: o Pedido 3 continua; a fixture segue coberta
   pela fonte de verdade no Edge (`e2e-logic.test.ts`, (h)).

### Pendências

- **e2e do PLAYER com a fixture `logic`** (critério comum com a L04): o `player/src/app.ts` (L04) ainda valida o
  projeto SEM `ENGINE_ACCEPT` — o player recusa a fixture na tela de erro com a mensagem da guarda (medido abaixo). A
  troca é da L04 (o marco m1b está pronto desde 03h52). Até lá a fixture roda no Edge pela página de teste do runtime
  (`e2e-logic.test.ts`, (h)) com a fonte de verdade.
- **V08 (4)** ("um toque NÃO vale para dois slides" — toque durante a transição de ENTRADA) e **V08 (6)** (⏩ em ritmo
  de quadro), encaminhados "à L02/L04" no `CONTRATO_MUDANCAS`: fora dos critérios da L02 e não mexidos (a regra de hoje
  continua: durante a navegação a entrada é ignorada). Continuam ENCAMINHADOS: a V08 (4) muda a regra de
  entrada do `processInput` (o toque na transição COMPLETARIA a transição) e precisa do caso da V08 — decisão do
  arquiteto (L04-B/L11 ou uma tarefa do runtime).
- O `slideTime()` num objeto do HUD (e na pausa) é o do slide de BAIXO — decisão da L02: o FORMATO §5.9.8 não fala
  do HUD; assim uma barra de tempo no HUD mostra o tempo do slide atual (o QTE). Proposta ao arquiteto: uma frase no
  §5.9.4; a L08 fica sabendo por aqui.
- A fixture `logic` vem com `player.kiosk: true`: o "Só deixar avançar quando…" do hub não se vê por toque no vazio
  (o quiosque nunca avança por toque genérico); o teste do Edge desliga o quiosque NA CÓPIA do projeto. Sugestão ao
  arquiteto (L00): `kiosk: false` na fixture.

### Pedidos da L02

1. **Arquiteto — barril do núcleo `src/core/index.ts`** (2 linhas, depois de `export * from './reader.ts';`):
   `export * from './logic.ts';` e `export * from './scripts.ts';` — o `@vnbobo/runtime/core` (puro, Worker do editor,
   verificador) passa a ter `hudVisibleOn`, `sequenceSkip`, `testCondition`, `scriptModule`… sem o DOM. Sem colisão
   (os nomes já saem pelo `dom/game.ts` — o mesmo binding, `export *` de ambos não é ambíguo). Contorno: o reexport
   do `dom/game.ts` (em uso).
2. **Arquiteto dos minigames (dono da API dos módulos)** — confirmar o aditivo
   `GameModule.mountBeforeTransition?: boolean` (`core/modules.ts`, G6 (8)) e, se quiser, ligá-lo nos módulos que
   precisam (o pedido da W5 era do G6). Teste: `dom-scripts.test.ts` ("o objeto que o `onEnter` do módulo move JÁ está no lugar no 1º quadro da transição").
3. **L04 (player)** — `assertValidProject(pj, ENGINE_ACCEPT)` em `player/src/app.ts` (marco m1b pronto) e, na L04-B,
   `GameOptions.scripts` = o `import()` de `game/scripts/<id>.js` (o contrato do carregador está acima).
4. **Arquiteto — `docs/ARQUITETURA.md` §7**: a linha "Carregador de scripts" (`GameOptions.scripts: ScriptLoader` em
   `runtime/src/dom/game.ts`; produz: player L04-B, prévia L10; consome: runtime) e "API de scripts" (`ScriptApi`,
   `ScriptFactory`, `ScriptFunction` em `runtime/src/core/modules.ts`).
5. **Todos os donos de testes no Edge** (registro): o `browser.close()` leva 60–80 s nesta máquina hoje; um `afterAll`
   com limite de 60 s estoura. Contorno da L02: esperar no máximo 15 s (`Promise.race`).
6. **Arquiteto da F7 (W14)** — os ganchos **G1 e G2** do PLANO_F7 §2.2 JÁ ESTÃO no código (aplicados pela L02, dona
   dos dois arquivos; `dom-f7-version.test.ts` 28/28 com eles): marcar como FEITOS no PLANO_F7 §2.2 e no
   `CONTRATO_MUDANCAS` ("W14 — ganchos da F7") — reaplicar não muda nada (o `loadHookedRuntime` acha os marcadores).
7. **Arquiteto da F6 (formato)** — (a) uma frase no FORMATO §5.9.4: o `slideTime()` num objeto do HUD (e na pausa) é o
   do slide de BAIXO (o que o runtime faz); (b) `player.kiosk: false` na fixture `logic` (com o quiosque o "Só deixar
   avançar quando…" do hub não aparece por toque — o teste do Edge desliga na cópia).
8. **Dono do player (T10 — `player/test/e2e-real.test.ts`, "?still= resolve ready em < 2 s por slide")**: o limite
   "TODO slide < 2 s a frio" estoura com a máquina disputada nos DOIS players (antes da L02 1 de 12 passadas, depois 2
   de 12; picos de 2,8–5,4 s, cada vez num slide) — sugestão: p95 da amostra < 2 s, ou repetir só o slide que
   estourou. Números em "Números medidos › e2e do player"; script `local/.cache/w13/L02/still-ab.ts`. A verificação
   independente (19/10 13h27–13h45) reproduziu: 58 passados, 6 pulados, 1 falho (2.282 ms no `ep3.s2229`, slide de 36
   objetos; mediana a frio 993 ms); 6 rodadas intercaladas com ≥ 2 s antes 0/6 × depois 1/6 (2.065 ms) — o mesmo
   limite, sugestão do verificador: mediana < 2 s e máximo < 3 s, ou repetir 1× o slide lento.
9. **L10 (Console/Editor de Scripts) e L04-B (player)** — registro: a função de "Executar macro:" interrompida porque o
   slide saiu (ou a lista foi abortada) termina com `ScriptStoppedError` (`core/scripts.ts`) e sai como o evento
   `log` do `GameEvent`, nível `info`, com `source.script` — o Console pode mostrar como "interrompida" (não é erro do
   script). O `ActionHost.runScript` ganhou o 4º parâmetro opcional `signal` (só o runtime implementa o `ActionHost`).

### Respostas do arquiteto da F6 de plantão (W13 onda 1, 19/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 1")

1. **APLICADO**: `src/core/index.ts` com `export * from './logic.ts'` e `'./scripts.ts'` — o `@vnbobo/runtime/core` (puro)
   tem a lógica e os scripts (o reexport do `dom/game.ts` continua; mesmo binding).
2. **RATIFICADO** pelo plantão: `GameModule.mountBeforeTransition?` (aditivo, opcional, padrão `false`); ligar num módulo
   da engine é de quem tiver o caso (G6 (8)).
3. **APLICADO**: `player/src/app.ts` valida com `ENGINE_ACCEPT`; e2e do PLAYER com a fixture `logic` no Edge
   (`player/test/e2e-logic.test.ts`, 1/1). O `GameOptions.scripts` do player = **L04-B**.
4. **APLICADO**: ARQUITETURA §7 (lógica pura, API e carregador de scripts).
5. **REGISTRADO** (o teste novo do player espera o `browser.close()` no máximo 15 s). 6 **ATENDIDO** (W14).
6. (a) **APLICADO** (FORMATO §5.9.4); (b) **RECUSADO** — a fixture `logic` é a base medida da L03/L05/L06; o teste do Edge
   desliga o quiosque na cópia.
7. **APLICADO**: `player/test/e2e-real.test.ts` mede de novo 1× (contexto novo) o slide que passou de 2 s; o critério
   "cada slide < 2 s a frio" não muda.
8. **REGISTRADO** para a L10 e a L04-B (PLANO_F6 §2, "Entrada da onda 2").

### Respostas do arquiteto da F6 de plantão (W13 onda 2, 21/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 2")

Pedidos de outras tarefas que caíam no `runtime/src/**` (a L02 está encerrada) — APLICADOS pelo plantão, com teste em
`test/dom-f6-oncall.test.ts` (NOVO) e nos arquivos de sempre:

- **HUD sem o véu da pausa** (Pedido 1 da L08): a raiz do HUD ganha `data-nv-hud` (`dom/game-runtime.ts`, na montagem);
  o player tira o `::before` dela (`player/src/style.css`). `test/dom-hud.test.ts` ("camadas") confere a marca no HUD e a
  falta dela na pausa.
- **Nome do local no slot** (Pedido 1 da L07): `ActionHost.save(slot, label?)` (o `case 'save'` interpola o
  `SaveAction.label`), `snapshotSave(…, place?)` (vence o título da seção; vazio = o de sempre), `saveFromAction` e
  `save(slot)` com `menuSavePlace` (o seletor aberto por `save { label }` sem slot; `closePause` esquece; autosave nunca).
- **V08 (4)** (Pedido 2 da L04-B): `Gesture.startView` (`dom/browser.ts` — o clique só sai na visão em que o dedo
  DESCEU) e o toque/`confirm` na transição de entrada a COMPLETA (`processInput`, `transitionAbort`). O caso de
  `test/dom-runtime.test.ts` "entrada ignorada durante a transição…" foi renomeado e perdeu só a asserção do meio (a
  pausa podia abrir já no quadro do toque, porque a transição acaba nele).
- **Linha do script nos erros de minigame** (Pedido 3 da L10): `ModuleHostEnv.log(…, error?)` e o `moduleEnv` com
  `scriptErrorPosition` — `{ script, line, column }` como o `runScript`.
  Portão: `npx vitest run --project runtime` 22 arquivos / 366 testes verdes (21/10, 12h06).

## W15 — T1, arquiteto do formato e dono do runtime nesta onda (fechamento da F7, 21/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W15 — T1". Evidência (privada): `local/.cache/w15/T1/`.

### Feito

1. **G4 (R1 4) — `projectSha256` na recuperação de versão** (`dom/version-recovery.ts`):
   `projectFileMismatch(texto, manifesto)` (NOVO, exportado; `null` sem o campo ou sem o texto) e
   `versionMismatch(projeto, manifesto, { projectText })` — com `BuildManifest.projectSha256`, o `project.json` relido
   tem de ter o sha256 do manifesto: um par velho/novo com o MESMO número de pedaços e sem asset novo (o LIMITE
   registrado da R1) agora é recusado e a versão certa entra quando o par fica coerente. `VersionFetchResponse.text?()`
   (o `fetch` do navegador tem; sem ele, só a conferência estrutural — um site de antes da W15 também). A releitura lê
   o TEXTO e faz o `JSON.parse` dele (os mesmos bytes do hash).
2. **`ENGINE_ACCEPT` na releitura** (PENDING da varredura de guardas da F6, `format/test/f6-close.test.ts`): o
   `assertValidProject` da versão nova publicada passa a constante.
3. **"Continuar" depois de Carregar** (pedido 6 da L11 — FORMATO §10.1): `EntryPlan.loaded` na entrada por um save
   CARREGADO (`{ kind: 'save' }`: Carregar, Continuar, `load`, `retry` sem checkpoint, `start({ save })`); o "voltar
   fala" (F5) marca `rollback` e fica de fora. `autosave(slide, via, loaded)`: o `auto:<capítulo>` vira o ponto
   carregado NA HORA (sem a espera de `autosaveThrottleMs`), quando o slide seria elegível por tipo
   (`isAutosaveEligible` com `via: 'goto'`: nunca `system`/`minigame`/`launcher`), com o `label` do save carregado; save
   de entrada → instantâneo de entrada (`onEnterApplied: false`), manual → o estado carregado (`onEnterApplied: true`).
4. **`left`/`slice` puras para as regras** (`core/logic.ts`, `BUILTIN_PURE`): sem isso uma regra "Quando…" com elas
   rodava a cada mudança (`always`).

### Testes

- `test/dom-w15-version.test.ts` (NOVO, 4): o par velho/novo com os mesmos pedaços só é pego pelo hash (puro); a troca
  RECUSADA enquanto o `project.json` é o velho e aceita quando fica coerente; site sem o campo e resposta sem `text()`
  como antes; a releitura com `ENGINE_ACCEPT`.
- `test/dom-w15-continue.test.ts` (NOVO, 3): Carregar → o autosave é o ponto carregado na hora (e "Continuar" de um
  jogo novo cai nele), com o nome do local; o "voltar fala" não mexe; slide `system`/`minigame` continua fora. A/B: com o conserto
  desligado os casos ficam vermelhos.
- `test/dom-runtime.test.ts` ("ciclo normativo"): a asserção "entrada via load não grava autosave por cima" virou a
  regra nova (o autosave = o save carregado, como ele é; carregar um instantâneo de entrada continua rodando o
  `onEnter` uma vez, sem dobrar).
- `test/core-w15-logic.test.ts` (NOVO, 4): `left`/`slice` puras; TODA função embutida do formato (menos `rand`) é pura
  aqui (guarda contra esquecimento); o ⌫ do Teclado de senha pelo `runActions` ("1", "2", "3", ⌫ → "12"; ⌫ no vazio
  não falha).
- No Edge: `player/test/e2e-w15-continue.test.ts` (player-e2e) — Pausa › Carregar › Slot 1 e recarregar a página logo
  depois → "Continuar" volta ao slot carregado; VERMELHO com o conserto desligado (A/B, 21/10 21h13).

### Pedidos

Nenhum ao runtime. Os da T1 a outros donos: `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W15 — T1". Este arquivo NÃO passa
pelo `prettier --write` (o Prettier renumera as listas de respostas numeradas das seções antigas — mesmo caso do
`importer/CONTRACT.md` na L11 5); o trecho da W15 está no estilo dele.

## W16 — tarefa C: toque no celular e casos do player (dono de player/runtime/render nesta onda, 22/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W16 — tarefa C". Evidência (privada, só IDs e números):
`local/.cache/w16/C/`. O lado do player: `player/CONTRACT.md`, W16.

### Feito

1. **A falha de carga de um script vale só para a ENTRADA de slide em que aconteceu** (item 2 — a pendência "dois
   slides SEGUIDOS com o mesmo minigame de script que falhou sem rede", L04-B/L11, "Pedidos da W13 — fechamento da
   F6"). `dom/game-runtime.ts`: `scriptFailed` (módulos cuja carga o carregador REJEITOU) e `forgetScriptFailures()`,
   chamado no começo do `enter` (antes de resolver o slide e o módulo dele): o slide seguinte que usar o módulo pede
   de novo ao `GameOptions.scripts`. Guarda: só a carga EM USO marca a falha (um `reloadScripts` no meio já trocou a
   do cache — a falha velha não marca a nova); `reloadScripts` também limpa a marca. Carga que DEU CERTO continua 1×
   por módulo; dentro da MESMA entrada a falha continua guardada (2× "Executar macro" no `onEnter` = 1 pedido).
   Antes: a falha ficava no cache até o player pedir `reloadScripts` no evento `slide` — que vem DEPOIS de o slide
   novo resolver o módulo: o 2º de dois slides seguidos com o mesmo minigame mostrava o cartão sem tentar, mesmo com
   a internet de volta. Doc do `GameOptions.scripts` (`dom/game.ts`) atualizada.
2. **O "1º toque que não chega" no Android emulado** (item 1 — `test/e2e-logic.test.ts` (d), ~1 de 7 no portão da
   W13): **não é do player nem do runtime** — o toque SEMPRE chega à janela e ao alvo (o hospedeiro do `attachInput`)
   e o jogo SEMPRE conta (0 perdido em todas as medidas abaixo); o que falhava era o PRAZO FIXO do roteiro
   (`waitForTimeout(150)` depois do `touchscreen.tap()` e ler o `Placar`). O `tap()` do Playwright volta quando o
   navegador confirma o toque, o que não espera o quadro em que o jogo processa a entrada (`processInput`); numa
   sessão nova com a máquina cheia (o portão GLOBAL roda dezenas de Edge e workers) a confirmação e os quadros da
   página variam muito (medido aqui, com as outras 3 tarefas rodando: `tap()` de até 5,6 s e uma página 1,5 s sem
   quadro, sem tarefa longa) — o prazo fixo dependia de o quadro vir a tempo. Roteiro robusto: `waitPlacar` (espera o
   jogo CONTAR, até 2 s; a falha mostra o que chegou — `__l02.inputs()`) no (1) e no 2º toque da Dica (5) do (d) e no
   Aro do (h); o mapa do (h) e o aviso da regra "Quando Vida mudar" esperam a condição (antes, 150/100 ms fixos);
   as asserções do "NÃO" (não avança, o mouse parado não repete o hover) esperam 2 quadros (`afterFrames`) antes do
   prazo de sempre. Harness (`test/e2e-logic/main.ts`): `__l02.inputs()` —
   `pointerdown`/`pointerup`/`pointercancel`/`click` na JANELA (captura) e no HOSPEDEIRO, quadros pintados e o atraso
   do último `pointerup` ao quadro seguinte.
3. **Item 3** (pendências do player/runtime em "Pedidos da W15 — fechamento da F7"): **nenhuma** cabe nos caminhos
   desta tarefa — as da tabela são da CLI (`origin` no `publishedProject`), do editor (`startEditor`, "~4 s"), do
   importador (`start.have`, CFB), das configs (`notices.ts` por subcaminho), da exportação (item 8) ou do Erick; as do
   player/runtime da F6/F7 já estavam FEITAS (G1–G4, "Continuar" depois de Carregar, `ENGINE_ACCEPT` na releitura,
   `left`/`slice`). Conferido no código e nas tabelas.

### Decisões (com o motivo)

- **Item 2 — o cartão já respondido NÃO vale para o slide seguinte; o 2º tenta de novo** (sem internet: o cartão DELE;
  com ela de volta: o minigame). Pela finalidade (DECISOES #5 e #19): o cartão Vencer/Perder/Pular é a QUEDA do
  minigame daquele slide (o "modo história" de um minigame que não roda), não uma escolha do jogador sobre o módulo;
  cada slide de minigame é um desafio com os destinos dele (`onWin`/`onLose` próprios), então a resposta do 1º não
  decide o 2º; e a mesma finalidade de jogar o minigame pede tentar de novo — a internet pode ter voltado entre um e
  outro (o slide anterior ao 2º é o cartão do 1º: tempo de sobra para a rede voltar). O custo sem internet é 1 pedido
  a mais por slide (falha em ms — `Failed to fetch`), e o cartão vem com a mesma frase. Mostrar de novo também é o
  que o jogador espera de "este minigame não carregou" (não esconde a falha).
- **Onde**: no runtime (e não no player), porque só ele sabe quando uma ENTRADA começa ANTES de resolver o módulo (o
  evento `slide` que o player usava vem depois); o player continua esquecendo na troca de slide, na volta da internet
  e depois do "Baixar capítulo" (inofensivo: esquecer uma falha já esquecida não pede nada).
- **Item 1 — corrigido no roteiro, não no produto**: com 0 perdido em mais de 1.000 toques medidos (300 no player de
  verdade), mudar o tratamento de entrada do runtime (`pointerdown` × `touchstart`, `preventDefault`) não tem o que
  consertar e arriscaria a DECISOES #8. O prazo fixo virou "esperar a condição" (o toque PERDIDO de verdade continua
  vermelho em 2 s, com o diagnóstico).

### Medido (22/10/2026; máquina COMPARTILHADA — as outras 3 tarefas da W16 rodando vitest/Edge)

Item 1 — Android emulado (Edge sem tela, `androidContext`), sessão NOVA a cada rodada (contexto novo; "Edge novo" =
um navegador novo por sessão), o MESMO projeto do (d) (`hudGame`) salvo onde dito. Em cada toque: `pointerdown`/
`pointerup` contados na JANELA (captura, antes de qualquer ouvinte) e no HOSPEDEIRO do palco; o instante em que o jogo
CONTOU (sondado a cada quadro, na página); a duração do `tap()`; intervalos entre quadros e tarefas longas em volta.

| Medida                                                                                                                                                                   | Sessões | Toques perdidos | Observação                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| m1 — 1º toque no botão do HUD (Edge reaproveitado; +6 com Edge novo)                                                                                                     | 66      | 0               | chegou à janela e ao alvo em todas; o alvo recebe 2 ms (mediana; máx 5) depois da janela                                                                                                                              |
| m2 — o roteiro (d) (1º toque, Dica 2×), Edge novo, sem carga extra                                                                                                       | 60      | 0 de 180        | —                                                                                                                                                                                                                     |
| m2 — idem com 10 processos queimando CPU (12 núcleos lógicos)                                                                                                            | 60      | 0 de 180        | —                                                                                                                                                                                                                     |
| m2-d — idem (Edge novo), separando o `tap()` da página                                                                                                                   | 50      | 0 de 150        | `pointerup` → contou: mediana 28 ms, máx 44; `tap()` mediana 20 ms, p95 51, **máx 5.609 ms**; 1 sessão com a página **1.471 ms sem quadro** (sem tarefa longa) em volta do 1º toque; 0 que falharia no roteiro antigo |
| m2-d — CPU da página 6× mais lenta (CDP)                                                                                                                                 | 50      | 0 de 150        | `pointerup` → contou máx 56 ms; o `tap()` passa a voltar DEPOIS de a página tratar o toque (mediana 90 ms); 0 que falharia no roteiro antigo                                                                          |
| m3 — o PLAYER de verdade (build de produção, fixture `logic`), Edge novo: Toque para jogar → Novo jogo → 1º toque no jogo (Mochila do HUD) → Voltar → Lugar A → Aro (+1) | 50      | 0 de 300        | medianas (do toque à reação): 174 ms (máx 545) · 66 · **33 (máx 66)** · 31 · 33 · 30 (máx 40)                                                                                                                         |
| m4 — a página PARADA 300 ms logo depois de o `tap()` voltar (o roteiro antigo × o novo)                                                                                  | 30      | 0               | o jogo conta em 1–2 quadros: o quadro vem antes da parada; os dois roteiros passaram                                                                                                                                  |

O arquivo `test/e2e-logic.test.ts` inteiro em laço (Edge novo por rodada, sem a carga do portão; a maior parte das
rodadas ainda com o roteiro antigo): 50/50 verdes — o vermelho de ~1 em 7 só apareceu no portão GLOBAL (W13).
Brutos: `local/.cache/w16/C/m{1,2,3,4}-*.json` e `analyze-m2.mjs`.

Item 2: um pedido a mais por slide que usa o módulo enquanto a carga falha (sem internet: `Failed to fetch` em ms);
a carga boa continua 1× por módulo.

### Testes

- `test/dom-w16-scripts.test.ts` (NOVO, 5, happy-dom): ainda sem internet o 2º slide pede de NOVO e mostra o cartão
  DELE; a internet volta depois do 1º cartão → o 2º JOGA (sem cartão); dentro da MESMA entrada 1 pedido, a entrada
  seguinte do mesmo slide pede de novo; carga boa continua 1× por módulo; `reloadScripts` no meio de uma carga que
  falha depois não marca a carga NOVA. A/B: sem o `forgetScriptFailures` no `enter`, 3 vermelhos; sem a guarda "só a
  carga em uso", 1.
- `test/e2e-logic.test.ts` (runtime-e2e, Edge): o (d) e o (h) com as esperas acima. O arquivo inteiro 20× seguidas
  (Edge novo por rodada) com 8 processos queimando CPU ALÉM das outras 3 tarefas: os toques do (d) e do (h) **20/20**
  verdes; 3 rodadas vermelhas no relógio de PAREDE do QTE do (h) (`:541`: 5,6 s, 6,3 s e 23,8 s para um QTE de 3 s,
  com o tempo de JOGO certo, 3.002–3.015 ms) — a máquina sem CPU, não o toque; a asserção da L02 fica (mede
  justamente o relógio real; no portão GLOBAL o grupo do Edge roda depois do resto, 1 arquivo por vez).
- Portão `runtime` (runtime + runtime-e2e no Edge; 22/10 16h29, 263 s, com as outras tarefas da W16 e a medida m2
  "CPU 6×" rodando): **OK** — 28 arquivos (27 + 1 pulado, o `e2e-f5` opt-in), 392 testes (387 + 5 pulados).

### Pendências

- **Android de verdade** (manual, `docs/TESTE_COM_PESSOAS.md` §9.4, 3): o "+1" do placar no 1º toque continua a
  conferir no aparelho — no emulado está explicado e medido (acima).
- O relógio de PAREDE do QTE do (h) (`e2e-logic.test.ts:541`, < 4 s) fica vermelho com a máquina sem CPU (3 de 20
  com 8 queimadores sintéticos) — fora do toque; não mexido (a asserção é a medida). Se aparecer no portão GLOBAL, o
  `[L02] (h) QTE` do log diz se foi carga (o tempo de JOGO certo e só o de parede alto).

### Pedidos

Ao arquiteto (dono de `docs/`): riscar no `docs/TESTE_COM_PESSOAS.md` os dois "conhecidos" resolvidos aqui — texto
proposto em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W16 — tarefa C". Este trecho segue o estilo do arquivo (o
arquivo não passa pelo `prettier --write` — W15).

### Fechamento da W16 (arquiteto de plantão; 23/10/2026)

- A linha "m2 — idem com 10 processos queimando CPU" do Medido (acima, observação "—"): 1 dos 60 primeiros toques
  chegou à janela e ao alvo em ~28 ms e o jogo contou **293 ms** depois do `tap()` — o roteiro antigo (150 ms fixos)
  teria falhado ali: é a reprodução direta do mecanismo (verificador da C, achado 2;
  `local/.cache/w16/C/m2-fresh-carga10-*.json`, o toque 50).
- Consequência do `forgetScriptFailures` fora deste pacote (verificador da C, achado 1): a prévia do EDITOR refazia o
  POST de empacotamento de um script com erro a cada entrada de slide. Tratado no carregador da prévia
  (`editor/src/code/live.ts`: a recusa do empacotador fica guardada pela impressão digital dos scripts — o mesmo erro,
  sem outro POST; script mudado ou falha da rota pede de novo) — `editor/CONTRACT.md`, "W16 — fechamento". O runtime
  não mudou.
- Os pedidos desta seção — situação em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W16 — tarefa C" (APLICADOS).

## W17 — conserto do grupo player: caça a bugs pelo uso real (dono de player/runtime/render/modules nesta onda, 23/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W17 — conserto do grupo player". Achados (privado, com a evidência dos
verificadores): `local/.cache/w17/CONFIRM.{erick,amigo,jogador,codigo}.json`; trabalho e A/B: `local/.cache/w17/FIX/`.
O lado do player: `player/CONTRACT.md`, W17; o do render: `render/CONTRACT.md`, W17. Nenhum save, perfil ou versão do
formato mudou; nenhuma linha de `packages/format` mudou (as regras novas que o FORMATO ainda não diz estão em Pedidos).

### Feito (achado a achado)

1. **erick-01 (blocker) — o minigame num slide de FALA era pulado por UM toque.** `dom/game-runtime.ts`:
   `SlideRun.moduleBusy` (módulo/cartão do slide EM ANDAMENTO — da carga do script ou do cartão na tela até o
   resultado, as ações dele inclusive no módulo do próprio slide) e `moduleBlocks(run)`. Com ele, o toque fora de
   objeto (`onClick` com `object === null`, inclusive o avanço por clique fora do quiosque), o `confirm` (Enter, o
   botão "Fogo" da tela — `ctx.controls({ confirm })` — que ATIRAR levava ao slide seguinte), o pular (`onSkip`), o
   `Game.advance()` da F5 e o `lineComplete` (o Auto da P02) não rodam o pipeline do toque: só o RESULTADO do módulo
   navega (FORMATO §5.5). O minigame continua recebendo a entrada (`ctx.input`). Vale também para o cartão
   Vencer/Perder/Pular (modo história) e para o módulo começado por ação (`startModule`/`challenge`). Depois que o
   módulo termina SEM navegar, o toque volta a avançar a fala.
2. **erick-06 (major) — o ícone do áudio "ocultar quando parado" no editor.** O render só esconde no modo `player`
   (`render/CONTRACT.md`, W17); a CAPTURA do jogo parado (`Game.still`, o `?still=` da fidelidade) continua mostrando o
   slide como na apresentação: o `still` esconde a pintura dessas mídias por conta própria.
3. **AMIGO-01 (blocker) — game over decidido no "Ao entrar" prendia o jogador.** Duas regras, no runtime:
   - **o autosave é GRAVADO quando a entrada ASSENTA** (`settleEntry`: o `onEnter` e as Regras da entrada terminaram
     sem sair do slide — o jogador ganhou o controle ali). O instantâneo continua o da ENTRADA (calculado no
     `commitEntry`, `SlideRun.entryAutosave`); só a gravação espera. O slide que navega na hora pelo "Ao entrar" (o
     "se… senão ir para" da receita §7.1 do COMO_USAR) nunca vira o "Continuar"/`load latest`; o destino jogável grava
     o dele. Antes, o automático do slide da decisão (tirado ANTES do `onEnter`) fazia o "Continuar" e o "O último
     save" rodarem a mesma decisão de novo;
   - **o checkpoint de uma cadeia que leva direto à derrota sai**: `chainCheckpoint` = o checkpoint de quando o jogo
     SAIU do último slide que assentou (ou o do estado novo — carregar, `retry`, Novo jogo); entrar num slide `system`
     (a tela de derrota desenhada) ou via `gameOver` (com slide, ou o fim de jogo NATIVO) a partir de uma entrada que
     não assentou desfaz o `state.checkpoint` para ele (`revertDoomedCheckpoint`, com nota no log). O checkpoint que o
     componente põe no "Ao entrar" do 1º slide da cena — o próprio slide da decisão — levava o "Tentar de novo" de
     volta à decisão, para sempre. A derrota por um TOQUE do jogador num slide que assentou mantém o checkpoint dele
     (pode escolher de novo).
     Resultado nas 3 variantes do achado: "Tentar de novo" (×3), "O último save" e "Continuar" (também depois de
     recarregar) voltam ao último ponto JOGÁVEL antes da decisão (o checkpoint de antes, ou o automático do slide
     anterior). O que ainda falta para "ter saída" — o editor/Verificar avisar a combinação — é de outros donos (Pedidos).
4. **J01 (major) — save num slide apagado sem redirecionamento recomeçava o jogo.** `core/save.ts`, passo 6: o último
   slide do HISTÓRICO salvo (já sem os que não existem mais) do MESMO capítulo; sem nenhum, o início do capítulo (como
   antes). O `onEnter` roda (entrada nova — a regra do passo 6 de sempre; um slide-roteador também decide de novo).
   `RestoredSave.relocated` (aditivo) e o jogo AVISA (toast `SAVE_RELOCATED_TEXT`); o automático passa a ser esse
   ponto, não o começo do jogo.
5. **J04 (minor) — "Sair" do menu do SUB depois de voltar de um episódio.** `core/state.ts` `enterSlide`: o `endShow`
   que ENTRA no `returnTo` o apaga (o jogador saiu daquele capítulo); o `endShow` seguinte vai ao título.
6. **J05 (minor) — a música "tocar entre slides" depois de Carregar/Continuar.** `restoreCarry` (sem mudar o
   `SaveData`): pelo histórico salvo, o slide k entradas atrás (mesmo capítulo, até `RUNTIME_CONFIG.carryRestoreLookback`
   = 24) com áudio em REPETIÇÃO (`loop`) que ele toca SOZINHO (`playFrom`/`play` na sequência principal da timeline ou
   `media play` no "Ao entrar") e `playAcrossSlides − 1 ≥ k` volta pelo canal carry, do começo do recorte, com o que
   falta (N − 1 − k entradas). Só no carregar de verdade (não no "voltar fala" da F5). Efeito curto (sem `loop`), o
   que dependia de um botão e o que já teria acabado não voltam.
7. **J07 (minor) — "Pular minigames" ligado no meio do minigame.** `storyModeNow` (no `resume` — o Continuar da
   pausa; sair dela por uma navegação não conta): ao voltar da pausa com a preferência ligada, o minigame em
   andamento é descartado (`SlideRun.toCard`) e o cartão Vencer/Perder/Pular aparece no lugar, com os destinos do
   slide (no módulo do slide e no começado por ação).
8. **codigo-02 (minor) — o save do "Atualizar".** `Game.save(slot, { current?: boolean })` (aditivo, `dom/game.ts`):
   `current` grava o estado de AGORA também no slot do autosave (`onEnterApplied: true` — carregar não roda o
   `onEnter` de novo, como o save manual carregado, FORMATO §10.1 "depois de carregar") e cancela o automático que
   esperava (o de antes não sobrescreve este). O player passa `current` no botão (`player/CONTRACT.md`, W17).
9. **codigo-03 (major) — variável com o TIPO trocado entre versões.** `core/save.ts`, passo 4 (`conformToType`): o
   valor salvo vai para o tipo declarado HOJE — `"30"` → 30 (vírgula decimal aceita), 120 → `"120"`, booleano ↔
   número/texto (`"sim"`/`"não"`, `"true"`/`"false"`), lista → texto (`"A, B"`); o que não converte volta ao
   `initial`, com nota. Vale para o checkpoint guardado e, pelo mesmo `restoreSave`, para a troca de versão no meio
   da partida (`adoptVersionState`).
10. **codigo-07 (minor) — o "Voltar ao último slide visto" preso depois de um slide apagado.** `core/save.ts`, passo 5:
    o histórico sem a MESMA entrada repetida em seguida (`withoutRepeats` — o redirecionamento junta vizinhos) e os
    visitados sem duplicatas (também os do checkpoint).
11. **codigo-08 (minor) — a troca de versão disparava a Regra por uma variável RENOMEADA.** `core/logic.ts`
    `LogicSession.rebaseline()` (linha de base de todas as regras sem ser uma entrada) chamado no `adoptProject`: a
    adoção segue as regras do carregar, e carregar não dispara.

### Decisões (com o motivo)

- **erick-01 no runtime, não no editor**: o slide de fala com minigame é legítimo (o "Novo Slide" de uma fala nasce
  `tapAnywhere`) e o mesmo pulo acontecia no site publicado e no Jogar no Celular; consertar só o "Usar neste slide"
  deixaria os projetos já gravados assim. A regra é a do §5.5 ("o módulo termina com um resultado"): enquanto ele
  roda, o toque é dele.
- **AMIGO-01: gravar o autosave no "assentar", não mudar o instantâneo**: o automático continua o instantâneo de
  ENTRADA (o `onEnter` roda uma vez ao continuar — nada duplica); muda só QUANDO ele vale. Custo: o slide com
  `onEnter` que espera (mensagem modal, `wait`) grava o automático quando a espera termina; fechar o jogo no meio dela
  deixa o "Continuar" no slide anterior (coerente: o estado volta à entrada dele). Só a derrota (`system`/`gameOver`)
  desfaz o checkpoint — um "Ao entrar" que leva a um minigame (o checkpoint antes da batalha) continua valendo.
- **J01: `onEnter` roda no slide do histórico** (como já rodava no início do capítulo): pular deixaria preso um slide
  que decide pelo "Ao entrar"; o custo é repetir um "Ao entrar" aditivo daquele slide (raro: só com slide apagado sem
  redirecionamento — Reimportar, edição à mão). O mesmo capítulo: o histórico de OUTRO capítulo (o menu do launcher)
  não é "perto de onde parou".
- **J05: reconstruir, não gravar** (o verificador sugeriu os dois): gravar o carry no save mudaria o `SaveData` (formato
  congelado); pelo histórico salvo dá a mesma música sem mudar nada. Recomeça do começo do recorte (a posição não é
  conhecida) — "a mesma música", não o mesmo segundo.
- **J07: trocar pelo cartão** (e não só avisar na tela): é a mesma coisa que o jogador teria entrando no slide com a
  opção ligada; o resultado do cartão roda os destinos do slide.
- **codigo-03: converter o que tem sentido** (o verificador pedia "converte ou volta ao initial"): perder o valor do
  jogador só quando não há conversão honesta.

### Testes

- `test/dom-w17.test.ts` (NOVO, 23, happy-dom, o jogo de verdade): erick-01 (6), AMIGO-01 (6), J01, J04, J05 (3), J07
  (2), codigo-02, codigo-03 e codigo-07 no jogo, codigo-08. A/B contra o código de ANTES (`ab-head.mjs`, os 6 arquivos
  do runtime pelo HEAD): **18 vermelhos**, 5 verdes (os controles: o toque volta a avançar depois do módulo terminar,
  a derrota por toque mantém o checkpoint, o "Ao entrar" que passa, a música que dependia de botão, pausar sem mudar a
  preferência).
- `test/core-w17.test.ts` (NOVO, 10): J01 (3), codigo-03 (3), codigo-07 (2), J04 (2). A/B: **7 vermelhos**, 3 verdes
  (controles).
- Atualizados (a expectativa era o comportamento do achado): `test/core-save.test.ts` (o r2 — slide apagado — agora
  "último slide visto"; é também o início do capítulo ali) e `test/dom-f7-version.test.ts` (o histórico depois do
  redirecionamento: `[s1, s3, s4]`, não `[s1, s3, s3, s4]`).
- Suíte `runtime` (sem o Edge): 28 arquivos, 415 testes verdes.
- Portão `runtime` (runtime + runtime-e2e no Edge; 23/10 ~13h, 42 s, com os outros grupos da W17 trabalhando): **OK** —
  30 arquivos (29 + 1 pulado, o `e2e-f5` opt-in), 425 testes (420 + 5 pulados).

### Pendências

- **Saves já presos** (feitos ANTES deste conserto no slide da decisão): o "Continuar" deles ainda cai na derrota uma
  vez — o automático novo só passa a valer no próximo slide jogável. Os jogos não estão publicados para jogadores
  ainda; registrado.
- O "voltar fala" da F5 continua parando a música "tocar entre slides" (regra de sempre; fora do achado).

### Pedidos

Ao arquiteto (dono de `docs/` e do formato) — texto proposto em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W17 —
conserto do grupo player": FORMATO §10.1 (autosave gravado no "assentar"; a derrota decidida no "Ao entrar" desfaz o
checkpoint da cadeia), §10.4 (slide inexistente → último do histórico do capítulo; tipo conformado; histórico sem
repetição), §6/`MediaSpec.playAcrossSlides` (o carregar reconstrói o carry pelo histórico) e §5.1/§5.5 (o toque em
qualquer lugar não avança com o módulo do slide em andamento).

## W17 — fechamento (arquiteto de plantão; 23/10/2026)

- **codigo-06 (pedido 3 do grupo editor, lado do runtime)**: `dom/game-runtime.ts` (`moduleEnv`, `vars.set`) — o
  SCRIPT (minigame de script ou "Executar macro:") que grava uma variável NÃO declarada avisa no registro do jogo
  (`warn`, 1× por script e nome, com o arquivo do script como origem — o painel F2 e o Console do editor): "script
  scripts/heli.ts: vars.set("Recorde") — a variável não está declarada (Jogo › Variáveis): o valor vale nesta partida,
  mas some ao carregar um save". O valor continua valendo na partida (como antes). Os módulos da ENGINE guardam o estado
  deles sem aviso (os 3 jogos não mudam).
- **J01 (achado menor do verificador do grupo player)**: o aviso do save relocado fica `RUNTIME_CONFIG.relocatedNoticeMs`
  (6 s, NOVO em `core/config.ts`) na tela — o toast padrão (2,5 s) deixava ~1,2 s sobre o slide.
- **FORMATO**: as emendas pedidas pelo grupo player foram aplicadas (§5.1, §5.5, §6, §10.1, §10.4 — `docs/FORMATO.md`)
  e o comentário de `MediaSpec.playAcrossSlides` (`format/src/types/objects.ts`).

**Testes:** NOVO `test/dom-w17-close.test.ts` (3: o aviso do `vars.set` com a origem; só declaradas = nada; o J01 com 6
s). A/B (troca de trecho, `local/.cache/w17/CLOSE/ab/`): sem o aviso 1 de 2 vermelho (o outro é o controle); sem a
duração, 1 de 1.

## W18 — conserto do grupo player: 2ª caça a bugs pelo uso real (dono de player/runtime/render/modules nesta onda, 23/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W18 — conserto do grupo player"; o lado do player: `player/CONTRACT.md`,
W18. Nenhum save, perfil ou versão do formato mudou; nenhuma linha de `packages/format` nem dos barris.

### Feito

1. **celular-01 (major) — o app saía da frente com o capítulo carregando e o jogo começava rodando escondido.** O
   `start` saindo do PARADO espera as tabelas (`loadTables`) ANTES de deixar de estar parado, e o `pause()` com o jogo
   parado não faz nada: o pedido do segundo plano (e o ❚❚, e o Voltar do Android) se perdia; o 1º slide entrava andando,
   com o áudio tocando em segundo plano. Agora (`dom/game-runtime.ts`): da entrada do `start` até ele navegar
   (`startingFromHalt`), o `pause()` GUARDA o pedido (`pauseOnStart`) e o `start` o aplica logo depois de começar a
   navegação — a pausa nativa abre sem slide e o 1º slide entra CONGELADO por baixo dela (o caminho de sempre da pausa
   durante o carregamento); o `resume()` na janela desfaz o pedido; o `halt` também. O jogo parado de verdade (título,
   sem `start`) continua ignorando a pausa.
2. **celular-03 (lado do runtime) — `Game.hudView` (aditivo)**: a visão do HUD do capítulo NA TELA (montado e visível
   no slide atual), ou `null`; o player tira o ❚❚ (e o menu rápido) de cima dos botões dela.
3. **MAL-02 (minor) — código de save sem teto de tamanho.** `core/save.ts` `decodeSaveCode`: recusa o código acima de
   `RUNTIME_CONFIG.saveCodeMaxChars` (6.000.000 — cabe o JSON máximo mesmo sem compressão) antes de qualquer conta; o
   base64 vai direto para um `Uint8Array` (por tabela); o inflate é em passos de 1 KB (`Inflate` do fflate, ≤ ~1 MB de
   saída por passo) e PARA ao passar de `RUNTIME_CONFIG.saveMaxBytes` (4 MiB de JSON — um save de verdade tem dezenas de
   KB) com `FormatError('Código de save grande demais')`; fluxo incompleto = "corrompido", como antes. Medido no Node
   (`local/.cache/w18/FIX/player/mal02-measure.json`): os códigos de 68 KB, 273 KB e 1,4 MB (que inflariam 50 MB,
   200 MB e 1 GB) são recusados com +1 a +22 MB de memória (antes +109, +399 e ~+1.196 MB) em 50–400 ms (máquina
   ocupada; antes 0,5 s, 1,6–2,1 s e 10,7 s).

### Testes

- `test/core-w18.test.ts` (NOVO, 5): as bombas de 50 e 200 MB (recusa < 400 ms), o código acima do teto, o save de
  verdade indo e voltando (com quebra de linha no meio; cortado/vazio = corrompido) e um save de 2 MB de JSON que
  comprime mal passando pelo teto.
- `test/dom-w18.test.ts` (NOVO, 4): a pausa pedida na janela da tabela lenta vale (o 1º slide entra pausado, o
  auto-avanço não roda em 3 s, o Continuar segue); controle (sem pedido o jogo anda; o Continuar na janela desfaz); a
  pausa no jogo parado de verdade continua sem efeito; `hudView` (o HUD visível; `null` no slide `hud: 'hide'` e antes
  de começar).
- A/B contra o HEAD (`save.ts`, `config.ts`, `game-runtime.ts`, `game.ts`; `local/.cache/w18/FIX/player/ab-runtime.txt`):
  `core-w18` 4 de 5 vermelhos (2 deles porque o teto nem existia no `RUNTIME_CONFIG`), `dom-w18` 2 de 4 (os 2 verdes
  são os controles).
- Portão `runtime` (runtime + runtime-e2e no Edge; 23/10 ~19h55, 108 s): **OK** — 33 arquivos (32 + 1 pulado), 437
  testes (432 + 5 pulados); typecheck (2 configurações) e o Prettier dos caminhos desta tarefa.

### Correção final (23/10/2026 — verificação `needs_fixes` do grupo; o resto em `player/CONTRACT.md`, W18)

- **Só teste.** `test/core-w18.test.ts`: os tetos de relógio (400 ms) quebravam com a máquina cheia (677 ms no portão
  do player com os outros grupos). Agora a prova é de comportamento: o `Inflate` do fflate de verdade, CONTADO
  (`vi.mock('fflate')`) — as bombas de 50 e 200 MB são recusadas com o inflado entregue entre `saveMaxBytes` e
  `saveMaxBytes` + 2 MiB (para logo depois do teto) e o código acima do teto com 0 inflado; um teto de 3 s fica só
  contra travar. Nenhuma linha de `src/` mudou nesta correção. Contra o HEAD (sem o MAL-02): **4 de 5 vermelhos** (o
  verde é o controle). Portão `runtime` (runtime + runtime-e2e no Edge): **OK** — 33 arquivos (32 + 1 pulado), 437
  testes (432 + 5 pulados), 199 s.

## W18 — fechamento (arquiteto de plantão; 23/10/2026)

- **celular-06, o caso do MINIGAME (pedido 1 do grupo pipeline, que ficou ABERTO no conserto e na correção final)**:
  `dom/game-runtime.ts` — NOVO `syncAdvanceSlots(run)` (+ `SlideRun.advanceHeld`): o ▶ das vagas `advance` do layout
  (`run.resolved.layout.slots`) SOME enquanto o minigame/cartão do slide segura o toque (`moduleBlocks`; e, da montagem
  ao começo do relógio, o slide que vai começar um — o ▶ não pisca na transição) e VOLTA quando ele termina sem navegar
  (o toque volta a avançar — W17), só onde tocar avança pela regra EFETIVA (`tapAdvances(run.slide,
this.project.player)` do formato; o resolvido já o esconde onde não avança), com a visibilidade que o mundo der
  (`effectiveOverrideOf`). O ▶ com clique próprio é botão e fica; a sobreposição de pausa e o HUD não entram; o ▶
  segurado não entra no Morph (`visibleIn`). Chamado a cada quadro (barato: só compara o estado) e na montagem.
- **Testes:** NOVO `test/dom-w18-close.test.ts` (6, fixture `vn` com o ▶ sem clique próprio como a Caixa padrão): o ▶
  escondido com o minigame rodando (depois do fim do texto) e o toque não avança; o minigame vence SEM destino → o ▶
  volta e o toque avança; o resultado que navega leva ao destino; controles (fala sem minigame; ▶-botão; "Tocar na
  tela avança a fala" desmarcado). A/B (troca de trecho, `local/.cache/w18/CLOSE/ab/ab.json`): **2 de 6 vermelhos**
  sem o conserto (os 4 verdes são controles). NOVO `test/e2e-w18-text.test.ts` (runtime-e2e, Edge; página
  `test/e2e-w18-text/`): o render de PRODUÇÃO mede o glifo do marcador com recuo deslocado (na margem da área de texto,
  o texto 27 px depois) e o texto DIVIDIDO (`textParts`) sem mover nenhum glifo — **2 de 2 vermelhos** sem o
  `text-indent:0` do render (`render/CONTRACT.md`, W18 — fechamento).
- **No Edge** (build de PRODUÇÃO do player, Android emulado 640×360 com toque, cópia do `celtest` do confirmador —
  `local/.cache/w18/CLOSE/edge/c06close.mjs`): slide do minigame `tiro`, ▶ invisível (antes: visível em 584,312 e o
  toque nele não fazia nada — o player da correção final do pipeline como controle); fala comum: ▶ visível e o toque
  avança; Escolha e "Tocar na tela avança a fala" desmarcado: ▶ some; 0 erro de página/HTTP.

## W19 — rename "Novelo" → "VNbobo" (arquiteto do rename; 24/10/2026)

Decisão #23 do Erick. Codemod em todo o repositório (escopo `@vnbobo/*`, textos, identificadores, rotas, variáveis) com
os identificadores PERSISTIDOS protegidos; inventário completo e motivos em `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".
Neste pacote: `RUNTIME_CONFIG.storagePrefix` continua `novelo` (o banco e as chaves dos saves e do perfil nos sites
já publicados) e a semente do RNG continua `createRng('novelo')` (mudar mudaria a sorte das partidas); o resto é nome.

## W19 — conserto do grupo player: 3ª caça a bugs (dono de player/runtime/render/modules nesta onda, 24/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W19 — conserto do grupo player"; o lado do player: `player/CONTRACT.md`,
W19; o do render: `render/CONTRACT.md`, W19. Nenhum save, perfil ou versão do formato mudou; nenhuma linha de
`packages/format` nem dos barris (`src/index.ts`). Evidência e medidas (privadas): `local/.cache/w19/FIX/player/`.

### Feito

1. **PPTX-01 (blocker) — animações "Ao Clicar" de um PowerPoint COMUM (não quiosque) nunca tocavam.** Fora do quiosque
   (`player.kiosk` falso, o que o importador grava para um `.pptx` sem `p:kiosk`) com `Advance.onClick`, o toque fora de
   objeto ia direto a `sequentialRequest('next')`: o 1º toque trocava de slide e o conteúdo "Ao Clicar" (o início
   PADRÃO de toda animação do PowerPoint) nunca aparecia — também no F5 do editor. Agora: NOVO
   `SlideClock.clickStep(t)` (`core/timeline.ts`) — dispara o próximo grupo `click` pendente da sequência principal como
   um PASSO novo (os `auto` encadeados vêm junto; com `afterMs`, a espera conta do clique), completando antes o que
   ainda roda (o clique do PowerPoint leva o efeito em andamento ao fim e começa o próximo); `false` sem pendente. O
   `onClick(null)` do runtime (`dom/game-runtime.ts`) chama-o antes de navegar: cada toque mostra o próximo grupo e só
   sem grupo pendente o toque troca de slide (com o "Só deixar avançar quando…" valendo, como antes). O quiosque não
   muda (o toque fora de objeto continua sem efeito) nem o slide `tapAnywhere` (o toque nunca dispara grupo `click` —
   FORMATO §5.1).
2. **PPTX-02 (major) — a música "Tocar entre slides" se empilhava.** Cada volta ao slide que a inicia (o "Fim" que
   volta ao 1, "Jogar de novo") tocava outra cópia por cima da que seguia no canal carry: 1 → 2 → 3 → 4 cópias, sem
   como parar. Agora o carry tem UMA cópia por mídia: `CarryOptions.key` (aditivo; o jogo passa o asset — em
   `carryMedia` e no `carryFromSave` do J05) e `stopCarry(key?)` (aditivo) em `dom/audio.ts`; `carry()` com uma chave
   que já está lá para a antiga na hora; e `playMedia` (todo começo de mídia de slide: timeline, "Ao entrar", botão)
   para a cópia do carry com o MESMO arquivo — a do slide começa no lugar dela, como no PowerPoint (voltar ao slide
   reinicia a mídia; nunca duas cópias). Só a mídia do slide de BAIXO faz isso: a da pausa sobreposta some com a pausa e
   não pode calar a música que segue no carry. Sem chave, o carry é o de antes.
3. **REG3-02 (minor), lado do runtime — o ▶ prometia o toque com o "Só deixar avançar quando…" falso.**
   `syncAdvanceSlots` (W18) também segura o ▶ das vagas `advance` enquanto `Advance.when` é FALSA (NOVO
   `advanceWhenHolds`: avalia a condição no contexto do PRÓPRIO slide, a cada quadro, só em slide com vaga `advance` e
   condição; vale da montagem — o ▶ não pisca na transição; condição que falha ao avaliar não segura). O ▶ some e volta
   quando a condição valer (com a visibilidade que o mundo der); o ▶ com clique próprio é botão e fica. O lado do player
   (o toque segurado faz os botões `ui` pulsarem) está em `player/CONTRACT.md`, W19.
4. **SES-01 (major) — os sons do "Tocar som…" ficavam decodificados para sempre.** `dom/audio.ts`: o cache dos sons
   (`sfx()` — a ação `sound`, o `sfx` dos scripts e minigames) guardava cada URL decodificada (AudioBuffer float a 48
   kHz: ~1,8 MB por som mono de 10 s) até o `destroy()`, e o motor vive a sessão inteira (sair para o título não
   liberava nada). Agora: cache em ordem de USO com TETO em bytes decodificados (NOVO `RUNTIME_CONFIG.sfxCacheBytes` =
   16 MiB; `AudioEngineOptions.sfxCacheBytes` aditivo para testes) — passando do teto saem os usados há mais tempo,
   depois de tocar (a fonte que ainda toca segura o buffer dela; um som maior que o teto toca e não fica); a
   decodificação que falha não conta; a fonte que acabou desliga o grafo dela. NOVO `releaseSounds()` (aditivo,
   opcional na interface) esvazia o cache: o jogo chama no `halt` (título, capítulos, carregar), no fim do capítulo
   que volta ao título, na falha do `start` e no `destroy`. NOVO `soundCacheBytes` (diagnóstico).

### Decisões (com o motivo)

- **PPTX-01, clique no MEIO de um efeito**: completa e dispara o próximo (PowerPoint). Sem grupo pendente, o clique
  troca de slide mesmo com o último efeito rodando (o comportamento de antes desse caso — só o pendente mudou).
- **PPTX-01, só o clique genérico**: o teclado (`confirm`) num slide `onClick` fora do quiosque continua indo para o
  `input.confirm` (regra de sempre); o PowerPoint avança com espaço/setas — fica em Pendências.
- **PPTX-02, identidade = o ASSET** (não o ID do objeto): é a regra que o J05 já usa para reconstruir o carry ("a
  ocorrência mais recente de cada arquivo decide"); cobre também o MESMO arquivo copiado em outro slide (antes duas
  cópias da mesma música tocavam juntas). A cópia que PARA é a antiga (a do slide começa do início: o "reiniciar" do
  PowerPoint); a do slide só para a antiga quando ela mesma começa (mídia "ao clicar" não silencia a música antes).
- **SES-01, teto de 16 MiB** (não por contagem): cabe ~40 s de voz mono ou ~80 efeitos estéreo de 0,5 s (um minigame
  inteiro) — o que um minigame repete fica (é o usado mais recentemente); a voz de cada fala (usada uma vez) sai. O
  esvaziar no título é o "voltar ao título devolve a memória" do achado.
- **REG3-02 pelo runtime** (não pelo formato): `tapAdvances` (formato) e o resolvido não olham `advance.when` de
  propósito (muda durante o jogo); a hora é do runtime, como o minigame da W18.

### Medido (24/10/2026; Edge 141, build de PRODUÇÃO pelo `buildSite`, Android emulado 800×360 com toque)

- **SES-01** (o roteiro do achado, `local/.cache/w19/FIX/player/sfx.mjs`, projeto SINTÉTICO de 100 falas com "Tocar
  som…" de um som DIFERENTE de 10 s, CPU 4×, um toque a cada 2,5 s, GC forçado antes de cada medida): memória privada
  do renderizador com 0/20/40/60/80/100 falas e no título depois de 60 s — **antes** 53 → 100 → 134 → 181 → 221 → 257
  MB e **257 MB** no título (100 AudioBuffer vivos = 183 MB); **depois** 54 → 78 → 73 → 82 → 85 → 80 MB e **74 MB** no
  título (8 buffers vivos = 14,6 MB durante o jogo; **0** no título). `out/sfx-sfxtest-before/` e `out/sfx-sfxtest/`.
  Controle (as 100 falas tocam o MESMO som; depois do conserto): 53 → 52 → 52 → 52 → 52 MB até 80 falas, 1 buffer
  (a rodada parou aí — o Edge foi fechado por fora às 09h57, junto com o portão do player; os 5 pontos bastam: igual ao
  controle da confirmação, 54 → 52 MB).
- **PPTX-01 / PPTX-02** (o projeto SINTÉTICO "A Ilha do Farol" da lente pptx, importado pelo editor na confirmação —
  cópia em `local/.cache/w19/FIX/player/projects/`; o site de ANTES é o zip publicado pela confirmação;
  `pptx-check.mjs`): slide 4 "Como jogar" (`cap1.s259`, 2 parágrafos com Esmaecer "Ao Clicar") — **antes** o 1º toque
  foi ao `cap1.s262`; **depois** o 1º e o 2º toque mostram cada parágrafo (texto visível 703 → 777 → 883 caracteres) e
  o 3º vai ao `cap1.s262`. Slide 49 (`cap1.s304`) — **antes** o 1º toque foi ao `cap1.s305` com o corpo invisível;
  **depois** 3 toques no slide e o 4º vai ao `cap1.s305` (o corpo inteiro aparece no 1º toque: no XML sintético desse
  slide os 3 efeitos animam o objeto INTEIRO — o `flyLeft` do gerador não passa o parágrafo aos comportamentos —, que é o
  que o PowerPoint faria com ele). Música: cópias tocando em "menu → Créditos → Fim → slide 1" ×2 e "Jogar de novo" —
  **antes** 0 → 1 → 1 → 2 → 2 → 2 → 3 (a 1ª parada em 0 porque o toque no ícone do PPTX-11 a pausara), **depois** 1 nas
  7 paradas (e no início). 0 erro de página.
- **REG3-02** (cópia do projeto do confirmador, "Novela visual" com o slide 2 em `visited("cap1.s5")`;
  `reg-check.mjs`): **antes** o ▶ `layout:fala/4` visível em 664,312 20×17 na fala presa; **depois** `hidden`; os 4
  toques (2 no lugar do ▶, 2 no palco) continuam sem avançar, como pede a condição.

### Testes

- NOVO `test/core-w19.test.ts` (5): `clickStep` mostra um grupo por clique e devolve `false` sem pendente; o clique no
  meio de um efeito o completa e começa o próximo; os `auto` encadeados vêm junto; com `afterMs` a espera conta do
  clique; o slide que já saiu não dispara nada. **5 de 5 vermelhos** sem o conserto (`clickStep` não existia).
- NOVO `test/dom-w19.test.ts` (15): PPTX-01 (3 toques mostram os parágrafos e o 4º troca; toque no meio da entrada;
  quiosque sem efeito — controle; o seguinte sem grupos troca no 1º toque); PPTX-02 (3 voltas ao slide 1 com UMA cópia
  tocando e carry 0; a pausa sobreposta com o MESMO arquivo não cala o carry; o motor com chave igual/diferente/sem
  chave); REG3-02 (o ▶ escondido com a condição falsa e de
  volta quando vale, o toque avançando só então; falsa de novo esconde; condição que falha não segura; controle sem
  condição); SES-01 (100 sons com teto de 3 → no máximo 3 no cache, o recente sem nova decodificação, o antigo
  decodificado de novo; LRU; som maior que o teto não fica; `releaseSounds`; a decodificação que falha não conta; o
  padrão de 16 MiB; o jogo esvazia o cache no `halt('title')`). **10 de 15 vermelhos** com os consertos desligados (os
  5 verdes são controles; o da pausa é a guarda do ajuste — vermelho com o "para a do carry" sem olhar de que slide é a
  mídia).
- Portão `runtime` (runtime + runtime-e2e no Edge; 24/10 ~10h10, 48 s): **OK** — 37 arquivos (36 + 1 pulado), 465
  testes (460 + 5 pulados); typecheck (2 configurações) e o Prettier dos caminhos desta tarefa. Typecheck dos
  consumidores (`editor`, `cli`, `modules`, `verify`, `render`) ok.

### Pendências

- O teclado (Enter/espaço — `confirm`) num slide `onClick` fora do quiosque continua indo para o `input.confirm` do
  slide (regra de sempre); o PowerPoint avança com espaço/setas. Pergunta ao Erick (pedido 6 em `docs/CONTRATO_MUDANCAS.md`).
- As vozes de falas anteriores continuam tocando por cima ao trocar de slide (até 3 fontes vivas no roteiro do
  SES-01): é o comportamento do PowerPoint ("Parar outros sons" existe) — fora do achado, registrado.

### Pedidos

Ao arquiteto (dono de `docs/` e do formato) — texto proposto em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W19 —
conserto do grupo player": FORMATO §5.1 e o comentário de `Advance.onClick` (o clique genérico fora do quiosque
dispara o próximo grupo `click`), §5.9.3 e os comentários de `Advance.when`/`tapAdvances` (o ▶ some em vez de
"pulsar"), §6 e `MediaSpec.hideWhenStopped`/`playAcrossSlides` (áudio nunca aparece no jogo; uma cópia por arquivo no
carry).

## W19 — fechamento (arquiteto de plantão; 24–25/10/2026)

- **Pedido 3 do conserto do grupo editor — o laço do "Continuar" no fim do jogo** (`dom/game-runtime.ts`): o plano
  `title` do `endShow` leva `finished` (o capítulo que terminou); NOVO `forgetFinishedAutosave(chapter)` apaga o
  autosave daquele capítulo (`auto:<cap>` — o pendente é descartado e o gravado, removido) ANTES do `halt` que leva à
  tela de título: o "Continuar" vai ao save mais recente que sobrar ou some (antes: Continuar → slide do fim → toque →
  título → Continuar…). Saves manuais, `quick` e automáticos de OUTROS capítulos ficam; sair ao título pela pausa
  (`halt`) não apaga nada; falha ao apagar = registrada e ignorada. Normativo: FORMATO §5.2 e §10.2. O formato do save
  não muda.
- **Testes:** NOVO `test/dom-w19-close.test.ts` (4). A/B **3 de 4** vermelhos sem o conserto (1 controle: sair ao
  título pela pausa). Edge (build de produção, Android 800×360 com toque — `local/.cache/w19/CLOSE/edge/fim.mjs`): antes
  a tela de título depois do fim tinha "Continuar" → `cap1.s5`; depois não tem, e "Novo jogo" → `cap1.s1`. O portão
  global pegou um teste que prendia o comportamento ANTIGO: `player/test/e2e-fixture.test.ts` (player-e2e, Edge)
  esperava o "Continuar" na tela de título depois do fim do fixture `minimal` — agora espera 0, o `auto:demo` apagado
  do IndexedDB real e o "Novo jogo".
- **Pergunta aberta ao Erick** (pedido 1 da correção final do editor): no fim do ÚLTIMO capítulo que não é o de
  `project.start`, o `endShow` vai ao slide 1 do jogo, sem a tela de título (`endShowDestination`, regra da F0).

## F8.S1 — extração mecânica do runtime (arquiteto da extração; 25/10/2026)

Plano: `docs/PLANO_F8.md` (F8.S1, §2.1 e §3) e `docs/F8_DESENHO.md` (§1 "Janela do S0 no runtime", §2, §5). **Sem
mudar comportamento**: nenhum teste de antes foi editado, nenhuma linha do formato nem dos barris (`src/index.ts`,
`src/core/index.ts`), nenhum save, perfil ou versão mudou. O lado do player está em `player/CONTRACT.md`, "F8.S1".
Evidência e medidas (privadas): `local/.cache/f8a/S1.impl/`.

### Mapa da extração (um dono por arquivo — PLANO_F8 §3; depois do S1, gancho novo = pedido ao arquiteto de plantão)

| Arquivo (novo)                                | O que mora nele (de onde veio)                                                                                                                                                                                                                                             | Sai pela API de antes?                             | Dono depois do S1                                        |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------- |
| `core/eval-functions.ts`                      | `GameEvalEnv`, `createEvalContext` (a tabela de funções do jogo — `game`/`trigger`), `createProfileEvalContext`, `plainTextOf` e os auxiliares de `table`/`visible`/`textOf` (de `actions.ts`); NOVO tipo `GameFn`; a tabela junta `passageFunctions(env)` de `passage.ts` | sim: `actions.ts` reexporta os 4 nomes             | S0 marco 1 (provedor `saves?`, `hasSave` inerte) → F8.04 |
| `core/expr-cache.ts` (fora da lista do plano) | caches de expressões e modelos (`evaluate`, `interpolateCached`) e `toJson`/`toExpr` (de `actions.ts`)                                                                                                                                                                     | interno                                            | arquiteto de plantão                                     |
| `core/menu.ts`                                | `runMenuAction` (o ramo `menu` do intérprete, de `actions.ts`), `menuEffect(menu, capabilities)` → `MenuEffect` (a decisão por menu de `game-runtime.ts#openMenu`), `MenuName`, `HostCapabilities`                                                                         | interno (`HostCapabilities` sai por `dom/game.ts`) | F8.04                                                    |
| `core/passage.ts` (vazio)                     | `passageFunctions(env)` (hoje `{}`), ganchos `onSlideEntered`/`onChoiceActivated`, `PassageContext`, `PassageHow`                                                                                                                                                          | interno                                            | S0 marco 1 (stubs inertes) → F8.14                       |
| `core/chapter-start.ts`                       | `startChapterState`, `continueChapterState`, `worldWithoutChapter` (de `state.ts`)                                                                                                                                                                                         | sim: `state.ts` reexporta os 2                     | F8.09                                                    |
| `core/end.ts`                                 | `endShowDestination` (de `state.ts`)                                                                                                                                                                                                                                       | sim: `state.ts` reexporta                          | F8.04                                                    |
| `core/effect-filter.ts` (vazio)               | `effectAllowed(effect, prefs)` (hoje `true`), `prefsSlide(slide, prefs)` (hoje o mesmo slide)                                                                                                                                                                              | interno                                            | F8.07                                                    |
| `core/sensitive.ts` (identidade)              | `sensitiveSlide(slide, prefs, profile)` (hoje o mesmo slide)                                                                                                                                                                                                               | interno                                            | F8.15                                                    |
| `dom/saves.ts`                                | `GameSaves` + `SavesHost`: `save`, `saveFromAction`, `entryAutosave`, `queueAutosave` (a espera entre autosaves), `writeSave`, `takePendingAutosave` (o `flush`), `forgetFinishedAutosave` (W19), `latest`/`read`/`list`, `menuSavePlace` (de `game-runtime.ts`)           | interno                                            | F8.06                                                    |
| `dom/revisit.ts`                              | `planStartChapter` (o ramo `startChapter` do plano de entrada, de `game-runtime.ts`) + `RevisitSession`/`ReplayState` (hoje sempre inativa)                                                                                                                                | `ReplayState` sai por `dom/game.ts`                | F8.09                                                    |
| `dom/effect-prefs.ts`                         | `reduceFlashes`, `transitionPrefs` (o "Reduzir flashes" que `runTransition` recebe, de `game-runtime.ts`)                                                                                                                                                                  | interno                                            | F8.07                                                    |

Modificados: `core/actions.ts` (reexportações + `ActionHost.openMenu(menu: MenuName)`), `core/state.ts` (reexportações),
`core/timeline.ts` (o filtro `opts.allow`), `dom/game-runtime.ts` (delegações + ganchos), `dom/game.ts` (tipos dos
ganchos). Donos deles depois do S1: `core/actions.ts` e `dom/game-runtime.ts` → arquiteto de plantão (S0 no marco 1);
`core/state.ts` → F8.14 (2a); `core/timeline.ts` → arquiteto de plantão.

### Ganchos (vazios hoje; cada um testado no lugar em que é chamado)

| Gancho                                                                                                       | Onde mora                                                                                      | Quem chama e quando                                                                                                                                           | Hoje                                                                           | Para                                           |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------- |
| `transformResolvedSlide(slide, prefs, profile)` = `sensitiveSlide(prefsSlide(slide, prefs), prefs, profile)` | `dom/game-runtime.ts` (exportado do arquivo, fora do barril)                                   | `loadResolved`: TODO slide resolvido (entrada, pausa desenhada, HUD, captura), com as preferências e o perfil do jogo                                         | o MESMO objeto                                                                 | F8.07 (`prefsSlide`), F8.15 (`sensitiveSlide`) |
| `effectAllowed(effect, prefs)`                                                                               | `core/effect-filter.ts`                                                                        | `prepareTimeline` → `compileTimeline(slide, parts, { allow })`, a cada slide, com as preferências de AGORA                                                    | `true`                                                                         | F8.07 (`Effect.intensity`)                     |
| `onSlideEntered(ctx, from, to, how)`                                                                         | `core/passage.ts`                                                                              | logo depois de `enterSlide` (histórico/visitados já registrados), ANTES do instantâneo de entrada, do autosave e do `onEnter`; `how = { via, fresh, loaded }` | nada                                                                           | F8.14                                          |
| `onChoiceActivated(ctx, slide, item)`                                                                        | `core/passage.ts`                                                                              | clique/toque num item de `Slide.choices` e `confirm` no selecionado, ANTES das ações do item (só com partida andando)                                         | nada                                                                           | F8.14                                          |
| `menuEffect(menu, capabilities)`                                                                             | `core/menu.ts`                                                                                 | `GameRuntime.openMenu` (toda ação `menu`, a pausa)                                                                                                            | `pause` → pausa; `title`/`chapters` → `halt`; o resto → evento `menu` por cima | F8.04 (`quit`, `backlog`)                      |
| `host.capabilities`                                                                                          | `GameOptions.host?: GameHost` (`{ capabilities: HostCapabilities }`; `HostCapabilities.quit?`) | o jogo passa a `menuEffect`; o player passa o MESMO objeto (`PlayerDeps.host`)                                                                                | `{}` (o site)                                                                  | F8.04, F8.10                                   |
| `replayState()`                                                                                              | `dom/revisit.ts` (`RevisitSession`); `Game.replayState?()`                                     | a tela de saves e toda gravação vão consultar (F8.06)                                                                                                         | `{ active: false }`                                                            | F8.09                                          |
| `passageFunctions(env)`                                                                                      | `core/passage.ts`                                                                              | `createEvalContext` junta à tabela                                                                                                                            | `{}` (paridade com `GAME_FUNCTIONS` intacta)                                   | S0 m1 → F8.14                                  |

Os ganchos do jogo que podem falhar (`onSlideEntered`, `onChoiceActivated`) rodam em `try/catch`: falha = registro
`warn` e o jogo segue (ação que falha em runtime: registrada e ignorada). Regra para quem implementar `prefsSlide` e
`sensitiveSlide`: o resolvido pode vir do CACHE da fonte de slides — devolva um objeto NOVO quando mudar algo (nunca
mute o recebido) e o MESMO quando nada mudar.

### API pública — só aditivos (saem pelo `export *` de `dom/game.ts` e `core/timeline.ts`; barris intactos)

- `compileTimeline(slide, parts, opts?)`: 3º parâmetro opcional `{ allow?: (effect) => boolean }` — falso = o efeito
  fica de fora (sem trilha; não conta no fim do grupo). Ausente = igual a antes.
- `GameOptions.host?: GameHost`; tipos `GameHost`, `HostCapabilities`, `ReplayState`; `Game.replayState?()` (OPCIONAL
  na interface: quem implementa `Game` fora daqui — dublês de teste — não quebra).
- `ActionHost.openMenu` passou a tipar o parâmetro como `MenuName` (= `MenuAction['menu']` do formato — o MESMO
  conjunto de antes; o valor novo de enum do S0 marco 1 chega aqui sem editar o runtime).
- Nada sumiu nem duplicou (teste `core-f8-s1`: o barril do núcleo reexporta as MESMAS funções; os módulos novos NÃO
  entram no barril).

### Decisões (com o motivo)

- **Hospedeiro por interface** (`SavesHost`, `StartChapterEnv`): os módulos extraídos recebem só o que usam, nunca o
  `GameRuntime` — o próximo dono vê o que pode tocar, e o teste de alcance fica possível.
- **`core/expr-cache.ts` (arquivo fora da lista do plano)**: o cache de expressões é usado pelo intérprete
  (`actions.ts`) E pela tabela de funções (`eval-functions.ts`); em qualquer um dos dois, criaria import circular. O
  cache continua UM só (mesmo limite de 4.096).
- **3 auxiliares privados copiados em `chapter-start.ts`** (`cloneJson`, `freshSeed`, `chapterDef` — idênticos aos
  de `state.ts`): exportá-los de `state.ts` mudaria a API pública (o barril faz `export *` dele).
- **`onScreen()` no `planStartChapter`**: o "há slide na tela" é lido DEPOIS das leituras dos saves, como antes
  (`returnTo` decidido depois dos `await`).
- **O filtro de efeitos na compilação** (`opts.allow`), não na amostragem: o efeito pulado não segura o fim do grupo
  nem o avanço — é o que "pular o efeito" precisa (F8.07); a compilação é por slide, com as preferências de agora.

### Medido (25/10/2026; Windows 11, Edge instalado)

| Arquivo               | Linhas antes (HEAD `bd4012c`) | Depois                       |
| --------------------- | ----------------------------- | ---------------------------- |
| `dom/game-runtime.ts` | 4.248                         | 4.164                        |
| `core/actions.ts`     | 1.018                         | 789                          |
| `core/state.ts`       | 428                           | 305                          |
| `core/timeline.ts`    | 1.418                         | 1.425 (+ o filtro)           |
| `dom/game.ts`         | 464                           | 489 (+ os tipos dos ganchos) |

Diferença removido × acrescentado (player + runtime juntos, `diffstat2.mjs` — cada linha classificada no arquivo
inteiro, antes = HEAD): removidas 1.257 de código, 37 de importação, 144 de comentário, 63 em branco; acrescentadas
1.661 de código, 169 de importação, 566 de comentário (cabeçalho de dono e regras em cada arquivo novo), 130 em branco.
Das 1.661 de código: **1.022 MOVIDAS** (a mesma linha), **167 reescritas** para o hospedeiro (`this.x` → `host.x()`),
**93 declarações** dos hospedeiros (`SavesHost`, `TitleHost`…), **68 fecha-chaves**, **311 de cola** (delegações nos
arquivos de origem, construtores e ligações, os ganchos e os seus tipos); 68 removidas não reapareceram iguais (as
reescritas em mais de uma linha). Detalhe por arquivo: `local/.cache/f8a/S1.impl/diffstat2.out.txt`.

### Testes

- Os 98 arquivos de teste de antes de `player/test` e `runtime/test`: **hash igual antes e depois**
  (`test-hashes.before.txt` × `test-hashes.after.txt`, `git hash-object`).
- Unitários `player` + `runtime` (happy-dom/Node): antes 63 arquivos / 664 testes; depois 66 / 687 (só os 3 arquivos
  NOVOS, +23 testes), todos verdes.
- NOVO `test/core-f8-s1.test.ts` (10): API de antes = as funções dos módulos novos (nada some/duplica; módulos novos
  fora do barril); paridade das funções com `GAME_FUNCTIONS` com as de passagem juntadas; ganchos de passagem não
  mexem no estado; `expr-cache`; `runMenuAction`/`menuEffect` (com e sem capacidades); `effectAllowed`/`prefsSlide` e
  o `opts.allow` do `compileTimeline` (sem filtro = igual; recusado = sem trilha e fora do fim do grupo);
  `startChapter`/`endShow` pelos módulos novos.
- NOVO `test/dom-f8-s1-hooks.test.ts` (7, happy-dom; os módulos dos ganchos trocados por espiões que chamam o de
  verdade): `transformResolvedSlide` em todo slide carregado (mesmo objeto); `effectAllowed` recebe cada efeito com as
  preferências de agora e o efeito roda; `onSlideEntered` em toda entrada (de onde, para onde, como; depois de
  registrar a entrada, antes do instantâneo); `onChoiceActivated` no clique e no `confirm` (clique fora das escolhas
  não); `host.capabilities` chega ao `menuEffect` (sem host = `{}`); `replayState()` inativo.
- Portão `runtime` (runtime + runtime-e2e no Edge; 25/10 ~21h50, 89 s): **OK** — 40 arquivos (39 + 1 pulado), 486
  testes (481 + 5 pulados); typecheck (2 configurações) e o Prettier dos caminhos desta tarefa. Nenhum arquivo de
  `runtime/src` ou `runtime/test` mudou depois dele (conferido em 26/10 02h40).
- Portão `player`, bundle (+0,67 % gzip), A/B das telas no Edge (36 paradas iguais) e privacidade (varredura com as
  fontes extras: classe A bloqueando 0 em `src/core`, `src/dom` e nos testes novos; checagem de motivos): em
  `player/CONTRACT.md`, "F8.S1".
- **Portão GLOBAL** (26/10, a árvore da onda 1 inteira, com as outras tarefas no meio do trabalho; nenhum arquivo do
  S1 mudou desde 25/10 15h22 e os 98 testes de antes conferidos de novo às 07h40, hash igual):
  - `npm run typecheck`: **OK, 29 configurações** (07h43).
  - `npx vitest run --maxWorkers=4` (07h46–08h18, 1.889 s): **524 arquivos (519 + 3 pulados + 2 vermelhos), 6.771
    testes (6.746 + 21 pulados + 2 `todo` + 2 vermelhos), 0 erro de processo**. Os 2 vermelhos estão FORA do S1:
    `format/test/f6-close` (a varredura acha 8 chamadas de validador sem `ENGINE_ACCEPT` em
    `screenplay/src/features.ts` e `cli/src/screenplay/generate.ts`, da F8.03a em andamento) e `editor/test/deploy-app`
    (1 caso não achou a aba "Jogo" sob carga; o arquivo sozinho, 08h20: 9 de 9 verdes). Os 4 processos (e não o
    padrão) porque a 1ª rodada (03h23, padrão) perdeu ~146 arquivos com processos de teste que não abriram (código
    0xC0000142 — a máquina sem memória com as outras tarefas); nela, também só vermelhos da F8.03a.
  - `npm run lint`: 40 arquivos fora do padrão, TODOS da F8.03a (`packages/screenplay/**`, `cli/src/commands/roteiro.ts`,
    `cli/src/screenplay/**`, `cli/test/roteiro-*`); **0 nos caminhos do S1** (o Prettier deles: OK).
  - **Verde em tudo o que é do S1**; o global fecha com a F8.03a (arquiteto de plantão). Registro:
    `local/.cache/f8a/S1.impl/base/global-*-2.log`.

### Pendências e pedidos

- Nenhum pedido ao formato. A "janela do S0" (F8_DESENHO §1) cai nos arquivos que o S1 criou: o tipo de
  `startChapter.mode` no `NavigationRequest` de `core/actions.ts` (o `replay` registrado e ignorado no
  `dom/game-runtime.ts` ANTES de `dom/revisit.ts#planStartChapter`, que continua `'start' | 'continue'` até a F8.09), o
  provedor `saves?` no `GameEvalEnv` (`core/eval-functions.ts`) ligado no `dom/game-runtime.ts` a `dom/saves.ts`, e os
  stubs de `here`/`times`/`chosen` em `passageFunctions` e de `hasSave` na tabela de `createEvalContext`/
  `createProfileEvalContext`.

## F8 — S0 marco 1: a janela no runtime (arquiteto da F8, plantão; 26/10/2026)

Plano: `docs/PLANO_F8.md` (S0, §2, §2.1) e `docs/F8_DESENHO.md` §1, "Janela do S0 no runtime". Aplicada às 08h21 de
26/10, DEPOIS do portão do S1 (acima: runtime e player verdes; global verde em tudo o que é do S1), junto com a fase do
formato que a exige — menus `backlog`/`quit`, `startChapter { mode: 'replay', at?, set? }`, as funções
`here`/`times`/`chosen`/`hasSave` e a embutida `join` (`docs/FORMATO.md` §4.2, §8, §9). Tudo INERTE até a tarefa dona;
nenhum save, perfil ou versão mudou; o teste de paridade "funções = EXATAMENTE `GAME_FUNCTIONS`"
(`core-actions.test.ts`) continua verde SEM edição. Ensaiada antes em cópias (`local/.cache/f8a/S0.impl/dry*`): o
typecheck de todos os pacotes apontados para as cópias e os testes da janela.

| Arquivo                  | O que mudou                                                                                                                                                                                                                                                                           | Dono seguinte (quem tira o stub) |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `core/passage.ts`        | `passageFunctions(env)`: stubs INERTES `here` → `false`, `times` → `0`, `chosen` → `null` (o argumento conferido como o do `visited`: texto)                                                                                                                                          | F8.14 (2a)                       |
| `core/eval-functions.ts` | `GameEvalEnv.saves?: SaveIndex` (tipo NOVO `SaveIndex { hasSave(): boolean }`); `hasSave()` na tabela do jogo (o provedor, ou `false`); `createProfileEvalContext(profile, saves?)` (2º parâmetro OPCIONAL; sem ele, `hasSave()` falso)                                               | F8.04 (2b)                       |
| `core/actions.ts`        | `NavigationRequest` `startChapter`: `mode: StartChapterAction['mode']` + `at?`/`set?` (só os que a ação traz)                                                                                                                                                                         | arquiteto de plantão             |
| `core/menu.ts`           | `runMenuAction`: `backlog`/`quit` LANÇAM ("ainda não existe neste player (F8.04) — ignorado") → registrados e ignorados pelo intérprete, a lista segue. Sem isso o `menuEffect` daria `overlay` e o player (que não conhece o menu) deixaria o jogo CONGELADO à espera do `resume`    | F8.04 (2b)                       |
| `core/logic.ts`          | `join` na lista das embutidas PURAS (`BUILTIN_PURE`): regra com `join` depende só das variáveis. `here`/`times`/`chosen`/`hasSave` continuam "reavaliar sempre" (conservador) até a F8.14/F8.04 darem as dependências                                                                 | F8.14 (2a) → F8.04 (2b)          |
| `dom/revisit.ts`         | `planStartChapter(env, chapter, mode, replay = {})`: o modo do formato e `ReplayRequest { at?, set? }` (tipo NOVO); `replay` LANÇA ("a revisita (startChapter "replay") ainda não existe neste player (F8.09) — ignorada") → o `navigate` registra e o slide na tela continua jogável | F8.09 (2b)                       |
| `dom/saves.ts`           | `GameSaves.hasSave(): boolean` — hoje `false` (o índice síncrono é da F8.06)                                                                                                                                                                                                          | F8.06 (2a)                       |
| `dom/game-runtime.ts`    | o provedor ligado (`saves: this.saves` no `GameEvalEnv`) e o pedido de `startChapter` inteiro ao plano (`at`/`set`)                                                                                                                                                                   | arquiteto de plantão             |

**Por que o "ignorar" mora nos arquivos das tarefas donas** (e não no `game-runtime.ts`, como sugeria a nota do S1
acima): cada tarefa da onda 2 troca o próprio stub no próprio arquivo, sem pedido ao plantão — a F8.09 recebe o pedido
inteiro (`mode`, `at`, `set`) em `revisit.ts`, a F8.04 tem os menus em `menu.ts`. O `planStartChapter` passou a aceitar o
modo do formato (antes `'start' | 'continue'`); o comportamento de `start`/`continue` é o de antes.

**Testes:** NOVOS `test/core-f8-s0-window.test.ts` (6, Node: stubs e argumento; `hasSave()` com e sem provedor no jogo
e no perfil; paridade com `GAME_FUNCTIONS`; o pedido de `startChapter replay` com `at`/`set` e o dos modos de antes
igual; `backlog`/`quit` registrados e ignorados com a lista seguindo; `join` pura nas regras) e
`test/dom-f8-s0-window.test.ts` (4, happy-dom, o JOGO: a revisita registrada e ignorada com o slide jogável; os menus
novos sem congelar; `hasSave()`/`here`/`times`/`chosen` inertes num jogo com save gravado; o provedor LIGADO — espião em
`GameSaves.prototype.hasSave`). Mudado UM teste de antes, do S1 (agora do plantão): `core-f8-s1.test.ts` prendia "as
funções de passagem: hoje nenhuma" (`passageFunctions(env)` = `{}`); agora prende os 3 stubs (a comparação com
`GAME_FUNCTIONS`, no mesmo teste, ficou). **Portão `runtime`** (26/10 08h22–08h25, com o runtime-e2e no Edge, máquina
com as outras tarefas da onda 1): **OK** — typecheck (2 configurações); **42 arquivos (41 + 1 pulado), 496 testes (491 +
5 pulados)** = os 40/486 do S1 + os 2 arquivos/10 testes novos; o Prettier dos caminhos da janela.

**Portão global** depois da fase B (26/10): typecheck OK (29 configurações), lint OK; `npm test -- --maxWorkers=4` 528 arquivos / 6.805 testes com 3 vermelhos, TODOS da F8.03a em andamento (`f6-close` pelas 8 chamadas sem `ENGINE_ACCEPT`, `cli/test/roteiro-escala` e `roteiro-tremor-edge` sob carga) — detalhe em `docs/CONTRATO_MUDANCAS.md`, "F8 — S0 marco 1", critério (h).

**Cessões** (PLANO_F8 §2.1/§3): `core/actions.ts` e `dom/game-runtime.ts` ficam com o arquiteto de plantão (gancho novo
= pedido); `core/passage.ts` → **F8.14**; `core/eval-functions.ts` e `core/menu.ts` → **F8.04**; `dom/revisit.ts` →
**F8.09**; `dom/saves.ts` → **F8.06**; `core/logic.ts` (só `exprDeps`) → **F8.14** (2a) → **F8.04** (2b). Cada stub está
no arquivo da tarefa que o troca.

**Privacidade:** varredura (`tools/privacy`, com as 7 fontes extras da F8.12) nos 8 arquivos de `src/` e nos 3 testes:
classe A bloqueando 0, classe B 0. Projetos dos testes SINTÉTICOS (`dom-support.ts`/`core-support.ts`; capítulos
`demo`/`ep1`, variáveis `n`/`money`/`cards`); nenhuma mecânica, objeto ou número do jogo grande.

## F8.14 — estado de passagem (onda 2a; 26/10/2026)

Plano: `docs/PLANO_F8.md` (F8.14), `docs/F8_DESENHO.md` §2, `docs/FORMATO.md` §10.5. Arquivos: `core/passage.ts` (as
funções e os ganchos de verdade, sobre os stubs do S0 m1), `core/state.ts`, `core/save.ts`, `core/logic.ts` (só a
dependência da passagem em `exprDeps`/`ChangeTracker`), `test/{core,dom}-f8-passage.test.ts` (NOVOS).

### Feito

- **`GameState.passage?: PassageState`** (`{ section: '<capítulo>/<seção>', visits, chosen }`). Vai para o save
  (`snapshotSave`: a do instantâneo de entrada no autosave/"voltar fala", a de agora no manual), para o checkpoint
  (`makeCheckpoint`; `retryState` a restaura, checkpoint sem ela = passagem nova) e para o quadro de `call`
  (`enterSlide(…, 'call')` guarda a do CHAMADOR em `CallFrame.passage`). `restoreSave` segue os redirecionamentos
  (chaves de `visits`/`chosen` e o item escolhido) e tira os slides que não existem mais — no save, nos quadros e no
  checkpoint. `SaveStateFields` ganhou `passage`.
- **`onSlideEntered`** (regras normativas no topo de `passage.ts`): entrada de FORA da seção = passagem nova; dentro =
  continua; `newGame`/`startChapter` SEMPRE nova (mesmo na mesma seção); `return` devolve a passagem do quadro (o
  `enterSlide` anota o quadro desempilhado — `noteReturnedFrame`, num `WeakMap` fora do estado — e o gancho o consome);
  `return` para a MESMA seção continua a de agora; `load` (Carregar, Continuar, código, "voltar fala") e `retry` com
  checkpoint RESTAURAM sem somar a entrada (o estado gravado já a contou); estado sem passagem (save/checkpoint de antes
  da F8) = nova. Toda outra entrada soma 1 em `visits[slide]`.
- **`onChoiceActivated`**: `chosen[slide] = item` (o último vence; slide fora da passagem é ignorado).
- **Funções** `here`/`times`/`chosen` sobre a passagem (só slides da seção da passagem contam: fora = `false`/0/`null`).
- **Variáveis de seção** (`scope: 'section'`): voltam ao `initial` ao começar passagem na seção E valem `initial` fora
  dela — toda troca de passagem (começo ou `return`) devolve ao `initial` as variáveis de seção que não são da passagem
  de agora nem de uma passagem SUSPENSA na pilha de `call` (o chamador volta a elas). Desvio possível: uma ação FORA da
  seção que escreve na variável dela (aviso do Verificar — F8.16).
- **Regras** (`core/logic.ts`): `ChangeSet.passage?`/`WatchDeps.passage?` (opcionais: quem monta um `ChangeSet` à mão
  continua compilando); `here`/`times`/`chosen` deixaram de ser "reavaliar sempre" e dependem só da passagem
  (`passageVersion`: identidade do objeto + contador de escritas num `WeakMap`).

### Decisões (com o motivo)

1. **Carregar/"voltar fala"/`retry` com checkpoint não somam a entrada** — o save de ENTRADA (autosave, "voltar fala")
   é o instantâneo tirado DEPOIS do gancho e o manual é o estado de agora: os dois já contaram a entrada. Somar de novo
   faria `times` mudar só por carregar (critério (e): "iguais").
2. **`retry` sem checkpoint** cai no `load latest` (código de sempre do jogo) → restaura a passagem daquele save; sem
   save, `startChapter` → nova. O desenho lista "retry sem checkpoint" entre os que começam passagem; seguimos o
   caminho real do jogo (é um carregar).
3. **`call` para a mesma seção não começa passagem** ("de FORA de S") e o `return` para a mesma seção continua a de
   agora (o que o chamado fez dentro da seção conta).
4. **`return` conta como entrada** (+1 em `visits[chamador]`), como toda entrada (FORMATO §10.5).

### Medido (26/10/2026, Node, máquina com as outras tarefas da onda 2a rodando)

- (g) entrada de slide no núcleo (`enterSlide` + gancho + instantâneo), projeto SINTÉTICO de 10.000 falas (1 por
  slide, 14 capítulos, 120 seções, 120 variáveis de seção), 2.500 entradas com saltos de laço: **p95 0,33 ms sem a
  passagem × 0,35 ms com** (+0,02 ms; limite +1 ms). Save: atravessando o capítulo maior (9 seções × 84 slides, uma
  escolha a cada 30 falas), a passagem soma **no máximo 1.581 B** ao save (limite 2 KB; ~16 B por slide visitado da
  seção atual + quadros de `call` abertos).
- (a) 6/6 casos (`dom-f8-passage`): `startChapter start`, "voltar fala" ao menu, salto de outra seção, `call` de outra
  seção, carregar, Novo jogo — `here(ramo)` falso nos 5 ramos, a opção volta, a passagem nova funciona como a 1ª.
  (b)–(f) idem (variável de seção zera e vale `initial` fora; `chosen` depois de voltar; `call`/`return` com a passagem
  e as variáveis do chamador; save manual e de entrada iguais; save sem `passage` sem erro; `visibleWhen` reavaliado
  ao chegar por salto, por `return`, depois de carregar e ao sair da pausa).

### Testes

NOVOS `test/core-f8-passage.test.ts` (13, Node) e `test/dom-f8-passage.test.ts` (19, happy-dom; 16 + 3 da correção final).
**Mudados 3 testes do plantão que prendiam os STUBS** (precedente: o S0 mudou o `core-f8-s1` do S1 ao pôr os stubs) — só as asserções do
stub: `core-f8-s1` ("os ganchos não mexem no estado" → só mexem na passagem), `core-f8-s0-window` (as funções de
passagem dependem da passagem, não "sempre"; `hasSave()` continua "sempre"), `dom-f8-s0-window` (`n` = 1110 + o
`hasSave()`, que a F8.06 está ligando ao índice ao mesmo tempo: 1 com save, 2 sem). **Desvio da matriz §3**: esses 3 arquivos não são da F8.14 — sem a troca o portão do pacote
fica vermelho com a implementação pedida; registrado aqui para o plantão.

**Portão `runtime`** (26/10 18h00–18h04, `VNBOBO_MAX_WORKERS=4`, com o runtime-e2e no Edge, máquina com a onda 2a):
**OK** — typecheck (2 configurações); **45 arquivos (44 + 1 pulado), 535 testes (530 + 5 pulados)**; Prettier dos 9
caminhos. O `player` compila com o `GameState` novo; os erros de tipo vistos no `editor` (`verify/findings.ts`) e no
`cli` (`review/paths/drive.ts`) são de tarefas em andamento (F8.16, F8.13b), não daqui.

### Pedidos (ao arquiteto de plantão — `dom/game-runtime.ts`)

1. **ADIADO para a 2b** (plantão, fechamento da 2a: o contorno `pendingPassage` está testado e fica; a troca vai junto
   da revisita da F8.09, que mexe no mesmo caminho de entrada). **Reavaliar a visão depois do gancho de entrada.** O jogo MONTA o slide de destino (e avalia `visibleWhen`/
   `enabledWhen`) ANTES de `enterSlide` + `onSlideEntered`, e sem `onEnter` não chama `refreshViews()` depois. Efeitos:
   no `return`, o slide do chamador seria mostrado com a passagem do CHAMADO; e `times(<o próprio slide>)`/`here(<o
próprio slide>)` num `visibleWhen` do próprio slide valem o de ANTES da entrada (o mesmo que já acontece com
   `visited()` do próprio slide). Pedido: em `commitEntry`, depois de `onSlideEntered`, `run.view.refresh()` quando
   `passageVersion(state)` mudou (barato: só nas entradas). **Contorno no `passage.ts`** (`pendingPassage`, correção
   final): o contexto de expressões de cada slide é criado na MONTAGEM; enquanto o estado não registrou nenhuma entrada
   depois disso, `here`/`times`/`chosen` leem a passagem COM a entrada pendente contada (sem mexer no estado), com a
   mesma conta do `onSlideEntered`: estado novo sem passagem (Novo jogo, `startChapter`, save antigo) = `{ slide: 1 }`;
   estado novo com passagem (carregar, `retry` com checkpoint) = a gravada; estado vivo: destino do `return` pendente =
   a guardada + 1, mesma seção = a de agora + 1 (inclusive o salto para o próprio slide), outra seção = `{ slide: 1 }`.
   Pausa e HUD (`pauseSlide`, `hud.slide`) ficam de fora. Limites: um `goto` (não `return`) para o slide do
   chamador com o `call` aberto mostra a guardada + 1 até a próxima reavaliação; uma prévia (`still`) mostra a chegada.
   Com o pedido atendido, o contorno sai.
2. **(F8.04, `core/eval-functions.ts`)** nada obrigatório: a leitura "fora da seção vale `initial`" é garantida pelo
   estado (troca de passagem); um `get` que devolvesse `initial` fora da seção cobriria também a escrita fora dela.

3. **APLICADO** (plantão, fechamento da 2a — FORMATO §10.5). **(S0, dono do `FORMATO.md`) `retry` sem checkpoint.** O §10.5 lista "retry sem checkpoint" entre as entradas que
   COMEÇAM passagem; o jogo, sem checkpoint, faz `load latest` (é um carregar) e por isso RESTAURA a passagem daquele
   save (Decisão 2) — sem save, `startChapter` = nova. Pedido: o §10.5 passar a dizer "`retry` sem checkpoint =
   carregar o save mais recente (restaura a passagem dele); sem save, começa". Mantido assim porque é o caminho real do
   jogo e porque começar passagem nova sobre um estado carregado contradiria o critério (e) ("carregar → iguais").
4. **APLICADO** (plantão, fechamento da 2a: `hasSave()` fixado em verdadeiro; aceitação em CONTRATO_MUDANCAS).
   **(plantão) `dom-f8-s0-window`**: a asserção trocada pela F8.14 aceita os dois valores de `hasSave()` (`first =
hasSave() ? 1 : 2`) porque a F8.06 liga o índice de saves em paralelo. Pedido: com a F8.06 fechada, fixar o valor
   esperado e registrar a aceitação da troca dos 3 testes do plantão em `docs/CONTRATO_MUDANCAS.md`.

### Correção final (verificador, 26/10/2026)

- **(major, critério (f)) here/times do PRÓPRIO slide sem `onEnter`** — confirmado (a visão era avaliada com a
  passagem de antes da entrada e não era reavaliada). Consertado no `passage.ts` (`pendingPassage`, acima; o
  `mountingReturnPassage` foi absorvido e agora soma a volta, como o `onSlideEntered`). Testes novos em
  `dom-f8-passage` (3): `times(menu) == 1`/`here(menu)` na 1ª chegada por salto de outra seção, `== 2` na volta dentro
  da seção e 1 de novo numa passagem nova; slide inicial no começo, no Novo jogo e no `startChapter start` (e o salto
  para o próprio slide = 2ª); `return` de outra seção = `times == 2` na montagem e igual depois de carregar.
- **(minor) asserção adaptativa em `dom-f8-s0-window`** — confirmado; o arquivo é do plantão e o valor depende da F8.06
  em andamento: pedido 4 (não mexido de novo).
- **(minor) `retry` sem checkpoint × §10.5** — confirmado como divergência de texto; discordo de mudar o código
  (motivo na Decisão 2): pedido 3 ao S0.
- **Portão `runtime` refeito** (26/10 19h, `VNBOBO_MAX_WORKERS=4`): **OK** — typecheck (2 configurações); **45 arquivos (44
  - 1 pulado), 538 testes (533 + 5 pulados)**; Prettier de `passage.ts` e `dom-f8-passage.test.ts`. Uma 1ª rodada caiu
    só no (g) (p95 sem 0,18 / com 2,44 ms) com a máquina carregada (~40 processos node de outros agentes); medida isolada
    e intercalada (9 rodadas): mínimos 0,34 ms sem × 0,26 ms com, medianas 2,39 × 2,71 — o ruído domina, o gancho só
    ganhou uma consulta a `WeakMap`. Privacidade: `tools/privacy scan` em `passage.ts`, `dom-f8-passage.test.ts` e neste
    CONTRACT — classe A 0, classe B 0.

**Privacidade:** `tools/privacy scan` nos 6 arquivos (4 de `src/`, 2 testes): classe A bloqueando 0, classe B 0.
Projetos SINTÉTICOS (capítulos `c1`/`demo`/`capNN`, seções `a`/`b`/`z`/`hub`/`menu`/`side`, variáveis `tries`/`hits`/
`picked`/`n`); nada do jogo grande.

## F8.06 — Saves completos, a parte do runtime (onda 2a; 26/10/2026)

Arquivos: `src/dom/{storage,saves}.ts`, `src/core/{reader,input}.ts`, `test/dom-f8-saves.test.ts` (10 testes).

- **Índice síncrono** (`createSaveStore`): carregado ao criar (`ready()`), atualizado por `list`/`write`/`remove`
  (gravações antes da 1ª leitura valem por cima dela); `hasSave()`, `indexed()`; `SaveSlotInfo.thumb`.
  `GameSaves.hasSave()` = `storage.hasSave?.() ?? false` → o `hasSave()` das expressões (o provedor do S0).
- **Miniatura sem captura**: `saveThumbAsset(slide, world, stage)` (a tela cheia visível de cima — ≥ 90% do palco, não
  `ui`, o mundo vale —, senão o fundo de imagem) e `isThumbFullscreen` (a regra que o build também usa; teste de
  paridade em `assets/test/thumb-f8`). `GameSaves` lembra o slide resolvido de cada entrada (`entryAutosave`) e põe
  `SaveData.thumb` em TODA gravação (manual, por ação, automática) cujo slide é o lembrado.
- **Revisita**: `SavesHost.replaying?()` — verdadeira, `save()` lança `ReplaySaveRefusedError`, a ação `save` e o
  automático são ignorados (registro) e `writeSave` não grava.
- **Histórico ao carregar**: `historyBacklog(history, lookup, { world, max })` (até `READER_CONFIG.restoredLines` = 100
  falas, regra `slideLines`, o slide atual de fora, `seq` ≤ 0), `Backlog.prepend`, `Backlog.epoch`.
- **Teclas rápidas**: `QUICK_SAVE_BINDINGS` (F5 grava, F9 carrega), `quickSaveActionFor(code, projectBindings)`.
- Medido: `saveThumbAsset` 0,16 µs/chamada (60 objetos, Node, mediana de 3). Portão do runtime: os meus testes verdes;
  o único vermelho visto foi o de tempo da F8.14 (`core-f8-passage` (g)) com a máquina disputada.

### Pedidos

| Para                                         | Pedido                                                                                                                                                                                                                                                                                                                                                                                           | Situação                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| arquiteto de plantão (`dom/game-runtime.ts`) | no literal do `new GameSaves({...})`: `replaying: () => this.revisit.state().active` (hoje a revisita é sempre inativa — F8.09; sem a linha, só a tela e a gravação rápida do player a consultam) — com um teste de integração no `GameRuntime` (revisita ativa → `save` manual lança `ReplaySaveRefusedError`, autosave e ação `save` não gravam). O verificador da F8.06 marcou como **major** | **APLICADO** (plantão, fechamento da 2a — `test/dom-f8-oncall-saves`) |
| arquiteto de plantão (`dom/game-runtime.ts`) | (28/10, aditivo) no mesmo literal: `visibleWhen: (o) => o.visibleWhen !== undefined && this.evalBool(<o run do slide na tela>, o.visibleWhen)` — a miniatura passa a contar a tela cheia com `visibleWhen` verdadeiro (sem a linha, ela só conta se o mundo a mostrou; teste da regra em `assets/test/thumb-f8.test.ts`)                                                                         | **APLICADO** (plantão, fechamento da 2a — `test/dom-f8-oncall-saves`) |

## F8.09 — Revisita segura e capítulos sem spoiler, a parte do runtime (onda 2b; 28/10/2026)

Dono: `dom/revisit.ts`, `core/chapter-start.ts`, `test/*-f8-revisit*.test.ts` (PLANO_F8 §3). Desenho: F8_DESENHO §5.5.

### Feito

- **`RevisitSession` de verdade** (`dom/revisit.ts`; `state()` = `Game.replayState()`, que o `GameSaves` e a tela de
  saves já consultam): a revisita (`startChapter` `mode: 'replay'`) é uma SESSÃO SEPARADA com um bilhete opaco (a
  partida guardada — cópia do `GameState` em andamento — e quem abriu). `ReplayState` ganhou `chapter?` e `opener?`
  (aditivos; inativa continua `{ active: false }`). Três ganchos (do plantão — Pedidos abaixo):
  `intercept(req, env)` (no `planFor`), `entered(e)` (no `commitEntry`) e `halted()` (no `halt`).
  - **começo**: `startChapter replay` → `replayChapterState` (o estado do `start`: séries da partida > do save mais
    novo > `initial`; variáveis `chapter` do revisitado no `initial`; visitados do capítulo apagados; SEM `passage`)
    com `at` + `set` aplicados NO ESTADO, antes de entrar — logo antes do 1º `onEnter`. `at`/`set` inválidos falham
    no PLANO (o slide na tela continua; `onExit` dele não roda). A entrada leva a marca (`revisit`) e o `entered` a
    ATIVA — só quando o slide entrou de verdade.
  - **durante**: nada é gravado (o `GameSaves` já recusa com `replaying`); `startChapter start/continue` (o fim que
    encadeia o próximo capítulo, um extra aberto por botão) continua REVISITA com o mesmo bilhete; `retry` sem
    checkpoint recomeça a revisita (nunca carrega a campanha por baixo); `retry` com checkpoint e o "voltar fala"
    ficam nela.
  - **fim**: `endShow` sem `returnTo` próprio (ou com o de quem abriu) → a partida VOLTA como estava, no slide de quem
    abriu (entrada `via: 'load'`, `skipOnEnter`, sem `loaded` — sem rodar o `onEnter` de novo, passagem da partida
    preservada); aberta do título (ou sem partida) → tela de título SEM `finished` (o automático do capítulo é da
    campanha e não é apagado). Carregar, Novo jogo, outro começo e `halt` encerram a revisita.
- **`replayChapterState`** e **`storyStartSlide`** (PE04) em `core/chapter-start.ts` (puros).
- **PE04, o lado do runtime (combinado com a F8.03a-fix, `screenplay/CONTRACT.md` rodada 3, pedido 1):** a regra é
  UMA — o início = o `inicio` declarado; senão o `start` do 1º capítulo `story` (sem `kind` = `story`); `launcher`
  nunca é início por posição; só `launcher` = o 1º. O runtime continua usando `project.start` como verdade no Novo jogo
  (`newGameState`) e no `endShow` (um `start` dentro de um `launcher` de propósito — um menu desenhado — joga igual; o
  runtime NÃO pula `launcher` sozinho nem recusa). `storyStartSlide` é a regra escrita para quem grava o `start` (o
  gerador aplica a mesma; não importa o runtime — o `screenplay` só depende do formato).
- **Launcher aberto por botão desenhado** (`startChapter start` num `launcher`): já voltava a quem abriu (`returnTo`) e
  não gravava automático (`isAutosaveEligible` exclui `launcher`) — agora com teste; com `replay`, idem e a partida
  volta exatamente como estava.

### Decisões (com o motivo)

1. **A sessão decide por GANCHOS no `GameRuntime`, não por campo no `GameState`** — o estado é gravado (um campo de
   revisita vazaria para o save) e o `game-runtime.ts` é do plantão: três linhas lá, a regra toda aqui (testável).
2. **Fim da revisita restaura a CÓPIA da partida** (não o estado da revisita com `returnTo`): "sem mexer na partida" —
   variáveis, visitados e passagem da campanha voltam iguais (teste: `visited` do cap1 da campanha continua verdadeiro
   depois de revisitá-lo).
3. **`startChapter` comum dentro da revisita continua revisita**: senão o fim de um capítulo que encadeia o próximo
   gravaria o automático do próximo e mudaria o Continuar (o problema que a tarefa conserta).
4. **"voltar fala" não encerra** (entrada `load` sem `loaded`); Carregar de verdade (com `loaded`) encerra.
5. **Encadeamento dentro da revisita segue a semântica do `start` comum** (correção final, achado minor do
   verificador): se o capítulo revisitado termina com `startChapter start` do próximo, o `endShow` DESTE volta ao slide
   que encadeou (o `returnTo` que o `start` põe — igual fora da revisita), ainda em revisita (`chapter` = o encadeado,
   nada gravado; o jogador sai pelo menu ou pelo `endShow` do capítulo revisitado). Não dá para separar "encadear o
   próximo" de "abrir um extra por botão" (ambos são `startChapter start` com `returnTo`) sem mudar a semântica do
   formato; tratar o 1º caso como fim da revisita quebraria o 2º. Fica para o fechamento (F8_DESENHO §5.5) se o Erick
   quiser outra regra.

### Medido (28/10/2026, Node + happy-dom, máquina com as outras 7 tarefas rodando)

- `test/dom-f8-revisit` (7) e `test/core-f8-revisit` (5): verdes. Critérios: Continuar intacto (save da campanha no
  cap3 → revisitar o cap1 até o fim a partir do título → `latest()` igual (toEqual), mesmo slide, `n` igual; 0
  `auto:*` gravado ou apagado); `at` + `set` vistos pelo 1º `onEnter` (`seen = 9`); `here`/`visited` falsos nos pontos
  da campanha e verdadeiros de novo na volta; launcher (start e replay) volta e não grava automático; `at` inválido
  registrado e ignorado; Carregar/Novo jogo/`halt` encerram; sem os ganchos, `replay` continua registrado e ignorado.
- Portão do pacote (`npm run gate -- runtime --paths <os 4>`): testes 52 arquivos / 593 verdes; prettier ok; typecheck
  de `src` ok — o `tsconfig.json` (testes) acusou SÓ `test/core-f8-title.test.ts` (F8.04, em edição em paralelo).

### Testes

`test/core-f8-revisit.test.ts` (puros), `test/dom-f8-revisit.test.ts` (no jogo, com `mountRevisitHooks` — os 3
ganchos montados NA INSTÂNCIA, exatamente como o pedido abaixo).

### Pedidos (ao arquiteto de plantão — `dom/game-runtime.ts`, `dom/game.ts`; ligar no fechamento da 2b)

1. **Os 3 ganchos da revisita** (o `mountRevisitHooks` do teste é a especificação):
   - `planFor(req)`, antes do `switch`: `const r = await this.revisit.intercept(req, { project, index, state: cur,
onScreen: () => this.cur !== null, saves: this.saves }); if (r) return r;` (o `RevisitPlan` é `{ kind: 'title' }`
     ou `{ kind: 'enter', build }` — cabe no `Plan`; a entrada traz o campo extra `revisit`, que só precisa chegar ao
     `commitEntry` no mesmo objeto, como já chega);
   - `commitEntry(e, …)`, 1ª linha: `this.revisit.entered(e);` (ANTES do `entryAutosave`);
   - `halt()`, no começo: `this.revisit.halted();`.
     Ao ligar: o `test/dom-f8-s0-window` "startChapter replay: registrado e ignorado" passa a ver a revisita ENTRAR (troque
     pela asserção de `replayState().active`), e o `mountRevisitHooks` vira dispensável (ele não liga duas vezes:
     pode ficar).
2. **Tipo do modo no começo do jogo**: `Game.start({ chapter: { mode } })` (`dom/game.ts`/`game-runtime.ts`), o
   `StartFrom` (`player/src/title/title.ts`, F8.04) e o `startGame` do `app.ts` aceitarem `'replay'` — hoje a tela de
   Capítulos passa o valor com um `as 'start'` (chega igual ao `startChapter`).
3. **(registro do pedido 1 da F8.14 — é do plantão)**: com os ganchos acima, a entrada da revisita é `fresh` sem
   `passage` (o contorno `pendingPassage` conta `{ slide: 1 }`, certo) e a volta é `via: 'load'` com a passagem da
   partida (o contorno lê a gravada, certo): a revisita não piora nem exige o `refresh()` pedido; o `entered` não mexe
   na visão. O `refresh()` depois de `onSlideEntered` continua desejável pelos casos da F8.14 (`return`, o próprio
   slide).
4. **(ao plantão, dono de `cli/src/commands/build.ts` — a descrição gerada, ~l. 885)**: a `<meta name="description">` do site gerado lista os títulos de
   TODOS os capítulos, inclusive os bloqueados (achado no `e2e-f8-revisit` — spoiler fora da lista nativa). Pedido:
   listar só os capítulos sem `unlockWhen` (ou só o título do jogo).

### Privacidade (Anexo B)

Os testes usam os nomes do plano (`cap1`, `cap3`, `ext`), títulos genéricos ("Um", "Três", "Extras") e variáveis
`n`/`seen`/`k`/`tags`; os termos inventados do player F8.09 foram contados no jogo grande por script que só imprime
contagens (0 cada). Checagem de motivos: só a mecânica genérica (revisitar um capítulo, começar num slide com uma
variável) — nenhum objeto, número ou forma de capítulo do jogo.

## F8.15 — Conteúdo sensível, a parte do runtime (onda 2b; 28/10/2026)

Dono: `src/core/sensitive.ts`, `test/core-f8-sensitive.test.ts`, `test/dom-f8-sensitive.test.ts`. Desenho: F8_DESENHO §5.6.

### Feito

- `sensitiveSlide(slide, prefs, profile, ctx?)` (PURO) deixa de ser identidade: com a opção do jogo de
  `role: 'sensitive'` LIGADA (flag de PERFIL `option.id`; a flag ainda não gravada vale `option.default`; mesma leitura
  das condições: `true`, número ≠ 0, texto não vazio), cada `ImageObject.sensitive` do slide resolvido — inclusive
  dentro de grupos — vira:
  - com `alt`: a imagem `alt` NA MESMA CAIXA (x/y/w/h, rotação, máscara, `alpha`, interações ficam; `crop`,
    `colorOps`, `svg` e `imageExpr` saem — eram da imagem sensível ou poderiam devolvê-la);
  - sem `alt`: `visibleWhen: 'false'` (o `forcedHidden` do render: nem a timeline nem o mundo a mostram) e sem
    `imageExpr`.
- Sem `ctx` (a chamada de hoje do `game-runtime.ts`), sem a opção no projeto ou com ela desligada: o MESMO objeto
  (nada muda, nada registrado). Nunca muta o recebido (o cache da fonte); a mesma entrada devolve o MESMO objeto de
  saída (memória fraca por slide resolvido) — identidade estável entre as chamadas do `loadResolved`.
- Registro: `ctx.onSwap(swap)` a CADA chamada, uma vez por imagem trocada (`{ slide, object, alt? }`);
  `describeSensitiveSwap(swap)` dá a mensagem pt-BR do log ("conteúdo sensível: <id> trocado pela alternativa <asset>"
  / "… oculto (sem alternativa)").
- Auxiliares exportados do arquivo (fora do barril): `sensitiveContextOf(project.player, onSwap?)` (usa
  `sensitiveOptionOf` do formato), `sensitiveReduced(option, profile)`, tipos `SensitiveContext`, `SensitiveSwap`.

### Decisões (com o motivo)

- **Contexto opcional em vez de ler o projeto**: a assinatura do gancho do S1 não recebe o projeto e o
  `game-runtime.ts` é do plantão; com o 4º parâmetro opcional a chamada de hoje continua compilando e igual (o teste
  `dom-f8-s1-hooks` segue verde sem mudança) e a ligação é uma linha (pedido 1).
- **Sem `alt` = `visibleWhen: 'false'`** (não remover o objeto): ações e animações que citam o ID continuam válidas; o
  `visibleWhen` falso vence a timeline e o `setVisible` do mundo (o `hidden` sozinho a timeline reacenderia).
- **`imageExpr` sai** nos dois casos: a expressão poderia devolver a imagem sensível. Limite conhecido: um `setImage`
  do JOGO apontando de propósito para uma imagem sensível noutro objeto não é interceptado (o mundo é do runtime; a
  lista das imagens marcadas é do Verificar, `content.sensitive`, F8.16).
- **Limites conhecidos (correção final, apontados pelo verificador; contornos fora dos meus arquivos — pedidos 2 e 3):**
  (a) a troca vale para a imagem BASE do objeto: um `setImage`/`show` do mundo SOBRE o objeto sensível vence no
  render (mundo > base) — com `alt` o objeto mostraria a imagem do `setImage`; sem `alt` o `visibleWhen: 'false'`
  continua escondendo (o render força oculto), mas a imagem sensível segue em `image.asset` (o tipo exige um asset);
  (b) a miniatura sem captura do save (`storage.ts#saveThumbAsset`) dá `w.visible`/`w.image` do mundo antes da base,
  então uma imagem sensível que o mundo mostra pode virar miniatura, e as miniaturas gravadas com a opção desligada
  continuam como estão depois de ligar; (c) mudar a opção em jogo só vale no PRÓXIMO slide resolvido.
- **Registro a cada chamada** (não só na 1ª): o `loadResolved` resolve o slide também para HUD/captura — a contagem
  por objeto distinto é a medida (abaixo).

### Medido (28/10/2026, Node + happy-dom; Edge do player na seção F8.15 do CONTRACT do player)

- `core-f8-sensitive` (7 testes): 5 sensíveis (3 com `alt`, 2 sem, 2 dentro de grupo) → 5 trocas, 3 `alt` com a mesma
  caixa/rotação/alpha, 2 com `visibleWhen: 'false'`, a imagem comum e o texto = os MESMOS objetos, o recebido
  inalterado (JSON igual), mesma saída para a mesma entrada (10 registros em 2 chamadas).
- `dom-f8-sensitive` (2 testes, jogo de verdade com o gancho MONTADO no teste por `vi.mock`): ligada → 0 `<img>`
  visível com asset sensível (desligada: 5), os 3 `alt` visíveis, caixas de todos os objetos iguais às da desligada,
  `textContent` igual, 5 objetos distintos no registro (2 sem `alt`); desligada → `outerHTML` do palco IDÊNTICO ao do
  jogo sem o gancho, 0 registro.
- Portão `npm run gate -- runtime --paths <os 3>`: testes 54 arquivos/625 verdes, prettier verde; o typecheck acusou
  SÓ `test/core-f8-title.test.ts` (3 erros, arquivo da F8.04 em andamento, não meu).

### Pedidos (ao arquiteto de plantão — `dom/game-runtime.ts`; ligar no fechamento da 2b)

1. Passar o contexto no gancho: em `transformResolvedSlide` um 4º parâmetro `ctx?: SensitiveContext` repassado ao
   `sensitiveSlide`, e no `loadResolved`:
   `transformResolvedSlide(r, this.profileData.prefs, this.profileData, sensitiveContextOf(this.project.player, (s) => this.log('info', describeSensitiveSwap(s), { slide: s.slide })))`
   (o `{ slide }` só se o `logSourceOf` aceitar). Ligação exata provada no Edge pelo `player/test/e2e-f8-sensitive`
   (o plugin do Vite aplica essa troca na build do teste e deixa de mexer quando ela já existir).
2. (Plantão + F8.07) Ao trocar a flag da opção de `role: 'sensitive'` em jogo (Configurações), refazer o slide atual
   (`loadResolved` de novo + remontar, sem rodar o `onEnter`) para a troca valer na hora — hoje vale a partir do
   próximo `loadResolved` (limite c).
3. (Dono de `dom/saves.ts`/`dom/storage.ts` e do render do mundo) Com a opção ligada: `saveThumbAsset` pular objetos
   com `sensitive` (e o `setImage`/`show` do mundo sobre um objeto marcado não trazer a imagem sensível de volta —
   ex.: o `sensitiveSlide` recebendo o mundo, ou o render respeitando um `sensitive` já trocado). Limites a e b.

### Privacidade (Anexo B)

- `node tools/privacy/src/cli.ts tree`: classe A bloqueando 0 (árvore inteira); 0 ocorrência nos meus arquivos.
- Busca manual (script fora do repositório, só contagens) dos termos e frases dos meus testes nos arquivos do jogo de
  teste: o 1º rascunho tinha o ID da opção e um objeto que EXISTEM no jogo (contagens > 0) — trocados; os finais
  (`opcao_suave`, os textos dos slides e dos avisos) = 0.
- Checagem de motivos: nenhuma mecânica, objeto de continuidade, número ou forma de capítulo do jogo; capítulos
  `cap1`/`cap2`, personagens ANA/CAIO, imagens geradas por código.

## F8.04 — Título desenhado e saída, a parte do runtime (onda 2b; 28/10/2026)

Dono: `core/{menu,end,eval-functions}.ts`, `core/logic.ts` (só o rastreio de dependências), `test/*-f8-title*.test.ts`
(PLANO_F8 §3 e §2.1). Desenho: F8_DESENHO §1 ("Fim do capítulo") e §5.1.

### Feito

- **Fim do capítulo** (`core/end.ts#endShowDestination`, a regra NORMATIVA): `returnTo` válido → esse slide; senão
  `lastChapterEndOf(project)` do formato — `'title'` (padrão SEM `Project.import`, decisão W19) = QUALQUER capítulo vai
  à tela de título; `'start'` (padrão dos importados) = a regra da F0 (o capítulo de `project.start` vai ao título, os
  outros a `project.start`). "Tela de título" continua `{ kind: 'title' }` (o jogo emite `halt 'title'`; o player mostra
  o `titleSlide`, senão o nativo). Chamador antigo sem `player` no `Pick` = `'start'`. A frase do editor
  (`chapterExitOf`) acompanha sozinha (usa esta função) — **a única mudança de comportamento da F8 num projeto de
  antes**: um jogo feito no editor (sem `import`) agora volta ao título no fim de qualquer capítulo sem `returnTo`.
- **`hasSave()`** (`core/eval-functions.ts`): o stub virou a função de verdade sobre o provedor `saves` do
  `GameEvalEnv` (o índice SÍNCRONO da F8.06), nos contextos `game` e `profile`; `hasSaveOf(saves)` — sem índice, índice
  que lança ou responde não-booleano = `false` (o Continuar fica desabilitado, a expressão nunca falha).
- **Dependência de `hasSave()` nas regras** (`core/logic.ts`): `exprDeps` marca `saves: true` (antes caía no
  "sempre candidata" das funções desconhecidas); `ChangeSet.saves`, `WatchDeps.saves`, `LogicVersions.saves` (o VALOR de
  `hasSave()` no instantâneo) e `LogicSessionEnv.hasSave?()`. Com o índice informado, a regra "Quando hasSave()" vira
  candidata só quando o valor muda; SEM `env.hasSave` (o jogo de hoje — pedido 2), a regra continua candidata a qualquer
  mudança (o comportamento de antes — nunca "trava" calada).
- **Menus `backlog`/`quit`** (`core/menu.ts`): a janela do S0 acabou (`NOT_YET` saiu): os dois abrem como os outros
  menus de tela (efeito `overlay`: o jogo congela e emite `menu`; o player trata — `player/src/title/menus.ts`).
  `quitlessSlide(resolved, capabilities)`: sem `capabilities.quit`, tira do slide RESOLVIDO os objetos cujo clique pede
  `menu: 'quit'` (inclusive dentro de grupo e de um "Se") e os tira das escolhas do teclado (o item inicial continua o
  MESMO objeto); nunca muta o recebido; com a capacidade (ou sem "Sair") devolve o MESMO objeto; memória fraca por
  resolvido. Puro; `actionsQuit`, `isQuitButton` exportados (fora do barril — `core/menu.ts` não é exportado pelo
  `core/index.ts`; o `HostCapabilities` continua saindo pelo `dom/game.ts`).

### Decisões (com o motivo)

- `quit` sai como evento `menu` (efeito `overlay`) e quem chama `capabilities.quit` é o PLAYER: o `onMenu` do player já
  recebe `host.capabilities` (gancho do S1) — sem tocar no `game-runtime.ts` do plantão; o jogo só congela.
- O "Sair" some por TRANSFORMAÇÃO do slide resolvido (como o conteúdo sensível da F8.15) e não por `visibleWhen`: o
  formato não tem função de capacidade, e a regra precisa valer para qualquer slide (título desenhado ou pausa
  desenhada), sem o autor escrever nada.
- A dependência de `hasSave()` é o VALOR (booleano), não uma versão do índice: é o que as expressões enxergam; gravar o
  2º save não acorda regra nenhuma.

### Medido (28/10/2026, Windows 11, Node; máquina com as outras 7 tarefas da onda rodando)

- `core-f8-title`: 27 testes (os 16 casos do fim do capítulo + 3 extras; `hasSave`; dependência; menus) — 0,2 s.
- `dom-f8-title` (happy-dom, jogo de verdade): 6 testes — Continuar desabilitado (`aria-disabled`) e NUNCA selecionado
  em 12 movimentos ↑/↓; gravar → voltar ao título → habilitado e selecionado; apagar todos → desabilitado; `backlog`
  → evento e `resume` no mesmo slide; o gancho `quitlessSlide` montado na fonte de slides do teste (sem a capacidade o
  "Sair" não monta; com o hospedeiro FALSO monta e pede `menu quit`); fim do capítulo no jogo (sem `import` → `halt
'title'`; `'start'` → `project.start`).
- Portão do runtime (`npm run gate -- runtime --paths …`): typecheck verde; 630 testes, 1 vermelho FORA da tarefa — o de
  relógio de parede do `e2e-logic` (QTE `wall < 4000 ms`) com a máquina disputada; sozinho, verde (5/5). Prettier dos
  meus arquivos verde.

### Testes

`test/core-f8-title.test.ts` (27), `test/dom-f8-title.test.ts` (6). Testes de outros donos ajustados ao desenho
(desvio — abaixo): `core-state` (endShow), `core-f8-s1` (endShow), `core-f8-s0-window` (menus e dependência),
`dom-f8-s0-window` (menus).

### Desvios

- Testes que PRENDIAM o comportamento que esta tarefa troca por desenho (eram do S0/S1/W): `core-state.test.ts` e
  `core-f8-s1.test.ts` (o "sem `returnTo` → `project.start`" agora é a regra `'start'`: o teste passa
  `lastChapterEnd: 'start'` e prova o mesmo; o `core-f8-s1` ganhou a linha do padrão novo), `core-f8-s0-window.test.ts` e
  `dom-f8-s0-window.test.ts` (os stubs "`backlog`/`quit` registrados e ignorados" e "`hasSave()` sempre candidata" viraram
  o comportamento da F8.04). Mudança mínima, só nas linhas da regra; registrar no `CONTRATO_MUDANCAS` (plantão).
- `editor/test/w19-editor-final.test.ts` (do editor): a frase "só o capítulo do começo volta ao título" passou a ser a da
  regra `'start'` (o teste monta o projeto com ela e confere que, SEM o campo, o outro capítulo também diz "Voltar à
  tela de título"); NOVO `editor/test/f8-title-exit.test.ts` (a frase nos 8 casos sem `returnTo` — o critério da F8.04;
  o runtime não importa o editor).

### Pedidos (ao arquiteto de plantão — `dom/game-runtime.ts`)

| #   | Pedido                                                                                                                                                                                                                                                                                                                                                                                    | Por quê / prova da minha parte                                                                                                                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | No `loadResolved` (o gancho `transformResolvedSlide`): aplicar `quitlessSlide(r, this.hostInfo.capabilities)` (de `core/menu.ts`) junto das preferências e do sensível — p.ex. `quitlessSlide(transformResolvedSlide(r, …), this.hostInfo.capabilities)`                                                                                                                                  | sem a linha, no SITE o botão `menu: 'quit'` aparece (tocar só retoma o jogo e registra). Prova: `dom-f8-title` monta o gancho na fonte de slides do teste; o `player/test/e2e-f8-title` confere "o Sair some" assim que o `game-runtime.ts` contiver `quitlessSlide(`                                   |
| 2   | No literal do `new LogicSession({...})`: `hasSave: () => this.saves.hasSave()`                                                                                                                                                                                                                                                                                                            | a regra "Quando hasSave()" passa a ser candidata só quando o índice vira (hoje: a qualquer mudança, como antes). Prova: `core-f8-title` (sessão com e sem `env.hasSave`)                                                                                                                                |
| 3   | Ao RETOMAR de um menu de tela (`resume` depois do evento `menu` — Carregar/Salvar): `this.refreshViews()` e, com escolhas no slide, re-selecionar se a escolhida ficou desabilitada                                                                                                                                                                                                       | o `enabledWhen: "hasSave()"` de um slide qualquer só é reavaliado na entrada/fim de lista: apagar o último save numa tela por cima não o desabilita até a próxima entrada. Contorno da F8.04: no TÍTULO DESENHADO o player refaz o título ao voltar quando o índice mudou (`player/src/title/menus.ts`) |
| 4   | (opcional) Confirmar o `newGame` com progresso no título desenhado: um gancho antes de aplicar a navegação `newGame` vinda do `titleSlide` com `hasSave()` (evento para o player abrir o `confirmDialog` da F8.06)                                                                                                                                                                        | o critério "Novo jogo com progresso pede confirmação" (§5.1) não cabe nos arquivos da F8.04 sem gancho no jogo; o "Pronto quando" não o mede                                                                                                                                                            |
| 5   | (arquiteto do EDITOR) `editor/e2e/W19-editor-final.ts` (l. ~395–397) espera "Voltar ao começo do jogo (slide 1 de "Capítulo 1")" no 2º capítulo de um jogo do editor — com a regra nova (sem `import` → `'title'`) a janela diz "Voltar à tela de título" nos dois; trocar a expectativa (ou montar o projeto com `lastChapterEnd: 'start'`, como fiz no `test/w19-editor-final.test.ts`) | o roteiro e2e do editor é do editor; não o rodei (Edge do editor, fora do portão do runtime). Os testes Node do editor que tocam a frase (`w19-editor`, `w19-editor-final`, `preview-app`, `f8-title-exit`): 49/49 verdes                                                                               |

### Correção final (verificação da F8.04, 28/10/2026)

O verificador deu `pass` e confirmou 4 achados, TODOS fora da propriedade da F8.04 e já registrados acima. Conferidos de
novo: `dom/game-runtime.ts` tem 0 ocorrências de `quitlessSlide` (pedido 1 — no site o "Sair" do título desenhado ainda
aparece; tocar só registra e retoma) e não passa `hasSave` à `LogicSession` (pedido 2 — correto, só menos eficiente);
pedidos 3 e 4 seguem com o contorno de `player/src/title/menus.ts`; o roteiro `editor/e2e/W19-editor-final.ts` é o
pedido 5 (arquiteto do editor). Nada a mudar nos arquivos da F8.04: a parte dela está provada com o gancho montado
localmente (`dom-f8-title`) e o `player/test/e2e-f8-title` passa a conferir "o Sair some" sozinho quando o plantão ligar
o pedido 1. Portão `runtime` verde.

---

## F8.07 — Leitura, intensidade, teclado e acessibilidade, a parte do runtime (onda 2b; 28/10/2026)

Dono: `core/effect-filter.ts`, `core/reader.ts` e `core/input.ts` (2b — §2.1), `dom/effect-prefs.ts`,
`dom/browser.ts`, `test/*-f8-reading*.test.ts`. Desenho: F8_DESENHO §5.4; FORMATO §5.1 (ritmo do Auto) e §7.5.

### Feito

- **`Effect.intensity` (FORMATO §7.5):** `effectAllowed(effect, prefs, player?)` pula `shake` com "Reduzir tremores",
  `flash` com "Reduzir flashes" (a preferência, senão o padrão do projeto quando passado) e `motion` com "Reduzir
  movimento" — e, com ela, as ÊNFASES REPETIDAS (`emph` com `repeat` > 1 ou infinito, sem marca). Cada decisão sobre um
  efeito marcado CONTA (`effectCounts()`/`resetEffectCounts()`, por marca: `ran`/`skipped`) e avisa os ouvintes
  (`onEffectDecision`). O gancho do S1 no `prepareTimeline` já chama: nada no `game-runtime.ts` mudou.
- **Caixa de fala (`prefsSlide(slide, prefs, player?)`):** `boxOpacity` troca o alfa das vagas `box` (sem vaga `box`, a
  da `dialogue`), nunca abaixo de `minBoxOpacityOf(player)` (`effectiveBoxOpacity`); `highContrast` deixa a caixa OPACA
  e pinta a fala (e a placa do nome/balão com preenchimento próprio) com o par de ≥ 7:1 (`highContrastPair`: branco ou
  preto; o cinza médio escurece até o branco chegar a 7:1; sem cor sólida = `#000000`). Objeto NOVO só quando muda (o
  cru e o cache da fonte não são tocados).
- **Transições:** `transitionPrefs` passa `reduceMotion`; `runTransition` troca Morph/empurrar/cobrir/puxar/zoom por
  esmaecer (`MOVING_TRANSITIONS`). O `game-runtime.ts` já espalha o objeto de `transitionPrefs` nas opções.
- **Vibração:** `attachShakeVibration(prefs, navigator)` — 1 `navigator.vibrate(SHAKE_VIBRATION_MS)` por efeito `shake`
  que RODA, só com `vibrate` e sem `reduceShake` (`vibrationOn`); sem a API, nada. `renderMotion(prefs)` e `MOTION_ATTR`
  (o atributo do render) para o `RenderContext.motion`.
- **Ritmo do Auto (`core/reader.ts`):** `autoRhythm(slide)` → `{ stop, holdMs }`; `readerCanSkip` PARA no `autoStop`
  (mesmo lido e com "pular tudo"); o `autoHoldMs` não segura o Pular.
- **Teclado da apresentação comum (`core/input.ts`):** `PRESENTATION_KEYS` e `presentationKeyAction(code, slide,
{ kiosk, bindings })` — espaço/→/PageDown = `click`, ←/PageUp = `back`, só fora do quiosque num slide que avança pelo
  clique/toque, sem escolha/minigame/desafio; a ligação do projeto (inclusive `quickSave`/`quickLoad`) e a ação padrão
  que o slide usa (`Slide.input[ação]`) vencem; espaço num slide `tapAnywhere` continua o `confirm`; Enter nunca.
  `keyOwnedByUi(target, doc)` (`dom/browser.ts`): a mesma regra de "tecla de controle" do `attachInput`.
- Pelo barril (`export *` de `dom/browser.ts`, `core/reader.ts`, `core/input.ts` — sem tocar nos barris): `effectCounts`,
  `resetEffectCounts`, `onEffectDecision`, `attachShakeVibration`, `MOTION_ATTR`, `renderMotion`, `SHAKE_VIBRATION_MS`,
  `vibrationOn`, `keyOwnedByUi`, `MOVING_TRANSITIONS`, `autoRhythm`, `PRESENTATION_KEYS`, `presentationKeyAction`.
  `effectAllowed`/`prefsSlide` continuam FORA do barril do núcleo (o `core-f8-s1` confere).

### Decisões (com o motivo)

- Contador de MÓDULO (não por jogo): o gancho do S1 chama `effectAllowed(effect, prefs)` sem o jogo; um player por
  página. Os testes zeram com `resetEffectCounts`.
- A vibração sai na DECISÃO do filtro (a compilação da timeline, na entrada do slide), não no instante do tremor: sem
  gancho novo no `game-runtime.ts`. Um tremor num grupo "Ao Clicar" vibra na entrada (pedido 3, opcional).
- Alto contraste no slide resolvido (não por CSS): a fala é pintada pelo render com as cores do formato; a medida de
  7:1 é sobre o que o DOM pinta (Edge, `player/test/e2e-f8-reading`).

### Medido (28/10/2026, Node + happy-dom; o Edge na seção F8.07 do `player/CONTRACT.md`)

- Capítulo SINTÉTICO de 20 slides com tremor (o jogo de verdade, `makeGame`): sem preferência 20 executados; "Reduzir
  tremores" **0 executados** (20 pulados); "Reduzir flashes" 0 clarões; na compilação pura também `motion` → 0.
- Vibração (espião): `vibrate` + sem "Reduzir tremores" = **20 chamadas** (1 por tremor); com "Reduzir tremores" = 0;
  sem `vibrate` = 0.
- Alto contraste: caixas `#000000CC`, `#FFFFFF80`, `#808080`, `#E0A43A40`, `#2F6FDB` e sem preenchimento → fala e nome
  ≥ 7:1 sobre fundo branco (`contrastRatio`).
- Testes: `core-f8-reading` (23), `dom-f8-reading` (9). Filtro do Slide (`render-filter`, `dom-slide-filter`,
  `e2e-slide-filter`): 21/21 verdes.

### Pedidos (ao arquiteto de plantão — `dom/game-runtime.ts`; nenhum é obrigatório para o critério)

| #   | Pedido                                                                                                                  | Por quê / prova da minha parte                                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `prepareTimeline`: `effectAllowed(effect, prefs, this.project.player)`                                                  | o padrão do PROJETO para "Reduzir flashes" (`player.reduceFlashes`) passa a valer também nos efeitos marcados (hoje só a preferência do jogador). Prova: `core-f8-reading` ("o padrão do projeto vale para os flashes") |
| 2   | `transformResolvedSlide`/`loadResolved`: `prefsSlide(slide, prefs, this.project.player)`                                | o mínimo do PROJETO (`minBoxOpacity`) no filtro; hoje o deslizante das Configurações já grava ≥ o mínimo do projeto e o filtro usa o padrão 0,7. Prova: `core-f8-reading` (mínimo 0,6 passado)                          |
| 3   | (opcional) chamar `onEffectDecision`/a vibração no INÍCIO real do grupo (relógio do slide), não na compilação           | um tremor num grupo "Ao Clicar" vibra na entrada do slide                                                                                                                                                               |
| 4   | (opcional) `mount`: `if (weakDevice() \|\| renderMotion(this.profileData.prefs)) ctx.motion = 'reduced'`                | hoje o player marca a raiz (`MOTION_ATTR`) e o render lê do ancestral — vale no player; o pedido cobre quem usar o runtime sem a camada de VN                                                                           |
| 5   | (à F8.04, dona de `core/eval-functions.ts`) `flag(id)` sem a flag no perfil = o `default` da `GameOption` de mesmo `id` | hoje o player grava o padrão das opções no perfil (`seedGameOptions`, pedido 3 do player); com a regra no avaliador o padrão de um projeto atualizado também vale                                                       |

### Privacidade (Anexo B)

`tools/privacy scan` nos arquivos tocados: classe A 0, classe B 0. Checagem de motivos: os nomes e números dos
exemplos (capítulo `cap9` de 20 slides, opções `leitura_calma`/`mostrar_dicas`, as falas longas) contam 0 nos
arquivos do jogo de teste (script que só imprime contagens).

---

## F8 — fechamento da onda 2b: ganchos ligados (arquiteto de plantão; 28/10/2026)

Os pedidos da F8.04, F8.07, F8.09, F8.14 e F8.15 a `dom/game-runtime.ts` (e o tipo em `dom/game.ts`), todos ligados:

| Pedido | O que mudou | Prova |
| --- | --- | --- |
| F8.04 #1 | `transformResolvedSlide(r, prefs, profile, opts)` ganhou `opts = { player, sensitive, capabilities }`; o `loadResolved` passa `quitlessSlide` pelas `hostInfo.capabilities` (sem `quit`, o botão `menu: 'quit'` nem monta) | `dom-f8-s0-window` (o "Sair" some no site), `dom-f8-title` (com a capacidade, monta), `player/e2e-f8-title` e `e2e-f8-oncall-2b` |
| F8.04 #2 | `hasSave: () => this.saves.hasSave()` no `new LogicSession` | `core-f8-title` (já existia) |
| F8.04 #3 | `resume()` reavalia a visão (`refreshViews`) e, com escolhas, re-seleciona quando a escolhida ficou desabilitada (`initChoices`) | `dom-f8-oncall-2b` (prova por mutação: sem a re-seleção, vermelho) |
| F8.07 #1, #2, #4 | `effectAllowed(effect, prefs, project.player)`; `prefsSlide(slide, prefs, project.player)` (o mínimo do projeto); `ctx.motion = 'reduced'` também por `renderMotion(prefs)` no `mount` | `core-f8-reading` (o padrão do projeto), testes do filtro |
| F8.09 #1, #2 | os 3 ganchos da `RevisitSession`: `intercept` no começo do `planFor`, `entered(e)` na 1ª linha do `commitEntry` (o `EntryPlan` ganhou `revisit?`), `halted()` no `halt`; `Game.start({ chapter: { mode: 'replay' } })` | `dom-f8-revisit` (o caso "sem os ganchos" virou "ligados no próprio jogo"), `dom-f8-s0-window` (`replayState().active`), `player/e2e-f8-revisit` (o 2º caso roda) |
| F8.14 #1 | `commitEntry`: depois de `onSlideEntered`, `run.view.refresh()` quando `passageVersion` mudou | `dom-f8-oncall-2b` + `dom-f8-passage` (regressão) |
| F8.15 #1 | `sensitiveContextOf(project.player, (s) => log('info', describeSensitiveSwap(s)))` no `loadResolved` | `dom-f8-oncall-2b` (troca registrada sem montar nada), `player/e2e-f8-sensitive` (o plugin se desliga sozinho) |

**Decisão:** o contorno `pendingPassage` (`core/passage.ts`) FICA. O slide novo é montado e mostrado durante a
transição ANTES do `commitEntry`; sem o contorno, os quadros da transição mostrariam `here`/`times` de antes da entrada e
o `refresh()` corrigiria com um salto visível. Com os dois, a transição já sai certa e o `refresh()` cobre os limites
conhecidos do contorno (o `goto` para o slide do chamador com o `call` aberto).

**Ficam para a F9 (com motivo):** F8.04 #4 (confirmar o `newGame` com progresso no título desenhado: precisa de um evento
novo do jogo para o player abrir o `confirmDialog`; o "Pronto quando" não o mede); F8.07 #3 (vibração no início real do
grupo, não na entrada do slide — mexe no relógio da linha do tempo); F8.07 #5 (`flag(id)` cair no `default` da
`GameOption` — o player já grava o padrão no perfil com `seedGameOptions`); F8.15 #2 (refazer o slide atual ao trocar a
opção sensível nas Configurações) e o `Game.hold` opcional; F8.15 #3 (miniatura do save e mundo sem a imagem
sensível — dono de `dom/saves.ts`/render do mundo).

**Portão do pacote:** `npx vitest run` no `runtime`: **53 arquivos / 622 testes verdes**; typecheck das 2 configurações.

## F8 — fechamento da F8 (arquiteto de plantão; 28/10/2026)

Pedidos da F8.AC e da F8.10 aplicados (teste: `test/dom-f8-close.test.ts`, 4 casos; aditivos, nenhum campo do formato):

- **Escolhas da sobreposição da pausa no teclado** (`dom/game-runtime.ts`): `onAction` deixou de excluir `run.overlay`
  das escolhas (↑/↓/Enter) e `openOverlay` chama `initChoices` (a escolha inicial aparece marcada). A pausa
  desenhada anda pelo teclado como qualquer slide com `choices`.
- **`GameEvent` `saveLoaded`** (`dom/game.ts`, novo membro da união): a AÇÃO `load` (um slot ou `latest` — o Continuar
  do título desenhado) emite `{ type: 'saveLoaded', slot, save }` logo antes de entrar no slide do save; o
  `start({ save })` não emite (quem chamou já sabe). O player reconstrói o histórico de falas com ele.
- **IndexedDB preso** (`dom/storage.ts#createIndexedDbBackend`): `UnknownError` ao abrir tenta de novo
  `RUNTIME_CONFIG.idbOpenRetries` (5) vezes a cada `idbOpenRetryMs` (500 ms); os outros erros desistem na hora (rede de
  segurança do pacote Windows, pedida pela verificação da F8.10).
- **Para a F9** (motivo): expor a ocupação do cache de pré-carga (`decodedMB`) num gancho de teste — a AC mede as
  imagens montadas e o heap; a ocupação exata é diagnóstico, não critério.

## PE16 — toque no menu de escolha (depois da F8, lote A; 29/10/2026)

Pedido do jogo de teste: no player de produção, Edge 800×360 (celular deitado), os botões de um menu de escolha no alto
mediam ~34 px de altura (52 pt × escala 2/3); a regra do VNbobo é alvo ≥ 44 px. Dono: `src/dom/choice-targets.ts`
(novo), `test/dom-choice-targets.test.ts` (novo) e a LIGAÇÃO de uma linha no `GameRuntime#mount`
(`src/dom/game-runtime.ts`, + 1 import). Nenhum campo do formato, nenhuma mudança no gerador (os bytes e IDs de um
projeto regenerado não mudam), barril intocado (o módulo é interno).

### Feito

- **`choiceTargetSlide(slide, project, host, win, layoutObjects)`** antes do `renderSlide` no `mount` (modo `player`):
  os itens de `Slide.choices` que são FORMAS na raiz, sem rotação, ganham altura ≥ `player.minTouchPx / escala` pt
  (+0,05 pt de folga contra arredondamento). Itens em LINHAS (faixas verticais sobrepostas = mesma linha; grade 2×2 =
  2 linhas), reempilhadas com a ordem, os vãos (encolhidos por igual se preciso) e o CENTRO do menu; presas ao palco
  com 6 pt de margem; nunca entram numa caixa com TEXTO nem numa vaga do layout (`ResolvedSlide.layoutObjects`) que o
  menu original não tocava. Se nem com vão zero couber entre elas, vale o palco todo e os itens vão para o FIM da lista
  de objetos (desenhados por cima: uma caixa de fala desenhada depois não tapa a opção — o teste de toque daria a
  caixa). Se nem no palco couber (palco minúsculo), a maior altura que cabe.
- **Nada a fazer = o mesmo `Slide`** (referência): PC grande, itens já altos, slide sem menu. 1280×720 fica igual ao de
  antes (52 pt = 69,3 px).
- **Escala** = `fitStage` do `host` do palco na montagem; celular EM PÉ (`(orientation: portrait) and (pointer:
coarse)`) com jogo de paisagem: a escala do aparelho DEITADO (o slide de escolha fica sob o "Gire o celular"; o
  menu não nasce gigante ao girar).

### Decisões (com o motivo)

- **No runtime, na montagem, e não no gerador:** a altura certa depende da ESCALA (do viewport); 66 pt fixos no gerador
  dariam 88 px no PC e ainda 25 px a 360×640; e mudar o gerador mudaria os bytes dos projetos já gerados.
- **Só projeto NÃO importado** (`Project.import` ausente): nos jogos importados o menu é arte do autor (fidelidade); o
  teste de toque já amplia o ALVO deles (`HitTestOptions.minTargetPt`). Imagem, grupo e objeto girado também ficam
  (redesenhar a caixa distorceria a arte); o alvo deles continua ampliado pelo hit test.
- **Centro do menu preservado**, não o topo: vale igual para `alto`, `baixo`, padrão e posições livres; preso às
  margens e às caixas de texto.
- **O texto das opções não escala com o "Tamanho do texto"** (F8.07 só escala `dialogue`/`speaker`, `render`): medido
  com 1,0 e 1,5 — o menu não muda e não encosta na caixa de fala maior.

### Medido (29/10/2026; Windows 11, Edge headless instalado, build de PRODUÇÃO pela CLI, projeto SINTÉTICO gerado de

`local/.cache/f8f/TOQUE/roteiro/` — 5 menus: 3 no alto, 2 padrão, 4 no alto, 3 com texto longo, 4 embaixo; porta 6720;
`local/.cache/f8f/TOQUE/measure.mjs`, relatório `depois.json`, prints em `depois/`)

Altura MÍNIMA dos botões (`getBoundingClientRect`), "dentro" = todo botão dentro do palco e da janela, sem sobrepor;
"toque" = o teste de toque do runtime acerta o botão (`__vnbobo.objectPoint` exato):

| Viewport      | Antes (pt × escala)                      | Depois (texto 1,0 e 1,5 iguais)                                                                                                                  |
| ------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 800×360 toque | 34,7 px (52 pt); 29,1 px no de 4 no alto | **44,1 px** nos 5 menus, dentro, toque 16/16                                                                                                     |
| 640×360 toque | 34,7 px; 29,1 px                         | **44,1 px** nos 5, dentro, toque 16/16                                                                                                           |
| 360×640 (PC)  | 19,5 px; 16,4 px                         | **44,0 px** nos 5, dentro, toque 16/16 (o de 4 opções não cabe acima da caixa de fala: passa POR CIMA dela, a última opção cobre parte da caixa) |
| 1280×720      | 69,3 px; 58,2 px                         | igual (69,3 / 58,2 / 49,2 px — nada muda)                                                                                                        |

Texto longo (2 linhas): a caixa de texto mede 34,4 px dentro do botão de 44,1 px (cabe). Menu `baixo` de 4 opções a
800×360: cresce para cima e termina acima da caixa de fala. 0 erro de página, `errors()` vazio nos 4 viewports.

**Outros alvos do player** (os mesmos 4 viewports): ❚❚ e botão do menu rápido 44×44; itens do menu rápido 164×44;
pausa nativa 320×44 (+ tela cheia 44×44); título nativo e "Toque para jogar" 320×44 — **nada < 44 px**. **Título
DESENHADO** (`@botao … em=…,14%`): 50,4 px a 800×360/640×360, 100,8 px a 1280×720, **28,3 px a 360×640** (só no PC em
janela em pé: no celular em pé um jogo de paisagem pede para girar). O `@botao` padrão (66 pt, `SCREENPLAY_CONFIG.button`)
dá 44 px a 360 px de altura e 24,8 px a 360×640 — registrado; não é menu de escolha (fora deste pedido).

### Testes (`test/dom-choice-targets.test.ts`, 14; happy-dom)

2/3/4 opções a 800×360 (≥ 44 px, dentro, ordem, centro, largura/x e outros objetos intactos); retrato 0,375 com 4;
alto preso em cima, baixo preso embaixo; PC, itens altos e slide sem menu = o mesmo objeto; imagem/girado intactos;
grade 2×2; palco minúsculo; menu `baixo` evita a caixa de fala; sem lugar → por cima (ordem de desenho); `avoid` (vaga
sem texto) e o menu que o autor pôs sobre a caixa; escala (retrato de toque = deitado); projeto importado intacto; no
JOGO: o elemento montado a 800×360 com ≥ 44 px e a 1280×720 com os 52 pt do autor.

**Portão:** `npm run gate -- runtime --paths …` verde (typecheck 2 configurações, **58 arquivos / 649 testes**, 5
pulados); `vitest --project player` 39 arquivos / 288 verdes (regressão).

### Limites e pendências

- A escala é lida na MONTAGEM: redimensionar a janela com o menu aberto não refaz o menu (o próximo slide já usa a
  escala nova); a barra de endereço do celular que aparece depois pode tirar alguns px (44 → ~39 px num 800×320).
  Refazer na hora pediria reentrar no slide (`rollback` do instantâneo de entrada) — fica para quem quiser pagar isso.
- Título desenhado a 360×640 (acima): é do autor/gerador (`@botao`); o hit test já amplia o alvo.

### Pedidos

Nenhum obrigatório. Opcional ao arquiteto de plantão / dono do `screenplay`: se a regra dos 44 px valer também para os
`@botao` em janela em pé de PC, o mesmo `choiceTargetSlide` pode cobrir objetos com `ui: true` e clique (hoje só
`Slide.choices`), com a mesma regra de projeto não importado.

**Situação (plantão, 29/10/2026):** a ligação no `mount` está feita e registrada no `docs/CONTRATO_MUDANCAS.md`; o
opcional dos `@botao` (`ui: true`) fica PENDENTE (não pedido pelo jogo de teste; registrado lá).

## PE23 + limite do PE16 + toque — menu de escolha só com as VISÍVEIS (depois da F8, lote B; 29/10/2026)

Pedido do jogo de teste: o gerador põe as opções de `@escolha` pelo número TOTAL escrito; no jogo a opção com condição
falsa (`visibleWhen`) some e deixa o lugar VAZIO (num interrogatório de 5 opções com 2–3 visíveis, a pilha fica com
buracos e uma opção isolada cai na altura dos rostos). Dono: `src/dom/choice-targets.ts`, a ligação em
`src/dom/game-runtime.ts` (montagem, `refresh`, `show`/`hide`, `resize`) e `test/dom-choice-targets.test.ts`. Nenhum
campo do formato, nada no gerador (regenerar um roteiro dá os mesmos bytes e IDs), barril intocado.

### Feito

- **Só as VISÍVEIS na pilha** (`fitChoiceTargets` com `visible`): a mesma regra por LINHAS do PE16, contando só as
  linhas com alguma opção visível — mesma ordem, os mesmos vãos do autor, centradas onde a pilha INTEIRA estava, dentro
  da mesma faixa (entre as caixas de texto/vagas do layout; preso a ela quando a pilha passa da borda). O piso de altura
  (≥ `minTouchPx`) é calculado sobre as visíveis (3 de 5 cabem com ≥ 44 px onde as 5 não caberiam). As escondidas ficam
  onde a pilha inteira as poria. Vale em qualquer escala: no PC as alturas ficam as do autor e só os buracos somem.
  Todas visíveis e altas = o MESMO `Slide`.
- **Visibilidade como o render avalia** (`choiceVisibility`): mundo `visible:false` (pela linhagem,
  `effectiveOverrideOf`) ou `visibleWhen` falso escondem; o `hidden` base NÃO conta (opção que entra por animação já
  tem o lugar dela).
- **Com o menu aberto (`ChoiceRefit`, um por slide montado com menu, fora do HUD):** variável trocada (`refresh`),
  `show`/`hide` do mundo e `resize` da janela/`visualViewport` refazem o menu MONTADO — `setPosition` nos handles +
  `invalidate`, sem remontar: estado, animações, sons e ações de entrada ficam (teste: `onEnter` roda 1 vez; Edge: os
  MESMOS nós DOM). Chave (escala + bits de visibilidade) igual = nada feito. Objeto que o mundo já moveu (`x`/`y` no
  override) fica onde está.
- **Alturas no reajuste:** o render não redimensiona um objeto montado (sem `setSize`, Pedido abaixo) — ficam as da
  montagem; para o ALVO de toque continuar ≥ 44 px, o vão cresce (se preciso) até os CENTROS ficarem a
  `minTouchPx / escala` pt (o hit test amplia cada alvo a esse mínimo e o mais próximo vence). Com `setSize` no
  handle, as alturas também são refeitas (já coberto por teste com handle falso).
- **Importado de verdade no build publicado (defeito do PE16 achado na medição):** o `vnbobo build` tira
  `Project.import` (`cli` `publishedProject`, F7 B1), então no jogo PUBLICADO o menu de um projeto importado ERA
  ajustado. Contorno no runtime (`choiceFitApplies`): além de `project.import`, o slide que nasceu no PowerPoint (ID
  local = sldId em dígitos, `parseSlideId`) fica intacto. Slide criado no VNbobo (ULID) é ajustado. Os testes passaram a
  usar ID de slide ULID (`c.s01J…`) para os menus gerados.
- **Celular em pé** com jogo de paisagem: a escala continua a do aparelho deitado (o "Gire o celular" cobre o palco) —
  girar não muda a chave, nada é refeito; ao voltar, o menu está igual (44,05 px, mesmos nós).

### Medido (29/10/2026; Windows 11, Edge headless instalado, build de PRODUÇÃO pela CLI; projeto SINTÉTICO gerado do
roteiro em `local/.cache/f8g/MENU/roteiro/` — `@escolha` de 5 opções, 2ª `se=viu_noite`, 3ª `se=!viu_noite`, 4ª
`se=viu_carta`, flags trocadas pelo PRÓPRIO jogo num toque/clique real; "importado" = a mesma cópia com `import` e o
slide do menu com ID de PowerPoint; portas 6721/6722; `local/.cache/f8g/MENU/measure.mjs`, `depois.json`, prints em
`depois/`)

`getBoundingClientRect` das opções visíveis; "alvo" = faixa vertical em que o hit test do runtime (toque,
`minTargetPt` da escala) acerta a opção, passo de 0,5 px:

| Viewport          | Importado (= antes: buracos)              | Gerado (depois)                                                                     |
| ----------------- | ----------------------------------------- | ----------------------------------------------------------------------------------- |
| 800×360 toque     | 1,3,5: 34,7 px, vãos 50,7/50,7 px          | 1,3,5 · 1,2,5 · 1,2,4,5: **44,05 px**, vãos 8,0 px (12 pt), centro 200 pt, alvo 48,5 |
| 640×360 toque     | igual ao de cima                          | igual ao de cima                                                                    |
| 360×640 (PC)      | 19,5 px, vãos 28,5/52,5 px; alvo 33,5–34  | **44,02 px**, vãos 4,5 px (12 pt), alvo 46,5 (pilha presa acima da caixa de fala)    |
| 1280×720          | 69,3 px, vãos 101,3/186,6 px              | **69,3 px (52 pt do autor)**, vãos 16 px (12 pt), centro 200 pt — só sem buraco      |

Com o menu ABERTO: `setVar` (1,2,4,5 → 1,2,5) refaz sem buraco, mesmos nós, mesma entrada; redimensionar 1280×720 →
800×360/640×360 → 34,7 px de arte, vão 9,4 px, **alvo 44,5 px**; → 360×640: 19,5 px de arte, vão 24,5 px, alvo
43,5–44 px (o passo da medição é 0,5 px); 360×640 → 800×360: 78,3 px; volta ao tamanho inicial = os números da
montagem, os mesmos nós, o mesmo slide. Toque em pé (800×360 → 360×640 num aparelho de toque): "Gire o celular",
nada refeito. Importado: o menu fica com os buracos do autor em todos os casos. 0 erro de página, `errors()` vazio.

**Toque (opcional) — título desenhado (`ui: true` com clique):** alvo medido pelo hit test: 54,5 px a 800×360/640×360
(arte 50,4), 108,5 px a 1280×720, **41/44/41 px a 360×640** (arte 28,3 px; "Continuar" desabilitado sem save). A
360×640 o alvo já é ampliado; o que o limita é a DISTÂNCIA entre os botões da grade 2×2 (102,6 pt = 38,5 px entre as
linhas — o mais próximo vence): mais alvo só sobrepondo o vizinho ou mexendo na arte, e esse caso só existe em janela
em pé de PC (mouse; o toque nem usa a ampliação); no aparelho de toque em pé o jogo pede para girar. Nada corrigido.

### Testes (`test/dom-choice-targets.test.ts`, 23; happy-dom)

PE23 puro: PC sem buraco (vão 12 pt, ordem, centro, 52 pt); todas visíveis = o mesmo slide; uma só no centro; 800×360,
640×360 e 360×640 ≥ 44 px sem buraco; grade 2×2 com linha inteira escondida; importado e slide de PowerPoint no build
publicado intactos. `ChoiceRefit`: variável trocada (nada mudou = nada feito), redimensionar sem `setSize` (só posições,
centros a ≥ 66 pt na escala 2/3) e com `setSize`. No jogo: o toque troca a flag com o menu aberto → sem buraco, mesmos
elementos, `onEnter` 1 vez; `resize` 1280 → 800 refaz sem remontar.

**Portão:** `npm run gate -- runtime --paths src/dom/choice-targets.ts src/dom/game-runtime.ts
test/dom-choice-targets.test.ts` verde.

### Limites

- Sem `setSize` no render, a ARTE das opções fica com a altura da montagem ao redimensionar a janela com o menu aberto
  (o alvo de toque fica ≥ 44 px pelo vão); o próximo slide já usa a escala nova. A ordem de desenho também fica a da
  montagem.
- A visibilidade por timeline (opção que aparece por animação) não conta: o lugar dela é reservado desde o começo.

### Pedidos

- **render (opcional):** `ObjectHandle.setSize(w: number, h: number)` (`packages/render/src/index.ts` `ObjectHandle`,
  implementação em `src/node.ts` junto de `setPosition` — refazer a caixa, a pintura e o texto do nó montado). O
  `ChoiceRefit` já o usa se existir (`ChoiceHandle.setSize?`), sem outra mudança.
- **cli (opcional, arquiteto/dono do `build`):** o `publishedProject` (`packages/cli/src/commands/build.ts`, `delete
  p.import`) poderia manter um marcador sem dados do original (ex.: `import: { profile: '', importerVersion: '', sources:
  [] }`) para o runtime saber que o projeto é importado; até lá vale o contorno pelo ID de slide do PowerPoint.

### Resposta do plantão (29/10/2026)

- **render — ATENDIDO:** `ObjectHandle.setSize(w, h)` no render (`src/index.ts`, `src/node.ts`: troca `object` por uma
  cópia com a caixa nova e refaz caixa, geometria, pintura, texto e o reajuste da fala; grupo, medida inválida ou igual
  = nada; a imagem pronta do PowerPoint deixa de valer para esse nó). O `ChoiceRefit` passou a redimensionar as ALTURAS
  ao girar o celular/redimensionar com o menu aberto (alvo ≥ 44 px pela arte, o vão do autor fica); o caminho sem o
  método (só posições) continua para handles sem ele. Teste no jogo ajustado (alturas ≥ 44 px e vão de 12 pt depois do
  `resize`); teste novo do render (`setSize (PE23)…`).
- **cli — NÃO feito (decisão):** manter um `import` vazio no projeto publicado mudaria os bytes de TODO jogo importado
  já publicado e criaria um marcador que o formato não define; o contorno pelo ID de slide do PowerPoint (dígitos)
  cobre o caso e não depende do `build`. Reabrir se surgir projeto importado com IDs de slide não numéricos.

## Depois da F8: PE30, PE31, PE33, PE34 e PE37 — a parte do runtime (trilha RUNTIME; 30/10/2026)

Dono: trilha RUNTIME do lote PE25–PE37 (desenho, formato e divisão no `docs/CONTRATO_MUDANCAS.md`, seção "Depois da
F8: pedidos das telas desenhadas e do jogador"). Repros reescritos com nomes SINTÉTICOS; nada de jogo de verdade.

### Feito

- **PE31 (intérprete):** `core/actions.ts` — `ActionHost.confirm?(req: ConfirmAsk, signal)` (opcional); `menu`
  `title`/`chapters` e `newGame` com `confirm: true` perguntam antes (suspensão: ponto de avaliação das regras antes,
  como `prompt`); Sim = segue, Não = nada acontece (no `newGame`, a navegação acumulada antes dele fica), abortado
  (slide saiu) ou falha da interface = nada acontece (falha registrada como `warn`); sem `host.confirm` = segue sem
  perguntar (como antes); nos outros menus o `confirm` é ignorado. `core/menu.ts` — `ConfirmAsk` (o mesmo formato do
  `ConfirmRequest` do `GameUi`; o núcleo puro não importa o DOM) e `confirmKindOf(a)`. No jogo
  (`dom/game-runtime.ts#makeHost`): `confirm` só quando o `GameUi` tem `confirm` — chama `ui.confirm({kind}, signal)`
  com o sinal da lista (`settleOnAbort` → `false`), contando como interface aberta (`uiOpen`).
- **PE34 (intérprete):** `return` com a pilha VAZIA e `else` roda o `else` no lugar do `fallback` (lista aninhada, mesmo
  acumulador — a última navegação vence); com quadro na pilha, o `else` é ignorado; `else: []` = nada.
- **PE30 (revisita com alcance):** `NavigationRequest.startChapter.until` (só com `replay`); `dom/revisit.ts` — o
  bilhete guarda `until` (o pedido > `PlayerSettings.replayUntil`) e a seção do slide em que a revisita começa; com ele
  ativo, `intercept` encerra a revisita (o mesmo `back()` do `endShow`: partida devolvida a quem abriu, ou o título;
  `replayState` inativo) quando o jogo ENTRARIA fora do alcance: pedido `slide` (exceto `via` `call`/`return`),
  `startChapter` comum para fora, `endShow` que iria a um `returnTo` próprio fora. A pausa (sobreposição) não passa
  por `planFor`: não conta. `ReplayState.until` (aditivo; só aparece com alcance — o `toEqual` dos testes da F8.09
  continua valendo). A lista nativa de Capítulos (`start({ chapter: { mode: 'replay' } })`) pega o `replayUntil`.
- **PE33:** `dom/choice-targets.ts#planChoices` — o `stack` devolve topo/pé; a pilha das VISÍVEIS usa
  `ChoiceMenu.align`: `top` começa no topo da pilha inteira, `bottom` termina no pé dela, `center`/ausente = o PE23
  (bytes iguais). Vale também no reajuste com o menu aberto (`ChoiceRefit`, mesma função).
- **PE37:** `dom/choice-targets.ts` — `uiTouchRects` (puro), `uiTargetsApply`, `uiTouchHit`, `uiTouchView` (regra no
  topo do arquivo); ligado no `attachInput` do `GameRuntime` (`view: () => uiTouchView(v, project)`, a MESMA visão
  embrulhada por montagem — `WeakMap` + `Proxy` que só troca `hitTest`). Nenhum objeto muda (arte intacta).

### Decisões (com o motivo)

- **PE37 pelo teste de toque, não pelo slide:** "sem mexer na arte" exclui crescer/mover o botão (o que o PE16/PE23 faz
  com as opções). O render já amplia o alvo CENTRADO; o que faltava era crescer para o lado LIVRE quando um vizinho come
  metade do vão. O retângulo novo só vale onde o render deu `null`, e o render confere o ponto de novo com ampliação
  ilimitada (o mais perto ACIMA do pintado): nada pintado por cima e nenhum alvo mais perto — o vão livre e a ordem de
  desenho continuam sendo do render. Sem mexer no `browser.ts` nem no `render/**`.
- **PE30: `call`/`return` e `gameOver` não contam como saída** — uma tela de consulta chamada da revisita (PE34) volta;
  a tela de fim de jogo e o `retry` da revisita seguem as regras da F8.09.
- **PE31: Não no `newGame` mantém a navegação acumulada antes** (a lista segue como se a ação não estivesse lá),
  coerente com "Não = nada acontece".
- `core/chapter-start.ts` não precisou mudar (o alcance é da sessão, não do estado).

### Medido (30/10/2026; Windows 11, Edge headless instalado; máquina CARREGADA por outra sessão)

- **PE37, Edge** (`test/e2e-pe37.test.ts`, página `test/e2e-logic/` em build de produção, servidor em 6720–6729,
  toques de verdade a cada 1 px numa linha vertical pelo centro; palco 960×540, botões `ui` de 200×67,5 pt a 30 pt um do
  outro): **360×640 — alvo A 44 px, B 44 px** (antes do PE37: **40 px** cada, a ampliação centrada do render dividindo
  o vão; a arte segue 25,3 px), nenhum toque contou para os dois; **800×360 — 45/45 px** (arte 45,0 px: igual);
  **1280×720 — 90/90 px** (arte 90,0 px: igual); **slide com sldId do PowerPoint a 360×640 — 40/40 px** (= antes).
  (O "~28 px" do S0 era leitura de código; o botão SOZINHO já tinha 44 px pelo render — o caso que falhava é o do
  vizinho perto.)
- **PE33:** menu de 4 (2ª e 3ª escondidas) nas escalas 4/3, 2/3 e 0,375: `top` → 1ª visível no topo da pilha inteira,
  `bottom` → pé da última no pé dela, ambos ≤ 0,5 px; sem `align` = os mesmos objetos do `center`.
- **Portão** `npm run gate -- runtime --paths <meus caminhos>`: typecheck ok (2 configurações), prettier ok; vitest
  694/695 (5 pulados) — a única falha foi o teste de TEMPO `core-f8-passage` (F8.14 g, "p95 com a passagem − sem ≤ 1
  ms": 6,0 → 7,4 ms e 8,9 → 11,0 ms com a máquina cheia), que passa SOZINHO (0,30 → 0,33 ms; 13/13, duas vezes) e não
  toca código deste lote. Novos: 39 testes em 7 arquivos.

### Testes (novos)

`pe31-confirm` (8, núcleo: Sim/Não/ausente, outros menus, abortado, falha), `pe34-return-else` (5, núcleo: pilha
cheia ignora `else`, vazia roda `else` goto/menu, sem `else` = antes), `pe34-screens` (5, happy-dom: Ver → P2 →
Índice → Voltar volta a `menu.s1` com pilha 1 → 0; índice sem `call` → título; pausa desenhada `call` + `return` volta
ao MESMO slide sem pausa; `GameUi.confirm` Não = pausa aberta no mesmo slide, Sim = título), `pe30-revisit-until` (7,
happy-dom: `section` em a1 volta no fim de a1; `section` com `at` em a2; `chapter` nunca entra em `b`; sem alcance
entra em `b`; `replayUntil` no botão sem `until` e na lista nativa de Capítulos; pausa e `call`/`return` não contam),
`pe33-align` (6), `pe37-targets` (7, puro + visão montada), `e2e-pe37` (1, Edge). Os testes da F8.09
(`dom-f8-revisit`, `core-f8-revisit`) e do PE23 (`dom-choice-targets`) intocados e verdes.

### Correção final (verificação da trilha RUNTIME; 30/10/2026)

- **PE30 — o alcance sobrevive ao `retry` e ao `startChapter` comum dentro dele** (defeito confirmado: o `retry` sem
  checkpoint e o `startChapter` comum ao MESMO capítulo criavam um bilhete sem `until`, e a revisita seguia para a
  seção/capítulo seguinte). `planReplay`, com uma revisita em andamento e sem `until` no pedido, mantém o `until` e a
  seção do bilhete (recomeçar não alarga o alcance); o bilhete guarda também o slide em que a revisita `'section'`
  começou (`start`), e o `retry` sem checkpoint recomeça NELE (o começo do capítulo pode ser de outra seção). Sem
  alcance, tudo como na F8.09. Testes novos em `pe30-revisit-until` (+2: `gameOver` + `retry` numa revisita
  `'section'` começada em a2 recomeça em `a.s3` e ainda termina no fim de a2; `startChapter` comum ao mesmo capítulo
  em `until: 'chapter'` mantém o alcance e nunca entra em `b`).
- **PE37 — a arte SEM ação pintada por cima** (defeito confirmado: um título 2 pt acima do botão, pintado depois dele,
  fazia o render recusar a metade de cima e o alvo ficava em 31 px a 360×640 / 37 px a 800×360). `uiTouchRects` ganha
  `obstacles` (aditivo): a arte pintada visível sem ação (folha, ou grupo com `raster`; `hit: 'none'`, invisível e
  opacidade 0 fora — lidos do nó do render quando ele expõe `visibleInChain`/`opacityInChain`, senão conta como
  pintada) que vem DEPOIS do botão na ordem de desenho (`TouchBox.order` = a ordem DFS do `SlideView.objects`) para a
  direção na BORDA dela (não no meio do vão: o render recusa o ponto já ali) e o que falta vai para o lado livre (o
  `growSpan` de sempre). A arte por baixo (cenário, moldura de fundo) e a que toca o botão (o rótulo dele) não contam.
  **Edge** (`e2e-pe37`, caso novo: botão `ui` 200×40 pt, título sem ação 2 pt acima pintado depois, nada embaixo):
  **360×640 → 44 px** (arte 15 px; antes 31), **800×360 → 44 px** (arte 26,7 px; antes 37), **1280×720 → 53 px** (=
  arte 53,3 px); o caso de antes igual (44/44, 45/45, 90/90, sldId 40/40); 0 toques duplos.
- **`test/pe37-edge.test.ts` → `test/e2e-pe37.test.ts`** (minor confirmado): agora roda no `runtime-e2e` (serial,
  grupo 1), como os outros testes com Edge do pacote.
- **Portão** (`npm run gate -- runtime --paths <meus caminhos>`, duas vezes): typecheck ok, prettier ok, vitest 698/699
  (5 pulados) — de novo só o teste de TEMPO `core-f8-passage` (F8.14 g) com a máquina carregada; SOZINHO 13/13 (duas
  vezes). Não é deste lote (o pedido ao arquiteto de pôr esse teste no grupo serial segue registrado).

### Pendências

- O player liga o `GameUi.confirm` (trilha PLAYER); sem ele o jogo segue sem perguntar (como antes).
- PE37 vale só no TOQUE (`pointerType` touch); no mouse o alvo é o desenho (como antes).

### Plantão (fechamento dos PE25–PE37, 30/10/2026)

- **Pendência acima resolvida:** o player liga o `GameUi.confirm` (`player/src/app.ts` → `confirm.ts#gameConfirm`).
- **Evento `saveRefused`** (`GameEvent`, aditivo; pedido do PLAYER): a AÇÃO `save` com slot recusada sai como
  `{ type: 'saveRefused', slot, reason: 'title' | 'replay' }`, logo depois do registro `warn` de sempre
  (`SavesHost.refused?`, opcional, ligado no `game-runtime.ts`). O `Game.save` manual continua lançando
  `TitleSaveRefusedError`/`ReplaySaveRefusedError`.
- **Barril:** `TITLE_SAVE_REFUSED_TEXT`, `TitleSaveRefusedError` e `ReplaySaveRefusedError` exportados (o player usa o
  texto daqui, sem duplicar).
- **Texto da confirmação** (privacidade): "O progresso não salvo será perdido." no lugar da frase anterior (que
  coincidia com um texto de jogo da lista privada).
- **`core-f8-passage`** (F8.14 g, teste de TEMPO) passou para o projeto serial `runtime-e2e` (grupo 1, um arquivo por
  vez; `vitest.config.ts` o exclui, `vitest.e2e.config.ts` o inclui) — os limites não mudaram.
- Teste novo: `test/oncall-pe36-save-refused.test.ts` (3).

## Depois da F8: PE38, PE40, PE41 e PE42 — a parte do runtime (trilha RUNTIME; 30/10/2026)

Desenho do S0 em `docs/CONTRATO_MUDANCAS.md` ("Pedidos da adoção da v0.6 (PE38–PE42)"). Repros SINTÉTICOS (nada de
nenhum jogo de verdade). Projetos importados (sem `titleSlide`, sem `saveable: false`, sem `on.confirm`): nenhum
caminho novo é tomado (atalho `placeRuled` em `saves.ts`); nenhum campo de save mudou (saves antigos carregam iguais).

### Feito

- **PE40 (`dom/saves.ts`)**: `isSaveablePlaceOf(project, place)` (a regra `isSaveablePlace` do formato com o atalho
  "projeto sem lugar que não grava = grava"); `GameSaves.refusal(state)` — a decisão única (`replay` > `title` >
  `place`); `save` manual lança `PlaceSaveRefusedError`; a ação `save` com slot registra `warn` com
  `PLACE_SAVE_REFUSED_TEXT` e emite `saveRefused { reason: 'place' }`; `writeSave` (automático e ação) não grava num
  lugar que não grava; `latest()` passa `accept` ao `SaveStore.latest` (o `load latest`, a base da revisita e do
  `startChapter` — com e sem `chapter`); `hasSave()` = o índice (`storage.indexed()`) filtrado pela regra (sem índice:
  o `hasSave` cru, como antes). O save antigo segue na lista e carrega por `read`/`load` com slot.
- **PE40 (`dom/game-runtime.ts`)**: `Game.saveBlock()` — `null` com o jogo parado/sem estado; `'replay'` pela leitura
  pública `replayState()` (o player que a substitui vê a recusa coerente); senão `saves.refusal(state)` (com a pausa,
  o slide de BAIXO).
- **PE41**: `completeChapter` com a revisita ativa não escreve no perfil (nem `completedChapters`, nem
  `profileVersion`, nem a gravação do perfil) e registra `info`; `justCompleted` como antes. `replaying()` ligado no
  contexto do jogo (`GameEvalEnv.replaying`); a visão de uma entrada MONTA com o valor que ela vai ter
  (`RevisitSession.activeAfter(e)`, a mesma regra de `entered`, sem mudar nada — `replayPreview`); quando a revisita
  começa ou acaba (`commitEntry`, `halt`), `syncReplay` sobe `profileVersion` (Regras com `replaying()` reavaliam) e
  reavalia as visões.
- **PE42**: no `commitEntry`, entrar no `titleSlide` por qualquer via que não seja `call` nem `return` zera
  `state.callStack` (antes de `enterSlide`). Sem `titleSlide`: nada muda. Plantão (fechamento): o `return` saiu da
  regra — história `call` título `call` tela `return` perdia o quadro da história (achado da verificação); o Voltar de
  uma tela chamada pelo título já chega com a pilha vazia (teste novo em `pe42-title-callstack.test.ts`, 5 testes).
- **PE38**: `Interactions.confirm` — `confirmThen(run, kind, go)` pergunta a `GameUi.confirm({ kind })` ANTES de
  qualquer ação do clique (toque/clique no objeto, a escolha confirmada pelo teclado, objeto do HUD — dono = o slide
  de baixo); Não, o slide saindo ou falha da pergunta = nada (registro `info`/`warn`); sem `ui.confirm` = segue. O
  link de trecho de texto (`run.link.click`) não leva a pergunta do objeto. `browser.ts` não precisou mudar (ele só
  entrega o evento `click`).

### Decisões (com o motivo)

- `saveBlock()` lê a revisita por `replayState()` e não pela sessão interna: um teste do player substitui
  `replayState` na instância; a decisão do Salvar fica igual à que ele vê.
- O filtro do `latest`/`hasSave` só entra com `titleSlide` ou `saveable: false` no projeto: importados fazem a mesma
  chamada de antes (zero custo e zero risco).
- `replayPreview` na montagem: sem ele o 1º slide da revisita só mostraria um objeto `replaying()` depois do
  `commitEntry` (na transição apareceria o valor velho). O teste passa também sem ele (o `syncReplay` reavalia logo
  depois) — ele existe para os quadros da transição.

### Medido (30/10/2026; máquina carregada por outra sessão)

- Antes/depois dos consertos, nos testes novos (repro com o conserto desligado à mão, revertido): PE42 — a pilha no
  título passava de 1 a 2 já no 2º ciclo (`expected length 1 but got 2`), e o `goto` ao título deixava 1; com o
  conserto, 0 nos 10 ciclos. PE40/PE41/PE38: os critérios abaixo, todos verdes.
- Portão `npm run gate -- runtime --paths …`: typecheck 2 configurações ok; **70 arquivos (69 + 1 pulado), 719
  testes verdes** (5 pulados), 164 s; prettier dos meus arquivos ok.
- Player (sem tocar nele): `pe36-title`, `saves-f8`, `title-f8`, `pe40-place`, `pe41-chapters` — 5 arquivos, 37
  testes verdes com este runtime.

### Testes (novos; happy-dom)

- `test/pe40-place-save.test.ts` (6): ação `save quick` na tela launcher → nada gravado, `saveRefused 'place'` depois
  do `warn`; `Game.save` lança `PlaceSaveRefusedError`; `saveBlock()` `title`/`place`/`null`; `quick` ANTIGO na tela
  + automático de história mais velho → `latest` = história, `hasSave()` true, `load latest` vai à história, o antigo
  segue na lista; só o antigo (inclusive sem `chapterId`) → `hasSave()` false, `latest` null; `saveable: true` grava;
  sem `titleSlide` grava como antes.
- `test/pe41-revisit-profile.test.ts` (3): revisita de `a` (alcance `chapter`) até o fim → `completedChapters` `[]` (na
  memória e no armazenamento), `completed("a")` falso (`b` bloqueado), registro `info`; fora da revisita → `['a']`;
  `visibleWhen: "replaying()"` visível só na revisita (no 1º slide dela) e some na volta.
- `test/pe42-title-callstack.test.ts` (4): 10 ciclos → 0 em todos; `goto` ao título → 0; `call`/`return` do título
  (PE34) 1 → 0; sem `titleSlide` o `goto` deixa a pilha como antes (1).
- `test/pe38-object-confirm.test.ts` (4): Não = variável e slide iguais; Sim = os dois; sem `confirm` = sem pergunta;
  sem `GameUi.confirm` = segue.

### Pendências

- `setFlag` numa revisita ainda escreve no perfil (anotado pelo S0, não pedido).
- A descrição de `hasSave()` no catálogo (`format/game-functions.ts`, do plantão) diz "algum save" — agora é "algum
  save num lugar que grava" quando o projeto tem `titleSlide`/`saveable: false`.

### Pedidos

- Nenhum (os tipos e o barril do S0 bastaram).

## Depois da F8: PE46 — entrada fria em rede lenta, a parte do runtime (trilha REVEAL; 31/10/2026)

Desenho do S0 em `docs/CONTRATO_MUDANCAS.md` ("Pedidos da validação D7 (PE43–PE46)"). A parte do render (o
`holdUndecoded`) está no `packages/render/CONTRACT.md`.

### Feito

- `dom/game-runtime.ts` (`enter`): a raiz da visão nova fica `visibility: hidden` da montagem até a REVELAÇÃO, que é
  no mesmo passo síncrono do 1º quadro da transição (o `tween` aplica p=0 na hora; sem transição/`cut`, no passo da
  troca). Enquanto o `ready()` espera, o quadro anterior fica parado na tela: a visão nova não pinta pela metade por
  cima dele e o quadro anterior não "volta" quando o esmaecer começa do zero. Falha/abandono: a raiz é descartada como
  antes.
- Teto vencido → `view.holdUndecoded?.({ fadeMs: RUNTIME_CONFIG.revealFadeMs })` (200 ms): cada imagem não
  decodificada aparece só depois do `decode()` dela, com esmaecer. Sem indicador de carregamento (o desenho do S0).
- Teto escolhido A CADA ENTRADA: `export function entryReadyTimeoutMs(explicit, navigator)` — o
  `GameOptions.readyTimeoutMs` dado vence; senão `RUNTIME_CONFIG.readyTimeoutSlowMs` (8.000 ms) com
  `navigator.connection.effectiveType` em `slowConnectionTypes` (`slow-2g`/`2g`/`3g`; o "Slow 4G" do DevTools informa
  `3g`) e `RUNTIME_CONFIG.readyTimeoutMs` (4.000 ms) no resto — sem a API (Firefox/Safari) também. O registro "imagens/
  fontes não ficaram prontas em N ms" mostra o teto usado. A pausa desenhada, o HUD e o `still` continuam com o teto de
  sempre.
- `core/config.ts`: `readyTimeoutMs`, `readyTimeoutSlowMs`, `slowConnectionTypes`, `revealFadeMs`.

### Medido (31/10/2026; Edge headless instalado, build de produção do player, porta 6744; repro SINTÉTICO)

`player/test/e2e-pe46-reveal.test.ts`: cartão de fundo sólido → slide com fundo de ruído 1920×1080 (1,4 MB WebP) e
objeto 1280×720 (~0,6 MB), esmaecer de 400 ms, sem pré-carga, "Slow 4G" do CDP (562,5 ms, 180.000 B/s), amostrado a
cada quadro (lido depois da pintura). `effectiveType` informado: `3g`.

| | antes | depois |
| --- | --- | --- |
| quadros com imagem visível antes do `decode()` | 1.199 | **0** |
| raiz nova da montagem à revelação | 0 ms (visível já na montagem) | 7.999 ms (invisível até o teto) |
| teto | 4.000 ms | 8.000 ms (rede lenta) |
| o cartão "volta" (peso dele na tela sobe) | 1 vez | **0** |
| fundo (decodificado a 12,2 s) inteiro depois do `decode()` | — (pintava em faixas) | 210 ms (≤ 200 + 1 quadro de 16,7) |
| `timing.totalMs` de 20 entradas aquecidas, rede normal (p50/p95) | 418 / 422,1 ms | 417 / 421,2 ms (Δ ≤ 1 ms) |

O "quadro anterior volta" foi REPRODUZIDO antes do conserto (a raiz nova pintava por cima do cartão durante a espera
e a transição a levava para opacidade 0 no 1º quadro).

### Testes (novos)

- `test/pe46-reveal.test.ts` (happy-dom, `decode()` controlado): `entryReadyTimeoutMs` (3g/2g/slow-2g → 8 s, 4g → 4 s,
  sem a API → 4 s, explícito vence); teto vencido = raiz escondida enquanto espera, o slide anterior intocado, entra
  com a imagem segurada (opacidade 0) até o `decode()`; `ready()` a tempo = nada segurado.
- `player/test/e2e-pe46-reveal.test.ts` (Edge; `PE46_OUT=<json>` grava as medidas).

### Pedidos

Nenhum. Projetos importados e saves: nada muda (só estilo da raiz durante a espera; o slide entra no mesmo momento).

## Depois da F8: PE47 — o teto da entrada cobre os pacotes de mídia, a parte do runtime (trilha LOAD; 31/10/2026)

### Feito

- `dom/game-runtime.ts`: `loadResolved` dividido em `resolveRaw` + `prepare` + `finishResolved` (pausa desenhada, HUD,
  captura: como antes — esperam o `prepare` inteiro). A ENTRADA (`enter`; o Continuar, o Carregar, os Capítulos e o
  `?slide=` passam por ela) usa `loadEntry(id, teto)`: o teto `entryReadyTimeoutMs` (4 s; 8 s em rede lenta) conta do
  COMEÇO do `prepare`. Rejeitou antes do teto = o slide não entra (`loadFailed`, como no PE43/PE44). Não acabou =
  monta assim mesmo (o resolvedor dá a URL provisória), o `ready()` recebe o que sobra do teto (≥ 0; sem `prepare`, o
  teto inteiro, igual a antes) e `watchLatePrepare` chama `view.rebindImages({ fadeMs: revealFadeMs })` a cada
  `RUNTIME_CONFIG.LOAD_REBIND_POLL_MS` (250 ms — cada imagem aparece quando o pacote DELA chega) e no fim; rejeitou
  depois de entrar = registro `warn` + `loadFailed { network }` (as imagens que faltam ficam vazias até a próxima
  entrada); o slide saiu antes = o vigia para.
- A pré-carga (`createPreloader.load`) chama `prepare(…, undefined, { background: true })`.
- `core/config.ts`: `LOAD_REBIND_POLL_MS`.
- O par `navigation` do S0 ficou onde estava (`navigate`), sem mudança de contrato.

### Testes

`test/pe47-entry-ceiling.test.ts` (happy-dom, 5): o `prepare` que passa do teto não segura a entrada (provisória → a
URL nova quando o pacote chega); rejeição antes do teto = não entra; rejeição depois = `warn` + `loadFailed`, o slide
fica; `prepare` a tempo = nada muda e a pré-carga pede como fundo; o `load` (Continuar) que falha libera o slide de
origem (o toque seguinte abre o menu). Os 68 arquivos / 711 testes do runtime verdes.

### Medido (Edge, repro sintético do S0: 8 imagens em 8 pacotes = 3.526.810 B × 881.606 B soltas; Slow 4G, sem cache)

`player/test/e2e-pe47-entry.test.ts` (o "antes" = o player de `ed26260` em `player/dist`, mesmo teste):

| Medida | Antes | Depois | Solto |
|---|---|---|---|
| `?slide=` frio: toque → slide revelado | 21.941 ms | **9.050 ms** | 7.239 ms |
| Continuar do título desenhado → revelado | 21.894 ms | **9.025 ms** | 7.148 ms |
| Carregar (slot) do título desenhado → revelado | 21.952 ms | **9.057 ms** | — |
| Fim de todas as imagens (`?slide=`) | 21.941 ms | **22.060 ms** (+0,12 s) | — |
| Quadros com imagem visível pela metade / misses | 0 / 0 | **0 / 0** (782 quadros) | 0 / 0 |
| Rede normal, `timing.totalMs` de 20 entradas aquecidas p50 / p95 | 309,6 / 317,4 ms | 310,3 / 317,6 ms | — |

### Pedidos

Nenhum.

### Fechamento do plantão PE47–PE50 (31/10/2026)

- `watchLatePrepare`: a rejeição DEPOIS da entrada não chama mais `rebind()` (achado da verificação: pedir a URL de
  novo virava um miss com recarga muda que nada religava; o que chegou já foi trocado pela sondagem de 250 ms).
- **Exceção declarada (achado da verificação):** o HUD do capítulo (`syncHud` → `mountHud` → `loadResolved`) e o
  `carryRestore` ainda esperam o `prepare` INTEIRO antes da revelação, fora do teto da entrada. Os projetos sintéticos
  não têm HUD com imagens agrupadas; se um jogo tiver, o HUD passa a usar o `loadEntry` + `rebindImages` (pendente).
- O limite medido da entrada fria com pacotes é **teto + o tempo de UM pacote** (não "solto + 3,5 s": com pacotes
  maiores que as imagens do slide, o site com pacotes espera até o teto).

## Depois da F8: PE52 — a fala espera o fundo, a parte do runtime (trilha VIEW do plantão f8l; 31/10/2026)

### Feito

- `dom/game-runtime.ts`: `backgroundAssetIds(slide, stage, world?)` (exportada para os testes; não entra no barril) — o
  FUNDO do slide resolvido: a imagem de `Slide.background` (`type: 'image'`) e as dos objetos de imagem de 1º nível,
  visíveis no estado inicial (com a visibilidade/imagem do MUNDO), cuja parte dentro do palco cobre
  ≥ `LOAD_BACKGROUND_MIN_COVER` (0,95) dele.
- `loadEntry`: havendo fundo e `prepare`, pede `prepare(fundo)` ANTES de `prepare(todos)` (o player faz o pacote do
  fundo baixar sozinho primeiro — `player/src/media-packs.ts`, `follow`). Venceu o teto e o fundo ainda não chegou:
  espera por ele até MAIS um teto (o mesmo `entryReadyTimeoutMs`, contado do vencimento) antes de montar/revelar — o
  par `navigation` segue aberto (o "Carregando…" continua) e o `ready()` ganha o que sobra do 2º teto para decodificar
  o fundo. O fundo não chega em 2 tetos = revela como antes (registro "nem o fundo, depois de mais um teto"); a
  rejeição dele só encerra a espera (o desfecho é o do `prepare(todos)`, como no PE47: `loadFailed`). Sem `prepare`
  (site solto) ou sem fundo de imagem: nada muda. O `emit` do `reveal` (S0) ficou onde estava.
- `core/config.ts`: `LOAD_BACKGROUND_MIN_COVER: 0.95`.

### Testes (novos; happy-dom)

- `test/pe52-background-first.test.ts` (7): `backgroundAssetIds` (fundo de slide, objeto ≥ 95 %, menor/oculto/em
  grupo fora, mundo); `prepare(fundo)` antes de `prepare(todos)`; teto vencido sem o fundo = sem revelar (só `nav+`),
  o fundo chega → revela com ele e o resto provisório (o vigia troca depois); o fundo não chega em 2 tetos = revela;
  sem fundo = o teto de sempre.

### Medido (Edge headless, repro SINTÉTICO do S0 com o ruído sem azul, Slow 4G, cache desligado; `local/.cache/f8l/view/`)

| | antes (dist 90f5214) | depois |
|---|---|---|
| Continuar frio: revelação | 8.805 ms, 0 imagem `blob:` (fundo vazio) | **8.952 ms**, o fundo `blob:` já na 1ª amostra revelada (4 de 16 arquivos) |
| todas as imagens | 11.028 ms | 11.587 ms (o fundo baixa sozinho primeiro) |
| quadros com pixel azul (B ≥ 150, R ≤ 60, G ≤ 60) | **59** (até 125.023 px) | **0** em 292 amostras (mediana 34 ms entre amostras) |
| "Carregando…" | 494 ms → revelação, 0 buraco | 481 ms → revelação, 0 buraco |
| quadro (rAF) com imagem pela metade depois da revelação | — | 0 |
| misses / avisos de miss | 0 / 0 | 0 / 0 |
| rede normal, `timing.totalMs` de 20 entradas (transição 1 s) p50 / p95 | 1.009,9 / 1.019,8 | 1.013,3 / 1.018,3 (Δ ≤ 3,4 ms) |

### Pedidos

Nenhum.

## Depois da F8: PE54 e R1-02 — o fundo dentro de grupos e a imagem grande seguram a revelação (trilha STAGE do plantão f8m; 02/11/2026)

Desenho: `docs/CONTRATO_MUDANCAS.md`, seção "Pedido da adoção da e8f44aa (PE54)". FORMATO sem mudança (comportamento de
runtime; a geometria e a precedência do mundo vêm do formato: `objectMatrix`/`multiply`/`applyToPoint`,
`effectiveOverrideOf`).

### Feito

- `dom/game-runtime.ts`:
  - `stageImages` (local): anda a ÁRVORE do slide resolvido numa passada, com a matriz acumulada
    `multiply(pai, objectMatrix(o))` (posição com `WorldOverride.x/y`, rotação, espelho; a escala do grupo já vem nos
    filhos). Visível na entrada = o objeto e TODOS os grupos acima: `effectiveOverrideOf(mundo, o)?.visible` (ID >
    linhagem > identidade) e, sem mudança no mundo, `hidden` falso e SEM `visibleWhen` (não há contexto antes de montar
    — a regra do `saveThumbAsset` sem avaliador). Grupo com `raster` válido = UMA imagem (o asset do raster na caixa
    `box`), sem descer; raster `stale` = desce. Imagem trocada no mundo (`setImage`) vale.
  - `coverOf` (local): fração do palco coberta = área da interseção do retângulo transformado com o palco (recorte de
    Sutherland-Hodgman pelos 4 lados — vale alinhado ou girado) / área do palco.
  - `backgroundAssetIds(slide, stage, world?)` (mesma assinatura): o de antes (PE52: `Slide.background` + imagem de 1º
    nível alinhada, regra copiada como estava) ∪ toda imagem de `stageImages` com cobertura ≥
    `LOAD_BACKGROUND_MIN_COVER` (0,95, inalterado). Várias no mesmo lugar = todas as VISÍVEIS (a oculta fica fora). O
    resultado contém SEMPRE o de antes.
  - `entryHoldAssetIds(slide, stage, world?)` → `{ background, hold }` (exportada para os testes; não entra no barril):
    `hold` = UMA imagem visível que não é fundo (asset fora de `background`), a de MAIOR cobertura, se ≥
    `LOAD_HOLD_MIN_COVER`; senão `null`.
  - `loadEntry`: o `prepare` que abre a leva (o "lead" do `MediaPackStore`) passa a ser `background ∪ {hold}` (o fundo
    primeiro na ordem do conjunto). A espera com o teto vencido é por ele — dentro do MESMO teto extra do PE52 (o
    `readyBy` é o mesmo `t0 + 2 × teto`; nenhum teto a mais). Sem `prepare` (site comum) nada muda; em rede boa o
    `prepare` acaba dentro do teto e nada espera.
- `core/config.ts`: `LOAD_HOLD_MIN_COVER: 0.4`.

### Decisões (com o motivo)

- **Limite do R1-02 = uma imagem, a maior, se cobrir ≥ 40 % do palco.** Uma CG (~60 %) entra; um personagem (~30 %) e as
  miúdas não — segurar várias imagens faria a revelação esperar quase o slide inteiro (o PE47 existe para não esperar).
  Uma só, dentro do teto extra que já existia: a revelação nunca passa de 2 tetos (16 s em Slow 4G).
- **`backgroundAssetIds` = antigo ∪ árvore** (em vez de só a árvore): a regra do 1º nível do PE52 não olhava
  `visibleWhen` nem identidade; com a união, todo slide que tinha fundo continua com ele (conferido nos importados).
- **`visibleWhen` sem o mundo mostrar não conta** dentro da árvore (decisão do S0): antes de montar não há contexto
  para avaliar; contar faria esperar uma imagem que talvez nem apareça.
- **O raster do grupo** conta como imagem (é o que se pinta); o `box` dele vale para a cobertura.

### Testes (novos; Node / happy-dom)

- `test/pe54-group-background.test.ts` (11 + 3 `skipIf`): grupo palco maior que o slide (conta; personagem não),
  aninhado (posições somadas; deslocado = não), girado 90° (conta) / 30° (não; 30° com zoom = conta), espelho, grupo
  oculto / escondido / mostrado pelo mundo, oculto + visível no mesmo lugar (só o visível; os dois visíveis = os dois),
  show/hide por identidade e linhagem (ID vence), `setImage` e `WorldOverride.x`, raster (válido = o raster; stale =
  desce; caixa pequena = não), `visibleWhen` (no grupo e na imagem; o mundo mostrando = conta), PE52 continua. Importados
  (`local/projects`, só leitura): novo ⊇ antigo em todo slide; conta (só números) os slides que ganham fundo.
- `test/r102-hold-image.test.ts` (8): CG 60 % → hold; personagem ~28 % → nada; fundo + CG → os dois; duas grandes → só a
  maior; oculta fora; dentro de grupo conta; CG com o asset do fundo não vira hold; a entrada pede `[fundo, CG]` e depois
  o slide inteiro; teto vencido sem a CG = não revela, a CG chega → revela com ela; a CG não chega em 2 tetos → revela
  (nenhum teto a mais); só personagem = um `prepare`, o teto de sempre.
- `player/test/e2e-pe54-stage.test.ts` (2, Edge; porta 7015): o repro do S0 (grupo palco; CG de 60 %) no pacote do
  itch.io, Continuar frio, Slow 4G, cache desligado: 0 amostra revelada sem o fundo / sem a CG; revelação ≤ 16 s.

### Desvio

- `test/pe52-background-first.test.ts` (da VIEW): UMA asserção mudou — a imagem dentro do grupo, que o teste dizia "fora
  do 1º nível não", agora conta (é exatamente o pedido do PE54; o desenho do S0 dizia "os pe52-* passam sem mudança",
  o que não é possível com esta asserção). O título do caso e o esperado (`[fundo, imagem do grupo]`) foram ajustados;
  nada mais no arquivo.

### Medido (02/11/2026; Edge headless instalado, repro SINTÉTICO do S0 em `local/.cache/f8m/stage/edge-stage.mjs`, portas 7010–7013; e8f44aa = `local/.cache/f8m/dist-new`, STAGE = build do player com esta mudança numa pasta privada; pacote do itch.io com `packMedia: 'always'`, 24 pacotes; máquina com outra sessão rodando)

Entrada FRIA, Slow 4G, cache desligado, 3 rodadas × (Continuar do título | Carregar → slot) — "amostras sem" = amostras
(~100 ms) com o slide revelado e a imagem-alvo ainda não pronta (`blob:`, decodificada, opaca):

| slide | e8f44aa: revelação / alvo pronto / amostras sem | STAGE: revelação / alvo pronto / amostras sem |
|---|---|---|
| PE54 (fundo no grupo palco) | 9,1–9,6 s / 9,7–11,2 s / **3–9** (6 rodadas) | 9,2–9,8 s / 8,8–9,3 s / **0** (6 rodadas) |
| R1-02 (CG 60 %) | 9,1–9,5 s / 13,3–13,7 s / **33–38** | 9,2–9,5 s / 8,8–9,1 s / **0** |
| fundo de 1º nível + CG: o fundo | 8,8–9,2 s | 8,8–9,2 s (no máximo +0,3 s; critério ≤ 1 s) |
| fundo de 1º nível + CG: a CG | 16,0–16,9 s / 45–57 amostras sem | 8,8–9,2 s / **0** |

A revelação ficou sempre ≤ 9,9 s (critério ≤ 16 s = 2 tetos).

Rede NORMAL (servidor local), `goto` em sequência, 3 rodadas alternando a ordem: mediana das 11 entradas (o slide do
grupo + 10 comuns) itch 349/333/332 ms (e8f44aa) × 331/328/336 ms (STAGE); site comum 329/337/338 × 322/338/340 —
dentro de +10 % (site comum = mesmo caminho, sem `prepare`); 0 aviso de teto nos 12 passes. O slide do GRUPO sozinho
(8 páginas novas por build, alternadas): mediana 612 ms → 688 ms (+76 ms, +12 %) no itch — o custo do `follow` do PE52
(o pacote do fundo baixa sozinho antes do resto), que agora vale também para o fundo dentro do grupo; o slide com fundo
de 1º nível já pagava o mesmo (335 × 339 ms, sem diferença), e o da CG não mudou (333 × 335 ms).

Importados (`local/projects`, só leitura): novo ⊇ antigo em TODOS os slides; ganham fundo por grupo/rotação: subteste 5
de 2.473, salve 0 de 820, jantar 0 de 1.042; têm uma imagem grande que segura (R1-02): 199, 150 e 18. Nada mais muda
neles (o cálculo só escolhe o que a entrada pede primeiro e espera com o teto vencido).

### Pendências

- O critério de rede normal lido só para o slide do grupo dá +12 % (+76 ms, ver acima) — custo de desenho do PE52
  (`follow`), não de cálculo (`entryHoldAssetIds` é uma passada pela árvore). Se for preciso, a TETO/arquiteto pode
  fazer o `follow` só valer com a rede lenta.
- R1-03 é da TETO (nada mudou no aviso de teto aqui).

### Pedidos

Nenhum (o desvio no teste do PE52 está acima).

### Portão

- `npm run gate -- runtime --paths …` verde (77 arquivos, 764 testes; os 3 `skipIf` dos importados rodaram).
- `npm run gate -- player --paths packages/player/test/e2e-pe54-stage.test.ts`: 92 arquivos verdes, inclusive o
  `e2e-pe54-stage` (PE54 revelação 8,8 s com o fundo, 0 amostra sem; R1-02 7,7 s com a CG, 0 amostra sem); o
  `e2e-pe47-entry` falhou 2 casos POR TEMPO com a máquina carregada (buraco de 1 amostra no "Carregando…"; 3 imagens
  "bad" na volta da galeria) e, rodado SOZINHO em seguida, passou 6/6. Os slides dele não têm fundo nem imagem ≥ 40 %
  (miúdas de 200 × 200): `entryHoldAssetIds` dá vazio e a entrada é a mesma da e8f44aa.

### Fechamento do plantão (02/11/2026)

- Empate de cobertura no `hold`: a de CIMA na ordem de desenho (`>=`, a última achada), como no desenho do S0 (a
  versão da STAGE ficava com a de baixo); caso novo em `r102-hold-image.test.ts`.
- Desvio aceito: a asserção do `pe52-background-first.test.ts` ("dentro de grupo não conta" → "conta").
- Limite declarado: `stageImages` não olha a linha do tempo (imagem com efeito de ENTRADA de clique pode contar como
  fundo/`hold`; a espera fica sempre dentro do teto extra). Pendente no `docs/CONTRATO_MUDANCAS.md`.
- `follow` só em rede lenta: não feito (o slide do grupo entra em ~420 ms em rede normal no e2e de fechamento).

## Depois da F8: PE55 — a revelação espera o fundo/`hold` SOLTO; pendência do efeito de entrada (trilha WAIT do plantão f8n; 02/11/2026)

Desenho: `docs/CONTRATO_MUDANCAS.md`, seção "Pedido da adoção da dcde9df (PE55)". FORMATO sem mudança; export sem
mudança (EXPORT = NONE do S0); nenhum teto novo.

### Feito

- `dom/game-runtime.ts`:
  - `EntryPreload` (local): a PRÉ-CARGA do fundo e do `hold` — `new win.Image()` (`decoding = 'async'`) com a MESMA URL
    da montagem (`assets.imageUrl(ref)`) e `decode()` (sem ele, `load`/`error`). Não usa `fetch` (o S0 mediu 2
    requisições com `fetch` + `<img>`; com a `Image` viva, 1). As `Image` ficam presas até o `ready()` do slide revelado
    (o `<img>` completou) ou o `abort` do `SlideRun`; a entrada abandonada/que falhou solta também. Registro
    `entryPreloads` (privado; os testes olham o tamanho).
  - `loadEntry(e, limit)` (recebe a `EntryPlan`): usa o MUNDO DA ENTRADA (`e.state.world`) no `mountAssetIds` e no
    fundo/`hold` (antes `this.gameState?.world`: no Carregar/Continuar valia o mundo de ANTES do save). Calcula
    `deadline = t0 + 2·limit` (`t0` depois do `resolveRaw`, nos dois sites). Sem `prepare` (site comum) a pré-carga
    começa já; com `prepare`, no `then` do `prepare` do fundo (`bgPrep`; na hora se for tudo solto) — nunca pede a URL
    provisória de um asset em pacote. Misto (fundo em pacote + `hold` solto): o solto começa depois do pacote do fundo
    (declarado no desenho).
  - `enter`, entre o `ready()` e o `reveal`: se o `ready()` venceu, espera a pré-carga até `deadline` e dá uma volta
    curta do `ready()` (≤ `LOAD_REBIND_POLL_MS`, dentro do prazo) para o `<img>` que chega pelo cache decodificar; só
    então o `holdUndecoded` (se ainda faltar) e o `reveal`. O aviso "não ficaram prontas" continua no mesmo ponto (o
    1º teto). Tudo dentro do par `navigation` (o "Carregando…" não some). Com o `ready()` a tempo, nada muda.
  - Predicado ÚNICO de visível na entrada (`entryVisible`, pendência do PE54): com avaliador, `baseVisible(o, mundo,
    visibleWhen avaliado)`; sem avaliador, a regra de antes. `stageImages` e o laço do PE52 usam o mesmo com avaliador
    (sem avaliador o laço do PE52 mantém a regra dele, para "contém o de antes" continuar valendo).
  - `steppedEntranceTargets` (local): saem do fundo/`hold` os alvos (o objeto, ou um grupo acima — a árvore não desce)
    de `entr` em `timeline.main` a partir do 1º grupo `click` e em toda `timeline.interactive`; um alvo que também
    tem `entr` na abertura automática continua contando.
  - `entryHoldAssetIds(slide, stage, world, opts?: { evaluate? })` / `backgroundAssetIds(…, opts?)`: parâmetro opcional,
    retrocompatível; `entryHoldTargets` (local) dá também as `ImageRef` (a do objeto; com `setImage`, só o asset e o
    `alpha`, como o `imageRef` do render).
  - `entryEvaluator` (privado): o avaliador da entrada — `createEvalContext` do `e.state` com uma CÓPIA do RNG do estado
    (`restoreRng(e.state.rng)`), `slideTime()` = 0 e o `replaying()` da entrada; expressão que falha = `false`.

### Decisões (com o motivo)

- **A volta curta do `ready()` usa `LOAD_REBIND_POLL_MS` (250 ms)** em vez de uma constante nova: é o intervalo que o
  vigia dos pacotes já usa para trocar imagens, e o `ready()` é memoizado (esperar mais seria esperar as miúdas).
- **O aviso de teto fica onde estava** (o 1º teto): o texto continua verdadeiro e os testes/medidas de outros contam
  por ele; o resgate da pré-carga sai num `info` ("esperou o fundo/a imagem grande por N ms").
- **`imageExpr` não entra na pré-carga** (precisa do slide montado); o fundo trocado por expressão pré-carrega o asset
  base — a espera continua limitada ao mesmo prazo.

### Testes (novos)

- `test/pe55-loose-wait.test.ts` (8, happy-dom com o `decode()` controlado por URL): site comum com fundo solto — 1
  pré-carga no começo, a mesma URL do `<img>`, espera até o decode e revela sem segurar o fundo; prazo vencido → revela
  em ~`2·limit` com `holdUndecoded` e a pré-carga presa até o `<img>`; rede boa sem espera/aviso; `destroy` no meio solta
  as `Image`; `prepare` dentro do teto + fundo solto idem; fundo em pacote → 0 pré-carga antes do `prepare` do fundo e 0
  com URL provisória; misto (CG solta depois do pacote do fundo, a revelação espera os dois); Carregar com `setImage`
  no mundo do save → o `prepare` do fundo é `[imagem do save]` e a pré-carga também.
- `test/pe55-entry-visible.test.ts` (13 + 3 `skipIf`): `entr` de clique (objeto e grupo acima) fora; da abertura `auto`
  continua; `auto` depois de um clique fora (o da abertura vence); interativa fora; ênfase de clique conta;
  `visibleWhen` sem avaliador como hoje, verdadeiro conta, falso fora até com o mundo mostrando, laço do PE52 e grupo
  acima com o mesmo predicado, expressão que falha = fora, `hidden`; o avaliador da entrada não mexe no RNG do jogo nem
  no `state.rng` e repete a mesma sequência. Importados: só números.
- `player/test/e2e-pe55-loose-wait.test.ts` (2, Edge; portas 7112–7113): o repro do S0 (grupo palco com fundo solto;
  CG solta de 1520 px) no itch e no site comum, Continuar frio, Slow 4G, cache desligado: 0 quadro com a fala sem o
  alvo, 1 requisição, revelação ≤ 16,7 s, sinal ≤ 1 s e sem buraco > 150 ms.
- `pe52-background-first`, `pe54-group-background`, `r102-hold-image` (e `pe46-reveal`, `pe47-*`, `pe51-*`): verdes
  SEM mudança.

### Medido (02/11/2026; Edge headless, `local/.cache/f8n/wait/edge-wait.mjs` = cópia do `edge-s0.mjs` nas portas 7110–7111, `BGW=960 NS=12`, CG 1520 px, 3 rodadas, player novo em `local/.cache/f8n/wait/dist`)

| caso | dcde9df (S0): quadros de fala sem o alvo | WAIT: revelação / alvo carregado / quadros sem / requisições do alvo |
|---|---|---|
| (a) itch, fundo solto no grupo palco | 555–557 | 9,89–9,90 s / 9,08–9,10 s / **0** / **1** |
| (a) site comum | 124–125 | 10,53–10,56 s / 10,22–10,23 s / **0** / **1** |
| (c) itch, CG solta 60 % | 0 (não reproduzido) | 16,11–16,14 s / 15,96–15,99 s / **0** / **1** |
| (c) site comum | 401 | 15,47–15,55 s / 15,36–15,38 s / **0** / **1** |

Revelação ≤ 16,14 s do toque (critério ≤ 16,7 s). "Carregando…" a 0,44–0,46 s do toque, 0 buraco até a revelação nas
12 entradas. A CG de 1520 px chega perto do prazo (~16 s): é o limite do teto extra (passou dele, revela com
`holdUndecoded` como antes).

Rede NORMAL, entrada direta do `e2e-oncall-pe54` (13 slides; cópia privada `local/.cache/f8n/wait/oncall-direct.test.ts`,
portas 7120–7129, mesmo player por `DIST`, alternado): mediana do `totalMs` dcde9df 315,5 / 318,9 ms × WAIT
316,4 / 319,5 ms (+0,3 %); 0 aviso de teto, 0 imagem incompleta; os casos lentos da cópia (PE54/R1-02) também verdes.

Importados (`local/projects`, só leitura): por `entr` depois de um passo, 0 slide perde fundo ou muda de `hold`
(subteste 2.473, salve 820, jantar 1.042); com `visibleWhen` verdadeiro, 0 muda; têm alvo de `entr` da ABERTURA (que
continua contando) 1 / 8 / 0 — os 9 do f8m.

### Desvio

- `player/test/e2e-pe46-reveal.test.ts` (da REVEAL; não é meu, não mudei): o caso frio em Slow 4G falha na asserção
  `Object.keys(lag).length > 0` (linha 306) — ela exige que alguma imagem decodifique DEPOIS da revelação. O slide dele
  é exatamente o PE55 (b): fundo de imagem SOLTO 1920×1080 no site comum. Com a WAIT a revelação espera o fundo
  (decodificado a 12,46 s, revelado a 12,47 s; antes revelava no teto de 8 s com o fundo segurado), então `lag` fica
  vazio. Rodado SOZINHO, falha igual (não é tempo); as outras asserções do caso passam (0 quadro antes do `decode()`,
  0 raiz escondida depois de revelar, o cartão não volta; 1 requisição de cada imagem na entrada). É o comportamento
  pedido: desvio declarado, ver Pedidos.

### R1-04

Sem conserto (não confirmado no S0 nem aqui: 0 buraco nas 12 entradas). A espera nova fica dentro do par `navigation` e
antes do `reveal`.

### Pendências

- O caso misto pré-carrega o `hold` solto só depois do pacote do fundo (declarado).
- Se o jogo medir o fundo solto chegando DEPOIS do 2º teto, o pacote de 1 membro numerado no fim (EXPORT do S0).

### Pedidos

- Ao dono do `player/test/e2e-pe46-reveal.test.ts` (plantão): a asserção `lag` não vazio (linha 306) deixa de valer
  com o PE55 quando o fundo solto chega dentro de `t0 + 2·limit`. Sugestão: só exigir `lag` não vazio quando a
  revelação veio antes do `decode()` do fundo (ou checar só o limite `≤ fadeMs + 1 quadro` das que houver).
  **Atendido no fechamento do plantão (f8n):** a asserção passou a exigir `lag` só das imagens decodificadas DEPOIS
  da revelação (+ a transição); o limite `≤ fadeMs + 1 quadro` continua para todas.

### Portão

- `npm run gate -- runtime --paths packages/runtime/src/dom/game-runtime.ts packages/runtime/test/pe55-entry-visible.test.ts packages/runtime/test/pe55-loose-wait.test.ts`:
  verde (80 arquivos, 789 testes + 5 pulados; os `skipIf` dos importados rodaram).
- `npm run gate -- player --paths packages/player/test/e2e-pe55-loose-wait.test.ts`: typecheck e prettier ok; 94
  arquivos verdes (inclusive `e2e-pe55-loose-wait`, `e2e-oncall-pe54`, `e2e-pe52-view`, `e2e-pe53-offline`,
  `e2e-pe54-stage`), 1 vermelho: `e2e-pe46-reveal` (o desvio acima; rodado sozinho, mesmo resultado).
