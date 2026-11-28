# @vnbobo/format — contrato

**Responsabilidade:** definir e validar o formato `novelo/1` — o contrato entre importador, build,
player e editor — e implementar UMA vez as regras que mais de um pacote aplica. Puro (sem Node, sem DOM;
checado por `tsconfig.src.json`). Documentação: `docs/FORMATO.md`.

**Dono:** arquiteto. **CONGELADO para a onda 1** (revisão adversarial aplicada em 12/10/2026). Durante as
ondas só o arquiteto de plantão muda este pacote; agentes pedem (PLANO_F0 §1.6). **F5 (W8):** o arquiteto da F5
liberou o slide vinculado (V01) e o pacote volta a ficar CONGELADO para a onda 1 da F5 (`docs/PLANO_F5.md`): pedidos
na seção "Pedidos" abaixo, com o caso SINTÉTICO que falha. **F6 (W13):** o pacote é da **L00** (arquiteto da F6 de
plantão — `docs/PLANO_F6.md` §3); as outras tarefas da F6 pedem aqui, com o caso SINTÉTICO que falha.

**Estado:** COMPLETO (F0). 98 testes na onda 1 (`test/*.test.ts`). **Emendas do fim da onda 1** (12/10/2026; tudo
aditivo ou regra de runtime — nenhum dado gravado fica inválido; lista em `docs/CONTRATO_MUDANCAS.md`):
`effectiveOverride` (veio do runtime), `NUMERIC_ANIM_ATTRS`/`RENDERED_ANIM_FILTERS`, códigos de aviso
`project.integrity`, `anim.targetMissing`, `anim.approx`, `action.dropped`, `data.imageApprox`, `data.file`,
`data.ignored`, `fill.backgroundApprox`, `MacroUsage.byRule`, `ObjectOrigin.rasterCandidate` (+ tipo
`RasterReason`); duração de transição sem `p14:dur` = `spd` em qualquer tipo (`TRANSITION_DEFAULT_MS`
vazia; `OOXML_DEFAULTS.morphMs` removido, não tinha uso); documentação normativa de `fill` ausente,
`#ppt_*` × `ppt_*`, ampliação do toque, campo de texto nativo, pilha em `retry`/`load`, pausa, quiosque e
escolhas (FORMATO §5–§9).
**Emendas da T13 (13/10/2026, fim da onda 2; aditivas):** `Project.description?` e `Project.cover?`
(`ProjectCover`: `slide?`/`image?`, conferidos pela integridade); `forEachReference` sem cópia (o percurso só
escreve quando o visitante troca um ID — funciona em slide congelado); comentários normativos: `redirects` só nos
saves, pedaço publicado = `SectionFile` só com os slides dele, `game/cover.<hash>.jpg` fora do manifesto. 100 testes.
**V01 da F5 (W8, 16/10/2026 — arquiteto da F5; aditivo para todo dado gravado, sem `novelo/2` nem migração):** campos
`inherits`, `line`, `overrides`, `removed`, `layout` LIBERADOS (eram recusados) com a semântica em `resolve.ts`
(FORMATO §5.3.1–§5.3.7); integridade sobre o slide RESOLVIDO; `effectiveIdentity` e `effectiveOverride` pela identidade
efetiva; percursos cobrindo sobrescritas e layouts; fixture sintética `fixtures/vn`. Lista em `docs/CONTRATO_MUDANCAS.md`
("W8 — F5"). Portão: 10 arquivos / 327 testes (V01: `resolve`, `f5-validate`, `f5-properties` — 60 sementes no
portão, `F5_SEEDS=2000` para a rodada longa).
**Revisão adversarial da V01 (W8, mesmo dia — aditiva; lista em `docs/CONTRATO_MUDANCAS.md`, "W8 — F5: revisão"; decisões em
FORMATO §5.3.8):** GUARDA DA F5 nos validadores de slide/seção (recusam os campos por padrão; `{ f5: 'accept' }` para quem
resolve; `f5FieldIssues`, `F5_SLIDE_FIELDS`); `ObjectBase.aliases` (linhagem da cópia desvinculada) com
`effectiveOverride(…, aliases)`/`effectiveOverrideOf`/`answersToId` e `effectiveIdentity` pela raiz da linhagem;
`unlinkSlide` com TODOS os descendentes (`dependents` ou `slides`) e `collectDescendants`; `PromoteResult.revived` e
`pickHeir`; limite de saltos conferido no acerto de cache; slide sem F5 fora do cache e `SlideResolver.forget`;
`raster.stale` em toda mudança de aparência; âncora contra o palco; `slot.textRemoved`; emendas `DialogueLine.fit`,
`LayoutTypewriter.custom`, `LayoutDef.entrances` (`LayoutEffect`, `LayoutEntrance`), `PlayerPrefs.autoDelayMs`/
`autoPerLetterMs`/`skipUnread`; `collectWorldTargets`. Portão: 11 arquivos / 360 testes (`f5-properties` reescrito com 3
famílias de mundo e mundo sorteado; `f5-review` = um teste por achado).
**Pedidos da onda 1 da F5 (W9, 17/10/2026 — arquiteto da F5 de plantão; nenhum dado gravado muda; lista em
`docs/CONTRATO_MUDANCAS.md`, "W9 — F5: fim da onda 1"):** `graphemes` com UM `Intl.Segmenter` reaproveitado (P01: −1/3
do custo de resolver no Edge); `WARNING_CODES['text.roleAmbiguous']` (`info`, I01); `remapLayoutIds`/
`forEachLayoutReference` visitam `entrances[].object` (V05); vaga `portrait` troca SÓ a imagem (o quadro do modelo fica)
e ganha `alt` = o nome mostrado (V07a; FORMATO §5.3.3). Portão: 12 arquivos / 368 testes (`f5-w9` = um caso por pedido;
a propriedade confere o retrato numa forma e o `alt`). O formato continua CONGELADO para a onda 2.
**Fechamento da F5 (W9, 18/10/2026 — arquiteto da F5 de plantão; nenhum dado gravado muda; lista em
`docs/CONTRATO_MUDANCAS.md`, "W9 — F5: fechamento"):** a GUARDA DA F5 sai — o padrão de `SlideValidationOptions.f5`
passa a `accept` nos 4 pontos de entrada (`validateSlide`, `validateSectionFile`, `assertValidSlide`,
`assertValidSectionFile`); `refuse` só explícito. Os testes que provam a guarda (`f5-review`, `resolve`,
`validate-review`, a propriedade do resolvido) passam `{ f5: 'refuse' }`; caso novo: o padrão = `accept` nos 4.
Com a F5 fechada, `packages/format/**` volta ao arquiteto do formato de plantão (na F6, a L00 — PLANO_F6); o `refuse`
explícito do importador (`importer/src/{pipeline,patches}.ts`) é pedido à I1 da F7. Portão: os 4 arquivos da guarda
257/257 verdes (18/10, 17h18) e o pacote no portão GLOBAL do fechamento (CONTRATO_MUDANCAS).
**Fechamento da F6 (W13, 21/10/2026 — arquiteto da F6 de plantão; nenhum dado gravado muda; lista em
`docs/CONTRATO_MUDANCAS.md`, "W13 — F6: fechamento"):** a GUARDA DA F6 sai (feito pela L11, conferido e registrado no
fechamento) — o padrão de `ValidationOptions.f6` passa a `accept` nos 6 pontos de entrada (`validateProject`,
`validateSectionFile`, `validateSlide` e os 3 `assertValid*`); `refuse` só explícito, com a mesma mensagem;
`ENGINE_ACCEPT` continua a constante de quem joga/edita/constrói. Teste NOVO `test/f6-close.test.ts`: o padrão = a
constante nos 6 (fixture `logic`), a recusa explícita nos 6, as guardas da F5 e da F6 independentes e a VARREDURA do
repositório (toda chamada de validador com guarda no código de produção passa `ENGINE_ACCEPT` ou uma guarda derivada
dela — `IMPORT_GUARD`, o `guard` da CLI —; os 13 lugares da PLANO_F6 §1.1; nenhum literal que aceite a F6 fora do
formato; `PENDING`: `editor/dev/import-route.ts` (I2) e `runtime/src/dom/version-recovery.ts` (R1), da F7). Com a F6
fechada, `packages/format/**` volta ao arquiteto do formato de plantão; a próxima abertura é a do AC1 da F7
(`ModuleDecl.id` de script, `left()`, G4, G13).
**Abertura da W15 (F7, 21/10/2026 — arquiteto do formato, T1; TUDO aditivo e opcional, sem `novelo/2` nem migração de
dado; o validador aceita o de antes; lista em `docs/CONTRATO_MUDANCAS.md`, "W15 — T1"; FORMATO §5.9.8, §6.1, §6.3, §9,
§10.1, §12):** **G4** `BuildManifest.projectSha256?` (64 hex minúsculos; o build grava, o player confere o par) +
`sha256Hex` PURO em `hash.ts` (= `node:crypto`/`crypto.subtle`, testado; funciona onde o navegador não dá
`crypto.subtle` — `http://` da rede local); **G13** `AssetEntry.derivedFrom?: AssetDerivation` (`{ asset, op:
'removeBackground' | 'transparentColor' | 'replace', at? }`, o tipo exato do PLANO_F7 §2.2) com a regra de USO
`withDerivationSources` e os avisos `derivationIssues` (órfão/a si mesma/ciclo — `checkProjectIntegrity`, só
aviso), módulo NOVO `derivation.ts`; **M1 5** `clrChange.tolerance?` (fração 0..1 POR CANAL; ausente = a do formato
de origem); **L07 3** `left(x, n)`/`slice(x, a, b?)` em `BUILTIN_FUNCTIONS`/`BUILTIN_ARITY` (texto e lista); **L04-A 4**
o nome dos módulos de script — módulo NOVO `script-modules.ts` (`SCRIPT_MODULE_ID_RE`, `WINDOWS_RESERVED_NAME_RE`,
`isScriptModuleEntry`, `scriptModuleIdProblem`, `scriptModuleIdIssues`; a integridade AVISA em `$.modules[i].id`, a CLI
recusa com as MESMAS frases); comentários de `origin.file` sem nome de arquivo de jogo (privacidade). `f6-close`:
`PENDING` VAZIO (version-recovery — T1 — e import-route — T2 — com `ENGINE_ACCEPT`). Teste NOVO `test/w15.test.ts`
(um caso por campo/regra).
**Fechamento da F7 (W15, 22/10/2026 — arquiteto da F7 de plantão; nenhum dado gravado muda; nenhuma linha de `src/`
mudou; lista em `docs/CONTRATO_MUDANCAS.md`, "W15 — fechamento da F7"):** a "saída das guardas da F7" — a F7 **não
criou guarda de campo**: o que ela pôs no formato (G4, G13, `clrChange.tolerance`, `left`/`slice`, os avisos do nome
dos módulos de script) é aditivo, opcional e aceito por padrão desde que entrou; `ENGINE_ACCEPT` continua `{ f5, f6 }`
(a guarda do SERVIDOR do editor — nega por padrão — é de segurança e fica). Teste NOVO `test/f7-close.test.ts` (8): a
constante com as 2 guardas e nenhum nome da F7 nas listas delas; a fixture `minimal` com todo campo da F7 aceita igual
sem opção, com `ENGINE_ACCEPT` e com F5 e F6 recusadas, nos 6 pontos de entrada; o manifesto com `projectSha256` sem
opção de guarda (`@ts-expect-error` no typecheck); o `PENDING` das duas varreduras (`f6-close` e
`editor/test/f6-guard-sweep`) VAZIO; nenhuma guarda de campo da F7 (`f7: 'refuse'`, `refusesF7`, `F7_*_FIELDS`,
`F7_ON_DISK`) no código de produção; o teste do teste. Portão do pacote: 19 arquivos / 472 testes. Com a F7 fechada,
`packages/format/**` volta ao arquiteto do formato de plantão (sem abertura marcada).
**F8 — S0 (25–26/10/2026, arquiteto da F8; TUDO aditivo e opcional, sem `novelo/2`, sem migração, sem guarda nova; lista
em `docs/CONTRATO_MUDANCAS.md`, "F8 — S0 marco 1"):** os campos do `docs/F8_DESENHO.md` §1 de uma vez (fase A em
25/10; a fase B — valores novos de enum e funções novas, que o runtime recusaria — em 26/10, depois do portão do S1, com
a janela no runtime), o módulo `settings.ts`, `Issue.code`/`INTEGRITY_CODES`, a embutida `join` e a fixture
SINTÉTICA `fixtures/f8`; detalhe na seção "F8 — S0", no fim.

## L00 da F6 — formato da lógica sem código e scripts (W13, 18/10/2026 — arquiteto da F6 de plantão)

**MARCO: L00 PRONTA (18/10, 22h30)** — o formato da F6 está no barril (`@vnbobo/format`) e documentado (FORMATO §5.9):
as tarefas da onda 1 (L02, L03, L04-A, L05, L06) podem usar; a L01 pode trocar o contorno de `editor/src/doc/f6.ts`
pelas funções do formato (`ENGINE_ACCEPT`, `syncSectionCopies`, `forEachProjectReference`/`remapProjectIds`,
`forEachExprSite`, `f6SlideFieldIssues`/`f6ProjectFieldIssues`). Aditivo para todo dado gravado (nada de `novelo/2`,
`SAVE_FORMAT_VERSION` 1); lista em `docs/CONTRATO_MUDANCAS.md` ("W13 — F6: L00").

**Feito:**

- **Tipos + validadores** (fantasma invariante): `SlideTimer`, `Watch`, `Slide.timers/watches/showWhen/hud`,
  `Advance.when`, `Chapter.watches/hud` (`ChapterHud`), `Section.conditional`, `ControlSpec` `meter` (`MeterControl`),
  `ImageObject.imageExpr`, `ObjectBase.component` (`ComponentMark`, `ComponentParams`), `TableColumn`/`TableDef.columns`,
  `VariableDef.itemTable`, `SaveAction.label`; `LOGIC_ID_RE`, `TABLE_ID_RE`; `slideTime()` em `GAME_FUNCTIONS`
  (`F6_FUNCTIONS`). Regras do validador: `afterMs > 0`, regra com `vars` ou `when`, IDs únicos no dono (slide:
  temporizadores + regras; capítulo), `itemTable` só em lista, colunas sem nome repetido, `segments`/`version` ≥ 1,
  `params` PLANO.
- **Contexto `trigger`** no `checkExpr` (`TRIGGER_FORBIDDEN_FUNCTIONS` = `slideTime`, `rand`;
  `TRIGGER_FORBIDDEN_MESSAGE`): `Watch.when`, `Slide.showWhen`, `Advance.when` e `Section.conditional` (`triggerExprV`).
- **Guarda da F6** (FORMATO §5.9.9): `F6_SLIDE_FIELDS`, `F6_PROJECT_FIELDS`, `F6_OBJECT_FIELDS` (slides E layouts),
  `F6_FUNCTIONS` (em qualquer expressão, pelo percurso); `f6GuardMessage`, `f6SlideFieldIssues`,
  `f6SectionFieldIssues`, `f6ProjectFieldIssues`; **`ENGINE_ACCEPT`** (congelada); `validateProject`/
  `assertValidProject` com opções (`ValidationOptions`). Padrão: RECUSA (`{ f5: 'accept' }` sozinho também recusa).
- **Integridade**: `Section.conditional` exata; HUD (existe, ≠ pausa; avisos: oculto, `kind: 'system'`, mesmo
  capítulo); `Watch.vars` declaradas; IDs únicos; ações das Regras do Capítulo; `itemTable`; colunas `slide`/`asset`/
  `track` com `IntegrityOptions.tables`; `tableRows` (as duas formas do arquivo).
- **Percursos**: `forEachAction`/`forEachReference`/`remapIds` com `slide.timer:<id>`/`slide.watch:<id>`;
  `forEachChapterAction`; **`forEachProjectReference`/`remapProjectIds`**; **`forEachExprSite`/`rewriteExprSites`/
  `exprCalls`** (`ExprSite`, `ExprSiteKind`); `collectWorldTargets` passou a usar o `forEachExprSite` (vê também
  rótulos, barras, `prompt.title`, `save.label` e os campos da F6); **`syncSectionCopies`** (+ `SlideLookupFor`);
  `resolveSequential(…, { skip })` (`SequentialOptions`), `ProjectIndex.conditional`, `conditionalSkip`;
  **`collectDynamicAssetIds`**.
- **Fixture SINTÉTICA** `fixtures/logic/` (`project.json`, `chapters/jogo/{main,hud}.json`, `data/itens.json`,
  `scripts/heli.ts`, 1 imagem): HUD com Contador (componente) + Barra de vida + botão Mochila; inventário (tabela com
  `columns`, lista com `itemTable`, grade de 3 casas por `imageExpr` + `visibleWhen`); QTE (2 temporizadores — um com
  `repeat` e `when` — + barra com `slideTime()`); centro com `Advance.when`; slide com `showWhen`; Regras do Slide
  (`when` e `vars`) e do Capítulo; minigame de script com `hud: 'show'`; "Executar macro" com `args`; ponto de save com
  `label`. Gerada por script (fora do repositório) pela `serializeDocument` e formatada pelo Prettier.
- **Testes novos** (portão do formato: 16 arquivos / 444 testes depois da correção final): `f6.test.ts` (66 — fixture; a guarda caso a caso:
  12 de slide, 6 de projeto, inertes; `checkExpr`/`trigger`; validação; integridade; `syncSectionCopies`;
  `resolveSequential`; percursos; renomear por `rewriteExprSites`; `collectDynamicAssetIds`), `f6-expr-sites.test.ts`
  (o percurso × o ESQUEMA por mutação: fixture `logic`, `minimal`, `vn` e um slide/projeto "de tudo"),
  `f6-properties.test.ts` (2.000 mundos sorteados com regras de capítulo e HUD; 1.000 sequências; 1.000 seções;
  `F6_WORLDS=N` para a rodada longa), `f6-real.test.ts` (os 3 jogos, cópias, `skipIf`).

**Critérios (PLANO_F6 L00), medidos:**

|     | Critério                                                                                                                              | Medido                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) | `logic` valida com `ENGINE_ACCEPT` e é recusada por padrão citando o campo; um teste por campo, por `slideTime()` e por `hud: 'show'` | 0 erro/0 aviso com `ENGINE_ACCEPT`, integridade `[]` (com os dados da tabela); por padrão: projeto 2 erros (`Regras do Capítulo (watches), HUD do Capítulo (hud)` e `Mostrar na sequência só quando… (conditional)`), seção principal 8, seção do HUD 1 (`Contador/Barra (meter)`); 12 + 6 casos de guarda; todo rótulo = nome da interface + chave (`F6_FIELD_LABELS`, correção final)                                                                                |
| (b) | 3 jogos + `minimal`/`vn`: validação e integridade iguais às de antes; bytes iguais                                                    | linha de base ANTES da L00 (19h09) × DEPOIS (22h24), script `local/.cache/w13/L00/baseline.mts`: SUB 19 arquivos, Salve 11, JANTAR 11 — validação 0/0, integridade 0, `serializeDocument` com o MESMO sha256 nos 5 (SUB `c4ce1098…`, Salve `542dcec0…`, JANTAR `ba789013…`, `minimal` `544cabc9…`, `vn` `ef5da924…`), bytes = disco nos 3 jogos (as 2 fixtures continuam no formato do Prettier); `f6-real.test.ts` confere o padrão = `ENGINE_ACCEPT` e 0 campo da F6 |
| (c) | propriedade com mundo sorteado (2.000 no portão), regras de capítulo e HUD                                                            | 2.000 mundos (semente fixa), 13 s sozinho (máquina com outros agentes): validação + integridade sem erro; todo ID do JSON visitado (slides: `forEachReference`; projeto: `forEachProjectReference` menos a pertença); ida e volta = identidade; ≥ 2 exclusões por mundo com redirecionamento sem erro; `resolveSequential` = modelo ingênuo em 1.000 sequências (≥ 50 com tudo pulado, partidas de slide pulado, `onEnd`)                                              |
| (d) | `slideTime()` nos contextos certos; `trigger` recusa com "use um temporizador"; `rand()` idem; `slideTime(1)` recusado                | 7 lugares aceitos (barra, rótulo, `visibleWhen`, `enabledWhen`, `imageExpr`, `SlideTimer.when`, `when` de ação), 6 recusados (`Watch.when`, `showWhen`, `Advance.when`, `rand()` na regra, `Section.conditional`, regra do capítulo)                                                                                                                                                                                                                                   |
| (e) | `forEachExprSite` = o que o esquema tipa (varredura guiada pelo esquema)                                                              | fixture `logic`: 33 lugares (5 no projeto, 28 nas seções), mapas caminho → tipo IGUAIS; idem `minimal`, `vn` e o "de tudo" (≥ 80 lugares no slide)                                                                                                                                                                                                                                                                                                                     |
| (f) | `syncSectionCopies` em seções sorteadas                                                                                               | 1.000 seções (com cópias velhas e metade "não carregada")                                                                                                                                                                                                                                                                                                                                                                                                              |
| (g) | portão do formato e GLOBAL                                                                                                            | portão do formato VERDE (padrão, pasta inteira — correção final); global: **VERDE** no fim da onda 1 (W13, 19/10: typecheck 27/27, 379 arquivos / 5.536 testes, lint ok — o vermelho de antes, da L02 m1a, saiu)                                                                                                                                                                                                                                                       |

**Medidas** (Node 26; pares intercalados, 9 por jogo — regra 15; script `local/.cache/w13/L00/timing.mts`): validar o
projeto + todas as seções + integridade, formato de ANTES × de AGORA (guarda ligada, o padrão): razão mediana SUB 1,01
(583 → 652 ms), Salve 0,94, JANTAR 1,14 (120 → 138 ms) — dentro do ruído; com `ENGINE_ACCEPT` 0,98 / 0,86 / 1,01. Custo
ISOLADO da varredura da guarda (média de 9): SUB 58 ms (2.473 slides), Salve 11 ms, JANTAR 12 ms. A guarda
(`slideTime()` em qualquer expressão) só analisa a expressão que contém o texto `slideTime`.

**Desvios do F6_DESENHO / do plano (com motivo):**

1. `ComponentMark.params` é PLANO (`ComponentParams`: primitivos ou listas de primitivos), não `JsonObject`: o tipo
   recursivo dentro de `SceneObject` estourava o `Immutable<SceneObject>` do editor (TS2589 em `doc/commands/objects.ts`,
   `doc/slide-view.ts`, `text/format.ts` e `test/canvas-transform.test.ts`, medido) — FORMATO §5.9.6.
2. **Contorno de compilação no editor** (fora da matriz da L00, registrado no CONTRATO_MUDANCAS): o `ControlSpec` ganhou
   a variante `meter` e 2 lugares estreitavam por `!== 'label'` → `doc/commands/variables.ts` (o renomear trata só o
   `textInput`; a L05 troca o percurso pelo `forEachExprSite`) e `panes/actions/ActionsPane.tsx` (a seção Rótulo/Campo
   não mostra nada para a Barra — o formulário é da L08). Pedido de ratificação à L05/L06 abaixo.
3. `onEnd` não é visitado por `forEachProjectReference` (não é ID: o `loop` volta ao `start`, já visitado).
4. `Section.conditional` e as cópias: `syncSectionCopies` mantém uma cópia vazia (`hidden: []`) que já existia (só
   escreve o que mudou — o `syncHidden` de antes fazia igual).
5. Portão GLOBAL: a máquina está com a onda 0 da F6 (L01) e a F7 (B1/D2) escrevendo. **Typecheck global 26/26 ok** no fim
   da L00; antes (22h05) acusava
   só arquivos em andamento deles (`editor/src/doc/commands/project-files.ts`, `editor/src/io/doc-files.ts` —
   `project.modules` opcional desde a F0 — e `cli/test/{build-f7.test.ts,f7-world.ts}`); o que a L00 quebrava no editor
   (TS2589 e o `meter`) foi corrigido (itens 1 e 2). Testes dos pacotes que consomem o formato (CONTRATO_MUDANCAS,
   "W13 — F6: L00"): verify/runtime/render 513 verdes + 2 vermelhos, importer/player/assets/modules/cli 1.087 verdes,
   editor (variáveis, ações, Compactar, Verificar, comandos estruturais) 248 verdes. **1 vermelho causado pela L00, de
   propósito e com dono:** `runtime/test/core-actions.test.ts` "funções = EXATAMENTE GAME_FUNCTIONS" — `slideTime()` entrou
   em `GAME_FUNCTIONS` e o `createEvalContext` é da L02 (marco 1a; pedido no CONTRATO_MUDANCAS). O outro (`verify`
   "ep3 isolado em < 2 s") é tempo com a máquina disputada: sozinho, verde.

**Pendências (com dono):** os 13 lugares trocam para `ENGINE_ACCEPT` no marco de cada dono (PLANO_F6 §1.1 — L01 os 7 do
editor, L02 `runtime/src/dom/source.ts`, L04 player/CLI, importador por pedido); o `actionExprs` do verificador (L03) e o
`variables.ts` do editor (L05) passam a usar o `forEachExprSite`; o `sanitize` do Publicar usa o
`forEachProjectReference` (L01 com a D2 da F7); a guarda vira `accept` no fechamento (L11) — **FEITO** (21/10;
"Fechamento da F6", no topo).

### Correção final da L00 (18/10, achados do verificador — `local/.cache/w13/L00.verify.json`)

| Achado                                                                                                                                      | Decisão                                                                                                                                                                                                                                                                                                                                                                                           | Feito / medido                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **maior** — o portão GLOBAL não fecha: `runtime/test/core-actions.test.ts` "funções = EXATAMENTE GAME_FUNCTIONS" (8 × 9, falta `slideTime`) | CONFIRMADO, **não corrigido aqui**: o `createEvalContext` (`runtime/src/core/actions.ts`) e o teste são da L02 (PLANO_F6 §3; a correção do verificador pede a L02 m1a ou o arquiteto de plantão "com o aval dela" — a L02 não rodou ainda, sem aval). Tirar `slideTime` de `GAME_FUNCTIONS` contrariaria o plano ("`slideTime()` em `GAME_FUNCTIONS`") e o que já está no barril para L01/L03/L06 | (g) fica **PARCIAL**; o pedido à L02 (m1a) segue ABERTO com o caso que falha (CONTRATO_MUDANCAS, "Pedidos da W13 — L00"). Nenhum dado chega ao runtime com `slideTime()`: a guarda recusa em `dom/source.ts` (sem `ENGINE_ACCEPT`)                                                                                  |
| testes de tempo frágeis                                                                                                                     | CONFIRMADO                                                                                                                                                                                                                                                                                                                                                                                        | `f6-expr-sites` com limite próprio de 60 s (0,55 s sozinho; 6 s com carga estourava os 5 s); `f6-properties`: 2.000 mundos com `max(120 s, 100 ms × F6_WORLDS)` (7,6 s sozinho) e 60 s nos outros dois                                                                                                              |
| `collectDynamicAssetIds` não via as Regras do Capítulo                                                                                      | CONFIRMADO                                                                                                                                                                                                                                                                                                                                                                                        | agora exige `chapters` (`Pick<Project, 'assets' \| 'chapters'>`) e marca todo slide do capítulo com `setImage {assetExpr}` numa regra (`forEachChapterAction`); procura a pertença só quando o capítulo tem essa regra. FORMATO §5.9.5 normativo também para o plano do build — pedido à L04 (`assets/src/plan.ts`) |
| §5.9.6 "nos filhos só `part`" × o validador                                                                                                 | CONFIRMADO — escolhido alinhar o TEXTO                                                                                                                                                                                                                                                                                                                                                            | as partes repetem `type`/`version` da raiz + `part` (FORMATO §5.9.6, F6_DESENHO §D2.5, comentário do `ComponentMark`); o validador não muda (a fixture já seguia); teste: `{ part }` sozinho = erro, a fixture segue a norma                                                                                        |
| nomes misturados na mensagem da guarda                                                                                                      | CONFIRMADO                                                                                                                                                                                                                                                                                                                                                                                        | `F6_FIELD_LABELS` (+ `F6Field`): nome da interface pt-BR + chave do JSON entre parênteses em TODO campo; teste confere que toda mensagem só cita rótulos da lista. O texto "este projeto usa a lógica da F6 (…) — atualize o VNbobo" é o do PLANO_F6 (L00) e fica                                                   |
| Prettier do CONTRACT.md                                                                                                                     | CONFIRMADO                                                                                                                                                                                                                                                                                                                                                                                        | `prettier --write packages/format/CONTRACT.md`; portão PADRÃO do pacote (pasta inteira) verde                                                                                                                                                                                                                       |
| contorno no editor fora da matriz (L05/L06)                                                                                                 | CONFIRMADO, sem mudança aqui (é da L05/L06)                                                                                                                                                                                                                                                                                                                                                       | pedido de ratificação reforçado com a lacuna: renomear variável não troca as expressões da Barra; fechar antes de `F6_ON_DISK`                                                                                                                                                                                      |

### Fim da onda 1 da F6 (W13, 19/10/2026 — arquiteto da F6 de plantão)

- **Código do formato: nada mudou** (tipos, validadores e percursos são os da L00 + correção final). O critério (g) da
  L00 fecha: o `slideTime()` entrou no `createEvalContext` (L02 m1a) e o vermelho "funções = EXATAMENTE
  GAME_FUNCTIONS" sumiu do portão global (`docs/CONTRATO_MUDANCAS.md`, "W13 onda 1").
- **FORMATO** (texto normativo, sem mudar o validador): §5.9.1 — o temporizador do controle "Avançar após N s para:
  Slide… / Fazer ações…" é o 1º com a chave `repeat` AUSENTE e sem `when`, só sem `advance.afterMs`; o "Após" das Regras
  do Slide grava `repeat: false` (decisão 16 da L06; o jogo trata igual); §5.9.4 — `slideTime()` num objeto do HUD (e na
  pausa) é o do slide de BAIXO (L02); §5.9.9 — a regra "nenhum produtor grava antes de…" CUMPRIDA (os 13 lugares com a
  constante; o editor grava a F6 desde o plantão).
- **Recusados/adiados** (com motivo no CONTRATO_MUDANCAS, "Pedidos da W13 onda 1"): `player.kiosk: false` na fixture
  `logic` (RECUSADO — é a base medida da L03/L05/L06); `ModuleDecl.id` de script com padrão de nome de arquivo no
  validador (ADIADO para a L11 — a CLI já recusa por `checkScriptModuleIds`); G4 (`BuildManifest.projectSha256`) e G13
  (`AssetEntry.derivedFrom`) da F7 (ADIADOS — o formato continua congelado na onda 2 da F6).

### Medidas da V01 revisada (desktop, a outra trilha rodando; folgas no portão)

| Medida                                                                                                | Valor                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| uma fala vinculada (fixture `vn`, JSON canônico)                                                      | 399–499 bytes cru × 5,8–17 KB resolvido                                                                                                                                                                                                                                                                                                                                           |
| 1.000 falas ADV com layout (vagas, máquina de escrever, entradas) e fala sobre uma base de 50 objetos | ~60 ms a frio (mediana de 7, aquecido; 90–97 ms na 1ª passada do processo, com a compilação), 0,8–1,3 ms com cache                                                                                                                                                                                                                                                                |
| 1.024 falas em páginas NVL de 64                                                                      | 42–62 ms com o resolvedor × 113–460 ms com `resolveSlide` por slide (O(profundidade): consumidor em lote usa o resolvedor)                                                                                                                                                                                                                                                        |
| integridade de 1.001 slides vinculados                                                                | 58–120 ms                                                                                                                                                                                                                                                                                                                                                                         |
| re-resolver tudo depois de editar a base (cache)                                                      | 2,4–24 ms                                                                                                                                                                                                                                                                                                                                                                         |
| slides sem F5 no cache                                                                                | 0 (1.000 resolvidos → `size` 0; `forget` esquece)                                                                                                                                                                                                                                                                                                                                 |
| propriedades (60 sementes no portão; 3 famílias de mundo)                                             | resolver = modelo ingênuo (palco) + invariantes das vagas (`vn`); ordem/cache não mudam o palco, nem o limite de 64; desvincular = congelar em TODO o mundo + integridade sem erro + mundo e identidade efetiva da cópia = os do original (também na 2ª desvinculação); promover não muda ninguém a menos dos `revived` (com os ocultos na comparação); copiar a família preserva |
| rodada longa `F5_SEEDS=2000`                                                                          | 6.673 casos verdes em 110 s: 16.828 desvinculações (357 recusadas = 2,1 %, só NVL/chat que perderiam falas; 4.828 de cópia de cópia), 5.998 promoções (0 recusada; 1.066 com `revived`; 178 slides de irmãos com `raster` que ficou `stale`, a limitação registrada)                                                                                                              |
| jogos importados                                                                                      | nenhum campo da F5: `resolveSlide` devolve a MESMA referência (0 cópias)                                                                                                                                                                                                                                                                                                          |

## API pública (`src/index.ts`)

| Módulo              | Exporta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types/*`           | todos os tipos: `Project`, `SectionFile`, `Slide`, `SceneObject` (+ variantes), `RasterImage`, `Fill`, `ImageTile`, `Line`, `Effects`, `Scene3D`, `ImageRef`, `ColorOp`, `TextBody`, `Paragraph`, `TabStop`, `Run`, `Geometry`, `Timeline`, `Effect`, `Behavior`, `TimeFilter`, `Keyframe`, `Action` (+ 42 variantes), `ChoiceMenu`, `StartZone`, `SaveData`, `CallFrame`, `WorldState`, `PlayerProfile`, `PlayerPrefs`, `SaveFixup`, `ImportReport`, `ImportWarning`, `WARNING_CODES`, `MacroRuleProfile`, `MacroRule`, `ShapeRule`, `ActionTemplate`, `PatchFile`, `Patch`, `PatchTarget`, `BuildManifest`, F5: `SlideInheritance`, `DialogueLine`, `LineRun`, `LineFit`, `ObjectOverride`, `Character`, `LayoutDef`, `LayoutSlot`, `LayoutSlotRole`, `LayoutBehavior`, `LayoutTypewriter`, `LayoutEffect`, `LayoutEntrance` (e `ObjectBase.aliases`, `PlayerPrefs.autoDelayMs`/`autoPerLetterMs`/`skipUnread`)…; constantes `NAVIGATION_ACTIONS`, `SUSPENDING_ACTIONS`, `KNOWN_ANIM_ATTRS`, `NUMERIC_ANIM_ATTRS`, `RENDERED_ANIM_FILTERS`, `RESERVED_TAGS` |
| `constants.ts`      | `FORMAT_ID`, `FORMAT_VERSION`, `SAVE_FORMAT_VERSION`, `PROFILE_FORMAT_VERSION`, `STAGE_DEFAULT`, unidades OOXML, `OOXML_DEFAULTS`, `TRANSITION_SPEED_MS`, `TRANSITION_DEFAULT_MS`, `MIN_TOUCH_PX`, `HISTORY_LIMIT`, `CALL_STACK_LIMIT`, `ORIGIN_RAW_MAX_CHARS`, `SECTION_CHUNK_SLIDES`, `SYNTHETIC_SECTION_SLIDES`, F5: `INHERITANCE_MAX_DEPTH`, `OVERRIDABLE_KEYS`, `CHAT_GAP_PT`, `BALLOON_GAP_PT`, `TYPEWRITER_FADE_MS`, `LINE_FALLBACK_STYLE`…                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ids.ts`            | regex de IDs (`OBJECT_ID_RE` aceita `layout:<id>/<local>`, `SAVE_SLOT_RE`), `slideId`, `objectId`, `layoutObjectId`, `parseSlideId`, `parseObjectId`, `slideOfObject`/`chapterOfSlide` (ORIGEM, não localização), `autosaveSlot`, `assetIdFromDigestHex`, `slugify`, `uniqueSlug`, `newUlid`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `units.ts`          | `emuToPt`, `ptToEmu`, `ptToCm`, `cmToPt`, `ooxmlAngleToDeg`, `ooxmlPercentToFraction`, `ooxmlFontSizeToPt`, `ooxmlSpcToPt`, `round`, `normalizeDeg`, `fitStage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `color.ts`          | `parseColor`, `formatColor`, `withAlpha`, `isColor`, `isTransparent`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `transform.ts`      | `objectMatrix`, `worldMatrix`, `worldBounds`, `multiply`, `invert`, `applyToPoint`, `isMirrored`, `rectsOverlap`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `hash.ts`           | `fnv1a64`, `stableStringify`, `stableHash`, `imageVariantKey`, `utf8Bytes`, **W15**: `sha256Hex` (puro)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `walk.ts`           | `forEachObject`, `findObject`, `forEachAction`, `forEachActionIn`, `childActionLists` (inclui `outcomes`), `collectImageRefs`, `collectAssetIds` (inclui `raster` e `fill` de imagem; F5: o que vem por sobrescrita), **`forEachReference`**, **`remapIds`** (F5: `inherits.from`, chaves de `overrides`, `removed`, `line.anchor`, links do texto sobrescrito), `remapIdsWhere`, `forEachLayoutAction`, `collectLayoutAssetIds`, `forEachLayoutReference`, `remapLayoutIds`, `collectWorldTargets`/`collectLayoutWorldTargets` (`WorldTargets`; F6: pelo `forEachExprSite`); **F6**: `forEachChapterAction`, **`forEachExprSite`**/`rewriteExprSites`/`exprCalls` (`ExprSite`, `ExprSiteKind`, `ExprSiteVisitor`), **`forEachProjectReference`**/**`remapProjectIds`** (`IdReference.chapter`), **`collectDynamicAssetIds`** (`(slide, { assets, chapters })` — Regras do Capítulo inclusive)                                                                                                                                                                |
| `project-index.ts`  | `buildProjectIndex` (F6: `conditional`), `resolveSequential` (next/prev/first/last com ocultos; F6: `{ skip }` — `SequentialOptions`), F6: `conditionalSkip`, **`syncSectionCopies`** (`SlideLookupFor`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `resolve.ts`        | **F5**: `resolveSlide`, `createSlideResolver` (cache por versão, `forget`), `ResolvedSlide`, `ResolvedLine`, `InheritedObject`, `ResolveIssue`, `InheritanceError`, `inheritanceChain`, `buildDependentsIndex`, `collectDescendants`, `hasF5Fields`, `isLinkedSlide`, `overrideApplies`, `characterImage`, `lineText`, `chatMessageId`, `stageBounds`, `unlinkSlide` (Desvincular; `dependents`/`slides`), `promoteDependent` (excluir a base; `revived`), `pickHeir`; W18: `tapAdvances(slide, player?)` (a vaga `advance` pela regra EFETIVA do toque) e `TapSettings` (`ResolveContext.player?`)                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `rules.ts`          | `transitionDurationMs`, `effectiveIdentity` (F5: identity → raiz de `aliases` → id), `effectiveOverride` (+ `aliases`), `effectiveOverrideOf`, `answersToId`, `WorldKeyed`, `iterationUnits`, `countIterationUnits`, `isAutosaveEligible` (+ `EntryVia`), `sectionChunkIndex`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `game-functions.ts` | `GAME_FUNCTIONS` (F6: `slideTime`), `BUILTIN_ARITY`, `functionIssues`, `checkExpr(fonte, 'game'\|'trigger'\|'profile'\|'anim')`; F6: `F6_FUNCTIONS`, `TRIGGER_FORBIDDEN_FUNCTIONS`, `TRIGGER_FORBIDDEN_MESSAGE`; **F8**: `here`, `times`, `chosen`, `hasSave` em `GAME_FUNCTIONS`, `join` em `BUILTIN_ARITY`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `derivation.ts`     | **W15 (G13)**: `derivationSource`, `withDerivationSources` (regra de USO), `derivationIssues` (+ `DerivationIssue`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `settings.ts`       | **F8 (S0 marco 1)**: `lastChapterEndOf`, `minBoxOpacityOf`, `sensitiveOptionOf`, `themeAssetIds`, `playerSettingsAssetIds`, `themeContrastIssues` (+ `ThemeContrastIssue`), `themeUnknownFonts`, `valueFitsVariableType`, `passageSectionKey`; e em `color.ts`: `compositeOver`, `relativeLuminance`, `contrastRatio`; em `constants.ts`: `MAX_SAVE_SLOTS`, `DEFAULT_MIN_BOX_OPACITY`, `THEME_MIN_CONTRAST`; em `validate/*`: `INTEGRITY_CODES` (+ `IntegrityCode`, `Issue.code`, `IntegrityOptions.fontFamilies`), `schemas.playerThemeV`, `schemas.passageStateV`; tipos novos em `types/theme.ts` (`PlayerTheme`…)                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `script-modules.ts` | **W15 (L04-A 4)**: `SCRIPT_MODULE_ID_RE`, `WINDOWS_RESERVED_NAME_RE`, `isScriptModuleEntry`, `scriptModuleIdProblem`, `scriptModuleIdIssues` (+ `ScriptModuleIdIssue`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `serialize.ts`      | `serializeDocument`, `CANONICAL_KEY_ORDER`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `defaults.ts`       | `DEFAULT_PLAYER_SETTINGS`, `emptyProject`, `emptySlide`, `emptySectionFile`, `emptyWorld`, `emptyPlayerProfile`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `expr/*`            | `parseExpr`, `tryParseExpr`, `evalExpr`, `evaluateAst`, `compileExpr`, `contextFromRecord`, `isTruthy`, `formatValue`, `freeIdentifiers`, `calledFunctions`, `parseTemplate`, `renderTemplate`, `interpolate`, `BUILTIN_FUNCTIONS`, erros (**F8**: a embutida `join`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `migrations/*`      | `migrateBundle`, `migrateSave`, `migratePlayerProfile`, `PROJECT_MIGRATIONS`, `SAVE_MIGRATIONS`, `PROFILE_MIGRATIONS`, `formatVersionOf`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `validate/*`        | `validate*`/`assertValid*` (projeto, seção, slide, save, **perfil do jogador**, perfil de regras, patches, relatório, build), `checkProjectIntegrity`, `v` (combinadores), `schemas` (validadores prontos, `exprV`, `profileExprV`, `layoutEffectV`); F5: guarda `SlideValidationOptions` (`f5`: `'accept'` — PADRÃO desde o fechamento da F5, W9 — ou `'refuse'` explícito), `f5FieldIssues`, `F5_SLIDE_FIELDS`; **F6**: **`ENGINE_ACCEPT`**, `ValidationOptions` (`f6`: `'accept'` — PADRÃO desde o fechamento da F6 (L11, W13, 21/10/2026) — ou `'refuse'` explícito; também em `validateProject`/`assertValidProject`), `F6_SLIDE_FIELDS`, `F6_PROJECT_FIELDS`, `F6_OBJECT_FIELDS`, `F6_FIELD_LABELS` (`F6Field`), `f6GuardMessage`, `f6SlideFieldIssues`, `f6SectionFieldIssues`, `f6ProjectFieldIssues`; `schemas.triggerExprV`, `slideTimerV`, `watchV`; `tableRows`; `IntegrityOptions.tables`                                                                                                                                                        |
| `errors.ts`         | `NotImplementedError`, `notImplemented`, `FormatError`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Fixtures: `@vnbobo/format/fixtures/minimal/{project.json,chapters/demo/main.json,assets/…}` e, F5 (SINTÉTICA),
`@vnbobo/format/fixtures/vn/{project.json,chapters/cena/main.json,assets/…}` (ADV com base e cadeia, passo de encenação,
balão, NVL, chat, 2 personagens com sprites) e, F6 (SINTÉTICA), `@vnbobo/format/fixtures/logic/{project.json,chapters/jogo/{main,hud}.json,data/itens.json,scripts/heli.ts,assets/…}` (HUD, inventário, QTE, regras, `showWhen`, `Advance.when`, componente, minigame de script — FORMATO §5.9) e, F8 (SINTÉTICA, S0 marco 1),
`@vnbobo/format/fixtures/f8/{project.json,chapters/{menu,cap1,cap2}/*.json,saves/{slot-24,profile}.json,assets/…}`
(TODOS os campos da F8 — `docs/F8_DESENHO.md` §1; a tabela presa em `test/f8-format.test.ts`).

## Regras

- Validadores são tipados contra as interfaces (fantasma invariante): mudou um tipo, o validador não
  compila até ser atualizado. Teste de tipo em `test/schema-typing.test.ts`.
- Expressões são validadas por CONTEXTO (`checkExpr`): função desconhecida ou aridade errada é erro. F6: o contexto
  `trigger` (regras, `showWhen`, `Advance.when`, `Section.conditional`) recusa `slideTime()` e `rand()`.
- **Guarda da F6** (FORMATO §5.9.9): desde o fechamento da F6 (L11, W13, 21/10/2026) os validadores ACEITAM por
  padrão os campos da lógica com efeito no jogo e `slideTime()` (de 18/10 a 21/10 o padrão foi `refuse`); quem não joga
  a lógica passa `{ f6: 'refuse' }` EXPLÍCITO e recebe a mensagem da F6. Quem joga/edita/constrói continua passando
  **`ENGINE_ACCEPT`** — a constante, nunca um literal (os 13 lugares do PLANO_F6 §1.1 e todo lugar novo): a varredura
  do REPOSITÓRIO em `test/f6-close.test.ts` cobra. Campo novo com efeito = entra em `F6_*_FIELDS` com teste em
  `test/f6.test.ts`; a próxima fase com guarda troca o padrão numa linha (`ENGINE_ACCEPT`).
- **Onde há expressão** = `forEachExprSite` (lista única; o teste `test/f6-expr-sites.test.ts` confere contra o
  esquema): campo novo com expressão/modelo/nome entra no percurso no MESMO commit. Referência de projeto =
  `forEachProjectReference`; cópias da seção = `syncSectionCopies`.
- Campos da F5 (`inherits`, `line`, `overrides`, `removed`, `layout`): LIBERADOS na W8, com a semântica SÓ em
  `resolve.ts` (FORMATO §5.3). Todo consumidor usa o slide RESOLVIDO; todo produtor grava o cru. Regra nova de herança,
  vaga ou comportamento = aqui, com teste de propriedade (`test/f5-properties.test.ts`).
- **Guarda da F5**: desde o fechamento da F5 (W9, 18/10/2026) os validadores de slide/seção ACEITAM os campos da F5
  por padrão — todo consumidor da engine resolve (runtime/prévia, verificador, build/CLI, editor). Quem não resolve, ou
  não deveria ver esses campos (o importador validando o que gera; um patch sobre um importado), passa
  `{ f5: 'refuse' }` EXPLÍCITO e recebe o erro com a mensagem clara (`f5FieldIssues`). Um player/CLI construído antes
  da F5 continua recusando (leva no pacote o validador antigo, de padrão `refuse`). De 16/10 (W8) a 18/10 o padrão
  foi `refuse`, com `{ f5: 'accept' }` em quem resolvia.
- `aliases` é LINHAGEM, não referência: só `unlinkSlide` grava; `forEachReference`/`remapIds` não visitam.
- Sobrescrevível = `OVERRIDABLE_KEYS` (lista única); chave desconhecida é ERRO no validador (nada ignorado em silêncio).
- IDs opacos: a integridade exige só unicidade (nada de prefixo).
- Campo novo opcional = compatível. Qualquer outra mudança = `novelo/2` + `BundleMigration`.
- Save mudou = `SAVE_FORMAT_VERSION + 1` + `SaveMigration`; perfil mudou = `PROFILE_FORMAT_VERSION + 1` e
  migração em `PROFILE_MIGRATIONS`. Nunca apague migrações.
- Código de aviso novo = entrada em `WARNING_CODES` (com severidade e descrição pt-BR).
- Regra usada por mais de um pacote = função aqui (ou referência implementada no runtime), com teste.

## Pedidos

(nenhum aberto — os da onda 1 foram atendidos na W9; pedidos ao formato durante a F5: caso sintético que falha +
contorno usado.)

**Pedidos da W15 (T1, arquiteto do formato) a outros donos** (registrados também em `docs/CONTRATO_MUDANCAS.md`,
"Pedidos da W15 — T1"): (1) dono do `@vnbobo/assets` — `color-ops.ts` honrar `clrChange.tolerance`; (2) arquiteto do
editor — `unusedAssets` com `withDerivationSources` e `derivationOf` lendo `derivedFrom` (**ATENDIDO pela T2** na
W15). Detalhes e casos lá.

**Pedidos da L00 (F6) a outros donos** (registrados também em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 — L00"):

| Para                                                                               | Pedido                                                                                                                                                                                                                                                      | Situação                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| dono do importador (I1 da F7 / arquiteto de plantão)                               | `importer/src/pipeline.ts` (validação das seções geradas) e `importer/src/patches.ts` (`slideError`) validam com `ENGINE_ACCEPT` (PLANO_F6 §1.1; hoje, sem opção, a guarda da F6 RECUSA um patch com campo da F6 → `ImportValidationError` na reimportação) | APLICADO na W13 onda 1 (`IMPORT_GUARD` = `{ ...ENGINE_ACCEPT, f5: 'refuse' }` em `patches.ts` e no passo 6 do `pipeline.ts`; `importer/test/patches-guard.test.ts`)                                 |
| L05 e L06 (donos de `doc/commands/variables.ts` e `panes/actions/ActionsPane.tsx`) | ratificar o contorno de compilação da L00 (a variante `meter`) e trocá-lo pelo definitivo (o `forEachExprSite`/`rewriteExprSites` no renomear — hoje renomear NÃO troca as expressões de uma Barra; o formulário da Barra é da L08), antes de `F6_ON_DISK`  | ATENDIDO pela L05 (lacuna fechada — teste (h)); contorno do `ActionsPane.tsx` RATIFICADO (W13 onda 1)                                                                                               |
| L03                                                                                | `actionExprs` do verificador pelo `forEachExprSite`/`forEachProjectReference` (PLANO_F6 L03)                                                                                                                                                                | ATENDIDO pela L03                                                                                                                                                                                   |
| L02                                                                                | `slideTime()` no `createEvalContext` (marco 1a) — caso: `runtime/test/core-actions.test.ts` "funções = EXATAMENTE GAME_FUNCTIONS" VERMELHO desde a L00 (8 × 9)                                                                                              | ATENDIDO pela L02 (m1a) — o (g) fecha com o portão global da W13 onda 1                                                                                                                             |
| L04                                                                                | `ENGINE_ACCEPT` na CLI (L04-A) e no player (L02 m1b); `collectDynamicAssetIds(slide, project)` no "Baixar capítulo"; `assets/src/plan.ts` com os `setImage {assetExpr}` das Regras do Capítulo na 2ª passada (FORMATO §5.9.5)                               | CLI ATENDIDO (L04-A); player APLICADO (W13 onda 1, `player/test/e2e-logic.test.ts`); "Baixar capítulo" e `plan.ts` **ATENDIDOS** pela L04-B (21/10; o caso da L00 em `assets/test/plan-f6.test.ts`) |
| L01                                                                                | trocar o contorno `editor/src/doc/f6.ts` pelas funções do formato (agora no barril)                                                                                                                                                                         | ATENDIDO pela L01                                                                                                                                                                                   |

## W16 — fechamento (arquiteto de plantão; 23/10/2026)

Só teste (o formato continua congelado; nenhuma linha de `src/` mudou): `test/f6-close.test.ts`, os dois casos da
"varredura do repositório" com prazo explícito de 30 s (`SWEEP_TIMEOUT_MS`) — varredura de TEXTO de ~900 arquivos, sem
semântica de tempo: 0,7 s com a máquina livre, 9,7–31,9 s com a CPU disputada (o padrão de 5 s estourou no portão da
exportação da tarefa A).

## W17 — conserto do grupo pipeline (caça a bugs pelo uso real; 23/10/2026)

**codigo-10 (menor) — CONSERTADO.** `formatValue` (`src/expr/eval.ts`: interpolação `{x}`, `str()`, concatenação)
arredondava a 9 casas com `Math.round(v * 1e9) / 1e9`: acima de ~4 bilhões o produto passa de 2^53 e INTEIROS saíam
com casas falsas (`9876543210` → `"9876543209.999998"`, `"Pontos: {p}"` com 6607676353 → `"Pontos:
6607676352.999999"`); `x.25` entre 1e7 e 4e9 também (`1915206709.25` → `"1915206709.2499998"`) e `-1e300` virava
`"-Infinity"`. Agora: inteiro = ele mesmo; |v| ≥ 2^53/1e9 (~9 milhões) = 9 casas pelo valor decimal EXATO
(`Number(v.toFixed(9))`, sem multiplicar); abaixo disso, a conta de ANTES (decisão: nenhum texto de jogo existente muda
— 500 mil reais sorteados em ±9e6 saem IGUAIS ao de antes, dígito a dígito). Medido (200 mil inteiros por faixa,
`local/.cache/w17/FIX/pipeline/c10/`): antes 36,4 % errados em [4e9, 1e10), 9,2 % em [1e10, 1e11), 6,4 % em
[1e11, 1e12), 6,3 % em [1e12, 1e15); agora 0 % em todas; centavos 0..20.000 (2 M valores): 0 diferenças antes e depois.
Teste NOVO `test/w17.test.ts` (8 casos; com a fórmula antiga 4 VERMELHOS — os do achado, acima de 2^53, a propriedade
4e9..1e15 e as decimais com parte inteira grande). Compatível: nenhum dado gravado muda (só o texto mostrado de números
grandes); o runtime (`renderTemplate` → `formatValue`), o editor (`logic/evaluate.ts`) e as chaves de tabela
(`runtime/src/core/actions.ts`) usam a MESMA função — nada a mudar neles.

## W17 — fechamento (arquiteto de plantão; 23/10/2026)

Nenhuma linha de código do formato mudou neste plantão (nem versão do formato, do save ou do perfil). Só o
comentário normativo de `MediaSpec.playAcrossSlides` (`src/types/objects.ts`: o carregar reconstrói o carry pelo
histórico salvo — J05) e o `docs/FORMATO.md` (§5.1, §5.5, §6, §10.1, §10.4: as regras novas do runtime da W17 —
toque com o módulo em andamento, autosave quando a entrada assenta e o checkpoint da cadeia que leva à derrota, o
carry no carregar, o slide do save que não existe mais, o valor no tipo declarado, histórico sem repetição;
`visited()` não segue `redirects`; variável gravada por script e não declarada some ao carregar).

## W18 — conserto do grupo pipeline (2ª caça a bugs pelo uso real; 23/10/2026)

**celular-06 (menor) — CONSERTADO no resolvedor.** O ▶ da vaga `advance` (o "toque para continuar" da Caixa padrão)
ficava em TODA fala e ganhava o "aparecer" no fim da máquina de escrever — também na fala que virou MENU (o componente
Escolha do editor desliga o `tapAnywhere`; com `choices` o toque é das escolhas), onde tocar nele não fazia nada.
Agora (`src/resolve.ts`, `instantiateLayout`, caso `advance`): a vaga SOME (`hidden`, e por isso sem o efeito de
aparecer) quando o toque NÃO avança o slide, pelo que o próprio slide diz — função nova **`tapAdvances(slide)`**
(exportada pelo `export *` do barril, sem mudar o `src/index.ts`): com `tapAnywhere`, avança salvo com `choices`; sem
`tapAnywhere`, só com `onClick` (fora do quiosque — o resolvedor não sabe do quiosque, então com `onClick` o ▶ fica).
Um ▶ com ação de clique PRÓPRIA (`on.click` — a fixture `vn` desenha assim) é botão: fica. `advance`/`choices` não
herdam (§5.3.1): a regra olha o slide cru (`frame.raw`). **Decisão — minigame fica de fora:** num slide com `module`
o toque é do minigame enquanto ele roda, mas volta a avançar quando ele termina sem navegar (W17); esconder pelo
`slide.module` erraria nesse caso (o confirmador avisou) — o momento é do runtime (pedido ao grupo player abaixo).

- Teste NOVO `test/w18.test.ts` (9): Escolhas sem e com `tapAnywhere`, menu de 2 botões → ▶ some e sem efeito; os
  controles (fala comum, `onClick`, ▶-botão, minigame, a fala vinculada a uma base que virou menu) ficam; a tabela do
  `tapAdvances`. **A/B** (worktree de HEAD com os arquivos desta tarefa, `local/.cache/w18/FIX/pipeline/ab/`): sem o
  trecho, **4 de 9 VERMELHOS** (os 4 do achado); com ele 0.
- `test/f5-review.test.ts`: as 2 falas sintéticas dos casos de "efeitos do layout" não tinham `tapAnywhere` (o
  `slide()` do arquivo cria `advance: { onClick: false }`) e esperavam o ▶ — passaram a ser falas de TOQUE (`TAP`),
  como as do editor; a intenção dos casos (a ordem dos efeitos) é a mesma.
- `test/f7-close.test.ts`: a varredura de texto "nenhum código de produção tem guarda de campo da F7" com prazo
  explícito de 30 s (`SWEEP_TIMEOUT_MS`, o mesmo do `f6-close`) — estourou os 5 s padrão no portão (7,9 s com os outros
  grupos rodando); sem mudança de semântica.
- Medido (`local/.cache/w18/FIX/pipeline/c06/measure.mts`, só leitura): os 3 jogos importados têm **0 layouts** — nada
  muda neles; as cópias migradas do Salve dos testadores (2 layouts, 4 falas com o ▶): **0** mudam; o jogo sintético
  `celtest` do achado: 1 ▶ escondido (a fala com Escolha), o do minigame fica. Edge (build de produção, Android emulado
  640×360, `c06/edge/ev-fix06.json`): na fala com Escolha o ▶ **não aparece** (antes visível em 584,312); controle:
  na fala comum o ▶ aparece e tocá-lo avança.
- Consumidores (sem mudança de código): runtime, verify, render, player e modules **102 arquivos / 1.239 testes
  verdes**; editor 228 de 231 arquivos (os 3 vermelhos não são desta mudança: `doc-contract` acusa o
  `doc/commands/text.ts` que o grupo editor está mexendo; `launcher-updatable` e `w17-verify-cause` estouraram o
  tempo com a máquina cheia e passam sozinhos, 14/14); typecheck de runtime, player, verify, render, deploy e editor
  OK.
- Nenhum save, perfil ou versão do formato mudou (`novelo/1`); nenhum dado gravado muda (é o RESOLVIDO).
- **Pedidos** (também em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W18 — conserto do grupo pipeline"): (1) grupo
  player (runtime) — no slide de minigame, esconder o ▶ da vaga `advance` enquanto o minigame segura o toque
  (`moduleBlocks`) e mostrá-lo quando ele termina sem navegar; (2) arquiteto — `docs/FORMATO.md` §5.3.3 (a regra nova
  da vaga `advance`) e a linha do `resolve.ts` na tabela "API pública" acima (`tapAdvances`).

## W18 — correção final do grupo pipeline (o verificador do conserto; 23/10/2026)

**celular-06 — a regra do ▶ passa a ser a EFETIVA do projeto.** O verificador mostrou que a regra do conserto acima
olhava só o slide: com "Tocar na tela avança a fala" desmarcado (`player.dialogueTapAdvance = false`, Arquivo ›
informações do jogo) o runtime tira o `tapAnywhere` de TODA fala (nem o toque nem o Enter avançam) e o ▶ continuava em
toda fala, sem efeito ao tocar; no quiosque (`player.kiosk`, o padrão) o `onClick` não avança e o ▶ do slide só com
`onClick` ficava. Anterior à W18 (não é regressão), mas é a mesma classe do achado.

- `src/resolve.ts`: `ResolveContext` ganha **`player?: TapSettings`** (tipo NOVO `TapSettings` =
  `Partial<Pick<PlayerSettings, 'dialogueTapAdvance' | 'kiosk'>>`; sai pelo `export *` do barril). Opcional: quem
  joga (runtime — `resolvingSlideSource`/`createFetchSlideSource` —, o verificador, o build da CLI, a integridade)
  já passa o `Project`, e ela vem junto sem mudar nenhum chamador. **`tapAdvances(slide, player?)`** usa a mesma regra
  do runtime (`tapAnywhere()` + o clique no fundo, `game-runtime.ts`) e do verificador (`tapAnywhereActive`): o
  `tapAnywhere` só vale com `dialogueTapAdvance !== false` (aí avança salvo com `choices`); sem ele, o `onClick` só
  avança fora do quiosque (`kiosk !== true`). Sem `player`, o comportamento é o do conserto anterior.
- Cache do `createSlideResolver`: a chave do contexto inclui as regras do toque **por valor** (`tapKey`): trocar a
  configuração invalida; outro objeto com as mesmas regras acerta o cache.
- **Decisão — o `unlinkSlide` congela o palco do SLIDE** (resolve sem `player`): uma configuração do jogo nunca vira um
  ▶ oculto gravado no slide desvinculado (religar a configuração depois deixaria o ▶ sumido para sempre), e o
  congelado é o que o palco do editor mostra. **O palco do editor** (`editor/src/doc/slide-view.ts`, `contextOf`, sem
  `player`) continua com a regra do slide — é a vista de desenho; o F5 e o site (runtime com o `Project`) aplicam a
  regra efetiva.
- Teste: `test/w18.test.ts` +9 (18): "Tocar na tela…" desmarcado → ▶ some (e na fala que herda), o ▶-botão fica,
  desmarcado + `onClick` (fora do quiosque fica, no quiosque some), quiosque com só `onClick` → some, os controles
  (ligado/ausente, sem `player` no contexto), o cache por valor, o Desvincular, a tabela do `tapAdvances` com as
  configurações. O caso antigo "sem tapAnywhere mas com onClick (fora do quiosque…)" passou a pôr `kiosk: false` (a
  fixture `vn` é quiosque, o padrão — o nome do caso já dizia "fora do quiosque"); nenhuma asserção saiu. **A/B**
  (cópia de `src/test/fixtures` com o `resolve.ts` do conserto anterior, `local/.cache/w18/FIX/pipeline-final/ab/`):
  **5 de 9 VERMELHOS** sem a correção (os 4 verdes são controles); com ela 18/18.
- Medido (`local/.cache/w18/FIX/pipeline-final/measure/`, só leitura; o mesmo slide resolvido com o `Project` e sem
  `player`): os 3 jogos importados (2.473 + 820 + 1.042 slides, 0 layouts), as 3 cópias migradas do Salve dos
  testadores, o `celtest`, o `invtest` e os modelos do editor: **0 diferença** com as configurações deles (todos
  `dialogueTapAdvance: true`, quiosque; nenhuma fala só com `onClick`). Com `dialogueTapAdvance: false` (só na
  memória): Salve migrado 4 de 4 ▶ somem, `celtest` 3 (o 4º já sumia pela Escolha), "Novela visual" 2 — e a ÚNICA
  diferença é o ▶ (oculto e sem o "aparecer").
- Edge (build de produção do player, `msedge`, Android emulado 640×360 com toque, 127.0.0.1; cópias do `celtest`;
  `local/.cache/w18/FIX/pipeline-final/edge/c06final-result.json` + `shots/`): "Tocar na tela…" desmarcado — fala
  comum, minigame e Escolha **sem ▶** (com o player do conserto anterior: ▶ visível na fala comum e no minigame, o toque
  não avança); quiosque + fala só com `onClick` — **sem ▶** (antes visível, o toque não avança); fora do quiosque — ▶
  visível e o toque **avança**; controle (como veio) — ▶ visível e o toque avança. O minigame com as configurações
  padrão continua com o ▶ e o toque não avança: é o pedido 1 (runtime), ainda aberto.
- Nenhum save, perfil ou versão do formato mudou (`novelo/1`); nenhum dado gravado muda (é o RESOLVIDO).
- **Pedidos** (em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W18 — conserto do grupo pipeline", atualizados): o 1
  (runtime, minigame) continua ABERTO e é o que falta no celular-06; o 3 ganha a regra efetiva; NOVO 5 ao grupo editor
  (`phoneJsonReplacer` do "Jogar no Celular" sem `Slide.notes`).

## W18 — fechamento (arquiteto de plantão; 23/10/2026)

- **Nenhuma linha de `src/` mudou** (nem `novelo/1`, nem saves). Pedido 3 do grupo pipeline (docs) aplicado:
  `docs/FORMATO.md` §5 (`Slide.notes` = anotações do AUTOR, nunca publicadas: build/prévia da CLI e "Jogar no Celular"
  tiram o `notes` de cada SLIDE), §5.3 (o `ResolveContext` com `player?: TapSettings`; quem passa e quem não passa) e
  §5.3.3 (a vaga `advance` some onde tocar não avança pela regra EFETIVA; o ▶-botão fica; o minigame é do runtime —
  `syncAdvanceSlots`, W18 fechamento); a tabela "API pública" acima ganhou `tapAdvances(slide, player?)` e
  `TapSettings`.

## W19 — rename "Novelo" → "VNbobo" (arquiteto do rename; 24/10/2026)

Decisão #23 do Erick. Codemod em todo o repositório (escopo `@vnbobo/*`, textos, identificadores, rotas, variáveis) com
os identificadores PERSISTIDOS protegidos; inventário completo e motivos em `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".
Neste pacote: `FORMAT_ID` continua `novelo/1` (e as migrações `novelo/N`), como todos os ids de esquema
(`novelo-build/1`, `novelo-profile/1`, `novelo-patches/1`, `novelo-import-report/1`, `novelo-save/1`…) — o
porquê está no topo de `docs/FORMATO.md`. `vnbobo/1` NÃO é aceito. A frase da guarda da F6 passou a "atualize o
VNbobo". Nenhum dado gravado muda.

## W19 — conserto do grupo pipeline (3ª caça a bugs pelo uso real; 24/10/2026)

Dono de `packages/format/**` nesta onda (com importer, assets, cli, verify…). **Nenhum save, nenhuma versão do formato
mudou** (`novelo/1`); dois campos OPCIONAIS no perfil e AVISOS novos na integridade. Detalhes, números e A/B:
`docs/CONTRATO_MUDANCAS.md`, "W19 — conserto do grupo pipeline".

- **PPTX-09/13 — `MacroRule.projects` e `ShapeRule.projects`** (`src/types/import.ts`, validador em
  `src/validate/schemas.ts`: lista NÃO vazia de IDs): a regra de UM jogo num perfil compartilhado só vale nos projetos
  listados (`ImportSettings.projectId`). O capítulo sozinho não filtra (o editor dá `cap1` ao 1º capítulo de toda
  importação — por isso a seta de fala e o `Label1` do JANTAR valiam para qualquer jogo). O `generic` embutido passa a
  marcar `projects: ["jantar"]` nas regras do JANTAR (importer). **Correção final da W19 (só documentação do tipo, o
  validador não mudou):** o jogo é reconhecido pelo CONTEÚDO quando o perfil declara a marca dele em
  `params.projectMarks.<id>.vba` (procedimentos do VBA que só ele tem — o `generic` declara a do JANTAR); sem marca,
  pelo `ImportSettings.projectId`. Pelo ID sozinho, o JANTAR importado pelo editor (ID tirado do nome do arquivo)
  perdia as regras dele. `params` continua JSON livre para o formato; a leitura é do importador
  (`actions/params.ts`, `actions/project-marks.ts`). Portão `format` **OK** de novo (22 / 502).
- **PPTX-03/12 — integridade avisa asset que o navegador não mostra/toca** (`src/validate/integrity.ts`, NOVOS
  `isWebAsset`, `webFormatIssue`, `WEB_FORMAT_ISSUE_RE`, exportados por `src/validate/index.ts` — o barril da raiz não
  mudou): imagem/pôster com asset de `kind` ≠ `image` (EMF, WMF, JPEG XR…), mídia com asset ≠ `audio`/`video` (WMV/ASF,
  AVI, MIDI…) e as ações `sound`/`setImage` com esses assets → AVISO no objeto/ação (`slide <id> (<objeto>)`). É o
  contorno para o Verificar Jogo lembrar ANTES de publicar (o editor mostra em "Outros avisos do projeto", com a frase
  inteira); o código próprio do verificador é pedido (abaixo). Nos 3 jogos: **0** avisos novos (o
  `integration-real` exige 0 avisos de integridade e continua verde).
- **`slide.placeholder`** (`WARNING_CODES`): descrição do catálogo agora cobre as formas do Slide Mestre/layout e a
  aparência herdada (PPTX-06; o texto do painel é do editor — pedido).
- Teste NOVO `test/w19.test.ts` (4). Portão `format` **OK** (22 arquivos / 502 testes).
- **Pedidos** (em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W19 — conserto do grupo pipeline"): códigos novos
  `asset.unsupportedFormat` (verificador) e `action.approx` (importador) com os textos do editor; `docs/FORMATO.md`
  §11.1 (`projects` nas regras).

## W19 — fechamento (arquiteto de plantão; 24–25/10/2026)

- **`novelo/1`, saves e perfis NÃO mudaram.** Em `src/` mudaram só:
  - `types/import.ts`: `WARNING_CODES` ganha **`action.approx`** (aviso — link convertido EM PARTE: Zoom com "Voltar ao
    Zoom" cujo último slide avança sozinho ou não tem avanço genérico; apresentação personalizada fora de sequência).
    Antes o importador usava o contorno `project.integrity` (pedido 2 do pipeline).
  - `validate/integrity.ts`: NOVA **`webActionIssue(action, assets)`** (pura; a frase da ação "Tocar som…"/"Trocar
    imagem…" cujo asset EXISTE mas não é de navegador), exportada com `webFormatIssue` por `validate/index.ts`. A
    integridade **não avisa mais** o formato que o navegador não mostra/toca — é o `asset.unsupportedFormat` do
    verificador (`verify/CONTRACT.md`, W19 — fechamento); `WEB_FORMAT_ISSUE_RE` fica exportada para quem já a usava
    (pedido 1 do pipeline).
  - comentários normativos (pedidos 1–3 do player): `Advance.onClick` (fora do quiosque, o clique dispara antes o
    próximo grupo `click` pendente), `Advance.when` e `tapAdvances` (o ▶ some enquanto a condição está falsa; o toque
    segurado faz os botões `ui` pulsarem), `MediaSpec.hideWhenStopped` (áudio nunca aparece no jogo; vídeo some parado)
    e `playAcrossSlides` (uma cópia por arquivo no carry).
- **Docs:** `docs/FORMATO.md` §5.1, §5.2 (o `endShow` → título apaga o `auto:<cap>`; a pergunta do último capítulo),
  §5.9.3, §6, §10.2, §11.1 (`MacroRule`/`ShapeRule.projects` + `params.projectMarks`), §11.3.
- **Testes:** `test/w19.test.ts` ajustado (o aviso é do verificador, não da integridade). Portão global verde
  (`docs/CONTRATO_MUDANCAS.md`, "W19 — fechamento").

## F8 — S0: os campos aditivos da F8 (arquiteto da F8; 25–26/10/2026)

Plano: `docs/PLANO_F8.md` (F8.S0, §2, §2.1, §3); desenho normativo: `docs/F8_DESENHO.md` §1; documento:
`docs/FORMATO.md` (§4.1, §4.2, §4.4, §5.1, §5.2, §5.3.2, §6.4, §7.5, §8, §9, §10, §10.2, §10.3, §10.5, §12). Registro
completo (arquivo a arquivo): `docs/CONTRATO_MUDANCAS.md`, "F8 — S0 marco 1".

- **`novelo/1`, `SAVE_FORMAT_VERSION`, `PROFILE_FORMAT_VERSION` iguais; nenhuma migração; nenhuma guarda nova**
  (`ENGINE_ACCEPT` continua `{ f5, f6 }`). Tudo OPCIONAL ou valor novo de enum/função. A única mudança de comportamento
  num projeto de antes é a decisão do Erick sobre o fim do último capítulo (`lastChapterEnd`, runtime da F8.04).
- **Fase A (25/10, durante a onda 1 — não quebra o runtime):** `Project.titleSlide`; `PlayerSettings.{lastChapterEnd,
theme, minBoxOpacity, options, autoFitSpeech, idleHintMs}` (`GameOption`, `PlayerTheme` em `types/theme.ts`, NOVO);
  `Chapter.{lockedTitle, contentWarning}`; `VariableDef.scope: 'section'` + `section`; `Slide.{autoStop, autoHoldMs}`;
  `DialogueLine.portrait` (`AssetId | null`, honrado pelo `resolve.ts`); `ImageObject.sensitive { alt? }`;
  `Effect.intensity` (e `LayoutEffect.intensity`); `SaveData.{thumb, passage}`, `CallFrame.passage`,
  `CheckpointData.passage`, `PassageState`; `PlayerPrefs.{boxOpacity, highContrast, fullscreen, reduceMotion,
reduceShake, vibrate, contentWarnings}`; `PlayerProfile.warningsSeen`; `BuildManifest.{thumbs, engine}`;
  `SAVE_SLOT_RE` `1`..`99`, `MAX_SAVE_SLOTS`, `DEFAULT_MIN_BOX_OPACITY`, `THEME_MIN_CONTRAST`; `Issue.code` +
  `INTEGRITY_CODES` (`title.notLauncher`, `theme.font`, `theme.lowContrast`); módulo NOVO `settings.ts`
  (`lastChapterEndOf`, `minBoxOpacityOf`, `sensitiveOptionOf`, `themeAssetIds`, `playerSettingsAssetIds`,
  `themeContrastIssues`, `themeUnknownFonts`, `valueFitsVariableType`, `passageSectionKey`); `contrastRatio` (WCAG,
  `color.ts`); `collectAssetIds` conta o retrato explícito e a alternativa sensível; `forEachProjectReference`/
  `remapProjectIds` visitam `titleSlide`.
- **Fase B (26/10, 08h21, DEPOIS do portão do S1, junto com a janela no runtime — PLANO_F8 §2, V1):** `MenuAction.menu`
  - `backlog`/`quit` (tipo NOVO `MenuKind`); `StartChapterAction.mode` + `replay` com `at?`/`set?` (o validador recusa
    `at`/`set` sem `replay`; a integridade confere `at` — existe e é DO capítulo — e `set` — variável declarada e valor do
    tipo, `valueFitsVariableType`); `forEachReference`/`remapIds` visitam `at`; `forEachExprSite`/`rewriteExprSites`
    visitam as CHAVES de `set` como nomes de variável (escrita; renomear troca a chave, na mesma ordem); funções do jogo
    `here`/`times`/`chosen` (`game`; valem no `trigger`) e `hasSave()` (`game`, `profile`) em `GAME_FUNCTIONS`; a
    embutida **`join(lista, separador)`** em `BUILTIN_FUNCTIONS` + `BUILTIN_ARITY` (os itens por `formatValue`; lista
    vazia = `""`; tipos errados = erro de avaliação). Um consumidor de antes da F8 RECUSA esses valores e funções (falha
    alta, com a mensagem de sempre — precedente `left`/`slice`, W15).
- **Fixture NOVA (SINTÉTICA) `fixtures/f8/`** (gerada por script privado em `local/.cache/f8a/S0.impl/`, imagem gerada
  por código): título desenhado num capítulo `launcher` com Novo jogo, Continuar (`enabledWhen: "hasSave()"`),
  Capítulos, Histórico (`backlog`), Sair (`quit`) e "Rever o parque" (`replay` + `at` + `set`); tema com as duas
  paletas, fontes livres, raio e imagens; 2 opções do jogo (uma `sensitive`); 24 slots; retrato explícito e placa sem
  retrato; imagem sensível com alternativa; aviso de conteúdo; título bloqueado; variável de seção; `here`/`times`/
  `chosen`/`join` em rótulos e condições; `autoStop`/`autoHoldMs`; efeitos com `intensity`; save no slot 24 com
  miniatura e passagem (na pilha e no checkpoint); perfil com preferências e avisos vistos.
- **Testes:** NOVO `test/f8-format.test.ts` (52 testes) — PRENDE a tabela do F8_DESENHO §1 (critério (g):
  mudou a tabela = muda o teste e o FORMATO), a fixture `f8` com 0 erro/0 aviso, compatibilidade (as fixtures de antes e
  os saves/perfis de antes iguais; nenhuma guarda nova) e um negativo por regra (faixas, enums, slots, `titleSlide`,
  variável de seção, opções, passagem, `warningsSeen`, build, retrato/alternativa, tema, menus, revisita, aridade e
  contexto das funções novas, `join`), percursos e regras compartilhadas. `test/rules.test.ts`: o slot `'10'` deixou de
  ser negativo (os slots `10`..`99` valem). O teste de paridade embutidas × aridade (`expr`) ficou verde SEM edição.
- **Portão `format`:** 26/10 08h22 (máquina com as outras tarefas da onda 1): typecheck OK (2 configurações); **23 arquivos / 554 testes, 553 verdes** — o único vermelho é a varredura do repositório de `test/f6-close.test.ts` (8 chamadas de validador SEM `ENGINE_ACCEPT` no código novo da F8.03a: `screenplay/src/features.ts`, `cli/src/screenplay/generate.ts` — pedido em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da F8 — S0 marco 1"; nenhum arquivo do formato envolvido); o Prettier de `src/`, da fixture e dos testes do S0: OK.
- **Portão global** depois da fase B (26/10): typecheck OK (29 configurações), lint OK; `npm test -- --maxWorkers=4` 528 arquivos / 6.805 testes com 3 vermelhos, TODOS da F8.03a em andamento (`f6-close` pelas 8 chamadas sem `ENGINE_ACCEPT`, `cli/test/roteiro-escala` e `roteiro-tremor-edge` sob carga) — detalhe em `docs/CONTRATO_MUDANCAS.md`, "F8 — S0 marco 1", critério (h).
- **Medido — critério (b)** (`local/.cache/f8a/S0.impl/medir.ts`, contagens por código, privado): as fixtures
  `minimal`, `vn`, `logic` e os 3 projetos de `local/projects` — validador, integridade e `verifyProject` por código —
  **iguais antes (HEAD + onda 1), depois da fase A e depois da fase B** (só o tempo do verificador varia).
- **Regras novas para quem vier:** valor NOVO de enum e função nova = recusa num consumidor antigo (nunca calada); campo
  novo que cita ID entra em `forEachReference`/`remapIds` (e `forEachProjectReference`, quando for do projeto); campo
  novo com expressão ou nome de variável entra em `forEachExprSite` no MESMO commit; a fixture `f8` é a base do teste de
  ida e volta do editor (PLANO_F8 regra 7) — campo novo da F8 entra nela e no `F8_KEYS` do
  `editor/test/f8-format-roundtrip.test.ts`.
- **Privacidade (PLANO_F8 regra 2, Anexo B):** varredura (`tools/privacy`, com as 7 fontes extras da F8.12) em `src/`, `fixtures/f8` e nos testes do S0: classe A bloqueando 0; classe B só em linhas de antes da F8 (exemplos de VBA/perfil dos jogos importados nos comentários); a única ocorrência "permitida" nas linhas da F8 é o nome do Erick ("decisão do Erick"). Checagem de motivos: a fixture e os testes usam só o vocabulário do PLANO_F8 (ANA, CAIO, `parque`, `abertura`, `simpatia`, `conchas`, `mochila` — conferidos contra o jogo pelo plano) e valores inventados; um script privado contou, nos arquivos do jogo, cada palavra dos arquivos do S0 que não existe no resto do repositório: só palavras comuns da língua e dois nomes de tipo da própria engine.

## Efeitos Artísticos e Filtro do Slide (arquiteto, 27/10/2026)

Desenho: `docs/EFEITOS_ARTISTICOS.md`; registro: `docs/CONTRATO_MUDANCAS.md`, "Efeitos artísticos e filtro do slide —
arquiteto, 27/10". Aditivo e opcional (`novelo/1` igual, nenhuma migração).

- Módulo NOVO `src/artistic.ts`: `ARTISTIC_EFFECT_IDS` (64 IDs estáveis), `isArtisticEffectId`, `ARTISTIC_LIMITS`;
  presets do filtro (`SLIDE_FILTER_PRESET_IDS`, `SLIDE_FILTER_PRESETS`, `slideFilterPreset`), `NEUTRAL_SLIDE_FILTER`
  e a regra única `resolveSlideFilter`.
- `ColorOp` `artistic` (`effect`, `amount?`, `params?`, `seed?`); no máximo 3 por `colorOps`; ID desconhecido = erro;
  entra em `imageVariantKey` como qualquer op. Kernels: `@vnbobo/assets/effects`.
- `Slide.filter?: SlideFilter` (do próprio slide, não herda; sem IDs nem expressões — fora de `forEachReference` e
  `forEachExprSite`). Campo estranho = aviso (convenção do validador).
- Teste NOVO `test/efx-format.test.ts` (9). Portão: ver o registro.

## Efeitos Artísticos — fechamento (arquiteto, 28/10/2026)

O formato NÃO mudou no fechamento: `ColorOp` `artistic` e `Slide.filter` como em 27/10 (64 IDs, 14 presets,
`resolveSlideFilter`). Conferido ponta a ponta (docs/EFEITOS_ARTISTICOS.md §7): projeto salvo pelo editor com 6
efeitos + filtro valida, publica e roda; projeto sem efeitos sai com o MESMO `project.json` e as mesmas seções de
antes. Pedido genérico para o roteiro (diretivas de efeito/filtro): `docs/PLANO_F8.md` §8.

## Depois da F8 — PE25–PE37: campos opcionais (arquiteto de plantão, S0; 30/10/2026)

Campos OPCIONAIS e retrocompatíveis (ausentes = hoje; FORMATO §8.3; registro em `docs/CONTRATO_MUDANCAS.md`, "Depois
da F8: pedidos das telas desenhadas e do jogador"): `ReturnAction.else` (PE34), `MenuAction.confirm`/
`NewGameAction.confirm` (PE31), `StartChapterAction.until` e `PlayerSettings.replayUntil` (PE30), `ChoiceMenu.align`
(PE33), `TextBody.readingScale` (PE32), `LayoutSlot.fit`, `AssetEntry.focus`, `ResolveContext.assets` e
`portraitFitCrop` (PE29 — o resolvedor grava `ImageRef.crop` do encaixe quando tem as dimensões da imagem). Integridade:
`pauseSlide` de um capítulo `launcher` deixa de ser aviso (PE35); `fit` fora da vaga `portrait` = aviso. `return.else`
entra em `childActionLists` (percursos, integridade). Testes: `test/pos-f8-pe25-37.test.ts` (8). Portão verde (571).

## Depois da F8 — PE38–PE42: campos opcionais e regras puras (arquiteto de plantão, S0; 30/10/2026)

Campos OPCIONAIS e retrocompatíveis (ausentes = hoje; FORMATO §8.4; registro em `docs/CONTRATO_MUDANCAS.md`, "Pedidos
da adoção da v0.6 (PE38–PE42)"): `Chapter.saveable` e as regras `isChapterSaveable`/`isSaveablePlace` (`rules.ts`, PE40 —
padrão: `launcher` num projeto com `titleSlide` não grava; sem `titleSlide`, tudo grava como antes), `Interactions.confirm`
e o tipo `ConfirmKind` (PE38), a função `replaying()` em `GAME_FUNCTIONS` (contexto `game`, PE41). Testes:
`test/pos-f8-pe38-42.test.ts` (5). Portão verde (26 arquivos, 576 testes).
