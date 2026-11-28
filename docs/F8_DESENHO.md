# Desenho da F8 — acabamento de VN comercial e produção em escala (normativo para as tarefas)

> Escrito pelo arquiteto da F8 (25/10/2026) junto com o `docs/PLANO_F8.md`. É o desenho CONCRETO que as tarefas
> seguem: campos do formato, semânticas novas do runtime, o gerador de roteiro, a prova sem jogar, as telas do player e
> o pacote Windows. Divergência entre este texto e o `docs/FORMATO.md` depois do S0: **vale o FORMATO**. Mudou o
> desenho? Pedido ao arquiteto da F8 (com o caso que falha) e siga com um contorno.
>
> **Nada de jogo aqui.** Todo exemplo é inventado (personagens ANA e CAIO, cenas `abertura`/`parque`, imagens
> `fundo_parque`, `ana_sorriso`). A F8 nasce de um jogo grande que mora FORA do repositório (DECISOES #24); nenhum nome,
> texto, ID de cena, contagem ou dimensão dele entra em código, teste, fixture, comentário ou doc, e nenhum exemplo
> reproduz um MOTIVO dele (mecânica com o número, figurino ou objeto de continuidade, evento de item, forma de capítulo)
> — PLANO_F8 regra 2, "checagem de motivos".

## 1. Formato da F8 (F8.S0 — arquiteto)

Tudo **aditivo e opcional**: nada de `novelo/2`, nada de migração de projeto, save ou perfil (`SAVE_FORMAT_VERSION` e
`PROFILE_FORMAT_VERSION` iguais). Um projeto, save ou perfil gravado antes da F8 continua válido e se comporta igual,
com UMA exceção decidida pelo Erick (W19, "Decisões menores"): o fim do último capítulo de um jogo feito no editor
volta à tela de título (`lastChapterEnd`, abaixo). O S0 entrega os campos de uma vez (uma rodada só no formato), com
tipos, validadores (`validateProject`, `validateSectionFile`, `validateSave`, `validatePlayerProfile`),
`checkProjectIntegrity`, `checkExpr`, `forEachReference`/`remapIds` (para os campos que citam ID), o `FORMATO.md` e
testes. Os consumidores (runtime, player, render, verify, editor) implementam nas tarefas; até lá o campo é INERTE.

**Janela do S0 no runtime** (o marco 1 só fecha DEPOIS do portão do S1). Valor novo de enum e função nova quebram o
runtime sem ela: o tipo da requisição `startChapter` em `runtime/src/core/actions.ts` só aceita `'start' | 'continue'`,
e o teste de paridade do runtime exige que as funções do contexto sejam EXATAMENTE as de `GAME_FUNCTIONS`. Por isso o
S0, como arquiteto de plantão (dono de `core/actions.ts` depois do S1), (1) alarga o tipo de `mode` (`replay` é
registrado e ignorado até a F8.09 — ação que falha em runtime: registrada e ignorada); (2) acrescenta ao `GameEvalEnv`
o provedor `saves?: { hasSave(): boolean }` e o liga, no `dom/game-runtime.ts` (também do plantão depois do S1), ao
`dom/saves.ts` extraído pelo S1 (o índice síncrono é da F8.06); (3) põe stubs INERTES nos módulos que o S1 cria: `here`/`times`/`chosen`
em `core/passage.ts` (`false`/`0`/`null`) e `hasSave` em `core/eval-functions.ts` (o provedor, ou `false`). O teste de
paridade continua verde sem ser editado. As funções de verdade moram nesses dois módulos: `passage.ts` é da F8.14 (2a)
e `eval-functions.ts` é da F8.04 (2b); `logic.ts` só faz o rastreio de dependências (`exprDeps`) das funções novas.

| Campo | Arquivo (`format/src/…`) | Tarefa | Ausente = | Validação / integridade | Player/editor de antes da F8 |
|---|---|---|---|---|---|
| `Project.titleSlide?: SlideId` | `types/project.ts` | F8.04 | título nativo | integridade: o slide existe (erro) e é de capítulo `launcher` (aviso `title.notLauncher`) | aviso de campo desconhecido; título nativo |
| `PlayerSettings.lastChapterEnd?: 'title' \| 'start'` | `types/project.ts` | F8.04 | `'start'` com `Project.import` (importados: regra da F0); senão `'title'` (decisão W19) | enum | aviso; regra antiga |
| `MenuAction.menu` + `'quit' \| 'backlog'` | `types/actions.ts` | F8.04 | — | enum | **recusa** (valor novo: falha alta, nunca calada) |
| função de jogo `hasSave()` (aridade 0; contextos `game` e `profile`) | `game-functions.ts` | F8.04 (stub do S0 m1 em `core/eval-functions.ts`) | — | `checkExpr` | **recusa** (função desconhecida) |
| `PlayerSettings.theme?: PlayerTheme` (§5.2) | `types/theme.ts` (novo) + `project.ts` | F8.05 | a aparência de hoje | cores `#RRGGBB[AA]`; fontes de `@vnbobo/fonts` (outra família = aviso `theme.font`); imagens = AssetId de imagem (integridade); par texto/superfície < 4,5:1 = aviso `theme.lowContrast` | aviso |
| `SAVE_SLOT_RE` aceita `1`..`99`; `player.saveSlots ≤ 99` | `ids.ts`, validador | F8.06 | `1`..`9` continuam | regex, faixa | um player antigo ignora os slots `10`..`99` (registro) |
| `SaveData.thumb?: AssetId` | `types/save.ts` | F8.06 | sem miniatura | forma; o player confere o asset ao mostrar (sumiu = sem miniatura) | ignora |
| `BuildManifest.thumbs?: Record<AssetId, BuiltFile>` (a variante pequena das imagens que podem ser miniatura, §5.3) | `types/build.ts` | F8.06 | o slot sem miniatura | forma; todo arquivo citado existe no site (teste do build) | ignora |
| `PlayerPrefs.boxOpacity?`, `highContrast?`, `fullscreen?`, `reduceMotion?`, `reduceShake?`, `vibrate?` | `types/save.ts` | F8.07 | desligados; opacidade do layout | faixas (`boxOpacity` 0..1) | ignora |
| `PlayerSettings.minBoxOpacity?` (padrão 0,7), `options?: GameOption[]`, `autoFitSpeech?: boolean`, `idleHintMs?: Ms` | `types/project.ts` | F8.07 | 0,7 / nenhuma / `false` / sem ▶ discreto | `GameOption { id, label, group?, default: boolean, role?: 'sensitive' }`; `id` = nome de flag de perfil, único | aviso |
| `Effect.intensity?: 'shake' \| 'flash' \| 'motion'` | `types/timeline.ts` | F8.07 (03a/03d emitem) | sempre executa | enum | aviso; executa |
| `Slide.autoStop?: boolean`, `Slide.autoHoldMs?: Ms` | `types/slide.ts` | F8.07 | `false` / 0 | `autoHoldMs ≥ 0` | aviso; o Auto não para |
| `StartChapterAction.mode` + `'replay'`; `at?: SlideId`; `set?: Record<VarName, JsonValue>` | `types/actions.ts` | F8.09 (S0 m1 alarga o tipo no runtime; até a F8.09, registrado e ignorado) | — | `at` existe e é do capítulo; `set` só com variáveis declaradas e valor do tipo | **recusa** |
| `Chapter.lockedTitle?: string` | `types/project.ts` | F8.09 | "Capítulo N" | — | aviso; título por extenso |
| `VariableDef.scope` + `'section'`; `VariableDef.section?: SectionId` (obrigatório nesse escopo, com `chapter`) | `types/project.ts` | F8.14 | — | integridade: a seção existe no capítulo | **recusa** |
| funções `here(slide)`, `times(slide)`, `chosen(slide)` (contextos `game` e `trigger`) | `game-functions.ts` | F8.14 (stubs do S0 m1 em `core/passage.ts`) | — | `checkExpr`; a integridade avisa slide inexistente (`expr.unknownRef`, como `visited`) | **recusa** |
| `SaveData.passage?: PassageState`; `CallFrame.passage?: PassageState` | `types/save.ts` | F8.14 | passagem nova ao carregar | forma (§2) | ignora |
| função embutida `join(lista, separador)` | `expr/eval.ts` (`BUILTIN_FUNCTIONS` + `BUILTIN_ARITY`) | **S0** implementa e testa (o teste de paridade embutidas × aridade é do formato); a F8.03d só emite | — | aridade 2 | **recusa** |
| `DialogueLine.portrait?: AssetId \| null` (`null` = placa sem retrato; asset = retrato explícito) | `types/slide.ts` + `resolve.ts` | F8.03a | retrato pela expressão (§5.3.2 de hoje) | asset de imagem (integridade) | aviso; retrato pela expressão |
| `ImageObject.sensitive?: { alt?: AssetId }`; `Chapter.contentWarning?: string` | `types/objects.ts`, `project.ts` | F8.15 | mostra sempre / sem aviso | `alt` é imagem | aviso; mostra |
| `PlayerPrefs.contentWarnings?: boolean` (preferência, NÃO flag de perfil: as flags dividem o espaço de nomes com as `GameOption`) | `types/save.ts` | F8.15 | `true` — avisos ligados (decisão menor 9) | booleano | ignora |
| `PlayerProfile.warningsSeen?: ChapterId[]` (avisos de conteúdo já vistos) | `types/save.ts` | F8.15 | nenhum visto | IDs de capítulo, sem repetição | ignora |
| `BuildManifest.engine?: { version: string; commit?: string; dirty?: boolean }` | `types/build.ts` | F8.01 | — | forma | ignora |

**Regras do S0.** (1) Valor NOVO de enum e função nova são RECUSADOS por um consumidor antigo — falha alta, com a
mensagem de sempre (precedente: `left`/`slice` na W15); campo novo é aviso de campo desconhecido. (2) Os campos que citam
ID entram em `forEachReference` e `remapIds` (`titleSlide`, `at`, `thumb`, `portrait`, `sensitive.alt`). (3) A
fixture `minimal` e todos os projetos de `local/projects` validam sem mudança (0 erro, 0 aviso novo); uma fixture
SINTÉTICA nova `packages/format/fixtures/f8/` tem TODOS os campos e valida; saves e perfis de fixture antigos carregam.
(4) O editor preserva o que não edita: abrir e gravar um projeto com todos os campos da F8 mantém todos (teste de ida e
volta no editor, pedido ao arquiteto do editor no S0). (5) Teste de saída: `format/test/f8-format.test.ts` prende a
lista desta tabela.

**Fim do capítulo (`lastChapterEnd`, normativo; runtime da F8.04 em `core/end.ts`).** O runtime não conhece uma
"ordem" de capítulos: o "último capítulo" é o capítulo cujo `endShow` não tem para onde voltar — o fim daquele caminho.
(a) `endShow` com `returnTo` válido → esse slide, com qualquer valor. (b) `'start'` = o `endShowDestination` de HOJE,
inalterado: sem `returnTo`, o capítulo de `project.start` vai à tela de título e qualquer outro vai a `project.start`.
(c) `'title'`: sem `returnTo`, QUALQUER capítulo vai à tela de título. "Tela de título" = o `titleSlide`, quando houver
(F8.04), senão a nativa. O padrão (campo ausente) é a tabela acima: `'start'` com `Project.import`, `'title'` sem ele.
A frase do editor (`chapterExitOf`, pela mesma função) acompanha. Teste: {com `returnTo`, sem} × {capítulo de
`project.start`, outro} × {`'title'`, `'start'`, ausente com `import`, ausente sem `import`} — 16 casos no runtime e a
frase do editor nos 8 sem `returnTo`.

## 2. Estado de passagem (F8.14)

**Problema** (o tema mais repetido do diário): `visited()` vale para a PARTIDA inteira. Um menu que volta a si mesmo, um
minijogo curto ou um eco "você fez X" mentem quando a cena é rejogada na mesma partida (revisita, capítulo de novo,
voltar no histórico e escolher outra opção): os dois ramos ficam "visitados", a contagem de acertos soma a passagem
anterior e o ponto de exploração já visto some.

**Passagem.** Uma passagem por uma seção S começa quando o jogo ENTRA num slide de S vindo de FORA de S — por navegação
(`goto`, `next`, `prev`, `first`, `last`, `randomGoto`, `lastViewed`, `endShow`), pelo `call` (no chamado),
`startChapter` (todos os modos), `newGame`, `retry` sem checkpoint — e quando um save sem `passage` é carregado. Não
começa passagem: navegar DENTRO de S (é o laço do menu), a sobreposição de pausa, e o `return` (volta à passagem
guardada no quadro de chamada, `CallFrame.passage`). `load` e `retry` com checkpoint restauram a passagem gravada; o
"voltar fala" restaura o instantâneo inteiro (a passagem vai junto, porque mora no `GameState`).

**Estado** (`GameState.passage`, gravado em `SaveData.passage`): `{ section: '<capítulo>/<seção>', visits:
Record<SlideId, number>, chosen: Record<SlideId, ObjectId> }`. Toda ENTRADA num slide soma 1 em `visits[slide]`
(inclusive a reentrada por salto). A ativação de um item de `choices` grava `chosen[slide] = item` (o último vence). Ao
começar uma passagem de S: `visits` e `chosen` vazios e as variáveis `scope: 'section'` de S voltam ao `initial`.

**Funções** (`game` e `trigger`): `here(slide)` = `visits[slide] > 0` E o slide é de S (fora de S = `false`; o
Verificar avisa — F8.16); `times(slide)` = `visits[slide]` (0 fora de S); `chosen(slide)` = o `ObjectId` do item
escolhido por último no menu daquele slide nesta passagem, ou `null`. O compilador do roteiro esconde os IDs
(`escolhido(#menu) == "a"` → `chosen("<id do slide>") == "<id do item>"`).

**Variáveis de seção** (`scope: 'section'`, com `chapter` e `section`): moram no `vars` como as outras (o save não muda
de forma), voltam ao `initial` a cada passagem nova da seção e valem `initial` lidas fora dela (o Verificar avisa a
leitura fora — F8.16). Não entram no histórico de decisões nem nas variáveis de série/capítulo do Novo Jogo de outro
jeito que não o `initial`.

**Normativo junto** (pedido do diário, testado na F8.14): `visibleWhen`/`enabledWhen` de um objeto são reavaliados a
CADA exibição do slide — chegada sequencial, por salto, por `return`, depois de carregar e depois da pausa.

## 3. Roteiro → projeto (`@vnbobo/screenplay` + `vnbobo roteiro`)

### 3.1 Pacotes e arquivos

- **`packages/screenplay`** (novo, PURO como o `format`: sem Node nem DOM; `tsconfig.src.json` confere): analisador
  (texto → árvore com arquivo:linha:coluna), compilador (árvore + dados → `Project` + `SectionFile[]` usando só tipos do
  `@vnbobo/format`), travamento de IDs (§3.5), regras como dados (§3.11), relatórios (§3.9).
- **Contrato de extensão** (`src/extension.ts`, da 03a; o barril é do S0) — a 03b e a 03d só entram por ele, sem editar
  arquivo da 03a (precisou de gancho novo = pedido à 03a):
  - **diretivas:** `registerDirective({ name, parse, compile })`; cada nome tem UM dono (o núcleo da 03a ou a vitrine
    da 03d); nome repetido = erro no registro; diretiva desconhecida = erro com a lista das conhecidas;
  - **atributos:** `registerAttribute({ on, key, compile })`, em que `on` é uma diretiva do núcleo (`@entra`, `@fundo`,
    `@tela`, `@fx`, `@sai`…) ou a linha de opção (`* opção …`) — é por aqui que a vitrine acrescenta `transicao=… direcao=…`,
    `pelo-preto`, `entra=apagar:esquerda`, `letra`, `em=<região>`/`em=<personagem>:<âncora>`, `desloca=`/`escala=` e
    `icone=`/`em=` nas opções; atributo sem dono = erro com a lista dos conhecidos;
  - **contexto de compilação:** o modelo de palco do quadro corrente (identidades, vagas, camadas, objetos), os
    resolvedores (elenco, catálogo, regiões, âncoras, predefinições do `palco*.json`), as operações do palco
    (`stage.add`/`stage.update`/`stage.remove`), `addEffect`, `setTransition`, **`breakSlide({ transition? })`** (fecha
    o quadro corrente num slide e abre outro: é o que `@move` e `@plano` usam — a semântica da §3.3 continua valendo
    para os quadros resultantes), `hideBoxFor(ms)` (`@impacto`) e erros/avisos com arquivo:linha:coluna;
  - **saída para as regras:** `CompileResult.frames` — UM quadro por slide (§3.3): imagens visíveis com camada e
    identidade, retrato da placa, espelhamento, modo, estado narrativo, texto das caixas e arquivo:linha. A 03b
    implementa `checkContinuity(frames, regras, catálogo, elenco)` em `src/rules/**`; o comando da 03a a chama (marco C)
    quando existe `regras.json`;
  - `src/directives/index.ts` (da 03a) junta `core` (03a) e `vitrine` (03d, que só registra pela API);
  - **teste do contrato** (03a, marco B): uma diretiva falsa e um atributo falso registrados de FORA do núcleo (como a
    vitrine fará) compilam; a colisão de nomes dá erro; `breakSlide` gera o slide a mais com a transição pedida.
- **Comando `vnbobo roteiro`** (Node, `packages/cli/src/commands/roteiro.ts` + `cli/src/screenplay/**`): lê os
  arquivos, trava a pasta do roteiro, copia/vincula as imagens conferindo o SHA-256, grava o projeto por
  `serializeDocument`, reaplica `patches/editor.json` (a função do importador, exportada por `@vnbobo/importer`), roda as
  regras (§3.11), a validação, a integridade e o `verifyProject`. `--verificar` compila e avalia sem gravar nada (código
  ≠ 0 com violação de erro); `--catalogar` só grava/atualiza o `catalogo.json` do roteiro (§3.8).

```text
vnbobo roteiro <pasta-do-roteiro> --dir <pasta-do-projeto> [--cenas <ids> | --capitulos <ids>] [--proposta <arquivo>]
               [--integrar] [--vincular] [--verificar] [--relatorio <pasta>] [--force] [--cache <pasta>]
vnbobo roteiro <pasta-do-roteiro> --catalogar <pasta-de-imagens>
```

| Arquivo (projeto do USUÁRIO, fora do repositório) | Conteúdo |
|---|---|
| `roteiro.json` | capítulos (id, título, `story`/`launcher`, `unlockWhen`, pausa, `gerar`), a lista ordenada de cenas de cada capítulo, granularidade das seções (`cena` ou `capitulo`), variáveis, itens, opções do jogador, marcação automática de vistos (`"marcarVistos": {"tela": "galeria.{alias}"}`), os arquivos de palco |
| `elenco.json` | personagem → nome exibido, cor, lado padrão, expressões/poses → alias; personagens de apoio como família → indivíduos → expressões, e o vínculo pessoa ↔ modelo de grupo (um resolvedor de elenco só, usado pelo compilador, pelas regras e pelos relatórios) |
| `catalogo.json` (gerado e atualizado por `--catalogar`, §3.8; editável à mão) | alias → arquivo de origem, SHA-256, largura, altura, alfa; **calibração** (caixa da arte útil; linha dos olhos; âncoras nomeadas — cabeça, mãos —, quando houver); **regiões nomeadas** (retângulos, para pontos clicáveis e posições: `fundo_parque:chafariz`); **etiquetas** livres (`luz: noite`, `segura: guarda-chuva`, `figurino: cachecol`) lidas pelas regras |
| `palco*.json` (opcional) | vagas nomeadas com linha dos olhos e altura útil em pt (vagas "de longe" = vagas com altura útil menor; `espelhar` por vaga, opcional); **ordem das camadas** (fundo, cenário, multidão, personagens, insertos, efeitos, tela cheia, interface); layouts de fala por nome; predefinições de animação (`anim`) feitas das 7 primitivas; predefinições de cartão, carimbo, luz e decoração (03d). Vários arquivos juntados sem chave repetida (erro se houver) |
| `regras.json` (03b, opcional) | §3.11 |
| `*.vnr` | uma cena por arquivo, UTF-8 |
| `<cena>.ids.json` | gerado só com `--integrar`, versionado pelo usuário junto do `.vnr`: a sequência ALINHADA e os redirects acumulados (§3.5) |
| `.vnbobo-roteiro.json` (na pasta do PROJETO) | marca do gerador: versão do `screenplay`, SHA-256 da última geração por arquivo gravado — base do "em migração" (§3.7) e do escopo (§3.6) — e a lista dos assets VINCULADOS com o SHA-256 (§3.8) |

**Padrões (projeto mínimo, sem edição à mão).** Sem `roteiro.json`: um capítulo `cap1` (`story`) com os `.vnr` da pasta
em ordem de nome, granularidade `cena`, sem variáveis além das declaradas nos `.vnr`. Sem `elenco.json`: cada código de
falante é um personagem com o próprio código como nome exibido e expressões pelos aliases `<código em minúsculas>_<expr>`
do catálogo. Sem `palco*.json`: as vagas `esquerda`, `centro` e `direita` e as camadas na ordem acima, com medidas
padrão (constantes do `screenplay`, documentadas no `ROTEIRO.md`). Sem linha dos olhos no catálogo: ela sai da caixa da
arte útil (uma fração fixa da altura útil a partir do topo, constante documentada); sem alfa, a caixa da arte útil é a
borda do PNG. SHA-256 no catálogo: conferido quando existe (o `--catalogar` sempre o grava).

### 3.2 Sintaxe — ROTEIRO v0 (resumo; a 03a escreve o `docs/ROTEIRO.md` e o CONGELA antes de implementar)

```text
// comentário até o fim da linha (o texto do jogo nunca é lido como marcador de pendência)
@cena abertura titulo="(título)"           abre a cena (uma seção, ou um bloco da seção do capítulo)
@meta fonte="(origem)" estado=rascunho      metadados livres → relatório (lidos no cabeçalho, não no 1º passo)
@modo memoria                               presente (padrão) | memoria | sonho | … — por trecho; disponível nas regras
@estado cachecol=guardado                   variáveis de estado narrativo (base das regras e da revisita)
@fundo fundo_parque transicao=esmaecer 600  (ou @fundo cor=#000000: fundo de cor sólida, sem asset)
@tela ilustracao_07 transicao=esmaecer 800  tela cheia (objeto imagem na camada "tela cheia"; marca vista se pedido)
@entra ANA expr=sorriso em=esquerda [camada=…] [espelhar]     espelhar: opção do roteiro, permitida por padrão (§3.4)
@expr ANA triste                            troca o sprite NO PALCO daqui em diante
@sai ANA
@fx brilho_01 em=50%,40% anim=pulsar intensidade=flash [camada=cenario]
@tremor leve | @tremor ANA forte            tremor do palco inteiro (inclusive a tela cheia aberta) | de um só personagem
@musica tema_01 | @som campainha | @musica parar      (@ambiente: reservado — canal ambiente é F9)
@layout pensamento                          layout das falas seguintes (adv, nvl, balao ancora=CAIO, chat, legenda…)
@limpa                                      página nova (NVL/chat)
ANA: fala                                   fala com falante
ANA (surpresa): fala                        expressão no retrato e no palco
ANA [sem-retrato]: fala                     placa sem retrato (DialogueLine.portrait = null)
> narração                                  fala sem falante
@escolha pergunta="(1ª vez)" volta="(na volta)" [tipo=interacao] [fecha-vazio -> #saida]
  * opção A -> #a  {simpatia = simpatia + 1}
  * opção B -> #b  se escolhido(#menu) != "b"
#a
@junta [manter]
@se len(conchas) >= total_conchas … @senao … @fim
@var simpatia = 0 | @var local tentativas = 0 | @flag registro_01 | @item dar mochila | @desbloqueia tela:ilustracao_07
@objeto imagem moldura_01 em=10%,10%,30%,20% se flag(registro_01)     telas desenhadas (menus, galerias)
@botao "Voltar" em=80%,90% acao=voltar
@ponto "(nome do local)"                    rótulo do save
@parada | @segura 1500                      Auto e Pular param | o Auto segura 1,5 s e segue (o Pular passa)
@espera 800 | @clique
@continua                                   abre a cena com o palco do fim da anterior (quando veio dela)
#rotulo palco=limpo                         rótulo alcançado por salto: corta a herança do palco
ANA: fala ^k3                               âncora explícita de ID (reordenar sem perder o "já lido")
```

### 3.3 Semântica de palco (normativa no ROTEIRO.md, com teste — o diário mostrou que ninguém a afirmava)

1. **Um quadro por slide.** As diretivas entre duas caixas valem JUNTAS no slide da caixa seguinte, na ordem escrita;
   a ordem dentro do mesmo passo não muda o resultado das regras (03b avalia o quadro final). Duas transições no mesmo
   slide: vale a última, com aviso.
2. **Passo sem caixa.** Diretivas sem caixa depois delas, antes de `@espera`/`@clique`/fim, viram um slide sem fala (o
   "respiro"): as vagas do layout somem (FORMATO §5.3.2); com `idleHintMs` o ▶ discreto aparece (F8.07).
3. **Escolha.** O slide da pergunta tem o palco de antes do menu; cada ramo começa com esse palco; as diretivas
   pendentes ANTES do menu valem no slide da pergunta.
4. **Condicional.** Cada ramo de `@se/@senao` começa com o palco de antes do bloco (como a escolha); um ramo que só muda
   o palco vira ação condicional na ENTRADA do slide seguinte (aviso informativo).
5. **Junção.** Depois de `@junta`/`@fim` o palco volta ao de antes do bloco — com `@junta manter`, fica o do ramo, e o
   compilador CONFERE que todos os ramos chegam com o mesmo conjunto de identidades (senão erro com as diferenças).
6. **Rótulo alcançado por salto.** `#rotulo palco=limpo` (ou um palco declarado nas diretivas seguintes) corta a
   herança; sem isso o slide herda do anterior na ordem do arquivo, e o Verificar avisa quando o pai da herança não leva
   ao slide por nenhum caminho (F8.16, `vn.inheritsUnreached`).
7. **Herança × caminho.** O palco nunca depende do caminho do jogador (FORMATO §5.3): o compilador escolhe o
   `inherits.from` de cada slide pela regra acima e nunca usa estado do jogo para montar o palco.

### 3.4 Posição pela calibração, camadas e proporção

- O sprite é posto pela **caixa da arte útil** do catálogo, levada à altura útil e à linha dos olhos da vaga — nunca
  pela borda do PNG: dois retratos com a mesma arte e margens diferentes saem com a arte útil igual no palco. Sem
  calibração ou sem `palco*.json`, valem os padrões da §3.1 (o gerador funciona sem nenhum pipeline externo).
- **Espelhar é opção do roteiro**, permitida por padrão: `@entra ANA espelhar` (ou `espelhar` na vaga do `palco*.json`)
  sai com `flipH`; sem pedido, nunca há `flipH` (o lado é da vaga). Quem NÃO pode ser espelhado (traços assimétricos,
  texto desenhado na arte) é declarado como DADO em `sem_espelhar` no `regras.json` (§3.11): a imagem coberta pedida
  espelhada é violação de erro, com arquivo:linha, e nada é gravado.
- Os objetos saem na **ordem das camadas** do `palco*.json`; `camada=` põe uma instância em outra camada (efeito ou
  objeto "de cenário" atrás dos personagens). A tela cheia é um OBJETO imagem na camada "tela cheia" (por isso ela
  entra no grupo do tremor e recebe efeitos e câmera por cima).
- **Proporção:** objeto de imagem com UMA dimensão dada (`larg=` ou `alt=`) tira a outra do arquivo; com as duas, a
  proporção do arquivo é conferida (desvio > 2 % = aviso do compilador; o Verificar avisa em qualquer projeto — F8.16).
- **Tremor do palco** (FORMATO não tem câmera): numa cena com `@tremor`, o fundo vira objeto imagem com sangria de ~3 %
  de cada lado, o palco inteiro (fundo, cenário, multidão, personagens, insertos, efeitos, tela cheia; nunca a caixa de
  fala) vai para um grupo-raiz e o efeito do grupo sai com `intensity: 'shake'`. `@tremor ANA forte` (também da 03a:
  um nome de diretiva, um dono) põe o efeito só no objeto do personagem.

### 3.5 Travamento de IDs, IDs provisórios e trava de pasta

- **Chave estável** de cada caixa/objeto: a âncora explícita (`^k3`) ou a posição ALINHADA. Na regeneração, a
  sequência nova de caixas é alinhada à do travamento por diferença (LCS sobre falante + texto normalizado): caixa
  igual mantém o ID; caixa EDITADA no mesmo lugar (substituição 1:1 dentro de um trecho alterado do mesmo tamanho)
  mantém o ID; caixa inserida ganha ID novo; caixa apagada vira `Project.redirects.slides[velho] = vizinha` (o save
  feito ali cai no slide certo). Objetos do palco: chave = cena + identidade (personagem, alias + nome de instância).
- **Passos sem caixa** (o respiro, `@espera`/`@clique`, o slide da pergunta de um menu sem caixa antes): chave = o
  rótulo mais próximo acima (ou o começo da cena) + a assinatura das diretivas do passo (tipos e alvos, sem números) +
  o ordinal entre os passos sem caixa daquele trecho com a mesma assinatura.
- **Itens de `choices`** (entram em `chosen()` e em `SaveData.passage.chosen` — trocar o ID muda o que um save lê):
  chave = a âncora `^k` da linha da opção, senão o rótulo de destino (`-> #a`), senão o texto normalizado da opção + o
  ordinal no menu.
- **`<cena>.ids.json`** guarda o que o alinhamento precisa, não só "chave → ID": `{ versao, cena, caixas: [{ chave,
  falante, hashTexto, id }] (na ordem da cena), passos: { chave: id }, objetos: { chave: id }, opcoes: { chave: id },
  redirects: { idVelho: idNovo } }`. Os redirects são ACUMULADOS (uma cadeia a→b, b→c vira a→c) e, como o projeto é
  regravado do zero a cada geração, voltam inteiros a `Project.redirects` em toda geração.
- **Só `--integrar` grava travamentos**, sob uma trava de arquivo na pasta do roteiro (`.roteiro.lock`: agente, PID,
  hora; uma 2ª integração espera até 30 s ou sai com mensagem; trava de PID morto é retomada com aviso). Sem
  `--integrar`, o travamento é SÓ LEITURA e uma chave nova recebe um **ID provisório determinístico** (derivado da cena
  e da chave por SHA-256 → ULID com o mesmo alfabeto), o MESMO que a próxima integração vai gravar, salvo colisão
  (relatada). Vários autores (pessoas ou agentes) geram ao mesmo tempo, cada um na sua pasta de saída.
- IDs gerados seguem o formato (`<capítulo>.s<ULID>`, `<slide>/<ULID>`); nada de posição de slide no ID.

### 3.6 Escopo e cena proposta

- `--cenas`/`--capitulos` compilam só o escopo e os destinos dos seus saltos; um erro de sintaxe fora do escopo vira
  aviso. Sem escopo, compila tudo o que o `roteiro.json` marca para gerar.
- **Saída com escopo:** o resultado é sempre um projeto INTEIRO e válido — o `project.json` é regravado (capítulos e
  variáveis vêm do `roteiro.json`) e as seções do escopo são MESCLADAS sobre as da geração anterior que está no `--dir`,
  conferida pela marca `.vnbobo-roteiro.json` (as seções fora do escopo ficam como estão, com o SHA-256 da marca). Sem
  geração anterior no `--dir` (ou com a marca de outro roteiro) = erro claro: "gere o projeto inteiro primeiro (sem
  `--cenas`/`--capitulos`)".
- `--proposta <arquivo.vnr>` compila e verifica uma cena que AINDA NÃO está na lista oficial, na posição declarada no
  próprio arquivo (`@depois <cena>`), com as regras de continuidade, numa saída à parte; nunca grava no projeto
  oficial nem no travamento; o relatório traz o pedido de inclusão pronto para quem é dono do `roteiro.json`.

### 3.7 Projeto "em migração"

O gerador grava `editor.json` com `state: "migrating"` (EDITOR §8.4) e a marca `.vnbobo-roteiro.json`; depois de
compilar, **reaplica `patches/editor.json`** (FORMATO §11.2) — uma posição ajustada no editor sobrevive às
regenerações. Recusa sobrescrever, sem `--force`, um projeto `owned` ou alterado fora do gerador e fora dos patches
(SHA-256 diferente da marca), com mensagem clara. O projeto gerado NÃO tem `Project.import` (o "Reimportar do
PowerPoint" não aparece); os textos do editor para "em migração" num projeto com a marca do gerador ("o gerador do
roteiro deixa de regravar este projeto") são pedido ao arquiteto do editor (ou da 03c).

### 3.8 Catálogo e cópia conferida

`assets/<id>.<ext>` copiado da origem do catálogo conferindo o SHA-256 antes e depois (diferente = erro, nada
copiado; alias fora do catálogo = erro). O SHA-256 de cada origem fica em cache por tamanho + data de modificação no
`--cache` (a regeneração sem mudança na arte não relê as imagens). Com `--vincular`, link físico quando a origem está
no mesmo volume (o gerador nunca escreve na origem). **Cuidado do vínculo:** o link divide o MESMO arquivo, então uma
edição no lugar da arte de origem muda o arquivo do projeto sem mudar o ID; por isso a marca `.vnbobo-roteiro.json`
lista os assets vinculados com o SHA-256, e o `vnbobo build` e o `vnbobo verify` conferem esses arquivos antes de ler
(função `checkLinkedAssets` da 03a; a chamada nos dois comandos é um gancho do arquiteto de plantão no portão da onda 1)
e falham com mensagem ("a arte de origem mudou: regenere com `vnbobo roteiro`") quando não batem. O `ROTEIRO.md`
documenta. O ID de produção do usuário vira alias no relatório, nunca no site.

**`--catalogar <pasta-de-imagens>`** grava ou atualiza o `catalogo.json` do roteiro sem nenhum pipeline externo: para
cada PNG/JPEG/WebP da pasta, alias pelo nome do arquivo (normalizado às regras de alias), SHA-256, largura, altura, alfa
e a caixa da arte útil calculada pelo alfa (decodificação com o `sharp` que a CLI já tem). Na atualização, PRESERVA o
que foi editado à mão (linha dos olhos, âncoras, regiões, etiquetas), atualiza o que o arquivo determina (SHA-256,
tamanho, caixa da arte útil) e relata os aliases novos, os que mudaram e os que sumiram (estes ficam marcados, nunca
apagados em silêncio).

### 3.9 Relatórios (`--relatorio <pasta>`)

`cenas.csv` (cena, capítulo, ordem, seção, 1º e último slide, caixas por tipo, palavras — UMA definição de palavra, a
de `iterationUnits` —, maior sequência sem interação, imagens usadas, `@meta`), `imagens.json` (alias → asset,
arquivo, SHA-256, cenas que usam, caixas sobre cada tela cheia), `menus.json` (cena, pergunta, opções, alvo de cada
opção, `tipo=interacao`). Nomes de coluna genéricos; o projeto do usuário converte no formato que quiser.

### 3.10 Determinismo

Mesma entrada → mesmos bytes (sem data, sem ULID aleatório, `serializeDocument`, ordem estável de tudo). Erros com
`arquivo:linha:coluna` e o nome do arquivo do usuário (nunca o caminho absoluto no projeto ou no site).

### 3.11 Regras de continuidade como dados (F8.03b)

```jsonc
{
  "janelas":    [{ "imagens": ["ana_cachecol_*"], "desde": "parque", "ate": null, "motivo": "(texto)" }],
  "estado":     { "cachecol": { "inicial": "usando", "transicoes": [{ "em": "parque", "para": "guardado" }] } },
  "proibicoes": [{ "quando": "cachecol == 'guardado' && modo == 'presente'", "imagens": ["ana_cachecol_usando_*"], "motivo": "(texto)" }],
  "insertos":   [{ "proibido_sobre": "segura", "motivo": "não duplicar o objeto que a imagem já mostra" }],
  "sem_espelhar": ["ana_*"],
  "termos":     [{ "termo": "(palavra ou expressão)", "quando": "cachecol == 'guardado'", "motivo": "(texto)" }],
  "momento":    { "etiqueta": "luz", "cenas": { "parque": "noite" } },
  "sequencias": [{ "imagens": ["ilustracao_07", "ilustracao_08"] }]
}
```

(`sem_espelhar` é opcional: sem ele, nada é proibido de espelhar — §3.4.)

O avaliador percorre as cenas na ordem do `roteiro.json`, UM QUADRO POR SLIDE (§3.3), com o modo do trecho e as
transições de estado declaradas DENTRO da cena (`@estado` no meio vale dali em diante), e confere: imagem fora da
janela; `@estado` que contradiz a máquina; imagem proibida para o estado e o modo correntes — inclusive o RETRATO da
placa; inserto sobre imagem que já mostra o mesmo objeto (etiquetas); imagem coberta por `sem_espelhar` pedida com
`espelhar`; **termo do texto** fora da janela
(o texto das caixas contra o estado: continuidade do TEXTO, não só da imagem); imagem cuja etiqueta de luz não combina
com o momento da cena (e cenas declaradas no mesmo momento com etiquetas diferentes); quadros de uma sequência fora de
ordem num caminho; a mesma pessoa duas vezes no palco (modelo de grupo + retrato, pelo elenco); efeito/objeto de
camada acima dos personagens cobrindo a linha dos olhos calibrada de um personagem presente; a linha do figurino por
personagem com a troca entre cenas vizinhas sem marca `@meta troca=…`. Cena de memória (`@modo memoria`) com imagens
de antes da transição NÃO viola regra que pede `modo == 'presente'`. Saída: cena, arquivo:linha, regra, motivo.
Violação de severidade `erro` impede a gravação (como um erro de sintaxe); `aviso` só vai ao relatório; `--verificar`
compila e avalia sem gravar e sai com código ≠ 0 se houver violação de erro. O avaliador entra pelo contrato da §3.1
(`CompileResult.frames` → `checkContinuity`); a leitura do `regras.json` e a chamada no comando são da 03a (marco C).
Especificação: `docs/ROTEIRO_REGRAS.md` (03b).

### 3.12 Encenação de vitrine (F8.03d — compila para primitivas que o formato JÁ tem)

A vitrine só entra pelo contrato de extensão da §3.1 (diretivas e atributos registrados; `breakSlide` para o que muda o
corte em slides) e se especifica no SEU documento, `docs/ROTEIRO_VITRINE.md` (o `ROTEIRO.md` é da 03a). Linha de corte,
se a 03d estourar 4 rodadas: **obrigatórias** — `@alvo` com as regiões nomeadas (`em=<fundo>:<região>`), `@move`,
`@camera`, `@luz`/`@foco`, `@quadro`/`@medidor`, `@troca`/`@texto`, `@lampejo` e os parâmetros de transição/entrada;
**cortáveis para a F9** (com o motivo no Anexo A) — `@multidao`/`@enxame`, `@decoracao`, `@plano`, `@cartao`/`@carimbo`,
âncoras por sprite (`em=ANA:cabeca`), postura (`desloca=`), opções com ícone, `@recorte`, `@anima` e `@impacto`.

| Diretiva | Compila para |
|---|---|
| `@move ANA direita 800` | slide seguinte (`breakSlide`) com a vaga nova e transição Morph (o sprite casa pela identidade) |
| `@anima catavento_01 rotacao=180 escala=1.1 600 curva=suave` | efeito `anim`/`animScale` no objeto existente (intensidade `motion` quando move) |
| `@troca semaforo_01 semaforo_verde dissolver` / `@texto quadro_01 "…"` | sobrescrita de imagem/texto da MESMA instância (Morph/esmaecer), sem recriar |
| `@camera ilustracao_07 ate=40%,30%,30%,20% 3000` | `animScale` + `animMotion` na tela cheia, sem mostrar borda, `intensity: 'motion'` |
| `@recorte ilustracao_07 regiao=… como=detalhe_01` | objeto imagem com `crop` (a região vira objeto do palco) |
| `@lampejo ilustracao_02 1500` | tela cheia com tratamento de lembrança (variante `colorOps` assada: dessaturar/sépia + vinheta), entrada/saída próprias, sem marcar a galeria, sem parar o Auto, respeita "Reduzir flashes" |
| `@alvo fundo_parque:chafariz -> #chafariz` (pontos clicáveis) | objeto `hotspot` + `choices` (teclado, toque, foco; alvo ≥ 44 px conferido), volta à mesma cena, `sair` explícito, contador opcional ("N de M") |
| `em=fundo_parque:chafariz`, `em=ANA:cabeca` (atributos registrados) | posição por região nomeada do catálogo / âncora calibrada do sprite (acompanha vaga e troca de expressão) |
| `@multidao figurante_* area=… n=8 semente=42` / `@enxame estrela_01 area=… n=40 semente=1` | N instâncias com perspectiva (escala pela altura), variação por RNG com semente (determinístico), um nome para mostrar/animar/tirar |
| `@decoracao parque_outono` | conjunto de instâncias declarado uma vez no `palco*.json` |
| `@luz noite 2000` / `@foco` | sobreposição de cor animada na camada certa (sobre fundo e cenário; abaixo dos personagens) |
| `@cartao "(título)" sub="(marcador de tempo)"` / `@carimbo "(texto)"` | objetos de texto com a predefinição do `palco*.json` e animação de entrada |
| `@plano conversa` | conjunto de vagas ocupadas nomeado; troca de plano (`breakSlide`) com transição de direção (contracampo) |
| `@quadro conchas "Conchas: {len(conchas)} de {total_conchas}"` / `@medidor bateria max=5` | `control label` com template (e `join`) / `control meter` da F6 |
| `@entra ANA em=centro desloca=0,15% escala=1.1` (atributos registrados) | postura (sentado, no chão) e ponto de vista sobre a vaga calibrada |
| `transicao=empurrar direcao=esquerda`, `pelo-preto`, `morph=palavra`; `entra=apagar:esquerda`, `letra` (atributos registrados) | parâmetros de `Transition` e filtros/iteração da timeline que o runtime já desenha (`RENDERED_ANIM_FILTERS`) |
| `* opção A icone=item_mochila em=20%,60%` (atributos da linha de opção) | item de `choices` posicionado no palco com ícone |
| `@impacto 600` | a caixa de fala aparece 600 ms depois (`hideBoxFor`: efeito do slide sobre a vaga do layout, se o resolvedor aceitar; senão vai para a F9 com o motivo) |

Particle animado (emissor contínuo), desfoque/dessaturação de camada, máscara de recorte animada, virar objeto e tela
dividida ficam para a F9 (PLANO_F8, Anexo A).

## 4. Prova sem jogar (F8.13)

- **`vnbobo snapshot <projeto|--dir> --slide <id> [--t <ms>] --out <png>`** (e `--slides <lista>`, `--capitulo`): o
  mesmo render do player (servidor de prévia da CLI + `?still=` no Edge `channel: 'msedge'`, como a ferramenta de
  fidelidade), 1280×720 por padrão, `--celular` = 800×360. Determinístico (fontes carregadas, animações no tempo
  pedido).
- **`vnbobo revisao <projeto> --capitulo <id> --out <pasta>`**: a **folha de revisão** — HTML com uma linha por caixa
  (falante, texto, origem `@meta`) e, ao lado, a miniatura do quadro ativo naquele instante (fundo, tela cheia,
  personagens com expressão e vaga, "o que está no palco nesta caixa"), com filtros "só caixas sobre tela cheia" e
  "só falas fora do palco". Miniaturas em cache por hash do slide resolvido.
- **`vnbobo caminhos <projeto> --capitulo <id> --out <pasta>`**: a **transcrição como o jogador lê** — o menor conjunto
  de caminhos que cobre todos os ramos (cada opção de cada menu ao menos uma vez; laços até a 2ª volta), marcando de que
  ramo e condição veio cada caixa e as caixas repetidas por laço; o mais curto e o mais longo (caixas, escolhas, tempo
  de leitura estimado); os menus com duas opções no mesmo alvo; os ECOS (caixas condicionadas a variáveis escritas
  por escolhas) com a escolha de origem; e `roteiros.json` — as sequências de escolhas de cada caminho.
  - **Planejar** é estático: o grafo de fluxo do `@vnbobo/verify` (o mesmo do bot de playthrough da T10) dá os menus e as
    opções; a análise das expressões (do formato) dá os ecos.
  - **Reproduzir** é o runtime DE VERDADE em Node: `createGame` de `@vnbobo/runtime` (`dom/game.ts`, com o `@vnbobo/render`)
    sob o **happy-dom**, com o relógio conduzido pelo comando (avança até a entrada do slide assentar; Auto e Pular
    desligados) e as escolhas como entrada gravada (`InputRecording`/`replayInput` de `core/input.ts`). A TRANSCRIÇÃO é o
    registro do que o runtime APRESENTOU em cada caminho (caixas, slide, opções visíveis) — nenhuma condição, `here`/
    `times`/`chosen` ou `resolveSequential` é avaliado fora do runtime (PLANO_F8 regra 8). Cada caminho chega ao fim sem
    erro ou o relatório mostra onde parou.
  - **Dependências:** `@vnbobo/runtime` e `happy-dom` (21.0.1, a versão que a raiz já tem instalada) no
    `cli/package.json` — S0, marco 0, com registro no `docs/DEPENDENCIAS.md`; o `caminhos` fica fora do grafo do
    `@vnbobo/cli/site` (não entra no pacote portátil). Um gancho que o condutor precise no runtime (ex.: "a entrada
    assentou") é pedido ao arquiteto de plantão (dono de `dom/game-runtime.ts` depois do S1).
  - Até a F8.14 fechar, `here`/`times`/`chosen` são stubs inertes no runtime: roteiros que dependem delas só são
    reproduzidos depois (PLANO_F8, F8.13b).

## 5. Telas do player

### 5.1 Título desenhado e saída (F8.04)

`Project.titleSlide` substitui o título nativo (nunca aparece com ele). Continuar = `load { slot: 'latest' }`,
desabilitado e fora do foco sem save (`hasSave()` síncrono sobre o ÍNDICE de saves da F8.06, carregado ao abrir e
atualizado a cada gravação e apagamento; chega à expressão pelo provedor `saves` do `GameEvalEnv`, ligado pela F8.04 em
`core/eval-functions.ts`). `menu: 'quit'` só existe onde o hospedeiro sabe sair (pacote Windows: rota
`/__vnbobo/sair`); fora dele o botão some. `menu: 'backlog'` abre o Histórico e volta ao mesmo slide. "Novo jogo" com
progresso pede confirmação (o diálogo da F8.06). `lastChapterEnd` decide o fim do último capítulo pela regra normativa
da §1 ("Fim do capítulo": o `endShowDestination` do runtime e, por ele, a frase do editor). Auto e Pular continuam só
no menu rápido nativo.

### 5.2 Tema (F8.05)

`PlayerTheme { colors: { bg, surface, surfaceRaised, text, textMuted, accent, focus, danger, contrast?: {…mesmos} },
fonts?: { title?, ui?, reading? }, radius?: number, images?: { panel?, button?: { normal, hover, focus, pressed,
disabled }, slotFrame?, icons?: Record<string, AssetId> } }`. As telas nativas (salvar/carregar, configurações,
histórico, capítulos, confirmações, título nativo) e o menu rápido usam SÓ as variáveis CSS que o tema define (0 cor
fixa no CSS — busca). `contrast` alimenta o "Alto contraste" da F8.07.

### 5.3 Saves completos (F8.06)

Apagar com confirmação; confirmar sobrescrita; **miniatura sem captura**: o slot guarda em `SaveData.thumb` o AssetId
da imagem representativa do momento (a tela cheia visível, senão o fundo) e o build gera uma variante pequena (~320 px
de largura, WebP, ≤ 30 KB) das imagens que podem ser representativas, listada em `BuildManifest.thumbs` (a etapa mora
em `packages/assets/src/thumb.ts` e é chamada pelo `buildSite` de `cli/src/commands/build.ts` — o MESMO que o Publicar
do editor usa pelo `@vnbobo/cli/site`, então o editor ganha a miniatura sem código próprio; o player acha a variante
pelo manifesto em `player/src/assets.ts`); gravação e carga rápidas por tecla (F5/F9,
configuráveis em `input.bindings`) e no menu rápido; páginas de slots (12 por página); o histórico de falas
reconstruído ao carregar a partir do `history` do save (até 100 falas); diálogo de confirmação acessível (foco inicial
em "Voltar", Esc cancela, o foco volta ao controle de origem). O **índice de saves** (lista síncrona em memória) é a
fonte do `hasSave()`. Toda gravação (manual, rápida e automática) consulta o `replayState()` de `dom/revisit.ts`: na
revisita nada é gravado (§5.5).

### 5.4 Leitura, intensidade e acessibilidade (F8.07)

`boxOpacity` (vagas `box` dos layouts; nunca abaixo de `minBoxOpacity`), `highContrast` (tokens `contrast` do tema),
`fullscreen` (gravada; reaplicada no 1º gesto depois de abrir, porque o navegador exige gesto), `textScale` contínuo,
`reduceMotion` (Morph e movimento viram esmaecer/corte; ênfases repetidas param), `reduceShake`, `vibrate` (vibração
curta do aparelho nos efeitos `shake`, desligada junto com "Reduzir tremores"; nada no PC); `Effect.intensity`: o
runtime PULA o efeito quando a preferência correspondente está ligada (contador por tipo, para os testes); `autoFitSpeech`
(o render aplica à fala o mesmo ajuste de `textScale ≠ 1` também no tamanho 1: encolhe até caber, nunca transborda);
`Slide.autoStop` (Auto e Pular param), `Slide.autoHoldMs` (o Auto segura e segue; o Pular passa); `idleHintMs` (▶
discreto num passo sem caixa); **opções do jogo** (`player.options[]`) nas Configurações, gravadas como flags de perfil
(`flag(id)`); teclado da apresentação comum (W19): **espaço, → e PageDown = clique**, ← e PageUp voltam, Enter continua
"confirmar"; foco inicial e retorno de foco em todas as telas nativas.

### 5.5 Revisita segura (F8.09)

`startChapter { mode: 'replay', at?, set? }`: sessão separada — sem autosave, fora do `latest()`, passagem nova (§2),
`at` + `set` aplicados antes do 1º `onEnter`; Salvar desabilitado com aviso (`replayState()` de `runtime/src/dom/
revisit.ts`, lido pela tela de saves da F8.06); Carregar sai da revisita; ao terminar (`endShow`), volta a quem abriu.
Capítulo bloqueado na lista nativa mostra `lockedTitle` (nunca o título). Extras abertos por menu desenhado usam
`kind: 'launcher'` (já fora da lista nativa e do Continuar) — sem `Chapter.listed`.

### 5.6 Conteúdo sensível e avisos de conteúdo (F8.15)

Uma opção do jogo com `role: 'sensitive'` ("Reduzir conteúdo sensível") ligada troca, no slide RESOLVIDO e antes do
render, cada `ImageObject.sensitive` pelo `alt` (ou o oculta), com registro; o texto do jogo não muda (a história não é
apagada). `Chapter.contentWarning` aparece na 1ª entrada do capítulo (não entrega o acontecimento; desligável nas
Configurações pela preferência `PlayerPrefs.contentWarnings`; nunca de novo depois de visto — o capítulo vai para
`PlayerProfile.warningsSeen`). A troca é uma função PURA (`runtime/src/core/sensitive.ts`)
chamada por um gancho do S1 — o render não sabe de nada.

## 6. Pacote Windows de um jogo (F8.10)

`vnbobo export --dir <projeto> --windows [--out <pasta>]`:

```text
<Jogo>\
  <Jogo>.cmd          dois cliques: sobe o servidor minimizado e abre a janela do jogo
  node\node.exe       o mesmo Node do pacote portátil
  app\jogo.mjs        servidor estático SÓ LEITURA do site + rotas /__vnbobo/id e /__vnbobo/sair
  jogo\               o site publicado
  LEIA-ME.txt, LICENCAS\
```

- Só em `127.0.0.1`, **porta fixa derivada do ID do projeto** (a origem é a chave dos saves no IndexedDB: nunca trocar
  de porta calado). **Abrir**: se a porta já responde como o servidor DESTE jogo (`/__vnbobo/id`), a 2ª abertura só pede
  outra janela a ele e sai; outro programa na porta = mensagem clara e nenhuma outra porta.
- **Janela**: Edge `--app` com perfil próprio (`--user-data-dir=%LOCALAPPDATA%\VNbobo\jogos\<id>\navegador`: os saves
  não somem ao limpar o navegador do dia a dia), `--no-first-run --no-default-browser-check`, **sem `detached`**; sem
  Edge, Chrome com as mesmas opções; sem os dois, o navegador padrão com aviso (o servidor fica até "Sair" ou fechar o
  `.cmd`).
- **Fechar**: o servidor encerra quando o processo principal do navegador do perfil do jogo termina (fechar pelo X não
  deixa `node.exe` nem `.cmd`); a 2ª abertura que entrega a URL ao navegador já aberto não conta como término.
- **Sair** (F8.04): `/__vnbobo/sair` encerra o navegador filho e depois o servidor (`window.close` não basta: o player
  empilha `history.pushState`).
- O servidor estático e o `findEdge` são COPIADOS (com crédito) do lançador do portátil para `cli/src/windows/` — a
  CLI não depende do editor; um teste confere que os dois acham o mesmo Edge.

## 7. Projeto em qualquer pasta (F8.01)

`--dir <pasta-do-projeto>` em `build`, `verify`, `export`, `preview`, `report` e `fidelity` (o `<projeto>` posicional
continua; `VNBOBO_PROJECT_DIR` vale como padrão). Com `--dir`: saída padrão `<pasta-do-projeto>/../dist/<id>` (nunca
dentro do repositório) e cache do pipeline `--cache <pasta>` (padrão `<pasta-do-projeto>/../.cache`); `--out` continua
mandando. Os caches da PRÓPRIA engine em `local/.cache` (o bundle do player gerado quando as fontes estão mais novas que
`packages/player/dist`) continuam permitidos. O build grava `BuildManifest.engine` (versão do pacote, commit e
"árvore suja" quando há git; nada mais — nenhum caminho).

## 8. Varredura de privacidade com fontes externas (F8.12)

Lista privada `local/privacy/fontes-extras.json` (`{ "fontes": [{ "nome", "pasta" | "arquivo", "tipo": "texto" |
"nomes" | "catalogo" | "padroes" }] }`) com pastas e arquivos de FORA do repositório; o dicionário em memória passa a
incluí-los na classe A (frases de ≥ 3 palavras dos textos, nomes do elenco, SHA-256 do catálogo e PADRÕES declarados —
ex. o formato dos IDs de cena do projeto externo, como expressão regular). Nada desses termos é gravado fora de
`local/` (relatórios só com contagens e caminhos do repositório; `--reveal` só no terminal). Sem a lista = como hoje.
