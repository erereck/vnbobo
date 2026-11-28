# Formato `novelo/1`

> Fonte da verdade: os tipos e validadores de `packages/format/src/` (`@vnbobo/format`).
> Este documento explica o porquê e as regras que o código não consegue dizer sozinho.
> Exemplo completo e válido: `packages/format/fixtures/minimal/`.
>
> **Estado: CONGELADO para a onda 1 da F0** (12/10/2026), depois da revisão adversarial
> (T14 + duas revisões; decisões em `docs/CONTRATO_MUDANCAS.md` e em ARQUITETURA §10). Daqui em
> diante só o arquiteto muda o formato, e só de forma aditiva (campo opcional), com registro.
>
> **Emendas do fim da onda 1** (12/10/2026, pedidos dos agentes com evidência dos originais;
> ARQUITETURA §11): duração de transição sem `p14:dur` = `spd` em qualquer tipo (§5.8); `fill`
> ausente de comportamento = congelado até o fim do efeito (§7.1); `ppt_*` sem `#` = valor atual
> (§9); LETRA do typewriter continua o grafema, com o desvio do PowerPoint registrado (§7.3);
> ampliação do toque relaxada e campo de texto nativo (§6); pilha em `retry`/`load` (§8.2); pausa,
> quiosque e escolhas (§5); campos/códigos aditivos (`origin.rasterCandidate`, `RenderContext.overlay`,
> códigos de aviso novos). Nenhum dado gravado antes fica inválido.
>
> **Abertura da W15 (F7, 21/10/2026 — arquiteto do formato, T1)**, toda ADITIVA e opcional (sem `novelo/2`, sem
> migração de dado; o validador aceita o de antes): `BuildManifest.projectSha256` (§12), `AssetEntry.derivedFrom`
> (§6.3), `clrChange.tolerance` (§6.1), as funções `left`/`slice` (§9), a regra do NOME dos módulos de script (§5.9.8)
> e o autosave depois de Carregar (§10.1). Registro em `docs/CONTRATO_MUDANCAS.md`, "W15 — T1".
>
> **W19 — o projeto agora se chama VNbobo (24/10/2026, decisão #23), e o id do formato CONTINUA `novelo/1`.** Ele é um
> id TÉCNICO congelado, não a marca: está gravado em todo `project.json` e arquivo de seção já salvo, em todo site
> publicado (`game/project.json`, `game/chapters/**`) e é conferido literalmente pelos players e editores já
> instalados (pacotes portáteis, sites no ar). Trocá-lo por `vnbobo/1` exigiria uma migração `novelo/1 → vnbobo/1`
> que nada ganha e QUEBRARIA o que já existe: um projeto salvo pelo editor novo deixaria de abrir num pacote portátil
> antigo, e um site republicado deixaria de valer para quem ainda tem a versão antiga do player em cache. Pelo mesmo
> motivo ficam os outros ids de esquema (`novelo-build/1`, `novelo-profile/1`, `novelo-patches/1`,
> `novelo-import-report/1`, `novelo-save/1`, `novelo-offline/1`, `novelo-update/1`…) e as chaves que o player e o
> editor gravam no navegador (`novelo:<projectId>:…`, banco `novelo`). `vnbobo/1` NÃO é aceito (um projeto escrito à mão
> com ele não abriria em nenhuma versão instalada — dois ids para o mesmo esquema só dividiriam os arquivos). Uma
> mudança INCOMPATÍVEL de verdade continua sendo `novelo/2` + migração (§13). Inventário completo do que ficou com o
> nome antigo e por quê: `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".
>
> **F8 — S0 marco 1 (25–26/10/2026, arquiteto da F8; desenho em `docs/F8_DESENHO.md` §1)**, toda ADITIVA e opcional (sem
> `novelo/2`, sem migração; `SAVE_FORMAT_VERSION` e `PROFILE_FORMAT_VERSION` iguais; sem guarda nova — `ENGINE_ACCEPT`
> continua `{ f5, f6 }`): título desenhado, fim do último capítulo, tema, opções do jogo e campos de leitura no projeto
> (§4.1, §4.4); variável local da seção (§4.2); `autoStop`/`autoHoldMs`, fim do capítulo e retrato explícito da fala
> (§5.1, §5.2, §5.3.2); imagem sensível (§6.4); intensidade dos efeitos (§7.5); menus `quit`/`backlog` e a revisita
> `startChapter replay` (§8); `here`/`times`/`chosen`/`hasSave()` e a embutida `join` (§9); miniatura, passagem,
> preferências e avisos vistos no save/perfil, slots `1`..`99` (§10); `BuildManifest.thumbs`/`engine` (§12). Valor NOVO
> de enum e função nova são RECUSADOS por um consumidor de antes da F8 (falha alta); campo novo é aviso de campo
> desconhecido. Os consumidores implementam nas tarefas da F8 (`docs/PLANO_F8.md`); até lá o campo é INERTE. Fixture
> sintética com TODOS: `packages/format/fixtures/f8/`; a tabela presa em `packages/format/test/f8-format.test.ts`.
> Registro: `docs/CONTRATO_MUDANCAS.md`, "F8 — S0 marco 1".

## 1. Princípios

1. **Um formato, três usuários**: importador grava, player executa, editor (F4) edita. Mesmo JSON.
2. **IDs estáveis, opacos e imutáveis** (ver §3). Reimportar o mesmo `.pptm` gera os mesmos IDs; mover
   um objeto ou slide não muda o ID.
3. **Só coisas editáveis**: texto estruturado (parágrafos → trechos), forma = preset + ajustes,
   macros = ações tipadas. Nada de HTML nem de caminho SVG "assado" (o protótipo fazia isso; o v1 não).
   O que não dá para editar vira **imagem pronta marcada como tal** (`raster`, §6) — o vetor continua.
4. **Rastro de origem** (`origin`) em slides e objetos — sem dados privados (sem caminhos locais).
   O XML de recursos sem campo fica em `origin.raw` (§6), para versões futuras migrarem sem o `.pptm`.
5. **Estado de jogo nunca entra no projeto** (fim dos `Timer`, `Save=493`, clones). Ele vive no save
   e no perfil do jogador (§10).
6. **Validado em runtime**: `validateProject`, `validateSectionFile`, `checkProjectIntegrity`.
   O importador nunca grava um projeto inválido; o player recusa com mensagem clara.
7. **Versionado com migrações**: mudanças incompatíveis viram `novelo/2` + `BundleMigration`. Mudança
   de CONTEÚDO do jogo que afeta saves usa `redirects`/`aliases`/`saveFixups` (§10.4).
8. **Semântica implementada uma vez**: regras usadas por mais de um pacote moram no formato
   (`resolveSequential`, `transitionDurationMs`, `iterationUnits`, `isAutosaveEligible`,
   `effectiveOverride`, `forEachReference`, `GAME_FUNCTIONS`, `NUMERIC_ANIM_ATTRS`,
   `RENDERED_ANIM_FILTERS`…) ou em referências implementadas do runtime (`smilEase`,
   `keyframeValue`, `applyTimeFilter`).

## 2. Unidades e convenções

| Grandeza | Unidade | Observação |
|---|---|---|
| posição/tamanho | **pt** | palco padrão 960 × 540 pt (= slide 13,33 × 7,5 in) |
| tamanho de fonte | pt | `sz` OOXML / 100 |
| ângulo | **graus**, horário | OOXML / 60 000 |
| tempo | **ms** | |
| fração | 0..1 | opacidade, paradas de gradiente, recortes (podem ser negativos) |
| cor | `#RRGGBB` ou `#RRGGBBAA` (maiúsculas) | **resolvida** no import (ver §2.1) |
| dentro da timeline | frações do **slide** | `ppt_x/ppt_y` = centro; `ppt_w/ppt_h`; caminhos de movimento (§7) |

Constantes de conversão: `packages/format/src/constants.ts` (`EMU_PER_PT = 12700` etc.).
Helpers: `emuToPt`, `ooxmlAngleToDeg`, `ooxmlPercentToFraction`, `ooxmlFontSizeToPt`, `round`.

### 2.1 Decisão: cores resolvidas, sem referência de tema

O importador aplica tema + modificadores (`lumMod`, `lumOff`, `tint`, `shade`, `alpha`…) e grava a
cor final. **Não** guardamos a referência ao tema porque a migração é só de ida (DECISOES #3) e o
editor não terá temas antes da F6. Se um dia houver "paleta do projeto", ela entra como campo novo
opcional, sem quebrar nada.

### 2.2 Convenção de grupos e transformações (normativa)

`x, y, w, h` estão no **referencial do pai**: para objetos de topo, o slide; para filhos, a **caixa
do grupo** (origem no canto superior esquerdo do grupo, antes da rotação do grupo).

O importador resolve `chOff/chExt`:

```
sx = ext.cx / chExt.cx      sy = ext.cy / chExt.cy      (1 se chExt = 0)
filho.x = (xOOXML − chOff.x) · sx      filho.w = wOOXML · sx      (e o mesmo em y/h com sy)
```

A rotação do filho não muda com `sx/sy`; tamanhos de fonte não escalam com o grupo (igual ao PowerPoint).
Grupo ANINHADO num grupo escalado: a escala COMPÕE — `sx = ext.cx · sx_pai / chExt.cx` (idem y), com
`ext/chExt` em EMU do próprio `grpSpPr` —, assim os filhos preenchem 0..w × 0..h do grupo (o protótipo
esquecia a escala do pai). Sem `chOff`/`chExt` (opcionais no esquema): `chOff = off`, `chExt = ext`.
**Coordenadas negativas e filhos que saem da caixa do grupo são válidos**: a caixa do grupo é a dos
filhos JÁ girados, então um filho girado 90° tem a caixa sem rotação fora do grupo (ex. abaixo, §6).

Matriz local de qualquer objeto (pontos da caixa 0..w × 0..h → referencial do pai):

```
M = T(x + w/2, y + h/2) · R(rot) · S(flipH ? −1 : 1, flipV ? −1 : 1) · T(−w/2, −h/2)
```

Espelha em torno do centro, gira (horário) em torno do centro, posiciona. No slide: produto das
matrizes dos ancestrais (`worldMatrix`, `worldBounds` em `transform.ts`). **Texto não espelha**: se o
determinante acumulado for negativo, o renderer contra-espelha o texto (flipV vira 180°, como no PowerPoint).

## 3. IDs

| ID | Forma | Exemplo |
|---|---|---|
| capítulo | slug `[a-z0-9][a-z0-9_-]*` | `ep1`, `menu`, `salve`, `cap1` |
| seção | slug | `prologo`, `ch-1-parte-2` |
| slide | `<capítulo>.s<sldId>` ou `<capítulo>.s<ULID>` | `ep1.s1873` |
| objeto | `<slideId>/<shapeId>` ou `<slideId>/<ULID>`; em layouts (F5) `layout:<layoutId>/<local>` | `ep1.s1873/52`, `layout:fala-a/3` |
| asset | 16 hex do SHA-256 dos bytes **originais** | `b0bddbff73a4d537` |
| faixa | nome estável | `TemaDoMenu`, `FimDeJogo` |
| variável | `[A-Za-z_][A-Za-z0-9_]*` | `Dinheiro`, `Alt`, `cards` |
| identidade | livre; o importador usa `<capítulo>:<nome>` | `ep1:A12` |
| slot de save | `1`..`9`, `quick`, `auto`, `auto:<capítulo>` | `auto:ep2` |

**IDs são OPACOS e IMUTÁVEIS depois de criados.** O prefixo diz onde o ID NASCEU (espaço de nomes de
origem), **não** onde a coisa está: um objeto recortado para outro slide, um slide movido de capítulo
ou os menus de pausa/game over fundidos no editor MANTÊM os IDs — saves (`slideId`, chaves de
`world.objects`, pilha, histórico), links e patches continuam valendo. A única invariante é a
**unicidade** no projeto (`checkProjectIntegrity` não confere prefixo). Para localizar um slide use
`ProjectIndex.location`; `chapterOfSlide`/`slideOfObject` dizem só a origem.

`sldId` e `shapeId` são do PowerPoint (não mudam ao reordenar). Objetos/slides criados no editor
recebem ULID (`newUlid`). Helpers: `slideId`, `objectId`, `layoutObjectId`, `parseSlideId`,
`parseObjectId`, `slugify`, `autosaveSlot`, `SAVE_SLOT_RE`.

**Onde há ID num slide** — lista única em `forEachReference(slide, fn)`: o próprio slide e cada objeto
(definições), alvos de efeito e de comportamento, gatilhos de sequência interativa, chaves de
`timeline.build`, `touch.startZone`, `choices.items`, `checkpoint` de módulo/desafio, ações (`goto`,
`call`, `randomGoto`, `gameOver.slide`, alvos de `show/hide/setText/setImage/setPos/media`, `checkpoint`)
e os campos da F5. `remapIds(slide, map)` devolve uma cópia com IDs trocados (o Ctrl+D do editor: ULIDs
novos + referências internas acompanhando).

## 4. Projeto em pasta

```
local/projects/<id>/
  project.json                       Project
  chapters/<capítulo>/<seção>.json   SectionFile (um por seção, slides na ordem)
  data/<tabela>.json                 tabelas (ex. Cartas.lab, Inimigos.lab)
  assets/<assetId>.<ext>             mídia original, nomeada pelo hash
  scripts/                           módulos de script (F2b+)
  patches/*.json                     PatchFile (correções reaplicadas a cada reimportação)
  import/report.json, report.html    relatório da última importação (com a DATA da importação)
  import/vba/<capítulo>/<módulo>.bas VBA original, só como referência
  publish.json                       F7: destinos de publicação (endereço, "esconder dos buscadores", o último envio)
                                     — FORA do formato (F7_DESENHO §2; `validatePublishFile` do `@vnbobo/deploy`)
  editor.json, patches/editor.json   estado do editor ("em migração" — EDITOR §8.4), fora do formato
```

Todos os documentos são gravados por `serializeDocument` (§4.3).

### 4.1 `project.json` (`Project`)

Exemplo resumido (a versão completa e válida é `packages/format/fixtures/minimal/project.json`):

```jsonc
{
  "format": "novelo/1", "id": "minimal", "title": "Projeto mínimo", "version": "0.0.0", "locale": "pt-BR",
  "stage": { "w": 960, "h": 540 },
  "start": "demo.s256",
  "chapters": [{
    "id": "demo", "title": "Demonstração", "start": "demo.s256", "kind": "story", "onEnd": "endShow",
    "sections": [{ "id": "main", "title": "Principal", "file": "chapters/demo/main.json",
                   "slides": ["demo.s256", "demo.s257", "demo.s258", "demo.s259"], "hidden": ["demo.s258"] }]
  }],
  "variables": [
    { "name": "money", "type": "number", "initial": 50, "scope": "series" },
    { "name": "cards", "type": "list", "initial": [], "scope": "series", "max": 7 },
    { "name": "seenIntro", "type": "boolean", "initial": false, "scope": "chapter", "chapter": "demo" }
  ],
  "tables": [], "tracks": [], "characters": [],
  "fonts": { "substitutions": { "Comic Sans MS": { "family": "Comic Relief", "metricCompatible": true } } },
  "player": { "kiosk": true, "dialogueTapAdvance": true, "typewriterSpeed": 1, "pauseEverywhere": true,
              "saveSlots": 3, "autosave": true, "orientation": "landscape", "minTouchPx": 44,
              "reduceFlashes": false, "storyMode": false, "preload": { "slidesAhead": 3, "maxDecodedMB": 150 } },
  "assets": {
    "b0bddbff73a4d537": { "kind": "image", "mime": "image/png", "file": "assets/b0bddbff73a4d537.png",
                          "bytes": 118, "w": 4, "h": 4, "hasAlpha": false, "originalName": "image1.png",
                          "origin": [{ "file": "fixture.pptx", "part": "ppt/media/image1.png" }] }
  },
  "modules": [{ "id": "battle", "entry": "builtin:battle", "title": "Batalha de cartas" }],
  "contentVersion": 1
}
```

| Campo | Significado |
|---|---|
| `format` | sempre `"novelo/1"` |
| `id`, `title`, `version`, `authors`, `locale` | identificação (`id` também prefixa o armazenamento do navegador) |
| `description?`, `cover?` | descrição curta e capa da prévia de link (Open Graph) e do PWA, escolhidas pelo autor: `cover = { slide?, image? }` (`image` vence `slide`). Ausentes = o build gera a descrição pelos capítulos e escolhe a 1ª imagem com conteúdo na ordem em que o jogador vê os slides (T13) |
| `stage` | `{ w: 960, h: 540 }` |
| `start` | primeiro slide após "Toque para jogar" (título/launcher) |
| `titleSlide?` | F8: o TÍTULO DESENHADO — substitui a tela de título nativa (§4.4) |
| `chapters[]` | `{ id, title, start, sections[], kind?, unlockWhen?, pauseSlide?, onEnd?, watches?, hud?, lockedTitle?, contentWarning? }` — ver §4.2, §5.2, §5.6; F6: `watches` (Regras do Capítulo, §5.9.2), `hud` (HUD do capítulo, §5.9.4); F8: `lockedTitle` (nome na lista nativa enquanto bloqueado — sem spoiler; ausente = "Capítulo N") e `contentWarning` (aviso de conteúdo na 1ª entrada, §4.4) |
| `chapters[].kind` | `story` (padrão) ou `launcher` (menu que abre os outros: sem autosave, não é alvo de "Continuar") |
| `chapters[].unlockWhen` | expressão de **perfil** (só `completed(capítulo)` e `flag(nome)`; §9) |
| `chapters[].sections[]` | `{ id, title, file, slides: SlideId[], hidden?: SlideId[], conditional? }` — **a ordem dos slides é esta**; F6: `conditional` = cópia dos `showWhen` (§5.9.3) |
| `variables[]` | `{ name, type: number/string/boolean/list, initial, scope: series/chapter/section, chapter?, section?, aliases?, max?, description?, origin?, itemTable? }` — F6: `itemTable` (só lista, inerte; §5.9.7); F8: `scope: 'section'` + `section` (variável local da seção, §4.2) |
| `tables[]` | `{ id, file, key?, description?, origin?, columns? }` — F6: `columns` (colunas tipadas, inertes; §5.9.7) |
| `tracks[]` | `{ id, asset, title?, volume?, loop? }` — música referenciada pelo **nome**, não pelo hash |
| `characters[]`, `layouts?` | reservados para a F5 (inertes em novelo/1; objetos de layout com ID `layout:<id>/…`, `slots` por papel) |
| `fonts.substitutions` | família autorada → `{ family, metricCompatible, weight?, decorative?, sizeAdjust? }` |
| `player` | `PlayerSettings` (quiosque, toque avança fala, velocidade do typewriter, slots — até 99 desde a F8 —, autosave, alvo mínimo de toque, reduzir flashes, **padrão** de "pular minigames", pré-carga; F8: `lastChapterEnd`, `theme`, `minBoxOpacity`, `options`, `autoFitSpeech`, `idleHintMs` — §4.4) |
| `input.bindings` | ações de entrada extras (ex. `chart` = tecla G do Salve); botão na tela só quando o slide/módulo trata a ação |
| `modules[]` | `{ id, entry: "builtin:<nome>" \| "scripts/<arquivo>", title?, config? }` — `config` = balanceamento, variante `original` |
| `assets` | `AssetId → { kind, mime, file, bytes, w?, h?, dpi?, durationMs?, animated?, hasAlpha?, displayMax?, originalName, origin[] }` |
| `import` | perfil, versão do importador e fontes (nomes de arquivo sem caminho). **Sem data** (fica no relatório) |
| `contentVersion` | versão do CONTEÚDO (o editor incrementa ao publicar mudanças que afetam saves) |
| `redirects` | `{ slides?, objects? }`: IDs apagados/fundidos → substitutos (o editor grava). Valem SÓ nos saves (`restoreSave`): a navegação do jogo não os segue — link quebrado é acusado pelo verificador |
| `saveFixups` | correções de saves antigos (`renameValue`, `setVar`) por `contentVersion` (§10.4) |

`Section.hidden` é uma cópia de `Slide.hidden` para resolver `next`/`prev` sem carregar todas as
seções; `checkProjectIntegrity` confere que bate (trade-off em ARQUITETURA §10). F6: `Section.conditional` é a
cópia de `Slide.showWhen`, com a mesma regra; as duas são mantidas por `syncSectionCopies` (§5.9.3, §5.9.10).

### 4.2 Variáveis, capítulos e "série × capítulo" (DECISOES #9)

- `series`: atravessa capítulos (dinheiro e cartas do SUB TESTE).
- `chapter`: pertence ao capítulo `chapter` (obrigatório nesse escopo) e volta ao `initial` quando
  **ele** é iniciado do começo.
- `section` (F8 — "variável local da seção"; runtime da F8.14; até lá o runtime a trata como `series` — só o Novo Jogo a zera): pertence à seção `section`
  do capítulo `chapter` (os dois obrigatórios nesse escopo; `section` proibido nos outros; a integridade confere que a
  seção existe no capítulo). Mora em `vars` como as outras (o save não muda de forma), volta ao `initial` a cada
  PASSAGEM nova pela seção (§10.5) e vale `initial` lida fora dela (o verificador avisa — F8.16). Ex.: as tentativas
  de um minijogo curto, que zeram ao rejogar a cena na mesma partida.
- **Novo Jogo** (`newGame`): variáveis no `initial`, mundo vazio, histórico/visitados/pilha/checkpoint
  limpos, **semente nova**, tempo 0. O PERFIL (lidos, capítulos concluídos, preferências, flags) fica.
- **Carregar** (`load`): restaura TUDO o que está no save, inclusive as variáveis de série.
- **`startChapter`** (launcher): as variáveis `series` vêm do jogo em andamento nesta sessão; se não
  houver, do save mais recente do PROJETO (qualquer capítulo); senão `initial`. Assim reabrir o app e
  escolher "ep2" não perde o dinheiro e as cartas.
  - `start`: vai a `chapter.start`; zera as variáveis `chapter` DESTE capítulo; desfaz as mudanças de
    mundo feitas nele (`WorldOverride.chapter`); limpa pilha e histórico; tira dos visitados os slides
    do capítulo. Rejogar o ep1 pelo launcher devolve os NPCs e as chaves do ep1 (como abrir o `.pptm`
    do zero), sem tocar no mundo do ep2.
  - `continue`: posição, mundo e variáveis `chapter` vêm do save mais recente DESTE capítulo
    (`auto:<capítulo>` ou manual com `chapterId`); as `series` seguem a regra acima. Sem save = `start`.
  - Nos dois: `returnTo` = o slide que pediu (o `endShow` volta para ele).
  - `replay` (F8 — a REVISITA; runtime da F8.09, até lá a ação é registrada e ignorada): reabre o capítulo numa
    sessão SEPARADA da campanha — sem autosave, fora do `latest()`, passagem nova (§10.5), Salvar desabilitado,
    Carregar sai da revisita, e ao terminar (`endShow`) volta a quem abriu; `at?` (slide DO capítulo onde começa;
    padrão `chapter.start`) e `set?` (`{ variável: valor }`, só variáveis declaradas e com o valor do tipo) são
    aplicados antes do 1º `onEnter`. `at`/`set` só valem com `replay`.

### 4.3 Serialização canônica

`serializeDocument(doc)`: 2 espaços, LF, quebra de linha no fim; chaves na ordem `CANONICAL_KEY_ORDER`
(`format`, `id`, `chapter`, `section`, `name`, `title`, `kind`, `type`, `do`, `op`, `x`, `y`, `w`, `h`,
`rot`) e o resto em ordem alfabética; números arredondados a 6 casas, sem `-0`. Importador e editor
gravam SEMPRE por aqui: o mesmo conteúdo dá os mesmos bytes (diffs limpos no git).

### 4.4 Acabamento de VN comercial no projeto (F8 — S0 marco 1; INERTES até a tarefa consumidora)

Todos opcionais; ausentes = o comportamento de antes (com a exceção do fim do último capítulo, decisão do Erick). As
regras compartilhadas moram em `packages/format/src/settings.ts` (use, não reescreva).

| Campo | Ausente = | Regra |
|---|---|---|
| `Project.titleSlide` (F8.04) | o título nativo | O slide do TÍTULO DESENHADO substitui a tela de título nativa (ela nunca aparece com ele). Integridade: o slide existe (erro) e mora num capítulo `launcher` (aviso `title.notLauncher`, `Issue.code`). Os botões dele usam as ações de sempre: `newGame`, `load { slot: "latest" }` com `enabledWhen: "hasSave()"` (Continuar desabilitado sem save), `menu` `chapters`/`settings`/`backlog`/`quit` (§8) |
| `player.lastChapterEnd` (F8.04) | `'start'` com `Project.import`; `'title'` sem (`lastChapterEndOf`) | O fim de um capítulo cujo `endShow` não tem `returnTo` (§5.2, "Fim do capítulo") |
| `player.theme: PlayerTheme` (F8.05) | a aparência de hoje | As telas NATIVAS (salvar/carregar, configurações, histórico, capítulos, confirmações, título nativo) e o menu rápido usam só as variáveis do tema: `colors { bg, surface, surfaceRaised, text, textMuted, accent, focus, danger, contrast? }` (`#RRGGBB[AA]`; `contrast` = a paleta do "Alto contraste", com as mesmas 8 cores), `fonts? { title?, ui?, reading? }` (famílias de `@vnbobo/fonts` ou de `fonts.faces`; outra = aviso `theme.font` quando quem confere passa `IntegrityOptions.fontFamilies`), `radius?` (px CSS, 0..64), `images? { panel?, button? { normal, hover?, focus?, pressed?, disabled? }, slotFrame?, icons? }` (imagens existentes — integridade; contam como usadas: `playerSettingsAssetIds`). Todo par `text`/`textMuted` × `bg`/`surface`/`surfaceRaised` das duas paletas com contraste < 4,5:1 (WCAG AA, `contrastRatio`; a superfície pintada sobre `bg`, `bg` sobre o preto do palco) = aviso `theme.lowContrast` (`themeContrastIssues`) |
| `player.saveSlots` (F8.06) | 3 | Até `MAX_SAVE_SLOTS` = 99 (era 9); slots `1`..`99` (§10.2) |
| `player.minBoxOpacity` (F8.07) | `DEFAULT_MIN_BOX_OPACITY` = 0,7 | 0..1: o mínimo da preferência `boxOpacity` do jogador (`minBoxOpacityOf`) |
| `player.options: GameOption[]` (F8.07, F8.15) | nenhuma | Opções PRÓPRIAS do jogo nas Configurações: `{ id, label, group?, default: boolean, role?: 'sensitive' }`, gravadas como FLAG DE PERFIL `id` (`flag("<id>")` nas condições; a flag ausente vale `default`). IDs únicos; no máximo uma `role: 'sensitive'` ("Reduzir conteúdo sensível", §6.4; `sensitiveOptionOf`). As flags dividem o espaço de nomes com o `setFlag` do jogo |
| `player.autoFitSpeech` (F8.07) | `false` | A fala que não cabe na vaga encolhe até caber também no tamanho de texto 1 (o mesmo ajuste de `textScale ≠ 1`): fala gerada fora do editor (sem `DialogueLine.fit`) nunca transborda |
| `player.idleHintMs` (F8.07) | sem ▶ discreto | Num passo SEM caixa de fala, o ▶ discreto aparece depois desse tempo |
| `Chapter.lockedTitle` (F8.09) | "Capítulo N" | O nome na lista NATIVA de capítulos enquanto o capítulo está bloqueado (`unlockWhen` falsa) |
| `Chapter.contentWarning` (F8.15) | sem aviso | Aviso de conteúdo na 1ª entrada do capítulo (não entrega o acontecimento); o jogador desliga (`PlayerPrefs.contentWarnings`); visto, vai para `PlayerProfile.warningsSeen` e não aparece de novo (nem na revisita) |

Um player/editor de antes da F8 vê esses campos como "campo desconhecido" (aviso) e segue com a regra antiga.

## 5. Slide

```jsonc
{
  "id": "ep1.s1873",
  "origin": { "file": "Meu Jogo(1).pptm", "index": 151, "sldId": 1873, "layout": "slideLayout7.xml", "section": "Prólogo" },
  "hidden": false,
  "kind": "dialogue",                       // dialogue | exploration | cutscene | minigame | system (informativo + autosave)
  "tags": [],
  "background": { "type": "image", "image": { "asset": "9c1e04d2a3f9c2e1" }, "mode": "stretch" },
  "objects": [ /* SceneObject[] — ordem = ordem de desenho */ ],
  "timeline": { "main": [ /* EffectGroup[] */ ] },  // ausente = sem animações
  "transition": { "type": "morph", "ms": 1000, "msSource": "typeDefault", "speed": "slow" },  // ausente = corte (§5.8)
  "advance": { "onClick": false, "afterMs": 0, "tapAnywhere": true, "tapActions": [{ "do": "next" }] },
  "bgm": { "track": "TemaDoMenu" },                // null = silêncio; AUSENTE = continua (§5.4)
  "onEnter": [], "onExit": [],
  "input": { "chart": [{ "do": "call", "slide": "salve.s900" }] },
  "module": { "module": "battle", "params": {}, "onWin": [], "onLose": [], "checkpoint": "ep1.s1870" },
  "challenge": { "title": "Batalha de teste", "module": "battle", "onWin": [], "onLose": [] },
  "choices": { "items": ["ep1.s1873/4", "ep1.s1873/5"], "wrap": true },
  "notes": "",
  "touch": { "startZone": ["ep3.s300/5", "ep3.s300/6"] }
}
```

`notes` = as Anotações do AUTOR (a aba Anotações do editor). **Nunca são publicadas** (W18): o build (`vnbobo build`,
a prévia da CLI — `publishReplacer`, `PUBLISH_CONFIG.slideNotes`) e o "Jogar no Celular" do editor
(`phoneJsonReplacer`) tiram o `notes` de cada SLIDE (`id` texto + `objects` lista; um `notes` dentro do `params` livre
de um módulo fica); o player, o render e o runtime não o leem.

### 5.1 Avanço (semântica do PowerPoint em modo quiosque; `Advance`)

- `onClick` = `advClick` do XML. Com `player.kiosk` (o padrão dos jogos importados) ele é
  **ignorado**: o quiosque é do player, não do dado (DIRECAO #17).
- **Fora do quiosque** (`player.kiosk` falso — a apresentação COMUM do PowerPoint; W19, PPTX-01, normativo para o
  runtime): com `onClick`, o clique/toque fora de objeto dispara ANTES o próximo grupo `click` pendente de
  `timeline.main` (um passo novo, completando o que ainda roda — como o `afterMs` faz); só sem grupo pendente o slide
  avança (`resolveSequential(next)`, valendo o `Advance.when`). Antes o 1º toque trocava de slide e o conteúdo "Ao
  Clicar" nunca aparecia. O teclado (`confirm`) num slide assim continua indo para o `input.confirm` (pergunta aberta
  ao Erick: o PowerPoint avança com espaço/setas).
- `afterMs` = `advTm`, em **passos**. O relógio começa no **fim da transição de entrada**. Cada passo
  termina no que vier POR ÚLTIMO: `afterMs` desde o início do passo, ou o fim dos efeitos automáticos do
  passo (repetição infinita não conta). Se ainda houver grupo `click` pendente em `timeline.main`, ele
  dispara e começa um novo passo (que espera `afterMs` de novo); sem pendentes, o slide sai para
  `resolveSequential(next)` — **sempre** (nunca `tapActions`). Ex.: slide cujo único grupo é `click`
  (um som) com `afterMs: 0`: o som toca e só então o slide sai, como no PowerPoint.
- `tapAnywhere` é a **única fonte da verdade** do "tocar em qualquer lugar avança" (`kind` é só
  informativo; `player.dialogueTapAdvance = false` desliga em todos os slides). Num slide `tapAnywhere`:
  - só objetos `ui: true` recebem clique (pausa, escolhas, Sim/Cancelar, a própria seta); tocar em
    qualquer outro ponto — inclusive NPCs e cenário — conta como "tocar em qualquer lugar" (fim da
    trava `Dial`);
  - o toque e a ação `confirm` (teclado) passam pelo MESMO pipeline: o 1º, durante a timeline
    automática, a **completa** (typewriter); com tudo completo, roda `tapActions` (padrão `next`);
    `input.confirm` é ignorado;
  - o toque NÃO dispara grupos `click`;
  - com `choices` no mesmo slide, o `confirm` é das ESCOLHAS (§5.7): o 1º, com a timeline
    automática rodando, a completa; depois ativa o item selecionado — nunca roda `tapActions`;
  - um campo de texto (`control textInput`) recebe o toque direto e tocar nele NÃO conta como
    "tocar em qualquer lugar" (§6);
  - segurar `skip` repete o pipeline a cada `RUNTIME_CONFIG.skipRepeatMs` e para em escolhas,
    módulos, prompts e no fim do capítulo;
  - com o módulo/desafio do slide EM ANDAMENTO (carregando, rodando, cartão na tela — do `module`/`challenge`
    do slide ou de um `startModule`), o toque, o `confirm` e o `skip` NÃO rodam o pipeline: só o resultado do
    módulo navega (o módulo continua recebendo a entrada — o "Fogo" chega a ele). Terminado sem navegar, o
    toque volta a avançar (W17, erick-01 — antes 1 toque no palco de um slide de fala pulava o minigame).
- Durante uma transição a entrada do jogador é ignorada (a pausa fica na fila).
- **Ritmo do Auto (F8 — `Slide.autoStop`, `Slide.autoHoldMs`; runtime/player da F8.07, inertes até lá)**: são do
  PRÓPRIO slide (um vinculado não os herda; passam ao slide resolvido). `autoStop: true` = "momento de peso": o Auto e
  o Pular PARAM neste slide (o jogador continua com um toque); `autoHoldMs` (≥ 0) = o Auto SEGURA o slide esse tempo a
  mais antes de seguir, e o Pular passa direto. Um player de antes da F8 os ignora (aviso de campo desconhecido).

### 5.2 Navegação sequencial e fim de capítulo

Implementada UMA vez em `resolveSequential` (format) e usada por runtime e verificador:
- `next` a partir de slide **visível** pula ocultos; a partir de **oculto** vai para o seguinte
  (Interseçãoquest — DECISOES #18b). `prev` é simétrico.
- Não atravessa capítulos. `next` no último slide: `Chapter.onEnd` — `endShow` (padrão) ou `loop`
  (vai ao `start` do capítulo; o JANTAR volta ao título depois dos créditos). O `loop="1"` do
  `showPr` existe em TODOS os arquivos porque o modo quiosque o força, então o importador usa o
  parâmetro `onEnd` do perfil (o `generic` usa `loop`), não o XML.
- `endShow` volta ao slide que abriu o capítulo (`returnTo`, ex. o menu do episódio no launcher) ou a
  `project.start`; no capítulo de `project.start`, volta à tela de título do player. W19 (fechamento, normativo para
  o runtime): quando esse `endShow` volta à TELA DE TÍTULO (o jogo terminou ali), o autosave do capítulo
  (`auto:<capítulo>`, pendente ou gravado — o slide do fim) é APAGADO antes de a tela de título ler os saves: o
  "Continuar" não volta mais ao fim (laço fim → título → fim). Saves manuais, `quick` e automáticos de outros
  capítulos ficam; sair ao título pela pausa não apaga nada. O formato do save não muda. (Pergunta aberta ao Erick: no
  fim do ÚLTIMO capítulo que não é o de `project.start`, o `endShow` vai ao slide 1 do jogo, sem a tela de título — o
  editor diz isso na janela Renomear Capítulo. **Respondida na W19** — decisão menor: num jogo feito no editor, vai à
  tela de título — e virou dado na F8, abaixo.)
- **Fim do capítulo (F8 — `PlayerSettings.lastChapterEnd`; normativo; runtime da F8.04 em `core/end.ts`, a frase do
  editor `chapterExitOf` pela mesma função)**. O runtime não conhece uma "ordem" de capítulos: o "último capítulo" é o
  capítulo cujo `endShow` não tem para onde voltar. (a) `endShow` com `returnTo` válido → esse slide, com qualquer
  valor. (b) `'start'` = a regra acima, de sempre: sem `returnTo`, o capítulo de `project.start` vai à tela de título e
  qualquer outro vai a `project.start`. (c) `'title'`: sem `returnTo`, QUALQUER capítulo vai à tela de título. "Tela de
  título" = o `Project.titleSlide`, quando houver, senão a nativa. Ausente = `'start'` num projeto importado
  (`Project.import`) e `'title'` nos outros (`lastChapterEndOf`) — a ÚNICA mudança de comportamento da F8 num projeto
  de antes (decisão do Erick). Testes da F8.04: {com `returnTo`, sem} × {capítulo de `project.start`, outro} ×
  {`'title'`, `'start'`, ausente com `import`, ausente sem `import`}.
- `first`/`last`: primeiro/último **visível** do capítulo. **Pergunta aberta ao Erick**: com o slide 1
  oculto (ep2/ep3), o "Voltar ao menu inicial" da pausa usa `firstslide`; o perfil `subteste` deve
  mapear esse botão para `endShow` (launcher) — ver ARQUITETURA §10.
- O auto-avanço é sempre `resolveSequential(next)`.
- F6: `resolveSequential(index, from, nav, { skip })` — o predicado do "Mostrar na sequência só quando…"
  (`Slide.showWhen`) pula, como um oculto, os slides VISÍVEIS com a condição falsa; a regra "a partir de oculto = o
  seguinte" acima NÃO muda (§5.9.3).

### 5.3 Slide vinculado e camada de VN (F5 — LIBERADO na W8, 16/10/2026; F5 FECHADA na W9, 18/10/2026)

Os campos `inherits`, `line`, `overrides`, `removed` e `layout` (recusados até a F4) estão LIBERADOS,
opcionais (projetos atuais continuam válidos sem mudança: nada de `novelo/2`, nada de migração). A
semântica é implementada UMA vez em `packages/format/src/resolve.ts` — **todo consumidor usa o slide
RESOLVIDO** (`resolveSlide` / `createSlideResolver`): render, runtime, verificador, fidelidade e o editor ao
desenhar. O resolvido é um slide `novelo/1` comum, SEM nenhum campo da F5; um slide sem esses campos resolve
para o MESMO objeto (os jogos importados não pagam nada). Revisão adversarial aplicada no mesmo dia (W8): linhagem
`aliases`, descendentes indiretos no Desvincular, `revived`/`pickHeir` na promoção, guarda da F5 nos validadores (um
consumidor que ainda não resolve RECUSA os campos em vez de ignorá-los), `fit` na fala, `custom`/`entrances` no layout
(§5.3.8).

**Princípio (análise §5.4.3):** o palco de um slide depende só da CADEIA de herança, do layout e dos
personagens (e, no jogo, do estado do mundo aplicado depois, como em qualquer slide) — **nunca do caminho do
jogador**. Save, "voltar fala", saltos para o meio de uma sequência, pré-carga e prévia do editor dão o mesmo
palco.

**Contexto do resolvedor (`ResolveContext`):** `stage`, `characters`, `layouts` (por referência, a chave do cache do
`createSlideResolver`) e, desde a W18 (correção final do celular-06), `player?: TapSettings`
(`Partial<Pick<PlayerSettings, 'dialogueTapAdvance' | 'kiosk'>>`, comparado por VALOR no cache) — as regras do toque
do PROJETO, que só a vaga `advance` lê (§5.3.3). Quem joga passa o `Project` inteiro (runtime, verificador, build,
integridade: a regra EFETIVA); o palco do editor e o Desvincular (`unlinkSlide`) resolvem SEM `player` (a regra do
próprio slide — uma configuração do jogo nunca vira um ▶ oculto gravado).

#### 5.3.1 Herança (`Slide.inherits`, `overrides`, `removed`)

- `inherits: { from, ownBackground? }` — a base é EXPLÍCITA, por ID, **nunca "o slide de cima"**: mover ou
  reordenar slides não troca a base de ninguém. A base pode ser vinculada (CADEIA), sem ciclos e com no máximo
  `INHERITANCE_MAX_DEPTH` = 64 saltos (a integridade recusa o resto; o resolvedor lança `InheritanceError`).
  Uma sequência ADV herda toda da MESMA base (1 salto); NVL/chat encadeiam (cada fala herda da anterior).
- O que herda e o que não herda:

| Campo | Herda da base? |
|---|---|
| `objects` — o PALCO resolvido da base, sem os `removed` (com os descendentes), com os `overrides`; os objetos PRÓPRIOS vão por cima | sim |
| `background` | sim, salvo `inherits.ownBackground: true`. Herdando, o `background` gravado TEM de ser o marcador `{ "type": "none" }` (o validador recusa outro: um fundo gravado e ignorado seria uma armadilha) |
| `layout` | sim; `layout` próprio troca; `null` = nenhum, mesmo que a base tenha |
| sobrescritas/remoções dos objetos do LAYOUT | sim, enquanto o layout da cadeia for o MESMO (trocou de layout, recomeça) |
| `timeline`, `transition`, `advance`, `bgm` (ausente nunca herda), `onEnter`/`onExit`, `input`, `module`/`challenge`, `choices`, `touch`, `line`, `hidden`, `kind`, `tags`, `name`, `notes` | **não** — são do próprio slide |

- **Objeto herdado = o MESMO objeto** (mesmo ID da base): o Morph casa pela regra 0 (§7.4) e o mundo
  (`world.objects[id]`) vale em toda a cadeia. Ele mantém tudo o que é dele — ações (`on.click/hover`), links
  de trecho, `ui`, `identity`, `visibleWhen`/`enabledWhen`, `hit`. Num slide de fala (`tapAnywhere`) só objeto
  `ui` recebe toque, então o cenário herdado não "rouba" o avanço (o fim da trava `Dial`). A timeline, as
  escolhas e a zona de toque do slide vinculado podem citar objetos herdados (e do layout) pelo ID.
- **Animações da base não herdam — o palco herdado é o ESTADO GRAVADO dos objetos** (o JSON, como no Ctrl+D
  do PowerPoint), nunca o estado depois da timeline da base: um objeto que a base faz ENTRAR aparece já
  visível no vinculado; um que a base faz SAIR continua visível (para sumir, `removed` ou
  `overrides[id].hidden`); um movimento (`motion`) da base não desloca a pose herdada. Por isso o "Novo passo
  de movimento" do editor grava a pose nova como `overrides.x/y` do slide seguinte (com Morph) e a Nova Fala
  depois de uma base com saída oferece remover o objeto (V02). Ações `onEnter`/`onExit` da base também não
  rodam nos vinculados (cada slide tem as suas; o estado de MUNDO que elas gravaram vale, como sempre).
- **`overrides[id]`** (`ObjectOverride`, lista única `OVERRIDABLE_KEYS`): `x`, `y`, `w`, `h`, `rot`, `flipH`,
  `flipV`, `hidden`, `text`, `image`, `fill`, `line`. Cada chave presente troca o valor INTEIRO da propriedade;
  `null` (em `text`/`line`) tira a propriedade. Valem para o slide E para quem herda dele. Chave que não existe
  no tipo (geometria, ações, efeitos, `identity`, nome…) não é sobrescrevível — mude a base ou Desvincule; o
  validador RECUSA chave desconhecida (nada é ignorado em silêncio). Chave que não vale para o tipo do objeto
  (`text` numa imagem) é ignorada e a integridade avisa. Mudança de APARÊNCIA (`text`, `fill`, `line`, `image`) num
  objeto com `raster` — ou `w`/`h` num raster com caixa própria, ou qualquer mudança num FILHO de um grupo com
  `raster` — marca `raster.stale` (o vetor volta a ser desenhado; pose e visibilidade não invalidam).
  `w/h` num grupo muda só a caixa (os filhos não escalam): o editor não oferece.
- **`removed`**: objetos herdados (ou do layout) que somem AQUI e em quem herda deste slide. Para esconder só
  nesta fala, `overrides[id].hidden`. Nunca um objeto PRÓPRIO (o validador recusa sobrescrita/remoção de
  objeto próprio: ele se edita direto). `overrides`/`removed` exigem `inherits` ou `layout`.
- Integridade (`checkProjectIntegrity`, sobre o resolvido): base inexistente = erro (`danglingSeverity`); ciclo
  e cadeia longa = erro; sobrescrita/remoção ÓRFÃ (objeto que não está na base nem no layout) = aviso; as
  referências LOCAIS (timeline, gatilhos, escolhas, zona de toque) são conferidas contra os objetos
  RESOLVIDOS; a âncora do balão, contra o PALCO (herdados + próprios, nunca um objeto do layout). Uma ação de
  mundo por ID vale se o ID existe OU é da linhagem (`aliases`) de uma cópia desvinculada.

#### 5.3.2 Fala (`Slide.line`) × objeto da caixa

- `line` é DADO do slide: `{ speaker?, name?, expression?, side?, runs: LineRun[], clear?, anchor?, fit?, portrait? }`. Os
  trechos só têm texto e ênfase (`bold`, `italic`, `underline`, `strike`, `color`, `highlight`): fonte, tamanho e
  cor-base vêm do MODELO da vaga — reestilizar o layout reestiliza todas as falas.
- Quem MOSTRA a fala é o layout: o texto gravado no objeto da caixa do layout é só o modelo de estilo (1º trecho
  do 1º parágrafo; sem ele, o `endStyle`; sem nada, `LINE_FALLBACK_STYLE`, com aviso) e o que o Slide Mestre
  mostra. O parágrafo da fala herda as propriedades do 1º parágrafo do modelo; o corpo (margens, âncora, ajuste)
  é o do objeto; o papel vira `text.role: 'dialogue'`. Uma sobrescrita da cadeia que TIRA o texto modelo da vaga
  (`overrides[vaga].text = null`) é aviso no slide (`slot.textRemoved`); o modelo que falta no próprio layout é
  aviso uma vez, no layout (`slot.noText`).
- **`fit` (ajuste da fala, `LineFit { fontScale, lineSpaceReduction? }`)**: fala longa que não cabe no modelo — o
  "Reduzir o texto quando houver excesso" que o amigo do JANTAR fazia à mão (24 → 20 → 14 pt). O editor MEDE e
  grava por fala; o resolvedor aplica no corpo da vaga (`autofit: 'normal'` + `fontScale`/`lineSpaceReduction`) e o
  render não recalcula. O resto do estilo continua o do layout. NVL: vale o `fit` da fala mais nova da página; chat:
  o de cada mensagem. (Não se usa `overrides[vaga].text` para isso: o corpo inteiro sobrescrito congelaria o estilo
  da fala, e reestilizar o layout deixaria de valer para ela.)
- Slide sem `line` = sem fala: as vagas do layout SOMEM (um passo de encenação: o Morph anda os sprites com a
  caixa oculta). Slide com `line` e sem layout (ou com layout sem vaga `dialogue`): a fala não aparece no palco
  (a integridade avisa). A caixa da **Fala v0** (objeto comum com `text.role`, F4) continua sendo um objeto: num
  vinculado ela é editada por `overrides[id].text` (e `fill`/`line`/`image` para o falante).
- `speaker` → `Project.characters`; inexistente = narração com aviso. `name` troca o nome mostrado ("???").
  `side` → lado da fala (padrão: `Character.side`, senão `left`). `expression` → retrato
  (`characterImage`: chave exata de `Character.sprites` → a do ARCO, o prefixo antes da última `/` → `icon`).
  `clear` → página nova (NVL/chat). `anchor` → o objeto do PALCO para onde o balão aponta (fora do palco, ou um
  objeto do layout: aviso `anchor.missing` e o balão fica no lugar do modelo).
- **`portrait` (F8 — o retrato da placa nesta fala; o gerador do roteiro emite, F8.03a)**: `null` = placa SEM retrato
  (a vaga `portrait` some mesmo com falante — quem fala fora do quadro); um `AssetId` de imagem = este retrato (vence
  a `expression` e o `icon`); ausente = o retrato pela expressão, como acima. Implementado no resolvedor
  (`ResolvedLine.portrait`); a integridade confere que o asset existe e é imagem; conta como usado (`collectAssetIds`).
  Um player de antes da F8 ignora o campo (retrato pela expressão).

#### 5.3.3 Layouts de jogo ("Slide Mestre de VN", `Project.layouts`)

- `LayoutDef { id, name, behavior?, objects, slots, typewriter?, entrances?, area?, gap? }`. Os objetos do layout
  (`layout:<id>/<local>`) vão POR CIMA do palco (palco herdado → próprios → layout), com os MESMOS IDs em todo
  slide que usa o layout (o Morph não mexe na caixa entre falas). `overrides`/`removed` valem também para eles
  ("só nesta fala, caixa no topo").
- **Vagas** (`slots`, objetos do TOPO do layout — a integridade recusa vaga dentro de grupo):
  `dialogue` (texto da fala; forma com texto), `speaker` (nome; forma com texto), `portrait` (retrato: imagem, ou
  forma com preenchimento de imagem), `box` (decoração que só recebe a tinta), `advance` (o ▶). `tint`
  (`fill`/`line`/`text`) diz que propriedade recebe a cor do falante (`Character.color`); `side` restringe a vaga
  ao lado da fala (dois retratos, esquerdo e direito). Sem fala, todas as vagas somem; sem falante (ou sem nome),
  `speaker` some; sem imagem, `portrait` some. Tinta, retrato e texto numa vaga com `raster` marcam `raster.stale`.
  O retrato troca SÓ a imagem (W9): numa imagem ficam `alpha`/`colorOps` do modelo; numa forma com preenchimento
  de imagem ficam `mode`, `stretchInsets`, `tile` e `rotateWithShape` (o quadro do retrato); `crop` e `svg` (da
  imagem DO MODELO) saem. Sem `alt` no modelo, a vaga de retrato recebe como texto alternativo o NOME MOSTRADO da
  fala (`line.name` ou o do personagem — "???" continua "???": o retrato não revela quem fala antes da hora).
- **A vaga `advance` (o ▶ "toque para continuar") some onde tocar não avança** (W18, celular-06; `tapAdvances(slide,
  player?)`): com `tapAnywhere` o toque avança SALVO com `choices` (o toque é das escolhas); sem `tapAnywhere`, só o
  clique genérico (`onClick`) avança. Com o `player` do contexto a regra é a EFETIVA, a mesma do runtime e do
  verificador: "Tocar na tela avança a fala" desligado (`dialogueTapAdvance: false`) tira o `tapAnywhere`; no
  quiosque (`kiosk`) o `onClick` não avança. Some = oculta no resolvido, sem o "aparecer" do fim do texto. Um ▶ com
  clique PRÓPRIO (`on.click`) é botão e fica. O minigame é do RUNTIME (o toque volta a avançar quando ele termina
  sem navegar — W17): enquanto o módulo/cartão do slide segura o toque o runtime esconde o ▶ e o mostra de volta
  quando ele termina sem navegar, só onde tocar avança (W18, fechamento — `syncAdvanceSlots`).
- **Comportamentos** (`behavior`, padrão `adv`):

| Comportamento | O que o resolvedor faz |
|---|---|
| `adv` | a fala deste slide na vaga `dialogue` |
| `nvl` | as falas da PÁGINA acumuladas na vaga, um parágrafo por fala ("Nome: fala", nome em negrito na cor do falante). A página = a CADEIA (cada fala herda da anterior) enquanto o layout é o mesmo, até uma fala com `clear` (inclusive); um slide da página sem fala (passo) mantém o texto |
| `chat` | cada fala da página vira uma MENSAGEM — cópia da vaga `dialogue` com ID determinístico `chatMessageId(layout, vaga, slide)` (o mesmo em todos os slides da página: o Morph sobe as antigas) —, a mais nova no lugar da vaga, as anteriores empilhadas para cima (`h + gap`, padrão `CHAT_GAP_PT`) dentro de `area` (padrão: o palco; a que sairia por cima some); lado direito espelhado DENTRO da `area` (`flipH` invertido: o rabicho vira); tinta por mensagem |
| `balloon` | a vaga `dialogue` vai para cima do objeto `line.anchor` (centrada, `BALLOON_GAP_PT` acima, presa no palco); com preset de balão (`wedgeRectCallout`, `wedgeRoundRectCallout`, `wedgeEllipseCallout`, `cloudCallout`) o rabicho (`adj1`/`adj2`) aponta para o topo do objeto. A posição usa a pose BASE (o `setPos` do mundo não move o balão) |
| `inline` | "Nome: fala" no próprio texto da vaga (estilo D do SUB); `speaker` some |

- **Máquina de escrever** (`typewriter: { letterMs, effect?: appear|fade, fadeMs?, delayMs?, custom? }`): o
  resolvedor ACRESCENTA à timeline do slide um efeito de entrada por LETRA na vaga (no NVL, só no parágrafo novo —
  alvo `paragraphs: [i, i]`; no chat, na mensagem nova) — no 1º grupo `auto` da timeline própria (atrasos
  absolutos: nada se desloca) ou num grupo `auto` novo no começo. `custom` (`LayoutEffect` = um `Effect` sem
  `target`/`start`/`delay`/`iterate`/`id`) troca o "aparecer"/"esmaecer" da letra por QUALQUER efeito de entrada
  das primitivas de sempre — "Expandir" 250 ms a 10 % (Salve), "Zoom" 100 ms (SUB A), "Revelar" da esquerda (SUB
  E) —, montado pelo editor com a biblioteca do Painel de Animação. Fim do texto = `delayMs + (letras − 1) ×
  letterMs + D`, com D = `fadeMs` (`fade`), a duração natural do `custom` (§7.3) ou 1 ms (`appear`). A velocidade
  do jogador vale como em qualquer slide de fala; o 1º toque completa (§5.1). Uma configuração em vez de 2.084 à mão.
- **Entradas** (`entrances: LayoutEntrance[]`, `{ object, effect: LayoutEffect, after?: 'start' | 'text', delayMs? }`):
  a cada fala (slide com `line`), o objeto do TOPO do layout entra com o efeito, `delayMs` depois do começo do
  grupo (`start`, padrão) ou do FIM do texto (`text`) — a cascata do Class Trial (retrato e nome em 0/250/500/750
  ms), o "Z" do Salve esmaecendo 500 ms depois do texto. Objeto oculto no resolvido (vaga sem nome, sem retrato,
  sobrescrita `hidden`) não recebe efeito; na vaga `dialogue`, o alvo é o parágrafo novo (NVL) ou a mensagem nova
  (chat). Sem entrada própria, o `advance` ganha o "aparecer" no fim do texto (só com máquina de escrever). Ordem
  no grupo: entradas `start` → máquina de escrever → ▶ padrão → entradas `text`. A integridade recusa entrada de
  objeto fora do topo do layout e avisa entrada repetida.
- **Mundo × objetos do layout** (consequência da regra, armadilha nova da F5): um objeto do layout tem o MESMO ID
  em todo slide que usa o layout, então uma ação de MUNDO nele (`setText`/`hide`/`setPos` numa vaga `dialogue`,
  `speaker` ou `advance`) passa POR CIMA da fala resolvida em TODAS as falas seguintes até o fim do capítulo; e um
  `setPos` de mundo num sprite herdado anula os "passos de movimento" (`overrides.x/y`) seguintes, porque o mundo é
  aplicado depois da resolução. O verificador acusa os dois (P03: `vn.worldOnLayoutSlot`, `vn.worldPoseVsOverride`).

#### 5.3.4 Personagens (`Project.characters`)

`Character { id, name, color?, icon?, sprites?, side? }` — IDs únicos (a integridade confere; o editor usa
slug). `sprites`: imagens por ARCO e EXPRESSÃO, chave `"<arco>/<expressão>"`, `"<arco>"` ou `"<expressão>"`
(também as POSES que o editor oferece para o sprite do palco, gravadas como `overrides.image`). `side`: lado
padrão (retrato, nome, chat). Assets de `icon`/`sprites` existem e são imagens (integridade).

#### 5.3.5 Desvincular, excluir a base, copiar uma sequência (operações puras do formato)

- **Desvincular = congelar o RESOLVIDO** (`unlinkSlide`): o slide vira independente e resolve para o mesmo palco
  (a menos dos IDs). Cada objeto herdado/do layout vira cópia com ID novo (o editor passa `<slide>/<ULID>`) e
  `aliases` = `[ID do original, ...aliases do original]` — a LINHAGEM; a `identity` (do importador ou do autor)
  fica a mesma. Assim o mundo gravado por ID no original (é o que `show`/`hide`/`setText`/`setImage`/`setPos` por ID
  escrevem) e no original do original continua chegando à cópia (`effectiveOverride`), o Morph casa pela raiz da
  linhagem (`effectiveIdentity`) e a 2ª desvinculação (cópia de cópia) não perde nada. As referências LOCAIS do
  slide (timeline, escolhas, zona, mídia, âncora) seguem a cópia; as de MUNDO ficam no ID original, que continua
  valendo pela linhagem (`answersToId`; a integridade aceita, mesmo depois que o original deixou de existir).
  Modo `all` (padrão, "cópia comum"): a fala vira o texto da caixa (com `text.role`), `line`/`layout` saem e a
  máquina de escrever sintetizada fica ASSADA na timeline. Modo `inheritance`: congela só a herança e mantém
  `layout` (explícito) + `line` + as sobrescritas do layout da cadeia (recusado em NVL/chat com falas acumuladas de
  cima). **Os DESCENDENTES vêm TODOS** (`dependents` com o fecho transitivo — `collectDescendants` — ou `slides` =
  o documento, e a função acha): todos recebem os IDs novos do PALCO nas chaves de `overrides`/`removed` e nas
  referências locais; só os DIRETOS, no modo `all`, também removem as cópias do layout e ganham o layout explícito
  (os netos herdam isso deles). Um dependente direto que ACUMULA as falas do slide (NVL/chat, mesmo layout, sem
  `clear`) é recusado; com `clear` (página nova) não acumula e passa.
- **Excluir um slide-base com dependentes** (`promoteDependent`): o HERDEIRO (um dependente direto) toma o lugar
  da base com os objetos dela — MESMOS IDs (Morph, mundo e saves continuam valendo) — e as mudanças dele
  ASSADAS; os outros dependentes diretos passam a herdar do herdeiro, com sobrescritas de COMPENSAÇÃO. Depois de
  gravar e apagar a base (com `redirects.slides[base] = herdeiro`, §10.4), todo slide restante resolve para o
  mesmo palco, com estas exceções registradas:
  1. o que o herdeiro tinha REMOVIDO passa a existir nele (e em quem herda dele) OCULTO — os irmãos precisam dele.
     Oculto ≠ ausente: um `show` do mundo, `visible("id")`, o Morph e o toque passam a vê-lo. Esses IDs voltam em
     `PromoteResult.revived`; o editor prefere um herdeiro que não remove nada (`pickHeir`: `revived` vazio) e,
     sem escolha, confere `revived` contra os alvos do mundo (`collectWorldTargets`) e avisa ou recusa;
  2. em NVL/chat a fala da base apagada sai da página de TODOS os seguintes (é "apagar a fala") e a do herdeiro
     passa a contar na página dos irmãos (uma página NVL é uma cadeia — o caso normal não tem irmãos);
  3. fora da família do herdeiro, um `raster` que a mudança dele (texto, preenchimento, contorno, tamanho de
     raster com caixa, filho de grupo) tornou `stale` fica `stale` nos irmãos: o vetor — igual ao de antes, pela
     compensação — é desenhado no lugar da imagem pronta.
  Recusa (lança) o único caso sem volta: um objeto removido numa base de cima voltaria a valer. Sem promoção, a
  base não pode sumir: dependente sem base = erro de integridade.
- **Copiar uma sequência** (Colar/Duplicar em lote): `remapIds` com UM mapa para a família inteira (base e
  dependentes) troca `inherits.from`, as chaves de `overrides`, `removed`, `line.anchor`, os links do texto
  sobrescrito e as referências locais — o palco resolvido fica igual (a menos dos IDs; as mensagens do chat têm o
  ID derivado do slide novo). `aliases` não é remapeado (é linhagem, não referência) e uma cópia de objetos que
  deve ser INDEPENDENTE tira `identity` e `aliases` (o `duplicateObjects` do editor — V02). Layouts:
  `forEachLayoutReference`/`remapLayoutIds` (Duplicar layout): objetos, ações, vagas e o objeto de cada ENTRADA
  (`entrances[].object`, desde a W9).

#### 5.3.6 Saves

`SaveData.slideId` de um slide vinculado é um slide como outro qualquer; as chaves do mundo de objetos herdados
são os IDs da base (valem em toda a cadeia). Excluir a base pela promoção mantém os IDs dos objetos (nada a
redirecionar no mundo) e grava `redirects.slides[base] = herdeiro`. Desvincular troca IDs, mas a LINHAGEM
(`aliases`) mantém na cópia o estado que o mundo (de um save antigo inclusive) gravou no ID do original. Nenhuma
estrutura de save muda (`SAVE_FORMAT_VERSION` = 1). As preferências novas do player de VN (`PlayerPrefs.autoDelayMs`,
`autoPerLetterMs`, `skipUnread`) são opcionais: o perfil continua na mesma versão.

#### 5.3.7 Quem resolve, e quando (normativo para os consumidores — tarefas em `docs/PLANO_F5.md`)

| Consumidor | Regra |
|---|---|
| runtime (`SlideSource.get`) | devolve o slide RESOLVIDO por um `createSlideResolver` da fonte (`resolveSlide` por slide custa O(profundidade): uma página NVL de 64 falas refaz as 64 molduras a cada slide); `prefetch` traz os pedaços da CADEIA inteira (`inheritanceChain`: o `missing` é o próximo pedaço a buscar); ao despejar um pedaço, `forget` dos slides dele. Um `InheritanceError` na carga é tratado como slide que não carrega (ARQUITETURA §13: mensagem + saída, nunca tela preta). Os pontos que hoje leem o mundo sem a linhagem trocam para `effectiveOverrideOf`/`answersToId`/`effectiveIdentity` (lista na P01) |
| render | só recebe o resolvido (não conhece os campos da F5); `effectiveOverrideOf` na montagem com o mundo |
| verificador (`@vnbobo/verify`) | o modelo (`buildModel`) guarda o resolvido de cada slide; regras próprias da F5 (cadeia, órfãs, fala sem lugar) ficam na integridade |
| build (`@vnbobo/assets`, `vnbobo build`) | planeja as variantes de imagem sobre o RESOLVIDO (a pose sobrescrita muda o tamanho pedido) e inclui `Character.icon`/`sprites`; o pedaço publicado continua com os slides CRUS (o player resolve: 1 fala = poucos bytes) |
| editor | `viewSlide` = o resolvido, memoizado pela cadeia (EDITOR §4.6); grava só o cru |
| fidelidade / relatório | comparam o resolvido |

**Guarda da F5 nos validadores (rede de segurança até todos resolverem).** `validateSlide`, `validateSectionFile`,
`assertValidSlide` e `assertValidSectionFile` RECUSAM, por padrão, os campos `inherits`/`line`/`overrides`/`removed`/
`layout` com uma mensagem clara ("este programa ainda não resolve slides vinculados…"; `f5FieldIssues`). Quem
resolve passa `{ f5: 'accept' }`: a P01 no runtime/prévia, a P04 no `vnbobo build`/preview da CLI, a V02 no editor
(abrir/gravar), a P03 no verificador. Assim um projeto com campos da F5 (a fixture `vn`, um teste, uma edição à
mão) NUNCA abre em silêncio num consumidor que mostraria só os objetos próprios — o que o `reservedF5` impedia antes
da W8. `validateProject` não tem guarda (personagens e layouts eram aceitos antes e ficam inertes sem slide
vinculado). Quando o último consumidor aceitar, o padrão muda para `accept` (item de saída da F5,
`docs/CONTRATO_MUDANCAS.md`). **Fim da onda 1 (W9):** os quatro aceitam e resolvem (P01, P03, P04, V02 — também o
"Jogar no Celular" e a prévia do editor); o padrão continua `refuse` até a V08 (a guarda ainda protege quem valida
sem resolver — o importador e os patches — e um player/CLI antigos), e muda no fechamento da F5. Até lá, além da guarda, **nenhum produtor grava campos da F5** fora dos testes: o
importador não os gera e o editor só os grava a partir da V02, depois da P01 no portão global.

**Fechamento da F5 (W9, 18/10/2026) — a guarda SAI: o padrão é `accept`.** Os 4 pontos de entrada (`validateSlide`,
`validateSectionFile`, `assertValidSlide`, `assertValidSectionFile`) aceitam os campos da F5 sem opção; a guarda só liga
com `{ f5: 'refuse' }` EXPLÍCITO, com a mesma mensagem. Quem a liga de propósito: quem NÃO resolve (ferramenta de
terceiros, teste do "build antigo") e quem nunca deveria ver esses campos — o importador ao validar as seções que ele
mesmo gera e o patch do editor sobre um importado (`importer/src/{pipeline,patches}.ts`: pedido à I1 da F7, que é a dona
do importador agora; até lá o importador aceita, sem efeito prático — ele não gera campo da F5 e o editor, num projeto
"em migração", pede **Concluir migração** antes de qualquer gesto que os grave). A CLI passa `refuse` explícito quando
pedido (`loadProjectDir(dir, { f5: 'refuse' })`). Um player/CLI construído ANTES da F5 continua recusando: leva no
pacote o validador antigo. O seguro do RUNTIME é outro e fica: uma fonte de slides sem `resolved` que entrega um slide
cru com campos da F5 é recusada pelo jogo (`hasF5Fields`), nunca mostra só os objetos próprios.

#### 5.3.8 Decisões e trade-offs da revisão da V01 (W8) e dos pedidos da onda 1 (W9)

| Achado | Decisão | Por quê / alternativa descartada |
|---|---|---|
| desvincular o meio de uma cadeia quebrava os netos | `dependents` = TODOS os descendentes (ou `slides`, e a função acha); só os diretos tratam as cópias do layout | a função não enumera o documento (recebe `lookup`); `slides` deixa o editor sem como esquecer um neto |
| a cópia desvinculada perdia o mundo gravado por ID (com `identity` do importador ou na 2ª desvinculação) | campo aditivo `ObjectBase.aliases` (linhagem) e `effectiveOverride(…, aliases)`; `identity` não é mais inventada | sem `aliases`, `identity` teria de carregar dois papéis (identidade do importador e ID do original); o `world.objects[identity]` da V01 saiu (nada gravado dependia dele) |
| `aliases` é referência? | NÃO (`forEachReference` não visita; copiar não remapeia) | os IDs podem não existir mais (é para isso que servem); referências "penduradas" seriam limpas ou acusadas pelos percursos do editor |
| promover transformava removido em oculto | mantido (os irmãos precisam do objeto), com `revived` + `pickHeir` + aviso do editor | a alternativa (o herdeiro remover e os irmãos "desremoverem") não existe no formato: `removed` não tem volta |
| a V01 tirou a única rede de segurança | guarda POR PADRÃO nos validadores de slide/seção, `{ f5: 'accept' }` para quem resolve | a guarda por opção (padrão `accept`) exigiria mexer em runtime/CLI/editor agora, fora da propriedade do formato |
| fala longa transborda | emenda `DialogueLine.fit` | `overrides[vaga].text` caberia sem emenda, mas congelaria o estilo da fala (reestilizar o layout deixaria de valer) |
| animações dos estilos (Expandir, Zoom, Wipe, cascata, Z) | emenda `LayoutTypewriter.custom` + `LayoutDef.entrances` com `LayoutEffect` (um `Effect` sem alvo/tempo) | presets nomeados no formato obrigariam o runtime a mapear presets (o princípio da timeline é interpretar só as 7 primitivas) |
| preferências do auto/pular | campos opcionais em `PlayerPrefs` agora (sem versão nova do perfil) | o formato fica congelado na onda 1; a P02 não pode esperar uma emenda |
| raster `stale` só em `text` | toda mudança de aparência (texto, preenchimento, contorno, imagem; tamanho de raster com caixa), filho de grupo, tinta/retrato do layout | "nada é ignorado em silêncio": um raster válido escondia a mudança |
| retrato da vaga trocava o preenchimento INTEIRO (W9, pedido 1 da V07a) | troca só a imagem; o quadro do modelo fica (`stretchInsets`/`tile`/`rotateWithShape`; `alpha`/`colorOps`) | os 555 retratos do Salve têm o mesmo deslocamento de esticar: sem isso não podiam ser vaga |
| vaga de retrato sem texto alternativo (W9, pedido 2 da V07a) | o nome MOSTRADO da fala quando o modelo não tem `alt` | o nome do personagem revelaria o "???"; o do arquivo (515 ícones do JANTAR) não serve a leitor de tela |
| Duplicar layout deixava a entrada no objeto do original (W9, pedido 1 da V05) | `remapLayoutIds`/`forEachLayoutReference` visitam `entrances[].object` | a integridade acusava "entrada de objeto fora do topo" na cópia |
| limite de saltos dependia do cache | conferido também no acerto de cache (e ciclos) | "o palco nunca depende do caminho" vale também para documento inválido |
| cache segurava slides sem F5 | slide sem F5 pedido direto não entra no `Map` (resultado preso ao cru por referência fraca); `forget(ids)` | o LRU de pedaços do player (8 pedaços; 44 MB de JSON no SUB) não pode ser anulado pelo resolvedor |
| saída da guarda (fechamento da F5, W9, 18/10) | padrão `accept`; `refuse` só explícito (mesma mensagem); o `refuse` do importador é pedido à I1 da F7 (dona do `importer/src` agora) | manter `refuse` por padrão obrigaria toda ferramenta nova (F6, F7) a lembrar do `accept` para ler um projeto comum do editor — a armadilha virou o inverso; o importador sem o `refuse` explícito aceita um campo que nunca gera (nenhum caminho do editor grava F5 num projeto "em migração") |

### 5.4 Música (`BgmCue`)

- `null` = silêncio; ausente = continua o que estiver tocando; ausente **nunca** herda.
- O importador grava `bgm` **explícito em todos os slides dentro de uma zona** de música do VBA
  (`null` onde o VBA dá StopAll); ausente só fora das zonas. Carregar, `goto`, `lastViewed`, `return`,
  `?slide=` ou `retry` no meio de uma zona dão a mesma música.
- "Faixa atual" = tocando e **não terminada**: cue com a mesma faixa não reinicia (a menos que
  `restart`); faixa sem `loop` que já terminou recomeça.
- Volume efetivo = `TrackDef.volume` × `BgmCue.volume`; mesma faixa com outro volume faz **rampa**.
- `CheckpointData.bgm` guarda a música do checkpoint (o `retry` restaura).
- Mídia de slide que "toca entre slides" (`numSld`) NÃO é BGM: canal "carry" (§6).

### 5.5 Módulos e desafios (`ModuleRef`, `Challenge`)

- O módulo roda se estiver declarado E registrado no runtime E a preferência "pular minigames"
  (`PlayerProfile.prefs.storyMode`, padrão `player.storyMode`) estiver desligada; senão aparece o
  cartão (`Slide.challenge`, ou um genérico). `module` tem precedência sobre `challenge`.
- O módulo termina com um RESULTADO — `win`, `lose` ou um nome de `outcomes` — e **não navega**
  (sem `go.to`): os destinos ficam nas ações do resultado, visíveis para o verificador.
- O módulo **nunca aplica recompensa**: só as ações do resultado aplicam (pular = vencer).
- Checkpoint implícito ao entrar num módulo/desafio; `retry` volta a `checkpoint` (ex. a introdução da
  batalha com a BattleMusic) ou ao próprio slide.
- Com o módulo/desafio EM ANDAMENTO (da carga ao fim das ações do resultado, inclusive o cartão
  Vencer/Perder/Pular), o toque em qualquer lugar, o `confirm` e o `skip` do slide não rodam o pipeline do
  toque (§5.1): só o resultado navega (W17, erick-01). "Pular minigames" ligado no meio de um minigame (pela
  pausa) troca o minigame em andamento pelo cartão ao voltar da pausa (W17, J07).
- `ModuleDecl.config` (balanceamento, variante `original` — DECISOES #10) + `prefs.modules[id]` por cima.

### 5.6 Pausa (`Chapter.pauseSlide`, ações `pause`/`resume`)

A pausa é uma **sobreposição** por cima do slide CONGELADO (timeline, módulo e áudio param; nada
reinicia ao voltar). Com `Chapter.pauseSlide`, esse slide (o deck/loja/HUD de dinheiro do SUB) é montado
como sobreposição: fora do histórico, sem autosave, sem `onExit` no slide de baixo; módulos (loja, deck)
podem rodar nela; mudanças de variáveis e de mundo valem na hora. `resume` fecha (o `Despausar` do SUB).
Uma navegação pedida dentro dela fecha a pausa e navega a partir do slide de baixo (que roda o seu
`onExit`): `next`, `lastViewed`, `return` etc. são resolvidos a partir DELE, e a pilha de chamadas segue
a regra de qualquer navegação (só `call`/`return` mexem nela — um `goto` da pausa dentro de uma região
chamada mantém o quadro). Na sobreposição o AVANÇO do próprio `pauseSlide` (`afterMs`,
`tapAnywhere`/`tapActions`) não roda; alcançado normalmente (ex. `goto`), ele é um slide comum.
`save` dentro dela grava o slide de baixo. Sem `pauseSlide`, a pausa nativa do player. Os menus
`title`, `chapters` e `load` (ação `menu`) são telas do player que tiram o jogador do slide; `pause`,
`save`, `settings` e `inventory` são sobreposições.

### 5.7 Escolhas e entrada

- `choices`: menu navegável (Salve). `items` na **ordem visual** (o importador ordena por posição —
  corrige os bugs de ordem do original); ↑/↓ move a seleção (circular se `wrap`), pulando itens com
  `enabledWhen` falso (`disabledColor`); `confirm` ativa o `on.click` do item; mouse em cima seleciona;
  toque ativa direto; `skip` nunca confirma uma escolha. Num slide com `choices` E `tapAnywhere`, o
  `confirm` é das escolhas (§5.1).
- Teclas: cada tecla pertence a UMA ação (`pause` = Esc/P; `cancel` = Backspace/X). Com campo de texto
  focado, nenhuma tecla dispara. O botão de toque de uma ação extra aparece só quando o slide/módulo a
  trata. Eventos semânticos (`click`, `hoverEnter`, `text`, `promptAnswer`) são gravados para replay
  sem DOM (`runtime/core/input.ts`).

### 5.8 Transição: duração (`Transition`, `transitionDurationMs`)

- Import: `p14:dur` → `msSource: 'explicit'` (`ms` = o valor); tipo novo (`p14:*`, `p15:*`,
  `p159:morph`) sem `p14:dur` → `typeDefault`; legado (`p:fade`…) sem `p14:dur` → `speed`. `speed` =
  o `spd` bruto sempre que houver.
- Runtime (normativo, emenda do fim da onda 1): `explicit` usa `ms`; `speed` usa `TRANSITION_SPEED_MS`
  (fast 500 / med 750 / slow 1.000; ausente = fast); `typeDefault` usa `TRANSITION_DEFAULT_MS[type]`
  (VAZIA por padrão — gancho de calibração) e, sem entrada, o `spd`. Ou seja: **sem `p14:dur`, a
  duração é a do `spd` em QUALQUER tipo**, como o PowerPoint. Evidência (os 6 originais): nos 1.985
  `p14:dur` explícitos nenhum vale 500/750/1.000 e o `spd` gravado é sempre a faixa da duração — o
  PowerPoint só omite `p14:dur` quando a duração é a do `spd`; o Morph de 2 s (o antigo padrão
  [INFERIDO]) aparece EXPLÍCITO 23 vezes. As 185 Morph sem `p14:dur` duram 0,5/0,75/1 s (antes: 2 s).
- O `ms` gravado só vale para `explicit` (projetos importados antes da emenda têm `ms` = 2.000 nessas
  Morph e tocam pelo `spd` sem reimportar). O editor mostra `transitionDurationMs(t)`, não `t.ms`.
  Voltar ao padrão antigo sem reimportar: `TRANSITION_DEFAULT_MS = { morph: 2000 }`.

### 5.9 Lógica sem código e scripts (F6 — formato entregue pela L00, 18/10/2026; guarda da F6 ACEITA por padrão desde o fechamento — L11, 21/10/2026)

Campos **opcionais** (projetos atuais continuam válidos sem mudança: nada de `novelo/2`, nada de migração,
`SAVE_FORMAT_VERSION` continua 1 — nada da F6 entra no `SaveData`). O desenho e os motivos estão em
`docs/F6_DESENHO.md` §D2–§D3; as tarefas que implementam, em `docs/PLANO_F6.md` (runtime/render = L02, verificador =
L03, player/CLI = L04, editor = L01 e L05–L10). **Divergência entre o F6_DESENHO e este texto: vale este texto.**
Até o fechamento da F6 (L11) os validadores RECUSAVAM os campos com efeito no jogo por padrão; desde então aceitam e a
guarda só liga com `{ f6: 'refuse' }` explícito (§5.9.9). Fixture SINTÉTICA
com todos eles: `packages/format/fixtures/logic/`.

#### 5.9.1 Temporizadores (`Slide.timers: SlideTimer[]`)

`{ id, afterMs, repeat?, when?, actions }` — na interface "Avançar após N s para…" e "Regras do Slide › Mais…". O do
controle "Avançar após N s para: Slide… / Fazer ações…" é o 1º temporizador com a chave `repeat` **AUSENTE** e sem
`when`, e só quando o slide NÃO tem `advance.afterMs` (com `afterMs` o controle mostra o `afterMs` — "Próximo slide" —
e todo temporizador é regra); o "Após N segundos" das Regras do Slide grava `repeat: false` EXPLÍCITO para nunca ser
lido como o do controle. Para o JOGO, `repeat: false` = ausente (a leitura do controle é só do editor — W13 onda 1,
decisão 16 da L06).
- `id`: estável no slide (`LOGIC_ID_RE`), único entre os temporizadores E as regras do slide (validador e integridade).
- `afterMs` > 0, contado no relógio do **jogo** (a pausa congela; `?still=` e o modo de fidelidade não contam) a partir
  do **fim da transição de entrada** — o mesmo instante do `advance.afterMs`.
- `repeat`: reagenda a partir do disparo, mas NÃO dispara de novo enquanto a lista anterior DELE ainda roda (uma lista
  que espera não empilha listas). `when` (contexto `game`, `slideTime()` vale): avaliada a cada disparo; falsa = este
  disparo não roda (o próximo, com `repeat`, continua contando).
- Sair do slide cancela todos; um módulo rodando NÃO para os temporizadores. Cada disparo é uma lista de **nível mais
  alto** (§8.1). Independente de `advance.afterMs` (os dois coexistem; o que navegar primeiro vence).
- Site das ações: `slide.timer:<id>` (`forEachAction`, `forEachReference`, `remapIds`).

#### 5.9.2 Regras (`Slide.watches`, `Chapter.watches: Watch[]`)

`{ id, vars?, when?, actions }` — na interface "Regras do Slide" / "Regras do Capítulo" ("Gatilho" continua SÓ o
gatilho de animação). `vars` OU `when` (os dois juntos valem); `vars` com ≥ 1 nome DECLARADO (integridade); `when` no
contexto `trigger` (§5.9.8). IDs únicos no dono. Sites: `slide.watch:<id>`, `chapter.watch:<id>`
(`forEachChapterAction`).

Semântica (normativa para o runtime — L02):
1. **Mudanças por DIFERENÇA**, nunca por instrumentação: em cada ponto de avaliação o núcleo compara um instantâneo
   raso de `state.vars` com o do ponto anterior (valores são TROCADOS, nunca mutados — `giveItem`/`removeItem` criam
   lista nova) e dois contadores de versão — o do MUNDO (`show`/`hide`/`setText`/`setImage`/`setPos`) e o dos
   VISITADOS. Toda escrita conta (ações, campo de texto, `ctx.vars.set`, `setVar` do modo dev, correções de save).
2. **Pontos de avaliação**: (i) fim de cada lista de nível mais alto (inclusive as das regras e dos temporizadores);
   (ii) ANTES de cada suspensão (`wait`, `message` modal, `prompt`, `save`, `runScript`, `startModule`, `challenge`);
   (iii) no ABORTO da lista (o slide saiu); (iv) fim de cada quadro de módulo que mudou variável; (v) a entrada do
   slide (depois da linha de base). O trecho síncrono entre suspensões é ATÔMICO: "Somar 1; Somar 1" com "Quando
   Placar = 2" dispara UMA vez; "Vida −10; mensagem modal" dispara "Vida ≤ 0 → Game over" ANTES da mensagem.
3. O conjunto de mudanças é GLOBAL (um por partida) e consumido pelo 1º ponto que vier, de qualquer lista: duas listas
   em paralelo não perdem nem repetem disparo.
4. Candidatas: as regras cujas dependências cruzam as mudanças (`vars`; senão `freeIdentifiers(when)`; `visible()`/
   `textOf()` = mundo, `visited()` = visitados). Ordem: as do CAPÍTULO (na ordem do array), depois as do SLIDE.
5. Disparo: com `vars` = algum valor mudou (`valuesEqual` falso) E `when` (se houver) verdadeira; só `when` = SUBIDA
   (falsa na última avaliação → verdadeira agora) — não repete enquanto continua verdadeira.
6. Acumulador de navegação (§8.1): no ponto (i) as ações da regra rodam como se acrescentadas ao FIM da lista que
   terminou — o MESMO acumulador ("vale a última", com aviso). Nos pontos (ii)–(iv) a regra é uma lista de nível mais
   alto PRÓPRIA; se navegar, a lista suspensa é ABORTADA.
7. Cascata: as mudanças feitas por regras são reavaliadas até `RUNTIME_CONFIG.watchCascadeLimit` (8) rodadas; cada
   regra dispara no máximo 1× por cascata; estourou = para e registra erro (o verificador avisa antes).
8. Linha de base SEM disparo: regras do SLIDE na entrada (antes do `onEnter`, que PODE disparar); do CAPÍTULO em
   `startChapter`, `newGame`, `load`, `retry` e no 1º slide do capítulo. **Carregar um save NÃO dispara.** Uma regra do
   capítulo "Quando Placar ≥ 3" com o Placar JÁ ≥ 3 nunca dispara no capítulo — "venceu com 3 pontos" é LOCAL (Se/Senão
   no slide de resultado); Regras do Capítulo são para condições que começam falsas ("Vida ≤ 0 → Game over").
9. Na sobreposição de pausa as regras rodam; navegação de uma regra ali fecha a pausa (§5.6). Durante uma transição a
   avaliação espera a entrada.
10. O runtime emite `GameEvent 'trigger'` a cada disparo e, para cada regra/`Advance.when` avaliada falsa, o que ela
    espera (`{ id, waiting, now }`) — o painel F2 da prévia mostra.

#### 5.9.3 "Mostrar na sequência só quando…" (`Slide.showWhen`, `Section.conditional`) e `Advance.when`

- **`showWhen`** (contexto `trigger`): avaliada na navegação SEQUENCIAL (`next`/`prev`, auto-avanço, tocar em qualquer
  lugar → `next`, `first`/`last`); falsa = o slide é pulado como um oculto. `goto`, `call`, `return`, `lastViewed`,
  `load`, `retry` e `?slide=` ENTRAM mesmo com ela falsa (a janela Link avisa; o verificador informa
  `logic.linkIntoConditional`). Oculto + `showWhen`: o oculto vence.
- **Cópia** em `Section.conditional` (`SlideId → ExprSource`, como `Section.hidden`): a navegação decide sem carregar a
  seção. A integridade confere que é EXATAMENTE o conjunto dos `showWhen` da seção; quem muda slides mantém pela
  `syncSectionCopies` (§5.9.10).
- **Navegação** (`resolveSequential(index, from, nav, { skip })` — a função continua PURA; o runtime passa
  `conditionalSkip(index, isTrue)`, que avalia a cópia no estado ATUAL; condição que FALHA ao avaliar = registrada e o
  slide NÃO é pulado). Normativo: (a) `skip` só é consultado para slides VISÍVEIS candidatos a destino; (b) a partir de
  um OCULTO, `next`/`prev` continuam o vizinho imediato, sem consultar `skip` (a regra "a partir de oculto = o
  seguinte, mesmo oculto" de §5.2 NÃO muda); (c) um slide com `showWhen` falso em que se entrou por `goto` NÃO conta
  como oculto (o `next` dele pula ocultos e pulados); (d) tudo pulado até o fim = `null` → `Chapter.onEnd`;
  `first`/`last` sem nenhum visível e não pulado = o primeiro/último do capítulo. Pré-carga: os candidatos seguintes
  são pedidos em ordem até o 1º que não pula.
- **`Advance.when`** ("Só deixar avançar quando…", contexto `trigger`): falsa = o toque de "qualquer lugar" com tudo
  completo NÃO roda `tapActions` (W19, REG3-02: o ▶ das vagas `advance` SOME enquanto a condição está falsa e volta
  quando ela vale — o runtime; o toque no palco que ela segurou faz os botões `ui` do slide pulsarem — o player) e o
  auto-avanço (`afterMs`) espera; reavaliada a cada mudança de
  variável/mundo/visitados. Com `afterMs` e a condição falsa no fim do tempo, o runtime registra um `warn` 1× (o jogo
  não trava em silêncio). Botões, escolhas e ações continuam — é só o AVANÇO do slide.

#### 5.9.4 HUD do capítulo (`Chapter.hud = { slide }`, `Slide.hud`)

Um slide comum (oculto, `kind: 'system'`, numa seção própria — a integridade AVISA se não for; ERRO se não existir ou
se for o `pauseSlide`) montado como **camada fixa por cima de todos os slides do capítulo**, por baixo da
pausa/menus/cartões do player, menos: slides com `Slide.hud = 'hide'` e slides com `module` que não tenham
`Slide.hud = 'show'` (o padrão num minigame é OCULTO — o HUD cobriria as zonas de toque).
- Toque: só objetos do HUD COM interação (`on.click`/`on.hover`) recebem; o resto é transparente. Num slide
  `tapAnywhere`, tocar num botão do HUD NÃO conta como "qualquer lugar".
- Navegação pedida por uma ação do HUD parte do slide de BAIXO (como na pausa); `call`/`return` seguem a pilha.
- Ciclo: montado na 1ª entrada de um slide do capítulo que o mostra (e depois de `load`/`retry`/`startChapter`), mantido
  entre slides (fora da transição e do Morph); `'hide'` esconde sem desmontar. O `onEnter` do slide do HUD roda a CADA
  montagem — ali só vale o que não muda estado (o verificador recusa `setVar`/`giveItem`/`removeItem`/`save`/`load`/
  `checkpoint`/navegação: `logic.hudOnEnterWrites`); `advance`, `module`, `challenge`, `choices`, `timers` e `watches`
  do slide do HUD não valem (aviso `logic.hudIgnoredField`).
- Rótulos, barras, `visibleWhen`/`enabledWhen`/`imageExpr` do HUD são reavaliados quando variáveis ou mundo mudam.
  Saves: nada (o HUD é derivado). Offline por capítulo: o pedaço do slide do HUD entra no download.
- `slideTime()` num objeto do HUD (e na pausa sobreposta) é o do slide de BAIXO — o slide que está na tela: uma barra
  de tempo no HUD mostra o tempo do QTE atual (normativo desde a L02; W13 onda 1).
- O editor desenha o HUD no palco Normal e nas miniaturas com o MESMO render (WYSIWYG — EDITOR §0 regra 3).

#### 5.9.5 Controles ligados a variáveis: `control meter` e `ImageObject.imageExpr`

- **`{ type: 'meter', value, max, min?, direction?, fill, track?, radius?, segments?, label?, style? }`** (Contador/
  Barra; expressões no contexto `game` — `slideTime()` vale: a barra do QTE `max(0, 3000 - slideTime())`). Fração
  (normativa) = `clamp((value − min) / (max − min), 0, 1)` com `min` padrão 0; `max ≤ min` = 0 (o verificador avisa
  `logic.meterRange`); `segments` (inteiro ≥ 1) arredonda para BAIXO por segmento (`floor(fração × N) / N`). O render
  desenha `track` (o fundo inteiro), `fill` recortado na fração para o lado de `direction` (padrão `right`; o mesmo
  `inset()` do recorte do runtime) e `label` por cima. Reavaliado como o rótulo; com `slideTime()`, a cada quadro.
- **`imageExpr`** ("Trocar imagem conforme…", só imagem; contexto `game`): dá um `AssetId` (16 hex);
  `null`/`""`/inválido/inexistente = a `image` base (+ log 1×). Troca a imagem como o `setImage` (fica só o `alpha` da
  base). Precedência normativa: `imageExpr` válida > imagem do MUNDO (`setImage`) > `image` base.
- **Imagens possíveis** (build e offline): a MESMA norma do `setImage { assetExpr }` que `assets/src/plan.ts` já aplica
  — slide com `imageExpr` ou `assetExpr` pode mostrar QUALQUER imagem do projeto; **e todo slide de um capítulo cuja
  Regra do Capítulo tenha `setImage { assetExpr }`** (as regras do capítulo valem em todo slide dele; capítulo = o que
  lista o slide numa seção). O formato exporta `collectDynamicAssetIds(slide, project)` (`project` com `assets` E
  `chapters` — obrigatório, para as regras do capítulo não ficarem de fora caladas; use no slide RESOLVIDO, junto de
  `collectAssetIds`, que não muda); o "Baixar capítulo" baixa as duas listas. O plano do build (`planImages`, L04)
  segue a mesma norma: um `setImage { assetExpr }` das Regras do Capítulo entra na 2ª passada como os dos slides.
  Refinamento opcional do build (L04): restringir às IDs literais e às colunas `asset` das tabelas citadas.

#### 5.9.6 Componentes (`ObjectBase.component`, INERTE no jogo, sem guarda)

`{ type, version, params?, part? }` — `type` e `version` são OBRIGATÓRIOS em toda marca (o validador recusa sem eles):
na RAIZ (normalmente um grupo) `type` (`choice`, `keypad`, `counter`, `meter`, `inventory`…), `version` do gerador
(inteiro ≥ 1) e `params`, sem `part`; nas PARTES (filhos) `type` e `version` REPETEM os da raiz e `part` diz qual parte
é (`key-1`, `display`, `ok`…) — ex. `{ "type": "counter", "version": 1, "part": "value" }`; `params` só na raiz. A
parte se identifica sozinha (a guia contextual Componente reconhece "parte de um contador" sem subir a árvore). O
runtime IGNORA (joga os objetos/ações gerados como quaisquer outros). **Normativo:** toda referência (slide, objeto,
variável, tabela, asset, faixa), todo TEXTO e toda COR moram nos dados gerados — nunca em `params` —, para que
renomear, excluir com redirecionamento, colar e editar no palco continuem certos sem caso especial. **`params` é PLANO**
(`ComponentParams`: valores JSON primitivos ou listas de primitivos — quantidades, disposição, escolhas do formulário).
"Converter em Formas" tira a marca.

#### 5.9.7 Tabelas tipadas (`TableDef.columns`) e `VariableDef.itemTable` (inertes, sem guarda)

- `columns?: { name, type: number|string|boolean|list|asset|slide|track, description? }[]` (nomes únicos; ordem = a da
  grade). Ausente = sem tipos (como antes). Formas normativas do ARQUIVO (as duas existem no SUB): objeto por chave
  (`{ "<chave>": { "<campo>": valor } }`) ou lista de objetos com o campo `key` (`TableDef.key`, padrão `"key"`) —
  `tableRows(table, data)` lê as duas. Tabelas são SOMENTE LEITURA no jogo. A integridade, quando recebe os dados
  (`IntegrityOptions.tables`), confere as colunas `slide`/`asset`/`track` (aviso); o verificador, os tipos
  (`logic.tableType`).
- `itemTable?: TableId` só em variável `list`: "os itens desta lista são as CHAVES da tabela X" — o editor oferece
  "Dar item"/"Tirar item"/"tem o item" como seletor (sem aspas) e o verificador acusa item que não é chave
  (`logic.itemUnknown`). Integridade: tabela existente.

#### 5.9.8 Funções, contextos, `SaveAction.label` e scripts

- **`slideTime()`** (`GAME_FUNCTIONS`, contexto `game`, 0 argumentos): ms desde o FIM da transição de entrada do slide,
  no relógio do jogo (0 durante a transição; a pausa congela). Marcada em `F6_FUNCTIONS` (guarda).
- **Contexto `trigger`** = `game` SEM `slideTime()` nem `rand()` (`TRIGGER_FORBIDDEN_FUNCTIONS`), usado por
  `Watch.when`, `Slide.showWhen`, `Advance.when` e `Section.conditional`: as regras dependem de MUDANÇAS e o tempo/o
  sorteio mudam sem "mudança" (`Watch.when 'slideTime() > 3000'` nunca dispararia; `Advance.when` com ela num slide com
  auto-avanço TRAVARIA). Mensagem: "use um temporizador (Após/A cada N segundos)". `SlideTimer.when`, `meter`,
  rótulos, `visibleWhen`/`enabledWhen` e `imageExpr` ficam no `game`.
- `SaveAction.label?: TemplateString`: o nome do local no slot ("Parque"); ausente = o de hoje (capítulo · seção).
- **Scripts do projeto** (`ModuleDecl.entry = "scripts/<arquivo>.ts|.js"`): a exportação PADRÃO é um `GameModule` ou
  uma FÁBRICA `(ctx) => { tick?(dt), exit?(), devWin?() }` (estado novo a cada execução); as exportações NOMEADAS são
  funções da ação `runScript` ("Executar macro:"), normativa: o host chama `fn(api, ...args)` com o `ScriptApi`
  (subconjunto do `ModuleContext` sem quadro nem entrada) e os `args` POSICIONAIS (`JsonValue[]`); a lista ESPERA a
  promessa (ponto de suspensão); erro = registrado (arquivo:linha) e a lista segue. **Script nunca navega** (módulo:
  `ctx.go.end(…)`; função: grava uma variável e a lista segue com `if`). Imports: `import type … from 'vnbobo'`, valor
  só de `'vnbobo/kit'` e de RELATIVOS `.ts/.js/.mjs` dentro de `scripts/` (sem `../` para fora, sem query, sem `.css`) —
  o resto é erro do build (L04 (h)). O site publicado sai com CSP sem `unsafe-eval`.
- **O ID de um módulo de script é nome de ARQUIVO** (F7, W15 — pedido 4 da L04-A; `script-modules.ts`): vira
  `game/scripts/<id>.js` no site publicado, então só letras, números, `-` e `_`, começando por letra ou número, até 64
  (`SCRIPT_MODULE_ID_RE`), nunca um nome reservado do Windows (`con`, `nul`, `com1`… — `WINDOWS_RESERVED_NAME_RE`) e
  ÚNICO ignorando maiúsculas/minúsculas ("Heli" e "heli" seriam o mesmo arquivo no Windows/macOS; no GitHub Pages um
  daria 404). Uma regra, um lugar: `scriptModuleIdProblem`/`scriptModuleIdIssues` (puros). A integridade do projeto
  AVISA (`checkProjectIntegrity`, `$.modules[i].id` — o projeto continua abrindo no editor para a pessoa renomear) e a
  CLI RECUSA o build/a prévia com as MESMAS frases (`checkScriptModuleIds`/`bundleScript`). Módulo `builtin:` não vira
  arquivo e fica de fora. O validador (esquema) não muda: um projeto com ID ruim continua válido, só não publica.

#### 5.9.9 Guarda da F6 e `ENGINE_ACCEPT`

`validateSlide`/`validateSectionFile`/`validateProject`/`assertValid*` (projeto também ganhou opções:
`ValidationOptions`) **ACEITAM por padrão desde o fechamento da F6 (L11, W13, 21/10/2026)** e, com `{ f6: 'refuse' }`
EXPLÍCITO (quem não joga a lógica), RECUSAM os campos com efeito no jogo — `F6_SLIDE_FIELDS` (`timers`, `watches`,
`showWhen`, `hud`, `advance.when`), `F6_PROJECT_FIELDS` (`Chapter.watches`, `Chapter.hud`, `Section.conditional`),
`F6_OBJECT_FIELDS` (`imageExpr`, `control meter` — nos slides e nos layouts) — e as chamadas a `slideTime()`
(`F6_FUNCTIONS`, em QUALQUER expressão, pelo `forEachExprSite`), com a mensagem `este projeto usa a lógica da F6
(<campos>) — atualize o VNbobo` (`f6GuardMessage`; `f6SlideFieldIssues`/`f6SectionFieldIssues`/`f6ProjectFieldIssues`
dão os erros). Cada campo é citado pelo nome da INTERFACE em pt-BR com a chave do JSON entre parênteses
(`F6_FIELD_LABELS`): Temporizadores (timers), Regras do Slide (watches), Mostrar na sequência só quando… (showWhen),
HUD do Capítulo neste slide (hud), Só deixar avançar quando… (advance.when), Regras do Capítulo (watches), HUD do
Capítulo (hud), Mostrar na sequência só quando… (conditional), Trocar imagem conforme… (imageExpr), Contador/Barra
(meter), Tempo no slide (slideTime()). Quem joga/edita/constrói a lógica valida com **`ENGINE_ACCEPT`** (`{ f5: 'accept', f6: 'accept' }`,
congelada) — SEMPRE a constante, nunca um literal: são os 13 lugares do PLANO_F6 §1.1 (runtime, player, CLI ×2, editor
×7, importador ×2), cada um trocado no marco do seu dono (até a L11, `{ f5: 'accept' }` sozinho NÃO aceitava a F6). Inertes, sem
guarda: `component`, `TableDef.columns`, `VariableDef.itemTable`, `SaveAction.label`. **Nenhum produtor GRAVA campo da
F6 antes de L02 (m1a+m1b), L03 e L04-A estarem no portão global** (PLANO_F6 regra 4; `F6_ON_DISK` do editor) —
**cumprido no fim da onda 1 (W13, 19/10/2026)**: os 13 lugares com a constante (o importador por `IMPORT_GUARD` =
`{ ...ENGINE_ACCEPT, f5: 'refuse' }`: aceita a F6 de um patch do editor e recusa a F5, que ele nunca gera) e o editor
GRAVA a lógica da F6. **O padrão virou `accept` no fechamento da F6 (L11)**, como o da F5 (W9): todo consumidor da engine
joga a lógica; manter `refuse` obrigaria toda ferramenta nova (F7) a lembrar do `accept` para ler um projeto comum do
editor. Um player/CLI construído ANTES da F6 continua recusando (leva no pacote o validador antigo).

#### 5.9.10 Percursos e integridade (a semântica compartilhada — ninguém reescreve)

- **`forEachExprSite(project | slide, fn(source, kind, site))`**: a lista ÚNICA de "onde há expressão" — TODO
  `ExprSource` (`kind: 'expr'`), `TemplateString` (`'template'`) e `VariableName` (`'varName'`) do formato, com
  `site.where` estável (ex. `object.click>setVar.value`, `slide.timer:t1>if.cond`, `control.meter.value`,
  `slide.watch:w1.vars`, `section.conditional`), `site.context` (`game`/`trigger`/`profile`), `objectId`/`chapterId`/
  `slideId`/`layoutId`, `access` nos nomes (`write`, `read` = `Watch.vars`, `definition`, `alias` — nome ANTIGO, renomear
  não troca) e `copy` (a cópia `Section.conditional`: renomear troca as duas; CONTAR usos, só o original). Slide:
  objetos (filhos de grupo inclusive), controles, ações (clique, hover, links de trecho, Campo de Texto, avanço,
  entrada/saída, teclas, módulo, desafio, links do texto sobrescrito), `showWhen`, `advance.when`, regras e
  temporizadores. Projeto (só o `project.json`): variáveis, `unlockWhen`, Regras do Capítulo, cópias da seção, objetos
  dos layouts (`layout.`), correções de save. Fora: fórmulas de animação (`anim`). `rewriteExprSites` = o mesmo
  percurso trocando no lugar o texto devolvido (renomear variável; MUTA — rascunho/cópia); `exprCalls(source, kind,
  names)` = funções chamadas. Um teste guiado pelo ESQUEMA confere que o percurso visita exatamente o que o validador
  tipa como expressão/modelo/nome (`format/test/f6-expr-sites.test.ts`).
- **`forEachProjectReference(project, fn)` / `remapProjectIds(project, map)`**: as referências que moram no
  `project.json` — `start`, `cover.slide`, por capítulo `start`, `pauseSlide`, `hud.slide` e as ações das Regras do
  Capítulo (`IdReference.chapter`), e os DESTINOS de `redirects`. Fora (de propósito): a pertença às seções
  (`Section.slides` e as cópias — comandos estruturais + `syncSectionCopies`), `onEnd` (não é ID) e os objetos dos
  layouts (`forEachLayoutReference`). Excluir um slide com redirecionamento = `remapIds` nos slides +
  `remapProjectIds` no projeto, com o HUD/a pausa que apontavam para ele LIMPOS (não redirecionados).
- **`syncSectionCopies(section, slidesById)`**: deriva `Section.hidden` E `Section.conditional` dos slides (na ordem da
  seção; MUTA, só escreve o que mudou — uma cópia vazia que já existia fica; vazio ao escrever = o campo sai); slide que
  a busca não conhece (seção não carregada) mantém a cópia atual. Substitui o `syncHidden` do editor.
- `forEachAction`/`childActionLists` visitam `timers[].actions` e `watches[].actions`; `forEachReference`/`remapIds`
  também; `forEachChapterAction(chapter, fn)` = as do capítulo; `collectWorldTargets` vê `visible()`/`textOf()` em
  TODA expressão (pelo `forEachExprSite`).
- **Integridade** (`checkProjectIntegrity`): `Section.conditional` = os `showWhen` da seção (erro); `Chapter.hud.slide`
  existe e não é o `pauseSlide` (erro), oculto, `kind: 'system'` e no mesmo capítulo (avisos); `Watch.vars` declaradas
  (erro, slide e capítulo); IDs de temporizadores/regras únicos no dono (erro, também para documento em memória);
  ações das Regras do Capítulo conferidas como as dos slides (slides, objetos, variáveis, módulos…); `itemTable` →
  tabela existente; com `IntegrityOptions.tables`, colunas `slide`/`asset`/`track` (aviso).

#### 5.9.11 Decisões e trade-offs da L00

| Tema | Decisão | Por quê / alternativa descartada |
|---|---|---|
| `component.params` | PLANO (primitivos ou listas deles), não `JsonObject` como no F6_DESENHO §D2.5 | um tipo recursivo dentro de `SceneObject` estoura o `Immutable<SceneObject>` do editor (TS2589 em 4 lugares, medido); o que vai em `params` (quantidades, disposição) cabe num nível |
| `showWhen` e o oculto | `skip` só para VISÍVEIS candidatos; a partir de oculto o vizinho, sem consultar `skip` | a regra "a partir de oculto = o seguinte, mesmo oculto" (DECISOES #18b) é navegação explícita, como o `goto` — mudar isso mexeria nos 3 jogos |
| condição de sequência que falha | o slide NÃO é pulado (`conditionalSkip`) | conteúdo nunca some por expressão quebrada (DIRECAO #20: registra e ignora) |
| guarda de `slideTime()` | em TODA expressão (pelo percurso), não só nos campos novos | só "função desconhecida" não bastaria: entre a L00 e a L02 o validador conhece a função e o runtime não |
| `ENGINE_ACCEPT` | constante congelada no formato; `{ f5: 'accept' }` sozinho recusa a F6 | a troca de padrão no fechamento é UMA linha; quem esquecer a constante recusa (seguro), não aceita |
| `Section.conditional` | registro `SlideId → ExprSource` (contexto `trigger`), integridade EXATA | o `next` continua síncrono sem carregar a seção; custo: estrutural nos importados (como `hidden`) |
| cópia vazia | `syncSectionCopies` não apaga `hidden: []`/`conditional: {}` que já existiam | "só escreve o que mudou" (o `syncHidden` de antes fazia igual): nada de patch à toa num importado |
| integridade das colunas | só com os dados (`IntegrityOptions.tables`), aviso | o editor carrega tabelas sob demanda; a integridade não lê arquivos |
| marca das PARTES do componente | repete `type`/`version` da raiz + `part` (o F6_DESENHO dizia "só `part`") | o validador e a fixture já exigiam os dois; a parte se identifica sem subir a árvore e o tipo continua um só (sem união raiz/parte no `Immutable<SceneObject>` do editor) |
| imagens possíveis e Regras do Capítulo | `collectDynamicAssetIds` exige `chapters`; regra do capítulo com `setImage {assetExpr}` = todo slide do capítulo dinâmico | a regra vale em todo slide do capítulo; parâmetro opcional deixaria quem esquecer de passá-lo sem as imagens, calado |
| nomes na mensagem da guarda | rótulo da interface pt-BR + chave entre parênteses (`F6_FIELD_LABELS`) | quem abre o projeto num VNbobo antigo reconhece o que usou no editor; quem mexe no JSON acha a chave. "lógica da F6 … atualize o VNbobo" é o texto do PLANO_F6 (L00) |

## 6. Objetos (`SceneObject`)

Campos comuns (`ObjectBase`): `id, name, kind, x, y, w, h, rot?, flipH?, flipV?, hidden?, identity?,
aliases?, tags?, on?, ui?, visibleWhen?, enabledWhen?, hit?, alt?, locked?, origin?, component?` (F6: marca de
componente do editor, inerte — §5.9.6).

- `on.click` / `on.hover` (listas de ações). `on.hoverTouch`: `drag` (padrão — com o dedo/mouse
  PRESSIONADO, o hover é reavaliado a CADA QUADRO, então alvos em movimento disparam com o dedo parado;
  exige começar na `Slide.touch.startZone` — objeto, lista de objetos ou retângulo; trocar de slide
  encerra o gesto), `tap`, `none`. **Runtime (W6, G7b — o formato não muda):** num slide com `startZone`, no
  TOQUE/caneta o ponto testado é um CURSOR que nasce no centro da zona a cada entrada no slide e anda relativo ao
  dedo (ganho 1/4, preso no palco, varrido) — o "começar na zona" é sempre do cursor; o toque sem arrasto (≤ 12 px)
  continua clique no ponto do dedo; com o MOUSE o ponto fica preso no palco (fora dele = a borda mais próxima,
  varrida). `runtime/CONTRACT.md`, seção G7b.
- `identity`: o "mesmo" objeto em vários slides (casa no Morph; ações `{ "identity": "…" }` atingem
  todos). Espaço de nomes global; o importador usa `<capítulo>:<nome>` (ex. `ep1:A12`).
- `aliases` (F5, só o formato grava — `unlinkSlide`): a LINHAGEM de uma cópia desvinculada, os IDs dos
  objetos de que ela descende, do mais próximo para a raiz. O mundo gravado por ID num deles vale para a cópia
  (`effectiveOverride`), uma ação/expressão pelo ID de um deles alcança a cópia (`answersToId`) e a raiz é a
  identidade efetiva no Morph (`effectiveIdentity`). Não é referência (`forEachReference` não visita; copiar não
  remapeia): os IDs podem nem existir mais (a integridade aceita uma ação pelo ID da linhagem).
- `ui`: elemento de interface — num slide `tapAnywhere`, só ele recebe clique (§5.1).
- `tags`: livres; reservadas (`RESERVED_TAGS`): `advance-button`, `choice`, `hint-chart`.
- `origin`: `shapeId`, `name`, `element`, `macro`, `hoverMacro`, `lost` (lista do que foi aproximado),
  **`raw`**: XML original minificado e canônico (`serializeXml` do importador) dos elementos sem campo
  (`a:sp3d`, `a:prstShdw`, `sx/sy` do ladrilho…), por nome do elemento, até `ORIGIN_RAW_MAX_CHARS`
  por entrada (sem caminhos nem texto privado; versões futuras implementam por migração), e
  **`rasterCandidate`** (aditivo, fim da onda 1): o motivo (`RasterReason`) de um candidato a imagem
  pronta que ainda não tem imagem — a ferramenta de rasterização (F1) gera o `raster` a partir dele.
  Substitui a convenção antiga `lost: ['raster:<motivo>']`.
- **Visibilidade (normativa)**: mundo `visible:false` OU `visibleWhen` falso escondem o objeto e a
  timeline **não** o mostra; mundo `visible:true` tira o `hidden` base, mas um efeito de ENTRADA continua
  começando oculto até o seu instante. Precedência do mundo: ObjectId > linhagem (`aliases`, do mais próximo
  para a raiz) > identidade > base (`effectiveOverride`/`effectiveOverrideOf`).

**Teste de toque (normativo; `HitTestOptions` do render):**
- O alvo num ponto é o objeto-folha **pintado** mais de cima, com a pose ANIMADA atual; invisíveis e
  `hit: 'none'` são transparentes.
- A interação pedida é procurada nele e depois nos grupos ancestrais (hyperlink de grupo vale para os
  filhos). Se nenhum a tiver, **nada dispara**: o objeto de cima TAPA os de baixo (é o caminho sem ação
  por cima que torna seguro o labirinto de hover do ep3).
- `hit: 'auto'` por tipo: `image`/`media` = geometria (máscara) ou caixa, **ignorando o alfa**;
  `shape` com preenchimento (qualquer alfa, inclusive 0) = geometria; `shape` com `fill: none` = só
  contorno + texto; `control`/`hotspot` = caixa; `raster` = a sua caixa.
- Ampliação no toque (`minTouchPx`): **só para clique**, nunca para hover, e só quando o toque normal
  deu `null`. Impedem a ampliação: um objeto pintado no ponto com interação própria (dele ou de um grupo
  ancestral, mesmo desabilitado por `enabledWhen` ou filtrado por `uiOnly`) e QUALQUER objeto pintado
  POR CIMA do candidato. Um objeto pintado SEM interação POR BAIXO do candidato (o cenário em tela cheia
  do SUB) NÃO impede. Se a folha pintada no ponto tem trechos com link (e nenhuma interação própria), só
  os trechos DELA podem ser ampliados. (Emenda do fim da onda 1: a leitura literal anterior — "só onde
  nenhum outro objeto pintado estiver no ponto" — nunca ampliava nada nos slides do SUB, cujo cenário é
  uma imagem do tamanho do slide; render e verificador implementam a relaxada: ep3 131 → 47 alvos
  pequenos, SUB 913 → 157.)
- Link de TRECHO (`Run.link`): se o ponto cai sobre um trecho com link da interação pedida, ele vence a
  ação da forma e a dos grupos; o resultado do toque traz `link` (parágrafo, trecho, ações) e o jogo roda
  ESSAS ações (evento `click`/`hoverEnter` com `link`).
- **Campo de texto** (`control textInput`) é um campo NATIVO do navegador: recebe o toque direto (fora
  do teste de toque, com ou sem `ui`, inclusive num slide `tapAnywhere`, onde tocar nele não conta como
  "tocar em qualquer lugar") e nunca é ampliado.

| `kind` | Campos próprios |
|---|---|
| `shape` | `geometry` (`{preset, adjust?}` ou `{custom:{paths, textRect?}}`), `fill`, `line?`, `effects?`, `text?`, `raster?` |
| `image` | `image: ImageRef`, `geometry?` (máscara), `fill?` (por baixo da imagem), `stretchInsets?` (`fillRect`), `line?`, `effects?`, `imageExpr?` (F6, §5.9.5) |
| `group` | `children` (no referencial do grupo), `effects?` (inclusive `scene3d` do grupo), `raster?` |
| `media` | `media: MediaSpec`, `poster?`, `geometry?`, `fill?`, `stretchInsets?`, `line?`, `effects?` |
| `control` | `control: { type: "textInput", variable, … }` (TextBox ActiveX), `{ type: "label", text }` ou, F6, `{ type: "meter", value, max, … }` (Contador/Barra, §5.9.5) |
| `hotspot` | área interativa invisível |

- **`ImageObject.fill`**: o `p:pic` pode ter preenchimento próprio em `spPr` (ex.: 54 imagens dos
  episódios com `solidFill` + contorno + bisel); ele é pintado POR BAIXO da imagem, recortado pela
  `geometry`, e aparece nas áreas transparentes do PNG. **`stretchInsets`** = `blipFill/stretch/fillRect`
  (mesma semântica de `ImageFill.stretchInsets`; nenhum `p:pic` dos 6 jogos tem `fillRect` não nulo,
  mas o campo evita a composição inexata com `crop`).
- **`raster`** (`RasterImage { asset, box?, reason, stale? }`): imagem PRONTA que substitui geometria +
  pintura + texto, mantendo o vetor e o texto editáveis (`setText`, papel, Morph por conteúdo,
  typewriter). `reason`: `decorativeFont` (Algerian, Blackadder ITC, Candy Beans), `symbolFont`
  (Webdings/Wingdings sem mapeamento), `text3d`, `shape3d` (extrusão/bisel), `warp`, `manual`. `box`
  em pt no referencial local (pode passar da caixa por sombra/3D). `setText`/edição marcam `stale` e o
  renderer volta ao vetor até a imagem ser refeita (ferramenta de rasterização, F1, com a fonte
  instalada no PC do autor — a fonte nunca é publicada).
- **`MediaSpec.playAcrossSlides`** (`numSld`, normativo): N = slides em que toca, CONTANDO o de origem
  (1 = para ao sair; 999 = até o fim). Ao sair do slide com a mídia tocando e N > 1, o áudio vai para o
  canal **carry** do runtime e continua; cada ENTRADA de slide (qualquer navegação, inclusive ocultos;
  abrir/fechar a pausa não conta) desconta 1; em 0 para (com `fadeOutMs`). Para também em `endShow`,
  `startChapter`, `newGame`, `load`, `sound {stopAll}` e ao terminar. Toca POR CIMA da BGM (como no
  PowerPoint); NÃO entra no save. Ao CARREGAR um save (não no voltar fala), o runtime a reconstrói pelo
  histórico salvo: a mídia de áudio em repetição (`loop`) que o slide k entradas atrás toca SOZINHO (na entrada
  ou pela timeline automática, não por um botão) e com N − 1 ≥ k volta (do começo do recorte), pelas
  N − 1 − k entradas que faltam (W17, J05; olha até `RUNTIME_CONFIG.carryRestoreLookback` entradas). O
  importador não converte `numSld` em faixa de BGM. **Uma cópia por arquivo** (W19, PPTX-02, normativo para o
  runtime): a mídia de um slide que começa a tocar o MESMO arquivo que já segue no carry (voltar ao slide que a
  inicia, "Jogar de novo") PARA a cópia do carry; levar ao carry outra cópia do mesmo arquivo troca a antiga. A mídia
  de uma pausa sobreposta não cala a do carry. Antes cada volta somava mais uma cópia tocando junto.
- **`MediaSpec.hideWhenStopped`** (W19, PPTX-11, normativo para o render): num VÍDEO, some quando não está tocando;
  num ÁUDIO (o "Ocultar durante a apresentação" do PowerPoint), o ícone NUNCA aparece no jogo nem recebe toque —
  tocando ou parado (antes ele aparecia enquanto tocava e um toque nele pausava a música).
- **"Som" das Opções de Efeito** (convenção do importador — W19, PPTX-04): o som que o PowerPoint toca junto com uma
  animação (`p:subTnLst/p:audio`) vira um objeto de ÁUDIO fora do palco ("Som da animação: <arquivo>", `hit: 'none'`,
  `hideWhenStopped`) tocado pelo efeito com `cmd playFrom(0.0)` na mesma timeline; o "Tocar som" de um link/botão
  (`a:snd`) vira a ação `{ do: 'sound' }` ANTES da ação do clique (`endSnd` → `stopAll`). Som num formato que o
  navegador não toca (MIDI, WMA…) fica de fora com `media.unsupportedFormat`.
- **`MediaSpec.trimStartMs`/`trimEndMs`** (`p14:trim@st`/`@end`): ms cortados do INÍCIO e ms cortados do
  FIM — `trimEndMs` NÃO é o instante final (fim absoluto = duração − `trimEndMs`; ex. ep1: `st=6965
  end=1336` num áudio de 14,8 s toca de 6,965 s a 13,46 s). O player do protótipo lia como instante final.

Exemplo (da fixture `minimal`): botão com preset + ajuste, contorno, sombra, texto e ação; e o grupo
"Next" cujo filho (seta girada 90° e espelhada) tem `y` NEGATIVO no referencial do grupo — a caixa sem
rotação sai do grupo, a girada coincide com ele.

```jsonc
{
  "id": "demo.s256/3", "name": "Começar", "kind": "shape", "ui": true,
  "x": 380, "y": 320, "w": 200, "h": 60,
  "geometry": { "preset": "roundRect", "adjust": { "adj": 16667 } },   // ajustes em unidades OOXML do preset
  "fill": { "type": "solid", "color": "#4472C4" },
  "line": { "width": 1.5, "fill": { "type": "solid", "color": "#FFFFFF" } },
  "effects": { "outerShadow": { "color": "#00000066", "blur": 4, "dist": 3, "dir": 45 } },
  "text": { "insets": { "l": 7.2, "t": 3.6, "r": 7.2, "b": 3.6 }, "anchor": "ctr", "wrap": true, "autofit": "none",
            "paragraphs": [{ "align": "ctr", "runs": [{ "text": "Começar", "font": "Trebuchet MS", "size": 20,
                                                          "bold": true, "color": "#FFFFFF" }] }] },
  "on": { "click": [{ "do": "setVar", "name": "seenIntro", "op": "set", "value": "true" },
                    { "do": "goto", "slide": "demo.s257" }] },
  "origin": { "shapeId": 3, "name": "Começar", "element": "sp", "macro": "PassarSld" }
}
{
  "id": "demo.s257/7", "name": "Next", "kind": "group", "x": 880, "y": 470, "w": 40, "h": 30,
  "children": [{
    "id": "demo.s257/8", "name": "Seta", "kind": "shape", "x": 5, "y": -5, "w": 30, "h": 40,
    "flipH": true, "rot": 90, "ui": true, "tags": ["advance-button"],
    "geometry": { "preset": "notchedRightArrow" }, "fill": { "type": "solid", "color": "#FFFFFF" },
    "on": { "click": [{ "do": "next" }] },
    "origin": { "shapeId": 8, "name": "Seta", "element": "sp", "macro": "PassarDlg" }
  }],
  "origin": { "shapeId": 7, "name": "Next", "element": "grpSp" }
}
```

`custGeom` vira `{ "custom": { "paths": [{ "w": 200, "h": 100, "commands": [["M",0,100],["L",100,0],["C",150,0,200,50,200,100],["Z"]] }] } }`:
comandos numéricos no espaço de coordenadas próprio do caminho (`w × h`, **sempre > 0**; o importador
grava o `path@w/h` do OOXML ou, se ausente/0, o tamanho da caixa em EMU — os 4.084 `custGeom` dos jogos
usam EMU), escalados para a caixa do objeto pelo renderer; as guias do `custGeom` já vêm avaliadas pelo
importador (`evaluateCustomGeometry`).

### 6.1 Pintura

- `Fill`: `none` · `solid {color}` · `gradient {kind: linear/radial/rect/shape, angle?, stops[], focus?, tileRect?}` ·
  `image {image, mode: stretch/tile, stretchInsets?, tile?}` · `pattern {preset, fg, bg}`.
- **Ladrilho (`ImageTile`) já resolvido em pt** pelo importador: `w = pxW × 72 / dpiX × sx`,
  `h = pxH × 72 / dpiY × sy` (dpi DA IMAGEM — pHYs/JFIF —, 96 sem metadado; todos os 2.477 `blipFill`
  têm `dpi="0"`), `offsetX/Y` = `tx/ty`, `flip`, `align` (padrão `tl`). Guardar a escala seria ambíguo:
  o build reencoda e redimensiona. `sx/sy` originais vão para `origin.raw`; `AssetEntry.dpi` registra o
  DPI. Caixa de referência: forma → caixa do objeto; fundo → slide; texto (`RunStyle.fill`) → retângulo
  de texto da forma (decisão a confirmar pela fidelidade no título com textura do launcher).
- `GradientFill.tileRect` (`a:tileRect`): retângulo em que o gradiente é desenhado (frações; negativo =
  para fora).
- `grpFill` é resolvido no import copiando o preenchimento do grupo para o filho — **exato só para cor
  sólida** (os 1.273 casos dos jogos são sólidos); gradiente/imagem copiados ficam relativos à caixa do
  filho e o importador avisa `fill.groupGradient`.
- **Botão invisível do autor** = `solid` com alpha 0 (não `none`): continua clicável na área inteira.
- `Line`: `width, fill (solid/gradient), dash?, cap?, join?, compound?, align?, head?, tail?`. Sem contorno
  = sem campo `line`. `width: 0` (`a:ln w="0"`) = linha fina de 1 px de tela, como no PowerPoint.
- `Effects`: `outerShadow` (com `sx/sy/kx/ky` para perspectiva), `innerShadow`, `glow`, `softEdge`,
  `reflection`, **`scene3d`** (`{ camera, lat, lon, rev, fov?, zoom? }`): a câmera 3D de formas planas,
  grupos (`grpSpPr`, as cartas isométricas da batalha) e corpos de texto, reproduzida com CSS 3D (afim nas
  câmeras ortográficas/isométricas/oblíquas, `perspective()` nas de perspectiva). Extrusão/bisel/material
  (`sp3d`) não têm campo: XML em `origin.raw`, aviso `effect.3d`/`text.3d`, candidato a `raster`.
- `ImageRef`: `{ asset, crop? (frações l/t/r/b; negativo = encolher dentro do quadro), alpha?, colorOps?, svg? }`.
- `ColorOp` (assadas no BUILD, nunca em runtime): `clrChange`, `duotone`, `grayscale`, `biLevel`, `lum`.
  Os efeitos `a14:imgEffect` do Office 2010+ já vêm ASSADOS no blip e não viram `ColorOp` (medido pelo
  T06: blip cru × render do PowerPoint com erro 2,2/15,3 contra 45,8/36,9 reaplicando o brilho); `.wdp`
  é ignorado. O perfil ICC embutido numa imagem é APLICADO (o PowerPoint também aplica: 21 imagens com
  ICC; nas 7 Adobe RGB, 15 slides comparados, o ICC aplicado bate melhor em todos).
- `clrChange { from, to, tolerance? }` ("Definir cor transparente"): pixels a até a tolerância de `from` viram `to`.
  A tolerância é POR CANAL (|Δ| em R, G e B). **`tolerance`** (F7, W15 — aditivo e opcional): fração 0..1 —
  `round(tolerance × 255)` por canal; ausente = a do PowerPoint pelo formato de ORIGEM da imagem (JPEG 15, PNG/TIFF 1,
  BMP 0, outros 9 — `CLR_CHANGE_TOLERANCE` do `@vnbobo/assets`). Nenhum projeto grava o campo hoje: o importador não
  tem de onde tirá-lo (o PowerPoint não guarda tolerância) e a "Cor Transparente com tolerância" do editor (M1) faz
  uma imagem DERIVADA (§6.3), com o critério ΔE dela. **Pendência registrada (W15)**: o `@vnbobo/assets` ainda assa
  com a tolerância pelo formato de origem mesmo com o campo (o pedido de 1 linha ao dono está no
  `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W15 — T1"); até lá, quem gravar o campo publica com a do formato.
- A variante publicada de uma imagem é identificada por `imageVariantKey(ref)` (asset + hash dos `colorOps`).

### 6.2 Texto (`TextBody`)

```jsonc
"text": {
  "insets": { "l": 7.2, "t": 3.6, "r": 7.2, "b": 3.6 },
  "anchor": "t", "wrap": true, "autofit": "shape",   // none | shape (spAutoFit) | normal (normAutofit)
  "role": "dialogue",                                // dialogue | speaker | data | ui (marcação do importador)
  "paragraphs": [{
    "align": "ctr", "lineSpacing": { "pct": 1 }, "tabSize": 72,
    "runs": [
      { "text": "Ana: ", "font": "Comic Sans MS", "size": 20, "bold": true, "color": "#00B0F0" },
      { "text": "Isto é uma fala de teste.\nSegunda linha.", "font": "Comic Sans MS", "size": 20, "color": "#FFFFFF" }
    ],
    "endStyle": { "font": "Comic Sans MS", "size": 20, "color": "#FFFFFF" }
  }]
}
```

- Estilo **efetivo** em cada trecho (herança do PowerPoint resolvida no import). O importador OMITE os
  padrões: `align` ausente = `l`, `level` = 0, `lineSpacing` ausente = 100 % (`{ pct: 1 }`, o "simples"
  do PowerPoint), `spaceBefore`/`spaceAfter` ausentes = 0, `bold`/`italic` ausentes = `false`.
- `font` = família autorada; a fonte web vem de `project.fonts.substitutions` (pilha CSS: substituta,
  autorada, genérica — `cssFontStack` de `@vnbobo/fonts`).
- `\n` = quebra `a:br`; `\t` = tabulação. Nunca `\r` nem `\v`.
- `Paragraph.tabSize` = `defTabSz` resolvido (padrão **72 pt**, não os 8 caracteres do CSS);
  `tabs` = `a:tabLst` (`{ pos, align: l/ctr/r/dec }`).
- **Fontes de símbolos** (`a:sym` Wingdings/Webdings/Symbol): caracteres da área privada
  (U+F020–U+F0FF) viram "tofu" no Android. O importador troca pelo equivalente Unicode quando há
  mapeamento (texto original em `origin.raw`) ou marca o objeto para `raster` (`symbolFont`), sempre
  com aviso `text.symbolFont`.
- `TextBody.scene3d`: câmera 3D do texto (`bodyPr/scene3d`).
- Efeitos de trecho: `outline` (contorno), `shadow`, `glow`, `fill` (gradiente/imagem; caixa de
  referência = retângulo de texto), `highlight`, `baseline`, `caps`, `spacing`, `link` (ações).
- **Aparência de link já resolvida**: um trecho com `link.click` vem do importador com `color` = `hlink`
  do tema e `underline: 'sng'` (como o PowerPoint desenha; `ahyp:hlinkClr val="tx"` mantém a cor do
  texto). Renderer e editor NÃO aplicam estilo de link por cima.

### 6.3 Imagens derivadas (`AssetEntry.derivedFrom`, F7 — W15, G13)

Aditivo e opcional (sem `novelo/2`; o validador aceita o projeto de antes, sem o campo):

```ts
AssetEntry.derivedFrom?: { asset: AssetId; op: 'removeBackground' | 'transparentColor' | 'replace'; at?: string }
```

- **O que é**: a imagem saiu de OUTRO asset do projeto — Remover Plano de Fundo (`removeBackground`), Cor
  Transparente com tolerância (`transparentColor`), Trocar por versões melhores… (`replace`, só quando a pessoa MANTÉM
  as antigas). `asset` = o "original" para o qual o Redefinir/Restaurar Imagem volta — nas duas edições de imagem; a
  TROCA (`replace`) só registra de qual arte a nova veio (decisão do editor na W15: a arte nova não é uma edição da
  antiga; voltar = Ctrl+Z ou trocar de novo); `at` = quando (ISO 8601, informativo).
- **Regra de USO** (`withDerivationSources`, puro, em `@vnbobo/format`): enquanto a derivada é usada, a ORIGEM também
  conta como usada — "Limpar mídia não usada" e qualquer poda não a apagam. Transitiva (a origem de uma origem
  também), sem laço num ciclo — vale para as 3 operações (na troca com "Manter as antigas", a antiga fica protegida
  enquanto a nova é usada). No editor: `unusedAssets` (`doc/commands/assets.ts`, W15 — T2).
- **Integridade** (`derivationIssues`, chamada por `checkProjectIntegrity`): AVISO — nunca erro — quando a origem
  não está no projeto (`derivedFrom` órfão: o Redefinir não tem para onde voltar), quando aponta para si mesma ou
  quando as derivações formam um ciclo. A imagem derivada continua valendo sozinha.
- **Build**: IGNORA o campo — o `project.json` publicado sai sem ele (como sem `origin`: `publishedProject` da CLI).
  O player não lê.
- **Migração do contorno (editor)**: antes da W15 as ferramentas de imagem (M1) marcavam a derivada com uma
  ORIGEM-contorno `{ file, part: "novelo-derived:<op>:<origem>[:svg:<id>][:clr:…]" }`. Ao abrir, o editor acrescenta
  `derivedFrom` a cada asset com essa origem e cuja origem existe (`editor/src/io/derivations.ts`; vai para o disco na
  próxima gravação do `project.json`). A origem-contorno FICA: ela guarda o que o campo não tem (a versão vetorial e as
  "Definir Cor Transparente" assadas no PNG) — nada se perde.

### 6.4 Imagem sensível (`ImageObject.sensitive`, F8 — S0 marco 1; runtime da F8.15, inerte até lá)

`sensitive: { alt?: AssetId }` marca uma imagem como SENSÍVEL (acessibilidade sem apagar a história). Com a opção do
jogo `role: sensitive` ligada (§4.4; "Reduzir conteúdo sensível", desligada por padrão — decisão menor 9), o slide
RESOLVIDO troca, ANTES do render, cada imagem sensível pelo `alt` na mesma caixa — ou a oculta, sem `alt` — com
registro no runtime (função PURA `runtime/src/core/sensitive.ts`); o texto do jogo não muda. A integridade confere que
o `alt` existe e é imagem; ele conta como usado (`collectAssetIds`, "mídia não usada", build). O verificador lista as
imagens marcadas (`content.sensitive`, F8.16). Um player de antes da F8 mostra a imagem (aviso de campo desconhecido).

## 7. Timeline

O runtime interpreta as **7 primitivas** que o PowerPoint grava — não presets.

```jsonc
"timeline": {
  "main": [{
    "trigger": "auto",                         // auto = começa sozinho; click = espera um passo (§5.1)
    "effects": [{
      "target": { "object": "demo.s257/5" },   // + paragraphs [i,j] | chars [i,j) | background
      "class": "entr", "presetId": 23, "presetSubtype": 16,   // preset só para a interface
      "start": "with",
      "delay": 0,                              // ABSOLUTO desde o início do grupo
      "iterate": { "type": "letter", "interval": { "fraction": 0.1 } },   // typewriter
      "behaviors": [
        { "type": "set", "attr": "style.visibility", "to": "visible", "delay": 0, "dur": 1, "fill": "hold" },
        { "type": "anim", "attr": "ppt_w", "delay": 0, "dur": 100, "fill": "hold",
          "keyframes": [{ "t": 0, "value": 0 }, { "t": 1, "value": "#ppt_w" }] }
      ]
    }]
  }],
  "interactive": [{ "trigger": "ep1.s5/12", "groups": [], "restart": "whenNotActive" }],
  "build": { "demo.s257/5": { "animBg": true } }
}
```

| Primitiva | Campos | Notas |
|---|---|---|
| `set` | `attr`, `to` | visibilidade e afins; o mais recente vence |
| `anim` | `attr`, `from/to/by` ou `keyframes[{t, value, fmla?}]`, `calc`, `valueType` | em atributo numérico, **string = expressão** (`#ppt_x-#ppt_w/2`) |
| `animEffect` | `transition: in/out`, `filter` (`fade`, `wipe(down)`, `circle(in)`…), `params?` | filtros não implementados → fade |
| `animMotion` | `path` (SVG M/L/C/Z em frações do slide, relativo à posição original), `origin`, `pathEditMode?`, `rotateAngle?` | percorrido por comprimento de arco; o importador remove só o `E` final ISOLADO (expoentes como `1.66667E-6` ficam) |
| `animScale` | `from/to/by: [x, y]` | 1 = 100 % |
| `animRot` | `from/to/by` (graus) | |
| `cmd` | `cmdType`, `cmd` (`playFrom(0.0)`, `togglePause`) | mídia; dispara uma vez |

Comuns aos comportamentos: `delay` (relativo ao efeito), `dur` (ms ou `indefinite`), `repeat`,
`autoReverse`, `accel`, `decel`, `tmFilter`, `fill`, `additive`, `target?`. Os efeitos também têm
`repeat/autoReverse/accel/decel/tmFilter/fill`. Desconhecidos → `{ type: "unsupported", element, reason }`
(ignorado em runtime, aparece no relatório).

Atributos de animação (`ppt_*`): `ppt_x`/`ppt_y` = **centro** do alvo em frações da largura/altura do
slide; `ppt_w`/`ppt_h` = tamanho em frações. Para letras (iterate), a geometria é a da letra medida.
Nas fórmulas e valores, `#ppt_*` = geometria BASE do alvo e `ppt_*` SEM `#` = valor ATUAL do próprio
canal (§9). Fonte única dos atributos numéricos (`NUMERIC_ANIM_ATTRS`: neles, texto = expressão) e dos
filtros de `animEffect` que o runtime desenha (`RENDERED_ANIM_FILTERS`: `fade`, `wipe`, `circle`, `box`,
`barn`, `diamond`; o resto cai em esmaecer com `anim.filterApprox`).

### 7.1 Progresso, curvas e `fill` (normativo)

Por iteração de `repeat` (com `autoReverse`, a volta vai de 1 a 0):

```
p  = tempo local / dur                     (0..1)
p' = smilEase(p, accel, decel)             (curva SMIL)
u  = applyTimeFilter(tmFilter, p')         (cTn@tmFilter: pares [tempo, progresso], 0..1, tempos
                                            estritamente crescentes, de 0 a 1; linear por partes)
```

`u` interpola `from/to/by` e os quadros-chave (`behaviorProgress` no runtime). No nível do EFEITO, a
mesma ordem remapeia o tempo local antes de chegar aos comportamentos. `fill` ausente: comportamento =
valor final **CONGELADO até o fim do seu EFEITO, e então removido** (volta ao valor de baixo); efeito =
`hold`. `fill: 'remove'` explícito volta ao valor de baixo no fim do próprio comportamento.

Emenda do fim da onda 1 (antes: `remove` no fim do próprio comportamento). Evidência: o Bounce (preset
26) encadeia comportamentos SEM `fill` que partem do valor deixado pelo anterior — o achatamento
`animScale to [1, 0,6]` seguido de `to [1, 1]`, e na saída a queda `ppt_y` → `ppt_y+0.333` seguida dos
quiques; com a regra antiga o objeto saltava 181 pt aos 665 ms e 240 pt aos 1.822 ms. "E então
removido" (e não "mantido depois do efeito") preserva o padrão das SAÍDAS do PowerPoint, que gravam a
posição sem `fill` para o objeto voltar ao lugar depois de sair. Medido nos 3 jogos: só os 2 Bounces
mudam, 0 estados finais.

### 7.2 Quadros-chave e `$` (normativo — o protótipo estava errado)

No segmento [k_i, k_i+1], com `s = (u − t_i)/(t_i+1 − t_i)`:

```
v = lerp(value_i, value_i+1, s)            (calc "discrete": v = value_i)
resultado = fmla_i(v)  se houver fórmula, senão v
```

Dentro de `fmla`, **`$` é o VALOR interpolado `v`**, não o progresso. O último segmento é fechado: em
`u ≥ t_último`, s = 1 com a fórmula do penúltimo quadro. Ex. (Bounce): `{t:0, value:0.5,
fmla:"#ppt_y-sin(pi*$)/3"}, {t:1, value:1}` começa 1/3 do slide ACIMA (sin(π·0,5) = 1) e cai até o
repouso (sin(π) = 0); com `$` = progresso (o protótipo), começaria no lugar e faria um arco para cima.
Fora de `fmla`, `$` numa expressão = progresso `u`. Referência implementada: `keyframeValue`
(`@vnbobo/runtime`, `core/timeline.ts`), com teste dos dados do Bounce.

### 7.3 Typewriter (`iterate`, normativo)

- LETRA = grafema que não é espaço em branco, na ordem do texto, atravessando trechos e parágrafos
  (`\n`, `\t` não contam). PALAVRA = sequência máxima de não-espaços. ELEMENTO = o alvo inteiro.
  Implementação única: `iterationUnits`/`countIterationUnits` (o render divide o DOM e o runtime calcula
  os tempos com ela).
- **Desvio aceito** (decisão do fim da onda 1, Pedido 7 do T04): o PowerPoint conta CODE POINTS
  não-brancos (o seletor de variação U+FE0F de um emoji ocupa um intervalo invisível). Nos 6 jogos isso
  só muda 2 typewriters (salve.s456: 21 grafemas × 33 code points; ep2.s1714: 37 × 38), que aqui
  terminam até 300 ms antes — o efeito seguinte, com o atraso que o PowerPoint gravou, só espera mais
  (nada se sobrepõe nem é cortado). Dividir o DOM por code point quebraria o desenho do emoji, e o
  grafema é a unidade certa para o texto escrito no editor. Conferido nos dados: com code points, os
  676 efeitos "após o anterior" do Salve batem exatamente; com grafemas, 675.
- Início da parte i = início do efeito + i × intervalo (`backwards`: ordem inversa).
- Intervalo = `{ms}`, ou `fraction × D`, com D = duração natural do efeito = max(`delay + dur × repeat ×
  (autoReverse ? 2 : 1)`) dos comportamentos (`repeat` indefinido conta 1; `dur` indefinido conta 0;
  `effectNaturalDuration`). Ex.: 28 letras (5 espaços não contam), comportamentos de 250 ms, 10 % → a
  última letra começa em 675 ms e termina em **925 ms** — o `delay` que o PowerPoint grava no efeito
  seguinte.

### 7.4 Gatilhos, Morph

- Grupos `click` só disparam por passos do `afterMs` (§5.1); o toque não os dispara.
- Sequência interativa: o clique no gatilho NÃO chega ao slide (`cancelBubble`: não conta como "tocar
  em qualquer lugar" nem avança); o `on.click` do objeto, se houver, roda DEPOIS do passo da sequência;
  o importador descarta o `ppaction://media` redundante que o PowerPoint grava junto em mídias que são
  gatilho (`anim.triggerMediaDropped`). `restart`: `whenNotActive` (padrão: depois do último grupo,
  recomeça), `always`, `never`.
- Morph (`planMorph(from, to, visible)`): só objetos visíveis no estado efetivo; regras 0. mesmo
  ObjectId, 1. mesma identidade EFETIVA (`effectiveIdentity(a) === effectiveIdentity(b)`: a `identity`, senão a
  raiz da linhagem `aliases`, senão o ID — casa a cópia desvinculada com o original e com as outras cópias; o
  runtime ainda exige `identity` nos DOIS lados até a P01 trocar), 2. `!!nome`, 3. nome + conteúdo, 4. conteúdo; grupos casam como unidade no
  nível de cima (o conteúdo de um grupo é o dos filhos SEM a ordem de desenho — W6, `morphContentKey`); o resto faz
  fade.

### 7.5 Intensidade (`Effect.intensity`, F8 — S0 marco 1; runtime da F8.07, inerte até lá)

`intensity?: shake | flash | motion` marca o efeito para as preferências de acessibilidade do jogador: com
`PlayerPrefs.reduceShake` / `reduceFlashes` / `reduceMotion` ligada, o runtime PULA o efeito com a marca
correspondente (contador por tipo, para os testes) — o objeto fica no estado final do efeito, como se ele tivesse
terminado. Vale também nos modelos de efeito do layout (`LayoutEffect`). O gerador do roteiro (`@tremor`, F8.03a) e a
vitrine (F8.03d) marcam todo tremor, clarão e movimento que geram. Ausente = sempre executa (como antes; o
"Reduzir flashes" de antes continua trocando a transição `flash`). A vibração do aparelho (`PlayerPrefs.vibrate`)
acompanha os efeitos `shake` e nunca roda com `reduceShake`. Um player de antes da F8 executa (aviso de campo
desconhecido).

## 8. Ações

União discriminada por `do`. Todas aceitam `when?` (expressão) e `note?`.

| Grupo | Ações |
|---|---|
| navegação | `goto {slide}`, `next`, `prev`, `first`, `last`, `lastViewed`, `endShow`, `call {slide}`, `return {fallback?, else?}` (`else`: §8.3), `randomGoto {slides, weights?}` |
| mídia/áudio | `url {href}`, `media {target, op: play/pause/toggle/stop, fromMs?}`, `sound {asset?, volume?, stopAll?}`, `music {track \| null, fadeMs?, volume?, restart?}` |
| lógica | `setVar {name, op: set/add, value}`, `if {cond, then, else?}`, `giveItem {list, item, max?, onFull?}`, `removeItem {list, item}` |
| mundo | `show {targets}`, `hide {targets}`, `setText {target, text}`, `setImage {target, asset \| assetExpr}`, `setPos {target, x?, y?}` |
| sistema | `save {slot?, label?}` (F6: `label` = nome do local, §5.9.8), `load {slot? \| "latest"}`, `newGame {chapter?, confirm?}`, `startChapter {chapter, mode: start/continue/replay, at?, set?, until?}` (F8: `replay`, `at`, `set` — §4.2; `until`, `confirm`: §8.3), `pause`, `resume`, `menu {menu, confirm?}` (F8: + `quit`, `backlog` — abaixo), `wait {ms}`, `prompt {variable, …, then?}`, `message {text, style?, ms?}`, `checkpoint`, `retry`, `gameOver {slide?, offerRetry?}` |
| perfil | `completeChapter {chapter?}`, `setFlag {name, value}` (globais, sobrevivem a Novo Jogo) |
| scripts | `runScript {module, fn, args?}` (normativo na F6: `fn(api, ...args)`, espera a promessa, nunca navega — §5.9.8), `startModule {module, params?, onWin?, onLose?, outcomes?, checkpoint?}`, `challenge {title, module?, onWin, onLose, onSkip?, outcomes?, checkpoint?}` |
| não suportada | `unsupported {macro, reason, detail?}` — registrada e ignorada |

Alvos de mundo (`ObjectRef`): um `ObjectId` de **qualquer slide**, ou `{ "identity": "ep1:A12" }`.
O efeito persiste no **estado do mundo** e entra no save, com `WorldOverride.chapter` = capítulo em que a
mudança foi feita (ex.: `Assassinar` esconde um NPC em vários slides; rejogar o ep1 desfaz).

`gameOver`: com `slide`, vai a esse slide (que tem os próprios botões, sem autosave); sem `slide`, tela
nativa. `offerRetry` (mostrar "Tentar de novo") — padrão true SEM `slide`, false COM.

`menu` (F8 — S0 marco 1; F8.04): além de `pause`, `title`, `save`, `load`, `chapters`, `settings` e `inventory`,
**`backlog`** abre o Histórico de falas por cima do slide e volta ao MESMO slide (sobreposição, como `save`), e
**`quit`** sai do jogo pelo hospedeiro (`host.capabilities.quit` — o pacote Windows, rota `/__vnbobo/sair`); onde o
hospedeiro não sabe sair (site), o botão com `quit` SOME. Até a F8.04, os dois são registrados e ignorados pelo
runtime (o jogo não congela). Um player/editor de antes da F8 RECUSA o projeto (valor novo de enum: falha alta).
`startChapter { mode: replay, at?, set? }` (F8.09; §4.2): a revisita — até a F8.09, registrada e ignorada; antes da
F8, recusada. Integridade: `at` existe (referência pendurada = erro, como `goto`) e é do capítulo; `set` só com
variáveis declaradas e valores do tipo (`valueFitsVariableType`). Percursos: `at` é referência de slide
(`forEachReference`/`remapIds`, lugar `…>startChapter`); as CHAVES de `set` são nomes de variável de escrita
(`forEachExprSite`, lugar `…>startChapter.set` — renomear a variável troca a chave, `rewriteExprSites`).

### 8.1 Semântica de uma lista de ações (runtime, normativa)

1. Em ordem; `when` falso pula a ação.
2. **Pontos de suspensão** (`isSuspendingAction`): `wait`, `prompt`, `message` modal, `challenge`,
   `startModule`, `runScript`. A lista espera e continua. Toast não suspende.
3. **Navegação** (`NAVIGATION_ACTIONS`) nunca interrompe: vai para um ACUMULADOR e é executada quando a
   lista de **nível mais alto** termina — inclusive depois de suspensões (um `wait` NÃO dispara a
   navegação). Vale a ÚLTIMA (aviso no log). Listas aninhadas (`if`, `onFull`, `prompt.then`, resultados
   de desafio/módulo) usam o MESMO acumulador. (Igual ao VBA: o código depois do `GoToSlide` roda e o
   slide só troca quando a macro termina.)
4. Se o slide sair por outro motivo (toque, auto-avanço), o sinal aborta: as ações restantes são
   puladas e a navegação acumulada é DESCARTADA.
5. Falha (alvo inexistente, expressão inválida) → registrada e ignorada; a lista continua.
6. `unsupported` → ignorada.
7. `onExit` roda ANTES de o slide novo ser resolvido e montado (o mundo mudado vale para ele);
   navegação dentro dele é ignorada (log; o verificador avisa `flow.navInOnExit`).
8. Na sobreposição de pausa, uma navegação fecha a pausa e navega a partir do slide de baixo.

Ações que contêm listas (`if`, `giveItem.onFull`, `prompt.then`, `startModule`, `challenge` — inclusive
`outcomes`) são percorridas por `forEachAction`/`childActionLists` — use sempre esses helpers.

### 8.2 Histórico, visitados e pilha de chamadas

- **Histórico**: slides mostrados, o ATUAL por último (`HISTORY_LIMIT`). `lastViewed` vai para
  `history[-2]` e entra no histórico como qualquer navegação (repetir vai e volta, como no PowerPoint);
  `call`, `return`, `retry` e `load` também entram.
- **Visitados**: conjunto sem limite, separado do histórico (serve a `visited()`).
- **Pilha** (`CallFrame { returnTo, callee }`): `call` empilha; estouro de `CALL_STACK_LIMIT` descarta o
  quadro mais antigo (aviso); `return` desempilha e REENTRA em `returnTo` (onEnter e timeline
  recomeçam); pilha vazia → `fallback` (padrão `next`), resolvido como navegação normal a partir do
  slide. A pilha ATUAL não sobrevive a `newGame`, `startChapter` e `gameOver` (fica vazia) nem a `load`
  e `retry`, que a SUBSTITUEM pela do save / do checkpoint. Só `call`/`return` mexem nela; as outras
  navegações (inclusive as pedidas na pausa) a mantêm. O verificador avisa regiões chamadas que podem
  sair sem `return`.

### 8.3 Depois da F8 — campos dos pedidos PE25–PE37 (opcionais; 30/10/2026)

Todos OPCIONAIS e retrocompatíveis: ausentes = o comportamento de antes (nenhum projeto importado os grava). Um
consumidor de antes deles vê "campo desconhecido". Registro: `docs/CONTRATO_MUDANCAS.md`, "Depois da F8: pedidos das
telas desenhadas e do jogador (PE25–PE37)".

| Campo | Ausente = | Regra |
|---|---|---|
| `return.else: Action[]` (PE34) | o `fallback` | Com a pilha VAZIA, roda estas ações no lugar do `fallback` (a "reserva" de uma tela de consulta aberta sem `call`: ir ao título, a um índice). Com quadro na pilha, é ignorada. Percorrida como as outras listas aninhadas (`childActionLists` → `forEachReference`/`remapIds`, integridade) |
| `menu.confirm: boolean` (PE31) | sem pergunta | Só em `title`/`chapters` (nos outros menus é ignorado): antes de sair, o player pergunta (diálogo NATIVO no idioma do jogo, `GameUi.confirm` do runtime); Não = fica onde está (na pausa, ela continua aberta). Sem `GameUi.confirm` = sai sem perguntar |
| `newGame.confirm: boolean` (PE31) | sem pergunta | O mesmo, antes de começar um jogo novo ("Começar um jogo novo?") |
| `startChapter.until: 'section' | 'chapter'` (PE30) | `player.replayUntil`, senão o de antes | Só com `mode: 'replay'` (o validador recusa nos outros). O ALCANCE da revisita: ela termina — fazendo o mesmo que o `endShow` da revisita, devolver a partida a quem abriu — quando o jogo ENTRARIA num slide fora da seção do slide em que ela começou (`section`: `at`, senão `chapter.start`) ou fora do capítulo revisitado (`chapter`: o encadeamento do fim do capítulo, um `goto`/`call` para outro capítulo). A sobreposição de pausa (`pauseSlide`) não é entrada. Sem alcance: segue até um fim que volta ao título (F8.09) |
| `player.replayUntil: 'section' | 'chapter'` (PE30) | o de antes (F8.09) | O alcance PADRÃO das revisitas que não dizem o seu: `startChapter replay` sem `until` e o "Revisitar" da lista NATIVA de Capítulos |
| `ChoiceMenu.align: 'top' | 'center' | 'bottom'` (PE33) | `center` | Onde as opções VISÍVEIS se empilham no player quando alguma está escondida pela condição (o reempilhamento do PE23): a partir do alto da pilha inteira, centradas onde ela estava, ou encostadas no pé dela |
| `TextBody.readingScale: boolean` (PE32) | tamanho fixo | O texto de um objeto de cena segue o TAMANHO DO TEXTO do jogador (`PlayerPrefs.textScale`) como a fala: com escala ≠ 1 o render aumenta a letra e reajusta (encolhe até caber no retângulo de texto, sem transbordar). Só texto horizontal |
| `LayoutSlot.fit: 'contain' | 'cover'` (PE29) | esticar | Só na vaga `portrait` (nas outras: aviso da integridade, ignorado). O resolvedor encaixa a imagem do retrato na caixa do objeto SEM distorcer, gravando `ImageRef.crop` (`portraitFitCrop`): `contain` = inteira e centrada (recorte negativo, sobra transparente); `cover` = cobre a caixa, o recorte centrado no foco e preso às bordas. Precisa de `AssetEntry.w/h` (`ResolveContext.assets` — o `Project` serve, como o runtime passa); sem as dimensões, estica como antes. Forma com preenchimento de imagem: o preenchimento vira `stretch` com o recorte |
| `AssetEntry.focus: { x, y }` (PE29) | o centro | O ponto de interesse da imagem (o rosto), frações 0..1 da largura e da altura a partir do canto de cima à esquerda; o `cover` centra o recorte nele |

**Integridade (PE35):** `Chapter.pauseSlide` num slide de OUTRO capítulo só é aviso quando esse capítulo NÃO é
`launcher` (a pausa desenhada comum, num capítulo de menu, vale para vários capítulos sem aviso). Antes, todo
`pauseSlide` de outro capítulo era aviso.

Sem campo novo (o formato já tinha): a gravação/carga rápida é `save { slot: "quick" }`/`load { slot: "quick" }`
(PE31); fechar a pausa desenhada é `resume` (PE28); o passo que só sai pelos botões é `advance { onClick: false }`
sem `tapAnywhere` nem `afterMs` (PE26); o título desenhado e o ▶ do silêncio são `Project.titleSlide` e
`player.idleHintMs` (PE27); chamar/voltar são `call`/`return` (PE34).

### 8.4 Depois da F8 — campos e regras dos pedidos PE38–PE42 (opcionais; 30/10/2026)

Todos OPCIONAIS e retrocompatíveis; nenhum projeto importado os grava. Registro: `docs/CONTRATO_MUDANCAS.md`, "Pedidos
da adoção da v0.6 (PE38–PE42)".

| Campo / regra | Ausente = | Regra |
|---|---|---|
| `Chapter.saveable: boolean` (PE40) | `isChapterSaveable` | O jogo GRAVA com o jogo neste capítulo? `false` = nada é gravado (save manual, rápido, ação `save` com slot; recusa com o evento `saveRefused` `reason: 'place'`) e um save que caiu aqui não é alvo do Continuar. **Padrão** (`isChapterSaveable`): um `launcher` num projeto com `Project.titleSlide` (as telas de menu de um jogo com título desenhado) NÃO grava; todo o resto grava (como antes — nenhum importado tem `titleSlide`). `true` num `launcher` = grava. O `titleSlide` nunca grava (PE36) |
| lugar de save (`isSaveablePlace`, PE40) | — | Um lugar (slide + capítulo de um save, ou do jogo agora — com a pausa aberta, o slide de BAIXO) é de save quando não é o `titleSlide` e o capítulo grava. A MESMA regra para gravar e para o Continuar/`load latest`/`hasSave()` IGNORAREM um save antigo que caiu num lugar que não grava (o save continua na lista de slots e pode ser carregado por escolha explícita do jogador). Save sem `chapterId` = o capítulo que contém o slide |
| `Interactions.confirm: 'title' | 'chapters' | 'newGame'` (PE38) | sem pergunta | Antes de rodar `on.click`, o jogo pergunta (diálogo NATIVO do player, `GameUi.confirm` com este tipo — o texto é o do tipo); Não = o clique não faz nada; Sim = `click` inteiro. Sem `GameUi.confirm` = segue sem perguntar. Para o botão que leva a um começo de jogo (ou ao título) por OUTRA cena. Não combinar com a `confirm` de uma ação da lista (seriam duas perguntas) |
| função `replaying()` (PE41) | — | Contexto `game` (e `trigger`), sem argumentos: uma REVISITA (`startChapter` `mode: 'replay'`) está rodando. Não vale em `unlockWhen` (`profile`) |

**Regras do runtime sem campo (normativas):**

- **PE41 — a revisita não conclui capítulo no perfil.** Com uma revisita rodando, `completeChapter` NÃO escreve no
  perfil (`completedChapters` e a versão do perfil iguais; registro `info`); o resto do que ele faz no jogo (o
  encadeamento do fim do capítulo) segue igual. Fora da revisita: como antes.
- **PE42 — o título é a raiz.** Entrar no `Project.titleSlide` por qualquer via que NÃO seja `call` nem `return` (o
  começo pelo título — "Sair para o título", `menu: title` —, `goto`, `endShow`…) deixa `callStack` VAZIA. O
  `return` ao título mantém os quadros de baixo (história `call` título `call` tela `return` = o quadro da história
  continua; o Voltar de uma tela chamada pelo título já chega com a pilha vazia). Projeto sem `titleSlide`: §8.2
  como antes.

## 9. Linguagem de expressões

Pequena, segura (sem `eval`), determinística. Usada em `when`, `cond`, `setVar.value`, `visibleWhen`,
`enabledWhen`, `unlockWhen`, templates de texto e fórmulas de animação. Implementação: `packages/format/src/expr/`.

```ebnf
expr     := ternary
ternary  := or ( "?" expr ":" expr )?
or       := and ( ("||" | "or") and )*
and      := not ( ("&&" | "and") not )*
not      := ("!" | "not") not | cmp
cmp      := add ( ("==" | "!=" | "<" | "<=" | ">" | ">=") add )?      (não associativo)
add      := mul ( ("+" | "-") mul )*
mul      := unary ( ("*" | "/" | "%") unary )*
unary    := ("-" | "+") unary | pow
pow      := primary ( "^" unary )?                                    (associativo à direita)
primary  := NUMBER | STRING | "true" | "false" | "null"
          | "[" ( expr ( "," expr )* )? "]"
          | IDENT ( "(" ( expr ( "," expr )* )? ")" )?
          | "(" expr ")"
NUMBER   := dígitos com ponto e expoente opcionais; ".3" é válido
IDENT    := "#"? [A-Za-z_][A-Za-z0-9_]*  |  "$"     (o parser descarta o "#"; "$": §7.2)
STRING   := '"' … '"' | "'" … "'"   (escapes \\ \" \' \n \t)
```

- **`#` nas fórmulas de animação** (contexto `anim`; emenda do fim da onda 1): `#ppt_x/y/w/h` =
  geometria BASE do alvo; `ppt_x/y/w/h` SEM `#` = valor ATUAL do atributo no próprio canal (o de baixo no
  sanduíche de animações), e a base nos outros canais (`ppt_y+ppt_h` numa animação de `ppt_y` = atual +
  altura base). O PowerPoint só grava `ppt_*` sem `#` nas SAÍDAS (194 efeitos nos jogos), que partem de
  onde o objeto está — a saída Bounce (`ppt_y` → `ppt_y-0.111` → `ppt_y`) quica a partir do chão. Como o
  parser descarta o `#`, quem avalia (núcleo do runtime) distingue as formas no texto antes de compilar.
  Nos outros contextos o `#` não muda nada.

- Tipos: número, texto, booleano, `null`, lista. Sem coerção implícita (exceto `+` com texto = concatenação).
- Falsos: `false`, `null`, `0`, `NaN`, `""`, `[]`.
- Funções embutidas: `abs ceil floor round trunc sign sqrt exp ln log10 sin cos tan asin acos atan
  atan2 sinh cosh tanh deg rad min max clamp rand int num str bool len lower upper trim contains
  startsWith endsWith has count indexOf at left slice join` (aridades em `BUILTIN_ARITY`). Constantes `pi`, `e`.
- `left(x, n)` e `slice(x, início, fim?)` (F7, W15 — pedido 3 da L07: o ⌫ de um dígito do Teclado de senha,
  `left(v, len(v) - 1)`): texto (as mesmas unidades do `len`, UTF-16) ou lista (os itens). `left`: os `n` primeiros
  (`n ≤ 0` = vazio; maior que o tamanho = tudo); `slice`: como o `slice` do JavaScript (negativos contam do fim; sem
  `fim` = até o fim). Frações truncadas; outro tipo = erro de avaliação. Valem em todo contexto (são embutidas, puras).
  Um player/editor de antes da W15 RECUSA o projeto que as usa (função desconhecida no `checkExpr`) — falha alta, não
  calada.
- `join(lista, separador)` (F8 — S0 marco 1; o `@quadro` do roteiro: "Conchas: {join(conchas, \", \")}"): os itens da
  lista como TEXTO (`str` de cada um), separados por `separador` (texto); lista vazia = `""`. Primeiro argumento que não
  é lista ou separador que não é texto = erro de avaliação. Pura, vale em todo contexto. Antes da F8: recusada.
- `rand(x)` = real em [0, x) (como no PowerPoint); `rand(a, b)` = inteiro **uniforme** em [a, b]
  (corrige o `RandomInt` do VBA). A aleatoriedade vem do RNG com semente do runtime.
- **Funções do jogo** (`GAME_FUNCTIONS`, implementadas pelo runtime) e **contextos**:

| Função | Contextos | Significado |
|---|---|---|
| `visited(slide)` | game | slide visitado nesta partida (conjunto sem limite) |
| `table(id, chave, campo)` | game | campo de uma linha de tabela (`null` se não existir) |
| `chapter()`, `slide()` | game | capítulo / slide atual |
| `visible(ref)` | game | visibilidade efetiva: mundo (ObjectId > identidade); sem estado, a base do objeto se estiver no slide atual, senão `true` (o verificador avisa `expr.crossSlideBase`) — vira o `ChecarSeMorreu` |
| `textOf(ref)` | game | texto efetivo: mundo; sem estado, o do objeto no slide atual, senão `""` |
| `completed(capítulo)` | game, profile | capítulo concluído (perfil) |
| `flag(nome)` | game, profile | flag global do perfil (`null` se não existir) |
| `slideTime()` | game (F6) | ms desde o fim da transição de entrada do slide, no relógio do jogo (0 na transição; a pausa congela) — fora do `trigger`; guarda da F6 (§5.9.8–§5.9.9) |
| `here(slide)` | game, trigger (F8) | o slide foi visitado NESTA PASSAGEM pela seção atual (§10.5): `visits[slide] > 0` e o slide é da seção; fora dela = `false` (o verificador avisa — F8.16). Runtime da F8.14; até lá, stub `false` |
| `times(slide)` | game, trigger (F8) | quantas vezes o jogo ENTROU no slide nesta passagem (0 fora da seção). F8.14; stub `0` |
| `chosen(slide)` | game, trigger (F8) | o `ObjectId` do item de `choices` escolhido por último no menu daquele slide nesta passagem, ou `null`. F8.14; stub `null` |
| `hasSave()` | game, profile (F8) | há algum save (manual, `quick` ou automático) — o Continuar do título desenhado (`enabledWhen`). Síncrono, sobre o índice de saves (F8.06) que chega pelo provedor `saves` do runtime; F8.04; sem provedor = `false` |
| `replaying()` | game (depois da F8, PE41) | uma revisita (`startChapter` `mode: 'replay'`) está rodando — o roteiro decide o que mostrar/fazer numa revisita (§8.4). Sem provedor = `false` |

  Contexto `game`: condições/valores/templates do jogo; `trigger` (F6): `Watch.when`, `Slide.showWhen`,
  `Advance.when` e `Section.conditional` — o `game` SEM `slideTime()` nem `rand()` ("use um temporizador", §5.9.8);
  `profile`: `unlockWhen` (tela de título, sem
  jogo carregado; sem variáveis); `anim`: fórmulas de animação (só embutidas). **O validador recusa**
  função desconhecida no contexto ou com aridade errada (`checkExpr`). F8: `here`/`times`/`chosen` mudam só por
  ENTRADA de slide e escolha (valem no `trigger`); `hasSave()` vale também no `profile` (o título desenhado e o
  `unlockWhen`). O `visited()` de sempre NÃO muda (as funções da passagem são outras — decisão menor 6). Um
  player/editor de antes da F8 RECUSA o projeto que as usa (função desconhecida).
- Templates de texto (`TemplateString`): `"{money} C"`; `{{` e `}}` são chaves literais.
- Limites: 4000 caracteres, profundidade 64.

## 10. Save e perfil do jogador

```jsonc
{
  "formatVersion": 1, "projectId": "subteste", "gameVersion": "1.0.0", "contentVersion": 3,
  "slotId": "auto:ep2", "timestamp": "2026-10-12T03:00:00.000Z",
  "slideId": "ep2.s2300", "chapterId": "ep2", "onEnterApplied": false,
  "vars": { "Dinheiro": 250, "cards": ["CartaA", "CartaB"] },
  "world": { "objects": { "ep1.s175/12": { "visible": false, "chapter": "ep1" } },
             "identities": { "ep1:A12": { "visible": false, "chapter": "ep1" } } },
  "callStack": [{ "returnTo": "ep2.s2290", "callee": "ep2.s2299" }],
  "history": ["ep2.s2298", "ep2.s2300"], "visited": ["…"], "returnTo": "menu.s257",
  "bgm": { "track": "TemaDoMenu" }, "playtimeMs": 3600000,
  "rng": "1a2b3c4d-…", "checkpoint": { /* para retry, com bgm */ }, "label": "Ch 2 - Parte 3",
  "thumb": "9c1e04d2a3f9c2e1",                                         // F8 (F8.06): miniatura sem captura
  "passage": { "section": "ep2/main", "visits": { "ep2.s2300": 2 }, "chosen": { "ep2.s2299": "ep2.s2299/4" } }  // F8 (F8.14)
}
```

F8 (S0 marco 1), opcionais e sem versão nova: **`thumb`** (F8.06) = o asset da imagem representativa do momento (a
tela cheia visível, senão o fundo) — o player mostra a variante pequena de `BuildManifest.thumbs` e confere o asset
ao mostrar (sumiu = sem miniatura); **`passage`** (F8.14) = a passagem atual (§10.5), também em cada quadro da pilha
(`CallFrame.passage`: a do CHAMADOR, devolvida pelo `return`) e no checkpoint (`CheckpointData.passage`: o `retry`
com checkpoint a restaura). Um save de antes (sem os campos) carrega igual: sem miniatura, passagem nova.

### 10.1 Instantâneo de entrada e autosave

- Ao ENTRAR num slide, o runtime guarda o estado ANTES do `onEnter` (`GameState.entry`).
- O **autosave** grava esse instantâneo (`onEnterApplied: false`) no slot `auto:<capítulo>`: carregar roda
  o `onEnter` UMA vez (quem dá item ou soma variável na entrada não duplica).
- Um **save manual** (inclusive de dentro da pausa) grava o estado atual com `onEnterApplied: true`:
  carregar NÃO roda o `onEnter` (módulo, desafio e timeline recomeçam).
- Elegibilidade (`isAutosaveEligible`): nunca em slides `system`/`minigame`, capítulos `launcher`,
  entradas via `gameOver`/`retry`/`load`, nem na sobreposição de pausa. Logo "Continuar", `load latest`
  e `retry` nunca caem num game over ou menu.
- **Depois de CARREGAR** (F7, W15 — pedido 6 da L11; normativo para o runtime): a entrada por um save carregado
  (Carregar, Continuar, `load`, `retry` sem checkpoint — não o "voltar fala" da F5) continua fora do autosave COMUM,
  mas o `auto:<capítulo>` passa a ser o PONTO CARREGADO, gravado NA HORA (sem a espera entre autosaves), quando o
  slide seria elegível por tipo (nunca `system`/`minigame`/`launcher`): save de entrada carregado = instantâneo de
  entrada (`onEnterApplied: false`); manual = o estado como carregado (`onEnterApplied: true`); o `label` do save vai
  junto. Sem isso, quem carregava um slot e recarregava a página logo depois tinha o "Continuar" no automático de
  ANTES do Carregar (medido pela L11). O formato do save não muda.
- **Quando o autosave é gravado** (W17, AMIGO-01; normativo para o runtime): o instantâneo continua sendo o de
  ENTRADA, mas é GRAVADO quando a entrada ASSENTA — o `onEnter` e as Regras da entrada terminaram sem sair do
  slide; a entrada que navega pelo `onEnter` não vira autosave. Uma cadeia de entradas que não assentam e chega a
  uma DERROTA (slide `system`, `gameOver` com ou sem slide) desfaz o `checkpoint` marcado na cadeia (volta o de
  quando o jogo saiu do último slide que assentou). Assim "Tentar de novo", "O último save" e "Continuar" voltam a
  um ponto JOGÁVEL antes da decisão — antes, a derrota decidida no "Ao entrar" (receita do `COMO_USAR` §7.1)
  prendia o jogador na tela de derrota. O formato do save não muda.

### 10.2 Slots, Continuar, retry

- Slots: `1`..`99` (F8 — eram `1`..`9`; sem zero à esquerda; o player mostra `player.saveSlots`, padrão 3, em páginas — F8.06),
  `quick`, `auto`, `auto:<capítulo>`. `SaveSlotInfo.chapterId`. Um player de antes da F8 ignora os slots `10`..`99`.
- `load latest` / Continuar = o mais recente entre manuais, `quick` e `auto:*` (o `auto:<capítulo>` sai quando o
  `endShow` do fim do capítulo volta à tela de título — §5.2, W19);
  `SaveStore.latest({ chapter })` = o mais recente daquele capítulo (`startChapter continue`).
- `retry`: último checkpoint (os implícitos de módulo/desafio inclusive, com a música); sem checkpoint,
  `load latest`; sem save, início do capítulo.
- Código de save: `NV1.` + base64url(deflate(JSON)). `decodeSaveCode(código, projectId)` recusa save de
  outro jogo (todos os jogos em `<usuário>.github.io` dividem a origem).

### 10.3 Perfil do jogador (`PlayerProfile`)

Estado persistente FORA dos slots, um por projeto, com versão e migrações próprias
(`PROFILE_FORMAT_VERSION`, `PROFILE_MIGRATIONS`, `migratePlayerProfile`, `validatePlayerProfile`):
`{ formatVersion, projectId, prefs, flags, completedChapters, seen }`. `prefs` = preferências do
JOGADOR (velocidade do typewriter, volumes, reduzir flashes, "pular minigames" `storyMode`, escala do
texto, opções por módulo — variante `original`, frequência de encontros; F5, opcionais: `autoDelayMs` e
`autoPerLetterMs` do Auto, `skipUnread` = "pular tudo", padrão só o lido). `seen` (slides lidos, para
"pular só o lido") é global e mora aqui, não no save. Sobrevive a Novo Jogo. `SaveStore.profile()` /
`saveProfile()`. `unlockWhen` é avaliado contra ele.

F8 (S0 marco 1), opcionais: `prefs.boxOpacity` (0..1, nunca abaixo de `player.minBoxOpacity`), `highContrast`,
`fullscreen` (gravada; reaplicada no 1º gesto), `reduceMotion`, `reduceShake`, `vibrate` (desligada por padrão) —
F8.07 (§7.5); `prefs.contentWarnings` (ausente = `true`: mostrar os avisos de conteúdo — F8.15; é PREFERÊNCIA, não
flag, porque as flags dividem o espaço de nomes com as opções do jogo, §4.4); `warningsSeen` (capítulos cujo aviso de
conteúdo já foi visto, sem repetição — F8.15). As opções do jogo (`player.options`) são FLAGS do perfil (`flags[id]`).

### 10.4 Mudanças de formato × mudanças de CONTEÚDO

- Mudou a ESTRUTURA do save? `SAVE_FORMAT_VERSION + 1` e uma `SaveMigration`. Saves antigos são
  migrados na leitura, nunca descartados.
- Mudou o CONTEÚDO do jogo (slide apagado/fundido no editor, variável renomeada, nome de carta
  corrigido, minigame portado)? `restoreSave` aplica, nesta ordem: `Project.redirects` (slide, pilha,
  histórico, visitados, `returnTo`, checkpoint, chaves do mundo) → `VariableDef.aliases` →
  `Project.saveFixups` com `before > save.contentVersion` (`renameValue` numa lista, `setVar`) →
  descarta variáveis inexistentes e dá `initial` às novas; o valor salvo vai para o TIPO declarado hoje
  (converte o que tem sentido — `"30"` → 30, vírgula decimal, 30 → `"30"`, `"sim"` → verdadeiro, lista →
  texto —; senão `initial`, com nota; também no checkpoint e na troca de versão no meio da partida) → filtra
  pilha/histórico/visitados/checkpoint sem os slides que não existem mais; o histórico fica sem a MESMA
  entrada repetida em seguida e os visitados sem duplicata → slide inexistente vai ao ÚLTIMO slide do
  histórico (do mesmo capítulo) que ainda existe; sem nenhum, ao início do capítulo (com nota; o jogo avisa
  o jogador e o automático fica no ponto novo). W17: J01, codigo-03, codigo-07 (antes o slide inexistente ia
  sempre ao início do capítulo e o automático apagava o progresso; o valor de tipo velho quebrava somas e
  comparações para sempre; o "Voltar ao último slide visto" ficava preso no próprio slide).
- `visited("<slide>")` procura o ID nos visitados COMO ESTÁ (não segue `redirects`): a condição que cita um slide
  que não existe é sempre falsa — o editor leva a condição ao destino dos saves quando o slide é excluído, e o
  verificador acusa a escrita à mão (`expr.unknownRef`; W17, codigo-01). Variável gravada por SCRIPT
  (`ctx.vars.set`) que não está declarada some ao carregar (o `restoreSave` a descarta, como as inexistentes): o runtime avisa
  no registro e o verificador acusa (`script.varUndeclared`; W17, codigo-06).

### 10.5 Passagem (`PassageState`, F8 — S0 marco 1; runtime da F8.14; normativo — F8_DESENHO §2)

`visited()` vale para a PARTIDA inteira: um menu que volta a si mesmo, um minijogo curto ou um eco "você fez X" mentem
quando a cena é rejogada na mesma partida. A **passagem** é o estado "desta vez" por uma seção:
`{ section: "<capítulo>/<seção>", visits: { slide: entradas ≥ 1 }, chosen: { slide: item } }` (`passageSectionKey`).
- **Começa** passagem nova numa seção S quando o jogo ENTRA num slide de S vindo de FORA de S — por navegação (`goto`,
  `next`, `prev`, `first`, `last`, `randomGoto`, `lastViewed`, `endShow`), pelo `call` (no chamado),
  `startChapter` (todos os modos), `newGame` — e quando um save sem `passage` é carregado.
  Não começa: navegar DENTRO de S (o laço do menu), a sobreposição de pausa e o `return` (volta à passagem guardada
  em `CallFrame.passage`). `load` e `retry` com checkpoint restauram a passagem gravada; `retry` SEM checkpoint =
  carregar o save mais recente (restaura a passagem dele; sem save, começa — F8.14); o "voltar fala" restaura o
  instantâneo inteiro (a passagem vai junto).
- Toda ENTRADA num slide soma 1 em `visits[slide]` (inclusive a reentrada por salto); ativar um item de `choices`
  grava `chosen[slide] = item` (o último vence). Ao começar a passagem de S: `visits` e `chosen` vazios e as
  variáveis `scope: section` de S voltam ao `initial` (§4.2).
- Funções: `here`, `times`, `chosen` (§9). `visibleWhen`/`enabledWhen` são reavaliados a CADA exibição do slide
  (chegada sequencial, salto, `return`, depois de carregar e de fechar a pausa).

## 11. Importação: perfis de regras, patches e relatório

### 11.1 Perfil de regras (`MacroRuleProfile`, DADOS)

```json
{ "id": "dlg-num", "macro": "PassarDlg", "match": { "source": "parentName", "pattern": "^(\\d+)$" },
  "actions": [{ "do": "goto", "slide": "$slide(1)" }], "category": "nav", "advance": true }
```

- `macros[]`: a primeira regra que casar vence (nome sem módulo, `module?`, `trigger?`, `chapters?`,
  `match {source: shapeName/parentName/shapeText, pattern}`). `handler?` chama um tratador embutido do
  importador quando o template não basta (ex. `assassinar`, que usa `ImportContext.defer` para editar
  outros slides). `advance: true` = botão de AVANÇO de fala: o slide vira `tapAnywhere` com
  `tapActions` = as ações, e o objeto ganha `ui` + tag `advance-button`. Regras `category: 'system'`
  marcam o objeto `ui`.
- `shapes[]`: convenções por nome (Salve), marcadores (SUB) e lixo técnico. Aplicadas em ordem; em
  `slideInput`, chave posterior sobrescreve anterior. Efeitos: `remove`, `slideKind`, `slideTags`,
  `slideInput`, `slideOnEnter`, `slideAdvance`, `slideModule`, `slideChallenge`, `slideChoices` (monta
  `Slide.choices` com os objetos de tag `choice`, em ordem visual), `objectClick`, `objectEnabledWhen`,
  `objectTags`, `objectUi`, `objectHidden` (overlays/clones deixados visíveis no arquivo), `objectIdentity`
  (template, ex. `$chapter:$shapeName`), `toVariable`.
- `variables[]`: variáveis que os templates usam (ex. `Alt`).
- `params` com consumidor definido: `pauseSlideByChapter` (→ `Chapter.pauseSlide`),
  `gameOverSlideByChapter` (→ `kind: system`), `chapterKind` (ex. `{ "menu": "launcher" }`), `onEnd`
  (`{ "<capítulo>" | "*": "endShow" | "loop" }`).
- Placeholders: `$1..$9`; `$slide(N)` com N = `1..9` (captura), `#123` (literal), `+1`/`-1` (relativo)
  ou `text:Nome`; `$text(Nome)`; `$shapeName`, `$parentName`, `$slideId`, `$objectId`, `$chapter`;
  `$num(...)` vira número. Não resolveu → `unsupported` + `UnresolvedRef`.
- Perfis embutidos (sementes): `packages/importer/src/profiles/{subteste,salve,generic}.json`.
- **Regra de UM jogo num perfil compartilhado** (W19, PPTX-09/13 e a correção final): `MacroRule.projects` /
  `ShapeRule.projects` (e `projects` em `params.slides[<capítulo>][<n>]`) — lista de IDs de projeto em que a regra
  vale. O jogo é reconhecido pela **marca do arquivo** quando o perfil declara uma (`params.projectMarks.<id>.vba`:
  procedimentos do VBA que só aquele jogo tem — o `generic` declara a do JANTAR, `Slide215.Save`/`Continuar`/
  `NovoJogo`); com marca, TODOS os procedimentos têm de estar no VBA do arquivo e o ID da importação NÃO conta. Sem
  marca, vale o `ImportSettings.projectId`. O ID sozinho não serve quando o editor o tira do nome do arquivo
  (ex. "jantar-versao-final"); o capítulo sozinho também não (o editor dá `cap1` a todo 1º capítulo). Os papéis de fala
  (`params.textRoles.rules[].projects`) ainda vão pelo ID (pedido para a próxima onda).

`$slide(N)` usa a numeração do VBA: posição 1-based **contando ocultos**, no arquivo daquele capítulo.

### 11.2 Patches (`PatchFile`)

```json
{ "id": "corrige-821", "description": "link morto 821→822",
  "target": { "kind": "object", "id": "ep1.s2104/7" }, "sourceHash": "0123456789abcdef",
  "ops": [{ "op": "test", "path": "/on/click/0/do", "value": "goto" },
          { "op": "set", "path": "/on/click/0/slide", "value": "ep1.s2105" }] }
```

- Alvo por **ID estável**: `{kind:'project'}`, `{kind:'table', id}`, `{kind:'slide'|'object', id}` (tabelas,
  configuração de módulos e o `project.json` também são corrigíveis).
- `sourceHash` = FNV-1a 64 do XML CANÔNICO de origem (`xmlHash` da subárvore do shape ou da parte do
  slide; bytes da tabela): mudou → o ORIGINAL mudou → `patch.targetLost`, não aplica. `hash` (do JSON
  convertido) só avisa `patch.convertedChanged` — melhorar o importador não invalida as correções.
- Operações: `test` (RFC 6902), `set`, `remove`, `append`, `insert` (antes do índice final). `set`/
  `remove`/`insert` que passam por ÍNDICE de lista exigem um `test` anterior que fixe esse índice (senão
  o validador recusa); `test` falho → `patch.testFailed`, o patch inteiro não é aplicado.
- Ordem: depois das regras do perfil e dos passos de projeto, antes da validação.

### 11.3 Relatório (`ImportReport`)

Avisos com **código** do catálogo `WARNING_CODES` (severidade padrão + descrição pt-BR), macros
(resolvidas × pendentes × inexistentes no VBA), referências não resolvidas, fontes, peso, VBA
extraído, patches, a data da importação (`generatedAt`) e os resumos de fidelidade (`FidelitySummary`)
e fluxo (`FlowSummary`). Código novo de aviso? Adicione em `WARNING_CODES` (format) — todos os pacotes
usam o mesmo catálogo. Os avisos de `checkProjectIntegrity` entram no relatório com o código
`project.integrity`; `MacroUsage.byRule` separa, na mesma macro, os usos resolvidos por cada regra. W19
(fechamento): `action.approx` (aviso) = link convertido EM PARTE (Zoom com "Voltar ao Zoom" cujo último slide avança
sozinho ou não tem avanço genérico; apresentação personalizada fora de sequência, que vai ao 1º slide dela) — antes
saía como `project.integrity`. O objeto que cita um asset que o navegador não mostra/toca (`kind: 'other'`) não é
mais aviso da integridade: é o `asset.unsupportedFormat` do verificador (a importação avisa no objeto com
`media.unsupportedFormat`/`image.vector`). Os
achados do VERIFICADOR de fluxo têm catálogo próprio (`VERIFY_CODES` de `@vnbobo/verify`) e vão em
`ImportReport.flow`/no relatório da CLI, não em `warnings`.

## 12. Build publicado (`BuildManifest`)

```
local/dist/<id>/
  index.html, assets/…, manifest.webmanifest, sw.js   ← player (Vite + PWA), igual para todos os jogos
  game/project.json      game/build.json (BuildManifest)      game/retained.json (F7: pedaços retidos)
  game/chapters/<cap>/<seção>.<n>.<hash8>.json   ← pedaços de chunkSlides slides (F7: hash do conteúdo no nome)
  game/data/<tabela>.json   game/scripts/<módulo>.js
  game/media/<arquivo>   game/fonts/fonts.css + *.woff2 (só fontes livres)
  game/cover.<hash>.jpg   ← capa da prévia de link (Open Graph; fora do BuildManifest)
```

`BuildManifest`: `images` (chave `imageVariantKey` → arquivo), `media` (AssetId → arquivo), `fontsCss`,
`sections` (`"<cap>/<seção>"` → lista de pedaços), `chunkSlides` (padrão `SECTION_CHUNK_SLIDES` = 50;
o pedaço de um slide = posição em `Section.slides` ÷ `chunkSlides` — `sectionChunkIndex`; cada pedaço é um
`SectionFile` só com os slides dele; nome `<seção>.<n>.<hash8>.json` desde a F7 — B1: `hash8` = 8 hex do sha256 do
JSON publicado do pedaço; antes, `<seção>.<n>.json`, e o player aceita os dois porque nunca monta o nome), `tables`,
`scripts?`, `totalBytes` e — F7, W15 (G4), aditivo e opcional — **`projectSha256`**: SHA-256 (64 hex minúsculos)
dos BYTES de `game/project.json` como o build os gravou (UTF-8, sem BOM). Caminhos relativos a `game/`. F8 (S0 marco
1), aditivos e opcionais: **`thumbs`** (F8.06) = `AssetId` → a VARIANTE PEQUENA (~320 px de largura, WebP, ≤ 30 KB)
de cada imagem que pode ser miniatura de save (`SaveData.thumb`; todo arquivo citado existe no site; ausente = slot
sem miniatura) e **`engine`** (F8.01) = `{ version, commit?, dirty? }`: com que engine o site foi gerado (versão do
pacote; com git, o commit — 40 hex minúsculos — e se a árvore estava suja; nenhum caminho).
- **Pacotes de mídia** (depois da F8, PE43 — aditivos e opcionais): `BuildManifest.packs` = caminho do pacote (relativo a
  `game/`, em `media/packs/` — `MEDIA_PACK_DIR`) → `{ bytes, sha256 }`, e `BuiltFile.pack = { file, offset }` num arquivo
  que mora DENTRO de um pacote: os bytes `[offset, offset + bytes)` do pacote são EXATAMENTE os do arquivo solto (a
  concatenação crua, sem cabeçalho nem recompressão); com `pack`, o `file` é só o nome LÓGICO (não existe no site). A
  URL de rede de qualquer `BuiltFile` é `builtFileFetchPath`; as regras cruzadas (pacote citado existe, cabe, sem
  sobreposição, a soma = `bytes`) são `mediaPackIssues`. Só o pacote do itch.io grava pacotes (limite de 1.000
  arquivos, `packMedia: 'auto'`): só as imagens citadas pelos SLIDES e menores que 1 MB vão para pacotes (ordem do 1º
  uso, ~512 KB cada, um pacote nunca mistura capítulos); ficam SOLTOS áudio, vídeo, fontes, miniaturas (`thumbs` — o
  `thumbUrl` é síncrono e fora dos slides) e toda imagem citada fora dos slides (tema, tabelas, parâmetros de módulo).
  Se algum slide troca imagem por EXPRESSÃO, nenhuma imagem é agrupada (o player não saberia de antemão o que buscar) e
  a recusa do limite cita o slide. O player com pacotes resolve as imagens por `blob:` (`AssetResolver.prepare` antes
  de montar); o pacote vai inteiro para o cache `novelo-game-media` do service worker. Site sem os campos = igual a
  antes. **PE47–PE50 (aditivo e opcional):** `MediaPackInfo.sections` = as seções (`"<cap>/<seção>"`, chaves de
  `sections`) cujos slides RESOLVIDOS citam arquivos do pacote, na ordem do projeto, sem repetir (índice para baixar
  por capítulo/seção e para a memória do leitor; o leitor de antes o ignora; ausente = desconhecido); a regra cruzada
  (seção existe, sem repetir) entra em `mediaPackIssues` e o atalho é `mediaPacksForSections`. A partir do PE48 a conta
  do que vai para pacote é a do slide RESOLVIDO (as poses de personagem — `characters[].sprites`/`icon` — e os objetos
  de layout entram, porque o runtime as prepara antes de montar); do PE49, os pacotes seguem a ordem de uso POR
  CAPÍTULO e uma imagem usada por mais de um capítulo vai para um pacote do conjunto exato de capítulos que a usa (um
  conjunto com UM arquivo só fica solto, motivo `compartilhada`; acima do limite de arquivos esses conjuntos voltam
  ao pacote do 1º capítulo que os usa, do menor para o maior, e o resumo do export diz quantos); dentro do capítulo, a
  imagem REUSADA depois de mais de `PACK_REUSE_GAP_SLIDES` (4) slides sem ela vai para os pacotes de reuso do
  capítulo (assim o slide que junta imagens de muitos slides pede poucos pacotes). O resumo do export lista as imagens
  soltas por motivo (`formato`, `grande`, `expressao`, `tema`, `tabela`, `script`, `parametro`,
  `nao-resolvido`, `compartilhada`, `fora-dos-slides`). A marca do leitor continua `vnbobo-media-packs/1` (nada disso muda como se lê um pacote).
  **PE53 (sem campo novo):** a conta de imagens de um slide é UMA, `playAssetIds(resolvido, projeto)` — `shown` =
  `collectAssetIds` do slide resolvido + o retrato de cada fala visível (`ResolvedLine.portrait`: a pose de
  `line.expression` conta mesmo sem vaga de retrato no layout) e `dynamic` = `collectDynamicAssetIds` — usada pelo
  plano do "Baixar capítulo" e pelo planejador dos pacotes (o uso por capítulo e o `MediaPackInfo.sections`). Pacotes
  exportados antes têm `sections` sem as poses citadas só pela fala: continuam válidos (o índice é um atalho; o
  "Baixar capítulo" planeja por arquivo — `builtFileFetchPath` — e não depende dele). Do capítulo `launcher`, o
  "Baixar capítulo" leva só o RETORNO MÍNIMO (as seções com `project.start`/`titleSlide`/`cover.slide`, aquelas aonde um
  slide do capítulo leva, as refs do `project.json` do capítulo e as com `startChapter` `start`/`continue` para ele) — comportamento do player, sem campo no formato.
- **Conferência do par** (R1 4): o player confere o texto do `project.json` lido contra o `projectSha256` do
  `build.json` — na ABERTURA (par misturado = cache da hospedagem no meio de uma republicação: relê os dois SEM cache
  uma vez; ainda misturado, segue com o que veio e registra — nunca trava a abertura) e na RECUPERAÇÃO de versão
  (`versionMismatch` com `projectText`: um par velho/novo é recusado mesmo com o mesmo número de pedaços e sem asset
  novo, o caso que a conferência estrutural não pegava). Site sem o campo (antes da W15, prévia do editor/CLI) ou
  resposta sem o texto: só a conferência estrutural, como antes. O `project.json` publicado sai sem `import`, sem
  `AssetEntry.derivedFrom` (§6.3) e — com a configuração de publicação da CLI — sem a origem dos assets.
- **O que o build tira do publicado** (F7, B1 e L1 — nada disso muda o tipo): os pedaços saem sem `Slide.origin`
  (`PUBLISH_CONFIG.slideOrigin` da CLI) e sem `alt` que é só nome de arquivo de mídia (G14); referência pendurada
  pode sair neutralizada com aviso no Publicar do editor (`danglingRefs: 'warning'`); `game/retained.json` =
  `{ "files": [...] }` lista os pedaços da versão PUBLICADA anterior mantidos no site (fora do manifesto — F7_DESENHO
  §10); os pacotes do `vnbobo export` (`.zip` e itch.io) gravam `{ "files": [] }` (PE50: o player com service worker
  o pede a cada visita — antes, 404 no console). Nada de `local/`, `publish.json` ou `editor.json` vai para o site. O player nunca monta URL com hash por conta
própria (`createBuildAssetResolver`). Arquivos sem seções (JANTAR, 1.046 slides) recebem seções
sintéticas de `SYNTHETIC_SECTION_SLIDES` = 100 slides no import. A pré-carga recebe `{url, w, h}` para
estimar a memória decodificada.

## 13. Mudando o formato

1. **Só o arquiteto** muda `packages/format/**` durante as ondas (agentes pedem — PLANO_F0 §1).
2. Mude o tipo em `packages/format/src/types/` **e** o validador em `validate/schemas.ts` (o compilador
   obriga: os validadores são tipados contra as interfaces).
3. Teste novo em `packages/format/test/`; atualize a fixture se for o caso; atualize este documento.
4. Campo novo **opcional** = compatível (sem nova versão). Qualquer outra coisa = `novelo/2` + migração.
   (As mudanças incompatíveis da revisão de 12/10/2026 — ladrilho em pt, `callStack` com quadros,
   `importedAt` fora do projeto, `BuildManifest.sections` em pedaços — foram feitas ANTES do
   congelamento, sem migração, porque nenhum projeto/save/build existia.)
5. Registre em `docs/CONTRATO_MUDANCAS.md` (data, quem, o quê, por quê).
6. `npm run typecheck && npm test && npm run lint` no monorepo inteiro.
