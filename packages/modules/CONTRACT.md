# @vnbobo/modules — contrato

**Responsabilidade:** os módulos da engine (minigames) escritos SÓ com a API pública de módulos do runtime
(`ModuleContext`, `@vnbobo/runtime/core` — FORMATO §5.5), o REGISTRO `builtin:<nome>` que o player (e a prévia
do editor) usam para montar `GameOptions.modules`, o KIT comum e o hospedeiro FALSO de testes. Puro (sem
DOM/Node — `tsconfig.src.json` + `test/purity.test.ts`).

**Estado (16/10/2026, fim da W6 — arquiteto de plantão):** TODOS os módulos que o SUB e o Salve usam estão `ready`:
`deck`, `shop`, `heli`, `bird`, `surgery`, `maze` (G8, depois da aceitação da G2 refeita sobre os dados finais) e
`battle` (arquiteto de plantão em 16/10, pedido 1 da G8: os 3 testes do player que usavam o desafio da fixture como
cartão passaram a registrar nenhum módulo; no site PUBLICADO do SUB, sem parâmetro, as batalhas rodam — tutorial,
casa assombrada, encontro da rede e chefe do ep2, Android e PC: `docs/CONTRATO_MUDANCAS.md`, "W6"). `hovermaze` segue
esqueleto RESERVADO (a regra `hoverGoals` da G8 + o cursor de toque da G7b fazem o papel; o plano B — pedido 9 da G5
— não foi acionado). Os pedidos das tarefas encerradas atendidos na W6 estão marcados em "Pedidos" abaixo.

**Estado (15/10/2026, fim da W5):** G1–G7 FEITOS. Status no registro: `deck`, `shop`, `heli`, `bird`, `surgery` =
`ready` (o player publicado os roda); `battle`, `maze` = `beta` (esperam o perfil da G8 — a troca para `ready` passa à
G8 na W6, depois das aceitações de cada seção); `hovermaze` = esqueleto RESERVADO (decisão W5: o labirinto de hover é
regra de dados + cursor do runtime; o módulo só existiria no plano B — pedido 9 da G5 — e o teste do player usa o
esqueleto do registro). Próxima rodada: G8 + G7b (entrada de toque no runtime) — `docs/PLANO_F2.md` §0 ("Estado no
fim da W5") e decisões sobre todos os pedidos em `docs/CONTRATO_MUDANCAS.md` ("Pedidos da W5").

**Estado (13/10/2026):** esqueleto do arquiteto dos minigames FEITO — registro, kit, hospedeiro falso (com
conformidade medida contra o hospedeiro do navegador), esqueletos dos 8 módulos (status `stub`) e os testes
`todo` de cada tarefa. Tarefas G1–G8: `docs/PLANO_F2.md`.

## Donos

| Caminho                                                                                                                                                                                                                                     | Dono                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `src/{index,types,registry}.ts`, `src/kit/**`, `src/testing/**`, `test/{registry,kit-*,testing,conformance,purity,real-smoke}.test.ts`, `test/support/**`, `package.json`, `tsconfig*.json`, `vitest.config.ts`, seção geral deste CONTRACT | arquiteto dos minigames |
| `src/battle/**`, `src/deck/**`, `src/shop/**`, `test/{battle,deck,shop}*.test.ts`                                                                                                                                                           | G1                      |
| `src/maze/**`, `test/maze*.test.ts`                                                                                                                                                                                                         | G2                      |
| `src/heli/**`, `test/heli*.test.ts`                                                                                                                                                                                                         | G3                      |
| `src/bird/**`, `test/bird*.test.ts`                                                                                                                                                                                                         | G4                      |
| `src/hovermaze/**` (e outro módulo da G5, por pedido), `test/hovermaze*.test.ts`                                                                                                                                                            | G5                      |
| `src/surgery/**`, `test/surgery*.test.ts`                                                                                                                                                                                                   | G6                      |

Fora daqui, também do arquiteto dos minigames: `runtime/src/core/modules.ts` (a API), `runtime/src/dom/module-host.ts`
(o hospedeiro do navegador), os trechos de módulo de `runtime/src/dom/game-runtime.ts` (`runModule`,
`startSlideModule`, `startOverlayModule`, `devWinModule`) e `runtime/test/dom-modules.test.ts`;
`player/src/app.ts#builtinModules` + `player/test/modules.test.ts`. Mudança nessas peças = pedido aqui.

## API

`src/index.ts` (barril do arquiteto):

- **Registro** (`registry.ts`, `types.ts`): `BUILTIN_MODULES` (ordem estável), `builtinModule(nome)`,
  `builtinName(entry)`, `modulesForProject(project, { include?, log? })` → `GameModule[]` com o ID do PROJETO
  (`ModuleDecl.id`; o nome builtin vem de `entry`), `projectModules(project, include?)` (título, status, opções,
  se registra — para Configurações/painel dev), `parseModuleInclude(texto)` (`?modules=`), `byStatus`. Tipos:
  `BuiltinModule { name, title, status, owner, options?, module }`, `ModuleStatus` (`stub` | `beta` | `ready`),
  `ModuleOption { key, label, kind: 'toggle', on, help? }` (gravada em `prefs.modules[id][key]`),
  `ModuleInclude` (`ready` padrão | `beta` | `all` | lista de nomes/IDs).
- **Kit** (`kit/*`, puro):
  - `defineGame({ id, title?, create(ctx) → { tick?, exit?, devWin? } })` — um controlador POR EXECUÇÃO
    (estado limpo a cada entrada); `create` que lança = erro registrado + módulo termina como `skip` no
    quadro seguinte (o jogo nunca trava).
  - `readConfig(raw, defaults)` / `configFor(ctx, defaults)` → `{ config, variant, warnings }`: padrões ←
    `ctx.config` (só chaves conhecidas, tipo certo, objetos fundidos) ← `original` quando `variant: 'original'`.
  - Sorteio (`RandLike` = `ctx.rand`): `uniformInt`, `vbaRandomInt` (o `RandomInt` com `Round` do VBA, só na
    variante `original`), `roundHalfEven`, `chance`, `pick`, `pickWeighted`, `shuffle`, `seededRand(seed)`
    (testes/simulações).
  - Colisão AABB (`Rect`): `overlaps` (estrito), `contains` (inclusivo), `indexContaining`, `inset`, `hitbox`,
    `center`, `centeredAt`, `offstage`, `clamp`.
  - Sprites (`ObjectApi`): `requireObjects` (lança `MissingObjectsError` com TODOS os que faltam), `slots`,
    `setVisibleDeep`, `findDeep`, `moveBy`, `keepInside`, `createSpawner(ctx, molde, tag)`.
  - Tempo puro por `dt`: `Countdown`, `Interval`, `Cooldown`, `countdownText(obj, cd, fmt?)`.
  - Entrada: `ACTION`, `CONTROL_PRESETS` (`upDownFire` = ↑ ↓ | Fogo em `split`; `dpadConfirm` = cruz + OK em
    `dpad`; `fire`), `showControls`, `axis`, `tappedFirst`, `createDrag(ctx, { startIn?, touchOffset?, hover? })`
    (zona de início, avatar acima do dedo, `cancel()` exige novo toque; no hover, rearmar pela zona).
  - HUD: `createBar(obj, { anchor })` (recorte), `createCounter(obj, fmt)`, `createFlash(ctx, obj, s)`.
- **Testes** (`@vnbobo/modules/testing`): `startFakeModule(module, { objects | slide, params, config, prefs,
vars, tables, seed, stage, strict, promptAnswers })` → `FakeHost` (`frame`, `advance`, `runUntil`, `press`,
  `release`, `tapAction`, `pointer`, `tap`, `click`, `tapObject`, `state`, `clones`, `dispose`, `devWin`;
  `outcome`, `errors`, `logs`, `toasts`, `messages`, `music`, `sfx`, `controls`, `vars`, `time`) e
  `specsFromSlide(slide)`. `test/support/real.ts` lê os projetos importados (`skipIf`).

## Regras (normativas para todo módulo — PLANO_F2 §1)

1. Só a API pública (`@vnbobo/runtime/core`) + o kit. Nada de DOM, Node, relógio de parede, `Math.random`,
   `setTimeout`, `fetch` (`test/purity.test.ts` varre `src/**`).
2. Simulação separada da renderização: regras/física em `rules.ts`/`sim.ts` PUROS (números, `Rect`,
   `RandLike`), a ligação com os objetos no `index.ts`. Testes da simulação sem hospedeiro; da ligação no falso.
3. Estado por execução (`defineGame`); estado que atravessa slides/batalhas/saves em VARIÁVEIS DECLARADAS no
   projeto (pedido à G8 com nome, tipo, escopo e valor inicial) — `restoreSave` descarta as não declaradas.
4. Constantes em `src/<módulo>/config.ts` (`*_DEFAULTS`, mesmas chaves do perfil), lidas por `configFor`;
   variante `original` = SÓ balanceamento (DECISOES #10).
5. Sorteios só por `ctx.rand` (com semente, vai para o save).
6. O módulo termina com `go.win()`/`go.lose()`/`go.end(nome)` e NUNCA navega nem aplica recompensa.
7. Objetos lidos pelo NOME (`config.names`), como no VBA. Objeto que o módulo controla e que tem ação própria
   de navegação no slide (overlays de vitória/morte do original) → pedido à G8 para tirar a ação no perfil.
8. Toque: `ctx.input.taps()`/`tapped()`/`createDrag`; teclado: ações padrão (`up/down/left/right/confirm/
cancel`); botões na tela por `showControls` (o player desenha; ≥ 44 px).
9. Status: `stub` (esqueleto) → `beta` (jogável, em teste: `?dev=1&modules=beta`) → `ready` (critério de
   pronto MEDIDO; o player publicado passa a usar). Quem muda é a tarefa dona (W6: para `battle` e `maze`, a G8).
10. (W5) Objeto cuja timeline TERMINOU numa saída fica oculto mesmo com `visible = true` até o módulo escrever pose
    ou opacidade (norma do hospedeiro — CONTRACT do runtime, "API de módulos da F2b"). O quadro em que a pausa FECHA
    não chega ao módulo do slide (sem `tick`, sem o toque do ⏵) e o seguinte tem `dt` 0.

## Números medidos (esqueleto, 13/10/2026)

- Portão do pacote (`npm run gate -- modules`): 15 arquivos de teste, 54 testes + 51 `todo` (G1–G6).
- Conformidade navegador × falso (`test/conformance.test.ts`, happy-dom): rastro de 33 entradas (objetos,
  filhos de grupo e de clone, entrada/toques, timers, `elapsed`, aparência, fim) IGUAL nos dois.
- Fumaça com os projetos importados (`test/real-smoke.test.ts`): todo slide de módulo do SUB e do Salve cita
  um módulo declarado e existente no registro, e o falso monta todos.
- Player (build de produção com o registro): 436,8 KB de JS (123,8 KB gzip).
- Edge (2ª passada, `local/.cache/w4-minigames/smoke.ts`, prévia da CLI sobre os projetos importados, Android
  800×360 com toque e PC 1280×720): `battle`, `heli`, `bird`, `maze`, `surgery` × 2 aparelhos = 10/10 — padrão e só
  `?dev=1` → cartão do modo história (0 erros); `?dev=1&modules=<x>` → o esqueleto roda no lugar do cartão, falha
  para os ERROS do jogo e conta como PULAR (segue para o `onWin` em 0,6–2,5 s); 0 erros de console além do esperado.
- Portão global depois da W4: `npm test` 128/128 arquivos, 2.167 testes + 51 `todo` (305 s).
- Achado para G6/G8: o `config` da cirurgia no perfil do Salve traz `original.confirmWithoutSelection: "crash"`; a
  variante `original` é só balanceamento (regra 4) — ver `docs/PLANO_F2.md` §0.

## G1 — Batalha de cartas (`battle`), deck (`deck`) e loja (`shop`)

**Estado (13/10/2026; re-conferido no Edge em 14/10 00h e 05h; rodada de correção da revisão em 14/10 06h;
re-conferido na retomada em 14/10 15h; CONSOLIDAÇÃO W5 em 14/10 20h; CORREÇÃO FINAL W5 em 14/10 21h — números abaixo):** os três jogáveis; regras puras + ligação + testes no falso + slides reais + Edge (números
abaixo). **`deck` e `shop`: `ready`** (sem o `module: deck` no `pauseSlide` — passo da G8 — nada muda para o
jogador: a pausa segue sem módulo, como hoje). **`battle`: `beta` DE PROPÓSITO** — o critério está medido no Edge
com o passo da G8 EMULADO, mas com o perfil de hoje o toque no overlay `Vitória` roda a ação própria dele
(navegação) e o módulo é descartado SEM resultado: o `onWin` não roda e a recompensa some (medido: tutorial s375 →
s377 com `Dinheiro` 0 → 0; o s376 avança sozinho, então o fluxo certo TAMBÉM termina no s377 — a checagem é a
recompensa, não o slide), e nas 4 batalhas da casa assombrada o `hide` + destino do pegador ficam fora do `onWin`.
Não há contorno na G1: a API não deixa o módulo desligar a ação de um objeto, e a regra é o perfil tirar essas
ações (PLANO_F2 §1.7); mostrar uma CÓPIA do overlay sem as ações (avaliado na W5) devolveria a recompensa, mas as 4
batalhas da casa assombrada perderiam o `hide` + destino do pegador (o módulo não navega — o passo é do perfil) — `ready` hoje seria uma regressão para o jogador publicado (o cartão do modo história dá a
recompensa). `player/test/modules.test.ts` (do arquiteto) também fixa a batalha fora de `ready` e está vermelho
(pedido 2). Vira `ready` (uma linha em `src/battle/index.ts`) quando os pedidos 1 e 2 abaixo chegarem, depois de
`node local/.cache/g1/edge.ts raw` (SEM a emulação) dar vitória com +recompensa (`Dinheiro` 0 → 50). Conferido às
06h de 14/10, na W5 (14/10 20h) e na correção final da W5 (14/10 21:10): o perfil (`subteste.json`, 12/10 19:43)
e os projetos importados (13/10 03:12) seguem sem o passo da G8. Arquivos: `src/battle/{config,cards,rules,anim,touch,index}.ts` (`cards.ts` = leitura das tabelas e
o `nCarta`/`nCartinha`; `anim.ts` = as animações da timeline do slide; `touch.ts` = toque com tolerância nos alvos
pequenos e o detector do quadro em que a pausa fecha — os três usados também pelo deck e pela loja), `src/deck/{config,rules,index}.ts`,
`src/shop/{config,rules,view,index}.ts`; testes `test/{battle,battle-real,deck,deck-real,shop}.test.ts`.

**Decisões (com o motivo):**

- **Loja = MODO do `deck` na pausa.** A sobreposição roda UM módulo (`Slide.module` do `pauseSlide`) e uma ação
  `startModule shop` pelo botão descartaria o deck (`runModule` troca o módulo do slide). O módulo `shop` continua
  registrado como a loja SOZINHA (abre direto, `go.win()` ao sair) para um slide de loja num jogo novo; as regras e a
  ligação são as mesmas (`shop/rules.ts`, `shop/view.ts`).
- **Não apagar a última carta** (`deck.minDeck: 1`, aviso): o original deixava e a batalha seguinte ficava sem mão
  (PLANO_F2 §4, pergunta 1). `minDeck: 0` volta ao comportamento do original.
- **Carta do deck fora da tabela** (save de outra versão do jogo): fica na variável (nada some em silêncio; log),
  não aparece na pausa nem na mão da batalha; apagar tira a carta TOCADA (índice na lista completa) e o mínimo conta
  só as jogáveis. Antes (até 14/10 05h) o índice era o da lista filtrada e apagava a carta errada — teste "FORA da
  tabela" em `test/deck.test.ts` (vermelho sem a correção, conferido).
- **Compra:** fecha a loja e volta à pausa com a miniatura nova depois de uma compra que COBROU (como o
  `ComprarCarta` → `FecharLoja`); sem dinheiro/deck cheio, só o aviso e a loja continua aberta (para escolher outra;
  o original fechava também). Repetida cobra (`chargeDuplicate`, a piada do original) e fecha.
- **Animação do turno = a do próprio slide.** A timeline do slide de batalha tem a animação do turno (cartas da mesa
  voando da esquerda/direita 0,75 s com desaceleração e esmaecendo 0,75 s; números `AddRem`/`AddRemIni` girando
  a partir de 0,75 s), mas ela só roda na ENTRADA do slide, com os objetos ocultos. O módulo a reproduz a cada turno
  (`config.turnAnim`, dentro do bloqueio de 1,8 s). Efeito colateral útil: escrever a pose/opacidade pelo módulo tira
  a "saída" que a timeline deixou aplicada nas cartas da mesa (sem isso elas nunca reapareciam — medido no Edge).
- **Overlay de vitória mostra a recompensa REAL**: a caixa logo abaixo de "Recompensas" tem o número de dinheiro
  trocado pelo da tabela (o texto fixo do original divergia em 4 batalhas); sem número e com recompensa > 0 ganha a
  linha `+N C`; as piadas ficam. Quem SOMA o dinheiro é o `onWin` (o módulo nunca aplica recompensa).
- **Aviso da mão cheia** (passar a vez sem carta usada): o texto do próprio objeto `Aviso` do slide (é a mensagem do
  original, que fica no arquivo e não no repositório); avisos da pausa/loja com textos NEUTROS escritos aqui
  (`messages.*` — o perfil pode trocar).
- **Teclado no PC** (a batalha era só mouse): ←/→ destacam carta/"Passar Vez", Enter/Espaço jogam; nos overlays,
  Enter continua; `cancel` (Backspace/X) volta um nível na pausa. Mouse e toque como antes.
- **Barra de vida espelhada:** o `HP` do SUB tem `flipH`, e o recorte do `createBar` é no referencial do objeto —
  `config.hpAnchor: 'right'` (= esquerda na tela, como o `PictureOffsetX` do VBA). Pedido ao arquiteto abaixo.
- **Alvos de toque da pausa = a regra do player** (rodada de correção, 14/10): os botões do menu têm 32 pt (21,4 px
  a 800×360), o ⏴ `Sair`/`SairLoja` 42 pt (28 px) e o "Sim"/"Cancelar" 23 pt (15 px). Antes, "Gerenciar
  Cartas"/"Loja de Cartas" eram testados na caixa EXATA e os pequenos até 44 **pt** (= 29 px) — zonas mortas
  medidas pela revisão (±12 px do centro do "Gerenciar", ±17 px do ⏴). Agora todos os alvos do módulo usam
  `tappedNearest` (`battle/touch.ts`) com o mínimo `minTouchPx: 44` px na tela de REFERÊNCIA `refScreen: 800×360`
  (= 66 pt no palco de 960×540; em telas maiores fica maior que 44 px) — a mesma regra do `render/src/hit.ts`: menor
  cresce até o mínimo, dentro da caixa vence, fora o MAIS PRÓXIMO. O módulo só vê o PONTO do toque, então os botões
  do player no menu (`buttons.runtime`: "Salvar", "Voltar ao menu", "⏵", pelo texto) entram como CONCORRENTES: o
  toque mais perto deles é deles (o player ampliou e rodou a ação) e o módulo não faz nada — nunca as duas ações no
  mesmo toque. Com o painel aberto, no corpo dele só valem "Sim"/"Cancelar"; fora, eles concorrem com as cartas e o
  ⏴ (uma carta tocada dentro da caixa dela abre o painel nela). Isso exige que os botões do módulo CONTINUEM com uma
  ação (`unsupported`) no perfil — senão o player não os conta na ampliação dele (bloco "Para a G8"). Pedido 5.
- **Loja: o máximo conta só as cartas JOGÁVEIS** (as da tabela — as mesmas que a pausa mostra e a batalha põe na
  mão); as de fora ficam na variável, na posição delas, e a compra entra no fim. Antes a loja contava a variável
  crua e um deck com 6 jogáveis + 1 desconhecida (6 miniaturas) recusava toda compra como "deck cheio".
- **Deck sem nenhuma carta jogável** (vazio ou só cartas fora da tabela — save/perfil de outra versão; a pausa não
  deixa chegar a 0) → a batalha NÃO começa: erro registrado (vai para os erros do jogo) + PULAR, a regra de toda
  falha ao começar (PLANO_F2 §1.6). Antes começava em silêncio uma luta só com "Passar Vez", impossível de vencer
  (derrota → recomeçar → derrota: trava na prática). Pular = vencer (recompensa do `onWin`), como o cartão.
- **Carta devolvida ao passar a vez: sorteio na ORDEM DE USO** (`BattleState.usedOrder` = a `CartasUsadas` do VBA:
  `Add` no fim ao jogar, `Remove` desloca ao devolver). No corrigido (uniforme) a ordem não muda a chance; no
  `original` (`vbaRandomInt`) os extremos DESSA lista têm metade da chance, como no PowerPoint — antes era a ordem dos
  slots (achado da revisão: as cartas com meia chance eram outras).
- **Bot de balanceamento** = "maior dano esperado" (média no deck do inimigo, com tipos; cura vale 0; sem carta na mão
  = passar): `botChoice`/`expectedDamage` em `rules.ts`, o mesmo nos testes e no Edge.
- **O toque que FECHA a pausa não vale para o módulo** (consolidação W5, 14/10 20h; achado da 3ª rodada da revisão,
  14/10 18h, que parou antes do relatório). O runtime confere a pausa no COMEÇO do quadro (o relógio do jogo não
  anda), processa a entrada — o toque no ⏵ da pausa fecha a pausa — e, já sem pausa, chama o `tick` do módulo do
  slide com `dt` > 0 e a MESMA entrada: o toque do ⏵ chegava à batalha em `taps()`. Medido no Edge antes da correção
  (`local/.cache/g1/w5/results-ovpause-before.json`): pausa sobre o overlay de VITÓRIA → ⏵ → `Dinheiro` 0 → 50 sem o
  toque do jogador no overlay (Android e PC, 3/3); o de DERROTA passa pelo MESMO trecho (o ⏵ levaria ao game over). No SUB o
  ⏵ (32, 29, 42 × 42 pt) fica longe da mão (y ≥ 353), então na escolha não jogava carta — mas fica EXATAMENTE em cima
  do ⏴ `SairLoja` (a loja sozinha num slide fecharia). Contorno na G1 (`battle/touch.ts#createResumeGuard`, usado
  por `battle`, `shop` e `deck`): o quadro em que o `tick` recebe `dt` > 0 com o relógio do JOGO (`ctx.elapsed()`)
  parado — só o do fechamento da pausa — é pulado inteiro (nem toque nem tempo). Numa sobreposição (deck na pausa) o
  relógio é o real e nunca para (o detector não age). Medido no Edge depois (`w5/results-ovpause-after.json`, 4 s de
  espera depois do ⏵ — o resultado leva ~2 s até navegar): **5 de 7 caminhos sem vazamento** — ❚❚ por toque
  (Android, CPU 4×) + ⏵ por toque e ❚❚ por clique (PC) + ⏵ por clique, na vitória e na derrota, e Esc + Esc na
  vitória: o overlay fica, nada muda até o toque nele, que dá `Dinheiro` 0 → 50 → s377 (ou o game over s392). **Restam
  2 (só PC/teclado): pausa aberta por TECLA (Esc/P) + ⏵ por CLIQUE** (vitória e derrota) — a tecla abre a pausa DENTRO
  de um quadro que já andou o relógio do jogo sem chamar o módulo, e o quadro do ⏵ fica igual a um quadro comum para
  ele (impossível de separar só com `elapsed`/`dt`): a luta ainda termina no ⏵ (recompensa certa / game over certo, só
  o overlay fecha antes do toque). Pedido 6 ao arquiteto (a correção de verdade é no runtime e vale para todo módulo
  que lê toques; na correção final da W5 o remendo de 2 linhas + teste ficou PRONTO e testado numa cópia privada —
  ver o pedido).

### Regras do VBA → módulo (`local/extract/sub_ep1/vba.txt`; ep2/ep3 iguais salvo `CStr(5)`→`CStr(4)`)

| Regra (procedimento, linha)                                                                                                                                                            | No módulo                                                                                                                       | Teste                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Vantagens de tipo `CalcularTipagem` (1143) + `SetDano` (1190): forte `Int(V×2)`, fraco `Int(V×0,5)`, 11 pares, cases duplicados sem efeito                                             | `typeChart` (dado, 11 pares), `strongMultiplier`/`weakMultiplier`, `typedPowers` (piso)                                         | battle: "as 11 vantagens"                                                                                                |
| Inimigo escolhe `IniInv(RandomInt(2, n+1))` com reposição (1010, 1087)                                                                                                                 | `chooseEnemyCard`: `uniform` (padrão); `vbaRound` (`original`) = `vbaRandomInt(2, n+1) − 2`                                     | 30 000 sorteios: uniforme ±1 p.p.; 25/50/25 ±1 p.p.                                                                      |
| **[#10]** `RandomInt` com `Round` bancário (1647)                                                                                                                                      | só na variante `original` (`enemyCardChoice`/`returnCardChoice`)                                                                | idem                                                                                                                     |
| Turno simultâneo; Cura cura quem usou, dos dois lados (1015–1031)                                                                                                                      | `playTurn` (jogar)                                                                                                              | "turno SIMULTÂNEO", "Cura cura QUEM USOU"                                                                                |
| Limites 0..máximo e os dois a 0 → jogador com 1 (1033–1037)                                                                                                                            | `bothZeroLeavesPlayerAt`                                                                                                        | "limites"                                                                                                                |
| Passar a vez devolve UMA usada `CartasUsadas(RandomInt(0, n−1))` (1076; a lista na ordem de USO: `Add` em 1004, `Remove` em 1078) ou avisa "deck cheio"                                | `playTurn('pass')` sobre `usedOrder`, `returned`/`handFull`; aviso = `Aviso` do slide                                           | "passar a vez" (+ devolução uniforme 30 000 ±1 p.p.); "ORDEM DE USO" (`original` 25/50/25 sobre a ordem de uso, ±1 p.p.) |
| **[#10]** `PassarVez` aplica o dano duas vezes (1093–1101 = 2,25×) e mostra "+5" sem somar (1067)                                                                                      | corrigido `passTurn {1,25, +5}`; `original` `{2,25, 0}` = `n + Int(1,25n)` para todo n                                          | "variante original" (n = 1..60)                                                                                          |
| **[#10, limite]** A cura do inimigo ao passar não tinha teto (`PassarVez`)                                                                                                             | teto também ao passar (limite, não balanceamento)                                                                               | "passar a vez"                                                                                                           |
| `RemoverCartas` (976): bloqueio 1,8 s, barras em 0,85 s                                                                                                                                | `turnLockS`, `barUpdateAtS`; `Bloqueio` visível no turno                                                                        | "jogar uma carta"                                                                                                        |
| `SetVida` (920): `PictureOffsetX` ∝ vida perdida; `SetIniVida` (926): brilho do retrato `0,5×vida/máx`                                                                                 | `createBar(HP, hpAnchor)`; `IniMagem.brightness = vida/máx` (0 = preto)                                                         | "jogar uma carta"                                                                                                        |
| `MudarDanoShp`/`…Inimigo` (1195/1204): "-dano+cura" / "+cura-dano"                                                                                                                     | `deltaText` nos `AddRem`/`AddRemIni` (cor única: a API não pinta trechos)                                                       | "jogar", "passar"                                                                                                        |
| `PreSetarSld`/`SetarSld`/`SetarCartas` (934/944/962): mão = deck (`Inv`, até 7) nos `Carta1..7`                                                                                        | `startBattle` + `paintCard`/`setVisibleDeep`; cartas fora da tabela ignoradas (log)                                             | "mão = deck"                                                                                                             |
| **[#10, trava]** Deck sem carta jogável: o VBA começava a luta sem mão (só passar; impossível vencer)                                                                                  | não começa → erro + PULAR                                                                                                       | "deck sem nenhuma carta JOGÁVEL"                                                                                         |
| Vitória: overlay `Vitória` + `Dinheiro += IniInv(1)` (1050–1053)                                                                                                                       | overlay com a recompensa real → toque → `go.win()`; a SOMA fica no `onWin`                                                      | "vitória"                                                                                                                |
| Derrota: overlay `5`/`4` → `PassarSld` → game over (1048; MundoCore 792)                                                                                                               | overlay → toque → `go.lose()`; o `onLose` vai ao game over                                                                      | "derrota"                                                                                                                |
| `RecomeçarBatalha` (780): volta à introdução (`SlideBatalha − 2`) com a `BattleMusic`                                                                                                  | `retry` do perfil (checkpoint `$slide(-2)`); cada entrada = vida cheia (controlador por execução)                               | "devWin … recomeça"; Edge                                                                                                |
| `SetarCartasPause` (742), `GerenciarCartas`/`SairDoGerenciamento` (98/114), `ModificarCarta` + `Center Painel` (130), `CancelarPainel` (136), `ApagarCarta` (140)                      | `deck/index.ts` (modos menu/gerenciar; painel centrado na carta); `removeCard`                                                  | deck: miniaturas, gerenciar, painel, Sim/Cancelar                                                                        |
| **[#10]** `ApagarCarta` deixa o deck vazio                                                                                                                                             | `minDeck: 1` (aviso)                                                                                                            | "NÃO apaga a última carta"                                                                                               |
| `AbrirLoja` (156): 5 slots `Compra1..5` com `Valor`; `ComprarCarta` (166) + `DarCarta(…, Roubei)` (765): dinheiro ≥ preço e deck < 7; repetida cobra; sem dinheiro / deck cheio avisam | `shop/rules.ts#buyCard` (mesma ordem de testes; o deck = as cartas JOGÁVEIS), `shop/view.ts`; HUD `Dinheiros` = `{n} C` na hora | shop: regra pura + módulo + "o máximo conta só as cartas JOGÁVEIS"; deck: modo loja                                      |

### Para a G8 (contrato com o perfil)

**`battle`** — 17 slides (13 no ep1, 4 no ep2; `Slide.challenge.module: battle`, como hoje — o cartão segue como
queda do modo história):

- `params`: `enemy` (já). Nada mais. `config`: as chaves que o perfil grava já casam com `BATTLE_DEFAULTS`; nada novo
  obrigatório (opcional: `messages.handFull`). Variáveis: nenhuma nova (`cards`, `Vida`, `Dinheiro`). Resultados:
  só `win`/`lose`. Onde roda: `Slide.challenge.module` com o checkpoint `$slide(-2)` (já).
- **Ações a TIRAR (obrigatório):** os `on.click` de TODOS os filhos do grupo `Vitória` (o fundo com `endShow` e o
  pegador de tela inteira: `Base`/`Next` com `next`/`return`, `A12.181.175`, `238.246.236.237`, `252.261.251`,
  `Next.268.262`) e o do overlay `5` (ep1) / `4` (ep2) (`gameOver`). **Medido no Edge sem isso:** o toque na
  vitória do tutorial navega pela ação do overlay e o módulo é descartado sem resultado — o `onWin` não roda e o
  `Dinheiro` fica 0 (a recompensa some). O slide final é o mesmo (s377: o s376 é de avanço automático, então o fluxo
  certo também chega nele): a aceitação do passo é **+recompensa** (`Dinheiro` 0 → 50 no tutorial), não o slide. No
  overlay de morte, sem o passo, o clique leva ao game over igual — sem efeito visível, mas tire do mesmo jeito.
- **Ações a MOVER para o `onWin`** (bug atual também do modo história — o cartão "Vencer" roda só `setVar` + `next`):
  o pegador do `Vitória` das 4 batalhas da casa assombrada faz `Assassinar` (hide da identidade + goto): ep1.s436
  (`ep1:A12` → s437), s497 (`ep1:238` → s498), s507 (`ep1:252` → **s517**, não o seguinte), s523 (`ep1:Next` → s524).
  Sem os `hide`, a `VerificarCasaAssombrada` (246/261/268) nunca leva ao 269; sem o goto, s507 cai em s508.
- **Estado sujo salvo no arquivo** (o módulo não desfaz pela API): nos 17 slides, `IniMagem` com `colorOps` `lum
bright −1` (retrato PRETO — a última luta do autor acabou com o inimigo a 0) e `HP` com `fill.stretchInsets` ≠ 0
  (barra deslocada). Normalizar (regra de forma no perfil ou patch): sem `colorOps` no `IniMagem` e sem
  `stretchInsets` no `HP` — as introduções (2 slides antes) já têm o retrato limpo. Medido no Edge: com isso, o
  retrato começa normal e escurece com a vida; sem isso, preto desde o início e a barra torta.

**`deck`** (a pausa, com a loja como modo):

- `module: { module: "deck" }` no `pauseSlide` dos 3 capítulos (ep1 posição 4, ep2 e ep3 posição 3), sem
  `onWin`/`onLose` (o módulo não termina sozinho; a pausa fecha com o ⏵ = `resume`).
- `config`: `max`, `list` (já); opcionais `minDeck`, `shopTable`, `chargeDuplicate`, `moneyFormat`, `messages.*`
  (se o importador expandir `$vba(...)` no `config` do módulo, os avisos podem vir do original: `DarCarta`,
  `ComprarCarta`). Variáveis: nenhuma nova (`cards`, `Dinheiro`).
- Botões: os `unsupported` de `GerenciarCartas`, `SairDoGerenciamento`, `ModificarCarta`, `CancelarPainel`,
  `ApagarCarta`, `AbrirLoja`, `ComprarCarta` e `FecharLoja` **FICAM** (com o módulo rodando o toque vai para ele, sem
  o aviso). Não tirar (mudou na rodada de correção de 14/10): sem ação, o player não conta o botão na ampliação DELE
  (`render/src/hit.ts` só amplia quem tem ação) e o toque logo fora do "Gerenciar Cartas" iria para o Salvar ampliado
  ao lado — o módulo, que segue a mesma regra com o "Gerenciar" no páreo, abriria o gerenciar no mesmo toque. Nunca
  trocar por navegação. Salvar, "Voltar ao menu" e ⏵ ficam com as ações deles e com esses TEXTOS (o módulo os acha
  pelo texto como concorrentes — `config.buttons.runtime`). Os `hide` da pausa (`^Carta[1-7]b?$`, `Opaco`…) ficam: o
  módulo mostra o que usa. Os botões do módulo são achados pelo TEXTO ("Gerenciar Cartas", "Loja de Cartas", "Sim",
  "Cancelar" — `config.buttons`).
- `shop` pode continuar declarado (não roda na pausa).

### Números medidos (G1)

- Portão da tarefa (`npm run gate -- modules --paths <os da G1>`, 13/10 ~20:05, máquina carregada por outros
  agentes): typecheck OK, prettier OK; testes da G1 54/54 (5 arquivos; ~15 s sozinhos, o mais lento é o
  balanceamento, 2,6 s); o pacote 246/250 — os 4 vermelhos são TEMPO ESGOTADO em `hovermaze-real` (G5) com a
  máquina carregada. Os testes que leem os slides reais (`battle-real`, `deck-real`) ganharam 60 s de folga (0,5 s
  numa máquina calma; passaram de 5 s numa passada carregada).
- Regras puras: 30 000 sorteios — escolha do inimigo uniforme (deck de 3: cada carta 33,3 % ± 1 p.p.; repetida 4/5
  ± 1 p.p.), `original` 25/50/25 ± 1 p.p.; devolução ao passar uniforme ± 1 p.p. e, no `original`, 25/50/25 ± 1 p.p.
  sobre a ORDEM DE USO (slots jogados 2, 0, 1 → o slot 0 tem 50 %; antes da correção era o slot 1 — teste vermelho
  sem a correção, conferido); `n + Int(1,25n) = Int(2,25n)` para n = 1..60; mesma semente = mesma sequência de turnos.
- Slides reais (falso, `battle-real`/`deck-real`): 17/17 batalhas (13 ep1, 4 ep2, 0 ep3) com todos os objetos, o
  inimigo e o deck dele na tabela, montadas sem erro; 3/3 `pauseSlide` com tudo o que o deck/loja usam; nos 3,
  miniaturas → gerenciar → apagar → loja → comprar sem erro; as 5 cartas da loja existem na tabela.
- **Balanceamento** (falso, bot pela interface, 100 sementes): tutorial do ep1 com o deck inicial — 100/100 nas duas
  variantes; corrigido 5,4 turnos (máx. 8), vida restante média 66,2 (mín. 42); `original` 5,4 turnos, vida média
  42,6 (mín. 1). Chefe do ep2 (101 de vida) com o deck inicial + as compras possíveis (835 C: 2 compras, 4 cartas):
  8/100 (corrigido), 1/100 (`original`). Com as cartas ganhas no caminho + a melhor compra (7 cartas): 72/100
  (6,3 turnos, vida 32,4) e 81/100 (`original`: o sorteio do VBA dá metade da chance à carta de cura do chefe, a
  última do deck); trocando a 7ª por uma cura e curando abaixo de 40 %: 75/100 e 71/100. O chefe é difícil no
  original também; balanceamento não é da G1 (registrado para o Erick).
  - **Depois da rodada de 14/10 06h** (a devolução ao passar agora sorteia na ordem de uso — muda o mapeamento das
    sementes, não as regras): tutorial 100/100 nas duas (corrigido 5,5 turnos, vida média 65,2, mín. 42;
    `original` 5,5 turnos, vida 40,6, mín. 1); chefe com inicial + compras **9/100** (corrigido) e **2/100**
    (`original`); com as cartas ganhas + compras 73/100 (6,4 turnos, vida 32,1) e 81/100; com 1 cura e o bot curando
    abaixo de 40 %: 79/100 e 70/100.
  - **Critério do PLANO_F2 lido ao pé da letra ("vence o chefe do ep2 com o deck inicial + as compras possíveis"):
    NÃO atingido** — o bot só vence 9 % (2 % no original). Com o deck que o jogador realmente tem ali (as 10 cartas
    dadas no caminho + compras), vence a maioria (73–81 %). As regras estão conferidas com o VBA; é o balanceamento do
    jogo. **Para o Erick decidir:** (a) aceitar o critério com o deck do caminho (o teste já exige ≥ 60/100 nele), ou
    (b) mexer nos números (vida do chefe, preços, `passTurn`) — a G1 não muda balanceamento sozinha. O teste exige
    "vencível" (> 0) no cenário literal e imprime `ABAIXO DO ALVO (… decisão do Erick)` no console em vez de passar
    calado.
  - **Dados para a decisão** (correção final da W5, 14/10 21h; `local/.cache/g1/w5final/balance.ts` → `balance.log`:
    o MESMO bot e as mesmas contas do `battle-real`, 100 sementes × 2 variantes). As 10 cartas do caminho são
    OPCIONAIS (conferido nos 10 slides): cada uma é um "pegar a carta?" (o objeto da carta faz `giveItem` + `goto`;
    o vizinho — `Next` ou o número — segue sem ela) — ep1 s419, s428, s702, s834, s887, s1019, s1592; ep2 s1340,
    s1781, s2005. Então o deck
    "inicial + compras" é o de quem não pegou nenhuma, e o critério literal não é um caso irreal.
    - (a) Quantas cartas do caminho (na ordem do caminho, com a melhor compra até 835 C) bastam para o alvo de
      60/100 — vitórias corrigido/`original`: 0 → 9/2; 1 → 13/2; 2 → 8/6; 3 → 22/11; 4 → 22/11; 5 → 28/20;
      6 → 37/40; **7 → 68/65**; 8 → 71/72; 9 → 67/66; 10 → 73/81. A 7ª é a do ep1 s1592 (a que mais pesa contra
      o chefe).
    - (b) Vida do chefe para 60/100 com SÓ o deck inicial + compras (busca binária): **68** no corrigido (61/100) e
      **57** no `original` (60/100), contra os 101 de hoje (tabela `inimigos`, do original — mudar é da G8/tabela,
      não do módulo).
  - **Pergunta ao Erick** (como as do PLANO_F2 §4: não bloqueia; o padrão vale até ele responder): o critério do
    chefe do ep2 vale com o deck de quem pega as cartas achadas no caminho (o teste exige ≥ 60/100 nele) e os números
    ficam os do original (101 de vida)? **Padrão: sim** — é o jogo como o autor fez, nada muda para o jogador; quem
    não pega as cartas tem um chefe difícil, como no PowerPoint (2/100 no `original`). Se preferir (b), a mudança é
    na tabela (`inimigos`, pedido à G8) e o teste literal passa a exigir ≥ 60/100.
- **Edge** (`local/.cache/g1/edge.ts`, 13/10/2026; prévia da CLI sobre o projeto IMPORTADO + player construído numa
  pasta temporária; `?dev=1&modules=battle,deck,shop`; Android 800×360 com toques reais e CPU 4×, PC 1280×720 com
  mouse; passo da G8 EMULADO no navegador salvo onde dito):
  - **Tutorial do ep1** (s375), Android e PC: vencido em 4 turnos (1 "Passar Vez"); turno de 1,84–2,11 s com a
    máquina calma (bloqueio 1,8 s); overlay com "50 Credits" (a recompensa da tabela) → toque → s376 e `Dinheiro` 0 → 50. Alvos: carta
    60,7 × 106,8 px e "Passar Vez" 60,7 px de largura a 800×360 (≥ 44). Quadros p95 16,9 ms no Android 4× e no PC
    (15:30, máquina calma). Com a máquina carregada por outros agentes (19:3x–20:1x) a luta INTEIRA pelo roteiro dá
    33–67 ms no Android, mas o roteiro consulta a página a cada 30 ms; medido SEM consultas (`frames`: 6 s parado ×
    3 turnos de 2,3 s, toques reais): parado p95 17,0 / turnos 17,1 ms e parado 17,0 / turnos 33,3 ms (2 quadros de
    60 Hz) — o turno custa no máximo um quadro perdido em > 5 % dos quadros com a máquina cheia. PC: 16,9–17,0 ms.
  - _Leitura dos slides (corrigida na rodada de 14/10 06h):_ o "→ s376" das medidas é o slide no momento da leitura
    do roteiro; o s376 é de avanço automático (`afterMs: 0`), então o fluxo certo segue sozinho para o s377. O sinal
    do perfil de hoje é só a recompensa perdida (e o `hide`/destino da casa assombrada), não um slide pulado.
  - **Perfil de hoje, sem a emulação** (`raw`): vitória → s377 e `Dinheiro` fica 0 (a recompensa some) — por isso a
    batalha segue `beta` (pedido 1).
  - **Derrota** (s1292 com o deck inicial: 17 turnos, 8 passes), Android e PC: overlay de morte → toque → game over
    (s392) → "Recomeçar batalha" → s1290 (a introdução, checkpoint) com a BGM `Batalha` TOCANDO (o `<audio>` do
    `Batalha.mp3` sem pausa) → batalha de novo com a barra de vida cheia (sem recorte).
  - **Pausa no meio do turno** (Android, ❚❚ por toque com as cartas na mesa): 3 s pausado com o bloqueio parado; ⏵
    → o turno termina 1,06–1,66 s depois (o resto do 1,8 s: o relógio congelou); a luta segue até a vitória.
  - **Animação do turno** (amostras por `requestAnimationFrame`): cartas da mesa entram de fora da tela (x −134 /
    1280 px no PC) e ficam visíveis de 0 a 1,46 s (timeline: 0,75 s voando + 0,75 s esmaecendo); números de 0,78 a
    2,71 s (0,75 → 2,75); bloqueio 1,80 s. Android 4×: 0–1,49 s, 0,79–2,74 s, 1,76 s.
  - **Deck + loja na pausa** (`module: deck` emulado), Android e PC, nos 3 capítulos (ep1 s259, ep2/ep3 s2229):
    miniaturas na ordem do deck, HUD "1000 C" → Loja → compra (200 C) → "800 C" na hora, deck 3, loja fecha,
    miniatura nova → Gerenciar → toque na carta → painel centrado nela → "Sim" (no lugar DESLOCADO) → carta fora do
    deck → ⏴ → ⏵ → o jogo volta; no ep1, a batalha seguinte (s436) tem na mão exatamente o deck novo.
  - **Player publicado** (sem `?dev`, só os `ready`): a batalha mostra o cartão do modo história (o módulo não roda);
    o deck roda na pausa com os mesmos resultados acima.
  - **Loja SOZINHA** (`shop` no lugar do deck na pausa, emulado), Android e PC: abre direto; compra → "800 C" e
    continua aberta; a repetida cobra de novo (600 C), o deck não muda e o aviso aparece; ⏴ → fecha (`go.win()`).
  - Erros: 0 de console em todos; 0 do jogo, exceto o aviso do player "imagens/fontes não ficaram prontas em
    4000 ms" em 1–2 cenários por passada com a máquina carregada (carga de imagem, nenhum do módulo; 0 na passada
    das 15:30).
- **Re-conferência (14/10/2026, 00:12–00:45, árvore com as mudanças da G7 no player — ❚❚/`pausespot` — e do
  editor; perfil e projetos IMPORTADOS iguais aos de 13/10, a G8 ainda não mexeu):**
  - Portão da tarefa: typecheck OK, prettier OK; G1 54/54 (5 arquivos, 12,4 s sozinhos); o pacote 257/260 — os 2
    vermelhos são TEMPO ESGOTADO nos "sorteios" de `test/kit-core.test.ts` (do arquiteto; 10,2 s e 9,4 s com a máquina
    cheia — o pedido 5 da G4), 1 `skip` de outra tarefa.
  - Edge, roteiro inteiro (`node local/.cache/g1/edge.ts`, `out/results-all-0034.json`): os mesmos resultados de 13/10
    — tutorial Android e PC vencido em 4 turnos (1 passe), "50 Credits", s375 → s376 e `Dinheiro` 0 → 50; `raw`
    (perfil de hoje) s375 → s377 e `Dinheiro` 0 (segue o motivo do `beta`); derrota → game over → "Recomeçar batalha"
    → s1290 com a BGM `Batalha` tocando e a vida cheia (Android e PC; na 1ª passada o PC levou > 10 s para o game
    over aparecer com a máquina cheia — a 2ª, `out/results-lose-frames.json`, deu `atGameOver` nos dois); pausa no meio
    do turno (congela, volta sem reiniciar, vence); deck + loja nos 3 capítulos, Android e PC (comprar, apagar, HUD
    na hora, mão da batalha seguinte = deck novo); sem `?dev` a batalha mostra o cartão e o deck roda; loja sozinha
    (repetida cobra, ⏴ fecha). Alvos: carta 60,7 × 106,8 px a 800×360 (121,3 × 213,5 no PC). 0 erros de console em
    todos; do jogo, só o aviso de carga de imagem "não ficaram prontas em 4000 ms" (máquina cheia).
  - Quadros (`frames`, sem consultas do roteiro, Android 4×): 1ª partida parado p95 17,1 / turnos 17,0 ms; 2ª com a
    máquina mais cheia parado 33,4 / turnos 50,0 ms — o PARADO piora junto (carga externa, não o turno). Na luta
    inteira pelo roteiro (consultas a cada 30 ms) o Android deu p95 83,4 ms e parado 66,8 ms com a carga; o PC 17,1.
    A medida que vale para o critério (≤ 33 ms) segue a das partidas com a máquina calma: 17,0–17,1 ms.
- **Re-conferência (14/10/2026, 05:12–05:25, árvore com o player FINAL da G7 — 01:42–02:03: `app.ts`, `style.css`,
  `pausespot` — e o editor; perfil `subteste.json` de 12/10 e projetos importados de 13/10 03:12: a G8 ainda não
  mexeu):**
  - Portão da tarefa (05:12, CPU a 100 % com ~35 processos do Node de outros agentes): typecheck OK, prettier OK;
    o pacote 25/25 arquivos, 261 testes + 1 `skip` (de outra tarefa), 19,6 s. G1 sozinha: 54/54 (9,1 s); depois da
    correção do deck acima, 55/55. `player/test/modules.test.ts` segue 1 de 3 vermelho (pedido 2).
  - Edge, roteiro inteiro (`out/results-all-0514.json`, `run-all-4.log`): tutorial Android e PC vencido em 4 turnos
    (1 passe), "50 Credits", s375 → s376 e `Dinheiro` 0 → 50; alvos carta 60,7 × 106,8 px (Android) / 121,3 × 213,5
    (PC), "Passar Vez" 60,7 px; quadros pela luta inteira (com as consultas do roteiro) p95 18,5 ms Android 4× / 18,3
    PC, parado 18,6 / 18,3; `raw` s375 → s377 e `Dinheiro` 0 (segue o `beta`); derrota (s1292, 17 turnos, 8 passes)
    → game over → "Recomeçar batalha" → s1290 com a BGM `Batalha` tocando e a vida cheia (Android e PC); pausa no
    meio do turno (congela; volta e o bloqueio termina 1,66 s depois; vence); deck + loja nos 3 capítulos × 2
    aparelhos (1000 C → compra → "800 C" na hora, loja fecha, miniatura nova, apagar, ⏵; mão da batalha seguinte =
    deck novo); sem `?dev` a batalha mostra o cartão e o deck roda; loja sozinha (repetida cobra 600 C, aviso, ⏴
    fecha). 0 erros de console e 0 do jogo em TODOS os cenários (sem nem o aviso de carga de imagem desta vez).
  - O cenário `deck` rodado de novo DEPOIS da correção do deck (`out/results-deck.json`): Android e PC iguais.
- **Rodada de correção da revisão (14/10/2026, 06:00–06:30; árvore com o perfil de 12/10 e os projetos de 13/10 — a
  G8 ainda não mexeu):**
  - Portão da tarefa (`local/.cache/g1/fix/gate-1.log`): typecheck OK (2 configurações), prettier OK nos caminhos da
    G1, o pacote **25/25 arquivos, 274 testes + 1 `skip`** (de outra tarefa), 18 s; de novo no fim
    (`gate-2.log`, 06:2x, com um teste novo de outra tarefa): 25/25, 275 + 1 `skip`, EXIT 0. G1: 60/60 (`battle` 29,
    `battle-real` 2, `deck` 16, `deck-real` 2, `shop` 11 — novos: ordem de uso, deck sem carta jogável, bloqueio em
    pedaços (renomeado), menu da pausa com concorrentes, ⏴/Cancelar a 66 pt, outra carta com o painel aberto, máximo
    da loja só com jogáveis). Vermelhos SEM a correção, conferidos trocando a linha e voltando: ordem de uso, menu
    (com e sem os concorrentes: sem eles o toque 3 pt do "Salvar" abria o gerenciar), máximo da loja.
    `player/test/modules.test.ts` (do arquiteto) segue 1 de 3 vermelho — pedido 2.
  - **Alvos de toque no Edge** (`local/.cache/g1/fix/targets.ts`, `fix/out/targets-{android,pc}.json`, 06:17–06:22; pausa do ep1 com o
    `module: deck` emulado; toque deslocado do CENTRO de cada alvo; 0 erros de console e 0 do jogo):
    - Android 800×360 (0,667 px/pt; toques reais): "Gerenciar Cartas" (157 × 21,4 px) abre de −12 a +12 px; a −14…−20 px
      abre o diálogo do Salvar (o player) e a +14…+18 px a loja — a fronteira é o meio do vão (±13,8 px: a fileira
      inteira de 27,7 px, sem zona morta; antes, nada a ±12 px). "Loja de Cartas": −12…+12 px → loja; −14…−20 →
      gerenciar; +14…+18 → "Voltar ao menu" (o player sai para o menu). **Nenhum toque com AÇÃO DUPLA.** ⏴ (28,3
      px): volta ao menu até ±20 px do centro (antes ±14), nada a +22/+24 (alvo efetivo ≈ 44 px). Painel na carta 4:
      "Cancelar" até +16 px abaixo do centro cancela (+22: corpo do painel, nada); "Sim" a −10/−16 px e +4 px (no vão,
      mais perto dele) apaga.
    - PC 1280×720 (1,333 px/pt; mouse): "Gerenciar" (314,5 × 42,7 px) de −26 a +26 px; +30/+34 → loja; −30 → nada (no
      vão, mais perto do Salvar, fora do alvo de 44 px que o PLAYER dá ao Salvar no PC: é dele e ele não age); −34 →
      diálogo do Salvar. "Loja": −26…+26 → loja; −30/−34 → gerenciar; +30/+34 → nada (perto do "Voltar"). ⏴ (56,5 px):
      até +44 px volta, +50 nada. Sem ação dupla.
  - **Regressão no Edge depois das mudanças** (`node local/.cache/g1/edge.ts tutorial raw deck shop pauses`,
    `out/results-tutorial-raw-deck-shop-pauses.json`, 06:22–06:24): tutorial Android (toque, CPU 4×) e PC vencido em
    6 turnos (2 passes — a devolução na ordem de uso muda o sorteio da semente), "50 Credits", `Dinheiro` 0 → 50,
    quadros p95 18,5 / 18,4 ms; `raw` (perfil de hoje) → s377 com `Dinheiro` 0 → 0 (segue o `beta`); deck + loja no
    ep1, ep2 e ep3 × Android e PC (1000 C → compra → "800 C" na hora, loja fecha, miniatura nova, apagar a 1ª, ⏵; no
    ep1 a mão da batalha seguinte = o deck novo); loja sozinha (compra 800 C, repetida cobra 600 C com o aviso, ⏴
    fecha). 0 erros de console e 0 do jogo em todos.
- **Re-conferência na retomada (14/10/2026, 14:50–15:35; nada do runtime/player/render/formato/CLI/importador nem
  dos `src`/`test` do pacote mudou depois da regressão das 06:24 — só o editor; perfil de 12/10 e projetos de 13/10:
  a G8 ainda não aplicou o passo):**
  - Portão da tarefa (`local/.cache/g1/fix/gate-3.log`, ~79 processos do Node de outros agentes): typecheck OK (2
    configurações), prettier OK nos caminhos da G1; o pacote 24/25 arquivos, 273 + 1 `skip` — os 2 vermelhos são
    TEMPO ESGOTADO nos "sorteios" de `test/kit-core.test.ts` (do arquiteto; 10,9 s e 6,0 s contra o limite de 5 s
    com a máquina cheia — o mesmo de 14/10 01h, pedido 5 da G4); às 06:26 o mesmo portão deu EXIT 0. G1 sozinha
    (`fix/g1-tests-3.log`): **60/60** (5 arquivos, 22,8 s). `player/test/modules.test.ts` segue 1 de 3 vermelho
    (`fix/player-modules-3.log`: "battle: falta params.enemy" no lugar de "Não implementado") — pedido 2.
  - Edge (`node local/.cache/g1/edge.ts tutorial raw`, `fix/edge-regress-3.log`): tutorial Android (toques, CPU 4×)
    e PC vencido em 6 turnos (2 passes, os mesmos números da semente: `-4|-20`, `-9|-6`, `-11+5|`…), "50 Credits",
    → s376 e `Dinheiro` 0 → 50; alvos carta 60,7 × 106,8 px (Android) / 121,3 × 213,5 (PC), "Passar Vez" 60,7 px;
    quadros PC p95 16,9 ms; Android p95 66,6 ms com o PARADO igual (66,5 ms) — carga externa (o próprio build do
    player levou 164 s), não o turno, como em 14/10 00h; `raw` (perfil de hoje) → s377 com `Dinheiro` 0 → 0: segue
    o motivo do `beta`. 0 erros de console; do jogo só o aviso de carga "imagens/fontes não ficaram prontas em
    4000 ms" (máquina cheia).
- **Consolidação W5 (14/10/2026, 19:53–20:25; perfil `subteste.json` de 12/10 19:43 e projetos importados de 13/10
  03:12 — a G8 ainda não aplicou o passo; `src`/`test` da G1 iguais aos da rodada de 14/10 06h antes desta passada):**
  conferidos no código os 9 itens da revisão (1ª rodada) e os critérios do PLANO_F2 §G1 — os 6 corrigidos na rodada
  de 14/10 06h seguem no código (alvos da pausa por `tappedNearest` a 66 pt, loja conta só as jogáveis, devolução na
  ordem de uso, deck sem carta jogável → erro + PULAR, teste do bloqueio renomeado, texto do CONTRACT); o do bot
  segue parcial (balanceamento: o teste imprime `ABAIXO DO ALVO`, decisão do Erick); o bloqueador (pedido 1, G8) e o
  vermelho do `player/test/modules.test.ts` (pedido 2, arquiteto) continuam fora da G1. Achado novo (3ª rodada da revisão, 14/10 18h, interrompida antes do relatório): o toque no ⏵ que fecha a pausa
  vazava para a batalha — corrigido em parte na G1 (decisão "O toque que FECHA a pausa…" acima) + pedido 6.
  - Testes da G1 (`local/.cache/g1/w5/g1-tests.log`): **62/62** (5 arquivos, 3,6 s; novos: "o toque que FECHA a
    pausa (⏵) não vale…" na batalha — vitória, derrota, escolha e o bloqueio do turno — e "num slide, o toque que
    FECHA a pausa … não fecha a loja"; os dois VERMELHOS sem a correção, conferidos trocando a linha e voltando).
    Balanceamento igual (`w5/battle-real.log`): tutorial 100/100 nas duas variantes; chefe do ep2 com inicial +
    compras 9/100 e 2/100 (`ABAIXO DO ALVO`, decisão do Erick), com as cartas ganhas 73/100 e 81/100.
  - Portão da tarefa (`w5/gate-2.log`): typecheck OK (2 configurações), **25/25 arquivos, 289 testes + 1 `skip`**,
    prettier OK nos caminhos da G1, **EXIT 0**. A 1ª passada (`w5/gate.log`, ~25 processos do Node de outros agentes)
    deu 2 vermelhos por TEMPO ESGOTADO nos "sorteios" de `test/kit-core.test.ts` (do arquiteto; sozinho passa em
    1,9 s) — o intermitente de sempre. `player/test/modules.test.ts` segue 1 de 3 vermelho (`w5/player-modules.log`,
    "battle: falta params.enemy" no lugar de "Não implementado") — pedido 2.
  - Edge, regressão inteira com a correção (`node local/.cache/g1/edge.ts`, `w5/results-all-after.json`,
    20:02–20:10; Android 800×360 com toques reais e CPU 4×, PC 1280×720 com mouse; passo da G8 emulado salvo no
    `raw`): tutorial vencido no Android e no PC em 6 turnos (2 passes), "50 Credits", `Dinheiro` 0 → 50; alvos carta
    60,7 × 106,8 px e "Passar Vez" 60,7 px (Android) / 121,3 × 213,5 (PC); quadros na luta p95 **18,7 ms** (Android
    4×) / 18,2 ms (PC); `raw` → s377 com `Dinheiro` 0 → 0 (segue o `beta`); derrota (s1292, 20 turnos) → game over →
    "Recomeçar batalha" → checkpoint com a BGM `Batalha` tocando e a vida cheia (Android e PC); pausa no meio do
    turno (bloqueio parado 3 s; termina 1,57 s depois do ⏵; vence); deck + loja na pausa nos 3 capítulos × 2
    aparelhos (1000 C → compra → "800 C" na hora, loja fecha, miniatura nova, apagar, ⏵; mão da batalha seguinte =
    deck novo); sem `?dev` a batalha mostra o cartão e o deck roda; loja sozinha (repetida cobra 600 C, aviso, ⏴
    fecha). 0 erros de console em todos; do jogo, só 1 aviso de carga "imagens/fontes não ficaram prontas em
    4000 ms" (tutorial Android, máquina carregada).
  - Edge, pausa SOBRE o overlay (`node local/.cache/g1/edge.ts ovpause`): ANTES da correção
    (`w5/results-ovpause-before.json`) a vitória terminava no ⏵ em 3/3 (Android toque, PC clique, PC Esc + clique:
    `Dinheiro` 0 → 50 antes do toque no overlay); DEPOIS (`w5/results-ovpause-after.json`, 7 caminhos, 4 s de espera
    depois do ⏵): sem vazamento em 5/7 (❚❚ toque + ⏵ toque no Android e ❚❚ clique + ⏵ clique no PC, vitória e
    derrota; Esc + Esc na vitória) — o overlay fica, o toque nele dá +50 → s377 / game over s392; vazamento em 2/7
    (Esc + clique no ⏵, vitória e derrota, só PC) — limite do contorno, pedido 6. 0 erros de console e do jogo.
- **Correção final da W5 (14/10/2026, 21:09–21:30; responde à verificação independente das 20:25–21:08; perfil
  `subteste.json` de 12/10 19:43, projetos importados de 13/10 03:12, `player/test/modules.test.ts` de 13/10 07:24 e
  `runtime/src/dom/game-runtime.ts` de 13/10 14:31 — nada dos donos de fora mudou; nenhum `src`/`test` da G1
  mudou nesta passada, só esta seção). Os 4 achados, conferidos um a um no código e no disco:**
  - _Bloqueador (batalha `ready`)_: segue dependendo do passo da G8 (pedido 1) — perfil e projetos com as mesmas
    datas, então o `raw` medido pelo verificador (`Dinheiro` 0 → 0) continua valendo. A batalha fica `beta` DE
    PROPÓSITO (com `ready` o jogador publicado perderia a recompensa que o cartão dá). A G1 não edita
    `importer/src/profiles/**` (matriz do PLANO_F2 §3) e não há contorno no módulo (a API não desliga a ação de um
    objeto; a cópia do overlay quebraria a casa assombrada — decisão da W5 acima).
  - _Major `player/test/modules.test.ts`_: do arquiteto (pedido 2); rodado de novo às 21:21
    (`local/.cache/g1/w5final/player-modules.log`): 1 de 3 vermelho, o mesmo erro.
  - _Major do bot_: as regras batem com o VBA (verificador); é balanceamento → pergunta ao Erick com o padrão e os
    dados novos no bloco "Balanceamento" acima (7 das 10 cartas opcionais bastam; ou chefe com 68/57 de vida).
  - _Minor (Esc/P + clique no ⏵)_: a correção é do runtime (pedido 6); o remendo + teste ficaram PRONTOS e testados
    numa cópia privada (vermelho sem, verde com; o pacote `runtime` inteiro da cópia verde) — ver o pedido.
  - Testes da G1 (`w5final/g1-tests.log`): **62/62**. Balanceamento igual (`w5final/battle-real.log`, 2/2).
  - Portão da tarefa (`w5final/gate-2.log`): typecheck OK (2 configurações), **25/25 arquivos, 289 + 1 `skip`**,
    prettier OK nos caminhos da G1, **EXIT 0**. A 1ª passada (`w5final/gate.log`) deu 1 vermelho por TEMPO ESGOTADO
    em `test/heli-bot.test.ts` (da G3; 5,4 s contra 5 s com a máquina carregada) — intermitente, não é da G1.
    Prettier nesta seção e nos pedidos da G1: sem diferenças (as do arquivo são de outras seções).
- Observação (não é da G1): a descrição de algumas cartas (`Desc`, Trebuchet 9,5 pt, `autofit: none`) transborda a
  caixa da carta da MÃO com a fonte substituta (ex.: "Rei": 5 linhas onde cabem ~3,5; na carta completa da pausa
  cabe) — o módulo só escreve o texto da tabela, como o `nCarta`; o relatório de textos que transbordam não vê texto escrito em tempo de jogo.

## G2 — Labirinto (`maze`)

**Estado (13/10/2026; reconferido 14/10 01:10, 05:15, 15:05, 17:40–18:45, na consolidação W5, 14/10 22:29–22:59 e 15/10 00:54–01:35, e na correção final, 15/10 02:17–03:20 — perfil
`subteste.json` de 12/10 19:43 e `project.json` importado de 13/10 03:12 ainda SEM a estrutura, sem
`local/F2_STATUS.md`, nenhum rastro da G8 em `local/.cache`):** `beta` — jogável e com o critério medido no
Edge sobre a estrutura do contorno (números
abaixo); fica `beta` SÓ por depender do passo da G8. **Correção final (W5, verificação independente
`local/.cache/w5/G2.verify.json`):** o bloqueante continua o mesmo (externo: G8); os 2 menores foram corrigidos no
módulo e medidos — 2º dedo durante o arrasto (`config.touchJumpPt`) e ponto de volta VELHO (só vale com o encontro
em `maze_used`; e a ENTRADA nova zera `maze_return`: bloco "Para a G8", itens 2–3, exigido pela auditoria); ver
"Passada final" nos números e o pedido 6. **W5 (consolidação):** os 4 achados da revisão independente
(`local/.cache/w4state/review_G2.json`) que não dependem da G8 foram resolvidos no código e medidos — `!` girado do
827 (`params.ignore`), "menos encontros" só no aleatório, auditoria do contrato completa (variáveis, cartão de
reserva, entrada da rede, setas da prisão, `!` girado) e o número 15/15 da tabela; ver "Passada W5" nos números. Com o projeto importado de HOJE (conferido), um `ready`
quebraria o player publicado: as 12 salas do ep1 (818–829) têm o desafio, mas sem `params.room` nem `outcomes` — o
1º portal da 818 daria `go.end('portal-…')` → nome fora de `outcomes` = `onLose` (`retry`) → o jogador ficaria preso
na 818 (hoje o cartão do modo história deixa passar); no ep2 o desafio é uma AÇÃO das setas e roda NO MAPA, sem
objetos de sala → falha ao começar (erro registrado + PULAR) a cada seta. Virar `ready` = trocar `status` em
`src/maze/index.ts` quando, depois da reimportação da G8, o teste
`maze-real` "contrato com o perfil" passar COM estrutura (0 problemas) e `node local/.cache/G2/edge.ts --real` der
12/12 cenários (pedido 4 abaixo). Arquivos: `src/maze/{config,rules,sim,room,path,audit,index}.ts`, `test/maze.test.ts` (puros +
falso sintético + auditoria), `test/maze-real.test.ts` (salas reais, `skipIf`). `audit.ts` = `auditMazeRooms`: confere
as salas contra o bloco "Para a G8" (módulo, `params`, um resultado `portal-N_M` com `goto` para cada portal de OUTRA
sala, `encounter-<batalha>` com `call`, `onWin`/`onLose`, o `challenge` de reserva sem `outcomes` e com o mesmo
`onWin`, todo `!` girado em `params.ignore`) e, com `variables`/`slides`, as variáveis declaradas (tipo, escopo,
inicial), as entradas da rede (todo slide de fora que leva a uma sala grava `maze_spawn`) e as setas da prisão
(`setVar maze_dest` + `randomGoto` só de salas na mesma lista, nenhuma ação `challenge` do labirinto sobrando, a
porta leva a cada destino) — a G8 pode usar no `logic-*`.

**Como joga.** Um slide = uma sala. O avatar (`Galera` em cima do pino `Local`) é conduzido por ARRASTO
(`createDrag`): o arrasto começa no avatar ou logo abaixo do pino (zona `grabZone`: avatar + `grabMarginPt` e
`handleBelowPt` abaixo da ponta) e é RELATIVO (o avatar não salta ao pegar; com o dedo abaixo do pino, o avatar
fica acima do dedo). O ponto que precisa ficar no caminho é a PONTA do pino. Cada movimento é varrido em passos
de `sweepStepPt` (um gesto rápido não atravessa parede nem pula `*`/`%`). Fora do caminho → volta ao início e
exige NOVO toque. Portal/saída ao alcance fica destacado (`highlight(reachColor)`); SOLTAR o dedo/botão (ou
tocar/clicar) com ele ao alcance entra. Chave: encostar pega. Encontro armado: encostar dispara. Teclas de
`config.resetActions` = voltar ao início: `confirm` (Espaço/Enter/E/Z — o Espaço do VBA; no runtime o Espaço é
dessa ação, e o labirinto não usa `confirm` para mais nada) e `cancel` (Backspace/X); toque e clique não são
ações (são `taps`), então nunca voltam ao início por engano. PC: arrastar com o botão (padrão, igual ao toque);
`config.mouseFollow` = seguir o mouse sem botão depois de passar pelo avatar (o jeito do original). **Ajuda de
toque:** no dedo, caixas `!` mais finas que `touchMinPathPt` (20 pt) engordam no eixo fino (`thicken`) — os
corredores de 9–10 pt do 826 (~6 px num celular 800×360); medido nas salas reais: só essas 3 caixas mudam e
nenhum pedaço separado do caminho se junta. No mouse, as caixas exatas. **`params.ignore` (W5):** IDs que a sala
não lê como convenção (nem caminho, portal, chave, encontro…). Serve ao `!` GIRADO: a API só dá a caixa alinhada
aos eixos (`bounds()`), e a da faixa diagonal do 827 (619×31 pt a 37°) vira 512×399 pt — a sala ficava sem paredes
e os 2 encontros eram contornáveis. O autor já traçou a diagonal com 20 degraus `!` sem rotação: ignorado o
girado, vale a escada (a mesma finalidade do VBA, onde os 2 encontros eram inevitáveis).

**Resultados** (nomes válidos no formato — `outcomeName`): `win` = saída (`TP FINAL`/`Porta`; também
`devWin` e PULAR); `portal-<N>_<M>` (portal `"N.M"` de OUTRA sala; o módulo já gravou `vars.spawn = M`);
`encounter-<batalha>` (o módulo já gravou o encontro usado e o ponto de volta). Portal para a PRÓPRIA sala
(`params.room === N`) = teleporte para o `$M` sem resultado (o `$M` vira o novo início).

**Estado que atravessa** (variáveis DECLARADAS, nomes em `config.vars`): `maze_spawn` (número do `$N` de
chegada), `maze_keys` (IDs das chaves pegas), `maze_used` (IDs dos encontros usados), `maze_return`
(`[ID do encontro, x, y]`: ao recomeçar na sala daquele encontro — o `return` da batalha — o avatar volta ao
ponto exato; o início continua o `$` da chegada). **Ponto de volta VELHO (correção final):** só vale um ponto de
encontro DESTA sala que está em `maze_used` (o módulo grava os dois juntos ao disparar o encontro); qualquer
`maze_return` lido é apagado na 1ª sala que começa. Uma batalha abandonada sem `return` (saiu para o título e
recomeçou o ep1 por Capítulos, que zera o `maze_used` do capítulo mas não o `maze_return` da série) não põe mais o
avatar no ponto do encontro antigo numa entrada NOVA — no VBA, `VoltouDeBatalha` só ligava em `RetornarLabirinto`.
No ep2 o `maze_used` não é do capítulo: lá quem garante é a entrada (as setas zeram `maze_return`, item 2 do bloco
"Para a G8"; a prévia 817 também, item 3).

**2º dedo (correção final):** o runtime passa o gesto ao dedo mais NOVO sem soltar o anterior (`pointer down` sem
`up`) e o `pointer()` não diz qual dedo é — para o módulo, um 2º dedo encostado durante o arrasto era um SALTO do
dedo: fora do caminho, o avatar voltava ao início (perdia o avanço sem ter saído do caminho); no caminho, saltava
até ele. Agora, no TOQUE, um salto maior que `config.touchJumpPt` (60 pt entre dois quadros = 3 600 pt/s a 60 Hz,
1 800 pt/s a 30 Hz — 2 400 e 1 200 px/s a 800×360 —, acima de um arrasto de labirinto) é OUTRO dedo: o avatar fica
onde está e o arrasto termina; quando o 2º dedo sai, o runtime devolve o gesto ao 1º (`handBack`) como toque novo
e, com ele na zona de pegar, o arrasto continua. O limite NÃO escala com o `dt`: a 1ª versão escalava e, no Edge
(Android 4×, quadros de 33 ms), o 2º dedo a 90 pt escapou 1 vez em 3 (o avatar saltou até ele); num celular a 30 Hz
escaparia sempre. O custo do contrário — um arrasto rapidíssimo num quadro lento conta como outro dedo — é só pegar
o avatar de novo, sem perder o avanço. A varredura (`sweepStepPt`) segue valendo para todo movimento aceito: o
limite não abre atalho (o avatar não anda no quadro do salto). Um "flick" mais rápido que o limite atravessando a
parede deixa o avatar parado antes dela (em vez de voltar ao início) — mais brando, sem trapaça. Mouse: não se
aplica. 2º dedo a menos de 60 pt do 1º continua sendo arrasto (o módulo não tem como distinguir): a correção de raiz
é o pedido 6 (id do ponteiro / gesto que não troca de dedo).

### Regras do VBA → módulo (`local/extract/sub_ep1/vba.txt`; o ep2 é igual salvo onde dito)

| Regra (procedimento, linha) | No módulo | Teste |
|---|---|---|
| caminho = forma cujo nome começa com `!` (`SetarLabirinto` 3869), ponto na caixa com bordas (`PointVsRect` 2603), forma oculta não conta (`CursorOnShape` 2612) | `rules.onPath` + `room.safeBoxes` (só visíveis) | `maze.test` "caminho = união…"; real "estrutura" |
| `#` e enfeites (`jgf`, `ug`… do 823) não são seguros; só o `!` conta (`#` encostado num `!` não tira o `!`) | idem | "caminho = união…" |
| fora do caminho → `TpMouse ActTp` = centro do `$N` (3965, 3852) | `MazeSim.move` → `reset` (+ drag cancelado) | sim "fora do caminho", falso "sair do caminho" |
| `ActTp = 0 → 1` (3890) | `vars.spawn` ausente = 1; `$N` inexistente = `$1` (aviso) | falso "começa no $" |
| portal = nome com dígito, `Split(".")` → sala N, `ActTp = M` (3871, 3921–3922), com CLIQUE em cima (3920) | `parsePortal` (`^\d+\.\d+$`); SOLTAR/tocar ao alcance; grava `spawn = M` | "portal de OUTRA sala", real "bot" |
| encontro `*` com texto 0 → 1, guarda mouse e slide, `Choice(830,833,836)` (3934–3940) | armado = não usado + `chance(p)` por visita; `encounter-<x>`; `pickBattle` | "encontro: dispara…", "frequência" |
| `Choice` = `Var(RandomNum(0, n-1))` com arredondamento bancário (1550) → 25/50/25 | `pickBattle(…, 'vbaRound')` SÓ na variante `original` (`config.original.battleChoice`); padrão uniforme | "sorteio da batalha em 30 000", "variante original" |
| `CarregarLista` arma TODOS os `*` no Novo Jogo (882–883; o texto "1" salvo no 822 é estado sujo) | o texto do `*` é ignorado; usado = `vars.used` | real "rede do ep1" |
| chave `%`: clique esconde; com as 3, `!final` do 829 aparece (3949–3951) | encostar pega (a mesma finalidade, sem o clique); `params.keys` = total; com todas, `names.finalPath` visível e seguro | "chave: encostar pega…", real "rede" (3/3) |
| `TP FINAL` com clique → 839 (3958–3959); ep2 `Porta` com clique → `PortaInt` (4022–4023) | `win` | "saída…" |
| volta da batalha: `VoltouDeBatalha` → `SetCursorPosition MouseX, MouseY` (4043, 3891) | `vars.returnPoint` → avatar no ponto; encontro usado não repete | "encontro…", real "rede" (15/15 voltas) |
| `VoltouDeBatalha` só liga em `RetornarLabirinto` (a volta); entrar na rede/sorteada é visita nova | o ponto só vale com o encontro em `vars.used` (e é apagado na 1ª sala); a ENTRADA zera `maze_return` (perfil, itens 2–3) | "ponto de volta VELHO…", auditoria "capítulo da rede…"/"capítulo das sorteadas…"; Edge `android-stale-return` |
| CORREÇÃO (#8, "volta ao início se SAIR do caminho"): 2º dedo durante o arrasto não é sair do caminho | no toque, salto > `touchJumpPt` num quadro = outro dedo: o avatar fica, o arrasto recomeça num novo toque | "TOQUE: outro dedo…"; Edge `android-twofinger` |
| ep2 `RandomLab`: sala `RandomInt(496,503)` + arma o `*` com `RandomInt(0,1)` = 50 % (vba ep2 1596–1598) | sala: `randomGoto` do perfil (uniforme — escolha de sala não é balanceamento); arma por VISITA NOVA com `params.encounterChance` (0,5) | "ep2 (`random`)…", real "ep2" |
| `Labirinto2` sempre `$1` no ep2 (`ActTp` não muda no ep2) | `variant: 'random'` ignora `vars.spawn` | "ep2 (`random`)…" |
| Espaço = volta ao início (`GetKeyPressed(vbKeySpace)` → `TpMouse ActTp`, 3965) | `config.resetActions` = `confirm` (Espaço, e com ele Enter/E/Z) + `cancel` (Backspace/X) | "teclas: `confirm`…", "saída… tecla cancel"; Edge `pc-keys` |
| cheats `U`/`U+Z` (3896, ep2 1533) | `devWin` = `win` (só modo dev — DECISOES #16) | "devWin" |
| CORREÇÃO (#8): cursor teleportado → avatar arrastado; volta ao início exige novo toque | `createDrag` + `cancel` | "sair do caminho… novo toque" |
| CORREÇÃO: chegar pelo `$` em cima do portal de volta (818: `$2`–`$4` dentro dos portais) não volta | o que contém o ponto na chegada fica bloqueado até ele sair | sim "o que já continha a chegada…" |
| DECISOES #18d: "menos encontros" (no labirinto do ep2) | opção `encounters: 'reduced'` → chance = mín(sala, `reducedEncounterChance` 0,2) SÓ no encontro ALEATÓRIO (chance da sala < 1); o FIXO (chance 1, a rede do ep1) não muda — decisão W5 abaixo | "chance de armar…", "não tira o encontro FIXO", "frequência…", real "ep2" e "só reduz o ALEATÓRIO" |
| `CursorOnShape` lê `Left/Top/Width/Height` (2612): num `!` girado é a moldura SEM rotação (no 827, uma faixa horizontal invisível y 281–312); a diagonal desenhada é traçada por 20 degraus `!` sem rotação | `params.ignore` com o `!` girado → vale a escada (mesma finalidade: o desenho; os 2 encontros inevitáveis) | "`params.ignore`…", real "`!` GIRADO (827)…"; Edge `android-827`/`pc-827` |

**`!` girado (era o "limite conhecido"; resolvido no W5):** as caixas vêm de `bounds()` (AABB, sem rotação na API).
O único `!` girado das salas (827, `ep1.s1096`, 37,2°) virava a caixa envolvente da diagonal: dava para andar até
167 pt fora do desenho sem voltar ao início e contornar os DOIS encontros (revisão: rota Android e PC chegando à 828
com `maze_used` vazio), e cada batalha rende `Dinheiro` da série. Agora o perfil põe esse ID em `params.ignore`
(`auditMazeRooms` acusa `!` girado fora dele) e a sala vale pela escada. Medido no falso com as salas reais: nenhuma
rota chegada → portal/saída se perde; `$1 → 828.1` e `$2 → 826.2` passam a ter encontro INEVITÁVEL (malha de 1 pt);
a rota da revisão (310 amostras só na caixa do girado) volta ao início, sem resultado. (Os `%` girados a 11,4° de
823/825/828 continuam pela caixa envolvente — é só a área de pegar, ~44 × 44 pt em vez de 37 × 37.)

**Decisão W5 (revisável pelo Erick; registro nas "decisões menores" do DECISOES = pedido 5):** "Menos encontros no labirinto"
reduz só os encontros ALEATÓRIOS (o labirinto da prisão do ep2, que é o escopo da DECISOES #18d). Os encontros FIXOS
da rede do ep1 (o VBA armava todos no Novo Jogo; o "1" salvo no 822 era estado sujo) continuam todos: cada vitória lá
dá `Dinheiro` (`onWin` das batalhas: `setVar Dinheiro add reward`), que atravessa ep2/ep3 (DECISOES #9). Antes do W5
a opção derrubava os fixos para 20 % (medido pela revisão: 38/200 na 822). O texto de ajuda diz isso.

### Para a G8 (contrato com o perfil — referência executável: `local/.cache/G2/structure.ts`)

1. **Salas = slides de MÓDULO.** Toda sala jogável (slide com `Galera` + `Local` + `!` + `$N`, sem avanço
   automático: ep1 818–829, ep2 496–503) ganha `Slide.module`:
   - `module: "maze"`; `onLose: [retry]` (o labirinto não perde);
   - **ep1 (rede):** `params: { variant: "network", room: <posição da sala>, keys: 3, encounters: ["Amala1",
     "Amala2","Amala3"], encounterChance: 1 }`; `onWin` = a saída (`goto` 839); `outcomes`: para cada portal
     `N.M` de OUTRA sala, `"portal-N_M": [goto <sala N>]` (sem `setVar`: o módulo grava `maze_spawn`; portal
     para a própria sala NÃO vira resultado — `params.room`); para cada batalha `"encounter-<inimigo>": [call
     <introdução da batalha>]` (a introdução com a música de batalha; a vitória da batalha já faz `return`);
   - **`!` girado (W5):** toda sala com um `!` cuja rotação NO MUNDO (somada à dos grupos) não é múltiplo de 90°
     ganha `params.ignore: [<ID desse !>]` — hoje só a 827 (`ep1.s1096`), com o `ep1.s1096/47` (37,2°). Sem isso a
     sala fica sem paredes (a caixa envolvente) e a auditoria acusa;
   - **ep2 (sorteadas):** `params: { variant: "random", encounters: ["Lab1","Lab2","Lab3"], encounterChance:
     0.5 }`; `outcomes` só de encontro; `onWin` = cadeia `if maze_dest == "<destino>" → goto <destino>`
     (else-if para cada destino; nenhum casou → a 1ª tela do mapa — nunca deixar o jogador sem navegação);
   - **mantenha um `challenge`** em cada sala (título/descrição de JOGADOR, `onWin` = o mesmo do módulo, SEM
     `outcomes`): é o cartão do modo história (sem ele o cartão mostraria os nomes `portal-…` como botões).
2. **Setas do mapa da prisão (ep2, `RandomLab`):** trocar a ação `challenge` por `setVar maze_dest =
   "<id do destino>"` + `setVar maze_return = []` + `randomGoto` das 8 salas (uniforme), as três na MESMA lista.
   Hoje o desafio roda NO MAPA (sem objetos de sala). O `maze_return = []` (correção final) faz de cada seta uma
   visita NOVA: um ponto de volta velho de batalha abandonada não põe o avatar no lugar do encontro antigo (no ep2
   o `maze_used` não é do capítulo, então o módulo sozinho não distingue).
3. **Entrada da rede (ep1):** a prévia 817 (avança sozinha para a 818) ganha `onEnter: setVar maze_spawn = 1` e
   `setVar maze_return = []` (correção final: entrada nova; o `return` da batalha não passa por ela). Vale para
   TODO slide de fora que leva a uma sala da rede.
4. **Variáveis declaradas:** `maze_spawn` (number, series, 1), `maze_keys` e `maze_used` (list, chapter `ep1`,
   []), `maze_return` (list, series, []), `maze_dest` (string, series, ""). Os nomes são `config.vars` (dá
   para trocar no `config`).
5. **Config do módulo:** a chave `encounters` do `config` é a OPÇÃO do jogador (`"reduced"`); a lista de
   inimigos vai para `battles` (ou só nos `params` de cada sala). Hoje o perfil grava `encounters: [lista]` →
   o módulo avisa no log e usa os `params` da sala. As demais chaves de `MAZE_DEFAULTS` (inclusive `touchJumpPt`,
   da correção final) têm padrão: o perfil só grava o que quiser mudar.
6. **Nada a tirar:** nenhum objeto das salas tem ação de clique (conferido); o módulo não exige remover nada.
7. **Música:** as salas do ep2 não têm `bgm` → depois de um encontro a música de batalha continua na sala; sugiro
   `bgm` do mapa (a faixa do mapa do ep2) nas 8 salas.
8. **Medido no contorno** (`structure.ts` sobre o projeto importado): projeto válido, verificador
   `flow.unreachable` 52 → 15 (as 37 salas/batalhas dos labirintos entram no fluxo), 0 erros; `auditMazeRooms`
   (`src/maze/audit.ts`, a mesma conferência do teste `maze-real` "contrato com o perfil") = 0 problemas nas 20
   salas. O importador não depende de `@vnbobo/modules`: a conferência da G8 é rodar o teste `maze-real` depois de
   reimportar (pedido 3); para usar `auditMazeRooms` no `logic-*`, o export pelo barril é pedido ao arquiteto.
   **W5:** a auditoria passou a conferir TUDO deste bloco (itens 1–4: cartão de reserva, `ignore` do girado,
   variáveis com tipo/escopo/inicial, entrada da rede, setas da prisão e destinos da porta) — no contorno
   regenerado: 0 problemas no ep1 (12 salas) e no ep2 (8). Prova negativa na mesma cópia
   (`local/.cache/G2/w5/audit-neg.ts`): sem as variáveis `maze_*` → 7 problemas; sem o `ignore` → 1 (o 827); sem o
   `onEnter` da prévia → 1 (`ep1.s1088` leva à sala sem gravar `maze_spawn`); setas sem o `setVar maze_dest` → 22;
   salas sem `challenge` → 20. **Correção final:** com encontros no labirinto, a auditoria também exige o
   `setVar maze_return = []` em toda entrada da rede (o slide) e em cada seta (a mesma lista do `randomGoto`). A cópia
   ANTIGA do contorno (sem isso) deu 23 problemas (1 da prévia `ep1.s1088` + 22 setas); regenerada, 0 no ep1 e no
   ep2; prova negativa na nova: prévia sem zerar → 1, setas sem zerar → 22.

### Números medidos (G2)

- Portão (`npm run gate -- modules --paths packages/modules/src/maze packages/modules/test/maze.test.ts
  packages/modules/test/maze-real.test.ts`, 13/10 ~21h, depois da última mudança): **OK** — typecheck do pacote sem
  erros, vitest do pacote 25/25 arquivos (259 testes + 1 pulado, 31 s), prettier OK nos caminhos da G2. (Às ~20:30 o
  mesmo portão ficou vermelho só por um erro de tipo em `test/hovermaze-perf.test.ts`, da G5, então em andamento.)
- Testes: `test/maze.test.ts` 33 (puros, planejador, falso sintético, auditoria), `test/maze-real.test.ts` 6
  (salas reais) — 39 verdes. Os reais levam ~10–35 s numa máquina carregada (antes ~150 s, e o portão estourava o
  tempo: agora o planejador por conjunto de caixas e o alcance da busca da rede têm memória).
- Contrato com o perfil (`auditMazeRooms`): projeto importado de hoje = 0 de 20 salas com `Slide.module` (o teste
  registra "ainda não importada"); a cópia do contorno (`structure.ts`) = 20 salas (12 ep1 + 8 ep2), 0 problemas.
- Verificador (`structure.ts`): `flow.unreachable` 52 → 15 (as 37 salas/batalhas dos labirintos entram no fluxo),
  0 erros antes e depois. Restam 15, nenhum de labirinto.
- Alvo de toque: a zona de pegar tem no mínimo 102 × 161 pt nas 20 salas = 68 × 107 px a 800×360 (0,667 px/pt) e
  136 × 214 px a 1280×720 (o avatar sozinho: 58 × 41 pt).
- Bot no falso (salas reais, toque, pelo meio do caminho): 79 rotas chegada → portal/saída OK; 20 pares
  "inalcançáveis daquela chegada" — todos no 823/825, partes da sala só alcançáveis por teleporte (esperado).
- Rede do ep1 no falso, encadeada como o perfil vai encadear: 28 trechos, 12/12 salas, 3/3 chaves, 15
  encontros com 15 voltas ao ponto exato conferidas, até a saída (6 727 quadros). (Eram 16 encontros antes da
  correção do planejador do bot, 13/10 ~21h: o ATALHO da rota simplificada cortava encontros que a busca tinha
  contornado — `path.ts#simplify` agora respeita as caixas a evitar; teste "rota SIMPLIFICADA…", que falhava com
  40 pontos do trajeto dentro da caixa. Só o bot muda: `path.ts` não entra no módulo.)
- Encontros do ep2 (sala com encontro inevitável, visitas novas): normal 45,5 % em 200 (48,4 % em 2 000);
  "menos encontros" 23,0 % em 200 (19,1 % em 2 000) — alvo 50 % / 20 % (±5 p.p. em 200; ±3 p.p. em 2 000).
- Sorteio da batalha em 30 000: uniforme 1/3 ±1 p.p.; `original` 25/50/25 ±1 p.p.
- **Edge** (`local/.cache/G2/edge.ts`; player CONSTRUÍDO numa pasta da G2 a partir do fonte de 13/10 19:46 + `/game/*`
  da prévia da CLI servindo a cópia com a estrutura do contorno; `?dev=1&modules=maze`; Android 800×360 toque com
  `Input.dispatchTouchEvent` do CDP e CPU 4×; PC 1280×720 com o mouse de botão pressionado). Os encontros caem na
  batalha, que nesse `?modules=` é o cartão do modo história → "Vencer" → `return` → a sala:
  - **Rede do ep1, Android (arrasto real):** tocar a 300 pt do avatar e arrastar não move nada; 10 saídas do caminho
    = 10/10 voltas ao `$1` (novo toque exigido); a rede inteira — 28 trechos, 12/12 salas, 3/3 chaves (o `!final`
    aparece), 16 encontros com 16/16 voltas ao ponto exato, 0 voltas ao início durante a travessia — até a saída
    `TP FINAL` → slide 839 (`ep1.s1108`). 0 erros de console e de rede; quadro p50 16,7 ms. Duas rodadas iguais
    (19:46 e 20:36; o bot ainda com o atalho antigo, por isso 16 encontros e não 15).
  - **Rede do ep1, PC (mouse):** o mesmo (10/10, 28 trechos, 12 salas, 3 chaves, 16/16 voltas, saída → 839); 0 erros;
    quadro p95 16,8 ms (50 748 quadros).
  - **Prisão do ep2** (setas do mapa → sala sorteada → porta → destino, 3 trechos até o painel "Continuar" e a
    história seguinte): Android normal (salas sorteadas 501, 502, 502; 1 encontro, 1/1 volta), Android com "menos
    encontros" gravado no perfil do jogador (498, 497, 503; 1 encontro, 1/1 volta), PC (498, 502, 499; 3 encontros,
    3/3 voltas); todos terminam no 513 (a história depois do painel); 0 erros; quadro p95 16,8–17,1 ms. Na rodada
    completa, o cenário "menos encontros" parou no painel (452): o toque do roteiro no "Continuar" (fora do
    labirinto, painel animado) chegou antes do botão; repetido duas vezes, passou — o roteiro agora tenta até 3. O
    único erro de console da série é o `/favicon.ico` 404 da PREPARAÇÃO (o roteiro abre o `project.json` para gravar
    o perfil no IndexedDB), separado em `setupConsole`.
  - **Custo do módulo no Android 4×** (cenário `android-frames`: o roteiro NÃO consulta a página durante a medida —
    toques do CDP a ~60 Hz com as coordenadas calculadas antes; 1 172 movimentos ida e volta na 818, parando antes do
    encontro): parado p95 16,8 ms; dedo FORA da zona de pegar (avatar parado, mesma cadência) p95 16,9 ms;
    ARRASTANDO o avatar p95 17,2 ms (máx. 183 ms, 3 345 quadros) — o arrasto custa < 1 quadro em > 95 % dos quadros.
    A sala continua (sem resultado), o avatar termina no ponto do trajeto.
  - **Carga da máquina:** as rodadas finais foram com ~25–60 processos node e ~50 do Edge de outros agentes. Nas
    travessias da rede no Android (o roteiro consulta a página a cada passo) isso deu quadro p95 33,2–33,4 ms (máx.
    1,5–8,8 s; 694–880 s de parede) e 1–3 avisos do runtime "imagens/fontes não ficaram prontas em 4000 ms" ao entrar
    em salas — nenhum do módulo (0 requisições falhas). A rodada das 15:12, com a máquina menos carregada (código do
    labirinto de 15:08), mediu a rede no Android com p95 16,9 ms e 0 avisos; o `android-frames` acima isola o módulo.
- **Passada de confirmação (14/10, 00:13–01:10, retomada depois da pausa por limite de uso):** nenhum arquivo da G2
  mudou desde 13/10 21:07; desde então mudaram só `player/src/{main,pausespot}.ts` (G7) no que o labirinto usa.
  - Testes da G2 sozinhos: 2/2 arquivos, 39/39 (124 s, máquina com ~64 processos node). Portão da G2: typecheck do
    pacote OK, prettier OK nos caminhos da G2; vitest do pacote 24/25 arquivos (257 + 1 pulado) — os 2 vermelhos são
    `test/kit-core.test.ts` "sorteios" (do arquiteto, sem mudança desde 13/10 07:11): estouram os 5 s (6,5–8,5 s,
    também rodando o arquivo sozinho) com 60 000 `expect` por teste sob a carga — o mesmo achado da G1/G6 e o pedido
    5 da G4 (a G2 só confirma; nada da G2 falha).
  - Edge com o player RECONSTRUÍDO do fonte de agora (521 KB de JS, 153,9 KB gzip), mesma cópia do contorno, mesmo
    roteiro, agora com o bot corrigido: **Android rede** 10/10 voltas ao início, toque fora da zona não move, 28
    trechos, 12/12 salas, 3/3 chaves, **15 encontros com 15/15 voltas ao ponto exato**, 0 voltas ao início na
    travessia, saída → 839 (`ep1.s1108`); 0 erros de console e de rede (1 335 s de parede; quadro p95 50 ms com a
    máquina carregada; 2 avisos do runtime "imagens/fontes…"). **PC rede**: o mesmo (10/10, 28, 12, 3, 15/15, → 839),
    p95 16,9 ms (52 026 quadros), 0 erros de console. **Prisão do ep2**: Android normal (501, 502, 502; 1 encontro,
    1/1 volta → 513), Android "menos encontros" (498, 497, 503; 1, 1/1 → 514, a história já avançou do 513), PC (498,
    502, 499; 3 encontros, 3/3 → 513) — as mesmas salas da rodada anterior (mesmas sementes `g2-<cenário>`); 0 erros
    de console (o 404 do `/favicon.ico` da preparação de novo só em `setupConsole`); quadro p95 17,0 ms no PC e
    66–100 ms no Android sob a carga. **`android-frames`** (sob carga): parado p95 33,0 ms,
    dedo fora da zona 33,3 ms, arrastando 33,4 ms — o arrasto continua sem custo acima da base da máquina.
- **Passada de retomada (14/10, 05:10–05:40, depois da 2ª pausa por limite de uso):** nada da G2 tinha mudado desde
  13/10 21:07 e a G8 continua sem rastro (perfil de 12/10, `project.json` de 13/10 03:12, sem `local/F2_STATUS.md`).
  - **Correção — Espaço no PC:** o exercício independente da revisão (`local/.cache/review-G2`, 01:47–02:05, cenário
    `p-keys`) mediu que o Espaço — a tecla de voltar ao início do VBA (`GetKeyPressed(vbKeySpace)` → `TpMouse ActTp`,
    3965) — não fazia nada: o módulo só olhava o `cancel` (Backspace/X), e no runtime o Espaço é da ação `confirm`
    (uma tecla, uma ação). DECISOES #8 pede "no PC, teclado e mouse como antes" → `config.resetActions` (padrão
    `['cancel', 'confirm']`): o labirinto não usa `confirm` para mais nada (entrar = soltar/clicar) e toque/clique
    não são ações (são `taps`). Teste "teclas: `confirm`…" no falso — falha sem a correção (conferido trocando o
    padrão para `['cancel']`: `expected { x: 250, y: 120 } to deeply equal { x: 115, y: 120 }`), passa com ela.
  - Outro ponto da revisão conferido: o `prefsAfterToggle: null` dela era a leitura do IndexedDB ANTES de fechar as
    Configurações (o player grava o perfil ao sair da tela) — medido abaixo que o interruptor grava e vale.
  - Portão da G2 (`local/.cache/G2/out/gate4.log`, 05:19; de novo às 05:50, `gate5.log`: 25/25, 266 + 1 pulado, 33 s — os
    testes a mais são de outras tarefas): typecheck do pacote OK, vitest do pacote 25/25 arquivos
    (263 + 1 pulado, 21 s), prettier OK nos caminhos da G2. `maze*.test.ts` 40/40 (34 + 6 reais), números dos reais
    iguais aos anteriores (79 rotas; 20 "inalcançáveis daquela chegada", todos no 823/825; rede 28 trechos, 12 salas,
    3 chaves, 15 encontros, 6 727 quadros; ep2 45,5 % / 23,0 % em 200). Verificador (só leitura): importado 52
    inalcançáveis, cópia do contorno 15, 0 erros nos dois.
  - **Edge** (player reconstruído do fonte de 05:19 — 521,6 KB de JS, 154,1 KB gzip; a mesma cópia do contorno;
    máquina com ~25 processos node, ~29 do Edge, CPU 51 %; `local/.cache/G2/out/run6-*.log`):
    **Android rede** — 10/10 voltas ao início, toque fora da zona não move, 28 trechos, 12/12 salas, 3/3 chaves,
    15 encontros com 15/15 voltas ao ponto exato, 0 voltas ao início na travessia, saída → 839 (`ep1.s1108`); 0 erros
    de jogo, console e rede e 0 avisos do runtime (413 s; quadro p95 18,4 ms). **PC rede** — o mesmo (406 s; p95
    18,4 ms). **Prisão do ep2** — Android normal (salas 501, 502, 502; 1 encontro, 1/1 volta), Android "menos
    encontros" pelo IndexedDB (498, 497, 503; 1, 1/1), PC (498, 502, 499; 3, 3/3) — as mesmas salas das rodadas
    anteriores (mesmas sementes), todos até o 513 depois do painel; 0 erros (o 404 do `/favicon.ico` da preparação
    só em `setupConsole`). **`android-frames`** — parado p95 18,4 ms, dedo fora da zona 18,3 ms, arrastando 18,2 ms
    (1 172 movimentos cada): o arrasto não custa nada acima da base.
  - **"Menos encontros" pelas CONFIGURAÇÕES** (cenário novo `android-prison-reduced-ui`): título → Configurações →
    toque real no TEXTO de "Menos encontros no labirinto" (o alvo é a linha `label`, 461 × 44 px; a caixinha tem
    24 px) → marcado → "Voltar" (461 × 44 px) → perfil gravado `prefs.modules.maze.encounters = "reduced"` → com a
    MESMA semente do cenário do IndexedDB, o MESMO sorteio (498, 497, 503; 1 encontro, 1/1 volta; até o 513); 0 erros.
  - **Teclado no PC** (cenário novo `pc-keys`, sala 818): arrastar 101 pt pelo corredor e apertar a tecla — Espaço,
    Enter, Backspace e X com o botão SEGURO; Espaço, E, Z e Backspace depois de soltar: **8/8 voltas ao `$1`**, a sala
    não muda, 0 erros.
  - **Re-rodada sobre o fonte de 05:40** (a G7 mexeu em `runtime/src/dom/browser.ts` — varredura do hover — e em
    `player/src/{app,ui}.ts` entre 05:30 e 05:33; player reconstruído, 522,7 KB de JS; `run7-final.log`): `pc-keys`
    8/8; `android-prison-reduced-ui` igual (linha 461 × 44 px, perfil gravado, salas 498, 497, 503, 1/1); Android rede
    igual (10/10, 28 trechos, 12 salas, 3 chaves, 15/15 voltas, saída → 839, 0 erros, 408 s, p95 18,4 ms).
- **Passada de retomada (14/10, 15:05–15:30, depois da 3ª pausa por limite de uso):** nenhum arquivo da G2 mudou desde
  05:17; desde o `run7` (05:48) nada mudou em `kit/`, `testing/`, `runtime/src/**`, `player/src/**` nem no formato
  (só CONTRACTs, os módulos de G1/G3/G6 e o editor). A G8 continua sem rastro (perfis de 12/10, `project.json` de
  13/10 03:12, sem `F2_STATUS.md`) → a G2 fica `beta` (pedidos 3 e 4).
  - Portão da G2 (`G2/out/gate6.log`; máquina com ~80 processos node — os agentes do editor voltaram junto):
    typecheck do pacote OK, prettier OK nos caminhos da G2; vitest do pacote 24/25 (273 + 1 pulado) — vermelhos SÓ
    os 2 "sorteios" de `test/kit-core.test.ts` (do arquiteto, sem mudança desde 13/10 07:11) estourando os 5 s
    (7,7–8,0 s) sob a carga, o mesmo achado de antes. `maze.test.ts` + `maze-real.test.ts` + `kit-core.test.ts`
    rodados juntos fora do paralelismo do pacote: 3/3 arquivos, 51/51 (`G2/out/maze-tests6.log`).
  - Edge (player reconstruído do fonte de agora na pasta da G2; `G2/out/run8-resume.log` e
    `resultado-run8-resume.json`): `pc-keys` 8/8 voltas ao `$1`, a sala não muda; `android-prison` (salas 501, 502,
    502 = `ep2.s1840/1837/1837`; 1 encontro, 1/1 volta → 513), `pc-prison` (3 encontros, 3/3 voltas → 513),
    `android-prison-reduced-ui` (linha do interruptor 461 × 44 px, perfil gravado `encounters: "reduced"`, o mesmo
    sorteio das rodadas anteriores, 1/1 volta → 513) — os mesmos números das sementes de antes; 0 erros de console e
    de rede; 1 aviso do runtime "imagens/fontes não ficaram prontas em 4000 ms" ao abrir a 818 no `pc-keys` (carga;
    não é do módulo). Quadro p95: PC 16,8 ms; Android 33,2–50 ms sob a carga (as medidas isoladas do módulo são as
    do `android-frames` acima). O roteiro ficou parado no FECHAMENTO (`server.close()` da prévia, com o Edge já
    fechado) e foi encerrado por mim depois dos 4 cenários — não afeta as medidas.
- **Passada de retomada (14/10, 17:40–18:45, depois da 4ª pausa por limite de uso):** nenhum arquivo da G2 mudou desde
  05:17; das 15:30 às 18:30 nada mudou em `kit/`, `testing/`, `runtime/src/**`, `player/src/**`, formato nem perfis
  (só o editor; depois das 18:08 a G4 e a G7 voltaram — abaixo). A G8 continua sem rastro (perfis de 12/10,
  `project.json` de 13/10 03:12, sem `F2_STATUS.md`) → a G2 fica `beta` (pedidos 3 e 4).
  - Portão da G2 (`G2/out/gate7.log`, 17:41; ~80 processos node): typecheck do pacote OK, prettier OK nos caminhos da
    G2; vitest do pacote 23/25 arquivos (272 + 1 pulado) — os 3 vermelhos são TODOS estouro dos 5 s em testes de
    OUTROS donos sob a carga: os 2 "sorteios" de `kit-core.test.ts` (arquiteto; 10,5–11,4 s) e o "celular lento" de
    `heli-bot.test.ts` (G3; 6,3 s — o próprio teste imprime 100/100 vitórias). Os quatro arquivos rodados juntos fora
    do paralelismo do pacote (`G2/out/maze-tests7.log`): `maze.test.ts` + `maze-real.test.ts` + `kit-core.test.ts` +
    `heli-bot.test.ts` = 4/4, 55/55 (sorteios 0,3–0,4 s; "celular lento" 2,6 s). Números dos reais iguais aos de
    antes (79 rotas; 20 "inalcançáveis daquela chegada", todos no 823/825; rede 28 trechos, 12 salas, 3 chaves, 15
    encontros, 6 727 quadros; ep2 45,5 % / 23,0 % em 200 e 48,4 % / 19,1 % em 2 000).
  - Verificador (só leitura, `G2/verify-ro.ts`): importado 52 inalcançáveis, cópia do contorno 15 (os mesmos 15 de
    antes, nenhum de labirinto), 0 erros nos dois.
  - Edge (`G2/out/run9-resume.log`; player da G2 construído às 15:15 de um fonte que ainda era o de agora,
    `--no-build`; ~25–80 processos node e ~55 do Edge): **Android rede** — toque fora da zona não move, 10/10 voltas
    ao `$1`, 28 trechos, 12/12 salas, 3/3 chaves, 15 encontros com 15/15 voltas ao ponto exato, 0 voltas ao início na
    travessia, saída → 839 (`ep1.s1108`); 0 erros de console e de rede; 3 avisos do runtime "imagens/fontes não
    ficaram prontas em 4000 ms" (carga; não são do módulo); 1 066 s, quadro p95 33,5 ms sob a carga. **PC rede** — o
    mesmo (10/10, 28, 12, 3, 15/15, → 839), p95 16,8 ms (45 036 quadros), 1 aviso de imagens/fontes, 0 erros.
    **`android-frames`** — parado p95 16,9 ms, dedo fora da zona 16,9 ms (avatar parado), arrastando 17,0 ms (1 172
    movimentos cada; máx. 116,7 ms): o arrasto não custa nada acima da base. **`pc-keys`** 8/8 voltas ao `$1`, a sala
    não muda. **`android-prison`** — salas 501, 502, 502 (as mesmas da semente), 1 encontro, 1/1 volta → 513, p95
    17,2 ms. 0 erros de jogo/console/rede nesses três.
  - `local/.cache/G2/edge.ts` grava o resultado ANTES de fechar a prévia e espera o `server.close()` no máximo 5 s (na
    rodada 8 o roteiro ficou parado ali): a rodada 9 terminou sozinha (`exit 0`), sem Edge deixado aberto.
- **Passada W5 (consolidação; 14/10 22:29–22:59 e, depois da 5ª pausa por limite de uso, 15/10 00:54–01:35):** a G8
  continua sem rastro (perfil `subteste.json` de 12/10 19:43, `project.json` de 13/10 03:12, sem `F2_STATUS.md`) → a
  G2 fica `beta` (pedidos 3–4). Os 5 achados da revisão (`local/.cache/w4state/review_G2.json`) conferidos NO CÓDIGO:
  - **bloqueante (`ready`/Edge no importado):** continua dependendo da G8 — o portão de troca agora é completo (abaixo)
    e o `edge.ts --real` tem 12 cenários, inclusive salvar/carregar;
  - **maior (`!` girado do 827):** `params.ignore` (`config.ts#MazeParams.ignore`, `room.ts#readRoom`/`readMazeParams`),
    gravado pelo contorno e exigido pela auditoria; testes "`params.ignore`…" (falso) e "`!` GIRADO (827)…" (real);
  - **menor (auditoria incompleta):** `audit.ts` confere variáveis (tipo/escopo/inicial), cartão de reserva, entrada
    da rede, setas da prisão e `!` girado; o teste `maze-real` "contrato" passa a exigir tudo isso assim que houver
    estrutura; cenário `android-save` no Edge;
  - **menor ("menos encontros" no ep1):** `rules.armChance` só reduz o aleatório (chance da sala < 1); texto da opção
    "as fixas continuam"; decisão acima (pedido 5);
  - **menor (15/15 na tabela):** corrigido.
  - **Também nesta passada:** o teste do bot nas salas reais agora EXIGE que cada portal/saída de cada sala seja
    alcançável de PELO MENOS uma chegada sem sair do caminho (antes só registrava os pares inalcançáveis): 0 alvos
    órfãos. E o `edge.ts` deixou de registrar "(página fechada)" como erro de jogo no `android-save` (a 1ª página é
    fechada de propósito; agora valem os erros das duas páginas, e a 2ª também registra as respostas HTTP).
  - **Testes** (`G2/out/maze-tests10-w5.log`, 15/10 01:34): `maze.test.ts` 40 + `maze-real.test.ts` 8 = **48/48**. Bot:
    79 rotas, 20 pares "inalcançáveis daquela chegada" (todos no 823/825, só por teleporte), **0 alvos órfãos**; rede do
    ep1 no falso: 28 trechos, 12 salas, 3 chaves, 15 encontros com 15 voltas conferidas, 6 724 quadros (eram 6 727: na
    827 o bot anda pela escada); ep2: 45,5 % / 23,0 % em 200 (48,35 % / 19,05 % em 2 000); 827: 2 pares com encontro
    INEVITÁVEL pela escada (`$1 → 828.1`, `$2 → 826.2`), e a rota pela caixa envolvente (310/311 pontos só no girado)
    volta ao início sem resultado; encontro fixo da 818 com "menos encontros": 200/200 (sem a opção: 200/200).
  - **Contorno regenerado** (`node local/.cache/G2/structure.ts`, 15/10 01:00): auditoria **0 problemas** no ep1 (12
    salas) e no ep2 (8); verificador `flow.unreachable` 52 → **15** (nenhum de labirinto), 0 erros. Prova negativa
    (`G2/w5/audit-neg.ts`, mesma cópia): sem as variáveis `maze_*` → 7 problemas; sem o `ignore` → 1; sem o `onEnter` da
    prévia → 1; setas sem `setVar maze_dest` → 22; salas sem `challenge` → 20.
  - **Edge — 12/12 cenários** (player CONSTRUÍDO na pasta da G2 do fonte de 14/10 22:48 — `android-net` — e do de 15/10
    01:02 — o resto; entre os dois só mudou o `bird` da G4; cópia do contorno, `?dev=1&modules=maze`;
    Android 800×360 toque CDP + CPU 4×, PC 1280×720 mouse; máquina com ~8–12 processos node e ~13 do Edge;
    `G2/out/run12-w5-net.log` 14/10 22:59, `run13-w5b.log` 15/10 01:23 e `run14-w5b.log` 01:29):
    **`android-net`** 10/10 voltas ao início, toque fora da zona não move, 28 trechos, 12/12 salas, 3/3 chaves, 15
    encontros com 15/15 voltas ao ponto exato, 0 voltas na travessia, saída → 839 (`ep1.s1108`), p95 16,9 ms (22 510
    quadros); **`pc-net`** o mesmo (10/10, 28, 12, 3, 15/15 → 839), p95 16,9 ms (38 066 quadros); **`android-827`** e
    **`pc-827`** a rota da revisão (310 amostras fora da escada) volta ao `$1` sem resultado (`maze_used` vazio), e pela
    escada os 2 encontros disparam (2/2 voltas ao ponto) até a 828 (`ep1.s1097`); **`android-save`** 4 trechos (1 chave,
    3 encontros) → salvar no 827 → página NOVA (`maze_*` nos valores iniciais) → carregar: `maze_*` iguais, avatar no
    `$2` de chegada, trecho seguinte jogável (→ 826, `ep1.s1095`), 0 erros nas duas páginas; **`android-reduced-net`**
    "menos encontros" ligado e o encontro FIXO da 818 dispara mesmo assim (1/1 volta → 826); **`android-prison`**
    (salas 501, 502, 502; 1 encontro, 1/1), **`android-prison-reduced`** (IndexedDB) e **`android-prison-reduced-ui`**
    (Configurações: linha 461 × 44 px, perfil gravado `encounters: "reduced"`; o MESMO sorteio 498, 497, 503; 1/1),
    **`pc-prison`** (498, 502, 499 = `ep2.s1836/1837/1838`; 3/3) — todos até `ep2.s1851`; **`pc-keys`** 8/8 voltas ao
    `$1` (Espaço, Enter, Backspace, X com o botão seguro; Espaço, E, Z, Backspace soltos); **`android-frames`** parado
    p95 16,8 ms, dedo fora da zona 16,9 ms (avatar parado), arrastando 16,9 ms (1 172 movimentos; máx. 66,9 ms) — o
    arrasto não custa nada acima da base. 0 erros de console e de rede em todos (o `/favicon.ico` 404 é da preparação
    do IndexedDB, em `setupConsole`). Erros de jogo: 0, salvo 1 AVISO do runtime no `android-reduced-net` (nas duas
    rodadas): "slide ep1.s1103: imagens/fontes não ficaram prontas em 4000 ms" — a introdução da batalha aberta
    segundos depois de a página carregar, a frio, no Android 4×. **Não é do labirinto:** `G2/w5/warn-attrib.ts` abriu o
    `ep1.s1103` direto, a frio, SEM o módulo → o mesmo aviso na 1ª página (0 nas seguintes, com ou sem `maze`).
  - **Portão** (`G2/out/gate11-w5.log`, 15/10 01:32): typecheck do pacote OK, vitest do pacote **25/25 arquivos (301 + 1
    pulado)**, prettier OK nos caminhos da G2. (Às 00:55 e 00:57, com a máquina mais carregada, o mesmo portão ficou
    vermelho SÓ pelo "sorteios › uniformInt…" de `test/kit-core.test.ts` — do arquiteto, 60 000 `expect` — estourando
    os 5 s (5,7–5,8 s); rodado junto com os do labirinto fora do paralelismo do pacote: 3/3 arquivos, 59/59.)
- **Passada final (correção da verificação independente `local/.cache/w5/G2.verify.json`; 15/10 02:17–03:20):**
  - **Bloqueante (`ready` e Edge no importado) — continua aberto, causa externa:** às 02:17 o perfil `subteste.json`
    é de 12/10 19:43, o `project.json` importado de 13/10 03:12, sem `local/F2_STATUS.md` → status `beta` (pedidos
    3–4). Nada da G2 o resolve; o portão de troca está pronto (teste `maze-real` "contrato" + `edge.ts --real`, agora
    14 cenários). Com `beta`, o player publicado mostra o cartão (verificação: `real-pub` com 0 erros).
  - **Menor — ponto de volta VELHO:** módulo (`index.ts`: o ponto só vale com o encontro em `maze_used`) + contrato
    (prévia 817 e setas zeram `maze_return`, itens 2–3; `audit.ts#auditChapter` exige quando o labirinto tem
    encontros). Falso com a sala REAL 818 (`G2/finalfix/real-fake.ts`, as variáveis da verificação: `maze_used` [],
    `maze_return` `['ep1.s1087/30', 668,2, 192,1]`): começa no `$1` (87,2; 192,3) e apaga o ponto; com o encontro em
    `maze_used` (a volta de verdade), começa no ponto (668,2; 192,1). Auditoria: cópia ANTIGA 23 problemas (1 prévia +
    22 setas); `structure.ts` regenerado (02:27) → 0 no ep1 e no ep2, verificador 52 → 15, 0 erros; prova negativa:
    prévia sem zerar 1, setas sem zerar 22 (`G2/finalfix/audit-neg-*.log`). Edge `android-stale-return`: encontro
    real na 818 (`ep1.s1087/57` → batalha `ep1.s1102`), depois (1) `maze_used` [] e chegada DIRETA à sala → `$1`; (2)
    encontro ainda nos usados e entrada pela prévia `ep1.s1088` → `$1` (o `onEnter` zerou); (3) controle, volta de
    verdade → o ponto exato (454,2; 450,1); `maze_return` [] nos três; 0 erros.
  - **Menor — 2º dedo:** `config.touchJumpPt` (acima, "2º dedo"). Falso com a sala real 818 (as coordenadas do
    `copy-twofinger`): 2º dedo em (480;330) → o avatar fica em (200;192), não volta ao `$1`; o 2º sai, o 1º continua
    (+40 pt); 2º dedo no corredor (290;222) → não salta. Edge `android-twofinger` (Android 4×, toque CDP com 2 pontos):
    **10/10** o avatar fica com o 2º dedo fora do caminho, **10/10** o 1º dedo continua depois que o 2º sai, **10/10**
    sem salto com o 2º dedo no caminho; 0 erros. A 1ª versão (limite escalado pelo `dt`) deu 3/3, 3/3 e **2/3** (uma
    rodada com quadro lento: o avatar saltou para 290) → o limite deixou de escalar (`edge-all-dtscaled.log` ×
    `edge-all.log`). Achado de método: o `touchEnd` do CDP lista os pontos que SAEM (pedido 6, nota).
  - **Testes:** `maze.test.ts` 42 (novos: "TOQUE: outro dedo…", "ponto de volta VELHO…"; auditoria com os casos de
    zerar a volta; "sair do caminho…" agora sai em passos de dedo — um salto de 80 pt num quadro passou a ser "outro
    dedo") + `maze-real.test.ts` 8 = **50/50**; números dos reais iguais (79 rotas, 0 alvos órfãos; rede 28 trechos,
    12 salas, 3 chaves, 15 encontros com 15 voltas, 6 724 quadros; ep2 45,5 % / 23,0 % em 200; 827 2 pares
    inevitáveis; 818 com "menos encontros" 200/200).
  - **Edge — 14/14 cenários** (player construído do fonte de 02:57 na pasta da G2; cópia do contorno regenerada;
    `G2/finalfix/edge-all.log`, 02:57–03:15; máquina com ~13 processos node): `android-net` 10/10 voltas ao início, 28
    trechos, 12/12 salas, 3/3 chaves, 15 encontros com 15/15 voltas, → 839 (`ep1.s1108`), p95 16,8 ms; `pc-net` o mesmo,
    p95 16,8 ms; prisão (`android-prison` 501/502/502 1/1, `-reduced` e `-reduced-ui` 498/497/503 1/1, `pc-prison`
    3/3, todos até `ep2.s1851`); `android-frames` parado 16,9 / fora da zona 16,8 / arrastando 16,8 ms; `pc-keys` 8/8;
    `android-827` e `pc-827` atalho → `$1` com `maze_used` [], escada 2/2 → `ep1.s1097`; `android-save` `sameVars`, avatar
    no `$2`, trecho seguinte jogável; `android-reduced-net` o fixo dispara 1/1; `android-twofinger` 10/10 ×3;
    `android-stale-return` ok. **0 erros de jogo, console e rede** em todos (o `/favicon.ico` 404 da preparação só em
    `setupConsole`); 0 avisos "imagens/fontes…" nesta rodada.
  - **Portão** (`G2/finalfix/gate.log`, 03:15): typecheck do pacote OK (2 configurações), vitest do pacote **25/25
    arquivos (307 + 1 pulado, 37 s)**, prettier OK nos caminhos da G2.

## G4 — Bird / submarino (`bird`)

**Estado:** `ready` (critério da G4 medido no Edge, 13/10/2026 às 15h; o player publicado registra o módulo).
Re-medido com o código final às 19h50–20h40: tudo de novo, MENOS o p95 de quadro no Android 4×, que ficou em 2
vsyncs (33,1–33,5 ms) em 7 de 9 partidas com a máquina cheia de agentes. **Continuação (14/10, 0h40–2h):** achado e
corrigido um defeito do TOQUE — tocar no placar `Pontos` (o botão de pausa do slide) levava o submarino até o canto
de cima e matava com um cano passando (Edge: 3/3 mortes; depois da regra `pauseGuardPt`: 0/4, pausa abre, congela e
volta); p95 re-medido isolando a carga da máquina (linha de base na MESMA página): com a máquina mais livre,
**17,2–17,4 ms** no Bird × 16,9–17,0 parado — critério cumprido; sob carga pesada até o 572 PARADO passa de 33 ms
(39,9). Tudo de novo no Edge com o código final (vitória, morte, #18c, pausa por Esc e por toque). Arquivos:
`src/bird/{config,sim,bot,index}.ts`; testes `test/bird.test.ts` (27: simulação pura + ligação no falso com slide
sintético), `test/bird-bot.test.ts` (5: bots, balanceamento), `test/bird-real.test.ts` (5: slides reais, `skipIf`),
apoio `test/bird-support.ts`. **Retomada (14/10, 5h20–6h):** teste de MUTAÇÃO dos testes da G4 (21 mutantes: 3
sobreviviam — o `GoTo removeu` congelando os outros pares e as duas guardas da tela de morte); 3 testes novos →
21/21 mortos; Edge de novo com o player de AGORA (a G7 mexeu no `app.ts`/`style.css` depois da última medida) pela
URL PUBLICADA (sem `?dev=1`, sem `modules=`) e o caso do 2º dedo no placar (números abaixo). **3ª revisão +
correção (14/10, 18h; o relatório da correção se perdeu — conferida no CÓDIGO na W5):** no PC, voltar da pausa com o
mouse longe do submarino (o ⏵ do slide de pausa fica no alto, no lugar do placar) o levava num salto até o cursor →
morte (Edge: clique no ⏵ 3/3 mortes; Esc com o mouse no ⏵ 3/3); corrigido com a ESPERA na volta (`MouseGrip`, decisão
5: 0/2 e 0/2 depois) e testes novos (a cópia sai em `despawnX`, o `4` salvo visível, vitória × morte no mesmo passo,
passo longo). **Consolidação W5 (14/10, 22h30–):** os 5 achados da 3ª revisão conferidos no código; corrigido o que
faltava — o toque que FECHA a pausa pulava a tela de morte (decisão 6), esta seção dizia que o ❚❚ não mexe no
submarino no mouse (mexe: limite 1), o "+ 9 meus" virava item de lista no Prettier; limites de fora do módulo
registrados (pedidos 6 e 7); mutação e Edge de novo (números abaixo). **Retomada da consolidação W5 (15/10,
0h50–; a passada de 22h30 parou no limite de uso antes de medir o código final):** autoauditoria achou um sinal
falso no mouse — um CLIQUE comum no jogo com o mouse andando rápido (o submarino um quadro atrás do cursor) era
tratado como volta da pausa e o jogo ESPERAVA o cursor voltar ao submarino (Edge, código de 22h: 3/3 cliques com
salto de 60 px → canos parados e o aviso); corrigido (decisão 7: 0/3 depois) com teste e mutantes novos; mutação,
Edge e portão de novo com o código final (números abaixo).

**Como joga.** O submarino (`Sub`) fica no mesmo x; o CENTRO dele vai para a altura do ponteiro (`Top = Y − h/2`,
como o `GetCursorY` do VBA), limitado ao palco. Mouse: segue SEMPRE (o cursor é o submarino, como no PC
original; na 1ª amostra do mouse, o aviso "Esc pausa sem mexer o submarino"), MENOS logo depois de voltar da pausa:
a volta SOLTA o submarino e o jogo inteiro espera (canos e placar parados; aviso "Leve o mouse até o submarino para
continuar") até seguir o cursor mover o submarino no máximo `regrabTolPt` = 12 pt: o cursor passa pelo CENTRO dele
(± 12 pt; um salto entre dois quadros que atravessa o centro também vale) ou está além da borda do palco com ele
encostado nela. O módulo não vê a pausa (pedido 6): a volta aparece como Esc/P (`pause`) apertado num quadro do
jogo ou o quadro de `dt` 0 (o runtime recomeça o relógio em toda volta); o clique no ⏵ chega no quadro em que a
pausa fecha, ainda com `dt` > 0, e é igual a um clique comum — no quadro de um clique o submarino só FICA (os canos
andam) e o quadro seguinte decide: `dt` 0 = era a volta (solta), senão segue o cursor de novo (decisão 7). Toque: segue o dedo ENQUANTO ele está na tela, em qualquer x (DECISOES #8; o dedo pode ficar à direita,
sem cobrir o submarino); soltar = o submarino fica; o dedo EM CIMA do botão de pausa do slide (`Pontos`, com folga de
`pauseGuardPt` = 20 pt) não guia — tocar nele pausa sem levar o submarino ao canto (o ❚❚ do player já não guiava:
é interface, fora da entrada do palco). Na 1ª vez que o ponteiro é dedo aparece o aviso "Arraste o
dedo para cima e para baixo" (`ctx.ui.toast`; o slide 571 fala de mouse). A caixa de colisão é o `Coll` (o
"nariz", menor que o desenho), presa ao submarino. A cada `spawnEveryS` nasce uma CÓPIA do grupo `Cano` (etiqueta
`cano`; a 1ª já no começo) com o topo sorteado em `topRange`, andando `speed` para a esquerda; some em `despawnX`.
Passar pela moeda (`Coin`, transparente, filha da CÓPIA) = +1 uma vez (a moeda da cópia some) e placar `Pontos`;
`goal` → `go.win()`. Cano → tudo para, overlay `4` visível, canos com opacidade 0,3 (ver pedido 1); o toque (ou
confirmar) só conta depois de `deathConfirmDelayS` E com o dedo/botão solto (quem bateu arrastando não pula a tela
sem ver) → `go.lose()`; o toque vale no quadro SEGUINTE, se ele não for o da volta da pausa (`dt` 0) — o clique no ⏵
que fecha a pausa não confirma a morte. Acelerador: ação `boost` segurada → `boostSpawnEveryS`/`boostSpeed` (Shift por
`Project.input.bindings` — pedido 2 à G8; sem a ligação não há acelerador; no toque não há — PLANO_F2 §4,
pergunta 2). Não é cheat: o slide 571 manda "Aperte Shift pra acelerar". `devWin` (o U do VBA, só no dev —
DECISOES #16) põe o placar na meta. Tocar no submarino durante o jogo não faz nada.

**Decisões.** (1) Posição ABSOLUTA do dedo (não relativa): é a regra do VBA (o cursor É a altura) e mede 100 % no
bot a 250 pt/s. (2) Sem opção do jogador para a variante `original`: ela só troca o sorteio do topo por
`vbaRound` (os 2 extremos de 375 valores com metade da chance — imperceptível); fica pela `config` (`variant:
'original'`). (3) Sem controles na tela (`showControls`): o jogo inteiro é o arrasto. (4) Zona do botão de pausa
SÓ no toque (`steerTarget` em `sim.ts`): no mouse o cursor É o submarino (como no PC original) — LEVAR o cursor até
o ❚❚ ou o `Pontos` leva o submarino junto (limite 1), por isso o aviso do Esc no começo; uma zona no mouse não
ajudaria (o caminho até o canto já arrasta o submarino quase todo). No toque, o dedo que vai ao `Pontos` não tem por
que guiar. Zona = caixa do objeto + 20 pt para cada lado, porque o runtime AMPLIA alvos de toque pequenos até 44 px
(66 pt a 800×360 → 12 pt para cada lado do placar de 42 pt); folga até telas de ~320 px de altura. O dedo que guia e
passa por ali (canto de cima à esquerda, atrás do submarino) só deixa de guiar enquanto estiver dentro. (5) Volta da
pausa no mouse = ESPERAR o cursor (`MouseGrip` em `sim.ts`), não saltar até ele: segurar pelo CENTRO (± 12 pt) deixa
o salto abaixo da sobra da caixa de colisão no vão (~38 pt); segurar em qualquer ponto do desenho daria até meia
altura (44 pt). O critério é o SALTO (W5): só pelo centro, um clique comum com o cursor além da borda (submarino
encostado no alto ou no fundo, centro a até 44 pt do cursor) fazia o jogo esperar à toa. (6) Tela de morte: o
toque vale um quadro depois (16 ms) para descartar o clique no ⏵ que fecha a pausa; confirmar pelo teclado vale na
hora (quem fecha a pausa é Esc/P, não confirmar). (7) Clique no mouse = a mesma regra da tela de morte: decide o
quadro SEGUINTE (`dt` 0 = volta da pausa). Soltar o submarino no próprio quadro do clique fazia o jogo esperar à toa
quando o mouse andava mais de 12 pt por quadro (~720 pt/s — uma troca de vão rápida; no Flappy Bird se clica); o
custo agora é um quadro (16 ms) sem seguir o cursor a cada clique.

**Limites conhecidos (fora do módulo).** (1) **Mouse até o ❚❚ (PC):** com o cursor = submarino, levar o mouse até o
❚❚ do player (canto de cima) leva o submarino até o alto; com um cano passando, ele bate — antes da pausa ou logo
depois da volta (Edge, 14/10 18h: 2/2 mortes ao voltar; o cursor arrastou o submarino 261–455 px ANTES do clique). É a
regra do VBA (lá o botão de pausa era o próprio placar e o mouse também levava o pássaro); o aviso do começo ensina o
Esc, que não mexe nele. Pedido 6. (2) **2º dedo acidental fora do `Pontos` (toque):** o runtime passa o gesto para o
dedo novo; quando ele sai, o 1º dedo, ainda na tela, deixa de guiar até ser solto e posto de novo (3ª revisão: o
submarino saltou 173 → 331 px e depois ficou parado → morte). O módulo só vê um ponteiro. Pedido 7. (3) **Tela de
morte pulada pela ação do `4`** até a G8 (pedido 2): no PC, um clique logo depois de morrer, e no Android, soltar o
dedo PARADO, caem no `4` (`gameOver`) e vão direto ao game over — o mesmo destino do `onLose`, nada se perde.

### Regras do VBA → módulo (`BirdCore`, `local/extract/sub_ep2/vba.txt`)

| Regra do VBA                                                                       | Linha      | No módulo                                                                                                                                                                                       | Teste                                                                                  |
| ---------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `SetarBird`: `4` oculto, `Pontos = "0"`, apaga as cópias `$*`/`Coin` salvas        | 1609–1622  | `createBird`: overlay oculto, placar 0; cópias são do módulo (o hospedeiro limpa)                                                                                                               | "começa como o SetarBird", "overlay 4 salvo VISÍVEL"; real "placar 0"                  |
| 1º `Cano.Duplicate` ANTES do laço                                                  | 1630–1640  | 1º passo da `BirdSim` cria o par                                                                                                                                                                | "o 1º par nasce no começo"                                                             |
| `Bird.Top = GetCursorY − Bird.Height / 2`                                          | 1645       | `subTopFor` (centro no alvo) **+ submarino inteiro no palco** (corr.)                                                                                                                           | "põe o CENTRO na altura-alvo"                                                          |
| `Coll.Top = Bird.Top + (Bird.Height − Coll.Height)`                                | 1646       | `layout.hitbox` lido do slide (no real: `dy = h_sub − h_coll`, conferido)                                                                                                                       | real "geometria do VBA"                                                                |
| `Wait(2.25 − IIf(Shift, 1, 0), "sub")`                                             | 1648       | `spawnEveryS` 2,25 / `boostSpawnEveryS` 1,25; **desconta o excesso do passo** (corr.: o `Wait` zerava)                                                                                          | "um a cada 2,25 s", "acelerador 1,25 s"                                                |
| `.Top = RandomInt(-20, -394)`                                                      | 1650       | `topRange` + `topChoice` **`uniform`** (DECISOES #10) / `vbaRound` na `original`                                                                                                                | "topo sorteado"                                                                        |
| `.Left = Ad.Shapes("Cano").Left`                                                   | 1651       | `layout.pipe.x` = x do molde (fora da tela)                                                                                                                                                     | real "fora da tela, à direita"                                                         |
| `If GetKeyPressed(vbKeyU) Then Pontos + 1`                                         | 1663       | `devWin` (só no modo dev; DECISOES #16)                                                                                                                                                         | "devWin"                                                                               |
| `IncrementLeft (−150 − IIf(Shift, 150, 0)) * DeltaTime`                            | 1669       | `speed` 150 / `boostSpeed` 300 pt/s                                                                                                                                                             | "velocidade … 150; 300"                                                                |
| `If Left > −75 … Else Delete … GoTo removeu`                                       | 1668–1673  | `despawnX` −75 por PAR; **os outros pares andam no mesmo passo** (corr.: o `GoTo` os congelava um quadro)                                                                                       | "some em −75", "não congela os outros", "a CÓPIA sai da tela"                          |
| `InCollision(Coll, peça)` (estrito; só visíveis)                                   | 1675, 2946 | `overlaps` do kit; moeda pega não conta de novo                                                                                                                                                 | "colisão pela caixa MENOR", "moeda +1 UMA vez"                                         |
| moeda: `Pontos + 1`, `Visible = False`, `ChangeText`                               | 1676–1679  | filho `Coin` da CÓPIA oculto; `createCounter`                                                                                                                                                   | "moeda pega"                                                                           |
| `If Pontos >= 30 Then GoToNext`                                                    | 1680–1683  | `goal` → `go.win()` (o `onWin` do desafio é `next`)                                                                                                                                             | "a meta vence"; Edge                                                                   |
| cano: `SlideBatalha`, `4` para a frente e visível, `Exit Sub`                      | 1685–1689  | `die()`: tudo para, overlay; toque/confirmar → `go.lose()` (o `onLose` = game over, checkpoint 572); vitória × morte no mesmo passo: vale o 1º par                                              | "cano: overlay 4", "SEGUROU…", "MESMO passo"; Edge                                     |
| `Pontos` com `CLICK MACRO Pause` (a pausa deixava o laço rodando — relatório §2.4) | —          | a pausa do runtime congela o módulo (relógio do jogo); no toque, o dedo no `Pontos` não guia; no mouse, a volta ESPERA o cursor no submarino; morto, o ⏵ que fecha a pausa não confirma (corr.) | "toque no botão de pausa…", "PC: voltar da pausa…", "morte + pausa"; Edge PC e Android |

(corr.) = correção DECISOES #10/#19; mesma regra, sem o defeito.

### Para a G8 (contrato com o perfil)

- **Onde roda:** como está — `challenge.module: "bird"` no ep2 573 (checkpoint 572, `onWin` `next`, `onLose`
  `gameOver` → slide de game over); o cartão continua como queda do modo história. `params`: nenhum. `outcomes`:
  nenhum (só `win`/`lose`). Variáveis: nenhuma (o placar é da execução; o VBA também zerava).
- **`config`:** `goal`, `spawnEveryS`, `speed` (as que o perfil já grava — `readConfig` sem avisos, teste real); o
  resto tem padrão no `BIRD_DEFAULTS`. Não gravar `original` (o padrão do módulo já traz `topChoice: vbaRound`).
- **Objetos exigidos:** `Sub`, `Cano` com `$1`/`$2`/`Coin`. Opcionais: `Coll` (sem ele, a caixa do submarino),
  `Pontos`, `4` (sem ele, a morte encerra direto).
- **Ação a MANTER:** o clique `pause` do `Pontos` no 573 (é o botão de pausa do slide; o módulo só impede que o
  dedo que toca nele guie o submarino — `names.pause`/`pauseGuardPt`, conferido no teste real).
- **Ação a tirar:** o clique do overlay `4` no 573 (`gameOver`, macro `PassarSld`) → `dropClick: ["^4$"]`. Hoje o
  toque nele navega ANTES do resultado do módulo (o destino é o mesmo do `onLose`, medido no Edge, mas o módulo é
  descartado sem resultado e a espera "dedo solto + 0,5 s" não vale).
- **Ligação:** `input.bindings.boost = { "keys": ["ShiftLeft", "ShiftRight"], "label": "Acelerar" }` (sem
  `touchButton`).
- **DECISOES #18c:** já feito (`dropClick` do `Sub` em 574–577/619–623) — conferido (teste real + Edge).
- Opcional (G7/G8, texto): a instrução do 571 só fala do mouse; o aviso do módulo cobre o toque.
- **Passo 3 (série inteira):** com o Bird `ready`, o 573 do player publicado NÃO mostra mais o cartão (só com "Pular
  minigames"). Para jogar DE VERDADE no Edge: `play()` de `local/.cache/G4-bird/edge.ts` (toca no submarino do 572,
  lê as cópias `[data-nv-tag="cano"]` e a `Coll` pelo DOM e leva o dedo/mouse ao centro do vão; ~71 s; ou ~40 s no PC
  segurando Shift com a ligação `boost`); para vencer sem jogar, `?dev=1` + `devWinModule()`.

### Números medidos (G4)

- Portão do pacote: `bird*` 33 testes verdes, `typecheck` sem erro nos arquivos da G4, prettier ok (os vermelhos do
  portão hoje são de `maze-real`/`hovermaze-real`, de outras tarefas em andamento).
- Portão de novo às 19h50 (máquina cheia de agentes): `npm run gate -- modules --paths <G4>` deu 1 vermelho meu —
  `bird-real` "o desafio aplica o resultado…" estourou os 5 s padrão (5,7 s) só LENDO os 44 MB de seções do SUB, que
  cada teste relia. Corrigido: as seções são lidas UMA vez por arquivo (cache) e os testes que leem têm tempo explícito
  (120 s); o balanceamento do portão roda 250 sementes por medida (com 1 000 eram 46 s + 18 s; os números de 1 000 abaixo
  saem de `local/.cache/G4-bird/measure.ts`, re-rodado às 19h50: idênticos). Portão de novo às 20h40: typecheck ok,
  os 33 `bird*` verdes, prettier ok nos caminhos da G4; os únicos vermelhos do pacote foram 2 tempos-limite de
  `kit-core` (do arquiteto; sozinho passa — pedido 5).
- Sorteio do topo (10 000): inteiros em [−394, −20], 5 faixas a 20 % ± 1,5 p.p.; 3 valores em 30 000: uniforme
  1/3 ± 1 p.p., `vbaRound` 25/50/25 ± 1 p.p.
- Bot no falso (slide sintético, 100 sementes): mouse 100/100 (65–75 s); dedo a 400 pt/s 100/100; parado perde
  100/100 (mediana 4,83 s, p90 7,07 s, máx. 11,6 s; 0,25 ponto em média). Slide REAL do ep2: dedo a 400 pt/s
  100/100 com o placar "30".
- Balanceamento (simulação pura, 1 000 sementes): bot instantâneo 100 % nas duas variantes, 70,2 s por partida
  (38,7 s com o acelerador); dedo a 250–400 pt/s 100 %; 200 pt/s 83,9 % (27,7 pontos em média); 150 pt/s 11,2 %;
  100 pt/s 0,2 %.
- Edge (`local/.cache/G4-bird/edge.ts`; projeto IMPORTADO como está; Android 800×360 toque + CPU 4×, PC 1280×720):
  - Android, ARRASTO de verdade (`Input.dispatchTouchEvent`), começando pelo toque no submarino do 572: 30 pontos
    em 71,0 s → slide 574 (`onWin`); quadro p95 16,8 ms (4 259 quadros, máx. 50 ms). Morte depois de 3 pontos →
    overlay (canos a 0,3) → toque → game over em 251 ms → "Recomeçar batalha" → 572 → toque no submarino → Bird do
    zero (placar 0, 1 par). p95 16,8 ms (um quadro de 383 ms isolado nessa partida). 0 erros de jogo/console.
  - PC com mouse: 30 pontos em 72,4 s → 574; p95 16,8 ms; Esc no meio (2 pontos): canos parados por 1,2 s, volta
    no mesmo slide sem reiniciar; morte → game over em 121 ms → Recomeçar → do zero. 0 erros.
  - #18c, 9 slides × 2 aparelhos: 17/18 toques no submarino (o 623 no Android já tinha avançado sozinho —
    `afterMs 0`), 0 voltas ao Bird (572/573), 0 erros.
  - Cópia privada com os pedidos à G8 aplicados à mão (`4` sem ação, `boost` = Shift): Android 30 pontos em 71,1 s
    (p95 16,9 ms), morte → `go.lose()` do módulo → game over em 325 ms; PC SEGURANDO Shift: 30 pontos em 39,6 s
    (simulação: 38,7 s), morte → 130 ms. 0 erros.
  - Alvo de toque: o submarino do 572 tem 94 × 59 px a 800×360 (≥ 44).
- Edge, RE-MEDIDO com o código final (13/10, 19h50–20h40; player construído do FONTE numa pasta temporária —
  `static`, sem recarga do Vite quando outros agentes editam; cache da prévia em `local/.cache/G4-bird/cache`). A
  máquina estava cheia de outros agentes com Edge/vitest (a G3 mediu o Heli no mesmo horário com p95 de 33–66 ms):
  - projeto como está: Android 30 pontos em 71,2 s → 574; PC 30 em 72,3 s → 574 com a pausa (Esc) congelando os
    canos (mesmas posições depois de 1,2 s) e voltando sem reiniciar; morte → game over em 471 ms (Android) e 462 ms
    (PC) → Recomeçar → Bird do zero; #18c: 8/9 toques por aparelho (o 623 avança sozinho), 0 voltas ao Bird, 0 erros
    (na 1ª rodada do PC o 620 já tinha avançado antes do toque, com 6 entradas em `errors()` sem o texto registrado —
    refeita com o texto: 8/9, 0 entradas). 0 erros de console;
  - cópia com os pedidos à G8: Android 30 em 71,1 s → 574; PC SEGURANDO Shift 30 em 40,0 s; morte → `go.lose()` do
    módulo → game over em 311–1 129 ms (Android, 3 rodadas) e 344–3 028 ms (PC, 3 rodadas; o de 3 s numa travada da
    máquina — máx. de quadro 516 ms naquela página). 0 erros;
  - quadro (rAF) no Android 4×: p95 **16,9–50,1 ms** conforme a carga do momento (9 partidas: 16,9 · 33,1 · 33,3 ·
    33,4 · 33,4 · 33,4 · 33,5 · 33,5 · 50,1 — 1 de 9 dentro dos ≤ 33 ms do critério, 7 de 9 em 33,1–33,5); p50 sempre
    16,7. O p95 é quantizado no vsync (16,7 / 33,3 / 50): 33,4 = 5 % dos quadros em DOIS vsyncs (30 fps). Linha de
    base no MESMO aparelho, 5 s no 572 parado: p95 16,8–17,2 ms. Trabalho da
    thread principal (`TaskDuration` do CDP, já estrangulado): 1,5–4,2 ms/quadro parado, 7,0–11,8 ms/quadro no Bird
    (inclui o roteiro, que lê a cena por `getBoundingClientRect` — ler a cada 50 ms em vez de 12 ms não mudou nada:
    33,5 × 33,4). Às 15h (máquina mais livre) o mesmo código mediu 16,8–16,9. PC: p95 16,8–17,0 sempre;
  - experimento (só na página do teste): `will-change: transform` nas cópias `cano` → 16,9 ms numa rodada e 50 ms na
    outra — INCONCLUSIVO com essa carga (não virou pedido);
  - avisos do runtime "imagens/fontes não ficaram prontas em 4000 ms" no 572/573 em 4 de 20 páginas (inclusive PC, e
    no 572, antes de o Bird começar): carga da máquina na prévia; não apareceram às 15h e não vêm do módulo.
- **Continuação (14/10, 0h40–2h; mesma prévia `static`; máquina com 30–55 processos do Edge e 50–90 % de CPU):**
  - Portão antes de mexer: `npm run gate -- modules --paths <G4>` verde (25 arquivos, 259 testes + 1 pulado, 64 s).
    No fim: verde (25 arquivos, 261 + 1 pulado, 57 s; `bird*` 35); a rodada anterior a essa teve só os 2
    tempos-limite de `kit-core` do pedido 5 (sozinhos, passam).
  - **Pausa no TOQUE** (`local/.cache/G4-bird/pause-touch.ts`, Android 4×, toques reais do CDP de ~100 ms, sempre num
    momento de PERIGO: um par cruzando a caixa de colisão com o vão abaixo do placar). ANTES da regra: tocar no
    `Pontos` = **3/3 mortes** (o submarino subia 78–258 px até o placar; a pausa abria por cima do overlay de morte).
    O ❚❚ do player: 3/3 sem morte, submarino parado (a entrada do palco ignora a interface `[data-nv-ui]`). DEPOIS
    (`pauseGuardPt` 20): `Pontos` **0/4 mortes**, submarino parado (0 px), pausa aberta, canos congelados (2 leituras
    1 s afastadas DENTRO da pausa: iguais), "Continuar" volta ao Bird com o mesmo placar e o jogo segue (o placar
    cresceu entre as tentativas); ❚❚ 0/4 mortes, idem. 0 erros de jogo/console. Os 2 testes novos falham sem a regra
    (conferido tirando-a e pondo de volta).
  - **Quadro no Android 4× isolando a carga** (`local/.cache/G4-bird/perf.ts`): por página, 8 s PARADO no 572 (mesma
    cadência de toques do roteiro) e 30 s de Bird com o dedo; o bot roda NA página e só lê `style.translate` das
    cópias (sem layout forçado por quadro); A = como está, B = `will-change: transform` nas cópias (só na página),
    intercalados. Máquina carregada: A 572 parado p95 **39,9** / Bird 66,6; B parado 33,6 / Bird 33,3. Máquina mais
    livre (3 min depois): B parado 17,0 / Bird **17,2**; A parado 16,9 / Bird **17,4** (≤ 33 ms do critério; 1 700
    quadros, 12 pontos em 30 s). Thread principal por quadro (já estrangulada): parado 2,4–3,7 ms; Bird 6,0–7,1 ms
    (script 1,4–1,6; estilo 0,5; layout 0,04) — o módulo + hospedeiro + o bot da página custam ~3,5 ms estrangulados
    (~0,9 ms reais) por quadro. Conclusão: o que estoura o p95 é a carga da máquina (o 572 parado também estoura); o
    `will-change` não muda nada com a máquina livre e, carregada, o efeito se confunde com a linha de base —
    INCONCLUSIVO de novo, sem pedido.
  - **Tudo de novo com o código final** (`edge.ts real`, `POLL_MS=40`): Android 30 pontos em 72,7 s → 574 (p95 33,3
    com a máquina carregada); morte depois de 3 → overlay (canos a 0,3) → game over em 731 ms → Recomeçar → 572 →
    Bird do zero; #18c 8/9 (o 623 avança sozinho), 0 voltas, 0 erros. PC: 30 em 75,7–78,3 s → 574 (p95 17,0); pausa
    por Esc: `paused` = true, canos congelados (2 leituras 1 s afastadas iguais; até a tecla chegar andaram 3–4 px —
    o `edge.ts` antigo comparava ANTES × DURANTE e acusava isso como "não congelou"; corrigido), volta sem reiniciar;
    morte → game over (4,4 s numa rodada: o slide de game over esperou o tempo-limite de imagens/fontes — aviso do
    runtime por carga, não do módulo); #18c 8/9, 0 voltas. 0 erros de console; `errors()` só com os avisos de carga.
- **Retomada (14/10, 5h20–6h; nada da G4 mudou desde 1h08; a G7 mexeu no player depois da última medida):**
  - Portão antes de mexer (5h22): `npm run gate -- modules --paths <G4>` verde (25 arquivos, 263 + 1 pulado, 18 s);
    no fim: verde (25 arquivos, 266 + 1 pulado, 22 s; `bird*` 37; prettier ok nos caminhos de código — esta seção
    NÃO passava: a 3ª revisão achou a linha seguinte começando por "+", corrigida na W5).
  - **Mutação** (`local/.cache/G4-bird/mut/packages/modules/mutate.cjs`, cópia privada; os 12 mutantes da 2ª revisão
    e mais 9 meus, contra `bird.test.ts` e `bird-bot.test.ts`): ANTES 18/21 mortos — sobreviviam M4 (`GoTo removeu`:
    sumir um par congela os seguintes), M5 (a tela de morte arma com o dedo ainda segurando: soltar, que o runtime
    conta como toque, pulava a tela) e M14 (morte aceita toque/confirmar antes de `deathConfirmDelayS`). Testes
    novos: "sumir um par NÃO congela os outros…", "morte: o dedo que guiava SEGUROU além do tempo e soltou…" e o
    passo "antes de `deathConfirmDelayS`" no "morte no PC". DEPOIS: **21/21** (cada um morto pelo teste novo dele).
    `bird*` = 37 verdes.
  - **Edge pela URL PUBLICADA** (`?slide=572` só — sem `?dev=1`, sem `modules=`: o `ready` basta; `edge.ts` com
    `G4_QS=''`; player construído do FONTE de agora; `w4r-pub.{json,log}`): Android (toque real, CPU 4×) 30 pontos em
    76,7 s → 574, p95 **18,4 ms**; morte depois de 3 → overlay (canos a 0,3) → toque → game over em 669 ms →
    Recomeçar → 572 → Bird do zero (placar 0, 1 par); #18c 8/9 (o 623 avança sozinho), 0 voltas. PC (mouse) 30 em
    76,9 s → 574, p95 18,3; Esc no 2º ponto: pausa, canos parados (3 leituras iguais, 0 px até a tecla), volta sem
    reiniciar; morte → game over em 160 ms → Recomeçar → do zero; #18c 9/9, 0 voltas. **0 erros** de jogo e de
    console nas 6 páginas.
  - **Pausa no toque** (`pause-touch.ts`, Android 4×, sempre com um par cruzando a caixa de colisão e o vão abaixo
    do placar): `Pontos` 3/3, ❚❚ 3/3 e o caso NOVO **2º dedo no `Pontos` com o 1º ainda guiando** 3/3 — em todos:
    pausa aberta, 0 mortes, submarino 0 px, canos congelados, "Continuar" volta com o mesmo placar e o jogo segue; 0
    erros. (A 2ª revisão tentou esse caso e o roteiro dela soltava o 1º dedo em vez do 2º — `touchEnd` do CDP com
    pontos solta OS LISTADOS, medido em `cdp-multitouch.ts` — por isso "não pausou" lá; com o 2º dedo solto, pausa.
    No runtime o 2º dedo assume o gesto; depois da pausa o 1º não guia até um novo toque — sem salto.)
- **Consolidação W5 — retomada (15/10, 0h50–1h40; código FINAL; projeto importado de 13/10 03:12 e player/runtime
  sem mudança desde 14/10 22h42; scripts e logs em `local/.cache/G4-bird/w5/`):**
  - Testes: `bird*` **47** verdes (37 + 5 + 5). O novo "PC: clique comum com o mouse ANDANDO rápido…" falhava no
    código de 22h (canos parados: x 830 × 827,5 esperado) e passa no de agora; "voltar da pausa com o cursor LONGE"
    passou a ler as posições DEPOIS da volta (no clique, os canos andam o quadro do clique).
  - **Mutação** (`mut5/packages/modules/mutate.cjs`, cópia privada ressincronizada com o código de agora;
    `mutate-w5b.log`): **59/59 mortos** — os 21 da G4 (M), os 21 da 3ª revisão (R; os 4 que sobreviviam a ela — R1
    cópias nunca removidas, R13 `4` não escondido, R7 vitória × morte no mesmo passo, R17 relógio sem teto — morrem
    pelos testes da correção de 18h) e 17 da volta da pausa e da tela de morte (N; N4/N5/N8 refeitos para o
    `mouseMode`; N16 "clique solta como o Esc" e N18 "quadro do clique para tudo" novos). O M5 aparecia VIVO no log
    das 22h49 porque a cópia tinha os testes das 22h35; com os de agora, morre.
  - **Edge** pela URL PUBLICADA (só `?slide=572`; player FONTE de agora construído numa pasta minha, `w5/player3`):
    - PC, volta da pausa num momento de PERIGO (`resume.ts`, `resume-w5b.*`): Esc → mouse ao ⏵ → clique **3/3** e
      Esc → mouse ao ⏵ → Esc **3/3**: 0 mortes, submarino 0 px, jogo esperando com o aviso; levar o mouse ao
      submarino → os canos andam e ele segue vivo 2 s depois. Esc, Esc com o mouse parado 3/3: 0 px, sem espera nem
      aviso (numa delas o roteiro, que não guia nessa medida, deixou o par seguinte chegar 1,6 s depois → morte; não
      é da volta). O caminho mouse → ❚❚ continua sendo o limite 1 (22h44: 2/2 mortes, submarino arrastado 472 px).
    - PC, clique COMUM com o mouse andando (`clickmove`: salto de 60 px num evento + clique): código de 22h
      (`w5/player2`) **3/3 com o jogo parado** e o aviso "Leve o mouse…" (2 eventos distintos; a 3ª leitura pegou o
      2º ainda parado); código de agora **0/3** — sem aviso, canos andando, submarino no cursor (0 px), vivo.
    - Tela de morte + pausa (`deadpause.ts`, `deadpause-w5b.*`): morto, tocar no `Pontos` → pausa → tocar no ⏵ →
      continua na tela de morte: Android 3/3, PC 3/3; o toque seguinte → game over (pela ação do `4`, até a G8) em
      633–1 028 ms (Android) e 131–335 ms (PC).
    - Pausa no toque (`pause-touch.ts`, Android 4×, `pause-touch-w5b.*`, `pause-touch-second-w5b.*`): `Pontos` 3/3,
      ❚❚ 3/3, 2º dedo no `Pontos` com o 1º guiando 3/3 — pausa aberta, 0 mortes, 0 px, canos congelados, volta com o
      mesmo placar.
    - Partida inteira (`edge.ts`, `edge-w5b.*`): Android (toque real, CPU 4×) **30 pontos em 70,7 s → 574**, p95
      **16,9 ms** (4 218 quadros); morte depois de 3 → canos a 0,3 → toque → game over → Recomeçar → Bird do zero
      (placar 0, 1 par); #18c 8/9 (o 623 avança sozinho), 0 voltas. PC **30 em 73,8 s → 574**, p95 16,9; Esc no 2º
      ponto congela (leituras iguais na pausa), volta sem reiniciar; morte → game over em 817 ms → Recomeçar → do
      zero; #18c 8/9, 0 voltas. 0 erros de jogo e de console nas 6 páginas. (Ao vencer, o roteiro solta o dedo/botão
      depois de o 574 chegar e soltar avança o diálogo do 574 — por isso o `after` dele marca o 575.)
    - Quadro no Android 4× com a máquina CHEIA (38–45 Edge de outros agentes, CPU 37–60 %): a partida de morte
      (9,5 s) mediu p95 67,2 ms; repetida 2×: 116,5 ms (com os avisos do runtime "imagens/fontes não ficaram prontas
      em 4000 ms" no 572/573 na MESMA página — carga) e **17,2 ms**. Como nas medidas anteriores (linha de base na
      mesma página), quem estoura é a carga, não o módulo.
  - **Portão** `npm run gate -- modules --paths <G4>`: verde — typecheck ok (2 configurações); 25 arquivos, **301
    testes + 1 pulado**, 84 s; Prettier ok. A rodada anterior, com a máquina cheia, teve só os 2 tempos-limite de
    `kit-core` "sorteios" (9,4 s e 11,9 s — pedido 5); repetida, verde. Esta seção passa no Prettier (conferido pelo
    diff do arquivo inteiro: nenhuma diferença nas linhas da G4).

## G3 — Heli (`heli`)

**Estado (13/10/2026; retomada 14/10; 4ª passada 14/10 05h; correção 14/10 06h; 6ª passada 14/10 15h–18h e
consolidação W5 14/10 22h–23h + retomada 15/10 01h, sem mudança de código — só conferência e medição; correção
final W5 15/10 01h50: tempo-limite dos testes de bot e números do `maxHeliStep`, sem mudança de comportamento):**
`ready`, com 2 pendências ACEITAS, nenhuma do módulo: (a) a guarda de 0,5 s da tela de morte no toque no palco e a
explosão estão **resolvidas no módulo, pendentes no jogo publicado (G8, pedido G3.1)**; (b) o quadro p95 ≤ 33 ms
com 10+ velhas (estresse artificial) vale na maioria das rodadas, não em todas (pedido G3.10 ao arquiteto) — o
jogo real (até 4 velhas) fica em 16,8–17,0 ms. O player publicado roda
o Heli no lugar do cartão (medido no Edge sem `?dev`, de novo em 14/10 06h com o player do fonte atual; a opção
"sorteio original" das Configurações chega ao módulo — medido de ponta a ponta). Correção de 14/10 06h (revisão
adversarial): o toque no palco na tela de morte também espera os 0,5 s; passo longo feito em pedaços (o tiro não
atravessa a velha em quadro de até 0,1 s). Arquivos: `src/heli/{config,sim,bot,index}.ts`; testes `test/heli.test.ts` (simulação pura + ligação no falso, slide
SINTÉTICO), `test/heli-bot.test.ts` (bot, 100 sementes × 2 variantes), `test/heli-real.test.ts` (slide real,
`skipIf`); apoio `test/heli-support.ts` (slide sintético, `layoutOf`, `playBot`).

**Como joga.** Sobreviver ao `Timerzão` (90 s de JOGO — a pausa congela) atirando nas velhas que nascem uma por
segundo numa das 5 faixas (cópias dos moldes `Vó1..5`, etiqueta `velha`) e atravessam a tela a 200 pt/s; uma que passa
da borda direita = morte. ↑/↓ (setas/WASD ou os botões da tela) a 300 pt/s; Fogo (Enter/Espaço/Z/E ou o botão) =
um tiro por vez saindo da boca `Saida` do grupo `Heli`.

**Decisões (com o motivo):**

- **Fogo = segurar OU apertar** (`held || pressed` de `confirm`): o `GetKey` do VBA é "segurando" — segurar Fogo
  atira de novo assim que o tiro anterior sai da tela; o botão Fogo segurado faz o mesmo no toque.
- **Morte:** o overlay `5` do slide + as velhas esmaecidas a 30 % (`deathDimEnemies`): as cópias ficam POR CIMA do
  overlay (a API não tem ordem de desenho; o VBA trazia o overlay para a frente) e 30 % é o que se veria sob o preto a
  70 % dele. Toque/clique no palco, Enter/Espaço ou "Continuar" → `go.lose()`, TODOS só depois de 0,5 s de jogo
  (`deathConfirmDelayS`): quem segura ou martela o Fogo não pula a tela sem ver. (Até 14/10 05h o toque no palco
  valia na hora: em 16:9 sem faixa lateral o Fogo fica SOBRE o palco e quem errava o botão por poucos px pulava a
  tela — achado da revisão; só morde depois que a G8 tirar o clique próprio do `5`, pedido G3.1.)
- **Morte no toque (14/10):** ↑ ↓ somem e o Fogo vira **"Continuar"** (`deathControlLabel`, `ctx.controls` com
  `row`) no mesmo canto — o overlay do original não diz o que fazer ("VOCÊ MORREU" + 3 frases) e, com ↑ ↓ Fogo
  ainda na tela, nada indicava a saída. `row` e não `split`: o botão redondo de 64 px cortava a palavra (medido:
  "Continu…" saindo da tela); o `row` tem a largura do texto (103×44 px a 800×360) e o centro do antigo Fogo cai
  dentro dele. Vale como confirmar (o mesmo atraso de 0,5 s: o dedo que martelava o Fogo não pula a tela).
- **Quadro longo (14/10 06h; números corrigidos em 15/10 01h50):** o acerto é testado no FIM do passo (como o VBA, por
  quadro). A aproximação tiro × velha é de 1000 pt/s; se ela passar da janela de sobreposição em X (tiro + velha) num
  só passo, o tiro pode atravessar a velha sem acertar. Um passo mais longo que `maxHeliStep` (metade da janela ÷
  aproximação) é feito em pedaços iguais — o mesmo que vários quadros curtos (teste: dt 0,1 = dois de 0,05, estado
  idêntico). No slide REAL o hospedeiro devolve a caixa GIRADA da velha (rot 16,6°: 67,1 × 80,9 pt; sem giro,
  49,2 × 69,8): janela de 107,5 pt (tiro 40,4 + 67,1) e `maxHeliStep` ≈ 0,054 s — ali nem o teto de 0,1 s do runtime
  (100 pt) atravessaria. (Até 15/10 01h este texto dizia 89,6 pt e 0,045 s, com a largura sem giro.) Os pedaços são
  robustez para velhas mais estreitas: com 40 pt (janela de 80 pt) sem eles 5–7 de 50 tiros atravessavam a 0,09–0,1 s
  e o bot a ~10 fps vencia 95/100 (testes "quadro longo…" e "celular lento"). Até ~18 fps (0,054 s) nada muda no
  slide real (as partidas com semente a 60 fps são as mesmas). `HeliEvents.killed` virou lista (um passo em pedaços
  pode abater mais de uma). Nota de fidelidade (não muda o jogo; DECISOES #19): o `InCollision` do VBA usava
  `Left/Width` do PowerPoint, que são da caixa SEM giro — a caixa girada do módulo é ~9 pt mais larga de cada lado.
- **Slide salvo sujo** (Heli em y 208, `Timerzão` "0s", `Explo` no meio da tela): o módulo arruma como o
  `ArrumarVelhas` — Heli em `heliStart` (770,9523; 282,9212), tiro e explosão ocultos, "90s". A geometria (boca
  relativa ao grupo, faixas, tiro) é lida das caixas BASE antes de mexer (`heliLayout`).
- **Variante `original`** (DECISOES #10; `ModuleOption` "Helicóptero com o sorteio original"): SÓ o sorteio das faixas
  (`laneChoice: vbaRound`). Valor desconhecido de `laneChoice` = uniforme + aviso no log.
- **Bot** (`src/heli/bot.ts`, puro, fora do barril): mira a velha mais urgente (com folga, a mais perto), ignora a
  que o tiro em voo já vai acertar e alinha o centro do tiro com o da velha contando a queda. O mesmo no falso, no
  Edge e disponível para o playthrough da série (G8 passo 3).
- **Controles:** `showControls(ctx, 'upDownFire')` (↑ ↓ | Fogo, `split`). O player da G7 já desenha o `split`
  (medido no Edge a 800×360): ↑ em cima de ↓ na faixa lateral ESQUERDA, Fogo na DIREITA, 64×64 px cada — nenhum
  cobre o palco (0 px²) nem a coluna por onde o Heli anda; antes (fileira) os três ficavam no canto de baixo à
  direita, por cima do Heli quando ele descia.

### Regras do VBA → módulo (`local/extract/sub_ep1/vba.txt`)

| Regra (procedimento, linha)                                                                                                                                 | No módulo                                                                                                                                                                          | Teste                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `Slide1`: `Case 469 → ArrumarVelhas`, `Case 470 → RunMacro UpdateHelicore` (46–49)                                                                          | `Slide.challenge.module: heli` no 470 (`create` = `ArrumarVelhas`; `onTick` = o laço)                                                                                              | real "há slide de Heli…"                                            |
| `ArrumarVelhas` (3720–3746): apaga `$*`, Heli em (770,9523; 282,9212), tiro/explosão fora, "90s", `5` oculto                                                | `heliStart`; tiro/explosão `visible = false`; `countdownText` "90s"; `5` oculto; cópias por execução                                                                               | falso "arruma o slide…"; real "objetos exigidos…"; Edge "Recomeçar" |
| sobe `W/↑` enquanto `Top + H/1,2 > 0`; desce `S/↓` enquanto `Top + H < SlideHeight`; 300 pt/s (3753–3759)                                                   | `playerSpeed`, `heliOverTop = 1/1,2`, `heliRange`; eixo `vertical`                                                                                                                 | "velocidades…", "limites do VBA"                                    |
| **[#10]** o teste vinha ANTES do passo (passava do limite por um passo)                                                                                     | limite exato                                                                                                                                                                       | "limites do VBA"                                                    |
| Fogo `Space/Return/Z` SEGURADO (`GetKey` = `GetAsyncKeyState`, 2266) com o tiro disponível (`EmCondição`) → tiro em `Saida − 15` (3761–3766)                | `held‖pressed('confirm')`; `shotFromMuzzle {−15, −15}`; boca relativa ao grupo                                                                                                     | "um tiro por vez"; falso "teclado/botões"                           |
| tiro −800/+50 pt/s; disponível ao sair: `Left + W < 0 Or Top − H > SlideHeight` (3768–3770)                                                                 | `shotSpeedX/Y`, `shotGone`                                                                                                                                                         | "velocidades…", "um tiro por vez"                                   |
| zera o teclado com o tiro em voo (3771–3775): apertar no voo não enfileira                                                                                  | `pressed` vale só no quadro (sem fila)                                                                                                                                             | falso "teclado/botões"                                              |
| `Wait(1, "timerheli")` → `TimerInt − 1`, texto `TimerInt & "s"`; `TimerInt <= 0` → `GoToNext` (3778–3779, 3809–3812; `Wait` 2512)                           | `Countdown(durationS)` por `dt` (relógio do JOGO) + `countdownText`; vitória = `go.win()` (`onWin: next` no perfil)                                                                | "…vitória aos 90 s" (90, 89 … 0); falso "sobreviver…"; Edge         |
| `Wait(1, "velha")` → `SpawnarVelha`: `RandomInt(1, 5)`, `Duplicate` do `Vó<n>` no lugar do molde, `$velha` (3781–3783, 3832–3842)                           | `Interval(spawnEveryS)`, `pickLane`, `createSpawner` por molde, etiqueta `velha`                                                                                                   | "uma velha a cada…"; falso "velhas: cópias…"                        |
| **[#10]** `RandomInt` com `Round` bancário (1647): faixas 1 e 5 com metade da chance                                                                        | `laneChoice: uniform` (padrão); `vbaRound` só no `original`                                                                                                                        | "sorteio da faixa em 10 000"                                        |
| velha +200 pt/s; `Left > SlideWidth` → `TelaMorte` (3791–3795)                                                                                              | `enemySpeed`; `box.x > stage.w` → derrota                                                                                                                                          | "jogador parado…"; bot                                              |
| `InCollision(velha, Tiro)` (AABB + `Visible`, 2459) → `Center Explo`, transparência 0, `Delete`, tiro a −100 (3796–3802)                                    | `overlaps` (AABB) com o tiro EM VOO; explosão centrada; cópia removida; tiro disponível no passo seguinte                                                                          | "acerto (AABB)…"; falso "velhas…"                                   |
| (robustez; o VBA também testava por quadro) acerto só na posição FINAL do quadro: com velha estreita (40 pt) e quadro de ≥ 0,09 s o tiro atravessava        | passo mais longo que `maxHeliStep` (≈ 0,054 s no slide real, caixa girada da velha) feito em pedaços iguais                                                                        | "quadro longo…", "um passo longo…"; bot "celular lento"             |
| **[#10]** o tiro "disponível" ficava estacionado logo à esquerda, VISÍVEL, e matava a velha que nascesse na altura dele                                     | tiro disponível fora do mundo (`shot = null`)                                                                                                                                      | "um tiro por vez", "acerto"                                         |
| **[#10]** `GoTo VelhaSkip` congelava as velhas seguintes por um quadro depois de um acerto                                                                  | todas andam no passo                                                                                                                                                               | "mesma semente…"                                                    |
| **[#10]** explosão: o teste somava a transparência duas vezes (3785–3787) e a cortava pela metade                                                           | some a `explosionFadePerS` = 3/s (1/3 s)                                                                                                                                           | "acerto (AABB)…"                                                    |
| `TelaMorte` (3823–3830): `5` na frente, espera o clique (`ConfirmarMorte` 3818 → slide 5); `SlideBatalha = 470` → `RecomeçarBatalha` volta ao 468 (780–782) | `5` visível + velhas a 30 % (+ no toque, "Continuar" no lugar de ↑ ↓ Fogo) → toque/clique ou confirmar, só após 0,5 s → `go.lose()`; `onLose: gameOver` + checkpoint 468 no perfil | falso "velha passa…", "morte no PC"; Edge                           |
| cheat U                                                                                                                                                     | `devWin`: relógio zerado ("0s") → `win` (só modo dev)                                                                                                                              | falso "devWin"                                                      |

### Para a G8 (contrato com o perfil)

**`heli`** — 1 slide (ep1 posição 470, `Slide.challenge.module: heli`, como hoje — o cartão segue como queda do modo
história):

- `params`: nenhum. `config`: as chaves do perfil (`durationS`, `spawnEveryS`, `enemySpeed`, `playerSpeed`) casam com
  `HELI_DEFAULTS` (lidas sem avisos — teste real); nada novo obrigatório. Variáveis: nenhuma. Resultados: só
  `win`/`lose`. Checkpoint 468 e `onLose: gameOver` (já).
- **Ação a TIRAR:** o `on.click` do overlay `5` (`gameOver`, regra `confirm-death`/macro `ConfirmarMorte`). O módulo
  mostra o `5` e termina com `go.lose()` → `onLose` (o mesmo `gameOver`). Hoje o toque roda AS DUAS; medido no Edge:
  mesmo destino (s392), 0 erros — fora do contrato (PLANO_F2 §1.7) e frágil se divergirem; e o clique próprio
  navega NA HORA, passando por cima da espera de 0,5 s do módulo (medido: toque aos 53 ms → navegação aos 148 ms;
  de novo pelo verificador da W5 em 15/10 01h: toque aos 151 ms no Android 4× e clique aos 65 ms no PC → s392;
  pedido G3.1). Por isso a guarda está **resolvida no módulo, pendente no jogo publicado** até este passo. O teste
  real aceita "sem ação" ou "igual ao `onLose`".
- **Estado sujo salvo no arquivo (a API não desfaz):** `Explo` tem o preenchimento de imagem com `alpha: 0`
  (`Explo.fill.image.alpha`, conferido em ep1.s726 em 15/10 01h50) (a
  transparência 1 em que o VBA a deixava; ele a MOSTRAVA zerando a transparência do PREENCHIMENTO) → a explosão nunca
  aparece (o módulo controla `visible`/`opacity` do OBJETO, que multiplicam o `alpha` 0; `setImage` mantém o
  `alpha`). Tirar o `alpha` **e** marcar `hidden: true` (sem ele, a explosão apareceria parada no fundo do cartão do
  modo história). Opcional (só o fundo do cartão): `Timerzão` "0s" → "90s" e o `Heli` em (770,95; 282,92).

### Números medidos (G3)

- Testes: `heli.test.ts` 20, `heli-bot.test.ts` 3, `heli-real.test.ts` 4 (27; ~7 s com a máquina livre, 40 s com
  ela dividida). Portão da tarefa (`npm run gate -- modules --paths <os da G3>`, 13/10 19:27): typecheck do pacote OK
  (2 configurações), prettier OK nos caminhos da G3; testes do pacote 244/246 — os 2 vermelhos são da G5
  (`hovermaze-real`, jantar 215/525: tempo-limite de 60 s com a CPU disputada), nenhum da G3.
- Puros (com semente): deslocamento em 1 s = 300/200/−800/+50 pt; 10 000 faixas: uniforme 20 % ± 1 p.p., `original`
  12,5/25/25/25/12,5 ± 1 p.p.; segurando Fogo, 64 quadros entre tiros ((795 + 40)/800 s); explosão some em 1/3 s;
  parado perde em 6,25 s; sem velhas vence em 90 s ± 1 quadro (passos irregulares de 8–58 ms: 90,00–90,06 s).
- Bot no falso (100 sementes): sintético 100/100 nas duas variantes (abatidas 87–89, máx. 3 velhas no palco); slide
  REAL 100/100 (média 88,0 abatidas); parado perde em 6,25–6,27 s (< 10 s nas 100).
- Edge (`local/.cache/G3-heli/edge.ts`; player CONSTRUÍDO numa pasta da G3 + `/game/*` ao vivo pela prévia da CLI;
  Android 800×360 toque e CPU 4×; PC 1280×720; resultados em `local/.cache/G3-heli/out/results-<hhmm>-*.json`).
  **2ª passada (13/10, 19:35–20:22), player NOVO com o `split` da G7** — a máquina estava dividida com outros agentes
  (Edge da G2 e do editor, vários `vitest`): a volta do bot (ler a tela + tocar) teve p50 37–85 ms e p95 146–314 ms
  (com ela livre, à tarde, o bot nunca perdeu). Sem `?dev`, a 4×: 2 vitórias em 3 tentativas — a outra perdeu antes
  de o bot começar (a sonda de multitoque do início levou ~7 s de parede com a CPU disputada). Com `?dev`, as 3
  tentativas que passaram da pausa perderam 5–9 s depois dela: o ↓ deixa de responder (pedido G3.4, do player):
  - Player publicado (sem `?dev`): o Heli roda no lugar do cartão (Android e PC, "88s" após 2,5 s, 0 erros); botões
    de toque só no Android.
  - Controles `split` a 800×360 (palco em x 80–720): ↑ (10, 212) e ↓ (10, 286) à esquerda, Fogo (726, 286) à
    direita, 64×64 px cada; área sobre o palco = 0 px², sobre a coluna do Heli = 0 px².
  - Android, bot por TOQUES REAIS (CDP) nos botões, SEM `?dev` (ver pedido G3.4), CPU 4×: **vitória** (→ s727);
    89 tiros, 48 com ↑/↓ segurado (multitoque); sonda: segurando ↑, tocar Fogo atira e o ↑ continua (y 282,9 → 198
    → 118,1 → 61,7). Pausa pelo ❚❚ (toque) aos 45 s por 3 s: relógio de jogo +0 ms, timer, velhas e Heli parados;
    continuar pelo botão do slide de pausa. "90s" → "0s" = **89,96 s de JOGO** (94,3 s de parede); quadros p50
    16,7 ms, p95 33,4 ms nesta execução (50,1 ms na outra — a carga da máquina; o bot lê a tela a cada volta). Com
    CPU 1×: vitória, 89,986 s, p95 16,8 ms.
  - Android com 10+ velhas (`spawnEveryS` 0,5 e `enemySpeed` 100 só na resposta do `project.json` do roteiro), CPU
    4×: até 21 no palco; **p95 16,9 ms** (máx. 50) em 345 quadros com ≥ 10 — linha de base da MESMA página com até 3
    velhas: p95 17,0 ms (as cópias não pesam). Numa execução com a máquina mais carregada: 49,9 ms com ≥ 10 e o mesmo
    com ≤ 4 na vitória — a carga, não as velhas.
  - Android parado (com `?dev`): morte em 6,1 s → toque no overlay → s392 → "Recomeçar" → s724 (468) → toque no
    helicóptero → s726 com "90s", 0 cópias, Heli em 282,9.
  - PC teclado: vitória, "90s" → "0s" = 90,017 s de jogo, p95 16,9 ms; parado + clique no overlay → s392.
  - 0 erros de jogo e de console em todos (uma 1ª carga fria com a CPU 4× registrou o aviso do runtime "imagens/fontes
    não ficaram prontas em 4000 ms" — a máquina; com a página aquecida no mesmo contexto, 0).
  - 1ª passada (13/10, 15:14–15:18, player com a FILEIRA): vitória com toques (89,985 s, p95 16,8 ms; 88 tiros, 64
    com ↑/↓ segurado; botões ↑ 56×44, ↓ 56×44, Fogo 70×44 px), 10+ velhas p95 16,8 ms, PC 90,011 s — mesmos
    resultados.
- Achado do roteiro (para quem escrever bot de toque): no CDP, `Input.dispatchTouchEvent` `touchEnd` lista os dedos
  que SAEM (com os que ficam, solta o dedo errado) — `local/.cache/G3-heli/touch-probe.ts`.
- **3ª passada (retomada, 14/10, 00:16–01:30)** — player reconstruído do fonte ATUAL numa pasta da G3 (o player da G7
  mudou desde a 2ª: `main.ts`, `pausespot.ts`), sem `?dev`, carga quente; a máquina seguia dividida (6 Edge de outros
  agentes: editor E02/E04/E09, G2, G5, G7; CPU 43–53 %):
  - Portão da tarefa (00:54): typecheck OK (2 configurações); testes do pacote **25/25 arquivos, 259 + 1 pulado**
    (87 s); prettier OK nos caminhos da G3. `heli*` 27/27.
  - Publicado: o Heli roda no lugar do cartão (Android e PC, "88s" após 2,5 s, 0 erros); botões só no Android.
  - Android, bot por toques reais, CPU 4×: **vitória** (→ s727), 89 tiros, 53 com ↑/↓ segurado; multitoque (segurando
    ↑, Fogo atira e o ↑ segue: y 282,9 → 193,4 → 102,7 → 43,4); ❚❚ aos 45,18 s por 3 s: relógio +0 ms, "43s" →
    "43s", velhas e Heli parados; "90s" → "0s" = **89,967 s de JOGO** (95,15 s de parede); 0 erros.
  - PC teclado: **vitória**, 90,001 s de jogo, p95 de quadro 16,9 ms, 0 erros; parado + clique no overlay → s392.
  - Android parado (decisão "Continuar"): morte em 5,4–6,0 s; na morte só o "Continuar" (103×44 px em (687, 306); o
    centro do antigo Fogo, (758, 318), cai dentro); tocá-lo antes de 0,5 s não pula; depois → s392 → "Recomeçar" →
    s724 → s726 com "90s", 0 cópias, Heli em 282,9; 0 erros.
  - Cheat do modo dev (`devwin-probe.ts`, PC): com `?dev=1`, `game.devWinModule()` aos 3 s → `true`, "0s" e o jogo
    segue para s727 (o `onWin`); sem `?dev` → `false` e o Heli continua. (Carga fria: o aviso "imagens/fontes não
    ficaram prontas em 4000 ms" do runtime em s726/s727 — a máquina; a navegação levou 7 s de parede.)
  - Entrada × pausa (`pause-hold-probe.ts`, toques reais): 3 rodadas ❚❚ → continuar → ↓/↑ 400 ms movem 128–156 pt e
    Fogo atira em todas; ver o pedido G3.5 (❚❚ com outro dedo segurando).
  - **Quadro com 10+ velhas** — roteiro novo `stress-probe.ts`: o `requestAnimationFrame` da PÁGINA grava intervalo e
    nº de cópias (sem forçar layout; o `edge.ts android-stress` lê a caixa de cada cópia a cada 100 ms) e cada rodada
    tem um CONTROLE (o mesmo Heli sem velhas) logo antes; `spawnEveryS` 0,5 e `enemySpeed` 100 só na resposta do
    `project.json` do roteiro (até 22 no palco). p95 com ≥ 10 velhas em 13 rodadas: **16,9 / 17,2 / 17,6 / 17,6 ms**
    nas rodadas com a máquina quieta; 33,4–100 ms nas outras — e o CONTROLE sem nenhuma velha também deu 33,3–49,8 ms
    em 5 de 10 (máx. 3,1 s de parada). Trabalho da thread principal (CDP `Performance.getMetrics`, por quadro, CPU
    4×, 3 rodadas): sem velhas 2,7–3,0 ms (5,9 na rodada carregada); com 10–22 velhas **7,0–9,2 ms** (script 1,8–2,5; estilo 0,9–1,5; layout ≤ 0,1) —
    metade do orçamento de 16,7 ms. Leitura: o critério (≤ 33 ms) vale com folga quando a máquina não está saturada;
    o que estoura é a carga dos outros agentes (pega o controle igual). Resultados: `out/stress-probe-*.json`.
- **4ª passada (14/10, 05:14–05:33)** — confirmação com o player reconstruído do fonte ATUAL (a G7 mexeu em `app.ts`,
  `style.css`, `offline.ts`, `savecode.ts` depois da 3ª); projeto importado sem mudança desde 13/10 03:12; máquina
  SATURADA (CPU 100 %, 12 Edge e 38 `node` de outros agentes):
  - Portão da tarefa (05:14): typecheck OK (2 configurações); testes do pacote **25/25 arquivos, 261 + 1 pulado**
    (33 s); prettier OK nos caminhos da G3 (`logs/gate-1410b.txt`).
  - `edge.ts published android-win android-lose pc-win pc-lose --nodev --warm` (`out/results-0520-*.json`): 7/7.
    Publicado: o Heli no lugar do cartão (Android e PC, "88s" após 2,5 s; botões só no Android). Android, bot por
    toques reais, CPU 4×: **vitória** → s727, 88 tiros (56 com ↑/↓ segurado), multitoque OK (y 282,9 → 202,5 →
    128,4 → 85,6); ❚❚ aos 45,04 s por 3 s: relógio +0 ms, "44s" → "44s", velhas e Heli parados; "90s" → "0s" =
    **89,995 s de JOGO**; quadros p95 18,4 ms. Android parado: morte em 6,2 s → só o "Continuar" (103×44 px, no
    lugar do Fogo) → toque cedo não pula → s392 → "Recomeçar" → s724 → s726 com "90s", 0 cópias, Heli em 282,9. PC
    teclado: **vitória**, 90,004 s de jogo, p95 18,4 ms; parado + clique no overlay → s392. 0 erros de jogo e de
    console em todos.
  - **Opção do jogador de ponta a ponta** (`variant-probe.ts`, PC, pela INTERFACE; `out/variant-probe-0526.json`):
    sem mexer → log do módulo "corrigido, faixas uniform"; título → Configurações → liga "Helicóptero com o sorteio
    original" → Voltar (é aí que o player grava o perfil) → 468 → Heli: "variante original, faixas vbaRound"; morte →
    s392 → "Recomeçar" → 468 → Heli: continua "variante original"; desliga no título → "corrigido, faixas uniform".
    0 erros. (A sonda `variant` do revisor de 14/10 02h deu "uniform" porque recarregava a página SEM fechar as
    Configurações — o perfil não tinha sido gravado; não é defeito.) A pausa do ep1 é um slide do projeto (s259:
    salvar, cartas, loja, sair, continuar) SEM Configurações: dentro do ep1 a opção só se troca no título (nota G3.7).
  - Pedido G3.4 conferido pela G3: `edge.ts android-win` COM `?dev=1`, pausa no meio → **vitória** (89,986 s de jogo,
    p95 18,3 ms, 0 erros) — antes, 3 de 3 com `?dev` perdiam depois da pausa.
  - Pedido G3.5 medido de novo (`pause-hold-probe.ts hold-pause`, 05:27) com o player construído às 05:15 — ANTES
    do `ui.ts` de 05:30 da G7, que o resolveu (ver o pedido e a 5ª passada).
- **5ª passada — correção da revisão adversarial (14/10, 06:03–06:25)** — 2 mudanças no código (`index.ts`: o toque
  no palco na tela de morte também espera `deathConfirmDelayS`; `sim.ts`: passo longo em pedaços, `maxHeliStep`,
  `HeliEvents.killed` em lista) e 3 testes novos; player reconstruído do fonte atual (com o `app.ts`/`ui.ts` da G7
  de 05:30–05:32):
  - Portão da tarefa (06:23, `logs/gate-1410d.txt`): typecheck OK (2 configurações); testes do pacote **25/25
    arquivos, 275 + 1 pulado**; prettier OK nos caminhos da G3. `heli*` 30/30 (`heli.test.ts` 22, `heli-bot` 4,
    `heli-real` 4 — não pulado: bot no slide real 100/100, média 88,0 abatidas; parado morre em 6,25 s). (Às 06:10 o
    portão deu 2 vermelhos da G1 — `deck-real`, `shop` — com a G1 editando `battle/`; às 06:23, verde.)
  - Testes novos, cada um conferido VERMELHO com a correção desfeita e verde com ela: "velha passa…" (toque no palco
    aos 1/60 s e aos 0,25 s da morte não termina; depois termina); "quadro longo…" (tiro alinhado com velhas
    estreitas: 0 de 50 erram a dt 1/60, 1/30, 1/15, 0,09 e 0,1); "um passo longo…" (dt 0,1 = dois de 0,05: estado e
    eventos idênticos em 300 passos); "celular lento" (bot na simulação pura a 85–100 ms por quadro, velhas de 40 pt:
    100/100). Sem os pedaços (`local/.cache/G3-heli/substep-check.ts`): 7/50 e 5/50 tiros atravessam a 0,1 e 0,09 s;
    bot 95/100 (velhas de 40 pt) e 99/100 (50 pt). A sonda independente do revisor (`review-G3/simcheck.ts`, geometria
    real) com o código novo: bot 100/100 a 60, 30, 15 **e 10 fps** (antes 88/100 a 10 fps); tunelamento 0/50 em
    todos os dt (antes 5/50 a 0,1); escapa + fim do tempo no mesmo passo = derrota (igual ao VBA).
  - Edge, `edge.ts published android-win android-lose pc-win pc-lose --nodev --warm` (`out/results-0622-*.json`;
    Android 800×360 toque, CPU 4×): publicado = Heli no lugar do cartão (Android e PC, "88s" após 2,5 s; botões só
    no Android, 0 px² sobre o palco); Android **vitória** por toques reais → s727, 88 tiros (55 com ↑/↓ segurado),
    multitoque OK (y 282,9 → 208,3 → 144,6 → 96,9), ❚❚ aos 45,04 s por 3 s: relógio +0 ms, "44s" → "44s", velhas e
    Heli parados; "90s" → "0s" = **89,981 s de JOGO**; quadros p95 18,5 ms (um engasgo de 1,4 s da máquina no
    meio — o passo chega capado a 0,1 s e agora vai em pedaços). Android parado: morte em 6,24 s → só o "Continuar"
    (103×44, no lugar do Fogo) → toque cedo não pula → s392 → "Recomeçar" → s724 → s726 com "90s", 0 cópias, Heli
    em 282,9. PC teclado: **vitória**, 90,013 s de jogo, p95 18,4 ms; parado + clique no overlay → s392. 0 erros de
    jogo e de console em todos.
  - Edge, `g8-probe.ts` (`out/g8-probe-*.json`; CPU 1× — é função: a volta do roteiro tem de caber nos 0,5 s): o
    projeto COMO ESTÁ e com o passo 2 da G8 simulado na resposta — números no pedido G3.1. Resumo: hoje o clique
    próprio do `5` pula a tela de morte (navegação aos 148 ms) e a explosão é invisível (imagem com opacidade 0);
    com o passo 2, a guarda do módulo vale (toque no palco aos 18–36 ms, "Continuar"/Enter cedo: não pulam; depois de
    0,5 s → s392) nos 3 aparelhos (800×360, 960×540 — tocando 8 px ao lado do "Continuar" sobre o palco — e PC), e a
    explosão aparece (opacidade 1, ~19 quadros).
  - Pedido G3.5 conferido pela G3 (`pause-hold-probe.ts hold-pause`, 06:24): dedo 0 no ↑ + ❚❚ pelo dedo 2 (eventos
    não primários) → **pausa**; depois ↓/↑ movem 85/152 pt e Fogo atira; 0 erros.
  - Fechei só o Edge que os meus roteiros abriram (cada roteiro fecha o seu no `finally`/watchdog).
- **6ª passada — retomada (14/10, 15:00–18:20), sem mudança de código.** `src/heli/**` e `test/heli*` intactos
  desde 06:10. Nada que o Heli usa mudou depois de 06:25 (kit, hospedeiro, runtime, player, projeto importado);
  só o editor e este CONTRACT mudaram. Player reconstruído às 15:13 do fonte atual, numa pasta da G3.
  - **Tentativa das 15h (interrompida antes do registro; logs `logs/{gate-1410e,edge-1410-15h*}.txt`), máquina
    SATURADA.** Portão vermelho só pelo `kit-core.test.ts` do arquiteto: 2 `sorteios` estouraram 5 s numa rodada de
    358 s; `heli*` 30/30 (pedido G3.9). Edge: `published`, `android-lose`, `pc-win` (90,005 s de jogo) e `pc-lose`
    OK. O `android-win` perdeu 3 de 3, aos 3,7, 48,6 e 85,7 s de jogo, inclusive com CPU 1×. A volta do bot (ler a
    tela + tocar) teve p95 de 198–508 ms e máx. de 1,1–6,6 s, e a página teve quadros de até 2,6 s; com o bot
    parado por mais de ~1 s, uma velha atravessa sem ninguém atirar.
  - **Para separar o roteiro do módulo**, o `edge.ts` agora mede a CEGUEIRA do bot em tempo de JOGO: os ms de jogo
    entre duas ações dele. Ele registra cada uma acima de 0,4 s, com o fim, a duração em jogo e a duração em
    parede. Na morte, registra a maior cegueira e a soma nos 5 s antes. A pausa não conta, porque o relógio da
    volta reinicia ao continuar.
  - **Edge (17:50–18:02, máquina dividida, CPU 17–57 %): 7/7.** Resultados em `out/results-1802-*.json` e
    `logs/edge-1410-17h.txt`; comando:
    `edge.ts published android-win android-lose pc-win pc-lose --nodev --warm --no-build`.
    - Publicado: o Heli roda no lugar do cartão (Android e PC, "88s" após 2,5 s). Botões só no Android.
    - Android, toques reais, CPU 4×: **vitória** → s727, com 86 tiros (38 com ↑/↓ segurado). Multitoque OK
      (y 282,9 → 188,6 → 73,5 → 23,2). ❚❚ aos 45,32 s por 3 s: relógio +0 ms, "42s" → "42s", velhas e Heli parados.
      "90s" → "0s" = **89,962 s de JOGO**. Cegueira do bot p50 55 ms, p95 256 ms, máx. 715 ms (10 voltas acima de
      0,4 s). Quadros p95 33,9 ms: o bot lê a caixa de cada cópia a cada ~56 ms (força estilo); a medida limpa é a
      do `stress-probe`, abaixo.
    - Android parado: morte em 6,15 s. Na morte só aparece o "Continuar" (103×44 px, no lugar do Fogo). Toque cedo
      não pula; depois → s392 → "Recomeçar" → s724 → s726 com "90s", 0 cópias, Heli em 282,9.
    - PC, teclado: **vitória**, 90,004 s de jogo, p95 16,8 ms, 88 tiros, cegueira máx. 367 ms. Parado + clique no
      overlay → s392 (morte em 5,85 s).
    - 0 erros de jogo e de console em todos.
  - **Quadro com 10+ velhas** (`stress-probe.ts`, CPU 4×, controle sem velhas antes de cada rodada;
    `out/stress-probe-{1805,1813,1818}-cpu4.json`). Nas rodadas mais quietas, as velhas custam à thread principal
    +2–5 ms por quadro (controle 3,2–5,1 ms → 6,3–8,4 ms com 10–22 velhas; script 1,5–2,0 ms); nas carregadas, +3–8 ms
    (5,0–8,4 → 8,6–13,5). O p95 depende da carga:
    - às 18:05, máquina carregada: controle 33,3–66,6 ms; com 10+ velhas 50–100 ms;
    - às 18:13–18:18, mais quieta: controle 16,8–33,3 ms; com 10+ velhas **33,5 / 33,5 / 33,3 / 17,2 ms**. Os
      33,3–33,5 ms são o degrau de 2 vsyncs (30 fps), com 4,2–4,5 % dos quadros acima de 34 ms;
    - com até 3 velhas (o jogo real chega a 4 no palco): p95 16,8–17,0 ms;
    - experimento `--layer` (CSS injetado SÓ na página do roteiro), cada cópia na própria camada do compositor: com
      10+ velhas **16,9 / 16,8 / 17,0 ms**, 0,6–0,9 % dos quadros acima de 34 ms (pedido G3.10).

    Leitura: no jogo real o critério vale com folga (16,8–17,0 aqui; 18,4–18,5 com o bot nas 4ª/5ª passadas). No
    estresse artificial de 10+ velhas, com a máquina dividida, o p95 fica no degrau de 33,3 ms; a camada própria o
    tira de lá.

  - **Portão da tarefa (18:11, `logs/gate-1410g.txt`): typecheck OK (2 configurações); testes do pacote 25/25
    arquivos, 282 + 1 pulado (63 s); prettier OK nos caminhos da G3.** Antes, às 18:07 (`logs/gate-1410f.txt`), deu
    vermelho de novo só pelo `kit-core` `sorteios` (9,6 e 7,4 s). Isolados, `kit-core` + `heli*` passam 41/41 e
    os dois levam 0,35–0,39 s (pedido G3.9). `heli*`: `heli.test.ts` 22, `heli-bot` 4 (bot 100/100 nas duas
    variantes, abatidas 87–89; parado 6,23 s; ~10 fps 100/100), `heli-real` 4 (slide real 100/100, média 88,0;
    parado 6,25 s).
  - G8 conferida: perfis sem mudança desde 12/10 19:43 e projeto importado desde 13/10 03:12. O pedido G3.1 segue
    aberto e o `heli-real` ainda vê o clique próprio do `5` igual ao `onLose`.
  - Só fechei o Edge dos meus roteiros. O `stress-probe` das 18:13 caiu num `Failed to fetch` da rota; o `finally`
    fechou o Edge (conferido: nenhum Edge do Playwright sem o `node` pai). A rota agora tenta 2 vezes.
- **7ª passada — consolidação W5 (14/10, 22:25–22:55), sem mudança no código do módulo.**
  - Conferido no código ATUAL, não nos relatórios: `src/heli/**` e `test/heli*` intactos desde 14/10 06:10. Do que
    o Heli usa, depois das 18h só mudou o player da G7 (`app.ts`, `pausespot.ts` e `style.css`, às 18:38). Kit,
    hospedeiro, runtime, perfis da G8 e projeto importado não mudaram. Player reconstruído às 22:30 do fonte atual,
    numa pasta da G3.
  - Achados da revisão adversarial (14/10 05:41) contra o código:
    1. pedido 5 desatualizado no CONTRACT → corrigido (ATENDIDO pela G7);
    2. `Explo` com `alpha: 0` e clique próprio do `5` → é da G8 e segue aberto (pedido G3.1);
    3. toque cedo no palco na tela de morte → resolvido no módulo (`index.ts`: `waited && (taps || confirm)`) e no
       teste "velha passa…"; **pendente no jogo publicado** até a G8 tirar o clique próprio do `5` (pedido G3.1;
       ressalva da correção final W5);
    4. tiro atravessando a velha em quadro longo → resolvido no código (`sim.ts`: `maxHeliStep`, passo em pedaços) e
       nos testes "quadro longo…", "um passo longo…" e "celular lento";
    5. Configurações gravadas só ao fechar → ATENDIDO pela G7 (pedido 8, medido abaixo).
  - Testes: `heli*` 30/30 (`heli.test.ts` 22, `heli-bot` 4, `heli-real` 4, este não pulado). Bot no slide real
    100/100, média 88,0 abatidas; parado morre em 6,25 s. Sintético: 100/100 nas duas variantes e a ~10 fps.
  - Edge, `edge.ts published android-win android-lose pc-win pc-lose --nodev --warm` (`out/results-2235-*.json`,
    `logs/edge-1410-22h.txt`; Android 800×360 com toque e CPU 4×): 7/7, 0 erros de jogo e de console.
    - Publicado: o Heli roda no lugar do cartão (Android e PC, "88s" após 2,5 s; ↑ ↓ Fogo só no Android, 0 px²
      sobre o palco). Na 1ª rodada o Android deu "84s" com só o "Continuar": com a máquina carregada pelos portões
      de outros agentes, o roteiro perdeu a janela do "90s", esperou 10 s, e o Heli morreu parado. Repetido sozinho
      (`out/results-2236-*.json`): "88s", com ↑ ↓ Fogo.
    - Android, toques reais: **vitória** → s727, 88 tiros (47 com ↑/↓ segurado), no máximo 4 velhas no palco.
      Multitoque OK (y 282,9 → 207,8 → 123,1 → 73,1). ❚❚ aos 45,1 s por 3 s: relógio +0 ms, "43s" → "43s", velhas
      e Heli parados. "90s" → "0s" = **89,988 s de JOGO**. Quadros p95 33,3 ms com o bot lendo a caixa das cópias
      (a medida limpa é a do `stress-probe`).
    - Android parado: morte em 6,15 s; só o "Continuar" (103×44 px, no lugar do Fogo); toque cedo não pula; depois
      → s392 → "Recomeçar" → s724 → s726 com "90s", 0 cópias, Heli em 282,9.
    - PC, teclado: **vitória**, 90,002 s de jogo, p95 16,8 ms, 88 tiros. Parado + clique no overlay → s392 (morte
      em 6,10 s).
  - Quadro com 10+ velhas, em 12 rodadas pareadas (números no pedido G3.10). Sem a camada, ≤ 17,3 ms em 6 de 9
    rodadas não carregadas e no degrau de 33,2–33,4 ms nas outras 3. Com a camada, 8 de 8. Com até 3 velhas (o jogo
    real chega a 4): 16,8–17,0 ms. Esse critério continua PARCIAL, à espera do G3.10.
  - Opção do jogador pela interface (`local/.cache/G3-heli/variant2-probe.ts`, PC, `out/variant2-probe-2253.json`),
    0 erros:
    - padrão: "corrigido, faixas uniform"; título → liga → Voltar → "variante original, faixas vbaRound";
    - no Heli, ❚❚ → ⚙ da pausa sobreposta → desliga → Voltar → morte → "Recomeçar" → "corrigido" (pedido 7 ATENDIDO);
    - título → liga → recarrega SEM "Voltar" → "variante original" (pedido 8 ATENDIDO);
    - título → desliga → "corrigido".
  - Portão da tarefa (22:53, `logs/gate-1410h.txt`): typecheck OK (2 configurações); testes do pacote 25/25
    arquivos, 300 + 1 pulado; prettier OK nos caminhos da G3.
  - Só fechei o Edge que os meus roteiros abriram.
- **7ª passada, retomada (15/10, 00:53–01:15) — a consolidação W5 parou no limite de uso antes do registro final.**
  Sem mudança no código do módulo.
  - Conferido de novo no código: `src/heli/**` e `test/heli*` intactos desde 14/10 06:10. As correções 3 e 4 da
    revisão seguem no fonte: `index.ts` linha 167, `waited && (taps || confirm)`; `sim.ts`, `maxHeliStep` + `step`
    em pedaços. Os pedidos 5, 7 e 8 da G7 seguem no fonte: `actOnSecondaryPointers` em `ui.ts`;
    `persistProfile` e `settings-overlay` em `app.ts`.
  - O que mudou depois das 22:30: `runtime/src/dom/browser.ts` (`attachInput`, entrada) às 22:39, depois da
    construção do player da 7ª passada. Por isso reconstruí o player às 00:59 e medi de novo. Kit, hospedeiro, perfis
    da G8 e projeto importado não mudaram.
  - Testes: `heli*` 30/30, com o `heli-real` não pulado.
  - Edge, `edge.ts published android-win android-lose pc-win pc-lose --nodev --warm` (`out/results-0104-*.json`,
    `logs/edge-1510-01h.txt`; Android 800×360 com toque e CPU 4×): 7/7, 0 erros de jogo e de console.
    - Publicado: o Heli roda no lugar do cartão. Android e PC mostram "88s" após 2,5 s; ↑ ↓ Fogo só no Android,
      com 0 px² sobre o palco.
    - Android, toques reais: **vitória** → s727, com 88 tiros (55 com ↑/↓ segurado) e no máximo 3 velhas no palco.
      Multitoque OK (y 282,9 → 198,7 → 106,8 → 50,2). ❚❚ aos 45,17 s por 3 s: relógio +0 ms, "43s" → "43s", velhas
      e Heli parados. "90s" → "0s" = **89,995 s de JOGO**, quadros p95 16,9 ms.
    - Android parado: morte em 6,05 s; só o "Continuar" (103×44 px, no lugar do Fogo). Toque cedo não pula; depois
      → s392 → "Recomeçar" → s724 → s726 com "90s", 0 cópias e o Heli em 282,9.
    - PC, teclado: **vitória** com 90,003 s de jogo, p95 16,8 ms e 88 tiros. Parado + clique no overlay → s392
      (morte em 6,27 s).
  - Quadro com 10+ velhas (`stress-probe.ts --runs=4 --layer`, `logs/stress-1510-01h.txt`, CPU 4×). Controle sem
    velhas: 16,8–16,9 ms nas 4 rodadas.
    - Sem a camada: p95 de 16,9 / 33,5 / 33,3 / 32,9 ms com 10+ velhas; com 10–12 velhas, 17,1 / 33,3 / 19,3 /
      17,0 ms.
    - Com a camada: 16,9 / 17,3 / 17,0 / 17,3 ms.
    - Thread principal: controle 2,1–2,8 ms por quadro; com 10–22 velhas, 6,0–7,6 ms.
    - O degrau de 33,3 ms aparece com o controle limpo, então é custo de pintura e não da thread principal. Segue
      PARCIAL, à espera do G3.10.
  - Opção do jogador pela interface, com o player novo (`variant2-probe.ts`, `logs/variant2-probe-1510.txt`): os 5
    passos iguais aos das 22:53, 0 erros.
  - Portão da tarefa às 00:56 (`logs/gate-1510a.txt`): vermelho SÓ pelo `kit-core` `sorteios` (`uniformInt`,
    tempo-limite de 5 s com 2 portões de outras tarefas rodando junto; pedido G3.9). Isolados, `kit-core` + `heli*`
    passam 41/41. **Às 01:11 (`logs/gate-1510b.txt`): verde.** Typecheck OK (2 configurações); testes do pacote
    25/25 arquivos, 301 + 1 pulado; prettier OK nos caminhos da G3.
  - Só fechei o Edge que os meus roteiros abriram.
- **Correção final W5 (15/10, 01:50–02:00) — achados do verificador independente (15/10 01:15–01:50,
  `local/.cache/verify-G3/`), conferidos no código.** Sem mudança de comportamento do módulo; só tempo-limite de
  teste, comentários e este CONTRACT.
  1. **(major) teste instável da própria G3:** o "celular lento" (`heli-bot.test.ts`) não tinha tempo-limite próprio
     e estourou os 5 s padrão do Vitest no portão do verificador (6,3 s; o arquivo todo levou 169 s, ~80 s por
     variante do bot). Corrigido: `TIMEOUT_MS = 300_000` nos 4 testes do `heli-bot.test.ts` (antes 120 s só nos 2
     de variante, e nada no "parado" e no "celular lento") e 300 s no bot do `heli-real.test.ts` (8 s com a
     máquina livre). Medido com a máquina dividida (69 `node`/Edge de outros agentes): "celular lento" 0,55 s,
     "parado" 0,21 s, variantes 7,5 e 8,8 s, bot real 8,4 s.
  2. **(minor) G8:** a guarda de 0,5 s no toque no palco e a explosão estão **resolvidas no módulo, pendentes no
     jogo publicado (G8)** — escrito assim no estado, na decisão e no pedido G3.1. O projeto continua com
     `Explo.fill.image.alpha` = 0 e `5.on.click` = [`gameOver` → s392] (conferido no JSON de ep1.s726).
  3. **(minor) quadro p95 com 10+ velhas:** registrado como **pendência aceita para o `ready`** (estado e pedido
     G3.10, com os 7 pares do verificador: 6 em 16,8–17,1 ms e 1 em 33,4 ms).
  4. **(minor) números do `maxHeliStep`:** confirmado — o hospedeiro devolve a caixa GIRADA da velha (Vó1: 49,182 ×
     69,761 pt girada 16,63° → 67,09 × 80,92 pt). Janela 107,5 pt, `maxHeliStep` ≈ 0,054 s (não 89,6 pt e
     0,045 s). Corrigidos o comentário de `maxHeliStep` e o cabeçalho de `sim.ts`, o comentário do teste "um passo
     longo…" (0,053 s ≈ 19 fps na geometria sintética), a decisão "Quadro longo" e a tabela do VBA. O código já
     calculava ao vivo; nada muda no jogo.
  - Portão da tarefa (01:56, `local/.cache/G3-heli/logs/gate-1510c.txt`, 52 s): **verde** — typecheck OK (2
    configurações); testes do pacote 25/25 arquivos, 301 + 1 pulado; prettier OK nos caminhos da G3. Antes das
    mudanças, `heli*` sozinho: 30/30 com o `heli-real` não pulado (bot real 100/100, média 88,0; parado 6,25 s).
  - Edge: não rodei de novo — o comportamento não mudou, e o verificador mediu o player do fonte atual às 01h.

## G6 — Cirurgia do Salve (`surgery`)

**Estado (13/10/2026; reconferido em 14/10 05:45 com o achado da revisão corrigido; 14/10 06:30 — 2º achado, o da
ENTRADA, registrado e medido; 14/10 18:45 — 5ª passada, tudo igual no fonte atual; 14/10 22:45 — CONSOLIDAÇÃO W5
(6ª passada): o achado da revisão e todos os critérios reconferidos no código atual, Edge remedido com o player
reconstruído depois das mudanças da G7 em `player/src/{app,pausespot,style}`, nada a mudar no módulo; 15/10 01:30 —
CORREÇÃO FINAL W5 (7ª passada): o achado MAIOR do verificador — a certa em azul entrega a resposta — e o da ENTRADA
ganharam um PATCH PRONTO e conferido, `local/.cache/G6/proposta/salve-cirurgias.json`, que falta só a G7 pôr na pasta
`patches/` e a G8 reimportar; o módulo não mudou):** `ready` — o player publicado roda a cirurgia no lugar do cartão (medido no Edge sem
`?dev`, Android e PC, jogada até vencer). Abertos e fora do módulo: pedido 1 (G7/G8: a certa salva em azul — o patch
pronto resolve; o `crash` do perfil é da G8), 6 (arquiteto: pose até o slide sair), 7 (G7/G8: a seta salva em
459/459 — mesmo patch) e 8 (arquiteto, opcional: o módulo montar antes da transição de entrada). Arquivos: `src/surgery/{config,sim,bot,index}.ts`; testes `test/surgery.test.ts`
(simulação pura, planejador do bot e ligação no falso, slides SINTÉTICOS), `test/surgery-real.test.ts` (as 13
cirurgias reais, `skipIf`); apoio `test/surgery-support.ts` (slide sintético, layouts sorteados, `worldOf`, `playBot`).

**Como joga.** 13 cirurgias no Salve (posições 422, 428, 442, 451, 730, 741, 742, 754, 763, 773, 776, 779, 782;
`Slide.challenge.module: surgery`). Em 5 s de JOGO (a barra `Morte` encolhe pela animação do próprio slide), levar a
seta `Cursor` (começa em 459, 459) até a resposta certa e confirmar. Passar por cima de uma opção a seleciona
(destaque azul, que FICA ao sair de cima); confirmar na certa (`#1`) = vitória (`onWin: next`); na errada (`#0`),
tempo esgotado ou encostar num obstáculo `&N` (vai-e-volta) = morte (`onLose` → slide de morte → checkpoint). PC:
setas/WASD movem (200 pt/s; na diagonal, os dois eixos), Enter/Espaço/Z/E ou CLIQUE do mouse confirmam; o mouse não
move a seta. Toque: direcional em cruz à esquerda + OK à direita (`showControls(ctx, 'dpadConfirm')`, o `dpad` da G7);
tocar no palco não confirma.

**Decisões (com o motivo):**

- **Confirmar sem seleção = ignorar** (`confirmWithoutSelection: 'ignore'`, padrão) com UM aviso por cirurgia
  (`noSelectionHint`, `ui.toast`): o VBA lançava "-1 is not a valid index" e o laço morria — jogador preso (DECISOES
  #10). `lose` fica opcional na config. Qualquer outro valor (o `crash` que o perfil grava em `original`) = `ignore` +
  aviso no log: a variante `original` é só balanceamento (PLANO_F2 §0).
- **Sem diferença de balanceamento:** os números são os do VBA nas duas variantes → nenhum `ModuleOption` (nada nas
  Configurações); `variant: 'original'` só registra no log.
- **Toque no palco não confirma** (só o OK): o `vbKeyLButton` do `Confirmar` é o clique do MOUSE; no celular, o dedo que
  escorrega do direcional/OK cairia no palco e confirmaria sem querer (morte). No PC, clique em qualquer lugar do palco
  confirma, como no original.
- **Seta presa no palco:** o VBA deixava a seta sair da tela e sumir (sem volta em 5 s).
- **Obstáculo como função EXATA do tempo de jogo** (onda triangular a partir do `*N`): o `Wait(1)` do VBA reinicia no
  quadro em que dispara e atrasa ~1 quadro por volta; aqui inverte a cada 1,000 s e a pausa congela.
- **Dois resultados no mesmo quadro: vale o primeiro, na ordem do laço** (obstáculo → confirmar → tempo). O VBA chamava
  `GoToSlide` duas vezes — confirmar a certa no quadro em que o tempo acabava levava à morte; aqui vence.
- **A barra `Morte` não é tocada pelo módulo:** ela encolhe pela animação de SAÍDA de 5 000 ms do slide (Esticar, sem
  atraso, no 1º passo automático), no mesmo relógio de jogo do módulo; no VBA os dois eram independentes. Medido no
  Edge: erro ≤ 3 ms entre a fração mostrada e 1 − t/5, e ela some no mesmo quadro da morte por tempo.
- **Destaque = `highlight(selectedColor)`** (o brilho `#007AE5` em volta — o mesmo das escolhas no player,
  `highlightChoice` do runtime): a API não pinta preenchimento (o VBA pintava a selecionada de azul). Contraste medido
  (Edge, PC 1280×720, opções pretas): o anel de 6 px em volta da opção muda 43/255 em média (máx. 93) — visível, porém
  discreto sobre o fundo azul-claro do Salve (pedido 3, não bloqueante).
- **Ctrl segurado não confirma:** o `Confirmar` aceitava `GetKey(vbKeyControl)` (o "pular" das falas), e segurá-lo ao
  entrar na cirurgia provocava o travamento do índice −1 (`salve.md` §11.2). O runtime não liga Ctrl a `confirm`.
- **No fim, a seta SOME** (`exit` do controlador — vitória, morte, tempo ou slide saindo; achado da revisão de
  14/10): o hospedeiro desfaz a pose na LIMPEZA, que roda no fim do módulo ANTES da transição de saída (esmaecer de
  0,25–0,5 s na vitória, 1 s pelo preto na morte); a seta voltava para a posição SALVA no arquivo, que nas 13
  cirurgias fica EM CIMA DA CERTA (a última jogada de quem testou) — ao errar, o jogador via a seta pular para a
  resposta certa enquanto morria. A visibilidade não é desfeita pelo hospedeiro e cada entrada no slide monta a cena
  de novo (a seta volta na próxima tentativa). No VBA a forma ficava onde estava; o certo é o hospedeiro manter a
  pose até o slide sair (pedido 6) — aí o esconder pode sair. O destaque (brilho) também some no fim (é do
  hospedeiro); obstáculos voltam à posição salva (na mesma faixa — não engana). Mesmo com o pedido 7 feito (seta
  salva em 459/459), o esconder fica até o pedido 6: no 442 (s697) 459/459 é EM CIMA da certa.
- **Na ENTRADA, a seta aparece na posição SALVA (não dá para corrigir no módulo — pedido 7 à G8, 8 ao arquiteto;
  achado da revisão de 14/10, 2ª passada):** o runtime só começa o módulo no `afterEnter`, DEPOIS da transição de
  entrada (`enter` → transição → `onEnter` do slide → `startSlideModule`); a API não tem gancho antes. Nas 11
  cirurgias com esmaecer de 0,5 s, a seta do slide que entra aparece onde o arquivo a guardou (em cima da certa nas
  13 — no s706 encostada também numa errada) e pula para 459/459 quando o módulo começa; as opções só aparecem
  250 ms DEPOIS de o módulo começar (efeitos de entrada `+250` no relógio do slide, que começa junto; a `#1` do s697
  `+2000`), então durante o esmaecer a seta "marca" o lugar da certa antes de ela aparecer. Hoje o azul da certa (pedido 1) já entrega a resposta; feito o pedido 1, sobra esta.
  Medido no Edge (`edge.ts entry`, abaixo) — e a PRÉVIA do pedido 7 (a seta salva em 459/459 só na resposta da
  página) zera o salto. É o mesmo estado sujo do arquivo que o `Gameplay` desfazia ao começar (3117–3118, como as
  cores em 3100–3101): o lugar certo para normalizar é o perfil (o que o PowerPoint mostrava na transição não foi
  medido — não se abre o PowerPoint).
- **Tempo:** 5 s (decisão menor da DECISOES; o tutorial que diz 10 s é corrigido por patch — pedido 2).
  `params.timeLimitMs` (> 0) vale sobre a config (o perfil grava 5 000 em cada slide — igual).
- **Mantido como no original** (DECISOES #19): no 442 a seta já começa EM CIMA da certa (é só confirmar); 773/776/779/782
  com todas as opções `#1` (a piada: qualquer uma vence); o 754 com uma opção só e um obstáculo no caminho.
- **Bot** (`src/surgery/bot.ts`, puro, fora do barril): busca em largura no espaço-tempo (8 direções do direcional,
  passo 1/30 s) sobre a MESMA simulação, com folga em volta dos obstáculos. O mesmo no falso e no Edge (replanejando a
  cada leitura da tela) e disponível para o playthrough da série (G8 passo 3).

### Regras do VBA → módulo (`local/extract/salve/vba.txt`, módulo `Core`)

| Regra (procedimento, linha)                                                                                            | No módulo                                                                                   | Teste                                                                        |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `Slide1`: `If ShapeExists2("Cursor") Then RunMacro "Core.Gameplay"` (36)                                               | `Slide.challenge.module: surgery` nos 13 slides com `Cursor` (perfil)                       | real "há cirurgias…", "fluxo do desafio…"                                    |
| `Gameplay` (3098–3102): opções = as formas `#…` do slide, na ordem do slide                                            | `ctx.all(/^(#1\|#0)$/)` (`names`); sem `Cursor` ou sem `#1` → `MissingObjectsError` (PULAR) | real "todos têm Cursor…"; falso "slide sem Cursor…"                          |
| (3100–3101) todas as `#` pintadas de PRETO, texto branco                                                               | **pedido 1 (G8):** o arquivo guardou a certa em AZUL (13/13); a API não pinta preenchimento | real "estado SALVO das opções…"; Edge `fill-preview`                         |
| (3103–3110) `&N` vai para o `*N` (que some); velocidade 200 × (`>` → +1, senão −1)                                     | `obstacleSpeed`, `dir0` pelo texto; marcador `visible = false`                              | puro "obstáculo…"; falso "começo…"; real "o falso monta TODAS"               |
| (3117–3118) `Cursor` em `Top = 459`, `Left = 459`                                                                      | `cursorStart`                                                                               | falso "começo…"; real "o falso monta TODAS"                                  |
| (3117–3118, estado SALVO) o arquivo guardou a seta em cima da certa (13/13); o módulo só começa DEPOIS da transição    | **pedido 7 (G8):** seta salva em 459/459; nada no módulo (a API não age antes da transição) | real "estado SALVO da seta…"; Edge `entry` (como está × prévia)              |
| (3120, 3125–3128) `Speed = 200`; setas/WASD `GetKey` × `Speed × DeltaTime` por eixo (diagonal nos dois)                | `cursorSpeed`; `axis('horizontal'/'vertical')` × `dt`                                       | puro "cursor anda…"; Edge `pc-wasd`                                          |
| **[#10]** a seta saía da tela                                                                                          | presa no palco (`clampToStage`)                                                             | puro "…fica preso no palco"                                                  |
| (3130–3137) `InCollision(Cursor, Esc(i))` (AABB estrita, 1371) e opção preta → `Selecionar`: a ÚLTIMA sobreposta vence | `lastOverlapped` (estrito); `selected` persiste ao sair; `highlight(selectedColor)`         | puro "passar por cima seleciona…"; falso "teclado move…", "a seleção troca…" |
| `Selecionar` (3063–3071): todas pretas, a escolhida `RGB(0, 122, 229)`                                                 | `selectedColor: '#007AE5'` (brilho em volta, não preenchimento)                             | puro "números do VBA…"                                                       |
| (3141–3142) `IncrementLeft MorSpd × DeltaTime`; `Wait(1, i & "spd")` inverte                                           | `obstacleAt` (onda triangular, `obstacleFlipMs` 1 000)                                      | puro "obstáculo…"; Edge `maxObstacleErrPt`                                   |
| **[#10]** o `Wait` reiniciava no quadro do disparo (deriva ~1 quadro por volta)                                        | exato no relógio de jogo                                                                    | puro "obstáculo…"                                                            |
| (3143) `InCollision(Morlist(i), Cursor)` → `Morrer`                                                                    | `overlaps` (estrito) → `lose` (`obstacle`)                                                  | puro "encostar no obstáculo…"; falso; Edge `android-obstacle`                |
| (3147–3148) `Confirmar` → `#1` vai a `CurrentSlide + 1`, senão `Morrer`                                                | `go.win()` (`onWin: next`) / `go.lose()` (`onLose`)                                         | puro "confirmar na #1…"; falso; Edge `pc-win`, `android-wrong`               |
| **[#10]** `Index = 0` → `Esc(-1)` → erro, laço morto (preso)                                                           | `confirmWithoutSelection: 'ignore'` + aviso; `crash` = `ignore`                             | puro "confirmar SEM seleção…", "a variante original…"; falso; Edge `pc-lose` |
| `Confirmar` (3162–3163): Enter/E/Z/Espaço/`vbKeyLButton` (borda) ou Ctrl segurado                                      | `pressed('confirm')` (Enter/Espaço/Z/E) + CLIQUE do mouse; OK no toque; Ctrl não            | falso "mouse NÃO move…"; Edge `pc-click`, `pc-wasd`                          |
| (3151) `ClearIntervals` + `Wait(5, "Morte")` → `Morrer`                                                                | `timeLimitMs` 5 000 no relógio de JOGO (folga 1e-9 s)                                       | puro "tempo: morte em 5,0 s…"; real "BOT…/parado"; Edge `android-lose`       |
| **[#10]** quadro com confirmar a certa E fim do tempo: `GoToSlide` 2× (a morte vencia)                                 | o primeiro resultado vale (vitória)                                                         | puro "determinística…"                                                       |
| `Morrer` (3158–3160): `GoToSlide Int(Morte.text)` (421/729 → `TP` do checkpoint)                                       | `go.lose()`; o destino está no `onLose` do perfil                                           | real "fluxo do desafio…"; Edge `android-*`, `pc-lose`                        |
| `GoToSlide` no fim: a seta (a forma) fica onde estava durante a transição                                              | a seta some no `exit` (o hospedeiro desfaz a pose antes — pedido 6)                         | falso "fim (certa, errada…"; Edge `endpose`                                  |
| barra `Morte`: saída "Esticar" de 5 000 ms (animação do slide, independente do `Wait`)                                 | o módulo não toca; mesma duração e início (conferido)                                       | real "a barra Morte encolhe…"; Edge `bar.maxErrS`                            |
| cheat U                                                                                                                | `devWin`: a seta vai à certa e a seleciona → `win` (só modo dev)                            | puro/falso "modo dev…"                                                       |

### Para a G8 (contrato com o perfil)

**`surgery`** — 13 slides (Salve, posições acima), `Slide.challenge.module: surgery` como hoje (o cartão segue como
queda do modo história):

- `params`: `timeLimitMs` (opcional; hoje 5000 = o padrão). `config`: `timeLimitMs`, `cursorSpeed`, `obstacleSpeed`,
  `obstacleFlipMs` casam com `SURGERY_DEFAULTS` (lidos sem avisos — teste real). Variáveis: nenhuma. Resultados: só
  `win`/`lose` (`onWin: next`, `onLose: goto` do slide de morte — já). Objetos exigidos: `Cursor` e ao menos uma
  `#1`; usados: `#0`, `&N` + `*N`, `Morte`. Ação a tirar: nenhuma (nenhum objeto que o módulo controla tem clique).
- **Tirar `original: { confirmWithoutSelection: "crash" }`** do `config` (§0). O módulo já ignora e avisa no log; o
  teste real acompanha (aviso enquanto a chave existir, nenhum depois).
- **Estado sujo salvo no arquivo** (o VBA desfazia ao começar — `Gameplay` 3100–3101): nas 13, uma `#1` foi salva com
  preenchimento AZUL `#007AE5CC` (a última seleção de quem testou). No player, a RESPOSTA CERTA aparece pintada antes
  de o jogador mexer (e parece "já selecionada"). Normalizar o preenchimento das formas `#0`/`#1` dos slides de
  cirurgia para `#000000CC` (a cor das outras; o texto já é branco). Prévia no Edge (`fill-preview`, só na resposta da
  página): a seleção continua funcionando. **O mesmo estado existe nos MENUS de escolha do Salve:** 9 dos 10 slides com
  `choices` têm um item salvo em azul (o `Escolhas` do VBA também pintava todos de preto ao começar) — mesma
  normalização nos itens de `choices` (fora do módulo; registrado aqui por ser a mesma regra).
- **Pose salva da seta (pedido 7; mesma normalização, `Gameplay` 3117–3118):** nas 13, o `Cursor` foi salvo onde
  quem testou o deixou — fora de 459/459 e EM CIMA da certa nas 13 (no s706 encostado também numa errada). O módulo só
  começa depois da transição de ENTRADA, então nas 11 com esmaecer (todas menos s676 e s985) a seta aparece ali por
  ~0,5 s e pula para 459/459 (Edge `entry`, números no pedido 7 e na seção de medidas). Gravar o `Cursor` das cirurgias em
  `x = 459`, `y = 459` (só a posição; tamanho e o resto iguais) — o mesmo `cursorStart` do módulo (lido de
  `SURGERY_DEFAULTS`). Conferir: o teste real "estado SALVO da seta" imprime quantas faltam (hoje 13/13 → 0/13); no
  Edge, `node local/.cache/G6/edge.ts entry` (salto ao começar 0 pt e 0 quadros fora de 459/459 — a prévia já dá
  isso). Não muda o fim: o esconder da seta no fim fica até o pedido 6 (no s697, 459/459 é em cima da certa).
- **Os dois itens acima já estão prontos como PATCH (15/10, 7ª passada):** `local/.cache/G6/proposta/salve-cirurgias.json`
  (formato `novelo-patches/1`, 26 patches: 13 `/fill/color` `#007AE5CC` → `#000000CC` na `#1` azul e 13 `/x`/`/y` do
  `Cursor` → 459/459, cada um com `test` do valor salvo e o `sourceHash` do original). Conferido numa importação SEM
  GRAVAR com os patches que já existem: 26/26 `applied`, 0 certas azuis e 0 setas fora do início depois, nenhuma
  outra mudança nos 13 slides. Para usar, basta copiar o arquivo para `local/projects/salve/patches/`, que é da G7, e
  reimportar o Salve (G8). Também serve de referência se a G8 preferir uma regra no perfil. Os `choices` dos menus
  ficam fora do patch.

### Números medidos (G6)

- Testes: `surgery.test.ts` 26 (simulação 10, planejador 3, falso 13), `surgery-real.test.ts` 8 = 34 (~2 s). Portão da
  tarefa (`npm run gate -- modules --paths packages/modules/src/surgery packages/modules/test/surgery*`) VERDE em
  13/10: typecheck do pacote ok, 24 arquivos / 253 testes do pacote, prettier ok nos arquivos da G6.
- Puros: morte por tempo no quadro 300 a 60 Hz (5,0000 s); com passos irregulares de 8–58 ms (200 sementes)
  5,0003–5,0524 s (≤ 1 quadro); obstáculo inverte a cada 1,000 s; 100 layouts SORTEADOS (109 obstáculos): o bot vence
  100/100 no falso em 0,117–1,950 s (média 0,985), parado perde em 5,0 s ± 1 quadro.
- Slides REAIS no falso: 13 cirurgias (2–4 opções; 754 com 1), 3 obstáculos (754: 1; 782: 2) — nenhum passa no início
  da seta (varredura de 2 s); bot 13/13 em 0,017–1,917 s (média 1,088); parado morre em 5,0 s ± 1 quadro nas 13.
  Tempo mínimo até a certa (sem folga): 0,00 s (442) a 1,90 s (451) com diagonais; só com 4 direções, até 2,97 s
  (782) — todas vencíveis no direcional dentro dos 5 s. 13/13 com a certa salva em azul (pedido 1).
- Edge (`local/.cache/G6/edge.ts`, 13/10/2026; player CONSTRUÍDO numa pasta da G6 a partir do fonte + `/game/*` ao
  vivo pela prévia da CLI; Android 800×360 com toque e CPU 4×; PC 1280×720; resultados em `out/results.json`):
  - **Player publicado (sem `?dev`)**, s683: a cirurgia roda no lugar do cartão e foi VENCIDA — Android por toques no
    direcional + OK (1,98 s de jogo), PC pelo teclado (1,72 s).
  - Android, toques REAIS (CDP; o dedo desliza entre as direções sem soltar, OK com outro dedo — até 2 dedos):
    s1004 (obstáculo) vencida em 3,26 s; obstáculo na tela × simulação: ≤ 0,01 pt. s985 parado, com pausa pelo ❚❚ aos
    2 s por 2 s (relógio de jogo +0 ms, barra e seta paradas; direcional some na pausa e volta após "Continuar"):
    morte por TEMPO em 5,02 s de jogo, a barra some no mesmo quadro, barra × 1 − t/5 ≤ 3 ms (213 amostras; 49,9 % aos
    2,5 s) → slide de morte → toque → checkpoint → 8 toques → a cirurgia de novo, limpa (seta em 459,459, sem
    destaque). s1004 segurando ↑ → morte pelo OBSTÁCULO (1,19 s) → morte → checkpoint. s676 ↗ até uma errada + OK →
    morte (`wrong`, 1,18 s) → morte → checkpoint. Direcional 168×168 px (braços ≥ 56), OK 64×64 px; só no toque; somem
    quando o módulo termina.
  - PC: s1052 (2 obstáculos) vencida pelas setas + Enter (2,58 s); s676: o mouse passeando NÃO move a seta, Enter sem
    seleção → aviso e segue, ↗ até uma errada + Enter → morte → Enter → checkpoint; s683 pelo teclado + CLIQUE do mouse
    longe das opções → vence (1,42 s); s676 com W+A: destaque −1 → errada de baixo → certa (persiste e a última
    sobreposta vence) + Z → vence (1,87 s); nenhum controle de toque no PC.
  - Quadros: PC p95 16,8 ms; Android CPU 4× p50 16,7 ms e p95 16,9–33,5 ms (66,7 numa rodada anterior) — máquina
    dividida com ~40 processos do Edge e ~40 do Node de outros agentes; não é critério da G6.
  - 0 erros de jogo e de console nos 13 cenários.
- **Re-conferência (14/10/2026, 00:47–01:08, árvore com as mudanças posteriores da G7 no player — ❚❚/`pausespot` — e
  da G3/G2 nos seus módulos; perfil `salve.json` e projeto IMPORTADO iguais aos de 13/10 — a G8 ainda não mexeu, os
  pedidos 1 e 2 seguem abertos):**
  - Portão da tarefa: typecheck OK, prettier OK nos arquivos da G6; `surgery*` 34/34 (+ `kit-core` 11/11 juntos, 2,2 s
    sozinhos); o pacote 257/260 — os 2 vermelhos são TEMPO ESGOTADO nos "sorteios" de `test/kit-core.test.ts` (do
    arquiteto; 5,4 s e 5,7 s com a máquina cheia — o pedido 5 da G4), 1 `skip` de outra tarefa.
  - Edge, roteiro inteiro com o player RECONSTRUÍDO do fonte atual (`out/run4.log`): 12/13 iguais a 13/10 (morte por
    tempo em 5,075 s de jogo com a pausa no meio, barra × 1 − t/5 ≤ 3 ms em 251 amostras; obstáculo; errada; PC
    vence/perde/clique/WASD; publicado sem `?dev` vencido no Android e no PC); 0 erros de jogo e de console. O 13º, o
    `android-win`, perdeu pelo OBSTÁCULO (1,39 s): defeito do BOT do roteiro, não do módulo — o laço leitura → plano →
    toque chegou a ~0,35 s (4 replanejamentos em 1,4 s; obstáculo da tela × simulação ainda ≤ 0,01 pt). Correção no
    roteiro: prever o cursor uma volta à frente e planejar com passos do tamanho da volta. Depois: `android-win` 3/3
    (s1004, 2,29–3,30 s de jogo, volta máx. 0,19–0,45 s, 2 dedos) e `pc-win` 3/3 (s1052, 2,10–3,08 s)
    (`out/run5-{1,2,3}.log`); 0 erros.
- **3ª passada (14/10/2026, 05:23–05:45) — achado da revisão + reconferência no fonte ATUAL** (a G7 mexeu em
  `player/src/{app,style,offline,savecode}` depois da 2ª; runtime, kit e projeto importado sem mudança; o perfil do
  Salve ainda sem os pedidos 1 da G8):
  - **Achado (revisão de 14/10, `local/.cache/review-G6/`):** no fim, a seta pulava para a posição SALVA (em cima da
    certa) durante a transição de saída — ver a decisão "No fim, a seta SOME" e o pedido 6. Medido no Edge
    (`edge.ts endpose`: a seta do slide que SAI, quadro a quadro, do confirmar até sumir do DOM), ANTES → DEPOIS:
    PC errada (s676) 61 quadros/1,03 s com a seta, salto 388 pt, 61/61 em cima da certa → **0/61**; PC certa (s683)
    32 quadros/0,53 s, salto 85 pt → **0/31**; Android errada por toque (s676, CPU 4×) 50 quadros/1,78 s, salto 393 pt
    → **0/60**. Capturas `out/endpose-*.png` (só a certa ainda azul — pedido 1). Teste novo no falso ("fim (certa,
    errada, tempo, slide saindo): a seta SOME…") — falha sem a linha do `exit` (conferido tirando e repondo).
  - Portão da tarefa: typecheck OK (2 configurações); pacote **25/25 arquivos, 266 testes + 1 pulado** (15 s);
    prettier OK nos arquivos da G6 (`out/gate-3.log`). `surgery*` 35/35 (26 + 1 novo no falso, 8 reais).
  - Edge, roteiro INTEIRO com o player reconstruído do fonte atual (`out/run8-full.log`, `results.json`): **14/14** —
    Android por toques reais (CPU 4×): s1004 com obstáculo VENCIDA (2,13 s de jogo, 2 dedos, volta máx. 0,13 s,
    obstáculo tela × simulação 0,01 pt, quadros p95 18,5 ms); s985 parado com pausa pelo ❚❚ (relógio +0 ms, barra e
    seta paradas, direcional some na pausa e volta) → morte por TEMPO em 5,010 s de jogo, barra × 1 − t/5 ≤ 3 ms (251
    amostras; 0,497 aos 2,5 s), some no mesmo quadro → morte → checkpoint; s1004 segurando ↑ → morte pelo obstáculo
    (1,196 s) → checkpoint; s676 ↗ até a errada + OK com outro dedo → morte (1,029 s) → checkpoint. PC: s1052 (2
    obstáculos) vencida no teclado (2,06 s, p95 18,3 ms); s676 mouse não move a seta, Enter sem seleção avisa e segue,
    errada + Enter → morte → checkpoint; s683 teclado + CLIQUE longe das opções vence; s676 W+A (destaque −1 → 2 → 0)
    + Z vence; nenhum controle de toque no PC. **Publicado sem `?dev`** (s683): sem cartão, o módulo roda e foi
    vencido no Android (toque, 1,94 s, p95 18,5 ms) e no PC (teclado, 1,51 s). Direcional 168×168 px e OK 64×64 px;
    somem no fim. `endpose` (acima) 3/3. 0 erros de jogo e de console em TODOS.
  - Volta depois da morte (`out/run9-retry-devbtn.log`): morte por tempo (5,004 s) → checkpoint → 9 toques → a
    cirurgia de novo LIMPA: seta em 459,459 **visível** (o esconder do fim não vaza para a próxima entrada), sem
    destaque. Botão "dev" × direcional: 144/144 (pedido 5 resolvido pela G7).
- **4ª passada (14/10/2026, 06:15–06:30) — achado da 2ª revisão (a ENTRADA) conferido e registrado; nada no módulo**
  (projeto importado ainda de 13/10 03:12 — a G8 não reimportou; o perfil sem os pedidos 1 e 7):
  - Conferido no código: `game-runtime.ts` faz `enter` (com a transição) e só depois `afterEnter` → `onEnter` do slide
    → `startSlideModule`; o `GameModule` só tem `onEnter`/`onTick`/`onExit`/`devWin` — nenhum gancho antes da
    transição. Por isso não há contorno no módulo: pedidos 7 (G8, dado) e 8 (arquiteto, opcional).
  - Edge (`edge.ts entry`, `out/run10-entry.log`; player reconstruído do fonte atual; chegando pelo slide anterior com
    Enter no PC 1280×720 e toques no Android 800×360 com CPU 4×): **como está** — s682→s683, s1011→s1012,
    s1051→s1052, s696→s697: 28–29 quadros (0,47–0,48 s, opacidade até 0,97–0,99) com a seta do slide que entra
    na posição SALVA antes de o módulo começar, 100 % em cima da certa, salto ao começar 343 / 252 / 384 / 23 pt;
    controles sem transição (s674→s676, s981→s985): 0 quadros. **Prévia do pedido 7** (o `Cursor` em 459/459 só na
    resposta da página): 28–32 quadros, TODOS em 459/459, salto 0 pt, 0 em cima da certa (o s697 começa nela por
    desenho); controles 0. 24/24 casos com o módulo começando, 0 erros de jogo e de console. Capturas no meio do
    esmaecer: `out/entry-as-is-s683-mid-fade.png` (seta no canto da certa, opções ainda invisíveis) ×
    `out/entry-preview-s683-mid-fade.png` (seta em 459/459). Bate com a revisão (`review-G6/out2-entry.log`).
  - Teste real novo "estado SALVO da seta" (`surgery-real.test.ts`): 13/13 fora de 459/459, 13 em cima da certa (o
    s706 encostada também numa errada), 11 com transição de entrada; 459/459 cai numa opção só no s697.
  - Portão da tarefa (`out/gate-5.log`): typecheck OK (2 configurações); pacote **25/25 arquivos, 275 testes + 1
    pulado**; prettier OK nos arquivos da G6. `surgery*` 36/36 (27 no falso/puros, 9 reais).
  - Pendente: remedir `edge.ts entry` (como está) quando a G8 reimportar o Salve com o pedido 7 — esperado o mesmo da
    prévia.
- **5ª passada (14/10/2026, 18:25–18:45) — retomada; reconferência no fonte ATUAL, nada mudou no módulo.** Desde a 4ª
  só mudaram `src/bird/**`, `test/bird*` (G4) e `packages/editor/test/**`; runtime, kit, falso, player e o projeto
  importado do Salve (13/10 03:12) estão iguais; perfil `salve.json` (12/10) sem os pedidos 1 e 7; pedidos 6 e 8 sem
  mudança no hospedeiro. Logs em `local/.cache/G6/out/{gate-6,tests-6,run11-full,run12-android-lose}.log`,
  `results-run11.json`.
  - Portão da tarefa (`out/gate-6.log`): typecheck OK (2 configurações); pacote **25/25 arquivos, 282 testes + 1
    pulado** (70 s, máquina cheia); prettier OK nos arquivos da G6. `surgery*` **36/36**; os reais imprimem ainda 13/13
    com a certa salva em azul (pedido 1) e 13/13 com a seta salva fora de 459/459 (pedido 7).
  - Edge, roteiro INTEIRO com o player reconstruído do fonte atual (`out/run11-full.log`; ~50 processos do Edge de
    outros agentes na máquina): **14/14 cenários + 24/24 `entry`, com o resultado esperado em todos**. Android por
    toques reais (CPU 4×): s1004 com obstáculo VENCIDA (3,12 s de jogo, 2 dedos, obstáculo tela × simulação 0,01 pt,
    volta máx. 0,37 s, quadros p50 16,7 / p95 33,4 ms); s985 parado com pausa pelo ❚❚ (relógio +0 ms, barra e seta
    paradas, direcional some e volta) → morte por TEMPO em 5,004 s de jogo, barra × 1 − t/5 ≤ 3 ms (259 amostras;
    0,499 aos 2,5 s), some no mesmo quadro → morte → checkpoint → 8 toques → de novo LIMPA (459/459, visível, sem
    destaque); s1004 segurando ↑ → obstáculo (1,248 s) → checkpoint; s676 ↗ + OK com outro dedo → errada (1,128 s) →
    checkpoint. PC: s1052 (2 obstáculos) vencida no teclado (2,066 s, p95 16,8 ms); s676 mouse não move, Enter sem
    seleção avisa e segue, errada → checkpoint; s683 teclado + CLIQUE longe vence (1,567 s); W+A destaque −1 → 2 → 0
    + Z vence. **Publicado sem `?dev`** (s683): sem cartão, vencido no Android (toque, 1,976 s) e no PC (1,45 s).
    `endpose` 3/3: 0 quadros com a seta no fim (35–64 quadros até o slide sair). `entry` como está: 25–30 quadros
    (0,43–0,49 s) com a seta na posição SALVA, 100 % em cima da certa, salto 343/252/384/23 pt; prévia do pedido 7:
    salto 0, 0 fora de 459/459; 0 quadros nos 2 controles sem transição — igual à 4ª passada.
  - Erros: 0 de console em todos; 0 de jogo em todos menos 1 AVISO no `android-lose` desta rodada — `slide salve.s984:
    imagens/fontes não ficaram prontas em 4000 ms` (o slide de MORTE, do runtime de mídia, não do módulo; a volta
    depois da pausa levou 7,7 s de parede × 3,8 s nas outras). Repetido sozinho (`out/run12-android-lose.log`):
    0 erros, tempo em 5,014 s, barra ≤ 3 ms, volta limpa — carga da máquina, não regressão.
  - Nota (não é da G6): o `controlsAfter: ["chart"]` do `android-win` é o botão "Ficha" do PROJETO
    (`input.bindings.chart.touchButton`) num slide seguinte que trata `chart`; as 13 cirurgias não têm `Slide.input`,
    então ele nunca aparece junto do direcional (conferido no projeto importado: 0/13).
- **6ª passada — CONSOLIDAÇÃO W5 (14/10/2026, 22:25–22:45): achado da revisão + critérios reconferidos no CÓDIGO
  atual; nada a mudar no módulo.** `src/surgery/**` sem mudança desde 14/10 05:31; runtime (`dom/`, `core/modules.ts`),
  kit e falso sem mudança desde a 5ª; o player mudou DEPOIS do build da 5ª (`player/src/{app,pausespot,style}`, G7
  18:34–18:38: o ❚❚ agora também desvia dos controles de toque) → player reconstruído do fonte atual. Perfil
  `salve.json` (12/10) e projeto importado do Salve (13/10 03:12) iguais: pedidos 1, 6, 7 e 8 seguem abertos (sem
  resposta em `CONTRATO_MUDANCAS`). Logs em `local/.cache/G6/out/{tests-7,run13-full,run14-devbtn,gate-7,gate-8}.log`,
  `results-run13.json`.
  - **Achado da revisão (maior — a seta na posição SALVA durante a transição de ENTRADA):** conferido no código e na
    medida — continua sem contorno possível no módulo (o `startSlideModule` só roda no `afterEnter`, depois da
    transição; o `GameModule` não tem gancho antes) e continua registrado: decisão "Na ENTRADA…", linha da tabela do
    VBA (3117–3118, estado SALVO), item "Pose salva da seta" do "Para a G8", pedidos 7 (G8) e 8 (arquiteto), teste
    real "estado SALVO da seta" (13/13 fora de 459/459, 13 em cima da certa, 11 com transição). Remedido no Edge
    (`entry`): como está, 20–30 quadros (0,46–0,49 s, opacidade até 0,95–1,00) com a seta na posição salva, 100 % em
    cima da certa, salto 343/252/384/23 pt; prévia do pedido 7: salto 0, 0 quadros fora de 459/459; 0 quadros nos 2
    controles sem transição — igual à 4ª/5ª. A remedição DEPOIS da reimportação da G8 segue pendente (a G8 não
    reimportou).
  - Testes: `surgery*` **36/36** (`out/tests-7.log`); os reais ainda imprimem 13/13 com a certa salva em azul (pedido 1)
    e 13/13 com a seta fora de 459/459 (pedido 7).
  - Edge, roteiro INTEIRO com o player reconstruído (`out/run13-full.log`; ~45 processos do Edge de outros agentes na
    máquina): **14/14 cenários + 24/24 `entry`, todos com o resultado esperado; 0 erros de jogo e 0 de console nos 78
    registros** (o aviso de mídia da 5ª não voltou). Android 800×360, CPU 4×, toques reais: s1004 com obstáculo
    VENCIDA (2,688 s de jogo, 2 dedos, obstáculo tela × simulação 0,01 pt, quadros p50 16,7 / p95 16,9 ms); s985 parado
    com pausa pelo ❚❚ (por toque; relógio +0 ms, barra e seta paradas, direcional some e volta) → morte por TEMPO em
    5,004 s de jogo, barra × 1 − t/5 ≤ 3 ms (262 amostras; 0,499 aos 2,5 s), some no mesmo quadro → morte → checkpoint
    → 8 toques → de novo LIMPA (459/459, visível, sem destaque); s1004 segurando ↑ → obstáculo (1,199 s) → s984 →
    checkpoint s981; s676 ↗ + OK com outro dedo → errada (1,093 s) → s677 → checkpoint s670. PC 1280×720: s1052 (2
    obstáculos) vencida no teclado (2,066 s, p95 16,8 ms); s676 mouse não move, Enter sem seleção avisa e segue,
    errada → s677 → checkpoint; s683 teclado + CLIQUE longe das opções vence (1,417 s); W+A destaque −1 → 2 → 0 + Z
    vence (1,733 s); nenhum controle de toque no PC. **Publicado sem `?dev`** (s683): sem cartão, vencido no Android
    (toque, 1,966 s) e no PC (1,75 s). `endpose` 3/3: 0 quadros com a seta no fim (33–66 quadros até o slide sair).
    Direcional 168×168 px, OK 64×64 px.
  - Botão "dev" × direcional depois da mudança do ❚❚ da G7 (`out/run14-devbtn.log`): "dev" em (18, 6) 44×44; o círculo
    do direcional dá **144/144** pontos nele antes E depois da pausa (igual à 3ª).
  - Portão da tarefa **VERDE** às 22:42 (`out/gate-10.log`): typecheck OK (2 configurações); pacote **25/25 arquivos,
    299 testes + 1 pulado**; prettier OK nos arquivos da G6. As 3 rodadas anteriores (`gate-7/8/9`) ficaram vermelhas
    só por arquivos de OUTRAS tarefas no meio da edição (G2 `maze*` 22:33–22:35, G4 `bird*` 22:34, `runtime/src/dom/
    browser.ts` 22:37 — varredura do hover, que a cirurgia não usa); nenhum arquivo da G6 envolvido.
- **7ª passada — CORREÇÃO FINAL W5 (15/10/2026, 01:12–01:35): resposta aos 3 achados do verificador independente
  (`local/.cache/w5/G6.verify.json`, veredito "pass"). O módulo não mudou.** `src/surgery/**` continua de 14/10 05:31
  e `test/surgery*` de 14/10 06:22. O perfil `salve.json` (12/10) e o projeto importado (13/10 03:12) também não
  mudaram, e a G8 ainda não começou (não existe `local/F2_STATUS.md`). Logs em
  `local/.cache/G6/out/{gate-11,gate-12,gate-13,gate-14,tests-8,tests-9-maxworkers4,patch-proposal-1}.log` e
  `out/patch-proposal.json`.
  - **Achado maior: a certa em azul entrega a resposta. CONFIRMADO, e agora há um patch pronto.** O teste real ainda
    imprime 13/13 com a certa salva em azul. Isso só entrega a resposta nas 8 cirurgias que têm alguma `#0` (s676,
    s683, s697, s706, s985, s1012, s1013, s1025). Nas outras 5 a cor não diz nada, mas a opção parece já
    selecionada: o s1004 tem uma opção só, e s1043/s1046/s1049/s1052 só têm `#1`.
    Não dá para corrigir no módulo, e conferi de novo no hospedeiro. O `highlight` e o `brightness` viram um `filter`
    CSS no elemento inteiro (`module-host.ts`, `filterCss`), então `brightness(0)` apagaria também o texto branco.
    O contorno com `clone()` + `text` não segue as animações de entrada (`+250` ms) e também não é recomendado.
    O lugar certo é o dado. O perfil não tem regra de preenchimento (`shape-rules.ts` só tem `objectClick`,
    `objectHidden`, `objectTags`…), mas o mecanismo de PATCH resolve sem mexer em código.
    Por isso a G6 montou `local/.cache/G6/proposta/salve-cirurgias.json` com
    `node local/.cache/G6/patch-proposal.ts`, que só grava na pasta da G6. O arquivo tem 26 patches, um por objeto,
    cada um com `test` do valor salvo e `set`:
    - o preenchimento da `#1` azul vai para `#000000CC`;
    - o `x`/`y` do `Cursor` vai para 459/459;
    - o `sourceHash` de cada alvo é o que o próprio importador calculou.
    Conferi com duas importações SEM GRAVAR (`importProject({ write: false })`, o caminho do `vnbobo import
    --no-write`; nada foi gravado em `local/projects/salve`):
    - 26/26 `applied`, junto com os 3 patches que já existem (`salve-243-escolha-283`, `salve-821-fim` e
      `g7-salve-tutorial-cirurgia-5s`, todos `applied`);
    - o projeto validou;
    - nas 13 cirurgias ficaram 0 certas azuis e 0 setas fora de 459/459;
    - não houve **nenhuma outra mudança** nos 13 slides, em diferença campo a campo com o importado de 13/10.
    O que falta está nos pedidos 1 e 7: a G7 copia o arquivo para `patches/` e a G8 reimporta. Depois disso, a G6 roda
    o teste real (esperado 0/13 nos dois) e `edge.ts entry`.
  - **Achado menor: a seta na posição SALVA durante a transição de ENTRADA. CONFIRMADO.** O teste real dá 13/13
    fora de 459/459 e 11 com transição. Continua sem gancho no módulo, porque o `startSlideModule` só roda no
    `afterEnter` (pedido 8, opcional). O mesmo patch resolve, com os 13 `Cursor` em 459/459. A prévia desse dado já
    tinha zerado o salto no Edge na 4ª, 5ª e 6ª passadas.
  - **Achado menor: tempo esgotado em `kit-core` "sorteios". CONFIRMADO, mas o arquivo não é da G6.** O teste é do
    arquiteto, e a G6 não pode editá-lo. O portão da tarefa ficou vermelho em 3 rodadas seguidas, com ~58 processos
    do Edge e ~13 do Node de outras tarefas e a CPU em ~48 %:
    - `gate-11.log` (01:16): `uniformInt` 11,7 s e `vbaRandomInt` 11,6 s, acima do limite de 5 s;
    - `gate-12.log` (01:22): `uniformInt` 12,9 s e `vbaRandomInt` 12,4 s;
    - `gate-13.log` (01:26): `uniformInt` 12,8 s e `vbaRandomInt` 9,1 s.
    Nas três, os outros 24 arquivos ficaram verdes (299 testes + 1 pulado), o typecheck passou (2 configurações) e o
    prettier passou nos arquivos da G6. Os mesmos testes passam fora dessa disputa:
    - `kit-core` sozinho: 11/11 em 2,3 s;
    - `surgery.test` + `surgery-real` + `kit-core`: **47/47 em 8 s** (`tests-8.log`);
    - o pacote INTEIRO com `--maxWorkers=4`: **25/25 arquivos, 301 testes + 1 pulado**, em 72 s
      (`tests-9-maxworkers4.log`).
    Ou seja, o vermelho vem dos ~11 processos de teste disputando a máquina com as outras tarefas. Cada teste roda
    30 000 sorteios com 2 `expect` cada. A correção (timeout explícito ou menos amostras) é o pedido 5 da G4 ao
    arquiteto, e a G6 apoia.
  - **Portão da tarefa VERDE às 01:31** (`out/gate-14.log`, 4ª rodada, já com a máquina mais livre): typecheck OK
    (2 configurações), pacote **25/25 arquivos com 301 testes + 1 pulado** em 41 s, e prettier OK nos arquivos da G6.

## G5 — Dungeon, teclados, PC do ep3 e labirinto de hover (`hovermaze`)

**Estado (15/10/2026, correção final W5): conferência FEITA; a G5 NÃO está fechada no jogo.** Os itens abaixo têm
evidência no VBA, nos dados e no Edge, mas três critérios do PLANO só passam a valer NO JOGO quando outras tarefas
entregarem — e nenhuma delas mexeu no código desde a consolidação (conferido às 02h55; detalhes em "G5 — pedidos"). A
G8 não roda na W5 (onda B):

| Critério do PLANO (§G5)                                                                     | No jogo HOJE (dados de hoje)                           | Falta                                                                      | Com a falta EMULADA (Edge, W5)                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Labirinto: tocar direto no alvo NÃO passa; arrastar desde a entrada passa — **com um DEDO** | toque direto passa 7/7 (o alvo é botão de clique)      | pedido 1 (G8, `hoverGoals`) **junto** com o pedido 7 (G7, cursor de toque) | tocar direto no alvo não passa em nenhum dos 8 alvos; pelo cursor do pedido 7 (protótipo, ganho 1/4), um dedo com erro σ 4 px passa 16/16 nos 4 labirintos medidos (σ 6 px: 14/16) — sem cursor ele precisaria de σ ≤ 1–1,75 px; parede volta; 0 erros |
| Casa assombrada da entrada à recompensa (+dinheiro e flag)                                  | não termina: 0 → 150, `CasaAbandonada` false           | pedido 2 (G8)                                                              | 0 → 350, flag true, reentrada recusada com o aviso do VBA (Android e PC)                                                                                                                                                                               |
| Dica alternando a COR (+ a pista) e o menu iniciar do PC do ep3                             | `Alterno` azul sempre, pista nunca; menu iniciar vazio | REIMPORTAR o SUB (G8) — os patches (pedido 3) já estão na pasta do projeto | azul ↔ branco com a pista; menu 0 → 9 → 0 (Android e PC)                                                                                                                                                                                               |

Quando chegarem, a G5 mede de novo SEM emulação: `local/.cache/g5/edge4.ts maze-tap,maze-flick,mazefull,dungeon,alternar,pc
both` (sem `--fix`) e `local/.cache/g5/cursor/edge-cursor.ts` sobre o cursor da G7 (tirando o script que o emula) — o
critério "arrastar passa" tem de valer para o modelo de erro do dedo, não só para o bot.

**Nada virou módulo** — o labirinto de hover é uma REGRA DE DADOS (`hoverGoals`, pedido 1 à G8) sobre o hover por
arrasto que o runtime já tem, com um CURSOR DE TOQUE na entrada do runtime/player (pedido 7 à G7; modelo de referência
`src/hovermaze/cursor.ts`, protótipo medido no runtime de verdade — subseção "Cursor de toque"). O `MODULE` `hovermaze`
continua `stub` e NÃO é declarado por nenhum projeto (pedido 6, do arquiteto). Arquivos:
`src/hovermaze/{rules,bot,tolerance,cursor,config,index}.ts` (puros; o `index.ts` só exporta o `MODULE` e a regra — o bot,
a régua de precisão e o modelo do cursor são ferramentas de teste/roteiro, importadas pelo próprio arquivo e fora do
registro e do player); testes `test/hovermaze.test.ts` (23 sintéticos: regra, bot, folga, parada antecipada, precisão do
dedo, cursor de toque), `test/hovermaze-real.test.ts` (8: os 7 labirintos reais com o teste de toque do render, `skipIf`)
e `test/hovermaze-conferencia.test.ts` (6: dungeon, teclados, PC e pendência F2a 4 × VBA, `skipIf`; 1 PULADO até a G8).
Roteiros do Edge e propostas de patch: `local/.cache/g5/{edge4.ts,final4.sh,make-patches.ts,patches/,r2/,cursor/}`
(privado).

**Pedidos:** 3 e 4 ATENDIDOS (G7); 1 e 2 PENDENTES (G8); 7 SEM RESPOSTA (G7; medido com protótipo); 8 NOVO (G7, o mouse
que sai do palco); 9 CONDICIONAL (arquiteto — plano B, só se a G7 recusar o 7); 5 e 6 com o arquiteto.

**Decisão: labirinto de hover = regra de dados, NÃO módulo** (PLANO_F2 §G5 pedia escolher e registrar):

- o runtime JÁ faz "passar o mouse = arrastar o dedo desde a zona de início" (`Slide.touch.startZone`, hover reavaliado
  a cada quadro e, nos labirintos, VARRIDO pelo trajeto — pedido 4) com o teste de toque NORMATIVO do render —
  retângulos girados, elipses, o caminho INVISÍVEL (alfa 0) do atalho do 142, o fantasma que ANDA no 143. Um módulo só
  veria caixas alinhadas (`bounds()`), teria de reimplementar o que já existe e erraria nos girados;
- sem módulo, o labirinto continua jogável no modo história e sem registro: com módulo, "Pular minigames" trocaria as 5
  fases por cartões e esconderia o final bom (atalho invisível 142 → 145 → 146 → 147);
- o defeito era SÓ o alvo: um botão de CLIQUE, que o dedo acerta direto, sem percorrer o caminho (DIRECAO #22). A regra
  troca o clique do alvo por HOVER com `hoverTouch: 'drag'` — no toque, o alvo só dispara quando o dedo CHEGA nele
  arrastando desde a zona (um gesto que não começa na zona não faz hover); no mouse, conta ao passar por cima (o clique
  final do original some — mesma finalidade, DECISOES #19); as paredes ficam como estão;
- a mesma regra serve aos 2 labirintos do JANTAR (215, 525) e a qualquer jogo importado ou feito no editor (é dado do
  formato, sem código); a referência executável é `applyHoverGoals`/`asHoverGoal` (idempotente: num projeto já
  reimportado, não muda nada);
- o remédio da PRECISÃO (pedido 7) também não é módulo: é a entrada de toque do runtime/player nos slides com
  `startZone` e vale para todo labirinto de hover (inclusive os do editor). Se a G7 RECUSAR o pedido 7, a decisão é
  revista: plano B = módulo `hovermaze` com o cursor e um teste de toque de hover na API (pedido 9, condicional, ao
  arquiteto; os custos estão lá).

**Bot (`src/hovermaze/bot.ts`, puro):** busca em largura numa grade de `step` pt a partir das células da zona que são
caminho, com a reta entre células amostrada (`edgeSample`, frestas das emendas), `clearance` (folga: o ponto só é
caminho se o círculo em volta também for — o traçado para um dedo/mouse de verdade, `HOVERMAZE_BOT.dragClearancePt` 4
pt), `stopAfter` (para ao achar os alvos) e "puxar o barbante" por passos dobrados + bisseção (O(log n) retas por ponto;
antes O(n²): 816 mil sondas num labirinto do JANTAR). A sonda é o `view.hitTest(…, { interaction: 'hover' })` (testes)
ou uma GRADE de 2 pt amostrada na página com o mesmo teste de toque (Edge; o traçado termina no CENTRO do alvo).

**Precisão (`src/hovermaze/tolerance.ts`, puro, testado com semente):** sobre uma GRADE do labirinto (o que o hover
acerta em cada nó: caminho, parede ou alvo — a mesma sonda do bot): `wallDistance` (transformada de distância EXATA),
`corridorBottleneck` (a maior folga r com caminho da zona ao alvo todo a ≥ r de parede — o caminho "mais largo";
corredor útil ≈ 2r), `centreline` (o traçado de quem mira o MEIO do corredor, até o CENTRO do alvo),
`noisyDrag`/`dragSuccess` (Monte Carlo com semente de um arrasto por esse traçado com erro lateral suave —
Ornstein-Uhlenbeck no comprimento do arco: desvio σ, correlação 30 pt), `erodeWalls` (tolerância de toque: a parede só
conta a mais de t pt da borda — para medir propostas sem mudar o runtime) e `noisyTrace`/`traceVerdict` (o TRAJETO com
o mesmo erro e a mesma semente de `noisyDrag`, para dirigir um arrasto de verdade e comparar o runtime com a previsão da
grade). É a régua para a G7 medir o pedido 7.

**Cursor (`src/hovermaze/cursor.ts`, puro):** `createTouchCursor` é o MODELO executável do pedido 7 (nasce no centro
da zona, anda ganho × Δdedo preso no palco, descer/levantar o dedo não o move, troca de slide = volta ao centro) e
`fingerStrokes` dá os traços do dedo, como num touchpad, que levam o cursor por um trajeto (para o roteiro do Edge e
para contar o trabalho do jogador). O runtime não importa `@vnbobo/modules`: a G7 implementa a partir dele.

### Itens conferidos (evidência: slide, ação, resultado)

Posições = numeração do VBA (1-based contando ocultos). VBA = `local/extract/<ep>/vba.txt` (linha). **[#10]** = correção
da DECISOES #10. Edge = rodada W5 de 15/10 (player construído da fonte atual; "com a regra" = pedidos 1–2 emulados na
rede e os patches OFICIAIS do pedido 3 aplicados na rede).

| Item                                                        | VBA                                                                                                                                                                                                | Nos dados (hoje)                                                                                                                                                                                                                                     | Teste                                                                                                            | Edge (Android 800×360 toque + CPU 4× / PC 1280×720)                                                                                                                                                                                         | Resultado                                                                                                             |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Teclado do ep1, 547 (`ep1.s803`)                            | `DigitarNumero` (sub_ep1 3685): acrescenta o texto da tecla se `Len < 13`; igual ao código → `GoToSlide 548`; `LimparLetras` (3702)                                                                | 12 teclas (`1–9 A B C`) com `if len(textOf(Texto)) < 13` + `setText`; `if textOf == código` → `ep1.s804` (548); `Limpar` → `""`                                                                                                                      | conferência: limite, código e destino LIDOS do VBA; cada tecla digita o que mostra; teclas ≥ 44 px               | código LIDO do VBA no roteiro (nunca escrito) → 548 nos dois (Android 2,4 s; PC 1,7 s); 14 toques errados → fica com 13; "Limpar" → vazio; teclas 48 px no Android                                                                          | OK, nada a pedir                                                                                                      |
| Dica que alterna, 547 (`Alterno`)                           | `Alternar` (3690): troca `cod1` ↔ `cod2` E a COR do interruptor azul `RGB(11, 63, 175)` ↔ branco                                                                                                   | `cod1`/`cod2` alternam (`if visible(cod1)`); a COR não (o formato não tem ação de preenchimento — nota no `if`); o grupo `cod2` aparece VAZIO (2/2 filhos importados com `hidden`); os patches da G7 estão na pasta do projeto, ainda não importados | conferência: alternância + (gêmeo do patch OU a nota)                                                            | dados de hoje: cor `#0b3faf` nos 4 estados e a pista nunca aparece; com os patches oficiais: `#0b3faf` → `#ffffff` → `#0b3faf` → `#ffffff` e a pista aparece/some (Android e PC)                                                            | cor e pista → patches **ATENDIDOS** pela G7 (pedido 3); entram na reimportação (G8)                                   |
| Casa assombrada (186 → 269 → 283 → 185)                     | `EntrarDungeon` (827), `Assassinar` (843), `VerificarCasaAssombrada` (3681: os 4 `CSS(…).Visible = False` → 269), `CompletarDungeon` (818: `+200`, flag, → 185)                                    | porta `if !CasaAbandonada` → 187, senão o aviso do VBA; overlays de vitória `hide {identity}` + `goto`; voltas 246/261/268 com o `onEnter` da verificação (perfil); recompensa `+200`, `CasaAbandonada = true`, → 185; variáveis da SÉRIE            | conferência: tudo × VBA (o aviso LIDO do VBA); "VENCER esconde o inimigo" PULADO até a G8                        | dados de hoje: as 3 batalhas vencidas pelo cartão → fica no 268, `Dinheiro` 0 → 150, flag false (a casa NUNCA termina); com a regra: → 269 → 283 → 185, `Dinheiro` 0 → 350, flag true, reentrada recusada com o aviso do VBA (Android e PC) | **[#10] bug do modo história** → pedido 2 à G8 (o mesmo do G1) — PENDENTE                                             |
| PC do ep3 (125/126 → 179)                                   | `PcCore` (sub_ep3 4177–4235): `AbrirFecharIniciar`, `InserirChaveMestra` (→ 175), `PassarSldPC`, `InserirCrip`/`Apagar`/`Verificar`, `Pesquisar` (→ seguinte ou `MsgBox`), `JasminIa` (`MsgBox`)   | `GW` alterna `ep3:Virus`; Jasmin = `message` modal; campo → `ep3_TextBox2` + `if` → 175; pesquisa → seguinte ou a mensagem; 3 teclados (148/156/172) com teclas embaralhadas que digitam o que mostram                                               | conferência: tudo × VBA (chave, palavra e mensagens LIDAS do VBA)                                                | 13/13 trechos até o 179 nos dois, 0 passos forçados; menu iniciar hoje abre VAZIO (0 → 0 → 0), com o patch 0 → 9 → 0; pesquisa e chave erradas ficam                                                                                        | menu → patch **ATENDIDO** (pedido 3; reimportação); o resto OK                                                        |
| Pendência F2a 3 (pista do teclado)                          | —                                                                                                                                                                                                  | a pista é o grupo `cod2` (a luz apaga e a 2ª metade aparece)                                                                                                                                                                                         | —                                                                                                                | ver "Dica que alterna"                                                                                                                                                                                                                      | patch **ATENDIDO** (pedido 3)                                                                                         |
| Pendência F2a 4 (links mortos)                              | `Slide2.PassarCarta` e `VaiPro105` NÃO existem em nenhum episódio; `PassarSld`/`PassarSldPC` fazem `GoToSlide CLng(oShp.Name)` (sub_ep1 792, sub_ep3 4188) — nome que não é número dá erro de tipo | 72 `PassarCarta` (hover; 56 ep1 + 16 ep2) e os `PassarSld` com nome inválido (≥ 53 no ep2, ≥ 6 `PassarSldPC` no ep3) sem ação; `VaiPro105` já corrigido por patch (T13)                                                                              | conferência: nenhum dos nomes é número/`Next`/`Previous`; **0 slides** com ação descartada ficam sem outra saída | —                                                                                                                                                                                                                                           | **[#10]** eram links MORTOS no original; nada a pedir                                                                 |
| Labirinto de hover (ep3 141–146 → 144/147; JANTAR 215, 525) | sem VBA: hiperlinks de HOVER nas paredes (`hlinksldjump` → 139 / 214 / 523) e CLIQUE no alvo                                                                                                       | alvo = botão de clique: tocar direto passa                                                                                                                                                                                                           | real: os 7 labirintos (abaixo)                                                                                   | hoje: toque direto passa 6/6; com a regra: 0/6 (+2/2 JANTAR), arrasto 8/8 na 1ª por aparelho, parede 111/112 (+24/24 na repetição), os 2 finais de ponta a ponta nos dois; peteleco 0/12 por aparelho (era 8/12)                            | regra `hoverGoals` → **pedido 1 à G8, JUNTO com o 7**; peteleco **ATENDIDO** (G7, pedido 4); dedo → **pedido 7 à G7** |

### Precisão exigida do dedo (achado da consolidação W5)

O critério do PLANO ("arrastar desde a entrada passa") é medido com o BOT, que arrasta pelo traçado exato. A pergunta
que faltava: um DEDO de verdade consegue? `tolerance.ts` mede sobre a GRADE do teste de toque de hover (2 pt, amostrada
na página do Edge com a regra aplicada — `r2/human4.ts`): gargalo, traçado pelo meio do corredor e 400 arrastos com erro
lateral por σ (semente); **σ95** = o maior σ (px de tela do Android) com ≥ 95 % de chegadas. Px de tela: Android 800×360
→ 1 pt = 0,667 px; PC 1280×720 → 1 pt = 1,333 px. O fantasma do 143 fica de fora (só as paredes fixas). "Obrigatório?" =
o grafo do `verify` sem as arestas dos alvos (`r2/mandatory.ts`).

| Labirinto (alvo → destino)       | Obrigatório? (slides que somem sem ele) | Corredor no gargalo, Android / PC (px) | Traçado pelo meio (pt) | σ95 do dedo, Android (px) | t = 3 pt: σ95 (traçado) | t = 6 pt: σ95 (traçado) | cursor g = 1/4: σ95 (px) |
| -------------------------------- | --------------------------------------- | -------------------------------------- | ---------------------- | ------------------------- | ----------------------- | ----------------------- | ------------------------ |
| SUB 141 → 142                    | não (6, só do minigame)                 | 9,6 / 19,2                             | 720                    | 1,5                       | 2 (716)                 | 2,5 (704)               | 6                        |
| SUB 142 → 143                    | não (2)                                 | 10,7 / 21,3                            | 1 238                  | 1,25                      | 2 (1 233)               | 2,5 (497)               | 5                        |
| SUB 142 → 145 (atalho invisível) | não (3)                                 | 10,7 / 21,3                            | 876                    | 1,5                       | 2 (873)                 | 2,5 (328)               | 6                        |
| SUB 143 → 144 (final ruim)       | não (1)                                 | 7,5 / 15,1                             | 1 516                  | 1                         | 1,5 (1 497)             | 2 (1 468)               | 4                        |
| SUB 145 → 146                    | não (2)                                 | 10,7 / 21,3                            | 649                    | 1,5                       | 2 (646)                 | 2,5 (634)               | 6                        |
| SUB 146 → 147 (final bom)        | não (1)                                 | 7,5 / 15,1                             | 1 516                  | 1                         | 1,5 (1 497)             | 2 (1 468)               | 4                        |
| JANTAR 215 → 216                 | **sim** (825 de 1 040)                  | 26,7 / 53,3                            | 1 312                  | 4                         | 3 (1 401)               | 4 (1 013)               | 16                       |
| JANTAR 525 → 526                 | **sim** (517 de 1 040)                  | 13,3 / 26,7                            | 4 338                  | 1,75                      | 2 (4 326)               | 3 (3 132)               | 7                        |

- **SUB (ep3 141–146):** o corredor no gargalo tem 7,5–10,7 px de tela no Android e o dedo precisaria errar com σ ≤
  1–1,5 px (≈ 0,2–0,3 mm num celular comum) ao longo de 650–1 500 pt, com o próprio dedo cobrindo o corredor —
  na prática só o bot passa. No PC (mouse, corredor de 15–21 px) é o jogo do original. O labirinto do SUB é
  OPCIONAL: sem os alvos somem só os 6 slides do minigame (o fim do ep3 continua alcançável); 141–143 têm botão de sair
  (→ `ep3.s2730`), 145/146 saem por qualquer parede (→ 139) e pela pausa.
- **JANTAR:** o 215 tem corredor de 26,7 px (σ95 4 px — difícil, possível); o 525 (traçado de
  4 338 pt) tem 13,3 px e σ95 1,75 px. Os dois são **OBRIGATÓRIOS**: sem o 215 somem 825 dos 1 040
  slides alcançáveis do JANTAR (o fim do jogo incluído), sem o 525 somem 517. Com a regra e sem ajuda no toque, o JANTAR
  fica TRAVADO no celular — hoje (sem a regra) passa porque o toque direto no alvo passa.
- **Tolerância de toque** (`erodeWalls`, proposta medida e DESCARTADA): t = 3 pt leva o σ95 do SUB a 1,5–2 px; t = 6 pt
  a 2–2,5 px, mas já ABRE ATALHOS (paredes finas somem: o traçado do 142 → 143 cai de 1 238 para 497 pt, o do intestino de
  4 338 para 3 132 pt) — muda o labirinto e ainda não chega a um dedo.
- **O que resolve** (pedido 7 à G7): no TOQUE, o ponto do hover nos labirintos sai de um CURSOR desenhado pelo player (o
  "avatar arrastado" da DECISOES #8), ACIMA do dedo (o dedo não cobre o corredor) e movido de forma RELATIVA com ganho
  g < 1 (Δcursor = g × Δdedo; levantar o dedo não move o cursor, pôr de novo continua dele): a exigência sobre o dedo
  vira σ95 / g (g = 1/4 → SUB 4–6 px, intestino 7 px), com o cursor à vista para corrigir o rumo (o
  modelo acima é de malha aberta — o cursor visível só melhora). MEDIDO com um protótipo no runtime de verdade: subseção
  seguinte.

### Cursor de toque — protótipo medido no runtime (correção final W5)

A verificação da W5 pediu que o critério "arrastar desde a entrada passa" valesse para um DEDO, sobre o cursor
do pedido 7. A G7 ainda não respondeu, então a G5 mediu o pedido com um PROTÓTIPO no runtime de verdade
(`local/.cache/g5/cursor/edge-cursor.ts` → `cursor/out/cursor.json`, 15/10 02h52–03h10). O protótipo é o modelo de
`cursor.ts` escrito à mão num script de início da página: nos slides com `touch.startZone`, os eventos de ponteiro do
DEDO no palco são capturados e viram UM gesto sintético de toque no ponto do CURSOR. Ele não é código do jogo. O resto é o
jogo de verdade: o player construído às 00:58 (depois disso só mudaram módulos que não rodam nos labirintos), a regra
`hoverGoals` emulada na rede, o teste de toque, a varredura do pedido 4, a zona de início e a navegação. Android 800×360
`isMobile`/`hasTouch`, CPU 4×, toques reais (`Input.dispatchTouchEvent`), 1 evento do dedo a cada ~8 px.

O erro do dedo é o modelo de `tolerance.ts`: erro lateral suave de desvio σ em px de tela do DEDO, com correlação de 30
pt, pelo traçado do meio do corredor a partir do CENTRO da zona. Pelo cursor, o erro no ponto do hover é ganho × σ. Os
traços do dedo vêm de `fingerStrokes`: o dedo recomeça no centro da tela quando sairia da área útil (720×260 px). Cada
tentativa compara o RUNTIME (o alvo leva ao destino; a parede volta) com a PREVISÃO da grade para o MESMO trajeto
(`noisyTrace` + `traceVerdict`). Foram 4 tentativas por linha, com semente.

| Labirinto (alvo → destino)                 | Modo, ganho | σ do dedo (px) | Chegou ao alvo (runtime) | Previsão da grade (400 arrastos) | Runtime = previsão |
| ------------------------------------------ | ----------- | -------------- | ------------------------ | -------------------------------- | ------------------ |
| SUB 141 → 142                              | cursor, 1/4 | 2 / 4 / 6      | 4/4 · 4/4 · 4/4          | 100 · 100 · 98 %                 | 12/12              |
| SUB 146 → 147 (o mais estreito: 7,5 px)    | cursor, 1/4 | 2 / 4 / 6      | 4/4 · 4/4 · 2/4          | 100 · 95 · 51 %                  | 12/12              |
| JANTAR 215 → 216 (obrigatório)             | cursor, 1/4 | 2 / 4 / 6 / 10 | 4/4 · 4/4 · 4/4 · 4/4    | 100 · 100 · 100 · 100 %          | 16/16              |
| JANTAR 525 → 526 (obrigatório; 4 399 pt)   | cursor, 1/4 | 2 / 4 / 6      | 4/4 · 4/4 · 4/4          | 100 · 100 · 100 %                | 12/12              |
| SUB 146 → 147                              | cursor, 1/3 | 4              | 2/4                      | 69 %                             | 4/4                |
| JANTAR 525 → 526                           | cursor, 1/3 | 4              | 4/4                      | 100 %                            | 4/4                |
| SUB 146 → 147                              | cursor, 1/2 | 4              | 1/4                      | 10 %                             | 3/4                |
| JANTAR 525 → 526                           | cursor, 1/2 | 4              | 2/4                      | 95 %                             | 2/4                |
| SUB 141 → 142 (controle: hover no dedo)    | sem cursor  | 2              | 4/4                      | 80 %                             | 4/4                |
| JANTAR 525 → 526 (controle: hover no dedo) | sem cursor  | 2              | 4/4                      | 93 %                             | 3/4                |

- **Com ganho 1/4 o dedo passa com σ 4 px nos 4 labirintos medidos (16/16)**, incluindo os 2 OBRIGATÓRIOS do JANTAR
  (com σ 6 px também, 8/8) e a fase mais estreita do SUB. Sem cursor, o dedo precisa de σ ≤ 1–1,75 px (σ95 da tabela
  acima). A verificação mediu no runtime σ 2 px → 2/12 e σ 4 px → 0/12, com um traçado a 6 pt das paredes; o controle
  daqui, pelo meio do corredor, passou 8/8 com σ 2 px (previsão 80–93 %). A exigência sobre o dedo fica ~4× mais
  folgada, como o modelo previa (σ95 / ganho).
- **O runtime confirma a régua:** com ganho 1/4 e 1/3, os 60 de 60 resultados batem com a previsão da grade. As 4
  divergências (72/76 no total) estão onde o evento do dedo anda MAIS no ponto do hover: ganho 1/2 e o controle sem
  cursor, com 6 e 12 pt entre eventos. Ali o runtime testa a CORDA entre os eventos e a grade testa o trajeto a cada 1
  pt, então o resultado de quem raspa a parede muda. Com o cursor a 1/4 são 3 pt por evento.
- **Ganho recomendado: 1/4.** Com 1/3, a fase 146 → 147 já falha com σ 4 px (2/4; previsão 69 %); com 1/2, 1/4
  (previsão 10 %). O custo são os TRAÇOS do dedo, que levanta e recomeça como num touchpad (`fingerStrokes`, área útil
  de 720×260 px):

  | Labirinto                    | Trajeto do cursor (pt) | Ganho 1/4: traços (dedo, px) | 1/3        | 1/2        |
  | ---------------------------- | ---------------------- | ---------------------------- | ---------- | ---------- |
  | SUB 141 → 142                | 738                    | 7 (1 965)                    | 6 (1 474)  | 4 (982)    |
  | SUB 142 → 143                | 1 261                  | 14 (3 352)                   | 8 (2 513)  | 5 (1 672)  |
  | SUB 142 → 145 (atalho)       | 898                    | 9 (2 388)                    | 5 (1 790)  | 3 (1 191)  |
  | SUB 143 → 144                | 1 534                  | 16 (4 083)                   | 10 (3 060) | 5 (2 037)  |
  | SUB 145 → 146                | 671                    | 6 (1 784)                    | 5 (1 338)  | 3 (890)    |
  | SUB 146 → 147                | 1 534                  | 16 (4 083)                   | 10 (3 060) | 5 (2 037)  |
  | JANTAR 215 → 216             | 1 362                  | 12 (3 624)                   | 8 (2 718)  | 6 (1 811)  |
  | JANTAR 525 → 526 (intestino) | 4 399                  | 46 (11 723)                  | 35 (8 791) | 21 (5 857) |

  O intestino com 46 traços é longo. Se o Erick achar demais, a saída usual dos touchpads é ACELERAÇÃO (ganho 1/4 com
  o dedo lento, até 1/2 com o dedo rápido nos trechos largos); a G5 mede a proposta com o mesmo roteiro.

- **Controles com o cursor ligado:** tocar direto no centro do alvo não faz nada em 8/8 alvos (7 labirintos), e o
  cursor fica parado no centro da zona. A reta do dedo na direção zona → alvo leva o cursor à PAREDE, que volta, em 4/4.
  A zona de início deixa de ser alvo do dedo: todo arrasto começa com o dedo no centro da TELA, fora da zona de 25 px
  do SUB.
- **Erros:** os `errors()` do jogo e o console ficaram vazios nas 76 tentativas e nos 12 controles. O roteiro não teve
  nenhuma falha. A 1ª rodada (02h50) caiu por um `ECONNRESET` da prévia da CLI na reescrita da rede (máquina disputada).
  A reescrita agora tenta de novo, e a rodada inteira foi refeita.
- **Limites do protótipo** (o que a G7 decide na implementação): o toque sem arrasto não é repassado como clique, então
  os botões de sair não funcionam no protótipo, e o pedido 7 diz que devem funcionar. O desenho do cursor é um círculo de
  44 px com o ponto de teste marcado. A velocidade do dedo é a do roteiro (~8 px por evento), não a de uma pessoa. O
  teste no Android de verdade fica para o Erick (PLANO §G8).

### Para a G8 (contrato com o perfil)

1. **`hoverGoals`** — chave nova de `SlideParams` (`importer/src/actions/params.ts` + `shape-rules.ts`, ao lado de
   `touchStartZone`/`dropClick`): `hoverGoals?: string[]` = regex de NOME (objetos em qualquer nível); em cada objeto
   que casar, o `on.click` vira `on.hover` (acrescentado ao hover que existir) com `on.hoverTouch: 'drag'` e o `click`
   sai (o objeto não vira `ui` por ele). Regex sem objeto → aviso (`action.badParameter`). Referência: `asHoverGoal` (8
   linhas). Valores:
   - `subteste.json`, `params.slides.ep3`: `141: ["^Elipse 31$"]`, `142: ["^Elipse 52$", "^Elipse 60$"]`,
     `143: ["^Elipse 82$"]`, `145: ["^Elipse 52$"]`, `146: ["^Elipse 86$"]` (junto do `touchStartZone` que já está);
   - `generic.json`, `params.slides.cap1` (JANTAR): `215: ["^Seta para a direita 9$"]`, `525: ["^Imagem 39$"]`.

   **Quando: JUNTO com o pedido 7 da G7** (cursor de toque). Sozinha, a regra conserta o PC e o "toque direto", mas
   deixa o celular sem caminho humano: o SUB (opcional) vira só-bot e o JANTAR (obrigatório) TRAVA. Não adiantar em NENHUM
   dos dois jogos (correção final W5: o SUB com a regra e sem o cursor fica pior que hoje, só-bot no celular). Teste `logic-*` sugerido: nenhum slide com `touch.startZone` e hover que navega
   tem objeto com CLIQUE que navega alcançável da zona (o `hovermaze-real` faz isso com o render). Depois de reimportar,
   `hovermaze-real` continua verde sem mudar (o "antes" passa a ser "já com a regra").

2. **Casa assombrada (bug do modo história):** é o pedido "Ações a MOVER para o `onWin`" da seção G1 — o `hide`
   `{identity}` do overlay `Assassinar` também no `challenge.onWin` dos slides de batalha (ep1 245 `ep1:238`, 260
   `ep1:252` com o destino s517, 267 `ep1:Next`; e, fora da casa, 180/s436 `ep1:A12`), antes da navegação. Vale para o
   cartão ("Vencer"/"Pular" — `onSkip` ausente = `onWin`) e para o módulo `battle`. Conferência: `hovermaze-conferencia`
   "VENCER a batalha… esconde o inimigo" deixa de ser PULADO e passa.
3. **Reimportar o SUB** traz os patches da G5 que a G7 já pôs na pasta (pedido 3): conferir no Edge sem `--fix`
   (`edge4.ts alternar,pc both`): `Alterno` azul ↔ branco com a pista, menu iniciar 0 → 9 → 0.
4. **Playthrough da série (passo 3):** com a regra, o labirinto não se passa mais por CLIQUE — o `FlowBot` do player não
   planeja por hover (`EXCLUDED_SITES`; a G7 decidiu não fazer o pedido 5 e pediu ao arquiteto exportar o planejador
   da G5). O labirinto do ep3 é um DESVIO (o caminho principal não passa por ele); o do JANTAR, não. Atravesse ARRASTANDO
   (o roteiro da G5: `scanMaze` + `planPath` + `dragPath` de `local/.cache/g5/edge4.ts`, Android e PC — com a espera do
   fantasma do 143; depois do pedido 7, pelo cursor) ou entre por `?slide=` depois do labirinto (registrar qual).
5. Nada para os teclados, o PC e os links mortos (os dados já batem com o VBA).

### Números medidos (G5)

- **Testes** (`npm run gate -- modules --paths packages/modules/src/hovermaze packages/modules/test/hovermaze*`):
  `hovermaze.test.ts` 23 (sintéticos; +4 na correção final: o cursor de toque — ganho, descer/levantar sem mover,
  continuidade, palco —, os traços do dedo que o reproduzem, `noisyTrace` com o mesmo sorteio de `noisyDrag` e o ganho
  que divide a exigência), `hovermaze-real.test.ts` 8 (inventário + os 7 labirintos com o render em happy-dom;
  tempo-limite 180 s por teste) e `hovermaze-conferencia.test.ts` 6 (1 PULADO até a G8: "VENCER esconde o inimigo"),
  total de 37. Portão da tarefa VERDE na correção final (15/10 03:14: typecheck do pacote ok, 25 arquivos / 307 testes
  e 1 pulado em 25 s, prettier ok nos arquivos da G5). O `src/hovermaze/index.ts` deixou de reexportar o bot e a régua
  (achado da verificação): os testes e roteiros importam `bot.ts`/`tolerance.ts`/`cursor.ts`/`config.ts` direto.
  Na consolidação, a conferência deixou de ter um texto do jogo escrito no teste (o aviso de "já completou" da porta
  agora é LIDO do VBA e comparado com a ação importada — CLAUDE.md #3), e dois comentários deixaram de citar o título do
  labirinto.
- **Inventário (slides reais):** os slides com zona de início + paredes de hover nos 3 jogos são EXATAMENTE os 7 da
  lista (SUB ep3 141, 142, 143, 145, 146; JANTAR 215, 525; Salve: nenhum). Nos 7, os alvos `hoverGoals` são TODOS e SÓ
  os botões de navegação alcançáveis desde a zona (os de sair ficam de fora); sem a regra, um TOQUE direto no centro do
  alvo acerta o alvo (o defeito); com ela, o toque direto não tem clique e o centro do alvo está fora da zona; o traçado
  do bot (grade de 6–8 pt, retas a 1 pt) vai da zona ao alvo sem encostar em parede e o alvo navega para o MESMO destino
  do clique original; 16 retas desde o início encostam em parede (≥ 4 por labirinto) que volta (destino ≠ dos alvos).
- **Obrigatório? (`r2/mandatory.ts`, grafo do `verify` sem as arestas dos alvos):** SUB 2 421 slides alcançáveis → sem
  os 6 alvos somem 6 (só os do minigame; o último slide continua alcançável; o labirinto só é alcançado pelo 140);
  JANTAR 1 040 → sem o 215 somem 825 (o fim do jogo incluído), sem o 525 somem 517.
- **Varredura de grupos mostrados com filhos ocultos** (3 jogos): 2 — `ep1.s803/4` `cod2` (2/2 filhos) e `ep3.s2730/32`
  `Virus` (9/9); Salve e JANTAR: 0.
- **Edge W5** (15/10 00:58–01:40, `local/.cache/g5/final4.sh` → `out4/`; player CONSTRUÍDO da fonte atual às 00:58 —
  já com a varredura refinada da G7 de 22:39 —, `/game/*` ao vivo pela prévia da CLI; Android 800×360
  `isMobile`/`hasTouch`, CPU 4×, toques reais — `touchscreen` e arrasto por `Input.dispatchTouchEvent`; PC 1280×720 com
  mouse/teclado; a máquina com 23 Edge e 23 Node de outros agentes). "Com a regra" = pedidos 1–2 emulados na rede e os
  patches OFICIAIS da pasta do projeto aplicados na rede (`--fix`); "hoje" = os dados como estão:
  - **Labirinto, toque direto no alvo** (Android): hoje **6/6 passam** (o defeito); com a regra **0/6** (+ 2/2 no
    JANTAR) — o toque não faz nada. No PC, o `mouse.click` do roteiro "teletransporta" o cursor de fora do palco até o
    alvo (1 evento) e passa 6/6 — sem zona de início no mouse, "como antes" (PLANO §G5).
  - **Labirinto, arrasto desde a zona pelo traçado do bot** (com a regra): **8/8 na 1ª tentativa nos dois aparelhos** (6
    alvos do SUB + 2 do JANTAR; o 143 com 2 esperas pelo fantasma). Traçados SUB 608–1 423 pt, JANTAR 830 e 4 106 pt;
    arrasto Android 3,9–21,3 s, PC 2,7–31,4 s (4 pt por evento); quadros p95 Android (CPU 4×) 16,8–17,4 ms, PC
    16,8–17,1 ms.
  - **Labirinto, parede:** 8 retas desde o início do traçado × 7 labirintos × 2 aparelhos = **111/112** voltaram (SUB →
    139, JANTAR 215 → 214, 525 → 523). A que faltou (Android, 525, reta para a esquerda) não trocou de slide na janela
    de 2,5 s do roteiro; repetida à parte (`r2/ray525.ts`, 3 rodadas × 8 retas, janela de 8 s): **24/24** voltaram, a
    mesma reta em ≤ 1,1 s — não reproduziu (carga da máquina).
  - **Peteleco** (com a regra; o dedo/mouse sai da zona e chega ao CENTRO do alvo em 1 ou 4 eventos): **0/12 no Android
    e 0/12 no PC** — todos voltam ao 139 (era 8/12 antes da varredura da G7).
  - **Labirinto de ponta a ponta** (título 139 → "Jogar" → 140 → 141 → 142 → 143 → 144 FINAL RUIM; de novo 141 → 142
    pelo atalho invisível → 145 → 146 → 147 FINAL BOM): Android e PC, **os 2 finais alcançados**, tudo na 1ª tentativa
    (o 143 com 2 esperas pelo fantasma), 0 erros.
  - **Teclado do ep1 547** (código LIDO do VBA no roteiro): Android e PC → 548 (Android 2,4 s; PC 1,7 s); 14 toques
    errados → fica no 547 com 13 caracteres; "Limpar" → 0; tecla de 72 pt = 48 px no Android 800×360 (96 px no PC).
  - **Dica que alterna** (pixel do PREENCHIMENTO do `Alterno` pela captura, 3 toques): hoje a cor fica `#0b3faf` nos 4
    estados e a pista (`cod2`) nunca aparece; com os patches oficiais: `#0b3faf` → `#ffffff` → `#0b3faf` → `#ffffff` e
    os filhos do `cod2` aparecem/somem junto (Android e PC). Interruptor 101×134 px no Android.
  - **Casa assombrada** (bot do player pelo grafo do `verify`, vencendo cada batalha pelo cartão do modo história): hoje
    → as 3 batalhas vencidas (245/260/267), o 268 NÃO leva ao 269, `Dinheiro` 0 → 150, `CasaAbandonada` false — a casa
    nunca termina (Android e PC); com a regra do `onWin`: 268 → 269 → … → 283 → 185, `Dinheiro` 0 → 350 (150 das
    batalhas + 200), `CasaAbandonada` true, e a porta tocada de novo mostra o aviso do VBA e não entra (Android e PC, 0
    passos forçados).
  - **PC do ep3** (Android e PC, bot + toques): menu iniciar `GW` → filhos visíveis do `Virus` hoje 0 → 0 → 0 (abre
    VAZIO), com o patch 0 → 9 → 0; Jasmin → a mensagem do VBA (modal) e fecha; os 3 teclados embaralhados, a pesquisa
    certa e a errada (fica, com a mensagem do VBA), a senha errada (fica) e a certa (129 → 175), a conversa e a
    saída 175 → 179: **13/13 trechos nos dois aparelhos, 0 passos forçados**. No Android o campo de texto abre a folha de
    entrada do player (G7).
  - **Erros — regra de contagem da G5** (achado da verificação): o critério "0 erros" conta as entradas de `errors()`
    do jogo que NÃO começam com `warn:` (o runtime grava `error: …` e `warn: …` na mesma lista) e as mensagens `error`
    do console. Os `warn:` são listados à parte, com o texto; só o aviso de pré-carga "imagens/fontes não ficaram
    prontas em N ms" (tempo, sem efeito no jogo) é aceito sem investigar. Nesta rodada: 0 erros de console; `errors()`
    vazio em todas as rodadas, salvo 2 avisos `warn:` de pré-carga no teclado do Android (máquina disputada). O teclado
    foi REPETIDO na correção final (15/10 03:11, `edge4.ts keypad both` → `out4/keypad-both.json`): → 548 nos dois
    (Android 1,9 s; PC 1,4 s), 14 toques errados → 13 caracteres, "Limpar" → 0, `errors()` e console VAZIOS nos dois.
    O protótipo do cursor (76 arrastos + 12 controles) também ficou com `errors()` e console vazios.
  - **Precisão do dedo** (`r2/human4.ts`): a tabela da subseção acima — idêntica à da rodada de 14/10 23h (mesma
    semente, mesma grade).
- **Rodadas anteriores** (14/10 01h–05h, 19h e 22h–23h; `out/`, `out2/`, `out3/`): os mesmos resultados; a diferença
  é o peteleco (8/12 antes da varredura da G7, 0/12 depois) e a parede (112/112 em todas).

## Pedidos

### G1 — pedidos

1. **[W6: ATENDIDO — perfil da G8 (`moduleControlled.battle`, casa assombrada no `onWin`, `module: deck`); batalha `ready` pelo arquiteto em 16/10 depois do remendo dos testes do player (pedido 1 da G8)]** **G8 (bloqueante para a batalha `ready`):** o bloco "Para a G8" da seção G1 — tirar os cliques do
   `Vitória` e do `5`/`4`, MOVER os efeitos do pegador do `Vitória` para o `onWin` (casa assombrada: `hide` +
   destino, inclusive s507 → s517), normalizar `IniMagem.colorOps` e `HP.stretchInsets` nos 17 slides de batalha, e
   `module: deck` nos 3 `pauseSlide` (com os botões do módulo MANTENDO o `unsupported`). Contorno da G1 até lá: a
   batalha fica `beta` (o jogador publicado segue com o cartão — medido) e o Edge roda com esse passo EMULADO no
   navegador (`local/.cache/g1/edge.ts`, remendo das respostas `/game/chapters/**`), medindo também o perfil de hoje
   (`raw`). Depois do passo: rodar `raw` sem a emulação (aceitação: vitória com `Dinheiro` 0 → 50), junto com a G1,
   e trocar o status. Conferido em 14/10 06h, às 15h, na W5 (20h) e na correção final da W5 (21:10): ainda não
   aplicado (perfil de 12/10, projetos de 13/10).
2. **[ATENDIDO na W5: o teste usa o esqueleto do registro, independe do status da batalha]** **Arquiteto — `player/test/modules.test.ts` está VERMELHO hoje** (conferido 13/10 19:32, 14/10 00:21, 05:13, 06:16, 15:05, 20:03 na W5 e 21:21 na correção final: 1 de 3 — o portão GLOBAL não fica verde até isso): o 2º teste
   espera "Não implementado" no erro, e a batalha implementada falha no slide do fixture com "battle: falta
   params.enemy" — o resto do teste passa (erro registrado + PULAR + recompensa + destino). O 1º espera
   `status !== 'ready'` da batalha (vale hoje; trava o `ready` depois do pedido 1). Sugestão: módulo sintético
   (`deps.modules`) que lança `NotImplementedError`, ou `toMatch(/Não implementado|falta params\.enemy/)` e o status
   lido do registro. Contorno: nenhum (o arquivo é do arquiteto).
3. **Arquiteto — kit/API:** `setClip`/`createBar(anchor)` recortam no referencial do OBJETO; num objeto espelhado
   (`flipH`/`flipV`) o lado parado na tela é o oposto. Sugestão: `ObjectApi.flipH/flipV` (somente leitura) ou o
   `createBar` em coordenadas de tela. Contorno: `battle.config.hpAnchor: 'right'` (o `HP` do SUB é espelhado).
4. **Arquiteto — API (observação):** um objeto cuja timeline terminou numa SAÍDA fica oculto mesmo com
   `visible = true` pelo módulo, até o módulo escrever pose/opacidade (o `setVisual` dele tira o estado da
   timeline). A batalha depende disso (cartas da mesa); documentar no CONTRACT do runtime ou dar um
   `ObjectApi.show()` que tire o estado da timeline. Medido no Edge.
5. **Arquiteto — API/kit (toque):** `input.tapped(obj)`/`tappedFirst` usam a caixa EXATA do objeto; o player amplia
   os alvos com AÇÃO até 44 px (`minTouchPx`, convertido pela escala REAL da tela). Os botões da pausa do SUB têm 32
   pt (21 px a 800×360) e os ⏴/"Sim"/"Cancelar" 15–28 px. O módulo não sabe a escala da tela nem qual objeto o player
   escolheu para o toque. Pedido: o `TapSample` trazer o objeto que o hit-test do player escolheu (com a ampliação),
   ou `tapped(obj)` já com a ampliação do player — aí some a lista de concorrentes e o mínimo vira o do player em
   qualquer tela. Contorno (rodada de 14/10): `battle/touch.ts` — `tappedNearest` com a MESMA regra, mínimo de 44 px
   na tela de referência 800×360 (`minTargetPt`: 66 pt) e os botões do player como concorrentes (testado no falso,
   medido no Edge — números da G1).
6. **[ATENDIDO na W5: remendo aplicado + 2 testes em `dom-modules`; o `createResumeGuard` pode sair]** **Arquiteto — runtime (`game-runtime.ts#frame`, trecho de módulo; vale para TODO módulo de slide que lê
   toques — `maze`, `heli`, `bird`, `surgery`…):** no quadro em que a pausa FECHA pelo toque no ⏵ do `pauseSlide`, o
   módulo do slide recebe o `tick` (com `dt` > 0 e o relógio do jogo parado) com a MESMA entrada do quadro — o toque
   que fechou a pausa aparece em `ctx.input.taps()`/`tapped()` (e o `pointer()` no lugar do ⏵). Medido no Edge (W5,
   14/10 20h, `local/.cache/g1/edge.ts ovpause` antes da correção da G1): pausa sobre o overlay de vitória → ⏵ → a
   luta terminava sozinha (`Dinheiro` 0 → 50 sem o toque no overlay), Android e PC. Sugestão: guardar
   `pausedAtStart = this.isPaused` antes do `processInput()` e não chamar o `tick` do módulo do slide nesse quadro
   (ou chamar sem a entrada), como o relógio do jogo já faz; um teste em `runtime/test/dom-modules.test.ts`.
   Contorno da G1: `battle/touch.ts#createResumeGuard` (pula o quadro em que o `tick` recebe `dt` > 0 com
   `ctx.elapsed()` parado) — cobre a pausa aberta pelo ❚❚ do player (o caminho do celular), NÃO a aberta por tecla
   (Esc/P: o `frame` avança o relógio do jogo, o `processInput` pausa e o módulo não é chamado nesse quadro; o quadro
   do ⏵ depois parece comum — medido no PC: Esc + clique no ⏵ ainda termina a vitória). Some quando o runtime
   corrigir (pode ir para o kit se outras tarefas precisarem antes).
   **Remendo PRONTO e testado** (correção final da W5, 14/10 21h, numa CÓPIA privada do pacote `runtime` — nada do
   arquiteto foi editado): `local/.cache/g1/w5final/pedido6-game-runtime.diff` (no `frame`, além do comentário:
   `const pausedAtStart = this.isPaused;` antes do `processInput()` e `&& !pausedAtStart` no `tick` do módulo do
   slide) + o teste `local/.cache/g1/w5final/pedido6-dom-resume-tap.test.ts` (para juntar ao `dom-modules.test.ts`:
   módulo do slide contando `taps()`, `pauseSlide` com o ⏵ `resume`; pausa pelo `game.pause()` = ❚❚ e pela ação
   `pause` = Esc/P; clique no ⏵ → nenhum toque no módulo; o toque seguinte → 1). Sem o remendo os 2 casos ficam
   VERMELHOS (o toque do ⏵ chega ao módulo — o mesmo vazamento do Edge); com ele, verdes, e o pacote inteiro da
   cópia passa (12 arquivos: 167 testes + 2 `skip`, `pedido6-runtime-tests.log`). Por que não no módulo: na pausa
   por tecla, o único sinal que o módulo vê é o `dt` do quadro do ⏵ diferente do `dt` do quadro em que a tecla
   pausou — com o `performance.now()` do Edge arredondado a 100 µs, quadros seguidos têm o mesmo `dt` com
   frequência, então pegaria só parte dos casos e erraria em quadros longos (> `maxDtSeconds`) da sobreposição.

### G2 — pedidos

1. ~~**Arquiteto (API):** `ObjectApi` com a MOLDURA girada~~ — **retirado no W5**: o `!` girado do 827 foi
   resolvido sem API nova (`params.ignore` + a escada de degraus `!` que o autor já desenhou; medido). A moldura
   girada continua útil a um jogo novo feito no editor com caminho diagonal SEM escada, mas não trava nada.
2. **[ATENDIDO na W5: `toContain`]** **Arquiteto (teste):** `test/registry.test.ts:92` fixa as opções do maze em `['encounters']`. Para a pergunta
   aberta 3 do PLANO ("seguir o mouse" nas Configurações), a G2 quer acrescentar a opção `{ key: 'mouseFollow',
   label: 'Labirinto no PC: seguir o mouse sem segurar o botão', on: true }` — pede trocar a asserção para
   `['encounters', 'mouseFollow']` (ou `toContain`). Contorno: `config.mouseFollow` já funciona (perfil/prefs),
   sem interruptor.
3. **[W6: ATENDIDO — `applyMazeStructure` da G8; `maze` `ready`]** **G8 (bloqueante para o `ready`):** a estrutura do bloco "Para a G8" acima (salas, setas, entrada, variáveis,
   config, música e — W5 — o `params.ignore` do `!` girado da 827). Referência executável:
   `local/.cache/G2/structure.ts` (grava a cópia, mede o verificador e roda a MESMA auditoria do teste, agora
   completa: 0 problemas nas 20 salas). Depois de reimportar: `npx vitest run --project
   modules packages/modules/test/maze-real.test.ts` — o teste "contrato com o perfil" passa a exigir 0 problemas
   assim que uma sala tiver `Slide.module` (hoje registra "estrutura da G8 ainda não importada"), já com as
   variáveis declaradas, o cartão de reserva, a entrada da rede, as setas da prisão, o `ignore` e (correção final)
   o `setVar maze_return = []` na prévia e em cada seta — e `node
   local/.cache/G2/edge.ts --real` (os 14 cenários no projeto importado: rede e prisão no Android e no PC, "menos
   encontros" pelo perfil e pelas Configurações, quadros, teclado e, do W5, a 827 no Android e no PC, salvar →
   página nova → carregar, e "menos encontros" com o encontro fixo; da correção final, o 2º dedo e o ponto de volta
   velho). Contorno até lá: o Edge roda na cópia.
   (Pedidos 2–3 conferidos de novo em 14/10 05:40, 15:05, 18:45, 22:29 e 15/10 00:55 e 02:17: ainda abertos — `registry.test.ts` de 13/10
   07:17, perfil de 12/10 19:43, `project.json` de 13/10 03:12, sem `local/F2_STATUS.md`.)
4. **[W6: ATENDIDO pela G8 — `maze` `ready`]** **Arquiteto dos minigames (se a G2 já tiver encerrado quando a G8 reimportar):** com os dois do item 3 verdes,
   trocar `status: 'beta'` → `'ready'` em `src/maze/index.ts` (única mudança; o player publicado passa a rodar o
   labirinto) e registrar aqui. Nota para o playthrough da G8 (passo 3), como no Heli: com `ready`, as salas não
   mostram mais o cartão; `devWinModule()` numa sala = a SAÍDA (`onWin`: no ep1, direto ao 839 — pula a rede
   inteira, como o PULAR; no ep2, a porta da sala sorteada).
5. **[W5: pergunta 7 ao Erick no PLANO_F2 §4]** **Arquiteto / Erick (W5 — decisão a registrar; a G2 não edita `docs/DECISOES.md`):** acrescentar às "decisões
   menores" a "Decisão W5" acima: "Menos encontros no labirinto" reduz só os encontros ALEATÓRIOS (a prisão do ep2,
   escopo da #18d); os FIXOS da rede do ep1 continuam (cada vitória dá `Dinheiro`, que atravessa a série). Se o
   Erick preferir que a opção também derrube os fixos, é uma linha em `rules.armChance` (tirar a condição
   `base < 1`) + os testes "não tira o encontro FIXO"/"só reduz o ALEATÓRIO". Contorno: a decisão vale pelo código,
   pelo texto de ajuda da opção e por esta seção.
6. **[W6: ATENDIDO pela G7b — opção (b), 2º dedo convidado nos slides de módulo; runtime/CONTRACT, seção G7b]** **Arquiteto (`kit/input.ts#createDrag`, API `InputApi.pointer`) e G7 (`runtime/src/dom/browser.ts#onPointerDown`)
   — 2º dedo durante o arrasto (correção final; o mesmo caso do pedido 7 da G4):** o runtime troca o gesto para o
   dedo mais novo e manda `pointer down` sem `up` do anterior; `createDrag` não vê a troca (`p.down && !wasDown` é
   falso) e o `InputState` guarda UMA amostra por quadro (um `up`+`down` no mesmo quadro some). Pedido — tratar a
   troca de dedo como toque NOVO: (a) `pointer()` expõe o id do ponteiro (ou um contador de gesto) e `createDrag`
   encerra o arrasto quando ele muda, exigindo a zona de pegar; ou (b) o runtime não passa o gesto a um 2º dedo
   enquanto o 1º arrasta num slide de módulo (menos para tocar em botões — o ❚❚ continua), devolvendo-o só quando o
   1º sai. Caso de teste: 2º dedo durante o arrasto, perto ou longe, não move nem reinicia o avatar. Contorno na G2
   (feito, medido): `config.touchJumpPt` — salto > 60 pt num quadro = outro dedo (o avatar fica; recomeça num toque
   novo). Fica descoberto só o 2º dedo a menos de 60 pt do 1º. Com (a) ou (b), o contorno pode ficar (inofensivo) ou
   sair. Nota para quem medir no Edge: no CDP, `Input.dispatchTouchEvent` `touchEnd` lista os pontos que SAEM (medido:
   `touchEnd [id 1]` soltou o 1º dedo) — o `upOnly` do cenário `copy-twofinger` da verificação independente levantava
   o dedo errado; `edge.ts#android-twofinger` solta o 2º com `touchEnd [id 2]`.

### G4 — pedidos

1. **Arquiteto (API) — ordem de desenho:** as cópias (`clone`) entram no FIM do pai, por cima de tudo; o VBA trazia
   o placar `Pontos` para a frente a cada par e o overlay `4` na morte (`ZOrder msoBringToFront`). Hoje, no Bird,
   cada par cobre o placar por ~0,64 s (≈ 28 % do tempo; o placar também é o botão de pausa) e, na morte, os canos
   ficam por cima do texto "VOCÊ MORREU". Pedido: `ObjectApi.toFront()` (desfeito na limpeza) ou
   `clone({ below: obj })`. Contorno: canos com opacidade 0,3 na morte (o texto aparece através deles;
   `deathPipeOpacity`). O Heli (G3) tem o mesmo caso.
2. **[W6: ATENDIDO pela G8]** **G8:** o bloco "Para a G8" da seção G4 — `dropClick` do `4` no ep2 573 e `input.bindings.boost` (Shift); e
   NÃO tirar o `pause` do `Pontos` (é o botão de pausa). Contorno até lá: o toque no `4` navega pela ação do slide
   para o mesmo game over (medido); sem a ligação, o PC joga sem acelerador. Reforço medido na revisão da G4
   (`local/.cache/review-G4`, 13/10 21h): com o dedo PARADO na tela até morrer, SOLTAR conta como toque (o runtime
   trata soltar sem arrastar como toque) e cai no `4` → game over na hora, sem a tela de morte; com a cópia da G8
   (`4` sem ação), soltar não navega e o toque seguinte → `go.lose()` em 892 ms. **Ainda pendente na W5** (14/10
   22h30: o perfil `subteste.json` não tem o `dropClick` do `4` nem a ligação `boost`): é o limite 3 da seção G4.
3. **G7 (player, nota — igual ao pedido 2 da G3):** o FlowBot (`player/test/support/bot.ts`) espera o cartão
   (`[data-nv-action="skip"]`) nas arestas `challenge.*`; com o Bird `ready`, um percurso pelo ep2 573 sem `?dev=1`
   não acha cartão. Hoje nenhum teste do player passa pelo 573 (o `e2e-real` joga o ep3) — morde só o percurso da
   série (G8 passo 3): usar a preferência "Pular minigames", `devWinModule()` ou o `play()` do bloco "Para a G8".
4. ~~**Arquiteto/G7 (observação para medir de novo com a máquina livre):** o p95 de quadro do Bird no Android 4×
   ficou em 2 vsyncs (33,1–33,5 ms) em 7 de 9 partidas das 19h50–20h40.~~ — RE-MEDIDO (14/10, `perf.ts`, linha de
   base na mesma página): com a máquina mais livre, Bird p95 17,2–17,4 ms × 572 parado 16,9–17,0; carregada, até o
   572 PARADO vai a 33,6–39,9. O custo é da carga, não do módulo (~0,9 ms reais de thread principal por quadro);
   `will-change` nas cópias continua inconclusivo — nada a pedir. Fica só a nota: medir quadro nesta máquina exige a
   linha de base na mesma página.
5. **[ATENDIDO na W5: um `expect` no fim + 30 s]** **Arquiteto (teste — portão do pacote):** no portão das 20h40 os 2 testes de `test/kit-core.test.ts` "sorteios"
   (`uniformInt`, `vbaRandomInt`) estouraram os 5 s padrão (6,7 s e 5,7 s) com a máquina cheia; sozinhos passam em
   1,4 s e 2,9 s. Sugestão: tempo explícito nesses dois (como fiz no `bird-real`) ou menos sorteios. Contorno: nenhum
   (o arquivo é do arquiteto); todos os `bird*` passaram no mesmo portão. (14/10 0h44: o pacote inteiro passou —
   25 arquivos, 259 testes — então é intermitente, de carga.) Repetiu no portão da W5 (14/10 22h31: 5,9 s e 5,6 s).
6. **[W6: (b) ATENDIDO pela G7b — ❚❚ some com o mouse num minigame rodando; (a) continua ADIADO]** **Arquiteto (API) e G7 (player) — pausa com o MOUSE (limite 1 da seção G4):** (a) um sinal de "a pausa fechou"
   para o módulo (`ctx.resumed()` verdadeiro no 1º quadro depois da pausa, ou um `onResume`): hoje o Bird a deduz
   de Esc/P apertado ou do `dt` 0 (o runtime zera `lastFrameAt` no `resume`), e o clique no ⏵ só se distingue de um
   clique comum no quadro SEGUINTE (o do `dt` 0) — funciona, mas é contrato implícito e custa um quadro sem seguir
   o cursor a cada clique (decisão 7 da seção G4); (b) no MOUSE, o ❚❚ por cima do palco fica no caminho de um módulo em que o cursor É o avatar: levar o
   mouse até ele arrasta o submarino até o alto (Edge: 2/2 mortes com um cano passando). Sugestão: uma opção do
   módulo (ex.: `ctx.ui.pauseButton('touch')`) para o player não mostrar o ❚❚ por cima do palco quando o ponteiro é
   mouse (Esc e o `Pontos` do slide continuam), ou o ❚❚ só na faixa lateral. Contorno: aviso "Esc pausa sem mexer o
   submarino" no começo e a ESPERA na volta (o cursor no ⏵/❚❚ não teletransporta o submarino).
7. **[W6: ATENDIDO pela G7b]** **G7/arquiteto (runtime `dom/browser.ts`) — 2º dedo (limite 2 da seção G4):** o `onPointerDown` troca o gesto
   pelo ponteiro novo e o `onPointerMove` ignora os outros; num módulo de arrasto, um 2º dedo ACIDENTAL fora de um
   botão toma o controle e, quando sai, o 1º dedo (ainda na tela) não guia mais até ser solto. Pedido: com um gesto
   de arrasto ativo num slide de módulo, ignorar o 2º ponteiro (menos para TOCAR em botões/objetos com ação — o
   `Pontos` e o ❚❚ precisam continuar pausando, como hoje) ou devolver o gesto ao dedo que ficou quando o 2º sai.
   Contorno: nenhum no módulo (ele só vê um ponteiro).

### G3 — pedidos

1. **[W6: ATENDIDO pela G8]** **G8 (perfil, ep1 470):** o bloco "Para a G8" da seção G3 — tirar o clique do overlay `5`; `Explo` sem o
   `alpha: 0` e com `hidden: true`; (opcional) "90s" e o Heli no lugar no fundo do cartão. Contorno: nenhum preciso
   para jogar (o `5` leva ao mesmo game over; sem a explosão o acerto só some com a velha). **Em aberto** (14/10 06h,
   conferido de novo às 18h, na consolidação W5 às 22:50 e na retomada de 15/10 01h: o projeto importado não muda
   desde 13/10 03:12; o `subteste.json` desde 12/10 19:43; em ep1.s726, `Explo.fill.alpha` = 0 e
   `5.on.click` = `gameOver` → s392; o `heli-real` ainda vê o clique próprio do `5` igual ao `onLose`).
   **Correção final W5 (15/10 01h50):** igual — `Explo.fill.image.alpha` = 0 e `5.on.click` = [`gameOver` → s392] em
   ep1.s726. O verificador da W5 mediu no Edge, sem `?dev`: toque no palco aos 151 ms da morte (Android 4×) e clique
   aos 65 ms (PC) → s392; tocar no "Continuar" aos 178 ms NÃO pula (esse é do módulo); a explosão não aparece num
   abate com a `Explo` visível pelo estilo (`local/.cache/verify-G3/out/0133-keys-explosion.png`). Ou seja: a guarda
   de 0,5 s no palco e a explosão estão **resolvidas no módulo, pendentes no jogo publicado** até este passo. A G3
   não tem contorno (a API não expõe o alfa do preenchimento; a navegação do `5` é do perfil).
   O efeito hoje e depois, medido no Edge (14/10 06h,
   `local/.cache/G3-heli/g8-probe.ts`, player do fonte atual sem `?dev`; o passo 2 SIMULADO só na resposta do JSON do
   capítulo do roteiro — o projeto não foi tocado): **hoje** a imagem da `Explo` tem opacidade 0 (o acerto não mostra
   nada) e um toque no palco 53 ms depois da morte cai no clique PRÓPRIO do `5` — a navegação começa em 148 ms e a tela
   de morte some (a guarda de 0,5 s do módulo não tem como valer); **com o passo 2**, a explosão aparece (imagem com
   opacidade 1, ~19 quadros ≈ 1/3 s; Android 800×360 e PC) e toque/clique no palco aos 18–36 ms, "Continuar" aos
   ~320 ms e Enter aos 227 ms NÃO pulam (Android 800×360, Android 960×540 tocando 8 px ao lado do "Continuar" — o
   caso do Fogo sobre o palco — e PC); o toque depois de 0,5 s leva a s392 (navegação 35–143 ms depois dele).
   Depois de aplicar: rodar `heli-real.test.ts` (o teste do overlay passa a ver "sem ação") e uma partida no Edge.
2. **G7 (player):** ~~controles `split`~~ — ATENDIDO (medido no Edge em 13/10: ↑ ↓ na faixa esquerda, Fogo na
   direita, 64 px, 0 px² sobre o palco, multitoque OK, vitória com toques). ~~Nota do FlowBot~~ — ATENDIDA (CONTRACT
   do player: nas arestas `challenge.*`/`module.*` o FlowBot usa `devWinModule()` com o minigame pronto rodando no
   lugar do cartão; o `heliBot` — `src/heli/bot.ts` — segue disponível para jogar de verdade).
3. **[ATENDIDO na W5]** **Arquiteto (kit, nota):** `Countdown.wholeLeft` dá `-0` no fim (`Math.ceil(-1e-9)`); o texto sai "0s" — só morde
   quem compara com `toBe(0)`.
4. ~~**G7 (player) — o botão "dev" cobre o ↓ do `split` depois de uma pausa**~~ — ATENDIDO pela G7 ("dev" no canto
   de CIMA à esquerda); conferido pela G3 em 14/10 05h: Android com `?dev=1` e pausa no meio → vitória, 0 erros.
   Registro original (só com `?dev=1`; medido no Edge,
   `local/.cache/G3-heli/pause-probe.ts`): o `.nvp-devbtn` (esquerda-baixo, 44×44 em (6, 310), `z-index: 9`) cai em
   cima do ↓ (64×64 em (10, 286), também `z-index: 9`). Antes da pausa o ↓ ganha (vem depois no DOM); o
   `updateDevButton` REMOVE o botão na pausa e o recoloca no fim do `root` ao continuar → ele passa a ficar por cima:
   `elementFromPoint` no centro do ↓ = `#dev-panel`; o 1º toque no ↓ abre o painel dev e os seguintes caem no
   painel (`.nvp-row`) — o Heli não desce mais (3 de 3 partidas com `?dev` perderam 5–9 s depois da pausa). Afeta o
   modo dev de toda a trilha (os bots da G8 passo 3 jogam com `?dev=1`) e, pela posição, deve afetar o direcional
   da cirurgia (G6, `dpad` no mesmo canto — não medido pela G3). Sugestão: `.nvp-controls` acima do botão dev (`z-index` 10) e/ou o "dev" no canto de cima à
   esquerda. Contorno da G3: medir no player publicado (sem `?dev`; o Heli é `ready`) — `edge.ts --nodev`.
5. ~~**G7 (player) — o ❚❚ não responde a um 2º dedo enquanto outro segura ↑/↓**~~ — ATENDIDO pela G7 (14/10 05:30:
   `actOnSecondaryPointers` em `packages/player/src/ui.ts` — o ❚❚ age no `pointerup` de ponteiro NÃO primário que
   começou nele). Medido com o player do fonte atual: revisão de 14/10 05:55 (`local/.cache/review-G3/run12.txt`),
   dedo 0 segurando ↑/↓ e ❚❚ pelo dedo 1 → 6/6 pausas, Heli congelado na pausa, 0 erros; e pela G3 na 5ª passada
   (abaixo). A medição "continua" de 05:27 usou o player construído às 05:15, antes da correção.
   Registro original (14/10, player publicado, Android
   800×360, toques reais por CDP — `local/.cache/G3-heli/pause-hold-probe.ts hold-pause`): com o dedo 0 no ↑, tocar
   o ❚❚ com outro dedo entrega `pointerdown`/`pointerup` NÃO primários ao botão, mas o navegador não gera `click` para
   ponteiro não primário — o `button({ onClick })` do ❚❚ não dispara e o jogo segue (o Heli continua subindo até o
   topo). Soltando o ↑, o mesmo toque pausa (`click` chega). No Heli o jogador quase sempre tem um dedo no ↑/↓.
   Sugestão: o ❚❚ agir no `pointerup` de qualquer ponteiro que começou nele (como os controles), mantendo o
   `click` para teclado/mouse. Contorno: nenhum no módulo (o ❚❚ é do player); soltar o direcional antes de pausar.
   Medido junto (não é pedido, é registro): depois de pausas, ↑ ↓ Fogo respondem normalmente (3 rodadas: ↓/↑ 400 ms
   movem 128–156 pt, Fogo atira); um dedo que ATRAVESSA a pausa segurando não move o Heli ao continuar — o player
   solta tudo na pausa (`releaseAll`, de propósito: nada fica preso) — e basta levantar e tocar de novo; soltar o ↑
   durante a pausa não deixa nada preso (o Heli parado ao continuar).
6. **G7 (player, nota — não bloqueia) — ENCERRADA por decisão da G7** (CONTRACT do player, "Retomada 14/10
   05h20–06h", linha "G3 #6": sem mudança — os botões ficam nos cantos de baixo com 64 px, e os Android de hoje,
   19,5:9–20:9, têm faixa lateral; reabrir se aparecer queixa num aparelho 16:9). A G3 concorda: medido jogável, e
   a guarda de 0,5 s da tela de morte já cobre o toque que erra o Fogo sobre o palco. Registro original: em tela
   16:9 SEM faixa lateral os botões do `split` caem no palco
   (`local/.cache/G3-heli/geom-probe.ts`, 14/10): a 800×360 e 915×412, 0 px² sobre o palco; a 960×540 e 640×360,
   o Fogo (64×64) cobre 4035–4096 px² da coluna do Heli (a cauda, quando ele desce às faixas 4–5) mas NADA da coluna
   da boca `Saida` (o tiro sai à esquerda do botão), e ↑ ↓ cobrem 2931–4096 px² da entrada das faixas 4–5 (a velha
   passa 0,3–0,5 s por baixo do botão, fundo preto a 45 %). Jogável; se o `split` ganhar um ajuste para 16:9 (ex.:
   botões mais altos/menores sem faixa), o Heli agradece. Contorno: nenhum preciso.
7. ~~**G7 (player, nota)** — a pausa do ep1 sem Configurações~~ — ATENDIDA pela G7 (14/10 18:38: botões
   flutuantes ⚙ Configurações + ⛶ tela cheia na pausa SOBREPOSTA — `pauseFloat`/`settings-overlay` em
   `packages/player/src/app.ts`, posição por `pausespot.ts`). Medido pela G3 na consolidação W5
   (`local/.cache/G3-heli/variant2-probe.ts`, PC, pela interface; `out/variant2-probe-*.json`): no Heli, ❚❚ → a pausa
   do ep1 traz `settings-overlay` → desliga "Helicóptero com o sorteio original" → Voltar → continua → morte → s392 →
   "Recomeçar" → 468 → o novo começo do Heli registra "corrigido, faixas uniform" (antes "variante original"); 0
   erros. Registro original: a pausa do ep1 (e dos episódios com `pauseSlide`) é um slide do projeto sem
   Configurações (s259: salvar, cartas, loja, sair, continuar) — dentro do episódio as opções dos módulos (e "Pular
   minigames") só se trocam no título (medido: `local/.cache/G3-heli/variant-probe.ts`). Se o player ganhar um botão
   flutuante "Configurações" na pausa sobreposta (como o de tela cheia), a opção do Heli passa a valer no próximo
   começo dele (o módulo lê `ctx.config` a cada `create`). Contorno: nenhum preciso.
8. ~~**G7 (player, nota; achado da revisão de 14/10 05h)** — Configurações gravadas só ao fechar~~ — ATENDIDA pela
   G7 (14/10 18:38: `showSettings` grava o perfil a cada `change` — `persistProfile` em `packages/player/src/app.ts`).
   Medido pela G3 na consolidação W5 (`variant2-probe.ts`, PC): título → Configurações → liga a opção → recarrega
   SEM "Voltar" → 468 → Heli: "variante original, faixas vbaRound" (a revisão tinha medido "uniform" no mesmo
   roteiro); 0 erros. Registro original: as opções das Configurações (inclusive
   "Helicóptero com o sorteio original") só são gravadas no perfil ao FECHAR a tela (`showSettings` em
   `packages/player/src/app.ts`): ligada e com a página recarregada (ou a aba morta pelo Android) antes do "Voltar",
   a escolha se perde sem aviso (revisão: `run7.txt` `variant3`, "ligada e recarregada SEM Voltar → uniform"; pelo
   "Voltar" funciona de ponta a ponta — medido pela G3 na 4ª passada). Sugestão: gravar a cada `change` do
   interruptor (ou com debounce), além do fechamento. Contorno: nenhum no módulo (lê `ctx.config` no `create`).
9. **[ATENDIDO na W5]** **Arquiteto (`test/kit-core.test.ts`, teste instável):** os dois testes de `sorteios` fazem 30 000 sorteios com
   2 `expect` cada (60 000 chamadas). Isolados levam 0,35–0,39 s. Com o pacote inteiro em paralelo e a máquina dividida
   com outros agentes, levaram 14,9/14,6 s (15h) e 9,6/7,4 s (18:07) e estouraram o limite padrão de 5 s. Foram as
   duas únicas falhas nos portões da G3 dessas horas; às 18:11 o mesmo portão passou 25/25. Sugestão: contar os
   fora do intervalo no laço e fazer UM `expect` no fim, ou dar 30 s ao teste. Contorno: rodar de novo; `kit-core` +
   `heli*` isolados passam 41/41. Em aberto na consolidação W5 (o `kit-core.test.ts` não muda desde 13/10 07:11).
   Aconteceu de novo em 15/10 00:56 (`uniformInt`, com 2 portões de outras tarefas rodando junto); às 01:11, verde.
   No portão do verificador da W5 (15/10 01:15, 231 s) caiu o `vbaRandomInt` (12,6 s). Nesse mesmo portão caiu
   também um teste da PRÓPRIA G3 pelo mesmo motivo — o "celular lento" do `heli-bot.test.ts`, sem tempo-limite
   próprio (6,3 s): corrigido na correção final W5 (todos os testes de bot da G3 com tempo-limite próprio; ver
   "Números medidos"). O do `kit-core` segue com o arquiteto.
10. **Arquiteto (hospedeiro `runtime/src/dom/module-host.ts` ou render — sugestão medida, não bloqueia):** cópias
    que andam a cada quadro na própria camada do compositor (`will-change: transform`, ou só nas cópias de
    `createSpawner`). Medido com o `stress-probe.ts --layer` (14/10 18:18, Android 4×, CSS injetado SÓ na página do
    roteiro), com 10–22 velhas na tela, em 3 rodadas pareadas:
    - p95 de quadro: 33,5 / 33,3 / 17,2 ms → **16,9 / 16,8 / 17,0 ms**;
    - quadros acima de 34 ms: 1,2–4,3 % → 0,6–0,9 %;
    - thread principal: igual (6,3–7,9 → 6,8–7,1 ms por quadro). O ganho vem de mover SEM repintar o palco.

    Vale para todo minigame com muitas cópias (Heli, Bird). O jogo real do Heli já cabe sem isso (até 4 velhas: p95
    16,8–17,0 ms). Um detalhe que pesa pouco: o `applyVisual` da cópia reescreve 4 propriedades de estilo por `x =`
    (`translate`, `opacity`, `rotate`, `clipPath`). O estilo custa 0,9–1,1 ms por quadro com 20 cópias.

    **Remedido na consolidação W5** (14/10 22:35–22:52, player do fonte atual, Android 4×,
    `out/stress-probe-{2239,2241,2248,2252}-cpu4.json`), em 12 rodadas pareadas:
    - SEM a camada, com 10–22 velhas: p95 ≤ 17,3 ms em 6 (16,8–17,3). Em 3, ficou no degrau de 2 vsyncs
      (33,2 / 33,2 / 33,4 ms; 0,6–2,4 % dos quadros acima de 34 ms), com o controle da mesma rodada em 16,9 ms. Nas
      outras 3, com a máquina carregada, deu 50–133 ms; nelas o controle ou os quadros com ≤ 3 velhas da mesma
      página também foram a 50 ms.
    - COM a camada: ≤ 17,3 ms em 8 de 8 rodadas não carregadas (16,8–17,3) e 50–200 ms nas 2 carregadas.
    - Na faixa de 10–12 velhas (o critério ao pé da letra, 4 rodadas): 16,8 e 16,9 ms nas 2 limpas.
    - Diagnóstico inconclusivo: tirar o `drop-shadow` das velhas só na página do roteiro deu 16,8 ms numa rodada e
      50 ms noutra, carregada. O filtro é o `outerShadow` do PowerPoint, com desfoque de 29 pt. Não dá para culpar
      a sombra.

    **Remedido na retomada** (15/10 01h, player com o `browser.ts` de 22:39, Android 4×,
    `logs/stress-1510-01h.txt`), em 4 rodadas pareadas, com o controle em 16,8–16,9 ms em todas:
    - SEM a camada, com 10+ velhas: 16,9 / 33,5 / 33,3 / 32,9 ms;
    - COM a camada: 16,9 / 17,3 / 17,0 / 17,3 ms.

    É o que falta para o critério de quadro da G3 valer sempre. Somando as rodadas não carregadas, ele vale em 8 de
    13 sem a camada e em 12 de 12 com ela. O módulo não tem como pôr a cópia numa camada (a API não expõe estilo),
    então não há contorno na G3.

    **Medido pelo verificador independente da W5** (15/10 01h, 7 pares controle/estresse, Android 4×, sem a camada):
    com ≥ 10 velhas no palco, p95 16,8 / 16,8 / 16,8 / 33,4 / 16,8 / 17,1 / 16,8 ms; com 11–13 cópias, 16,8 ms em 6
    de 7 e 33,3 ms em 1; controles 16,8–16,9 ms; jogo real (≤ 4 velhas) 16,9 ms no Android 4× e 16,8 ms no PC.
    **Pendência aceita para o `ready`** (o verificador: "não bloqueia"): o critério vale quase sempre, e o que falta
    é deste pedido, não do módulo.

### G6 — pedidos

1. **[W6: ATENDIDO pela G8 — o arquivo de patches da G6 adotado, `crash` fora do perfil]** **G8 (perfil do Salve; ENTREGA A RESPOSTA em 8 das 13 — achado MAIOR do verificador de 15/10):** o bloco "Para a G8" da seção G6 — tirar o
   `original.confirmWithoutSelection: "crash"` e normalizar para `#000000CC` o preenchimento das `#0`/`#1` das 13
   cirurgias (e, pela mesma regra do VBA, dos itens de `choices` do Salve). Contorno: nenhum possível no módulo (a API
   não pinta preenchimento); até lá a certa aparece em azul desde o começo (medido: 13/13). Conferir depois de
   reimportar: `npx vitest run --project modules packages/modules/test/surgery-real.test.ts --silent=false` (o teste
   "estado SALVO das opções" imprime quantas faltam — hoje 13/13 —; o do `crash` passa a exigir nenhum aviso). A pose
   salva da seta é o pedido 7 (mesma reimportação).
   **PRONTO PARA ADOTAR (15/10, G6), atalho para G7 + G8:** o patch `local/.cache/G6/proposta/salve-cirurgias.json`
   (`novelo-patches/1`, 26 patches com `test` e `sourceHash`) normaliza as 13 `#1` azuis e, junto, as 13 setas do
   pedido 7. Foi conferido numa importação SEM GRAVAR: 26/26 `applied`, 0 azuis e 0 setas fora do início depois,
   nenhuma outra mudança nos 13 slides. Os detalhes estão na 7ª passada. Para usar:
   - a **G7**, dona da pasta, copia o arquivo para `local/projects/salve/patches/` (por exemplo como
     `g6-cirurgias.json`; os IDs `g6-cirurgia-*` não colidem com os que já existem);
   - a **G8** reimporta o Salve.

   Para regerar o patch se o original ou o importador mudar: `node local/.cache/G6/patch-proposal.ts`. O `crash` do
   perfil e os `choices` continuam com a G8.
2. **G7 (patch de conteúdo, `local/projects/salve/patches/`):** o tutorial da cirurgia (posição 419, objeto
   `salve.s674/9`, parágrafo 3, run 0) diz 10 segundos; o código e a barra usam 5 s (decisão menor da DECISOES: manter
   5 s e corrigir o texto) → trocar o número para 5 (op `test` + `set` em `/text/paragraphs/3/runs/0/text`). E uma nota
   do `dpad` a 800×360: o direcional (168×168 px, fundo preto a 20 %) entra ~98 px no palco além da faixa lateral de 80 px e
   cobre parte de opções em 8 cirurgias (até 38 % da certa no s1025 — o texto continua legível na captura `out/android-cover-s1025.png`);
   se couber, encostá-lo mais na faixa lateral. Contorno: nenhum preciso (joga-se normalmente).
   **Atendido pela G7 (14/10):** patch `g7-salve-tutorial-cirurgia-5s` em `local/projects/salve/patches/g7-acabamento.json`
   (`test` "10 segundos" + `set` "5 segundos"; `sourceHash` conferido) — entra no projeto quando a G8 reimportar o Salve
   (hoje o importado ainda diz 10). O direcional fica a 10 px da borda (decisão da G7: a borda esquerda do Android é a
   zona do gesto "Voltar"; 168 px é o mínimo com braços de 56 px) — aceito.
3. **Arquiteto dos minigames (API, não bloqueante):** pintar o PREENCHIMENTO sólido de um objeto (ex.
   `ObjectApi.fill: string | null`, desfeito na limpeza, ou `highlight(cor, { fill: true })`). Com ele o módulo faz exatamente o VBA
   (todas pretas ao começar, a selecionada azul) sem depender do perfil (pedido 1) e a seleção fica tão clara quanto
   no original — o brilho de hoje muda 43/255 em média no anel de 6 px (medido) e fica discreto no fundo azul-claro do Salve.
   O runtime tem o mesmo caso nas escolhas (`choices.selectedFill` já é um preenchimento no formato; hoje só vira a
   cor do brilho). Contorno: `highlight(selectedColor)`.
4. **G8 passo 3 / G7 (nota, playthrough):** com a cirurgia `ready`, as 13 não mostram mais o cartão no player
   publicado; um FlowBot que espere `[data-nv-action="skip"]` nas arestas `challenge.*` do Salve precisa de `?dev=1` +
   `devWinModule()` ou do bot (`planSurgery` em `src/surgery/bot.ts`; roteiro de referência `local/.cache/G6/edge.ts`
   — `playSurgery` com toque ou teclado).
   **Atendido pela G7 (14/10):** o `FlowBot` usa `devWinModule()` (com `?dev=1`) quando o minigame PRONTO roda no lugar
   do cartão.
5. **G7 (player) — confirma no `dpad` o pedido 4 da G3** (botão "dev" por cima dos controles depois de uma pausa;
   só com `?dev=1`): amostrando o círculo do direcional por `elementFromPoint` (6 raios × 24 ângulos, s985, Android
   800×360), 0/144 pontos caem fora dele antes da pausa e 3/144 depois (a borda de baixo-esquerda, raio ≥ 0,9 →
   `.nvp-devbtn` em (6, 310) 44×44, `z-index` 9). Pouco, mas um dedo no ↙ extremo abriria o painel dev. Contorno:
   nenhum preciso (o jogador publicado não tem o botão; o bot do Edge toca a 0,65 do raio).
   **Atendido pela G7 (14/10)** — reconferido pela G6 (05:4x, `edge.ts android-devbtn`): "dev" em (18, 6) 44×44, no
   canto de CIMA; o círculo do direcional dá **144/144** pontos nele mesmo antes E depois da pausa (antes: 3/144 fora).
6. **Arquiteto dos minigames (hospedeiro — `runtime/src/dom/module-host.ts` + o falso; vale para TODO módulo):** a
   limpeza do fim (`end` → `cleanup`) desfaz pose/filtros e remove as cópias NA HORA do resultado, e só depois o
   runtime faz a transição de saída (esmaecer de 0,25–1 s): o slide que sai aparece no estado SALVO do arquivo, não no
   do fim do jogo. Na cirurgia, ANTES do contorno (Edge, `edge.ts endpose`, 14/10): a seta pulava 85–393 pt para a
   posição salva — em cima da CERTA nas 13 — e ficava na tela 0,53 s (vitória, PC), 1,03 s (errada, PC) e 1,78 s
   (errada, Android CPU 4×): 61/32/50 quadros, 100 % deles em cima da certa (capturas do revisor
   `local/.cache/review-G6/out/p-endshot-*.png`). O mesmo mecanismo vale para os outros (o helicóptero/avatar voltando,
   cópias sumindo na transição) — não medido pela G6. Sugestão: no `end(resultado)` parar timers/animações/controles e
   chamar `onExit`, mas deixar pose, filtros e cópias até o `dispose()` da saída do slide (se o resultado não sair do
   slide, desfazer como hoje); o falso espelha. Teste sugerido (`dom-modules`): módulo que move um objeto e termina
   com `onWin: goto` → durante a transição o objeto segue na pose do fim. **Contorno da G6:** a seta some no `exit`
   (depois: 0 quadros com a seta no fim, nos 3 casos); com o pedido feito, o contorno pode sair (a seta fica onde o
   jogador a deixou, como no VBA).
7. **[W6: ATENDIDO pela G8 — patch adotado]** **G8 (perfil do Salve, junto da normalização do pedido 1; fidelidade — não impede jogar):** gravar o `Cursor` das
   13 cirurgias em `x = 459`, `y = 459` (o bloco "Para a G8", item "Pose salva da seta"). Motivo: o módulo só começa
   DEPOIS da transição de entrada (runtime, `afterEnter`), e nas 11 cirurgias com esmaecer de 0,5 s a seta aparece
   na posição SALVA — em cima da CERTA nas 13 — antes de as opções aparecerem (efeitos `+250` ms; a `#1` do s697
   `+2000`), e pula para 459/459 quando o módulo começa: entrega a resposta. Medido no Edge (`edge.ts entry`,
   14/10 06:2x): 28–29 quadros (0,47–0,48 s, opacidade até 0,97–0,99) com a seta na posição salva, 100 % em cima da
   certa, salto de 252–384 pt ao começar (s683, s1012, s1052; no s697 só 23 pt — as duas posições na certa), no PC
   e no Android (CPU 4×); 0 quadros nos 2 controles sem transição (s676, s985). PRÉVIA do pedido (a seta salva em
   459/459 só na resposta da página): os mesmos 28–32 quadros do esmaecer, mas TODOS em 459/459 — salto 0 pt, 0 em
   cima da certa (fora o s697, que começa nela por desenho). Capturas no meio do esmaecer:
   `local/.cache/G6/out/entry-{as-is,preview}-s683-mid-fade.png`. Contorno: nenhum possível no módulo (a
   API não age antes da transição); até lá, hoje mascarado pelo azul da certa (pedido 1). Conferir depois de
   reimportar: o teste real "estado SALVO da seta" (imprime quantas faltam — hoje 13/13) e
   `node local/.cache/G6/edge.ts entry` (a G6 remede). Não tira o contorno do fim (pedido 6): no s697 459/459 é em cima
   da certa. **PRONTO PARA ADOTAR (15/10):** o mesmo patch do pedido 1 (`local/.cache/G6/proposta/salve-cirurgias.json`,
   13 patches `g6-cirurgia-seta-*` com `/x`/`/y` → 459/459) resolve este pedido. A G7 copia o arquivo para `patches/`
   e a G8 reimporta.
8. **Arquiteto dos minigames (opcional — runtime, `game-runtime.ts`: o `startSlideModule` é do arquiteto, o fluxo
   `enter`/`afterEnter` é da G7; vale para jogos NOVOS do editor):** montar o
   módulo do slide ANTES da transição de entrada (ex.: rodar o `onEnter` do módulo quando a visão nova é montada, com
   o relógio do módulo parado até o `afterEnter`), ou um gancho `onPrepare(ctx)` que só posiciona objetos. Com isso o
   estado inicial que o módulo impõe (a seta em 459/459; nos outros, o avatar no início, cópias escondidas…) já
   aparece no esmaecer, e um projeto novo não depende de o arquivo ter sido salvo "limpo". Teste sugerido
   (`dom-modules`): slide com transição de 500 ms e módulo que move um objeto no `onEnter` → no meio da transição o
   objeto já está na pose do módulo. Contorno: o pedido 7 (dado limpo) basta para o Salve.

### G5 — pedidos

Situação conferida no CÓDIGO em 15/10, 02h55 (correção final W5): `importer/src/profiles/*.json` e
`importer/src/actions/params.ts` sem mudança desde 12/10; projeto do SUB importado em 13/10 03:12;
`runtime/src/dom/browser.ts` sem mudança desde 14/10 22:39; o pedido 7 não aparece no CONTRACT do player nem no do
runtime. **A G5 só fecha no jogo quando 1 + 7 (labirinto), 2 (casa assombrada) e a reimportação do 3 chegarem** (seção
G5, tabela do "Estado").

1. **G8 — `hoverGoals`** (o bloco "Para a G8" da seção G5, item 1) — **ATENDIDO na W6** (G8: `hoverGoals` no ep3 141–146 e no JANTAR 215/525, junto com o cursor da G7b). Sem ele, no jogo publicado, tocar
   direto no alvo continua passando as 5 fases do labirinto do ep3 e os 2 do JANTAR (7/7 hoje). **Aplicar SÓ JUNTO com
   o pedido 7, nos DOIS jogos** (correção final: antes dizia "se quiserem adiantar, só o SUB" — o SUB com a regra e sem
   o cursor vira só-bot no celular, pior que hoje; o JANTAR TRAVA). Contorno da G5: `edge4.ts --fix` aplica a regra
   (`applyHoverGoals`) na rede; os testes reais aplicam em memória.
2. **G8 — casa assombrada** (= G1, pedido 1, a parte "MOVER para o `onWin`") — **ATENDIDO na W6** (G8: `winFrom` leva o Assassinar ao `onWin`): sem ela, a casa NÃO
   termina no modo história (dados de hoje: o `challenge.onWin` de `ep1.s497/s507/s523/s436` só tem `Dinheiro` + `next`).
   Conferência pronta (`hovermaze-conferencia`, hoje PULADA).
3. **G7 — patches de conteúdo** — **ATENDIDO** (G7, 14/10 05:33): `g5-alterno-cor.json` e `g5-grupos-ocultos.json` em
   `local/projects/subteste/patches/`. Falta a REIMPORTAÇÃO do SUB (G8) — que é também pré-requisito de qualquer
   `vnbobo build subteste` (o build recusa patch obrigatório não aplicado; achado da verificação da G7). Dados de hoje:
   `Alterno` `#0B3FAF` fixo, `cod2` 2/2 filhos ocultos, `Virus` 9/9 ocultos.
4. **G7 — hover em VARREDURA no labirinto** — **ATENDIDO** (G7, `runtime/src/dom/browser.ts`, 14/10 05:30; refinado
   às 22:39). Peteleco atravessa 0/12 no Android e 0/12 no PC (era 8/12). O que ainda escapa no MOUSE é o pedido 8.
5. **G7 (opcional) — `FlowBot` com hover** — a G7 decidiu NÃO fazer; pediu ao arquiteto exportar o planejador da G5.
   Desde a correção final o planejador NÃO passa mais pelo `src/hovermaze/index.ts` (que só exporta o `MODULE` e a regra):
   se o arquiteto quiser expô-lo, que seja por `@vnbobo/modules/testing` (é ferramenta de teste/roteiro), importando de
   `src/hovermaze/bot.ts` (`solveHoverMaze`, `clearanceProbe`, `simplifyPath`) e `config.ts` (`HOVERMAZE_BOT`).
   Contorno: o roteiro da G5 (`edge4.ts mazefull`) ou `?slide=`.
6. **Arquiteto — registro** — **DECIDIDO na W5: fica como esqueleto RESERVADO** (o teste do player usa o esqueleto do registro): `builtin:hovermaze` fica `stub` (o `create` lança) e nenhum projeto o
   declara. Tirar do `BUILTIN_MODULES` (e do `registry.test.ts`) ou manter como reservado — o arquiteto decide. Atenção:
   a verificação da G7 sugere usar o `hovermaze` (stub que lança) no `player/test/modules.test.ts` no lugar da `battle`;
   se fizerem isso, o `hovermaze` precisa continuar no registro como stub (a G5 não o muda de status sem avisar aqui) —
   ou usem um módulo sintético. Se o pedido 9 (plano B) for acionado, o `hovermaze` vira o módulo de verdade.
7. **[W6: ATENDIDO pela G7b — cursor de toque no runtime; medido 16/16 com σ 4 px]** **G7 (NOVO, W5; SEM RESPOSTA) — cursor de toque nos slides com `touch.startZone`** (DECISOES #8 / DIRECAO #24:
   "labirinto com avatar arrastado"; cópia ao arquiteto dos minigames para o `CONTRATO_MUDANCAS` — muda a entrada de
   toque do `on.hoverTouch: 'drag'` nesses slides, sem campo novo no formato). Motivo: com a regra `hoverGoals`, o hover
   avaliado no DEDO exige erro σ ≤ 1–1,75 px de tela (corredores de 7,5–13 px) — só o bot passa (seção G5, "Precisão
   exigida do dedo"); medido no Edge pela verificação: σ 1/2/4 px → 12/12, 2/12, 0/12. ESPECIFICAÇÃO (o modelo executável
   é `packages/modules/src/hovermaze/cursor.ts`, `createTouchCursor`; o protótipo que a G5 mediu no runtime de verdade
   está em `local/.cache/g5/cursor/edge-cursor.ts`, ~100 linhas de JS — pode servir de ponto de partida):
   - só no TOQUE (caneta também) e só nos slides com `touch.startZone` (hoje: os 7 labirintos — SUB ep3 141–146, JANTAR
     215 e 525); no mouse nada muda;
   - o ponto do HOVER passa a ser um CURSOR: nasce no CENTRO da zona de início quando o slide começa e a cada troca de
     slide (a parede volta ao começo); a zona deixa de ser alvo do dedo — resolve também a zona de 38×38 pt do SUB, que tem
     25×25 px no Android 800×360, abaixo dos 44 px do projeto (achado da verificação; no JANTAR 55×51 e 81×46 px);
   - anda de forma RELATIVA: Δcursor = ganho × Δdedo (pt do palco), preso no palco; ganho recomendado **1/4** (medido —
     subseção "Cursor de toque"; com 1/3 a fase mais estreita do SUB já falha com σ 4 px); o dedo que desce em QUALQUER
     lugar não move o cursor, levantar não move, o próximo arrasto continua DELE (o trajeto do cursor é contínuo — a
     varredura do pedido 4 vale sobre ele, sem "teletransporte"); o cursor continua sendo avaliado a cada quadro com o
     dedo fora da tela (o fantasma do 143 o pega parado, como pegava o mouse);
   - desenhado pelo player, ≥ 44 px, com o PONTO de teste marcado no centro e à vista (o dedo está longe dele, como num
     touchpad); sem ele o jogador não sabe onde está o hover;
   - TOQUE sem arrasto (≤ 12 px) continua sendo CLIQUE no ponto do DEDO (os botões de sair do 141–143, a pausa); com a
     regra o alvo não tem clique, então tocar nele não faz nada (medido no protótipo: 7/7);
   - custo para o jogador (medido): 6–16 traços do dedo por fase do SUB e 12 no 215 com ganho 1/4; o intestino (525,
     4 399 pt) pede 46 traços — se o Erick achar demais, aceleração (ganho até 1/2 com o dedo rápido) é a saída usual
     dos touchpads; a G5 mede a proposta com `cursor/edge-cursor.ts`.

   Contorno até lá: NÃO aplicar o pedido 1 (o toque direto no alvo continua passando — jogável); no PC a regra já
   funciona com o mouse.

8. **[W6: ATENDIDO pela G7b — mouse preso no palco e 1º ponto varrido]** **G7 (NOVO, correção final) — o MOUSE nos slides com `touch.startZone`** (achado da verificação, PC): (a) hoje o
   trajeto ZERA quando o mouse sai do palco (`onPointerLeave`), e numa janela com faixas o mouse sai por uma faixa e
   volta por outra borda — no JANTAR 215 o alvo é alcançável sem parede a partir das 4 bordas (147–1 131 pt), e o mouse
   que sai pela esquerda e anda 147 pt passa; no original em tela cheia o cursor não sai do slide. Pedido: nesses
   slides, com o mouse FORA do palco o ponto do hover é o ponto da BORDA mais próximo (o cursor preso no slide), varrido
   como os outros (ouvir o `pointermove` do documento enquanto o mouse está fora); (b) o 1º ponto depois de carregar ou
   trocar de slide não é varrido (o trajeto zera na troca): o `mouse.click` "teletransportado" do roteiro passa 7/7.
   No original o cursor continua onde estava: varrer o 1º ponto desde a ÚLTIMA posição conhecida do mouse. Nos 5 do SUB e
   no 525 nenhuma borda alcança o alvo; o atalho (a) só existe no 215. Contorno: nenhum (é o PC; o toque não muda).
9. **[W6: NÃO ACIONADO — a G7b atendeu o pedido 7]** **Arquiteto (CONDICIONAL — só se a G7 RECUSAR o pedido 7) — plano B: o labirinto vira o módulo `hovermaze`.** O
   módulo usaria o cursor de `cursor.ts` (o avatar = um clone de um objeto do slide, ex. a zona de início) com o ganho, e
   precisaria de um teste de toque de HOVER na API de módulos — hoje só há `bounds()` (caixa alinhada), que erra nas
   paredes giradas, nas elipses e no caminho invisível (alfa 0) do 142: algo como `ctx.hoverAt(x, y): ObjectApi | null`
   (o 1º objeto que o teste de toque NORMATIVO acerta com `interaction: 'hover'`, na pose animada). A G8 poria
   `Slide.module` com os alvos → `outcomes` nos 7 slides. Custos, por isso não é o plano A: "Pular minigames" troca as
   fases por cartões (o final bom pelo atalho invisível some no modo história) e o labirinto feito no editor sem módulo
   não ganharia o cursor. A G5 registra aqui o porquê e implementa se for acionado.

(cada tarefa abre a sua subseção aqui: `### G<n> — pedidos`)

## W13 onda 1 (F6) — pedidos da F6 ao arquiteto dos minigames (respondidos pelo arquiteto da F6 de plantão, 19/10/2026)

Sem arquiteto dos minigames ativo; o plantão da F6 decidiu (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 1"):

- `package.json`: **`exports["./kit"]: "./src/kit/index.ts"`** (Pedido 2 da L04-A) — `vnbobo/kit` dos scripts pelo nome.
- `GameModule.mountBeforeTransition?: boolean` (L02, `runtime/src/core/modules.ts`, G6 (8)): **RATIFICADO** (aditivo,
  opcional, padrão `false`); ligar num módulo da engine é de quem tiver o caso.
- `BuiltinModule.vars(config)` (L03), `tables`/`vars` (L05), `outcomes` (L06) e `form` (L08): **ADIADOS** — os
  contornos estão em uso e conferidos por teste contra os `*_DEFAULTS` e o código dos módulos
  (`verify/src/module-vars.ts`, `editor/src/data/{module-vars,uses}.ts`); a L08 escreve o esquema de Deck/Loja no
  mesmo molde. Quando houver dono, o ideal é UMA declaração por módulo (`BuiltinModule.meta = { vars, tables,
  outcomes, form }`) — os contornos passam a ler dela e os testes de conferência viram a prova.

## W18 — fechamento (arquiteto de plantão; 23/10/2026)

- **Pedido 2 do grupo pipeline (o mesmo defeito do MAL-01 com dado do autor)**: `src/deck/index.ts` (aviso "carta
  apagada") e `src/shop/view.ts` (avisos da compra) trocam `{card}` com FUNÇÃO (`replaceAll('{card}', () => card)`): o
  nome da carta com `$&`/`$'`/`` $` ``/`$$` entra LITERAL (antes `'Ca$&ta'` virava `'Ca{card}ta'` e `"Ca$'ta"`, o resto
  da frase). Os `{n}`/`{reward}` são números (sem `$`). Varredura dos `replace`/`replaceAll` com texto não-literal em
  `modules`, `runtime`, `player`, `render`, `editor`, `format`, `verify`, `deploy`, `importer` e `assets`: nenhum outro
  leva dado do autor (o do importador passa por `safe()`; os do editor são números ou URLs de imagem).
- **Testes:** `test/shop.test.ts` (+1: os 4 padrões no nome da carta comprada) e `test/deck.test.ts` (+1: apagar a
  carta com `$&`/`$'`). A/B: **1 de 1 vermelho** em cada sem o conserto.
