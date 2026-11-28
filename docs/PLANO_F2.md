# Plano da F2b — minigames de verdade (+ acabamento F1 no celular), tarefas paralelas por agente

> **Nota do rename (W19, 24/10/2026):** documento HISTÓRICO, escrito quando o projeto se chamava **Novelo** — o texto
> fica como estava. Hoje é **VNbobo** (decisão #23): `@novelo/*` → `@vnbobo/*`, `npm run novelo` → `npm run vnbobo`
> (o antigo continua), `Novelo.cmd` → `VNbobo.cmd`, `NOVELO_*` → `VNBOBO_*` (as antigas ainda valem), `/__novelo/` →
> `/__vnbobo/`, `window.__novelo*` → `window.__vnbobo*`. O que manteve o nome de propósito (o formato `novelo/1`, as
> chaves gravadas no navegador, o canal da atualização…): `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".

> Para disparar os agentes da trilha dos minigames (W4, em paralelo com a trilha do editor — `docs/PLANO_F4.md`).
> Mesma linha do `docs/PLANO_F0.md`: cada tarefa tem DONO (pastas que só ela edita), dependências, critérios de
> pronto MEDIDOS e testes esperados. Leia antes de qualquer tarefa: `CLAUDE.md`, `docs/DECISOES.md` (#5, #8, #9,
> #10, #11, #16, #18, **#19**), `docs/ARQUITETURA.md` (§2, §6, §7, §14), `docs/FORMATO.md` (§5.5, §5.6, §8, §10),
> `docs/DIRECAO.md` (#5, #6, #20–#24), `docs/VERIFICACAO.md`, `packages/modules/CONTRACT.md` e a API
> `packages/runtime/src/core/modules.ts`. Material privado: `local/analise/relatorios/vba_sub_minigames.md`,
> `vba_sub_systems.md`, `salve.md`; o VBA original em `local/extract/<key>/vba.txt`; os dados `.lab` já importados
> como tabelas (`local/projects/subteste/data/*.json`). Originais `.pptm` SOMENTE LEITURA; nunca abrir o
> PowerPoint/COM.

## 0. Estado de partida (arquiteto dos minigames — FEITO, 13/10/2026)

- **`packages/modules`** (pacote novo, puro — `tsconfig.src.json` + `test/purity.test.ts`): o REGISTRO
  `builtin:<nome>` (`BUILTIN_MODULES`, `modulesForProject` com o ID do projeto, `projectModules`, status
  `stub`/`beta`/`ready`, opções do jogador por módulo), o KIT (`defineGame` com controlador por execução, config com
  variante `original`, sorteio uniforme × `RandomInt` do VBA, colisão AABB, sprites/cópias, relógios por `dt`,
  entrada com controles de toque e arrasto com zona de início, HUD de barra/contador/aviso), o HOSPEDEIRO FALSO
  (`@novelo/modules/testing`: `startFakeModule`, `specsFromSlide`) com **conformidade medida** contra o hospedeiro do
  navegador (`test/conformance.test.ts`: o mesmo rastro nos dois), apoio para ler os projetos importados
  (`test/support/real.ts`, `skipIf`) e os ESQUELETOS dos 8 módulos (battle, deck, shop, maze, heli, bird, hovermaze,
  surgery: `create` lança `NotImplementedError`; `config.ts` com os números do VBA; `rules.ts`/`sim.ts` com as
  assinaturas puras; testes com `it.todo` = os critérios abaixo). Portão do pacote: 15 arquivos, 54 testes + 51 `todo`.
- **API de módulos ampliada** (aditiva; `runtime/src/core/modules.ts` + `dom/module-host.ts`): `find`, `all(nome |
  RegExp)` (as convenções por nome do VBA: `!`, `#`, `$1`, `%`, `*`, `N.M`…), `elapsed()`, `children()` e
  `child()` de CLONE (os filhos da cópia, com o deslocamento dela), `brightness`, `highlight(cor)`, `setClip(inset)`,
  `input.taps()`/`tapped(obj)` (toque em qualquer objeto, com ou sem ação), `pointer().touch`, `ui.toast`,
  `controls(spec, { layout: 'row' | 'split' | 'dpad' })`, `go.end('skip')` (= pular); `fadeOut`/`moveTo` agora no
  relógio do JOGO (a pausa congela); clone parte da pose BASE do molde (sem somar o deslocamento duas vezes).
- **Runtime** (registro de módulos no `dom/`): `Slide.challenge.module` registrado RODA o módulo (mesma semântica da
  ação `challenge`, como o FORMATO já dizia; antes só `Slide.module` rodava); `Slide.module` do `pauseSlide` roda na
  SOBREPOSIÇÃO (sem checkpoint, fora do modo história, relógio real — deck/loja); toque em objeto só com ações
  `unsupported` vai para o módulo rodando (sem o aviso "Disponível numa próxima versão."); falha do módulo vai para
  os ERROS do jogo; `Game.devWinModule()` (o cheat U oficial, só no modo dev — DECISOES #16).
- **Player**: registra os módulos PRONTOS de `@novelo/modules` para as declarações `builtin:` do projeto;
  `?dev=1&modules=<nomes>|beta|all` registra também os em teste. Hoje todos são `stub` → **nada muda para o jogador**:
  a série segue em modo história (cartão "Vencer / Perder / Pular").
- Registro de tudo: `docs/CONTRATO_MUDANCAS.md` ("W4 — minigames"), ARQUITETURA §14, `packages/modules/CONTRACT.md`,
  CONTRACT do runtime ("API de módulos da F2b") e do player.
- **Medido no Edge** (13/10/2026, 2ª passada — `local/.cache/w4-minigames/smoke.ts`, prévia da CLI sobre os projetos
  IMPORTADOS, Android 800×360 com toque e PC 1280×720): 5 módulos × 2 aparelhos (`battle` ep1.s375, `heli` ep1.s726,
  `bird` ep2.s1910, `maze` ep1.s1087, `surgery` salve.s676) = **10/10**: sem parâmetro e com só `?dev=1` → cartão do
  modo história, 0 erros; com `?dev=1&modules=<x>` → o módulo roda no lugar do cartão, o esqueleto falha, a falha vai
  para os ERROS do jogo e conta como PULAR (o jogo segue para o slide do `onWin` em 0,6–2,5 s), 0 erros de console
  além do esperado. Portão global depois da W4: `npm test` 128/128 arquivos (2.167 testes + 51 `todo`, 305 s).
- **Achado para a G6/G8:** `importer/src/profiles/salve.json` grava `original: { confirmWithoutSelection: "crash" }`
  no `config` da cirurgia — a variante `original` é SÓ balanceamento (§1.4; DECISOES #10: o índice −1 é bug), então
  a G8 tira essa chave do perfil e a G6 ignora `crash` (o `readConfig` só funde chaves que o `SURGERY_DEFAULTS`
  conhece: sem `original` nos padrões, o `original` do perfil é lido como veio — a G6 decide e testa).
- **Aviso à trilha do editor** (não é tarefa desta trilha): a prévia F5 (E12) monta o jogo com `createGame`; para os
  minigames rodarem nela, passe `modules: modulesForProject(project, { include: 'beta' })` de `@novelo/modules` (o
  editor ainda não declara essa dependência — pedido do E12 ao arquiteto do editor quando chegar lá).
  **W5:** declarada (`@novelo/modules` no `package.json` do editor).

### Estado no fim da W5 (15/10/2026, arquiteto de plantão — editor + jogos)

**G1–G7 FEITOS** (implementação W4, revisão adversarial, consolidação e correção final W5 — cada um com verificação
independente; relatórios em `local/.cache/w5/`). O que falta é EXTERNO ao código de cada tarefa: o perfil e a
reimportação (G8), a entrada de toque do runtime (tarefa nova G7b, abaixo) e duas perguntas ao Erick (§4).

| Tarefa | Módulo(s) | Status | O que falta (dono) |
|---|---|---|---|
| G1 | `battle` / `deck` / `shop` | `beta` / `ready` / `ready` | batalha `ready` ← G8 passo 2 (bloco "Para a G8" da G1: tirar cliques do `Vitória`/`5`/`4`, `hide`+destino no `onWin` da casa assombrada, `module: deck` nos 3 `pauseSlide`); aceitação `node local/.cache/g1/edge.ts raw` = Dinheiro 0 → 50; balanceamento do chefe do ep2 = pergunta 6 |
| G2 | `maze` | `beta` | ← G8 (estrutura das salas, `maze_return = []` na prévia 817 e nas setas); aceitação: `maze-real` "contrato" 0 problemas + `node local/.cache/G2/edge.ts --real` (14 cenários); 2º dedo ← G7b |
| G3 | `heli` | `ready` | ← G8 (ep1 s726: tirar o clique do `5`, `Explo` oculta em vez de `alpha: 0`) |
| G4 | `bird` | `ready` | ← G8 (ep2 573: `dropClick` do `4`, `input.bindings.boost` = Shift); 2º dedo e ❚❚ no mouse ← G7b |
| G5 | `hovermaze` (regra `hoverGoals`, sem módulo) | `stub` reservado | cursor de toque (pedido 7) e mouse fora do palco (pedido 8) ← G7b; depois a G8 aplica `hoverGoals` nos DOIS jogos junto com o cursor e a G5 remede sem emulação; casa assombrada (`hide` no `onWin`), cor/pista do 547 e menu do 126 ← G8 (reimportar) |
| G6 | `surgery` | `ready` | ← G8: adotar o patch PRONTO `local/.cache/G6/proposta/salve-cirurgias.json` (26 patches validados: certa sem azul + seta em 459/459), tirar `original.confirmWithoutSelection: "crash"` do `salve.json`, reimportar o Salve |
| G7 | player + `runtime/dom` + patches | feito | reimportar SUB e Salve é PRÉ-REQUISITO de `novelo build` deles (hoje o `checkPublishable` recusa: SUB 42 de 52 patches não aplicados, Salve 1 de 3) |

Decisões do arquiteto de plantão sobre os pedidos (tabela completa em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W5"):
remendo do runtime do pedido 6 da G1 APLICADO (o toque que fecha a pausa não chega mais ao módulo do slide; o
`createResumeGuard` da G1 pode sair); `player/test/modules.test.ts` usa o esqueleto do registro (verde, independe do
status da batalha); `hovermaze` fica no registro como esqueleto RESERVADO; `kit-core` sem tempo esgotado; `Countdown`
sem `-0`; `registry.test.ts` aceita a opção `mouseFollow` da G2. ADIADOS com contorno (não bloqueiam): ordem de
desenho, pintar preenchimento, pose até a saída do slide, módulo antes da transição, `createBar` espelhado,
`TapSample` com o hit-test do player, camada do compositor nas cópias. Portão GLOBAL verde (os testes reais do
importador agora consideram os patches aplicados).

### Rodada W6 (15–16/10/2026) — FEITA (estado abaixo)

- **G8** (passos 1 → 2 → 3, seção G8 abaixo) com a lista acima. Ganha nesta rodada (as tarefas donas encerraram):
  `local/projects/*/patches/**` (adotar o arquivo da G6; a G7 deixou 35 patches de cartões + acabamento) e a linha de
  `status` dos módulos `battle` e `maze` (`src/{battle,maze}/index.ts`), trocada para `ready` SÓ depois das
  aceitações acima, registrando na seção da tarefa.
- **G7b ENTRADA DE TOQUE NO RUNTIME** (nova, seção abaixo), em paralelo com a G8 — destrava o fechamento da G5.
- Depois: G8 passo 3 (integração e playthrough da série) com a G7b entregue; a G5 remede o labirinto de hover sobre
  o cursor de verdade.

### Estado no fim da W6 (16/10/2026, arquiteto de plantão — editor + jogos)

**G7b e G8 FEITAS** (implementação, verificação independente e correção final; relatórios em `local/.cache/w6/`; o
detalhe está no `runtime/CONTRACT.md` "G7b", no `player/CONTRACT.md` "G7b" e no `importer/CONTRACT.md` "G8"). **Todos os
minigames do SUB e do Salve estão `ready` no player publicado**: deck, loja, Heli, Bird, cirurgia, labirinto (G8) e a
batalha (arquiteto de plantão, 16/10 — pedido 1 da G8). `hovermaze` segue esqueleto RESERVADO (a regra `hoverGoals` da
G8 + o cursor da G7b fazem o papel; o plano B da G5 não foi acionado).

| Tarefa | Entregue (resumo) | Fica em aberto (dono) |
|---|---|---|
| G7b | cursor de toque nos slides com `startZone` (nasce no centro da zona, ganho 1/4, preso no palco, varrido, desenhado pelo player ≥ 44 px); mouse preso no palco e 1º ponto varrido; 2º dedo CONVIDADO nos slides de módulo; ❚❚ some com o mouse num minigame rodando. Edge: σ 4 px 16/16 nos 4 labirintos, Bird 0 px de salto (antes 160/30 px), labirinto da G2 com 2º dedo 10/10 | Android de verdade (Erick); `exclusiveDrag` exato e dica do módulo para o ❚❚ (ADIADOS, contornos) |
| G8 | perfis dos minigames (`module`, `hoverGoals`, `moduleControlled`, `mazes` → `applyMazeStructure`), patches do estado salvo, os 3 jogos reimportados (0 erro; patches 65/65, 38/38, 1/1; 0 aviso de integridade), verificador 0 erro, inalcançáveis do SUB 52 → 15 (todos ocultos), builds; série SUB TESTE() inteira no Edge (Android 1.669 passos em 64,7 min, PC 1.676 em 60,7 min; 0 passo forçado, 0 erro; dinheiro/deck conferidos na entrada de cada episódio e depois de reabrir); Salve com as 13 cirurgias; JANTAR com os 2 labirintos obrigatórios (publicado sem `?dev=1`: 837 passos nos dois aparelhos); modo história 39/39 + 13/13 | perguntas 6 e 7 (padrões); JANTAR 214 no toque (pergunta 8); bot de fluxo (ADIADO) |

Aplicado pelo arquiteto de plantão (registro: `docs/CONTRATO_MUDANCAS.md`, "W6"): o remendo dos 3 testes do player e a
batalha `ready`, o remendo do `hovermaze-conferencia` (portão global verde), `npm run build -w @novelo/player` +
`novelo build subteste`, e duas medidas no Edge (`local/.cache/w6/oncall/`):

- **Batalhas no site PUBLICADO do SUB, sem parâmetro** (`local/.cache/G8/finalfix/published-battles.ts`, sem
  `--emular-ready`; Android 800×360 CPU 4× com toques reais e PC 1280×720): nos dois aparelhos o módulo roda nas 4 —
  tutorial ep1.s375 (perde em 17 turnos → "Recomeçar" → introdução → vence em 4, Dinheiro 0 → 50 → s376), casa
  assombrada ep1.s507 (vence → s517 com o inimigo `ep1:252` oculto), encontro da rede (sala 818 → batalha → vence →
  volta à sala a 0,03 pt do encontro, `maze_used` gravado) e o chefe ep2.s2473 (o bot perde 3/3 com o deck INICIAL do
  `?slide=` — pergunta 6 — e "Recomeçar" volta à luta 3/3); 0 erro de jogo/console/página; p95 16,8–16,9 ms. Antes da
  troca o mesmo roteiro mostrava o cartão nas 4.
- **G5 — labirintos de hover remedidos SEM emulação** (o roteiro da G7b com a regra `hoverGoals` lida dos dados
  reimportados, nada emulado na rede; player construído da fonte): σ 4 px **16/16** nos 4 labirintos (SUB 141, 146→147,
  JANTAR 215, 525; runtime = previsão da grade, 97–100 %; 7/16/12/46–47 traços), cursor no centro da zona na entrada
  (44 px), tocar direto no alvo 8/8 sem efeito, reta até a parede 8/8 voltam, toque no botão de sair 3/3 navega; mouse:
  sair da janela e voltar perto do alvo 0/3 chegam (3/3 voltam), 1º ponto "teletransportado" 0/3, traçado de verdade
  2/2 (o contorno pela borda esquerda LIVRE do 215 chega, como o cursor preso do original — registrado pela G7b); p95
  16,8–16,9 ms; 0 erro. A G5 fica fechada.

Critério do ROADMAP da F2b ("SUB TESTE() completo no celular"): **conferido no Edge emulado** (a série inteira e as
batalhas no publicado sem parâmetro). Falta só o teste num **Android DE VERDADE** (o Erick: série publicada, cursor de
toque — ganho, desenho, os 46 traços do intestino do JANTAR 525 — e as perguntas abaixo).

### Estado no fim da W7 (16/10/2026, arquiteto de plantão — aceitação final dos jogos)

Um revisor de aceitação independente jogou os 3 SITES CONSTRUÍDOS como um jogador (Edge, Android 800×360 com toques
reais e CPU 4×, PC 1280×720, sem `?dev=1`, inclusive com a rede caindo) e achou 4 majors e 9 minors
(`local/.cache/w7/GAMES.accept.json`); o integrador dos jogos corrigiu 4/4 e 8/9 e mediu de novo nos sites
reconstruídos (tabela em `local/F2_STATUS.md` §12; código nas seções "W7" do `player/CONTRACT.md` e do
`runtime/CONTRACT.md`; registro em `docs/CONTRATO_MUDANCAS.md`, "W7"):

- **Tutoriais para os dois aparelhos** (patches de conteúdo, mesma finalidade — DECISOES #19): Heli, Bird, cirurgia e a
  morte do Salve ensinavam só o teclado; os 5 textos cabem nas caixas no Android.
- **Direcional da cirurgia fora das respostas** (`player/src/controlspot.ts`): cobria até 37,8 % de uma resposta na
  leitura de 5 s; agora 0 % nas 13 cirurgias a 800×360 e a 960×540.
- **Dica de 1ª vez do cursor de toque** nos 4 labirintos de hover (some no 1º arrasto); os 4 vencidos, 0 erro.
- **Música de volta depois de uma queda de rede** (`runtime/src/dom/audio.ts`): em < 1 s com a rede, no mesmo slide.
- Minors: aviso de imagens sem internet e o slide atual se recupera; toast do slide que não carregou falando de
  internet; **"Baixar capítulo" pergunta com o tamanho** (SUB 65,4/90,9/28,3 MB, Salve 7,5, JANTAR 25,0); slots opacos
  na pausa; ⚙/⛶ fora do HUD; rótulos com o episódio; o ▶ pulsa quando o toque cai fora no JANTAR 214 (pergunta 8, padrão
  mantido); senha errada (PC do ep3) com aviso; as 249 descrições de carta do SUB sem transbordar (0/66).
- **Não feito:** reencodar a música (sem ffmpeg — pedido de dependência em `docs/DEPENDENCIAS.md`). Legibilidade das
  cartas no celular (5–6 px CSS a 800×360; ampliar carta) fica para a F5.
- SUB reimportado (317/317 patches, 0 erro, verificador 0 erro/226 avisos), Salve (41/41), player reconstruído, os 3
  sites reconstruídos (SUB 174,3 MB/963 arquivos, Salve 12,6 MB/174, JANTAR 30,6 MB/532). Portão GLOBAL verde (W7, 16/10 08h45: 192 arquivos / 3.127 testes — o `logic-real` do importador precisou reconhecer as caixas das cartas como patch de layout; `docs/CONTRATO_MUDANCAS.md`, "W7").

Critérios do ROADMAP (F2a "ep1 → ep3 no celular", F2b "SUB TESTE() completo no celular", F3 "jogos online"): conferidos
no Edge emulado e no site construído; faltam só os passos do Erick — **pôr no ar** (GitHub Pages/Vercel; guia
`docs/COMO_USAR.md` §3, privado `local/PUBLICAR_SUBTESTE.md`) e **jogar num Android de verdade** (itens 8 e 9 abaixo).

## 1. Regras para todas as tarefas

As do PLANO_F0 §1 valem integralmente (donos disjuntos, portão por tarefa, pedidos + contorno, fixtures sintéticas,
nada de `npm install`, nada de commit/stash/checkout/reset/clean/restore, `prettier --write` só nos SEUS caminhos,
só encerre o Edge que VOCÊ abriu). Específicas da F2b:

1. **Módulo = só a API pública** (`@novelo/runtime/core`) + o kit (`@novelo/modules`). Nada de DOM/Node, relógio de
   parede, `Math.random`, `setTimeout`, `fetch` (`test/purity.test.ts` varre `src/**`).
2. **Simulação separada da renderização** (regra do Erick): regras e física em `src/<módulo>/{rules,sim}.ts` PUROS
   (números, `Rect`, `RandLike`), testados sem hospedeiro e com semente; o `index.ts` só liga a simulação aos objetos
   (`ObjectApi`), testado no hospedeiro FALSO (`startFakeModule` — a conformidade com o navegador é do arquiteto).
3. **Estado por execução** com `defineGame` (nunca variável solta no módulo). Estado que atravessa slides, batalhas ou
   saves mora em **variáveis DECLARADAS** no projeto (pedido à G8: nome, tipo, escopo, valor inicial) — `restoreSave`
   descarta as não declaradas.
4. **Constantes em `config.ts`** (`*_DEFAULTS`, mesmas chaves que o perfil grava em `ModuleDecl.config`), lidas por
   `configFor(ctx, DEFAULTS)`. Variante `original` (interruptor da DECISOES #10) = SÓ balanceamento: os bugs de
   travar/estado (2,25× vs 1,25× é balanceamento; índice −1 da cirurgia é bug) continuam corrigidos.
5. **Sorteio só por `ctx.rand`** (semente do jogo, vai para o save) com as funções do kit: `uniformInt` (padrão,
   DECISOES #10), `vbaRandomInt` só na variante `original`.
6. **Resultado**: `go.win()` / `go.lose()` / `go.end(<nome de outcomes>)`; o módulo NUNCA navega e NUNCA aplica
   recompensa (pular = vencer: a recompensa está nas ações do resultado, no perfil). Falha ao começar (`create`
   lançou) = erro registrado + PULAR no quadro seguinte (o jogo nunca trava — DIRECAO #20).
7. **Objetos pelo NOME** (`config.names`, convenção do VBA); objeto exigido que falta = `requireObjects` →
   `MissingObjectsError` (registrado). Objeto que o módulo controla e que tem AÇÃO própria de navegação no slide
   (overlays de vitória/morte do original: `Vitória`, `5`, `4`…) → **pedido à G8** para tirar a ação no perfil (senão
   o toque navega e descarta o módulo SEM resultado — a recompensa some). Liste-os na sua seção do CONTRACT.
8. **Controles** (DECISOES #8, DIRECAO #24): no PC, teclado e mouse como antes (as ações padrão do runtime: setas/WASD,
   `confirm` = Enter/Espaço/Z/E — as teclas do VBA); no toque, `showControls(ctx, preset)` (o player desenha, ≥ 44 px),
   `createDrag` (arrastar, zona de início, avatar acima do dedo) ou `taps`/`tapped`. Ação extra (Shift do Bird) =
   `Project.input.bindings` (pedido à G8).
9. **Status** (`src/<módulo>/index.ts`, da tarefa dona): `stub` → `beta` (jogável, em teste) → `ready` (critério de
   pronto MEDIDO). Só os `ready` entram no player publicado; os outros, com `?dev=1&modules=beta` (ou o nome).
10. **Jogar no Edge** (playwright-core, `channel: 'msedge'`; NUNCA baixar navegador): use a PRÉVIA da CLI
    (`startPreviewServer` de `@novelo/cli`, porta 0 — Vite de desenvolvimento, lê `local/projects/<id>` ao vivo e o
    player FONTE, sem gerar `packages/player/dist`) com `?dev=1&modules=<seu>&slide=<id>`; perfis: **Android emulado
    800×360 paisagem, `isMobile`/`hasTouch`, CPU 4×** (`androidContext` de `packages/player/test/support/edge.ts`) com
    toques DE VERDADE (`page.touchscreen`, arrasto por `Input.dispatchTouchEvent` do CDP) e **PC 1280×720** com
    teclado/mouse. Scripts e capturas em `local/.cache/<tarefa>/` (privado). Meça: resultado alcançado, `errors()` do
    jogo e console vazios, tempo de quadro (p95 por `requestAnimationFrame`), alvos ≥ 44 px. **Só G7 e G8 rodam
    `npm run build -w @novelo/player`** (o `dist` é compartilhado) e só a G8 roda `novelo build`/reimporta.
11. **Regras conferidas contra o VBA**: cada tarefa escreve na sua seção do `packages/modules/CONTRACT.md` a tabela
    "regra do VBA (procedimento, linha do `vba.txt`) → constante/teste no módulo", com as correções da DECISOES #10
    marcadas, e os testes `skipIf` contra os slides reais (`test/support/real.ts`). DECISOES #19 vale: mesma
    finalidade e mesma regra, não pixel.
12. **Contrato com o perfil** (o 1º entregável de G1–G6, antes do código): na sua seção do CONTRACT, um bloco
    "Para a G8" com params (`ModuleRef.params`), `config`, variáveis declaradas, resultados nomeados (`outcomes`),
    objetos exigidos, ações a tirar e onde o módulo roda (`module` × `challenge` × pausa). A G8 implementa no perfil.
13. Portão: `npm run gate -- modules --paths packages/modules/src/<seu> packages/modules/test/<seus>` (G1–G6);
    `npm run gate -- player` e `npm run gate -- runtime --paths …` (G7); `npm run gate -- importer --paths …` (G8).

## 2. Ondas e dependências

```
ESQUELETO (feito) ─┬─► ONDA A (já pode começar, em paralelo)
                   │    G1 BATALHA + DECK + LOJA     G2 LABIRINTO          G3 HELI          G4 BIRD
                   │    G5 DUNGEON/TECLADOS/PC + LABIRINTO DE HOVER         G6 CIRURGIA (Salve)
                   │    G7 ACABAMENTO F1 NO CELULAR (player + runtime/dom + patches)
                   │    G8 PERFIS — passo 1: inventário + contratos + estrutura (labirintos, pausa, textos)
                   │
                   └─► ONDA B (por módulo, quando ele chega a `beta`)
                        G8 passo 2: perfil do módulo (params, ações tiradas, variáveis) → reimportar → jogar junto com o dono
                        ► ONDA C: G8 passo 3 — INTEGRAÇÃO: todos `ready` → reimportar → build → verificar → SÉRIE INTEIRA
(arquiteto dos minigames de plantão: pedidos, API/kit/hospedeiro, CONTRATO_MUDANCAS, portão global)

W5 (15/10/2026): ONDA A FEITA (G1–G7). W6:  G8 passos 1–2  ║  G7b ENTRADA DE TOQUE NO RUNTIME  →  G8 passo 3 + G5 remede
W6 (16/10/2026): G7b, G8 (passos 1–3) e a G5 remedida — FEITAS; todos os minigames do SUB e do Salve ready
```

Dependências duras: **G2 no Edge ← G8** (as salas do labirinto viram slides de módulo e os portais/encontros viram
resultados — hoje só a sala de entrada tem o desafio); **G1 deck/loja no Edge ← G8** (o `pauseSlide` ganha
`module: deck` e os botões da pausa perdem o `unsupported`); **G3 Heli e G4 Bird com controles bonitos ← G7** (o
player desenha `split`/`dpad`; até lá, fileira simples — já funciona); **G6 ← G7** (direcional `dpad`). Batalha,
Heli, Bird e cirurgia já rodam no Edge HOJE com `?dev=1&modules=<x>` (o desafio do slide já cita o módulo).
**G8 passo 3 ← G1–G7.** Dependências macias: G4/G2 usam `createDrag` do kit (pedido ao arquiteto se faltar algo).

## 3. Matriz de propriedade

| Caminho | Dono |
|---|---|
| `packages/modules/src/{index,types,registry}.ts`, `src/kit/**`, `src/testing/**`, `test/{registry,kit-*,testing,conformance,purity,real-smoke}.test.ts`, `test/support/**`, `packages/modules/{package.json,tsconfig*.json,vitest.config.ts,README.md}`, seção geral do `packages/modules/CONTRACT.md`; `runtime/src/core/modules.ts`, `runtime/src/dom/module-host.ts`, os trechos de módulo de `runtime/src/dom/game-runtime.ts` (`runModule`, `startSlideModule`, `startOverlayModule`, `devWinModule`, toque `unsupported` com módulo), `runtime/test/dom-modules.test.ts`, `player/src/app.ts#builtinModules`, `player/test/modules.test.ts`; `docs/PLANO_F2.md`, `docs/CONTRATO_MUDANCAS.md` (seção W4 — minigames), ARQUITETURA §14 | arquiteto dos minigames |
| `packages/modules/src/{battle,deck,shop}/**`, `test/{battle,deck,shop}*.test.ts`, seção G1 do CONTRACT dos módulos | G1 |
| `packages/modules/src/maze/**`, `test/maze*.test.ts`, seção G2 | G2 |
| `packages/modules/src/heli/**`, `test/heli*.test.ts`, seção G3 | G3 |
| `packages/modules/src/bird/**`, `test/bird*.test.ts`, seção G4 | G4 |
| `packages/modules/src/hovermaze/**` (+ módulo novo, por pedido), `test/hovermaze*.test.ts`, seção G5 | G5 |
| `packages/modules/src/surgery/**`, `test/surgery*.test.ts`, seção G6 | G6 |
| `packages/player/**` (menos `builtinModules` e `test/modules.test.ts`), `packages/runtime/src/dom/**` (menos `module-host.ts` e os trechos de módulo), `runtime/test/dom-{runtime,adapters}*.test.ts`, `local/projects/*/patches/**`, seções do player e do runtime/dom nos CONTRACT | G7 |
| `packages/importer/src/profiles/**`, `packages/importer/src/actions/**` (só se um tratador/placeholder novo for necessário — T05 terminou; registre no CONTRACT do importador), `packages/importer/test/logic-*.test.ts`, seção "G8" do CONTRACT do importador; reimportar/`novelo build` dos 3 jogos; `local/F2_STATUS.md`; **W6:** `local/projects/*/patches/**` (a G7 encerrou) e a linha `status` de `modules/src/{battle,maze}/index.ts` (depois das aceitações) | G8 |
| **W6:** `packages/runtime/src/dom/browser.ts` (entrada: ponteiros, hover, gesto), o desenho do cursor no player (`packages/player/src/**` só o que a entrada precisar), `runtime/test/dom-{runtime,adapters}*.test.ts` (casos novos de entrada), seção "G7b" do CONTRACT do runtime; pedido ao arquiteto para `InputApi`/`createDrag` | G7b |
| `local/.cache/<tarefa>/**` | a tarefa |

Fora da matriz (formato, render, núcleo do runtime fora de `modules.ts`, CLI, assets, verify, editor, configs da
raiz, `scripts/**`): **pedido**, nunca edição. O formato continua congelado para a W4: precisou de campo novo? Pedido.

---

## G1 BATALHA DE CARTAS + DECK + LOJA — `src/{battle,deck,shop}/**`

- **Ler:** `vba_sub_minigames.md` §2.1–2.2; VBA `CartaCore`, `PauseCore`/`Slide4.cls`, `MundoCore.DarCarta*` (`local/
  extract/sub_ep{1,2}/vba.txt`); tabelas `cartas`, `inimigos`, `loja`, `tipos`; perfil `subteste.json` (regras
  `enemy-*`, `battle-*`, `deck-*`, `shop-*`, `params.modules`).
- **Fazer:**
  - `battle/rules.ts` PURO: tabela de tipos como DADO (as 11 vantagens do `CalcularTipagem`; `Int` do VBA nos
    multiplicadores), turno SIMULTÂNEO, Cura cura quem usou (os dois lados), limites 0..máximo, os dois a 0 → jogador
    com `bothZeroLeavesPlayerAt`, passar a vez = devolve UMA carta usada aleatória (ou aviso de deck cheio) + dano
    recebido × `passTurn.damageMultiplier` + cura `passTurn.heal` (corrigido 1,25× e +5; `original` 2,25× e 0),
    escolha do inimigo UNIFORME no deck dele com reposição (repetidos pesam mais; `original` = `vbaRandomInt` sobre
    os índices como o VBA).
  - `battle/index.ts`: mão = deck do jogador (variável da série `config.deckVar`) nos slots `Carta1..7` (imagem por
    `setImage` com o `image` da tabela de cartas, tipo pela tabela de tipos, nome/descrição em texto; `setVisibleDeep`
    — os filhos importados vêm ocultos); toque numa carta (`tappedFirst`) joga; cartas na mesa (`SuaCarta`/
    `CartaDele`), números `AddRem`/`AddRemIni` (`createFlash`), barras (HP do jogador por `createBar`, retrato do
    inimigo por `brightness`), bloqueio de toques por `turnLockS`, mudança das barras em `barUpdateAtS`; vitória →
    overlay de vitória com a recompensa REAL da tabela (o texto fixo do original podia divergir) → toque → `go.win()`;
    derrota → overlay de morte → toque → `go.lose()`; `devWin` zera o inimigo. Música: a do slide (`bgm`; não troque).
  - **Deck na pausa** (`deck/index.ts`; `Slide.module` do `pauseSlide`, SOBREPOSIÇÃO): miniaturas na ordem do deck +
    dinheiro; "Gerenciar Cartas" (cartas completas `CartaNb`, painel "apagar?" → remove da variável da série); decisão
    registrada para "apagar a última carta" (o original deixava; sem mão a batalha trava → padrão: não deixar, com
    aviso). **Loja** (`shop/index.ts` ou modo do deck — decida e registre): 5 itens da tabela da loja (`Compra1..5`),
    compra com dinheiro e deck < máximo, repetida cobra mesmo assim (`chargeDuplicate`, com o aviso), HUD de dinheiro
    na hora. Botões da pausa ("Gerenciar Cartas", "Loja de Cartas", sair/cancelar) por `tappedFirst` (o perfil tira o
    `unsupported` — pedido à G8).
  - Para a G8 (§1.12): params por batalha (`enemy`; nada mais é preciso se a recompensa continuar nas ações), ações a
    tirar (os filhos com clique do grupo `Vitória` e o overlay `5`/`4`), `Slide.module` do `pauseSlide` (`deck`),
    botões da pausa, variáveis (nenhuma nova esperada: `cards`, `Dinheiro`, `Vida` já são da série).
- **Pronto quando (medido):**
  - testes PUROS: as 11 vantagens + neutros; turno com Cura dos dois lados; os dois a 0; passar a vez nas duas
    variantes (com números); distribuição da escolha do inimigo em 30 000 sorteios: uniforme (cada carta ±1 p.p.) e
    `original` 25/50/25 (deck de 3) ±1 p.p.; mesma semente = mesma luta (sequência de turnos idêntica);
  - no FALSO, contra os slides REAIS (`skipIf`): TODO slide de batalha do ep1 e do ep2 tem os objetos exigidos e todo
    inimigo citado existe na tabela; um bot (joga a carta de maior dano esperado) vence o tutorial do ep1 e o chefe do
    ep2 com o deck inicial + as compras possíveis até ali — registre turnos médios e vida restante (balanceamento
    MEDIDO, 100 sementes, nas duas variantes);
  - no Edge (`?dev=1&modules=battle,deck,shop`, depois do passo da G8 para a pausa): Android 800×360 com toques —
    tutorial do ep1 vencido (dinheiro +recompensa da tabela, segue para o slide seguinte), uma batalha perdida (game
    over → "Recomeçar batalha" volta à introdução COM a música da batalha e a vida cheia), passar a vez, pausa no meio
    da batalha (congela; volta sem reiniciar), deck e loja na pausa (comprar, apagar, dinheiro e deck atualizados na
    batalha seguinte); PC com mouse: o mesmo tutorial; 0 erros de console/jogo; turno p95 de quadro ≤ 33 ms no
    Android 4×; alvos de carta ≥ 44 px (são ~90 pt: medir o tamanho em px de tela a 800×360);
  - seção G1 do CONTRACT com a tabela VBA → módulo; status `ready` nos três.
- **Testes:** `test/battle*.test.ts`, `test/deck*.test.ts`, `test/shop*.test.ts`.

## G2 LABIRINTO — `src/maze/**`

- **Ler:** `vba_sub_minigames.md` §2.5; VBA `LabirintoCore`, `Labirinto2`, `RandomLab`, `RetornarLabirinto`,
  `VoltouDeBatalha` (ep1 e ep2); DECISOES #8 (avatar arrastado, volta ao início se sair do caminho) e #18d (manter os
  encontros do ep2 com opção de reduzir); slides ep1 817–839 e ep2 443–454/491–512.
- **Fazer:**
  - `maze/rules.ts` PURO: caminho = UNIÃO das caixas seguras (`!`); armadilha (`#`, mesma cor) e fora do caminho =
    voltar ao ponto de início; portais por nome (`N.M` = sala de posição N, ponto `$M`), chaves (`%`), encontros (`*`,
    texto "0"/"1" = armado/usado no original), saídas (`TP FINAL`, `Porta`).
  - `maze/index.ts`: um slide = uma sala; avatar (`Galera`/`Local`) conduzido por `createDrag` (começa no avatar;
    no toque fica acima do dedo — `touchOffsetY`; no PC com o botão, e hover opcional — registre a escolha); fora do
    caminho → volta ao início (`cancel` exige novo toque); portal/saída/encontro → `go.end('<nome>')` com o destino nas
    ações do resultado (perfil), e o estado que atravessa (ponto de chegada, chaves pegas, encontros usados, ponto de
    volta da batalha) em VARIÁVEIS DECLARADAS (`config.vars`); encontros armados com `encounterChance` (com a opção
    "menos encontros" do jogador: `reducedEncounterChance`); voltar da batalha (`return`) põe o avatar onde estava;
    variante aleatória do ep2 (sala sorteada pela seta + porta → destino). `devWin` = sair pela saída.
  - Para a G8: a ESTRUTURA (o desafio hoje está em cada sala do ep1 e na ação `RandomLab` do ep2) → `Slide.module`
    em cada sala com `params` (portais resolvidos para IDs, pontos de início) e `outcomes` (portal → `setVar` +
    `goto`; encontro → `call` da batalha sorteada; saída → `goto`), as variáveis declaradas, a entrada do ep2.
- **Pronto quando (medido):** testes puros do caminho (pontos dentro/fora/na armadilha/na borda), portais e chaves;
  no FALSO contra as salas REAIS (`skipIf`): toda sala tem caminho, início e pelo menos uma saída/portal, nenhum
  portal aponta para sala inexistente, e um bot que arrasta pelo centro do caminho (busca em grade sobre a união das
  caixas) vai do início a cada saída SEM sair do caminho; no Edge (depois do passo da G8): Android com ARRASTO de
  verdade atravessa o labirinto do ep1 (12 salas, 3 chaves, um encontro vencido e a volta ao mesmo ponto) até o slide
  final, e sair do caminho volta ao início (medido: 10 tentativas, 10 voltas); o labirinto da prisão do ep2 de ponta a
  ponta com a opção de reduzir ligada e desligada (frequência medida em 200 sorteios no falso: ±5 p.p.); PC com mouse
  o mesmo; o verificador acusa MENOS inalcançáveis que hoje (as salas entram no fluxo; número registrado); 0 erros;
  status `ready`.
- **Testes:** `test/maze*.test.ts`.

## G3 HELI — `src/heli/**`

- **Ler:** `vba_sub_minigames.md` §2.3; VBA `HeliCore` (`UpdateHelicore`, `SpawnarVelha`, `ArrumarVelhas`,
  `TelaMorte`) do ep1; slides ep1 467–471.
- **Fazer:** `heli/sim.ts` PURO (helicóptero sobe/desce a `playerSpeed` limitado como no VBA, um tiro por vez saindo
  da `Saida`, velhas numa das 5 faixas a cada `spawnEveryS` andando `enemySpeed`, acerto AABB → explosão que some a
  `explosionFadePerS`, uma velha passa da borda → morte, sobreviver `durationS` → vitória; "Timerzão" em segundos
  inteiros); `heli/index.ts` com `createSpawner` (moldes `Vó1..5`), `countdownText`, `showControls(ctx,
  'upDownFire')` (↑ ↓ | Fogo — DECISOES #8), teclado (setas/WASD + Espaço/Enter/Z), overlay de morte → toque →
  `go.lose()`; `devWin`.
- **Pronto quando (medido):** testes puros com semente (spawn uniforme nas faixas em 10 000 sorteios ±1 p.p.;
  velocidades em pt/s conferidas por deslocamento em 1 s; um tiro por vez); bot no FALSO (vai para a faixa da velha
  mais próxima e atira) vence 100/100 sementes e o jogador parado perde em < 10 s; no Edge: Android 800×360 com os
  botões da tela (toques DE VERDADE nos botões, segurando ↑ enquanto toca Fogo — multitoque) vence e perde; PC com
  teclado vence; duração da vitória = 90 s de JOGO ±0,1 s mesmo com uma pausa no meio; tempo de quadro p95 ≤ 33 ms no
  Android 4× com 10 velhas na tela; "Recomeçar" volta ao checkpoint (468) sem clones velhos; 0 erros; `ready`.
- **Testes:** `test/heli*.test.ts`.

## G4 BIRD — `src/bird/**`

- **Ler:** `vba_sub_minigames.md` §2.4; VBA `BirdCore` (`BirdLoop`, `SetarBird`) do ep2; DECISOES #8 (o dedo
  controla a altura) e #18c (tocar no submarino NÃO reinicia); slides ep2 571–577 e 619–623.
- **Fazer:** `bird/sim.ts` PURO (submarino segue a ALTURA-alvo; par de canos com a moeda no vão a cada
  `spawnEveryS`, topo sorteado em `topRange` como no VBA (uniforme; `vbaRandomInt` no `original`), andando `speed`,
  some em `despawnX`; moeda +1 uma vez; cano → morte; meta `goal` → vitória; acelerador `boostAction` →
  `boostSpawnEveryS`/`boostSpeed`); `bird/index.ts`: altura do dedo enquanto toca (no mouse, sempre — `pointer().
  touch`), hitbox `Coll`, `createSpawner` do grupo `Cano` (a moeda é filha da CÓPIA: `copy.child('Coin')`), placar
  `Pontos` (`createCounter`), overlay de morte → toque → `go.lose()`. Para a G8: binding `boost` (Shift) — sem ele o
  acelerador some no PC; no toque não há acelerador (decisão registrada, ou botão — escolha e registre).
- **Pronto quando (medido):** testes puros (spawn no intervalo, colisões com a hitbox menor, moeda conta uma vez);
  bot no FALSO (mira o centro do vão do próximo cano) faz a meta em 100/100 sementes e parado perde; no Edge Android
  com o DEDO arrastando (toques reais) faz 30 pontos e morre num cano; PC com mouse o mesmo; tocar no submarino nos
  slides 574–577/619–623 não reinicia nada; p95 ≤ 33 ms no Android 4×; 0 erros; `ready`.
- **Testes:** `test/bird*.test.ts`.

## G5 DUNGEON + TECLADOS + PC + LABIRINTO DE HOVER — conferência + `src/hovermaze/**`

- **Ler:** `vba_sub_minigames.md` §2.6–2.9; VBA `DungeonCore` (teclado do ep1 547, `Alternar`,
  `VerificarCasaAssombrada`), `PcCore` do ep3; perfil (`DigitarNumero`, `enter-dungeon`, `complete-dungeon`, slides
  246/261/268, ep3 126/129/141–146); `docs/PLANO_F0.md` §3.2 (pendências da F2a 3 e 4) e o CONTRACT do runtime
  ("Labirinto de hover no toque").
- **Fazer:** PRIMEIRO conferir pelo perfil o que já funciona (o ep3 inteiro e a dungeon do ep1 já foram jogados na
  F0): teclado do ep1 (o código vem do VBA — nunca o escreva no repositório), dica que alterna (`Alternar`: o
  interruptor que não troca de cor — achado da F2a), casa assombrada (os 4 inimigos derrotados → 269), PC do ep3
  (chave mestra, teclados embaralhados, pesquisa, mensagens). O que faltar vira PEDIDO à G8 (regra de perfil) ou um
  módulo pequeno seu (pedido ao arquiteto para registrar). **Labirinto de hover do ep3** (139–147): no toque, o alvo
  só conta se alcançado ARRASTANDO desde a zona de início (hoje tocar direto no alvo passa — DIRECAO #22); paredes
  durante o arrasto voltam ao início; no PC o mouse como antes. Decida entre o módulo `hovermaze` (o `create` lê
  paredes/alvo pelo slide; pedido à G8 para tirar o clique do alvo e pôr `module`) ou regra de perfil/runtime (pedido
  à G8/G7) — registre o porquê.
- **Pronto quando (medido):** lista dos itens conferidos com evidência (slide, ação, resultado) na seção G5; no Edge
  Android e PC: dungeon do ep1 da entrada à recompensa (+dinheiro e flag na série), teclado do ep1 com o código lido
  do VBA no script, dica alternando a COR, PC do ep3 da área de trabalho ao fim; labirinto de hover: tocar direto no
  alvo NÃO passa (medido), arrastar desde a entrada passa, encostar na parede volta; 0 erros; o que virou módulo com
  status `ready`.
- **Testes:** `test/hovermaze*.test.ts` (ou o teste do lugar onde a regra ficou) + os `skipIf` contra os slides reais.

## G6 CIRURGIA DO SALVE — `src/surgery/**`

- **Ler:** `salve.md` §3.3–3.4 e §6; VBA `Core.Gameplay`/`Morrer`/`Selecionar` (`local/extract/salve/vba.txt`);
  perfil `salve.json` (regra `cursor`, `obstaculo-marcador`, `params.modules`); DECISOES #8 (direcional virtual) e a
  decisão menor do tempo (manter 5 s; o texto do tutorial que diz 10 s é corrigido — patch, pedido à G7).
- **Fazer:** `surgery/sim.ts` PURO (cursor a `cursorSpeed` pelo direcional, preso na tela, começa em `cursorStart`;
  passar por cima seleciona e a seleção persiste; confirmar na `#1` → vitória, na `#0` → morte; confirmar sem
  seleção NÃO trava (correção do índice −1; a variante `original` não reproduz o travamento — o perfil hoje grava
  `original.confirmWithoutSelection: "crash"`: ignore e peça à G8 para tirar, §0); tempo `timeLimitMs`;
  obstáculos `&N` vai-e-volta a `obstacleSpeed` invertendo a cada `obstacleFlipMs`, começando na direção do texto
  (`>`/`<`) e na posição do `*N` → encostar = morte); `surgery/index.ts`: destaque com `highlight(selectedColor)`, barra
  `Morte` (a animação do slide já dura 5 s; confira que bate), `showControls(ctx, 'dpadConfirm')`, teclado
  (setas/WASD + Enter/E/Z/Espaço), mouse NÃO move o cursor (como no original; clique confirma).
- **Pronto quando (medido):** testes puros (seleção que persiste, confirmar sem seleção, obstáculo invertendo no
  tempo certo, morte por tempo em 5,0 s de JOGO ±1 quadro); no FALSO contra os slides REAIS (`skipIf`): todos têm
  `Cursor`, opções e a barra; nenhum obstáculo começa em cima do cursor; um bot vai até a `#1` e confirma dentro do tempo
  em TODOS; no Edge: Android com o direcional virtual (toques reais) passa uma cirurgia com obstáculo e morre em outra
  (→ slide de morte → checkpoint); PC com teclado o mesmo; 0 erros; `ready`.
- **Testes:** `test/surgery*.test.ts`.

## G7 ACABAMENTO F1 NO CELULAR — `packages/player/**`, `runtime/src/dom/**`, `local/projects/*/patches/**`

- **Ler:** `local/F0_STATUS.md` §6 (achados da aceitação), `docs/PLANO_F0.md` §3.2 (pendências da F1),
  `docs/VERIFICACAO.md` §6, os CONTRACT do player e do runtime (`dom`), DECISOES #1, #2, #8, #9, #16.
- **Fazer:**
  1. **Controles dos módulos** (`GameUi.controls(spec, press, { layout })`): `row` (como hoje), `split` (movimento à
     esquerda, ações à direita — Heli) e `dpad` (cruz à esquerda + ações à direita — cirurgia); ≥ 44 px (direcional
     ≥ 56 px), MULTITOQUE (segurar ↑ e tocar Fogo ao mesmo tempo; captura do ponteiro por botão), sem roubar o gesto
     do palco, só em aparelho de toque, some quando o módulo termina; respeita as faixas seguras.
  2. **Opções dos módulos** nas Configurações: `projectModules(project)` → um interruptor por `ModuleOption` dos
     módulos declarados (grava `prefs.modules[id][key]`), ao lado de "Pular minigames"; e no painel dev (F2) o botão
     **"Vencer minigame"** (`game.devWinModule()`).
  3. **❚❚ em tela 16:9** (achado 5): o botão de pausa não cobre a seta "»" da caixa de fala do SUB nem nenhum alvo
     de clique quando não há faixa lateral (semitransparente num canto livre ou fora do palco).
  4. **Campo de texto no celular** (achado 6, a chave mestra do ep3 com 25 px no terço de baixo): ao tocar, o campo
     não fica coberto pelo teclado virtual (folha de entrada do player no topo, ou rolar/elevar — escolha e registre).
  5. **Textos sobrepostos do ep3 com a fonte substituta** (achado 7, s2761/s2779): correção por PATCH de conteúdo em
     `local/projects/subteste/patches/` (tamanho/caixa) ou `sizeAdjust` da substituição — sem pixel-hunting.
  6. **Disclaimer do VBE no launcher** (achado 9): patch (padrão: esconder; o Erick pode pedir outro texto).
  7. **Tela do código de save** (DECISOES #9): na pausa/título — mostrar e copiar o código do slot, colar um código e
     carregar, exportar/importar ARQUIVO; recusa código de outro jogo com mensagem clara.
  8. **PWA offline por capítulo**: "Baixar capítulo para jogar sem internet" em Capítulos (pedaços, imagens, mídia e
     faixas de música do capítulo no Cache Storage, com progresso e tamanho; "Remover"); conferir junto o fluxo de
     atualização do service worker.
  9. **Botão de tela cheia** (DECISOES #16): no título e na pausa, onde houver Fullscreen API (escondido onde não há).
  10. **Texto de jogador nos cartões de desafio** (achado 8): o texto vem do PERFIL → a G8 reescreve (pedido); a G7
      confere o cartão a 800×360 (título + descrição sem jargão, botões ≥ 44 px) e cobre por patch o que sobrar.
- **Pronto quando (medido):** testes happy-dom de cada tela/controle (layouts, multitoque por eventos de ponteiro,
  interruptores gravando o perfil, código de save ida e volta, botão de tela cheia escondido sem a API); no Edge
  (site CONSTRUÍDO pelo `novelo build` sobre um `player/dist` NOVO, servido em subpasta): Android 800×360 e **16:9
  (960×540 com toque)**: o ❚❚ não intersecta NENHUM objeto com ação nos slides do SUB/Salve/JANTAR (varredura pelo
  hit test em todos os slides, número registrado); campo da chave mestra: com a viewport visual reduzida a 50 % (o
  teclado), o campo continua visível (retângulo medido) e aceita a senha; `novelo fidelity subteste --slides <os 2>`
  sem achados de texto; launcher sem o disclaimer; código de save: slot 1 → código → apagar o armazenamento → colar →
  Continuar = mesmo slide e variáveis (e arquivo idem); offline: baixar o ep3 → `context.setOffline(true)` → Novo
  jogo no ep3 → 30 slides sem requisição falha (bytes baixados registrados por capítulo); tela cheia liga/desliga
  (`document.fullscreenElement`); controles `split`/`dpad` medidos (≥ 44/56 px, multitoque); portão do player (com
  `player-e2e`) e do runtime verdes; seções dos CONTRACT.
- **Testes:** `player/test/{player,e2e-*}.test.ts` (seus), `runtime/test/dom-{runtime,adapters}*.test.ts`.

## G7b ENTRADA DE TOQUE NO RUNTIME (W6) — `runtime/src/dom/browser.ts` (+ o desenho do cursor no player)

**Estado (16/10/2026): FEITA** — §0, "Estado no fim da W6"; detalhe no `runtime/CONTRACT.md`, seção G7b.

Tarefa nova da W6 (15/10/2026): junta os pedidos de ENTRADA que a G7 deixou sem resposta ao encerrar. Sem campo novo no
formato; muda só como o runtime trata ponteiros nos casos abaixo.

- **Ler:** `packages/modules/CONTRACT.md` — "G5 — pedidos" 7 e 8 (a especificação inteira), seções G5 ("Precisão
  exigida do dedo", "Cursor de toque — protótipo medido"), "G2 — pedidos" 6, "G4 — pedidos" 6(b) e 7; o modelo
  executável `packages/modules/src/hovermaze/cursor.ts` (`createTouchCursor`, `fingerStrokes`) e o protótipo medido
  `local/.cache/g5/cursor/edge-cursor.ts`; FORMATO §6 (teste de toque normativo, hover por arrasto, `StartZone`);
  DIRECAO #22/#24; DECISOES #8.
- **Fazer:**
  1. **Cursor de toque nos slides com `touch.startZone`** (G5, pedido 7): só no toque/caneta; o ponto do hover vira um
     CURSOR que nasce no centro da zona de início (a cada entrada no slide), anda RELATIVO ao dedo (ganho 1/4 —
     medido; aceleração opcional até 1/2), preso no palco, com varredura contínua (sem teletransporte); avaliado a cada
     quadro também com o dedo fora da tela; desenhado pelo player (≥ 44 px, ponto de teste no centro); toque SEM
     arrasto (≤ 12 px) continua sendo clique no ponto do DEDO; a zona deixa de ser alvo do dedo. No mouse nada muda.
  2. **Mouse nos slides com `touch.startZone`** (G5, pedido 8): fora do palco o ponto do hover é o da BORDA mais
     próxima, varrido; o 1º ponto depois de carregar/trocar de slide é varrido desde a última posição conhecida.
  3. **2º dedo durante um arrasto** (G2 pedido 6, G4 pedido 7): com um gesto de arrasto ativo num slide de MÓDULO, o 2º
     ponteiro não toma o gesto (menos para TOCAR em botões/objetos com ação — ❚❚ e `Pontos` continuam pausando) e,
     quando sai, o 1º dedo segue guiando; OU `pointer()` expõe um contador de gesto e o `createDrag` do kit encerra o
     arrasto quando ele muda (pedido ao arquiteto para `InputApi`/`kit/input.ts`). Escolha e registre.
  4. **❚❚ com o MOUSE em módulo em que o cursor é o avatar** (G4, pedido 6b): o ❚❚ por cima do palco não pode ficar no
     caminho (opção do módulo ou ❚❚ só na faixa lateral quando o ponteiro é mouse); Esc continua pausando.
- **Pronto quando (medido):** testes happy-dom de cada caso (cursor relativo com ganho, varredura do cursor, toque
  sem arrasto = clique no dedo, borda do palco no mouse, 2º dedo perto e longe sem mover o avatar); no Edge, Android
  800×360 com CPU 4× e toques REAIS (CDP — `touchEnd` lista os pontos que SAEM): um dedo com erro σ 4 px passa os 4
  labirintos medidos pela G5 (SUB 141 e 146→147, JANTAR 215 e 525) em ≥ 15/16, tocar direto no alvo não faz nada,
  reta até a parede volta ao início; mouse: o atalho do JANTAR 215 pelas bordas fecha; Bird/labirinto com 2º dedo:
  0 saltos; 0 erros; portões do runtime e do player verdes; seção no CONTRACT do runtime.
- **Testes:** `runtime/test/dom-{runtime,adapters}*.test.ts` (casos novos), `player/test/*` do cursor.

## G8 PERFIS + INTEGRAÇÃO DOS MÓDULOS — `importer/src/profiles/**`, `importer/src/actions/**`, `importer/test/logic-*`

**Estado (16/10/2026): FEITA** (passos 1–3; a batalha `ready` e o portão global pelo arquiteto de plantão) — §0, "Estado no
fim da W6"; detalhe no `importer/CONTRACT.md`, seção G8, e em `local/F2_STATUS.md` (privado).

- **Ler:** CONTRACT do importador (T05: perfis, placeholders, tratadores), FORMATO §11.1, §5.5, `packages/modules/
  CONTRACT.md` (os blocos "Para a G8" de cada tarefa), `docs/VERIFICACAO.md` §4–§5, `local/F0_STATUS.md`.
- **Fazer:**
  - **Passo 1 (já):** inventário de TODO slide/ação de minigame (por módulo: slides, objetos com ações que o módulo vai
    controlar, params que o VBA/slide dá) em `local/F2_STATUS.md`; reescrever os títulos/descrições dos cartões como
    TEXTO DE JOGADOR (achado 8; o cartão continua sendo o modo história); preparar a ESTRUTURA: salas do labirinto
    do ep1 e do ep2 como slides de módulo (params com portais/inícios resolvidos para IDs; `outcomes` portal/encontro/
    saída), `module: deck` no `pauseSlide` dos 3 episódios e os botões da pausa sem `unsupported`, binding `boost`
    (Shift) do Bird, variáveis declaradas pedidas pelas tarefas.
  - **Passo 2 (por módulo em `beta`):** params extraídos do VBA/slides, ações próprias tiradas dos objetos que o módulo
    controla (overlays de vitória/morte), `config` do perfil conferido contra o `*_DEFAULTS` do módulo (mesmas chaves;
    `original` só com balanceamento — tirar o `confirmWithoutSelection: "crash"` da cirurgia, §0), `module` ×
    `challenge` (o cartão fica como queda do modo história), teste
    `logic-*` que confere TODOS os slides do módulo no projeto gerado; reimportar (`novelo import subteste`/`salve`),
    `novelo verify` (0 erros), jogar o módulo junto com o dono no Edge.
  - **Passo 3 (integração, todos `ready`):** reimportar os 3 jogos, `npm run build -w @novelo/player`, `novelo build`,
    `verify`, `fidelity` dos slides de módulo (checagem de sanidade), e **jogar a SÉRIE INTEIRA** no Edge pelo site
    construído (Android emulado 800×360 + PC 1280×720): launcher → ep1 → ep2 → ep3 com UM save da série (dinheiro e
    cartas atravessando — DECISOES #9), cada minigame jogado DE VERDADE pelo menos uma vez por aparelho (bots das
    tarefas, por toque/teclado reais) e os demais vencidos com `devWinModule` (registrado qual foi qual); Salve com
    as cirurgias; modo história (preferência "Pular minigames") ainda passa tudo pelo cartão.
- **Pronto quando (medido):** `logic-*` verdes (inclusive: nenhum objeto controlado por módulo com ação de
  navegação; todo slide de módulo com params válidos; textos de cartão sem jargão — lista de palavras proibidas);
  reimportação dos 3 jogos com 0 erros e 0 avisos de integridade, verificador com 0 erros e inalcançáveis do SUB
  MENORES que os 52 da F0 (registrar quantos e quais restam); playthrough da série: todas as fases ok, 0 erros de
  console/jogo, 0 travas, dinheiro/cartas iguais ao esperado na entrada do ep2 e do ep3, tempos de quadro dos
  minigames registrados; `local/F2_STATUS.md` com a tabela por capítulo (como o `F0_STATUS.md`); critério do ROADMAP
  da F2b ("SUB TESTE() completo no celular") conferido no Edge — o teste no Android de verdade fica para o Erick.
- **Testes:** `importer/test/logic-*.test.ts` (seus).
- **W6 (15/10/2026) — lista de entrada da G8** (fonte: blocos "Para a G8" de cada seção do
  `packages/modules/CONTRACT.md` e "Estado no fim da W5" acima): G1 (cliques dos overlays, casa assombrada no
  `onWin`, `colorOps`/`stretchInsets` da batalha, `module: deck` nos 3 `pauseSlide`), G2 (estrutura das 20 salas +
  `maze_return = []` na prévia e nas setas; referência executável `local/.cache/G2/structure.ts`), G3 (s726: `5` e
  `Explo`), G4 (s573: `4` sem ação, `boost` = Shift; NÃO tirar a pausa do `Pontos`), G5 (`hide` do Assassinar no
  `onWin`/`onSkip` de s497/s507/s523/s436; `hoverGoals` SÓ junto com o cursor da G7b), G6 (adotar o arquivo de patches
  pronto + tirar o `crash` do `salve.json`), G7 (reimportar SUB e Salve: 52/52 e 3/3 `applied` no `import/report.json`).
  O `logic-real.test.ts` (seu) ganhou na W5, do arquiteto, a regra dos patches SÓ DE LAYOUT (`layoutPatches`: conferidos
  no `integration-real`, não no conversor mínimo) — mantenha ao mexer no arquivo.

---

## 4. Perguntas abertas ao Erick (não bloqueiam; o padrão escrito vale até ele responder)

1. **Apagar a última carta do deck** (G1): o original deixava e a batalha seguinte travava sem mão. Padrão: não
   deixar (aviso).
2. **Acelerador do Bird no celular** (G4): o original usava Shift. Padrão: sem acelerador no toque (o jogo é jogável
   sem ele); no PC, Shift como antes.
3. **Labirinto no PC** (G2): o cursor era o avatar (sem botão). Padrão: arrastar com o botão (igual ao toque) e,
   opcional nas Configurações, "seguir o mouse" como antes.
4. **Disclaimer do VBE no launcher** (G7): padrão esconder; trocar por outro texto se você quiser.
5. **Balanceamento original** (G1): o interruptor aparece nas Configurações para quem quiser a batalha antiga
   (2,25×, sem cura, sorteio do VBA). Padrão: desligado.
6. **Chefe do ep2 com o deck inicial** (G1, W5): com as regras conferidas contra o VBA, o bot vence o chefe com o deck
   inicial + compras em 2–9/100 (sem nenhuma carta do caminho) e em 65–68/100 com 7 das 10 cartas OPCIONAIS do caminho
   (medido: `local/.cache/g1/w5final/balance.log`). Padrão: manter os números do original e medir o critério com o
   deck de quem pega as cartas do caminho (o teste exige ≥ 60/100). Alternativa (b): chefe com 68 de vida (57 na
   variante original) → 60/100 só com o deck inicial — mudança de tabela, pedido à G8.
7. **"Menos encontros no labirinto"** (G2, W5): padrão — reduz só os encontros ALEATÓRIOS (a prisão do ep2, escopo da
   DECISOES #18d); os FIXOS da rede do ep1 continuam (cada vitória dá Dinheiro, que atravessa a série). Se preferir
   que derrube também os fixos, é uma linha em `maze/rules.ts#armChance` + 2 testes. (Para a DECISOES, quando o Erick
   confirmar — o arquiteto não edita aquele arquivo.)
8. **JANTAR, a fala antes do labirinto das cobras (slide 214) no TOQUE** (G8, W6): o original só avançava pelo ▶ (que
   fica em cima da entrada do labirinto 215); a conversão tinha promovido o slide a "tocar em qualquer lugar", e no PC
   o clique fora do ▶ entrava no labirinto e voltava na hora (ou pulava o labirinto). Padrão (patch da G8): o 214 só
   avança pelo ▶ nos dois aparelhos, como no original — no toque este UM slide de fala deixa de avançar tocando em
   qualquer lugar (DECISOES #8). Se preferir o "qualquer lugar" de volta no toque, é uma mudança no runtime (o mouse
   fica inerte no labirinto até entrar na zona de início — pedido 4 da G8) e o patch sai.
9. **Teste num Android DE VERDADE** (W6): a série publicada do SUB do começo ao fim, o Salve e o JANTAR; o cursor de
   toque dos labirintos de hover (o ganho de 1/4 do movimento do dedo, o desenho, os ~46 traços do intestino do JANTAR
   525 — se cansar, a aceleração opcional até 1/2 é uma opção do runtime a ligar e medir de novo). Tudo foi conferido no
   Edge emulado (800×360, toques reais); falta o aparelho.
