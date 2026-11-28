# Plano da F6 — lógica sem código e scripts, tarefas paralelas por agente

> **Nota do rename (W19, 24/10/2026):** documento HISTÓRICO, escrito quando o projeto se chamava **Novelo** — o texto
> fica como estava. Hoje é **VNbobo** (decisão #23): `@novelo/*` → `@vnbobo/*`, `npm run novelo` → `npm run vnbobo`
> (o antigo continua), `Novelo.cmd` → `VNbobo.cmd`, `NOVELO_*` → `VNBOBO_*` (as antigas ainda valem), `/__novelo/` →
> `/__vnbobo/`, `window.__novelo*` → `window.__vnbobo*`. O que manteve o nome de propósito (o formato `novelo/1`, as
> chaves gravadas no navegador, o canal da atualização…): `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".

> Para disparar os agentes da F6 DEPOIS do fechamento da F5 (V08 + portão global). Mesma linha do `docs/PLANO_F0.md`,
> do `docs/PLANO_F4.md` e do `docs/PLANO_F5.md`: cada tarefa tem DONO (caminhos que só ela edita), dependências,
> critérios de pronto MEDIDOS e testes esperados. Leia antes de qualquer tarefa: `CLAUDE.md`, `docs/DECISOES.md` (#11,
> #12, #19), `docs/ARQUITETURA.md` (§7, §14), **`docs/F6_DESENHO.md` inteiro** (o CONTRATO proposto da F6 — tipos,
> semântica, interface, segurança; vira FORMATO §5.9 na L00), `docs/FORMATO.md` (§4.2, §5.1, §5.5–§5.7, §6, §8, §9,
> §10), `docs/EDITOR.md` (§0, §4, §8.4, §11, §13; tarefas do editor: também `docs/PLANO_F4.md` §1 — as regras do editor
> valem aqui) e o `CONTRACT.md` do pacote em que vai trabalhar (a SUA seção). A análise (privada) é a origem das regras:
> `local/analise/analise-engine-vn.md` §4.5 (lógica em 3 camadas) e §6; `local/analise/relatorios/jantar.md` §5.6,
> §5.13 e recomendações 7–9; `local/analise/relatorios/vba_libs.md` §4 (o VBA que o Erick escreve hoje).
>
> **Revisão W10** (duas revisões — engenharia e usuários): este texto já incorpora os achados (1 bloqueador de
> segurança, 23 maiores, 14 menores). O que mudou de mais visível: o bloqueador do empacotador (§0 "Pedido urgente",
> L04 (h)); a guarda passa a ser UMA constante nos 13 lugares que validam (§1.1); orçamentos com caminho de referência
> passo a passo, medidos como o E14 (Anexo A); roteiros por RÓTULO visível e Pesquisar comandos (§1.2); teste de
> vocabulário com o amigo antes de congelar nomes (T0, Anexo B); nomes novos ("Regras do Slide", "Temporizadores",
> "Mostrar na sequência só quando…" — "Gatilho" fica só para animação); HUD visível no palco e nas miniaturas; caixas
> "Mudar variável"/"Dar item" no modo Objeto; "Minigame deste slide"; ponte VBA → script. Discordâncias registradas em
> §6.1.

Critério da fase (ROADMAP): **o amigo do JANTAR faz placar e inventário SEM copiar slide** (DECISOES #12) e **o Erick
escreve minigames/lógica em JS/TS dentro do editor** (DECISOES #11; análise §6: "você cria minigames no editor"). O
automatizável vira a L11 — inclusive numa CÓPIA do JANTAR (L11 (c)). O teste com as pessoas e o Android de verdade são
MANUAIS (`docs/TESTE_COM_PESSOAS.md`, seção F6 — rascunho no Anexo B). **Sem as pessoas, a F6 fecha "no que é
automatizável" (como a F4) e o critério do amigo continua ABERTO** — e o teste com pessoas da F4 (E14) também ainda
não aconteceu: a F6 empilha conceitos novos sobre uma interface que nenhum dos dois usou, por isso o T0 (vocabulário,
10 min) vem ANTES de congelar a interface de L06–L08.

## 0. Estado de partida (o que a F6 encontra — conferido no código e medido em 17/10/2026)

**A F6 começa em cima de muita coisa pronta.** Nada abaixo é para reescrever (regra 1):

| Peça | Onde | Estado |
|---|---|---|
| Condições em objetos | `ObjectBase.visibleWhen`/`enabledWhen` (FORMATO §6) | no formato, no runtime (`baseVisible`, amostrador) e no render; **sem interface** no editor (só aparecem no JSON) |
| Condições em ações | `when` em toda ação, `if {cond, then, else}` | runtime; o editor (E11) tem o "Quando…" e as sublistas recuadas |
| Variáveis | `VariableDef` série/capítulo, `aliases`, `max` | formato/runtime/saves; painel Variáveis v1 do E11 (criar, renomear com `aliases` trocando os usos que o percurso À MÃO de `doc/commands/variables.ts` conhece, excluir sem uso, "Onde é usada?") |
| Tabelas | `TableDef` + `data/<id>.json` + `table(id, chave, campo)` | formato/runtime/build (os `.lab` do SUB viraram 4 tabelas); **sem editor** — e o documento do editor (`EditorDoc`) não carrega `data/` |
| Ações sem código | `ACTION_CATALOG` (42 ações, `satisfies Record<Action['do'], ActionUi>`), Link (Ctrl+K), Configurações de Ação (painel), construtor de condição (`actions/condition.ts`), regras do `ui` e do menu | E11 FEITO e medido (SUB 5.699 listas / Salve 878 / JANTAR 1.889 reabertas e gravadas sem diferença). No modo Objeto, "Somar 1" num botão só sai por **"Lista de ações (avançado)"** (`ActionsPane.tsx:312`); "Dar item…"/"Tirar item…" pedem o item DIGITADO entre aspas (`catalog.ts:504/519`); "Executar script" pede o nome da função e "Argumentos (JSON)" (`catalog.ts:806–807`) |
| Controles | `control label` (modelo `{…}`), `control textInput`, `hotspot`, `prompt` | Inserir › Jogo (E11) |
| Escolhas | `Slide.choices` com `enabledWhen` e `disabledColor` | runtime + `setChoices` do E11 |
| Saves e derrota | `save`/`load`/`checkpoint`/`retry`/`gameOver {slide?, offerRetry}` | runtime + player |
| Pausa sobreposta | `Chapter.pauseSlide` | runtime/render/verificador (é a máquina que o HUD reaproveita) |
| Módulos | `ModuleContext` (`runtime/src/core/modules.ts`), `@novelo/modules` (8 minigames, kit `define/config/rng/collide/sprites/timers/input/hud`), registro `builtin:` | F2b FEITA; `deck`/`shop` configuráveis por `ModuleDecl.config`; **o modo Slide das Configurações de Ação não tem nada de `Slide.module`** (Se vencer/Se perder só pelo JSON do Objeto) |
| Scripts do projeto | `ModuleDecl.entry = "scripts/…"` validado; `novelo build` JÁ empacota em `game/scripts/<id>.js` (`bundleScriptModule`, rolldown do Vite 8) e lista em `BuildManifest.scripts`; a prévia da CLI também | **o player não carrega** e o runtime responde `runScript` com "scripts ainda não existem (F2b)" (`game-runtime.ts:1825`). **Empacotar executa código do projeto no Node** — ver "Pedido urgente" abaixo |
| Verificador | `@novelo/verify` (`buildFlowGraph`, `verifyProject`), em Worker no editor (E13, 22 KB gzip) | FEITO; `flow.tapAnywhereMenu` só como regra LOCAL do editor (`actions/lint.ts`) |
| Mapa | `@xyflow/react` 12.12.0 (MIT) instalado | não usado |
| Guia Desenvolvedor | aba Desenvolvedor oculta (`view.developer`), JSON do Objeto; grupo Código `pending: 'F6'` | sem editor de código (dependência nova = pedido) |
| Pontos de extensão que a F6 usa | `*.format.tsx` (Formatar), `./roles*.tsx` DENTRO de `panes/selection/`, `*.strip.tsx` (selos e camadas da faixa de miniaturas e da Classificação — V06/V09), `canvas/layers/*.tsx`, `*.menu.ts`, `*.ribbon.tsx`, `*.overlay.tsx`, `*.bottom.tsx`, `commands-ui/*.commands.ts`, `panes/*/pane.tsx`, guias contextuais (`ribbon/tabs.ts` `contextual`) | existem; as rotas do servidor local são uma lista FIXA (`dev/project-server.ts:227` e `launcher/package.ts:176`: `publish-route.ts`, `preview-route.ts`) |
| Pesquisar comandos | `commands-ui/registry.ts` `search` | casa SÓ rótulo + dica: "placar", "mochila", "vida" não acham nada da F6 sem palavras-chave |
| Depuração da prévia | painel **F2** (`preview/session.ts`, "Depuração (F2)", com as variáveis) | acessível a qualquer um na prévia; a F6 o usa para "o que disparou / o que está esperando" |

**Medido nesta fase** (detalhe e fontes: `docs/F6_DESENHO.md` §D9; Node 26, máquina com outros agentes rodando):
- Censo da lógica: **SUB** 11 variáveis, 4 tabelas, 6 módulos, 3 pausas, 249 `if`, 66 `setVar`, 10 `giveItem`, 327
  `unsupported`, 582 slides com `afterMs`, 23 slides com módulo e 39 com desafio; **Salve** 1 variável, 5
  `enabledWhen`, 10 escolhas, 13 desafios; **JANTAR** 0 variáveis e 0 lógica — o "estado" dele é cópia de slide
  (placar do basquete por slide, fichas do cassino em slides separados, o "tablet" de inventário em 3 cópias, 12 telas
  de derrota, 79 "lixeiras" de save, 13 QTE por `afterMs` → slide de falha logo a seguir — `jantar.md` §5.6/§5.8/§5.13).
- Tabelas do SUB: `cartas` 66 × 4, `inimigos` 17 × 3, `loja` 5 × 2, `tipos` 10 × 1.
- Verificar hoje: SUB 280 achados (3 rodadas: 476–640 ms; **9 rodadas no mesmo processo, revisão: 356–1.049 ms,
  mediana 893** — a dispersão ~3× torna inúteis critérios de "≤ 1,1×" em rodada simples; ver regra 15); Salve 6 em
  93–119 ms; JANTAR 63 em 616–673 ms.
- Mapa condensado (cadeias lineares, sem pausa): **SUB 304 blocos / 840 arestas**, Salve 164 / 396, JANTAR 139 / 233;
  `buildFlowGraph` do SUB 157 ms.
- Scripts: o Heli da análise §4.5 passa no TS 7 estrito contra o `ModuleContext` REAL com 3 ajustes (360–465 ms por
  verificação); empacotar 1 script = 27–88 ms → 769 bytes (revisão: importar o Vite 180 ms + 1º build 80–100 ms, depois
  17–21 ms por script); `stripTypeScriptTypes` do Node 26 = 0,57 ms; `tsc --emitDeclarationOnly` em `modules.ts` =
  0,46 s, mas gera 3 `.d.ts` que importam `@novelo/format` (não autocontidos).
- Regras (revisão): 200 condições compiladas avaliadas no Node 26 = mediana 0,027 ms, p95 0,09 ms (o cache de
  expressões de `core/actions.ts` já existe).
- Editor: JS principal 2,91 MB (862,6 KB gzip); `@xyflow/react` ~60 KB gzip; CodeMirror 6 128,7 KB gzip × Monaco
  ~11,5 MB minificados (§D7.1); pacote portátil 57,8 MB (sem Vite/rolldown nem o TS 7 nativo).
- Custos de interface JÁ medidos que os orçamentos usam (Anexo A): criar variável = 4 cliques (E11 passo 5); "Somar 1"
  num objeto pela lista = 5 cliques + 2 de seleção (E11 passo 5); "escolha do zero" = 18 cliques (E14, novato).

**Quando começa:** a F5 (W9, onda 2: V03, P02, V09, V07; depois V08) edita `packages/format`, `runtime`, `player`,
`verify`, `cli` e o editor AGORA. A F6 só dispara depois do **fechamento da F5** (V08 + portão global + a guarda da
F5 em `accept`), com os pacotes liberados pelo arquiteto de plantão no `docs/CONTRATO_MUDANCAS.md`. Até lá este plano é
só documento — **menos o pedido urgente abaixo**, que não espera a F6.

### Estado no fim da ONDA 1 (W13, arquiteto da F6 de plantão, 19/10/2026)

**Onda 0 e onda 1 FEITAS**, cada tarefa com implementação, verificação independente e correção final: L00 (formato),
L01 (esqueleto do editor), L02 (runtime/render: m1a, m1b, m2), L03 (verificador + `buildMapGraph`), L04-A (empacotador
seguro, CSP, guarda da CLI), L05 (Variáveis e Dados em grade), L06 (condições e regras na interface). O plantão:
decidiu os pedidos das sete (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 1"); fez o que os marcos da onda 2
esperam — barris (`@novelo/runtime/core` com a lógica e os scripts, `@novelo/verify` com o `buildMapGraph`,
`@novelo/cli/site` com o empacotador e a CSP, `@novelo/modules/kit`), a guarda do PLAYER (`ENGINE_ACCEPT` no `app.ts`,
com o e2e do player na fixture `logic` — o critério comum L02 × L04) e do IMPORTADOR (`IMPORT_GUARD`), a prévia do
editor com as tabelas do documento (fecha o L05 (d)) e o teste de contrato com a lógica; e **LIGOU a gravação da lógica
da F6 no editor** (`F6_ON_DISK`, regra 4) e os patches da F6 nos importados (`F6_PATCHABLE`, regra 7 — fecha a metade
DEPOIS do L06 (e)). Aplicou também os ganchos G5, G9, G11 e G12 da F7 (PLANO_F7 §2.2), cujo dono (L01/E08) fechou. A
guarda do FORMATO continua `refuse` por padrão até a L11. Entrada de cada tarefa da onda 2: §2, "Entrada da onda 2".

### Estado no fim da ONDA 2 (W13, arquiteto da F6 de plantão, 21/10/2026)

**Onda 2 FEITA**, cada tarefa com implementação, verificação independente e correção final: L04-B (o site publicado joga
os scripts: carregador no player, "Baixar capítulo" com scripts e imagens por expressão, CSP no fonte, G3 da R1), L07
(framework de componentes + Escolha, Teclado de senha, Campo de Texto, Contador, Ponto de save, Game over), L08 (HUD do
Capítulo no jogo, no palco e nas miniaturas; Barra, Temporizador/QTE, Inventário, Deck, Loja), L09 (Mapa do Jogo, só
visão, num Worker) e L10 (guia Desenvolvedor com o CodeMirror 6: Editor de Scripts, Console, confiança, ponte VBA). O
plantão decidiu os pedidos das cinco (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 2") e aplicou: o **bloqueador
da L08** (o HUD sem o véu da pausa no player — a F6 pode publicar jogo com HUD), a regra do service worker para os
scripts (reabrir sem rede um capítulo baixado joga o minigame de script), o nome do local no slot (`SaveAction.label`),
"um toque não vale para dois slides" (V08 (4)), a LINHA do script nos erros de minigame, "Escolhas" oferecendo "Criar
escolha…", o Novo Slide fora da seção do HUD, os atalhos do palco/miniaturas desligados num modo de tarefa (o Mapa) e a
área do Normal sem pintar por baixo dele; da F7, o **G14** com a NOVA linha de base dos 3 sites em `local/dist`. O
formato não mudou (congelado enquanto a F7 roda: G4, G13 e a função `left()` vão juntos para a próxima abertura). A
guarda do FORMATO continua `refuse` por padrão — vira `accept` na L11. Entrada da L11: §2, "Entrada da L11".

### FECHAMENTO da F6 (W13, arquiteto da F6 de plantão, 21/10/2026) — FEITA no que é automatizável

**Onda 3 FEITA**: a **L11** (aceitação) com implementação, verificação independente (`needs_fixes`, 3 majors + 3
minors) e correção final — os números estão no `packages/editor/CONTRACT.md`, seção L11. O que ela provou no Edge (build
de produção, contado como o E14-novice): (a) o **placar sem copiar slide** em 36 cliques, 0 tecla de comando, 7
caracteres (~60 s) contra 67 cliques da linha de base (razão 0,54 ≤ 0,6), jogado no Android emulado com save/carga pela
pausa; (b) a **mochila** em 55 cliques, 34 caracteres, 0 aspa; (c) a **reforma numa CÓPIA do JANTAR** pela interface,
a partir de um plano ESTRUTURAL (`{Placar}` 1× no HUD, grades do tablet 3 → 1, contadores copiados 143 → 124, o HUD só
nos 25 slides do minigame, 0 achado novo; jogada na prévia); (d) o **Heli como script** (98 linhas; F5 em ~0,45 s;
recarga p95 ~0,25 s; erro aparece e some em ~0,85 s; Publicar; vence e perde no Android emulado; 0 CSP; 100/100
sementes); (e) sem regressão (E14 6/6, V08 ×6, L06/L07/L08); (f) a revisão adversarial — com o **Publicar perguntando
pela confiança** e a **variável padrão = a recente** corrigidos na correção final; (g) a Pesquisar comandos pela tabela
da §1.2 (57/57); (h) `docs/TESTE_COM_PESSOAS.md` §9 e `docs/COMO_USAR.md` §7.

O plantão do fechamento: conferiu a **saída da guarda** (o padrão dos validadores é `accept` desde a L11; `refuse` só
explícito; `ENGINE_ACCEPT` continua a constante) e a fechou com um teste de contrato do REPOSITÓRIO inteiro
(`format/test/f6-close.test.ts` — achou 2 lugares fora do editor sem a constante: a fidelidade, corrigida, e a R1 da F7,
pedida); `F6_ON_DISK` e `F6_PATCHABLE` continuam ligadas (o editor grava a lógica; num importado, as propriedades da F6
viram patch); o HUD de exemplo do "Novela visual" continua DESLIGADO (decisão 2 da L11 — pergunta ao Erick); ratificou
os arquivos que a L11 tocou fora da matriz; decidiu os pedidos (`docs/CONTRATO_MUDANCAS.md`, "W13 — F6: fechamento" e
"Pedidos da W13 — fechamento da F6") e rodou o portão GLOBAL — **verde, 0 vermelho** (21/10, 19h04–19h28: typecheck 27/27; 416 arquivos + 3 pulados / 5.900 testes verdes; Prettier). **Nenhum save, perfil ou versão do formato mudou.**

**Fica ABERTO (MANUAL, com o Erick):** o T0 (vocabulário) e o teste com pessoas (TESTE_COM_PESSOAS §9) — **sem eles o
critério do amigo continua ABERTO** no ROADMAP, como o da F4 —, o Android de verdade (o Heli e o "+1" do placar no 1º
toque), o roteiro do VS Code da L10 (e) e a migração do JANTAR dele (pergunta 12). **Vai para a F7** (pedidos com dono):
`ENGINE_ACCEPT` no `editor/dev/import-route.ts` (I2) e no `runtime/src/dom/version-recovery.ts` (R1); o registro do passo
0 do Publicar e as janelas empilhadas (D2); `ModuleDecl.id` de script, `left()`, G4 e G13 na próxima abertura do
formato (AC1); o "Continuar" depois de Carregar (player); o `startEditor` com o player em dia (arquiteto do editor).

### Pedido URGENTE (antes da F6): o empacotador de scripts executa código do projeto no Node

> **Conserto mínimo FEITO em 18/10/2026** (arquiteto de plantão; `docs/CONTRATO_MUDANCAS.md`, linha de 18/10): `css.postcss {}`, `envDir` temporário vazio, `root` = `scripts/`, entrada dentro de `scripts/` e plugin que recusa qualquer arquivo fora de `scripts/` (inclusive pacotes); teste `packages/cli/test/build-security.test.ts` (o ataque foi reproduzido antes com a configuração antiga). Falta, na **L04 (h)**: restringir a `.ts/.js/.mjs` sem query (`?raw`, `?url`…) e liberar `novelo/kit`.

`bundleScriptModule` (`packages/cli/src/commands/build.ts:602`) chama `vite.build({ configFile: false, root: <pasta do
projeto> })` sem `css.postcss`; o Vite 8.3.4 resolve o config do PostCSS de forma ANSIOSA ao criar o plugin de CSS
(`node_modules/vite/dist/node/chunks/node.js:29836` → `resolvePostcssConfig`), que IMPORTA E EXECUTA
`postcss.config.{js,mjs,ts}` da pasta do projeto. Reproduzido pela revisão: projeto falso com `scripts/heli.ts` +
`postcss.config.mjs` que grava um marcador → build ok e marcador criado; com `css: { postcss: {} }` → não criado. Isso
vale HOJE para `novelo build`, o **Publicar** do editor (`publish-route` → `buildSite`) e a prévia da CLI
(`server-preview.ts:380`, que empacota ao receber um GET de `/game/scripts/<id>.js`) — basta receber um projeto com um
`ModuleDecl` de script. Além disso, `root` = projeto faz o Vite ler `.env*` da pasta (variáveis `VITE_*` entram no
bundle publicado) e os imports relativos não ficam presos a `scripts/` nem a `.ts/.js` (`'../'`, `?raw`, `.css`).
**Conserto mínimo (arquiteto de plantão, já):** `css: { postcss: {} }`; `envDir` numa pasta vazia temporária; plugin
`resolveId` que recusa tudo que não for relativo `.ts/.js/.mjs` resolvido DENTRO de `scripts/` (sem query
`?raw/?url/?worker/?inline`, sem `.css`) ou `novelo/kit`. O critério completo é a L04 (h); a regra da L10 é "projeto sem
confiança não é empacotado".

### Lista de entrada (pedidos ADIADOS para a F6 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W5/W6/W7"; `docs/PLANO_F5.md` §7)

| Origem | Pedido | Vai para |
|---|---|---|
| E11 (1), E12 (6), editor (10) | `flow.tapAnywhereMenu`, "grupo Ao Clicar que nunca toca num slide de fala", texto < 12 px no projeto inteiro no verificador | **L03** (`flow.tapAnywhereMenu`, `anim.clickGroupInDialogue`, `text.smallOnPhone`) |
| E14 (pendência) | Rótulo de Variável sem duplo clique nem cor no menu; Campo de Texto (`<input>`) sem itálico/sublinhado | **L07** (editor) + **L02** (render) |
| G6 (8) | montar o módulo antes da transição de entrada | **L02** (`GameModule.mountBeforeTransition`, opcional por módulo) |
| PLANO_F5 §7 | gatilhos (regras e temporizadores) novos, "Visível quando" no painel, regras novas do verificador fora da VN | L00, L02, L03, L06 |
| EDITOR §13, PLANO_F4 "Depois do v1" | Variáveis e Dados em grade, componentes, Mapa (`@xyflow/react`), Verificar em Worker, guia Desenvolvedor (Monaco ou CodeMirror — dependência nova, pedido) | L05, L07, L08, L09, L10 (o Verificar em Worker JÁ existe — E13) |
| G1 (3), G4 (1), G6 (3) | `setClip` em objeto espelhado; ordem de desenho (`toFront`/`clone({ below })`); pintar o preenchimento pela API | **ADIADOS de novo** (contornos dos módulos funcionam); voltam se o Heli de script ou um jogo novo do editor precisar — pedido com o caso, ao arquiteto dos minigames |
| G7b (2) | dica do módulo para o ❚❚ no mouse | **ADIADO** (sem caso novo) |

## 1. Regras para todas as tarefas

As do PLANO_F0 §1 valem integralmente (donos disjuntos, portão por tarefa, pedidos na própria seção do CONTRACT,
fixtures sintéticas, nada de `npm install`, nada de commit). As do PLANO_F4 §1 valem para TODA tarefa do editor
(comandos do documento, `UiCommand` com os IDs planejados, painéis/sobreposições/camadas por arquivo da tarefa, slide
visto, edição pendente, medir no build de produção). As da F5 que continuam: o slide visto é o RESOLVIDO (quem grava
campo de slide lê `rawSlide`); "o alcance nunca é invisível". Específicas da F6:

1. **Evoluir, não reinventar.** Use o que existe (§0): `ACTION_CATALOG`, `ActionList`, o construtor de condição
   (`actions/condition.ts`), `variableUses`/`renameVariable`, `SlidePicker`, `setChoices`, a sobreposição de pausa,
   `ModuleContext`, o kit dos minigames, `bundleScriptModule`, o Worker do Verificar, as camadas da faixa
   (`*.strip.tsx`), o painel F2 da prévia, as guias contextuais. A semântica mora no formato (FORMATO §5.9 depois da
   L00) e nas referências do runtime: ninguém reimplementa avaliação de regra, navegação sequencial com `skip`, fração
   de barra, percurso de referências/expressões ou o grafo do mapa — pedido ao dono, com o caso sintético que falha.
2. **Tudo vira dado verificável.** Componente = gerador de objetos/ações/condições COMUNS (marca `component` só para
   reabrir o formulário — F6_DESENHO §D2.5); nenhuma referência escondida em `component.params`. Script nunca navega.
   Toda navegação nova (temporizador, regra, HUD, "mostrar na sequência") aparece no grafo do verificador.
3. **Sem `eval`.** Nada que o jogador digita vira código; o console do editor avalia a linguagem do FORMATO, não JS;
   o site publicado sai com CSP sem `unsafe-eval` (L04). Código de AUTOR só por `scripts/` empacotado — e **empacotar
   não executa nada do projeto no Node** (L04 (h)); projeto sem confiança não é empacotado pelo editor (L10).
4. **Guarda e ordem (como a F5), por UMA constante.** Os campos com efeito no jogo são RECUSADOS pelos validadores por
   padrão (L00). A L00 exporta `ENGINE_ACCEPT` (`{ f5: 'accept', f6: 'accept' }`) e **todo** lugar que valida passa a
   usar a constante — nunca um literal — no commit/marco do dono indicado em §1.1 (13 lugares, inclusive o player, o
   PUT da rota `fs/` e o importador). **Nenhum produtor GRAVA campo da F6 em disco antes de L02 (m1a+m1b), L03 e L04-A
   estarem no portão global**: o editor lê com `ENGINE_ACCEPT` desde a L01, mas `io/save.ts` recusa gravar documento com
   campo da F6 enquanto `F6_ON_DISK = false` (mensagem pt-BR); até lá L05–L10 trabalham com o documento em memória,
   testes e modelos OCULTOS; o portão do editor confere que o "Novela visual" e os projetos gravados pelos roteiros do
   E14/V08 continuam SEM campos da F6. **Cumprido no fim da onda 1 (W13, 19/10): `F6_ON_DISK = true`** — a onda 2
   grava (os modelos do Novo projeto continuam sem campo da F6). **No fechamento (L11, 21/10) a guarda SAIU**: o
   padrão dos validadores é `accept` (`{ f6: 'refuse' }` só explícito) e a constante continua obrigatória em todo lugar
   que valida — `format/test/f6-close.test.ts` varre o repositório.
5. **Fixtures SINTÉTICAS** (`packages/format/fixtures/logic/` da L00; geradores com semente, no molde do
   `format/test/f5-properties.test.ts`). Dados reais só lendo `local/` com `it.skipIf(!existsSync(...))`, copiados
   para pasta temporária (outros agentes reimportam `local/projects`). O Heli de aceitação usa FORMAS sintéticas — nenhuma
   imagem, som, texto, nome de slide ou código VBA dos jogos entra em `packages/` nem nos critérios escritos
   (CLAUDE.md, inegociáveis 2–4).
6. **Depois de cada comando** os testes conferem `validateProject` + `validateSectionFile(…, ENGINE_ACCEPT)` +
   `checkProjectIntegrity` sobre o que seria gravado (inclusive `data/` e `scripts/`) e o verificador sem ERRO novo;
   desfazer devolve o documento igual (`toEqual`).
7. **Projetos importados "em migração"** (EDITOR §8.4): ENQUANTO o importador não aceitar `ENGINE_ACCEPT` (pedido ao
   dono do importador, §1.1 — ele valida DEPOIS de aplicar os patches, sem opções, e um patch com campo da F6 faria a
   reimportação lançar `ImportValidationError`), **todo campo da F6 num importado é mudança ESTRUTURAL** → Concluir
   migração. Depois do pedido atendido: `timers`/`watches`/`advance.when` do slide e as condições de OBJETO
   (`visibleWhen`/`enabledWhen`/`imageExpr`) viram patch de propriedade (`patches/editor.json`, chaves de topo — o
   `SLIDE_SKIP` de `io/migration.ts` já trata as chaves de topo do slide assim); `showWhen` continua ESTRUTURAL (a
   cópia em `Section.conditional` é da seção, como `hidden`, que já é estrutural); variável, tabela, script, HUD,
   regras do capítulo e componente com slide novo = ESTRUTURAL (**atendido no fim da onda 1**: `IMPORT_GUARD` no
   importador e `F6_PATCHABLE = true` com `F6_PATCH_KEYS` em `editor/src/io/migration.ts`). **O JANTAR é migrado pelo ERICK antes de ir para o
   amigo** (pergunta 12): o roteiro do amigo começa num projeto `owned`.
8. **O que dispara sozinho nunca é invisível — e o amigo vê sem a guia Desenvolvedor.** Toda regra/temporizador/
   condição aparece como frase legível (estilo do E11) e tem SELO: no palco e no Painel de Seleção (objeto), **na
   miniatura e na Classificação de Slides** (slide: ƒ condição de objeto, ⏱ temporizador, ↷ "mostrar na sequência só
   quando…", ⛔ "só deixar avançar quando…", ✦ regra do slide), no bloco só leitura "Regras do capítulo que valem aqui"
   do modo Slide, no Mapa e no **painel F2 da prévia** ("disparou: Após 5 s → Falhou"; "esperando Placar ≥ 3 —
   agora 2"). O Console (modo dev) é um extra para o Erick, não o único lugar.
9. **Nomes na interface** (pt-BR, os do F6_DESENHO §D5, validados no T0 — Anexo B): Variáveis (coluna "Vale para:
   Jogo todo / Este capítulo"), Dados, Visível quando, Habilitado quando, **Trocar imagem conforme…**, **Mostrar na
   sequência só quando…**, Só deixar avançar quando, **Avançar após N s para…**, **Regras do Slide** (+ Quando…;
   Mais…: A cada N segundos, Quando variáveis mudarem), **Temporizadores**, Regras do Capítulo, **HUD do Capítulo
   (placar, vida, mochila)…**, **Ocultar o HUD do capítulo**, **Minigame deste slide**, Componentes, **Editar
   Componente… / Converter em Formas**, **Executar macro:**, Mapa do Jogo, Editor de Scripts, Console. **"Gatilho" fica
   SÓ para o gatilho de animação** (já existe no Painel de Animação e no Painel de Seleção); o selo das regras usa ícone
   diferente. Nada de número de tarefa nem caminho de documento no build do usuário.
10. **Saves não mudam** (`SAVE_FORMAT_VERSION` = 1; nada da F6 no `SaveData`; carregar NÃO dispara regras —
    F6_DESENHO §D3.6).
11. **Desempenho**: medir no BUILD DE PRODUÇÃO (editor/player), dentro da página, p95, carga registrada; Android = Edge
    emulado 800×360 com toques reais (o aparelho de verdade é MANUAL, com o Erick); tempos "a frio" com CPU 1× e o 4×
    REGISTRADO ao lado de um laço de controle (regra da W9, PLANO_F5 §6.1).
12. Portão da tarefa: `npm run gate -- <pacote> --paths <seus caminhos>`; o portão GLOBAL é do arquiteto de plantão e
    da L11.
13. **Roteiros e2e por RÓTULO visível.** Os roteiros de aceitação da F6 (L06–L11) localizam cada controle como o
    usuário: `getByRole(…, { name })` com os nomes da regra 9 (nunca `data-command` nem `data-testid` para AGIR — só
    para conferir). Cada tarefa que entrega um comando confere a **Pesquisar comandos** com as palavras do usuário
    (§1.2): o comando dela entre os 3 primeiros.
14. **Orçamentos de interface = caminho de referência + folga.** Toda contagem de "ações" segue o E14-novice: cliques
    (clique, botão direito, toque), **teclas de comando = 0** (só faixa e menus; campo confirmado por clique, não por
    Enter), caracteres à parte e tempo KLM (1,3 s por clique, 0,28 s por caractere, 1,35 s por passo). O caminho de
    referência está escrito passo a passo no Anexo A; a tarefa REMEDE o caminho no início e, se sair maior que o
    orçamento, muda a INTERFACE — o orçamento só sobe com o motivo registrado no CONTRACT.
15. **Tempo comparativo = pares intercalados.** "Não ficou mais lento" mede-se por ≥ 9 pares antes/depois ALTERNADOS no
    mesmo processo (mediana das razões) ou por tempo de CPU (`process.cpuUsage`); o custo do que é novo é medido ISOLADO
    com limite absoluto. Rodada simples com margem de 10 % não vale (a dispersão medida é ~3×).

### 1.1 Os 13 lugares que validam (guarda por `ENGINE_ACCEPT`)

Conferidos por grep (fora de `test/` e `e2e/`; `io/fs.ts` e o verificador NÃO validam). Cada linha troca para
`ENGINE_ACCEPT` no marco indicado; o teste de varredura da L01 falha se uma chamada de validador em `editor/src`,
`editor/dev` ou `editor/templates` não usar a constante.

| Lugar | Validação hoje | Dono na F6 | Quando troca |
|---|---|---|---|
| `runtime/src/dom/source.ts:378/386` | `{ f5: 'accept' }` | L02 | marco m1a (a fonte em memória da prévia joga a lógica) |
| `player/src/app.ts:292` (`assertValidProject`) | sem opção — o player RECUSA `Chapter.hud/watches` | L04 | no MESMO marco da L02 m1b (a e2e do player com a fixture `logic` é o critério comum) |
| `cli/src/config.ts:431/435` | projeto sem opção; seções `f5` | L04 | L04-A |
| `cli/src/server-preview.ts:191/211/481` | `f5` / sem opção | L04 | L04-A |
| `editor/src/io/open.ts:276/490` | projeto sem opção; seções `f5` | L01 | m1 (ler) |
| `editor/src/io/save.ts:240/245` | idem | L01 | m1 (ler) + `F6_ON_DISK` para gravar |
| `editor/src/preview/doc-source.ts:45` | `f5` | L01 | m1 |
| `editor/dev/project-write.ts:120/123` (PUT da rota `fs/`) | projeto sem opção; seções `f5` — sem `accept` o servidor RECUSA gravar qualquer campo da F6 | L01 | m1 |
| `editor/dev/preview-route.ts:865/873` (Jogar no Celular do editor) | idem | L01 | m1 |
| `editor/src/compact/apply.ts:396/400` | idem | L01 | m1 |
| `editor/templates/generate.ts:41/45` | idem | L01 (a guarda) / L08 (o HUD de exemplo) | m1 |
| `importer/src/import.ts:1078/1081` | sem opção, DEPOIS dos patches | dono do importador (**pedido**) | quando atendido; até lá, regra 7 |
| `importer/src/patches.ts:182/285` | sem opção | dono do importador (**pedido**) | idem |

**Situação no fim da onda 1 (W13, 19/10/2026): os 13 TROCADOS** — runtime (L02 m1a), CLI ×2 (L04-A), editor ×7 (L01),
player (`app.ts`, plantão da W13 no marco m1b) e importador ×2 (plantão da W13: `IMPORT_GUARD` = `{ ...ENGINE_ACCEPT,
f5: 'refuse' }` em `patches.ts` e no passo 6 do `pipeline.ts`, o arquivo que o `import.ts` virou na I1). Fora da lista
original e ainda sem a constante: `editor/dev/import-route.ts` (I2 da F7 — valida o que o importador GERA, sem campo da
F6; está no `PENDING` da varredura). Com isso o plantão LIGOU `F6_ON_DISK` (regra 4) e `F6_PATCHABLE` (regra 7).

### 1.2 Vocabulário: palavras do usuário → comando (Pesquisar comandos e T0)

A L01 acrescenta `keywords?: string[]` ao `UiCommand` (procurado pelo `registry.search` depois do rótulo e da dica);
cada tarefa preenche as do seu comando com esta tabela, ajustada pelas respostas do T0 (Anexo B).

| O usuário digita | Entre os 3 primeiros |
|---|---|
| placar, pontos, pontuação | HUD do Capítulo (placar, vida, mochila)…; Componentes › Contador |
| vida, barra, energia | Componentes › Barra; HUD do Capítulo… |
| mochila, inventário, itens | Componentes › Inventário |
| tempo, cronômetro, contagem, QTE | Componentes › Temporizador; Avançar após… (Transições/Configurações de Ação) |
| senha, código, teclado | Componentes › Teclado de senha |
| salvar o jogo, save, lixeira | Componentes › Ponto de save |
| todos os slides, todas as telas, aparecer sempre | HUD do Capítulo… |
| regra, se, quando, condição | Regras do Slide…; Regras do Capítulo… |
| perder, game over, tentar de novo | Componentes › Game over / Tentar de novo |
| esconder slide, pular slide | Mostrar na sequência só quando…; Ocultar Slide |
| mapa, fluxograma | Mapa do Jogo |
| minigame, resultado | Minigame deste slide |
| código, script, macro, VBA | Editor de Scripts (só com a guia Desenvolvedor ligada) |

## 2. Ondas

```
(fechamento da F5: V08 + portão global + guarda F5 → accept)        [pedido urgente do empacotador: JÁ, fora das ondas]
        │
        ├─► ONDA 0 (em paralelo)
        │    L00 FORMATO DA F6 (arquiteto da F6)    L01 ESQUELETO DO EDITOR DA F6 (arquiteto do editor)
        │    T0  TESTE DE VOCABULÁRIO (manual, Erick + amigo, 10 min — Anexo B; não bloqueia: padrão = nomes da regra 9)
        │
        ├─► ONDA 1 (depois da L00; as do editor também depois do L01 m1)
        │    L02 RUNTIME E RENDER DA LÓGICA (m1a → m1b → m2)    L03 VERIFICADOR DA LÓGICA E GRAFO DO MAPA
        │    L04-A EMPACOTADOR SEGURO, CSP, GUARDA DA CLI       L05 VARIÁVEIS E DADOS EM GRADE
        │    L06 CONDIÇÕES E REGRAS NA INTERFACE (critérios na prévia: L02 m1a)
        │
        ├─► ONDA 2 (depois dos marcos)
        │    L04-B SCRIPTS NO PLAYER (L02 m2)          L07 COMPONENTES I — interface (L06 m1)
        │    L08 COMPONENTES II — estado e HUD (L02 m1b, L05 m1, L07 m1)          L09 MAPA DO JOGO (L03 m1)
        │    L10 GUIA DESENVOLVEDOR (L04-A, L02 m2) (*)
        │
        └─► ONDA 3: L11 ACEITAÇÃO DA F6 (todas)
(arquiteto da F6 de plantão: pedidos ao formato, CONTRATO_MUDANCAS, integração, portão GLOBAL, guarda → accept)
```

Caminho crítico: **L00 → L02 m1a → L02 m1b → L08 → L11** (o `game-runtime.ts` tem 2.888 linhas e um dono só; por isso
a semântica pura sai num arquivo novo `runtime/src/core/logic.ts`, testável no Node, antes do DOM).

(*) O que da L10 não depende de L04/L02 (tipos e `.d.ts`, confiança, superfície de contorno, Ajuda da API, "Do VBA
para o Novelo") pode começar na onda 1, depois do L01 m1. A troca para o CodeMirror quando o Erick aprovar a
instalação (pergunta 1) é um arquivo.

**Marcos antecipados (dependências "macias", como no PLANO_F5 §2):**
- **L01 marco 1** (antes das tarefas do editor da onda 1): `EditorDoc.data`/`files` com comandos, história,
  `changedSince`, diário e gravação; `ENGINE_ACCEPT` nos 7 lugares do editor (§1.1) + `F6_ON_DISK`; pontos de extensão
  `VIEW_MODES`, `PREVIEW_HOOKS` (inclusive linhas do painel F2), `usePreviewGame()`; `keywords` no `UiCommand`; IDs
  planejados da F6 na faixa (§3); `syncSectionCopies` nas 12 chamadas de `syncHidden`; rota `scripts-route.ts` nas
  duas listas de rotas.
- **L02 marco 1a**: `core/logic.ts` (mudanças por diferença, regras, temporizadores, `showWhen`, `Advance.when`,
  `slideTime()`) + a ligação mínima na fonte em memória da prévia + `ENGINE_ACCEPT` em `dom/source.ts`. **L06 espera só
  por este.**
- **L02 marco 1b**: HUD, `meter`, `imageExpr`, estilo do Campo de Texto (dom + render). L08 e o player (L04) esperam
  por este.
- **L02 marco 2**: scripts (carregador injetado, fábrica, `runScript`), `mountBeforeTransition`, `GameEvent 'log'`/
  `'trigger'`. L04-B e L10 esperam por este.
- **L03 marco 1**: `buildMapGraph` + as arestas novas do grafo (o Mapa e o Verificar do editor).
- **L05 marco 1**: tabelas no documento (`doc/commands/data.ts`) e `useTable(id)` — o Inventário e a Loja da L08 leem
  daqui.
- **L06 marco 1**: `ConditionField` (o construtor do E11 como campo reutilizável), o editor de lista de regras e o
  seletor de itens — L07 e L08 montam formulários com eles.
- **L07 marco 1**: o framework de componentes (`ComponentDef`: formulário → gerar/ler/regenerar; galeria; guia
  contextual "Componente").

| Tarefa | Depende de | Situação (FECHAMENTO — W13, 21/10/2026; a onda 1 fechou em 19/10 e a onda 2 em 21/10) |
|---|---|---|
| L00 | fechamento da F5 | **FEITA** (18/10, W13) — FORMATO §5.9; guarda da F6 LIGADA (até a L11 — no fechamento o padrão virou `accept`); `packages/format/CONTRACT.md`, "L00 da F6" (+ correção final); o (g) PARCIAL fechou com a L02 m1a (o `slideTime()` no `createEvalContext`) e o portão global do fim da onda 1 |
| L01 | fechamento da F5 (o editor está com V03/V07/V09/V08) | **FEITA** (18–19/10) — marco 1 e correção final (`editor/CONTRACT.md`, topo "Estado (18/10/2026, W13)" e seção L01); desvio da decisão 12 RATIFICADO |
| T0 | nada (prints do editor atual) | **PENDENTE (manual)** — os rótulos seguem os PADRÕES da regra 9 |
| L02 | L00 | **FEITA** (19/10) — m1a, m1b e m2 PRONTOS (`runtime/CONTRACT.md`/`render/CONTRACT.md`, seções L02, + correção final); G1/G2 da R1 aplicados |
| L03 | L00 (pedido `BuiltinModule.vars` aos minigames para `varNever*`) | **FEITA** (19/10) — m1 (`buildMapGraph`, no barril desde o plantão) e correção final (`verify/CONTRACT.md`, seção L03); `BuiltinModule.vars` ADIADO (contorno `module-vars.ts` conferido por teste) |
| L04-A | L00 (o conserto do empacotador pode vir antes, pelo pedido urgente) | **FEITA** (19/10) — empacotador seguro (worker de pilha grande, falha fechada), CSP do site, guarda da CLI, `novelo report` (`cli/CONTRACT.md`, seção L04-A) |
| L04-B | L04-A, L02 m2 (guarda do player: L02 m1b) | **FEITA** (19–21/10) — o site publicado joga os scripts (`player/CONTRACT.md` e `cli/CONTRACT.md`, seções L04-B, + correção final); o "major 2" (reabrir sem rede = minigame) FECHOU no plantão da onda 2 (a regra do service worker); V08 (4) decidida pela L04-B e APLICADA no plantão |
| L05 | L00, L01 m1 | **FEITA** (19/10) — m1 (`data.*`, `useTable`) e correção final; o (d) fechou no plantão (a prévia lê as tabelas do documento) |
| L06 | L00, L01 m1 (L02 m1a para os critérios na prévia; L10 para listar exportações no "Executar macro:" — contorno: nome digitado) | **FEITA** (19/10) — m1 (`ConditionField`, `ItemPicker`, `RuleList`) e correção final; a metade DEPOIS do (e) fechou no plantão (o importador aceita a F6 e `F6_PATCHABLE` ligada) |
| L07 | L06 m1, L01 m1 | **FEITA** (19–21/10) — marco 1 (framework) e os 6 componentes (`editor/CONTRACT.md`, seção L07, + correção final); o (e) "nome do local no slot" e o "Criar escolha…" FECHARAM no plantão (Pedidos 1 e 2); o ⌫ de um dígito (Pedido 3, `left()` no formato) ADIADO |
| L08 | L02 m1b, L05 m1, L07 m1 (L03 para `logic.hudCoversUi`) | **FEITA** (19–21/10) — HUD do Capítulo + Barra, Temporizador, Inventário, Deck, Loja (`editor/CONTRACT.md`, seção L08, + correção final); o BLOQUEADOR (o véu da pausa no HUD) e o Ctrl+M no Editar HUD FECHARAM no plantão (Pedidos 1 e 5); (k) pelo Slide Mestre literal ADIADO (Pedidos 2/3) |
| L09 | L03 m1, L01 m1 | **FEITA** (19–21/10) — Mapa do Jogo (`editor/CONTRACT.md`, seção L09, + correção final); a guarda por escopo (Pedido 3) e a área do Normal sem pintar por baixo do mapa (Pedido 5) entraram no plantão; o (c) remedido com a máquina livre — `docs/CONTRATO_MUDANCAS.md`, "W13 onda 2" |
| L10 | L00, L01 m1, L04-A (empacotar), L02 m2 (console/recarga); CodeMirror = pergunta 1 | **FEITA** (19–21/10) — guia Desenvolvedor com o CodeMirror 6 (`editor/CONTRACT.md`, seção L10, + correção final); a LINHA do script nos erros de minigame (Pedido 3) no plantão; (e) VS Code MANUAL (Erick); a confiança no Publicar ENCAMINHADA à D2 |
| L11 | todas | **FEITA no automatizável** (21/10, onda 3) — aceitação, verificação independente e correção final (`editor/CONTRACT.md`, seção L11): (a)–(g) medidos no Edge, a (c) com a reforma ROTEIRIZADA numa cópia do JANTAR; a guarda → `accept`; o G16 da F7; (h) MANUAL — o teste com pessoas, com o T0, fica ABERTO (§0, "FECHAMENTO") |

### Entrada da onda 2 (o que o plantão do fim da onda 1 deixou para cada tarefa — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 1")

**Vale para todas:** a gravação da lógica da F6 está **LIGADA** (`F6_ON_DISK = true`, `editor/src/io/save.ts`): o
Salvar grava e o "Jogar no Celular"/Publicar jogam do disco; num importado "em migração", `timers`/`watches`/`advance`
de um slide que já existe e as condições de objeto são PATCH (`F6_PATCHABLE`, regra 7) e o resto da F6 pede Concluir
migração. A guarda do FORMATO continua `refuse` por padrão — todo lugar novo que valida usa `ENGINE_ACCEPT` (a
varredura `test/f6-guard-sweep.test.ts` cobra no editor). Barris: `@novelo/runtime/core` tem a lógica pura e os
scripts; `@novelo/verify` tem o `buildMapGraph`; `@novelo/cli/site` tem o empacotador seguro e a CSP; `@novelo/modules/kit`.

- **L04-B**: `GameOptions.scripts` = o `import()` de `game/scripts/<id>.js` do `BuildManifest.scripts` (L02 Pedido 3); o
  "Baixar capítulo" com os scripts usados e o `collectDynamicAssetIds(slide, project)` (com `chapters` — obrigatório);
  `assets/src/plan.ts`: o objeto com `imageExpr` E o `setImage {assetExpr}` das Regras do Capítulo na 2ª passada (caso
  da L00: `Chapter.watches[0].actions = [setImage {target 'jogo.s3/1', assetExpr 'str(Placar)'}]` na fixture `logic`);
  o gancho G3 (trecho C do PLANO_F7 §2.2) no `app.ts`; o Pedido 3 da L04-A (o "Jogar no Celular" com o script de
  recarga em ARQUIVO servido pela rota e o `index.html` por `withPlayerCsp` — a L04-B pode editar SÓ esse trecho de
  `editor/src/preview/phone-protocol.ts` e `editor/dev/preview-route.ts`; depois a meta da CSP no `player/index.html`);
  o `player/test/e2e-logic.test.ts` (do plantão) é a base do roteiro com o minigame de script; `ScriptStoppedError` sai
  como `log` `info` (L02 Pedido 9). ENCAMINHADO de antes: V08 (4) (toque na transição de entrada não vale para dois
  slides) — decisão da L04-B com o caso da V08.
- **L07**: o marco 1 (framework de componentes) PRIMEIRO — a L08 espera; componente com slide novo num importado =
  estrutural (Concluir migração). Opcional: o canal de resultado `ctx.note` (V08 (3), ADIADO) se um formulário
  precisar dizer "criado…" sem o ícone de aviso.
- **L08**: o HUD de exemplo do "Novela visual" continua DESLIGADO até a guarda virar `accept` (L11); `BuiltinModule.form`
  ADIADO — escreva o esquema de Deck/Loja na L08 conferido por teste contra os `*_DEFAULTS` (o molde de
  `editor/src/data/module-vars.ts`); o HUD no palco = `renderSlide(…, { overlay: true })` + `hudVisibleOn` (do
  `@novelo/runtime/core`); `logic.hudCoversUi` já roda no Verificar.
- **L09**: `buildMapGraph` pelo `@novelo/verify`; os selos contam os achados por `slideId` (os de `alsoIn` não — Pedido
  6 da L03, para baterem com o painel); `text.smallOnPhone` é volumoso nos importados (resumir por seção se precisar).
- **L10**: CodeMirror 6 instalado (DECISOES #21); empacotar pela `@novelo/cli/site` (`bundleScript` + `checkScriptModuleIds`
  antes; SÓ projeto com confiança — L04-A Pedidos 1 e 5); `src/code/exports.ts` (`listScriptExports`,
  `scriptOutcomes`) e o `dev.rewriteMacro` lendo `takeRewriteRequest()` (L06 Pedido 3); `tables` + `scriptVars` no motor
  do Verificar do editor (uma mensagem `options` no protocolo do Worker — L03 Pedido 2); o Console mostra a função
  interrompida (`ScriptStoppedError`) como "interrompida", não como erro (L02 Pedido 9).
- **L11**: a guarda → `accept` (conferir os 13 lugares da §1.1 — só o `dev/import-route.ts` da I2 ainda sem a constante);
  a proposta do `ModuleDecl.id` de script no formato (L04-A Pedido 4, ADIADA); a fixture `logic` como jogo jogável
  inteiro, se quiser (`kiosk`, os 3 inalcançáveis — L02 7b / L03 7); o T0 e o teste com pessoas (manuais).

### Entrada da L11 (o que o plantão do fim da onda 2 deixou — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 2")

> **Cumprida** (21/10): item a item na seção L11 do `packages/editor/CONTRACT.md` ("Entrada da L11, item a item"); o
> que sobrou tem dono no `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 — fechamento da F6". Texto abaixo mantido como
> registro.

**Pronto para a L11 usar** (no código desde o plantão da onda 2): o HUD sem o véu da pausa no player (`data-nv-hud`);
reabrir SEM rede um capítulo baixado joga o minigame de script (o service worker serve `game/scripts/*.js`); o nome do
local no slot (`SaveAction.label`, também pelo seletor aberto pelo Ponto de save); um toque não vale para dois slides
(V08 (4)); a LINHA do script nos erros de minigame; "Escolhas" sem seleção abre "Criar escolha…"; o Novo Slide no Editar
HUD cai no fim da história; os atalhos do palco/miniaturas não rodam com o Mapa aberto e a área do Normal não é pintada
por baixo dele; a NOVA linha de base dos 3 sites em `local/dist` (G14 — `local/.cache/w13/ONCALL2/baseline.json`).

**Lista exata de pendências** (o que fecha a F6 no automatizável; a ordem sugerida é a desta lista):

1. **A guarda da F6 → `accept`** (decisão do fechamento, regra 4 / L11 (e)): conferir os 13 lugares da §1.1 (todos com
   a constante) — o `editor/dev/import-route.ts` ainda valida com `{ f5: 'accept' }`/sem opção (arquivo da I2, F7; está no
   `PENDING` de `test/f6-guard-sweep.test.ts` — pedir à I2 ou fechar com ela); virar o padrão no formato e ligar o HUD de
   exemplo do "Novela visual" (L08, hoje desligado — regenerar o modelo e conferir `doc-link-contract`/`io-templates`).
2. **Formato (quando abrir — junto do AC1 da F7 ou no fechamento da L11, com a guarda)**: a proposta do `ModuleDecl.id`
   de script (L04-A Pedido 4); a função `left(s, n)`/`slice` (L07 Pedido 3 — e então o ⌫ de um dígito no Teclado de
   senha, que hoje tem "C"); G4 (`BuildManifest.projectSha256`) e G13 (`AssetEntry.derivedFrom`) da F7.
3. **G16 da F7** (perfis para `local/profiles/`): o PASSO 0 (`profiles-sync`/`profiles-check`) + `git apply
   tools/privacy/pedidos/L1-perfis-para-local.patch` NA HORA, antes do portão global da L11 (mexe em testes de 4
   pacotes).
4. **Roteiros da L11** (a)–(h) como escritos acima: (a) placar A.1 × A.2, (b) inventário A.6, (c) a cópia do JANTAR
   MIGRADA pelo Erick, (d) o Heli como script — o mundo de `cli/test/build-scripts-play-edge.test.ts`
   (`prepareLogic`) é a base; **o "Jogar no Celular" do editor ainda NÃO leva os scripts do projeto** (L04-B Pedido 4:
   `scripts` no manifesto sintetizado de `editor/dev/preview-route.ts` + `game/scripts/<id>.js` pelo empacotador da
   `@novelo/cli/site`, só com confiança) — pedir/fazer antes do (d) no Android; o Publicar perguntar pela confiança
   (L10 Pedido 4) é da D2; (e) sem regressão (E14, V08, W7 + portão GLOBAL); (f) revisão adversarial; (g) Pesquisar
   comandos pela tabela da §1.2; (h) `docs/TESTE_COM_PESSOAS.md` seção F6 (Anexo B) e `docs/COMO_USAR.md` (seções da
   F6 — §7).
5. **Conferir no fechamento** (pendências registradas, sem dono ativo): o (k) literal da L08 pelo Slide Mestre
   (Pedidos 2/3 da L08, ADIADOS — hoje pelo "Criar layout a partir da seleção…"); o (c) da L09 — remedido neste plantão com a
   máquina LIVRE e ainda PARCIAL: 5 de 30 cliques > 100 ms, porque o palco espera as imagens do slide e há 1 quadro lento
   por passada no JANTAR/Salve (perfilar no trace do Edge; `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 2") —
   **W16 (tarefa D): pré-carga das imagens dos blocos prováveis, mediana do clique 24–57 ms nos 3 jogos**; ~~o limite da
   L04-B (dois slides SEGUIDOS com o mesmo minigame que falhou sem rede mostram o cartão também no 2º)~~ — **corrigido na
   W16** (tarefa C: o 2º tenta de novo; sem rede, o cartão DELE); `test/doc-performance.test.ts` frágil sob carga (L08);
   ~~o `runtime/test/e2e-logic.test.ts` (d) Android — o 1º toque emulado de um contexto novo às vezes não chega ao botão
   do HUD~~ — **resolvido na W16** (tarefa C: o toque sempre chega e conta, 0 perdido em mais de 1.000 medidos; era o
   prazo fixo do roteiro sob carga; o "+1" no Android de verdade continua MANUAL, critério (a)); o embrulho
   `takeErrorPosition` da prévia (L10) pode sair agora que o runtime dá a linha; o mapa de código no `bundleScript`
   (L10 Pedido 2, opcional); a faixa de aviso do arquivo por cima do mapa (L09 Pedido 1, opcional); a varredura de
   privacidade dos sites (classe A `file` que sobra = palavras do conteúdo — da L1/AC1 da F7).
6. **MANUAIS** (com o Erick): T0 (vocabulário), o roteiro do VS Code da L10 (e), o Android de verdade (L11 (d)), o
   teste com pessoas (Anexo B) e a migração do JANTAR antes do amigo (pergunta 12).

## 3. Matriz de propriedade

| Caminho | Dono |
|---|---|
| `packages/format/**`, `docs/FORMATO.md` (§5.9 nova e o que a L00 tocar), `docs/PLANO_F6.md`, `docs/F6_DESENHO.md`, `docs/ROADMAP.md` (linha/estado da F6), `docs/CONTRATO_MUDANCAS.md`, `packages/format/CONTRACT.md` | arquiteto da F6 (plantão) — L00 |
| editor (núcleo e pontos de extensão): `src/doc/{model,store,command,history}.ts` (só `data`/`files` no documento), `src/io/**` (abrir/gravar `data/` e `scripts/`, `journal.ts` com `data/` e `scripts/`, `ENGINE_ACCEPT`, `F6_ON_DISK`), `src/preview/{doc-source,session}.ts` (guarda, `PREVIEW_HOOKS` e as linhas do painel F2), `src/app/**`, `src/ribbon/{tabs,controls}.ts` (IDs planejados, guia contextual "Componente"), `src/commands-ui/{builtin,registry,shortcuts}.ts` (`keywords`), `src/panes/TaskPane.tsx`, `src/compact/apply.ts` (só a guarda), `src/doc/commands/{slides,arrange,sections,layouts,speech}.ts` (SÓ: `syncHidden` → `syncSectionCopies`; referências de projeto/capítulo no excluir/mover/redirecionar slide; proteção do slide do HUD), `src/publish/sanitize.ts` (só referências de capítulo — coordenar com a D2 da F7), `dev/project-server.ts` e `launcher/package.ts` (as listas de rotas + `scripts-route.ts`), `dev/project-write.ts` (`scripts/**` aceito + guarda), `dev/preview-route.ts` (só a guarda), `templates/generate.ts` (só a guarda), `test/f6-extension-points.test.tsx`, `test/f6-guard-sweep.test.ts`, `docs/EDITOR.md` (§13 e o que o esqueleto tocar), configs do pacote | arquiteto do editor — L01 |
| `packages/runtime/src/**` (inclusive `core/logic.ts` novo), `packages/render/src/**`, `runtime/test/**` e `render/test/**` (arquivos novos `*logic*`/`*script*`/`*hud*` e os existentes que precisar), seções L02 dos CONTRACT do runtime e do render | L02 |
| `packages/verify/src/**`, `packages/verify/test/**`, as entradas NOVAS do `FINDING_TEXT` em `packages/editor/src/verify/findings.ts` (só os códigos da L03), seção L03 do CONTRACT do verify | L03 |
| `packages/player/src/**` (inclusive `app.ts` — guarda — e `offline.ts` — assets dinâmicos), `packages/player/index.html`, `packages/player/test/**`, `packages/cli/src/commands/build.ts` (só `bundleScriptModule`/`bundleScripts` e a CSP do `index.html`), `packages/cli/src/server-preview.ts` (só scripts e a guarda), `packages/cli/src/config.ts` (só a guarda), `packages/cli/src/commands/report.ts` (contagens da F6), `packages/assets/src/plan.ts` (SÓ o objeto com `imageExpr` como alvo dinâmico na 2ª passada e, se fizer, o refinamento opcional por colunas `asset` — §D2.4), `cli/test/*script*`, seções L04 dos CONTRACT do player e da CLI | L04 |
| editor: `src/data/**` (novo), `src/panes/variables/**`, `src/panes/data/**` (novo), `src/doc/commands/{variables,data}.ts`, `src/commands-ui/data.commands.ts`, `test/{variables,data}*`, `e2e/L05-*.ts` | L05 |
| editor: `src/logic/**` (novo — inclusive `*.format.tsx`, `*.strip.tsx`, `*.menu.ts`, `*.preview.ts` das linhas do F2), `src/panes/selection/roles-logic.tsx` (o glob é `./roles*.tsx` DENTRO de `panes/selection/`), `src/actions/**` (inclusive o Link — `link.overlay.tsx`), `src/panes/actions/**`, `src/canvas/layers/logic.tsx`, `src/doc/commands/{actions,logic}.ts`, `src/commands-ui/{game,logic}.commands.ts`, `test/{actions,logic}*`, `e2e/{E11-*,L06-*}.ts` | L06 (herda os arquivos do E11) |
| editor: `src/components/` — `registry.ts`, `gallery*.tsx`, `form/**`, `choice/**`, `keypad/**`, `textfield/**`, `counter/**`, `savepoint/**`, `gameover/**`, `templates/**` (modelos dos componentes FORA da raiz `templates/` do editor — o glob de `io/templates.ts` embute qualquer pasta nova de lá) —, `src/doc/commands/components.ts`, `src/commands-ui/components.commands.ts`, `test/components*`, `e2e/L07-*.ts` | L07 |
| editor: `src/components/{meter,timer,inventory,deck,shop}/**`, `src/hud/**` (HUD do Capítulo, Editar HUD, Ocultar HUD, `hud.strip.tsx` — o HUD por cima das miniaturas, a entrada no Slide Mestre), `src/canvas/layers/hud.tsx` (HUD no palco Normal e no Editar HUD), `src/doc/commands/hud.ts`, `src/commands-ui/hud.commands.ts`, `templates/novela-visual/**` + o trecho do HUD em `templates/generate.ts`, `test/{hud,components-state}*`, `e2e/L08-*.ts` | L08 |
| editor: `src/map/**` (vista, Worker, layout), `src/commands-ui/map.commands.ts`, `test/map*`, `e2e/L09-*.ts` | L09 |
| editor: `src/code/**` (Editor de Scripts, superfície, autocomplete, lints, ponte VBA, confiança, `api.generated.ts`, `.d.ts` dos projetos, `exports.ts` — lista de exportações e resultados para a L06), `src/commands-ui/code.commands.ts` (`dev.*`), `src/preview/{scripts,console}*.ts(x)` (novos, pelos `PREVIEW_HOOKS`), `dev/scripts-route.ts` (novo), `test/code*`, `e2e/L10-*.ts` | L10 |
| editor: `e2e/L11-*.ts`, `test/l11-*.test.ts`; `docs/TESTE_COM_PESSOAS.md` (seção nova da F6, do Anexo B), `docs/COMO_USAR.md` (seções novas da F6) | L11 |
| `packages/modules/**` | arquiteto dos minigames — **pedidos**: `exports["./kit"]`; `BuiltinModule.form` (esquema para os formulários de Deck/Loja: chaves da config, objetos por nome e o papel de cada um); `BuiltinModule.vars(config) → { reads, writes }` resolvido com os PADRÕES da config (para `logic.varNever*`); `mountBeforeTransition` nos módulos que quiserem |
| `packages/importer/**` | dono do importador (arquiteto de plantão) — **pedido**: `import.ts` e `patches.ts` validam com `ENGINE_ACCEPT` (§1.1); nada mais na F6 (os importados ganham a F6 pelo editor — F6_DESENHO §D8) |

Comandos de interface com ID planejado pela L01 (use o MESMO ID, PLANO_F4 §1.2): `game.data` (Dados), `game.slideRules`
(Regras do Slide… — abre o modo Slide das Configurações de Ação nas regras), `game.hud` (HUD do Capítulo (placar,
vida, mochila)…), `game.chapterRules` (Regras do Capítulo…), `slide.showWhen` (Mostrar na sequência só quando… — ao
lado de Ocultar Slide e no menu da miniatura), `slide.hideHud` (Ocultar o HUD do capítulo — Design › Formatar Plano de
Fundo e menu da miniatura), controle `insert.component` (galeria Componentes ▾), `component.edit` e
`component.convert` (guia contextual **Componente**: Editar Componente…, Converter em Formas), `view.map` (Mapa do
Jogo), `dev.scripts` (Editor de Scripts, **Alt+F11**), `dev.newScript` (Novo Script ▾), `dev.console` (Console),
`dev.rewriteMacro` (Reescrever em script…). Itens novos de MENU DE CONTEXTO são livres (`<área>/<nome>.menu.ts`); item
novo na FAIXA além destes = pedido ao arquiteto do editor.

---

## L00 FORMATO DA F6 — `packages/format/**` (arquiteto da F6)

- **Ler:** F6_DESENHO §D2 (os tipos) e §D3 (a semântica normativa); FORMATO §5.1, §5.2, §5.6, §6, §8, §9, §13.
- **Fazer:**
  - Tipos e validadores (`types/{slide,project,objects,actions}.ts`, `validate/schemas.ts`): `SlideTimer`, `Watch`,
    `Slide.timers/watches/showWhen/hud` (`'hide' | 'show'`), `Advance.when`, `Chapter.watches/hud`,
    `Section.conditional`, `ControlSpec 'meter'`, `ImageObject.imageExpr`, `ObjectBase.component`,
    `TableColumn`/`TableDef.columns`, `VariableDef.itemTable` (inerte), `SaveAction.label`; `slideTime()` em
    `GAME_FUNCTIONS` (marcada em `F6_FUNCTIONS`).
  - **Contexto de expressão `trigger`** no `checkExpr` (= `game` sem `slideTime()` nem `rand()`): `Watch.when`,
    `Slide.showWhen` e `Advance.when` passam por ele, com a mensagem "use um temporizador (Após/A cada N segundos)";
    `slideTime()` vale em `meter`, rótulos, `visibleWhen`/`enabledWhen`, `imageExpr` e `SlideTimer.when` (F6_DESENHO
    §D2.7).
  - **Guarda da F6** (`F6_SLIDE_FIELDS`, `F6_PROJECT_FIELDS`, `F6_OBJECT_FIELDS`, `F6_FUNCTIONS`): os validadores
    RECUSAM por padrão os campos com efeito no jogo e as chamadas a `slideTime()`, com a mensagem "este projeto usa a
    lógica da F6 (<campo>) — atualize o Novelo"; **`ENGINE_ACCEPT`** exportada (`{ f5: 'accept', f6: 'accept' }`) e
    `validateProject` ganha as opções (hoje não tem). Inertes sem guarda: `component`, `columns`, `itemTable`,
    `SaveAction.label`.
  - Integridade: `Section.conditional` = os `showWhen` da seção; `Chapter.hud.slide` existe e não é o `pauseSlide`
    (aviso se não for `kind: 'system'` ou se não estiver oculto); `Watch.vars` declaradas; IDs de `timers`/`watches`
    únicos no dono; `VariableDef.itemTable` aponta tabela existente e só em variável lista; colunas
    `slide`/`asset`/`track` das tabelas apontam para o que existe (aviso).
  - **Percursos** (a semântica compartilhada — ninguém reescreve):
    - `forEachAction`/`childActionLists` (sites `slide.timer:<id>`, `slide.watch:<id>`, `chapter.watch:<id>`);
      `forEachReference`/`remapIds` (slide: ações das regras e temporizadores);
    - **`forEachProjectReference(project, fn)` / `remapProjectIds(project, map)`** (novos): `start`, `pauseSlide`,
      `hud.slide`, `onEnd` e as ações de `Chapter.watches` — as referências que hoje os comandos tratam à mão
      (`slides.ts:611`, `arrange.ts:907`, `sections.ts:189/300`) e que o `sanitize` do Publicar não vê;
    - **`forEachExprSite(project | slide, fn(source, kind: 'expr' | 'template' | 'varName', where))`** (novo): TODO
      lugar com `ExprSource`/`TemplateString`/`VariableName` — os de hoje (`when`, `cond`, `value`, `item`,
      `assetExpr`, `x`/`y`, `visibleWhen`, `enabledWhen`, modelos) e os novos (`Watch.vars`, `Watch.when`,
      `SlideTimer.when`, `showWhen`, `Advance.when`, `meter.value/max/min/label`, `imageExpr`, `Chapter.watches`); o
      `variables.ts` do editor, o `actionExprs` do verificador e o `exprTargets` do `walk.ts` passam a usá-lo;
    - **`syncSectionCopies(section, slidesById)`** (novo): deriva `hidden` E `conditional` (a L01 troca o
      `syncHidden` por ela);
    - `collectWorldTargets` (`visible()`/`textOf()` nas expressões novas); **`collectDynamicAssetIds(slide, project)`**
      (novo — a norma do `setImage {assetExpr}` que o `assets/src/plan.ts` JÁ usa, com o próprio objeto como alvo;
      `collectAssetIds(slide)` não muda);
    - `resolveSequential(index, from, dir, { skip })` com o predicado (a função continua pura). **Normativo:** `showWhen`
      falso NÃO muda a regra "`next` a partir de oculto = o seguinte, mesmo oculto" (`project-index.ts:62–80`) — só
      `Section.hidden` muda.
  - Fixture SINTÉTICA `packages/format/fixtures/logic/`: placar no HUD (contador + barra), inventário (tabela com
    `columns`, lista com `itemTable` e `imageExpr`), QTE (temporizador + `meter` com `slideTime()`), hub com
    `Advance.when`, slide com `showWhen`, regra do capítulo, slide de módulo com `hud: 'show'`, um componente marcado
    com `component`, um `ModuleDecl` de script (arquivo de 1 linha).
  - FORMATO §5.9 ("Lógica da F6") a partir do F6_DESENHO §D2–§D3; registro no `CONTRATO_MUDANCAS`; seção L00 no
    `packages/format/CONTRACT.md`.
- **Pronto quando:** (a) a fixture `logic` valida com `ENGINE_ACCEPT` e é RECUSADA por padrão com a mensagem que cita o
  campo — um teste por campo com efeito, por `slideTime()` e por `hud: 'show'`; (b) os 3 jogos (cópias, skipIf) e as
  fixtures `minimal`/`vn`: validação e integridade iguais às de antes e bytes iguais pela `serializeDocument` (nenhum
  campo gravado); (c) propriedade com mundo sorteado (semente fixa; 2.000 casos no portão, rodada longa opcional como a
  `F5_SEEDS`) **incluindo regras de capítulo e HUD**: todo ID dentro dos campos novos é visitado por
  `forEachReference` ou `forEachProjectReference`; `remapIds`/`remapProjectIds` ida e volta = identidade; **excluir
  qualquer slide citado, com redirecionamento, = integridade sem erro**; validação + integridade sem erro;
  `resolveSequential` com `skip` = modelo ingênuo em 1.000 sequências sorteadas (inclusive ocultos, `onEnd`, tudo
  pulado e partida de um slide com `showWhen` falso); (d) `checkExpr`: `slideTime()` aceito nos contextos do §D2.7,
  recusado em `Watch.when`/`showWhen`/`Advance.when` com "use um temporizador"; `rand()` idem; `slideTime(1)` recusado;
  (e) `forEachExprSite`: um teste confere, na fixture `logic`, que TODO campo que o esquema tipa como expressão, modelo
  ou nome de variável é visitado (varredura do JSON guiada pelo esquema × o percurso); (f) `syncSectionCopies`: para
  seções sorteadas, `hidden` e `conditional` = os dos slides; (g) portão do formato e GLOBAL verdes.
- **Testes:** `format/test/f6*.test.ts`, `format/test/f6-properties.test.ts`, `format/test/f6-expr-sites.test.ts`.

## L01 ESQUELETO DO EDITOR DA F6 — núcleo e pontos de extensão (arquiteto do editor)

- **Ler:** EDITOR §4 (documento, comandos, store, slide visto), §8 (persistência, "em migração", segurança do servidor
  local); `packages/editor/CONTRACT.md`, "Estado W9" (o molde dos pontos de extensão da F5); §1.1 e §1.2 deste plano.
- **Fazer (marco 1 primeiro):**
  - **Documento**: `EditorDoc.data: Record<TableId, JsonValue>` (carregado sob demanda, como as seções) e
    `EditorDoc.files: Record<string, string>` (texto de `scripts/**`); comandos/história/`changedSince` sobre eles;
    gravação no commit em duas fases (tabela pela `serializeDocument`, script como texto LF), concorrência otimista pelo
    hash como as seções; o **diário de autosave e a recuperação** (`io/journal.ts`, hoje só slides e `project.json`)
    cobrem `data/` e `scripts/` com hash-base; a edição de script entra na história do DOCUMENTO só ao salvar/aplicar (a
    digitação fica na história do editor de código). Abrir um projeto não carrega tabelas nem scripts até alguém pedir.
  - **Guarda**: `ENGINE_ACCEPT` nos 7 lugares do editor da §1.1 (inclusive `dev/project-write.ts`,
    `dev/preview-route.ts`, `compact/apply.ts`, `templates/generate.ts`); `F6_ON_DISK = false` em `io/save.ts` (recusa
    gravar campo da F6 até L02 m1a+m1b, L03 e L04-A no portão global); teste de varredura `test/f6-guard-sweep.test.ts`.
  - **Comandos estruturais**: `syncHidden` → `syncSectionCopies` (L00) nas 12 chamadas (`slides.ts` 5,
    `arrange.ts` 1, `sections.ts` 3, `layouts.ts` 2, `speech.ts` 1, e a definição); excluir/mover/redirecionar slide
    passam por `forEachProjectReference`/`remapProjectIds` (fim do tratamento à mão do `pauseSlide`); o `sanitize` do
    Publicar também; **slide do HUD protegido**: excluir pergunta "Isto apaga o HUD do capítulo" e limpa `Chapter.hud`
    na mesma entrada; Ctrl+D/mover/recortar no slide do HUD desabilitados com a dica.
  - **Pontos de extensão** (no molde da W9: arquivo da TAREFA recolhido por `import.meta.glob`, contrato tipado, exemplo
    testado): `VIEW_MODES` (`src/**/*.view.tsx`: um modo de exibição além de Normal/Classificação — o Mapa da L09);
    `PREVIEW_HOOKS` (`src/**/*.preview.ts`: módulos extras para a prévia — os scripts da L10 —, ouvintes de `GameEvent`
    — Console, "Valor agora" — e **linhas do painel F2** — o "disparou/esperando" da L06); `usePreviewGame()` (a
    partida da prévia aberta, ou `null`). A seção Lógica do Formatar já cabe no `FORMAT_SECTIONS`; selos de objeto no
    `SELECTION_ROLES` (arquivo em `panes/selection/`); selos de slide no `STRIP_LAYERS`; camadas do palco no `LAYER`.
  - **Pesquisar comandos**: `UiCommand.keywords?: string[]` procuradas pelo `registry.search` (§1.2).
  - **Faixa**: os IDs planejados do §3 em `PLANNED_COMMANDS`/`PLANNED_CONTROLS` (com Alt+F11 nos dois perfis);
    Desenvolvedor › Código sai do `pending: 'F6'`; Jogo › Variáveis e Dados ganha Dados; Jogo › Projeto ganha HUD do
    Capítulo e Regras do Capítulo (sem grupo novo: a aba Jogo já tem 8 — conferir 1280×650 e 1366×768); Exibir › Modos
    de Exibição ganha Mapa do Jogo; Inserir › Jogo ganha Componentes ▾; guia contextual **Componente** (quando a
    seleção é a raiz ou parte de um componente) com Editar Componente… e Converter em Formas.
  - **Servidor local**: a rota `fs/` (`dev/project-write.ts`) aceita `scripts/**/*.{ts,js}` (texto, LF, ≤ 1 MB) com o
    mesmo `isTrustedWrite` e valida `project.json`/seções com `ENGINE_ACCEPT`; nada de executar o que chega;
    `scripts-route.ts` entra nas listas de rotas de `dev/project-server.ts` e de `launcher/package.ts` (o pacote
    portátil).
- **Pronto quando:** (a) um comando que muda uma célula de tabela e outro que muda um script = 1 entrada de desfazer cada
  e `changedSince` = só `data/<id>.json` / só o script; gravar e reabrir o SUB (cópia) sem edição = 0 arquivos
  regravados; (b) projeto em migração: criar tabela/script/regra pede Concluir migração; (c) cada ponto de extensão com
  exemplo testado (`test/f6-extension-points.test.tsx`) e "sem arquivo da tarefa = nada muda na tela"; (d) fumaça no
  Edge (build de produção): todas as abas a 1280×650 e 1366×768 sem transbordo nem grupo recolhido a mais, 0 texto
  interno; (e) varredura: nenhuma chamada de validador em `editor/src|dev|templates` sem `ENGINE_ACCEPT`; com
  `F6_ON_DISK = false`, gravar documento com campo da F6 = recusa pt-BR e 0 arquivo escrito; o PUT de uma seção com
  `timers` pela rota `fs/` é ACEITO com a guarda (teste do servidor); (f) teste GERADO: todo comando estrutural
  (Ctrl+D, mover entre seções, recortar/colar, excluir, ocultar, aplicar layout, fala nova) sobre um slide com
  `showWhen` mantém a integridade (`conditional` em dia); excluir o slide alvo de uma Regra do Capítulo com
  redirecionamento e excluir o slide do HUD = integridade sem erro, 1 entrada de desfazer cada; (g) recuperação:
  fechar à força depois de editar uma tabela e um script → reabrir oferece recuperar os dois; (h) `keywords`: uma
  palavra da §1.2 acha um comando planejado de exemplo entre os 3 primeiros; (i) a rota de exemplo
  `scripts-route.ts` (vazia) é montada no servidor do repositório e no pacote portátil; (j) portão do editor verde.
- **Testes:** `test/f6-extension-points.test.tsx`, `test/f6-guard-sweep.test.ts`, `test/doc-data*.test.ts`,
  `test/f6-structural*.test.ts`, `test/io-*` e `test/dev-server*` (ampliados).

## L02 RUNTIME E RENDER DA LÓGICA — `runtime/src/**`, `render/src/**`

- **Ler:** F6_DESENHO §D2–§D3 (a semântica é normativa); FORMATO §5.1, §5.6, §8.1, §10.1; `runtime/src/dom/
  game-runtime.ts` (pipeline de toque, `refreshViews`, sobreposição de pausa, `runScript`), `core/actions.ts`
  (`runActions`, acumulador, pontos de suspensão: `wait`, `message` modal, `prompt`, `save`, `runScript`,
  `startModule`, `challenge`; aborto), `core/modules.ts`, `dom/module-host.ts`.
- **Fazer:**
  - **Marco 1a — semântica pura** (`runtime/src/core/logic.ts`, novo, testável no Node): mudanças por DIFERENÇA
    (instantâneo raso de `state.vars` — os valores são trocados, nunca mutados; congelados no modo dev para provar — +
    contador de versão do mundo e dos visitados; nada de instrumentar as 13 escritas diretas de hoje); pontos de
    avaliação: fim de lista de nível mais alto, ANTES de cada suspensão, no ABORTO da lista, fim de quadro de módulo,
    entrada do slide; conjunto de mudanças GLOBAL consumido pelo 1º ponto; acumulador: no fim da lista = o MESMO da
    lista; na suspensão/aborto/quadro = lista própria (se navegar, aborta a lista suspensa); ordem capítulo → slide;
    cascata ≤ `RUNTIME_CONFIG.watchCascadeLimit` (8); linha de base sem disparo (entrada, `load`, `retry`,
    `startChapter`, `newGame`); temporizadores no relógio do jogo (início = fim da transição, `repeat` não dispara de
    novo enquanto a lista anterior DELE ainda roda, `when`, cancelados na saída); `showWhen` pelo
    `resolveSequential(…, { skip })` + pré-carga dos que vão aparecer; `Advance.when` no pipeline do toque/confirmar e
    nos passos do `afterMs` (falsa com `afterMs` = espera e registra `warn` 1×); `slideTime()` no `createEvalContext`.
    Ligação mínima na fonte em memória da prévia; `ENGINE_ACCEPT` em `dom/source.ts` NO MESMO commit.
  - **Marco 1b — HUD e controles** (dom + render): montagem por capítulo, camada própria acima do slide e abaixo da
    pausa/menus, toque só em objeto com interação, navegação a partir do slide de baixo, `hud: 'hide'`; **oculto por
    padrão em slide com `module`** (`hud: 'show'` mostra); `onEnter` do HUD a cada montagem (o verificador recusa
    escrita de estado ali — `logic.hudOnEnterWrites`); reavaliação nas mudanças; fora da transição e do Morph; pedaço
    do HUD na pré-carga (F6_DESENHO §D2.3). **Render**: `control meter` (track, fill recortado, segmentos, rótulo, 4
    direções), `imageExpr` (asset da expressão; inválido = base + 1 log), camada `hud` no palco e no teste de toque,
    Campo de Texto com itálico/sublinhado do `style` (pendência do E14). O render exporta o desenho do HUD como uma
    camada reutilizável (o editor da L08 desenha o MESMO HUD no palco Normal e nas miniaturas).
  - **Marco 2 — scripts e eventos**: registro de módulos de script vindos de um carregador INJETADO (`GameOptions`,
    nome livre; o player da L04 e a prévia da L10 injetam); fábrica `(ctx) => controlador` (estado por execução, como o
    `defineGame`); `runScript` chama `fn(api, ...args)` (`args: JsonValue[]`, como o formato) com o `ScriptApi`
    (F6_DESENHO §D2.8): espera a promessa, erro = log e segue, nunca navega; `ctx.obj('X')` sem o objeto = erro pt-BR
    `objeto "X" não existe neste slide` no log (o módulo pulado DIZ por quê);
    `GameModule.mountBeforeTransition?` (G6 (8)) aditivo na API de módulos (registro no CONTRACT e pedido de
    confirmação ao arquiteto dos minigames, dono da API); `GameEvent 'log'` (nível, mensagem, `source` = slide/site ou
    script/linha) e `'trigger'` (disparos e "esperando", para o F2 e o Console).
- **Pronto quando:** (a) semântica (Node, `runtime/test/core-logic*.test.ts`): um teste por regra do §D3.1–§D3.3 —
  ordem capítulo → slide; "Somar 1; Somar 1" com "Quando Placar = 2" dispara 1×; a subida não repete enquanto a
  condição fica verdadeira; cascata de 8 para e registra erro; navegação da regra e da lista: vale a última, com aviso;
  `load` não dispara; regra dentro da pausa que navega fecha a pausa; **"Vida −10; mensagem modal" dispara "Vida ≤ 0 →
  Game over" ANTES da mensagem; "…; esperar 5 s" dispara antes da espera; lista abortada pela saída do slide avalia no
  aborto; duas listas concorrentes (Ao Entrar com espera + um clique) não perdem nem repetem disparo**; detecção por
  diferença: tabela de casos com CADA caminho de escrita (as 13 de hoje — ações, campo de texto, `ctx.vars.set`,
  `setVar` do modo dev, correções de save) faz uma regra disparar; (b) temporizador dispara em `afterMs` ± 1 quadro
  (16,7 ms) no relógio do jogo; pausa de 3 s no meio = +3 s; sair do slide cancela; `repeat` 5× em 5 × `afterMs` ± 1
  quadro; `repeat` de 16 ms com uma lista que espera 100 ms NÃO empilha listas; (c) `showWhen`: 1.000 sequências
  sorteadas (semente) = o modelo da L00; `goto` entra com a condição falsa; a pré-carga não pede slide pulado;
  `Advance.when` falsa com `afterMs` = 1 `warn` e não trava em silêncio; (d) HUD (happy-dom + e2e no Edge): toque num
  botão do HUD num slide de fala roda a ação e NÃO avança; toque fora dos botões do HUD avança; `hud: 'hide'` esconde
  sem desmontar; slide com módulo não mostra o HUD sem `hud: 'show'`; o contador do HUD muda ≤ 1 quadro depois do
  `setVar`; o HUD não entra no Morph (o par Morph do slide continua igual); (e) `meter` e `imageExpr` nos 4 sentidos,
  com segmentos, com `max ≤ min` e com asset inválido (1 log); (f) scripts: um módulo de script (fábrica) dá o MESMO
  rastro no hospedeiro do navegador e no falso (`@novelo/modules/testing`, teste de conformidade); `runScript` passa os
  `args` posicionais, espera a promessa e segue; erro = log; objeto inexistente = a mensagem pt-BR;
  `mountBeforeTransition` = o objeto que o `onEnter` move já está no lugar no 1º quadro da transição (pose pelas
  handles); (g) desempenho (Edge, build do player, CPU 1×; 4× registrado com o laço de controle): num slide sintético
  com 200 regras e 50 temporizadores, avaliar depois de um `setVar` ≤ 0,2 ms p95 (a revisão mediu 0,09 ms p95 para 200
  condições no Node); troca de slide com HUD de 20 objetos: mediana das razões com/sem HUD em ≥ 9 pares intercalados
  ≤ 1,10 e p95 absoluto ≤ 16,7 ms; (h) os 3 jogos: e2e do player e os roteiros da W7 verdes; troca de slide antes ×
  depois em ≥ 9 pares intercalados, razão mediana ≤ 1,05; um projeto com campo da F6 num player SEM a L02 recusa com a
  mensagem da guarda.
- **Testes:** `runtime/test/core-logic*.test.ts`, `runtime/test/dom-logic*.test.ts` e `dom-hud*.test.ts`
  (`// @vitest-environment happy-dom`), `runtime/test/*script*.test.ts`, `render/test/*meter*|*hud*.test.ts`, e2e do
  player com a fixture `logic`.

## L03 VERIFICADOR DA LÓGICA E GRAFO DO MAPA — `verify/src/**`

- **Ler:** F6_DESENHO §D4; `verify/src/{graph,actions,flow,model,touch,collapse}.ts`; `docs/VERIFICACAO.md` §4;
  `editor/src/actions/lint.ts` (o modelo do `flow.tapAnywhereMenu`).
- **Fazer:** as arestas do §D4.1 (temporizador, regra do slide, **regra do capítulo com campo próprio
  `rule: ChapterId` + `passive`** — `FlowEdge.overlay` continua sendo SlideId —, HUD como `overlay` = slide do HUD,
  `showWhen`, `Advance.when`); as regras do §D4.2 (as 3 adiadas da F4 + as da lógica e dos scripts, inclusive
  `logic.itemUnknown`, `logic.linkIntoConditional`, `logic.hudOnEnterWrites`) em `VERIFY_CODES`/`VERIFY_CONFIG` com
  título/explicação no `FINDING_TEXT` do editor (só as entradas novas); percursos só pelos helpers da L00
  (`forEachExprSite`, `forEachProjectReference`); `varNever*`/`conditionConstant` com `BuiltinModule.vars` (pedido aos
  minigames; contorno: tabela dos padrões das configs escrita na L03 e conferida por teste contra os módulos) e com a
  opção `scriptVars` (`{ reads, writes }` vindo do editor/L10, ou `'any'` — padrão da CLI — que desliga essas regras
  para as variáveis); `buildMapGraph` puro e determinístico (§D4.3); o agrupamento do `collapse.ts` vale para achados
  de objeto do HUD (citado UMA vez, no slide do HUD). O verificador não valida (não há guarda a trocar nele).
- **Pronto quando:** (a) os 3 jogos (cópias): os achados de HOJE idênticos (contagem e códigos — linha de base remedida
  no início da tarefa; em 17/10: SUB 280, Salve 6, JANTAR 63) e os achados NOVOS listados código a código no CONTRACT
  (esperado: `flow.tapAnywhereMenu` = os 14 slides da regra local do E11 — SUB 12, Salve 0, JANTAR 2, recontados pela
  revisão —, divergência explicada); nenhuma regra `logic.*` de aviso/erro dispara nos 3; **`logic.varNever*` não
  acusa as variáveis que só módulos leem/escrevem pelos padrões** (no SUB: `Vida`, `maze_keys`, `maze_used`,
  `maze_spawn`, `maze_return`); (b) cada regra dispara no seu caso sintético e NÃO dispara nas fixtures `minimal`,
  `vn` e `logic`; (c) um slide alcançável só por um temporizador ou regra NÃO é `flow.unreachable`; arestas passivas
  (HUD, regra do capítulo) NÃO livram de beco sem saída; (d) tempo: o custo das regras NOVAS medido isolado ≤ 60 ms no
  SUB (mediana de 9, tempo de CPU); o Verificar inteiro antes × depois em ≥ 9 pares intercalados, razão mediana ≤ 1,15;
  (e) `buildMapGraph`: SUB ≤ 320 blocos e ≤ 900 arestas (esboço: 304 / 840), ≤ 300 ms no Node, determinístico (2
  rodadas = o mesmo JSON), cada slide em exatamente 1 bloco, toda aresta não passiva do fluxo representada; Salve e
  JANTAR ≤ 100 ms.
- **Testes:** `verify/test/logic*.test.ts`, `verify/test/map-graph*.test.ts`, `verify/test/real-*` (skipIf, ampliados).

## L04 SCRIPTS NO PLAYER E NO BUILD — `player/src/**`, `player/index.html`, partes de `cli`

- **Ler:** F6_DESENHO §D2.4, §D2.8, §D3.4, §D7.6; `cli/src/commands/build.ts` (`bundleScriptModule`, `bundleScripts`),
  `cli/src/server-preview.ts`, `player/src/{app,offline}.ts`, `modules/src/registry.ts`, `assets/src/plan.ts` (a norma
  do `setImage {assetExpr}`).
- **Fazer — L04-A (onda 1):**
  - **Empacotador seguro** (se o pedido urgente do §0 ainda não tiver entrado, entra aqui): `css: { postcss: {} }`;
    `envDir` numa pasta temporária vazia (ou `root` = pasta temporária vazia com `entry` absoluto); plugin `resolveId`
    que só aceita relativo `.ts/.js/.mjs` resolvido DENTRO de `scripts/` (sem query `?raw/?url/?worker/?inline`, sem
    `.css`, sem sair da pasta) ou `novelo/kit` (alias para o kit dos minigames — pedido do `exports["./kit"]`; contorno:
    caminho do fonte), com mensagem pt-BR; sem o Vite (pacote portátil): `stripTypeScriptTypes` de UM arquivo,
    recusando imports com a nota pt-BR.
  - **CSP** no `player/index.html`: `script-src 'self'; object-src 'none'; base-uri 'self'; worker-src 'self'` (o site
    não tem script embutido hoje; a revisão conferiu o JS do player publicado: sem `eval`/`new Function`/WebAssembly/
    worker de blob); o build confere que o `index.html` gerado continua sem script embutido.
  - `ENGINE_ACCEPT` em `config.ts` e `server-preview.ts`; `novelo report` conta scripts, regras, temporizadores, HUD e
    componentes.
- **Fazer — L04-B (onda 2, depois da L02 m2):** player importa `game/scripts/<id>.js` do `BuildManifest.scripts`
  (pré-carga antes do 1º slide que usa o módulo; o "Baixar capítulo" inclui os scripts usados no capítulo e as imagens
  de `collectDynamicAssetIds`) e injeta no runtime pelo carregador da L02, com o ID do projeto; `?dev=1&modules=…`
  continua só para builtins — nunca carrega script por URL; o painel dev mostra os módulos de script; `ENGINE_ACCEPT`
  em `app.ts` no marco da L02 m1b. Em `assets/src/plan.ts`: o objeto com `imageExpr` entra como alvo dinâmico na 2ª
  passada (a norma do `setImage {assetExpr}`, §D2.4); o refinamento por colunas `asset` é OPCIONAL.
- **Pronto quando:** (a) um projeto sintético com 2 scripts (um módulo-fábrica e uma função de `runScript`) constrói e
  joga no Edge — Android emulado 800×360 com toques reais e PC — com 0 erro de console/HTTP e 0 violação de CSP
  (ouvinte `securitypolicyviolation`); (b) os 3 sites reconstruídos: roteiros da W7 com 0 violação de CSP; **`game/**`
  byte a byte igual ao de antes; mudam só `index.html`, `sw.js` (pré-cacheia o `index.html` com `revision`) e
  `assets/*` (o JS/CSS do player)**; (c) `eval` num script: bloqueado no site (teste) e o build avisa; (d) `import
  'lodash'` → recusa com a mensagem; (e) empacotar um script de ~150 linhas ≤ 150 ms depois do 1º (esboço: 17–88 ms) e
  ≤ 8 KB; (f) baixar o capítulo com um minigame de script **e um Inventário por `imageExpr`**, desligar a rede e jogar
  até o fim com as imagens certas; (g) o servidor do pacote portátil (sem Vite) publica e joga um script de arquivo
  único; com import → a nota, sem quebrar o Publicar; **(h) segurança do empacotador: projeto sintético com
  `postcss.config.mjs` (grava um marcador), `.env` com `VITE_SEGREDO=…` e imports `'../x?raw'`, `'./a.css'`,
  `'../../fora.ts'` → `novelo build`, a prévia da CLI (GET `/game/scripts/<id>.js`) e a rota da L10: marcador
  AUSENTE, `VITE_SEGREDO` ausente da saída, imports recusados com a mensagem pt-BR.**
- **Testes:** `player/test/scripts*.test.ts`, `player/test/csp*.test.ts`, `cli/test/build-scripts*.test.ts`,
  `cli/test/bundle-security*.test.ts`, e2e móvel do player.

## L05 VARIÁVEIS E DADOS EM GRADE — `src/data/**`, `src/panes/{variables,data}/**`

- **Depende de:** L00; L01 marco 1 (tabelas no documento).
- **Ler:** F6_DESENHO §D2.6, §D5.2; EDITOR §11.2 (Variáveis v1); `doc/commands/variables.ts` (E11 — passa a ser da
  L05).
- **Fazer:** grade própria (virtualizada, sem dependência nova; teclado de planilha: setas, Tab, Enter, F2, Esc,
  Ctrl+C/Ctrl+V, Ctrl+Z na história do documento) usada pelas duas telas:
  - **Variáveis** (o painel do E11 em grade): Nome, Tipo, Valor inicial, **Vale para** (Jogo todo / Este capítulo ▾ —
    o `scope` série/capítulo), Capacidade, **Itens de** (listas: a tabela de itens — `itemTable`), Descrição, Usos
    (clicável), **Valor agora** com a prévia aberta (`usePreviewGame`); filtros "sem uso", "do capítulo X"; colar
    várias linhas = várias variáveis numa entrada. Usos, renomear (com `aliases`) e "excluir só sem uso" passam a usar
    o `forEachExprSite` da L00 (fim do percurso escrito à mão — `Watch.vars`, `meter`, `showWhen`, `Chapter.watches`
    e o resto entram de graça).
  - **Dados** (Jogo › Dados, `game.data`): lista de tabelas + a tabela; comandos em `doc/commands/data.ts` (célula,
    linha, coluna, tipo da coluna, chave, criar/excluir/renomear tabela e coluna com os usos literais — `table("id",…,
    "campo")`, configs de módulo conhecidas e `itemTable` —, colar TSV/CSV, importar `.csv`); colunas tipadas
    (`columns`, inferidas ao abrir uma tabela sem `columns`, gravadas só quando o autor mexe nelas); seletores de
    imagem (miniatura), slide (`SlidePicker`) e música; preserva a forma do arquivo (objeto por chave ou lista com
    `key`).
  - Marco 1: `data.ts` + `useTable(id)` para a L08 (que também cria a tabela de itens EMBUTIDA no formulário do
    Inventário — Dados fica para quem quer).
- **Pronto quando:** (a) SUB (cópia): as 4 tabelas abrem com as contagens certas (66 × 4, 17 × 3, 5 × 2, 10 × 1) e,
  gravadas sem edição, ficam byte a byte iguais; as 11 variáveis aparecem com os usos = os do percurso da L00; (b)
  colar 200 linhas × 5 colunas de TSV ≤ 500 ms (build de produção, p95 de 3), 1 entrada de desfazer, tipos inferidos
  certos; (c) rolar uma tabela de 1.000 linhas: p95 ≤ 16 ms por quadro; editar uma célula ≤ 50 ms (comando +
  redesenho); (d) mudar um preço na tabela da loja com a prévia aberta → a loja da prévia mostra o preço novo sem
  gravar (fonte em memória); (e) renomear a tabela da loja troca os usos literais (config do módulo, `table(…)` e
  `itemTable`) numa entrada e lista os que não deu para trocar; (f) teclado de planilha conferido no happy-dom e no
  Edge; (g) variável colada com nome inválido fica vermelha e não grava (o `variableNameProblem` do E11); **(h) na
  fixture `logic`, renomear uma variável troca o nome em CADA lugar visitado pelo `forEachExprSite` (inclusive
  `Watch.vars`, `meter`, `showWhen` e `Chapter.watches`) e excluir é recusado enquanto houver qualquer uso (inclusive
  só numa barra do HUD)**; (i) Pesquisar comandos: "tabela", "dados", "planilha" acham Dados entre os 3 primeiros.
- **Testes:** `test/data*.test.ts`, `test/variables*.test.ts(x)` (ampliados), `e2e/L05-data.ts`.

## L06 CONDIÇÕES E REGRAS NA INTERFACE — `src/logic/**`, `src/actions/**`, `src/panes/actions/**`

- **Depende de:** L00; L01 marco 1; L02 marco 1a para os critérios na prévia; T0 (ou os nomes padrão) antes de
  congelar os rótulos.
- **Ler:** F6_DESENHO §D5.3, §D5.4, §D5.7; EDITOR §11 inteiro; `packages/editor/CONTRACT.md`, E11 (o que existe e os
  desvios); Anexo A (caminhos de referência).
- **Fazer:**
  - **`ConditionField`** (marco 1): o construtor do E11 como campo reutilizável (variável · operador · valor; "tem o
    item" com o **seletor de itens**; "visitou o slide"; expressão livre; vermelho antes de gravar; "Testar agora"
    com os valores iniciais ou os da prévia). **Seletor de itens** (marco 1): quando a lista tem `itemTable`, os itens
    da tabela com miniatura; sem tabela, os itens já usados no projeto para aquela lista + "Novo item…"; NUNCA aspas
    digitadas — vale para "Dar item"/"Tirar item"/"tem o item" (o catálogo passa a usar o mesmo nome "Dar item" em
    todo lugar).
  - Seção **Lógica** no Formatar (`src/logic/conditions.format.tsx`): Visível quando, Habilitado quando (com o aviso
    fixo "desabilitado = tocar não faz nada — para avisar o jogador, use Se/Senão com uma mensagem"), **Trocar imagem
    conforme…** (só imagem); vários objetos = uma entrada. Camada "ƒ" no palco (`canvas/layers/logic.tsx`; tracejado
    quando falsa com os valores atuais); selo no Painel de Seleção (`panes/selection/roles-logic.tsx`, ícone diferente
    do gatilho de animação).
  - **Selos de slide** (`src/logic/logic.strip.tsx`): ƒ, ⏱, ↷, ⛔, ✦ na miniatura e na Classificação de Slides, com a
    frase no `title`/leitor de tela.
  - Configurações de Ação, modo **Objeto**: abaixo de "Hiperlink para" e das outras opções, duas CAIXAS que combinam com
    a opção escolhida sem virar lista: **☑ Mudar variável: [Somar ▾] [1] em [Placar ▾]** e **☑ Dar item: [▾]**
    (padrões: a 1ª variável/lista); o modo simples reconhece a lista "[setVar?] [giveItem?] [a ação da opção]" e o
    resto vai para **"Mais ações (lista)"** (o antigo "Lista de ações (avançado)").
  - Configurações de Ação, modo **Slide**:
    - **Avançar após N s para: [Próximo slide ▾ | Slide… | Fazer ações…]** — "Próximo slide" grava `advance.afterMs`
      como hoje; as outras gravam o 1º temporizador sem `repeat` nem `when` (o controle mostra esse temporizador);
      dica fixa: "para o tempo de um desafio (QTE) use 'Slide…' — o jogo vai direto para a tela de falha".
    - **Mostrar na sequência só quando…** (`showWhen`, com a nota "um link para este slide entra mesmo assim"), **Só
      deixar avançar quando…** (`Advance.when`).
    - **Regras do Slide**: à vista só "+ Quando [condição]"; em **Mais…**: "+ A cada N segundos", "+ Quando
      [variáveis] mudarem", "+ Outro temporizador (Após N segundos)" — cada uma com a MESMA `ActionList`.
    - **Regras do capítulo que valem aqui** (só leitura, frases + "Editar Regras do Capítulo…").
    - **Minigame deste slide**: módulo [▾ dos `ModuleDecl`], **Se vencer (e ao pular)**, **Se perder**, **Outros
      resultados** (os nomes que a L10 extrai do script — `ctx.go.end('…')` literais — ou, de builtin, os de
      `outcomes`; contorno: nome digitado), **Checkpoint**, todos com `SlidePicker`/lista de ações — fim do JSON do
      Objeto para ligar minigame.
  - **Regras do Capítulo…** (`game.chapterRules`): a mesma lista (à vista "+ Após N segundos" e "+ Quando [condição]";
    o resto em Mais…).
  - **Executar macro:** (o nome do PowerPoint) na `ActionList`/catálogo: lista `arquivo.função` das exportações
    nomeadas (de `src/code/exports.ts` da L10; contorno até lá: o campo de texto de hoje) e um formulário de argumentos
    pelos tipos dos parâmetros (JSON só em "avançado").
  - Ao lado de **Ocultar Slide** (botão ▾ e menu da miniatura, `slide.showWhen`): "Mostrar na sequência só quando…";
    a janela **Link** (Ctrl+K) marca os slides com condição de sequência ("este slide tem condição — o link entra
    mesmo assim").
  - **Se/Senão em blocos** na `ActionList` (o `if` de hoje desenhado como bloco, "+ Senão", "Senão, se…", arrastar
    para dentro/fora, recolher) — o JSON gravado é o mesmo.
  - Frases legíveis no `ACTION_CATALOG` para regras, temporizadores e condições; **painel F2 da prévia**
    (`src/logic/debug.preview.ts` pelo `PREVIEW_HOOKS`): últimos disparos e o que está esperando ("esperando Placar ≥ 3
    — agora 2"); `flow.tapAnywhereMenu` local sai quando a L03 entrar (o editor passa a usar o do verificador).
- **Pronto quando:** (a) "Visível quando Placar ≥ 3" num objeto **pelo construtor, só com o mouse, só o "3" digitado**:
  ≤ 10 cliques, 0 teclas de comando, ≤ 2 caracteres (caminho A.3; contado no Edge como o E14); em 50 objetos
  selecionados pelo "Selecionar Semelhantes" = 1 entrada; (b) teste GERADO (como o do catálogo do E11): cada campo novo
  criado pela interface grava JSON válido + integridade + verificador sem erro; (c) os 3 jogos (cópias): TODAS as
  listas de ações (o E11 mediu SUB 5.699, Salve 878, JANTAR 1.889 na W6 — remedir no início, os 3 foram reimportados
  pela I01) abrem com os `if` em blocos e no modo simples quando couber e, gravadas sem mudança, ficam idênticas (0
  patch); (d) Edge, build de produção, na prévia (F5): "Avançar após 5 s para: Falhou" sai em 5 s ± 50 ms; "Quando
  Placar ≥ 3 → Vitória" (regra do slide) navega no 3º ponto; "Só deixar avançar quando visitou os 3" segura o toque até
  a 3ª visita; (e) projeto EM MIGRAÇÃO (sintético): ANTES do pedido do importador, toda condição/regra num importado
  pede Concluir migração; DEPOIS, `timers`/`watches`/`advance.when` num slide existente e condição de objeto viram
  patch e sobrevivem a uma reimportação (teste com o importador) e `showWhen` pede Concluir migração; (f) 0
  `flow.inertNav` e 0 `flow.tapAnywhereMenu` nos cenários; **(g) QTE: o padrão do E11 passo 3 feito pelos dois
  caminhos ("Avançar após 2 s → Próximo slide" com o slide de falha a seguir × "Avançar após 2 s para: Slide… falha")
  joga igual na prévia; o JANTAR (cópia, skipIf) abre os 13 QTE mostrando "Avançar após 2 s para: Próximo slide (<o
  título do slide seguinte>)"; (h) num slide com cada campo da F6, o selo aparece na miniatura e na Classificação, a
  frase legível no painel e o "esperando…" no F2; (i) "Somar 1 em Placar" num botão que já tem link: ≤ 4 cliques com o
  painel fechado, ≤ 2 com ele aberto, sem abrir "Mais ações (lista)"; "Dar item" sem digitar aspas; (j) Minigame deste
  slide: ligar um builtin sintético com Se vencer/Se perder/Checkpoint sem o JSON do Objeto; (k) Pesquisar comandos:
  "regra", "se", "quando", "esconder slide", "minigame" acham os comandos da L06 entre os 3 primeiros.**
- **Testes:** `test/logic*.test.ts(x)`, `test/actions*` (ampliados), `e2e/L06-logic.ts`, `e2e/E11-jantar-patterns.ts`
  (continua verde — se um rótulo mudar, o E11 é atualizado pela L06, dona dele).

## L07 COMPONENTES I (interface) — `src/components/{registry,form,choice,keypad,textfield,counter,savepoint,gameover}/**`

- **Depende de:** L06 marco 1 (`ConditionField`, `ActionList`, seletor de itens); L01 marco 1 (guia contextual).
- **Ler:** F6_DESENHO §D2.5, §D6; EDITOR §11.4 (regras do `ui` e do menu); Anexo A.
- **Fazer:**
  - **Framework** (marco 1): `ComponentDef { type, version, form, generate(params, refs) → comando, read(raiz) → {
    params, refs, texts, colors } }`; galeria Inserir › Jogo › **Componentes ▾** (`insert.component`); **reabrir como o
    SmartArt/Gráfico do PowerPoint**: guia contextual **Componente** (Editar Componente…, Converter em Formas) + item no
    menu do botão direito — o **duplo clique continua editando o TEXTO** da forma (o gesto do PowerPoint que o editor
    já tem, inclusive dentro de grupo); reabrir RELÊ das partes as referências, os TEXTOS e as CORES (`params` só para
    o que não dá para ler das partes: quantidades, disposição); regenerar mantém o estilo por `part`; **Converter em
    Formas** (vira objetos comuns, tira o `component`).
  - Componentes: **Escolha** (o comando "Escolhas" de hoje, num slide sem botões, oferece "Criar escolha…"),
    **Teclado de senha** (desenhado ou "teclado do celular" pelo `prompt`; **Ao acertar: ir para [slide ▾]** direto —
    uma escolha de slide —, **Ao errar: [mostrar "Senha errada" e limpar ▾]**; "mais ações…" opcional nos dois),
    **Campo de Texto** (+ pendências do E14: duplo clique no rótulo, cor no menu), **Contador**, **Ponto de save**
    (`menu save` ou `save { slot, label }`), **Game over / Tentar de novo** (tela nativa ou slide de modelo;
    `checkpoint` no começo da cena) — fichas no F6_DESENHO §D6. Modelos dos componentes em
    `src/components/templates/**`. Alvos ≥ 44 px no 800×360; `ui` e regra do menu pelos comandos do E11.
- **Pronto quando:** (a) cada um dos 6: criado pelo formulário → válido + integridade + verificador sem erro + jogado no
  Edge emulado com toques reais e no PC; (b) reabrir o formulário depois de mudar um destino pelo Ctrl+K e renomear a
  variável usada mostra os valores NOVOS; (c) regenerar o teclado de 4 → 6 dígitos mantém a cor mudada à mão na tecla
  1; (d) teclado de senha de 4 dígitos com os dois destinos: ≤ 9 cliques, ≤ 6 caracteres, 0 teclas de comando
  (caminho A.4); escolha de 3 opções com 1 "disponível se": ≤ 22 cliques (caminho A.5; a escolha de 2 opções À MÃO, no
  E14, já custa 18); (e) JANTAR (cópia, skipIf, migrada antes — regra 7): a "lixeira" vira Ponto de save — Salvar → a
  lista de slots mostra o nome do local; num capítulo de teste, 1 Tela de derrota faz o papel das telas copiadas (0
  slide copiado, contado); (f) desfazer cada criação = documento igual; **(g) mudar o texto de uma opção no palco (duplo
  clique, digitar) → Editar Componente… mostra o texto NOVO → OK sem mexer = documento igual (0 diferença); duplo
  clique numa tecla edita o texto dela, não abre o formulário; (h) Pesquisar comandos: "senha", "escolha", "salvar o
  jogo", "game over" acham o componente entre os 3 primeiros.**
- **Testes:** `test/components*.test.ts(x)`, `e2e/L07-components.ts`.

## L08 COMPONENTES II (estado) e HUD DO CAPÍTULO — `src/components/{meter,timer,inventory,deck,shop}/**`, `src/hud/**`

- **Depende de:** L02 marco 1b (HUD, `meter`, temporizador e `imageExpr` na prévia; a camada de desenho do HUD), L05
  marco 1 (tabelas), L07 marco 1 (framework); L03 para `logic.hudCoversUi`.
- **Ler:** F6_DESENHO §D2.3, §D2.4, §D5.6, §D6; `modules/src/{deck,shop}/config.ts`; EDITOR §0 regra 3 (WYSIWYG);
  `commands-ui/layouts.commands.ts` (o precedente "objeto herdado do layout").
- **Fazer:**
  - **HUD do Capítulo (placar, vida, mochila)…** (`game.hud`, dica "aparece por cima de todos os slides do
    capítulo"): cria/abre o slide do HUD numa seção "HUD" oculta (`kind: 'system'`) e grava `Chapter.hud`; modo
    **Editar HUD** (faixa amarela, slide de baixo desbotado); em projeto em migração, Concluir migração antes.
  - **O HUD no palco Normal e nas miniaturas** (`canvas/layers/hud.tsx`, `src/hud/hud.strip.tsx`), com o MESMO desenho
    do render, como os objetos herdados do layout: não selecionáveis; clicar num deles = dica "Isto é do HUD do
    capítulo — **Editar no HUD do Capítulo**"; respeita `hud: 'hide'`/`'show'` e o padrão dos slides de módulo.
  - **Slide Mestre**: entrada "HUD do Capítulo (aparece em TODOS os slides)" no modo Slide Mestre; inserir Rótulo de
    Variável ou Contador num layout mostra a dica com o botão **Mover para o HUD** (o layout só vale em slide com
    layout — §D2.3). Se o modo Slide Mestre não tiver ponto de extensão para isso, pedido ao arquiteto do editor (L01).
  - **Ocultar o HUD do capítulo** (`slide.hideHud`): caixa em Design › Formatar Plano de Fundo e item no menu da
    miniatura; em slide de módulo, **Mostrar o HUD neste slide** (`hud: 'show'`).
  - Componentes: **Barra** (`meter`), **Temporizador / QTE** (`Slide.timers` — o mesmo temporizador que o "Avançar após
    N s para…" da L06 mostra — + barra de tempo por `slideTime()` ou pela animação), **Inventário** (o formulário
    CRIA/EDITA a tabela de itens embutida — "+ Item: nome, imagem" —, a variável lista com `itemTable`, a grade
    empacotada por `imageExpr` + `visibleWhen`, ou "lugar fixo"; opção "Abrir pela mochila no HUD", marcada por padrão,
    que gera o slide Mochila com Voltar e o botão no HUD como PARTES do componente), **Deck / Loja** (pelo esquema
    `BuiltinModule.form` — pedido ao arquiteto dos minigames; contorno: o esquema escrito na L08 a partir das `names`
    das configs, conferido por teste contra o módulo).
  - O modelo "Novela visual" ganha um HUD de exemplo DESLIGADO até a guarda virar `accept` (regra 4).
- **Pronto quando:** (a) HUD com Contador `{Placar}` e Barra de vida aparece em 10 slides de um capítulo sintético com
  0 cópia (o contador existe UMA vez no JSON), oculto em 2 com "Ocultar o HUD do capítulo"; no Edge emulado, o "+1" num
  alvo muda o contador em ≤ 1 quadro; (b) QTE de 3 s: tocar no alvo antes = sucesso; deixar esgotar = falha a 3.000 ±
  50 ms do fim da transição (pausa no meio não conta); barra de tempo descendo; (c) Inventário de 8 casas com 5 itens
  criados NO FORMULÁRIO (sem abrir Dados): pegar 3 em ordem → casas 1–3 com as imagens certas na ordem; tirar o 2º → a
  grade empacota; save/carga = o mesmo; "Dar item" nos objetos escolhe o item pelo seletor com miniatura; (d) Loja
  sintética (3 itens com preço, dinheiro 10): comprar o de 5 → dinheiro 5 e o item na lista; o de 8 → aviso de
  dinheiro insuficiente e nada muda; (e) HUD em projeto em migração pede Concluir migração; (f) o capítulo de teste com
  o verificador sem erro e 0 `logic.hudCoversUi`; (g) desfazer cada criação = documento igual; **(h) WYSIWYG: o quadro
  do palco Normal e o da miniatura de um slide com HUD = o quadro do player em 800×360, por comparação de pixels com a
  mesma tolerância das comparações de fidelidade do editor; (i) clicar num objeto do HUD no palco Normal não seleciona
  nada e mostra a dica com "Editar no HUD do Capítulo"; (j) excluir/duplicar o slide do HUD pela faixa = a pergunta /
  desabilitado com a dica (proteção da L01); (k) no Slide Mestre, inserir um Contador num layout oferece "Mover para o
  HUD" e o mover deixa o projeto com o contador só no HUD; (l) Pesquisar comandos: "placar", "vida", "mochila",
  "inventário", "todas as telas", "cronômetro" acham os comandos da L08 entre os 3 primeiros.**
- **Testes:** `test/hud*.test.ts(x)`, `test/components-state*.test.ts(x)`, `e2e/L08-hud.ts`.

## L09 MAPA DO JOGO — `src/map/**`

- **Depende de:** L03 marco 1 (`buildMapGraph`); L01 marco 1 (`VIEW_MODES`).
- **Ler:** F6_DESENHO §D4.3, §D5.5; `editor/src/verify/**` (o Worker e o `friendlyMessage` do E13).
- **Fazer:** Exibir › **Mapa do Jogo** (`view.map`) pelo `VIEW_MODES`; **um Worker só, o do mapa**
  (`src/map/map.worker.ts`) com `buildMapGraph` + layout em camadas sem dependência nova (condensação de ciclos,
  camadas pelo caminho mais longo, ordem por baricentro, sem sobreposição), recebendo os ACHADOS do Worker do
  Verificar já existente (não roda o verificador de novo); `@xyflow/react` com `onlyRenderVisibleElements`, num bloco
  PREGUIÇOSO; nós com título, nº de slides, tipo e selos dos achados do Verificar (o MESMO texto do painel); arestas com
  rótulo (botão, resultado de módulo), condicionais tracejadas; selos "regra do capítulo" e "abre a pausa/HUD" nos nós;
  clicar = vai ao slide; duplo clique = abre o bloco; filtros (capítulo, seção, só com achado, mostrar
  pausa/HUD/regras); teclado e leitor de tela. Só VISÃO (pergunta 11).
- **Pronto quando:** (a) SUB (cópia): abrir o Mapa até o 1º desenho ≤ 1,5 s (build de produção, mediana de 3, carga
  registrada), ≤ 320 nós; Salve e JANTAR ≤ 0,8 s; (b) arrastar/zoom no SUB: p95 ≤ 20 ms por quadro; (c) clicar num nó →
  slide ativo na faixa e no palco ≤ 100 ms; (d) selos de achados no mapa = as contagens do painel Verificar, código a
  código; (e) o JS principal do editor cresce ≤ 1 % (o mapa num bloco preguiçoso ≤ 120 KB gzip; `@xyflow` ~60 KB
  medido); (f) layout determinístico (2 aberturas = mesmas posições) e 0 nós sobrepostos (pelas caixas); (g) teclado:
  Tab entra no mapa, setas andam entre nós ligados, Enter vai ao slide; (h) Pesquisar comandos: "mapa", "fluxograma".
- **Testes:** `test/map*.test.ts(x)` (layout puro em Node), `e2e/L09-map.ts`.

## L10 GUIA DESENVOLVEDOR — `src/code/**`, `dev/scripts-route.ts`, `src/preview/{scripts,console}*`

- **Depende de:** L00; L01 marco 1 (`PREVIEW_HOOKS`, `files` no documento, rota `fs/`, listas de rotas); L04-A
  (empacotar seguro); L02 marco 2 (console, recarga); a instalação do CodeMirror (pergunta 1 — até lá, o contorno
  §D7.8).
- **Ler:** F6_DESENHO §D7 inteiro, §D2.8; `runtime/src/core/modules.ts`; `modules/src/kit/**`; EDITOR §8.8
  (segurança do servidor local); `local/analise/relatorios/vba_libs.md` §4 (o ranking das chamadas VBA).
- **Fazer:**
  - **Editor de Scripts** (`dev.scripts`, Alt+F11): Arquivos (`scripts/` + "Referência VBA" — `import/vba/` do
    projeto importado, SÓ LEITURA, como o Projeto VBA do VBE), abas, Problemas, Console, Ajuda da API; **Novo Script ▾**
    (`dev.newScript`: Minigame (módulo) com a fábrica, Função para "Executar macro", Vazio) gravando o `ModuleDecl`
    numa entrada; "Usar neste slide" abre o **Minigame deste slide** da L06 já com o módulo; salvar pelo `fs/`.
  - **Molde que roda em slide VAZIO**: o Minigame (módulo) usa só o que existe (`ctx.find` + criar o que falta por
    `clone` de uma forma padrão), mostra o controle ↑ ↓ | Fogo e termina com `win`/`lose` por toque/tempo.
  - Superfície: CodeMirror 6 (`src/code/surface.tsx`) quando aprovado; contorno até lá (caixa monoespaçada com números de
    linha, Tab, lista da API clicável).
  - **Servidor** (`dev/scripts-route.ts`, montado pela L01): empacotar (o `bundleScriptModule` endurecido da L04) para a
    prévia com `?v=<hash>` e mapa de código — **projeto sem confiança NÃO é empacotado** (nenhuma chamada ao Vite);
    diagnósticos pelo TS 7 do repositório (`tsc -p scripts/tsconfig.json --noEmit --pretty false`) ou, sem ele, só
    sintaxe pelo `stripTypeScriptTypes`; gerar `scripts/novelo.d.ts`, `novelo-kit.d.ts` e `tsconfig.json`
    (regerados quando a versão da engine muda); vigiar `scripts/` para edições externas (VS Code).
  - **Tipos sem dependência nova**: o `.d.ts` do projeto sai da emissão do TS 7 (`--emitDeclarationOnly`) + um
    ACHATADOR próprio que embute os poucos tipos do `@novelo/format` usados (`JsonObject`, `JsonValue`, `PlayerPrefs`,
    `Rect`, `ObjectId`, `InputBinding`) — ou escrito à mão e conferido por teste; nos dois casos um teste de tipos
    compila o Heli de aceitação contra o `.d.ts` GERADO. `src/code/api.generated.ts` pode ser DADO escrito à mão (nomes,
    assinaturas, doc pt-BR) com `satisfies Record<keyof ModuleContext, …>` (quebra o portão se a API mudar).
  - **Autocomplete** com os membros e os nomes do projeto (objetos dos slides que usam o módulo, variáveis, tabelas e
    campos, faixas, ações de entrada) e **sinônimos do VBA** (digitar `GotoSlide`, `Shapes(`, `.Visible`, `Wait`
    sugere o membro certo com a nota).
  - **Lints pt-BR** (texto): `eval`/`new Function` erro; `Math.random` aviso; import proibido erro; **`go.to`,
    `go.next`, `GotoSlide`, `SlideShowWindow`, `ActivePresentation`** erro com a explicação e o conserto ("scripts não
    navegam: termine com `ctx.go.end("saida")` e ligue "saida" a um slide em Minigame deste slide") — em vez do
    `TS2339` em inglês sobre um tipo anônimo.
  - **Ajuda da API** com a seção **"Do VBA para o Novelo"** (as ~20 chamadas do ranking do `vba_libs.md` com o
    equivalente — F6_DESENHO §D7.9).
  - **Reescrever em script…** (`dev.rewriteMacro`): numa linha "Ignorada pelo jogo: <macro>" da `ActionList` (item que a
    L06 mostra chamando este comando), cria o esboço da função em `scripts/` com o VBA da macro (de `import/vba/`) como
    COMENTÁRIO, troca a ação por `runScript` e abre a Referência VBA ao lado. O VBA fica no projeto do Erick (`local/`),
    nunca em `packages/`.
  - **Exportações e resultados** (`src/code/exports.ts`, para a L06): `listScriptExports(doc)` (arquivo.função +
    parâmetros e tipos, pelo TS no servidor ou por análise de texto como contorno) e `scriptOutcomes(doc, module)` (os
    literais de `ctx.go.end('…')`).
  - **Prévia**: módulos de script pelo `PREVIEW_HOOKS` (`src/preview/scripts.preview.ts`); recarga ao salvar = trocar
    o registro e reentrar o slide atual pelo instantâneo de entrada; **Console** (`dev.console`; `src/preview/
    console*`): `ctx.log`, erros com slide/ação ou arquivo:linha clicáveis, disparos (modo dev) e a linha de EXPRESSÃO
    do formato (com `X = valor` virando `setVar` do modo dev).
  - **Confiança por projeto** (F6_DESENHO §D7.6): projeto com scripts não criado neste PC pergunta 1×; sem confiança,
    módulos de script = cartão Vencer/Perder/Pular na prévia, o Editor de Scripts só lê e a rota não empacota.
- **Pronto quando:** (a) Novo Script › Minigame → "Usar neste slide" num slide VAZIO → F5 jogando em ≤ 2 s (build de
  produção) com o controle ↑ ↓ | Fogo e terminando em vitória/derrota; num slide sem o objeto citado, o Console mostra
  `objeto "Heli" não existe neste slide`; (b) salvar com a prévia aberta → jogando com o código novo em ≤ 1 s (p95 de 20
  salvamentos); (c) erro de tipo aparece ≤ 1,5 s depois de parar de digitar (TS 7 medido em 360–465 ms) e some ao
  corrigir; (d) autocomplete ≤ 50 ms com os membros do `ctx` e os NOMES dos objetos do slide; (e) o Heli de aceitação
  com 0 erro no TS 7 contra o `.d.ts` GERADO (teste automático) e a pasta `scripts/` aberta no VS Code com
  IntelliSense da API (roteiro manual registrado no CONTRACT); (f) editar o arquivo fora (outro processo) → a prévia
  recarrega ≤ 2 s; (g) projeto RECEBIDO com script: a pergunta aparece 1×; sem confiança nada do script roda (teste: o
  módulo vira cartão; nenhum `import()` do script; **nenhuma chamada ao `vite.build`** — espião); (h) JS principal do
  editor +≤ 1 %; superfície CodeMirror num bloco preguiçoso ≤ 150 KB gzip (bundlephobia: 128,7 KB); (i) Console:
  `ctx.log` e um erro com arquivo:linha certos; `Placar = 5` muda o contador do HUD da prévia; (j) pacote portátil: o
  Editor de Scripts abre, erros de sintaxe aparecem, Publicar com script de arquivo único funciona; **(k) `ctx.go.next()`
  e `GotoSlide 5` (colado do VBA) mostram o lint pt-BR com o conserto; (l) numa cópia do SUB (skipIf), o Erick troca 1
  macro "Ignorada pelo jogo" por script com "Reescrever em script…" e joga; (m) "Executar macro:" escolhe
  `arquivo.função` e preenche 2 argumentos pelo formulário sem digitar JSON; (n) a L04 (h) passa também pela rota da
  L10.**
- **Testes:** `test/code*.test.ts(x)`, `test/code-api-types.test.ts`, `test/code-dts.test.ts`,
  `test/scripts-route*.test.ts`, `e2e/L10-dev.ts`.

## L11 ACEITAÇÃO DA F6 — `e2e/L11-*.ts`, `test/l11-*.test.ts`

- **Depende de:** todas.
- **Como medir:** roteiros por RÓTULO visível (regra 13) e contagem do E14-novice (regra 14: cliques, 0 teclas de
  comando, caracteres, KLM); caminhos de referência e orçamentos no Anexo A.
- **Fazer / pronto quando (medido):**
  - **(a) Placar sem copiar slide** (amigo; projeto SINTÉTICO "parecido com o JANTAR" gerado pelo roteiro a partir do
    "Novela visual": hub + 3 lugares + basquete de 3 rodadas + slide Resultado): Variáveis (Placar) → HUD do Capítulo ›
    Contador `{Placar}` → "Mudar variável: Somar 1 em Placar" nos 3 aros → no slide Resultado, Ao Entrar "Se Placar ≥ 3
    → Vitória, Senão → Derrota" (caminho LOCAL — Regras do Capítulo ficam para "Vida ≤ 0 → Game over") → Ver como
    Celular: **≤ 46 cliques, 0 teclas de comando, ≤ 12 caracteres** (caminho A.1: 38 cliques, 7 caracteres, ~62 s
    KLM); **linha de base E11 medida pelo MESMO roteiro** (Rótulo de Variável copiado nos 10 slides + "Somar 1" pela
    lista — caminho A.2, ~71 cliques): o caminho da F6 ≤ 0,6 × a linha de base; **0 slide copiado** (nenhum par de
    slides com o mesmo palco além dos vinculados, contado pelo palco resolvido); verificador sem erro; no Android
    emulado o placar sobe nos 10 slides do capítulo e save/carga devolve o mesmo placar.
  - **(b) Inventário sem copiar slide**: Componentes › Inventário (itens Chave, Mapa, Lanterna criados no formulário com
    imagens SINTÉTICAS; "Abrir pela mochila no HUD") → "Dar item" (caixa do modo Objeto, item pelo seletor) em 3 objetos
    → porta "Se tem o item Chave → Ir para Sala; Senão → Mensagem 'Está trancada'" → Ver como Celular: **≤ 62 cliques,
    0 teclas de comando, ≤ 40 caracteres** (caminho A.6: 52 cliques, ~30 caracteres); **0 slide copiado**; nenhuma aspa
    digitada; a grade mostra os itens na ordem; a porta sem a chave mostra a mensagem (nunca um toque morto).
  - **(c) O mesmo numa CÓPIA do JANTAR** (skipIf), **migrada pelo Erick antes** (regra 7, pergunta 12): o placar do
    basquete e o "tablet" feitos UMA vez cada, MEDIDO: objetos com `control label` `{Placar}` = 1 (no HUD); slides com a
    grade do tablet 3 → 1; pílulas de placar copiadas removidas (contadas antes/depois, número no CONTRACT); o
    verificador sem achado NOVO além dos listados pela L03.
  - **(d) O Heli como script** (Erick): Desenvolvedor › Novo Script › Minigame → o Heli (≤ 150 linhas, `ctx` e, se
    quiser, `novelo/kit`) num slide de FORMAS sintéticas → ligado pelo **Minigame deste slide** (Se vencer / Se perder)
    **sem o JSON do Objeto** → F5 → mudar a velocidade e salvar (recarga ≤ 1 s) → um erro de digitação aparece e some →
    Publicar → no Edge Android emulado 800×360 com toques reais (↑ ↓ | Fogo, DECISOES #8): vence por tempo e perde por
    inimigo que passa, os resultados levam aos slides certos; 0 erro de console/HTTP; 0 violação de CSP; no hospedeiro
    falso com semente fixa, a entrada gravada "seguir a faixa do inimigo mais próximo e atirar" vence em 100/100
    sementes e "não atirar" perde em 100/100.
  - **(e) Sem regressão**: os roteiros do E14, da V08 e da W7 verdes; portão GLOBAL verde; a guarda da F6 vira `accept`
    (decisão do fechamento, depois de conferir os 13 lugares da §1.1 e o pedido do importador).
  - **(f) Revisão adversarial** (correção da semântica — suspensões, cascata, HUD —, segurança — CSP, confiança, nenhum
    `eval`, **empacotar não executa nada do projeto no Node** —, privacidade — nada de `local/` no repositório,
    fixtures sintéticas, VBA só no projeto —, licenças da dependência nova, DIRECAO).
  - **(g) Pesquisar comandos**: cada linha da §1.2 acha o comando esperado entre os 3 primeiros (teste gerado da
    tabela).
  - **(h) Teste com pessoas — MANUAL**: a L11 copia o Anexo B para a seção F6 do `docs/TESTE_COM_PESSOAS.md` (enunciados,
    "concluída quando", caminho de referência, ficha, gravidade, refazer depois da correção). **Sem as pessoas, a F6
    fecha "no que é automatizável" e o critério do amigo fica ABERTO** no ROADMAP (como a F4).

## 4. Riscos e o que já foi decidido para eles

| Risco | Decisão |
|---|---|
| Player/build/editor sem a F6 ignoram uma regra em silêncio (o jogo "trava" sem motivo) | guarda nos validadores (recusam com mensagem) por UMA constante nos 13 lugares (§1.1) + ordem das ondas (regra 4), como a F5 |
| **Projeto recebido executa código no Node ao ser empacotado** (`postcss.config.*`, `.env`, imports com query) | pedido urgente (§0) + L04 (h) + a rota da L10 não empacota sem confiança + item da revisão adversarial |
| Regra em cascata / laço infinito | dispara nos pontos de avaliação, por subida, ≤ 1× por cascata, limite de 8 rodadas com erro registrado; `logic.watchSelfTrigger` avisa antes |
| Regra que não dispara (escrita esquecida, lista suspensa ou abortada) | mudanças por DIFERENÇA (não por instrumentação); avaliação antes de cada suspensão e no aborto; testes da L02 (a) |
| "Mágica" (algo acontece e o autor não sabe por quê) | frases legíveis; selos no palco, no Painel de Seleção, na MINIATURA e na Classificação; bloco "Regras do capítulo que valem aqui"; painel F2 com "disparou/esperando"; Mapa; Console (regra 8) |
| Nomes que confundem ("Gatilho" de animação × regra; "HUD"; "Escolha" × "Escolhas") | regra 9; T0 com o amigo antes de congelar; Pesquisar comandos com as palavras dele (§1.2) |
| O caminho existe mas o amigo não o acha | roteiros por rótulo; orçamentos medidos como o E14; teste com pessoas no molde da F4 (Anexo B), refeito depois de cada correção |
| HUD invisível no editor (o amigo põe objetos embaixo) | o HUD desenhado no palco Normal e nas miniaturas como objeto herdado (L08 (h)/(i)) |
| HUD roubando o toque de um slide de fala ou de um minigame | só objeto do HUD COM interação captura; oculto por padrão em slide de módulo; `logic.hudCoversUi`; "Ocultar o HUD do capítulo" |
| Script de projeto recebido rodando na página do editor (que grava no disco) | confiança por projeto; sem confiança nada roda nem é empacotado; iframe com `sandbox` registrado como endurecimento (§8) |
| `eval` no site publicado | CSP sem `unsafe-eval`; lint no editor; console sem JS |
| Componente dessincronizado quando o autor edita os objetos à mão | referências, textos e cores relidos das partes; regenerar mantém o estilo por parte; "Converter em Formas" |
| Comandos estruturais deixando `Section.conditional` ou referências de capítulo penduradas | `syncSectionCopies` nas 12 chamadas; `forEachProjectReference` no excluir/mover/Publicar; teste gerado (L01 (f)) |
| Dependência nova não aprovada | L10 com o contorno (§D7.8); a troca é um arquivo |
| Peso do editor (mapa + editor de código) | blocos preguiçosos medidos (critérios L09 (e), L10 (h)) |
| Saves × regras/temporizadores | nada no save; carregar não dispara; temporizadores recomeçam (custo aceito, F6_DESENHO §D3.6) |
| `imageExpr` com imagem que o build não conhece | a norma do `setImage {assetExpr}` que o build já tem; offline inclui `collectDynamicAssetIds` |
| Importados "em migração" | até o pedido do importador, tudo da F6 é estrutural; depois, propriedades viram patches (regra 7); o JANTAR é migrado pelo Erick |
| Critérios de tempo inconclusivos (dispersão ~3×) | pares intercalados / tempo de CPU / custo novo isolado (regra 15) |
| F5 ainda em curso (donos sobrepostos em `player`, `runtime`, editor) | a F6 só dispara depois do fechamento da F5 (§0) |
| Grade lenta com tabela grande | virtualização + critério L05 (c) |

## 5. Perguntas ao Erick (não bloqueiam; o padrão vale até ele responder)

1. **Editor de código**: CodeMirror 6 (padrão — 128,7 KB gzip, erros de tipo pelo TS 7 do repositório no servidor
   local, e o VS Code continua servindo para os scripts) ou Monaco (IntelliSense completo no navegador, ~11,5 MB
   minificados e 101,7 MB no `node_modules`, um 2º TypeScript)? E **autoriza instalar** os 17 pacotes do CodeMirror
   (lista com versões no F6_DESENHO §D7.1, todos MIT, só no editor)? Padrão até responder: a L10 sai com o contorno.
2. **Placar/inventário em todos os slides**: HUD do capítulo (padrão — uma camada por cima de todos os slides do
   capítulo, como a pausa do SUB, desenhada também no palco e nas miniaturas, com entrada no Slide Mestre) ou pôr o
   placar nos layouts de fala da F5 (só nos slides com layout)?
3. **Scripts no pacote portátil do amigo**: sem o empacotador (padrão — scripts de UM arquivo, a guia Desenvolvedor
   fica oculta para ele) ou levar o rolldown (+~8 MB no zip de 57,8 MB) para scripts com vários arquivos e `novelo/kit`?
4. **Projeto recebido com scripts**: perguntar 1× por projeto se confia (padrão; sem confiança os minigames de script
   viram Vencer/Perder/Pular na prévia e nada é empacotado) ou nunca rodar scripts de projeto que não foi criado no
   seu PC?
5. **Carregar um save dispara regras?** Padrão: não (a condição é "recalculada" sem disparar; um QTE salvo no meio
   recomeça o tempo).
6. **"Mostrar na sequência só quando…" e o link**: a navegação explícita (link para o slide, Ir e voltar) entra mesmo
   com a condição falsa (padrão — e o nome diz "na sequência"; a janela Link avisa) ou também pula? (Levar também ao
   amigo no T0.)
7. **Variáveis dos componentes** (o que foi digitado no teclado de senha): variáveis de capítulo visíveis na grade, com
   descrição "do teclado da porta" (padrão) ou escondidas?
8. **Tabelas mudarem durante o jogo** (ex. vida de cada inimigo): não (padrão — estado em variáveis; tabela é dado
   fixo) ou sim (mais complexidade no save)?
9. **O Heli de script substitui o do SUB?** Padrão: não — é o jogo de aceitação; o do SUB continua o da engine.
   "Personalizar este minigame" (copiar um minigame da engine para `scripts/` do projeto) fica para depois (§8).
10. **CSP no site publicado** (bloqueia `eval` e script de fora; os 3 jogos não precisam de nada disso): sim (padrão)?
11. **Mapa do jogo editável** (arrastar uma seta entre blocos cria o link): só visão na F6 (padrão) ou entra já?
12. **Migração do JANTAR antes do amigo**: você conclui a migração do JANTAR (o importador deixa de regravá-lo) antes
    de entregá-lo ao amigo (padrão — a decisão de parar de reimportar é sua, não dele; EDITOR §8.4 já pergunta quando
    SUB, Salve e JANTAR deixam de ser reimportados) ou o amigo trabalha numa cópia à parte?

## 6. Decisões e trade-offs

| Tema | Decisão | Trade-off / motivo |
|---|---|---|
| "Sem copiar slide" | HUD do capítulo (`Chapter.hud`) reaproveitando a sobreposição da pausa, DESENHADO no palco e nas miniaturas e com entrada no Slide Mestre | um campo e uma camada nova no runtime/render; em troca vale para QUALQUER slide (Fala v0, JANTAR importado, Ctrl+M), não só os com layout da F5, e o verificador já sabe tratar sobreposição |
| Quando a regra dispara | nos pontos de avaliação (fim da lista, antes de cada suspensão, aborto, fim de quadro de módulo), por subida ou por mudança das `vars`; mudanças por diferença | "Somar 1; Somar 1" com "= 2" dispara 1×; "Vida −10; mensagem" dispara antes da mensagem; não dá para reagir a um valor intermediário DENTRO do trecho síncrono (ninguém pediu; o VBA também não fazia) |
| Navegação de regra | no fim da lista: o mesmo acumulador ("vale a última", com aviso); numa suspensão: lista própria que aborta a suspensa | um único ponto de verdade (FORMATO §8.1); o "Game over" de uma regra vence um `goto` anterior da mesma lista |
| Saves | nada da F6 no `SaveData`; carregar não dispara; temporizador recomeça | `SAVE_FORMAT_VERSION` continua 1 e nenhum save quebra; um QTE salvo no meio recomeça (o mesmo de hoje com `afterMs` e módulos) |
| `showWhen` | só a navegação SEQUENCIAL pula; `goto` entra; nome "Mostrar na sequência só quando…" | a condição é sobre "o fluxo da história"; link explícito é intenção — pergunta 6; o nome diz o alcance |
| `showWhen` sem carregar seção | cópia em `Section.conditional` (como `Section.hidden`) com integridade e `syncSectionCopies` | duplicação conferida; é o que deixa `next` síncrono; custo: estrutural nos importados |
| QTE | o controle que o amigo já conhece evolui ("Avançar após N s para…") e grava temporizador quando não é "Próximo slide" | um caminho só na tela; os dois formatos (`afterMs` e `timers`) coexistem no JSON e jogam igual (L06 (g)) |
| Componentes | GERADORES de dados comuns + `component` inerte; reabrir pela guia contextual; textos/cores relidos das partes | runtime e verificador sem caso especial; custo: reabrir e regenerar precisam ler as partes |
| `component.params` | sem referências, textos nem cores | renomear/excluir/colar/editar no palco continuam certos sem código novo |
| Inventário | tabela de itens embutida no formulário + `VariableDef.itemTable` inerte | "Dar item" vira seletor (sem aspas) e o verificador acusa item inexistente; custo: 1 campo inerte no formato |
| Tabelas | só leitura no jogo; colunas tipadas opcionais | save simples; estado estruturado vai em listas (deck, inventário) — pergunta 8 |
| Editor de código | CodeMirror 6 + TS 7 no servidor local (padrão; pergunta 1) | sem IntelliSense completo sem o servidor (o editor só no navegador é F7 — lá Monaco pode voltar à mesa); o VS Code cobre o trabalho pesado |
| Diagnósticos | o TS 7 do repositório (360–465 ms) + lints pt-BR para o que vem do VBA | o pacote portátil não leva o binário nativo (28 MB): lá só erros de sintaxe e os lints |
| Console | linguagem do FORMATO, não JS | sem `eval` na página do editor; quem quer JS usa um script |
| Scripts nunca navegam | resultado por `go.end`/variável, ligado no "Minigame deste slide" | o verificador e o Mapa veem todo destino; o script fica um pouco mais verboso — o lint explica a troca |
| Imports de script | relativos dentro de `scripts/` + `novelo/kit`; nada de npm, query nem CSS | nenhuma cadeia de suprimentos no site do jogo e nada executado no Node ao empacotar |
| CSP | `script-src 'self'` no site publicado | nenhum jogo atual usa `eval`/script embutido (conferido); hospedagens continuam genéricas (meta, não cabeçalho) |
| Confiança | pergunta por projeto, lembrada no navegador; sem confiança nada roda NEM é empacotado | barato e entendível; iframe `sandbox` (mais forte) mexe na prévia inteira — depois (§8) |
| Layout do mapa | próprio (camadas + baricentro) num Worker só (o do mapa), com os achados do Worker do Verificar | sem dependência nova; qualidade conferida por "0 sobreposição" e determinismo, não por estética |
| Mapa | só visão | editar ligações pelo mapa duplica o Ctrl+K/Configurações de Ação — pergunta 11 |
| Variáveis | escopos série/capítulo (sem "local"), mostrados como "Vale para: Jogo todo / Este capítulo" | save e verificador simples; componentes criam variáveis de capítulo descritas — pergunta 7 |
| Linguagem visual de blocos | não: "Se/Senão" em blocos na lista de ações | uma camada a menos; o vocabulário continua o do PowerPoint |
| Tarefas do editor | 7 tarefas de dono disjunto (L05–L10) + esqueleto (L01) | a aba Jogo e a área de Configurações de Ação ficam com UM dono cada (L01 e L06), os outros pedem ponto de extensão |

### 6.1 Discordâncias e ajustes em relação à revisão W10 (o que NÃO foi aplicado ao pé da letra, e por quê)

| Achado da revisão | O que a revisão pedia | O que este plano faz | Motivo |
|---|---|---|---|
| HUD no Slide Mestre / "Ocultar HUD" | caixa "Ocultar gráficos de fundo **e HUD**" em Formatar Plano de Fundo | caixa PRÓPRIA "Ocultar o HUD do capítulo" no mesmo painel e no menu da miniatura | o editor e o formato não têm hoje "Ocultar gráficos de fundo" (conferido por grep); juntar com um recurso que não existe criaria dois significados numa caixa |
| Caixas no modo Objeto | "ao lado de 'Tocar som'", como caixa independente do PowerPoint | as caixas "Mudar variável" e "Dar item" ficam independentes; "Tocar som" continua uma OPÇÃO (rádio) como o E11 fez | mudar o "Tocar som" para caixa mexe no E11 sem pedido de ninguém; o ganho da revisão (somar ponto sem abrir a lista) vem inteiro das duas caixas |
| Nome do `showWhen` | "Pular na sequência quando…" ou "Mostrar na sequência só quando…" | "Mostrar na sequência só quando…" | o campo guarda a condição POSITIVA; "Pular quando…" obrigaria o construtor a mostrar a condição negada |
| Inventário ligado à tabela | derivar a ligação lista → tabela das expressões | campo inerte `VariableDef.itemTable` | derivar exige varrer todas as seções (o editor carrega sob demanda) e é frágil (expressão montada); um campo inerte é dado verificável, renomeado pela L05 e lido pelo verificador (`logic.itemUnknown`) |
| Variáveis lidas/escritas por script | (revisão: "desliga `varNever*` para as variáveis que ele cita") | o verificador recebe `scriptVars` (literais de `ctx.vars.get/set` extraídos pela L10) ou `'any'` (padrão da CLI, que desliga as regras) | o verificador é puro e não lê `scripts/`; quem lê é o editor |
| Teste de vocabulário (T0) | ANTES de congelar a interface de L06–L08 | antes de congelar os RÓTULOS, mas NÃO bloqueia: sem o T0 até o L06 m1, valem os nomes da regra 9 | o T0 depende da agenda do amigo; os rótulos são baratos de trocar até o fechamento (o E11 é da L06) |
| Orçamentos | caminho de referência + folga | adotado; os números do Anexo A são ESTIMATIVAS montadas sobre os custos medidos do E11/E14 (ninguém rodou o editor da F6) — a tarefa remede no início e muda a interface se estourar | não dá para medir uma interface que não existe; o compromisso é o caminho, não o número |
| HUD em slide de minigame | oculto por padrão OU regra que cubra os controles | os dois: oculto por padrão (`hud: 'show'` para mostrar) e `logic.hudCoversUi` cobre o caso `show` com controles de toque | o padrão evita o problema; a regra pega quem liga de propósito |

## 7. Mudanças propostas em outros arquivos (para o arquiteto aplicar depois; este plano não edita nada existente)

| Arquivo | Onde | Mudança proposta | Quando / quem |
|---|---|---|---|
| `packages/cli/src/commands/build.ts` | `bundleScriptModule` | **URGENTE**: `css: { postcss: {} }`, `envDir` em pasta temporária vazia, plugin `resolveId` restrito a `scripts/` relativo `.ts/.js/.mjs` (sem query/CSS) + `novelo/kit`; teste com o projeto sintético da L04 (h) | JÁ (arquiteto de plantão; a F5 está editando a CLI — coordenar no `CONTRATO_MUDANCAS`) |
| `docs/ROADMAP.md` | tabela de fases, linha F6 | "Entrega": trocar "guia Desenvolvedor (Monaco)" por "guia Desenvolvedor (editor de código — CodeMirror 6 por padrão, pergunta 1 do PLANO_F6), HUD do capítulo, componentes por formulário, scripts no player — tarefas em `docs/PLANO_F6.md`"; "Pronto quando": "o amigo faz placar/inventário sem copiar slide **e o Erick escreve um minigame em TS no editor e joga no celular** (L11); o critério do amigo só fecha com o teste com pessoas" | já (arquiteto de plantão), junto com uma nota "W10: PLANO_F6 escrito e revisado" |
| `docs/ROADMAP.md` | "Situação por fase", linha F6 | "não começada — plano em `docs/PLANO_F6.md` + desenho em `docs/F6_DESENHO.md`; começa depois do fechamento da F5" | já |
| `docs/FORMATO.md` | §5.9 (nova), §4.1, §6, §8, §9, §5.2 | **§5.9 Lógica da F6** a partir do F6_DESENHO §D2–§D3 (regras, temporizadores, `showWhen`/`Advance.when`, HUD, `meter`, `imageExpr`, `component`, `columns`, `itemTable`, `slideTime()` e o contexto `trigger`, `SaveAction.label`, scripts com `args` posicionais, guarda e `ENGINE_ACCEPT`, os pontos de avaliação); §4.1 tabela de campos (`Chapter.hud/watches`, `TableDef.columns`, `VariableDef.itemTable`); §6 (`imageExpr`, `meter`, `component`); §8 linha "scripts" (`runScript` normativo); §9 (`slideTime()` na tabela de funções); §5.2 (`resolveSequential` com `skip` e a regra "a partir de oculto") | L00 |
| `docs/EDITOR.md` | §13, §1, §3.2, §0 | substituir o "caminho" do §13 por um resumo + ponteiros (`PLANO_F6`, `F6_DESENHO` §D5–§D7); §1 tabela de escopo (F6: + HUD do capítulo, Regras do Slide/do Capítulo, Minigame deste slide, Mapa só visão, Editor de Scripts Alt+F11, Console); §3.2 (os itens novos da faixa e a guia contextual Componente); §0 regra 3: "o HUD do capítulo aparece no palco e nas miniaturas"; §15 pedidos 10 → "atendido na F6 (L03)" | L01 (arquiteto do editor) |
| `docs/ARQUITETURA.md` | §7 (contratos) | linhas novas: "Regras/temporizadores/HUD" (`format/src/types/slide.ts` → runtime, verify, editor); "Percursos de projeto e de expressões" (`forEachProjectReference`, `forEachExprSite`, `syncSectionCopies` → editor, verify, importador); "Guarda" (`ENGINE_ACCEPT` → os 13 lugares); "API de scripts" (`runtime/src/core/modules.ts` + `ScriptApi`; produz: autor; consome: player, prévia); "Grafo do mapa" (`verify` `buildMapGraph` → editor); "Carregador de scripts" (`GameOptions`, L02/L04) | L00/L02 |
| `docs/ARQUITETURA.md` | §2 (pacotes) | `@novelo/editor` depende também de `@codemirror/*` (se aprovado); o player continua sem dependência nova | quando instalado |
| `docs/DEPENDENCIAS.md` | "Pedidos pendentes" | o pedido do CodeMirror 6 (17 pacotes, versões do F6_DESENHO §D7.1, MIT, só no editor; alternativa sem dependência = o contorno §D7.8); "Editor" → `@xyflow/react` passa a ser usado (L09) | já (registrar o pedido); a instalação é do Erick |
| `docs/DECISOES.md` | (só o Erick altera) | propor ao Erick registrar, se concordar com os padrões: "#21 F6: HUD do capítulo; CodeMirror 6; CSP no site; scripts nunca navegam; confiança por projeto; empacotar sem executar nada do projeto" | Erick |
| `docs/VERIFICACAO.md` | §4 (verificador) | a lista dos códigos novos (`flow.tapAnywhereMenu`, `anim.clickGroupInDialogue`, `text.smallOnPhone`, `logic.*` — inclusive `itemUnknown`, `linkIntoConditional`, `hudOnEnterWrites` —, `script.opaque`), a aresta `rule` e o `buildMapGraph` | L03 |
| `docs/CONTRATO_MUDANCAS.md` | "Mudanças feitas" + "Pedidos" | registro da L00 (formato), do pedido urgente do empacotador, dos pedidos ao importador e aos minigames, e as decisões dos pedidos da F6 (inclusive os ADIADOS da lista de entrada §0) | arquiteto da F6 |
| `docs/COMO_USAR.md` | seções novas | "Placar e mochila sem copiar slide" (HUD, Contador, Inventário), "Regras do Slide, do Capítulo e temporizadores", "Minigame deste slide", "Dados (tabelas)", "Mapa do jogo", "Scripts (para quem programa)" com "Do VBA para o Novelo" | L11 |
| `docs/TESTE_COM_PESSOAS.md` | seção nova "F6" | o Anexo B deste plano (T0 + tarefas do amigo e do Erick no molde da F4: enunciado, concluída quando, caminho de referência, ficha, gravidade, refazer) | L11 |
| `packages/editor/CONTRACT.md` | seções novas | "Estado (F6)", L01, L05–L11; o E11 passa os arquivos à L06 e o `variables.ts` à L05 (registro) | cada tarefa |
| `packages/runtime/CONTRACT.md`, `packages/render/CONTRACT.md` | seção L02 | a semântica implementada (pontos de avaliação, mudanças por diferença) + `RUNTIME_CONFIG.watchCascadeLimit` + `mountBeforeTransition` | L02 |
| `packages/verify/CONTRACT.md` | seção L03 | códigos, arestas, `buildMapGraph`, `scriptVars`, medidas antes/depois (pares intercalados) | L03 |
| `packages/player/CONTRACT.md`, `packages/cli/CONTRACT.md` | seção L04 | carregador de scripts, CSP, regras de import, segurança do empacotador | L04 |
| `packages/modules/CONTRACT.md` | Pedidos | `exports["./kit"]`; `BuiltinModule.form` (esquema de Deck/Loja); `BuiltinModule.vars(config)`; `mountBeforeTransition` | arquiteto dos minigames |
| `packages/importer/CONTRACT.md` | Pedidos | `import.ts:1078/1081` e `patches.ts:182/285` validam com `ENGINE_ACCEPT` (senão reimportar um projeto em migração com patch da F6 lança `ImportValidationError`) | dono do importador |
| `packages/format/CONTRACT.md` | seção L00 | tipos, guarda, `ENGINE_ACCEPT`, percursos novos, fixture `logic`, medidas | L00 |

## 8. Fora da F6 (registrado para não se perder) e fronteira com a F7

- **Labirinto montado por papéis** (EDITOR §13): o `maze` e o labirinto de hover por dados existem; o formulário fica
  para quando um jogo novo pedir.
- **Personalizar este minigame** (copiar um módulo da engine + kit para `scripts/` do projeto e editar): depois da
  pergunta 9; exige o kit exportado e licença MIT no cabeçalho do arquivo copiado.
- **Prévia em `iframe sandbox`** (endurecimento da confiança): mexe na prévia inteira (fonte em memória por
  `postMessage`); volta se scripts de terceiros virarem comuns.
- **"Quando desabilitado, ao tocar: mostrar mensagem…"** como campo do objeto (evitaria o Se/Senão da porta): depois,
  se o teste com pessoas mostrar que o aviso da seção Lógica não basta.
- **Tradutor automático de VBA**: não (DIRECAO #16); a F6 dá a ponte manual ("Reescrever em script…", "Do VBA para o
  Novelo", sinônimos e lints).
- **Mapa editável** (pergunta 11), **tabelas mutáveis** (pergunta 8), **variáveis locais de slide**, tipo `map` em
  variável (F6_DESENHO §D2.10).
- Pedidos ADIADOS de novo (§0): G1 (3), G4 (1), G6 (3), G7b (2) — voltam com o caso de um jogo novo.
- **F7 (fronteira):** o **editor sem instalação** precisa transpilar e empacotar scripts NO NAVEGADOR (sem o servidor
  Node): é decisão da F7 (opções: Oxc/rolldown em WebAssembly, ou Monaco com o TS embutido — a pergunta 1 desta fase
  muda de peso lá); **publicar com 1 clique** só leva o `game/scripts/*.js` que o build JÁ gera; **importar .pptm no
  editor** não toca a F6. O pacote portátil continua sem empacotador até a pergunta 3. A D2 da F7 é dona de
  `src/publish/**`: a mudança da L01 no `sanitize` é registrada para ela.

## 9. Fontes das medidas

Todas em `docs/F6_DESENHO.md` §D9 (o que foi medido, com que ferramenta, e a carga da máquina). As medidas de
dependências (CodeMirror × Monaco) vêm de `npm view` (tamanho e licença), da listagem `?meta` do unpkg (arquivos de
`monaco-editor@0.57.0/min/vs`) e do bundlephobia (`codemirror@6.0.2`, `@codemirror/lang-javascript@6.2.5`) — nada foi
baixado nem instalado. As do repositório (TS 7, Vite 8, `stripTypeScriptTypes`, `@xyflow`, builds do editor e do player,
pacote portátil) foram tiradas dos arquivos já instalados/construídos, só em leitura; os scripts de medida ficaram fora
do repositório. As medidas da revisão W10 (Verificar em 9 rodadas, empacotador × PostCSS, `--emitDeclarationOnly`,
200 condições, Vite morno, censo das variáveis do SUB, CSP × JS do player) estão no §D9 com a marca "revisão".
Os custos de interface do Anexo A vêm do `e2e/E11-jantar-patterns.ts` (passo 5) e do `e2e/E14-novice.ts`
(`local/.cache/editor/E14/novice-*.json`).

## Anexo A — Caminhos de referência e orçamentos (regra 14)

Contagem como o E14-novice: **cliques** (clique, botão direito, toque; arrastar = 1), **teclas de comando = 0**,
**caracteres** à parte, **KLM** = 1,3 s × cliques + 0,28 s × caracteres + 1,35 s × passos. Custos de partida medidos:
variável = 4 cliques (E11 passo 5); "Somar 1" pela lista = 5 + 2 de seleção (E11 passo 5); escolha de 2 opções à mão =
18 cliques (E14). O painel Configurações de Ação, depois de aberto, segue a seleção (não precisa reabrir). São
ESTIMATIVAS da interface proposta: cada tarefa remede no início (regra 14).

**A.1 Placar com HUD (F6) — L11 (a)**

| # | Passo | Cliques | Caracteres |
|---|---|---|---|
| 1 | Jogo › Variáveis › campo Nome › "Placar" › Adicionar | 4 | 6 |
| 2 | Jogo › HUD do Capítulo… (abre o Editar HUD) | 1 | 0 |
| 3 | Inserir › Componentes ▾ › Contador › OK (variável sugerida: Placar; posição padrão no canto) | 4 | 0 |
| 4 | Fechar HUD | 1 | 0 |
| 5 | Rodada 1: miniatura › aro › Inserir › Ação › ☑ Mudar variável (padrão "Somar 1 em Placar") | 5 | 0 |
| 6 | Rodadas 2 e 3: miniatura › aro › ☑ Mudar variável | 6 | 0 |
| 7 | Resultado: miniatura › Ao Entrar + › Se… › operador ▾ › ≥ › valor "3" › Então + › Ir para slide… › Vitória › + Senão › + › Ir para slide… › Derrota | 14 | 1 |
| 8 | Apresentação de Slides › Ver como Celular › fechar | 3 | 0 |
| | **Total** (8 passos, ~62 s KLM) | **38** | **7** |

Orçamento: **≤ 46 cliques, 0 teclas de comando, ≤ 12 caracteres**.

**A.2 Linha de base de hoje (E11, sem HUD — o mesmo projeto)**

| # | Passo | Cliques | Caracteres |
|---|---|---|---|
| 1 | Variável Placar | 4 | 6 |
| 2 | Inserir › Rótulo de Variável › OK › arrastar no palco | 4 | 0 |
| 3 | botão direito no rótulo › Copiar | 2 | 0 |
| 4 | nos outros 9 slides: miniatura › botão direito no palco › Colar | 27 | 0 |
| 5 | 3 aros: miniatura › aro › (1º: Inserir › Ação) › Lista de ações (avançado) › + › Mudar variável… | 17 | 0 |
| 6 | Resultado (Se/Senão — igual ao A.1 passo 7) | 14 | 1 |
| 7 | Ver como Celular | 3 | 0 |
| | **Total** | **71** | **7** |

Critério L11 (a): A.1 medido ≤ 0,6 × A.2 medido (mesmo roteiro, mesma máquina).

**A.3 "Visível quando Placar ≥ 3" num objeto — L06 (a)**: objeto (1) › botão direito › Formatar Forma… (2) › Lógica
(1) › Visível quando: Definir… (1) › operador ▾ › ≥ (2) › valor "3" (1) › fora/OK (1) = **9 cliques, 1 caractere**
(variável sugerida: a 1ª). Orçamento: **≤ 10 cliques, ≤ 2 caracteres**. (Digitar "Placar >= 3" na caixa livre é
código — não conta.)

**A.4 Teclado de senha de 4 dígitos — L07 (d)**: Inserir › Componentes ▾ › Teclado de senha (3) › Senha "1234" (1 +
4 caracteres) › Ao acertar: ir para ▾ › slide (2) › OK (1) = **7 cliques, 4 caracteres** (Ao errar no padrão).
Orçamento: **≤ 9 cliques, ≤ 6 caracteres**.

**A.5 Escolha de 3 opções com 1 "disponível se" — L07 (d)**: Inserir › Componentes ▾ › Escolha (3) › opções 1 e 2:
texto + destino ▾ + slide (3 + 3) › + Opção (1) › opção 3 (3) › Disponível se… (1) › operador ▾ › ≥ (2) › valor (1) ›
OK (1) = **18 cliques, ~20 caracteres**. Orçamento: **≤ 22 cliques**.

**A.6 Inventário — L11 (b)**

| # | Passo | Cliques | Caracteres |
|---|---|---|---|
| 1 | Inserir › Componentes ▾ › Inventário | 3 | 0 |
| 2 | Formulário: lista "Itens" (nome sugerido); 3 × (+ Item › Nome › digitar › Imagem… › escolher) | 12 | 17 |
| 3 | "Abrir pela mochila no HUD" (marcado) › OK | 1 | 0 |
| 4 | 3 objetos: miniatura › objeto › (1º: Inserir › Ação) › ☑ Dar item › item ▾ › escolher | 17 | 0 |
| 5 | Porta: miniatura › porta › Mais ações (lista) › + › Se… › tipo ▾ › "tem o item" › item ▾ › Chave › Então + › Ir para slide… › Sala › + Senão › + › Mensagem… › campo "Está trancada" | 16 | 13 |
| 6 | Ver como Celular | 3 | 0 |
| | **Total** | **52** | **30** |

Orçamento: **≤ 62 cliques, 0 teclas de comando, ≤ 40 caracteres**.

## Anexo B — Rascunho da seção F6 do `docs/TESTE_COM_PESSOAS.md` (a L11 copia; o T0 vem antes)

**T0 — teste de vocabulário (10 min, sem o editor novo; prints do editor atual).** Com o amigo (e o Erick respondendo
à parte). Perguntar e anotar as palavras EXATAS dele; as respostas viram os nomes e as `keywords` (§1.2):
1. "Onde você poria um placar que aparece em TODAS as telas do capítulo?" (mostrar a faixa: Página Inicial, Inserir,
   Design, Transições, Exibir › Slide Mestre, Jogo).
2. "O que você acha que é 'HUD'? E 'HUD do Capítulo (placar, vida, mochila)'?"
3. "O que é um 'Gatilho' aqui?" (apontar o do Painel de Animação) — "e 'Regras do Slide'?"
4. "'Mostrar na sequência só quando…': se um botão leva direto para esse slide, o que acontece?" (pergunta 6)
5. "Onde você faria a mochila? Como você diria 'o jogador pegou a chave'?"
6. "Para um tempo de reação (QTE), o que você usaria hoje?" (esperado: Transições › Avançar após)
7. "'Vale para: Jogo todo / Este capítulo' — o que muda?"
8. "'Converter em Formas' — o que você espera que aconteça?"

**Tarefas** (moderação, ficha e gravidade = §2, §4 e §6 do TESTE_COM_PESSOAS; "concluída sem documentação" = 0 pedidos
de ajuda; achado → tarefa → **refazer depois da correção**). Números de referência = Anexo A, medidos no roteiro da
L11 (cliques reais + KLM):

| # | Pessoa | Enunciado para ler | Concluída quando | Caminho mais curto (referência) | Referência do roteiro |
|---|---|---|---|---|---|
| F6-1 | amigo | "Faça o **placar do basquete** aparecer em todas as telas do capítulo e subir 1 quando acertar o aro." | o placar aparece nos slides do capítulo e sobe na prévia | Jogo › Variáveis (Placar); Jogo › HUD do Capítulo… › Inserir › Componentes › Contador; nos aros: Inserir › Ação › ☑ Mudar variável | A.1 passos 1–6: 21 cliques |
| F6-2 | amigo | "O jogo só termina bem se fizer **3 pontos**; senão vai para a tela de derrota." | com 3 pontos vai à Vitória, com menos à Derrota | slide Resultado › Configurações de Ação › Ao Entrar › Se… / Senão | A.1 passo 7: 14 cliques |
| F6-3 | amigo | "Faça uma **mochila**: o jogador pega a chave, o mapa e a lanterna, e vê os itens dele." | os 3 itens aparecem na mochila na ordem em que foram pegos | Inserir › Componentes › Inventário (itens no formulário); nos objetos: ☑ Dar item | A.6 passos 1–4: 33 cliques |
| F6-4 | amigo | "A **porta** só abre com a chave; sem ela, avisa que está trancada." | com a chave abre; sem, mostra a mensagem | porta › Mais ações (lista) › Se tem o item… / Senão › Mensagem | A.6 passo 5: 16 cliques |
| F6-5 | amigo | "Ponha uma **senha** de 4 números no cofre." | a senha certa leva ao slide do cofre aberto | Inserir › Componentes › Teclado de senha | A.4: 7 cliques |
| F6-6 | amigo | "Quando o tempo acabar (2 s), o jogador **perde**." | sem tocar, vai à tela de falha em 2 s | Configurações de Ação (slide) › Avançar após 2 s para: Slide… | 4–5 cliques |
| F6-7 | Erick | "Escreva o **Heli** como script, ligue no slide e jogue no **celular de verdade**." | vence/perde no Android pelo Jogar no Celular | Desenvolvedor › Novo Script › Minigame; Minigame deste slide; Jogar no Celular | L11 (d) |

Ficha e perguntas finais: as da §4 do TESTE_COM_PESSOAS, mais "o que você procurou e não achou?" ligado à §1.2
(palavras que faltaram viram `keywords`).
