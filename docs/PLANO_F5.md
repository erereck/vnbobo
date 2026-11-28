# Plano da F5 — camada de visual novel (slide vinculado), tarefas paralelas por agente

> **Nota do rename (W19, 24/10/2026):** documento HISTÓRICO, escrito quando o projeto se chamava **Novelo** — o texto
> fica como estava. Hoje é **VNbobo** (decisão #23): `@novelo/*` → `@vnbobo/*`, `npm run novelo` → `npm run vnbobo`
> (o antigo continua), `Novelo.cmd` → `VNbobo.cmd`, `NOVELO_*` → `VNBOBO_*` (as antigas ainda valem), `/__novelo/` →
> `/__vnbobo/`, `window.__novelo*` → `window.__vnbobo*`. O que manteve o nome de propósito (o formato `novelo/1`, as
> chaves gravadas no navegador, o canal da atualização…): `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".

> Para disparar os agentes da F5 (DECISOES #20: o Erick mandou seguir para a F5). Mesma linha do `docs/PLANO_F0.md` e do
> `docs/PLANO_F4.md`: cada tarefa tem DONO (caminhos que só ela edita), dependências, critérios de pronto MEDIDOS e
> testes esperados. Leia antes de qualquer tarefa: `CLAUDE.md`, `docs/DECISOES.md` (#3, #6, #8, #12, **#19**, #20),
> `docs/ARQUITETURA.md`, **`docs/FORMATO.md` §5.3 inteiro** (o CONTRATO da F5 — semântica normativa, com as decisões da
> revisão em §5.3.8), `docs/EDITOR.md` (§4.6, §8.4, §12.0 e §12; tarefas do editor: também §4–§8), `docs/PLANO_F4.md` §1
> (as regras do editor valem aqui) e o `CONTRACT.md` do pacote em que vai trabalhar (a SUA seção). A análise (privada) é a
> origem das regras: `local/analise/analise-engine-vn.md` §4.3, §4.4 e §5.4.3; padrões medidos nos relatórios
> `sub_ep1_patterns.md`, `salve.md` (§5) e `jantar.md` (§4–§7).

Critério da fase (ROADMAP): **escrever o Ato III do Salve sem duplicar nada** (DECISOES #3). O que é automatizável vira
o V08 — inclusive no PROJETO do Salve (V08 (f)); escrever a cena de verdade é com o Erick.

## 0. Estado — F5 FECHADA (arquiteto da F5 de plantão, W9, 18/10/2026)

**A onda 3 está FEITA e a F5 está FECHADA no que é automatizável.** A **V08** (aceitação) mediu os critérios (a)–(f) no
Edge, com o build de produção (`packages/editor/CONTRACT.md`, V08), teve verificação independente (`needs_fixes`: 2 majors
+ 9 minors) e correção final: os 2 majors (Recortar + Colar da base de uma cena; Recortar + Colar numa página NVL/chat)
corrigidos com teste — **recortar + colar no mesmo projeto = ARRASTAR para depois do slide ativo** (EDITOR §12.2) —, os
minors baratos corrigidos e o resto com dono (`docs/CONTRATO_MUDANCAS.md`, "W9 — F5: fechamento" e "Pedidos da W9 —
fechamento da F5"). O arquiteto da F5 de plantão:
- **tirou a GUARDA da F5**: o padrão dos validadores de slide/seção passa a `accept`; `{ f5: 'refuse' }` só explícito
  (a CLI quando pedido, os testes que provam a guarda; o importador é pedido à I1 da F7 — FORMATO §5.3.7, §6.3 abaixo);
- **ratificou** os arquivos que a V08 tocou fora da matriz (§3) e registrou o que mudou de comportamento (EDITOR §12.2 e
  §12.3: recortar + colar, a Nova Fala depois de um passo, Reajustar o texto das falas);
- rodou o **portão GLOBAL** com o código final (números no CONTRATO_MUDANCAS, fim da seção "W9 — F5: fechamento").

**Nenhum save, perfil ou versão mudou** em toda a F5 (`novelo/1`, `SAVE_FORMAT_VERSION` 1); os 3 jogos importados
continuam sem campo da F5 e resolvem para a MESMA referência. **Os pacotes da F5 estão LIBERADOS** (lista no
CONTRATO_MUDANCAS): o formato volta ao arquiteto do formato de plantão (na F6, a L00) e as pastas do editor ao arquiteto do
editor; **a F6 pode disparar** (PLANO_F6, "Quando começa"). O que falta é **MANUAL** (`docs/TESTE_COM_PESSOAS.md` §8): o
Erick escrevendo uma cena de verdade do Ato III, o amigo do JANTAR pelo Modo Roteiro e o aparelho Android de verdade; as
perguntas do §5 continuam com os padrões valendo.

| Critério da V08 | Medido (Edge, build de produção; detalhe na seção V08 do CONTRACT do editor) |
|---|---|
| (a) capítulo escrito no editor sem duplicar | 61 falas, **0 objetos de palco copiados**, ≤ 545 bytes por fala sem sobrescrita, **1 ação** por fala do mesmo falante e **2** na troca, 30 falas coladas = 1 entrada (~0,4–0,5 s), verificador sem erro, Publicar + o site jogando |
| (b) reestilizar 800 caixas = 1 edição | JANTAR compactado: 735 falas em 3 layouts; **1 edição** no Slide Mestre → **725** com a caixa nova, só o `project.json` gravado; as 10 de 2 variantes de cor pedem "fundir variantes" (ADIADO) |
| (c) jogar no Android emulado | 800×360 com toques: histórico, ⏩ lidos (para na escolha e no 1º não lido), Auto, voltar fala, 3 tamanhos sem transbordar, retrato em modo leitura, capítulo sem rede, save no meio + carregar = o mesmo palco, 0 erro |
| (d) sem regressão | roteiros do Edge de todas as tarefas e E14 `run-all` 6/6 com o código final; opt-in do player/runtime verdes; portão GLOBAL (CONTRATO_MUDANCAS) |
| (e) revisão + teste com pessoas | revisão adversarial feita (4 bugs achados e corrigidos com teste) + a verificação independente (2 majors corrigidos); `docs/TESTE_COM_PESSOAS.md` §8 escrito — MANUAL |
| (f) o caminho do Erick numa cópia do Salve | 17/17: layout a partir do kit do Ato II, 3 personagens das falas, 20 falas + 2 passos, palco resolvido = o do Ato II objeto a objeto, 0 objetos copiados, 490–497 bytes por fala |

### Fim da ONDA 2 (arquiteto da F5 de plantão, W9, 17/10/2026)

**A onda 2 está FEITA**: V03, P02, V09 e V07, cada uma com verificação independente e correção final
(`local/.cache/w9/<tarefa>.{impl,verify,finalfix}.json`; o que cada uma entregou está na seção dela do CONTRACT do pacote).
O arquiteto de plantão decidiu TODOS os pedidos (`docs/CONTRATO_MUDANCAS.md`, "W9 — F5: fim da onda 2" e "Pedidos da W9
onda 2"), aplicou os do render, dos barris/configs, do verificador e os gerais do editor, consertou o portão (as 2 rejeições
do Fluent no happy-dom e o tempo do `similar.test` sob carga): o portão GLOBAL está verde em tudo o que é da F5 e do resto
do monorepo — o único vermelho (17/10, 23h10–23h26) é dos pacotes que a trilha da F7 está construindo AO MESMO TEMPO
(`@novelo/deploy`, novo, e a refatoração do `@novelo/importer`), nenhum arquivo da F5 (números no CONTRATO_MUDANCAS).
**O formato NÃO mudou na onda 2** (continua CONGELADO; nenhum save, perfil ou versão muda; a guarda continua `refuse` por
padrão — muda na V08).

| O que a onda 2 deixou | Situação |
|---|---|
| **camada de VN LIGADA nos projetos novos** (V03) | `LINKED_BY_DEFAULT = true`; o "Novela visual" do Novo projeto sai com o layout "Caixa padrão" e falas vinculadas; projetos sem layout (Fala v0) gravam a fala vinculada pela caixa (regra 8); "Concluir migração" antes da Nova Fala num importado em migração |
| Painel de Fala + Modo Roteiro + colar (V03) | FEITA: (a)–(f) medidos; o ajuste `line.fit` medido ao gravar E refeito quando o texto MOSTRADO muda sem digitar (falante, "???", página nova, lado, Falante…, renomear no inline/NVL — os 2 últimos aplicados pelo arquiteto) |
| Player de VN (P02) | FEITA: histórico, pular lidos, Auto, voltar fala (por cima dos automáticos), 3 tamanhos (com o PISO do reajuste aplicado no render pelo arquiteto), modo leitura em retrato, lupa, menu rápido, offline pela família, telas reaproveitáveis (`@novelo/player/screens`) |
| Faixa com blocos (V09) | FEITA: selos (também no nome acessível), realce, blocos recolhíveis (83 no ep1 compactado), arrastar a família = 1 entrada; rolagem com a fila das miniaturas SEGURA (pedido 6, aplicado — `V09-blocks` no Edge: recolhidos 17,1 ms, abertos 17,0, o arrasto rápido do E14 17 ms, que era 33); **a Classificação de Slides só com os selos** (ADIADO, §6.2) |
| Compactação (V07) | FEITA: Jogo › Layouts de Jogo › **Compactar falas…** (seção/capítulo, só `owned`, 3 réguas antes de aplicar, uma entrada por seção, compactar de novo reaproveita); critério "seção ≥ 5×" RELIDO (§6.2) |

**Para a V08 (onda 3)**: a lista EXATA do que chega para ela — o que conferir, o que ligar e o que é manual — está na seção
V08, "Entrada da V08 (fim da onda 2)".

### Fim da ONDA 1 (arquiteto da F5 de plantão, W9, 17/10/2026)

**A onda 1 está FEITA**: P01, P03, P04, I01, V02, V04, V05, V06 e V07a, cada uma com verificação independente e correção
final (`local/.cache/w9/<tarefa>.{impl,verify,finalfix}.json`; o que cada uma entregou está na seção dela do CONTRACT do
pacote). O arquiteto de plantão decidiu TODOS os pedidos (`docs/CONTRATO_MUDANCAS.md`, "W9 — F5: fim da onda 1" e "Pedidos
da W9 onda 1"), aplicou os do formato, das configs e os gerais do editor, e o portão GLOBAL ficou verde (17/10, 06h56–07h04: 23 configurações de tipos; 233 arquivos — 232 verdes + 1 pulado (o `e2e-f5`, opt-in) — / 3.874 testes + 6 pulados em 309 s; Prettier verde; logs em `local/.cache/w9/ONCALL/gate-{typecheck,test,lint}.log`).

| Marco que a onda 2 espera | Situação |
|---|---|
| **V02 marco 1** (V03, V05, V09) | PRONTO — `viewSlide` resolvido, `resolvedOf`, `rawSlide`, `timelineSlide`, `inheritanceOf`/`dependentsOf`, `patchObject(…, { scope })`, a Nova Fala vinculada (`insertLinkedLine`), `layout:<id>` e a auditoria dos consumidores (`packages/editor/CONTRACT.md`, V02) |
| **V05 marco 1** (V03) | PRONTO — `layouts.ts` (criar/editar/duplicar/excluir, vagas, comportamento, máquina de escrever, entradas, chat) e os 11 modelos, OCULTOS do Novo projeto; `layout.create({})` = Caixa padrão |
| **P01 marco 1** (P02, "F5 = mesmo palco" do editor) | PRONTO — fonte que resolve no player E na prévia do editor (desde a W9 pelo MESMO `resolvingSlideSource`: fala no evento de slide e `Game.resolved` também na prévia; cadeia que não fecha = aviso) e os ganchos `canSkip`, `lineComplete`, `advance()`, `snapshot()`/`rollback()`, `swipe`, `textScale` (`packages/runtime/CONTRACT.md`, P01) |
| **I01** (P02 nos 3 jogos) | PRONTO — os 3 jogos reimportados com `text.role` (SUB 1.657 caixas + 1.494 etiquetas, Salve 825 + 624, JANTAR 799 + 733; o resto byte a byte igual); o remendo dos 4 testes do editor com o JANTAR real entrou (era a condição do marco) |

O que a onda 2 precisa saber:
- O **formato continua CONGELADO** (a W9 aplicou os pedidos da onda 1: `Intl.Segmenter` reaproveitado, `text.roleAmbiguous`,
  entradas no `remapLayoutIds`, retrato da vaga com o quadro do modelo e `alt` — FORMATO §5.3.3/§5.3.8).
- **Ordem das ondas**: a P01 está no portão global — produtores PODEM gravar campos da F5. `LINKED_BY_DEFAULT` continua
  `false` (a Nova Fala só grava vinculados em projeto que já usa a F5): **a V03 liga** junto com o Painel de Fala gravando
  `line`, com o "Novela visual" com layout (marco 2 da V05) — item novo na seção V03. A **guarda** continua `refuse` por
  padrão (os 4 consumidores aceitam; muda na V08).
- Editor (geral, W9): `store.noteEntry` (frase de DEPOIS do gesto na mensagem da entrada); faixa com **Vínculo**,
  **Personagens** e **Layouts de Jogo**; calha condicional da faixa (`StripLayerDef.useGutter?`); "semelhante" = mesmo papel
  no MESMO kit; `refsOf` sem a herança; Delete de uma base que traria um objeto do mundo de volta = a janela da base.
- Encaminhados: **V03** (`LINKED_BY_DEFAULT`, Novo projeto e roteiros do E14; `speech.newLine` num passo e "Concluir migração
  antes"; Ctrl+1..9/expressão/lado com `line`), **P02** (os ganchos; o piso do reajuste do texto com escala > 1; o
  playthrough longo do ep3 que para no `endShow`), **V09** (o ponto de extensão da Classificação de Slides, pedido com o
  caso dos blocos), **V07** (alvo de toque oculto no verificador; a fidelidade já pula a camada estrutural nos slides com F5).

### Estado de partida — V01 FEITA e REVISADA (arquiteto da F5, W8, 16/10/2026)

**V01 (formato) está FEITA**: é o contrato de todas as tarefas abaixo. Os campos `inherits`, `line`, `overrides`,
`removed` e `layout` (recusados até a F4) existem e valem — **nenhum projeto, save ou build gravado muda**: nada de
`novelo/2`, nada de migração; os 3 jogos importados continuam válidos e resolvem para a MESMA referência (custo zero).
Dois revisores adversariais acharam 5 majors e 9 minors no formato e 18 majors e 3 minors no plano; tudo foi aplicado
no MESMO dia (o que mudou e por quê: FORMATO §5.3.8 e §6 deste plano). Entregue em `packages/format` (detalhe em
`packages/format/CONTRACT.md`, normas em FORMATO §5.3.1–§5.3.8):

| Peça | O que é |
|---|---|
| tipos | `SlideInheritance` (`from`, `ownBackground`), `DialogueLine` (`speaker`, `name`, `expression`, `side`, `runs: LineRun[]`, `clear`, `anchor`, **`fit`** — ajuste da fala longa), `LineRun`, `LineFit`, `ObjectOverride` (+ `fill`, `line`; `text`/`line` aceitam `null`), `Slide.layout: LayoutId \| null`, `Character.side`, `LayoutDef` (`behavior`, `slots: LayoutSlot[]` com `role` `dialogue/speaker/portrait/box/advance`, `tint`, `side`; `typewriter` com **`custom`**, **`entrances`**, `area`, `gap`), `LayoutEffect`, `LayoutEntrance`, `LayoutBehavior`, `LayoutSlotRole`, `LayoutTypewriter`; **`ObjectBase.aliases`** (linhagem da cópia desvinculada); **`PlayerPrefs.autoDelayMs`/`autoPerLetterMs`/`skipUnread`** |
| validador | campos novos com regras do próprio slide (herdar de si mesmo, fundo gravado e ignorado, chave de sobrescrita DESCONHECIDA = erro, sobrescrita/remoção de objeto PRÓPRIO, sobrescrita sem base nem layout, `\r`/`\v` na fala, `fit.fontScale` > 0) e a **GUARDA DA F5**: `validateSlide`/`validateSectionFile`/`assertValid*` RECUSAM os campos por padrão, com mensagem clara; quem resolve passa `{ f5: 'accept' }` (FORMATO §5.3.7) |
| integridade | SOBRE O SLIDE RESOLVIDO: base inexistente (`danglingSeverity`), ciclo, cadeia > `INHERITANCE_MAX_DEPTH` (64); referências locais contra os objetos herdados + do layout; âncora contra o PALCO; órfãs, chave que não vale para o tipo, falante/âncora inexistentes, fala sem lugar, sobrescrita que tira o texto modelo da vaga (avisos); ação de mundo pelo ID da LINHAGEM vale; layouts (vagas no topo, tipo, texto modelo, entradas) e personagens UMA vez cada |
| `resolve.ts` | `resolveSlide(project, id, lookup)` (O(profundidade) por chamada) e `createSlideResolver(lookup)` (cache por VERSÃO; limite de saltos e ciclos conferidos também no acerto; slide sem F5 fora do cache; **`forget(ids)`**), `ResolvedSlide`, `ResolvedLine` (+ `fit`), `inheritanceChain`, `buildDependentsIndex`, **`collectDescendants`**, `hasF5Fields`, `isLinkedSlide`, `overrideApplies`, `characterImage`, `lineText`, `chatMessageId`, `stageBounds`, `InheritanceError`; operações puras **`unlinkSlide`** (Desvincular = congelar o resolvido; `dependents` = TODOS os descendentes, ou `slides` = o documento) e **`promoteDependent`** (+ **`revived`**) com **`pickHeir`** |
| comportamentos de layout | `adv`, `nvl` (página = a cadeia, até `clear`), `chat` (mensagens com ID determinístico, empilhadas na `area`), `balloon` (posição pelo `anchor` do PALCO, rabicho dos presets de balão), `inline`; vagas com tinta da cor do falante, retrato por expressão; efeitos sintetizados: entradas (`start`), máquina de escrever (`appear`/`fade`/**`custom`**), ▶ no fim do texto, entradas (`text`); `raster` deixa de valer com qualquer mudança de aparência |
| regras / percursos | `effectiveIdentity` (identity → raiz da linhagem → id), `effectiveOverride(…, aliases)`/**`effectiveOverrideOf`**, **`answersToId`**; `forEachReference`/`remapIds` cobrindo `inherits.from`, chaves de `overrides`, `removed`, `line.anchor` e links do texto sobrescrito (`aliases` NÃO é referência); `remapIdsWhere`; `forEachAction`/`collectImageRefs`/`collectAssetIds` vendo o que vem por sobrescrita; `forEachLayoutAction`, `collectLayoutAssetIds`, `forEachLayoutReference`, `remapLayoutIds`; **`collectWorldTargets`**/`collectLayoutWorldTargets` (o que o mundo alcança: ações por ID/identidade, `visible`/`textOf` em qualquer expressão) |
| constantes | `INHERITANCE_MAX_DEPTH` = 64, `OVERRIDABLE_KEYS` (12 chaves — a lista ÚNICA), `CHAT_GAP_PT`, `BALLOON_GAP_PT`, `TYPEWRITER_FADE_MS`, `LINE_FALLBACK_STYLE`; `F5_SLIDE_FIELDS` (validate) |
| fixture | `packages/format/fixtures/vn/` (SINTÉTICA: ADV com base e cadeia, passo de encenação, balão, NVL, chat, 2 personagens com sprites) |

**Medido na V01 revisada** (portão do formato e global — números no `packages/format/CONTRACT.md`): propriedades com
TRÊS famílias de mundo sorteado (`plain`, `deco`, e `vn` = layouts ADV/NVL/chat/balão/inline com vagas, falas com
personagens/expressões/lado/página nova/âncora/ajuste, máquina de escrever com modelo e entradas, `raster`, `identity` e um
MUNDO sorteado) — resolver(cadeia) = modelo ingênuo no palco e as invariantes de cada comportamento nas vagas; palco
independente da ordem/cache (inclusive o limite numa cadeia > 64); desvincular = congelar o resolvido em TODO o mundo
(netos inclusive), integridade sem erro, mundo e identidade efetiva da cópia = os do original, também na 2ª
desvinculação; promover não muda o palco de ninguém a menos dos `revived` (conferidos COM os ocultos); copiar a família
preserva o palco (60 sementes no portão; a rodada longa `F5_SEEDS=2000` deu 6.673 casos verdes em 110 s — 16.828
desvinculações, 2,1 % recusadas pelo caso documentado, 4.828 de cópia de cópia; 5.998 promoções, 0 recusadas, 1.066 com
`revived`). Desempenho (desktop, máquina com a outra trilha rodando): 1.000 falas ADV com layout (vagas, máquina
de escrever, entradas) e fala sobre uma base de 50 objetos resolvem em ~50–75 ms a frio (~60 µs por fala) e ~1 ms com
cache; 1.024 falas em páginas NVL de 64: ~40–70 ms com o resolvedor × ~160–460 ms com `resolveSlide` por slide (O(profundidade):
consumidor em lote usa o resolvedor); integridade de 1.000 falas 60–200 ms; re-resolver tudo depois de editar a base 2–7 ms.
Tamanho: uma fala vinculada grava ~400–500 bytes contra 5,8–17 KB do resolvido.

**O formato volta a ficar CONGELADO para a ONDA 1 da F5** (como na F0): só o arquiteto da F5 de plantão muda
`packages/format/**`; agentes pedem na própria seção do CONTRACT (com o caso SINTÉTICO que falha).

**O que NÃO está feito** (é o resto deste plano): nenhum consumidor resolve ainda (runtime, verificador, build,
editor) — e, pela guarda, todos RECUSAM um projeto com campos da F5 até trocarem para `{ f5: 'accept' }`; nenhum produtor
grava os campos novos. A ordem das ondas continua obrigatória (FORMATO §5.3.7): **o editor só grava slides vinculados
depois que a P01 entrar** (o F5 do editor e o celular precisam mostrar o mesmo palco).

### Lista de entrada (pedidos ADIADOS para a F5 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W6/W7/W8")

| Origem | Pedido | Vai para |
|---|---|---|
| E15 (3) | a sessão de texto rotear o Ctrl+Enter ao registro (hoje: `speech/stage-keys.overlay.tsx`) | V03 |
| E11 (2) | `applyRunChange` com passos extras no MESMO commit (link de trecho = 1 entrada) | V03 (mexe na sessão de texto) |
| E13 (9), E02 (8) | ação do store para mudar o documento FORA da história (`rebaseProjectId`/`raiseContentVersion` são contornos) | V02 (troca a implementação do store junto com o slide visto) |
| E06 (4), E15 (2) | `TextBody.role` `dialogue`/`speaker` nos importados | **I01** (o importador marca pelos perfis, já na onda 1 — pergunta 7) e V07 (a compactação usa) |
| E12 (5) | telas do player reaproveitáveis (pausa, slots, cartão, controles) num ponto de entrada sem o boot | P02 |
| GAMES (5) | legibilidade das cartas no celular (lupa por toque longo) | P02 |
| E14 (pendência) | mandar ao celular os bytes de imagens/sons ainda não gravados ("Jogar no Celular") | V08 (ou o arquiteto do editor; hoje a janela avisa e oferece "Salvar agora") |
| E08 (3), editor (8) | `Fill { type: 'background' }` para o `useBgFill` | **ADIADO de novo** — emenda 2 do formato (§7): exige render + migração por `origin.raw`, fora do caminho da VN |
| E06 (3) | guias de desenho no projeto | **ADIADO** (ninguém pediu de novo; continua no navegador por projeto) |

## 1. Regras para todas as tarefas

As do PLANO_F0 §1 valem integralmente (donos disjuntos, portão por tarefa, pedidos, fixtures sintéticas, nada de
`npm install`, nada de commit). As do PLANO_F4 §1 valem para TODA tarefa do editor (comandos do documento, `UiCommand`
com os IDs planejados, painéis/sobreposições/camadas por arquivo de tarefa, slide visto, edição pendente, medir no
build de produção). Específicas da F5:

1. **A semântica mora no formato** (`packages/format/src/resolve.ts`, FORMATO §5.3). Ninguém reimplementa herança,
   vagas, acúmulo NVL/chat, máquina de escrever, entradas, desvincular, promoção, linhagem ou alvos do mundo: use
   `resolveSlide`/`createSlideResolver`, `unlinkSlide`, `promoteDependent`/`pickHeir`, `characterImage`,
   `effectiveIdentity`/`effectiveOverrideOf`/`answersToId`, `collectDescendants`, `collectWorldTargets`… Faltou algo ou
   achou um caso errado? Pedido ao arquiteto da F5 (com o caso sintético que falha) e siga com um contorno.
2. **Consumidor lê o RESOLVIDO; produtor grava o CRU.** Render, runtime, verificador, build, fidelidade e o editor ao
   desenhar/selecionar usam `ResolvedSlide.slide`; o que é gravado (seções, `project.json`) é sempre o slide cru, pela
   serialização canônica. Nenhum código fora de `packages/format`, de `editor/src/doc/` e das pastas da V02/V07 lê
   `inherits`/`overrides`/`removed` direto (teste de contrato do V02).
3. **Guarda e ordem.** Quem passa a RESOLVER troca a validação para `{ f5: 'accept' }` no MESMO lugar (P01: `game.ts` e
   a fonte da prévia; P04: `cli/src/config.ts` e `server-preview.ts`; V02: `io/open.ts`, `io/save.ts`, `io/fs.ts`,
   `preview/doc-source.ts`; P03: o carregamento do verificador) — nunca antes de resolver. Nenhum produtor grava campo
   da F5 antes da P01 estar no portão global (FORMATO §5.3.7). Até lá a V02 e a V05 trabalham com o documento em memória,
   em testes e em modelos OCULTOS (fora do Novo projeto); o portão do editor confere que o modelo "Novela visual" do Novo
   projeto e os projetos gravados pelos testes de aceitação do E14 continuam SEM campos da F5 enquanto a P01 não entrar.
   Trocar o "Novela visual" para o modelo com layout é um passo EXPLÍCITO da V05, depois da P01 (marco 2) — **W9: a
   P01 está no portão global; o passo (com `LINKED_BY_DEFAULT = true`) foi ENCAMINHADO à V03** (§0, "Fim da onda 1") — **FEITO na onda 2** (a camada de VN está ligada nos projetos novos).
4. **Fixtures SINTÉTICAS** (`packages/format/fixtures/vn`, geradores com semente — o de `format/test/f5-properties.test.ts`
   serve de modelo, inclusive o mundo sorteado). Dados reais só lendo `local/` com `it.skipIf(!existsSync(...))`, copiados
   para pasta temporária. Os modelos de layout da V05 RECRIAM o estilo (forma, cor, posição, comportamento, animação) —
   nenhuma imagem, fonte, texto ou nome dos jogos entra em `packages/` (CLAUDE.md, inegociáveis 2–4).
5. **Depois de cada comando que toca vínculo** os testes conferem `validateProject` + `validateSectionFile(…, { f5:
   'accept' })` + `checkProjectIntegrity` sobre o que seria gravado E resolvem a FAMÍLIA inteira (base + TODOS os
   descendentes) sem `InheritanceError`; desfazer devolve o documento igual (`toEqual`).
6. **Palco nunca depende do caminho** (análise §5.4.3): nenhuma tarefa introduz estado de palco que dependa de por onde
   o jogador chegou. Estado de jogo continua no MUNDO (`world.objects`), aplicado depois da resolução, como em qualquer
   slide — com a linhagem (`effectiveOverrideOf`).
7. **O alcance nunca é invisível.** Toda edição que pode mudar MAIS de um slide mostra, no MESMO gesto, onde mudou
   ("mudou também 11 falas que herdam deste slide — Ctrl+Z desfaz") e o seletor de alcance está SEMPRE à vista (barra de
   status e Painel de Fala), com o valor atual; nada de escolha lembrada escondida.
8. **Projetos sem layout (Fala v0) são cidadãos de primeira classe.** O JANTAR importado e os projetos criados na F4
   não têm layout nem `line`: Nova Fala, Modo Roteiro, histórico e tamanho do texto funcionam pela caixa da Fala v0
   (`text.role` ou o "semelhante" do E06) até alguém compactar ou criar um layout. Num projeto "em migração", criar
   slides é mudança estrutural: o editor pede **Concluir migração** antes (EDITOR §8.4), com a explicação.
9. **Nomes na interface** (pt-BR, os da análise §4.3): Nova Fala, Novo passo de movimento, Desvincular, Restaurar
   herança, "Aplicar a: Só nesta fala / Daqui em diante / Sequência toda / Todas as falas com o layout X", Duplicar
   fala, Duplicar como slide comum, Nova Fala na cena…, Painel de Fala, Modo Roteiro, Personagens, Layouts de Jogo,
   Slide Mestre, zonas de música. Nada de número de tarefa nem caminho de documento no build do usuário.
10. **Saves**: slide vinculado é um slide como outro qualquer; nenhuma mudança em `SaveData` (`SAVE_FORMAT_VERSION`
    continua 1). Excluir uma base = `promoteDependent` + `redirects.slides[base] = herdeiro` (FORMATO §5.3.6, EDITOR §8.7).
11. **Desempenho**: medir no BUILD DE PRODUÇÃO (editor/player), dentro da página, p95, mediana de 3, carga registrada;
    Android = Edge emulado 800×360 com toques reais (DECISOES #1; o aparelho de verdade é MANUAL, com o Erick).
12. Portão da tarefa: `npm run gate -- <pacote> --paths <seus caminhos>`; o portão GLOBAL é do arquiteto de plantão e
    da V08.

## 2. Ondas

```
V01 FORMATO (FEITA e REVISADA, W8) ─┬─► ONDA 1 (já pode começar, em paralelo)
                                    │    P01 RUNTIME E RENDER RESOLVEM (+ ganchos do player)   P03 VERIFICADOR SOBRE O RESOLVIDO
                                    │    P04 BUILD, CLI E FIDELIDADE (*)                         I01 IMPORTADOR MARCA PAPÉIS DE FALA
                                    │    V02 NOVA FALA E HERANÇA NO EDITOR (núcleo)              V04 PERSONAGENS
                                    │    V05 LAYOUTS DE JOGO (**)                                V06 ZONAS DE MÚSICA
                                    │    V07a COMPACTAÇÃO — detecção PURA (sem gravar nada)
                                    │
                                    ├─► ONDA 2 (depois das dependências)
                                    │    V03 PAINEL DE FALA + MODO ROTEIRO (V02 marco 1, V05 marco 1)
                                    │    P02 PLAYER DE VN (P01 marco 1, I01)
                                    │    V09 FAIXA COM BLOCOS DE FALAS (V02 marco 1)
                                    │    V07 COMPACTAÇÃO OPCIONAL DOS IMPORTADOS (V02, V04, V05, V07a, P03)
                                    │
                                    └─► ONDA 3: V08 ACEITAÇÃO DA F5 (todas)
(arquiteto da F5 de plantão: pedidos ao formato, CONTRATO_MUDANCAS, integração, portão GLOBAL)
```

(*) A P04 mexe em `@novelo/assets` e `@novelo/cli`, onde a trilha de ÁUDIO da W8 (ffmpeg, DECISOES #20) está
trabalhando: começa quando essa trilha liberar os dois pacotes (registro no CONTRATO_MUDANCAS). **Liberados no
fechamento da W8** (CONTRATO_MUDANCAS, "W8 — fechamento"): a P04 está pronta para começar. (**) A V05 começa pelos
comandos de layout (dados do projeto), modelos OCULTOS e o menu Layout ▾; o palco do Slide Mestre espera o **marco 1 da
V02**; trocar o modelo "Novela visual" do Novo projeto espera a P01 (marco 2 da V05).

**Marcos antecipados (dependências "macias", como no PLANO_F4 §2) — os três PRONTOS no fim da onda 1 (W9, §0):**
- **V02 marco 1** (primeiro terço da V02, anunciado no CONTRACT do editor): `viewSlide` resolvido + `resolvedOf` +
  **`rawSlide`** (os campos do slide CRU, para quem GRAVA campos de slide) + a **auditoria dos consumidores de
  `viewSlide`** (exibe × grava, dono, pedidos), `inheritanceOf`/`dependentsOf` reais, `patchObject(…, { scope })` com os
  alcances, `newLinkedSlide` e o pseudo-slide `layout:<id>` (o Slide Mestre edita os objetos do layout pelas MESMAS
  operações). V03, V05 e V09 constroem em cima disso.
- **V05 marco 1**: comandos `layouts.ts` (criar/editar/duplicar/excluir layout, vagas, comportamento, máquina de
  escrever, entradas) e os modelos (OCULTOS até a P01) — a V03 precisa de um layout para a fala aparecer.
- **P01 marco 1**: `SlideSource` resolvido no player e na prévia do editor (`createGame` com fonte em memória) **e os
  ganchos do player de VN** (`canSkip`, "fala completa", `advance()`/`rollback(snapshot)` públicos, arbitragem toque ×
  arrasto) — o critério "F5 = mesmo palco" das tarefas do editor e a P02 esperam por ele.

**Esqueleto do arquiteto do editor — FEITO (W9, 16/10/2026; decisão do fechamento da W8, `docs/CONTRATO_MUDANCAS.md`
"Pedidos da W8"):** os pontos de extensão pedidos na revisão existem, no molde do E00 — cada um é um arquivo da TAREFA
recolhido por `import.meta.glob`, com contrato tipado (o `ext.ts` da área) e exemplo testado
(`editor/test/f5-extension-points.test.tsx`); nenhuma tarefa edita `AnimationPane`/`FormatPane`/`SelectionPane`/
`ThumbnailPane`/`SlideSorter`/`StatusBar`/`Shell`/`tabs.ts` para entregar o que segue (detalhe, regras e limites:
`packages/editor/CONTRACT.md`, "Estado W9"). Os contornos do §3 (menu de contexto, camada própria por cima da lista
virtualizada) deixam de ser necessários para estes pontos; o pedido da W8 está atendido.

| Tarefa | Arquivo dela → exportação | Para quê |
|---|---|---|
| V02 | `src/panes/animation/typewriter-row.tsx` → `ANIMATION_EXTENSIONS` | linha FIXA "Máquina de escrever do layout" (e entradas) no Painel de Animação — não selecionável/arrastável/apagável, com botão de comando (ex. `view.master`); `timelineSlide` = a lista editável vem do CRU (`rawSlide`) |
| V02 | `src/link/*.status.tsx` → `STATUS_ITEMS`; `src/link/*.ribbon.tsx` → `RIBBON_CONTROLS` com ID `link.scope` | seletor de alcance SEMPRE à vista na barra de status (regra 7) e na faixa (Jogo › Fala › "Aplicar a", já planejado) |
| V02 (opcional) | `src/link/*.format.tsx` → `FORMAT_SECTIONS` | seção "Herança" no Formatar com **Restaurar herança** (o ponto no Formatar que a V02 pedia, por seção) |
| V04 | `src/panes/format/pose.tsx` → `FORMAT_SECTIONS` | **Pose ▾** no começo da guia Imagem de um sprite de personagem |
| V05 | `src/panes/selection/roles*.tsx` → `SELECTION_ROLES` (+ `roles.menu.ts` → `MENU_ITEMS`) | selos de papel ("Fala", "Nome", "Retrato", "Caixa", "Avançar") no Painel de Seleção, clicáveis, e faixa opcional no topo |
| V06 | `src/music/zones/*.strip.tsx` → `STRIP_LAYERS` | zonas de música numa CALHA da faixa de miniaturas (bordas arrastáveis com `data-strip-interactive`) |
| V09 | `src/thumbnails/blocks/*.strip.tsx` → `STRIP_LAYERS` | selos "vinculada a N"/"base de N" (faixa e Classificação), realce da família, blocos recolhíveis (linha `custom`: a faixa cuida de rolar, soltar, seguir o ativo e do arrastar da família) |

IDs reservados para a V02 (o lugar na faixa é pedido; até lá, menu de contexto): `link.unlink` (Desvincular),
`link.restore` (Restaurar herança), `speech.newStep` (Novo passo de movimento) — comandos em `commands-ui/link.commands.ts`
(arquivo novo da V02). Limites (pedidos, se precisar): a auditoria do marco 1 da V02 continua dona de `animation/view.ts`,
da aba Animações e de `doc/commands/animation.ts` (leem o visto); na Classificação de Slides só os selos valem (zonas e
blocos lá = pedido). O `FINDING_TEXT` dos códigos `vn.*` vai junto com a P03 (os códigos nascem lá).

| Tarefa | Depende de | Situação (fim da onda 2, W9, 17/10; V08 no fechamento, 18/10) |
|---|---|---|
| P01 | V01 | **FEITA** (onda 1; marco 1 pronto; critério (d) relido — §6) |
| P03 | V01 | **FEITA** |
| P04 | V01 (a trilha de áudio liberou `assets`/`cli` no fechamento da W8) | **FEITA** |
| I01 | V01 (só `TextBody.role`, que existe desde a F0) | **FEITA** (os 3 jogos reimportados com `text.role`) |
| V02 | V01 (P01 só para os critérios no F5/celular) | **FEITA** (marco 1 pronto) |
| V04 | V01 (comandos de personagem do E01 já existem) | **FEITA** |
| V05 | V01; V02 marco 1 para o Slide Mestre no palco; P01 para trocar o "Novela visual" | **FEITA** (marco 1 pronto; marco 2 pronto e DESLIGADO → V03) |
| V06 | — (só lê `bgm`) | **FEITA** |
| V07a | V01 | **FEITA** (o roteiro "Para a V07" conferido nos 3 jogos) |
| V03 | V02 marco 1, V05 marco 1 (V04 macia: expressão/lado) | **FEITA** (onda 2; a camada de VN LIGADA nos projetos novos) |
| P02 | P01 marco 1 (ganchos e `line` no evento de slide), I01 (para os 3 jogos) | **FEITA** (onda 2; os 3 tamanhos nos 3 jogos fecharam com o piso do render — §6.2) |
| V09 | V02 marco 1 | **FEITA** (onda 2; blocos na Classificação ADIADOS — §6.2) |
| V07 | V02, V04, V05, V07a, P03 | **FEITA** (onda 2; "seção ≥ 5×" relido — §6.2) |
| V08 | todas | **FEITA** (onda 3, 17–18/10; verificação `needs_fixes` → correção final com os 2 majors corrigidos; arquivos fora da matriz RATIFICADOS — §3) — **F5 FECHADA** (§0) |

## 3. Matriz de propriedade

| Caminho | Dono |
|---|---|
| `packages/format/**`, `docs/FORMATO.md`, `docs/PLANO_F5.md`, `docs/EDITOR.md` §12, `docs/ROADMAP.md` (seção F5), `docs/CONTRATO_MUDANCAS.md`, `packages/format/CONTRACT.md` | arquiteto da F5 (plantão) |
| `packages/runtime/src/**` (menos `core/reader.ts`), `packages/render/src/**`, `runtime/test/**` e `render/test/**` (arquivos novos `*f5*`, e os existentes que precisar), seções P01 dos CONTRACT do runtime e do render | P01 |
| `packages/player/src/**` (inclusive `offline.ts`), `packages/player/test/**`, `packages/runtime/src/core/reader.ts` (novo: histórico de falas, lidos, auto), seção P02 do CONTRACT do player | P02 |
| `packages/verify/src/**`, `packages/verify/test/**`, seção P03 do CONTRACT do verify | P03 |
| `packages/assets/src/plan.ts`, `assets/test/plan*.test.ts`, `packages/cli/src/commands/{build,report}.ts`, `packages/cli/src/{config,server-preview,cover}.ts` (só a guarda e o resolvido), `cli/test/*f5*`, `tools/fidelity/**` | P04 |
| `packages/importer/src/**` (só a marcação de papéis: regras de perfil e heurística), `packages/importer/test/*role*`, perfis em `local/` (privados), seção I01 do CONTRACT do importador | I01 |
| editor: `src/doc/slide-view.ts` (implementação F5 + `rawSlide`), `src/doc/store.ts` (só a ação fora da história, E13 (9)), `src/doc/ids.ts` (cópia independente tira `aliases`), `src/doc/commands/link.ts` (novo), `src/doc/commands/slides.ts` (duplicar/excluir/mover com vínculo), a função `newLine` de `src/doc/commands/speech.ts` (só na onda 1; depois volta à V03), `src/link/**` (seletor e barra do alcance, Desvincular, Restaurar herança, menus), `src/panes/selection/**` (corrente; menos `roles*`), `src/preview/doc-source.ts`, `src/panes/animation/typewriter-row.tsx` (novo: a linha fixa da máquina de escrever do layout — ponto de extensão pedido ao arquiteto do editor), `src/io/{open,save,fs}.ts` (só a guarda `{ f5: 'accept' }`), `test/{doc-link,link}*.test.*`, `e2e/V02-*.ts` | V02 |
| editor: `src/speech/**` (menos `characters.overlay.tsx`), `src/script/**` (Modo Roteiro), `src/doc/commands/speech.ts` (menos `newLine` na onda 1), `src/commands-ui/speech.commands.ts` (menos a entrada `speech.characters`), `test/{speech,script}*.test.*`, `e2e/V03-*.ts` | V03 |
| editor: `src/speech/characters.overlay.tsx` (a janela Personagens que já existe) e a entrada `speech.characters` de `src/commands-ui/speech.commands.ts`, `src/panes/characters/**`, `src/characters/**`, `src/doc/commands/characters.ts` (novo: sprites, expressões, lado; os básicos continuam em `commands/project.ts`), `src/panes/format/pose.tsx` (novo: Pose ▾ — ponto de extensão pedido ao arquiteto do editor), `test/characters*.test.*`, `e2e/V04-*.ts` | V04 |
| editor: `src/layouts/**` (Slide Mestre, Novo Slide ▾, Layout ▾, Criar layout a partir da seleção), `src/doc/commands/layouts.ts` (novo), `src/panes/selection/roles*` (papéis no Painel de Seleção — ponto de extensão do V02), `templates/**` (modelos de layout + "Novela visual" com layout), `test/layouts*.test.*`, `e2e/V05-*.ts` | V05 |
| editor: `src/music/zones/**`, `src/doc/commands/music-zones.ts` (novo), `test/music-zones*.test.*`, `e2e/V06-*.ts` | V06 |
| editor: `src/compact/**`, `src/doc/commands/compact.ts` (novo), `test/compact*.test.*`, `e2e/V07-*.ts` | V07 (V07a = `src/compact/detect.ts` + testes) |
| editor: `src/thumbnails/blocks/**` (novo: selos, realce da família, blocos recolhíveis — camada pelo ponto de extensão da faixa), `test/thumbnail-blocks*.test.*`, `e2e/V09-*.ts` | V09 |
| editor: `e2e/V08-*.ts`, `test/v08-*.test.ts`; `docs/TESTE_COM_PESSOAS.md` (seção nova da F5) | V08 |
| editor (RATIFICADO no fechamento, W9 18/10 — liberados à V08 pelo plantão da onda 3 para corrigir o que a aceitação achou): `src/clipboard/{package,actions,state}.ts`, `src/doc/commands/{arrange,link,speech}.ts`, `src/doc/slide-view.ts`, `src/status/StatusBar.tsx`, `src/layouts/master.overlay.tsx`, `src/ribbon/tabs.ts` (1 item: `speech.refitLines`), `src/commands-ui/speech.commands.ts`, `src/speech/{fit,refit-all}.ts`, `src/speech/refit-all.overlay.tsx`; roteiros `e2e/{V05-master,E02-save-recover,E06-arrange-clipboard,E11-jantar-patterns,E14-engineering}.ts` | V08 (até o fechamento; agora LIBERADOS ao arquiteto do editor) |
| editor: `src/ribbon/{tabs,controls}.ts`, `src/commands-ui/{builtin,registry,shortcuts}.ts`, `src/app/**`, `src/thumbnails/**` (menos `blocks/**`; pontos de extensão), `src/panes/format/**` (menos `pose.tsx`), `src/panes/animation/**` (menos `typewriter-row.tsx`), `e2e/support.ts`, `docs/EDITOR.md` (fora do §12), `docs/PLANO_F4.md`, configs do pacote | arquiteto do editor (plantão): **pedido** — item NOVO na faixa, ponto de extensão novo |

Comandos de interface com ID JÁ planejado (use o MESMO ID, PLANO_F4 §1.2): `speech.newLine` (Nova Fala, Ctrl+Enter),
`speech.script` (Modo Roteiro), `speech.characters` (Personagens — V04), `view.master` (Slide Mestre), controles
`slide.newMenu` (Novo Slide ▾, botão dividido) e `slide.layout` (Layout ▾). Itens novos de MENU DE CONTEXTO são livres
(`<área>/<nome>.menu.ts`); item novo na FAIXA (Desvincular, Restaurar herança, Novo passo de movimento, seletor de
alcance) é pedido ao arquiteto do editor, com o contorno do menu de contexto e da barra de status até lá.

---

## P01 RUNTIME E RENDER RESOLVEM — `runtime/src/**`, `render/src/**`

- **Ler:** FORMATO §5.3 (§5.3.7 = a sua tabela), §6 (`aliases`), §7.4 (Morph), §8; ARQUITETURA §6 e §13;
  `runtime/src/dom/game.ts` (`SlideSource`, `createFetchSlideSource`) e `game-runtime.ts` (troca de slide, pré-carga).
- **Fazer:**
  - **Fonte resolvida**: `createFetchSlideSource` guarda os pedaços CRUS e devolve o resolvido por UM `createSlideResolver`
    da fonte; `get(id)` busca os pedaços da cadeia em laço (`inheritanceChain(id).missing` = o próximo); `prefetch(ids)`
    inclui as cadeias; ao despejar um pedaço do LRU, `resolver.forget(slides do pedaço)`. Um invólucro exportado
    (`resolvingSlideSource(inner, project)`, nome livre) para a fonte EM MEMÓRIA da prévia do editor e dos testes — o
    mesmo código nos dois. **Guarda**: `game.ts:411` passa a validar com `{ f5: 'accept' }` NO MESMO commit em que resolve.
  - `InheritanceError` na carga = slide que não carrega (mensagem + saída, ARQUITETURA §13; nunca tela preta).
  - **Linhagem e identidade efetiva nos pontos que leem o mundo** (lista conferida no código da W8):
    `render/src/node.ts:216` (montagem com o mundo) e `runtime/src/core/state.ts:400`/`actions.ts:842` →
    `effectiveOverrideOf(world, o)`; `core/actions.ts:880-890` (`visible()`/`textOf()`) e `handlesFor` do
    `dom/game-runtime.ts` (achar o objeto no palco pelo ID da ação) → `answersToId` + `effectiveOverrideOf`; a ação de
    mundo por ID que roda NO slide desvinculado (o ID original não está mais no palco) atualiza a VISÃO da cópia na hora;
    `prepareTimeline` (`dom/game-runtime.ts:906`) → o estado do mundo pela linhagem; **Morph regra 1**
    (`core/morph.ts:75`, hoje exige `identity` nos dois lados) → `effectiveIdentity(a) === effectiveIdentity(b)`.
    Teste com o par da fixture e com cópia de cópia.
  - **Mundo**: teste que `hide`/`setPos`/`setText` num objeto HERDADO vale em toda a cadeia e na cópia desvinculada
    (linhagem), e que save/carga no meio da sequência dá o mesmo palco.
  - **Efeitos do layout**: os sintetizados são efeitos comuns — confirmar com teste que a velocidade do jogador
    (`typewriterSpeed`), "1º toque completa" (§5.1) e o "pular" valem neles (inclusive `custom` e entradas), e que o ▶
    aparece no fim.
  - **Evento de slide com a fala** (aditivo): `GameEvent 'slide'` ganha `line?: ResolvedLine` e `lines?` (o histórico
    da P02 lê daqui), e a pré-carga das imagens usa o RESOLVIDO (retratos e sprites por sobrescrita).
  - **Ganchos do player de VN (marco 1; a P02 não edita `game-runtime.ts`)**: `canSkip(slideId)` consultado pelo
    pipeline de pular (`onSkip`, `dom/game-runtime.ts:1209`) — a P02 injeta a regra "só o lido"; evento "fala completa"
    (fim da máquina de escrever/entradas, para o Auto); `advance()` e `rollback(snapshot)` públicos (voltar fala =
    restaurar o instantâneo de ENTRADA, `snapshotSave`/`restoreSave`); arbitragem toque × arrasto vertical (o histórico
    abre por arrasto só com limiar e nunca em slide com hover por arrasto).
  - **Render**: nada da F5 entra no render (ele só recebe o resolvido). Aditivo para a P02: escala de texto do jogador
    para objetos com `text.role` `dialogue`/`speaker` (`RenderOptions`, nome livre) que, com `textScale ≠ 1`, REAJUSTA a
    caixa medindo no DOM (como o ajuste do E09: encolhe a fonte até caber, nunca transborda).
- **Pronto quando:** (a) na fixture `vn` e num projeto SINTÉTICO de 1.000 falas (gerador com semente; 10 bases, cadeias
  NVL de 30), cada slide montado no player tem exatamente os objetos e poses do resolvido (comparação pelas handles,
  happy-dom) e no Edge (e2e do player); (b) ir direto ao meio de uma sequência (goto, carregar save, `?slide=`) = mesmo
  palco que chegar em sequência, conferido em 50 slides sorteados; (c) Morph entre falas mexe só o sprite sobrescrito (o
  resto casa por ID e não se move) e casa a cópia desvinculada — e a cópia de cópia — pela identidade efetiva; (d)
  desempenho: a resolução NA TROCA de slide ≤ 1 ms p95 no Android emulado (CPU 4×) e a resolução A FRIO ≤ 1 ms p95 com
  CPU 1× (o custo de resolver; a frio com CPU 4× REGISTRADA ao lado de um laço de controle — W9, §6) e troca de slide de
  um vinculado ≤ a de um slide comum + 5 ms (p95, build do player); **memória**: jogar 300 slides do SUB em sequência com o LRU de 8 pedaços mantém
  `resolver.size` = 0 (nenhum F5) e o heap no mesmo patamar de antes (±5 %); num projeto sintético de 1.000 falas, o
  `size` nunca passa dos slides dos pedaços vivos; (e) **os 3 jogos importados sem nenhuma diferença**: e2e do player
  verdes, `resolve` devolve a MESMA referência (0 cópias), tempos de troca dentro do ruído da medição atual; (f) um
  projeto com campos da F5 num build ANTIGO do player (sem a P01) recusa com a mensagem da guarda (teste com a fonte em
  memória e o validador padrão).
- **Testes:** `runtime/test/core-f5*.test.ts`, `runtime/test/dom-f5*.test.ts` (`// @vitest-environment happy-dom`),
  `render/test/*f5*.test.ts`, e2e do player com o projeto sintético.

## P02 PLAYER DE VN — `player/src/**`, `runtime/src/core/reader.ts`

- **Depende de:** P01 marco 1 (ganchos e o evento de slide com `line`); I01 para os critérios nos 3 jogos. Começa pelas
  telas reaproveitáveis (E12 (5)) e pelas preferências (`PlayerPrefs.autoDelayMs`, `autoPerLetterMs`, `skipUnread` —
  JÁ existem no formato).
- **Ler:** FORMATO §5.1 (avanço, toque), §5.3.2, §10.3; DECISOES #1 e #8; `player/src/{app,ui,pausespot,offline}.ts`;
  análise §4.4.
- **Fazer:**
  - **Histórico (backlog)**: as falas vistas na sessão (`ResolvedLine`: nome na cor do falante, texto), abrindo por um
    item do menu rápido, roda do mouse para cima ou arrasto para baixo (com limiar; nunca em slide com hover por
    arrasto); tocar numa fala do histórico NÃO navega (v1). Em jogo importado sem `line`, o histórico mostra o texto das
    caixas com `text.role: 'dialogue'` e o nome da `speaker` mais próxima — a I01 marca os papéis já na onda 1, então os
    3 jogos têm histórico SEM compactar.
  - **Pular só o lido**: Ctrl segurado / ⏩ avança só por slides já vistos (`PlayerProfile.seen`, regra no `canSkip` da
    P01), parando em slide novo, escolha, módulo/desafio, campo de texto e slide sem avanço; `skipUnread` = "pular tudo"
    (desligado por padrão).
  - **Auto**: avança no evento "fala completa" + `autoDelayMs + letras × autoPerLetterMs`; para em escolha, módulo e
    campo de texto.
  - **Voltar fala**: `rollback` ao INSTANTÂNEO DE ENTRADA do slide anterior do histórico (o mesmo do autosave); não
    atravessa minigame/desafio nem a entrada de capítulo (pergunta 3, §5).
  - **Tamanho do texto** (3 níveis) pela escala do render (P01, que reajusta a caixa); **modo leitura em retrato**: no
    celular em pé, slide de fala mostra o palco em cima e a fala grande embaixo (folha de leitura) — as VAGAS do palco
    somem (o texto não aparece duas vezes) e a folha segue a MESMA máquina de escrever (o 1º toque completa); os outros
    slides continuam pedindo para girar.
  - **Lupa por toque longo** (GAMES (5) — as CARTAS da batalha são grupos de formas com texto, não imagens): toque ≥ 500
    ms amplia a REGIÃO sob o dedo, focando o grupo mais acima com texto < 12 px CSS (nunca um fundo de tela cheia: 370
    slides do ep1 do SUB têm foto de tela cheia); `contextmenu` e `-webkit-touch-callout` bloqueados no palco; toque curto
    continua sendo toque.
  - **Controles no 800×360**: ⏩, Auto, Histórico e Voltar entram num **menu rápido recolhível** (UM alvo de 44 px) fora
    das vagas do layout e dos objetos `ui` (retângulos do resolvido), junto do ⚙/⛶ da W7; botão Voltar do Android =
    fecha o histórico/a lupa/a pausa (nunca sai do jogo sem perguntar).
  - **Offline por capítulo** (`offline.ts`): planejar o download sobre a FAMÍLIA resolvida — pedaços extras das bases
    em outra seção/capítulo (`inheritanceChain`), assets dos layouts (`collectLayoutAssetIds`) e retratos/sprites das falas
    (`characterImage`), além do que já baixa.
  - **Telas reaproveitáveis** (E12 (5)): pausa, slots, cartão e controles num ponto de entrada sem o boot (a prévia do
    editor usa).
- **Pronto quando:** no Edge emulado (Android 800×360, toques reais) e no PC: histórico de 50 falas abre em ≤ 100 ms
  (p95) com nomes e cores certos — também no SUB ep3 (cópia, skipIf), com os nomes das etiquetas; num capítulo sintético
  de 100 falas com 50 lidas, o pular para na 51ª e nunca passa por escolha/módulo (teste e2e); auto respeita o atraso
  configurado (±50 ms); voltar 10 falas e avançar de novo dá o MESMO mundo (estado igual, `toEqual`); os 3 tamanhos de
  texto sem transbordo na fixture E numa amostra de 30 falas de cada jogo (cópias, skipIf); retrato 360×800: fala legível
  (texto ≥ 16 px CSS) sem girar e sem texto duplicado; lupa numa cópia do ep1.s375: o Desc ampliado fica ≥ 16 px CSS e o
  toque curto continua jogando a carta; menu rápido com 0 sobreposição com vagas e objetos `ui` (medido pelos retângulos
  do resolvido em 30 slides de cada jogo); baixar o capítulo da fixture `vn`, desligar a rede e jogar até o fim com 0
  imagem quebrada; DECISOES #8 intacta (1º toque completa o typewriter, pausa em todo lugar); os 3 jogos jogados de novo
  nos roteiros da W7 sem regressão.
- **Testes:** `player/test/{backlog,skip,auto,rollback,portrait,zoom,offline-f5,quickmenu}*.test.ts`, e2e móvel.

## P03 VERIFICADOR SOBRE O RESOLVIDO — `verify/src/**`

- **Ler:** FORMATO §5.3.3 (mundo × objetos do layout), §5.3.7; `verify/src/{model,verify,flow,touch,assets}.ts`;
  `docs/VERIFICACAO.md`.
- **Fazer:**
  - `buildModel` guarda o slide RESOLVIDO de cada slide (`slides`) e o cru (`raw`), com UM `createSlideResolver`;
    fluxo, alvos de toque, fontes, assets e privacidade rodam sobre o resolvido (uma ação de objeto herdado existe em cada
    slide da cadeia — o relatório cita o slide onde o objeto é DEFINIDO, para não repetir N vezes); assets de
    `Character.icon/sprites` e dos layouts; validação com `{ f5: 'accept' }`.
  - Códigos novos (`VERIFY_CODES`, título/explicação no `FINDING_TEXT` do E13 — pedido ao arquiteto do editor):
    `vn.chainNearLimit` (cadeia ≥ 56 de 64 saltos), `vn.layoutUnused`, `vn.characterUnused` (info),
    `vn.portraitMissing` (vaga de retrato e personagem sem imagem), `vn.balloonNoAnchor`, `vn.overrideNoop`
    (sobrescrita igual ao herdado — "limpar"), **`vn.worldOnLayoutSlot`** (ação de MUNDO — `collectWorldTargets` — num
    objeto do layout: passa por cima da fala em todas as falas seguintes) e **`vn.worldPoseVsOverride`** (alvo de `setPos`
    do mundo que também tem pose por sobrescrita: o mundo anula os passos de movimento seguintes). O que já é da
    integridade (base inexistente, ciclo, órfãs, fala sem lugar) NÃO se repete.
- **Pronto quando:** os 3 jogos dão EXATAMENTE os mesmos achados de antes (contagem e códigos; nenhum campo da F5); cada
  regra nova dispara no seu caso sintético e não dispara na fixture `vn`; Verificar do projeto sintético de 1.000 falas
  ≤ 1,1× o tempo de um projeto equivalente sem vínculo.
- **Testes:** `verify/test/f5*.test.ts`.

## P04 BUILD, CLI E FIDELIDADE — `assets/src/plan.ts`, `cli/src/commands/{build,report}.ts`, `cli/src/{config,server-preview,cover}.ts`, `tools/fidelity/**`

- **Depende de:** V01. A trilha de áudio da W8 LIBEROU `@novelo/assets` e `@novelo/cli` no fechamento da W8; o que
  ela fez fica como está e não é da P04: `assets/src/audio.ts`, o `buildMedia` de `assets/src/build.ts` e as notas do
  áudio em `cli/src/commands/build.ts` (`report.audio.notices` nas notas do build, `new Set` no terminal).
- **Linha de base** do "byte a byte iguais": os sites construídos DEPOIS da W8 (música em AAC — SUB 140,14 MB, Salve
  12,02 MB, JANTAR 27,00 MB), com o MESMO ffmpeg (a versão entra na chave do cache de áudio).
- **Fazer:** o plano de imagens sobre o RESOLVIDO (pose sobrescrita muda o tamanho pedido; retrato na vaga; imagens das
  entradas) e com os assets dos personagens; o pedaço publicado continua com os slides CRUS (FORMATO §5.3.7); a guarda
  troca para `{ f5: 'accept' }` em `config.ts:416` e `server-preview.ts:189` no mesmo commit em que o build resolve;
  `novelo report` conta slides vinculados, layouts e falas; capa (`cover.ts`) e fidelidade sobre o resolvido.
- **Pronto quando:** build da fixture `vn` com TODOS os sprites/retratos no manifesto e as variantes dos tamanhos
  sobrescritos; os 3 jogos com manifesto e pedaços **byte a byte iguais** antes/depois; o projeto sintético de 1.000 falas
  constrói e o pedaço publicado é ≥ 5× menor que o mesmo projeto com slides copiados; fidelidade sem achado novo nos 3;
  `novelo build` de um projeto com campos da F5 ANTES desta tarefa = recusa com a mensagem da guarda (teste).
- **Testes:** `assets/test/plan-f5.test.ts`, `cli/test/build-f5.test.ts`.

## I01 IMPORTADOR MARCA PAPÉIS DE FALA — `importer/src/**` (só a marcação)

- **Por quê:** com os padrões antigos, os 3 jogos que as pessoas jogam HOJE quase não ganhavam nada da P02 (histórico,
  tamanho do texto e modo leitura dependem de `line` ou de `text.role`, e os 3 projetos têm 0 `dialogue` — só 333
  `data`); a compactação (V07) é opcional e só roda em projeto `owned`. No SUB, 21 % dos caracteres ficam abaixo de 8 px
  no 800×360 (W7).
- **Fazer:** o importador marca `text.role: 'dialogue'`/`'speaker'` pelos PERFIS de regras (dados, `local/`): os kits A–E
  do SUB, as 4 caixas do Salve e a pílula do JANTAR (a análise mediu as posições), com a heurística do "semelhante" do
  E06 como reserva; aviso com código de `WARNING_CODES` para caixa ambígua (nada descartado em silêncio). A reimportação
  vale (os 3 projetos estão "em migração").
- **Pronto quando:** ≥ 95 % das caixas de fala de cada jogo marcadas (contadas contra a análise), 0 marcação em caixa
  que não é de fala numa amostra conferida de 100 por jogo, reimportação dos 3 com o resto do projeto byte a byte igual
  (só `role` muda), e2e do player verdes.
- **Testes:** `importer/test/role*.test.ts` (sintético + real com skipIf).

## V02 NOVA FALA E HERANÇA NO EDITOR — `src/doc/slide-view.ts` (F5), `src/doc/commands/link.ts`, `src/link/**`

- **Ler:** FORMATO §5.3 inteiro; EDITOR §4.2, §4.6, §8.4, §8.7, §12; análise §4.3 ("Regras do slide vinculado").
- **Fazer (marco 1 primeiro — ver §2):**
  - **Slide visto resolvido**: `viewSlide(doc, id)` = `ResolvedSlide.slide` de um `createSlideResolver` por documento
    (o cache invalida sozinho pelas referências do Immer); `resolvedOf(doc, id)` com a corrente, os objetos do layout e
    as falas; **`rawSlide(doc, id)`** com os campos do slide CRU para quem GRAVA campos de slide (timeline, transição,
    avanço…); `inheritanceOf` e `dependentsOf` reais (`buildDependentsIndex`, `collectDescendants`); `OVERRIDABLE_KEYS`
    do editor passa a ser o do FORMATO (ganha `fill` e `line`). A guarda troca para `{ f5: 'accept' }` em `io/{open,
    save,fs}.ts` e `preview/doc-source.ts`.
  - **Auditoria dos consumidores de `viewSlide`** (entregável do marco 1, tabela no CONTRACT do editor): os 44 arquivos
    fora do `slide-view.ts` que o leem, classificados em EXIBE × GRAVA, com o dono de cada um e os pedidos ao arquiteto do
    editor. Os que gravam a partir da leitura passam a ler `rawSlide` — em especial os comandos de animação
    (`doc/commands/animation.ts:69` + `writeTimeline` regravam a timeline inteira: lendo o resolvido, ASSARIAM a máquina
    de escrever e as entradas sintetizadas no cru, e o resolvedor as acrescentaria de novo). A edição no lugar (E09) da
    vaga `dialogue`, de um parágrafo NVL ou de uma mensagem do chat grava `line.runs` do slide DE ORIGEM
    (`ResolvedLine.slide`), nunca `overrides.text` da vaga (que o resolvedor descarta: a vaga sempre mostra a fala); a
    mensagem do chat tem ID sintético (`chatMessageId`) e é mapeada para a fala dela. O Painel de Animação mostra a
    linha fixa da máquina de escrever do layout (`typewriter-row.tsx`, ponto de extensão pedido).
  - **Escrita com alcance** (`patchObject(…, { scope })`) — o seletor fica SEMPRE à vista (barra de status e Painel de
    Fala), com o valor atual (lembrado por projeto, mas nunca escondido); toda edição que muda mais de um slide diz onde
    ("aplicado aos slides 10–14 e 230–236; o 15 tem posição própria"):

    | Objeto | Só nesta fala | Daqui em diante | Sequência toda | Todas as falas com o layout X |
    |---|---|---|---|---|
    | HERDADO (chave sobrescrevível) | sobrescrita aqui + COMPENSAÇÃO nos dependentes diretos | sobrescrita aqui e no TRECHO CONTÍGUO da faixa formado pela família de quem define o objeto, parando no 1º slide de fora (uma 2ª conversa da mesma base, mais adiante, fica intocada); numa cadeia, só aqui (desce sozinho) | muda no slide que DEFINE o objeto e limpa, no trecho contíguo, as sobrescritas da mesma chave IGUAIS ao valor de antes (as cópias que a Nova Fala fez); as diferentes ficam e a barra lista | — |
    | PRÓPRIO de um slide COM dependentes (a base) | muda aqui + COMPENSAÇÃO nos dependentes diretos (continuam vendo o valor de antes) | muda aqui + compensação nos dependentes que vêm ANTES na faixa (raro) | muda aqui (todos os que herdam veem) | — |
    | do LAYOUT | sobrescrita aqui (+ compensação nos dependentes) | como o herdado | sobrescrita na RAIZ da cena (o 1º slide da cadeia que usa o layout) — só aquela cena muda | muda o objeto no layout (Slide Mestre): todas as falas do jogo |

    Chave NÃO sobrescrevível (geometria, ações, efeitos, nome…): "Sequência toda" (no definidor) ou Desvincular — o
    seletor diz qual. Objeto próprio de slide SEM dependentes: direto, sem seletor (como na F4).
  - **Corrente** no Painel de Seleção (o `panes/selection/inheritance.ts` já desenha quando `inheritanceOf` responde),
    **ponto "Restaurar herança"** nas propriedades sobrescritas (pedido ao arquiteto do editor para o ponto no Formatar; até
    lá, menu de contexto do objeto).
  - **Listas num objeto herdado** (inserir/reordenar filhos, reordenar herdados): só com "Sequência toda" (na base) ou
    Desvincular. **Excluir objeto herdado**: `removed` (aqui/daqui em diante) ou na base (sequência toda), limpando as
    sobrescritas órfãs de TODOS os descendentes no MESMO comando.
  - **Nova Fala** (`speech.newLine`, Ctrl+Enter; também Novo Slide ▾ e o menu das miniaturas) = **"o que você vê em
    cima"**: cria o vinculado logo depois do atual, herdando da MESMA base do atual (falas ADV irmãs, 1 salto), com CÓPIA
    das `overrides`/`removed` do atual (inclusive as dos objetos do layout) e de `line.speaker`/`name`/`expression`/`side`
    (o "???" continua); `bgm` explícito, `transition` e `advance` do atual (não herdam — FORMATO §5.3.1). Slide sem fala
    (base ou passo de encenação) → herda dele. **Sem layout (Fala v0)**: "fala" = `line` OU a caixa da Fala v0 (pelo
    `role` ou pelo "semelhante") → nasce IRMÃ da mesma base (nunca uma cadeia que cresce a cada Enter), com o texto da
    caixa vazio por `overrides.text`, e COPIA da timeline do atual os efeitos que miram o kit de fala (caixa, nome, ▶ —
    a máquina de escrever da v0 mora na timeline) quando não há máquina de escrever de layout. **NVL/chat**: herda do
    atual (cadeia) e, se o atual tinha um seguinte na mesma página, RE-APONTA o `inherits.from` dele para a fala nova no
    MESMO comando (com compensação das sobrescritas) — inserir no meio nunca tira uma fala da página. Cadeia chegando a 64:
    a nova fala nasce CONGELADA (vinculada e congelada no mesmo comando com `unlinkSlide` modo `inheritance` — vira a base
    das seguintes); em NVL/chat isso exige página nova (`clear`), e a barra avisa. Num projeto "em migração", pede
    **Concluir migração** antes (regra 8).
  - **Novo passo de movimento**: vinculado sem fala do ATUAL (a pose dele é o ponto de partida), Morph, "após as
    animações", caixa oculta (as vagas somem sozinhas sem `line`); arrastar os sprites grava `overrides.x/y`; um
    "fantasma" mostra a pose anterior; depois de uma base cuja timeline faz um objeto SAIR, a Nova Fala oferece removê-lo
    (FORMATO §5.3.1: animações não herdam).
  - **Mover e reordenar com vínculo**: mover um slide PARA DENTRO ou PARA FORA de uma página NVL/chat re-encadeia (quem
    herdava dele passa a herdar do anterior; ele passa a herdar do novo vizinho de cima) no mesmo comando, ou recusa
    explicando por quê (ex.: o slide é base de outra família); a página resolvida segue a ordem da faixa. Mover uma fala ADV
    não muda a base dela (a herança é por ID).
  - **Desvincular** (`unlinkSlide` com `slides` = o documento — todos os descendentes —, IDs `<slide>/<ULID>`, no MESMO
    comando; "Desvincular só a herança" = modo `inheritance`); **excluir base com dependentes** (`pickHeir` →
    `promoteDependent` + `redirects.slides`, uma entrada; com `revived` não vazio e algum deles alvo do mundo
    — `collectWorldTargets` —, a janela avisa e oferece outro herdeiro ou cancelar); **Duplicar fala** (Ctrl+D de um
    vinculado = irmã com a mesma base, CONTINUA vinculada — o nome no menu diz isso) e **Duplicar como slide comum**
    (Ctrl+D + `unlinkSlide` modo `all`); de uma base = cópia comum; **copiar/colar uma sequência** entre capítulos =
    `remapIds` com UM mapa para a família; colar SOZINHO um vinculado em outro capítulo pergunta "trazer a base junto /
    congelar" (sem isso, o offline por capítulo não teria a base). Cópia independente de objetos (`ids.ts`
    `duplicateObjects`) tira `aliases` junto com `identity` (menos no mover).
  - **Store**: a ação de mudar o documento fora da história (E13 (9)/E02 (8)) — troca os contornos `rebaseProjectId` e
    `raiseContentVersion`.
  - **Teste de contrato** ampliado: nada fora de `src/doc/`, `src/link/` e `src/compact/` lê `inherits`/`overrides`/
    `removed`; **teste de propriedade** do E01 com os comandos de vínculo (1.000 comandos sorteados, semente fixa).
- **Pronto quando:** (a) 50 falas ADV criadas por Nova Fala sobre uma base de 20 objetos gravam ≤ 600 bytes por fala sem
  sobrescrita (medido no JSON canônico) e 0 objetos copiados; (b) ALCANCES no RESOLVIDO: mover um sprite na fala 3 de 12
  com Daqui em diante → falas 3–12 com a pose nova e 1–2 sem; Só nesta fala → só a 3 (inclusive numa cadeia NVL);
  Sequência toda → as 12, menos as de pose própria, que a barra lista; mover um sprite na fala 1 (a BASE, objeto
  próprio) de 12 com Só nesta fala → 2–12 iguais, com Sequência toda → as 12 mudam e a barra diz "mudou também 11 falas";
  "Daqui em diante" na fala 3 de 12 (com um passo na 6) e depois Nova Fala na 12 → a 13 já sai com a pose nova; uma 2ª
  conversa da mesma base, mais adiante na faixa, fica intocada; mudar a caixa (layout) com Sequência toda numa cena → só
  aquela cena muda, outra cena com o mesmo layout fica intacta; (c) "???" continua em 5 Novas Falas seguidas; (d)
  inserir uma fala no meio de uma página NVL de 10 e mover outra para fora → as páginas resolvidas seguem a ordem da
  faixa; (e) Desvincular o meio de uma cadeia: palco igual (a menos dos IDs) em TODOS os slides, integridade sem erro, e o
  Morph casa no F5 (P01); (f) excluir uma base com 10 dependentes = 1 entrada de desfazer, todos com o mesmo palco, e um
  save que estava na base abre no herdeiro; (g) **caminho sem layout**: 30 Enters numa cópia do JANTAR (skipIf, depois de
  Concluir migração) → profundidade de herança ≤ 2, máquina de escrever em todas as falas e as 30 no Modo Roteiro (V03);
  (h) editar uma animação num vinculado não põe `iterate` na vaga do CRU; digitar na caixa do palco grava `line.runs`; (i)
  desempenho no build de produção: Ctrl+Enter ≤ 50 ms (p95), `viewSlide` de um vinculado ≤ 2 ms (p95) num projeto de
  1.000 falas, mudar um objeto da base com 200 dependentes ≤ 100 ms (comando + miniaturas VISÍVEIS atualizadas, p95),
  inclusive com "Só nesta fala" (200 compensações); (j) propriedade com 1.000 comandos: cada passo válido + íntegro +
  família resolvível; desfazer tudo = original; (k) os 3 jogos importados abrem e editam como antes (e2e do E14 verdes).
- **Testes:** `test/doc-link*.test.ts`, `test/link*.test.tsx`, `test/doc-property.test.ts` (ampliado), `e2e/V02-link.ts`.

## V03 PAINEL DE FALA + MODO ROTEIRO — `src/speech/**`, `src/script/**`

- **Depende de:** V02 marco 1; V05 marco 1 (um layout com vaga `dialogue`); V04 (macia: expressão e lado).
- **Ler:** EDITOR §4.7 (edição pendente), §7, §12.0, §12; FORMATO §5.3.2 (`fit`); `jantar.md` §5.1 (fala longa = fonte
  encolhida à mão).
- **Fazer:**
  - **Painel de Fala**: a aba Fala da v0 passa a gravar `line` (falante, trechos com negrito/itálico/sublinhado/tachado/
    cor/realce — o resto do Tiptap fica desligado aqui —, nome mostrado "???", expressão, lado, "página nova" em
    NVL/chat, âncora do balão) quando a cadeia tem layout com vaga `dialogue`; sem layout, continua a Fala v0 SOBRE o
    vinculado (`overrides.text` da caixa). Enter = Nova Fala (V02) mantendo o falante; Ctrl+1..9 = falantes; o seletor de
    alcance da V02 também aqui. **Transbordo**: a aba MEDE a fala na vaga (medida do E09) e, quando não cabe, grava
    `line.fit` (escala de fonte e redução de espaçamento, como o "Reduzir o texto" da v0) — nunca deixa uma fala
    transbordando; o aviso fica só para o que nem o ajuste mínimo resolve. **Âncora do balão padrão** = o sprite do
    falante no palco (a imagem que é `icon`/`sprites` do personagem); sem ele, a última âncora do mesmo falante na
    sequência — ninguém escolhe a âncora fala a fala.
  - **Modo Roteiro** (`speech.script`, Exibir; como a Estrutura de Tópicos): a seção como lista "Nome: fala" (uma
    linha por slide com fala — `line` OU a caixa da Fala v0, com o texto e a etiqueta; passos de encenação como linha
    cinza), edição no lugar (`line.runs` ou `overrides.text` da caixa v0), Enter = nova fala; **colar** várias linhas do
    Word, Docs ou WhatsApp vira N falas vinculadas numa entrada. O analisador é PURO (`src/script/parse.ts`), com uma
    **tabela de formatos** e amostras SINTÉTICAS de cada fonte (nunca conversas reais):

    | Fonte | Formato (exemplos sintéticos) |
    |---|---|
    | roteiro | `Nome: fala`, `Nome — fala`, `Nome – fala`, `Nome - fala`, `NOME` sozinho na linha + a fala na(s) linha(s) seguinte(s) |
    | WhatsApp Android | `dd/mm/aaaa hh:mm - Nome: fala` (e `dd/mm/aa`) |
    | WhatsApp iPhone | `[dd/mm/aaaa hh:mm:ss] Nome: fala` (com segundos; conforme a região, `,` entre data e hora e ano com 2 dígitos) |
    | WhatsApp Web/Desktop (copiar) | `[hh:mm, dd/mm/aaaa] Nome: fala` |
    | mensagem de várias linhas | linha SEM cabeçalho dentro de um bloco de WhatsApp = continuação da mensagem anterior |
    | linhas de sistema | `<Mídia oculta>`, aviso de criptografia, "Mensagem apagada", entrou/saiu do grupo → descartadas (contadas no relatório do colar) |
    | travessão brasileiro | `— fala` sem nome → fala do último falante ou narração (escolha no diálogo do colar) |
    | expressão | `Nome (bravo): fala` → `expression` |
    | Word/Docs (HTML) | negrito, itálico, sublinhado, tachado → `LineRun` |

    Linha sem nome = narração (ou continuação, com `Shift+Enter` na origem). Nomes casados com os personagens sem
    diferenciar maiúsculas/acentos; um "nome" só vale com ≤ 3 palavras, ≤ 24 caracteres e sem `://` (senão "Obs:",
    "https:", "Então ele disse:" viram fala); nome desconhecido → lista "criar personagem / usar existente / **não é nome —
    narração**" ANTES de aplicar.
  - Pedidos herdados: Ctrl+Enter roteado pelo registro na sessão de texto (E15 (3)) e `applyRunChange` com passos extras
    no mesmo commit (E11 (2)).
  - **Ligar a camada de VN nos projetos novos (W9, encaminhado pelo arquiteto)**: `LINKED_BY_DEFAULT = true`
    (`doc/commands/link.ts`) junto com o Painel de Fala gravando `line`; "Concluir migração" ANTES da Nova Fala vinculada
    num projeto em migração (pedido 8 da V02); o "Novela visual" com layout (marco 2 da V05:
    `node packages/editor/templates/generate.ts`, `novelaVisualVn`) e o que espera a caixa da Fala v0 no Novo projeto —
    `test/doc-link-contract` ("os modelos do Novo projeto… sem campos da F5"), `test/io-templates`, `test/layouts-templates`
    (último caso) e os roteiros do E14 que escrevem na caixa da v0 (rodados de novo no Edge).
- **Pronto quando:** (a) colar ≥ 30 linhas SINTÉTICAS de CADA fonte da tabela (200+ no total: 3 personagens, 10 % com
  acento/maiúscula diferente, mensagens de várias linhas, linhas de sistema, travessões, 3 sem nome) → falas vinculadas em
  ≤ 2 s (build de produção), 1 entrada de desfazer, 0 linha perdida, 0 linha de sistema importada e 100 % dos falantes
  certos (contados); (b) 20 falas de 2 personagens com ≤ 1 ação por fala do MESMO falante e ≤ 2 na troca (como o E14),
  agora gravando `line` em slides vinculados — e de novo com um layout `balloon` (a âncora padrão não custa ação); (c)
  nada se perde trocando de slide, entre Modo Roteiro e Normal, desfazendo ou gravando (edição pendente); (d) reestilizar
  o layout (V05) muda as 20 falas sem regravar nenhuma (`changedSince` = só `project.json`); (e) uma fala de 330
  caracteres na pílula (modelo da V05) sem transbordo nos 3 tamanhos de texto do player (P01/P02) e 0 aviso de transbordo
  deixado pela Nova Fala; (f) o Modo Roteiro de uma cópia do JANTAR (skipIf) lista as ~800 falas da Fala v0 com os nomes
  das etiquetas.
- **Testes:** `test/speech*.test.*` (ampliados), `test/script-parse.test.ts`, `e2e/V03-script.ts`.

## V04 PERSONAGENS (imagens, expressões, lado) — `src/speech/characters.overlay.tsx`, `src/panes/characters/**`, `src/characters/**`, `src/doc/commands/characters.ts`

- **Ler:** FORMATO §5.3.2 e §5.3.4; EDITOR §12.0; `sub_ep1_patterns.md` §2.1 e §12.5, `jantar.md` §4 (cor por personagem
  100 % consistente; slide-paleta 1044).
- **Fazer:** Jogo › Personagens (a janela `characters.overlay.tsx` que já existe, estendida): nome, cor, ícone, **lado
  padrão**, **imagens por arco e expressão** (grade arco × expressão; importar várias de uma vez — `arco_expressão.png` →
  chave `arco/expressão`; **usar imagem do projeto** — os retratos que JÁ estão nos assets do Salve importado; **criar
  personagem a partir da fala selecionada** — nome da etiqueta, cor do contorno, imagem do retrato); trocar o falante troca
  nome, cor, retrato e lado sozinho (pelo resolvedor); **Pose ▾** no Formatar de um sprite do palco cuja imagem é de um
  personagem (asset em `icon`/`sprites`) grava `overrides.image` com o alcance da V02 (`panes/format/pose.tsx`, ponto de
  extensão pedido); excluir personagem com falas → reatribuir ou virar narração (a integridade avisa `speaker.missing`);
  "Atualizar falas já escritas" para os slides da Fala v0 (renomear/recolorir não mudava as etiquetas — achado do E14); o
  "limpar assets sem uso" nunca apaga imagem de personagem.
- **Pronto quando:** personagem com 3 arcos × 4 expressões criado importando 12 arquivos de uma vez em ≤ 1 min
  (roteiro no Edge); numa cópia do Salve (skipIf), 3 personagens criados a partir das falas selecionadas usando as imagens
  do projeto, 0 arquivo importado; trocar a expressão de uma fala = 1 ação; trocar o falante de 10 falas selecionadas = 1
  entrada e só `line.speaker` muda (0 objetos alterados); renomear um personagem com 100 falas = 1 entrada, 0 slides
  regravados.
- **Testes:** `test/characters*.test.*`, `e2e/V04-characters.ts`.

## V05 LAYOUTS DE JOGO — `src/layouts/**`, `src/doc/commands/layouts.ts`, `templates/**`

- **Ler:** FORMATO §5.3.3 (inclusive `custom` e `entrances`); EDITOR §12 item 4; `sub_ep1_patterns.md` §2 (estilos A–E,
  inclusive o E — "RPG falso", slides 1039–1070), `salve.md` §5.1–§5.2 (4 caixas, máquina de escrever), `jantar.md` §4
  (pílula + aba + ícone + ▶).
- **Fazer (marco 1 primeiro):**
  - Comandos: criar/renomear/duplicar (`remapLayoutIds`)/excluir layout (slides que o usam → escolher outro ou nenhum),
    objetos e vagas (`role`, `tint`, `side`), comportamento, máquina de escrever (velocidade, aparecer/esmaecer, ou
    **efeito por letra** escolhido na biblioteca do Painel de Animação → `custom`; atraso), **entradas** (objeto, efeito
    da biblioteca, depois do começo/do texto, atraso), `area` e `gap` do chat.
  - **Exibir › Slide Mestre** (`view.master`): edita os objetos do layout no palco pelo pseudo-slide `layout:<id>` da
    V02 (mesmas operações, mesma camada de seleção), papéis no Painel de Seleção (`panes/selection/roles*`), prévia com
    uma fala de exemplo de cada comportamento (com as entradas tocando).
  - **Página Inicial › Novo Slide ▾** (`slide.newMenu`: Nova Fala, **Nova Fala na cena…** — SlidePicker da base,
    sugerindo a última cena antes do corte (JANTAR: 31 cortes A-B-A) —, Novo passo de movimento, slide com layout X) e
    **Layout ▾** (`slide.layout`: troca o layout do slide ou da seleção — `layout` explícito; "nenhum" = `null`).
  - **Criar layout a partir da seleção**: caixa + nome + ▶ (+ retrato, + "Z"/ícone) selecionados → layout com as vagas
    pelo `role` (senão pelo "semelhante" do E06) e as animações da timeline do slide que miram esses objetos viram
    `typewriter`/`entrances`, com a opção de aplicar à sequência atual.
  - **Modelos** (SINTÉTICOS, MIT, em `templates/`; OCULTOS até a P01): recriam o ESTILO — forma, cor, posição,
    comportamento E animação medida — dos kits: (1) caixa inclinada com aba de nome e Zoom de 100 ms no texto (SUB A),
    (2) caixa com texto de contorno (SUB B), (3) balão com rabicho (SUB C), (4) "Nome: fala" (SUB D), (5) "RPG falso":
    caixa arredondada + aba + rótulo de comando + Revelar da esquerda de 500 ms (SUB E), (6) caixa com retrato e tecla de
    avanço, "Expandir" por letra 250 ms a 10 % + Z esmaecendo 500 ms (Salve padrão, 5 vagas), (7) faixa de julgamento com
    retrato grande e retrato/nome em cascata 0/250/500/750 ms (Class Trial), (8) celular do Salve: ADV com o retrato no
    aparelho e o Z como ícone — UMA fala no centro, não balões empilhados —, (9) narração do Salve: NVL com hora/lugar em
    azul pela cor de ênfase (a cascata diagonal das frases é diferença ACEITA, §6), (10) pílula com ícone e ▶ (JANTAR); (11)
    conversa de celular genérica (chat), opcional. O modelo "Novela visual" do Novo projeto ganha um layout ADV no
    **marco 2** (depois da P01) — pronto e DESLIGADO na W9; quem liga é a V03 (§0).
- **Pronto quando:** (a) reestilizar a caixa de um projeto com 800 falas vinculadas = 1 edição no Slide Mestre, 1 entrada
  de desfazer, `changedSince` = só `project.json`, e o F5 mostra a caixa nova (P01); (b) trocar ADV → NVL numa página de
  10 falas encadeadas mostra o acúmulo e a letra só na fala nova; (c) os 10 modelos validam, passam na integridade, cada
  comportamento aparece no Slide Mestre e cada modelo reproduz a ANIMAÇÃO medida do estilo de origem (efeito, duração,
  atraso — conferidos contra os números da análise, sem pixel: DECISOES #19); (d) "Criar layout a partir da seleção" num
  slide da Fala v0 dá um layout com as 4 vagas certas (`dialogue`, `speaker`, `box`/tinta, `advance`) e, numa cópia do
  Salve (skipIf, Ato II), com as 5 vagas (com `portrait`) e a máquina de escrever/entrada do Z tiradas da timeline.
- **Testes:** `test/layouts*.test.*`, `e2e/V05-master.ts`.

## V06 ZONAS DE MÚSICA — `src/music/zones/**`, `src/doc/commands/music-zones.ts`

- **Ler:** FORMATO §5.4 (`bgm` explícito em toda a faixa); EDITOR §11.6; `sub_ep1_patterns.md` §8 (`TocarMusicas` por
  faixa de números).
- **Fazer:** as zonas são uma VISÃO dos `bgm` (nenhum dado novo): faixas contíguas, na ordem das miniaturas, com a
  mesma faixa explícita; desenhadas na lateral da faixa de miniaturas (ponto de extensão — pedido ao arquiteto do
  editor; contorno: camada própria por cima da lista virtualizada) e no Classificação; arrastar a borda estende/encolhe
  (grava `bgm` explícito nos slides que entram/saem, uma entrada, comando em `doc/commands/music-zones.ts`); "Parar
  música aqui" (`null`), "Nova zona a partir daqui". Nova Fala/Novo passo copiam o `bgm` (V02) — vinculado NÃO herda
  música (FORMATO §5.3.1).
- **Pronto quando:** no SUB importado (cópia): as zonas desenhadas = as faixas calculadas dos `bgm` (mesma contagem, 0
  diferença de limites); arrastar a borda de uma zona de 30 para 40 slides = 1 entrada, 10 slides com `bgm`, só as
  seções tocadas no `changedSince`; reordenar slides não muda a música tocada de nenhum slide (teste); rolar a faixa de
  1.071 slides com as zonas: p95 ≤ 20 ms por quadro.
- **Testes:** `test/music-zones*.test.*`, `e2e/V06-zones.ts`.

## V07 COMPACTAÇÃO OPCIONAL DOS IMPORTADOS — `src/compact/**`, `src/doc/commands/compact.ts`

- **V07a (onda 1, puro):** `detect.ts` — para uma seção, acha as SEQUÊNCIAS de slides consecutivos com o mesmo palco
  (objetos iguais fora do kit de fala, achado pelo `role` — marcado pela I01 — ou pelo "semelhante"), e propõe para cada
  slide: base, `overrides` (só chaves de `OVERRIDABLE_KEYS` cujo valor difere), `removed`, objetos próprios, a fala
  extraída da caixa (trechos → `LineRun`; formatação que `LineRun` não representa → o slide fica com a caixa como objeto,
  nada se perde), o falante (nome da etiqueta → personagem) e o layout do kit. **Regra do MUNDO** (compactar FUNDE objetos
  que eram distintos por slide — `ep1.s10/5`, `ep1.s11/5`… — num único ID herdado, e o estado do mundo é por ID): NUNCA
  fundir um objeto citado por ação de mundo (por ID ou identidade), por `visible()`/`textOf()` (`collectWorldTargets`) ou
  pelos `saveFixups` — ele fica PRÓPRIO no slide; para os fundidos a proposta NÃO grava `redirects.objects` por
  padrão (W9, §6: nenhum save tem estado num objeto fundido — o mapa só espalharia estado velho para a base e as irmãs;
  `merged` fica opcional) e remapeia as referências que restarem. Relatório do que NÃO compacta e por quê.
- **V07 (onda 2):** Jogo › **Compactar falas…** por seção ou capítulo, só em projeto `owned` (um projeto "em migração"
  seria regravado pela próxima importação — EDITOR §8.4: o botão explica e oferece "Concluir migração"); aplica a
  proposta numa entrada de desfazer por seção; cria layouts (V05) e personagens (V04) com confirmação; marca
  `text.role` nas caixas que sobram (se a I01 não marcou). **Sanidade contra o original, automática, ANTES de aplicar**:
  para cada slide compactado, o palco resolvido = o slide original (igualdade profunda a menos do mapeamento dos IDs do
  layout e do `role`) E, com um MUNDO SORTEADO (estado por ID e por identidade nos objetos do original), a visibilidade, o
  texto e a pose efetivos de cada objeto = os do original; diferença = o slide fica de fora e entra no relatório.
  Amostra pela fidelidade (DECISOES #19: checagem de sanidade, não pixel).
- **Pronto quando:** ep1 do SUB (cópia): ≥ 90 % das falas do estilo A compactadas (a análise mediu 98 % de pares com o
  mesmo palco), **0 diferença** no palco resolvido × original (todas conferidas), **0 objeto fundido com referência de
  mundo** (contado com `collectWorldTargets`), ~~seção JSON ≥ 5× menor~~ **falas compactadas ≥ 5× menores e a seção inteira REGISTRADA** (W9, fim da onda 2 — §6.2: a seção guarda minigames/menus/cenas que não se compactam), verificador sem achado novo, desfazer devolve o
  documento igual, propriedade com mundo sorteado (estado antes = depois em 100 slides sorteados); JANTAR (cópia): as
  caixas de posição idêntica (795/801) viram 1 layout (insumo do critério (b) da V08); relatório por seção com
  antes/depois e os motivos de cada slide deixado de fora.
- **Testes:** `test/compact-detect.test.ts` (sintético + real com `skipIf`), `test/compact*.test.ts`, `e2e/V07-compact.ts`.

## V09 FAIXA COM BLOCOS DE FALAS — `src/thumbnails/blocks/**`

- **Por quê:** com 1 fala = 1 slide a faixa continua com ~1.000 itens (a dor nº 1 do JANTAR: "os 1046 slides tornam o
  painel de miniaturas inutilizável"), e sem marca visual a herança parece mágica. EDITOR §3.3 prometia "as ~660 falas do
  ep1 viram 89 blocos" sem tarefa.
- **Depende de:** V02 marco 1 (`dependentsOf`, `inheritanceOf`).
- **Fazer:** selo "vinculada a N" (ou "base de N") na miniatura; selecionar a base realça a família; **blocos recolhíveis**
  por família/cena (a base + o trecho contíguo dos dependentes; NVL/chat = a página) com a contagem e a 1ª fala como
  título; o Classificação mostra os mesmos blocos (W9, fim da onda 2: só os selos — os blocos na grade ADIADOS, §6.2); teclado e leitor de tela (o bloco é um item com "N falas, recolhido").
  Pela camada do ponto de extensão da faixa (pedido ao arquiteto do editor; contorno: camada própria por cima da lista
  virtualizada, como a V06).
- **Pronto quando:** SUB ep1 compactado (cópia, V07) em ≤ 100 blocos; rolar a faixa com blocos: p95 ≤ 20 ms por quadro;
  recolher/expandir ≤ 50 ms (p95); arrastar um bloco move a família inteira (1 entrada, V02).
- **Testes:** `test/thumbnail-blocks*.test.*`, `e2e/V09-blocks.ts`.

## V08 ACEITAÇÃO DA F5 — `e2e/V08-*.ts`, `test/v08-*.test.ts`

- **Depende de:** todas.
- **Fazer / pronto quando (medido):**
  - **(a) Capítulo de teste escrito no editor, sem duplicar**: a partir do modelo "Novela visual", 3 personagens com
    expressões, 2 layouts (ADV + NVL) e 1 chat, **50+ falas** (Painel de Fala e Modo Roteiro — colar 30 de uma vez), 5
    passos de movimento com Morph, 1 escolha com 2 ramos que voltam, música por zonas, F5 e "Ver como celular" —
    contando: 0 objetos de palco copiados entre slides (cada fala = só `line` + sobrescritas), ≤ 600 bytes por fala sem
    sobrescrita, ≤ 1 ação por fala do mesmo falante e ≤ 2 na troca; `@novelo/verify` sem erro; Publicar e abrir o site.
  - **(b) Reestilizar 800 caixas = 1 edição num importado compactado**: JANTAR (cópia) compactado pela V07 → 1 edição no
    Slide Mestre → 1 entrada de desfazer, só `project.json` gravado, e o palco resolvido de TODAS as falas compactadas com
    o estilo novo (contado).
  - **(c) Jogar no Android emulado** (Edge 800×360, toques reais, build do player): o capítulo de teste do começo ao fim
    com histórico, pular lidos (2ª passada), auto, voltar fala, 3 tamanhos de texto, retrato (360×800) e o capítulo
    baixado sem rede; 0 erro de console/HTTP; save no meio de uma sequência + carregar = mesmo palco.
  - **(d) Sem regressão**: os roteiros do E14 e a aceitação dos jogos da W7 verdes; portão GLOBAL verde.
  - **(e) Revisão adversarial** (correção, "palco nunca depende do caminho", privacidade — nada de `local/` no
    repositório, modelos sintéticos —, licenças, DIRECAO) e a seção F5 do `docs/TESTE_COM_PESSOAS.md` — MANUAL: o Erick
    escreve uma cena do Ato III do Salve; o amigo do JANTAR (depois de **Concluir migração**, que o roteiro explica)
    escreve 20 falas pelo Modo Roteiro e faz, sem ajuda, a tarefa "mude um personagem de lugar só nesta fala" (o seletor de
    alcance à vista e a barra dizendo o que mudou).
  - **(f) O caminho real do Erick, numa cópia do Salve (skipIf)**: Concluir migração → "Criar layout a partir da
    seleção" num slide do Ato II (5 vagas, máquina de escrever e Z tirados da timeline) → personagens a partir das
    imagens do projeto (V04) → 20 falas + 2 passos de movimento numa seção nova → o palco resolvido de cada fala nova tem a
    MESMA caixa, cores, fontes e animação de um slide do Ato II (comparados objeto a objeto, a menos do texto) e 0 objetos
    copiados.

### Entrada da V08 (fim da onda 2, W9, 17/10/2026) — a lista EXATA

O que a V08 encontra pronto: as 13 tarefas FEITAS (§2), a camada de VN ligada nos projetos novos, o portão global verde
em tudo o que é da F5 (o vermelho de 17/10 23h26 era só da trilha da F7 em construção — `@novelo/deploy` e a refatoração
do `@novelo/importer`; a V08 roda o portão de novo e, se ainda estiver vermelho por lá, registra de quem é) e
os 3 sites `local/dist/<id>` refeitos com o player da onda 2 (CONTRATO_MUDANCAS, "W9 — F5: fim da onda 2"). Projetos de
teste prontos: o "Novela visual" do Novo projeto (layout "Caixa padrão"), a fixture `vn`, o corpo sintético do colar
(`editor/test/script-corpus.ts`, 11 fontes), `compactDocument(doc, { sections })` (o MESMO documento que a janela grava;
cópias compactadas dos 3 jogos em `local/.cache/editor/V07/<jogo>/` refeitas pelo `e2e/V07-compact.ts`).

**A. Ligar / mudar (com o arquiteto da F5 de plantão da onda 3, dono do formato)**
1. **Guarda da F5 → `accept` por padrão** (FORMATO §5.3.7, §7 deste plano): o padrão de `f5` em
   `format/src/validate/index.ts`; quem RECUSA de propósito passa `{ f5: 'refuse' }` explícito — `importer/src/import.ts`
   (validação das seções que o importador gera: ele nunca produz F5) e `importer/src/patches.ts` (`validateSlide` de um
   patch do editor sobre um importado); conferir os que validam com o padrão hoje: `cli/src/config.ts`
   (`loadProjectDir(dir, { f5 })` — o `novelo build` aceita desde a P04), `editor/templates/generate.ts` (passa o `f5` do
   modelo) e os roteiros do Edge `editor/e2e/{E02-save-recover,E06-arrange-clipboard,E11-jantar-patterns,E14-engineering}.ts`
   (validam o disco com o padrão; com a guarda em `accept` passam a aceitar falas vinculadas gravadas pelos roteiros); os
   testes que provam a guarda ("F5 recusado" do formato, P01 (f) e o build antigo da P04) ficam com `refuse` explícito.
2. **Rodar os opt-in** na aceitação (não entram no portão: medem com CPU emulada e a máquina disputada):
   `NOVELO_E2E_F5=1 npx vitest run --project runtime-e2e` (P01: troca e a frio); `NOVELO_E2E_VN_REAL=1 NOVELO_E2E_PERF=1
   npx vitest run --project player-e2e test/e2e-vn.test.ts test/e2e-vn-real.test.ts` (P02; o piso do texto agora sempre
   exigido); `NOVELO_E2E_REAL=1 npx vitest run --project player-e2e test/e2e-real.test.ts` (o playthrough do ep3).
3. **Roteiros do Edge do editor** (d): `e2e/run-all.ts` (E14), `E15-speech`, `V02-link`, `V03-speech`, `V03-script`,
   `V04-characters`, `V05-master`, `V06-zones`, `V07-compact`, `V07-site`, `V09-blocks` — sem regressão.

**B. Conferir/medir na aceitação (o que a onda 2 deixou "a medir")**
4. **(b) e o reajuste**: depois de reestilizar a caixa do JANTAR compactado no Slide Mestre, contar as falas compactadas
   que passam a TRANSBORDAR com o `line.fit` gravado (o ajuste não é refeito ao reestilizar — V03 desvio 6; o (b) exige
   só `project.json` gravado); se > 0, o gesto "Reajustar o texto das falas" (`refitLines` mede uma lista; com progresso,
   por seção) entra com o arquiteto de plantão da onda 3.
5. **Falante… e renomear** numa cena inline/NVL com nome comprido (aplicados pelo arquiteto no fim da onda 2, sem roteiro
   no Edge): 0 fala transbordando, 1 entrada de desfazer por gesto.
6. **Faixa com a fila segura** (pedido 6 da V09): a régua das camadas (A/B, ritmo da roda) no `V09-blocks` com a máquina
   livre e carregada; as miniaturas aparecem quando a rolagem para.
7. **Verificador com a regra do alvo oculto**: o capítulo de teste e os 3 jogos sem achado falso nem achado a menos (os 3
   jogos: 157/61/5 `touch.smallTarget`, iguais aos de antes).
8. **Colar** (a): 30 falas de uma vez no build de produção (o tempo e 1 entrada); o colar grande continua O(N²) (ADIADO,
   §6.2) — registrar o tempo de 210.
9. **(c) com os ganchos da P02**: `window.__novelo.vn()` (histórico, pular, auto, voltar com `backTo`, retrato, lupa,
   tamanho) e as ações `quick-*`/`backlog-close`/`zoom-close`/`text-size`/`auto-speed`/`skip-unread` (player CONTRACT,
   "Contratos externos" e "P02").

**C. Manual (com o Erick e o amigo — a seção F5 do `docs/TESTE_COM_PESSOAS.md`, escrita pela V08)**
10. Aparelho Android de verdade (lupa por toque longo, arrasto do histórico, folha em retrato, menu rápido); o Erick
    escrevendo uma cena do Ato III; o amigo do JANTAR (Concluir migração → 20 falas pelo Modo Roteiro → "mude um personagem de
    lugar só nesta fala"). Perguntas a registrar: blocos recolhidos por padrão em projeto grande? (V09); Modo Roteiro como
    modo de exibição? (V03, pedido 2); a Classificação de Slides precisa dos blocos? (V09, pedido 1).

**D. Fora da F5 (ADIADOS com contorno; voltam com um caso — CONTRATO_MUDANCAS, "Pedidos da W9 onda 1/onda 2")**: no
editor, blocos na Classificação (V09-1), âncora da rolagem da camada (V09-3), Modo Roteiro como modo (V03-2), seletor de
alcance no toque (V03-4), menu da v0 com 18 itens (V03-5), colar O(N) (V03-7/8), prévia F5 com as telas do player (P02,
E12 (5)), colar a família pelo cru (V02-2), links relativos herdados (V02-3), menores da V02 (9), submenu (V04-5), Slide
Mestre no palco do editor (V05-2), fundir variantes de cor (V07); fora do editor, o opcional do `build.ts` (P04-3), os
barris da CLI/importador (P04-6, I01-3), I01-4/7/8 e as etiquetas do JANTAR que transbordam no Normal com a fonte livre
(fontes, DECISOES #7 — antes da F5).

## 4. Riscos e o que já foi decidido para eles

| Risco | Decisão |
|---|---|
| Player/build/editor sem resolver mostram só os objetos próprios de um vinculado | **guarda da F5 por padrão nos validadores** (recusam com mensagem clara; FORMATO §5.3.7) + ordem das ondas (§1.3); a V02 só grava depois da P01 — **a guarda saiu no fechamento** (todos resolvem; `refuse` só explícito, §6.3) |
| "Daqui em diante" depender da ordem da faixa | a ordem vale só no momento da EDIÇÃO (para escolher onde gravar; trecho CONTÍGUO); a resolução nunca olha ordem |
| Alcance invisível ("mágica") | seletor sempre à vista + barra dizendo o que mudou (§1.7); objeto próprio da base também tem alcance |
| Página NVL/chat fora da ordem da faixa | inserir no meio re-aponta a seguinte; mover re-encadeia ou recusa (V02) |
| Cadeias longas (NVL/chat, passos) | limite de 64 saltos com aviso do verificador em 56 e Nova Fala a partir de um congelado no limite |
| Animação da base "sumindo" nos vinculados | normativo: o palco herdado é o estado GRAVADO (FORMATO §5.3.1); a Nova Fala oferece remover o que a base faz sair |
| Desvincular esquecendo um neto | `unlinkSlide({ slides })` acha todos; a propriedade 3 confere o mundo inteiro |
| Promover ressuscitando um objeto removido | `pickHeir` + `revived` conferido contra `collectWorldTargets` (V02) |
| Compactar e perder algo (palco OU mundo) | sanidade automática slide a slide, com mundo sorteado, antes de aplicar; objeto alvo do mundo nunca é fundido |
| Reimportação regravando um projeto compactado | compactar só em projeto `owned` |
| Jogos importados sem ganho no player | I01 marca os papéis na onda 1 |
| Conteúdo real nos testes/modelos | fixtures e modelos sintéticos; dados reais só por `skipIf` em `local/` |

## 5. Perguntas ao Erick (não bloqueiam; o padrão vale até ele responder)

1. **De onde a Nova Fala herda** numa sequência ADV: da mesma base da sequência (falas irmãs, padrão — com CÓPIA das
   sobrescritas da fala de cima, "o que você vê em cima") ou da fala de cima (cadeia — "Daqui em diante" vira natural, mas
   a cadeia cresce)? Padrão: **base da sequência** (análise §4.3), cadeia só em NVL/chat e depois de um passo de movimento.
2. **O alcance da edição** fica lembrado por projeto (padrão) — e SEMPRE à vista no seletor — ou volta ao padrão "Daqui
   em diante" a cada slide?
3. **Voltar fala** atravessa escolhas? Padrão: atravessa escolha (restaura o instantâneo — a escolha pode ser refeita),
   NÃO atravessa minigame/desafio nem a entrada de capítulo.
4. **Retrato no celular**: modo leitura (palco em cima, fala grande embaixo) só nos slides de fala (padrão) ou também
   pedir para girar sempre (como hoje)?
5. **Modelos de caixa dos jogos** (pergunta 7 do `salve.md`): os 10 estilos recriados como modelos no Slide Mestre
   (padrão: sim, sintéticos, sem nenhuma imagem dos jogos); a cascata DIAGONAL da narração do Salve vira NVL de uma caixa
   (padrão, diferença aceita) ou merece uma emenda do formato (deslocamento por parágrafo)?
6. **Compactar os importados**: só depois de "Concluir migração" (padrão; liga com a pergunta 2 do PLANO_F4) — quando o
   SUB, o Salve e o JANTAR deixam de ser reimportados?
7. **Histórico nos jogos importados**: o importador já marca as caixas de fala (`text.role`) pelos perfis — **padrão
   novo** (I01, onda 1), para o histórico, o tamanho do texto e a leitura em retrato valerem nos 3 jogos sem compactar —
   ou só depois da compactação?

## 6. Decisões e trade-offs (revisão adversarial de 16/10/2026)

Os 35 achados dos dois revisores (formato/runtime e editor/UX) foram aplicados; onde a decisão não é exatamente a
sugerida, ou há custo, fica aqui (as do formato estão em FORMATO §5.3.8).

| Achado | Decisão | Trade-off / discordância |
|---|---|---|
| editar objeto PRÓPRIO da base muda a cena em silêncio | o objeto próprio de um slide com dependentes também tem alcance (Só nesta fala = compensação nos diretos) e a barra sempre diz o que mudou | "Só nesta fala" na base de 800 falas grava 800 compensações; o critério (i) mede |
| o alcance não fica registrado (Nova Fala volta à pose da base) | Nova Fala = "o que você vê em cima" (copia sobrescritas, remoções e falante/nome/expressão/lado); passo de movimento herda do ATUAL | as sobrescritas copiadas são dados repetidos (bytes por fala sobem com a pose); por isso "Sequência toda" LIMPA no trecho as cópias iguais ao valor de antes (refinamento nosso: sem isso, mudar a base não chegaria às irmãs com cópia) |
| "Daqui em diante" alcança irmãs distantes | trecho CONTÍGUO da família na faixa, parando no 1º slide de fora | a mesma base usada por duas conversas separadas pede duas edições (é o que o autor quer na maioria; a barra lista os trechos) |
| NVL/chat fora da ordem da faixa | inserir re-aponta a seguinte; mover re-encadeia ou recusa | mover um slide que é base de outra família para dentro de uma página é recusado (explicado), não "consertado" |
| "Sequência toda" num objeto do layout = o jogo inteiro | sobrescrita na RAIZ da cena + 4ª opção explícita "Todas as falas com o layout X" | — |
| alcance lembrado e invisível | seletor sempre à vista com o valor atual (pergunta 2 reescrita) | a lembrança por projeto continua (menos cliques), mas nunca escondida |
| caminho sem layout indefinido | regra 8: Fala v0 de primeira classe em V02/V03/P02; "Concluir migração" explícito | a cópia dos efeitos do kit na timeline duplica a animação por fala na v0 (não há layout para guardá-la); compactar/criar layout resolve |
| animações dos estilos não cabiam no layout | emenda do formato JÁ FEITA (`custom`, `entrances`) | — |
| 9 modelos, sem o SUB E | 10 modelos + chat genérico opcional | a narração do Salve fica NVL de uma caixa: a cascata diagonal é diferença ACEITA (DECISOES #19, mesma finalidade) até o Erick pedir (pergunta 5) |
| transbordo só avisado | `DialogueLine.fit` (emenda JÁ FEITA) medido e gravado pela V03; P01 reajusta com `textScale ≠ 1` | o ajuste é por fala (medido no editor com a fonte da prévia); o jogador com outra escala depende do reajuste da P01 |
| `viewSlide` resolvido quebraria quem grava | `rawSlide` + auditoria dos 44 consumidores no marco 1; edição no lugar da fala grava `line.runs` | o marco 1 da V02 fica maior (a auditoria é entregável, com pedidos) |
| faixa sem marca de herança | tarefa nova V09 | — |
| offline por capítulo sem a família | item da P02 + "trazer a base / congelar" ao colar sozinho (V02) | — |
| P01 × P02 no `game-runtime.ts` | ganchos no marco 1 da P01 (um dono por arquivo) | a P02 depende do marco 1 em vez de editar o pipeline; preferências JÁ no formato |
| 3 jogos sem ganho na P02 | I01 (importador marca papéis) na onda 1; critérios da P02 também nos 3 jogos | a reimportação dos 3 entra no caminho (estão "em migração"; só `role` muda) |
| toque longo amplia imagem | lupa da região/grupo com texto pequeno, nunca o fundo; `contextmenu` bloqueado | — |
| aceitação sem o projeto do Salve | V08 (f) numa cópia do Salve; V04 "usar imagem do projeto"/"criar a partir da fala" | — |
| regra 3 × marco 1 da V05 | modelos OCULTOS até a P01; trocar o "Novela visual" é o marco 2 | — |
| matriz com donos errados | corrigida (V04 com a janela Personagens; V05 `roles*`; V06 `music-zones.ts`; V02 `doc-source.ts` e a linha fixa; P04 `config.ts`/`server-preview.ts`) | — |
| colar do WhatsApp incompleto | tabela de formatos, continuação, linhas de sistema, travessão, expressão, HTML, heurística de nome + "não é nome" | — |
| controles do celular sem regra | menu rápido recolhível de 44 px fora das vagas; arrasto com limiar; Voltar do Android | — |
| âncora custa uma ação por fala | âncora padrão = sprite do falante | — |
| Ctrl+D "independente" num vinculado | "Duplicar fala" (vinculada) × "Duplicar como slide comum"; "Nova Fala na cena…" | — |
| V07 fundia estado do mundo | objeto alvo do mundo nunca é fundido; `redirects.objects`; sanidade com mundo sorteado | menos compactação nos slides com lógica (o relatório diz quantos) |

### 6.1 Decisões do fim da onda 1 (W9, 17/10/2026)

| Pedido | Decisão | Trade-off / motivo |
|---|---|---|
| P01 (d): resolver a frio ≤ 1 ms p95 com CPU 4× não cabe | critério relido: NA TROCA ≤ 1 ms com 4× e A FRIO ≤ 1 ms com CPU 1×, a frio com 4× registrada ao lado do laço de controle; + o `Segmenter` reaproveitado no formato | a emulação de 4× do Edge pausa a thread em fatias: o p95 de qualquer tarefa de ~0,1 ms passa de 1 ms; cumprir o número de antes pedia o resolvedor 4–6× mais barato só para medir a emulação. A troca é o que o jogador sente (0,1–0,2 ms) |
| `e2e-f5` no portão | projeto `runtime-e2e` criado; o teste continua opt-in | ~330 s de medida com CPU emulada no portão global (tudo em paralelo) mediria a carga; "montado = resolvido" já roda em happy-dom |
| ligar `LINKED_BY_DEFAULT` e o "Novela visual" com layout | com a V03 | muda o Ctrl+Enter em todo projeto (inclusive os "em migração", onde o "Concluir migração antes" é da V03) e pede trocar os roteiros do E14 |
| guarda → `accept` | na V08 | 4/4 aceitam; a guarda ainda protege quem valida sem resolver e players/CLIs antigos |
| V07a: `redirects.objects` dos fundidos | `none` por padrão (`merged` opcional) | a regra do mundo nunca funde objeto que o mundo alcança: nenhum save tem estado num fundido; o mapa espalharia estado velho e pesaria (SUB 575 K → 1.327 K) |
| "semelhante" com os papéis da I01 | mesmo papel no MESMO kit: caixa pela largura, etiqueta pela altura | só o papel juntava todos os kits; só a largura partia as etiquetas do JANTAR (7 larguras, um kit) |
| frase do alcance de uma edição do layout | calculada depois do quadro e juntada à mensagem da entrada (`noteEntry`) | 77–96 ms dentro do gesto com 810 falas (Edge); a frase chega um quadro depois, na mesma mensagem |
| alvo de toque oculto que o mundo não alcança (V07a → P03) | com a V07 | muda achados dos 3 jogos (hoje iguais byte a byte): entra com a medida antes/depois |
| camadas da faixa na Classificação de Slides | com a V09 | a grade não é lista: a forma do ponto de extensão depende dos blocos |
| meta da faixa (p95 ≤ 20 ms) | no ritmo da roda, A/B com e sem a camada | o arrasto rápido do E14 (33 ms) é a fila das miniaturas da F4, sem camada nenhuma |
| piso do reajuste do texto com escala > 1 | com a P02 | o critério dos 3 tamanhos nos 3 jogos é dela |

### 6.2 Decisões do fim da onda 2 (W9, 17/10/2026)

Detalhe e situação de cada pedido: `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 onda 2".

| Pedido | Decisão | Trade-off / motivo |
|---|---|---|
| piso do reajuste (P02, render `fitSpeech`) | APLICADO: com a escala pedida > 1 e o texto cabendo em 1, o piso da busca é 1 | uma medida a mais por caixa de fala que não cabe na escala pedida; antes, a busca por degraus de quebra de linha parava abaixo de 1 (Salve 57/57 caixas a até 0,887×); agora 0/0/0 caixas que cabiam no Normal ficam menores, transbordo igual |
| alvo de toque oculto que o mundo não alcança (V07a → V07 → verificador) | APLICADO com a exceção dos slides com MÓDULO/desafio | o protótipo sem a exceção tirava 6 achados verdadeiros do SUB (botões da loja do baralho que o módulo mostra); com ela, os 3 jogos dão os MESMOS achados (157/61/5) e só o caso da compactação (`ep1.s304`) sai |
| "seção JSON ≥ 5× menor" (V07) | RELIDO: as falas compactadas ≥ 5× (6,2× no estilo A do ep1); a seção inteira registrada (1,7× / 2,9× / 3,7×) | a meta supunha seções só de fala; as seções reais guardam minigames, menus e cenas que a compactação não toca (a regra do mundo); o JSON publicado ainda cai 2,5–3× no JANTAR e no Salve |
| bloco = cena + a junção da compactação (V09, desvio 1) | RATIFICADO | a junção lê o que o projeto registra (`origin` seguido + mesmo fundo), só em importados e nunca em página; 83 blocos no ep1 (regra pura: 120; "conversa": 68) |
| blocos na Classificação de Slides (V09, pedido 1) | ADIADO (pós-F5, arquiteto do editor; caso registrado) | ponto de extensão NOVO em dois donos (grade virtualizada, soltar, setas, seleção) sem critério da V08 que dependa; a faixa tem os blocos, a Classificação os selos (também no nome acessível); o critério da V09 fica PARCIAL, registrado |
| fila das miniaturas durante a rolagem (V09, pedido 6) | APLICADO (`hold` de 120 ms na faixa e na Classificação) | as miniaturas novas aparecem quando a rolagem para; o slide pesado deixa de custar um quadro por miniatura (a régua das camadas, §6.1, continua A/B). Medido no Edge: o arrasto rápido do E14 33 → 17 ms, a faixa recolhida 17,1 ms |
| ajuste da fala no Falante… e ao renomear (V03, pedido 6) | APLICADO (`dispatchRefitting`; renomear mede só as falas inline/NVL do personagem) | renomear num projeto com muitas falas NVL de um personagem mede todas (custo proporcional a elas); num projeto só ADV, nada |
| "Reajustar o texto das falas" depois de reestilizar o layout (V03) | ENCAMINHADO à V08 (medir no (b)); o gesto entra se houver fala transbordando | o critério (d) da V03 e o (b) da V08 pedem 0 seções regravadas na reestilização: refazer o ajuste sozinho regravaria |
| colar O(N²) (V03, pedidos 7 e 8) | ADIADO | 210 falas em 685 ms no Edge (meta 2 s); um lote num rascunho só muda o desfazer universal |
| Modo Roteiro como modo de exibição (V03, pedido 2) | ADIADO (pergunta ao teste com pessoas) | a sobreposição cumpre os critérios; um modo novo mexe no Shell e em todos os painéis |
| prévia F5 do editor com as telas do player (P02, E12 (5)) | ADIADO (pós-F5, arquiteto do editor) | a prévia já toca o resolvido; o "Jogar no Celular" e o site têm a camada inteira |

### 6.3 Decisões do fechamento da F5 (W9, 18/10/2026)

Detalhe e situação de cada pedido: `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 — fechamento da F5".

| Pedido | Decisão | Trade-off / motivo |
|---|---|---|
| guarda da F5 (item de SAÍDA; V08, pedido 1) | **padrão `accept`** nos 4 pontos de entrada; `{ f5: 'refuse' }` só explícito, com a mesma mensagem; a CLI passa `refuse` explícito quando pedido; os testes da guarda com `refuse` explícito | com `refuse` por padrão, toda ferramenta nova (F6, F7) teria de lembrar do `accept` para ler um projeto comum do editor; o seguro que fica: um player/CLI de antes da F5 leva o validador antigo, e o runtime recusa um slide cru com campos da F5 vindo de uma fonte sem resolver |
| `refuse` explícito no importador (`pipeline.ts`, `patches.ts`) | **ENCAMINHADO à I1 da F7** (dona do `importer/src/**`), com o caso sintético | a I1 ainda pode ter correção final no mesmo arquivo; sem o `refuse` o importador aceita um campo que nunca gera — sem efeito prático (num projeto "em migração" o editor pede **Concluir migração** antes de gravar um) |
| recortar + colar de slides da VN (V08, desvio 3 e os 2 majors do verificador) | RATIFICADO: no MESMO projeto = **arrastar para depois do slide ativo** (o cru; a promoção do recorte de uma base desfeita com os MESMOS IDs; as regras do arrastar no lugar novo); copiar continua congelado | colar a família pelo cru para a CÓPIA (V02-2) continua ADIADO; a régua "recortar+colar = arrastar" foi medida em 138 casos no capítulo de teste (0 diferente) |
| a Nova Fala depois de um passo de movimento (V08, achado major da aceitação + minor do verificador) | RATIFICADO: espera o toque SÓ depois de um PASSO (`isMotionStep`); a Fala v0 dos importados continua copiando avanço/transição | a regra geral ("a fala espera o toque") trocava o fade/▶ das falas importadas; a régua: o passo é o único slide sem fala que avança sozinho por desenho |
| Reajustar o texto das falas (B.4 da "Entrada") | ENTROU como gesto EXPLÍCITO (`speech.refitLines`) | 92 de 725 falas transbordavam depois de +4 pt; refazer sozinho ao reestilizar regravaria as seções (o (b) pede só o `project.json`) |
| medir `line.fit` ao compactar (V08, pedido 5) | ADIADO (arquiteto do editor) com o contorno escrito: Compactar → Reajustar | 25 falas do JANTAR transbordam logo depois de compactar; o gesto as conserta numa entrada |
| toque durante a transição de entrada (V08, pedido 4) | ENCAMINHADO (dono do player/runtime na F6); padrão proposto: o toque COMPLETA a transição e não avança | um toque duplo rápido no fim pula a tela final; o teste com pessoas manda observar |
| ⏩ em ritmo de quadro (V08, pedido 6) | ENCAMINHADO (idem) | é velocidade (~3–4 falas/s), não erro: para onde deve |
| canal de resultado `ctx.note` (V08, pedido 3) | ADIADO (arquiteto do editor; a L01 da F6) | a frase aparece e é verdadeira; só o ícone é o de aviso |

## 7. Fora da F5 (registrado para não se perder)

- **Emenda 2 do formato (opcional, onda 2, arquiteto da F5 + P01 + dono do importador)**: `Fill { type: 'background' }`
  para o `useBgFill` (E08 (3)): tipo novo de preenchimento, render, migração a partir de `origin.raw['p:sp@useBgFill']`
  e o critério "Aplicar a Todos atualiza as formas" do E08. Fora do caminho crítico da VN.
- **Padrão da guarda da F5 → `accept`**: quando P01, P03, P04 e V02 aceitarem (item de saída, arquiteto da F5) — **os 4
  aceitam desde a W9**; muda no fechamento da F5 (V08), depois de conferir quem ainda valida sem resolver — a lista
  exata dos lugares está na seção V08, "Entrada da V08" (A.1). **FEITO no fechamento (W9, 18/10)**: padrão `accept`
  (§6.3); falta só o `refuse` explícito do importador, com a I1 da F7.
- **Pós-F5, com dono** (CONTRATO_MUDANCAS, "Pedidos da W9 — fechamento da F5"): o toque na transição de entrada e o ⏩
  em ritmo de quadro (player/runtime, F6); `line.fit` ao compactar, `ctx.note`, "Jogar no Celular" com os bytes não
  gravados (arquiteto do editor); os ADIADOS das ondas 1 e 2 (a lista D da "Entrada da V08").
- F6: gatilhos novos, "Visível quando" no painel, regras novas do verificador que não são da VN (`flow.tapAnywhereMenu`).
- F7: importar `.pptm` no editor (a compactação roda depois dele), publicar com 1 clique.
