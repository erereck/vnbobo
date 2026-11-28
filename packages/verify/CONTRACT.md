# @vnbobo/verify — contrato

**Responsabilidade:** verificador de FLUXO e checagens estáticas de um projeto carregado. Puro (sem
Node/DOM — `tsconfig.src.json`). Roda na importação (resumo vai para `ImportReport.flow`), em
`vnbobo verify` e antes de cada build.

**Dono:** T09 VERIFY — `packages/verify/**` (menos o barril `src/index.ts`, que é do arquiteto).

**Estado:** IMPLEMENTADO (T09, onda 1, 12/10/2026) + duas rodadas de CORREÇÃO de revisão adversarial
(mesmo dia; a 2ª à tarde). Detalhes, números e pendências na seção "T09" abaixo. **F5 (P03, W9, 16/10/2026):**
roda sobre o slide RESOLVIDO, achado de objeto herdado/de layout UMA vez (`VerifyIssue.alsoIn`) e 8 códigos `vn.*` —
seção "P03". **F6 (L03, W13, 19/10/2026): FEITA** — as arestas da lógica (temporizador, regra do slide, Regra do
Capítulo com `FlowEdge.rule`, HUD, `showWhen`, `Advance.when`), 17 códigos novos (as 3 regras adiadas da F4,
`logic.*`, `script.opaque`), `VerifyOptions.scriptVars`/`tables` e **`buildMapGraph` (MARCO 1 PRONTO)** — seção "L03 da
F6" no fim deste arquivo.

## API

Tudo exportado por `src/index.ts` (exports ADITIVOS da primeira passada pendentes de ratificação do
arquiteto — Pedido 4).

- `buildFlowGraph(project, sections, opts?: FlowOptions): FlowGraph` — `{ slides, edges, entries,
reachable, index }`. Cada `FlowEdge` = `{ from, to, via, objectId?, conditional, site?, overlay?,
passive? }`; `to` é um `SlideId`, `endShow` (volta ao título/launcher) ou `dynamic` (depende do
  histórico/save: `gameOver` sem slide, `retry`, `load`, `menu load`, `startChapter continue`, ou
  `lastViewed`/`return` sem destino possível). `opts.moduleOutcomes`: `all` (padrão) | `win` | `none`;
  `opts.maxFixedPointIterations` (padrão `VERIFY_CONFIG.maxFixedPointIterations` = 1000).
- `verifyProject(project, sections, opts?): VerifyReport` — `{ summary: FlowSummary, issues, chapters?,
counts? }`; `chapters[]` = `ChapterFlowStats` (`slides`, `hidden`, `reachable`, `unreachable`, `deadEnds`,
  `endReachable` — o FIM do capítulo é alcançável: algum slide alcançável executa `completeChapter` dele
  ou sai pelo fim sequencial → `Chapter.onEnd`; `endShow` solto não conta). Opções: `minTouchPt` (padrão `defaultMinTouchPt(project)` = `minTouchPx × stage.w / 640`
  = 66 pt), `touchBlockers` (`aboveOrInteractive` = a regra que o player — `render/src/hit.ts` —
  implementa, **padrão** | `any` = leitura literal de FORMATO §6, modo estrito — Pedido 2),
  `modulesAlwaysWin` (= `moduleOutcomes: 'win'`), `moduleOutcomes`, `maxFixedPointIterations`, `now`
  (relógio do `generatedAt`), `files` (arquivos existentes na pasta do projeto → confere
  `AssetEntry.file`), `freeFontFamilies` (ex. `Object.keys(WEB_FONTS)` de `@vnbobo/fonts`).
- `checkTouchTargets(slide, minTouchPt, opts?: { uiOnly?, amplification?, blockers? })` — só alvos de
  CLIQUE (hover nunca é ampliado); `blockers` padrão `aboveOrInteractive`. Campo de texto (`control
textInput`) é `<input>` NATIVO: recebe o toque direto (com ou sem `ui`) e nunca é ampliado — menor que o
  mínimo avisa sempre.
- `checkPrivacy(project, sections)` — caminhos locais e e-mails em QUALQUER string (inclusive `origin.raw`).
- `hasBlockingIssues(report)` — há `severity: 'error'` (o build deve parar).
- `VERIFY_CODES` (catálogo: severidade padrão + descrição pt-BR), `VERIFY_CONFIG` (constantes),
  `isProprietaryFont(family)`, `defaultMinTouchPt(project)`.
- **F6 (L03)**: `VerifyOptions.scriptVars` (`{ reads, writes } | 'any'`) e `VerifyOptions.tables` (`TableId →`
  dados de `data/<id>.json`); `FlowEdge.rule?: ChapterId` e `FlowEdge.via` com `'hud'`; **`buildMapGraph(project,
sections, opts?: MapOptions): MapGraph`** em `src/map.ts` (`MapOptions` = `FlowOptions` + `flow?` (o grafo pronto) +
  `findings?` (os achados do Verificar); `MapGraph = { nodes, edges, sideEdges, nodeOf }`) — **ainda FORA do barril**
  (Pedido 1 da L03: importe por caminho, `packages/verify/src/map.ts`, até o arquiteto exportar).

## Semântica do grafo (aplica o formato; não reinventa)

| Fonte de aresta                                                                                         | Como entra                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `on.click`, `on.hover`, links de texto (`run.link.click/hover`), `control.onSubmit`, itens de `choices` | ações do objeto; objeto oculto/`visibleWhen`/`enabledWhen` → `conditional`. Mesma regra do hit test do render (`interactionReachable`): a interação do objeto só dispara se alguma FOLHA da subárvore dele é alcançável — `hit: 'none'` nele OU num grupo ancestral = transparente; filho de grupo com `raster` ativo nunca é acertado (o grupo é a folha; `underRaster` do render); um descendente com a MESMA interação captura o toque. O `on.click` de item de `choices` nunca é inerte (o `confirm` do teclado o ativa, FORMATO §5.7) |
| slide `tapAnywhere` (com `player.dialogueTapAdvance` ligado)                                            | `tapActions` (ausente = `[next]`); clique sem `ui` entre a folha e o DONO do clique (`ui` num grupo acima do dono não vale — `uiInChain` do render) e `input.confirm` não geram aresta (viram "tocar em qualquer lugar"); se iriam para OUTRO destino que o toque → `flow.inertNav` (info)                                                                                                                                                                                                                                                 |
| `advance.afterMs` definido                                                                              | `next` (`via: 'auto'`); `advance.onClick` só fora do modo quiosque (`via: 'tap'`)                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `next`/`prev`/`first`/`last`                                                                            | SEMPRE `resolveSequential`; `next` no último slide → `Chapter.onEnd` (`endShow` ou `loop` = `chapter.start`); `prev` no primeiro não faz nada                                                                                                                                                                                                                                                                                                                                                                                              |
| `onEnter`, `input.<ação>`                                                                               | ações do slide; `onExit` NÃO gera aresta (`flow.navInOnExit`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| lista de ações                                                                                          | navegação acumulada, vale a ÚLTIMA (FORMATO §8.1): uma navegação de nível mais alto sem `when` que SEMPRE produz pedido anula as anteriores da mesma lista, inclusive as aninhadas (`flow.navShadowed`); as condicionais e as que podem não fazer nada em runtime (`prev` sem destino, `lastViewed`, `return { fallback: 'none' }`, alvo inexistente) só tornam as anteriores condicionais                                                                                                                                                 |
| `Slide.module`/`Slide.challenge` e ações `startModule`/`challenge`                                      | `onWin`/`onLose`/`onSkip`/`outcomes` (condicionais; filtro `moduleOutcomes`); `checkpoint` explícito (do slide OU da ação) → aresta PASSIVA `retry`                                                                                                                                                                                                                                                                                                                                                                                        |
| `goto`, `call`, `randomGoto` (todas, condicionais), `gameOver {slide}`                                  | destino direto (inexistente → `flow.deadLink`, sem aresta)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `endShow`, `menu title/chapters`                                                                        | `endShow` (saídas de jogo)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `gameOver` sem slide, `retry`, `load`, `menu load`                                                      | `dynamic` (saídas de jogo)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `newGame`                                                                                               | `project.start` (ou início do capítulo pedido); `startChapter` → início do capítulo (+ `dynamic` no `continue`)                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `call`/`return`                                                                                         | `return` → CADA chamador cuja REGIÃO contém o slide; + `fallback` (`next`) se o slide pode estar com a PILHA VAZIA (fluxo principal) — essa volta FAZ PARTE do fluxo principal (a ficha do Salve fica na sequência e é chamada pelas falas seguintes)                                                                                                                                                                                                                                                                                      |
| `lastViewed`                                                                                            | cada predecessor ALCANÇÁVEL (histórico; abrir a pausa não conta; navegação feita na pausa conta a partir do slide de baixo); nunca o próprio slide (o histórico não repete o slide atual — `enterSlide`)                                                                                                                                                                                                                                                                                                                                   |
| pausa (`Chapter.pauseSlide`)                                                                            | abre (aresta passiva `pause`) de todo slide do capítulo (`player.pauseEverywhere`) ou dos que têm `pause`, `menu pause` ou `menu inventory`; as ações dela navegam a partir do slide de BAIXO (`overlay`) SEM mexer na pilha (navegação feita na pausa sobre uma região chamada continua na região); o avanço do próprio slide de pausa não roda na sobreposição; alcançado NORMALMENTE (ex. `goto`), ele também navega como slide comum                                                                                                   |

**Fluxo principal** (pilha possivelmente vazia) = alcançável a partir das entradas e dos destinos de
arestas que LIMPAM a pilha (`gameOver {slide}`, `newGame`, `startChapter` — FORMATO §8.2) vindas de
qualquer slide alcançável, sem `call` nem a volta do `return` a um chamador, mais o `fallback` do
`return` e o `lastViewed` a partir dele. É uma busca no produto (slide × "pilha vazia?"); o `fallback`
é resolvido DENTRO da busca (não custa iteração).

Região de um chamado = o que se alcança dele sem passar por `return`, `call` (a continuação de uma
chamada aninhada é o próprio chamador), limpeza de pilha (`gameOver`, `retry`, `load`, `newGame`,
`startChapter`), `endShow`, ABERTURA da pausa ou aresta passiva. A navegação feita NA pausa sobre um
slide da região faz parte dela (`enterSlide` só empilha em `call` e desempilha em `return`: um `goto` da
pausa mantém o quadro — o `return` no destino volta ao chamador). `lastViewed` e a volta do `return` a chamadores
dependem da própria alcançabilidade: ponto fixo monotônico (convergência por contagem de destinos;
adjacência por índice; regiões de todos os chamados de uma vez por componentes fortemente conexas +
conjuntos de bits). Sem convergir em `maxFixedPointIterations` → `flow.incomplete` (o resultado é
parcial e o relatório diz isso).

**Saída de jogo** (para beco sem saída) = aresta que não é de pausa (`overlay`) nem passiva (os menus
`title`/`chapters`/`load` do player contam como saída).

## Códigos (`VERIFY_CODES`)

| Código                   | Severidade                                                                                                                                                                                                     | Quando                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flow.unreachable`       | aviso (oculto = info)                                                                                                                                                                                          | nenhuma aresta das entradas chega                                                                                                                                                                                                                                                                                                                                                                          |
| `flow.deadEnd`           | aviso                                                                                                                                                                                                          | slide alcançável sem saída de jogo (só a pausa o tira dali)                                                                                                                                                                                                                                                                                                                                                |
| `flow.deadLink`          | **erro**                                                                                                                                                                                                       | ação/`checkpoint` para slide inexistente; `startChapter`/`newGame` para capítulo inexistente (inclusive em `onExit`; conferido por `forEachReference`)                                                                                                                                                                                                                                                     |
| `flow.hiddenOnlyByNext`  | info                                                                                                                                                                                                           | oculto alcançado só por navegação sequencial a partir de outro oculto (DECISOES #18b)                                                                                                                                                                                                                                                                                                                      |
| `flow.callWithoutReturn` | aviso                                                                                                                                                                                                          | a região chamada não tem `return` e pode sair mantendo o quadro (`endShow`, menu; sair SÓ por `gameOver`/`newGame`/`startChapter`/`load`/`retry` limpa a pilha e não avisa), ou chega a um slide do fluxo principal que NÃO executa `return` (`goto`, `lastViewed`, navegação feita na pausa…; um slide que executa `return` desempilha o quadro ali — se ele também segue adiante, o destino é conferido) |
| `flow.navInOnExit`       | aviso                                                                                                                                                                                                          | navegação dentro de `onExit`                                                                                                                                                                                                                                                                                                                                                                               |
| `flow.navShadowed`       | info                                                                                                                                                                                                           | navegação anulada por outra incondicional posterior (que sempre navega) na mesma lista                                                                                                                                                                                                                                                                                                                     |
| `flow.inertNav`          | info                                                                                                                                                                                                           | clique sem `ui` (ou `input.confirm`) num slide `tapAnywhere` com navegação para um destino que o toque do slide NÃO leva (o botão não funciona no player; "marque `ui`")                                                                                                                                                                                                                                   |
| `flow.incomplete`        | aviso                                                                                                                                                                                                          | o ponto fixo não convergiu no limite: inalcançáveis/becos podem ser falsos                                                                                                                                                                                                                                                                                                                                 |
| `expr.crossSlideBase`    | aviso                                                                                                                                                                                                          | `visible("…")`/`textOf("…")` literal de objeto (ou identidade) que só existe em OUTRO slide e tem base oculta ou CONDICIONAL (`visibleWhen` nele ou num grupo ancestral — o runtime avalia a cadeia só no slide do objeto) / texto                                                                                                                                                                         |
| `expr.unknownRef`        | aviso                                                                                                                                                                                                          | `visible`/`textOf` com ID que não é objeto nem identidade                                                                                                                                                                                                                                                                                                                                                  |
| `touch.smallTarget`      | aviso                                                                                                                                                                                                          | alvo de clique (`on.click`, link, gatilho de sequência interativa — com a mesma regra de toque do grafo) < mínimo e sem espaço livre para a ampliação (folhas encostadas com a MESMA ação contam como um alvo só; `touchBlockers` escolhe quem bloqueia, padrão = o player); campo de texto (`<input>` nativo, toque direto com ou sem `ui`) < mínimo SEMPRE — o player nunca o amplia                     |
| `privacy.localPath`      | **erro** (pasta de usuário, inclusive `/mnt/c/Users/…` e `..\..\Users\…`) / aviso (outro caminho absoluto)                                                                                                     | em qualquer string do projeto e das seções; a mensagem mascara o nome do usuário; URL (`https://…/Users/…`) não é caminho local                                                                                                                                                                                                                                                                            |
| `privacy.metadata`       | aviso                                                                                                                                                                                                          | e-mail (nome de arquivo como `sprite@2x.png` não é e-mail)                                                                                                                                                                                                                                                                                                                                                 |
| `font.unlicensed`        | **erro** (fonte Microsoft/Monotype como substituta ou face) / aviso (face sem licença, asset de fonte sem face — ex. `.fntdata` —, substituta sem arquivo livre conhecido quando `freeFontFamilies` é passado) |                                                                                                                                                                                                                                                                                                                                                                                                            |
| `text.overflowRisk`      | aviso                                                                                                                                                                                                          | texto que cabia com a fonte autorada e deixa de caber com a substituta SEM a mesma métrica (estimativa por largura média; `autofit: shape`, `raster` válido e `role: data` ficam de fora)                                                                                                                                                                                                                  |
| `asset.missing`          | **erro**                                                                                                                                                                                                       | asset referenciado fora do manifesto, ou (com `files`) arquivo ausente                                                                                                                                                                                                                                                                                                                                     |

## Regras

- Navegação sequencial SEMPRE por `resolveSequential`; aninhamento de ações SEMPRE por
  `childActionLists`; os locais das listas são os de `forEachAction` (teste garante que cobrem as
  mesmas ações); referências a slides conferidas por `forEachReference` (nunca deduza localização do
  prefixo do ID — a localização vem de `ProjectIndex.location`).
- Entradas: `project.start` e o `start` de cada capítulo (`unlockWhen` não é avaliado: depende do
  perfil, assumido possível). `Chapter.pauseSlide` é alcançado pelas arestas de abertura da pausa.
- Erros (`severity: 'error'`) bloqueiam o build (`hasBlockingIssues`); avisos e informações não.
- Determinístico: mesma entrada → mesmo relatório (ordem: slide na ordem do projeto, severidade,
  código); `now` injetável. Não muta o projeto.

---

## T09 — relatório (12/10/2026)

### Feito

- `src/graph.ts` (`buildFlowGraph`, `analyzeFlow`), `src/actions.ts` (listas de nível mais alto +
  "vale a última" + `interactionReachable`, a regra de toque compartilhada com `touch.ts`), `src/reach.ts`
  (Tarjan iterativo + bitsets), `src/flow.ts` (fluxo + links mortos + `FlowSummary`), `src/expr.ts`,
  `src/touch.ts`, `src/privacy.ts`, `src/fonts.ts` (licença + transbordo), `src/assets.ts`,
  `src/verify.ts` (orquestra, ordena, conta), `src/model.ts` (índices), `src/config.ts`
  (`VERIFY_CONFIG`, `VERIFY_CODES`, fontes proprietárias), `src/types.ts`.
- Testes (111 + 6 pulados sem dados reais): `graph.test.ts` (uma fonte de aresta por teste + as correções
  das revisões), `flow.test.ts` (fixture `minimal` + cada código de fluxo), `checks.test.ts` (expr, toque,
  privacidade, fontes, transbordo, assets), `actions.test.ts` (listas × `forEachAction`, "vale a última",
  `interactionReachable`), `verify.test.ts` (projetos sintéticos que disparam TODOS os códigos do
  catálogo, determinismo, não-mutação, desempenho), `real-project.test.ts` (`it.skipIf` sem
  `local/projects/<id>`). Construtores sintéticos validados pelo validador do formato: `test/build.ts`.
- Segunda passada (retomada depois do limite de uso, 12/10 manhã), guiada pelos jogos REAIS:
  - **Correção — `return` com pilha vazia**: o `fallback` (`next`) FAZ PARTE do fluxo principal (antes:
    **116 inalcançáveis + 1 beco sem saída falsos no Salve**; agora 1 inalcançável, o órfão real).
  - Itens de `Slide.choices`: o `on.click` nunca é inerte (o `confirm` do teclado ativa o item).
  - `touch.smallTarget`: gatilhos de sequência interativa contam como alvo de clique.
  - Desempenho do pior caso: deduplicação só nos grupos de pedidos dinâmicos que podem repetir.
- **Terceira passada — correção da revisão adversarial** (10 achados "minor", todos reproduzidos com os
  projetos sintéticos do revisor antes de corrigir; nenhum deles mudava os 3 jogos, exceto o 6):
  1. **Ponto fixo cortado em silêncio** (cadeia de N `return` com fallback custava N iterações; N=1.200 →
     200 inalcançáveis falsos em 1,3 s): o `fallback` agora é resolvido DENTRO da busca (produto slide ×
     "pilha vazia?"); só a volta a chamadores e o `lastViewed` iteram. A mesma cadeia: 0 falsos em 33 ms;
     os 3 jogos convergem em **2 iterações** (o Salve levava 4). Sem convergir → `flow.incomplete` (aviso
     novo; não erro, porque não quebra o jogo publicado — só torna o relatório parcial, e ele diz isso).
  2. **Arestas que limpam a pilha**: destinos de `gameOver {slide}`/`newGame`/`startChapter` vindos de
     QUALQUER alcançável entram no fluxo principal (o `return` lá vai ao `fallback`, como no runtime —
     `enterSlide('gameOver')` zera a pilha). Região chamada que só sai por limpeza de pilha não é
     `flow.callWithoutReturn`.
  3. **"Vale a última" só para quem sempre navega**: `prev` sem destino, `lastViewed`, `return
{ fallback: 'none' }` e alvo inexistente não anulam as anteriores (o runtime registra "nada a
     fazer"/falha e a anterior vale) — predicado `alwaysNavigates(model, base)`, calculado por slide de
     baixo na sobreposição de pausa.
  4. **Teste de toque igual ao render**: `hit: 'none'` em grupo ancestral torna os filhos transparentes;
     no `tapAnywhere`, `ui` precisa estar entre a folha e o dono do clique (não num grupo acima); um
     descendente com a mesma interação captura o toque; grupo com `raster` ativo é folha. Uma só função
     (`interactionReachable`) para o grafo e para `touch.smallTarget`.
  5. **`checkpoint` das AÇÕES `startModule`/`challenge`** → aresta passiva `retry` (o CONTRACT já
     prometia; o código só tratava o do slide).
  6. **`flow.inertNav`** (info, código novo): clique sem `ui` num slide de fala com navegação para outro
     destino que o toque deixava de ser "descartado em silêncio". SUB: **9 casos no ep1** (os mesmos do
     revisor); JANTAR: 0 (os 36 cliques inertes vão para onde o toque já vai); Salve: 0.
  7. **Menus do player** `title`/`chapters`/`load` são saída de jogo (antes: beco sem saída falso num
     slide final só com "voltar ao título").
  8. **Privacidade**: `sprite@2x.png` não é e-mail (TLD que é extensão de mídia/arquivo); `/mnt/c/Users/…`
     (WSL) e `..\..\Users\…` (relativo) viram erro; URL com `/Users/` continua não sendo caminho local.
  9. **`touchBlockers` padrão = `aboveOrInteractive`** (a regra que o player implementa); `any` vira o
     modo estrito. Ver Decisões e Pedido 2.
  10. Linha do barril corrigida (o barril é do arquiteto; Pedido 4).
- **Quarta passada — correção da 2ª revisão adversarial** (12/10 tarde; 7 achados "minor", cada um
  reproduzido antes de corrigir com as sondas do revisor). 13 testes novos; numa cópia do pacote com as
  correções desfeitas, os 8 das correções 1–4 e das lacunas F/G FALHAM (os 3 da pausa passam nos dois
  lados — o comportamento já estava certo; o de desempenho da privacidade não foi rodado contra as regex
  antigas: levaria minutos). Nenhum muda as arestas dos 3 jogos (comparação aresta a aresta idêntica);
  só o 1 muda um aviso real:
  1. **Campo de texto não é ampliado**: o `<input>` nativo (`render/src/node.ts` `buildControl`,
     `pointer-events: auto`) recebe o toque direto e a ampliação de `render/src/hit.ts` só considera
     objetos com clique/gatilho e links. Agora: campo menor que o mínimo avisa SEMPRE ("campo de texto …
     que o player não amplia"), com ou sem `ui`. Real: +1 aviso no ep3 (`ep3.s2757/9408`, posição 153,
     306×35,4 pt, em área livre — antes passava calado); `ep3.s2733/7402` já avisava (encostava num vizinho)
     e agora diz o motivo certo.
  2. **Filho de grupo com `raster` ativo**: não recebe toque (clique, hover, link) — o render acerta o
     grupo-raster e procura a interação dele para CIMA (`underRaster`/`isLeaf`). Antes: aresta e
     `touch.smallTarget` de um filho que o jogo nunca acerta. `blockedByAncestor` em
     `interactionReachable` e nos links de texto. 0 grupos com raster nos 3 jogos hoje.
  3. **Falso `flow.callWithoutReturn`**: a região chamada que chega a um slide do fluxo principal que
     EXECUTA `return` não vaza (o `return` desempilha ali); se esse slide também segue adiante, o destino
     entra na região e é conferido. 0 casos nos 3 jogos.
  4. **`expr.crossSlideBase` com `visibleWhen`**: o runtime avalia `hidden` E `visibleWhen` da cadeia
     (objeto + grupos) só no slide do objeto (`visibleOnSlide`, `runtime/src/core/actions.ts`); fora dele
     devolve `true`. Base condicional agora avisa ("base condicional (visibleWhen)"), também por
     identidade. Real: continua 1 (o `ChecarSeMorreu` do ep3).
  5. **Privacidade com custo LINEAR**: o revisor mediu 6 s numa string de 80 mil caracteres; medi pior —
     `'x'×100 mil + '@'` **45,7 s**, `'a@' + 'b.'×50 mil` **67,5 s**, e TAMBÉM uma regex de caminho (o
     lookbehind de tamanho variável da exclusão de URL) `'a/Users'×15 mil` **9,2 s**. Agora: e-mail
     procurado em volta de cada `@` (parte local à esquerda + domínio com regex aderente) e exclusão de URL
     por máscara de uma passada (`urlMask`): os mesmos casos em **0,3–4 ms**. Equivalência conferida por
     fuzz diferencial contra as regex antigas: **1,7 milhão de strings aleatórias, 0 diferenças** (a
     mensagem mascarada exata, ~5,5 mil e-mails e ~13 mil pastas de usuário). Teste de desempenho novo
     (6 strings de 100 mil caracteres < 300 ms).
  6. **Testes da pausa**: `return` (chamador do slide de baixo; `fallback` do de baixo com pilha vazia),
     `lastViewed` (histórico do de baixo) e `call` (o de baixo é o chamador) pedidos NA sobreposição — o
     comportamento já estava certo; agora tem teste.
  7. Barril NÃO tocado (Pedido 4 mantido); Pedido 5 marcado como ATENDIDO pela T08; a frase dos 39 % sai
     da conferência; **`ChapterFlowStats.endReachable`** (aditivo): o FIM do capítulo é alcançável
     (`completeChapter` ou fim sequencial → `Chapter.onEnd`), para a tabela da T13.
  - Além dos 7, duas lacunas que as próprias sondas do revisor mostravam (F e G) e que o runtime confirma
    (`enterSlide` só mexe na pilha em `call`/`return`/`gameOver` e não repete o slide atual no
    histórico): **navegação feita NA pausa sobre uma região chamada continua na região** (antes, o
    `return` no destino não voltava ao chamador — beco sem saída falso se a pausa só abre ali) e
    **`lastViewed` nunca volta ao próprio slide** (um `goto` para si mesmo não repete o histórico). 0
    casos nos 3 jogos (a pausa do SUB só faz `endShow`).

### Números medidos

Método dos números REAIS: os 3 jogos importados EM MEMÓRIA pelo `importProject` (`write: false`,
originais só leitura, patches de `local/projects/<id>/patches/` aplicados; nada gravado), REIMPORTADOS
na 4ª passada (12/10, ~15:35; importação: Salve 7,8 s, JANTAR 10,9 s, SUB 96 s com a máquina carregada),
e passados a `verifyProject` com `freeFontFamilies = Object.keys(WEB_FONTS)`. Máquina compartilhada com
os outros agentes da onda (tempos com carga; o mesmo código varia 2× entre rodadas). Scripts de medição
fora do repositório (scratchpad e `local/.cache/T09-fix/`). Antes × depois da 4ª passada (mesma
importação, a do revisor das 14:48, e de novo com a reimportação): **as MESMAS arestas** nos 3 jogos
(comparação aresta a aresta: 1.066 / 1.981 / 10.483, 0 diferenças, 0 duplicadas) e os mesmos
inalcançáveis/becos; a única diferença de avisos é +1 `touch.smallTarget` (o campo de texto
`ep3.s2757/9408`).

| Projeto             | Slides | Alcançáveis (só navegação)                                                | Fim alcançável (só navegação)                        | Becos | Links mortos | verify frio / aquecido | Avisos/infos por código                                                                                                                                                    |
| ------------------- | -----: | ------------------------------------------------------------------------- | ---------------------------------------------------- | ----: | -----------: | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SUB ep3 isolado** |    272 | 267 (267)                                                                 | sim (sim)                                            |     0 |            0 | **156 / 112 ms**       | `flow.unreachable` 5 (ocultos, info), `expr.crossSlideBase` 1, `touch.smallTarget` 47 (131 estrito)                                                                        |
| SUB inteiro         |  2.473 | menu 5/5, ep1 1.043/1.071 (465), ep2 1.106/1.125 (440), ep3 267/272 (267) | menu não (é menu); ep1, ep2 sim (NÃO); ep3 sim (sim) |     0 |            0 | 990 / 826 ms           | `flow.unreachable` 37 + 15 ocultos, `flow.hiddenOnlyByNext` 30, `flow.inertNav` 9, `text.overflowRisk` 114, `expr.crossSlideBase` 1, `touch.smallTarget` 157 (913 estrito) |
| Salve a Pátria      |    820 | 819 (420)                                                                 | sim (NÃO)                                            |     0 |            0 | 263 / 188 ms           | `flow.unreachable` 1, `touch.smallTarget` 5 (30 estrito)                                                                                                                   |
| JANTAR              |  1.042 | 1.040 (1.040)                                                             | sim (sim)                                            |     0 |            0 | 271 / 186 ms           | `flow.unreachable` 2, `touch.smallTarget` 61 (828 estrito)                                                                                                                 |

("estrito" = `touchBlockers: 'any'`.) Nenhum erro bloqueante nos 3 jogos (`hasBlockingIssues` = false):
0 `privacy.*`, 0 `font.unlicensed`, 0 `asset.missing`, 0 `flow.incomplete`. Ponto fixo: 2 iterações nos 3
jogos e nos 3 modos (`all`/`win`/`none`). Critério da PLANO_F0 (ep3 importado < 2 s): 156 ms a frio.

Conferência com a análise (`local/analise/relatorios/`), sem ajuste para "bater":

- **Salve**: o único inalcançável é `salve.s893` = posição **637**, o mesmo órfão que a análise aponta;
  a posição 283 é alcançada porque o patch 243→284 da DECISOES #10 está aplicado.
- **JANTAR**: os 2 inalcançáveis são as posições **453 e 458**, as mesmas que a análise dá como cópias
  órfãs; os ocultos 1043–1046 já saem na limpeza de privacidade do importador (1.046 → 1.042 slides); o
  "beco" 1042 da análise some porque o fim faz `loop` (`Chapter.onEnd`).
- **SUB, só navegação** (`moduleOutcomes: 'none'`): ep1 465/1.071, ep2 440/1.125, ep3 267/272. Esses
  percentuais NÃO servem de conferência: a análise (11 %/39 %/54 %) mede o protótipo Python "como está"
  (sem `NovoJogo`, sem as macros de hover do labirinto, minigames que travam) e o ep3 importado não tem
  nenhum desafio — modelos diferentes; qualquer proximidade numérica é coincidência.
- **Fim do capítulo** (`endReachable`, critério da análise §4.6 "do início até CAPÍTULO CONCLUÍDO"): com
  todos os resultados, alcançável em ep1/ep2/ep3, Salve e JANTAR (o `menu` do launcher não tem fim — é um
  menu); só navegação: ep1 e ep2 NÃO (o jogador trava num minigame antes do fim — o mesmo veredito
  qualitativo do `final reachable=False` da base do critic_paths), ep3 sim (sem desafio no importado),
  Salve NÃO (420/820), JANTAR sim.
- `expr.crossSlideBase` real (1, no ep3): `visible("<identidade>")` num slide onde a identidade não existe
  e tem base oculta nos outros — exatamente o caso `ChecarSeMorreu` que motivou o código.
- `text.overflowRisk` 114: todos `Trebuchet MS → Fira Sans` (a única substituta mais larga e sem a mesma
  métrica).
- `flow.inertNav` 9 (SUB ep1): posições 252–257 (imagem com a macro de "passar slide" faz `goto` para a
  posição 248, o toque vai para a seguinte), 397 ("Next" leva à 398, o toque volta para a 387), 495/496
  ("Previous" inerte). Lacuna do perfil (T05), não do verificador.
- Inalcançáveis VISÍVEIS do SUB (37) = lacunas do perfil/importador, não do verificador (Pendências).

Sintético (`verify.test.ts`, com carga na máquina): perfil realista ep3 272 slides/4.080 objetos 55 ms,
ep2 1.125/15.750 201 ms, SUB 2.473/32.742 291 ms; pior caso (todo objeto extra é `call`/`lastViewed`/salto,
pausa com saltos) ep3 170.499 arestas em 271 ms, ep2 2.227.510 arestas em 2,7–6,7 s (4ª passada: −304/−936
arestas = os laços `lastViewed` para o próprio slide; A/B da região com/sem a navegação da pausa na mesma
máquina: diferença dentro do ruído da carga). Cadeia de 1.200 `return` com fallback (sintético do
revisor): 33 ms, 0 inalcançáveis (antes: 1,3 s e 200 falsos). Privacidade: 6 strings adversariais de 100
mil caracteres em poucos ms (antes: 9–67 s cada). Fixture `minimal`: 3/4 alcançáveis; `demo.s258` (oculto sem link)
`flow.unreachable` info; `flow.navInOnExit` em `demo.s259`; a seta `demo.s257/8` (40×30 pt) só vira
`touch.smallTarget` no modo estrito (a caixa de fala está POR BAIXO: o player amplia); 0 becos, 0 links
mortos.

### Decisões (com motivo)

- **"Vale a última"** aplicado no grafo: navegação anulada não vira aresta (senão o verificador veria
  caminhos que o runtime nunca toma); ela vira `flow.navShadowed` (info). Só anula quem SEMPRE produz
  pedido em runtime — senão o verificador perdia caminhos que o runtime toma (`[goto X, prev]` no
  primeiro slide vai a X).
- **Listas que nunca rodam** (clique sem folha alcançável ou sem `ui` num slide de fala, `hit: 'none'` na
  cadeia, `input.confirm` em `tapAnywhere`, `tapActions` sem `tapAnywhere`) não geram aresta — é o que o
  runtime/render fazem (FORMATO §5.1, §6). DIRECAO #18 diz que os cliques no cenário herdado são
  ignorados de propósito, então só avisamos (info, `flow.inertNav`) quando a navegação perdida iria para
  OUTRO lugar que o toque — o caso "botão sem `ui`" que o jogador sentiria.
- **Teste de toque = o do render** (`render/src/hit.ts`, T08) em vez da leitura mais frouxa da primeira
  passada (`ui` em qualquer ancestral; `hit: 'none'` só na folha): na dúvida o grafo deve seguir o
  player, senão esconde inalcançáveis/becos. Não ocorre nos 3 jogos hoje (0 grupos `hit: 'none'`, 0 `ui`
  só acima do dono).
- **Pausa**: arestas `overlay` partem do slide de BAIXO e NÃO contam como saída de jogo — senão nenhum
  slide seria beco sem saída (a pausa sempre tem "voltar ao menu").
- **Fluxo principal = pilha possivelmente vazia**: entradas + destinos de arestas que limpam a pilha; a
  volta do `return` a um chamador fica fora, o `fallback` fica dentro. Sem isso o fluxo principal
  "acabava" na primeira ficha do Salve (2ª passada) e o `return` depois de um `gameOver {slide}` virava
  beco falso (3ª passada).
- **Região de `call`** e o aviso de vazamento só quando o chamado não é alcançável também sem `call`
  (nesse caso não dá para separar "região" de "fluxo principal" — documentado). Sem `return`, o aviso só
  sai se a região pode sair mantendo o quadro (`endShow`/menu); sair só por limpeza de pilha é correto.
- **`flow.incomplete` é aviso, não erro**: um resultado parcial não quebra o jogo publicado (os erros
  bloqueiam o build pelo que vai para o site: link morto, privacidade, licença, asset); o aviso sai sem
  slide, no topo do relatório.
- **Itens de `choices`** geram aresta mesmo sem `ui` num slide `tapAnywhere`: o teclado os ativa
  (FORMATO §5.7). Nenhum dos 3 jogos tem escolha em slide `tapAnywhere`.
- **`touch.smallTarget` com o padrão do PLAYER** (`aboveOrInteractive`): a revisão mediu que a regra
  literal produz 83–93 % de avisos que o player atual NÃO tem (ele amplia por cima do cenário: SUB
  913 → 156, Salve 30 → 5, JANTAR 828 → 61). O verificador deve prever o jogo de verdade; a leitura
  literal de FORMATO §6 continua disponível como `touchBlockers: 'any'` (estrito). Se o arquiteto decidir
  a regra literal (Pedido 2), o render e este padrão mudam juntos (1 linha aqui). Folhas encostadas com a
  MESMA ação de clique são um alvo só (seta "Next" do SUB = seta + triângulo).
- **`text.overflowRisk`**: só compara AUTORADA × SUBSTITUTA (largura média por família em
  `VERIFY_CONFIG.charWidthEm`) quando a substituta não tem a mesma métrica. A medida real é da T12.
- **Privacidade**: varre TODAS as strings (e chaves). Pasta de usuário = erro (vazaria o nome), também
  WSL e relativa (`Users` com maiúscula, como o Windows/macOS criam — evita falso positivo em
  `assets/users/…`; fora de URL); outro caminho absoluto = aviso; "e-mail" cujo TLD é extensão de arquivo
  (`@2x.png`) não conta.
- **Fontes**: lista própria de famílias Microsoft/Monotype (`PROPRIETARY_FONTS` + prefixos) porque o
  pacote só depende de `@vnbobo/format`; a lista de livres vem por opção (`freeFontFamilies`).
- **Campo de texto (4ª passada)**: a correção sugerida pelo revisor era "sem `on.click` próprio → não
  ampliável". Fui um passo além, pelo que o render faz: o `<input>` é nativo, então o FOCO (o que importa
  num campo) nunca é ampliado nem passa pelo teste de toque, mesmo que o campo tenha `on.click` — e não
  depende de `ui` num slide `tapAnywhere` (sem `ui` ele deixava de ser alvo). Campo pequeno = aviso
  sempre (exceto dentro de grupo-raster, que não desenha os filhos). Se a T10 decidir que o toque no
  campo passa pelo pipeline do slide, ajusto (Pedido 6).
- **Navegação feita na pausa dentro da região chamada (4ª passada)**: entra na região (o `goto` da pausa
  não mexe na pilha). Consequência aceita: se uma pausa futura tiver um `goto`/`first` para o fluxo
  principal, toda região chamada "vaza" por ela (`flow.callWithoutReturn`) — é verdade no runtime (o
  quadro fica na pilha e um `return` posterior volta ao chamador velho). Hoje a pausa do SUB só faz
  `endShow` (0 casos).
- **Privacidade linear (4ª passada)**: reescrever as duas buscas à mão em vez de trocar por outras
  regex: com a parte local à esquerda do `@` e a exclusão de URL num lookbehind, qualquer regex global
  recomeça a varredura a cada posição. As regras (classes de caracteres, extensões de arquivo, "fora de
  URL") ficaram as MESMAS — o fuzz diferencial é a prova.
- **`endReachable` (4ª passada)**: "fim" = `completeChapter` do capítulo ou saída pelo fim sequencial
  (`next`/auto-avanço no último slide → `Chapter.onEnd`); `endShow` avulso (sair pelo menu, "voltar ao
  título") NÃO conta, senão todo capítulo com pausa teria fim alcançável.

### Desvios do contrato original (todos aditivos)

- Tipos: `FlowEdge.site/overlay/passive`, `FlowGraph.reachable/index`, `VerifyIssue.path`,
  `VerifyReport.chapters/counts`, `ChapterFlowStats.endReachable` (4ª passada), `VerifyOptions.moduleOutcomes/now/files/freeFontFamilies/touchBlockers/
maxFixedPointIterations`, `FlowOptions.maxFixedPointIterations`; terceiro parâmetro opcional em
  `buildFlowGraph` e `checkTouchTargets`; códigos novos `flow.navShadowed`, `flow.inertNav`,
  `flow.incomplete` e `expr.unknownRef`; exports `VERIFY_CODES`, `VERIFY_CONFIG`, `isProprietaryFont`,
  `defaultMinTouchPt`, `hasBlockingIssues`, `TouchCheckOptions`, `FlowOptions`, `ModuleOutcomeMode`,
  `ChapterFlowStats`.
- Mudança de comportamento (3ª passada): `touchBlockers`/`blockers` padrão passou de `any` para
  `aboveOrInteractive`; arestas `menu title|chapters|load` deixaram de ser passivas (são saída).
- Mudança de comportamento (4ª passada): campo de texto pequeno avisa sempre (e é alvo mesmo sem `ui`);
  filhos de grupo-raster sem aresta nem alvo; vazamento não acusa slide que faz `return`;
  `expr.crossSlideBase` também para `visibleWhen`; região chamada inclui a navegação feita na pausa;
  `lastViewed` sem aresta para o próprio slide. Nos 3 jogos: arestas idênticas, +1 `touch.smallTarget`.
- Entradas: o `pauseSlide` não é entrada fixa; é alcançado pelas aberturas da pausa. `unlockWhen` não é
  avaliado (perfil): todos os inícios de capítulo entram.
- `buildFlowGraph` NÃO aplica o filtro `modulesAlwaysWin` por conta própria: recebe `moduleOutcomes`.

### Pendências

- Medir o SUB/Salve/JANTAR GRAVADOS por `vnbobo import` (T11/T13): `real-project.test.ts` já roda sozinho
  quando `local/projects/<id>/project.json` existir. Hoje só existe `local/projects/<id>/patches/`; os
  números acima vêm da importação em memória.
- **Achados para T05/T13 (perfil/importador, não do verificador)**:
  - SUB ep1, posições 819–838 (`ep1.s1085`, `ep1.s1089`–`ep1.s1107`, 20 slides): salas e encontros
    internos do labirinto do ep1. O perfil troca o labirinto por um desafio (`ep1.s1087`, posição 818,
    `onWin` → `ep1.s1108`), mas mantém os slides internos sem nenhuma referência. Decidir: remover, marcar
    como material do módulo `maze` (F2b) ou ligar ao desafio.
  - SUB ep2, posições 496–512 (`ep2.s1834`–`ep2.s1850`, 17 slides): labirinto do ep2 + um encontro de
    batalha. Nenhum slide leva a `ep2.s1834`; parece a entrada do labirinto perdida na conversão (o
    original entra por hover).
  - SUB ep1, 9 `flow.inertNav`: `ep1.s504/10`, `ep1.s512/10`–`ep1.s516/10` (imagem com a macro de passar
    slide), `ep1.s653/2050` ("Next"), `ep1.s751/13`, `ep1.s752/13` ("Previous"): o perfil não marcou `ui`
    nesses botões, então o toque no slide de fala os engole. Marcar `ui` (regra do perfil para
    `PassarSld` em imagem e para os botões de navegação) se devem funcionar.
- `text.overflowRisk` e `touch.smallTarget` são estimativas estáticas; calibrar com a fidelidade (T12) e
  o player (T10).
- Folha clicável que nunca é pintada (forma sem preenchimento, contorno nem texto) ainda conta como
  alcançável pelo toque (o render não a acerta direto — só pela ampliação, se for pequena). 0 casos nos 3
  jogos; tratar se aparecer.
- Laço de `call` recursivo além de `CALL_STACK_LIMIT` (64 — o runtime descarta o quadro mais antigo) fica
  fora do modelo (o fuzz diferencial do revisor só divergiu aí). 0 casos nos 3 jogos.

### Pedidos

1. **Arquiteto / T11 (CLI)**: no `build`, bloquear com `hasBlockingIssues(report)`; no `import`, gravar
   `report.summary` em `ImportReport.flow`; passar `files` (lista da pasta do projeto) e
   `freeFontFamilies: Object.keys(WEB_FONTS)` para `verifyProject`. NÃO é preciso passar `touchBlockers`
   (o padrão já é o do player). Os códigos do verificador ficam em `VERIFY_CODES` (não em
   `WARNING_CODES`): decidir se o relatório HTML os agrupa junto dos avisos do importador; `flow.incomplete`
   (sem slide) deve aparecer no topo.
2. **Arquiteto (FORMATO §6, regra de ampliação do toque) + T08/T10**: pela regra literal ("só onde
   nenhum outro objeto pintado estiver no ponto"), a ampliação NUNCA acontece nos slides do SUB, porque o
   cenário é uma IMAGEM-objeto do tamanho do slide por baixo de tudo. O `render/src/hit.ts` (T08)
   implementa a relaxada (só objetos pintados POR CIMA do alvo ou com interação própria bloqueiam) e o
   verificador agora usa a MESMA por padrão (literal → relaxada: ep3 131 → 47, SUB 913 → 157, Salve
   30 → 5, JANTAR 828 → 61). Pedido: registrar a relaxada no FORMATO (e no CONTRACT do render, que ainda
   cita a literal). Se a decisão for a literal, troco o padrão de volta (1 linha).
3. **Arquiteto / T07 (confirmar semântica que o verificador ASSUMIU)**: (a) `advance.onClick` é ignorado
   com `player.kiosk = true`; (b) `newGame` sem `chapter` vai a `project.start`; (c) navegação feita na
   pausa resolve `next`/`lastViewed`/`return` a partir do slide de baixo e NÃO mexe na pilha (um `goto`
   da pausa dentro de uma região chamada mantém o quadro — conferido em `enterSlide`, que só mexe na pilha
   em `call`/`return`/`gameOver`; falta o lado do jogo, T10); (d) `menu title/chapters/load`
   são menus do player (saída do slide, não navegação de jogo); (e) o avanço (`afterMs`/`tapActions`) do
   `pauseSlide` não roda na sobreposição; (f) num slide com `choices` E `tapAnywhere`, o `confirm` ativa o
   item selecionado (§5.7) e não o pipeline do toque (§5.1); (g) `return` com a pilha vazia vai ao
   `fallback` contando como navegação normal; (h) `retry` RESTAURA a pilha do checkpoint
   (`runtime/src/core/state.ts`), mas FORMATO §8.2 diz que ela é LIMPA em `retry` — o verificador trata
   `retry` como limpeza (região chamada que só sai por `retry` não avisa) e a aresta passiva para o
   checkpoint como "mesma pilha da entrada no módulo"; alinhar texto e runtime. Se algum divergir, ajusto
   `graph.ts`.
4. **Arquiteto (barril)**: `packages/verify/src/index.ts` ganhou exports ADITIVOS na primeira passada
   (`VERIFY_CODES`, `VERIFY_CONFIG`, `isProprietaryFont`, `defaultMinTouchPt`, `hasBlockingIssues` e os
   tipos `TouchCheckOptions`, `FlowOptions`, `ModuleOutcomeMode`, `ChapterFlowStats`). A matriz do
   PLANO_F0 dá `packages/verify/**` à T09, mas a regra geral (CLAUDE.md #6, PLANO_F0 §1.2) reserva barris
   ao arquiteto: peço que ratifique (ou mova) — nenhum export existente mudou. Na 2ª, 3ª e 4ª passadas o
   barril NÃO foi tocado (os códigos/opções/campos novos entram pelos tipos já exportados —
   `ChapterFlowStats.endReachable` inclusive).
5. ~~**T08 (render) — incoerência no próprio hit test**~~ **ATENDIDO pela T08**: a ampliação de
   `render/src/hit.ts` usa agora `uiReaches` (mesma regra do toque direto, `uiInChain(folha, dono)`), e o
   comentário de lá cita este pedido. Nada a mudar no verificador (ele já seguia a regra do toque direto).
6. **T10 (player) / T08 — campo de texto nativo** (4ª passada): o verificador ASSUME o que o render faz
   hoje (`buildControl`: `<input>` com `pointer-events: auto`): o campo recebe o toque direto — sem passar
   pelo teste de toque, com ou sem `ui`, mesmo num slide `tapAnywhere` — e nunca é ampliado. Pedido à T10:
   garantir que tocar no campo NÃO dispare também o "tocar em qualquer lugar" do slide (senão o slide
   avança ao tocar no campo). Se a decisão for outra (ex.: num slide `tapAnywhere` o campo só funciona com
   `ui`), troco 1 linha em `touch.ts`. Hoje os 2 campos dos 3 jogos (`ep3.s2733/7402`, `ep3.s2757/9408`)
   estão em slides SEM `tapAnywhere`.

---

## P03 — F5: verificador sobre o slide RESOLVIDO (W9, 16/10/2026)

**FEITA** (PLANO_F5 §P03; FORMATO §5.3.3 e §5.3.7). Dono: `packages/verify/src/**`, `packages/verify/test/**` e esta
seção; mais as 8 entradas do `FINDING_TEXT` (e as frases do `friendlyMessage`) em `editor/src/verify/findings.ts`,
pela decisão registrada em `docs/CONTRATO_MUDANCAS.md` ("Pedidos da W8": "`FINDING_TEXT` dos códigos `vn.*` —
**ADIADO para a P03** (os códigos nascem lá; o texto entra junto)") — sem elas o editor não compilaria
(`Record<FindingCode, …>`, de propósito). **Para quem espera (V07, onda 2):** o verificador já resolve; nenhuma API
mudou de forma (tudo aditivo).

### O que mudou (tudo aditivo; projetos sem F5 dão o MESMO relatório, byte a byte — personagens inclusive, ver `vn.characterUnused`)

- **Modelo** (`model.ts`): `slides` = o slide RESOLVIDO de cada slide (UM `createSlideResolver` por verificação —
  `ProjectModel.resolver`), `raw` = o CRU, `resolutions` (corrente, layout, falas, herdados), `unresolved` (cadeia que
  não fecha: o slide fica só com o que é dele — objetos e avanço próprios; a INTEGRIDADE acusa a base inexistente /
  o ciclo / a cadeia > 64, o verificador não repete), `objects`/`identities` pela DEFINIÇÃO (slides crus + objetos dos
  layouts, `ObjectEntry.layout`), `aliases` (ID da linhagem → cópias desvinculadas), `layoutObjects`, `shared` (IDs
  que aparecem em mais de um slide resolvido: herdados e de layout, com o layout). Sem F5 nenhum slide é copiado:
  `slides` é o MESMO `Map` do cru (teste nos 3 jogos).
- **Sobre o resolvido:** grafo de fluxo (a ação de um objeto herdado existe em cada slide da cadeia; a do ▶ de um
  layout, em cada slide que usa o layout — `buildFlowGraph(...).slides` também é o resolvido: a capa da P04 herda
  isso), links mortos, `flow.inertNav`/`navShadowed`, alvos de toque, transbordo (a vaga da fala é medida com o
  estilo do modelo do layout, fala a fala) e expressões (`visible()`/`textOf()` de objeto herdado ou do layout no palco
  do slide não é "de outro slide"; com o objeto REMOVIDO, é; o ID da LINHAGEM de uma cópia desvinculada é objeto
  conhecido).
- **Sobre o que está GRAVADO:** assets — cada um onde está gravado: slide cru (inclusive imagens/preenchimentos/textos
  SOBRESCRITOS), layout (`collectLayoutAssetIds`, com `path` `project.json#$.layouts[i]`), personagem
  (`icon`/`sprites`, já existia) e uma rede de segurança no resolvido (nada sobra hoje); privacidade continua no cru +
  `project.json` (layouts e personagens inclusive) — ver Decisões.
- **Um achado por definição** (`collapse.ts`): o mesmo achado de um objeto herdado/de layout COM A MESMA CAUSA (uma
  correção só, na definição, resolve todos) sai UMA vez, no slide mais perto da raiz da cadeia (= o que DEFINE o
  objeto, quando ele tem o achado; empate = ordem do projeto), e os outros slides vão em **`VerifyIssue.alsoIn`**
  (campo novo, opcional, na ordem do projeto). "Mesma causa" (correção final, revisão da W9) = mesmo código,
  severidade, objeto e mensagem (no `flow.inertNav`, sem os destinos do toque) **e**: objeto do PALCO — o citado está
  na cadeia do slide (o slide herda DELE) e o objeto chega SEM mudança (o MESMO objeto resolvido, por referência,
  com os mesmos grupos acima: o resolvedor só copia o que uma sobrescrita muda); objeto do LAYOUT — o objeto do
  layout como está (mesma referência) ou o MESMO resultado (JSON) vindo da MESMA sobrescrita (o slide mais perto da
  cadeia que sobrescreve/tira o objeto, ou nenhum), e nunca a vaga `dialogue` (o texto é a fala do slide) nem a de
  nome com `line.name` próprio; `vn.portraitMissing` agrupa pela mensagem (a causa é o personagem). Duas irmãs com a
  SUA sobrescrita (mesmo valor ou não), que tiram cada uma o seu objeto, ou falas diferentes de altura estimada igual
  ficam SEPARADAS. Objeto de layout ganha o `path` do layout. O link morto do resumo (`FlowSummary.deadLinks`) segue o
  achado (1 por grupo). Um achado que MUDA de um slide para outro (pose sobrescrita que encosta noutro objeto, a caixa
  NVL por cima do botão) continua separado — é outro achado.
- **Códigos novos** (`VERIFY_CODES`, `vn.ts`; nada do que é da integridade se repete):

| Código                   | Severidade | Quando (onde é citado)                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------ | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vn.chainNearLimit`      | aviso      | fim de cadeia com ≥ `VERIFY_CONFIG.chainNearLimitHops` (= `INHERITANCE_MAX_DEPTH` − 8 = 56) de 64 saltos — só no slide SEM dependentes (onde a próxima fala entraria). Conselho: desvincular um slide do meio (o `clear` zera só a página NVL/chat, não os saltos; vale também para passos de movimento e falas ADV depois de um passo)                                            |
| `vn.layoutUnused`        | info       | layout que nenhum slide usa (pela cadeia ou gravado) — `path` do layout                                                                                                                                                                                                                                                                                                            |
| `vn.characterUnused`     | info       | SÓ num projeto com a camada de fala (algum layout de jogo ou alguma `line`): personagem sem `line.speaker`, sem a Fala v0 (etiqueta igual ao nome, prefixo "Nome:" na caixa, sem acento/caixa; ou a COR dele no preenchimento/contorno de uma caixa de texto — o critério do `currentSpeakerOf` do editor) e sem `icon`/`sprites` em nenhum slide ou layout — `path` do personagem |
| `vn.portraitMissing`     | aviso      | fala com falante existente sem imagem (`characterImage`) e vaga `portrait` do lado da fala que APARECERIA com uma imagem (o resolvedor decide, com um retrato de teste: vaga removida ou oculta por sobrescrita da cadeia = de propósito, nada a acusar); objeto = a vaga, então as falas iguais (falante + expressão + layout) se agrupam em `alsoIn`                             |
| `vn.balloonNoAnchor`     | aviso      | fala em layout `balloon` (com vaga `dialogue`) sem `line.anchor` (âncora fora do palco = `anchor.missing` da integridade)                                                                                                                                                                                                                                                          |
| `vn.overrideNoop`        | info       | chave sobrescrita igual ao valor herdado (padrões do formato: `rot` 0, `flipH`/`flipV`/`hidden` falsos, `text`/`line` `null` = ausente). Palco: as chaves que o slide sobrescreve (`InheritedObject.overridden`), o valor RESOLVIDO aqui × o da base RESOLVIDA; layout: a sobrescrita gravada × o objeto do layout, só quando ninguém acima na cadeia sobrescreve o objeto         |
| `vn.worldOnLayoutSlot`   | aviso      | ação de mundo que ESCREVE (`show`/`hide`/`setText`/`setImage`/`setPos`, por ID ou identidade) num objeto de layout — `collectWorldTargets`/`collectLayoutWorldTargets` filtram, a ação é achada por `forEachAction`/`forEachLayoutAction`; citada no slide CRU que a grava (ou no layout, com `path`)                                                                              |
| `vn.worldPoseVsOverride` | aviso      | `setPos` do mundo (por ID, identidade ou ID da linhagem — `answersToId`) num objeto com pose por sobrescrita (`x`/`y`, no MESMO eixo) em algum slide; lista os slides das poses. `objectId` = o dono da ação (o botão); ação de "Ao Entrar" (sem dono) = o objeto MOVIDO, quando ele está no slide pelo ID. A frase do editor nomeia o objeto movido                               |

### Pronto quando — medido

- **Os 3 jogos com EXATAMENTE os mesmos achados** (nenhum campo da F5): o verificador ANTIGO (cópia de `src/` de antes
  da P03, em `local/`) e o NOVO sobre o MESMO projeto carregado (`loadProjectDir` + as opções do `vnbobo verify`:
  arquivos da pasta + fontes livres) dão relatórios **idênticos em JSON** (achados, ordem, contagens, resumo,
  capítulos): SUB 2.473 slides / 280 achados (`touch.smallTarget` 157, `text.overflowRisk` 68,
  `flow.hiddenOnlyByNext` 30, `flow.unreachable` 15, `flow.inertNav` 9, `expr.crossSlideBase` 1), Salve 820 / 6
  (`touch.smallTarget` 5, `flow.unreachable` 1), JANTAR 1.042 / 63 (`touch.smallTarget` 61, `flow.unreachable` 2);
  0 `vn.*`, 0 `alsoIn`, `slides` = as mesmas referências do cru (`real-project.test.ts`, skipIf). Tempos (mediana de
  3, máquina com outros agentes), antigo → novo: SUB 778 → 735 ms, Salve 197 → 209 ms, JANTAR 213 → 216 ms (ruído).
- **Cada regra dispara no seu caso sintético e não no vizinho** (`f5-rules.test.ts`, 18 testes) **e 0 `vn.*` na
  fixture `vn`** (`f5-resolved.test.ts`: lá o único achado de aviso/info além do beco do slide final é o hotspot sem
  `ui` dos slides de fala — UM `flow.inertNav` em `cena.s1` com `alsoIn` `cena.s2/s3/s5/s6`, onde seriam 5).
- **Desempenho — 1.000 falas** (gerador com semente, `syntheticVn`: 10 cenas × 70 falas ADV irmãs + 1 página NVL de
  30; palco de 20 objetos por base) × o MESMO jogo sem vínculo (cada palco copiado com IDs novos, sem layouts —
  `flatten`): Node (`f5-perf.test.ts`, 7 rodadas intercaladas) vinculado 224 × copiado 307 ms → **0,73×**; **Edge,
  build de produção** (vite, minificado; página privada em `local/.cache/w9/P03/edge/`), 9 rodadas: mediana 110 × 138
  ms (p95 144 × 158) → **0,80×** (≤ 1,1× ✔; o único "problema" da página foi o 404 do `favicon.ico`). Onde vai o tempo
  (Node, mediana de 5): modelo com a resolução 42 × 5 ms, fluxo 25 × 15, toque 22 × 28, privacidade 3 × 72 (o cru do
  vinculado tem 0,3 MB × 6,7 MB do copiado), assets 10 × 11, `vn.*` 2 × 11. Sem a privacidade o vinculado custaria
  ~1,2× (a resolução a frio do formato, ~40 ms por 1.000 falas): o critério vale com a privacidade no cru, que é o
  certo (ver Decisões).
- **Propriedade** (`f5-property.test.ts`, 8 sementes no portão; `F5_SEEDS=200` → 200 verdes em 14 s): com
  objetos-problema nas bases (botão pequeno com outro por cima, clique sem `ui` em slide de fala, link quebrado) e falas
  sorteadas que removem o de cima ou movem o botão, o relatório do vinculado EXPANDIDO (`alsoIn`) = o do copiado,
  achado a achado (código × slide) — o agrupamento não perde nem inventa nada, e o citado é a definição.
- Testes do pacote: 10 arquivos / 175 testes + 2 pulados (antes da P03: 6 / 115 + 2 pulados, com os projetos reais presentes); 5 arquivos novos `test/f5*.ts` (f5-resolved 23, f5-rules 22, f5-property 8 + 1, f5-perf 3) + 3 em `real-project.test.ts`; o teste de catálogo do `verify.test.ts` passa a cobrir os `vn.*`.

#### Correção final (revisão adversarial da W9, 16/10/2026 à tarde) — medido

- **Agrupamento só com a mesma causa** (major da revisão): as sondas do revisor (`local/.cache/verify9-P03/probe2/3/6`)
  agora dão achados SEPARADOS — irmãs `a.s2`/`a.s4` com textos diferentes na placa (`text.overflowRisk` × 2), o mesmo
  w/h sobrescrito em duas irmãs (`touch.smallTarget` × 2), falas diferentes de 58 letras na vaga do layout (× 2, sem
  `alsoIn`). 5 testes novos em `f5-resolved.test.ts` (irmãs com a SUA sobrescrita; sobrescrita HERDADA agrupa no slide
  que a grava — e uma mudança noutro objeto no caminho, que mantém a mensagem, não separa; irmãs que tiram cada uma o
  objeto lido por uma condição herdada; vaga da fala com a MESMA fala em dois slides = 2 achados; objeto do layout com
  a sua sobrescrita × a herdada). Com o `collapse.ts` ANTIGO no lugar, os 5 e as 8 sementes da propriedade FALHAM
  (conferido trocando o arquivo e voltando). A propriedade ganhou o caso no gerador (`syntheticVn` com `problems`: o
  botão com 19 pt e a placa com um de dois textos longos, sobrescritas próprias das irmãs) e uma conferência pelo que
  está GRAVADO, sem a regra do `collapse.ts`: cada slide de `alsoIn` tem o citado na cadeia e nenhum slide entre os
  dois sobrescreve/tira o objeto (ou um grupo acima); vaga de fala nunca agrupada; e as irmãs gêmeas ficaram separadas
  (> 0 nas 8 sementes). `F5_SEEDS=200` → 201 verdes em 7,4 s. Sem F5 nada muda: os 3 jogos, antigo × novo, JSON
  IDÊNTICO (SUB 2.473 / 280, Salve 820 / 6, JANTAR 1.042 / 63; 0 `vn.*`, 0 `alsoIn`; medianas SUB 417 → 386, Salve
  75 → 76, JANTAR 90 → 86 ms).
- **Custo do agrupamento com muitos achados**: o gerador de 1.000 falas COM os objetos-problema (3.065 achados no
  copiado; 477 no vinculado, 130 com `alsoIn` somando 2.677 slides) — vinculado 166 × copiado 184 ms → 0,905×.
- **`f5-perf` sem depender da carga**: o critério de 1,1× roda com `F5_PERF=1` (11 rodadas: vinculado 132 × copiado
  147 ms → **0,895×**); no portão, 3 rodadas com limite LARGO de 2× (informativo; pega custo fora de escala, não
  ruído) e `timeout` explícito no teste das contagens (60 s).
- **`vn.characterUnused` só com a camada de fala** (layouts ou alguma `line`) e com o critério do editor (prefixo
  "Nome:", cor no preenchimento/contorno da caixa de texto): a sonda `probe4` A (projeto da F4 com Zeca e Lia, caixa
  "Lia: oi, tudo bem?") volta a dar o relatório ANTIGO byte a byte; 2 testes novos em `f5-rules.test.ts`.
- **`vn.chainNearLimit`**: o conselho é desvincular um slide do meio (tirado o "(clear)"/"página nova"; o `clear` zera
  só o acúmulo NVL/chat); `FINDING_TEXT`/`friendlyMessage` generalizados (página de narração ou conversa, passos de
  movimento, falas depois de um passo). Teste novo.
- **`vn.worldPoseVsOverride`**: a frase do editor nomeia o objeto movido (`"Mover" do objeto "k.s1/2" desfaz…`) e a
  ação de "Ao Entrar" aponta o objeto movido (`objectId`), então o clique no painel o seleciona. 1 teste novo + 1
  conferência no teste existente.
- **Edge, build de produção do editor** (privado, `local/.cache/w9/P03fix/edge-fix.ts`; projetos sintéticos do
  revisor): projeto `family` — o painel mostra os DOIS "Texto que pode não caber" (`f.s2` e `f.s4`), cada clique leva
  ao seu slide com `f.s1/5` selecionado; `kitchen` — o item "Mover…" nomeia `k.s1/2` e o clique seleciona `k.s1/2` em
  `k.s1`; os 8 `vn.*` no painel, 0 frase com jargão, 0 erro de página. O Edge que abri foi fechado.

### Decisões (com motivo)

- **Privacidade e assets no CRU** (o plano dizia "sobre o resolvido"): o que vai para o site é o cru (o pedaço
  publicado tem os slides crus — FORMATO §5.3.7) + `project.json`, que já é varrido inteiro (layouts, personagens); o
  resolvido só REPETE as mesmas strings/assets em cada slide da cadeia (N achados iguais e 20× mais texto para varrer).
  Os assets do resolvido entram como rede de segurança (sem nada hoje).
- **`alsoIn` em vez de mudar a mensagem**: as mensagens são lidas por expressões regulares no editor
  (`friendlyMessage`, ancoradas) e na CLI; um sufixo "também em N slides" quebraria a tradução. O campo é opcional:
  quem não o conhece vê um achado, no slide certo.
- **Representante = o mais perto da raiz**: o slide que define o objeto tem cadeia mais curta que todos os que o
  herdam; se o achado nasce de uma sobrescrita no meio da cadeia, o citado é quem a grava (o mais alto do grupo).
- **`vn.worldOnLayoutSlot` só para ESCRITA**: `collectWorldTargets` também lista leituras (`visible`/`textOf`), que não
  passam por cima da fala; ela serve de filtro barato e a ação que escreve é achada pelo percurso de ações.
- **`vn.overrideNoop` lê a sobrescrita crua só nos objetos de LAYOUT** (a vaga resolvida já recebeu fala, tinta e
  retrato: não há "valor herdado" resolvido para comparar); no palco a regra é toda pelo resolvido
  (`InheritedObject.overridden` + o objeto resolvido aqui × na base). `vn.worldPoseVsOverride` também (as poses vêm de
  `overridden`). Fora isso o verificador não lê `inherits`/`overrides`/`removed` (regra 2 do PLANO_F5 §1): `model.ts`
  só os TIRA do slide cuja cadeia não fecha; `vn.balloonNoAnchor` lê `line.anchor` (o `ResolvedLine` não o traz).
- **`vn.chainNearLimit` no fim da cadeia** (não em cada slide ≥ 56): é onde a próxima fala encadeada entraria; um ramo
  curto que sai do meio não avisa.
- **`vn.characterUnused` só com a camada de fala** (correção final): num projeto da F4 o personagem é uma ficha da Fala
  v0 e o editor reconhece o falante por caminhos (papéis marcados, "semelhante" ao slide de referência) que o
  verificador não reproduz — rodar ali dava info falso e quebrava o "mesmo relatório". Num projeto com layouts ou
  `line`, os slides da Fala v0 que sobrarem contam pela etiqueta igual ao nome, pelo prefixo "Nome:" e pela COR do
  personagem no preenchimento/contorno de uma caixa de texto (o `currentSpeakerOf`, sem acento/caixa) — na dúvida,
  "usado" (o falso negativo de um info custa menos que o falso positivo). Imagem do personagem no palco também conta.
- **Agrupar pela CAUSA, não pela mensagem** (correção final): o critério é o que o editor e a CLI prometem — "uma
  correção, na definição, resolve todos". Referência do objeto resolvido como prova de "sem mudança" (o resolvedor
  devolve o MESMO objeto quando nada o sobrescreve — `patchObjects`), mais o citado na cadeia (sem isso, irmãs que
  tiram cada uma o objeto lido por uma condição herdada se juntariam). Uma mudança noutro objeto no caminho que mantém
  a mensagem (o objeto que encosta foi movido e continua encostando) NÃO separa: aumentar o botão na definição
  resolve os dois. Objetos do layout não têm "slide que define": vale o objeto do layout intacto ou o mesmo resultado
  com a mesma origem das sobrescritas; a vaga de fala nunca (o texto é do slide — duas falas iguais em dois slides
  são duas correções). Conservador de propósito: na dúvida, separado (o relatório nunca fica menor que o certo; no pior
  caso é o do jogo copiado). Mensagens de chat que sobem de posição a cada fala ficam separadas por isso.
- **`f5-perf` com `F5_PERF=1`**: relógio é medida de máquina, não de código — com outras trilhas rodando, 1,135× já
  saiu numa rodada. O portão padrão guarda só um limite largo (2×) para pegar o erro de ordem de grandeza.
- **Guarda `{ f5: 'accept' }`**: o pacote não valida (recebe o projeto carregado); quem CARREGA para o verificador
  troca a guarda — `test/build.ts` e `test/real-project.test.ts` (meus) já aceitam; `cli/src/config.ts`
  (`loadProjectDir`, do `vnbobo verify`/build) é da P04; o Verificar do editor recebe os slides do documento (V02).

### Desvios do contrato (todos aditivos)

- `VerifyIssue.alsoIn?`, 8 códigos `vn.*` no `VerifyCode`/`VERIFY_CODES`, `VERIFY_CONFIG.chainNearLimitHops`;
  `ProjectModel` ganhou `raw`, `resolutions`, `unresolved`, `resolver`, `aliases`, `layoutObjects`, `shared` e
  `ObjectEntry.layout` (interno, fora do barril); `FlowGraph.slides` = o resolvido (documentado no tipo);
  `checkAssets` recebe o modelo (interno). Barril NÃO tocado.
- Fora do pacote: 8 entradas do `FINDING_TEXT` + casos `vn.*` do `friendlyMessage` em `editor/src/verify/findings.ts`
  (autorizado no CONTRATO_MUDANCAS, ver acima). Conferido: `verify-engine.test.ts` (o teste de jargão percorre o
  `FINDING_TEXT` inteiro), `app-window.test.tsx` e `publish-app.test.tsx` verdes; as 8 frases sem jargão (sonda).
  Correção final: só as frases de `vn.chainNearLimit` (texto e ajuda) e `vn.worldPoseVsOverride` (nomeia o objeto;
  ajuda) mudaram. Typecheck do editor ok; `verify-engine.test.ts` verde; `publish-app.test.tsx` verde. No
  `app-window.test.tsx` 1 teste vermelho que NÃO é deste trabalho: "botão direito numa miniatura" espera os itens
  `link.*` do menu de contexto das miniaturas (`editor/src/link/`, `commands-ui/link.commands.ts`, novos, de outra
  trilha em andamento).

### Pendências

- Medir o Verificar de um projeto vinculado DENTRO do editor (Worker) quando a V02 abrir projetos com F5 (hoje a guarda
  do editor recusa: `io/open.ts` é da V02); a medida no Edge foi da página de produção com o mesmo `verifyProject`.
- `vn.portraitMissing` cobre só o retrato da vaga; sprite do palco sem a pose pedida (`Pose ▾`, V04) não é acusado.
- `vn.worldPoseVsOverride` é estático: acusa mesmo quando o `setPos` só roda DEPOIS das poses na ordem de jogo.
- Agrupamento conservador: um objeto do layout recolorido por falante agrupa só entre falas do MESMO falante (o
  resultado é outro); mensagens de chat que sobem a cada fala e a vaga de fala NVL num passo sem fala nova saem uma vez
  por slide (como no jogo copiado). Refinar exigiria comparar "o que o achado olha" código a código — só se o painel
  ficar cheio demais na prática.
- O painel do editor ainda descarta `alsoIn` (Pedido 1): com a correção, o que fica agrupado tem uma correção só, no
  slide citado, e o item leva até ele — nada que precise de correção por slide some do painel.

### Pedidos

1. **Arquiteto do editor (ratificar)**: as 8 entradas `vn.*` do `FINDING_TEXT` e os casos do `friendlyMessage` em
   `editor/src/verify/findings.ts` (posição: antes de `links.relative`); e mostrar `alsoIn` no painel ("também em N
   slides que herdam este objeto") — hoje o painel mostra UM achado, no slide que define o objeto.
2. **P04 (CLI `report.ts`/`verify.ts`)**: imprimir `alsoIn` ("+N slides") no texto e no HTML do relatório; trocar a
   guarda do `loadProjectDir` para `{ f5: 'accept' }` junto com o build (é dela; o verificador já resolve). A capa
   (`cover.ts`) recebe os slides RESOLVIDOS de `buildFlowGraph`. **Correção final:** o `alsoInText` diz "(também em N
   slide(s) que herdam: …)" — certo para objeto do PALCO (agora os slides de `alsoIn` herdam mesmo do citado), mas
   não para objeto de LAYOUT (`path` `project.json#$.layouts[i]`: "que usam o layout") nem para `vn.portraitMissing`
   (falas do mesmo personagem): sugestão, frase neutra "(também em N slide(s): …)" ou escolher pela presença do `path`.
3. **Arquiteto da F5**: registrar no `docs/CONTRATO_MUDANCAS.md` (W9) a P03 FEITA, o campo `alsoIn`, os 8 códigos e a
   edição do `findings.ts`; o item de saída "padrão da guarda → `accept`" já pode contar o verificador.

### Respostas do arquiteto (W9, fim da onda 1 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 onda 1")

1. **ACEITO**: `FINDING_TEXT`/`friendlyMessage` dos `vn.*` ratificados; o painel mostra `alsoIn` ("Aparece também em
   mais N slides: corrigir aqui corrige todos."). 2. **ACEITO**: o `alsoInText` da CLI é neutro ("(também em N slide(s):
   …)"). 3. **ACEITO** (registrado; 4/4 consumidores aceitam a F5). O vermelho do `app-window` era da V02 em andamento:
   verde. Pedido 3 da V07a (objeto OCULTO que o mundo não alcança não é alvo de toque): **ENCAMINHADO à V07**, com medida
   nos 3 jogos (muda achados que hoje são iguais byte a byte).

### Mudança do arquiteto (W9, fim da onda 2 — pedido 3 da V07a, encaminhado à V07; `docs/CONTRATO_MUDANCAS.md`)

**Alvo de toque oculto que o mundo não alcança** (`touch.ts`, `verify.ts`): `TouchCheckOptions.worldReaches?` — um alvo
com um objeto OCULTO na cadeia (ele ou um grupo acima) que o MUNDO nunca mostra não é alvo de toque (FORMATO §6: só o
mundo tira o `hidden` base). O que o mundo alcança vem do projeto inteiro (`collectWorldTargets` de cada slide CRU e
`collectLayoutWorldTargets` de cada layout), por ID, pela linhagem (`aliases`) ou pela identidade. **Exceção: slide com
módulo ou desafio** — o módulo mexe nos objetos (`ObjectApi.visible`): lá todo oculto continua alvo (o protótipo da V07
sem a exceção tirava 6 achados VERDADEIROS do SUB — "Sair" 42×42 e "Tipo" 74×23 da loja do baralho, ocultos na base e
mostrados pelo módulo `deck`, em ep1.s259, ep2.s2229 e ep3.s2229). `checkTouchTargets` sem a opção = a regra de antes.
Medido (antes = cópia do verificador de antes; `local/.cache/w9/ONCALL2/touch-rule.log`): os 3 jogos com os MESMOS
achados (`touch.smallTarget` SUB 157, JANTAR 61, Salve 5; nenhum outro código muda); compactados pela V07: SUB 144 → 143
(o caso da V07a, `ep1.s304`), JANTAR 17 = 17, Salve 5 = 5. Teste: `test/touch-world.test.ts` (5: visível; oculto sem
mundo; mundo por ID, identidade e linhagem; grupo oculto acima; slide com módulo).

---

## L03 da F6 — verificador da lógica e grafo do mapa (W13, 19/10/2026)

**FEITA** (PLANO_F6 §L03; F6_DESENHO §D4; FORMATO §5.9). Dono: `packages/verify/src/**`, `packages/verify/test/**`,
esta seção, `docs/VERIFICACAO.md` §4 e as entradas NOVAS do `FINDING_TEXT` (+ os casos do `friendlyMessage`) em
`packages/editor/src/verify/findings.ts` — sem elas o editor não compila (`Record<FindingCode, …>`, como na P03).

**MARCO 1 PRONTO (para a L09):** `buildMapGraph` + as arestas novas do grafo. Até o barril exportar (Pedido 1),
importe por caminho: `import { buildMapGraph, type MapGraph } from '<…>/packages/verify/src/map.ts'` (o
`package.json` do verificador só exporta `.`). No Worker do mapa: `buildMapGraph(project, sections, { findings })`
com os achados que o Worker do Verificar já devolveu (`VerifyIssue[]` — o mapa NÃO roda o verificador de novo; o
grafo de fluxo é montado lá dentro: no SUB, tudo junto 86–92 ms no Node).

### Arestas novas (`buildFlowGraph`; F6_DESENHO §D4.1)

| Origem                                                                             | Aresta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| temporizador (`Slide.timers`)                                                      | a navegação das ações; `via` = a AÇÃO (`goto`…), `site` = `slide.timer:<id>`; condicional só com `when` (sem `when` ele dispara com certeza se o slide ficar na tela, como o `afterMs`)                                                                                                                                                                                                                                                                                                                                  |
| regra do slide (`Slide.watches`)                                                   | idem, `site` = `slide.watch:<id>`, SEMPRE condicional                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Regra do Capítulo (`Chapter.watches`)                                              | de CADA slide do capítulo (menos pausa/HUD), `rule: <capítulo>`, **passiva**, condicional, `site` = `chapter.watch:<id>`; o "vale a última" dela sai UMA vez (sem slide, "… do capítulo X"); `completeChapter` numa regra = fim do capítulo alcançável                                                                                                                                                                                                                                                                   |
| HUD (`Chapter.hud`)                                                                | **montagem** `via: 'hud'` (passiva, `overlay` = slide do HUD) de cada slide que mostra o HUD (menos `hud: 'hide'`, minigame sem `hud: 'show'` e as sobreposições) + a navegação dos objetos do HUD COM interação (o `ui` e o "qualquer lugar" do slide de baixo não valem para eles) a partir do slide de baixo, `overlay` = slide do HUD, **passivas**; avanço, temporizadores, regras, módulo e desafio do slide do HUD não valem ali; alcançado normalmente (um link), o slide do HUD é um slide comum (como a pausa) |
| `showWhen` (`ProjectModel.conditional` = `Section.conditional` ∪ `Slide.showWhen`) | a navegação sequencial (`next`/`prev`/`first`/`last`, auto-avanço, toque, o `fallback` do `return`) → o slide com condição E os seguintes até o 1º que não pula (todas condicionais); o último com condição → também `Chapter.onEnd`; a partir de um OCULTO, só o vizinho (FORMATO §5.9.3 b). Projeto sem condição = `resolveSequential` puro (o de antes)                                                                                                                                                               |
| `Advance.when`                                                                     | o auto-avanço (`afterMs`), o `advance.onClick` e a lista do toque (`advance.tap`) ficam condicionais                                                                                                                                                                                                                                                                                                                                                                                                                     |
| script                                                                             | nada novo: `Slide.module`/`startModule` de script já dão todos os resultados declarados (`moduleOutcomes: 'all'`); `runScript` não navega                                                                                                                                                                                                                                                                                                                                                                                |

"Passiva" aqui vale só para BECO SEM SAÍDA (não é saída de jogo): na pilha, nas regiões chamadas e no fluxo principal
a navegação de uma regra/do HUD conta como a feita na pausa (`IndexGraph.add(…, sideNav)`) — um botão "Mochila" do HUD
que faz `call` e uma mochila com `return` não dão `flow.callWithoutReturn`. O `return` de uma regra/do HUD não marca o
slide de baixo como "executa return".

### Códigos novos (`VERIFY_CODES`; textos do painel no `FINDING_TEXT`)

| Código                      | Sev.               | Quando                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flow.tapAnywhereMenu`      | aviso              | slide "tocar em qualquer lugar" EFETIVO com `choices`, ou com 2+ objetos que RECEBEM o toque (a regra do grafo: `ui` na cadeia) navegando por clique para 2+ destinos diferentes (as chaves do `navKey` do editor). Diferente da regra local do editor (`actions/lint.ts`): botão SEM `ui` não conta (Decisões)                                                                                                                                                                                                                                |
| `anim.clickGroupInDialogue` | aviso              | grupo `click` em `timeline.main` num slide "tocar em qualquer lugar" efetivo sem `advance.afterMs`                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `text.smallOnPhone`         | info, 1 por slide  | texto < `VERIFY_CONFIG.minPhoneTextPx` (12) px CSS no celular de referência `phoneFramePx` 800×360 (`fitStage`: palco 960×540 → ×0,667, ou seja, < 18 pt); tamanho EFETIVO (`fontScale` do autofit `normal`); texto-dado e forma desenhada como imagem não contam; Rótulo de Variável e texto da barra pelo `style.size`. Cita o MENOR (objeto + px)                                                                                                                                                                                           |
| `logic.varUndeclared`       | **erro**           | identificador de expressão/modelo (contextos `game`/`trigger`) que não é variável declarada (os NOMES de `setVar`/itens/`prompt`/Campo de Texto/`Watch.vars` são da integridade — não repete)                                                                                                                                                                                                                                                                                                                                                  |
| `logic.varNeverWritten`     | info               | variável lida (expressão, modelo, `Watch.vars`) e nunca escrita (ações, Campo de Texto, `prompt`, correções de save, módulos, `scriptVars.writes`) — `path` da variável                                                                                                                                                                                                                                                                                                                                                                        |
| `logic.varNeverRead`        | info               | escrita e nunca lida (idem)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `logic.conditionConstant`   | aviso              | CONDIÇÃO (`when`, `if.cond`, `visibleWhen`/`enabledWhen`, `showWhen`, `advance.when`, `when` de regra/temporizador) só com literais e variáveis nunca escritas e só funções puras (sem `rand` nem funções do jogo): avaliada com os valores iniciais → "sempre verdadeira/falsa" + a consequência ("o slide nunca aparece na sequência", "nunca deixa avançar"…)                                                                                                                                                                               |
| `logic.watchSelfTrigger`    | aviso              | regra (slide ou capítulo) com `vars` que, no nível de cima e sem `when` na ação, MUDA uma variável que observa (`add`, ou `set` de algo que não é literal) sem um `when` da regra que dependa dela (só `when` = subida: não se redispara)                                                                                                                                                                                                                                                                                                      |
| `logic.hudCoversUi`         | aviso              | objeto do HUD com interação (visível na base, sem `hit: none`) cuja caixa cobre um alvo de toque de um slide que mostra o HUD — pela regra de toque do PLAYER (`interactionReachable`): num slide comum, todo objeto com clique que o toque alcança (com ou sem `ui`); num "tocar em qualquer lugar", só com `ui` na cadeia; mais item de `choices` e Campo de Texto — num minigame com `hud: 'show'`, QUALQUER objeto do slide (as zonas/sprites do módulo). UM achado por objeto do HUD, no slide do HUD, com os slides cobertos em `alsoIn` |
| `logic.hudIgnoredField`     | info               | slide do HUD com avanço (`afterMs`/`tapAnywhere`/`tapActions`/`when`, `onClick` fora do quiosque), módulo, desafio, escolhas, temporizadores ou regras                                                                                                                                                                                                                                                                                                                                                                                         |
| `logic.hudOnEnterWrites`    | **erro**           | "Ao Entrar" do HUD (inclusive dentro de `if`) com `setVar`, `giveItem`, `removeItem`, `prompt`, `save`, `load`, `checkpoint`, `setFlag`, `completeChapter` ou navegação                                                                                                                                                                                                                                                                                                                                                                        |
| `logic.itemUnknown`         | aviso              | com `VerifyOptions.tables`: item LITERAL de `giveItem`/`removeItem`/`has(L, "…")` que não é chave da `itemTable` de `L` (`tableRows`)                                                                                                                                                                                                                                                                                                                                                                                                          |
| `logic.linkIntoConditional` | info               | `goto`/`call`/`randomGoto` (objetos, listas do slide, regras, temporizadores, Regras do Capítulo) para slide com `showWhen` — menos quando o link está sob a MESMA condição (`when` da ação, `if`, `when` da regra/temporizador; comparação sem espaços)                                                                                                                                                                                                                                                                                       |
| `logic.imageExprAssets`     | aviso              | `imageExpr` cujos resultados não são todos: texto/`null` literal, `table(<id literal>, …, <coluna literal do tipo asset>)` ou `?:` desses                                                                                                                                                                                                                                                                                                                                                                                                      |
| `logic.meterRange`          | aviso              | barra com `max` e `min` (padrão 0) constantes e `max ≤ min`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `logic.tableType`           | aviso              | com `VerifyOptions.tables`: por coluna tipada, as células fora do tipo (vazia/`null` vale); `path` = o arquivo da tabela. As REFERÊNCIAS das colunas `slide`/`asset`/`track` são da integridade (FORMATO §5.9.7 — vale o FORMATO sobre o §D4.2)                                                                                                                                                                                                                                                                                                |
| `script.opaque`             | info, 1 por módulo | módulo de script (`entry` fora de `builtin:`) USADO (`Slide.module`, `startModule`, `runScript`, também em Regra do Capítulo): no 1º slide que o usa, os outros em `alsoIn`                                                                                                                                                                                                                                                                                                                                                                    |

Percursos: as expressões pelo índice ÚNICO `src/exprs.ts` (`forEachExprSite` do formato sobre cada slide RESOLVIDO + o
`project.json` sem os objetos dos layouts, que já aparecem nos slides que os usam); o `expr.ts` (`visible`/`textOf`)
passou a ler DAQUI — fim do `actionExprs` próprio (pedido da L00) — com o texto de lugar de antes nas mensagens
(`messageWhere`); as ações por `forEachAction`/`forEachChapterAction`; as listas pelo `collectActionLists` do grafo.

**Variáveis de módulos** (`src/module-vars.ts`, CONTORNO do pedido `BuiltinModule.vars`): tabela dos 8 módulos com os
nomes PADRÃO das configs e as chaves lidas/escritas (`battle` lê `deckVar`/`maxHpVar`; `deck`/`shop` leem e escrevem
`list`/`money`; `maze` lê e escreve `vars.spawn/keys/used/returnPoint`; os outros nenhuma), trocadas pela
`ModuleDecl.config` com a regra do `readConfig` do kit. `test/logic-module-vars.test.ts` confere contra os
`*_DEFAULTS` e contra o código dos módulos (`ctx.vars.get/set`) — e pegou um erro da 1ª versão da tabela: o labirinto
também ESCREVE `spawn` (o portal grava a sala de chegada).

### Pronto quando — medido

Método: os 3 jogos com os JSON COPIADOS (`local/.cache/w13/L03/proj/`; `loadProjectDir` + as opções do `vnbobo verify`:
arquivos da pasta + fontes livres; no novo também `tables`); o verificador ANTIGO = cópia de `src/` de antes da L03
(`local/.cache/w13/L03/old-src/`, igual ao HEAD). Scripts e saídas em `local/.cache/w13/L03/` (privado).

- **(a) 3 jogos**: os achados de antes **IDÊNTICOS em JSON** (mesmos achados, mesma ordem, mesmo resumo e mesmos
  capítulos): SUB 2.473 slides / 280, Salve 820 / 6, JANTAR 1.042 / 63 (`compare.json`). **Novos, código a código**:
  `text.smallOnPhone` SUB 438, Salve 600, JANTAR 110 (info; texto < 18 pt num palco 960×540 — verdadeiro);
  `flow.tapAnywhereMenu` SUB 3 (`ep1.s427`, `ep1.s804`, `ep2.s1985`), JANTAR 2 (`cap1.s1053`, `cap1.s1057`), Salve 0.
  **Divergência da regra local do E11 (14 = SUB 12 + JANTAR 2)**: os 5 estão nos 14; os 9 a menos do SUB
  (`ep1.s504`, `s512`–`s516`, `s653`, `s751`, `s752`) são EXATAMENTE os 9 `flow.inertNav` (os "9 botões travados pelo
  Dial", mantidos inertes por decisão — DECISOES, decisões menores): sem "Recebe Toque" eles não recebem o toque, então
  o slide é uma fala com botão inerte (já acusada), não um menu — e o conserto que o aviso de menu sugere ("desligue o
  tocar em qualquer lugar") contrariaria a decisão. **0 `logic.*`** (de qualquer severidade) e 0
  `anim.clickGroupInDialogue`/`script.opaque` nos 3; nenhum `logic.varNever*` nas variáveis que só módulos usam (SUB
  `Vida`, `maze_keys`, `maze_used`, `maze_spawn`, `maze_return`, `cards`, `Dinheiro`) — `test/real-f6.test.ts` (skipIf).
- **(b) cada regra no seu caso e não no vizinho**: `test/logic-rules.test.ts` (26 testes: positivo + vizinhos certos
  por regra; severidades; o kitchen sink da F6 dispara os 17); `verify.test.ts` (catálogo inteiro coberto). Fixtures do
  formato — achados NOVOS (todos verdadeiros; divergência do "não dispara", registrada no teste): `minimal` 1
  (`logic.varNeverRead`: `seenIntro` é gravada pelo clique e nada a lê), `vn` 2 (`text.smallOnPhone` nos 2 slides de
  chat: a mensagem do layout `chat` tem 16 pt = 10,7 px no 800×360), `logic` 2 (`logic.linkIntoConditional` do alvo do
  QTE `jogo.s4/2` → `jogo.s5`, que tem `showWhen`; `script.opaque` do `heli`, usado em `jogo.s7` e `jogo.s8`). Na
  `logic`, as arestas novas tiram 4 inalcançáveis FALSOS do verificador antigo (`jogo.s5` pela regra, `jogo.s6` pelo
  temporizador/Regra do Capítulo, `jogo.s9` pelo botão do HUD, `jogo.s10` pela montagem do HUD); ficam 3 VERDADEIROS
  (`jogo.s4`, `s7`, `s8`: nada leva até eles na fixture).
- **(c)** alcançável só por temporizador/regra não é `flow.unreachable`; passivas (HUD, Regra do Capítulo) não livram de
  beco sem saída — `test/logic-graph.test.ts` (16 testes: temporizador, regra, Regra do Capítulo, HUD com mochila
  `call`/`return`, `showWhen` em `next`/`prev`/fim/oculto/`return`, `Advance.when`).
- **(d) tempo** (`perf.mts`, pares ALTERNADOS antigo × novo no mesmo processo, `process.cpuUsage`; máquina com outras
  tarefas rodando — o mesmo SUB variou de 514 a 1.185 ms entre rodadas): **SUB, 21 pares: parede 610 → 670 ms,
  razão mediana 1,118; CPU 641 → 734 ms, razão mediana 1,148 (≤ 1,15)**; rodadas anteriores, mais carregadas: 9 pares
  1,05 (parede) / 1,21 (CPU), 15 pares 1,13 / 0,98. **Custo das regras NOVAS isolado** (`checkSlideRules` +
  `checkLogic`, modelo e índice prontos, CPU, mediana de 9): **16 ms** (p95 31; rodadas anteriores 47 e 31) ≤ 60 ✔; o
  índice de expressões (`forEachExprSite` em todos os slides) 32 ms de CPU, no lugar da varredura própria do `expr.ts`
  de antes (28–37 ms). `analyzeFlow` antigo × novo no SUB (15 pares): razão 1,03 (76 × 77 ms). Salve (11 pares)
  1,09 / 1,00; JANTAR 1,05 / 1,34 (CPU em degraus de 15,6 ms numa medida de ~125 ms: sem valor).
- **(e) `buildMapGraph`** (`map-measure.json`, Node, mediana de 5): **SUB 313 blocos / 889 arestas** (≤ 320 / ≤ 900;
  +631 laterais), 86–92 ms com o grafo de fluxo (12–16 ms só o mapa); Salve 170 / 405 em 15–18 ms; JANTAR 149 / 250 em
  24–41 ms; determinístico (2 rodadas = mesmo JSON); cada slide em exatamente 1 bloco; toda aresta não passiva do fluxo
  numa aresta do mapa ou num elo interno (`test/map-graph.test.ts`, 6 testes, e `real-f6.test.ts`). Sem quebrar o bloco
  na troca de SEÇÃO o SUB daria 304 / 880 (o esboço da revisão: 304 / 840 — a diferença de arestas são as saídas
  `endShow`/`dynamic`, que o mapa mostra).
- Pacote: 16 arquivos de teste / 238 testes + 2 pulados (antes da L03: 11 / 180 + 2). Editor com o verificador novo:
  `verify-engine`, `actions-*`, `io-templates`, `speech-commands`, `v08-*`, `data-commands`, `logic-*`, `variables*`
  verdes (o teste de jargão do painel percorre as 17 frases novas); CLI `commands.test.ts -t verify` verde.

### `buildMapGraph` (F6_DESENHO §D4.3)

`{ nodes, edges, sideEdges, nodeOf }`: `MapNode = { id (1º slide), slides[], chapter, section, kind ('dialogue' |
'menu' | 'minigame' | 'end' | 'hidden' — fala/menu/minigame/fim/oculto), title (nome do slide, 1º texto ou o ID),
findings (por código, só `slideId` — bate com o painel), badges ('entry' | 'overlay' | 'pause' | 'hud' | 'chapterRule') }`;
`MapEdge = { from, to (bloco | 'endShow' | 'dynamic'), vias[], conditional (TODAS as agregadas condicionais), count,
label? (resultado de módulo `win`/`lose`/`skip`/nome ou o texto do botão, até 3) }`; `sideEdges` = pausa, HUD, regra e
passivas com `side`. Bloco: B entra no bloco de A quando A tem UMA saída (B, contando `endShow`/`dynamic`) e B UMA entrada
(A), no mesmo capítulo E seção, B não é entrada nem sobreposição; anel sem começo = começa no 1º da ordem do projeto.

### Decisões (com motivo)

- **`via` = a ação** nas arestas de temporizador/regra (o §D4.1 escreve `timer`/`watch` na coluna "`via` / `site`"): o
  `site` já diz a origem, e trocar o `via` quebraria `call`/`return`, regiões e "fluxo principal" (que leem o `via`);
  o mapa tira "temporizador"/"regra" do `site`. Só a montagem do HUD ganhou um `via` novo (`'hud'`).
- **Regra do Capítulo e HUD passivas só para beco sem saída** (o §D4.1 pede `passive`): marcadas `passive: true` para
  quem lê o grafo (mapa, editor), mas o `IndexGraph` as trata como navegação (região/pilha/fluxo principal) — senão um
  `gameOver {slide}` da regra não limparia a pilha e a mochila do HUD daria "chamada sem volta" falsa.
- **`flow.tapAnywhereMenu` só com botões que recebem o toque** (diferente da regra local do E11): ver (a).
- **Variável de módulo = lida E escrita** para as três regras de variável (a tabela tem as leituras e escritas reais,
  mas a regra é conservadora): o critério pede que `Vida` (só LIDA pela batalha — `maxHpVar` — e nunca escrita no SUB:
  é a vida máxima, um ajuste) não seja acusada; "lida e nunca escrita" seria verdade literal, mas é estado/ajuste do
  módulo, e um aviso de "condição constante" sobre ela seria ruído.
- **`'any'` como padrão com script** (§D4.2): sem `scriptVars`, um projeto com módulo de script desliga as regras de
  variável (o caso da CLI e da fixture `logic`); a lista informada pelo editor (`{ reads, writes }`) as liga de novo.
- **`logic.linkIntoConditional` não acusa o link sob a MESMA condição** (a regra "Quando Placar ≥ 3 → Ir para Bônus"
  com o Bônus "só quando Placar ≥ 3" é o caso de uso, não um descuido); comparação textual sem espaços (sem álgebra).
- **`logic.hudCoversUi` em minigame com `hud: 'show'` = os objetos do slide** (as zonas de toque do módulo não são
  dado do formato; os objetos que ele usa são): estimativa estática, como `touch.smallTarget`.
- **`text.smallOnPhone` = o critério do editor (`preview/legibility.ts`)** — mesmo celular, mesma conta, mesmos cortes;
  aqui também os rótulos com `style.size`. Um achado por slide (não por objeto) para o painel não explodir.
- **Mapa: o bloco não atravessa SEÇÃO** (o nó tem UMA seção, para o filtro por seção da L09): +9 blocos no SUB.
- **Barril não tocado** (é do arquiteto — CLAUDE.md #6): o mapa e os tipos novos (`MapGraph`, `ScriptVars`…) saem por
  caminho até o Pedido 1; o que é campo novo de tipo que já está no barril (`FlowEdge.rule`, `VerifyOptions.tables`…)
  já chega por ele.

### Desvios do contrato (todos aditivos)

- Tipos: `FlowEdge.rule?`, `FlowEdge.via` + `'hud'`, `VerifyOptions.scriptVars?`/`tables?`, `ScriptVars`, 17 códigos no
  `VerifyCode`/`VERIFY_CODES`, `VERIFY_CONFIG.phoneFramePx`/`minPhoneTextPx`; `ProjectModel.hudSlides`/`conditional`
  e `isOverlaySlide`/`showsHud` (internos); `ShadowedNav.slide` opcional + `chapter` (interno).
- Arquivos novos: `src/{exprs,logic,module-vars,slide-rules,map}.ts`; `test/{f6-build,logic-graph.test,logic-rules.test,
logic-module-vars.test,map-graph.test,real-f6.test}.ts`; `test/build.ts` aceita `watches`/`hud` no capítulo, deriva
  `Section.conditional` e valida com `ENGINE_ACCEPT`.
- Comportamento: projetos SEM F6 dão os MESMOS achados de antes (JSON), mais os 3 códigos que valem para todo
  projeto (`flow.tapAnywhereMenu`, `anim.clickGroupInDialogue`, `text.smallOnPhone`) e os `logic.*` de variáveis;
  `test/flow.test.ts` (fixture `minimal`) ganhou o `logic.varNeverRead` do `seenIntro`.
- Fora do pacote: as 17 entradas do `FINDING_TEXT` + os casos do `friendlyMessage` (+ auxiliares `logicWhere`,
  `hudActionText`, `initialText`/`valueText`) em `editor/src/verify/findings.ts` — só os códigos da L03 (matriz do
  PLANO_F6 §3); e o teste novo `editor/test/verify-findings-f6.test.ts` (correção final).
- Mensagens (correção final): lugares da F6 com ID sem `:` (`slide.timer[t1].when`) e o capítulo pelo nome nos achados
  de expressão de Regra do Capítulo; `flow.deadLink` sem slide para Regra do Capítulo; `checkDeadLinks` devolve também
  `rules` (interno).

### Pendências

- Ninguém passa ainda `tables`/`scriptVars` (Pedidos 2 e 3): até lá `logic.itemUnknown`/`logic.tableType` não rodam no
  editor nem na CLI, e projeto com script fica com as regras de variável desligadas (`'any'`).
- `text.smallOnPhone` é volumoso nos importados (Salve 600 de 820 slides): é informação, agrupada por código no
  painel; se ficar barulhento, o painel pode resumir por seção (Pedido 6).
- `logic.hudCoversUi` não vê os controles de toque que o PLAYER desenha para o minigame (↑ ↓ Fogo) — só objetos.
- `logic.conditionConstant` não vê variável "efetivamente constante" escrita só com o mesmo valor; `watchSelfTrigger`
  não pega duas regras que se disparam em ciclo (A → B → A) — o runtime para no limite e registra (FORMATO §5.9.2).
- Fixture `logic`: `jogo.s4`, `s7`, `s8` inalcançáveis (nada leva até eles) — verdadeiro; se a fixture deve ser um jogo
  jogável inteiro, é da L00 (Pedido 7).

### Pedidos

1. **Arquiteto (barril `verify/src/index.ts`)**: exportar `buildMapGraph` e os tipos `MapGraph`, `MapNode`, `MapEdge`,
   `MapSideEdge`, `MapNodeKind`, `MapBadge`, `MapOptions` (de `./map.ts`) e `ScriptVars` (de `./types.ts`) — aditivo.
   Contorno até lá: a L09 importa `packages/verify/src/map.ts` por caminho.
2. **Arquiteto do editor (L01) / L10 (`editor/src/verify/engine.ts`, E13)**: passar ao `verifyProject` as tabelas
   carregadas (`EditorDoc.data` → `tables`) e, quando a L10 extrair os literais de `ctx.vars.get/set` dos scripts,
   `scriptVars: { reads, writes }` (sem isso, com script = `'any'`). Ratificar as 17 entradas do `FINDING_TEXT`/
   `friendlyMessage` (como na P03).
3. **L04 (CLI: `commands/verify.ts` `verifyLoaded`, o build e o `import`)**: ler `data/<id>.json` das tabelas e passar
   `tables` ao `verifyProject` (sem `scriptVars`: o `'any'` é o padrão certo para a CLI). Atenção: `logic.varUndeclared`
   e `logic.hudOnEnterWrites` são ERRO — bloqueiam o build (`hasBlockingIssues`); 0 nos 3 jogos.
4. **Arquiteto dos minigames**: `BuiltinModule.vars(config) → { reads, writes }` (o pedido do PLANO_F6 §3); a tabela
   `src/module-vars.ts` + `test/logic-module-vars.test.ts` são o contorno e o caso (o labirinto escreve `spawn`).
5. **L06**: trocar a regra LOCAL `flow.tapAnywhereMenu` (`editor/src/actions/lint.ts`) pela do verificador; a regra 6
   do E11 (`isTapAnywhereMenu` no comando, que transforma o slide em menu) conta TODO objeto com clique — alinhar
   (só os que recebem o toque) ou registrar a diferença.
6. **L09 / arquiteto do editor (painel)**: `text.smallOnPhone` tem um achado por SLIDE (Salve: 600); se o painel ficar
   cheio, resumir o grupo por seção. O mapa conta os achados por `slideId` (os de `alsoIn` não), para os selos baterem
   com o painel.
7. **L00 (fixture `logic`, opcional)**: os 3 inalcançáveis verdadeiros (`jogo.s4`, `s7`, `s8`) e o link do QTE para o
   bônus condicional (`logic.linkIntoConditional`, info) — manter (é de propósito) ou ligar os slides.
8. **Arquiteto (registro)**: `docs/CONTRATO_MUDANCAS.md` — a L03 FEITA (arestas, 17 códigos, `scriptVars`/`tables`,
   `buildMapGraph`, `FINDING_TEXT`); o pedido "L00 → L03" da tabela "Pedidos da W13 — L00" (`actionExprs` e `logic.*`
   pelos percursos do formato; aresta `rule`) pode virar **ATENDIDO**.
9. **Dono do painel Verificar (`editor/src/verify/findings.ts`, fora das entradas da L03)** — da correção final:
   (a) `fromIntegrity`: o `slide inexistente` da integridade com caminho `$.chapters[i].watches chapter.watch:<id>` é o
   MESMO `flow.deadLink` (sem slide) que o verificador agora dá — devolver `null`, como já se faz para `slide …`; até lá
   o painel mostra os dois avisos (o da integridade e o do verificador) para um "Ir para" de Regra do Capítulo para um
   slide apagado (caso raro: o excluir slide da L01 já redireciona as Regras do Capítulo). (b) Opcional: o `whereText`
   (frases antigas de `flow.deadLink`/`expr.*`) não conhece `slide.timer[…]`/`slide.watch[…]`/`chapter.watch…`: a
   frase sai com o nome do objeto/slide mas sem "num temporizador"/"numa regra" — o `logicWhere` da L03 já tem os textos.

### Correção final (verificador da W13, 19/10/2026)

O verificador (needs_fixes) apontou 1 major e 4 minors; todos confirmados com as sondas dele
(`local/.cache/verify13-L03/probe{,2,3,4}.mts`, rodadas de novo em `local/.cache/w13/L03-finalfix/`) e corrigidos:

- **(major) achado de temporizador/regra/Regra do Capítulo virava a frase geral no painel** (o ERRO
  `logic.varUndeclared` sem o nome nem o lugar; o mesmo nos `expr.unknownRef`/`expr.crossSlideBase` antigos): as frases
  do editor cortam o lugar no 1º `:` e os lugares da F6 têm `:` (`slide.timer:t1.when`). Correção nas DUAS pontas, sem
  tocar nas frases antigas: (1) `messageWhere` (`src/exprs.ts`) escreve os lugares com ID sem `:` —
  `slide.timer[t1].when`, `slide.watch[w1] > if.cond`, `chapter.watch[cw1].when` (só lugares da F6: os achados dos 3
  jogos e das fixtures são os MESMOS, JSON do relatório inteiro idêntico ao da implementação — `regress.json`); (2) o
  achado de expressão de uma Regra do Capítulo (sem slide para o painel abrir) cita o capítulo pelo NOME
  (`… do capítulo a «Parte 1»`, em `varUndeclared` e `conditionConstant`); no editor, as regex da L03 aceitam `:` e `[id]`
  e o `logicWhere` diz "numa Regra do Capítulo «Parte 1»". Medido no Edge com toque (`e2e-touch.mts`, `hasTouch`,
  `page.tap`): o grupo "Condições com variável que não existe" mostra os 3 com nome e lugar (o do temporizador leva ao
  slide; o da Regra do Capítulo cita o capítulo); 0 frase geral e 0 jargão nas 4 sondas.
- **(minor) portão vermelho por relógio**: o teste do mapa (`real-f6`) mede a CPU da thread do teste
  (`process.threadCpuUsage`, mediana de 5) com folga 4× no portão; o relógio só com `F6_PERF=1` (critério e). Os prazos
  (não os critérios) dos testes de tempo antigos — `ep3 isolado` (`real-project`, 5 s → 120 s; a leitura do SUB fica
  fora do relógio) e os 2 de `desempenho` do `verify.test` (60 s → 180 s; nesta rodada um deles estourou os 60 s com 3
  portões do editor rodando juntos) — são da L03 nesta onda (`verify/test/**`, matriz do PLANO_F6 §3).
- **(minor) `logic.hudCoversUi` só via `ui`**: agora usa a regra de toque do player (`uiOnly` do `browser.ts` =
  `interactionReachable` do grafo/`touch.ts`): num slide comum, qualquer objeto com clique que o toque alcança; num
  "tocar em qualquer lugar", só `ui` na cadeia; `hit: none` não conta. Na sonda `hud-over-non-ui` o achado cita
  `a.s1/2` (sem `ui`, slide comum) e `a.s2/2`.
- **(minor) link morto de Regra do Capítulo** fora do `flow.deadLink`: os mesmos destinos (`goto`/`call`/`randomGoto`/
  `gameOver.slide`/`checkpoint`/capítulo) por `forEachChapterAction` → `flow.deadLink` SEM slide
  (`slide inexistente: a.s96 (chapter.watch:cw1 > goto do capítulo a)`). Fica FORA de `summary.deadLinks`
  (`FlowSummary.deadLinks[].from` é `SlideId` no formato; inventar um slide de origem seria pior) — `checkDeadLinks`
  devolve à parte (`rules`) para não desalinhar `issues`×`links`. Pedido 9a (o painel do editor mostra também o aviso
  da integridade).
- **(minor) detalhes**: `logic.varNeverWritten` no painel diz "a lista fica sempre vazia" / "o texto fica sempre vazio"
  / "vale sempre verdadeiro" (nunca `[]`/`""`); `logic.hudOnEnterWrites` também pega `setFlag` e `completeChapter`
  (F6_DESENHO §D2.3: "ali só vale o que não muda estado" — os dois gravam no PERFIL a cada montagem; o capítulo ficaria
  concluído assim que o HUD aparece) — além da lista do §D4.2, registrado na tabela.

Medido: portão `npm run gate -- verify --paths packages/verify packages/editor/src/verify/findings.ts
packages/editor/test/verify-findings-f6.test.ts` VERDE com a máquina carregada (16 arquivos / 241 testes + 2 pulados;
mapa SUB 156 ms de CPU / 448 ms de relógio, Salve 31/60, JANTAR 47/83; ep3 real 156 ms); typecheck do verify e do
editor ok; editor `verify-engine` + `verify-findings-f6` 19/19, `logic-*`/`variables*` 84/84; CLI
`commands.test.ts -t verify` 5/5. Tempo (d) de novo, SUB, 11 pares antigo (HEAD) × novo: CPU razão mediana 1,059 e
1,057 (≤ 1,15); relógio 1,21/1,25 com a máquina carregada (o mesmo SUB de 0,6 s a 2,9 s entre rodadas — a CPU é a
medida). Regras novas isoladas: 31–32 ms de CPU (≤ 60). Mapa: 313 / 889, determinístico, cada slide em 1 bloco.

Arquivo novo fora do pacote: `packages/editor/test/verify-findings-f6.test.ts` (o teste das frases da L03 pelo
verificador de verdade: os 17 códigos sem frase geral nem jargão; temporizador/regra/Regra do Capítulo com nome e
lugar; lista/texto vazios; conquista/capítulo concluído no HUD) — importa os construtores de `verify/test/` por caminho
(como `import-support.ts` faz com o importador).

### Respostas do arquiteto da F6 de plantão (W13 onda 1, 19/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 1")

- 1 **APLICADO**: o barril exporta `buildMapGraph` e os tipos do mapa (`MapGraph`, `MapNode`, `MapEdge`, `MapSideEdge`,
  `MapNodeKind`, `MapBadge`, `MapOptions`) e `ScriptVars` — a L09 importa de `@vnbobo/verify` (o contorno por caminho
  sai).
- 2 as 17 entradas do `FINDING_TEXT`/`friendlyMessage` **RATIFICADAS**; `tables` + `scriptVars` no motor do Verificar do
  editor **ENCAMINHADOS à L10** (uma mensagem `options` no protocolo do Worker, com os literais de `ctx.vars.get/set`).
- 3 **APLICADO**: `cli/src/commands/verify.ts` lê `data/<id>.json` (`projectTables`) e passa `tables` (sem `scriptVars`);
  os 3 jogos com os mesmos achados (SUB 721, Salve 606, JANTAR 175).
- 4 **ADIADO** (sem arquiteto dos minigames ativo; o contorno `src/module-vars.ts` + teste continua). 5 **ATENDIDO** pela
  L06. 6 **ENCAMINHADO** à L09. 7 **MANTIDO** (a fixture `logic` é base medida). 8 **FEITO**. 9a **APLICADO** no painel
  (`editor/src/verify/findings.ts`, teste em `verify-findings-f6`). 9b **ADIADO** (opcional).

## W17 — conserto do grupo pipeline (caça a bugs pelo uso real; 23/10/2026)

**erick-08 (menor) — CONSERTADO no verificador; a frase e o clique do painel são PEDIDO ao editor.** Slides
acrescentados depois do último slide importado (o 820 do Salve: "Ao tocar em qualquer lugar" = Concluir o capítulo +
Finalizar apresentação) apareciam como N achados `flow.unreachable` iguais, um por slide novo, sem nada que
apontasse o 820. Causa: `checkFlow` emitia o achado por slide sem procurar POR QUE o caminho para; a frase do painel é fixa
(`editor/src/verify/findings.ts`, `friendlyMessage`, `flow.unreachable`).

O que mudou (aditivo; o resumo `FlowSummary`, as contagens, a severidade e o número de achados são OS MESMOS):

- `VerifyIssue.cause?: UnreachableCause` (`src/types.ts`) — só em `flow.unreachable` de slide VISÍVEL: `kind`
  (`endsGame` = toda saída do slide anterior termina o jogo — `endShow`, `gameOver` sem slide, Carregar…; `jumpsAway` =
  ele sempre vai para outros slides, `to`; `deadEnd` = ele não tem saída), `slideId` (o slide ALCANÇÁVEL logo antes da
  sequência — o LUGAR da correção), `chapter`, `run` (a sequência inteira de inalcançáveis, este incluído) e `exits`
  (`via`/`site`/`to` de cada saída dele). Toda a sequência leva o MESMO objeto: quem mostra agrupa por ele.
- Como se acha (`src/flow.ts`, `unreachableCauses`): na ordem do capítulo SEM os ocultos (o que o "Próximo" percorre —
  `resolveSequential`), cada sequência máxima de inalcançáveis visíveis vem depois de um slide alcançável que nunca
  segue para ela. Sem causa (decisão: não inventar): a sequência no começo do capítulo (o `start` de todo capítulo é
  entrada — ela fica ANTES dele) e a que vem depois de um slide que só existe como sobreposição (pausa/HUD: o avanço
  dele não roda). O oculto inalcançável continua o "rascunho?" (`info`, sem causa) e não quebra a sequência.
- A mensagem (CLI `vnbobo verify`, relatórios) ganha a causa depois de um travessão, com o prefixo de antes:
  `slide inalcançável: nenhum caminho a partir das entradas leva a <id> — <slide>, o slide antes, termina o jogo
(endShow em advance.tap) e não segue para os 12 slides a partir dele (…)`.

Medido: a CÓPIA do Salve do verificador independente (seção "Ato III novo" depois do 820;
`local/.cache/w17/FIX/pipeline/e08/out-real-verify.json`): os 12 achados 821–832 com `endsGame` em 820 (`run` = 12,
saída `endShow` em `advance.tap`); o 636 (o único inalcançável do jogo importado) com `jumpsAway` em 635 (`goto` no toque).
Os 3 projetos importados (`out-real-games.json`, só leitura): SUB 15 inalcançáveis (os 15 ocultos — sem causa), Salve 1
(`jumpsAway`), JANTAR 2 (`jumpsAway`); tempo do verificador da CLI, 3 rodadas: SUB 398–493 ms, Salve 92–98 ms,
JANTAR 113–122 ms (a busca é uma passada linear por capítulo). Teste NOVO `test/w17-unreachable-cause.test.ts` (7: o
caso do achado com 3 slides novos e a MESMA causa nos 3, `jumpsAway`, `deadEnd`, por capítulo, ocultos fora, começo do
capítulo sem causa, nada a mudar sem inalcançáveis); o código de antes não tinha `cause` (o 1º caso falha). Portão
`npm run gate -- verify --paths …` VERDE: typecheck 2/2, 17 arquivos / 248 testes + 2 pulados, Prettier OK. Os
consumidores com `flow.unreachable` (`editor/test/verify-engine.test.ts`, `cli/test/commands.test.ts`) verdes sem
mudança.

### W17 — correção final (o que o verificador independente ainda achou)

- **Saídas `dynamic` deixaram de ser "termina o jogo"** (achado menor do verificador: um slide cuja única saída é
  "Tentar de novo" dava `endsGame` com "termina o jogo (retry em object.click)"). `src/flow.ts`: `isDynamicJump` — a
  saída `dynamic` CONTINUA o jogo num lugar que ele decide na hora, menos as que terminam (`ENDING_DYNAMIC_VIA`:
  `gameOver` sem slide, `load`, o menu Carregar). `UnreachableCause.kind` ganha **`jumpsDynamic`** (aditivo): o slide
  só vai para um lugar decidido na hora (`retry` → o checkpoint; o `dynamic` do "Continuar" de `startChapter`) e/ou
  termina o jogo, sem slide fixo — "…, o slide antes, só vai para um lugar que o jogo decide na hora (retry em
  object.click) e não segue …". `jumpsAway` com saídas assim cita as duas ("sempre vai para b.s1 ou para um lugar que
  o jogo decide na hora (startChapter em object.click)"). `endsGame` fica para `endShow`, os menus do título/capítulos,
  `gameOver` sem slide e Carregar. Quem mostra deve tratar um `kind` desconhecido como "não segue" (verificador mais
  novo que o editor).
- Teste: `test/w17-unreachable-cause.test.ts` +4 (11): `retry` só → `jumpsDynamic`; `retry` + menu do título →
  `jumpsDynamic`; `gameOver`/`load`/menu Carregar continuam `endsGame`; "Continuar" de capítulo → `jumpsAway` com o
  lugar dinâmico na frase. Com o `flow.ts` do 1º conserto: **3 dos 11 VERMELHOS** (os 3 casos dinâmicos; o de
  `endsGame` é a guarda; `local/.cache/w17/FIX/pipeline-final/ab/out-verify-prev.txt`). Os 3 projetos importados: as
  mesmas contagens e os mesmos `kind` do 1º conserto (nenhum `retry` antes de uma sequência; `out-real-games.json`).
  Portão `npm run gate -- verify --paths …` VERDE: 17 arquivos / 252 testes + 2 pulados.
- **O painel do editor continua sem a causa** (achado maior do verificador: 13 achados de uma frase só, nada cita o
  slide que termina o jogo, o clique vai ao 1º slide novo) — o arquivo é do dono do editor (`editor/src/verify/
findings.ts`). A proposta está PRONTA e TESTADA fora do repositório: `local/.cache/w17/FIX/pipeline-final/e08-editor/`
  (`findings.diff`, ~70 linhas, só `findings.ts`; `e08-panel.test.ts` 4/4 — o original dá 13 achados com 1 frase e o
  proposto dá 1 achado por causa, no slide da causa, `alsoIn` = a sequência, frase por `kind`; pedido 1 abaixo).

### Pedidos da W17 (pipeline)

1. **Ao dono do painel do Verificar no editor** (`editor/src/verify/findings.ts`) — PROPOSTA PRONTA (correção final):
   aplicar `local/.cache/w17/FIX/pipeline-final/e08-editor/findings.diff` (o caso dele vira teste do editor:
   `e08-panel.test.ts`, que importa o original e o proposto). Para `flow.unreachable` com
   `cause`, UM achado por causa (agrupar por `cause.slideId` + `cause.run[0]`), no slide `cause.slideId` (o clique leva
   ao 820) e com `alsoIn` = `cause.run` (os slides sem caminho), com a frase por `cause.kind` — ex.: `endsGame`: "O
   slide 820 termina o jogo (Ao tocar em qualquer lugar: Finalizar apresentação): os 12 slides depois dele (821–832)
   ficam sem caminho. Troque o fim dele por Próximo slide, ou ligue os slides novos a algum botão."; `jumpsAway`: "O
   slide 635 sempre vai para o 1092: o 636, logo depois dele, fica sem caminho."; `deadEnd`: "O slide X não tem saída:
   os slides depois dele ficam sem caminho.". Os nomes da interface vêm do `site`/`via` de `cause.exits`
   (`advance.tap` = "Ao tocar em qualquer lugar"; `endShow` = "Finalizar apresentação"). Caso:
   `verify/test/w17-unreachable-cause.test.ts` (1º caso). O tipo `UnreachableCause` está em `src/types.ts`; até o
   barril exportá-lo (pedido 2) use `NonNullable<VerifyIssue['cause']>`. Correção final: `jumpsDynamic` (só "Tentar de
   novo"/"Continuar"…) — "Este slide só vai para um lugar que o jogo decide na hora (…)"; trate `kind` desconhecido
   pelo `default`.
2. **Ao arquiteto (barril `src/index.ts`)**: exportar `type UnreachableCause`. **APLICADO no fechamento da W17** (o pedido 1 foi aplicado pelo grupo editor:
   `editor/src/verify/findings.ts`, `editor/test/w17-verify-cause.test.ts`).

## W17 — fechamento (arquiteto de plantão; 23/10/2026)

Os pedidos do grupo editor ao verificador e o pedido 2a do pipeline, aplicados pelo arquiteto de plantão (pode editar
qualquer arquivo para integrar). Nada no formato do relatório mudou fora do que é aditivo (3 regras novas, 2 códigos
novos). Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W17 — fechamento".

| Pedido               | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pipeline 2a          | o barril exporta `type UnreachableCause` (o painel do editor usa o do barril, sem o `NonNullable<…>`)                                                                                                                                                                                                                                                                                                                        |
| editor 1 — codigo-01 | `expr.ts` `checkSlideRefs`: o parâmetro `slideId` do catálogo `GAME_FUNCTIONS` (hoje `visited`) com slide LITERAL que não existe → `expr.unknownRef` (aviso), em slides e nas Regras do Capítulo (o capítulo pelo nome, como as regras `logic.*`); slide excluído com `redirects`: a mensagem cita o destino (`(excluído; os saves vão para X)`). O runtime procura o ID nos visitados como está — a condição é sempre falsa |
| editor 2 — codigo-05 | `expr.ts` `checkTypeMismatch`: código NOVO **`expr.typeMismatch`** (aviso) — `variável <op> literal` com o literal de OUTRO tipo: `==` nunca é verdadeira, `!=` sempre, `<`/`>` param a ação; uma vez por comparação em cada lugar; listas de fora. `variableComparisons`/`exprLiteral`/`COMPARE_OPS` exportados: o construtor de condições do editor usa os MESMOS (uma implementação só)                                   |
| editor 3 — codigo-06 | `logic.ts`: código NOVO **`script.varUndeclared`** (aviso) — nome literal de `ctx.vars.set` (`VerifyOptions.scriptVars.writes`) fora de `project.variables`: vale na partida, mas some ao carregar (o `restoreSave` descarta variável não declarada). Com `scriptVars: 'any'` (o padrão da CLI com script) não roda                                                                                                          |

**Testes:** NOVO `test/w17-close.test.ts` (8: visited inexistente no clique, na condição de aparecer, num modelo de
texto e numa Regra do Capítulo; existentes/de outro capítulo/nome calculado = nada; redirecionamento citado; as 4
formas da comparação de tipos e os controles; `script.varUndeclared` e os controles). `test/verify.test.ts` ("cobrem
CADA código"): um projeto mínimo para os 2 códigos novos e `scriptVars.writes` com um nome não declarado. **A/B**
(troca de trecho, fontes restauradas por sha256 — `local/.cache/w17/CLOSE/ab/`): sem `checkSlideRefs`/`checkTypeMismatch`
4 dos 6 casos vermelhos (os 2 verdes são os controles); sem a regra do script, 1 de 2.

**Os 3 jogos importados** (o verificador da CLI, só leitura): SUB 721 = 721, Salve 606 = 606, JANTAR 175 = 175 achados
— **0 achado novo** (nenhum `visited` de slide inexistente, nenhuma comparação de tipos trocados; sem scripts);
111–618 ms.

**Ficou para a próxima fase do verificador** (decisão do fechamento, motivo em `docs/CONTRATO_MUDANCAS.md`):
AMIGO-01 (aviso da derrota decidida no "Ao entrar" — o runtime e o componente da Tela de derrota já tiram a armadilha) e
AMIGO-05 (objeto do HUD por cima do conteúdo dos slides — medir o ruído nos 3 jogos antes).

## W18 — fechamento (arquiteto de plantão; 23/10/2026)

- **Pedido 3 do grupo editor (opcional; feito)** — código NOVO **`anim.triggerNotUi`** (aviso; `types.ts`,
  `config.ts`, `slide-rules.ts` `triggersNotUi`): o gatilho de uma sequência interativa ("Gatilho › Ao Clicar em",
  `timeline.interactive[].trigger`) num slide "tocar em qualquer lugar" EFETIVO (`advance.tapAnywhere` e
  `player.dialogueTapAdvance` ligado) que não RECEBE o toque — sem `ui` entre a folha tocada e o dono do clique, a
  regra do grafo e do `hitTest` com `uiOnly` (`interactionReachable`): o toque nele vira "qualquer lugar" e avança o
  slide, a animação nunca toca. Um achado por gatilho, no objeto ("«Baú» dispara uma animação ao ser tocado…"). O
  editor liga o "Recebe Toque" ao criar o gatilho (`animation.trigger`); o código pega o slide que virou de toque
  DEPOIS, o "Recebe Toque" tirado à mão e o importado. Gatilho com `hit: 'none'` não é deste código. Frase do painel:
  `editor/src/verify/findings.ts` ("Tocar em "Baú" avança o slide em vez de disparar a animação dele…").
- **Testes:** NOVO `test/w18-close.test.ts` (4: catálogo; o achado com o nome; controles — `ui` no gatilho, o
  GRUPO-gatilho com `ui`, fora do toque em qualquer lugar, "Tocar na tela avança a fala" desligado, `hit: 'none'`);
  `test/verify.test.ts` ("cobrem CADA código": o caso do gatilho). A/B: **2 de 11 vermelhos** sem a regra. **Os 3 jogos**
  (verificador da CLI, só leitura): SUB 721, Salve 606, JANTAR 175 achados — os mesmos da W17, **0 `anim.triggerNotUi`**
  (nenhuma sequência interativa num slide de toque).

## W19 — conserto do grupo pipeline (3ª caça a bugs pelo uso real; 24/10/2026)

**autor-03 (sério) — a Mochila aberta pelo HUD não estilhaça mais o Mapa do Jogo.** O HUD chama a Mochila em CADA slide
do capítulo e o "Voltar" dela (`return`) volta a cada um: o `sideOf` já tirava do desenho o `call` do HUD (sobreposição),
mas as voltas entravam como arestas normais — cada fala ganhava a entrada "← Mochila" e o `joinsPrevious` cortava a
cadeia em todo slide (no projeto do achado: Capítulo 1 → 17 blocos de 1 slide, 15 "Voltar").

- `src/map.ts`: NOVO `overlayReturnSides` — a volta (`return`) para um chamador que SÓ chama pela sobreposição (pausa/HUD;
  nenhum `call` desenhado sai dele) vai para as **arestas laterais** (`hud`/`pause`, a da chamada — o filtro "Mostrar
  pausa, HUD e regras") e, no desenho, para **`dynamic`** ("volta para onde o jogador estava"; as do mesmo bloco viram
  UMA aresta, rótulo do botão). Chamador que também chama por um botão do slide: a volta para ele fica no desenho
  (conservador). As voltas não dão o selo "hud" ao bloco da Mochila. O cabeçalho do arquivo diz a exceção à regra
  "toda aresta não passiva está no desenho". O FLUXO (`graph.ts`) não mudou: becos sem saída, alcançáveis e as
  chamadas sem volta são os mesmos.
- Medido (`local/.cache/w19/FIX/map/`): a cópia do projeto do achado → Capítulo 1 **5 blocos / 5 ligações** (antes 17 /
  31; a cadeia de 13 falas é um bloco; o "Voltar" é 1 aresta para `dynamic`); o capítulo sem Mochila igual (1 bloco).
  Os 3 jogos importados (sem HUD chamando): **mesmos** nós/arestas/laterais e o mesmo tempo (SUB 187 → 192 ms, Salve
  32 → 22 ms, JANTAR 37 → 37 ms; ruído).
- Testes: `test/map-graph.test.ts` (+3 W19; o caso "pausa, HUD e Regra" agora tem a.s1 e a.s2 num bloco — a volta de
  a.s8 não é mais entrada de a.s2; o `checkRepresented` aceita a volta da pausa/HUD como aresta para `dynamic`). **A/B**:
  sem o `overlayReturn`, **4 de 9** vermelhos. Testes do Mapa no editor (`map-engine`, `map-layout`, `map-real`,
  `map-ui`, `map-preload-w16`) verdes sem mudança. Portão `verify` **OK** (19 arquivos / 266 testes + 2 pulados).
- **PPTX-03/12 (Verificar Jogo):** o aviso do arquivo que o navegador não mostra/toca vem da INTEGRIDADE do formato
  (contorno — um código novo do verificador quebraria o `FINDING_TEXT` do editor, que é de outro grupo). Pedido do
  código `asset.unsupportedFormat` em `docs/CONTRATO_MUDANCAS.md`.

## W19 — fechamento (arquiteto de plantão; 24–25/10/2026)

- **Pedido 1 do grupo pipeline (feito)** — código NOVO **`asset.unsupportedFormat`** (aviso; `types.ts`, `config.ts`,
  `assets.ts`): o objeto (imagem, mídia, pôster) ou a ação ("Tocar som…", "Trocar imagem…") que cita um asset que
  EXISTE mas que o navegador não mostra/toca (`kind: 'other'` — WMF/EMF, WMV, MIDI…), onde ele está GRAVADO (o slide
  cru e o layout), no objeto. As frases são as do formato (`webFormatIssue`/`webActionIssue`); o build não publica o
  arquivo e a versão publicada tira a referência (`cli/src/unpublishable.ts`). Antes o aviso vinha da INTEGRIDADE do
  formato (contorno do 1º conserto — "Outros avisos do projeto" no painel). Frase do painel:
  `editor/src/verify/findings.ts` (grupo "Imagens, sons ou vídeos que o navegador não mostra").
- **Testes:** NOVO `test/w19-close.test.ts` (4); `test/verify.test.ts` ("cobrem CADA código": o caso novo). A/B (troca de trecho — a
  emissão desligada, fonte restaurada igual por sha256; `local/.cache/w19/CLOSE/ab/ab2.json`): **4 de 14** vermelhos
  (o "cada código"; 2 de 4 do `w19-close` — os outros 2 são controles —; e o 1º do
  `editor/test/w19-close-verify.test.ts`).
  **Os 3 jogos** (verificador da CLI, só leitura): 0 asset `other` → **0 achado novo** (`docs/CONTRATO_MUDANCAS.md`,
  "W19 — fechamento").
- **Adiado (era opcional):** o aviso `chapter.endsAtTitle` pedido pelo grupo editor ("Pedidos da W19 — fechamento").

## F8.16 — avisos novos do Verificar (onda 2a da F8; 26/10/2026)

Dono: `packages/verify/src/**`, as entradas dos códigos novos em `editor/src/verify/findings.ts`,
`verify/test/f8-*.ts`, `editor/test/f8-findings.test.ts` (PLANO_F8 §3 e "F8.16").

### O que entrou (tudo aditivo; nenhum código antigo muda de frase nem de severidade)

10 códigos novos em `VerifyCode`/`VERIFY_CODES` (`types.ts`, `config.ts`), em três arquivos novos, chamados uma vez
por `verifyProject` sobre o modelo, a análise do grafo e o índice de expressões que já existiam (nada é remontado):

| Código                  | Sev.                                  | Arquivo         | Regra (resumo)                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------- | ------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flow.inescapableLoop`  | aviso                                 | `f8-flow.ts`    | componente fortemente conexo alcançável (Tarjan iterativo) que, com "todo slide dele já visitado", não tem aresta de jogo para fora; a saída guardada por `visited(X)`/`here(X)` falso com X no ciclo não conta (lógica de 3 valores: `!`, `and`, `or`, literais); refinamento recursivo nos pedaços. Arestas da pausa e do HUD não são saída; regra do capítulo é. **Lado do Verificar do PE10** |
| `vn.inheritsUnreached`  | aviso                                 | `f8-flow.ts`    | slide alcançável cujo `inherits.from` não o alcança por nenhuma aresta (BFS com memória por pai)                                                                                                                                                                                                                                                                                                  |
| `asset.branchOnly`      | info                                  | `f8-flow.ts`    | tela cheia (imagem ≥ 90 % do palco) em que TODA ida passa por um item de `choices`: cada aresta de item vira um nó virtual; dominadores (Cooper–Harvey–Kennedy, arrays); cita a escolha mais próxima                                                                                                                                                                                              |
| `chapter.endsAtTitle`   | info                                  | `f8-flow.ts`    | capítulo de história (`kind ≠ launcher`) com próximo capítulo de história, cujo fim (`endShow` de jogo, não o menu) volta ao título pela regra do `lastChapterEnd` (`lastChapterEndOf`) e que não navega para outro capítulo — o pedido adiado da W19                                                                                                                                             |
| `asset.distorted`       | aviso (**info em projeto importado**) | `f8-content.ts` | proporção da caixa (na área de `stretchInsets`) ÷ a do arquivo recortado (`image.crop`) fora de ±2 % (`distortionTolerance`); por slide resolvido, agrupado pelo `collapse.ts`                                                                                                                                                                                                                    |
| `object.underDialogue`  | aviso                                 | `f8-content.ts` | slide com fala e layout: objeto do palco (folha, visível, não do layout, não tela cheia) com mais de 50 % da área sob a união das vagas `box`/`dialogue`                                                                                                                                                                                                                                          |
| `content.intensity`     | info                                  | `f8-content.ts` | por seção: tremores e flashes (`Effect.intensity`), minutos estimados (15 caracteres/s, mínimo 1,5 s por slide, `afterMs`), por minuto, e os slides com tela cheia visível                                                                                                                                                                                                                        |
| `content.sensitive`     | info (+ **aviso** do mesmo código)    | `f8-content.ts` | cada imagem com `sensitive` (com/sem `alt`); um aviso sem slide quando há imagem marcada e nenhuma `player.options[].role === 'sensitive'`                                                                                                                                                                                                                                                        |
| `expr.passageOutside`   | aviso                                 | `f8-expr.ts`    | nos lugares de SLIDE: `here`/`times`/`chosen` com slide literal de outra seção; identificador livre que é variável `scope: 'section'` de outra seção                                                                                                                                                                                                                                              |
| `expr.exclusiveVisited` | info                                  | `f8-expr.ts`    | condições de um slide que testam 2 ou mais destinos (os `goto` dos itens) do MESMO menu por `visited`/`here` sem nenhuma condição que cite dois deles juntos                                                                                                                                                                                                                                      |

`VERIFY_CONFIG` ganhou `distortionTolerance`, `underDialogueFraction`, `fullscreenMinArea`, `readingCharsPerSecond`,
`minSlideMs`. Exportados de `f8-flow.ts` (uso interno): `stronglyConnected`, `stageRect`, `isFullscreenImage`,
`fullscreenAssets`. O barril (`src/index.ts`) NÃO mudou.

Painel do editor (`editor/src/verify/findings.ts`, só os códigos novos): 10 entradas em `FINDING_TEXT` (título e ajuda,
um grupo cada, antes de "Links Próximo/Anterior") e um `case` em `friendlyMessage` que devolve a frase do verificador
com a 1ª maiúscula (ela já é pt-BR e cita o caso).

### Pronto quando — medido

- **Positivo e negativo SINTÉTICOS por código:** `test/f8-codes.test.ts` (23 testes; projetos em `test/f8-build.ts`).
  O positivo do laço é o exemplo do PE10 **na forma que o compilador gerava em e0496b9**, conferida compilando o
  exemplo com o `@vnbobo/screenplay` de e0496b9 (extraído por `git archive` para o cache privado da tarefa): a caixa
  do 1º ramo leva ao destino da 1ª opção, que (`if visited(<destino>)`) volta ao 1º ramo. Compilados por esse
  compilador, o exemplo do plano e a variante sem slide antes do `#menu` dão **1 `flow.inescapableLoop` cada**; o
  roteiro corrigido (o ramo leva ao menu) e o laço com saída por contador (`n < 3`) dão 0.
- **Os 3 jogos importados** (`local/projects`, só leitura; verificador de e0496b9 × o novo, no mesmo processo):

  | Projeto  | Achados antes → depois | Erros | Diferença por código                                  |
  | -------- | ---------------------- | ----- | ----------------------------------------------------- |
  | subteste | 721 → 3.187            | 0 → 0 | `asset.distorted` 0 → 2.466 (info: projeto importado) |
  | salve    | 606 → 614              | 0 → 0 | `asset.branchOnly` 0 → 8 (info)                       |
  | jantar   | 175 → 784              | 0 → 0 | `asset.distorted` 0 → 609 (info: projeto importado)   |

  Nenhum outro código mudou (nenhum laço sem saída, herança, passagem, eco, intensidade, sensível nem fim no título
  nos três). **0 erro novo.**

- **Projeto sintético de 10 mil falas** (o `generateScreenplay()` padrão de e0496b9: 10.366 caixas, 150 seções, 0
  erro de compilação): achados `{}` → `{ chapter.endsAtTitle: 14 }` (os 15 capítulos do gerador não se ligam).
  **Tempo** (máquina com as outras 9 tarefas rodando; o relógio de parede oscilou de 1,1 s a 4,7 s por rodada): CPU
  (`process.cpuUsage`, mediana de 15 rodadas intercaladas antigo × novo, 2 execuções) **1,00× e 1,10×** (meta ≤
  1,15×); as 10 checagens isoladas somam **≈ 150 ms** contra ≈ 1,8 s do verificador (≈ 8 %): laço 23–31 ms, herança
  15–19, ramos 40–47, fim 9–16, caixa de fala 19–22, intensidade 8–12, expressões 8–13, proporção e sensível ≤ 1.
  Antes de otimizar, ramos 155 ms e caixa de fala 79 ms (`Map` de texto nos dominadores e `worldBounds` em todo
  objeto); agora arrays numerados e a caixa pela soma das posições quando não há rotação.
- **Painel do editor:** `editor/test/f8-findings.test.ts` (3): cada código novo vira um grupo com o título e a ajuda
  dele e itens com a frase do caso (não a geral); títulos únicos; o laço é aviso e a intensidade é info.
- **Parte `app` do portátil:** build de produção do editor (`vite build` numa pasta temporária, sem tocar no `dist`):
  parte `web` (deflate 6, sem `.map`, a conta do `F7-U1-update.ts`) **1.838.430 B** contra 1.822.557 B do `dist`
  remontado na abertura da onda 2 (**+15.873 B**, um teto: inclui o trabalho das outras tarefas desde então); o
  verificador minificado foi de 95.929 para 113.245 B (+17,3 KB antes da compressão). Com a parte app de 2.485.679 B
  da W19, fica em ≈ 2,5 MB — dentro da meta de 3 MB.
- **Editor inteiro** (`vitest --project editor`, com as outras tarefas rodando): 241 arquivos, 2.674 de 2.687 verdes na
  1ª rodada; os 8 `compact-*-real` (achados novos ao compactar jogos importados) consertados pela decisão 6 e verdes
  na repetição, com `publish-route`, `art-swap-real`, `code-pure` e `thumbnail-blocks` (carga); os do lançador
  (`launcher-medir`, novo da F8.02, e `launcher-updatable`) abrem Edge/servidor e não passam pelo verificador.
- Portão `npm run gate -- verify --paths packages/verify/src packages/verify/test packages/verify/CONTRACT.md`: 21
  arquivos, 293 testes verdes (2 pulados de sempre), Prettier ok (uma rodada intermediária caiu no limite de 5 s do
  `w19-close` com a máquina carregada; sozinho 4/4 duas vezes e o portão seguinte verde).

### Decisões (com motivo)

1. **`asset.distorted` é info em projeto importado** (`Project.import`): a imagem esticada é a do PowerPoint original e
   a fidelidade pede que fique igual; 2.466 avisos que o autor não deve "corrigir" seriam ruído no painel. Em projeto
   do editor ou do roteiro, aviso (o plano).
2. **Achados de objeto por slide RESOLVIDO** (proporção, sensível, caixa de fala), como o resto do verificador: o
   `collapse.ts` agrupa os herdados (`alsoIn`) e o teste de propriedade vinculado × copiado continua valendo.
3. **"Tamanhos de texto 1,0 e 1,5"**: o render não aumenta a caixa (o `fitSpeech` encolhe o texto dentro do
   retângulo), então a área da caixa é a mesma nos dois — uma conta só, dita na mensagem e no `VERIFY_CONFIG`.
4. **Laço:** só as guardas que dá para decidir com "o ciclo foi visitado" podam saídas (`visited`/`here` com literal);
   condição de variável, `times`, `chosen`, `random` = a saída pode valer (sem falso positivo em laço com contador).
5. **Passagem:** só lugares de slide (as Regras do Capítulo e as cópias do projeto rodam em vários slides).
6. **`object.underDialogue` e `vn.inheritsUnreached` não rodam em projeto importado**: lá a caixa e a herança vêm do
   "Compactar em layout" do editor, que vincula slides IGUAIS (o resolvido é o copiado do original) — o teste do
   editor `compact-real`/`compact-detect-real` ("compactar não cria achado") acusou 75 e 15 achados novos nos jogos
   importados compactados antes desta regra; depois, verdes.
7. **Tela cheia** = imagem que cobre 90 % do palco ou mais (`fullscreenMinArea`), não o fundo do slide (fundo de ramo
   seria ruído).

### Desvios do contrato

- **Testes antigos do pacote que prendem o catálogo ou contagens** (não são `f8-*`, mas sem o ajuste o portão do
  pacote fica vermelho — o caso do risco 12 do PLANO_F8, aqui no próprio verify): `verify.test.ts` ("cada código do
  catálogo": + os projetos de `f8-build.ts`), `f5-rules.test.ts` (a lista de severidades `vn.*`: +
  `vn.inheritsUnreached`), `flow.test.ts` (fixture `minimal`: + 1 `asset.distorted` VERDADEIRO — o Logo 4×4 recortado
  em 3×4 numa caixa quadrada), `f5-property.test.ts` e `f5-perf.test.ts` (vinculado × copiado: `object.underDialogue`
  só existe com a caixa do layout, que o copiado não tem; no `f5-perf`, que compara CONTAGENS, `asset.distorted` sai
  agrupado no vinculado e um por slide no copiado — a igualdade achado a achado continua no `f5-property`). Mudanças
  de 1 a 7 linhas, com comentário `F8.16`.
- `editor/src/verify/findings.ts`: além das entradas de `FINDING_TEXT`, um `case` em `friendlyMessage` só com os
  códigos novos (sem ele o painel mostraria só o título em cada item).

### Pendências

- A 03a-fix (PE10) corrige o compilador; o aviso continua valendo para projetos feitos à mão e roteiros antigos.
- `content.intensity` usa uma estimativa de leitura fixa (15 caracteres/s); com a velocidade do jogador (F8.07) dá
  para refinar.

### Pedidos

- Ao arquiteto: registrar no `docs/CONTRATO_MUDANCAS.md` os ajustes de testes antigos acima (desvio) e o `case` no
  `friendlyMessage`.
