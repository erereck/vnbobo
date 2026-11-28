# @vnbobo/importer — contrato

**Responsabilidade:** converter `.pptx/.pptm/.ppsm` (somente leitura) num projeto `novelo/1` válido +
relatório. Node agora; desenhado para rodar num Web Worker no editor (F7): o núcleo não usa `fs` fora
de `pkg/zip.ts` (`fileByteSource`) e `import.ts` (`writeProject`).

**Estado (fim da onda 1, 12/10/2026): FEITO.** Infraestrutura do arquiteto: `pkg/zip.ts` (ZIP com acesso
aleatório; ep3 real: 272 slides em ~0,4 s), `pkg/xml.ts` (saxes + árvore com namespaces por URI,
`mc:AlternateContent`, `serializeXml`/`xmlHash` canônicos), `context.ts` (com `defer` para passos de projeto;
`FontCollector.has` desde o fim da onda 1), `test/support/context.ts` (registro REAL de assets —
`createAssetRegistry` — no `fakeImportContext`), barril `src/index.ts`. T02–T05 entregaram (seções abaixo),
cada um com duas rodadas de correção de revisão adversarial; 15 arquivos / 314 testes, inclusive os dos
originais (`skipIf`). Decisões do arquiteto sobre os pedidos: `docs/CONTRATO_MUDANCAS.md`.

**Integração de ponta a ponta (12/10/2026, integrador do importador): FEITA** — os 3 jogos do catálogo (6 originais)
importam com `importProject` real e GRAVAM `local/projects/<id>/` válido (0 erros, 0 avisos de integridade), com as
contagens = censo; ver a seção "Integração" abaixo e `local/projects/IMPORT_STATUS.md` (privado).

Cada agente edita só a SUA seção (T02–T05) deste arquivo, inclusive a lista de "Pedidos" dela. (Na integração do fim
da onda 1 o integrador foi dono de todo `packages/importer/**`; as notas dele estão marcadas "integrador" em cada seção.)

## Módulos e donos

| Módulo                                                                                                  | Dono       | Função principal                                                                                                                     |
| ------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `pkg/zip.ts`, `pkg/xml.ts`, `context.ts`, `index.ts`, `test/support/**`, `test/{infra,support}.test.ts` | arquiteto  | infraestrutura e contrato interno                                                                                                    |
| `pkg/package.ts`                                                                                        | T02 CORE   | `openPackage` → `OoxmlPackage` (partes, rels, `PresentationInfo`)                                                                    |
| `theme/`                                                                                                | T02 CORE   | `readTheme`, `resolveColor`, `resolveThemeFont`                                                                                      |
| `shapes/`                                                                                               | T02 CORE   | `convertShapeTree`, `convertFill`, `convertBackground` (+ linhas, efeitos, imagens, grupos, mídia, controles)                        |
| `media/`                                                                                                | T02 CORE   | `createAssetRegistry` (SHA-256 → AssetId, `sniff`, dedupe, `displayMax`, `dpi`)                                                      |
| `import.ts`                                                                                             | T02 CORE   | `importProject`, `convertSlide`, `writeProject`                                                                                      |
| `text/`                                                                                                 | T03 TEXT   | `convertTextBody`, `plainText`                                                                                                       |
| `timing/`                                                                                               | T04 TIMING | `convertTiming`, `convertTransition`                                                                                                 |
| `actions/`                                                                                              | T05 LOGIC  | `convertHyperlink`, `applyMacroRules`, `expandTemplate`, `applyShapeRules`, `extractMusicZones`                                      |
| `vba/`                                                                                                  | T05 LOGIC  | `readVbaProject`, `decompressOvba`, `listProcedures`                                                                                 |
| `report/`                                                                                               | T05 LOGIC  | `buildReport`, `renderReportHtml`                                                                                                    |
| `patches.ts`                                                                                            | T05 LOGIC  | `applyPatches`                                                                                                                       |
| `profiles/*.json`                                                                                       | T05 LOGIC  | perfis `subteste`, `salve`, `generic` (dados)                                                                                        |
| `roles/` (F5, W9)                                                                                       | I01        | `markTextRoles`, `planTextRoles`, `textRoleParams` (papéis de fala pelos perfis), `guardRolePatches` (patches do editor "com papel") |

Testes por dono: `test/core-*.test.ts` (T02), `test/text-*.test.ts` (T03), `test/timing-*.test.ts`
(T04), `test/logic-*.test.ts` (T05).

## Fluxo (ordem normativa)

`convertSlide` (por slide):

1. `convertShapeTree(spTree)` — cada shape: geometria, pintura, efeitos, imagem/mídia/controle; texto via
   `convertTextBody`; ações via `convertHyperlink` (clique e hover; trechos de texto também).
2. `convertBackground`.
3. `convertTiming` (com mapa `spid → ObjectId`) → timeline + info de mídia (mesclada nos `MediaObject`).
4. `convertTransition` → `transition` + `advance`.
5. `applyShapeRules(slide, profile.shapes)` → remoções, tipo, entrada, módulos, desafios, escolhas, `ui`.

`importProject` (projeto; ordem REAL, também no comentário de `ImportContext.defer`): todos os slides de
todos os capítulos → **passos agendados** (`ctx.deferred`, na ordem; um passo pode agendar outro) → passo
de lógica do T05 (`runLogicProjectPasses`: parâmetros do perfil, zonas de música + faixas, tabelas `.lab`

- variáveis) → módulos usados → fontes substitutas → rascunhos (privacidade) →
  `applyPatches(…, { tables })` (antes, `guardRolePatches` — F5, I01) → **papéis de fala** (`markTextRoles`, passo 5b — F5,
  I01: `text.role` `dialogue`/`speaker` pelos perfis e pela reserva do "semelhante") → poda de assets → `checkProjectIntegrity` (AVISOS → relatório como
  `project.integrity`) → `buildReport` → validação (`validateProject` + `validateSectionFile` + erros de
  integridade) → `writeProject` (`serializeDocument`; data só em `import/report.json`).
  `ImportOptions.only`: capítulo ausente não é importado; referências a slides/objetos/capítulos deixados de
  fora viram `project.integrity` (não erro); rascunhos não são removidos.

## Regras gerais

- **Somente leitura** nos originais (`fileByteSource` abre com `'r'`). Nada é gravado fora de `outDir`.
- Nada descartado em silêncio: aviso com código (`WARNING_CODES`), `unsupported`, `UnresolvedRef` ou
  XML em `origin.raw` (`serializeXml`, nunca com caminhos).
- IDs: `slideId(chapter, sldId)`, `ctx.objectId(shapeId)` (opacos depois de criados); `$slide(N)` =
  posição 1-based contando ocultos, no arquivo do capítulo (`FileContext.slideIdByIndex`). Identidades
  atribuídas pelo importador: `<capítulo>:<nome>` (ex. `ep1:A12`).
- Cores resolvidas; estilos de texto efetivos; `grpFill` resolvido (não sólido → `fill.groupGradient`);
  chOff/chExt resolvidos (FORMATO §2.2).
- Edições que atravessam slides/capítulos: SEMPRE via `ctx.defer(label, pass)`, nunca guardando estado
  global entre chamadas de `convertSlide`.
- Privacidade: alt text com caminho local removido (`privacy.altText`); ocultos inalcançáveis fora
  (salvo `keepDrafts`); `origin.file` sem caminho.
- O projeto gravado SEMPRE passa em `validateProject` + `validateSectionFile` + `checkProjectIntegrity`.
- Referência de comportamento: `local/prototipo/pptx2web.py` (convertido os 4.340 slides sem erro) —
  EXCETO a semântica do `$` nas fórmulas (o player do protótipo errava; FORMATO §7.2).

## Armadilhas conhecidas (com teste esperado)

| #   | Armadilha                                                                                                                                                                                                                                   | Regra                                                                                                | Teste           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------- |
| 1   | `a:audioFile r:link` aponta para rel `Target="NULL" TargetMode="External"`, mas os bytes vêm de `p14:media r:embed` (launcher s1, ep1 s3/s11/s61, ep3 s120, JANTAR s810) — a linha "audio EXTERNAL" do censo é falso positivo               | usar o `p14:media r:embed`; só é `media.external` se não houver mídia embutida                       | T02 `core-*`    |
| 2   | caminhos de movimento com expoente (`M 1.66667E-6 7.40741E-7 L …`; 133 letras `E` em 60 caminhos)                                                                                                                                           | remover SÓ o `E` final ISOLADO (fim de caminho), nunca o de expoente                                 | T04 `timing-*`  |
| 3   | fórmulas `strVal` com ponto inicial (`ppt_w+.3` ×41, `#ppt_y+.1`)                                                                                                                                                                           | o lexer já aceita (teste em `format/test/rules.test.ts`); preservar a string                         | T04 `timing-*`  |
| 4   | `ppaction://media` + gatilho de `interactiveSeq` no MESMO objeto (launcher s1, ep2 s748, Salve s1/s2)                                                                                                                                       | descartar o `ppaction://media` (`anim.triggerMediaDropped`)                                          | T05 `logic-*`   |
| 5   | `showPr loop="1"` em TODOS os arquivos (forçado pelo quiosque)                                                                                                                                                                              | `Chapter.onEnd` vem do parâmetro `onEnd` do perfil, não do XML                                       | T02/T05         |
| 6   | `custGeom` sem `path w/h`                                                                                                                                                                                                                   | gravar o tamanho da caixa em EMU (nunca 0) — já feito por `evaluateCustomGeometry` (T01)             | T01 `geometry`  |
| 7   | contorno ESBOÇADO (Office 2021+): `a:ln/a:extLst/ask:lineSketchStyleProps` guarda o `a:prstGeom` ORIGINAL (rect 178, ellipse 54, horizontalScroll 2 nos jogos); a geometria desenhada é o `custGeom` multi-caminho filho DIRETO de `p:spPr` | geometria = só o `prstGeom`/`custGeom` filho direto de `p:spPr`; ignorar o de `lineSketchStyleProps` | T01 `real-data` |

## Parâmetros de perfil com consumidor (`MacroRuleProfile.params`)

| Chave                    | Forma                                                                   | Consumidor             | Efeito                                                                                            |
| ------------------------ | ----------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------- |
| `pauseSlideByChapter`    | `{ capítulo: nº do slide }`                                             | T05 (passo de projeto) | `Chapter.pauseSlide`                                                                              |
| `gameOverSlideByChapter` | `{ capítulo: nº }`                                                      | T05                    | `kind: 'system'` no slide (sem autosave)                                                          |
| `chapterKind`            | `{ capítulo: 'launcher' \| 'story' }`                                   | T02                    | `Chapter.kind`                                                                                    |
| `onEnd`                  | `{ capítulo \| '*': 'endShow' \| 'loop' }`                              | T02                    | `Chapter.onEnd`                                                                                   |
| `textRoles` (F5, W9)     | `{ rules: [{ id, role, name?, box?, font?, projects?… }] }` (seção I01) | I01 (passo 5b)         | `text.role` `dialogue`/`speaker` nas caixas de fala; regra com `projects` só vale naquele projeto |

## Tratadores embutidos (`MacroRule.handler`)

Documente aqui cada um ao implementar (T05): nome, formato do nome do shape, ações geradas.

| Handler             | Shape                                        | Gera                                                                                                                                                                                                               |
| ------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `assassinar`        | `Shape.Destino.SlideA.SlideB…`               | `ctx.defer`: `identity = <capítulo>:<Shape>` no objeto de NÍVEL DE CIMA com aquele nome nos slides A, B…; no clique: `hide [{ identity }]` + `goto Destino`. Slide inexistente → `unsupported` + `action.deadLink` |
| `checarSeMorreu`    | `SeMorto.Shape.SeVivo`                       | `if !visible("<capítulo>:<Shape>") then goto SeMorto else goto SeVivo`; o `Shape` do slide atual recebe a identidade (via `defer`)                                                                                 |
| `passarDlgSemGrupo` | seta `PassarDlg` FORA de grupo (ep1 771–858) | o VBA lia `ParentGroup` e dava erro: usa o destino da peça irmã `PassarSld` (`Next` → `next`, `Previous` → `prev`, número → `goto`) + `action.badParameter` (DECISOES #10)                                         |
| `nomeInvalido`      | `PassarSld`/`PassarSldPC` em "Imagem N"…     | sem ações + `action.badParameter` (o `CLng(nome)` do original dava erro de tipo: clique sem efeito); o objeto fica                                                                                                 |

## Integração — ponta a ponta (integrador do importador, fim da onda 1)

**Estado (12/10/2026): FEITA.** Os 6 originais (3 jogos do catálogo `local/games.json`, SOMENTE LEITURA) importam
com o `importProject` REAL — perfil embutido, `dataDir`, patches privados de `local/projects/<id>/patches` — e são
GRAVADOS em `local/projects/<id>/` (`subteste`: menu/ep1/ep2/ep3; `salve`; `jantar`: cap1). O gravado, relido do
disco, passa em `validateProject` + `validateSectionFile` + `checkProjectIntegrity` (**0 erros, 0 avisos**) +
`validateImportReport`; todos os assets citados existem; nenhum caminho local nem caminho dos originais/`Data`; o
verificador de fluxo (`@vnbobo/verify`) dá **0 erros** nos 3. Tabela completa por capítulo (medido × censo):
`local/projects/IMPORT_STATUS.md` (privado; gerada por `local/.cache/integ/{import-all,status}.ts`).

**Orquestrador:** sem tolerância a `NotImplementedError` (retirada pelo T02 ao integrar; conferido: 0 ocorrências em
`src/`). Liga tudo: shapes → texto → hyperlinks/ações → timing + transição (+ som) → regras de shape → poda da timeline
(por slide); passos `defer` → lógica do T05 (perfil, zonas de música + faixas de `Data/Musicas`, tabelas `.lab` +
variáveis) → módulos → fontes substitutas → rascunhos → patches → poda de assets → integridade → relatório →
validação → gravação (`project.json`, seções, `assets/`, `data/`, `import/report.{json,html}`, `import/vba/`).

**Medido (projeto final; código desta integração; máquina compartilhada):**

| capítulo | slides (rascunhos) | objetos final (+ removidos c/ aviso + de rascunhos) = conversão | caracteres final + removidos = censo | efeitos (= censo¹) | transições = censo  | macros resolvidas (critério) | links mortos relatados |
| -------- | ------------------ | --------------------------------------------------------------- | ------------------------------------ | ------------------ | ------------------- | ---------------------------- | ---------------------- |
| menu     | 5 (0)              | 59 (+2)                                                         | 600 + 3 = 603                        | 52                 | sim                 | 10/10                        | 0                      |
| ep1      | 1 071 (0)          | 12 034 (+255)                                                   | 67 734 + 826 = 68 560                | 1 115 + 1 = 1 116  | sim                 | 1 494/1 779 (≥ 1 494)        | 58                     |
| ep2      | 1 125 (0)          | 14 912 (+58)                                                    | 49 399 + 353 = 49 752                | 1 059              | sim                 | 1 569/1 667 (≥ 1 559)        | 16                     |
| ep3      | 272 (0)            | 3 984 (+2)                                                      | 11 658 = 11 658                      | 190                | sim                 | 474/492 (≥ 474)              | 0                      |
| salve    | 820 (1)            | 6 608 (+982 +7)                                                 | 46 093 + 8 814 = 54 907              | 1 723              | sim (− 1 rascunho)  | sem macros                   | 0                      |
| cap1     | 1 042 (4)          | 10 284 (+1 +57)                                                 | 49 281 + 135 = 49 416                | 79 + 1 rasc. = 80  | sim (− 4 rascunhos) | 8/8                          | 0                      |

¹ Com os 2 `p:timing` do ep2 em `mc:AlternateContent` (VERIFICACAO §5). Também = censo: slides/ocultos/seções,
sp/pic/grpSp/cxnSp (conversão do CORE; projeto = conversão − removidos, cada um com `cleanup.removed` POR OBJETO, −
rascunhos com `privacy.draftDropped`; 0 sumidos sem aviso, 0 a mais), trechos, comportamentos por tipo, typewriters
(`iterate`), `advClick=0`, `advTm`, `interactiveSeq`, cliques/hovers com macro (10/1 723+56/1 651+16/492/0/8, 100 %
classificados, 0 `action.macroUnresolved`). Patches: SUB 10/10 e Salve 2/2 aplicados. Tempos de `importProject` com
gravação, sem conversão de mídia (3 execuções, máquina compartilhada): SUB 22,7–28,3 s (4 capítulos, 2 473 slides;
critério < 2 min), Salve 4,0–7,3 s, JANTAR 4,5–7,0 s; o verificador de fluxo no gravado: 1,5 s / 0,3 s / 0,4 s.
Pasta gravada: SUB 617 MB (786 assets), Salve 66 MB (108), JANTAR 156 MB (444).

**Adoções do fim da onda 1** (códigos/campos que o arquiteto criou e deixou para os donos — PLANO_F0 §3; feitas aqui,
sem mudança de formato nem de barril):

- T04 — `anim.approx` (aproximação sem campo: filhos de `p:cTn`, condição de início por evento, `accumulate`,
  `p:progress`, `p14:*`/`repeatDur`, mídia com `repeatCount`) e `anim.targetMissing` (efeito, comportamento, gatilho de
  sequência interativa, nó de mídia ou `bldP` com `spid` que não existe) no lugar de `anim.behaviorUnsupported`, que
  fica para o que não tem conversão (comportamento/nó desconhecido, alvo que não é forma, `tmFilter`/`iterate`
  inválidos). O `data` (`approx`, `dropped`, `spid`…) foi mantido. Nos jogos: os 9 `p14:bounceEnd` do ep2 → `anim.approx`.
- T05 — `data.file`/`data.ignored` (`DATA_PARSE`/`DATA_IGNORED` em `actions/data.ts`): os 7 saves do jogador em `Data/`
  do SUB → `data.ignored` (`cleanup.removed` do SUB: 324 → 317, só shapes/animações).
- T02 — `fill.backgroundApprox` no `useBgFill` aproximado (forma/grupo girado ou espelhado; 0 casos nos jogos).
- T03 — `origin.rasterCandidate`: o CORE grava o `TextConversion.raster` (`shapes.ts`, `textOf`/`finish`) e o texto não
  põe mais `raster:<motivo>` em `lost`. Nos jogos: SUB `text3d` 189, `decorativeFont` 22, `symbolFont` 2; JANTAR
  `decorativeFont` 31; 0 `raster:` em `lost`.

**Testes:** `test/integration-real.test.ts` (novo, `skipIf` sem o catálogo/originais; ~90 s): por jogo, `importProject`
real (`write: false`) → válido DEPOIS da serialização canônica (+ 0 avisos de integridade, relatório válido, patches
todos aplicados, VBA de cada capítulo), = censo por capítulo (tabela acima, inclusive critério de macros em contagem e
links mortos), reconciliado com a conversão do CORE (objetos, caracteres/trechos, efeitos, transições, avanço),
privado (projeto, seções, `report.json` e `report.html`), SUB < 2 min; e, se `local/projects/<id>/` já foi gravado, o
que está no disco valida (assets presentes, `report.html`). Conferido por MUTAÇÃO (3 quebras temporárias, desfeitas:
sem o `cleanup.removed` de imagens removidas, sem um `privacy.draftDropped`, alt text com caminho local mantido → o
teste falha nas 3). Atualizados para as adoções: `timing-convert`, `timing-real`, `text-body`, `logic-project`,
`core-shapes` (+1 teste: `origin.rasterCandidate`).

**Decisões (com motivo):**

- O relatório HTML é `import/report.html` (FORMATO §4, ARQUITETURA §4.6) — o nome que o `writeProject` grava e que a
  CLI (T11) e o editor leem —, não `relatorio.html` (nome da tarefa da integração): um só nome normativo.
- Critério de macros em CONTAGEM (a categoria (a) da viabilidade: ep1 1 494, ep2 1 559, ep3 474), não em % arredondado:
  ep1 = 1 494/1 779 = 83,98 % é o MESMO número que a análise chama de "84,0 %".
- `sp3d` de FORMA não virou `rasterCandidate: 'shape3d'` (só os candidatos do texto): 2 686 avisos `effect.3d`, muitos
  só material/luz sem volume — decidir junto com a ferramenta de rasterização (F1).
- 9 `flow.inertNav` do ep1 (botões `PassarSld` na fala, com a trava `Dial`) mantidos inertes: o VBA do original também
  os ignorava com a fala na tela (`params.advanceLock`); marcar `ui` mudaria o jogo → pergunta ao Erick.

**Pendências:** legenda do `Label` ActiveX (OLE); `p14:bounceEnd` sem campo (9 `anim.approx`); 37 inalcançáveis
VISÍVEIS do SUB (labirinto do ep1 819–838 trocado por desafio; entrada do labirinto do ep2 496–512 sem link) e os 9
`flow.inertNav` — decisões de perfil com o Erick; `shape3d` como candidato a imagem pronta (F1).

**Pedidos:**

1. **T11 (CLI, via arquiteto)** — `vnbobo import <id>` = o caminho desta integração: `loadBuiltinProfile(game.profile)`
   (ou perfil de arquivo), `dataDir` do catálogo, `local/projects/<id>/patches/*.json` validados (`validatePatchFile`),
   `write: true` em `local/projects/<id>/`; referência executável: `local/.cache/integ/import-all.ts` (privado).
2. **Arquiteto (registro)** — anotar em `docs/CONTRATO_MUDANCAS.md`/PLANO_F0 §3 que as adoções de T02/T03/T04/T05
   estão feitas (nenhuma mudança de formato ou barril) e que `local/projects/<id>/` existe: os testes que leem projetos
   gravados (render, verificador, runtime parte 2) passam a rodar no `npm test`.

## T02 — CORE

**Pronto quando / testes:** PLANO_F0 T02 e os `it.todo` de `test/core-import.test.ts`. Inclui `p:pic`
com preenchimento próprio (`ImageObject.fill`) e `fillRect` (`stretchInsets`), ladrilho em pt com DPI,
`scene3d` + `sp3d` em `origin.raw`, seções sintéticas (`SYNTHETIC_SECTION_SLIDES`), execução dos passos
`defer`, armadilhas 1, 5 e 6.

**Atualização da T13 (13/10/2026, integração da F0):** `theme/theme.ts` — `satMod`/`satOff` NÃO limitam mais a
saturação a 1 antes de voltar para RGB (o corte fica nos canais), como o PowerPoint: Pedido 10 do T06 (ajuste por
pixel nos duotons: `accent2` tint 45 % satMod 400 % = `#FFAB7C`, não `#FFCEBE`; `accent4` shade 45 % satMod 135 % =
`#D29500`). Teste em `core-theme.test.ts`. Os 3 jogos foram reimportados (102 slides com duotom mudam de cor; no
build, 11 variantes reassadas).

**Estado (12/10/2026): FEITO + 2 rodadas de CORREÇÃO de revisão adversarial** (rodada 2: 2 maiores + 8 menores;
rodada 3: 1 maior + 6 menores — todos aplicados, ver as tabelas abaixo). Portão da tarefa (rodada 3): **VERDE** — typecheck; `vitest --project importer` 15 arquivos / 314 testes (250 s com a máquina compartilhada); prettier dos caminhos do T02.
Testes do T02: `core-theme.test.ts` (tema, cores, registro/cabeçalhos), `core-shapes.test.ts` (árvore de shapes com
`mc:AlternateContent`, grupos aninhados e sem `chOff/chExt`, pintura, imagens, mídia, controles, fundo, estilos do
tema com imagem, `useBgFill`, espaços reservados, pacote reaberto sob dois contextos), `core-import.test.ts` (pacote
OPC, orquestração, gravação, guarda do `outDir`, seções repetidas, `only`, anotações, poda de assets, rascunhos + 3
testes com os originais via `skipIf`) — 64 testes, nenhum pulado com o catálogo presente.

**Correções da revisão (rodada 3):**

| Item (severidade)                                                                                                           | Verificado                                                                                                                                                                                                                                         | Correção                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `p:sp useBgFill="1"` ignorado: saía o `fillRef` do estilo (`#4472C4`) sem aviso (maior; também pedido do T08 via arquiteto) | CONFIRMADO: 83 no XML bruto (ep1 55, ep2 18, ep3 10; 0 no menu/Salve/JANTAR), todos `p:sp` de topo, sem rotação, sem preenchimento no `spPr`, com `p:style fillRef idx=1`; o fundo dos 83 slides é imagem esticada (ep3 com `fillRect t/b = −6 %`) | `convertSp`: `useBgFill` vence `spPr` e `fillRef` → `backgroundInBox(fundo do slide, caixa da forma NO SLIDE, palco)` (`paint.ts`): imagem esticada → mesmo `ImageRef` com `stretchInsets` = retângulo da imagem no slide em frações da caixa (negativos; positivos onde a forma passa da borda do slide); ladrilho → mesma grade (offset = origem do 1º ladrilho no slide − posição da caixa, `align tl`); gradiente → `tileRect` do slide (`shape` → `rect`); sólido/nenhum/padrão copiados; `rotateWithShape: false`. A posição no slide de filhos de grupo vem do `ChildSpace` (`slideX/slideY`, soma das caixas dos grupos); forma ou grupo girado/espelhado → `effect.unsupported` + `lost: useBgFill` (aproximado; 0 casos). Vínculo guardado em `origin.raw['p:sp@useBgFill']`. Medido: os 83 = tipo/asset do fundo, 0 aproximados, 0 sólidos; render no Edge (harness do T08) × PowerPoint: ep1 55 slides média **1,9 %** (pior 5,7 %; antes ~38 % em s16 e s520–539), ep2 15 slides 1,7 % (s693 **2,5 %**, antes 65 %), ep3 244–253 2,9 %. Testes: fundo esticado com `t/b −6 %` (topo, filho de grupo escalado, girada), ladrilho, gradiente, sólido; originais: 83 e "fill = fundo do slide" |
| Cache de mídia só por pacote (menor, latente)                                                                               | CONFIRMADO no código: o mesmo pacote sob um 2º `ImportContext` não registrava os bytes no registro novo (citações penduradas)                                                                                                                      | cache por REGISTRO de assets e pacote (`WeakMap<AssetRegistry, WeakMap<OoxmlPackage, …>>`); `warnMasterShapes` por coletor de avisos e pacote. Teste: o mesmo pacote em memória sob dois contextos (assets presentes e aviso de layout nos dois)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Herança de posição de espaço reservado (menor; 0 casos nos jogos)                                                           | CONFIRMADO: `type` ausente tratado como `body` (o padrão é `obj`), `idx` exigido também no mestre; `<p:ph idx="1"/>` sem xfrm no layout sumia                                                                                                      | layout: pelo `idx` (qualquer tipo), depois pelo tipo e pela classe; mestre: pela CLASSE do tipo (`title/ctrTitle` → título; `dt/ftr/sldNum/hdr/sldImg` pelo tipo; o resto → corpo). Sem posição em lugar nenhum: caixa do slide + aviso + `lost: ph.xfrm` (nunca descartado). Teste com os 4 casos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `p:grpSp` sem `chOff/chExt` (menor; 0 casos)                                                                                | CONFIRMADO (filhos deslocados pelo `off` do grupo)                                                                                                                                                                                                 | sem `chOff`: `chOff = off`; sem `chExt` (ou 0): `chExt = ext` (escala composta do pai mantida). Teste                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| CONTRACT desatualizado (menor)                                                                                              | CONFIRMADO                                                                                                                                                                                                                                         | integridade → `project.integrity` (pedido 5 atendido pelo arquiteto); pedido 1 do T05 marcado como atendido; números remedidos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Cabeçalho de imagem duplicado (menor)                                                                                       | CONFIRMADO (risco de divergência; 0 divergências medidas)                                                                                                                                                                                          | `probeImageHeader` virou um invólucro do `readImageHeader` de `@vnbobo/assets/sniff` (o leitor do build); o parser próprio saiu. Remedido nos 6: dimensões/ladrilhos/contagens iguais (92 ladrilhos, 41 BMP)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Critérios medidos sem regressão (menor)                                                                                     | CONFIRMADO                                                                                                                                                                                                                                         | o teste "perfil VAZIO" agora compara por capítulo com o censo: `ImageObject.fill`, ladrilhos (fundo + forma + trecho de texto), mídia, `useBgFill`, `image.wdpIgnored`, `image.disguisedFormat`, `effect.3d` (totais 54/92/31/83/2 628/41/2 686); o do ep3 gravado ficou EXATO (gravado ⊆ conversão do CORE, cada ausente com `cleanup.removed`, contagens = censo − removidos)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

**Correções da revisão (rodada 2):**

| Item (severidade)                                     | Verificado                                                                                                                                                      | Correção                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Escala de grupo ANINHADO em grupo escalado (maior)    | confirmado (ep1 slide 872, `ep1.s1141/13`: caixa 973,7 × 523,3 pt, filhos em 0..329,7 × 0..181,4 = 1/2,95 × 1/2,89, a escala do pai; agora 0..973,7 × 0..523,3) | `childSpaceOf(grpSp, pai)` compõe: `sx = ext.cx · pai.sx / chExt.cx` (idem y); `wEmu/hEmu`, linhas e fontes intocados. Os 45 grupos aninhados dos jogos agora têm união dos filhos = caixa (antes: os de pai escalado não). Teste com 3 níveis + `displayMax`                                                                                                                                                                                                                                                                                     |
| `outDir` dentro da pasta do original / `Data` (maior) | confirmado (cópia do launcher: `vnbobo-out` e `Data` aceitos)                                                                                                   | recusa `outDir` igual/DENTRO da pasta de qualquer original, que CONTENHA um original, ou igual/dentro/contendo `dataDir`; comparação por `path.relative` sobre caminhos CANÔNICOS (`realpath` do ancestral existente: junções/links para a pasta do jogo também são pegos; `..`, maiúsculas no Windows, outra unidade). Remedido: os dois casos recusados, nada criado                                                                                                                                                                            |
| `LOCAL_PATH_RE` pegava `https://` (menor)             | confirmado (9 dos 10 avisos do JANTAR eram URLs)                                                                                                                | letra de unidade e `/Users                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | /home`ANCORADOS;`hasLocalPath` único (alt text e anotações). URLs ficam como alt. JANTAR: 1 aviso (o caminho real) |
| Seções com nome repetido (menor)                      | confirmado (sintético)                                                                                                                                          | `SlideEntry.sectionIndex`; `buildChapter` agrupa pelo índice; slug por `uniqueSlug` (`parte`, `parte-2`)                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `p14:trim end` (menor)                                | confirmado: `end` = ms cortados do FIM                                                                                                                          | sem mudança de valor; semântica documentada (abaixo) + teste com `end < st`; pedido 4 (atendido)                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `blipFill` de estilo do tema (menor, latente)         | confirmado no código (os 6 temas só têm sólido/gradiente)                                                                                                       | `Theme.rels` (relações da parte do tema, lidas em `themeOf`), pré-carregadas em `preloadSlideMedia`; `themeRefFill` resolve o `r:embed` nelas (sem elas: `image.missing`, nunca a imagem do slide)                                                                                                                                                                                                                                                                                                                                                |
| Avisos da pré-visualização de controle (menor)        | confirmado (9 `image.vector` com o ID do `p:pic`)                                                                                                               | pré-visualização convertida com avisos retidos; reemitidos com o ID do CONTROLE; `image.*` descartados para `textInput`/`label` (imagem não usada); `raw`/`lost` da prévia fora da origem do controle. Agora: 0 `image.vector` nos 3 jogos                                                                                                                                                                                                                                                                                                        |
| Poda desligada com tabelas (menor)                    | confirmado (SUB: 43 sem referência de slide)                                                                                                                    | `pruneAssets(draft, tabelas)`: usa = slides + QUALQUER string = `AssetId` no resto do projeto e nas tabelas; só `setImage.assetExpr` desliga. SUB: 39 PNG citados pelas tabelas ficam, 4 WMF saem; 0 assets sem referência                                                                                                                                                                                                                                                                                                                        |
| Avisos de integridade descartados (menor)             | confirmado                                                                                                                                                      | integridade roda ANTES do relatório; os avisos vão para o relatório com o código próprio `project.integrity` (`warn`; criado pelo arquiteto a partir do pedido 5 — na rodada 2 saíam como `action.deadLink`/`action.badParameter`), com `data.path`, capítulo/slide/objeto; com `only`, a mensagem diz "referência fora da importação parcial". Achado extra: com `only`, `startChapter`/`newGame` para capítulo deixado de fora era ERRO ("capítulo inexistente") e a importação parcial do SUB (`only menu`) falhava — agora vira o mesmo aviso |
| Números do CONTRACT (menor)                           | confirmado                                                                                                                                                      | remedidos abaixo (assets do ep3 dependem do `dataDir`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

**Módulos** (barril inalterado; tudo sai por `export *`):

| Arquivo              | Conteúdo                                                                                                                                                                                                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pkg/package.ts`     | `openPackage` (somente leitura), `openPackageFromSource(ByteSource, nome)` (testes/Worker), `PackageError`, `baseName`. Ocultos lidos só do começo de cada slide; slides/anotações em cache LRU pequeno. `SlideEntry.sectionIndex` (seções com nome repetido)                          |
| `theme/theme.ts`     | `readTheme`, `resolveColor` (aceita também contêiner: `solidFill`, `fontRef`, `gs`…), `resolveThemeFont`, `applyColorMapOverride` (`p:clrMapOvr`), `themeFillStyle`, `presetColorHex` (lista ECMA completa). `Theme.rels?` = relações da parte do tema                                 |
| `media/media.ts`     | `createAssetRegistry(warnings, { keepBytes })`, `probeImageHeader(bytes)` (invólucro do `readImageHeader` de `@vnbobo/assets/sniff`: px, DPI de pHYs/JFIF/EXIF/BMP, alfa declarado, animação — puro, sem sharp, o MESMO leitor do build)                                               |
| `shapes/shapes.ts`   | `convertShapeTree`, `convertFill`, `convertBackground` (+`convertBackgroundOrigin` com o `raw`), `convertControls` (ActiveX), `preloadSlideMedia`, `warnMasterShapes`, `controlVariableName`, `hasLocalPath`                                                                           |
| `shapes/paint.ts`    | preenchimentos, contornos (tema `lnRef` + `a:ln` por atributo), efeitos, `scene3d`/`sp3d`, `ImageRef`/`ColorOp`, ladrilho em pt, `backgroundInBox` (fundo visto pela forma, `useBgFill`), cache de mídia por registro de assets e pacote (`preloadSlideMedia`, `assetOfRel`)           |
| `shapes/geometry.ts` | `prstGeom` + `avLst`, `custGeom` → `evaluateCustomGeometry` (T01); falha → retângulo + `geometry.customEval` + `origin.raw['a:custGeom']`                                                                                                                                              |
| `import.ts`          | `importProject(options, hooks?)`, `convertSlide`, `writeProject`, `createImportContext`, `createFileContext`, `createSlideContext`, `localDataFiles`, `dropUnreachableDrafts`, `pruneDanglingTimeline`, `pruneAssets`, `assertOutDirSafe`, `ImportValidationError`, `IMPORTER_VERSION` |

**Ordem real do `importProject`:** por fonte: `openPackage` → `FileContext` (tema do mestre, VBA via T05) →
por slide `createSlideContext` (tema com `clrMapOvr` do layout e do slide) → `convertSlide`:
`preloadSlideMedia` → `convertShapeTree` → `convertControls` → `convertBackground` → `convertTiming` (+ mídia
mesclada no `MediaObject`) → `convertTransition` (+ `resolveTransitionSound`; `tr.raw` → `SlideOrigin.raw`)
→ `applyShapeRules` → `pruneDanglingTimeline`. Projeto: capítulos/seções → `ctx.deferred` (na ordem; um passo
pode agendar outro) → `runLogicProjectPasses` (T05: perfil, zonas de música + faixas, `.lab`) → módulos
usados (`builtin:<id>`) → fontes substitutas (`@vnbobo/fonts`) → rascunhos → `applyPatches(…, { tables:
logic.tables })` (pedido 1 do T05 atendido) → poda de assets → `checkProjectIntegrity` (os AVISOS entram no
relatório como `project.integrity`) → `buildReport` → validação (`validateProject` + `validateSectionFile` + erros
de integridade) → gravação.

**Decisões (com motivo):**

- **Mídia síncrona**: `convertShapeTree` é síncrono e ler bytes não; `preloadSlideMedia(sctx)` registra antes
  as mídias das relações do slide/layout/mestre (cache por registro de assets E pacote: a imagem usada em 473
  slides é lida e hasheada UMA vez por importação; o mesmo pacote aberto sob outro `ImportContext` — testes, CLI,
  prévia do editor — registra de novo no registro dele). Quem chama `convertShapeTree`/`convertFill` fora do
  `convertSlide` chama o preload antes (o T03 já faz nos testes).
- **Grupo**: o mapeamento chOff/chExt vem do próprio `p:grpSp` (sem campo novo no `ShapeContext`). Grupo
  ANINHADO: a escala COMPÕE com a dos ancestrais (`sx = ext.cx · pai.sx / chExt.cx`), porque a caixa
  convertida do grupo já leva a escala do pai — assim os filhos preenchem 0..w × 0..h do grupo (FORMATO §2.2;
  o protótipo tinha o mesmo erro). Sem `chOff`/`chExt` (opcionais no esquema): `chOff = off`, `chExt = ext`.
  Um `p:grpSp` passado direto a `convertShapeTree` conta como grupo de topo. O preenchimento do `grpSpPr` só serve
  aos filhos com `grpFill` (o grupo não é pintado). O espaço-filho interno (`ChildSpace`) também leva a origem do
  referencial no slide e se a cadeia é só translação + escala (para `useBgFill`).
- **`useBgFill`** ("preenchimento: fundo do slide"): a forma mostra a parte do fundo ATRÁS dela (não é
  transparente: cobre o que está entre ela e o fundo). O formato não tem esse tipo de preenchimento: emulado com
  `backgroundInBox` (ver a tabela da rodada 3), exato sem rotação/espelho na forma e nos grupos ancestrais (todos os
  83 dos jogos). O fundo é o efetivo do slide (slide → layout → mestre), convertido uma vez por slide com avisos
  silenciados (os avisos do fundo já saem pelo `convertBackground`). O vínculo vai para
  `origin.raw['p:sp@useBgFill'] = 'useBgFill="1"'` (chave = elemento@atributo): se o editor mover a forma ou trocar
  o fundo, o preenchimento não acompanha — pedido 6 (formato, para a F4).
- **Espaços reservados** (0 nos slides dos 6 jogos): posição herdada do layout pelo `idx` (qualquer tipo) e
  depois pelo tipo/classe; do mestre pela classe (`title`, `body`, `dt`, `ftr`, `sldNum`…). `type` ausente = `obj`.
  Nunca descartados: sem posição em lugar nenhum, a caixa do slide + `lost: ph.xfrm`. O resto da herança
  (pintura do layout) continua só com o aviso `slide.placeholder` "herança parcial"; texto: T03.
- **Linha**: `a:ln` do `spPr` sobrepõe a do tema (`lnRef`) atributo a atributo; sem preenchimento visível =
  sem `line`; `w` ausente = 0,75 pt. **Efeitos**: `effectLst` explícito (mesmo vazio) anula o `effectRef`.
  Câmera `scene3d` identidade (frontal sem rotação) é omitida; com `sp3d` real, `a:scene3d` (luz) vai junto
  para o `raw`.
- **`p:pic`**: `geometry` só quando não é `rect`; `fill` só quando não é `none`; `stretchInsets` do `fillRect`;
  imagem ausente/vinculada → forma sem pintura no lugar (posição e ações preservadas) + `image.missing`.
  `a:tile` em `p:pic` (nenhum caso) → esticada + `effect.unsupported` + `raw`.
- **Cabeçalhos de imagem**: um só leitor no monorepo (`readImageHeader`, T06), então `AssetEntry.w/h/dpi/hasAlpha`
  gravados pelo importador e a sondagem do build não divergem. `hasAlpha` = canal alfa DECLARADO.
- **Mídia** (armadilha 1): bytes do `p14:media r:embed` antes do `r:link` (que aponta para `NULL`); só sem
  dados embutidos → `media.external` e o objeto vira imagem do pôster. Fade de `p14:fade` (ms).
  **Recorte `p14:trim` (semântica fixada):** `trimStartMs` = ms cortados do INÍCIO (`@st`); `trimEndMs` = ms
  cortados do FIM (`@end`), NÃO o instante final — fim absoluto = duração − `trimEndMs`. Prova: ep1
  `slide61.xml` tem `st=6965 end=1336` num áudio de 14,8 s (como instante final, `end < st` seria
  impossível; toca de 6,965 s a 13,46 s); outros `end`: ep1 `slide11.xml` (742/2263), JANTAR `slide810.xml`
  (só `end`). O player do protótipo tratava como instante final (errado — não seguir na T10). Documentado no
  formato (pedido 4 atendido).
- **Controles ActiveX** (fora do `spTree`): posição pela imagem do `mc:Fallback`, ID pelo `spid` do
  `mc:Choice` (evita colisão com IDs do `spTree`), classe pelo `ax:classid` do `activeX*.xml`. TextBox →
  `textInput` (o nome da variável é convenção do perfil, T05: `<capítulo>_<nome>`); Label → `label` com texto
  vazio (`lost: label.caption`: a legenda está no binário OLE); outros → imagem + `control.unsupported`. A
  pré-visualização é convertida com avisos RETIDOS e reemitidos com o ID do controle (o `cNvPr id` do `p:pic`
  do Fallback colide com shapes reais); `image.*` some quando a imagem não é usada (`textInput`/`label`).
- **Estilos do tema com imagem**: `a:blipFill` em `fillStyleLst`/`bgFillStyleLst` (via `fillRef`/`bgRef`) cita
  as relações da PARTE do tema (`Theme.rels`, lidas em `themeOf`, pré-carregadas em `preloadSlideMedia`). Sem
  elas → `image.missing`, nunca a imagem homônima do slide. Nos 6 jogos os temas só têm sólido/gradiente.
- **Seções**: agrupadas pelo ÍNDICE (`SlideEntry.sectionIndex`), não pelo nome: o PowerPoint aceita nomes
  repetidos; o slug vem de `uniqueSlug` (`parte`, `parte-2`). `origin.section` continua o nome.
- **Privacidade**: `descr` com caminho local (`C:\…`/`C:/…`, `\\srv\…`, `/Users/`/`/home/`, `file://`) sai
  com `privacy.altText`; anotações idem (`hasLocalPath`, um só critério). A letra de unidade e o `/Users|/home`
  são ancorados: URLs (`https://…`, `…/home/…`) NÃO são caminho local e ficam como alt (JANTAR: 1 caminho real;
  os outros 9 alt texts que o critério antigo removia eram URLs de imagem). **Rascunhos**: oculto sem referência e sem vizinho oculto
  alcançável (`next`/`prev` a partir de oculto) sai com `privacy.draftDropped` — conservador: capítulo com
  `UnresolvedRef`, ação `unsupported` ou macro sem ação mantém todos (VBA pode saltar para qualquer slide).
  Medido: Salve 1 (slide 7 "extras", a análise confirma inalcançável), JANTAR 4 (1043–1046, ocultos no fim),
  SUB 0 (há macros não resolvidas). Desligue com `keepDrafts`.
- **Assets sem uso** saem do `project.assets` (ex. pré-visualização WMF de controle). Usado = citado por um
  slide (`collectAssetIds`) ou QUALQUER string igual a um `AssetId` no resto do projeto (faixas, personagens,
  fontes…) e no conteúdo das tabelas (`data/*.json` cita assets pelo ID literal). Só `setImage.assetExpr` (ID
  calculado em runtime) desliga a poda (`pruneAssets`).
- **`only`**: capítulos ausentes de `only` não são importados; com `only`, referências a slides não importados
  E a capítulos das fontes deixados de fora (ex. `startChapter ep1` no launcher) são avisos `project.integrity`
  ("referência fora da importação parcial (only)") no relatório, não erros; rascunhos não são removidos.
- **Integridade**: os AVISOS de `checkProjectIntegrity` vão para o relatório com o código próprio
  `project.integrity` (`warn`; `data.path` + capítulo/slide/objeto quando o caminho diz). Nos 3 jogos inteiros: 0.
  Os ERROS barram a gravação (`ImportValidationError`).
- **Gravação**: limpa só o GERADO (`chapters/`, `import/`); `patches/` e `scripts/` nunca; assets por hash não
  são regravados se já existem com o mesmo tamanho. **Guarda do `outDir`** (CLAUDE.md #1, DIRECAO #28),
  ANTES de abrir qualquer coisa: recusa `outDir` igual ou DENTRO da pasta de qualquer original (inclusive
  subpastas, ex. `…/Episodios/vnbobo-out`), que CONTENHA um original, ou igual/dentro/contendo `dataDir` —
  com caminhos canônicos (`realpath`), então uma junção/link para a pasta do jogo também é recusada.
  Projeto inválido → `ImportValidationError` (com o rascunho em `.result`), nada gravado.
- `Project.version` não é preenchido (é do autor); `contentVersion: 1`; `player.kiosk` = todos em quiosque.

**Medido nos originais (somente leitura; rodada 3, código atual):**

| arquivo | slides/ocultos/seções (censo) | sp / pic / grpSp / cxnSp com perfil VAZIO (= censo) | `ImageObject.fill` / ladrilhos / mídia / `useBgFill` | `.wdp` / BMP disfarçado / `sp3d` (avisos = censo) | removidos pelo perfil (todos com aviso próprio)        |
| ------- | ----------------------------- | --------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------ |
| menu    | 5/0/0 (5/0/0)                 | 39 / 15 / 6 / 0                                     | 0 / 3 / 2 / 0                                        | 3 / 0 / 0                                         | 1 sp + Label1                                          |
| ep1     | 1071/49/8 (1071/49/8)         | 7352 / 3876 / 972 / 88                              | 9 / 27 / 8 / 55                                      | 836 / 4 / 2042                                    | 252 sp + 2 pic + Label1                                |
| ep2     | 1125/4/8 (1125/4/8)           | 6831 / 6722 / 1415 / 1                              | 45 / 56 / 2 / 18                                     | 856 / 34 / 631                                    | 57 sp + Label1                                         |
| ep3     | 272/6/2 (272/6/2)             | 1677 / 2034 / 272 / 0                               | 0 / 2 / 1 / 10                                       | 80 / 1 / 7                                        | 1 sp + Label1                                          |
| salve   | 821/4/11 (821/4/11)           | 5136 / 2323 / 136 / 0                               | 0 / 4 / 3 / 0                                        | 256 / 2 / 6                                       | 978 sp + 1 pic + 2 controles (+ 1 rascunho, 8 objetos) |
| jantar  | 1046/4/0 → 11 sintéticas      | 3535 / 6654 / 152 / 0                               | 0 / 0 / 15 / 0                                       | 597 / 0 / 0                                       | Label1 (+ 4 rascunhos, 57 objetos)                     |
| TOTAL   |                               |                                                     | **54 / 92 / 31 / 83**                                | **2 628 / 41 / 2 686**                            |                                                        |

- Perfil VAZIO = `macros`, `shapes` E `params` vazios: com o T05 integrado, passos de projeto guiados por
  `params` também removem shapes técnicos (ep1 `$velha` ×2; ep2 s1910 `Coin`/`$1`/`$2` ×7), sempre com
  `cleanup.removed`. Com o perfil real, cada objeto removido tem o PRÓPRIO `cleanup.removed` (conferido por ID:
  0 removidos sem aviso nos 6). Controles (`p:controls`) não entram no censo (fora do `spTree`): 9 no total.
  Ladrilhos = fundo (ep1 25, Salve 1) + forma (ep2 54, Salve 3; tabela image_fx "tile fill" 83) + trecho de texto
  (menu 3, ep1/ep2/ep3 2; "a:blipFill text" 9). Mídia = pic_kind áudio 27 + vídeo 4. `useBgFill`: contagem no XML
  bruto (`local/extract`). **Regressão permanente:** `core-import.test.ts` "perfil VAZIO…" confere TODAS as
  colunas acima por capítulo + "cada `useBgFill` = tipo/asset do fundo, exato" + "removido ⇒ aviso" nos 6
  originais (~85 s com a máquina compartilhada; roda em paralelo aos outros arquivos do pacote).
- `useBgFill` com o perfil real: os 83 ficam (0 removidos), 0 sólidos, 0 `effect.unsupported`. Render no Edge
  (cópia do harness do T08 em `local/.cache/T02-fix`) × PowerPoint: ep1 média 1,87 % / mediana 1,41 % nos 55
  slides; ep2 1,68 % nos 15; ep3 2,89 % nos 10 (antes: ~38 % e 65 %, medido pelo T08).
- Grupos (perfil vazio, filhos sem rotação): a união das caixas dos filhos = caixa do grupo (tolerância 0,5 pt)
  em TODOS — 2 894 de topo e 45 aninhados (ep1 2, ep2 42, JANTAR 1). Nenhum grupo dos jogos sem `chOff/chExt`.
- Cabeçalhos: com o leitor do T06, as contagens dependentes (ladrilhos em pt, BMP disfarçados, `displayMax`) não
  mudaram; o revisor conferiu 1 278 imagens contra o sharp (0 divergências de dimensão/alfa; 2 JPEG com DPI JFIF ≠
  EXIF, nenhum usado como ladrilho). Custo: 1 270 leituras de cabeçalho em 3,5 ms.
- Privacidade: `privacy.altText` = SUB 0, Salve 0, JANTAR **1** (o único caminho real; antes 10, 9 eram URLs).
  `image.vector` = 0 nos 3 jogos (antes 9, todos de pré-visualização de controle `textInput`/`label`).
  Avisos de integridade no relatório (sem `only`): 0 nos 3 jogos. Com `only: { menu: 1–5 }` no SUB: antes
  ERRO ("capítulo inexistente: ep1/ep2", importação parcial impossível); agora 6 `project.integrity`, projeto válido.
- Assets: **depende do `dataDir`** (faixas de `Data/Musicas` e tabelas `.lab`). ep3: 165 com `dataDir`
  (7 faixas, 4 tabelas), 102 sem. SUB inteiro: 786 (4 pré-visualizações WMF de controle podadas; os 39 PNG citados
  só pelas tabelas ficam), **0 sem referência**; Salve 108; JANTAR 444 (0 sem referência nos três).
- `importProject` do ep3 com `write: true` (com `dataDir`): relido do disco, passa em `validateProject` +
  `validateSectionFile` + `checkProjectIntegrity` (0 erros, 0 avisos); `project.json` = bytes do
  `serializeDocument`; data só no `import/report.json`; nenhum caminho local; 165 assets gravados, 0 ausentes;
  `report.json` válido. **Tempos** (perfil real, sem conversão de mídia) — a máquina estava COMPARTILHADA com
  outros agentes (CPU ~60 % ocupada; o Salve sozinho variou 3,3 / 5,5 / 6,7 / 12,3 s em execuções seguidas):
  SUB inteiro (4 capítulos, 2 473 slides) 28–31 s (antes, sem carga: 12,4 s; revisor 21,3 s) — < 2 min; ep3
  gravando 3,7 s; Salve 3,3–6,7 s; JANTAR 5,7 s. Os três jogos validam.
- Guarda do `outDir` com uma CÓPIA do launcher numa pasta de jogo falsa em `local/.cache`: `<pasta>/vnbobo-out`
  e `<pasta>/Data` recusados, nada gravado.

**Desvios do contrato:** (1) `createAssetRegistry(warnings, opts?)` ganhou `{ keepBytes }` (sem gravar não
guarda ~600 MB de bytes). (2) `importProject(options, hooks?)` ganhou `hooks.onContext` (testes/CLI agendam
passos). (3) `ImportResult` ganhou `data?` (`data/<tabela>.json`) e `vba?` (`import/vba/…`). (4) Exports
novos via `export *` (tabela acima). (5) A herança de texto é do T03 (`textInheritanceFor` +
`convertTextBodyDetailed`, pedido 1 do T03 atendido: `raw`/`lost` do texto vão para a origem do objeto).
(6) A tolerância a `NotImplementedError` foi REMOVIDA ao integrar (T01/T03/T04/T05 entregues): chamadas
diretas. (7) Pedidos 1 e 2 do T04 atendidos (`tr.raw`, `resolveTransitionSound`, `pruneTimeline` após as
regras, relatado como `cleanup.removed`); pedido 1 do T05 atendido (`applyPatches(…, { tables: logic.tables })`).
(8) Rodada 2: campos opcionais novos em tipos do T02 (`SlideEntry.sectionIndex`, `Theme.rels`) e exports novos
`hasLocalPath`, `pruneAssets`, `assertOutDirSafe` (a CLI pode checar antes de começar) (via `export *`, sem
colisão). Integridade com `only`: além de slides/objetos (o `danglingSeverity` do formato), o importador rebaixa
"capítulo inexistente" de capítulos das FONTES deixados de fora — contorno local (o formato está congelado).
(9) Rodada 3: `useBgFill` emulado (o formato não tem preenchimento "fundo do slide"; pedido 6) com a chave
`origin.raw['p:sp@useBgFill']`; o caso aproximado usa `effect.unsupported` (sem código próprio); export novo
`backgroundInBox`; `probeImageHeader(bytes)` perdeu o 2º parâmetro (`SniffResult`, só o registro usava).

**Pendências:** legenda do `Label` ActiveX (binário OLE) não lida; formas não-placeholder de layout/mestre
não importadas (só aviso; nenhuma nos jogos); com `write: true` o SUB inteiro mantém ~600 MB de bytes de
mídia em memória até gravar (aceitável no PC; gravação em fluxo fica para quando o editor importar no
navegador); `notes` lidas do `notesSlide` (nenhum jogo tem); `useBgFill` em forma/grupo girado ou espelhado é
aproximado (o fundo gira junto; 0 casos nos jogos).

**Pedidos:**

1. **Arquiteto (apoio de testes)** — `test/support/context.ts`: `memoryAssets()` não lê dimensões/DPI, então
   ladrilhos e `displayMax` nos testes dos outros módulos caem no padrão de 96 px. Sugestão: `fakeImportContext`
   usar `createAssetRegistry` (pronto; puro de Node só pelo `node:crypto`). O T02 contorna nos próprios testes
   com `createImportContext`.
2. **Arquiteto (docs)** — registrar em `context.ts`/ARQUITETURA §4 a ordem real acima (o passo de lógica do T05
   `runLogicProjectPasses` entre `ctx.deferred` e a limpeza; integridade antes do relatório) e a semântica de
   `ImportOptions.only` (capítulo ausente = não importado; referências pendentes a slides, objetos E capítulos
   deixados de fora viram aviso `project.integrity` no relatório).
3. ~~**Arquiteto (formato, doc)** — escala composta de grupo ANINHADO~~ — **atendido** (`objects.ts`, convenção de grupo).
4. ~~**Arquiteto (formato, doc)** — `MediaSpec.trimEndMs` = ms cortados do FIM~~ — **atendido** (`objects.ts`).
5. ~~**Arquiteto (formato)** — código de aviso próprio para integridade~~ — **atendido** (`project.integrity`,
   `warn`); o T02 já usa (`reportIntegrityWarnings`).
6. **Arquiteto (formato, F4 — não bloqueia)** — preenchimento "fundo do slide": hoje `useBgFill` é emulado (imagem
   do fundo com `stretchInsets` na caixa da forma; exato para o player, 83 casos), mas o editor perde o vínculo: mover
   a forma ou trocar o fundo deixa o preenchimento parado. Sugestão: `Fill` `{ type: 'background' }` (o renderer
   desenha o fundo do slide recortado pela forma) com migração a partir de `origin.raw['p:sp@useBgFill']`; e um código
   de aviso próprio para o caso aproximado (ex. `fill.backgroundApprox`, `info`), hoje `effect.unsupported`.
   — **Decidido pelo arquiteto:** tipo `background` adiado para a F4; o código `fill.backgroundApprox` foi criado e
   **adotado pelo integrador** (`shapes.ts`, `useBgFillOf`; teste `core-shapes` "useBgFill com fundo de imagem
   esticada…"). O CORE também grava `origin.rasterCandidate` a partir do texto (`textOf`/`finish`; seção Integração).

## T03 — TEXT

**Pronto quando / testes:** PLANO_F0 T03 e `test/text-body.test.ts`. Inclui `tabSize`/`tabs`, fontes de
símbolos (Unicode ou `raster` + `text.symbolFont`), `TextBody.scene3d`, ladrilho de texto.

**Atualização do integrador (12/10/2026):** o candidato a imagem pronta saiu de `lost` (`raster:<motivo>`) e vai para
`origin.rasterCandidate` (campo do fim da onda 1, Pedido 2 abaixo atendido): o texto devolve só `TextConversion.raster`
e o CORE grava. Tudo o que esta seção diz sobre `lost: ['raster:<motivo>']` vale agora para `origin.rasterCandidate`.
Nos jogos: SUB `text3d` 189, `decorativeFont` 22, `symbolFont` 2; JANTAR `decorativeFont` 31. `FontCollector.has`
(Pedido 6) já é usado (arquiteto).

**Estado (12/10/2026): FEITO, com as DUAS rodadas de correção das revisões adversariais aplicadas** (ver
"Correção" abaixo). Portão da tarefa (`npm run gate -- importer --paths packages/importer/src/text
packages/importer/test/text-body.test.ts packages/importer/test/text-real.test.ts`) VERDE com o código final:
typecheck ok, 15 arquivos / 308 testes do pacote ok (o total muda com os outros agentes), prettier ok. Testes do T03: `text-body.test.ts` (40, XML
sintético) + `text-real.test.ts` (6, um por original × censo, `skipIf`, ~20 s).

**Módulos** (`src/text/`; só `text.ts` sai no barril — os outros o CORE importa por caminho relativo):

| Arquivo      | Conteúdo                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `text.ts`    | `convertTextBody`, `plainText`, `TextInheritance` (API pública, assinaturas inalteradas)                                        |
| `inherit.ts` | cadeia de herança: `inheritedListStyles`, `textInheritanceFor`, `placeholderBodyPrs`, acumulação de `pPr`/`rPr` (`levelStyle`)  |
| `style.ts`   | `RunProps` → `RunStyle` (fonte do tema, cor, `fill` via `convertFill` do CORE, contorno, sombra…); `applyLinkLook`              |
| `symbols.ts` | Wingdings/Symbol → Unicode (só BMP, para não mudar deslocamentos UTF-16), detecção de fonte de símbolos (nome ou `charset="2"`) |
| `convert.ts` | `convertTextBodyDetailed(txBody, sctx, inherit)` → `{ body, raw, lost, raster? }` (o que o objeto precisa além do `TextBody`)   |

**Integração com o CORE (Pedido 1, ATENDIDO pelo T02):** `shapes.ts/textOf` chama
`convertTextBodyDetailed(txBody, sctx, textInheritanceFor(el, sctx))` e mescla `raw` em `origin.raw` (chaves `txBody/…`)
e `lost` em `origin.lost`. `convertTextBody` continua funcionando (devolve só o corpo). A `a:lstStyle` do próprio corpo,
se vier em `lstStyles`, é tirada dali e aplicada depois do `fontRef`; lista que fica VAZIA (nada passado, ou só a do
corpo) = cadeia calculada do slide; `fontRef` ausente = lido do `p:style` do shape. Quem converte texto fora do
`convertSlide` chama `preloadSlideMedia` antes (senão a imagem do texto não resolve e o trecho fica com a cor de
reserva + `lost`). O texto usa do CORE: `convertFill` (preenchimento do trecho) e `scene3dOf` (`shapes/paint.ts`, câmera
do `bodyPr`).

**Regras implementadas (decisões):**

- **Precedência** (crescente): `defaultTextStyle` → mestre `p:otherStyle` (placeholders: `titleStyle`/`bodyStyle`
  e as listas do placeholder no mestre e no layout) → `p:style/a:fontRef` (fonte + COR do tema) → `a:lstStyle` do
  corpo → `a:pPr`/`a:rPr`/`a:endParaRPr`. Em cada lista: `a:defPPr` e depois `a:lvl{N+1}pPr`. `a:pPr/a:defRPr` do
  parágrafo não entra (o PowerPoint ignora; vazio nos 6 jogos). [A VERIFICAR] a ordem relativa
  `defaultTextStyle`/`otherStyle` — iguais nos 6 jogos, e o censo não acha nenhum placeholder (`p:ph` = 0), então
  `titleStyle`/`bodyStyle` só têm teste sintético.
- **`bodyPr` de espaço reservado** também herda: placeholder do mestre → do layout → o do slide, atributo a atributo
  (âncora, margens, quebra, `vert`, `rot`…); filhos por vaga (autoajuste `noAutofit`/`spAutoFit`/`normAutofit`,
  `scene3d`, `sp3d`, `prstTxWarp`), o último vence. Shapes comuns não herdam `bodyPr`. Sem efeito nos 6 jogos
  (`p:ph` = 0); teste sintético.
- **Cor de reserva**: nenhum nível com cor → `tx1` do tema pelo mapa de cores (como o protótipo; num mapa escuro
  `tx1 → lt1` é branco). Nos 6 jogos a cadeia sempre traz cor (o `defaultTextStyle` tem `tx1`).
- **Aparência de link** (`applyLinkLook`): trecho (`a:r`/`a:fld`) com `a:hlinkClick` de destino (`r:id` ou `action`
  não vazios) sai SUBLINHADO (`sng`, se não tiver outro sublinhado) e com `color` = `hlink` do tema pelo mapa de cores,
  por cima da cor própria explícita ou herdada — como o PowerPoint desenha (renders `sub_ep3/s0139`, `salve/s0801`:
  `#0563C1` sublinhado, embora o XML traga branco herdado / `bg1` explícito). Decidido pelo XML, não pela ação
  resolvida. `ahyp:hlinkClr val="tx"` (Office 2019+, "usar a cor do texto") mantém a cor e sublinha. As cores do
  formato são resolvidas (FORMATO §2.1): o renderer não tem como fazer isso. [A VERIFICAR, sem caso nos jogos]
  preenchimento especial (gradiente/imagem/`noFill`) é MANTIDO — só a cor sólida é trocada; link só de hover
  (`hlinkMouseOver`) não muda a aparência; `ppaction://noaction` conta como destino.
- 1 `a:r`/`a:fld` = 1 `Run` (sem fundir trechos de mesmo estilo: o censo e os alvos por caractere batem). `a:br` =
  `\n` colado ao trecho anterior se o estilo for igual, senão um `Run` só com `\n` (o estilo do `a:br`). Texto de
  `a:t`: escapes `_xHHHH_` (ST_Xstring; ex. `_x000B_`) viram o caractere, numa passada só (`_x005F_` protege um
  `_xHHHH_` literal); depois `\r`/`\v`/`\f` → `\n` (vale também para `plainText`; 0 escapes nos 6 jogos).
  `mc:AlternateContent` dentro de `a:p` usa o ramo só com `r`/`br`/`fld` (matemática `a14:m` → Fallback).
- **Corpos vazios são mantidos** (só `endParaRPr`, com o estilo efetivo): o VBA escreve em caixas vazias
  (`setText`) e o texto novo deve sair como no PowerPoint (ex. branco do `fontRef`). `undefined` só sem nenhum `a:p`.
  O renderer não testa toque em texto vazio. **Custo medido** (corpos sem nenhum caractere, `JSON.stringify` do
  `TextBody`):

  | arquivo  | corpos vazios | cru    | gzip   | corpos com texto (cru) |
  | -------- | ------------- | ------ | ------ | ---------------------- |
  | sub_main | 18            | 4 KB   | 0,2 KB | 21 (8 KB)              |
  | sub_ep1  | 4 487         | 943 KB | 5,2 KB | 2 865 (1 193 KB)       |
  | sub_ep2  | 4 614         | 963 KB | 4,6 KB | 2 217 (922 KB)         |
  | sub_ep3  | 1 077         | 225 KB | 1,3 KB | 600 (243 KB)           |
  | salve    | 1 429         | 295 KB | 1,5 KB | 3 707 (1 176 KB)       |
  | jantar   | 1 363         | 285 KB | 1,6 KB | 2 172 (866 KB)         |

  No celular o que pesa é o cru: quase metade do JSON de texto do ep1/ep2. `JSON.parse` de todos os vazios de um
  capítulo: ~6 ms no desktop (e o build divide as seções em pedaços de 50 slides). Quase tudo é a mesma caixa (ep1: 3 215 corpos
  idênticos — forma inserida com o estilo padrão: Calibri 18 branco, centrado); `endStyle` ≈ 40 % dos bytes, `lang`
  ≈ 7 %. Não enxuguei o `endStyle` (`kern`/`lang` valem para o texto que o VBA escreve). Podar os corpos vazios que
  nada escreve exige saber os alvos de `setText`/`$text()` (perfil/VBA): Pedido 7.

- Omitidos quando iguais ao padrão do formato: `align: 'l'`, `level: 0`, `lineSpacing` 100 %, `spaceBefore/After` 0,
  `generic: 'sans-serif'`, `bold/italic: false`. `tabSize` só em parágrafo com `\t`, `tabLst` ou `defTabSz ≠ 72`.
  `fontEa`/`fontCs` só quando diferentes da fonte latina e não vindos de vaga VAZIA do tema (`+mn-ea` com `ea=""`).
- `generic` pelo `pitchFamily` da fonte declarada (0x10 serif, 0x30/passo fixo monospace, 0x40 cursive, 0x50 fantasy).
- Cor sempre presente: `fill` gradiente → `color` = 1ª parada; imagem/none → a última cor sólida da cadeia.
  Gradiente/imagem que o `convertFill` não resolve (volta `none`) NÃO deixa o texto invisível: fica a cor + `lost`.
  `pattFill` de texto → cor de frente + `lost`. Contorno `a:ln` acumulado por partes (largura/preenchimento/traço);
  sem `w` = 0,75 pt; `noFill` = sem contorno (desliga o herdado). `effectLst` substitui a herdada; só
  `outerShdw`/`glow` têm campo (outros → `effect.unsupported` + `origin.raw['txBody/a:effectLst']`).
- **Texto-dado** (`role: 'data'`): todos os trechos não brancos do corpo com `≤ 2 pt` OU invisíveis (alpha 0 / `noFill`,
  sem contorno). Outros papéis (`dialogue`/`speaker`/`ui`) ficam para o perfil.
- **Símbolos**: fonte latina de símbolos (todo o texto ≤ U+00FF e a PUA) ou `a:sym` (só U+F000–F0FF) → tabela;
  mapeado = troca + `origin.raw['txBody/a:sym']` (trecho original); sem mapeamento (Webdings, Wingdings 2/3…) =
  texto intacto + candidato a raster `symbolFont`; sempre `text.symbolFont` (um por corpo, com `data.mapped/unmapped`).
  Marcador `buChar` em fonte de símbolos também é convertido.
- **3D/WordArt**: `bodyPr/scene3d` → `TextBody.scene3d` pelo `scene3dOf` das formas (mesma câmera no XML = mesmo
  `Scene3D` no objeto e no texto; câmera identidade omitida; `zoom` explícito fica, inclusive 1); `sp3d` real
  (extrusão/bisel/contorno — mais estrito que o `hasSp3d` das formas, porque decide o raster) →
  `origin.raw['txBody/a:sp3d']` (+ `txBody/a:scene3d` com o `lightRig`) + `text.3d` + raster `text3d`;
  `prstTxWarp` ≠ `textNoShape` → `text.warp` + raster `warp`.
- **Candidato a raster**: `RasterImage` exige `asset` (ainda não há imagem), então a marca vai em `lost` como
  `raster:<motivo>` (prioridade `text3d` > `warp` > `symbolFont` > `decorativeFont`) e em `TextConversion.raster`.
  Fonte decorativa (`decorative` em `DEFAULT_SUBSTITUTIONS`) → `text.decorativeFont` (uma por fonte e corpo).
- **Uso de fontes**: `ctx.fonts.note(fonte EFETIVA, nº de code points, slide)` por `a:r`/`a:fld`. A fonte do fim de
  parágrafo SEM texto (corpo vazio = alvo de `setText`, linha em branco) também é registrada, com 0 caractere e só se
  `ctx.fonts` ainda não tem a família (registrada por qualquer módulo). O texto consulta o próprio coletor
  (`usage()`), sem estado entre conversões. Assim `FontUsage.runs` continua contando trechos: no máximo +1 por família,
  e só quando uma caixa vazia vem antes do primeiro trecho naquela fonte. Custo da consulta: ~65 µs (30 famílias) por
  corpo com parágrafo vazio numa fonte que o próprio corpo não usa ≈ 0,3 s no ep1/ep2 e ≤ 0,1 s nos outros arquivos;
  o Pedido 6 (`FontCollector.has`) zera isso.
- Links de trecho: `a:hlinkClick` e `a:hlinkMouseOver` (aceita `a:hlinkHover`) → `convertHyperlink` (T05), chamada
  direta.

**Medido nos 6 originais** (`test/text-real.test.ts`; lê o censo de `local/` em tempo de teste; mídia pré-carregada
como no `convertSlide`):

| arquivo  | caracteres (censo) | trechos (censo) | fontes explícitas = censo | texto-dado (`≤ 2 pt` no censo) | outros                                                  |
| -------- | ------------------ | --------------- | ------------------------- | ------------------------------ | ------------------------------------------------------- |
| sub_main | 603 (603)          | 25 (25)         | 3/3                       | 0 (0)                          | título com textura → `fill` imagem em ladrilho          |
| sub_ep1  | 68 560 (68 560)    | 3 774 (3 774)   | 15/15                     | 294 (274, todos detectados)    | 156 `text.3d`                                           |
| sub_ep2  | 49 752 (49 752)    | 3 135 (3 135)   | 15/15                     | 113 (105, todos detectados)    | 31/31 trechos com `\t` com `tabSize`; 32 `text.3d`      |
| sub_ep3  | 11 658 (11 658)    | 786 (786)       | 18/18                     | 14 (14)                        | 2 trechos em Webdings → raster; 22 fontes decorativas   |
| salve    | 54 907 (54 907)    | 4 355 (4 355)   | 4/4                       | 875 (859, todos detectados)    | 16 trechos Wingdings U+F0E0 → "→", 0 PUA cru, 16 avisos |
| jantar   | 49 416 (49 416)    | 3 465 (3 465)   | 9/9                       | 0 (0)                          | 31 fontes decorativas (Blackadder, Candy Beans)         |

- "(inherited)" do censo = Calibri (fonte menor do tema) na conversão (ex. JANTAR 6 479 = 6 475 herdados + 4).
- Texto-dado acima do `≤ 2 pt` = números invisíveis (alpha 0) em 18 pt que o VBA usa como dado (contadores do Salve);
  o total (294/113/14/875) é EXATAMENTE a linha "semi-transparent text (alpha)" do censo (o teste confere).
- Também = censo, linha a linha (o teste confere): `text_effect` inteira (contorno 3/272/37/10/11, sombra 28/80/102/2,
  realce 82/1, gradiente 5/5/5, imagem 3/2/2/2, brilho 2/2/2, `scene3d`/`sp3d` 156/32/1 corpos), `text_body`
  (`txBody` 39/7 352/6 831/1 677/5 136/3 535, `wrap=none`, `vert` 26/8, `vert270` 8), `autofit` (`spAutoFit`
  8/533/534/172/1 857/270; `noAutofit` → `autofit: 'none'`), `text_style` (`b`, `i`, `spc`, `u=sng` 4 — o sublinhado
  que o link impõe fica fora, o censo conta o `u` do XML —, tachado 1), `buChar` 78/24 e os 3 links de trecho
  (`actions`: ep3 `next` + `goto`, Salve `url`; nenhum `unsupported`; os 3 com cor `hlink` = `#0563C1` + `sng`).
- Fontes só de parágrafos sem texto também aparecem em `ctx.fonts` (o teste confere): Product Sans, que só existe em
  caixas vazias de sub_main/ep1/ep2, entra (0 caractere, 1 registro) e chega ao relatório de fontes.
- Todos os corpos convertidos dos 6 arquivos passam em `validateSlide` (0 inválidos).

**Caixa de fala BRANCA (bug histórico de precedência) — evidência:**

- Trechos (não brancos) de `Dialogue` sem cor própria saem `#FFFFFF`: ep2 9/9, ep3 7/7; ep1 não tem nenhum (o teste
  confere os números exatos).
- Pelo caminho real (`convertSlide`, perfil `subteste`), todos os trechos de `Dialogue`: ep1 712 brancos de 714, ep2
  958/1 027, ep3 274/276. Os não brancos têm cor EXPLÍCITA no trecho e o render do PowerPoint confirma (ep1 s467 e ep2
  s26–31: caixa clara com texto escuro `#181717`/`#000000`; ep1 s117 amarelo). Render `sub_ep3/s0061`: texto branco.
- **Diferencial contra o protótipo** (oráculo = `run_css`/`level_props` de `local/prototipo/pptx2web.py`, comprovado
  visualmente): 15 540 de 15 540 trechos dos 6 arquivos com tamanho, negrito, itálico, fonte, cor/preenchimento e
  alinhamento do parágrafo IGUAIS (0 diferenças) antes da 1ª correção; a 1ª correção só muda os 3 trechos com link (ver
  abaixo). A 2ª revisão refez o diferencial com um oráculo próprio, pelo caminho real (`convertShapeTree` → `textOf`):
  15 540/15 540, 0 diferenças (inclusive sublinhado; cor com ±1 por canal). Scripts descartáveis (não versionados: dependem do protótipo
  privado).

**Correção (1ª revisão adversarial, 12/10/2026)** — cada achado conferido antes:

| Achado                                                   | Conferido                                                                                        | Feito                                                                                                                       |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| MAIOR: link de trecho sem a aparência do PowerPoint      | sim: XML dos 3 trechos (sem `u`; branco herdado, `bg1`), `hlink` = `0563C1` nos 6 temas, renders | `applyLinkLook` (regra acima); testes sintéticos (6 variantes + fontRef) e real (3/3 `#0563C1` + `sng`)                     |
| menor: conteúdo real dos jogos na fixture sintética      | sim (varredura dos literais × textos/nomes dos originais)                                        | valores inventados; PUA invisível → escapes `\uF0E0`, `/[\uF000-\uF0FF]/`; varredura sem coincidência                       |
| menor: fonte de corpo vazio fora de `ctx.fonts`          | sim: Product Sans só em `endParaRPr` de caixas vazias (sub_main/ep1/ep2)                         | registro com 0 caractere, só família nova (o "por parágrafo" sugerido inflava `runs`: Calibri do ep1 430 → 3 904); 2 testes |
| menor: `bodyPr` de placeholder não herdado               | sim (sem efeito nos jogos: `p:ph` = 0)                                                           | herança mestre → layout → slide (regra acima) + teste sintético                                                             |
| menor: "ep3 9/9" na evidência da caixa de fala           | sim: 7 trechos não brancos (os 2 a mais são `' '`, que o teste exclui)                           | corrigido para ep2 9/9, ep3 7/7, ep1 nenhum; o teste agora confere os números exatos                                        |
| menor: testes fracos; lista só com a `lstStyle` do corpo | sim (comentário sem asserção; asserção morta `pendente:`; `[own]` → cadeia vazia)                | teste do contorno `noFill` sobre `a:ln` herdado; asserção morta removida; filtra e DEPOIS cai na cadeia calculada (+ teste) |

- **Discordância parcial** (link): o revisor sugeriu DESCARTAR gradiente/imagem do trecho com link. Mantive o
  preenchimento especial e troquei só a cor sólida: o contorno conhecido para mudar a cor de um link no PowerPoint é
  justamente aplicar gradiente ao texto (o gradiente vence a cor `hlink`). Não há caso nos 6 jogos, então fica
  [A VERIFICAR] com teste sintético fixando a escolha.
- **Antes × depois nos 6 originais** (todos os trechos e corpos, chave slide/shape/parágrafo/trecho): só mudam os 3
  trechos com link (cor + sublinhado); 0 corpos mudam; avisos idênticos; `ctx.fonts` ganha Product Sans (0 caractere)
  e no máximo +1 registro por família. Tempo de conversão + mídia: 0,1 / 3,1 / 2,8 / 0,6 / 1,5 / 1,9 s.

**Correção (2ª revisão adversarial, veredito "pass", 12/10/2026)** — 6 achados menores, todos conferidos e corrigidos:

| Achado                                                                    | Conferido                                                                                                          | Feito                                                                                                                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WeakMap` de famílias por coletor (estado fora do `ImportContext`)        | sim: estado de módulo que sobrevive entre `convertSlide`; família registrada por outro caminho ganhava +1 registro | removido; consulta o próprio `ctx.fonts` (`usage()`, só quando sobra família que o corpo não usa); teste novo (família já registrada não ganha registro; coletor novo sim) |
| PUA cru (U+F0E0/F000/F0FF) e prettier na seção T03                        | sim: invisíveis na linha da tabela; 2 trechos da seção fora do prettier                                            | escapes escritos por extenso; seção formatada isoladamente (as outras seções do arquivo não foram tocadas)                                                                 |
| números do relatório anterior                                             | sim: eram 37 testes sintéticos, ep3 7/7, 15 arquivos / 303 testes                                                  | relatório e esta seção com os números atuais (40 + 6 testes; 15 arquivos / 308)                                                                                            |
| `scene3d`/`sp3d` duplicados com regras diferentes de `shapes/paint.ts`    | sim: `zoom` 100 % e câmera inválida divergiam (mesmo XML → `Scene3D` diferente na forma e no texto)                | `scene3dOf` do CORE; `isRealSp3d` fica (regra do texto, comentada: decide o raster); teste novo (texto = forma, com `zoom` 100 % e `fov`)                                  |
| custo de corpos vazios só em gzip                                         | sim: medido de novo pelo T03 (tabela acima: ep1 943 KB cru)                                                        | custo cru, gzip e `JSON.parse` registrados; Pedido 7 (poda no nível do projeto)                                                                                            |
| escapes `_xHHHH_` não decodificados (`_x000B_` chegava literal ao trecho) | sim: sonda sintética; 0 casos nos 6 jogos                                                                          | decodificados em `normalizeText` (vale para `plainText`), numa passada, antes de `\r`/`\v` → `\n`; teste novo                                                              |

- **Antes × depois nos 6 originais** (despejo de todos os corpos pelo caminho do T03: `TextBody`, `raw`, `lost`,
  raster; uso de fontes com `chars`/`runs`/`slides`; hash dos avisos): 24 582 linhas, **0 diferenças**.

**Desvios do contrato:** (1) `convertTextBody` retorna corpo também para caixas vazias (ver acima). (2) A marca de
`raster` é `lost: ['raster:<motivo>']` (não há como criar `RasterImage` sem imagem). (3) Funções novas ficam em
módulos internos de `text/` (sem mexer no barril).

**Pendências:** nenhuma de T03. Fora do T03: tamanho do ladrilho de texto e imagem do texto = `convertFill` do CORE (o
texto só delega); a caixa de referência do texto com textura é do renderer/T12; o renderer desenha o sublinhado na cor
do trecho (`color`), que para link já vem `hlink`.

**Pedidos:**

1. ~~**T02 (CORE)** — usar `convertTextBodyDetailed` + `textInheritanceFor` em `shapes.ts/textOf` e mesclar
   `raw`/`lost` na origem.~~ **ATENDIDO** pelo T02 (conferido em `shapes.ts`).
2. **Arquiteto** (não bloqueia) — formalizar o candidato a raster sem imagem (ex. `ObjectOrigin.rasterCandidate?:
RasterImage['reason']`, campo opcional) em vez da convenção `lost: 'raster:<motivo>'`; e registrar em FORMATO
   §6.2 os padrões que o importador omite (`lineSpacing` ausente = 100 %, `spaceBefore/After` ausente = 0).
3. **Arquiteto** (não bloqueia) — se o editor/CLI precisarem, expor `convertTextBodyDetailed`/`textInheritanceFor`
   no barril.
4. **Arquiteto (apoio de testes, não bloqueia)** — `test/support/context.ts`: o `fakeImportContext` não lê dimensões
   das imagens (mesmo pedido 1 do T02); o T03 contorna chamando `preloadSlideMedia` nos testes de textura.
5. **Arquiteto** (não bloqueia, documentação) — FORMATO §6.2: registrar que um trecho com `link.click` já vem com a
   aparência de link resolvida pelo importador (`color` = `hlink` do tema, `underline: 'sng'`), para o renderer e o
   editor não aplicarem estilo de link por cima.
6. **Arquiteto + T02** (não bloqueia, desempenho) — `FontCollector.has(family): boolean` em `context.ts` (implementação
   em `import.ts/createFontCollector` e no `memoryFonts` de `test/support`). O T03 troca a consulta `usage()` por
   `has` em `convert.ts/noteEmptyParagraphFonts` (1 linha), e o custo de ~0,3 s por episódio do SUB some.
7. **Arquiteto/T05** (não bloqueia, peso) — passo de projeto que tira o `text` de objetos cujo corpo não tem nenhum
   caractere E que nenhuma ação `setText`/`$text()`/regra do perfil usa como alvo. O T03 não sabe quais são os alvos.
   Ganho medido: até 963 KB de JSON cru por capítulo (tabela em "Corpos vazios"). Decidir com o editor (F7), que pode
   querer as caixas vazias com o estilo do PowerPoint.

## T04 — TIMING

**Pronto quando / testes:** PLANO_F0 T04 e `test/timing-convert.test.ts`. Inclui `tmFilter`, `fmla`
preservada (o `$` é o valor), `msSource`/`speed` com a precedência de `Transition`, `restart`,
armadilhas 2 e 3.

**Atualização do integrador (12/10/2026):** códigos do fim da onda 1 adotados (Pedido 3 abaixo atendido) — tudo o que
esta seção chama de `anim.behaviorUnsupported` com `data.approx` agora é `anim.approx` (filhos de `p:cTn` sem campo,
condição de início por evento/indefinida, `accumulate`, `p:progress`, `p14:*`/`repeatDur`, mídia com `repeatCount`), e
com `data.dropped`/alvo `spid` inexistente (efeito, comportamento, gatilho de sequência interativa, nó de mídia, `bldP`)
agora é `anim.targetMissing`; `anim.behaviorUnsupported` fica para o que não tem conversão. O `data` foi mantido. Nos
jogos: os 9 avisos de `p14:bounceEnd` do ep2 são `anim.approx` (`timing-real`). Duração de transição sem `p14:dur`
(Pedido 9): decidida pelo arquiteto como (b), na regra do formato; LETRA do typewriter (Pedido 7): grafema.

**Estado: FEITO (12/10/2026).** Arquivos: `src/timing/timing.ts` (API: `convertTiming`,
`convertTransition`, tipos), `timeline.ts` (timing), `transition.ts` (transição +
`resolveTransitionSound`), `values.ts` (valores OOXML puros), `prune.ts` (`pruneTimeline`). Testes:
`test/timing-convert.test.ts` (32, XML sintético) e `test/timing-real.test.ts` (2, originais com `skipIf`:
contagens × censo e durações de transição nos 6 arquivos; semântica do typewriter no Salve importado
inteiro). Portão da tarefa verde depois da 2ª rodada de correção (`npm run gate -- importer --paths packages/importer/src/timing packages/importer/test/timing-convert.test.ts packages/importer/test/timing-real.test.ts`:
typecheck ok, `vitest --project importer` 15/15 arquivos e 307/307 testes, prettier ok).

**Rodada de correção (revisão adversarial, 12/10/2026):** (1) o caso do typewriter fora do fim
calculado foi explicado errado — é divergência na contagem de LETRAS (code points × grafemas), não
atraso próprio; teste endurecido e Pedido 7; (2) som de transição com mídia ausente/ilegível não
derruba mais a importação; (3) filhos de `p:cTn` sem campo (`endCondLst`, `endSync`…) em qualquer
nível avisam; (4) `to` em texto de `p:set` numérico passa por `checkExpr`; (5) número de alvos de
parágrafo corrigido; (6) lista de filtros duplicada do runtime → Pedido 8 (atendido depois pelo
arquiteto: o importador usa `RENDERED_ANIM_FILTERS`/`NUMERIC_ANIM_ATTRS` do formato). Nos 6 originais
nada muda (mesmos avisos e contagens; nenhum desses casos ocorre lá).

**2ª rodada de correção (revisão adversarial, 12/10/2026):** (1) MAIOR — a duração das 185 Morph sem
`p14:dur` (2 s pela precedência do formato) contradiz os próprios originais, que indicam o `spd` (0,5 /
0,75 / 1 s): conferido de forma independente, evidência fixada em `timing-real.test.ts` e **Pedido 9**
ao arquiteto e ao Erick. O código NÃO muda (formato congelado; PLANO_F0, pergunta 5); (2) Pedidos 6 e 8
marcados como atendidos (com arquivo e linha); (3) teste sintético novo para 3 ramos sem cobertura:
`charRg` → `chars [st, end+1)`, `p:bg` → `background`, condição de início por evento/indefinida →
atraso + aviso aproximado.

**Como converte (decisões):**

| Ponto                                               | Regra adotada                                                                                                                                                                                                                                                                                                | Por quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `p:timing`/`p:transition` em `mc:AlternateContent`  | resolvidos pelo ramo entendido (`elementsResolved`)                                                                                                                                                                                                                                                          | 2 slides do ep2 têm o `p:timing` no `mc:Choice Requires="p14"` (`p14:bounceEnd`)                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| grupos da `mainSeq`                                 | 1 por `p:par` de topo; `auto` se `evt=onBegin` ou atraso numérico sem evento (o atraso da condição entra no efeito); senão `click` + `anim.clickInKiosk`                                                                                                                                                     | protótipo; censo: 2.366 automáticos + 1 de clique                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| grupos da `interactiveSeq`                          | sempre `trigger: 'click'` (cada clique no gatilho dispara o próximo)                                                                                                                                                                                                                                         | o `p:par` de topo grava `delay="0"`, mas o disparo é o clique; o runtime só usa a ordem                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `Effect.delay`                                      | soma dos atrasos dos `p:par` aninhados até o efeito (absoluto no grupo)                                                                                                                                                                                                                                      | o PowerPoint já grava "após o anterior" calculado (ex. 9 500)                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| condição de início de efeito ou de nó intermediário | só o atraso numérico conta; com `evt` (ex. `onEnd`) ou `indefinite` (= 0 ms) → o atraso + `anim.behaviorUnsupported` com `data.approx`/`data.evt`                                                                                                                                                            | o formato não tem início por evento; nenhum caso nos 6 originais (testado com XML sintético)                                                                                                                                                                                                                                                                                                                                                                                                                                |
| alvo                                                | alvo do 1º comportamento; comportamento com outro alvo leva `target`; `pRg` → `paragraphs` [st,end]; `charRg` → `chars` [st,end+1); `p:bg` → `background`                                                                                                                                                    | todos os 4.220 efeitos reais têm 1 alvo; 68 efeitos (340 comportamentos) com `pRg`                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| alvo fora de `spidToObject`                         | efeito (ou comportamento, ou sequência interativa, ou `bldP`) sai com aviso                                                                                                                                                                                                                                  | integridade: alvo sempre no slide                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| valores                                             | `strVal` fica TEXTO (expressão preservada byte a byte, inclusive `.3`); `fltVal`/`intVal` número; `fmla` preservada; tudo conferido com `checkExpr(…,'anim')` — inválida → `unsupported`; vale também para o `to` em texto de `p:set` em atributo numérico (`KNOWN_ANIM_ATTRS` menos `style.visibility`)     | o `$` do `fmla` é o VALOR (FORMATO §7.2): o importador não reescreve nada; expressão quebrada nunca chega ao runtime (o validador não confere expressões de animação)                                                                                                                                                                                                                                                                                                                                                       |
| filhos de `p:cTn` sem campo                         | `endCondLst` (ex. "repetir até o próximo clique"), `endSync`, `subTnLst`… em grupo, nó intermediário, efeito ou comportamento → `anim.behaviorUnsupported` com `data.approx` (o nó toca sem eles)                                                                                                            | "nada descartado em silêncio"; nos 6 originais só há `stCondLst`/`childTnLst`/`iterate` (efeitos) e `stCondLst` (comportamentos)                                                                                                                                                                                                                                                                                                                                                                                            |
| `tav@tm` ausente                                    | tempos distribuídos por igual                                                                                                                                                                                                                                                                                | SMIL `keyTimes` ausente (nenhum caso real)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `tmFilter`                                          | pares `t,p;…` (espaços livres, ponto inicial); inválido → ignorado com aviso                                                                                                                                                                                                                                 | 12 reais, todos válidos (10 `anim`, 2 `animEffect`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `animMotion`                                        | remove SÓ o `E` final isolado; números (com expoente) mantêm o texto original; comandos fora de M/L/C/Z, `E` no meio ou aridade errada → `unsupported`; `rAng` ≠ 0 → `rotateAngle`; `ptsTypes`/`rCtr` (só edição) descartados                                                                                | armadilha 2; 129 expoentes e 2 `E` finais reais                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `fill`                                              | efeito: omitido quando `hold` (padrão); comportamento: copiado (ausente = `remove`)                                                                                                                                                                                                                          | FORMATO §7.1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `p:bldP`                                            | `{ animBg: true/false, build? }` (explícito); `bldP` repetidos do mesmo spid (outro `grpId`) fundidos                                                                                                                                                                                                        | 3.263 `bldP` = 3.178 objetos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| mídia (`cMediaNode`)                                | `volume` = `vol`/100 000 (ausente = 0,5, padrão do esquema; `mute` = 0), `loop` = `repeatCount=indefinite`, `playAcrossSlides` = `numSld` ≠ 1, `hideWhenStopped` = `showWhenStopped="0"`, `fullscreen` = `fullScrn`                                                                                          | o T02 mescla em `MediaObject.media`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| transição                                           | tipos com campo: cut/fade/push/wipe/cover/pull/split/zoom/dissolve/circle, `p14:flash`, `p159:morph`; resto → `other` + `original` (`p14:ripple`, `p15:prstTrans`, `p:checker`…) + `transition.approx`                                                                                                       | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| duração                                             | `p14:dur` → `explicit`; elemento novo (`p14`/`p15`/`p159`) sem dur → `typeDefault` (`ms` = tabela por tipo, senão o `spd`); legado sem dur → `speed`; `speed` = `spd` bruto sempre que houver                                                                                                                | precedência normativa de `Transition` (formato congelado). **Contestada pelos originais** (Pedido 9): nenhum dos 1.985 `p14:dur` explícitos vale 500/750/1.000, o `spd` gravado é sempre a faixa da duração, e o Morph de 2 s aparece explícito 23 vezes. Ou seja, sem `p14:dur` o PowerPoint usa o `spd` em qualquer tipo. Hoje só o Morph sai diferente (185 transições em 2 s); os outros tipos novos sem dur (`p14:flash`, `p14:glitter`, `p15:prstTrans`) já caem no `spd` porque não estão em `TRANSITION_DEFAULT_MS` |
| `dir`                                               | gravado (com o padrão do esquema quando falta) só em push/wipe/cover/pull (`l`) e split/zoom (`out`)                                                                                                                                                                                                         | o runtime não precisa saber padrões OOXML                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| opções sem campo                                    | `TransitionResult.raw[<elemento>]` = `serializeXml` (ex. `p15:prstTrans prst`, `p:split orient`, `dir` das `p14:*`)                                                                                                                                                                                          | "nada descartado"; o T02 grava em `SlideOrigin.raw`                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| avanço                                              | `onClick` = `advClick` (padrão 1) — o quiosque é do player (`PlayerSettings.kiosk`); `afterMs` = `advTm`                                                                                                                                                                                                     | não duplicar a regra do quiosque no dado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| som da transição                                    | `TransitionResult.pendingSound` + aviso `transition.sound`; `resolveTransitionSound(sctx, tr)` lê os bytes, registra o asset e preenche `transition.sound`; parte de mídia ausente no pacote (ou leitura que falha) → aviso `transition.sound` com `data.dropped: 'sound'` e transição sem som — nunca lança | `convertTransition` é síncrona (contrato) e a leitura do pacote é assíncrona; um som quebrado não pode abortar a importação inteira                                                                                                                                                                                                                                                                                                                                                                                         |
| objetos removidos depois                            | `pruneTimeline(timeline, exists)` (puro) tira efeitos/comportamentos/sequências/`build` órfãos                                                                                                                                                                                                               | regras `remove` rodam DEPOIS do timing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**Medido nos 6 originais** (`timing-real.test.ts`, ~6,6 s para 4.340 slides com leitura do ZIP):

| Item                                         | Censo                                                                                     | Importado                                                                                                                                                                                                                    | Nota                                                                                                                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| efeitos main/ep1/ep2/ep3/salve/jantar        | 52/1116/1054/190/1723/80 = 4.215                                                          | 52/1116/**1059**/190/1723/80 = **4.220**                                                                                                                                                                                     | +5 no ep2: os 2 slides com `p:timing` em `mc:AlternateContent` (o script do censo fazia `find('p:timing')`); SEM eles = censo exato (o teste confere as duas coisas) |
| comportamentos                               | anim 5.939, set 4.041, animEffect 1.986, animRot 213, animMotion 60, cmd 35, animScale 18 | anim **5.945**, set **4.044**, animEffect 1.986, animRot 213, animMotion **62**, cmd 35, animScale 18; **0 `unsupported`**                                                                                                   | +6 anim, +3 set, +2 animMotion = os mesmos 2 slides                                                                                                                  |
| classes                                      | entr 3.797, exit 244, emph 79, path 60, mediacall 35                                      | entr 3.800, exit 244, emph 79, path 62, media 35                                                                                                                                                                             | idem                                                                                                                                                                 |
| iterate                                      | 1.290 + 711 + 34 + 34 + 12 + 3 = 2.084                                                    | 2.084 (0/527/689/154/714/0)                                                                                                                                                                                                  | =                                                                                                                                                                    |
| transições                                   | fade 2.017, Morph 251, flash 49, push 13, … nenhuma 1.929                                 | iguais (71 exóticas → `other`)                                                                                                                                                                                               | =                                                                                                                                                                    |
| sem `p14:dur`                                | 185 Morph, "178" fade                                                                     | 185 Morph `typeDefault` (108 sem `spd` = fast, 55 slow, 22 med), **180** fade `speed` (138 slow + 40 fast + 2 med)                                                                                                           | a tabela `transition_dur_by_type` do censo corta em 14 linhas e omite a de `spd=med` (2). Duração das 185 Morph: Pedido 9                                            |
| `p14:dur` explícito                          | —                                                                                         | 1.985: nenhum em 500/750/1.000; 700 × 150; Morph 2.000 × 23; `spd` = faixa da duração em todos (≤ 500 fast, ≤ 750 med, senão slow)                                                                                           | evidência do Pedido 9, fixada no teste                                                                                                                               |
| `advClick=0` / `advTm`                       | 4.334 / 817                                                                               | 4.334 / 817                                                                                                                                                                                                                  | =                                                                                                                                                                    |
| `interactiveSeq` / `tmFilter` / nós de mídia | 4 / 12 / 31                                                                               | 4 / 12 / 31                                                                                                                                                                                                                  | =                                                                                                                                                                    |
| avisos                                       | —                                                                                         | `transition.approx` 71, `anim.behaviorUnsupported` 9 (todos `p14:bounceEnd`/`presetBounceEnd` dos 2 slides em AlternateContent, `data.approx`), `anim.clickInKiosk` 1, `anim.filterApprox` 1 (`wedge`), `transition.sound` 1 | o som (WAV do ep2) vira asset via `resolveTransitionSound`                                                                                                           |
| alvos inexistentes                           | —                                                                                         | 0 (com o mapa de todos os `cNvPr` da árvore)                                                                                                                                                                                 | —                                                                                                                                                                    |

**Medido ponta a ponta** (`importProject` dos 3 jogos, sem gravar, com T02/T03/T05 integrados):

- Efeitos nos projetos: SUB 52/1.115/1.059/190, Salve 1.723, JANTAR 79 = **4.218** = 4.220 − 1 (ep1.s525:
  "Aparecer" do shape técnico `Dial`, removido pela regra do perfil — a remoção do shape tem
  `cleanup.removed`; o efeito sai junto pelo `pruneTimeline` chamado em `removeObjects` do T05, que
  relata o que saiu em `data.timeline`, ver Pedido 6) − 1 (JANTAR, slide oculto 1.046 removido como
  rascunho, `privacy.draftDropped`). Avisos de tempo iguais aos da tabela (`transition.approx` 53 + 7 + 11 =
  71, `anim.behaviorUnsupported` 9, `anim.clickInKiosk` 1 — ep1.s453, mídia —, `anim.filterApprox` 1,
  `transition.sound` 1) + `anim.triggerMediaDropped` 4 (T05).
- **Typewriter × PowerPoint** (2º teste de `timing-real.test.ts`): no Salve, 676 efeitos "após o anterior"
  seguem um typewriter; o atraso que o PowerPoint gravou neles = fim calculado com os dados importados
  (atraso absoluto + `iterate` do T04, letras do T03, FORMATO §7.3) em **675/676**. O que sobra
  (salve.s456, efeito cTn 11, sem atraso próprio: `cond delay` 1.050 no `p:par`, comportamentos com
  atraso 0) começa **+300 ms** depois do fim normativo porque o PowerPoint conta as LETRAS por **code
  point** não-branco e a regra do FORMATO §7.3 (`countIterationUnits`) conta **grafemas**: o
  typewriter anterior (Expandir por letra, 10 %, D = 250 ms → 25 ms por letra) tem texto com emoji
  (setas com o seletor de variação U+FE0F e U+1F501) = 21 grafemas e 33 code points; o PowerPoint
  gravou 250 + 32 × 25 = 1.050 (com grafemas daria 750). Contando code points, **676/676** batem
  exatamente (UTF-16 daria 35 e não bate). Confirma em dado real a soma dos atrasos e o intervalo
  `fraction × D`; a contagem de letras bate com a regra normativa em todo texto sem emoji. O teste
  exige igualdade exata com uma lista explícita de exceções (`KNOWN_LETTER_DIVERGENCES`, hoje só
  salve.s456 cTn 11) e confere que, por code points, TODOS batem — uma divergência nova falha. Em
  todos os 2.084 typewriters por letra, só 2 têm grafemas ≠ code points: salve.s456/11 (21 × 33) e
  ep2.s1714/25 (37 × 38, um símbolo seguido de U+FE0F; nenhum efeito "após o anterior" depois dele para conferir).
  Decisão da regra: Pedido 7.

**Desvios do contrato:** `TransitionResult` ganhou dois campos OPCIONAIS (`raw`, `pendingSound`), e há
duas funções internas novas (`resolveTransitionSound` em `timing/transition.ts`, `pruneTimeline` em
`timing/prune.ts`) — NÃO reexportadas por `timing.ts` (o barril não muda). Avisos sem código próprio
usam `anim.behaviorUnsupported` com `data.dropped` (`effect`/`behavior`) ou `data.approx: true`.

**Pendências:** `p14:bounceEnd` (2 slides do ep2) sem campo no formato: convertido sem o "quique
final" (= o `mc:Fallback` do próprio PowerPoint), com aviso. Som em `p:audio` dentro de um efeito
(`sndTgt`) e `animClr` viram aviso/`unsupported` (nenhum caso real). Regra de LETRA do typewriter
(grafemas × code points do PowerPoint) depende do Pedido 7: hoje 2 typewriters (salve.s456/11 e
ep2.s1714/25) terminam mais cedo que no PowerPoint (até 300 ms). Duração das Morph sem `p14:dur`
depende do Pedido 9: hoje as 185 tocam em 2 s, contra 0,5 a 1 s segundo a evidência dos originais.

**Pedidos:**

1. ~~**T02 (`convertSlide`)**: mesclar `tr.raw` em `SlideOrigin.raw`; `resolveTransitionSound`~~ —
   **atendido** pelo T02 (conferido nos projetos importados: 1 som de transição com asset em
   `project.assets`; `SlideOrigin.raw` com as opções de 27 transições em 10 elementos `p14`/`p15`).
2. ~~**T05/T02**: chamar `pruneTimeline` depois de remover objetos~~ — **atendido** pelo T02
   (`pruneDanglingTimeline` em `import.ts`, com `cleanup.removed`). O Pedido 6, que completava este,
   também foi atendido.
3. **Arquiteto**: códigos novos em `WARNING_CODES` — `anim.targetMissing` (efeito/comportamento/
   sequência/`bldP` descartado por alvo inexistente) e `anim.approx` (recurso de tempo aproximado:
   `p14:bounceEnd`, condição por evento, `accumulate`, `repeatDur`) — hoje em `anim.behaviorUnsupported`.
   Decidir se `resolveTransitionSound`/`pruneTimeline` entram na API pública (barril). Hoje o T02
   (`import.ts`) e o T05 (`actions/shape-rules.ts`) importam direto de `timing/`.
4. **Arquiteto/T13 (docs)**: os números de referência do PLANO_F0 T04 vêm do censo, que não viu os 2
   `p:timing` em `mc:AlternateContent` do ep2: totais reais 4.220 efeitos, 5.945 anim, 4.044 set,
   62 animMotion; fade sem `p14:dur` = 180 (não 178).
5. **T07/T08 (FYI)**: caminhos de movimento chegam com números em notação científica e ponto inicial
   (ex. `-1.5E-6`, `.25`) e podem terminar em `Z`; 2 dos 12 `tmFilter` reais não são monótonos
   (`0,0; .2,.5; .8,.5; 1,0` — sobe e volta, no `animEffect` do Pulse), como o formato permite.
6. ~~**T05 (`actions/shape-rules.ts`, `removeObjects`)**: trocar a poda própria da timeline por
   `pruneTimeline` (manter grupos `click` vazios, que são passos do auto-avanço) e relatar o que saiu~~
   — **atendido** pelo T05: `actions/shape-rules.ts` importa `pruneTimeline` (l. 44) e o chama por objeto
   removido (l. 119), mantém os grupos e devolve o que saiu, que vai para o aviso em `data.timeline`
   (l. 507-517).
7. **Arquiteto (`format/src/rules.ts`, FORMATO §7.3)** — decidir a regra de LETRA de
   `iterationUnits`/`countIterationUnits`: o PowerPoint conta **code points** não-brancos (o
   seletor de variação U+FE0F conta como letra; um caractere fora do BMP conta 1), a regra atual conta
   **grafemas**. Evidência (medida nos originais, ver "Typewriter × PowerPoint"): com code points os
   676 efeitos "após o anterior" do Salve batem exatamente; com grafemas, 675 (salve.s456 +300 ms).
   Typewriters afetados nos 6 jogos: salve.s456/11 (21 grafemas × 33 code points) e ep2.s1714/25
   (37 × 38). Opções: (a) code points não-brancos, como o PowerPoint — o render teria de dividir o
   DOM também por code point (o U+FE0F vira uma "letra" invisível que só ocupa tempo); (b) manter
   grafemas como desvio aceito (o typewriter com emoji termina até 300 ms antes do original). Se
   mudar, `KNOWN_LETTER_DIVERGENCES` em `timing-real.test.ts` fica vazia (o teste segue verde).
8. ~~**Arquiteto (formato)**: fonte única para os filtros de `animEffect` que o runtime desenha e para
   os `KNOWN_ANIM_ATTRS` numéricos (texto = expressão), antes duplicados entre runtime e importador~~ —
   **atendido** pelo arquiteto: o formato exporta `NUMERIC_ANIM_ATTRS` e `RENDERED_ANIM_FILTERS`
   (`format/src/types/timeline.ts`, l. 144-161). O importador usa os dois (`timing/timeline.ts`, l. 29-33,
   79 e 86) e o runtime confere as mesmas fontes (`runtime/test/core-runtime.test.ts`, l. 213-229). Não
   há mais cópia.
9. **Arquiteto + Erick (`format/src/rules.ts` / `constants.ts` / doc de `Transition`; PLANO_F0,
   pergunta 5)**: decidir a duração de transição sem `p14:dur`. Hoje a precedência normativa dá às 185
   Morph sem `p14:dur` o padrão do tipo (`TRANSITION_DEFAULT_MS.morph` = 2.000 ms, [INFERIDO]). Os 6
   originais indicam que o PowerPoint usa o `spd` (fast 500 / med 750 / slow 1.000; ausente = fast) em
   QUALQUER tipo. Evidência, medida direto do XML e conferida de forma independente da revisão
   (`timing-real.test.ts` fixa os números):
   - dos **1.985** `p14:dur` explícitos (22 valores distintos, de 100 a 6.250), **nenhum** vale 500, 750
     ou 1.000, embora 700 (o padrão do Esmaecer) apareça 150 vezes;
   - o `spd` gravado é **sempre** a faixa da duração (100/250/350 → sem `spd` = fast; 700 → med;
     ≥ 800 → slow), em todos os 1.985;
   - o Morph de 2 s, que seria o "padrão do tipo", aparece **explícito** 23 vezes (`dur=2000
spd=slow`), então o PowerPoint não omite esse padrão;
   - Push e Wipe, cujo padrão na interface é 1 s, aparecem sem dur com `spd` slow (6 Push, 2 Wipe), o
     que é coerente com a mesma regra.

   Leitura: o PowerPoint só omite `p14:dur` quando a duração é exatamente a do `spd`. Com a regra atual,
   o mesmo XML `spd="slow"` sem dur vale 1.000 ms num `p:fade` e 2.000 ms num `p159:morph`. Pela
   evidência, as Morph sem dur duram 500 ms (108, sem `spd`), 1.000 ms (55, slow) e 750 ms (22, med),
   ou seja, de 2 a 4 vezes mais rápidas que o importado. Por capítulo: 82 no ep1, 73 no ep2, **27 no
   ep3, o piloto da F1**, e 3 no Salve. Dessas, 169 têm `advTm=0`: são Morph encadeados, como as
   cutscenes em que o personagem anda de slide em slide. Nesses casos, o ritmo da cena é a própria
   duração da transição. Nem o protótipo bate com a evidência: ele usa
   2.000 ms só quando faltam `p14:dur` e `spd` (os 108 casos), e o `spd` nos demais.

   Proposta: "sem `p14:dur` → duração pelo `spd` (ausente = fast), em qualquer tipo". Formas de aplicar:
   - **(a) No importador.** Gravar `msSource: 'speed'` e `ms = TRANSITION_SPEED_MS[spd ?? 'fast']` para
     todo tipo sem dur. São 3 linhas em `convertType` (`timing/transition.ts`), e o T04 aplica assim
     que houver decisão. Continua valendo "185 Morph com `msSource` ≠ `explicit`", mas o teste "Morph
     sem duração (`typeDefault`)" do PLANO passa a ser `speed`. Exige reimportar e mudar o comentário
     normativo de `Transition`.
   - **(b) No runtime, sem reimportar.** Em `transitionDurationMs`, o caso `typeDefault` passa a ser
     `tables.type[t.type] ?? tables.speed[t.speed ?? 'fast']`, e `morph` sai de `TRANSITION_DEFAULT_MS`.
     Atenção: tirar `morph` da tabela NÃO basta, porque o fallback atual é `t.ms` e o importador gravou
     `ms` = 2.000 nessas 185. O `speed` bruto já está gravado quando há `spd`; quando não há, vale fast.

   Com (b), o `ms` gravado (2.000) continua diferente do que toca até uma reimportação. O editor deve
   mostrar `transitionDurationMs(t)`, não `t.ms`. Para conferir o resultado: `timing-convert.test.ts`
   fixa a regra ATUAL (`transitionDurationMs(morph slow sem dur)` = 2.000) e `timing-real.test.ts`
   fixa `morph:typeDefault` = 185. Com a decisão, essas linhas mudam (para 1.000, e para `morph:speed`
   se for (a)).

## T05 — LOGIC

**Pronto quando / testes:** PLANO_F0 T05 e `test/logic-actions.test.ts`. Inclui `advance` (setas de
fala → `tapAnywhere`), `ui` (regras `system`, `objectUi`), `Despausar → resume`, `assassinar` via
`defer`, `slideChoices` em ordem visual, parâmetros da tabela acima, `bgm` explícito em toda a zona,
patches por ID estável com `test`/`sourceHash`, armadilha 4.

**Atualização do integrador (12/10/2026):** `DATA_PARSE`/`DATA_IGNORED` (`actions/data.ts`) agora são `data.file` e
`data.ignored` (Pedido 6 atendido pelo arquiteto, adotado aqui; teste `logic-project`). Nos jogos: os 7 saves do jogador
em `Data/` do SUB são `data.ignored` (o `cleanup.removed` do SUB caiu de 324 para 317 — só shapes e animações); 0
`data.file`. `MacroUsage.byRule` (Pedido 7) é preenchido pelo coletor (arquiteto). Importação de ponta a ponta dos 3
jogos com as macros resolvidas ≥ critério e os links mortos relatados: seção Integração.

**Estado (12/10/2026): FEITO + 2 rodadas de CORREÇÃO de revisão adversarial.** Portão da tarefa verde
(`npm run gate -- importer --paths packages/importer/src/{actions,vba,report,profiles} packages/importer/src/patches.ts
packages/importer/test/logic-*.test.ts`: typecheck ok; `vitest --project importer` 15 arquivos / 314 testes, nenhum
pulado, 261 s com a máquina compartilhada; prettier dos caminhos do T05). Testes do T05: `logic-rules` (93: TABELA de
casos com TODAS as regras de macro e de shape dos 3 perfis + teste de cobertura que falha se entrar regra sem caso),
`logic-actions` (28: regras, templates, links nativos, `applyShapeRules`, parâmetros, `removeObjects`), `logic-vba`
(12: MS-OVBA com os vetores §3.2, CFB sintético, procedimentos, literais de texto), `logic-project` (8: música, faixas,
`.lab`, imagens de tabela, nome aproximado), `logic-patches` (11: patches, validação, referência pendurada, relatório),
`logic-real` (5, originais com `skipIf`, inclusive a checagem de privacidade dos arquivos do T05).

**Rodada de correção 2 (revisão adversarial, `needs_fixes`)** — cada achado conferido antes:

| Achado (gravidade)                                                         | Conferido                                                                                                                                                                                                                                                                                                                                                                                                                                               | Correção                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| conteúdo real em fixture e comentário do T05 (maior)                       | CONFIRMADO (script do revisor + varredura própria, mais larga): nome do 1º inimigo do ep1 no teste do marcador de batalha; carta e PNG reais no comentário de `params.ts`; MAIS 2 nomes de faixa reais (com o volume real) no teste de música do `logic-vba`, o nome de um parâmetro do VBA real no VBA sintético do `logic-rules`, 2 nomes da tabela de tipos no `logic-project`, nome de faixa em comentário (`music.ts`, `logic-real`) e nesta seção | nomes inventados (`InimigoTeste`, `FaixaTeste`, `TemaA`/`TemaB` com volume 40, `CartaX`→`CartaXx`, `Extra`, `Pedra`/`Vento`); o `logic-real` lê a faixa do game over do PERFIL e confere que ela toca nos 3 slides de game over; **novo teste de privacidade** no `logic-real` (3 588 textos reais × 21 arquivos; ver "Privacidade" nas decisões) |
| `dropClick` avisava `cleanup.removed` com o código novo disponível (menor) | CONFIRMADO: 9 avisos no `importProject` real (ep2 574–577, 619–623)                                                                                                                                                                                                                                                                                                                                                                                     | `action.dropped` (teste unitário + `logic-real` cobra os 9 slides); `cleanup.removed` do SUB 333 → 324                                                                                                                                                                                                                                            |
| imagem por nome aproximado só no log (menor; DIRECAO #15)                  | CONFIRMADO: 0 avisos no `report.json`                                                                                                                                                                                                                                                                                                                                                                                                                   | `data.imageApprox` (info) por linha resolvida por alias OU aproximação, com `{table, row, file, via, distance}`; SUB: 3 (`approx`, distâncias 2/1/1)                                                                                                                                                                                              |
| CONTRACT com Pedidos 1 e 2 como pendentes (menor)                          | CONFIRMADO: `import.ts` passa `{ tables }`; formato tem os 2 códigos e `byRule`                                                                                                                                                                                                                                                                                                                                                                         | Pedidos 1 e 2 marcados atendidos; `draftTables` documentado como rede de segurança; `report.html` mostra `regra ×N` com `byRule`; Pedido 7 (T02 preencher `byRule`)                                                                                                                                                                               |
| avisos de dados com `vba.parse` (menor, opcional)                          | CONFIRMADO: não há código de dados no catálogo                                                                                                                                                                                                                                                                                                                                                                                                          | códigos centralizados em `DATA_PARSE`/`DATA_IGNORED` (`data.ts`) + `data.file` no aviso de arquivo; Pedido 6 (códigos de dados)                                                                                                                                                                                                                   |

**Rodada de correção 1 (revisão adversarial, `needs_fixes`)** — cada achado conferido nos dados reais antes:

| Achado (gravidade)                                                                 | Conferido                                                                                                                                                                     | Correção                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| regra `df-of` apagava a fala do arco 771–858 do ep1 (bloqueio)                     | CONFIRMADO: 48 slides do ep1 (771–858), 37 DF + 43 OF, 75 visíveis com texto; o `DF/OF` do VBA só existe no ep2/ep3, que não têm esses shapes                                 | regra removida (os dois shapes ficam: contorno do DF + preenchimento do OF, como o render do PowerPoint); `logic-real` cobra 0 shapes visíveis com texto removidos e 48 slides / 80 DF+OF                                                |
| 91 falas do ep1 sem tocar-em-qualquer-lugar (maior)                                | CONFIRMADO: mesma seta de fala com link NATIVO (89 `nextslide`, s55 `sldjump`) e s9 com `Slide1.NovoJogo`; 179/179 setas nativas do modelo estão em slide de fala; ep2/ep3: 0 | regras `dlg-nativa-next`/`dlg-nativa-salto` (`jump:*`, só ep1, nome do modelo) + `advance` em `new-game-ep1`; os 91 slides viram `tapAnywhere` (todos com fala)                                                                          |
| estado da última batalha visível nos 17 slides de batalha (menor)                  | CONFIRMADO: AddRem/AddRemIni/SuaCarta/CartaDele visíveis; `Bloqueio` já vem oculto nas batalhas e é VISÍVEL de propósito nas introduções (119, 244)                           | regra `batalha-estado` (`objectHidden`, ep1/ep2) SEM o `Bloqueio` (escondê-lo apagaria a introdução); o "5" já vem oculto                                                                                                                |
| labirintos de hover do JANTAR sem zona de início (menor)                           | CONFIRMADO: 215 (33 hovers → 214) e 525 (hover no fundo → 523)                                                                                                                | `params.slides.cap1`: 525 = quadrado de entrada `Imagem 7`; 215 = retângulo (pt) no bolsão livre onde o cursor entra (nenhum shape marca a entrada; conferido sem tocar nenhuma cobra). `touchStartZone` aceita retângulo                |
| `applyPatches` sem validar e sem checar referências (menor)                        | CONFIRMADO                                                                                                                                                                    | cada patch passa por `validatePatchFile` antes; commit recusa referência pendurada nova (slide/objeto inexistente; alvo local fora do slide; objeto apagado que OUTRO slide usa; `start`/`pauseSlide` do projeto) com `patch.testFailed` |
| `removeObjects` apagava grupo `click` vazio, sem contagem (menor; Pedido 6 do T04) | CONFIRMADO                                                                                                                                                                    | usa `pruneTimeline` do T04 (grupos ficam); `cleanup.removed` leva `data.timeline` (1 caso real: `Dial` do ep1.s525, 1 efeito + 1 `build`)                                                                                                |
| testes fracos (menor)                                                              | CONFIRMADO                                                                                                                                                                    | `logic-rules` (tabela com todas as regras) + `logic-real`: toda fala visível é `tapAnywhere`, nada visível com texto removido, estado de batalha oculto, `$vba` resolvido, zonas do JANTAR                                               |
| Salve: tecla G no menu do 413 (menor)                                              | CONFIRMADO: `Core.TemG` + laço `Dlg` (só com `Caixa`); o 413 tem GT sem G                                                                                                     | `slideInput.chart` saiu do `GT` e foi para a regra `G` (lê o destino por `$slide(text:GT)`): 106 fichas = 106 G                                                                                                                          |
| conteúdo real no perfil do repositório (menor; Pedido 4)                           | CONFIRMADO                                                                                                                                                                    | mensagens e códigos agora são LIDOS do VBA do original (`$vba`/`$vbaq`); os 3 nomes de carta divergentes saíram (`images.approx`). Resto: ver Pedido 4                                                                                   |

Igualdade medida (importProject real, antes × depois, slide a slide): só mudaram os 91 slides de fala do ep1, os 48
com DF/OF, os 17 de batalha (`hidden`), o 413 do Salve (`input`) e os 215/525 do JANTAR (`touch`). As mensagens e os
códigos vindos do VBA saíram idênticos aos literais antigos; as 3 cartas acharam os mesmos arquivos (mesmos AssetIds).

**Módulos** (barril inalterado; o que sai é o que `actions/actions.ts` lista + `vba.ts`, `report.ts`, `patches.ts`):

| Arquivo                  | Conteúdo                                                                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `actions/hyperlink.ts`   | `convertHyperlink` (shape e trecho), `classifyHyperlink`, pseudo-macros `jump:*`; armadilha 4 (`ppaction://media` em gatilho de `interactiveSeq` → `anim.triggerMediaDropped`)                                |
| `actions/macros.ts`      | `applyMacroRules`/`resolveMacro` (macro inexistente no VBA → `action.macroMissing`; sem regra → `unsupported` + `action.macroUnresolved`), tratadores embutidos (tabela acima)                                |
| `actions/template.ts`    | `expandTemplate` (+ validação da ação expandida com o validador do formato), `expandJson`, `expandTemplateString`; extensões `$id`, `$shapeText`, `$target`, `$vba`, `$vbaq`                                  |
| `actions/shape-rules.ts` | `applyShapeRules` (ordem normativa no topo do arquivo), `removeObjects` (poda com o `pruneTimeline` do T04 + escolhas/zona de toque; devolve o que saiu da timeline)                                          |
| `actions/music.ts`       | `parseMusicProcedure`, `extractMusicZones`, `zoneAt`, `applyMusicZones`                                                                                                                                       |
| `actions/data.ts`        | `.lab` → `data/<tabela>.json` + iniciais de `Data/Default`; imagens por linha (`images`, `imageAliases`, `images.approx`), tabelas de pasta (`imageTables`), `editDistance`                                   |
| `actions/project.ts`     | `runLogicProjectPasses` (perfil → música → dados), `applyProfileParams`, `musicTrackResolver`, `vbaExportFiles`                                                                                               |
| `actions/params.ts`      | leitura tipada de `MacroRuleProfile.params` (tabela abaixo)                                                                                                                                                   |
| `actions/xmlshapes.ts`   | índice dos shapes do XML original por slide (nomes, grupos, texto, links, gatilhos) — as regras leem o XML, não os campos `origin`                                                                            |
| `vba/vba.ts`             | `readVbaProject` (CFB via `cfb` + stream `dir` + `PROJECT`), `decompressOvba` (MS-OVBA §2.4.1), `listProcedures`, `hasProcedure`, `procedureBody`, `moduleProcedures`, `vbaStringLiterals`, `procedureString` |
| `report/report.ts`       | `buildReport` (validado), `renderReportHtml` (autocontido, pt-BR, claro/escuro, sem caminhos), `macroSummary`, `weightOf`                                                                                     |
| `patches.ts`             | `applyPatches` (cada patch validado antes; atômico; `test` falho/resultado inválido/referência pendurada → `patch.testFailed`; `sourceHash` → `patch.targetLost`; `hash` → `patch.convertedChanged`)          |
| `profiles/*.json`        | `subteste` (62 regras de macro, 18 de shape, 24 slides por número, 6 módulos), `salve` (13 de shape, 3 slides, cirurgia), `generic` (JANTAR: 5 de macro, 1 de shape, 2 slides, `onEnd: loop`)                 |

**Parâmetros de perfil do T05** (além da tabela geral; `actions/params.ts`):

| Chave                                     | Efeito                                                                                                                                                                                                                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slides[cap][nº VBA]`                     | o `Select Case CurrentSlide`: `kind`, `tags`, `onEnter`, `advance`, `challenge` (+`checkpoint`), `hide`, `remove`, `windowsOnly`, `click`, `dropClick` (aviso `action.dropped`), `choices` (nomeados), `touchStartZone` (regex de nomes OU retângulo `{x,y,w,h}` em pt) |
| `advanceLock {shape, macros}`             | trava `Dial` do SUB: com texto, os objetos com essas macros não viram `ui` num slide de fala                                                                                                                                                                            |
| `challengeCheckpoints {módulo: template}` | checkpoint padrão do desafio (batalha: `$slide(-2)` = introdução com a `BattleMusic`)                                                                                                                                                                                   |
| `music`                                   | `procedure`, `holdTags` (batalhas herdam a faixa), `cueShape` (`BattleMusic`), `gameOverTrack` (faixa do game over), `silentChapters`, `noLoop`, `defaultVolume`, `dir`                                                                                                 |
| `data`                                    | `tables[] {file, id, fields?, key?, images? {dir, field?, approx?}}`, `variables[] {file, name? \| fields?}`, `ignore[]`, `imageAliases`, `imageTables[] {id, dir}`                                                                                                     |
| `modules`, `input`, `textInputVariable`   | `Project.modules` (balanceamento + variante `original`), `Project.input.bindings`, nome da variável do TextBox ActiveX (`{chapter}_{name}`)                                                                                                                             |

Extensões de template (documentadas em `template.ts`): `$id(Nome)` (ObjectId de um shape do slide), `$shapeText`,
`$target` (destino do link nativo nas regras `jump:*`), `$vba(Proc,N)` (N-ésimo literal de texto, 1-based, do corpo do
procedimento no VBA do ARQUIVO; chaves dobradas, para `message`/`setText`) e `$vbaq(Proc,N)` (o mesmo como literal de
EXPRESSÃO, com escapes). Pseudo-macros `jump:nextslide|previousslide|firstslide|lastslide|endshow|lastslideviewed|
sldjump|media|url`: o perfil pode tratar links NATIVOS (ex. "Voltar ao menu inicial" do game over do ep2/ep3 =
`firstslide` com o slide 1 oculto → `endShow`; setas de fala nativas do ep1 e do JANTAR → `advance`).

**Decisões (com motivo):**

- **Regras reavaliadas sobre o XML original** (`xmlshapes.ts`), não sobre `origin` dos objetos convertidos: o
  `applyShapeRules` não depende de detalhes do CORE e vê grupos/nomes como o VBA via. Estado por `SlideContext`
  (WeakMap), nunca entre slides; edições em outros slides só por `ctx.defer`.
- **Avanço de fala**: todas as setas `advance` de um slide com as MESMAS ações → `tapAnywhere` + `tapActions`; seta
  `ui` + `advance-button`; `kind: 'dialogue'` se nenhum tipo foi dado (informativo). Destinos diferentes → sem
  promoção + aviso. Num slide `tapAnywhere`, todo objeto com clique DIFERENTE de `tapActions` vira `ui` (continua
  clicável), salvo os travados por `advanceLock`. Regras `system` → `ui`. A seta de fala com link NATIVO do ep1 é
  reconhecida pelo NOME do modelo (`Seta: Entalhada para a Direita N`/`Triângulo isósceles N`) e só no ep1: no ep2/ep3
  esses nomes com link nativo não existem e outros nomes (ex. `Seta para a direita N`) são navegação de cenário.
- **DF/OF ficam como estão** (dois shapes sobrepostos = texto com contorno): o renderer reproduz exatamente o
  PowerPoint; fundir num texto com contorno é melhoria de edição (F5), não de importação.
- **Estado salvo de batalha**: só o que o `PreSetarSld` escondia E aparece visível no arquivo (dano/cartas jogadas).
  `Bloqueio` fica com a visibilidade do arquivo (oculto nas 17 batalhas; visível nas introduções, de propósito).
- **Zona de início sem shape** (JANTAR 215): retângulo em pt onde o cursor está ao entrar (o triângulo clicado no
  213/214), recortado no bolsão livre — o gesto não pode começar em cima de uma cobra nem perto da saída.
- **Resolvida × pendente**: ações só `unsupported` (interface de módulo da F2b: carta, passar a vez, deck, loja) =
  pendente. Categoria da regra = a da MACRO (o `MacroUsage` agrega por macro): `nomeInvalido` é `nav` (o uso quebrado
  vira aviso), `drop` = só links mortos e `NaoInterrompErros`.
- **Música**: `bgm` explícito em TODOS os slides de cada zona (primeiro `Case` que contém o slide vence — faixas
  sobrepostas do ep1); `StopAll` = `null`; batalhas (`holdTags`) herdam a faixa do slide anterior (o VBA saía sem
  trocar); game over toca a faixa `gameOverTrack` do perfil; launcher em silêncio. Volumes do VBA normalizados (faixa = maior volume dela ÷ o
  maior do projeto; cue = zona ÷ faixa). Faixa sem arquivo → aviso e o `bgm` sai (nunca referência pendurada).
- **Dados**: `.lab` dirigido pelo perfil (o importador não adivinha colunas); saves do jogador (`P1.lab`, `Stats.lab`…)
  ignorados com aviso `data.ignored`; `.lab` ausente, inválido ou não mapeado → `data.file` (constantes
  `DATA_IGNORED`/`DATA_PARSE` de `data.ts`; códigos criados pelo arquiteto no fim da onda 1 — Pedido 6). Cartas ganham
  `image` (AssetId, origem `Cartas/<arquivo>` relativa a `Data/`); nome divergente do arquivo (3 cartas — DECISOES #10)
  resolvido por `images.approx: 2`: o ÚNICO arquivo livre da pasta a até 2 edições (sem acentos/maiúsculas; empate →
  ausente, não chuta) — os nomes reais não ficam no perfil (`imageAliases` explícito continua valendo e vem antes).
  Cada linha resolvida por alias ou aproximação gera `data.imageApprox` (info; `data` = `{table, row, file, via:
'alias'|'approx', distance}`), além do log. Ícones dos tipos viram a tabela `tipos`. Tabela de pasta: `sourceHash` =
  FNV-1a da lista `nome:bytes`.
- **Mensagens e códigos do jogo vêm do VBA** (`$vba`/`$vbaq`), não do perfil: o perfil guarda só ONDE estão
  (procedimento + posição do literal). VBA sem o literal → `unsupported` + aviso (`logic-real` cobra que todos resolvem).
- **Patches**: cada um validado antes (o chamador pode não ter validado o arquivo); atômicos (cópia; qualquer falha
  descarta tudo); resultado que o validador recusaria OU que cria referência pendurada nova (inclusive apagar objeto que
  outro slide referencia — índice reverso montado só quando um patch tira objeto) não é aplicado
  (`patch.testFailed` em vez de derrubar a importação na validação final). Tabelas: o `importProject` passa
  `extra.tables` (Pedido 1 atendido); sem ele, `applyPatches` usa o conteúdo que `runLogicProjectPasses` gerou para o
  MESMO rascunho (registro interno `draftTables`, mantido como rede de segurança para outros chamadores). As correções
  da DECISOES #10 que dependem de IDs/textos reais ficam em `local/projects/<id>/patches/decisoes-10.json` (privado;
  gerador em scratch, reprodutível).
- **Privacidade dos arquivos do T05** (CLAUDE.md #2/#3, DIRECAO #27): fixtures e comentários usam nomes inventados
  (`InimigoTeste`, `TemaA`, `CartaX`…). O `logic-real` cobra isso: nenhum texto real dos 3 jogos (chaves e textos das
  tabelas, nomes de faixa, frases dos literais do VBA, textos dos slides) aparece em `src/{actions,vba,report}`,
  `patches.ts`, `profiles/index.ts`, `test/logic-*.test.ts` nem nesta seção. Os perfis JSON ficam de fora da checagem
  (e o que eles citam não conta como conteúdo nos outros arquivos): são os identificadores estruturais do Pedido 4.
- **VBA**: puro (sem `node:*`; `cfb` + `TextDecoder` com a codepage do `dir`); `PROJECTVERSION` com Size 4 e 6 bytes
  tratado; módulo com `MODULESTREAMNAMEUNICODE` preferido. Macro inexistente só é acusada quando o VBA é conhecido.

**Correções do original (DECISOES #10 e #18) e regras de direção — onde estão:**

| Bug / regra                                                                                                       | Correção                                                                                                                                     | Onde                                        |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| saves (ep3 `Salvar` quebrado, "SALVAR PROGRESSO" gravava a pausa, "Retornar ao último save" lia o valor do autor) | `Salvar` → `save`; fim do episódio → `completeChapter` + `save`; `Carregar` → `load latest`; botão vazio do game over do ep3 → `load latest` | perfil + patch `ep3-gameover-retornar-save` |
| links mortos (58 ep1, 16 ep2)                                                                                     | `action.macroMissing` + `UnresolvedRef`; `VaiPro105` → seta de fala para o 105; slide 575 órfão (grupo "576")                                | regra + 6 patches                           |
| 705/706 (Salve, Novo Jogo)                                                                                        | `V` = `return` (pilha), sem número de slide; Novo Jogo zera `Alt` e vai ao 8                                                                 | perfil `salve`                              |
| 243 → 284 (pulava o 283)                                                                                          | opção vai ao 283                                                                                                                             | patch `salve-243-escolha-283`               |
| 821 → 822 inexistente                                                                                             | `completeChapter` + `endShow`                                                                                                                | patch `salve-821-fim`                       |
| cirurgia índice −1                                                                                                | `confirmWithoutSelection: "ignore"` (variante `original`: `crash`)                                                                           | `Project.modules` (surgery)                 |
| menus pela ordem visual (568/581)                                                                                 | `Slide.choices` ordenado por posição                                                                                                         | regra `escolha`                             |
| passar a vez 2,25× / cura +5 / `RandomInt` não uniforme                                                           | `passTurn {1.25, heal 5}`, `enemyCardChoice: uniform` (+ `original`)                                                                         | `Project.modules` (battle)                  |
| nomes de cartas (3 PNG) e 3 descrições com o poder errado                                                         | `images.approx` (mesmos 3 arquivos dos antigos aliases; aviso `data.imageApprox`) + 3 patches de tabela (`cartas-desc-*`)                    | perfil + patches                            |
| `PassarDlg` fora de grupo (43), `PassarSld` em "Imagem N" (57 + 8)                                                | tratadores `passarDlgSemGrupo` / `nomeInvalido`                                                                                              | perfil                                      |
| `TrocarEpisodio` → slide 6 inexistente                                                                            | depende do menu atual (texto)                                                                                                                | perfil                                      |
| tecla G fora da fala (Salve 413: GT sem G)                                                                        | ficha só com o G presente (`Core.TemG`)                                                                                                      | perfil `salve` (regra `ficha-g`)            |
| estado da última batalha salvo visível (17 batalhas)                                                              | AddRem/AddRemIni/SuaCarta/CartaDele começam ocultos (`PreSetarSld`)                                                                          | perfil (`batalha-estado`)                   |
| #18c submarino reiniciava o Bird (574–577, 619–623)                                                               | `dropClick` (o clique sai, com aviso `action.dropped`; só o 572 inicia)                                                                      | perfil (`params.slides.ep2`)                |
| #18d encontros do labirinto do ep2                                                                                | mantidos (`encounterChance` 0,5 no `maze`, reduzível)                                                                                        | `Project.modules` (maze)                    |
| DECISOES #8 / DIRECAO #18 fala → tocar em qualquer lugar                                                          | `PassarDlg` + setas de fala NATIVAS do ep1 (89 + s55) + Novo Jogo (s9); DF/OF mantidos                                                       | perfil (`dlg-*`, `dlg-nativa-*`)            |
| DIRECAO #22 zona de início nos labirintos de hover                                                                | ep3 141–146: círculo de entrada; JANTAR 525: quadrado de entrada; JANTAR 215: retângulo do bolsão de entrada                                 | perfis (`touchStartZone`)                   |

**Medido nos originais** (somente leitura; `logic-real.test.ts` ~60 s com a máquina compartilhada e `importProject` completo do T02 com
`write: false`, antes × depois da correção):

| capítulo | cliques / hovers com macro (censo) | resolvidas (alvo)       | pendentes (módulo F2b) | inexistentes no VBA | `PassarDlg` → avanço | falas visíveis → tocar-em-qualquer-lugar | VBA (módulos) |
| -------- | ---------------------------------- | ----------------------- | ---------------------- | ------------------- | -------------------- | ---------------------------------------- | ------------- |
| menu     | 10 / 0 (10 / –)                    | 10 = 100 % (100 %)      | 0                      | 0                   | –                    | –                                        | 5             |
| ep1      | 1 723 / 56 (1 723 / 56)            | 1 494 = 84,0 % (≥ 84)   | 227                    | 58 (= análise)      | 811/811              | 519/519 (antes 428)                      | 17            |
| ep2      | 1 651 / 16 (1 651 / 16)            | 1 569 = 94,1 % (≥ 93,5) | 82                     | 16 (= análise)      | 1 286/1 286          | 642/642                                  | 18            |
| ep3      | 492 / 0 (492 / –)                  | 474 = 96,3 % (≥ 96,3)   | 18                     | 0                   | 308/308              | 154/154                                  | 18            |
| jantar   | 8 / 0 (8 / –)                      | 8 = 100 % (100 %)       | 0                      | 0                   | –                    | 773 slides (seta do template)            | 1             |
| salve    | 0 (convenção de nomes)             | –                       | –                      | –                   | –                    | 712 falas (`Caixa`) = alvo               | 12            |

- **100 % classificados**: 3 884 cliques com macro (= censo) + 72 hovers; 0 `action.macroUnresolved`, 0 categoria
  `unknown`. Categorias no SUB: nav 3 258, module 359, system 256, drop 75 (74 links mortos + `NaoInterrompErros`).
- **Fala**: 2 405 `PassarDlg` = setas `advance-button`; com as nativas, 2 588 setas `advance-button` no SUB (+178
  nativas do ep1, +2 do Novo Jogo, +1 do s55). **1 315/1 315** slides com fala VISÍVEL (Dialogue/DF/OF com texto,
  contados no XML original) são `tapAnywhere` (os 5 com DF oculto — 787, 788, 849–851 — são cenas de avanço automático);
  SUB: 1 316 slides `tapAnywhere`, 1 340 `kind: dialogue`. Nenhum shape visível com texto removido por regra (antes 75).
- **Salve**: 712 falas, **9** menus `Slide.choices` em ordem visual + o menu do título, **106** dicas G (`hint-chart`) =
  **106** fichas (`input.chart` → `call`; antes 107, o 413), **13** cirurgias (morte → slide do texto `Morte`), 2 patches.
- **SUB**: 17 batalhas (13 ep1 + 4 ep2) com recompensa `table("inimigos", …, "reward")` no `onWin`, `checkpoint` na
  introdução e o estado salvo (4 shapes) oculto; 12 slides de labirinto (`maze`), Heli, Bird; 22 ações `challenge`
  (RandomLab); pausas `pauseSlide` (ep1 s4, ep2/ep3 s3); launcher `kind: launcher`; 5 identidades com 7 `hide` e 7 `if
visible`. Música: **46 faixas**, `bgm` em **2 248** slides, 20 em silêncio, 0 faixas ausentes. Dados: `cartas` (66,
  **66 com imagem**, 3 por nome aproximado = os mesmos arquivos dos antigos aliases, cada um com `data.imageApprox`),
  `inimigos`, `loja`, `tipos` (10): 74 assets de imagem. `cleanup.removed` 413 → 333 (−80 DF/OF, rodada 1) → 324 (−9
  cliques do `dropClick`, que agora são **9 `action.dropped`**, rodada 2; 7 dos 324 são saves do jogador ignorados em
  `Data/`). `vba.parse`: 4, todos do `TocarMusicas` (faixas que passam do último slide); nenhum de dados. **10 patches
  aplicados**, `checkProjectIntegrity` sem erros nem avisos, `report.json` válido, `report.html` 150 KB, sem caminho
  local no HTML nem no JSON. JANTAR: zonas de início em 215 e 525.
- **VBA**: 71/71 módulos dos 6 arquivos idênticos aos dumps de referência (`local/extract/<key>/vba.txt`).
- **Tempo** (`importProject` com `write: false`, rodada 2): SUB inteiro (2 473 slides) 12,5 s; Salve (820) 2,6 s;
  JANTAR (1 042) 3,1 s — com outros agentes usando a máquina (a 1ª medição da rodada deu 40 s / 9 s / 7 s). Salve e
  JANTAR: integridade sem erros, `report.json` válido, HTML 39 KB e 33 KB sem caminho local, 2 patches no Salve.

**Desvios do contrato:** (1) Parâmetros de perfil novos (tabela acima) — todos dentro de `params` (formato
inalterado). (2) Extensões de template `$id`, `$shapeText`, `$target`, `$vba`, `$vbaq` e pseudo-macros `jump:*`. (3)
`LabData.images`, `LogicPassResult`, `runLogicProjectPasses`, `TimelineRemoval`, `vbaStringLiterals`/`procedureString`
são API nova do módulo (pelos `export` de `actions.ts`/`vba.ts`). (4) `kind: 'dialogue'` é marcado pela promoção a fala
(informativo). (5) ~~Avisos de DADOS usam `vba.parse`/`cleanup.removed`~~ — resolvido: `data.file`/`data.ignored`
(Pedido 6 aceito e adotado; `dropClick` usa `action.dropped`). (6) O perfil `subteste` não tem mais
o deck inicial (vem de `Data/Default/Inv.lab`) nem os nomes de carta divergentes (`images.approx`). (7) `removeObjects`
devolve o que saiu da timeline por objeto (antes `void`). (8) `applyPatches` recusa patch inválido e referência
pendurada (antes aplicava e a importação inteira caía na validação final).

**Pendências:** interfaces dos módulos (carta, passar a vez, deck, loja: 327 cliques `unsupported` "pendentes") são
F2b; `a:snd` em hyperlink vira `unsupported` (nenhum caso nos 3 jogos); escolhas sem evidência de intenção NÃO
corrigidas (relatar ao Erick): Salve 637 órfão (o 636 tem `TP 696`), JANTAR 453/458 inalcançáveis, tutorial da
cirurgia diz 10 s e o código usa 5 s (mantido 5 s, `timeLimitMs` no módulo). **Pergunta ao Erick (DIRECAO #22)**: os
minigames "desvie" do JANTAR (110/111 latas, 447/452/457 "Desvie dos adversários") também são hover, mas não são
labirinto e nenhum shape marca o início — sem `startZone`, no toque dá para encostar direto no alvo ("aqui"/botão). Zona
de início neles também (onde?), ou basta o arrasto? Hoje: sem zona — e a "decisão menor" do Erick (DECISOES) fixou
**zona de início obrigatória** nesses minigames: fica para o módulo/perfil quando o desvie for portado (F2b/F3; nenhum
shape marca o início, o lugar ainda precisa ser escolhido). O relatório já mostra a contagem por regra (`byRule`,
preenchido pelo coletor — Pedido 7 atendido).

**Fim da onda 1 — achados do verificador (T09) DECIDIDOS (onda 2, 12/10/2026; DECISOES, "decisões menores"):**

- **9 `flow.inertNav` do ep1 = esperado, NÃO marcar `ui`.** A decisão do Erick é "mantidos inertes nos slides de fala
  (mesmo comportamento do original)". Conferido no projeto gravado: os 9 são TODOS botões `PassarSld` (imagem "248"
  nas posições 252–257 → `goto` da posição 248; "Next" na 397 → `next`; "Previous" nas 495/496 → `prev`) em slides de
  fala cujo `Dialogue` tem texto — exatamente a trava `Dial` do VBA (`params.advanceLock`), que os ignorava com a fala
  na tela. Sem `ui`, o toque neles é "tocar em qualquer lugar" (avança a fala), como o resto do cenário (DIRECAO #18).
  O verificador continua avisando `flow.inertNav` (info) nesses 9 — é o resultado ESPERADO (nota na regra `dial` do
  perfil). Se o Erick mudar de ideia: uma regra `objectUi` para `PassarSld` em slide de fala (ou tirar a macro de
  `advanceLock.macros`) e reimportar.
- **37 `flow.unreachable` VISÍVEIS do SUB = esperado até o módulo `maze` (F2b).** ep1 posições 819–838 (20 slides:
  salas 819–829 do labirinto do ep1, com o desafio `maze` em cada uma, e os 3 encontros de batalha
  830–838 — introdução, preparação, batalha); ep2 posições 496–512 (17 slides: salas 496–503 do labirinto sorteado,
  que o desafio da ação `RandomLab` lista só em `params.rooms` — parâmetro de módulo não é aresta de fluxo — e os 3
  encontros 504–512). A entrada de cada labirinto (ep1 818; ação `RandomLab` do ep2) é um desafio pulável
  (Vencer/Perder/Pular) cujo `onWin` vai à saída (ep1 839; ep2 `$slide(1)`), então o FIM dos dois capítulos continua
  alcançável. Ficam no projeto como material do módulo (tags `maze`/`maze-room` + `battle-*`); notas nas regras
  `maze-ep1` e `maze-ep2-room` do perfil. O módulo da F2b passa a navegar por eles. (Os outros 15 inalcançáveis do
  SUB são slides OCULTOS — `flow.unreachable` info.)
- Mudança no perfil nesta rodada: SÓ as três notas (`note` de regra não é lido pelo importador) → o projeto
  importado não muda; nenhuma reimportação necessária.

**Pedidos:**

Situação na onda 2 (12/10/2026), pelas decisões do arquiteto em `docs/CONTRATO_MUDANCAS.md` ("Pedidos"): 1, 2, 5, 6 e
7 **ATENDIDOS**; 3 **ENCAMINHADO ao T11** (onda 2); 4 **MANTIDO na F0** — "decisão menor" do Erick: os perfis ficam no
repositório durante a F0/F1 e vão para `local/` antes de publicar a engine. Nenhum pedido novo.

1. ~~**T02 (`import.ts`)** — passar `{ tables: logic.tables }` a `applyPatches`~~ — **atendido** (`import.ts` passa
   `extra.tables`). O registro interno `draftTables` fica só como rede de segurança para chamadores que não passam.
2. ~~**Arquiteto (formato)** — `action.dropped`, `data.imageApprox` e `MacroUsage.byRule`~~ — **atendido** no formato
   e **usado** nesta rodada: `dropClick` → `action.dropped`; alias/aproximação de imagem → `data.imageApprox`; o
   `report.html` mostra `regra ×N` quando `byRule` vem preenchido (o coletor preenche: Pedido 7).
3. **ENCAMINHADO ao T11** (onda 2). **T11 (CLI `import`)** — ler `local/projects/<id>/patches/*.json` em `ImportOptions.patches` e passar `dataDir`
   do catálogo (as correções da DECISOES #10 com IDs reais estão lá). `applyPatches` agora valida cada patch, mas
   validar o arquivo na CLI dá erro mais cedo e com o nome do arquivo.
4. **MANTIDO na F0/F1** (DECISOES, decisões menores; ARQUITETURA §11 #11). **Arquiteto/Erick (privacidade)** — mitigado nesta rodada: mensagens e códigos do jogo (teclado, PC, avisos de
   carta/dungeon) são LIDOS do VBA na importação (`$vba`/`$vbaq`) e os nomes de carta divergentes saíram
   (`images.approx`). Ainda no `profiles/subteste.json`: identificadores estruturais que as regras casam (nomes de shape,
   macros — alguns são nomes de coisas do jogo, ex. um programa do PC do ep3 —, as regex dos marcadores de encontro do
   labirinto e a lista `encounters` do módulo `maze`), 2 nomes de faixa (`music.gameOverTrack`, `music.noLoop`) e
   TÍTULOS de desafio escritos pelo T05 ("Labirinto da …", "Helicóptero: …"). Rodada 2: fora dos perfis, o T05 não cita
   mais nada disso, e o `logic-real` passou a cobrar (teste de privacidade). Se nem os perfis puderem ter isso: perfil
   do SUB por arquivo em `local/` (exige o T11 carregar perfil de arquivo).
5. ~~**T04 Pedido 6** (`removeObjects` com `pruneTimeline`)~~ — **atendido** nesta rodada (ver tabela da correção).
6. ~~**Arquiteto (formato)**~~ — **atendido** (códigos criados pelo arquiteto; constantes de `data.ts` trocadas).
   Texto original: código(s) de DADOS em `WARNING_CODES`, ex. `data.file` (`warn`: "Arquivo de dados (.lab)
   ausente, inválido ou sem mapeamento no perfil; linha/campo/tipo inesperado") e `data.ignored` (`info`: "Arquivo de
   dados ignorado de propósito: save/estado do jogador"). Hoje `vba.parse` (significa outra coisa: trecho de VBA) e
   `cleanup.removed` (shape técnico). Trocar = mudar as constantes `DATA_PARSE`/`DATA_IGNORED` de `actions/data.ts`.
7. ~~**T02 (`import.ts`, `createMacroCollector`)**~~ — **atendido** (aplicado pelo arquiteto como integração). Texto
   original: preencher `MacroUsage.byRule`: a cada `note` com `resolved` e
   `rule`, `byRule[rule] = (byRule[rule] ?? 0) + 1`. O T05 já passa `rule` em todo uso resolvido; com isso o relatório
   separa, na mesma macro, os usos quebrados (`*-nome-invalido`, ex. 95 `PassarSldPC` do ep3) dos bons.

## G8 — perfis dos módulos e integração (F2b, W6)

**W6 (16/10/2026, arquiteto de plantão):** pedidos 1 e 2 abaixo APLICADOS — a batalha está `ready` e, no site PUBLICADO
do SUB sem parâmetro, roda nas 4 batalhas medidas (Android e PC, 0 erro); o portão global está verde. O aviso do
"Estado" abaixo (batalha `beta` no publicado) ficou superado.

**Estado (16/10/2026): FEITO** — passos 1, 2 e 3 do PLANO_F2: perfis + passo de projeto + testes; os 3 jogos
reimportados, verificados e construídos com o player novo; a série SUB TESTE() inteira (launcher → ep1 → ep2 → ep3, um
save) jogada no Edge pelo site construído no Android emulado e no PC, com cada tipo de minigame jogado de verdade; Salve
(13 cirurgias) e JANTAR (labirintos de hover obrigatórios) de ponta a ponta nos dois aparelhos; modo história; números
em "Integração (passo 3) — medido" abaixo e na tabela por capítulo `local/F2_STATUS.md` (privado). `maze` → `ready`;
**`battle` continua `beta`** só por 3 testes do player que não são da G8 (pedido 1, com o remendo conferido). **Atenção:**
a série foi jogada com a batalha em MODO DE TESTE (`?dev=1&modules=battle`); no site PUBLICADO, sem parâmetro, as 17
batalhas e as dos encontros ainda são o cartão "Vencer / Perder / Pular" até o pedido 1 — o critério do ROADMAP da F2b
no publicado se refaz depois dele (roteiro pronto, "Correção final" abaixo).

**Correção final (16/10/2026, achados do verificador independente — `local/.cache/w6/G8.verify.json`):**

- _Batalha `beta` no publicado_ (major) e _portão global vermelho_ (major, `hovermaze-conferencia` da G5): os dois
  consertos estão em arquivos de outros donos (`player/test/{player,g7}.test.ts` — G7 encerrada → arquiteto; o teste da
  G5) — pedidos 1 e 2 abaixo, com os remendos CONFERIDOS de novo contra a árvore atual (16/10 03h: pedido 1 originais 3
  vermelhos / 36 e remendados 36/36 com a batalha `ready` na carga; pedido 2 6/6, e o teste do repositório 2 vermelhos /
  6). A G8 NÃO troca o status antes do pedido 1 (deixaria mais 3 vermelhos no portão global). Para o passo seguinte não
  ter surpresa, a batalha foi medida no site PUBLICADO sem `?dev=1` com a troca EMULADA no pacote JS (só o literal do
  status da batalha `beta` → `ready`, servido pelo `page.route` do Playwright; nada no repositório muda —
  `local/.cache/G8/finalfix/published-battles.ts --emular-ready`): Android CPU 4× e PC — tutorial ep1.s375 (perde 17
  turnos → game over → "Recomeçar" → introdução → vence em 4, Dinheiro 0 → 50 → s376), casa assombrada ep1.s507 (vence →
  s517 com o inimigo `ep1:252` oculto, +50), encontro da sala 818 da rede (arrasto até o `*` → introdução → batalha →
  vence → volta à sala a 0,03 pt do encontro, `maze_used` gravado) e o chefe ep2.s2473 (o bot perde 3/3 com o deck
  INICIAL que o `?slide=` dá — pergunta 6 — e "Recomeçar" volta à luta 3/3); 0 erro de jogo/console/página; p95 16,8–16,9
  ms. Sem a troca, o mesmo roteiro mostra o cartão nas 4 (o achado do verificador, reproduzido).
- _Qualificação do texto_ (minor): `local/F2_STATUS.md` (gerador `status.ts`: cabeçalho, critérios, §11 novo) e o
  CHANGELOG dizem no mesmo lugar que a série usou a batalha em modo de teste e que no publicado ela é o cartão.
- _JANTAR 214 → labirinto 215 no PC_ (minor): CONSERTADO por patch (decisão abaixo). Medido antes/depois no publicado
  (`finalfix/j214.ts`, histórico de slides a cada quadro): antes, no PC, clicar no meio do 214 entrava no 215 e VOLTAVA na
  hora (962 → 963 → 962, em laço) e clicar onde fica a saída do 215 PULAVA o labirinto (962 → 963 → 964); depois, os dois
  cliques não avançam e o ▶ entra e o labirinto se joga (962 → 963 → 964); no Android, antes e depois resolvido pelo
  cursor de toque. JANTAR inteiro de novo pelo site publicado SEM `?dev=1`, com o patch: Android 837 passos em 12,2 min
  e PC 837 em 11,4 min, 0 forçado, 0 erro, 215 e 525 na 1ª tentativa.

Dono (PLANO_F2 §3): `src/profiles/**`, `src/actions/**` (tratador/passo novo — registrado aqui), `test/logic-*.test.ts`,
esta seção; reimportar/`vnbobo build` dos 3 jogos; `local/F2_STATUS.md`; na W6 também `local/projects/*/patches/**` e a
linha `status` de `modules/src/{battle,maze}/index.ts`.

**Parâmetros de perfil novos** (`actions/params.ts`; formato inalterado — tudo dentro de `params`):

- `slides[cap][nº].module`: `Slide.module` (`module`, `params`, `onWin`, `onLose`, `outcomes`, `checkpoint` —
  templates). SUB: `deck` no `pauseSlide` dos 3 episódios (roda na sobreposição; os botões do módulo ficam com o
  `unsupported`, que o player conta na ampliação de toque — bloco "Para a G8" da G1).
- `slides[cap][nº].challenge.description`: descrição de JOGADOR do cartão do modo história (o
  `ShapeRule.slideChallenge` do formato não tem o campo; por número de slide, sim).
- `slides[cap][nº].hoverGoals`: regex de nome dos ALVOS de um labirinto de hover: o clique vira `hover` (somado ao que
  existir) com `hoverTouch: 'drag'`, sai o clique, o objeto não vira `ui`/seta por ele; regex sem objeto →
  `action.badParameter`. SUB ep3 141–146 e JANTAR 215/525 (pedido 1 da G5, junto com o cursor de toque da G7b).
- `moduleControlled{módulo}`: `dropClick` (regex; o objeto e a SUBÁRVORE dos grupos que casam) → o clique sai com
  `action.dropped`; `winFrom` (regex do overlay de vitória) → o clique do objeto mais de CIMA da subárvore (o que o toque
  do original acertava) é a navegação do `onWin` do desafio/módulo (as outras ações — a recompensa — ficam). SUB:
  `battle` (`Vitória` + `5`/`4`, vitória pelo `Vitória`), `heli` (`5`), `bird` (`4`; o `Pontos` da pausa fica).
- `mazes[]`:
  `{chapter, variant: network|random, rooms: [primeira, última], encounterChance, card {title, description}, bgmFromArrows?, vars?}`
  → passo de projeto `applyMazeStructure` (`actions/maze.ts`, depois da música): salas = `Slide.module` do labirinto
  (`params` room/keys/encounters/encounterChance/ignore do `!` girado; `outcomes` `portal-N_M` → `goto` e
  `encounter-<inimigo>` → `call` da introdução; `onWin` = saída ou a PORTA — cadeia de `if maze_dest == …`;
  `onLose: [retry]`), cartão de reserva (texto de jogador, mesmo `onWin`, sem `outcomes`/`params`), ENTRADAS da rede
  (`onEnter` `maze_spawn = 1`, `maze_return = []`) e, nas sorteadas sem `bgm`, a música do mapa.

O `random-lab` (setas do mapa da prisão, ep2) deixou de criar a ação `challenge` (que rodava o labirinto NO MAPA) e
agora grava `maze_dest` (o destino = o nome da seta), zera `maze_return` e faz `randomGoto` das 8 salas — tudo na mesma
lista. Variáveis declaradas no perfil: `maze_spawn` (number, série, 1), `maze_keys`/`maze_used` (list, capítulo
`ep1`), `maze_return` (list, série), `maze_dest` (string, série). `config` do `maze`: só `encounterChance` (a lista de
inimigos saiu: a chave `encounters` do módulo é a OPÇÃO do jogador). Salve: o `original.confirmWithoutSelection:
"crash"` saiu (a variante `original` é só balanceamento; o índice −1 é bug — DECISOES #10).

**Decisões (com o motivo):**

- **Objetos controlados por módulo = parâmetro genérico por módulo** (não 17 `dropClick` por número de slide): a regra
  do PLANO_F2 §1.7 é a mesma em toda batalha, e um slide de batalha novo (ou outro jogo com a mesma convenção) entra
  sozinho. **Vitória pelo "pegador"** (`winFrom`): o que acontecia depois da vitória no original era o clique do objeto
  de cima do overlay (`PassarSld Next` = seguinte, `RetornarLabirinto` = volta ao labirinto, `Assassinar` = esconde o
  inimigo + vai ao destino); levar ESSA navegação ao `onWin` dá a mesma finalidade para o módulo e para o cartão (o
  "Vencer"/"Pular" do modo história também esconde o inimigo — a casa assombrada termina) sem escrever destinos no
  perfil. O fundo do overlay (`endShow`, por baixo do pegador de tela inteira) nunca era tocado.
- **Estrutura dos labirintos = passo de projeto** (`maze.ts`): portais `N.M` → slide da sala N, inimigos de encontro →
  introdução da batalha (o `checkpoint` do desafio) e os destinos das setas → a porta da sala sorteada atravessam
  slides; a convenção de nomes é a do VBA (a mesma do módulo — o importador não depende de `@vnbobo/modules`). Faixa de
  posições explícita no perfil (auditável) e o resto derivado dos slides; o que falta vira aviso.
- **Entradas da rede derivadas** (slide de fora que avança/`goto` para uma sala) com a mesma definição da auditoria da
  G2 (`auditMazeRooms`), em vez de uma lista no perfil.
- **Estado sujo salvo nos arquivos = PATCH** (não regra): retrato `IniMagem` preto (`colorOps`) e barra `HP` deslocada
  (`stretchInsets`) nas 17 batalhas, `Explo` do Heli com `alpha: 0` (sai o alpha + começa oculta), a resposta certa azul
  e a seta das 13 cirurgias (o arquivo da G6, adotado) e o item azul de 9 menus de escolha do Salve (o `Escolhas` do VBA
  pintava todos de preto). O formato não tem regra de forma para preenchimento; o patch tem `test` + `sourceHash` e é
  gerado de novo por `local/.cache/G8/patch-gen.ts` (privado) se o original mudar.
- **Cartões:** os títulos das batalhas continuam `Batalha: $text(Inimigo)` com os nomes de jogador vindos dos patches
  da G7 (`g7-cartoes.json`, privados); os 22 patches de descrição da ação `challenge` das setas saíram (a ação não existe
  mais). Labirintos com título + descrição de jogador; Heli e Bird ganharam descrição.
- **Batalha continua `beta`** (aceitação medida — abaixo: `local/.cache/g1/edge.ts raw` = Dinheiro 0 → 50, e a série
  inteira com 36 + 34 lutas jogadas nos dois aparelhos): com `ready`, 3 testes do player (2 do `player.test.ts`, 1 do
  `g7.test.ts`) que usam o desafio `builtin:battle` da fixture `minimal` como CARTÃO falham (o registro padrão passa a rodar a
  batalha, que falha sem `params.enemy`). Os arquivos são do arquiteto de plantão (a G7 encerrou): pedido 1, com o
  remendo pronto e CONFERIDO sem tocar no repositório (a batalha transformada em `ready` na carga do Vitest:
  originais 3 vermelhos / 36, remendados 36/36). Contorno: os playthroughs usam `?dev=1&modules=battle`. O labirinto foi
  para `ready` (aceitação da G2 refeita sobre os dados finais: 14/14 cenários, 0 erros).
- **JANTAR 214 só avança pelo ▶ = PATCH** (`local/projects/jantar/patches/g8-labirinto-215.json`, `test` + `sourceHash`
  do slide; gerado por `local/.cache/G8/finalfix/patch-214.ts`): `advance.tapAnywhere` → `false` e sai o `tapActions`; o
  ▶ continua com o clique `next`, a tag `advance-button` e o slide `dialogue` (é o ▶ da fala). Motivo: no original o 214
  não avançava no clique — o ▶ era o único caminho e fica EM CIMA da zona de início do 215 (o perfil já dizia "o cursor
  entra pela seta do 213/214"); a promoção genérica da seta de fala para "tocar em qualquer lugar" deixava o mouse longe
  da entrada, e o runtime da G7b (de propósito: o mouse não teletransporta) varre o 1º ponto do labirinto desde ali.
  Patch e não regra: o defeito é deste slide (o único com "qualquer lugar" levando a um labirinto de hover — conferido nos
  3 jogos: SUB 141/142/143/145/146 e JANTAR 525 entram por clique/hover num objeto), e o parâmetro de perfil
  `advance.tapAnywhere: false` é sobrescrito pela promoção do passo 4 (mudar isso mexe na semântica do T05 para um caso).
  Custo aceito: no TOQUE este UM slide de fala deixa de avançar em qualquer lugar (DECISOES #8) — o ▶ é o alvo, ampliado
  a 44 px; no toque o cursor do labirinto nasce na zona de qualquer jeito, então o ideal seria "qualquer lugar" só no
  toque, o que o formato não expressa. Alternativa registrada para o Erick (pedido 4, opcional).

**Testes (`test/logic-*.test.ts`):**

- `logic-modules.test.ts` (novo, 12, sintéticos): `module` e descrição por número de slide; `hoverGoals` (clique →
  hover por arrasto em qualquer nível, não vira `ui`/seta, idempotente, regex sem objeto avisa; os perfis só os têm nos
  7 slides com zona de início); `moduleControlled` (o pegador de cima vira a navegação do `onWin` e a recompensa fica;
  overlay sem clique não muda nada; `dropClick` na subárvore com `action.dropped`; o perfil do SUB não toca o `Pontos`);
  `applyMazeStructure` na rede (room/keys/encounters/ignore do `!` girado, portais para OUTRA sala, teleporte sem
  resultado, cartão de reserva, entradas por avanço e por `goto`, idempotente) e nas sorteadas (porta = cadeia de `if`
  com o mapa como reserva, encontros, música do mapa, nenhuma ação `challenge`), avisos de sala sem convenção /
  encontro sem batalha / sem seta. **Mutação:** 7/7 mutantes do código novo derrubam ≥ 1 teste (sem `winFrom`, hover
  com o clique, sem `dropClick`, sem entradas, teleporte como resultado, porta sem a cadeia, sem o `ignore`).
- `logic-real.test.ts` (originais, `skipIf`): caso novo "SUB — módulos (G8)": todo slide de módulo cita um módulo
  declarado (deck 3, battle 17, heli 1, maze 20, bird 1), todo inimigo existe na tabela, NENHUM objeto controlado por
  módulo com navegação própria (o `Pontos` do Bird mantém a pausa), as 4 vitórias com `Assassinar` escondem o inimigo e
  vão ao destino, nenhuma vitória termina o jogo, as identidades escondidas existem, labirintos (12 + 8 salas, 3 chaves,
  22 portais, 1 entrada, 12 destinos, 22 setas, 0 ações `challenge`), deck nos 3 `pauseSlide`, ligação `boost`, cartões
  SEM jargão (lista de palavras proibidas + nome interno com dígito); no Salve, sem `original` na cirurgia e cartões sem
  jargão; no ep3 e no JANTAR, os alvos `hoverGoals` (6 e 2); no JANTAR, com o patch privado do 214 presente, todos os
  patches aplicados, o 214 `{ onClick: false, tapAnywhere: false }` e o ▶ (`next`) dentro da zona de início do 215
  (mutante "tapAnywhere true" derruba o caso — conferido). O conversor mínimo agora lê o avanço da transição
  (`advTm`) e os patches de APARÊNCIA (preenchimento/visibilidade) ficam para o `integration-real`, como os de layout.
- `logic-actions`/`logic-rules`: variáveis do labirinto, `config` do `maze`, ligação `boost`, cirurgia sem `crash`; o
  caso `random-lab` da tabela de regras com as ações novas.

**Integração (passo 3) — medido (15–16/10/2026; tabela por capítulo em `local/F2_STATUS.md`, roteiros e relatórios
em `local/.cache/G8/`, privados):**

- **Reimportação** (`vnbobo import`, perfis desta seção): SUB 2.473 slides, 0 erro, patches **65/65** aplicados (6
  arquivos: DECISOES #10 10, G5 1 + 2, G7 4 + 13 cartões, estado salvo da G8 35); Salve 820 slides, 0 erro, **38/38**
  (DECISOES #10 2, G6 26 — o arquivo adotado —, G7 1, estado salvo da G8 9); JANTAR 1.042 slides, 0 erro, sem patches
  (na correção final: **1/1**, o do 214).
  `project.integrity`: 0 erro e 0 aviso nos 3.
- **Verificador** (`vnbobo verify`): 0 erro nos 3. Inalcançáveis do SUB **52 (F0) → 15**, todos OCULTOS (`info`): os
  1–3 primeiros de cada episódio (cópias do launcher), ep1 56/376/928–930, ep3 4 (sistema), 128 e 133. Salve: o órfão
  637; JANTAR: os órfãos 453/458 (DECISOES, decisões menores). JANTAR reimportado na correção final com o patch do 214
  (1/1 aplicado): verificador idêntico ao de antes (1.040/1.042, 0 erro, os mesmos 63 avisos).
- **Build**: `npm run build -w @vnbobo/player` + `vnbobo build` dos 3 (SUB 174,3 MB / 963 arquivos; Salve 12,6 MB;
  JANTAR 30,6 MB); `checkPublishable` aceita os 3 (nenhum patch perdido).
- **Sanidade** (`vnbobo fidelity --slides <os slides de minigame>`): SUB 42 slides, 0 erro, 0 aviso (a interface do
  minigame começa oculta e é o módulo que a mostra — a captura estática não roda o módulo: só `info`); Salve 13 slides, 13
  "erros" de geometria = a seta (`Cursor`) na posição inicial do VBA (459/459), o patch adotado da G6 (intencional).
- **Série SUB TESTE() inteira no Edge** (`series.ts`, site CONSTRUÍDO servido em `/subteste/` com `?dev=1&modules=battle` — a
  batalha em modo de teste; no publicado sem parâmetro ela é o cartão até o pedido 1; Android emulado 800×360
  com CPU 4× e toques reais por CDP; PC 1280×720 com mouse/teclado; um save da série): launcher → ep1 → ep2 → ep3 →
  launcher, "Salvar progresso" no fim de cada episódio, página FECHADA e reaberta → Continuar depois do ep1 e do ep2.
  Dinheiro/deck conferidos contra o esperado (recompensas da tabela + casa − compras) na entrada e no fim de cada
  episódio e depois de reabrir: ep1 0 → **575** (deck inicial + 1 carta comprada na pausa), ep2 entra com 575 (compra
  e APAGA uma carta na pausa: 225) e sai com **465**, ep3 entra e sai com 465 — iguais nos dois aparelhos. Jogados de
  verdade nos dois aparelhos: batalhas (36 lutas no Android, 34 no PC; derrota de propósito → "Recomeçar" volta à
  introdução da luta; 6 lutas vencidas com `devWinModule` depois de 2 derrotas do bot — as mesmas nos dois: ep1 267/444/
  562/598/1022 e o chefe do ep2, balanceamento = pergunta 6 do PLANO_F2), Heli (derrota → Recomeçar → vitória com 90 s),
  Bird (derrota → Recomeçar → 30 pontos), labirinto da rede do ep1 (12 salas, 3 chaves, 15 encontros = batalhas de
  verdade, 15/15 voltas ao mesmo ponto, 3/3 saídas do caminho → início), salas sorteadas da prisão do ep2 (3, com
  encontros), teclado do ep1 (13 dígitos, código lido dos dados), casa assombrada do ep1 inteira (3 batalhas → os
  inimigos somem → 269 → recompensa +150 e a flag), deck + loja na pausa nos 3 episódios e o labirinto de hover do ep3
  (141 → 144) pelo cursor de toque (Android) e pelo mouse (PC). Rodada final: Android 1.669 passos em 64,7 min, PC
  1.676 em 60,7 min; **0 passo forçado, 0 erro** de console, de página, de requisição e do jogo nos dois.
- **Tempos de quadro** (`frames.ts`, máquina só com este Edge, cada minigame jogado até vencer): Android CPU 4× p95
  16,8–16,9 ms em batalha, Heli, Bird, cirurgia (2) e labirinto de hover; PC p95 16,8–17,0 ms. Na série (rodada final,
  2 Edge em paralelo) os p95 por partida ficaram em 16,8–16,9 ms (43 partidas no Android, 41 no PC); só o Salve no
  Android, rodado com 4 Edge + Vitest ao mesmo tempo, teve p95 de 50–117 ms em 5 das 15 partidas (as outras 16,8–17,0).
- **Salve** (`salve.ts`): Novo jogo → fim do capítulo, as **13 cirurgias** jogadas pelo bot da G6 (Android: direcional
  virtual com toques reais; PC: teclado), a 1ª errada de propósito → morte → checkpoint → certa: ok nos dois, 0 forçado,
  0 modo dev, 0 erro (Android 18 min, PC 14 min).
- **JANTAR** (`jantar.ts`): Novo jogo → fim (cap1.s1806) com os 2 labirintos de hover OBRIGATÓRIOS (215, 525) só por
  arrasto: Android pelo cursor de toque da G7b (12 e 46 traços, 1ª tentativa), PC pelo mouse (entrando pela seta ▶ que
  fica sobre a zona de início): ok nos dois, 0 forçado, 0 erro. Refeito na correção final com o patch do 214 e pelo
  site publicado SEM `?dev=1` (`jantar.ts <aparelho> --publicado`): Android 837 passos / 12,2 min, PC 837 / 11,4 min,
  0 forçado, 0 erro, p95 16,9 ms nos labirintos.
- **Modo história** (`story.ts`, "Pular minigames" ligado pela tela de Configurações com toque real): os 39 slides de
  minigame do SUB e os 13 do Salve mostram o cartão com título de jogador e "Pular" vai ao destino do `onWin` — 39/39 e
  13/13 nos dois aparelhos, 0 erro.
- **Conferências refeitas sobre os dados finais**: aceitação do labirinto da G2 (`local/.cache/G8/g2-edge.ts --real`,
  14 cenários: rede Android/PC, prisão normal/"menos encontros"/pela tela de Configurações, PC, teclas, sala 827, save,
  2º dedo, volta velha) 14/14, 0 erro; G5 (teclado do ep1, dica `Alterno` alternando a COR azul ↔ branco, casa
  assombrada, PC do ep3 com o menu iniciar 0 → 9 → 0) nos dois aparelhos, ok; testes do `@vnbobo/modules` contra os
  projetos reimportados: 306/308 (os 2 vermelhos são do `hovermaze-conferencia` da G5 — pedido 2).
- **Portão da tarefa** (`npm run gate -- importer --paths src/profiles src/actions test/logic-*.test.ts`
  `modules/src/{battle,maze}/index.ts`, 16/10, máquina ociosa): typecheck ok, 17 arquivos / **332 testes** verdes,
  prettier ok. (Com a máquina dividida — 4 Edge + outros agentes — 4 testes de originais estouram o TEMPO: o
  `core-import` sintético de 5 s, o censo de 300 s, o `timing-real` de 120 s e o limite de 120 s da importação no
  `integration-real`; nenhum é asserção de conteúdo.)

**Desvios do plano (com o motivo):**

- **Batalha `beta`** (pedido 1) — ver "Decisões". Tudo o mais que o PLANO_F2 pede para trocar de status passou: `maze`
  → `ready`; deck/loja/Heli/Bird/cirurgia já eram `ready`; `hovermaze` segue esqueleto reservado (a regra `hoverGoals` +
  o cursor da G7b fazem o papel).
- **Lutas vencidas no modo dev** (6 por aparelho): o bot das batalhas ("a carta de maior dano esperado") perde com o deck
  do caminho principal — é o balanceamento do original (pergunta 6 do PLANO_F2: padrão = números do original); cada luta
  foi PERDIDA de verdade 2× pelo bot antes do `devWinModule` (registrado no relatório de cada aparelho).
- **Labirinto de hover na série**: o `FlowBot` do player não planeja por hover (G5 pedido 5, recusado por ora); os
  roteiros da G8 jogam os labirintos com o planejador da G5 (`local/.cache/g5/edge4.ts`: `scanMaze` + traçado) — no
  toque, traços do DEDO pelo cursor relativo da G7b (`fingerStrokes`, ganho 1/4); no mouse, `dragPath` (espera o fantasma
  do 143). O do ep3 é um desvio do caminho principal (feito de propósito: 140 → 141 → 142 → 143 → 144 → PC).
- **Achados de ROTEIRO, não do jogo** (conferidos e contornados nos roteiros privados): o `objectPoint` do player escolhe o
  1º ponto da grade que acerta o objeto — numa imagem com transparência (ep1 765) ou numa seta de 11 pt (ep2 748–808) ele
  cai na BORDA do recorte e o clique em px inteiros erra (o toque não erra: a ampliação de 44 px); o `FlowBot` resolve o
  teclado `DigitarNumero` pela 1ª condição (`len(...) < 13`) e não tecla; e, quando o slide troca durante a espera de
  um clique de objeto, ele espera o prazo inteiro e "força" o passo (4 passos assim na 1ª rodada: os 4 "Next" cujo destino
  tem esmaecer por preto de 3 s — o jogo navegou certo). Pedido 3.

**Pendências (não bloqueiam jogar):**

- ~~Batalha `ready` no registro — depende do pedido 1 (uma linha em `modules/src/battle/index.ts`, da G8, depois do
  remendo dos testes do player). Até lá o site publicado mostra o cartão "Vencer / Perder / Pular" nas 17 batalhas (e
  nas dos encontros). **Passo da G8 depois do pedido 1** (roteiro pronto): trocar a linha →
  `npm run gate -- importer --paths …` + `npm test -w @vnbobo/player` → `npm run build -w @vnbobo/player` →
  `vnbobo build subteste` → `node local/.cache/G8/finalfix/published-battles.ts android` e `… pc`
  (SEM `--emular-ready`: tutorial, casa assombrada, encontro, chefe) → refazer a afirmação do ROADMAP no `local/F2_STATUS.md` (`status.ts`) e no CHANGELOG.~~
  **FEITO pelo arquiteto de plantão (W6, 16/10)** — exatamente esse passo; resultados no `docs/PLANO_F2.md` §0 ("Estado
  no fim da W6") e em `local/.cache/w6/oncall/battles/`.
- ~~Portão GLOBAL: `npm test` vermelho em `modules/test/hovermaze-conferencia.test.ts` (2/6) até o pedido 2.~~ **FEITO (W6, arquiteto de plantão)**: remendo aplicado, portão global verde.
- Teste no Android DE VERDADE (celular do Erick) — o critério do ROADMAP da F2b foi conferido no Edge emulado, com a
  batalha em modo de teste.
- Perguntas 6 (chefe do ep2) e 7 ("menos encontros" só nos aleatórios) do PLANO_F2: seguem os padrões escritos.
- JANTAR 214: no toque, este UM slide de fala avança só pelo ▶ (o patch da correção final — ver "Decisões"); se o
  Erick preferir "qualquer lugar" de volta no toque, é o pedido 4 (e o patch sai).

**Pedidos (G8):**

1. **[W6: ACEITO e FEITO pelo arquiteto de plantão, 16/10 — remendo aplicado, batalha `ready`, player e SUB reconstruídos, `published-battles.ts` sem `--emular-ready` nos 2 aparelhos: o módulo roda nas 4 batalhas, 0 erro; `local/F2_STATUS.md` regenerado]** **Arquiteto de plantão (`player/test/{player,g7}.test.ts`, da G7 encerrada) — batalha `ready`.** Os 3 testes que usam
   o desafio `builtin:battle` da fixture `minimal` como CARTÃO passam a registrar NENHUM módulo (`modules: []` em
   `deps`), como o `modules.test.ts` já faz com o esqueleto: remendo pronto em
   `local/.cache/G8/pedido-player/pedido-player.diff` (privado; 2 arquivos, só `deps`). Conferido: com a batalha
   transformada em `ready` na carga (`pedido-player/vitest.ready.config.ts`), os originais dão 3 vermelhos e os
   remendados 36/36; com `beta`, 36/36 — **re-conferido em 16/10 contra a árvore atual** (os 2 arquivos não mudaram desde
   13–14/10: originais 3 vermelhos / 36, remendados 36/36). Depois disso a G8 (ou o arquiteto) troca `status: 'beta'` →
   `'ready'` em `modules/src/battle/index.ts` e segue o passo das "Pendências". Contorno: `?dev=1&modules=battle` nos
   playthroughs; no publicado, o cartão. Sem este pedido, a G8 NÃO troca o status (o portão global ganharia 3 vermelhos).
2. **[W6: ACEITO — remendo aplicado pelo arquiteto, 6/6; registrado em `docs/CONTRATO_MUDANCAS.md`]** **G5 / arquiteto (`modules/test/hovermaze-conferencia.test.ts`)** — 2 casos ficam vermelhos com os dados
   reimportados POR CAUSA do pedido da própria G5 atendido: o clique do pegador `Assassinar` saiu (a navegação dele é o
   `onWin` do desafio — `moduleControlled.battle.winFrom`) e os overlays `Vitória`/`5`/`4` que o módulo controla perderam
   o clique de propósito (`action.dropped`, não link morto). Remendo pronto em `local/.cache/G8/pedido-g5/pedido-g5.diff`
   (lê o `onWin` quando o clique saiu; o caso "VENCER a batalha… esconde o inimigo" deixa de ser pulado e exige 4/4;
   ignora os objetos controlados por módulo na conta de links mortos): 6/6 contra os projetos reimportados —
   **re-conferido em 16/10** (com o JANTAR reimportado na correção final): o teste do repositório 2 vermelhos / 6, o
   remendado 6/6. Até ele ser aplicado o portão GLOBAL (`npm test`) fica vermelho só nesses 2 casos; registrar em
   `docs/CONTRATO_MUDANCAS.md` (do arquiteto).
3. **Arquiteto (`player/src/app.ts#objectPoint` e `player/test/support/bot.ts`, da G7 encerrada) — robustez do bot de
   fluxo** (não é defeito do jogo): (a) `objectPoint` preferir o ponto da grade mais perto do centro COM folga (os
   vizinhos a ±1–3 pt também acertam), em vez do 1º em ordem de leitura; (b) `FlowBot.perform` de clique em objeto sair
   do laço quando o slide já trocou (hoje espera o prazo e força); (c) `solveCondition` procurar a condição de igualdade
   em QUALQUER `if` da lista (o `DigitarNumero` começa pelo `len(...) < 13`). Contorno: `robustPoint`/`smartPerform`
   em `local/.cache/G8/series.ts` (privado).
4. **Opcional — G7b / arquiteto (`runtime/src/dom/browser.ts`), só se o Erick quiser o "tocar em qualquer lugar" de volta
   no JANTAR 214 no toque:** com o MOUSE num slide com `touch.startZone`, o hover ficar INERTE depois da troca de slide até
   o mouse entrar na zona de início (o gesto de toque já precisa começar nela); daí em diante, varrido e preso como hoje.
   Com isso o patch `g8-labirinto-215.json` sai (o clique em qualquer lugar deixa de voltar/pular). Hoje não é
   necessário: o patch reproduz o original (só o ▶ avançava) e a entrada com o mouse fica na zona.

**W7 (arquiteto de plantão, 16/10):** o `test/logic-real.test.ts` passa a contar como "de layout" os patches só de
CAIXA DE TEXTO (`/text/autofit`, `/text/lineSpaceReduction`, `/text/fontScale`, `/text/insets…`, com `test /name`): as 249
caixas Desc das cartas do SUB (`local/projects/subteste/patches/w7-cartas-desc.json`, integrador dos jogos) não se
aplicam no conversor mínimo do T05; o `integration-real` exige todos os patches aplicados (317/317 no `vnbobo import`).
Registro: `docs/CONTRATO_MUDANCAS.md`, "W7".

## I01 — papéis de fala (F5, W9)

**Estado (16/10/2026): FEITO — MARCO PRONTO para a P02 (e V03/V07/E15): os 3 projetos importados
(`local/projects/{subteste,salve,jantar}`) estão REIMPORTADOS com `text.role` `dialogue` (caixa de fala) e `speaker`
(etiqueta do nome)** — SUB 1.657 caixas + 1.494 nomes, Salve 825 + 624, JANTAR 799 + 733. Nenhum campo novo no
formato (`TextBody.role` existe desde a F0) e nenhum campo da F5: projeto, saves e builds continuam `novelo/1` e o resto
do projeto é BYTE A BYTE o de antes (medido abaixo). Dono (PLANO_F5 §3): `src/roles/**` (novo: `roles.ts` e
`role-patches.ts`), o passo 5b em `src/import.ts`, `params.textRoles` dos 3 perfis embutidos (`src/profiles/*.json`),
`test/roles*.test.ts`, esta seção; a reimportação dos 3 jogos.

**Correção final (16/10, depois da verificação — achados e decisões em "Correção final" no fim desta seção):** os
patches do EDITOR passam pelo passo dos papéis sem aviso falso (`patch.convertedChanged`) e o "Desmarcar fala" do editor
sobrevive à reimportação; as regras do JANTAR no perfil genérico valem só no projeto `jantar` (`projects`). Os 3 projetos
gravados NÃO mudam (reimportação com o código novo = disco byte a byte). **O marco só vale com o portão GLOBAL verde: o
arquiteto do editor aplica o remendo do pedido 2 (4 casos do editor com dados reais) antes de declará-lo.** O alcance
maior do "semelhante" do editor com os papéis (pedido 6) e o `fitSpeech` da P01 estão em "Para quem usa os papéis".

**Como marca** (`src/roles/roles.ts`, PURO; passo de PROJETO `markTextRoles(draft, ctx, { exclude })` chamado por
`importProject` DEPOIS dos patches — eles testam o JSON convertido, sem papel — e antes da poda de assets, da
integridade e do relatório):

1. **Regras do perfil** `params.textRoles.rules[]` (dados; a 1ª que casa vence; `dialogue` antes de `speaker`). Todos os
   campos presentes valem (E): `id`, `role`, `projects` (IDs de projeto — `ImportOptions.projectId` —: regra de UM
   jogo num perfil compartilhado), `chapters`, `slides` (faixas de POSIÇÃO 1-based, contando ocultos:
   `"9-766,958"`), `name`/`parent` (regex do nome do shape / do grupo pai mais próximo — `^$` = nível de cima),
   `geometry` (preset ou `custom`), `box` `{x?,y?,w?,h?}` em pt NO REFERENCIAL DO SLIDE (filho de grupo pela matriz de
   mundo, sem o giro) ± `tolerance` (padrão 1 pt), `font` (regex da família do 1º trecho com texto), `size` `[mín,
máx]`, `bold`, `fill` (`none` ou regex da cor), `text` (regex), `nonEmpty`, `typewriter` (o objeto tem efeito
   `iterate` por letra/palavra na timeline), `slideKind`; só `speaker`: `near` (caixa `dialogue` no MESMO slide a ≤ N pt —
   distância entre as caixas, 0 se se tocam) e `maxChars` (padrão 32; vazio nunca é nome). Regra malformada é ignorada
   com aviso `action.badParameter` (o teste exige 0 nos embutidos). `similar`/`carry` (padrão `true`) ligam as reservas.
2. **Reserva "semelhante"** = a regra 2 do E06 (`editor/src/doc/similar.ts`: mesma forma, x/y/largura no slide a ±1 pt,
   giro ±0,5°, altura não conta em caixa de texto), a partir das peças marcadas, NO MESMO capítulo. As regras 1 (papel)
   e 3 (nome dado) do E06 não entram: nada tem papel antes, e os nomes dos jogos são CÓDIGO (`Next` é seta E texto-botão).
3. **Reserva "continuação"**: o MESMO texto no MESMO x/y que uma peça marcada do slide ANTERIOR do capítulo (a largura
   pode mudar) — a narração que acumula frases (Salve).
4. Quem JÁ tem papel não muda (`data` do conversor de texto, ou um papel posto por patch/editor) e vale como ponto de
   partida das reservas; idempotente. Conflito (a mesma caixa nas regras dos dois papéis → fica `dialogue`; semelhante a
   caixa E a nome → sem papel; regra apontando objeto que já tem OUTRO papel → fica o que tinha) = aviso
   `ROLE_AMBIGUOUS_CODE` (`data.role: 'ambiguous'`, mensagem "Papel de fala ambíguo: …") — **0 nos 3 jogos**. O código
   próprio `text.roleAmbiguous` é o pedido 1; até lá sai como `action.badParameter` (troca sozinho quando entrar).
5. **Patches do editor** (`src/roles/role-patches.ts`, `guardRolePatches`, chamado ANTES do `applyPatches`): o `hash` de
   um patch do editor é o do objeto CARREGADO, que já tem o papel. O hash "com papel" é reconhecido — forma com texto
   sem papel: com `dialogue` ou com `speaker`; grupo ou slide: com os papéis que o passo daria aos de dentro
   (`planTextRoles`, a mesma conta sem gravar, sobre o rascunho antes dos patches) — e o `applyPatches` recebe uma
   CÓPIA do patch com o hash do convertido: `patch.convertedChanged` só quando a conversão mudou de verdade.
6. **"Desmarcar fala" vale**: um patch reconhecido "com papel", APLICADO, que escreve `/text` (ou `/text/role`) e deixa
   o objeto sem papel de fala = remoção deliberada → `exclude`: o passo não grava papel NESSE objeto (só nele — a conta
   é a de sempre, ele continua valendo como referência do `near` e das reservas, então nenhum outro objeto muda; a
   reimportação dá o que o editor mostrava). Limite: patch do editor gravado ANTES da I01 (hash sem papel) e depois
   desmarcado não é reconhecido (pedido 7; 0 casos — os 3 jogos não têm `patches/editor.json`).
7. O importador loga `papéis de fala: N caixa(s) e M nome(s) (K pelo semelhante, J pela continuação)` (+ `, D
desmarcada(s) no editor (ficam sem papel)` quando houver).

**Regras dos 3 jogos** (os kits que a análise mediu; só nomes de shape, formas, posições em pt, fontes e faixas de
slide — nenhum texto, nome de personagem ou imagem dos jogos):

| Perfil                                    | Regras (`id`)                                                                            | Kit                                                                                                                                                                                                                                      |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `subteste`                                | `sub-a-fala` + `sub-a-nome`                                                              | estilo A (eps 1–3): `Dialogue` + aba do nome (forma livre em x 158,62 pt, Comic Sans negrito, ≤ 96 pt da fala)                                                                                                                           |
|                                           | `sub-b-fala` + `sub-b-nome`                                                              | B (ep1 771–858): as DUAS caixas `DF`/`OF` (texto com contorno = 2 camadas do mesmo texto) + o nome em caixa de texto                                                                                                                     |
|                                           | `sub-c-balao`                                                                            | C: balões `wedgeRoundRectCallout` com texto (ep1)                                                                                                                                                                                        |
|                                           | `sub-d-inline`, `sub-d-inline-ep2`                                                       | D: "Nome: fala" numa linha (ep1 865–871 e 975–990; ep2 717–735 — este não estava na análise)                                                                                                                                             |
|                                           | `sub-e-rpg` + `sub-e-nome`                                                               | E "RPG falso" (ep1 1039–1070): fala + nome (o rótulo de comando ao lado, 3 pt abaixo, NÃO)                                                                                                                                               |
|                                           | `sub-narracao`                                                                           | narração do ep1 (958–970)                                                                                                                                                                                                                |
|                                           | `sub-salve-fala` + `sub-salve-nome`                                                      | o "Salve a Pátria" embutido no ep2 (755–918)                                                                                                                                                                                             |
| `salve`                                   | `salve-caixa`(+`-nome`), `salve-julgamento`(+`-nome`), `salve-celular`, `salve-narracao` | as 4 caixas: padrão (nome + fala), julgamento, celular (fala no centro; o "quem fala" é retrato, sem texto) e a narração que acumula (a frase nova pela máquina de escrever num slide de fala; as que ficam pelo semelhante/continuação) |
| `generic` (só o projeto `jantar`, `cap1`) | `jantar-pilula` + `jantar-etiqueta`                                                      | a pílula (`roundRect` de 518,2 pt) e a etiqueta (pílula de 34,48 pt de altura, 20 pt, encostada na pílula, com letra ou `???` — os placares numéricos com o mesmo desenho ficam de fora)                                                 |

**Medido** (16/10, máquina compartilhada com outras tarefas; roteiros privados em `local/.cache/w9/I01/`):

| Jogo    | Caixas de fala marcadas × análise                                                                                                                                                                    | Nomes                                                                                  |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| SUB ep1 | **663/663 slides de fala** (§1: A 476/476, B 48/48 slides — 80 caixas DF+OF —, C 73/73, D 23/23, E 32/32, narração 11/11)                                                                            | 551 (A 476 + B 43 + E 32)                                                              |
| SUB ep2 | **789/791** (§3.2: 643 com `PassarDlg` → 642 `Dialogue`; 148 do Salve embutido → 147) + 19 do estilo D que a análise não separou                                                                     | 789                                                                                    |
| SUB ep3 | **154/154**                                                                                                                                                                                          | 154                                                                                    |
| Salve   | **711/714 falas com máquina de escrever** (§5.2; as 3 de fora são os 3 cartões de ato — título, não fala) + as caixas estáticas: 825 caixas em 728 slides (regras 730, semelhante 90, continuação 5) | 624 (13 pelo semelhante: slides de entrada do retrato/nome)                            |
| JANTAR  | **799/801 pílulas** (§4; = 100 % das 799 do projeto — as 2 restantes estavam nos rascunhos ocultos que a importação tira)                                                                            | 733 (32 nomes distintos, todos nomes; a análise contou 682 só com a largura de 15,7 %) |

- **≥ 95 % em cada jogo** (critério): SUB 1.606/1.608 slides das classes da análise (99,9 %), Salve 99,6 % (100 % das
  falas), JANTAR 99,75 %.
- **Amostra conferida: 300 objetos marcados** (100 por jogo, semente fixa 20261016 — `sample.ts`, lista privada em
  `local/.cache/w9/I01/sample.txt`): **0 marcação errada** (cada um é a caixa/balão/linha da fala, a frase da narração ou
  a etiqueta com o nome; inclui 1 pílula VAZIA do JANTAR — uma das 11 caixas vazias da análise — e um personagem
  chamado por número no SUB ep2). Todas as marcas estão em slides de fala ou sem tipo (0 em minigame, sistema, cena).
- **Reimportação (`vnbobo import` dos 3) = antes + só `role`**: para CADA arquivo (`project.json`, as 41 seções, `data/`),
  o novo SEM as linhas `"role": "dialogue"|"speaker"` é byte a byte o de antes — SUB 16 seções com papel + 8 iguais
  (3.151 linhas = 1.657 + 1.494), Salve 9 + 3 (1.449), JANTAR 11 + 1 (1.532); `project.json` igual nos 3; assets (786 /
  108 / 444) e VBA de referência iguais. `import/report.json`: os MESMOS avisos (7.786 / 1.367 / 1.043, mesmos códigos)
  e o MESMO `flow`; muda só `generatedAt`/`durationMs` e sai o `weight.builtBytes` (que o `vnbobo build` regrava).
  Antes de mexer, o importador atual reproduzia o disco exatamente (24/24, 12/12, 12/12 arquivos — `compare.ts`).
- Tempo: a marcação custa 110–135 ms no SUB (2.473 slides, 15.588 formas com texto), 31–48 ms no Salve e 28–31 ms no
  JANTAR; `vnbobo import subteste` 22,4 s (antes 22,7–28,3 s: dentro do ruído).
- Testes: `test/roles.test.ts` (21, sintéticos: leitura das regras e dos 3 perfis, cada filtro, `projects`, filho de
  grupo girado, `near`, papel existente, conflitos, semelhante/continuação e os interruptores, idempotência, `exclude`
  e `planTextRoles`, `guardRolePatches` — forma com fala/nome, grupo, slide, hash sem papel, outro hash, alvo
  inexistente, desmarcados só se aplicado e escrevendo `/text` —, e o `importProject` de um `.pptx` sintético com (a) um
  patch que testa o `/text` CONVERTIDO inteiro — continua aplicando — e (b) os patches do EDITOR: corrigir a fala, desmarcar
  uma caixa e um nome, e um com a base mudada de verdade — 1 `patch.convertedChanged` só, nele —, reimportado 2×
  igual) e `test/roles-real.test.ts` (9, `skipIf` sem `local/projects`: o gravado = as regras atuais, 0 ambíguo,
  cobertura contra a análise, marcas só em slide de fala, nomes curtos). Mutação: 7/7 mutantes do `roles.ts` original
  (sem `near`, semelhante sem capítulo, continuação sem comparar o texto, sobrescrever papel existente, ignorar a máquina
  de escrever, sem o aviso de semelhante duplo, semelhante sem x) e 7/7 do código da correção final (sem a guarda no
  `import.ts`, ignorar `exclude`, desmarcado sem conferir "aplicado", sem conferir "escreve `/text`", sem `projects`, só
  o papel `dialogue` no hash, sem o plano de grupo/slide — `local/.cache/w9/I01fix/mutants.sh`) derrubam ≥ 1 teste.
- **Portão da tarefa** (`npm run gate -- importer --paths src/roles src/import.ts src/profiles test/roles.test.ts
test/roles-real.test.ts CONTRACT.md`): 16/10 17:43 — 19 arquivos / 355 testes; **correção final, 16/10 18:42 e 18:46 (com esta seção
  pronta) — typecheck ok, 19 arquivos / 362 testes verdes** (144 s e 104 s com a máquina carregada pelas outras tarefas),
  prettier ok, exit 0.

**Para quem usa os papéis (P02 histórico/tamanho do texto/leitura em retrato; V07; E15):**

- Um slide pode ter VÁRIAS caixas `dialogue`: o estilo B do SUB (duas camadas `DF`/`OF` com o MESMO texto — o contorno é
  o truque) e a narração do Salve (as frases de cima continuam no slide; a nova é a que tem a máquina de escrever). O
  Salve também repete a fala em 2 slides seguidos (o de entrada toca a caixa e o seguinte espera o Z). **Para o
  histórico não repetir**: no mesmo slide, textos iguais contam uma vez; e uma caixa com o MESMO texto de uma `dialogue`
  do slide anterior já foi vista. O tamanho do texto deve escalar TODAS (as duas camadas do B juntas).
- Há fala sem nome (narração, balões C, "Nome: fala" do D — o nome está no texto —, celular do Salve, falas sem etiqueta
  do JANTAR) e nome sem fala (slides de entrada do Salve). O nome de uma fala = a `speaker` mais perto (`boxGap` do
  `roles.ts`; no SUB e no JANTAR sempre ≤ 96 pt da caixa).
- O estilo D do SUB usa o próprio texto da fala como botão (`Next`, `ui`): o papel não muda o toque.
- **"Semelhante" do editor (E06/E10/E15, regra 1 "mesmo papel") — ALCANCE MAIOR nos jogos com vários kits**: com os
  papéis, Selecionar Semelhantes, o Pincel de Formatação/Animação "em todos os semelhantes" e o Formatar com os
  semelhantes selecionados alcançam TODAS as caixas do mesmo papel do projeto, de todos os estilos e episódios, num gesto
  (o Ctrl+Z desfaz, mas o alcance surpreende). Medido com o `findSimilar` do próprio editor (`local/.cache/w9/I01fix/kits.ts`;
  o "sem papel" é o do verificador): SUB — balão C 10 → **1.657** objetos em 1.625 slides (ep1–ep3), estilo B 41 → 1.657,
  Salve embutido 147 → 1.657, RPG E 32 → 1.657; nomes → 1.494. Salve — narração 9 → 825, caixa padrão 1 → 825. JANTAR
  (um kit só) 798 → 799 (a pílula deslocada do slide 310 entra: é fala). **Pedido 6** ao E06 (com a regra medida); até
  lá a V07 e a E15 contam com isso, e quem usar o "semelhante" nos jogos importados deve saber que a regra 1 vale para o
  projeto inteiro.
- **Tamanho do texto (P01/P02)**: com `setTextScale(1.4)` nas caixas marcadas, o `fitSpeech` do render (P01) encolhe
  parte do texto ABAIXO do tamanho original — nomes do JANTAR a 0,74×, algumas falas a 0,94× — e 3 de 27 objetos medidos
  do SUB passam da forma por mais de 2 px (ep1.s390/19, ep2.s2480/32, ep2.s2236/9; `scale-check` do verificador, Edge
  Android 800×360). Sem papel nada muda. Não é da marcação; registrado para o critério "tamanho do texto nos 3 jogos" da
  P02: piso do ajuste ≥ 1 quando a escala pedida é > 1, e o transbordo medido.

**Decisões (com o motivo):**

- **Regras nos perfis EMBUTIDOS** (`src/profiles/*.json`), não em `local/`: os perfis do SUB e do Salve já são do
  repositório até a publicação da engine (DECISOES, decisões menores) e as regras só têm nomes de shape, formas,
  posições e fontes; a pílula do JANTAR fica no `generic` restrita ao PROJETO `jantar` (`projects`) e ao `cap1` (como
  o resto do JANTAR que já está lá, `params.slides.cap1`). Sem o filtro de projeto, qualquer importação genérica com um
  capítulo `cap1` e um `roundRect` de 518,2 pt seria marcada (achado da verificação). Um perfil privado do JANTAR em
  `local/` foi descartado: o perfil não tem herança (copiaria o `generic` inteiro e ficaria para trás) e mudaria o
  `import.profile` do `project.json` (o byte a byte da reimportação).
- **Depois dos patches**: os patches dos 3 jogos testam o JSON convertido; com o papel antes eles dariam
  `patch.convertedChanged`/`testFailed`. Patch que PÕE papel é respeitado (quem já tem papel não muda).
- **O hash "com papel" dos patches do editor** é reconhecido no importador (`role-patches.ts`), não pedido ao editor
  (calcular o hash sem o papel): o hash continua sendo "o objeto que o usuário viu", o editor não muda e os patches que
  ele já gravou (com papel) valem. O `applyPatches` (T05) não foi tocado: recebe uma CÓPIA dos patches reconhecidos com
  o hash do convertido (o pedido 8, opcional, troca isso por um gancho).
- **"Desmarcar fala" vale só no objeto desmarcado**: ele continua valendo como referência do `near` e das reservas (o
  nome encostado e as caixas semelhantes NÃO perdem o papel junto) — a reimportação dá exatamente o que o editor
  mostrava; tirar o papel de muitas caixas é com o "Selecionar Semelhantes" do editor.
- **Reserva "continuação"** além do semelhante: a narração do Salve redimensiona a caixa de uma frase de um slide para
  o outro (450 × 474 pt) e o semelhante (largura ±1 pt) a perdia; com ela as frases que ficam são 100 % marcadas.
- **Caixa vazia do kit é caixa de fala** (11 pílulas do JANTAR): é o lugar da fala (a Nova Fala da v0 também esvazia).
- **Mensagem do jogo na caixa de fala é fala** (o aviso de derrota na pílula do JANTAR, instruções na caixa): é o kit de
  fala falando; o histórico mostra como o original mostrava.
- **Créditos comentados do ep2 (1111–1122) e cartões de ato do Salve ficam SEM papel** (têm máquina de escrever, mas não
  são fala de personagem nem caixa do kit).

**Player (e2e, critério "e2e do player verdes")** — contra os 3 projetos REIMPORTADOS, no Edge (`channel: 'msedge'`,
Android emulado 800×360 com toques nos casos móveis), 16/10 17:40: `vitest run --project player-e2e` **6 arquivos, 29
verdes + 1 pulado** (155 s; o pulado é o playthrough longo, só com `VNBOBO_E2E_REAL=1`), `--project player` **8
arquivos / 78 verdes**. O playthrough longo do ep3 (`VNBOBO_E2E_REAL=1`, opcional, fora de qualquer portão) para no
ÚLTIMO passo (`ep3.s2880` → `endShow` → esperar `menu.*`, 30 s) — e para IGUAL sobre uma cópia do SUB de ANTES da
reimportação, sem nenhum `role` (`local/.cache/w9/I01/e2e-before/`, mesmo teste com só o `PROJECT_DIR` trocado): não é da
I01 (a última rodada verde em `local/.cache/t10/` é de 13/10, antes da W6–W8). Fica como pendência do dono do player/
runtime (abaixo).

**Desvios do plano:** (a) o plano falava em "perfis em `local/`" — ver a 1ª decisão (o JANTAR agora com filtro de
projeto); (b) aviso de caixa ambígua com o código provisório `action.badParameter` (`warn`, não `info`; pedido 1; 0
casos reais — o formato está congelado na onda 1 e nenhum código `info` existente serve); (c) "e2e do player": os do
portão estão verdes; o playthrough longo opcional está vermelho ANTES e DEPOIS da I01 (acima); (d) **o marco depende do
pedido 2** para o portão GLOBAL ficar verde (4 casos do editor com dados reais; abaixo).

**Pendências / avisos para outras tarefas:**

- **P04 (byte a byte do build)**: os pedaços publicados dos 3 jogos passam a ter `"role"` nas caixas de fala (só isso).
  Compare o "antes/depois" do SEU código construindo os DOIS a partir dos projetos reimportados (ou desconte as linhas
  de `role`); os sites de `local/dist/` (W8) foram construídos ANTES desta reimportação e a I01 NÃO os reconstruiu.
- **Portão GLOBAL — VERMELHO até o pedido 2 entrar**: 4 casos de 3 testes do EDITOR que copiam o JANTAR real contavam
  as caixas pela GEOMETRIA sem papel (798) e ficam vermelhos com os papéis (799 — a regra 1 do semelhante acha também a
  pílula deslocada do slide 310 — e `markSpeechRole` numa caixa que já é `dialogue` devolve `false`). A causa é a
  reimportação da I01 (os mesmos 3 arquivos sobre cópias sem papel: 38/38). Remendo v2 pronto e conferido (pedido 2), com
  casos COM papel. **O marco para a P02 só vale com o portão global verde: o arquiteto do editor aplica o pedido 2 antes
  de declará-lo.**
- **E06 / V07 / E15 ("semelhante" com papéis)**: ver "Para quem usa os papéis" e o pedido 6.
- **P01 / P02 (tamanho do texto)**: ver "Para quem usa os papéis" (`fitSpeech` encolhe abaixo do original com escala > 1).
- **P03**: os achados do verificador nos 3 jogos não mudam com o papel — MEDIDO com o MESMO código do verificador sobre o
  projeto de antes e o reimportado (`verifydiff.ts`, privado): SUB 280 = 280, Salve 6 = 6, JANTAR 63 = 63 achados e o
  relatório inteiro igual (o `fonts.ts` só olha `data`; `flow` igual).
- **P02 / arquiteto (player)**: o playthrough longo do ep3 (`player/test/e2e-real.test.ts`, `VNBOBO_E2E_REAL=1`) não
  volta ao launcher depois do `endShow` do `ep3.s2880` (espera `menu.*` estoura 30 s), com e sem os papéis — conferir
  junto com a P01/P02 (o `endShow` → "quem abriu o capítulo").

**Pedidos (I01):**

1. **Arquiteto da F5 (formato, `WARNING_CODES`)** — `text.roleAmbiguous` (`info`, "Papel de fala ambíguo: a caixa casa
   com regras ou semelhantes de papéis diferentes, ou já tem outro papel; ficou com o papel que tinha (ou sem papel)").
   Contorno: `ROLE_AMBIGUOUS_CODE` = `action.badParameter` até o código existir (troca sozinho: `Object.hasOwn`).
2. **Arquiteto do editor (`editor/test/{similar,anim-commands,speech-commands}.test.ts`) — BLOQUEIA o portão global** —
   `jantarDoc(withRoles = false)`: o caso que já existia é o do projeto SEM papel (acha as caixas pela geometria, 798),
   então a cópia tira `dialogue`/`speaker`; e DOIS casos novos COM os papéis do disco (`jantarDoc(true)`): no
   `similar`, a regra 1 acha as 799 caixas (todas `dialogue`, inclusive a pílula deslocada); no `speech-commands`, as
   799 já vêm marcadas e `markSpeechRole` de novo devolve `false` sem mudar o documento. Remendo v2 pronto:
   `local/.cache/w9/I01/pedido-editor/v2/{similar,anim-commands,speech-commands}.diff` (gerado por `v2/make.cjs` a partir
   da árvore ATUAL). Conferido sem tocar no repositório (`v2/vitest.config.ts` roda as cópias, 16/10 18:37): **40/40**
   contra o JANTAR reimportado (os 38 de antes + os 2 COM papel); os originais dão 4 vermelhos.
3. **Arquiteto (barril `src/index.ts`, opcional)** — reexportar `markTextRoles`, `textRoleParams`, `slideCandidates`,
   `TextRoleRule`, `TextRoleStats`, `ROLE_AMBIGUOUS_CODE` (a V07 marca "as caixas que sobram" e o importar no editor da
   F7 roda o mesmo passo). Contorno: nenhum consumidor ainda; os testes importam de `src/roles/roles.ts`.
4. **Arquiteto/E06 (opcional)** — a regra 2 do "semelhante" (assinatura da geometria, pose no mundo, `isSimilar`) num
   lugar só, no formato (CLAUDE.md: semântica compartilhada mora no formato). Contorno: o `roles.ts` espelha a regra com
   as MESMAS constantes (`SIMILAR_TOLERANCE_PT` 1, `SIMILAR_TOLERANCE_DEG` 0,5).
5. **Arquiteto (registro)** — `docs/CONTRATO_MUDANCAS.md`: o parâmetro de perfil `params.textRoles` (dados, nenhum campo
   novo no formato; regras com `projects`), o passo 5b do `importProject` (com a guarda dos patches do editor antes do
   `applyPatches`) e a reimportação dos 3 jogos (só `role` muda); no topo deste arquivo (do arquiteto), a tabela
   "Parâmetros de perfil com consumidor" ganha a linha `textRoles` → I01, a "Módulos e donos" a linha `roles/` → I01
   (`markTextRoles`, `planTextRoles`, `textRoleParams`, `guardRolePatches`) e o "Fluxo" o passo "papéis de fala" entre
   `applyPatches` e a poda de assets. Contorno: esta seção e o comentário do topo de `import.ts` (passo 5b) documentam.
6. **E06 / arquiteto do editor (`editor/src/doc/similar.ts`, `isSimilar`, regra 1)** — a regra 1 exigir o mesmo papel E
   o mesmo KIT: mesma geometria e mesma largura (±`SIMILAR_TOLERANCE_PT`), isto é
   `if (a.role && a.role === b.role && a.kind === b.kind && a.geometry === b.geometry && near(a.w, b.w, tolerancePt))`.
   Medido com uma cópia da regra (`local/.cache/w9/I01fix/kits.ts`, `kits-geo+w.txt`): SUB A (`Dialogue`, os 3
   episódios — o MESMO kit) 1.291, B 41/76 (as camadas DF/OF), C 73 (todos os balões; sem papel eram 10), E 32, Salve
   embutido 147, narração 7; Salve caixa padrão 543 (sem papel: 1), julgamento 69, narração 44 (sem papel: 9); JANTAR
   799 (igual). Só "mesmo papel + mesma geometria" NÃO basta (SUB 1.573, Salve 825: os kits são quase todos `rect`) e
   "+ mesma fonte" junta os 4 kits do Salve (todos Rubik). Num projeto do editor (um kit, caixas copiadas pela Nova
   Fala) a largura é a mesma: nada muda. Contorno: nenhum (registrado em "Para quem usa os papéis").
7. **Arquiteto do editor (`io/migration.ts`, baixa prioridade)** — "Desmarcar fala" num objeto cujo patch
   `editor:object:<id>` foi gravado ANTES da I01 (hash SEM papel) não é reconhecido pela reimportação (o hash não diz que
   havia papel) e a caixa volta a ser marcada. Proposta: ao tirar um papel de fala que o objeto CARREGADO tinha, o
   `mergePatches` regrava o `hash` desse patch com o do objeto carregado (ou o formato ganha um marcador explícito "não
   é fala"). 0 casos hoje (os 3 jogos não têm `patches/editor.json`).
8. **Arquiteto do importador (`src/patches.ts`, opcional)** — `PatchExtra.acceptHash?(target, value): readonly string[]`
   (hashes alternativos aceitos como "o JSON convertido"), para o `role-patches.ts` não precisar entregar CÓPIAS dos
   patches com o hash trocado. Contorno: a cópia (os arquivos recebidos não mudam; só o `hash` da cópia difere).

**Correção final (16/10, depois da verificação `needs_fixes` — `local/.cache/w9/I01.verify.json`).** Cada achado, o
que foi feito e a medição (roteiros privados em `local/.cache/w9/I01fix/`):

| Achado                                                                                                                                                 | Feito                                                                                                                                                                                                      | Medido                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (major) patch do editor numa caixa de fala/nome avisava `patch.convertedChanged` falso a cada reimportação (o hash é o do objeto CARREGADO, com papel) | `role-patches.ts`: o hash "com papel" é reconhecido antes do `applyPatches` (forma: `dialogue` ou `speaker`; grupo/slide: os papéis do plano) e o `applyPatches` recebe uma cópia com o hash do convertido | fluxo REAL do editor (roteiro do verificador, `vt/roundtrip.test.ts`: abrir uma cópia do JANTAR reimportado, `setTextBody` numa pílula, Salvar, reimportar com os patches): **0 `patch.convertedChanged`** (antes 2), 2 `patch.applied`; na cópia sem papéis, igual ao antes (0 / 1 aplicado) |
| (major) "Desmarcar fala" sumia na reimportação, em silêncio                                                                                            | patch reconhecido "com papel", aplicado, que escreve `/text` sem papel = desmarcado → `markTextRoles(…, { exclude })` não grava papel NESSE objeto (os outros não mudam) e o log diz quantos               | mesmo roteiro: a caixa desmarcada fica **sem papel** depois da reimportação (antes: `dialogue`); sintético ponta a ponta com caixa e nome desmarcados, reimportado 2× igual. Limite: patch gravado antes da I01 (pedido 7; 0 casos)                                                           |
| (major) portão GLOBAL vermelho em 4 casos do editor                                                                                                    | fora do dono da I01 (testes do editor): remendo v2 do pedido 2, com 2 casos COM papel além do caso sem papel; o marco fica condicionado a ele (desvio (d))                                                 | cópias remendadas 40/40 contra o JANTAR reimportado (originais: 4 vermelhos)                                                                                                                                                                                                                  |
| (major) "semelhante" do editor junta todos os kits de fala                                                                                             | fora do dono (`editor/src/doc/similar.ts`): pedido 6 com a regra MEDIDA (mesmo papel + mesma geometria + mesma largura) e o efeito registrado em "Para quem usa os papéis" (V07/E15)                       | SUB C 1.657 → 73, B 1.657 → 41/76, Salve caixa padrão 825 → 543, narração 825 → 44; JANTAR 799 = 799 (`kits-geo+w.txt`)                                                                                                                                                                       |
| (minor) caixa ambígua sai `action.badParameter` (`warn`)                                                                                               | mantido: o formato está congelado (pedido 1; o contorno troca sozinho quando o código entrar) e nenhum código `info` existente descreve o caso                                                             | 0 casos nos 3 jogos                                                                                                                                                                                                                                                                           |
| (minor) regras do JANTAR no `generic` só com `cap1`                                                                                                    | filtro novo `projects` nas regras (`["jantar"]` nas duas); regra com filtro e sem `projectId` no contexto não vale                                                                                         | sintético: outro projeto / sem projeto = 0 marca; o JANTAR continua igual (abaixo)                                                                                                                                                                                                            |
| (minor) `fitSpeech` encolhe abaixo do original com escala 1,4                                                                                          | não é da I01: registrado para a P01/P02 em "Para quem usa os papéis"                                                                                                                                       | —                                                                                                                                                                                                                                                                                             |

- **Reimportação com o código da correção final = disco byte a byte** (`reimport-check.ts`, `importGame` sem gravar, 16/10
  18:36): JANTAR **12/12**, Salve **12/12**, SUB **24/24** arquivos iguais (`project.json`, seções, `data/`); os mesmos
  papéis (799 + 733, 825 + 624, 1.657 + 1.494), os mesmos avisos (1.043 / 1.367 / 7.786) e 0 `patch.convertedChanged`. Os
  patches dos 3 jogos não têm `hash` (0 de 359): a guarda não muda nada neles e o plano nem é calculado. Os projetos em
  `local/projects` NÃO foram regravados (não precisa).
- O custo novo só existe com patch do editor cujo hash difere do convertido: 2 `stableHash` por forma; o plano (a conta
  inteira sem gravar, 110–135 ms no SUB) só para patch de grupo/slide.
- Nenhuma edição fora do dono: `src/roles/{roles,role-patches}.ts`, `src/import.ts` (passo 5b), `src/profiles/generic.json`,
  `test/roles{,-real}.test.ts` e esta seção. `src/patches.ts` (T05) intocado (pedido 8 opcional).

**Respostas do arquiteto (W9, fim da onda 1 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 onda 1"):** 1 **ACEITO**
(`WARNING_CODES['text.roleAmbiguous']`, `info`: o contorno trocou sozinho); 2 **ACEITO** (o remendo v2; portão global
verde); 3 **ADIADO** (sem consumidor); 4 **ADIADO**; 5 **ACEITO** (registrado; topo deste arquivo atualizado); 6 **ACEITO
com ajuste** (a etiqueta casa pela ALTURA: o JANTAR tem um kit de etiqueta com 7 larguras — 733 pela altura, 640 pela
largura); 7 e 8 **ADIADOS** (0 casos / contorno testado); `fitSpeech` com escala > 1: **ENCAMINHADO à P02**.

## I1 — importador no navegador: núcleo puro (F7, W11)

**Estado (18/10/2026): MARCO 1 FEITO — go/no-go = WORKER (passou em TODOS os tetos do PLANO_F7 I1 (b) na rodada
final; plano B não acionado).** `importProject` roda pelo NÚCLEO PURO (`src/pipeline.ts`, entrada `src/core.ts`) num
Web Worker do Edge (`src/worker.ts`): fontes `Blob`/`File` lidas por fatias (só leitura), a pasta do jogo por arquivos
ou por `FileSystemDirectoryHandle` só leitura, o perfil como DADO, a mídia em FLUXO para um `AssetSink` (≤ 64 MiB em
trânsito, com contrapressão), SHA-256 pelo `crypto.subtle`, progresso por slide e cancelamento. A CLI
(`vnbobo import`) passa pelo MESMO núcleo — a entrada Node (`src/import.ts`) só acrescenta arquivo, pasta,
`node:crypto` e a gravação — e grava os 3 jogos **byte a byte iguais** aos de antes. Dono (PLANO_F7 §3): `src/**`
(menos `profiles/**` e `index.ts`), com `context.ts` e `pkg/zip.ts` CEDIDOS na F7; `test/{sha256,stream,datadir,
core-pure,core-worker,gen-pptx,e2e-worker-real}.test.ts`, `test/gen/**`, `test/e2e/**`; esta seção. Nada fora disso
foi tocado (a F5 rodava ao mesmo tempo: `editor`, `player`, `runtime`, `format`, `render`, `cli`, configs e docs ficaram
de fora — o que falta lá está em "Pedidos (I1)").

**Critérios de pronto (PLANO_F7 I1) — medidos** (máquina COMPARTILHADA com a F5: i5-12450H 4P+4E, 12 threads; Edge
instalado headless; os tempos variam ~±20 % entre rodadas):

| Critério                                                                 | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) CLI dos 3 jogos com o núcleo novo = antes                            | **1.480 de 1.480 arquivos IGUAIS** (SUB 879, Salve 140, JANTAR 461: `project.json`, seções, `data/`, `import/report.{json,html}`, `import/cli.json`, `import/vba/**` e TODOS os assets byte a byte; normalizado só o `durationMs`; relógio fixo). Linha de base gravada ANTES de qualquer mudança, com o `importGame` da CLI numa pasta temporária de projetos (patches copiados de `local/projects/<id>/patches`); `local/projects` nunca foi regravado (= a linha de base, menos data/duração e o `builtBytes` do build) |
| (b) ep2 ≤ 2× o Node da mesma rodada e ≤ 1 GiB                            | **1,18×** (Edge 14,7 / 11,4 / 11,1 s, mediana 11,4 × Node 12,1 / 9,7 / 9,3 s, mediana 9,7); renderizador **+439 MiB** no pior (396 / 439 / 411); Node `maxRSS` 391–428 MiB                                                                                                                                                                                                                                                                                                                                                 |
| (b) SUB inteiro ≤ 2× e ≤ 1,25 GiB                                        | **1,04×** (Edge 19,1 / 19,9 / 18,6 s × Node 20,9 / 18,3 / 18,1 s); renderizador **+741 MiB** no pior (741 / 738 / 705); Node `maxRSS` 705–712 MiB; 2.473 slides, 786 assets, 790 entregas / 570,7 MiB                                                                                                                                                                                                                                                                                                                      |
| (b) JANTAR ≤ 2×                                                          | **1,51×** (Edge 4,18 / 3,55 / 3,60 s × Node 2,58 / 2,39 / 2,30 s); renderizador +284 MiB. A MENOR folga — ver "Medidas" (2,03× numa rodada antes das leituras antecipadas)                                                                                                                                                                                                                                                                                                                                                 |
| (c) mídia retida pelo importador ≤ 64 MiB (contador do sink)             | em trânsito no pior: ep2 15,7 MiB, SUB 17,5 MiB (escritor que confirma na hora); **63,99 MiB** com o escritor HTTP lento (o teto segurou: 19 s esperando o escritor). Antes: o registro guardava ~346 MiB (ep2) / ~600 MB (SUB) até o fim. Teste: `stream.test.ts` (teto 96 KiB, escritor lento e escritor travado)                                                                                                                                                                                                        |
| (d) cancelar ≤ 1 s                                                       | **90 ms** do `cancel` ao `cancelled` (ep2, no slide 300); hospedeiro com `terminate()` em `CANCEL_GRACE_MS` = 1 s de reserva. Testes: núcleo (para no slide seguinte) e protocolo                                                                                                                                                                                                                                                                                                                                          |
| (e) original intacto                                                     | **146 arquivos** (a pasta do SUB inteira — 4 apresentações + `Data/` — e o JANTAR): sha256 + data de modificação antes = depois de toda a rodada no Edge e no Node                                                                                                                                                                                                                                                                                                                                                         |
| (f) bundle do Worker ≤ 250 KB gzip e 0 perfis dos jogos                  | **155.311 B gzip** (516.664 B; build de produção vite, minificado); varredura: **0 de 179** textos distintivos dos perfis embutidos (os que só existem nos `.json` de `profiles/`)                                                                                                                                                                                                                                                                                                                                         |
| (g) 0 `node:*` no núcleo                                                 | typecheck de pureza (`core-pure.test.ts`): `core.ts` + `worker.ts` compilam com `types: []` e `lib: ES2023` (+ 4 globais comuns); o programa não inclui `@types/node`, `profiles/`, `import.ts`, `pkg/zip.ts` nem o barril; controle positivo: o mesmo programa com `node:fs`/`Buffer` FALHA                                                                                                                                                                                                                               |
| (h) `AssetId` iguais por `crypto.subtle`, `node:crypto` e a reserva pura | `sha256.test.ts`: casos de borda do preenchimento (0…1 MiB+13), importação inteira do sintético (projeto idêntico pelas 3 vias) e o **ep3 real** (mesmos `AssetId` e seções pelas 3 vias)                                                                                                                                                                                                                                                                                                                                  |

Também medido: **Worker = Node** no ep2 (33 arquivos de texto do projeto idênticos, normalizada a duração) e no sintético
(com a pasta de dados por um `FileSystemDirectoryHandle` DE VERDADE — OPFS do Edge); o sink HTTP conferiu o SHA-256 de
cada asset recebido (464 do ep2, 0 errados). Resultado completo: `local/.cache/i1/measure-final.json` (privado).

**Medidas (o que mudou o desenho):**

- **Leitura de `Blob` no Worker** — cada `slice().arrayBuffer()` é uma ida ao processo do navegador: ~2,8 ms + ~480 MB/s
  (JANTAR, 170 MB lido inteiro no Worker: fatias de 64 KiB 7,7 s; 330 KiB 2,0 s; 4 MiB 0,62 s; 16 MiB 0,42 s). Lendo
  cabeçalho e dados de cada parte direto (3.617 leituras), o JANTAR levou **6,7×** o Node; com blocos de 256 KiB
  2,25–2,48×; com blocos de 4 MiB × 16 (LRU) + cabeçalho e dados numa leitura só, 1,18–2,03× (uma rodada reprovou);
  com +1 bloco ANTECIPADO e a mídia lida num buffer só dela, **1,39× e 1,51×** nas duas rodadas seguintes. Escolha
  pela simulação sobre o padrão de acesso REAL do importador (gravado no Node; ep2 3.785 leituras, 1.242 para trás):
  77 → 44 esperas no ep2 e 46 → 26 no JANTAR com a antecipação (33 de 38 e 20 de 23 blocos antecipados usados).
- **Onde vai o tempo no Edge** (`ImportResult.stats.timing`, rodada final): ep2 leituras 0,9–1,3 s (Node 1,2–2,6 s),
  `crypto.subtle` 0,44–0,62 s, pasta de dados (pré-hash de 146 MB) 0,84–1,10 s; o resto é conversão, ~igual ao Node.
  No JANTAR a CONVERSÃO no Edge custa ~1,5× a do Node (Worker e thread principal parecidos — perfil de CPU: `inflt` do
  fflate 2×, tempo nativo de cópia/leitura); é a folga menor dos três.
- **Escritor HTTP ingênuo** (informativo, não é critério do I1): mandando cada asset por `PUT` à página de medida, o
  ep2 levou 34 s e o processo do NAVEGADOR foi a 1,1 GiB (envios sem fila); com fila de 2 envios e `setNoDelay` no
  servidor, o navegador ficou em 326 MiB, mas foram 50 s (~7 MB/s no loopback desta máquina) e o renderizador +751 MiB
  (o importador continuou ≤ 64 MiB em trânsito). Não decide o go/no-go (o plano B também envia ~300 MB ao servidor —
  o original), mas o escritor da I2 (`dev/import-route.ts`) precisa de medida própria (pedido 4).
- **CLI mais leve**: importar e gravar os 3 jogos num processo só: `maxRSS` **834 MiB** (antes 1.252 MiB) e SUB 24,7 s
  (antes 27,8 s) — o registro não guarda mais a mídia até o fim (estágio em disco).

**Módulos (novos ou mudados; o barril `src/index.ts` NÃO mudou — a API Node continua saindo por ele):**

| Arquivo                                                          | Puro?          | Conteúdo                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core.ts`                                                    | sim            | entrada `./core` (pedido 1): `importProject` (= `importProjectCore`), `projectFiles`, `blobByteSource`, `bufferByteSource`, `ZipReader`, `openPackageFromSource`, SHA-256 (`webDigest`, `sha256Hex`, `JS_DIGEST`), `createAssetRegistry`, `MEDIA_RETAIN_LIMIT`, as fontes de `sources.ts`, `serveImportWorker` e o protocolo do Worker |
| `src/pipeline.ts`                                                | sim            | a orquestração que era de `import.ts` (MOVIDA: mesma ordem, mesmo código) + `importProjectCore(options, hooks)`, `createImportContextWith`, `dataFilesFrom`, `projectFiles`, `ImportCancelledError`; `ImportResult.stats` (fluxo de mídia, pasta de dados, tempos — fora do projeto e do relatório)                                    |
| `src/import.ts`                                                  | não (Node)     | `importProject(ImportOptions)` = núcleo + `fileByteSource` + `nodeDataDir` + `NODE_DIGEST` + sink de ESTÁGIO; `writeProject(…, mapa \| StagedAssets)`, `openPackage(caminho)` (veio de `pkg/package.ts`), `createImportContext` (registro com `node:crypto`), `localDataFiles`, `assertOutDirSafe`; reexporta o núcleo                 |
| `src/media/sha256.ts`                                            | sim            | SHA-256 em JS puro (reserva), `webDigest()`, `DigestProvider`                                                                                                                                                                                                                                                                          |
| `src/media/media.ts`                                             | sim (era Node) | registro com digest injetável; `addAsync` (hash assíncrono e ESPAÇO no escritor antes da entrega), `flush` (releitura da pasta de dados, conferindo tamanho e SHA-256), `stats`; `registerAssetAsync`                                                                                                                                  |
| `src/pkg/zip-core.ts`, `src/pkg/zip.ts`                          | sim / Node     | o leitor de ZIP (era `zip.ts`) + `blobByteSource` (blocos de 4 MiB × 16, +1 antecipado) + cabeçalho e dados juntos nas partes ≤ 64 KiB; `zip.ts` = `fileByteSource` + reexporta (quem importa `pkg/zip.ts`, inclusive `@vnbobo/assets`, não muda)                                                                                      |
| `src/pkg/package.ts`                                             | sim            | `openPackage(caminho)` saiu para `import.ts`; `openPackageFromSource` fecha a fonte se falhar; exemplo de nome genérico (pedido do L1)                                                                                                                                                                                                 |
| `src/sources.ts`                                                 | sim            | `DataDirSource` de `File` (`filesDataDir`, com `readSync` por `FileReaderSync` no Worker), de handle (`walkDirectory`), de memória; `fileTreeFromInput`, `describeGameFolder`, `subTree`; a ordem da listagem é a do Node                                                                                                              |
| `src/worker-protocol.ts`, `src/worker-serve.ts`, `src/worker.ts` | sim            | protocolo (`start`/`ack`/`cancel` → `progress`/`asset`/`file`/`log`/`done`/`error`/`cancelled`), o lado Worker (`serveImportWorker`: valida perfil e patches recebidos) e o módulo de Worker de referência (só liga dentro de um Worker de verdade)                                                                                    |
| `src/context.ts`                                                 | sim            | `ImportSettings` (o que a conversão lê) × `ImportOptions` (entrada Node: `outDir`, `dataDir`, `sink`); `ImportContext.options: ImportContextOptions`; `DataDirSource.readSync?`; `AssetRegistry.addAsync?`/`flush?` (opcionais: os registros de teste continuam valendo)                                                               |
| `src/shapes/paint.ts`, `src/timing/transition.ts`                | sim            | as duas leituras de mídia do pacote registram por `registerAssetAsync` (o ponto assíncrono)                                                                                                                                                                                                                                            |

**Decisões (com motivo):**

- **Um núcleo, duas entradas.** `pipeline.ts` é a orquestração de sempre MOVIDA, não reescrita; o que dependia do Node
  virou parâmetro (`ByteSource`, `DataDirSource`, `DigestProvider`, `AssetSink`). A CLI, o editor (`io-reimport`) e os
  testes chamam o mesmo `importProject(ImportOptions)` de antes. Prova: os 3 jogos byte a byte.
- **SHA-256 onde o dado chega.** Mídia do pacote: no ponto de leitura assíncrono (`crypto.subtle`; no Node, `node:crypto`
  síncrono). Pasta de dados (passo de lógica SÍNCRONO; T05 intocado): no Worker os arquivos são PRÉ-HASHEADOS pelo
  `crypto.subtle` antes do passo e os bytes que o passo lê vêm marcados (`KnownBytes`) — nenhum módulo da lógica mudou e
  a ordem dos avisos é a mesma; a reserva pura só roda sem `crypto.subtle`.
- **Mídia em fluxo com espaço ANTES da entrega.** O registro espera o escritor até caber o próximo asset (um asset maior
  que o teto vai sozinho) — "em trânsito" nunca passa do teto. Os assets da pasta de dados registrados no passo
  síncrono (músicas: 140 MB no SUB) não ficam na memória: o registro guarda a RELEITURA e entrega depois do passo,
  conferindo tamanho e SHA-256 (arquivo trocado no meio = erro, nunca asset errado — teste).
- **A entrada Node grava por ESTÁGIO.** Cada asset novo vai na hora para uma pasta temporária (fora do projeto e dos
  originais); só depois da validação entra em `assets/` (renomear; noutra unidade, copiar) — "nunca grava projeto
  inválido" continua (teste) e o estágio é apagado sempre. Reimportação: asset que já está no projeto com o mesmo
  tamanho nem vai ao estágio.
- **Fonte `Blob` em blocos grandes** (medida acima); cache ≤ 64 MiB por arquivo aberto (um capítulo por vez).
- **Perfil como dado, validado no Worker.** O Worker não importa `BUILTIN_PROFILES`; o que chega no `start` passa por
  `assertValidProfile`/`assertValidPatchFile` (um "Arquivo de perfil…" é dado não confiável).
- **Pasta do jogo.** Uma permissão: `describeGameFolder` acha as apresentações (ordem estável, sem as travas `~$` do
  PowerPoint, nada de dentro de `Data/`) e a `Data/`; qual arquivo é qual capítulo é de quem chama (catálogo/usuário).
- **Gerador de `.pptx` SINTÉTICO** (`test/gen/pptx.ts`, determinístico): N slides com texto, imagens PNG geradas (únicas +
  uma compartilhada), áudio WAV embutido, hyperlinks (próximo, salto, URL), macro do perfil sintético, transição,
  animação, seções, oculto; pasta de dados sintética e `syntheticProfile()` — para os testes da F7 e o roteiro do amigo.
- **E2e opt-in no projeto `importer`** (`VNBOBO_E2E_I1=1`, ~6 min): é MEDIDA, como o `e2e-f5` do runtime; o projeto
  `importer-e2e` é pedido (1d).

**Desvios do plano (e por quê):**

- `tsconfig.src.json`, a entrada `./core` no `package.json` e o projeto `importer-e2e` são do S0/arquiteto e NÃO foram
  criados nesta rodada (fora dos caminhos permitidos): contornos = typecheck de pureza num tsconfig temporário
  (`core-pure.test.ts`, com controle positivo), imports relativos de `src/core.ts`, e2e no projeto `importer` atrás de
  variável (pedido 1).
- "SUB pelo handle da pasta do jogo": medido pela MESMA pasta escolhida num `<input webkitdirectory>` (os mesmos `File`
  que um handle daria; o seletor de pasta não é automatizável); o caminho do handle de verdade foi provado no Edge com um
  `FileSystemDirectoryHandle` do OPFS (sintético).
- O ep2 foi medido como `only: { ep2: todos }` sobre as 4 fontes do SUB (sozinho, as referências a outros capítulos
  seriam erro de integridade), com a `Data/` e os patches, igual no Node e no Edge.
- O tempo do Edge conta do `start` ao `done` na página (inclui subir o Worker e carregar o bundle).
- "Nunca o arquivo inteiro": no Worker ficam até 16 blocos de 4 MiB por arquivo (64 MiB), não fatias mínimas.

**Testes (32 novos; portão 394 + 8 opt-in):** `sha256` (4: bordas, subarray, sintético pelas 3 vias, ep3 real — skipIf),
`gen-pptx` (3), `stream` (11: uma entrega por id com os bytes do hash, teto com escritor lento, escritor travado,
releitura × pré-carga, pré-hash pelo `crypto.subtle`, arquivo trocado, falha do escritor, cancelar, gravação pelo
estágio = `projectFiles` + só os assets finais = caminho antigo, reimportação, projeto inválido sem gravar nada),
`datadir` (6), `core-pure` (3), `core-worker` (5: protocolo, handle, cancelar, pacote quebrado, perfil inválido),
`e2e-worker-real` (8, opt-in).

**Pedidos (I1):**

1. **Arquiteto da F7 (S0 restante — `package.json`/`tsconfig.src.json` do importador e o `vitest.config.ts` são dele)** —
   (a) `exports` ganha `"./core": "./src/core.ts"` e `"./worker": "./src/worker.ts"` (o editor carrega o Worker por
   `import ImportWorker from '@vnbobo/importer/worker?worker'`); (b) `packages/importer/tsconfig.src.json` = o tsconfig
   que o `core-pure.test.ts` monta (`types: []`, `typeRoots: []`, `lib: ["ES2023"]`, `files: [src/core.ts,
src/worker.ts, core-globals.d.ts]`), com o `core-globals.d.ts` na RAIZ do pacote (em `src/` ou `test/` colide com o
   `@types/node` do `tsconfig.json`; texto = a constante `GLOBALS` do teste: `TextDecoder`, `TextEncoder`,
   `performance.now`, `structuredClone`); (c) `devDependencies` do importador: `vite` e `playwright-core` (já içados;
   o e2e os acha pela raiz); (d) projeto opt-in `importer-e2e` (`packages/importer/vitest.e2e.config.ts` como o do
   runtime, `include: ['test/e2e-*.test.ts']`, grupo 1) no `vitest.config.ts` da raiz — e o `include` do projeto
   `importer` deixa de pegar `e2e-*`.
2. **Arquiteto (registro em `docs/CONTRATO_MUDANCAS.md`)** — contrato interno do importador mudado pela I1 (formato e
   barril intactos): `ImportContext.options: ImportContextOptions`, `AssetRegistry.addAsync?`/`flush?`,
   `DataDirSource.readSync?`, `ImportResult.stats?`, `writeProject(…, mapa | StagedAssets)`, `openPackage` de
   `pkg/package.ts` para `import.ts`, `pkg/zip.ts` → `zip-core.ts` (puro) + `zip.ts` (Node), `createAssetRegistry` sem
   `node:crypto` (padrão: reserva pura; a entrada Node injeta `NODE_DIGEST`); exports novos pelo `export *`
   (`importProjectCore`, `projectFiles`, `ImportCancelledError`, `NODE_DIGEST`, `nodeDataDir`, `MEDIA_RETAIN_LIMIT`,
   `registerAssetAsync`…); e o go/no-go do marco 1 = Worker (com os números desta seção).
3. **Arquiteto (topo deste arquivo)** — "Módulos e donos": `pipeline.ts`, `core.ts`, `sources.ts`, `worker*.ts`,
   `media/sha256.ts`, `pkg/zip-core.ts` → I1; "Regras gerais": "o núcleo (`./core`) não usa Node; ler arquivo/pasta e
   gravar é da entrada Node (`import.ts`)". Contorno: esta seção.
4. **I2 (depois que a F5 fechar)** — hospedar o Worker de referência como a página de medida (`test/e2e/worker-harness.ts`,
   `PAGE_JS`): `start` com os `File` ou `{ handle }` (de `showDirectoryPicker({ mode: 'read' })` — nunca `readwrite`);
   cada `asset` gravado pela rota e SÓ ENTÃO o `ack`; `file` para os textos; `done` → troca atômica; `cancel` +
   `terminate()` em `CANCEL_GRACE_MS`. MEDIR o escritor real: o ingênuo da página levou o navegador a 1,1 GiB e o
   ep2 a 34–50 s (acima); fila curta, sem cópias, e ver o "ACK atrasado" do loopback no Windows.
5. **A1 (onda 2)** — ler mídia de um `.pptx` no navegador = `openPackageFromSource(blobByteSource(file), nome)` de
   `./core` (sem pacote novo — PLANO_F7 §6).
6. **Arquiteto (docs, depois da F5)** — `docs/ARQUITETURA.md` §4 (o núcleo puro + a entrada Node; a gravação por
   estágio) e §11 #13 (resolvido: ZIP/XML no `./core`); PLANO_F7 §0 (os bloqueios do importador para o Worker não
   existem mais; o registro não guarda a mídia).
7. **Portão GLOBAL (arquiteto, quando a F5 fechar)** — rodar com a I1 dentro. Nesta rodada: typecheck GLOBAL verde (25
   configurações) e os consumidores de fora conferidos (`assets/test/originals`, `cli/test/commands`,
   `editor/test/io-reimport`: 43/43).

**Respostas do arquiteto da F7 (W14, 19/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "W14 — ganchos da F7"):**

1. (a) **APLICADO**: `"./core": "./src/core.ts"` e `"./worker": "./src/worker.ts"` no `exports`. (b) **APLICADO**:
   `packages/importer/tsconfig.src.json` (`types: []`, `typeRoots: []`, `lib: ["ES2023"]`, `files:
[core-globals.d.ts, src/core.ts, src/worker.ts]`) + `core-globals.d.ts` na RAIZ (o texto do `GLOBALS`) — o
   `scripts/typecheck.ts` o acha sozinho: 2 configurações verdes; o programa tem 42 arquivos de `importer/src` e 0 de
   `@types/node` ou `profiles/`. O `core-pure.test.ts` pode passar a usar o arquivo (opcional, I1). (c) e (d) **NÃO
   aplicados** (o `e2e-worker-real` é opt-in e se pula no projeto `importer`; o `vitest.config.ts` da raiz fica como
   está enquanto a W13 roda portões) — pendência do S0 (`docs/PLANO_F7.md` §2.2).
2. **REGISTRADO** no CONTRATO_MUDANCAS ("W14"), com o go/no-go = Worker.
3. **NÃO aplicado** (o topo deste arquivo é dividido com a L1 pendente); esta seção continua valendo como contorno.
4. Feito pela I2 (W12).
5. Feito pela A1 (contorno por caminho relativo até a troca do import — pendência da A1).
6. **APLICADO**: `docs/ARQUITETURA.md` §2 (o importador com `./core`/`./worker` puros) e §11 #13 (resolvido sem pacote
   novo); `docs/PLANO_F7.md` §0 fica como o retrato de 17/10 (o estado novo está no §2.2).
7. Portão GLOBAL: do arquiteto de plantão no fechamento da W13 (a W14 rodou o portão do importador — CONTRATO_MUDANCAS).

- Pedidos da I2 à I1 (7: falhar alto sem o leitor de CFB; 10: `file` em bytes transferidos e `start.have`): pendências
  da I1 (§2.2 do PLANO_F7).

**Pendências (I1):** (a) o handle de verdade da PASTA DO JOGO só com o OPFS (o roteiro com o seletor é da I2, contado
à mão). (b) No Worker a pasta de dados é lida 2–3 vezes (pré-hash, leitura síncrona no passo de lógica, releitura para
o sink): 0,7–0,9 s no SUB; dá para cortar se virar gargalo. (c) "Worker = Node" conferido no ep2 e no sintético; no SUB
inteiro e no JANTAR, contagem de slides e o hash de cada asset. (d) A folga do JANTAR (1,39–1,51×; uma rodada antes
das leituras antecipadas deu 2,03×): se a máquina do Erick ficar perto de 2×, o próximo passo é descomprimir o XML pelo
`DecompressionStream` nativo (o `inflt` do fflate é ~2× mais lento no Edge).

## W13 onda 1 (F6) — a guarda do que o importador valida (arquiteto da F6 de plantão, 19/10/2026)

Pedido do PLANO_F6 §1.1 (os 13 lugares) + o do fechamento da F5 (encaminhado à I1, que fechou), aplicados pelo
plantão (o importador não tem tarefa ativa) — `docs/CONTRATO_MUDANCAS.md`, "W13 onda 1".

- `src/patches.ts`: **`IMPORT_GUARD`** = `Object.freeze({ ...ENGINE_ACCEPT, f5: 'refuse' })` (exportada do arquivo, fora
  do barril) no `slideError` (patch de slide/objeto) e no patch de projeto; `src/pipeline.ts`: a mesma no passo 6
  (`validateProject`/`validateSectionFile` do que foi gerado, DEPOIS dos patches). A lógica da F6 que um patch do
  editor traz (`timers`, `watches`, `advance.when`, condições de objeto com `slideTime()`) é ACEITA — a reimportação de
  um projeto "em migração" com esses patches não cai mais com `ImportValidationError`; os campos da F5 são RECUSADOS de
  propósito (o importador nunca os gera e o editor não os grava como patch). A F6 vem da constante — nunca de um literal.
- `test/patches-guard.test.ts` (NOVO): a constante; temporizador + regra + `advance.when` + `visibleWhen` com
  `slideTime()` APLICADOS; `set /layout` RECUSADO com a frase da F5 e o slide intacto. O editor prova o caminho inteiro
  (`editor/test/logic-commands.test.ts`: os patches gerados pela migração aplicados por `applyPatches` e validados com
  `IMPORT_GUARD`, o slide reimportado = o do editor).
- Ainda sem a constante (F7): `editor/dev/import-route.ts` (I2) — valida o que o importador GERA.
  **W15: FEITO** (`ENGINE_ACCEPT` nos dois validadores do `textIssue`; a varredura `f6-guard-sweep` ficou sem `PENDING`).

## W15 — arquiteto do editor da F7 (T2, 21/10/2026): o que o importador recebeu

Pendências do S0 e das tarefas autoras que caem no importador (`docs/CONTRATO_MUDANCAS.md`, "W15"):

- **`package.json` — `sideEffects: ["./src/worker.ts"]`** (NOVO). Com o editor importando pela entrada
  `@vnbobo/importer/core` (pendência I2 6, feita nesta onda), o empacotador passou a avaliar o `core.ts` inteiro na
  página: sem a marca, o bundle PRINCIPAL do editor cresceu **+71.349 B cru / +25,7 KB gzip** (3.570.378 × 3.499.029
  B — `local/.cache/w15/T2/build-{antes,depois-core}.json`); com ela, **3.499.219 B** (+190 B: só o nome novo do
  módulo). O único módulo do pacote com efeito ao ser carregado é o `src/worker.ts` (liga o protocolo ao `self`); todos
  os outros só declaram. O Worker de importação continua lendo o VBA no bundle de PRODUÇÃO
  (`editor/test/import-worker-bundle.test.ts`, que constrói o Worker sem o contorno `worker-env.ts` — apagado).
- **`devDependencies`: `vite` 8.3.4 e `playwright-core` 1.64.0** (pedido 1c da I1 / S0): os que o
  `test/e2e-worker-real.test.ts` usa (`test/e2e/worker-harness.ts` monta o Worker com o `vite`; o Edge instalado pelo
  `playwright-core`), nas MESMAS versões já içadas na raiz (player, CLI, fidelity, privacy): nada baixado; a entrada
  `packages/importer` do `package-lock.json` ganhou as 2 linhas À MÃO (o que o `npm install` faria;
  `npm ls -w @vnbobo/importer` sem erro). `docs/DEPENDENCIAS.md` atualizado (coluna "Pacote").
- **Projeto opt-in `importer-e2e` (pedido 1d da I1) — APLICADO pelo arquiteto da F7 no fechamento (W15, 22/10/2026)**,
  as 3 partes juntas, como abaixo (`npm run gate -- importer`: 27 arquivos + 1 pulado / 464 testes + 8 pulados — o
  `e2e-worker-real` agora no `importer-e2e`, pulado sem `VNBOBO_E2E_I1=1`; o cabeçalho do teste com o comando novo).
  O pedido era: **PEDIDO ao arquiteto de plantão** (não aplicado: precisa de uma
  linha no `vitest.config.ts` da RAIZ, que não é desta onda; e o `scripts/gate.ts` inclui `<pacote>-e2e` sozinho quando
  o `vitest.e2e.config.ts` existe — criar só o arquivo do pacote quebraria o `npm run gate -- importer`). As 3 partes,
  aplicadas JUNTAS: (1) `packages/importer/vitest.e2e.config.ts` (texto pronto em
  `local/.cache/w15/T2/importer-e2e.vitest.e2e.config.ts`: `name: 'importer-e2e'`, `environment: 'node'`,
  `include: ['test/e2e-*.test.ts']`, `fileParallelism: false`, `sequence: { groupOrder: 1 }`); (2) no
  `packages/importer/vitest.config.ts`, `exclude: ['test/e2e-*.test.ts', '**/node_modules/**']`; (3) na raiz,
  `'packages/importer/vitest.e2e.config.ts',` depois de `'packages/runtime/vitest.e2e.config.ts',`. Conferido com uma
  configuração equivalente fora do repositório (`local/.cache/w15/T2/importer-e2e/`): `importer` = 27 arquivos,
  `importer-e2e` = só o `e2e-worker-real.test.ts`. O comando do cabeçalho do teste passa a ser
  `VNBOBO_E2E_I1=1 npx vitest run --project importer-e2e`.
- **Pedido 10 da I2 (metade "`file` como bytes") — FEITO**: `worker-protocol.ts` —
  `{ type: 'file'; path; bytes: Uint8Array }` no lugar de `text` (o texto do projeto em UTF-8, com o `ArrayBuffer` TRANSFERIDO); `worker-serve.ts`
  codifica com um `TextEncoder` e passa o buffer na lista de transferência. O hospedeiro (editor, `src/import/host.ts`)
  grava os bytes como estão (`ImportWriter.putText(path, string | Uint8Array)`): nada de copiar uma seção de até 5 MB
  na thread principal nem de recodificar ~49 MB de texto (o SUB) ali. Testes: `core-worker.test.ts` (+1 caso: cada
  `file` com o buffer na lista de transferência, o buffer só dele, o `project.json` decodificado), os leitores do
  teste e do `test/e2e/worker-harness.ts` decodificam com `TextDecoder`. A outra metade (`start.have`: o Worker não
  ler/mandar o asset que o destino já tem) continua pendência (otimização; hoje o hospedeiro pula e devolve no `ack`).
  Efeito no quadro longo da 2ª/3ª reimportação do SUB no Edge: `packages/editor/CONTRACT.md`, seção W15.
- `vba.ts` falhar alto sem o leitor de CFB (pedido 7 da I2): não feito (o `cfb` sempre carrega desde o G9 — os Workers
  são ES; o `import-worker-bundle` confere o VBA lido no bundle de produção).
- **Portão** (21/10, T2 — `npm run gate -- importer --paths <os 6 caminhos da T2>`,
  `local/.cache/w15/T2/gate-importer.log`): **VERDE** — typecheck 2/2 (com o `tsconfig.src.json` de pureza), 27
  arquivos (+1 pulado: o `e2e-worker-real`, opt-in) / 464 testes (+8 pulados), Prettier OK, 2 min 7 s. O Worker no
  Edge pelo editor: `editor/e2e/F7-I2-import.ts` (B: VBA 18 módulos = Node; D: VBA 58 = CLI, 810 arquivos iguais).

## W15 — correção final da AC1 (achado de produto: o relatório que o amigo lê; 22/10/2026)

`src/report/report.ts` (`renderReportHtml`): "pendentes (módulo ainda não portado ou sem regra)" → "pendentes (o VNbobo
ainda não sabe fazer o que a macro fazia)"; "(lista completa em report.json)" → "(todos no painel "Relatório da
importação" do editor)". O texto técnico de cada código continua o do `WARNING_CODES` (o editor mostra o texto para
leigos — `WARNING_TEXTS` em `packages/editor/src/import/report.ts`). Registro em `docs/CONTRATO_MUDANCAS.md`.

## W16 — D: `start.have` e o VBA que falha alto (dono do importador nesta onda; 22/10/2026)

Os dois pedidos da I2 que ficaram da F7 ("Pedidos da W15 — fechamento da F7": I2 10 `start.have` e I2 7). Registro:
`docs/CONTRATO_MUDANCAS.md`, "W16 — D". Evidência (privada): `local/.cache/w16/D/` (`measure-have.{ts,json}`).

### Feito

1. **`start.have` (pedido 10 da I2, a metade que faltava).** O que o DESTINO já tem (`<id>.<ext>` → bytes; a I2 recebe
   do `begin`) não sai mais do importador:
   - `src/media/media.ts`: `AssetRegistryOptions.have`; asset NOVO que está no `have` com o MESMO nome (`<id>.<ext>` — a
     extensão que o registro daria, pelo formato real) e o MESMO tamanho não vai ao `sink` (nem espera espaço na
     contrapressão) e, se veio da pasta de dados, não é RELIDO no `flush`. Contadores novos `stats.have`/`haveBytes`.
     A regra da extensão saiu para `fileExtOf` (a mesma de antes, usada no registro e no `addAsync`).
   - `src/pipeline.ts`: `CoreImportOptions.have` (só com `sink`; o projeto sai IGUAL — teste).
   - `src/worker-protocol.ts`: `WorkerStart.have?: Record<string, number>`; `src/worker-serve.ts`: `haveOf` aceita só
     `<16 hex>.<ext>` → inteiro ≥ 0 (o resto é ignorado — dado do hospedeiro) e passa ao núcleo.
   - O hospedeiro do editor (`editor/src/import/host.ts`, desta onda também) manda o `have` no `start`; o caminho
     antigo (confirmar sem enviar o que chega) fica de reserva.
   - O nome = o SHA-256 dos bytes: o destino já tem exatamente esses bytes (a mesma confiança de antes, quando a
     página pulava). O `context.ts` NÃO mudou (o `have` mora nas opções do núcleo/registro, não no `AssetSink`).
2. **VBA falha ALTO sem o leitor de CFB (pedido 7 da I2, (a)).** `src/vba/vba.ts`: `VbaReaderMissingError` +
   `assertCfbReader` (o `cfb` é UMD: num Worker `iife` o `import CFB from 'cfb'` vira `{}`); `readVbaProject` confere
   antes de ler; `src/pipeline.ts` relança esse erro (antes: um aviso `vba.parse` "não é um arquivo CFB: … is not a
   function" POR ARQUIVO e o projeto saía sem macros nem músicas, em silêncio). Arquivo sem VBA não pede o leitor. O
   (b) do pedido (medir com o empacotamento do editor) já é o `editor/test/import-worker-bundle.test.ts` da I2 (o Worker
   construído com o `editorConfig`, num processo filho, com VBA sintético) — verde com a mudança.

### Medido (22/10, 10h13–10h17; Edge, Worker de PRODUÇÃO do harness da I1 — 533.100 B / 160.535 B gzip, 0 de 179 textos dos perfis)

JANTAR (CÓPIA de 170 MB em `local/.cache/w16/D/jantar-copia/`; o original só LIDO — sha256 igual antes e depois), uma
importação nova e depois REIMPORTAÇÕES em que o destino tem os 460 assets (149 MiB), alternadas, 3 de cada; a página
faz o que o hospedeiro do editor faz (confirma devolvendo os bytes):

|                                                                          | antes (`start` sem `have`)       | depois (`start.have`)                                                   |
| ------------------------------------------------------------------------ | -------------------------------- | ----------------------------------------------------------------------- |
| mensagens `asset` / MiB que atravessam para a página (e voltam no `ack`) | 460 / **149 MiB** em cada rodada | **0 / 0**                                                               |
| mensagens no total                                                       | 1.526                            | 1.066 (progresso + 15 `file` + `done`)                                  |
| `media.puts` / `media.have`                                              | 460 / 0                          | 0 / **460** (149 MiB)                                                   |
| tempo da thread principal nos tratadores (soma; o maior)                 | 34–44 ms; 2,8–4,3 ms             | **17–19 ms**; 1,5–3,3 ms                                                |
| do `start` ao `done` (mediana; rodadas)                                  | 5,60 s (6,41 / 5,60 / 5,59)      | **5,27 s** (7,51 / 5,27 / 4,72) — máquina dividida com 3 tarefas: ±20 % |
| renderizador (pico − linha de base)                                      | 245–251 MiB                      | 218–252 MiB                                                             |
| tarefas longas na página                                                 | 0                                | 0                                                                       |

O JANTAR não tem pasta de dados: o ganho da RELEITURA (as músicas da `Data/` do SUB) está no teste (`have-w16`:
nenhuma leitura da pasta de dados com `have`); no SUB não foi medido nesta onda (opcional — a tarefa pedia o JANTAR).

### Testes

`test/have-w16.test.ts` (NOVO, 6): núcleo — destino com tudo: 0 entregas, 0 releituras da pasta de dados (contadas na
fonte), `maxRetained` 0, projeto e seções IGUAIS; destino com metade + uma entrada de tamanho errado + uma de extensão
outra: só o que bate é pulado, cada um dos outros entregue uma vez com os bytes do hash; sem `sink` o `have` não muda
nada; `haveOf` (só `<16 hex>.<ext>` → inteiro ≥ 0). Worker (escopo falso) — `start.have` com tudo: nenhuma mensagem
`asset`, `done.stats.media.have` = todos, os MESMOS arquivos de texto; `have` com lixo não pula nada.
`test/vba-reader-w16.test.ts` (NOVO, 4; o `cfb` trocado por `{}` só nele): `assertCfbReader`; `readVbaProject` lança
`VbaReaderMissingError` (não `VbaFormatError`); um `.pptx` sintético com `ppt/vbaProject.bin` → a importação PARA com a
mensagem do ambiente; sem VBA importa normal (nenhum `vba.parse`).

### Portão

`npm run gate -- importer` (22/10, 16h01–16h04) **OK** — typecheck (2 configurações), `importer` + `importer-e2e`: **29
arquivos + 1 pulado / 474 testes + 8 pulados** (168 s), Prettier dos caminhos desta tarefa. Os 4 vermelhos de uma
rodada anterior (10h53) eram tempo esgotado com a máquina dividida com as outras tarefas — verdes na seguinte, sem
mudança neles. O `@vnbobo/assets` mudou depois (W16 — D, a variante quente), mas o importador usa só o
`@vnbobo/assets/sniff`, que não mudou.

### Pedidos

- **Arquiteto (docs)**: `docs/F7_DESENHO.md` §11, linha do Worker — `start` com `have?` (`<id>.<ext>` → bytes: não
  manda o que o destino tem) e `file {path, bytes}` (bytes UTF-8 transferidos desde a W15, não `text`); e o
  `docs/PLANO_F7.md` §2.2 (I2 7 e I2 10: FEITOS na W16).

## W17 — fechamento (arquiteto de plantão; 23/10/2026)

Pedido opcional do grupo editor (AMIGO-09: a mensagem de `action.macroUnresolved`/`macroMissing` em português simples)
**NÃO aplicado**, por decisão: o relatório do importador é também o da linha de comando (quem lê é o Erick, que
precisa do nome técnico da regra/perfil), e o editor já mostra a frase simples para o amigo (`editor/src/import/
report.ts` `layItemText`, com o técnico na dica). Nenhuma linha do importador mudou na W17.

## W19 — conserto do grupo pipeline (3ª caça a bugs pelo uso real; 24/10/2026)

Dono de `packages/importer/**` nesta onda (fora `context.ts`, `pkg/{zip,xml}.ts`, `test/support` — não tocados). Os
achados vieram de um `.pptm` SINTÉTICO do caçador (`local/.cache/w19/pptx/gen-rich.mjs`, privado). **Nenhum dado dos
3 jogos muda**: importados antes/depois (sem gravar, perfil e patches do catálogo) → `project.json` e as 41 seções com o
MESMO sha256 serializado, os mesmos avisos por código e o mesmo número de mídias/sons/chamadas
(`local/.cache/w19/FIX/real/{before,after}.json`; SUB 12,5 s → 13,2 s, Salve 3,0 → 2,8 s, JANTAR 2,8 → 2,8 s — ruído
de uma rodada).

| Achado | O quê | Onde |
|---|---|---|
| PPTX-04 | "Tocar som" das Configurações de Ação (`a:snd` no hyperlink) → `{ do: 'sound', asset }` ANTES da ação (a mídia do slide já está pré-carregada: `slideAssetOfRel`); "Parar o som anterior" (`endSnd`) → `{ do: 'sound', stopAll: true }`; som num formato que o navegador não toca → nada + `media.unsupportedFormat`. O `action.sound` agora diz "convertido" quando converteu (antes: `unsupported` — "Disponível numa próxima versão" no jogo — sob o título "convertido") | `actions/hyperlink.ts` (`hyperlinkSound`), `shapes/paint.ts` (`slideAssetOfRel`) |
| PPTX-04 | "Som" das Opções de Efeito (`p:subTnLst/p:audio/p:cMediaNode/p:sndTgt r:embed`) → objeto `media` de ÁUDIO fora do palco (x = −40 pt, 32×32, `hit: 'none'`, `hideWhenStopped`, volume do `cMediaNode`), "Som da animação: <arquivo>", um por (arquivo, volume) no slide, tocado pelo efeito com `cmd playFrom(0.0)` (o caminho que o runtime já usa para a mídia do slide). Sem mudar o formato nem o runtime. O `subTnLst` só continua avisado (`anim.approx`) quando sobra algo que não é som ("Após a animação"…) ou o som não toca | NOVO `media/effect-sound.ts`; `timing/timeline.ts` (`effectSounds`, `TimingOptions.effectSound`), `timing/timing.ts` (tipos), `pipeline.ts` (`convertSlide`) |
| PPTX-04 | Som de TRANSIÇÃO num formato que o navegador não toca → a transição fica sem som + `media.unsupportedFormat` | `timing/transition.ts` |
| PPTX-03 | Vídeo/som de objeto num formato que o navegador não toca (WMV/ASF, AVI, MIDI, AIFF — o `sniff` agora reconhece) → `media.unsupportedFormat` no objeto, com o nome do formato e o que acontece no jogo (o objeto fica: o autor troca o arquivo). `image.vector` diz que no jogo publicado o lugar fica vazio. A integridade (formato) avisa o mesmo caso no Verificar; o relatório da importação não repete | NOVO `media/playable.ts`; `shapes/shapes.ts` (`convertPic`); `pipeline.ts` (`reportIntegrityWarnings`) |
| PPTX-05 | Zoom de Seção/de Slide com "Voltar ao Zoom" (`zmPr@returnToParent`, no `mc:Choice` irmão do Fallback que o importador usa) → `call` para o 1º slide e, num passo de projeto, no ÚLTIMO slide visível da seção o avanço (`next`) vira `return` (pilha vazia = `next`, o de sempre): `tapActions` e botões "Próximo slide"; o clique genérico fora do quiosque vira "tocar em qualquer lugar" com `return` (os objetos clicáveis ganham `ui`). Grupo "Ao Clicar" ou "Após" no último slide → aviso (contorno `project.integrity`) | NOVO `actions/zoom.ts` (`zoomReturnOf`, `scheduleReturn`, `putReturn`); `actions/hyperlink.ts`; `pkg/package.ts` (`sections[].id` = GUID) |
| PPTX-10 | Link para Apresentação Personalizada (`ppaction://customshow?id=N&return=…`) deixa de ser "arquivo ou programa do computador": slides da apresentação em SEQUÊNCIA do arquivo → `call`/`goto` para o 1º e (com volta) `return` no último; fora de sequência (ex.: 62 e 20) → `goto` para o 1º + aviso dizendo o que fica de fora (contorno `project.integrity`); apresentação inexistente → `action.deadLink` | `actions/zoom.ts` (`customShowActions`), `actions/hyperlink.ts` (tipo `customshow`), `pkg/package.ts` (`customShows`) |
| PPTX-06 | `slide.placeholder` só para o que fica de fora: espaço reservado importado certo não avisa mais (antes 1 aviso "herança parcial" por espaço reservado — 45 de 47 no arquivo do achado); a APARÊNCIA que o layout/mestre dá e o slide não redefine (preenchimento, contorno, forma, efeitos, `p:style`) avisa com o nome; as formas do Slide Mestre e do layout avisam em português simples, com os nomes e o slide onde apareceriam ("Slide Mestre: 2 formas («Faixa do tema» e «Logo da ilha») não aparecem em nenhum slide…"). 47 → 2 no arquivo do achado | `shapes/shapes.ts` (`placeholderLookLost`, `inheritedPlaceholders`, `warnMasterShapes`) |
| PPTX-09/13 | As regras do JANTAR no perfil `generic` (seta `Triângulo isósceles N` → "tocar em qualquer lugar", o `Label1` do save, o `Slide215.Save/Continuar/NovoJogo` e os `params.slides` 215/525) só valem no JANTAR (`projects`, campo novo do formato; `SlideParam.projects`). Num jogo novo a seta é um botão comum e o `Label1` aparece. **Correção final (abaixo): o JANTAR é reconhecido pela MARCA do arquivo, não pelo ID do projeto** | `profiles/generic.json`, `actions/macros.ts`, `actions/shape-rules.ts`, `actions/params.ts`, NOVO `actions/project-marks.ts` |

Testes: NOVO `test/w19-pipeline.test.ts` (11: sons do link/efeito/MIDI, WMV, Zoom com e sem volta, `putReturn`,
apresentação personalizada em sequência e fora dela, espaços reservados e formas do mestre/layout — o Zoom e a
apresentação por um `.pptx` do `test/gen/pptx.ts` editado no teste); `test/logic-rules.test.ts` (+5 W19; o `build` do
arquivo passa `projectId: 'jantar'` no `generic`); `test/logic-actions.test.ts` (`projectId: 'jantar'` no caso do
`Slide215.Save`); `test/core-import.test.ts` (as seções agora com `id`). **A/B** (cada conserto desligado, as fontes
restauradas iguais): sons/WMV **6 de 6** vermelhos; Zoom/apresentação/espaços reservados **6 de 11** (os outros 5 são
controles); regras do JANTAR **4 de 98**. Portão `importer` **OK** (30 arquivos + 1 pulado / 490 testes + 8 pulados),
com o `integration-real` dos 3 jogos verde.

No Edge (build de PRODUÇÃO do player, Android emulado 800×360 com toque, site publicado pela CLI a partir do arquivo do
achado — `local/.cache/w19/FIX/e2e/edge-result.json`): o "Som" toca o `clique.wav` (200); "Novo jogo" vai ao slide 7;
o som do efeito é um `<audio>` que toca na entrada do slide; o Zoom chama a seção e, no fim dela, o 2º toque volta ao
menu; tocar na areia do quebra-cabeça não faz nada; o `Label1` aparece; a "galeria de fotos" vai ao slide 62 (sem
"Disponível numa próxima versão"); 0 erro de página, 0 resposta ≥ 400.

**Grande demais (pedido):** importar as formas do Slide Mestre/layout (a perda real do PPTX-06 — hoje só avisada).
Ver "Pedidos da W19 — conserto do grupo pipeline" em `docs/CONTRATO_MUDANCAS.md`.

### W19 — correção final do grupo pipeline (achados da verificação independente; 24/10/2026)

**1. (major) As regras do JANTAR pelo CONTEÚDO, não pelo ID.** O 1º conserto do PPTX-09/13 filtrava pelo
`ImportSettings.projectId === 'jantar'`; no editor (Arquivo › Importar PowerPoint, perfil Genérico) o ID sai do nome do
arquivo, e o JANTAR importado assim perdia a seta de toque (no quiosque só o triângulo avançava), o Salvar/Continuar/Novo
jogo ("Disponível numa próxima versão") e a remoção do `Label1` — regressão do conserto. Agora:

- `params.projectMarks.<jogo>.vba` (NOVO, perfil): os procedimentos do VBA que SÓ aquele jogo tem. No `generic`:
  `jantar` = `Slide215.Save`, `Slide215.Continuar`, `Slide215.NovoJogo` (o hack de save; o VBA real do JANTAR tem um
  módulo só, `Slide215`, com esses 3 + `Label1_Click`; os outros jogos e o `.pptm` do caçador não têm `Slide215`).
- `actions/project-marks.ts` (NOVO): `fileIsProject(file, jogo)` — com marca declarada, o arquivo (capítulo) é do jogo
  quando o VBA dele tem TODOS os procedimentos (`hasProcedure`, sem diferenciar maiúsculas) e o ID NÃO conta (no editor
  ele vem do nome do arquivo; e um jogo novo chamado "Jantar" ganharia `jantar`); sem marca, vale o ID (o filtro de
  antes, para perfis próprios). `appliesToFile(projects, file)` = sem `projects` ou o arquivo é de um deles.
- `findMacroRule(…, inProject?)` e `slideParam(…, inProject?)` recebem a pergunta "o arquivo é de um destes jogos?" em
  vez do ID; `applyShapeRules` usa `appliesToFile`. Marca malformada (sem procedimento) é ignorada (cai no ID).
- **Papéis de fala** (`params.textRoles.rules[].projects`, I01/F5) continuam pelo ID — o passo é de projeto e a conta
  dos patches (`planTextRoles`) não vê os arquivos. JANTAR pelo editor: 0 papéis (1.532 com o ID `jantar`), o mesmo de
  ANTES da W19 (pré-existente, não é regressão) → pedido 9 em `docs/CONTRATO_MUDANCAS.md`.

Medido (JANTAR do catálogo, só leitura, sem gravar, perfil `generic`; `local/.cache/w19/FIX/finalfix/real/`): com o ID
do editor (`projectIdFor(titleFromName(…))`) e com `jantar` → **773 slides de toque, 6 `save`, 1 `load`, 0
`unsupported`, 0 `action.macroUnresolved`, `cleanup.removed` 1** nos dois (antes da correção, com o ID do editor: 0 / 0 /
0 / 8 / 8 / 0). As 11 seções dos dois IDs ficam IGUAIS tirando os papéis de fala. O `.pptm` do caçador: com o ID
`ilha`, o do editor (`a-ilha-do-farol`) e até `jantar`, o slide 31 fica `{ onClick: false }` e o `Label1` fica (antes,
com o ID `jantar`, a seta voltava a ser de toque).

**2. (minor) A legenda do rótulo ActiveX.** NOVO `shapes/activex.ts`: `readLabelCaption` lê o `Caption` da persistência
do controle — `persistPropertyBag` (`ax:ocxPr` no XML), `persistStorage` (CFB, stream `contents`, como o PowerPoint
grava) e `persistStreamInit`/`persistStream` (o stream, com o CLSID de 16 bytes na frente quando vem) — pelo
`LabelControl` de [MS-OFORMS] §2.2.4 (`labelControlCaption`: versão 0.2, `cbLabel`, `PropMask`, campos alinhados ao
próprio tamanho, `fmString` comprimido ou UTF-16LE no `ExtraDataBlock`; legenda > 64 KiB ou além do fim = ilegível).
`convertControls`: com a legenda → `{ type: 'label', text }` (chaves escapadas: `{{`/`}}`), `lost: ['label.style']`
(a fonte e as cores do rótulo não vêm), `control.activex` (info); ilegível (binário truncado/sintético, sem `.bin`) →
rótulo vazio, `lost: ['label.caption']` e **`control.unsupported` (nível aviso)**: "rótulo ActiveX "Label1": o texto
dele não foi importado (não deu para ler o controle) — o rótulo entra vazio; escreva o texto no editor" (sem o
"convertido"). O rótulo do JANTAR é lido (3 dígitos — o índice do save) e continua removido pela regra `label1`; o do
`.pptm` do caçador não tem legenda no binário (64 bytes `02`) → o aviso.

Testes: NOVO `test/w19-finalfix.test.ts` (7: legenda comprimida/UTF-16/alinhamento/sem legenda, binários ilegíveis,
as 3 persistências, rótulo com texto e sem; um `.pptm` no estilo do JANTAR — gerado — importado com o ID do editor =
igual ao do ID `jantar`, e sem o VBA = nada das regras nem com o ID `jantar`); `test/logic-rules.test.ts` (bloco W19
refeito: 6 casos — a marca, os IDs do editor, marca incompleta, `params.slides`, perfil sem marca; o `build` põe a
marca no VBA sintético do `generic`); `test/logic-actions.test.ts` (o `Slide215.Save` com a marca e o ID do editor).
NOVOS `test/gen/vba.ts` (o `vbaProject.bin` sintético, antes dentro do `logic-vba.test.ts`, que agora o importa) e
`test/gen/jantar.ts` (o `LabelControl`, o CFB e o `.pptm` no estilo do JANTAR — também usados no roteiro do Edge).
**A/B** (as 5 fontes do 1º conserto no lugar — `params`, `macros`, `shape-rules`, `shapes` e o `generic.json` —,
restauradas iguais por sha256): **17 vermelhos** — os 6 do bloco W19 do `logic-rules`, 4 dos 7 do `w19-finalfix` (os
3 verdes são de leitura pura do `activex.ts`, módulo novo), os 6 casos do `generic` na tabela e o do `logic-actions`
(que agora usam um ID que não é `jantar`, com a marca). Portão `importer`
**OK** (31 arquivos + 1 pulado / 498 testes + 8 pulados, com o `integration-real` e o `logic-real`). Os 3 jogos: 41
seções, `project.json` e avisos por código IGUAIS ao estado do 1º conserto.

No Edge (build de PRODUÇÃO, Android emulado 800×360 com toque, sites publicados pela CLI — `buildSite` com
`danglingRefs: 'warning'` — a partir do `.pptm` gerado, importado com o ID que o editor daria;
`local/.cache/w19/FIX/finalfix/e2e/edge-result.json`): JANTAR-like (`jantar-versao-final`, quiosque) — tocar longe do
triângulo avança (s258 → s259), Lixeira abre o "Salvar · Slot 1…3" e grava ("Jogo salvo"), Novo jogo → slide 3,
Continuar carrega sem "próxima versão"; o mesmo arquivo sem o VBA — o rótulo mostra "761" na tela e tocar longe do
triângulo não avança. 0 erro de página/console, 0 resposta ≥ 400.

## W19 — fechamento (arquiteto de plantão; 24–25/10/2026)

- **`action.approx`** (pedido 2 do pipeline): `src/actions/zoom.ts` avisa com o código próprio (3 lugares: a volta do
  Zoom que não cabe no último slide, a que cabe só em parte, a apresentação personalizada fora de sequência) — antes o
  contorno `project.integrity`. `test/w19-pipeline.test.ts` confere o código.
- **`src/pipeline.ts`** (pedido 1 do pipeline): o filtro que tirava do relatório os avisos de formato da integridade
  saiu — a integridade não os emite mais (é o `asset.unsupportedFormat` do verificador); a importação continua avisando
  no objeto (`media.unsupportedFormat`, `image.vector`).
- **Adiados** (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da W19 — fechamento"): os papéis de fala pela marca do arquivo
  (pedido 9 — o JANTAR importado pelo editor com o ID padrão continua sem as caixas de fala, igual a antes da W19), a
  apresentação personalizada na ordem dela (pedido 5) e o "Após" no fim de seção com Zoom (pedido 6 — 0 slide dos 3
  jogos afetado pela regra proposta).
