# Plano da F0 — tarefas paralelas por agente

> **Nota do rename (W19, 24/10/2026):** documento HISTÓRICO, escrito quando o projeto se chamava **Novelo** — o texto
> fica como estava. Hoje é **VNbobo** (decisão #23): `@novelo/*` → `@vnbobo/*`, `npm run novelo` → `npm run vnbobo`
> (o antigo continua), `Novelo.cmd` → `VNbobo.cmd`, `NOVELO_*` → `VNBOBO_*` (as antigas ainda valem), `/__novelo/` →
> `/__vnbobo/`, `window.__novelo*` → `window.__vnbobo*`. O que manteve o nome de propósito (o formato `novelo/1`, as
> chaves gravadas no navegador, o canal da atualização…): `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".

> Para disparar os agentes implementadores. Cada tarefa tem DONO (arquivos que só ele edita),
> dependências, critérios de pronto e testes esperados. Leia antes de qualquer tarefa:
> `CLAUDE.md`, `docs/DECISOES.md`, `docs/ARQUITETURA.md`, `docs/FORMATO.md`, `docs/DIRECAO.md`,
> `docs/VERIFICACAO.md` e o `CONTRACT.md` do seu pacote (a SUA seção).

## 0. Estado de partida (feito pelo arquiteto)

- Monorepo, toolchain e TODAS as dependências da F0/F1 instaladas (`docs/DEPENDENCIAS.md`).
  **Ninguém roda `npm install` de dependência nova** — precisou? Peça (§1.6) e contorne.
- `@novelo/format` completo **e CONGELADO** depois da revisão adversarial (T14 + duas revisões,
  12/10/2026; decisões em ARQUITETURA §10 e `docs/CONTRATO_MUDANCAS.md`): tipos, validador (com
  checagem de funções das expressões por contexto), expressões, migrações (projeto, save, perfil),
  helpers (percurso, `forEachReference`/`remapIds`, `resolveSequential`, `transitionDurationMs`,
  `iterationUnits`, `isAutosaveEligible`, `sectionChunkIndex`, `serializeDocument`) + fixture `minimal`.
- `@novelo/fonts` completo (tabela de substituição + localização dos .woff2).
- Importador: ZIP com acesso aleatório + XML (saxes) + `serializeXml`/`xmlHash` prontos e testados;
  contexto interno (`context.ts`, com `defer` para passos de projeto); apoio de testes
  (`test/support/context.ts`); perfis SEMENTE.
- Runtime: RNG com semente, código de save (recusa outro jogo), `effectiveOverride`, `smilEase`,
  `applyTimeFilter`, `behaviorProgress`, `keyframeValue` (semântica certa do `$`),
  `effectNaturalDuration` — prontos e testados. `@novelo/assets/sniff`, `parsePlayerUrl`,
  `createBuildAssetResolver`, despachante da CLI, `compareImages`: prontos.
- Todo o resto: interfaces + stubs que lançam `NotImplementedError` + testes `it.todo` NOS ARQUIVOS DO
  DONO (cada agente troca só os seus).
- Portão global verde: `npm run typecheck && npm test && npm run lint`.

## 1. Regras para todas as tarefas

1. **Árvore de trabalho isolada.** PRÉ-REQUISITO antes de disparar a onda 1: o Erick (ou o arquiteto,
   com autorização dele) faz um commit LOCAL de base; cada agente trabalha num `git worktree`/branch
   próprio e o arquiteto de plantão integra em sequência, rodando o portão global a cada integração.
   **Sem esse commit**, a onda roda com DONOS DISJUNTOS por pasta (a matriz abaixo garante isso) e as
   integrações são serializadas pelo arquiteto; nenhum agente "conserta" arquivo de outro.
2. **Edite só o que é seu** (matriz no fim). Arquivo de outro dono, barril (`src/index.ts`), configs,
   `packages/format/**`, `importer/src/{context.ts,pkg/zip.ts,pkg/xml.ts}`, `importer/test/support/**`,
   `scripts/**`: **só o arquiteto**. Não há mais "mudança aditiva por qualquer agente" no formato.
3. **Portão POR TAREFA** (o seu, antes de entregar):
   `npm run gate -- <pacote> --paths <seus caminhos>` = typecheck do pacote + `vitest --project
   <pacote>` + `prettier --check` só dos seus caminhos. Vermelho de outro agente não te bloqueia. O
   portão GLOBAL (`npm run typecheck && npm test && npm run lint`) é do arquiteto e da T13.
4. Troque os stubs pelo código real; troque os `it.todo` dos SEUS arquivos de teste por testes de
   verdade (os de fase posterior ficam com nota "F1"/"F2"). Testes de stub (`toThrow(NotImplementedError)`)
   estão só nos arquivos do dono — apague-os ao implementar.
5. Dados reais dos jogos só em `local/` e em testes `it.skipIf(!existsSync(...))`. Fixtures do
   repositório são sintéticas.
6. **Pedidos** (mudança no formato, num barril, em arquivo de outro dono, dependência nova): escreva na
   seção "Pedidos" da SUA parte do `CONTRACT.md` e no relatório final, e siga com um contorno local. Um
   **agente-arquiteto fica de plantão** durante as ondas: lê os pedidos, decide, aplica (tipo +
   validador + teste + doc) e registra em `docs/CONTRATO_MUDANCAS.md` — só ele escreve lá.
7. Ao terminar: portão da tarefa verde, a SUA seção do `CONTRACT.md` atualizada (feito, desvios,
   pendências), resumo final com números medidos.

## 2. Ondas

```
ONDA 0 (feita): T14 REVISÃO DO FORMATO + 2 revisões adversariais → correções → formato CONGELADO

ONDA 1 (FEITA em 12/10/2026, §3.1)    ONDA 2 (FEITA em 13/10/2026, §3.2)  ONDA 3 (FEITA, §3.2)
T01 GEOMETRY ─────────────┐
T02 IMPORTER-CORE ────────┼──┐
T03 IMPORTER-TEXT ────────┤  │
T04 IMPORTER-TIMING ──────┤  ├─► T11 CLI (import/build/verify/report/preview)─┐
T05 IMPORTER-LOGIC ───────┤  │                                               ├─► T13 INTEGRAÇÃO F0
T06 ASSETS ───────────────┘  │                                               │
T07 RUNTIME-CORE ─────────┐  │                                               │
T08 RENDER ───────────────┼──┴─► T10 PLAYER (runtime/dom + app) ─► T12 FIDELITY ┘
T09 VERIFY ───────────────┘
(arquiteto de plantão durante todas as ondas: pedidos, integração, portão global)
```

Dependências "macias" na onda 1 (não bloqueiam começar):
- T02 usa `evaluateCustomGeometry` (T01) para `custGeom`: implemente o resto primeiro; o teste de
  custGeom entra quando T01 entregar. T08 usa `resolveGeometry` (T01): comece com retângulo.
- T03/T04/T05 usam `readTheme`/`resolveColor`/`openPackage` (T02) só na integração: testes unitários
  com `test/support/context.ts` (tema padrão + XML sintético).
- T02 chama `convertTextBody` (T03), `convertTiming`/`convertTransition` (T04), `convertHyperlink`/
  `applyShapeRules`/`applyPatches` (T05) dentro de `convertSlide`/`importProject`: até eles chegarem,
  trate `NotImplementedError` como "sem texto/timing/ações" APENAS no orquestrador, com aviso no log
  (remova o tratamento ao integrar). Os passos de projeto agendados por T05 (`ctx.defer`) são rodados
  pelo `importProject` (T02) na ordem documentada em `context.ts`.

## 3. Estado da F0

### 3.1 Fim da onda 1 (arquiteto de plantão, 12/10/2026)

**Onda 1: FEITA.** As 9 tarefas entregaram com o portão da tarefa verde e passaram por duas revisões
adversariais cada (nenhum bloqueio ou maior em aberto). O arquiteto decidiu todos os pedidos
(`docs/CONTRATO_MUDANCAS.md`, "Pedidos"), aplicou os aceitos (formato, barris, apoio de testes, docs —
ARQUITETURA §11) e rodou o **portão GLOBAL: VERDE** — `npm run typecheck` (19 configurações), `npm test`
(58 arquivos: 55 passaram, 3 pulados — `render` e `verify` `real-project` esperam `local/projects/`, e
`cli/commands` só tem `todo` do T11; 1 458 testes: 1 421 passaram, 7 pulados, 30 `todo` de T10/T11/T12),
`npm run lint`. Os testes com os originais (`skipIf`) RODARAM:
importador (censo nos 6 arquivos), geometria, assets (ep2), runtime (protótipo).

| Tarefa | Estado | Principais números medidos | Pendências do DONO (adoção / correção pequena) |
|---|---|---|---|
| T01 GEOMETRY | **feito** | 187 presets; 24 presets reais = censo (42 199 `prstGeom`); 4 084 `custGeom` = censo, 43 548 pontos com desvio ≤ 0,0005 pt; 672 testes | F4: alças de ajuste (`ahLst`) |
| T02 IMPORTER-CORE | **feito** | slides/ocultos/seções e `sp/pic/grpSp/cxnSp` = censo nos 6; 54 `ImageObject.fill`, 92 ladrilhos, 83 `useBgFill` (render ~2 % × PowerPoint); SUB inteiro 12–31 s (< 2 min); ep3 gravado valida | usar `fill.backgroundApprox` no caso aproximado de `useBgFill` (hoje `effect.unsupported`; 0 casos) |
| T03 IMPORTER-TEXT | **feito** | caracteres/trechos/fontes = censo nos 6; caixa de fala branca; texto-dado = censo; 31 tabulações; 16 Wingdings sem PUA | gravar `origin.rasterCandidate` (hoje `lost: ['raster:<motivo>']`) |
| T04 IMPORTER-TIMING | **feito** | 4 220 efeitos (censo + 5 do ep2 em `AlternateContent`); transições = censo; typewriter × PowerPoint 675/676 (676/676 por code point) | usar `anim.targetMissing`/`anim.approx` (hoje `anim.behaviorUnsupported` com `data`); `p14:bounceEnd` sem campo (2 slides) |
| T05 IMPORTER-LOGIC | **feito** | 3 884 cliques com macro 100 % classificados; resolvidas 84,0/94,1/96,3 % (ep1/ep2/ep3), 100 % JANTAR e launcher; 74 `action.macroMissing`; 1 315/1 315 slides de fala; Salve 712 falas, 9 menus | usar `data.file`/`data.ignored` (`DATA_PARSE`/`DATA_IGNORED`); perfil: 37 inalcançáveis VISÍVEIS do SUB (ep1 posições 819–838 = salas do labirinto trocado por desafio; ep2 496–512 = entrada do labirinto sem link) e 9 `flow.inertNav` do ep1 (marcar `ui`) — achados do T09 |
| T06 ASSETS | **feito** | imagens da série SUB 26,69 MB (≤ 40); 34 BMPs do ep2 157,9 → 3,33 MB; 2ª execução 3–8 % do tempo; WAV copiado | conferir o `duotone` contra o PowerPoint (ep1 s796–814/839–841, ep2 s419–443, ~35 %; com a T12) |
| T07 RUNTIME-CORE | **feito** | typewriter = protótipo (2 084 efeitos, 0 divergências); Morph 248/251 = protótipo; 0 saltos em 467 655 amostras; pior slide p99 ≤ 0,32 ms | atualizar os comentários de `BEHAVIOR_FILL_DEFAULT`/`BARE_PPT_IS_CURRENT` (deixaram de ser desvio: FORMATO §7.1/§9 emendados) |
| T08 RENDER | **feito** | ep3 272 slides 3,20 % de diferença média, ep1 1 071 slides 5,01 %; 0 erros de console; `renderSlide` 14–35 ms (1ª montagem de 173 objetos) | trocar o `OverlayRenderContext` local pelo `RenderContext.overlay` do barril; F1: montagem + layout no celular (319–414 ms com CPU 4×) |
| T09 VERIFY | **feito** | ep3 156 ms a frio (< 2 s); arestas idênticas nos 3 jogos; `endReachable` por capítulo | medir os projetos GRAVADOS (depois do `novelo import`, T11/T13) |
| T10 PLAYER | **feito (onda 2)** | ver §3.2 | — |
| T11 CLI | **feito (onda 2)** | ver §3.2 | — |
| T12 FIDELITY | **feito (onda 2)** | ver §3.2 | — |
| T13 INTEGRAÇÃO | **feito** | ver §3.2 | — |

As pendências de adoção da coluna da direita foram TODAS feitas antes da T13 (conferido no código pela T13:
`fill.backgroundApprox`, `origin.rasterCandidate`, `anim.targetMissing`/`anim.approx`, `data.file`/`data.ignored`,
comentários do T07, `RenderContext.overlay`); a do T06 (duotom) foi fechada pela T13 (Pedido 10 do T06, §3.2) e a do
T09 (projetos gravados) também (VERIFICACAO §4).

As seções "Pedidos" dos `CONTRACT.md` dos donos ainda listam como abertos pedidos que o arquiteto já
decidiu (ex. Pedidos 3, 7 e 9 do T04; 3 do T07; 2, 4 e 6 do T09; os do T08): a decisão vale como está em
`docs/CONTRATO_MUDANCAS.md`; cada dono atualiza a própria seção na próxima vez que mexer no pacote (a T13
cobra). As pendências de adoção da tabela acima são pequenas (uma constante ou um campo cada) e entram
nas tarefas de correção da T13.

**Entradas da onda 2 (decididas no fim da onda 1):**

- **T10 PLAYER:** montar o `Chapter.pauseSlide` com `RenderContext.overlay: true`; canal carry: tirar o
  `<audio>`/`<video>` da raiz do slide ANTES de `SlideView.dispose()` (o que fica é parado); campo de
  texto nativo recebe o toque direto e NÃO dispara o "tocar em qualquer lugar" (FORMATO §5.1/§6);
  `choices` + `tapAnywhere` → `confirm` das escolhas; na pausa, navegação a partir do slide de baixo sem
  mexer na pilha e sem o avanço do `pauseSlide`; menus `title/chapters/load` saem do slide;
  `AssetResolver.imageUrl(ref, displayPt)` recebe pt do PALCO; duração de transição sempre por
  `transitionDurationMs` (Morph sem `p14:dur` agora pelo `spd`); `trimEndMs` = ms cortados do FIM (o
  protótipo errava); ampliação do toque = `hitTest` do render (regra relaxada); imagens só das tabelas
  ficam em `BuildManifest.images[<AssetId>]`; link de trecho: `HitResult.link` → `InputEvent.link`.
- **T11 CLI:** `import` lê `local/projects/<id>/patches/*.json` (validar com o nome do arquivo) e passa o
  `dataDir` do catálogo; `build` chama `buildAssets` UMA vez por jogo com TODAS as seções
  (`game/media` e `game/fonts` são dele: `report.pruned`), bloqueia com `hasBlockingIssues`, passa `files`
  e `freeFontFamilies: Object.keys(WEB_FONTS)` ao `verifyProject`; `import` grava `report.summary` em
  `ImportReport.flow`; relatório mostra `WARNING_CODES` e `VERIFY_CODES` (com `flow.incomplete` no topo);
  `planImages` disponível no barril de assets para as listas `unplaced`/`svgOnly`; `variantOnDemand`
  devolve caminho no cache + MIME; duas chaves de `images` podem apontar para o mesmo arquivo.
- **T12 FIDELITY:** confirmar `wipe(up/down)` e a saída do Wipe, os Bounces (entrada e saída), o objeto
  do ep2 com dois caminhos encadeados, o caso (c) do Morph (grupos), o `duotone`, os contornos compostos
  `dbl`/`thinThick`/`tri`, o contorno de imagem por fora (F1), a caixa do texto com textura (título do
  launcher), `scene3d`; congelar GIF/WebP animado no `?still=`.
- **T13:** rodar `novelo import` dos 3 jogos para os testes de `local/projects/` (render, verificador,
  parte 2 do runtime) rodarem no `npm test`.

### 3.2 Fim da onda 2 e estado FINAL da F0 (T13 — integrador + arquiteto de plantão, 13/10/2026)

**Onda 2: FEITA. F0: FEITA** — os 4 critérios do ROADMAP conferidos um a um pela CLI e no Edge (VERIFICACAO §8;
tabela por capítulo em `local/F0_STATUS.md`, privado). As 3 tarefas da onda 2 e a trilha do editor (E00)
entregaram com o portão da tarefa verde e DUAS revisões adversariais cada; a T13 decidiu todos os pedidos
pendentes (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da onda 2"; ARQUITETURA §12), aplicou os aceitos, reimportou e
refez os 3 jogos e rodou o **portão GLOBAL: VERDE — `npm run typecheck` (21 configurações), `npm test` (82/82 arquivos, 1.734 testes, 3 pulados de propósito), `npm run lint`**.

| Tarefa | Estado | Principais números medidos |
|---|---|---|
| T10 PLAYER (`runtime/src/dom` + `@novelo/player`) | **feito** (+ 2 revisões; os 6 achados da 2ª corrigidos) | fixture do título ao fim no Edge; `?still=` mediana 142–234 ms, máx. 194–369 ms (< 2 s); 100 trocas sem vazar (ouvintes 54 → 54); playthrough do ep3 com CPU 4×: 222/272 slides, 0 travas, troca sem transição mediana 16,5 ms; Voltar do Android, retrato, teclado, volumes, slots em 360 px |
| T11 CLI | **feito** (+ 2 revisões) | `import`/`build`/`preview`/`verify`/`report`; 60 testes; capa da prévia de link pelo conteúdo (SUB 76 KB, Salve 157 KB, JANTAR 75 KB); kit de publicação (GitHub Pages/Vercel/Cloudflare) |
| T12 FIDELITY | **feito** (checagem de sanidade, DECISOES #19) | 4.335 slides; 4.184 efeitos sondados na timeline executada; 47 transições observadas, nenhuma trocada; ep3 do zero em 191,8 s (< 5 min); 15 + 1 falhas injetadas, todas achadas |
| FOLLOWUPS (render r3) | **feito** | regra "Cópias do DOM"; o pedido ao T10 foi aplicado pela T13 |
| E00 EDITOR (esqueleto da F4) | **feito** (+ 2 revisões) | 119 testes; build de produção no Edge: 1º slide do ep3 em 1,67 s, Ctrl+D 13/41/50 ms (store/palco/miniatura); PLANO_F4 com as tarefas E01–E15 |
| T13 INTEGRAÇÃO | **feito** | ver abaixo |

**T13 — o que foi feito:**

- **Pedidos:** decididos todos (os da onda 2 e os que ainda constavam como abertos). Aplicados:
  `Project.description`/`cover` (formato + build), `forEachReference` sem cópia, `@novelo/runtime/core`, cópia de
  molde oculto nos módulos, `satMod`/`satOff` sem limite (duotons), opções e barril da CLI, `fonts.css` revalidado
  pelo service worker, dependências declaradas (sem baixar nada), `lint` com `.tsx`, log em pt-BR, portão global
  estável sob carga. Adiados com motivo: pedaços com hash + recuperação de versão (F1, juntos), gancho público de
  amostragem e GIF congelado no `?still=` (F1), `preload = 'metadata'` (medido; mantido `auto`). Encaminhados: os
  pedidos de recurso do editor, às tarefas da F4.
- **Pipeline pela CLI (3 jogos):** `import` SUB 29 s / Salve 6,8 s / JANTAR 5,8 s, 0 erros, 0 avisos de
  integridade; `build` SUB 21 s (site 174,2 MB, 979 arquivos; 1ª carga 854 KB, 187 KB com gzip), Salve 2,1 s
  (12,4 MB; 503/134 KB), JANTAR 3,2 s (30,5 MB; 755/162 KB); `verify` 0 erros nos 3; `fidelity` completo (SUB
  3,25 %, Salve 4,77 %, JANTAR 3,22 % de diferença média; só achados de texto); `preview` dos 3 no Edge.
- **Jogado no Edge pelo site construído** (Android emulado + PC): os 3 jogos no Edge, Android emulado (800×360, toque, CPU 4×) e PC (1280×720), pelo SITE
  CONSTRUÍDO: SUB do launcher ao fim do ep3 + começo do ep1 (até o tutorial de batalha) e do ep2; Salve e JANTAR, 53
  slides cada. 0 erros de console, 0 travas, áudio destravado no toque, pausa/salvar/continuar (fechar e reabrir:
  mesmo slide e variáveis), carregar slot, código de save (ida e volta com saves reais). Scripts:
  `local/.cache/t13/play.ts` e `preview-check.ts`; relatórios em `local/.cache/t13/play/`.
- **Docs:** ROADMAP (F0 feita; ponteiros do editor), ARQUITETURA §1/§2/§5/§12, FORMATO §4.1/§12, VERIFICACAO §2–§6
  e §8, CHANGELOG, DEPENDENCIAS, `CONTRATO_MUDANCAS`; seções "Pedidos" dos CONTRACT de runtime, player, render,
  CLI, fidelidade, editor, assets, importador e formato.

**Aceitação da F0 (revisor independente) e rodada final de correção (T13, 13/10/2026):** veredito **F0 ACEITA** —
os 4 critérios e o portão global reproduzidos de forma independente (inclusive o ep1 e o ep2 inteiros no Android
emulado, além do pedido: 0 erros). 1 achado MAIOR e 8 menores. Corrigidos nesta rodada (ARQUITETURA §13;
`runtime/CONTRACT.md` e `player/CONTRACT.md`, "Correções da aceitação da F0"): a **tela preta sem saída quando o 1º
slide não carrega** (maior — `start`/`request` rejeitam, tela "Sem conexão"/"Tentar de novo", pausa nativa sem
slide, navegação abandonável, 2 novas tentativas por pedaço/tabela, tabela que falhou buscada de novo), a pausa do
SUB ilegível (véu + desfoque; de quebra, o desfoque das telas que o minificador tirava do site publicado), os botões
de módulos mudos (toast) e o peso por capítulo sem a música (`local/F0_STATUS.md`). Conferido no site construído
do SUB (`local/.cache/t13/accept-fix.ts`, 5 cenários) e nos testes novos (`dom-*`, `player.test.ts`,
`e2e-network.test.ts`, `e2e-system.test.ts`); os 3 sites refeitos e os 6 playthroughs refeitos com o player novo (todas
as fases ok, 0 erros). **Portão GLOBAL depois da rodada: VERDE — `npm run typecheck` (21 configurações), `npm test`
(83/83 arquivos, 1.749 testes, 3 pulados de propósito, 371 s), `npm run lint`, `npm ls --workspaces`.**

**Pendências que passam para a F1** (piloto do ep3 no celular real; nenhuma impede jogar na F0):

1. Publicar num link: repositório privado → Vercel ou Cloudflare (o GitHub Pages exige plano pago); `--site-url`
   para a `og:image` absoluta.
2. Testar no Android do Erick e do amigo: teclado virtual sobre o campo de senha do ep3 (25 px no terço de baixo —
   patch de tamanho/posição ou prompt nativo se cobrir), tela cheia e trava de orientação, áudio, desempenho real,
   rede ruim no 1º slide e dados móveis (≈ 18 MB jogando o ep3).
3. Dados: medir bytes por sessão no Android e decidir `preload` × transcodificar a música (64–96 kbps) × não baixar
   de novo uma faixa abortada (a música é a maior parte: ep1 +46 MiB, ep2 +71 MiB, ep3 +18,5 MiB).
4. Atualização do PWA: pedaços com hash no nome + recuperação de versão no 404 (juntos).
5. Código de save, exportar/importar arquivo na INTERFACE do player (o código em si funciona: ida e volta
   conferida com saves reais dos 3 jogos).
6. Textos que transbordam com a fonte substituta (SUB ep3 s2761/s2779 — Agency FB → Saira Condensed; ep2 s2585 —
   árabe sem glifo na Comic Relief) → ferramenta de RASTERIZAÇÃO dos títulos decorativos (DECISOES #7). Os do
   JANTAR s1515–s1520/s1668 e do ep1 s1293 já transbordam no original (decidir com o Erick).
7. Hover por arrasto com zona de início (labirintos; "desvie" do JANTAR — pergunta 9).
8. ❚❚ em tela 16:9 (sem faixa lateral ele cobre a seta da caixa de fala do SUB); disclaimer do VBE no launcher
   (patch: esconder ou trocar o texto); 2 WAV sem conversão (sem ffmpeg).
9. Gancho público de amostragem e GIF congelado no `?still=` (T12, Pedidos 1 e 2).

**Pendências que passam para a F2a** (série em modo história, ep1 → ep3 no celular):

1. Jogar ep1 → ep2 → ep3 EM SEQUÊNCIA com um save só e conferir dinheiro e cartas atravessando (DECISOES #9;
   pergunta 4 abaixo). Hoje cada episódio vai do começo ao fim isolado (o revisor jogou o ep1 e o ep2 inteiros).
2. Textos de jogador nos cartões de desafio (hoje alguns mostram a descrição técnica do perfil); "Retornar ao
   último save" sem nenhum save fica mudo (`load: nenhum save em latest`).
3. Confirmar que um humano acha a pista do teclado do ep1 (13 caracteres); um interruptor do ep1 não troca de cor.
4. Conferir contra o original que não eram caminho da história: 72 `Slide2.PassarCarta` e 2 `VaiPro105`
   inexistentes, 56 `PassarSld` removidos no ep2 e 6 `PassarSldPC` no ep3.
5. Os botões de cartas e de loja da pausa de todos os episódios (módulos da F2b; hoje toast).
6. 37 salas de labirinto inalcançáveis e os encontros do ep2 (F2b); 9 botões do `Dial` inertes no ep1 (decisão menor).
7. Dados por episódio: ep1 ≈ 68 MB e ep2 ≈ 94 MB contando a música (baixar por capítulo ou música menor).

---

## T01 GEOMETRY — `@novelo/geometry`

- **Dono:** `packages/geometry/**`.
- **Ler:** `packages/geometry/CONTRACT.md`; análise §2.6 (formas); `local/prototipo/pptx2web.py`
  (`preset_path`, `eval_guides`, `cust_path`) como referência.
- **Fazer:** gerador `scripts/gen-presets.ts` (XML do ECMA-376 via `modern-openxml/presetShapeDefinitions`
  → `src/presets.data.ts` commitado); motor de fórmulas (17 operadores, variáveis embutidas);
  `resolveGeometry` (presets + custom com `w/h > 0`), `commandsToSvgPath` (arcTo OOXML), `hasPreset`,
  `listPresets`, `presetDefaults`, `evaluateCustomGeometry`; retângulo de texto dos presets.
- **Pronto quando:** os 25 `GAME_PRESETS` resolvem em 3 proporções e batem (tolerância 0,01 pt) com a
  avaliação de referência das fórmulas; todos os ~187 presets resolvem sem erro; custGeom de exemplo
  sintético com guias (`*/`, `+-`, `?:`, `at2`, `sat2`, `pin`) correto; zero `NotImplementedError`.
- **Testes:** por preset (snapshot do `d` em 100×50), fórmulas uma a uma, arcos (amostragem numérica),
  desconhecido → `UnknownPresetError`.

## T02 IMPORTER-CORE — pacote, tema, shapes, mídia, orquestração

- **Dono:** `packages/importer/src/{pkg/package.ts,theme/**,shapes/**,media/**,import.ts}`,
  `packages/importer/test/core-*.test.ts`, seção "T02" do `importer/CONTRACT.md`.
- **Ler:** CONTRACT.md do importador (geral + T02); `import_feasibility.md` §3; `census_tabelas.md`
  (shape_type, prstGeom, shape_fill, shape_line, shape_effect, image_fx, bg, layout); protótipo
  `convert_shape`, `fill_of`, `line_of`, `effects_of`, `blipfill`, `background`.
- **Fazer:** `openPackage` (content types, rels, presentation: sldIds, ocultos, seções, kiosk/loop,
  defaultTextStyle, fontes embutidas); `readTheme`, `resolveColor` (todos os modificadores),
  `resolveThemeFont`; `convertShapeTree` (sp, pic — com `fill` próprio e `fillRect` → `stretchInsets` —,
  grpSp com chOff/chExt, cxnSp, mc:AlternateContent, controles ActiveX pelo `mc:Fallback`), `convertFill`
  (ladrilho resolvido em pt com o DPI da imagem; `grpFill` não sólido → `fill.groupGradient`), contornos,
  efeitos (`scene3d`; `sp3d` → `origin.raw` + `effect.3d`), imagens (crop, alpha, colorOps, svgBlip, wdp
  ignorado), mídia (bytes do `p14:media r:embed`), `convertBackground`, `p:style`;
  `createAssetRegistry` (com `dpi`); `importProject` (passos `defer` → música → tabelas → limpeza →
  patches → validação; seções sintéticas no arquivo sem seções), `convertSlide`, `writeProject`
  (`serializeDocument`; data só no relatório); limpeza de privacidade (alt text com `C:\Users`).
- **Pronto quando:** os 6 originais abrem (somente leitura) com contagens de slides/ocultos/seções iguais
  ao censo (5/0, 1071/49, 1125/4, 272/6, 821/4, 1046/4); contagem de `sp/pic/grpSp/cxnSp` convertidos
  = censo (menos os removidos por regra, relatados); 54 `p:pic` com `solidFill` próprio (9 ep1 + 45 ep2)
  com `ImageObject.fill`; 92 ladrilhos resolvidos em pt; `importProject` do ep3 (`write: true`) gera
  projeto que passa em `validateProject` + `validateSectionFile` + `checkProjectIntegrity` sem erros; SUB
  inteiro converte em < 2 min sem conversão de mídia.
- **Testes** (`test/core-*.test.ts`): grupo escalado e girado (filho com coordenada negativa), botão
  invisível (alpha 0), `p:pic` com preenchimento + contorno, `fillRect`, ladrilho com DPI (96 sem
  metadado), cadeia de fundo, crop negativo, BMP disfarçado, ActiveX TextBox → `control textInput`,
  áudio com `r:link` → `Target="NULL"` + `p14:media r:embed` = embutido (sem `media.external`),
  `scene3d`/`sp3d`, integração `skipIf` com o ep3.

## T03 IMPORTER-TEXT — `text/`

- **Dono:** `packages/importer/src/text/**`, `test/text-*.test.ts`, seção "T03" do CONTRACT.
- **Ler:** `import_feasibility.md` §3.1; censo (fonts, font_sizes, text_effect, text_body, autofit,
  text_style, text_align, bullets, text_run, text_color_kind); protótipo `text_html`, `level_props`, `run_css`.
- **Fazer:** `convertTextBody` com herança completa por nível; fontes de tema; cores; efeitos de trecho
  (contorno, sombra, brilho, gradiente/imagem no texto, realce, baseline, caps, spc); `a:br`, `a:fld`,
  `endParaRPr`; `defTabSz`/`tabLst` → `tabSize`/`tabs`; `bodyPr/scene3d`; fontes de símbolos (área
  privada → Unicode ou marca para `raster`, `text.symbolFont`); links de trecho (chama
  `convertHyperlink` de T05); `role: 'data'` para texto-dado (≤ 2 pt e/ou alpha 0); registro em
  `ctx.fonts`; `plainText`.
- **Pronto quando:** caixa de fala do SUB sai BRANCA (bug histórico de precedência); contagem de
  caracteres e de trechos por arquivo = censo (`text_run`: 603/68 560/49 752/11 658/54 907/49 416
  caracteres) ±0,5 %; fontes relatadas = tabela `fonts` do censo; texto-dado detectado ≈ censo
  (274/105/14/859 trechos); 31 trechos com `\t` do ep2 com `tabSize`; 16 trechos Wingdings do Salve
  sem PUA cru.
- **Testes:** precedência (5 casos), níveis de lista, quebra de linha, tabulação, `spAutoFit`/`noAutofit`,
  vert, contorno e preenchimento com imagem, texto-dado, Wingdings/Webdings.

## T04 IMPORTER-TIMING — `timing/`

- **Dono:** `packages/importer/src/timing/**`, `test/timing-*.test.ts`, seção "T04" do CONTRACT.
- **Ler:** `import_feasibility.md` §3.10–3.12; censo (anim_*, seq, cmd, motion, bldLst, mainseq_groups,
  transition*, advance, advTm, media_node); protótipo `timing`, `steps_of`, `effect`, `behavior`,
  `transition`; FORMATO §7 (o `$` das fórmulas é o VALOR — o protótipo errava).
- **Fazer:** `convertTiming` (mainSeq/interactiveSeq com `restart`, delays absolutos, iterate, pRg, bldP,
  7 primitivas + unsupported, fórmulas preservadas, `tmFilter`, caminho de movimento normalizado — só o
  `E` final isolado sai —, animRot em graus, mídia → `MediaTimingInfo`); `convertTransition` (tipos,
  duração com `msSource`/`speed`, thruBlk, morph option, som, advClick/advTm, opções exóticas em
  `SlideOrigin.raw`).
- **Pronto quando:** totais por arquivo = censo: efeitos 52/1116/1054/190/1723/80 (= 4 215);
  comportamentos 5 939 anim, 4 041 set, 1 986 animEffect, 213 animRot, 60 animMotion, 35 cmd, 18 animScale;
  iterate 1 290 + 711 + 34 + 34 + 12 + 3; transições conforme tabela (Morph 251, fade 2 017…; 185 Morph e
  178 fade sem `p14:dur` com `msSource` ≠ `explicit`); `advClick=0` em 4 334 slides, `advTm` em 817;
  4 interactiveSeq; 12 `tmFilter`. **Números de referência corrigidos (fim da onda 1):** o censo não viu
  os 2 `p:timing` do ep2 dentro de `mc:AlternateContent` — totais reais 52/1116/**1059**/190/1723/80 =
  **4 220** efeitos, **5 945** anim, **4 044** set, **62** animMotion (sem esses 2 slides = censo exato);
  fade sem `p14:dur` = **180** (a tabela do censo omite a linha `spd=med`).
- **Testes:** Zoom por letra (preset 23), Voar (fórmulas `0-#ppt_w/2`), Bounce (fórmulas com `$`,
  `tmFilter`), afterEffect com delay 9 500, caminho com expoente e `E` final, fórmulas com `.3`,
  repeat indefinite + autoRev, Morph sem duração (`typeDefault`), fade com `spd` (`speed`),
  `p14:ripple` → `other`.

## T05 IMPORTER-LOGIC — `actions/`, `vba/`, `report/`, perfis, patches

- **Dono:** `packages/importer/src/{actions/**,vba/**,report/**,profiles/**,patches.ts}`,
  `test/logic-*.test.ts`, seção "T05" do CONTRACT.
- **Ler:** `vba_sub_systems.md`, `vba_sub_minigames.md`, `salve.md` §3–6, `jantar.md` §5,
  `sub_ep1_patterns.md`, `sub_ep23_patterns.md`, `import_feasibility.md` §4; análise §4.5–4.6, §9 (bugs);
  `local/extract/<key>/vba.txt` (referência; a importação lê o VBA do `.pptm`).
- **Fazer:** `convertHyperlink` (com o descarte do `ppaction://media` em gatilhos), `applyMacroRules`
  (`advance`, `ui`), `expandTemplate` (todos os placeholders), tratadores embutidos (`assassinar` via
  `ctx.defer` + identidade `<capítulo>:<nome>`, `checarSeMorreu` → `if visible(...)`,
  `entrarDungeon/completarDungeon`, `randomLab`…), `applyShapeRules` (`objectUi`, `objectHidden`,
  `objectIdentity`, `slideChoices`); perfis COMPLETOS `subteste` (navegação, pausa como `pauseSlide` +
  `resume`, saves, cartas, dungeon, PC do ep3, teclados, labirinto → desafio, batalhas → desafio com
  recompensas do `Inimigos.lab` nos RESULTADOS e `checkpoint` na introdução da batalha), `salve` (Caixa,
  TP, G/GT/V, Escolha `#a.b.c.d` em ordem visual, Cursor/Morte, menus 5/6/7), `generic` (JANTAR,
  `onEnd: loop`); `readVbaProject` + `decompressOvba` + `listProcedures`; `extractMusicZones`
  (TocarMusicas → `bgm` explícito em TODOS os slides da zona, BattleMusic, a música do game over); tabelas `.lab` →
  `data/` + variáveis; correções da DECISOES #10 como patches (alvo por ID, `test` antes de índice,
  `sourceHash`); `applyPatches`; `buildReport` + HTML.
- **Pronto quando:** cliques com macro do censo (`actions`: 3 884) 100 % classificados; categoria (a)
  da viabilidade resolvida (≥ 84/93,5/96,3 % em ep1/ep2/ep3; 100 % JANTAR e launcher); links mortos do
  original (58 ep1, 16 ep2) relatados como `action.macroMissing`; 2 405 `PassarDlg` viram `tapAnywhere`
  nos slides de fala; Salve: 712 slides de fala, 9 menus de escolha com `Slide.choices`, ~106 G/GT, 13
  Cursor; VBA extraído dos 6 arquivos; `report.json` válido.
- **Testes:** MS-OVBA (vetores da especificação), regras por macro (tabela de casos reais sintetizados),
  `advance`/`ui`, `$slide(N)` contando ocultos, template inválido → unsupported, zonas de música com
  faixas sobrepostas, `assassinar` com `defer`, patches (`test` falho, `sourceHash` diferente).

## T06 ASSETS — `@novelo/assets`

- **Dono:** `packages/assets/**`.
- **Ler:** análise §4.10; censo (media_ext, bmp, img_dims, oversample, gifs, av); `CONTRACT.md`.
- **Fazer:** `probeAsset` (inclui `dpi` de pHYs/JFIF/EXIF), `planImageVariants` (inclui `raster`),
  `buildImageVariant` (WebP q80, JPEG mantido se menor, alpha opaco removido, redimensionar ao maior
  tamanho exibido), `bakeColorOps` (5 operações), GIF animado → WebP animado, cache por hash,
  `buildAssets` (imagens + mídia + fontes livres via `@novelo/fonts/node` + `fonts.css`),
  `variantOnDemand` (prévia).
- **Pronto quando:** imagens da série SUB ≤ 40 MB (medido na análise: 32,5 MB); os 34 BMPs do ep2
  (157,9 MB) → ~3–4 MB; segunda execução usa o cache (< 10 % do tempo); WAV copiado (sem ffmpeg — nota).
- **Testes:** cada `ColorOp` com imagem sintética (pixels conferidos), DPI lido de PNG/JPEG sintéticos,
  GIF animado, cache, plano de variantes na fixture.

## T07 RUNTIME-CORE — `packages/runtime/src/core/**`

- **Dono:** `packages/runtime/src/core/**` (menos o barril), `packages/runtime/test/core-*.test.ts`,
  seção "T07" do `runtime/CONTRACT.md`.
- **Ler:** FORMATO §5, §7–10; protótipo `player_template.html` (`tick`, `expandTracks`, `navigate`,
  `runAction`, `morph` — ATENÇÃO ao bug do `$`, FORMATO §7.2); análise §4.4, §5.4.
- **Fazer:** `runActions` (semântica completa de FORMATO §8.1: suspensões, acumulador único, aborto,
  `onExit`/pausa), `createEvalContext` (exatamente `GAME_FUNCTIONS`) e `createProfileEvalContext`,
  `newGameState`, `startChapterState`, `continueChapterState`, `compileTimeline`/`sampleTimeline`
  (7 primitivas, iterate com `iterationUnits`, repeat/autoRev/accel/decel/tmFilter via as referências
  implementadas, fill padrão, cmd, passos de `afterMs`), `planMorph(from, to, visible)`,
  `createInputState` (eventos semânticos), `snapshotSave` (entry/current) / `restoreSave` (redirects,
  aliases, saveFixups, filtros).
- **Pronto quando:** tudo testado em Node sem DOM; typewriter do Zoom por letra com nº de letras
  visíveis por instante igual ao do protótipo; Bounce conferido com a semântica CERTA do `$`;
  Voar/Spin/Fade/Wipe/motion conferidos em instantes chave; save → restore idempotente; navegação
  acumulada (última vence) e falhas ignoradas.
- **Testes:** os `it.todo` de `test/core-runtime.test.ts` (um por regra da semântica de ações; timeline
  por primitiva; Morph por regra; saves; entrada).

## T08 RENDER — `@novelo/render`

- **Dono:** `packages/render/**`.
- **Ler:** FORMATO §2.2, §6 (teste de toque normativo, `raster`, `scene3d`, ladrilhos); análise §5.3;
  protótipo `buildNode`, `paintFor`, `applyFx`, `bgCss`; `import_feasibility.md` §3.2–3.9.
- **Fazer:** `renderSlide` (todos os `kind`, grupos aninhados, fills/linhas/efeitos via SVG/CSS,
  `ImageObject.fill` + `stretchInsets`, imagens com crop/alpha/máscara, `raster`, `scene3d` em CSS 3D,
  ladrilhos em pt, texto HTML com pilha de fontes, `tabSize` e contra-espelho), `ObjectHandle` completo
  (`textParts` com `iterationUnits`, `setVisual`, bounds, mutações de mundo), `hitTest` (regra normativa:
  pintado mais de cima, tapa os de baixo, borbulha para grupos, `uiOnly`, ampliação só de clique, pose
  animada), `createStage`, `installFontCss`, `waitForSlideFonts`.
- **Pronto quando:** a fixture `minimal` monta sem erro em happy-dom e no Edge; slides reais do ep3
  ficam visualmente corretos (checagem manual em 20 slides via prévia, até T12 automatizar);
  montar 173 shapes < 50 ms no Edge.
- **Testes:** os `it.todo` de `test/render.test.ts` (DOM por `kind`, convenção de grupos, contra-espelho,
  hit test normativo, mundo, `raster`, `scene3d`, ladrilho, `dispose`).

## T09 VERIFY — `@novelo/verify`

- **Dono:** `packages/verify/**`.
- **Ler:** VERIFICACAO §4; análise §4.6 (relatório), §5.4.5; `local/analise/fase2/critic_paths/`.
- **Fazer:** `buildFlowGraph` (todas as fontes de aresta da doc do pacote, inclusive `outcomes`,
  `Chapter.onEnd`, `pauseSlide`), `verifyProject` (inalcançáveis, becos sem saída, links mortos, alvos
  pequenos, privacidade inclusive `origin.raw`, `flow.callWithoutReturn`, `flow.navInOnExit`,
  `expr.crossSlideBase`), `FlowSummary`.
- **Pronto quando:** fixture e projetos sintéticos cobrem cada código; roda no ep3 importado (T13) em
  < 2 s.

## T10 PLAYER — `runtime/src/dom/**` + `@novelo/player`

- **Dono:** `packages/runtime/src/dom/**`, `packages/runtime/test/dom-*.test.ts` (1ª linha
  `// @vitest-environment happy-dom`), seção "T10" do `runtime/CONTRACT.md`, `packages/player/**`.
- **Depende de:** T07, T08 (onda 2).
- **Fazer (escopo F0):** `createGame` (ciclo normativo de `game.ts`: `onExit` antes de montar,
  instantâneo de entrada + autosave elegível, pausa como sobreposição com `pauseSlide`/`resume`, entrada
  ignorada na transição, pipeline do `tapAnywhere` com `ui`, passos de `afterMs`, módulo × cartão),
  `createFetchSlideSource` (pedaços de seção), `runTransition` (corte, esmaecer, via preto, Morph, flash,
  push/wipe aproximados), `attachInput` (tecla única, campo de texto bloqueia, hover por quadro,
  `startZone`), áudio Web Audio (BGM com rampa, SFX, carry de `numSld`; `AudioContext` injetável),
  `createSaveStore` sobre `KeyValueBackend` (memória + IndexedDB) com perfil do jogador, pré-carga
  com `{url, w, h}`; `bootPlayer` com: tela "Toque para jogar", título/capítulos (`unlockWhen` contra o
  perfil), pausa sobreposta, slots básicos (Continuar por capítulo), `?slide=`, `?still=` +
  `window.__novelo`, painel dev mínimo (F2). Acabamento mobile (gire o celular, PWA offline por
  capítulo, código de save na UI) é F1.
- **Pronto quando:** a fixture `minimal` joga do título ao fim no Edge (teste Playwright); `?still=`
  resolve `ready` em < 2 s por slide; nenhum vazamento de listeners ao trocar 100 slides.

## T11 CLI — `packages/cli/src/commands/{import,build,preview,verify,report}.ts`

- **Dono:** esses arquivos + `packages/cli/src/{config,server}*.ts` novos + `packages/cli/test/commands*.test.ts`.
- **Depende de:** T02–T06, T09 (import/build/verify/report); T10 (preview).
- **Fazer:** `import` (catálogo → importer; `--only`, `--no-write`), `build` (verify + assets + player
  + game/ com seções em PEDAÇOS de `SECTION_CHUNK_SLIDES` + scripts + OG + manifest), `preview` (servidor
  Vite: player + `/game/*` da pasta do projeto, `build.json` sintetizado, variantes sob demanda via
  `variantOnDemand`), `verify` (saída legível + `--json`), `report` (junta importação, fluxo, fidelidade).
- **Pronto quando:** `npm run novelo -- import subteste` e `build subteste` funcionam; `local/dist/subteste`
  abre no Edge servido por um servidor estático qualquer.

## T12 FIDELITY — `tools/fidelity/**` + `packages/cli/src/commands/fidelity.ts`

- **Depende de:** T10 (`?still=`), T11 (build/preview).
- **Fazer:** `runFidelity` (Edge via playwright-core, captura 640×360 do palco, pixelmatch, cache de
  capturas), `renderFidelityHtml` (piores primeiro, sobreposição/lado a lado, filtro por capítulo),
  `fidelity.json` (`FidelitySummary`), comando da CLI. Confirmar a caixa de referência do texto com
  textura (título do launcher) e o 3D por câmera (`scene3d`).
- **Pronto quando:** roda nos 272 slides do ep3 em < 5 min; relatório abre offline; média registrada.

## T13 INTEGRAÇÃO F0 (coordenação) — FEITA (§3.2)

- Importar os 6 arquivos, build, verify e fidelity de tudo; tabela de resultados por capítulo
  (avisos por código, % de macros resolvidas, peso, diferença média, piores 20 slides).
- Abrir tarefas de correção para os donos; repetir até os critérios da F0 (`docs/ROADMAP.md`).
- Atualizar docs (ARQUITETURA, FORMATO se mudou, VERIFICACAO com números) e o CHANGELOG.
- Dono do portão GLOBAL junto com o arquiteto.

## T14 REVISÃO ADVERSARIAL DO FORMATO — CONCLUÍDA (onda 0)

Feita por dois revisores (fidelidade do importador; runtime/editor) em 12/10/2026; as 39 propostas e as
decisões estão em `docs/CONTRATO_MUDANCAS.md` e ARQUITETURA §10. O formato está congelado para a onda 1.

---

## Perguntas abertas ao Erick (não bloqueiam; o padrão escrito vale até ele responder)

As perguntas 2, 3, 5, 6, 7 e 8 da onda 1 foram respondidas com os padrões (DECISOES, "Decisões menores";
12/10/2026). Continuam abertas:

1. **Commit de base local** para usar um worktree por agente (§1.1). Sem isso: donos disjuntos e
   integração serializada. (As ondas 1 e 2 inteiras rodaram assim; o repositório não tem commit da engine.)
4. **Série × capítulo** (FORMATO §4.2): `startChapter` usa as variáveis de série do jogo em andamento ou
   do save mais novo do projeto; rejogar um episódio desfaz só o mundo daquele episódio. Confirma?
9. **Onde fica a zona de início dos minigames "desvie" do JANTAR** (latas 110/111; 447/452/457): a decisão
   menor diz "zona de início obrigatória", mas nenhum objeto do original marca o início. Padrão proposto para a
   F1 (hover por arrasto): um retângulo no canto oposto ao alvo, gravado por patch em
   `local/projects/jantar/patches/`. Hoje (F0) só 2 slides do JANTAR têm zona (os labirintos s963 e s1279).

Perguntas da trilha do editor: `docs/PLANO_F4.md`, "Perguntas abertas" (8 perguntas, com padrão).

## Matriz de propriedade (resumo)

| Caminho | Dono |
|---|---|
| `packages/format/**`, `importer/src/{context.ts,pkg/zip.ts,pkg/xml.ts,index.ts}`, `importer/test/{infra,support}*`, `importer/test/support/**`, `runtime/src/index.ts`, `runtime/src/core/index.ts`, configs raiz, `scripts/**`, `cli/src/{index,types,paths,catalog,bin}.ts`, `cli/test/cli.test.ts`, `docs/CONTRATO_MUDANCAS.md`, docs gerais | arquiteto (de plantão durante as ondas) |
| `packages/geometry/**` | T01 |
| `importer/src/{pkg/package.ts,theme,shapes,media,import.ts}`, `importer/test/core-*.test.ts`, seção T02 do CONTRACT do importador | T02 |
| `importer/src/text`, `importer/test/text-*.test.ts`, seção T03 | T03 |
| `importer/src/timing`, `importer/test/timing-*.test.ts`, seção T04 | T04 |
| `importer/src/{actions,vba,report,profiles,patches.ts}`, `importer/test/logic-*.test.ts`, seção T05 | T05 |
| `packages/assets/**` | T06 |
| `runtime/src/core/**` (menos o barril), `runtime/test/core-*.test.ts`, seção T07 do CONTRACT do runtime | T07 |
| `packages/render/**` | T08 |
| `packages/verify/**` | T09 |
| `runtime/src/dom/**`, `runtime/test/dom-*.test.ts`, seção T10, `packages/player/**` | T10 |
| `cli/src/commands/{import,build,preview,verify,report}.ts`, `cli/src/{config,server}*.ts`, `cli/test/commands*.test.ts` | T11 |
| `tools/fidelity/**`, `cli/src/commands/fidelity.ts` | T12 |
| `docs/DECISOES.md` | só o Erick |
