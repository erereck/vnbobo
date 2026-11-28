# @vnbobo/screenplay — contrato

**Responsabilidade:** o roteiro em texto (`.vnr`, sintaxe ROTEIRO v0) → projeto VNbobo: analisador (texto → árvore com
arquivo:linha:coluna), compilador (árvore + dados → `Project` + `SectionFile[]` + `frames`, só com tipos do
`@vnbobo/format`), travamento de IDs e IDs provisórios, contrato de extensão (diretivas e atributos registrados), regras
de continuidade como dados e relatórios. Desenho normativo: `docs/F8_DESENHO.md` §3; plano: `docs/PLANO_F8.md`
(F8.03a, F8.03b, F8.03d). Especificações: `docs/ROTEIRO.md` (03a), `docs/ROTEIRO_REGRAS.md` (03b),
`docs/ROTEIRO_VITRINE.md` (03d).

**PURO** (como o `@vnbobo/format`): sem Node nem DOM — o `tsconfig.src.json` recusa os tipos e o
`test/s0-package.test.ts` recusa os imports do Node, `process`, relógio de parede, `Math.random` e os pacotes do
navegador. **Determinístico** (§3.10): mesma entrada = mesmos bytes. O disco (leitura dos arquivos, trava de pasta,
cópia/vínculo conferidos por SHA-256, `--catalogar`, `checkLinkedAssets`) e o comando `vnbobo roteiro` moram na CLI
(`packages/cli/src/screenplay/**`, `cli/src/commands/roteiro.ts` — F8.03a).

**Semântica compartilhada não se reescreve** (PLANO_F8 regra 8): `resolveSequential`, o avaliador de expressões,
`resolveSlide`, `iterationUnits`, `forEachReference`/`remapIds` vêm do `@vnbobo/format` — nunca uma cópia.

**Validar com `ENGINE_ACCEPT`** (regra do formato desde a F6 — `format/CONTRACT.md`, "Regras"): toda chamada de
`validateProject`, `validateSectionFile`, `validateSlide` (e dos `assertValid*`) no código de PRODUÇÃO — aqui e em
`cli/src/screenplay/**` — passa a constante como 2º argumento (`validateSlide(s, ENGINE_ACCEPT)`), nunca sem opção nem
um literal. A varredura do repositório em `format/test/f6-close.test.ts` cobra (ela roda no portão do `format` e no
GLOBAL, não no do `screenplay`). S0, 26/10: a varredura achou 8 chamadas sem opção (`src/features.ts`,
`cli/src/screenplay/generate.ts`) — pedido à F8.03a em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da F8 — S0 marco 1".

**Nada de jogo** (PLANO_F8 regra 2): exemplos, testes e fixtures com conteúdo INVENTADO (ANA, CAIO, `abertura`,
`parque`, imagens geradas por código); a checagem de motivos de cada tarefa vai na seção dela, abaixo.

## Donos

| Caminho                                                                                                                                                                                                                                                                              | Dono                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| `package.json`, `tsconfig*.json`, `vitest.config.ts`, `README.md`, `src/index.ts` (o barril), este cabeçalho, `test/s0-package.test.ts`                                                                                                                                              | **S0** — arquiteto da F8 (plantão) |
| `src/**` menos `index.ts`, `src/rules/**` e `src/directives/vitrine/**` (inclusive `src/extension.ts`, o contrato de extensão, e `src/directives/index.ts`); `test/**` menos `rules-*`, `vitrine-*`, `fixtures/aceitacao/**` e `s0-package.test.ts`; `test/fixtures/conformidade/**` | **F8.03a**                         |
| `src/rules/**`, `test/rules-*.test.ts`                                                                                                                                                                                                                                               | **F8.03b**                         |
| `src/directives/vitrine/**`, `test/vitrine-*.test.ts`                                                                                                                                                                                                                                | **F8.03d**                         |
| `test/fixtures/aceitacao/**` (roteiro SINTÉTICO da aceitação)                                                                                                                                                                                                                        | **AC**                             |

**O barril** reexporta cada módulo por inteiro (`export * from './x.ts'`): a tarefa dona ACRESCENTA exportações no
próprio módulo sem pedido. Pedido ao S0 só para: acrescentar um módulo novo ao barril, tirar um reexporte, ou um
conflito de nomes entre módulos (o `export *` recusa nome repetido na checagem de tipos). A vitrine (03d) não passa
pelo barril: só registra diretivas e atributos pelo contrato de extensão (`src/directives/index.ts` da 03a junta
`core` e `vitrine`).

## API (esqueleto do S0, marco 0 — 25/10/2026)

Tudo abaixo existe como STUB (`NotImplementedError`, com o nome `screenplay.<função>`); a forma é o ponto de partida
das tarefas, que a completam (campos novos aditivos; renomear = avisar as outras tarefas da F8 que usam o nome).

| Módulo (dono)          | Exporta                                                                                                                                                           | Desenho         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `types.ts` (03a)       | `SourceLocation`, `DiagnosticSeverity`, `ScreenplayDiagnostic`, `ScreenplaySource`, `ScreenplayCatalog`, `ScreenplayCast`                                         | §3.1, §3.10     |
| `parse.ts` (03a)       | `parseScreenplay(source) → ParseResult` (`ParsedScene`, `diagnostics`)                                                                                            | §3.2            |
| `compile.ts` (03a)     | `compileScreenplay(input) → CompileResult` (`project`, `sections`, `frames`, `diagnostics`); `Frame`, `FrameImage` (UM quadro por slide — a saída para as regras) | §3.1, §3.3–§3.5 |
| `extension.ts` (03a)   | `registerDirective(def)`, `registerAttribute(def)`; `CompileContext` (`breakSlide`, `hideBoxFor`, erros/avisos com posição), `DirectiveDef`, `AttributeDef`       | §3.1            |
| `ids.ts` (03a)         | `SceneIdLock` (a forma do `<cena>.ids.json`), `LockedBox`, `provisionalId(cena, chave)`                                                                           | §3.5            |
| `report.ts` (03a)      | `buildReports(result) → ScreenplayReports`                                                                                                                        | §3.9            |
| `rules/index.ts` (03b) | `checkContinuity(frames, regras, catálogo, elenco) → ContinuityViolation[]`; `ContinuityRules`                                                                    | §3.11           |

Dependências: só `@vnbobo/format`. A CLI depende deste pacote (`@vnbobo/screenplay` no `cli/package.json`).

## Seções das tarefas

(Cada tarefa acrescenta aqui a SUA seção: feito, decisões, medidas, desvios, pendências, pedidos e a checagem de
privacidade/motivos — PLANO_F8 Anexo B.)

## F8.03a — roteiro → projeto, núcleo (onda 1 da F8; 25–26/10/2026) — FEITA (marcos A, B e C)

Desenho: `docs/F8_DESENHO.md` §3.1–§3.10; especificação `docs/ROTEIRO.md` (ROTEIRO v0, congelada em 25/10; v0.1 em
26/10, acréscimos + UMA correção declarada, o `@fim manter` — §13 dela). Dono (PLANO_F8 §3): `src/**` menos `index.ts`, `rules/**` e `directives/vitrine/**`;
`test/**` menos `rules-*`, `vitrine-*`, `fixtures/aceitacao/**` e `s0-package.test.ts`; `docs/ROTEIRO.md`. O comando
`vnbobo roteiro` (marco C) está na seção F8.03a do `packages/cli/CONTRACT.md`.

### Feito

- **Marco A — analisador + ROTEIRO v0 congelado.** `parse.ts` (linhas → nós com arquivo:linha:coluna → árvore: escolhas
  com ramos, `@se/@senao/@fim` aninháveis, rótulos, saltos), `args.ts` (posicionais, `chave=valor`, aspas com escape,
  `se <cond>` até o fim, `// comentário` fora de aspas — exportado para a extensão), `text.ts` (`**negrito**`,
  `*itálico*`, escapes, âncora `^k`, normalização e hash do texto). Conformidade SINTÉTICA em
  `test/fixtures/conformidade/` (3 capítulos, 10 cenas, um exemplo por tipo de cena + `roteiro.json`, `elenco.json`,
  `catalogo.json`, `palco.json`) com a árvore de referência (`arvore.json`) e o resumo esperado (`esperado.json`).
- **Marco B — compilador núcleo + IDs + contrato de extensão.** Fase 1 `scene.ts` (`SceneCompiler`: cada cena vira
  quadros com o palco ESTÁTICO pela ordem do arquivo, as 7 regras da §3.3/ROTEIRO §6) e fase 2 `build.ts` (IDs, fluxo,
  um slide-base por trecho com os objetos do trecho e herdeiros com sobrescritas, quadros, projeto); `data.ts` (os
  dados normalizados com os PADRÕES do projeto mínimo; um resolvedor de elenco só), `stage.ts` (posição pela arte útil e
  pela linha dos olhos), `layouts.ts` (fala, narração, pensamento, NVL, balão, chat, legenda — Arimo), `anim.ts`
  (primitivas e tremor), `expr.ts` (açúcares → expressões do formato; a validação é a do `checkExpr`), `catalog.ts`
  (parte pura do `--catalogar`), `report.ts` (`cenas.csv`, `imagens.json`, `menus.json`), `features.ts` (o que o
  formato instalado tem da F8), `ids.ts` (travamento, alinhamento LCS, provisórios, redirects acumulados),
  `extension.ts` + `directives/index.ts` (registro de diretivas/atributos, `CompileContext` com `breakSlide`,
  `hideBoxFor`, resolvedores e efeitos; `CompileResult.frames`, um quadro por slide).
- **Campos da F8.** Com o S0 marco 1 instalado (conferido em 26/10 por `probeFormatFeatures`), o gerador EMITE
  `Slide.autoStop`/`autoHoldMs` (`@parada`/`@segura`), `DialogueLine.portrait: null` (`[sem-retrato]`),
  `Effect.intensity` (`@tremor`, `intensidade=`), `VariableDef.scope: 'section'` (`@var local`), `here`/`times`/
  `chosen` (`aqui/vezes/escolhido`), `menu: 'backlog'|'quit'`, `startChapter { mode: 'replay' }`,
  `Chapter.lockedTitle`, `PlayerSettings.options`. Sem o campo no formato: aviso "ainda sem efeito" (`roteiro.f8`) e o
  resto igual (teste com `NO_F8_FEATURES`).
- **ROTEIRO v0.1 (26/10, achados da fumaça com os roteiros reais — acréscimos + uma correção declarada, ROTEIRO §13):**
  - `move` com `"deslocamento": true` (ROTEIRO §9.4): nas diretivas que PÕEM o objeto (`@entra`, `@fx`, `@objeto`) e sem
    repetição, é uma CHEGADA (vem de −deslocamento até o lugar do palco estático; efeito de entrada); no `@sai` é uma
    PARTIDA que termina escondida (esmaece junto quando não tem esmaecer próprio). Sem a marca, o `move` é a ênfase
    relativa da v0, intacta (teste). `EffectRequest.role` (`chegada`/`saida`) no contrato de extensão; `AnimRole`
    exportado por `extension.ts`.
  - 7 animações padrão novas: `piscar`, `tremular`, `girar`, `subir`, `descer`, `deslizar-esquerda`,
    `deslizar-direita` (as 4 últimas com `deslocamento`); `palco*.json` que já define o nome continua valendo.
  - `@fim manter`: depois do `@se` fica o palco dos ramos (o "senão" ausente = o palco de antes), conferido como no
    `@junta manter` (erro `roteiro.fimManter` com as diferenças, na linha do `@fim`; o resto vem do ramo "então", com
    aviso informativo quando difere). A v0 ignorava em silêncio os argumentos do `@fim`: `@fim manter` muda de sentido
    (correção DECLARADA no ROTEIRO §13 — a v0 escrita não previa argumento) e qualquer outro argumento continua aceito,
    agora com AVISO `sintaxe.argumento` (correção final: era erro, o que recusaria um arquivo que a v0 aceitava).
  - `SCREENPLAY_GENERATOR` = versão 2, sintaxe "ROTEIRO v0.1" (vai para a marca `.vnbobo-roteiro.json`).

### Correção final (28/10/2026, achados do verificador)

- **`@camera ate=` validada** (`regionProblem` em `util.ts`): largura/altura < 1 %, % negativo ou `x+l`/`y+a` > 100 %
  = **erro** com a posição. Antes: região 0 compilava `animScale` de 5,4e8 sem aviso, e 80%,80%,40%,40% era
  recortada calada. Teste com 4 casos (0 %, 0,5 %, além de 100 %, negativo).
- **`@alvo x%,y%,l%,a%` validada** com a mesma regra (antes: 90%,90%,30%,30% era movida para dentro e -5 % virava 0
  sem aviso). Teste com 3 casos.
- **Aviso `vitrine.alvo` para alvos sobrepostos** no mesmo menu (pontos e `@alvo sair`, depois de crescer ao
  mínimo de toque; a caixa vai na sessão). Teste: 0%,0%,1%,1% + a saída padrão = 1 aviso; separados = 0.
- **Testes de identidade** comparam com o núcleo puro (`createRegistry()`) — com a vitrine ligada no padrão, a
  comparação antiga virara vitrine × vitrine; mais: `@move` no núcleo puro = "diretiva desconhecida".
- **ROTEIRO_VITRINE** v1.1: §2 no estado ligado, as regras de região, o aviso e a semente padrão (1) do
  `@multidao`/`@enxame`.
- **Discordância:** nenhuma. A falha do `conformidade.test.ts` (`object.underDialogue` ×4) não é da 03d (dono 03a /
  F8.16; o roteiro dele não usa a vitrine): fica no Portão abaixo, sem mexer.

### Decisões (com o motivo)

1. **O gerador confere o formato instalado** (`features.ts`, pelo próprio validador) em vez de supor o S0 marco 1: a
   onda 1 começou antes dos campos; com eles, passou a emitir sem mudar de código.
2. **Palco estático pela ordem do arquivo** (regra 7): o `inherits.from` e o palco de cada slide nunca dependem do
   caminho do jogador; condicional que só muda o palco = aviso (`roteiro.ramoSoPalco`), não ação escondida.
3. **Um slide-base por trecho** (de um rótulo com `palco=limpo`/começo de cena até o próximo corte) com TODOS os
   objetos do trecho, escondidos onde não estão: as trocas de palco viram sobrescritas pequenas e o "já lido"/a
   herança da F5 continuam valendo. Medido na fumaça: dezenas de objetos por base no pior caso.
4. **IDs:** a caixa editada no mesmo lugar mantém o ID só na substituição 1:1 de um trecho alterado do MESMO tamanho
   dos dois lados, com o mesmo falante (F8_DESENHO §3.5; correção final — antes, o par era pelo falante em qualquer
   trecho, e uma fala INSERIDA herdava o ID e o "já lido" da vizinha editada). Num trecho de tamanhos diferentes
   ninguém herda (o travamento só tem o hash do texto); a apagada redireciona para a nova do mesmo lugar (a 1ª do
   trecho), senão para a vizinha que ficou. O ID provisório é `SHA-256(cena, tipo, chave)` no alfabeto do ULID — o
   MESMO que a integração grava (teste).
5. **`editor.json` com `uid` aleatório só na 1ª geração** (nunca regravado): é a identidade do projeto no editor;
   derivá-la do roteiro faria duas cópias geradas do mesmo roteiro colidirem. A regeneração continua byte a byte igual.
6. **Conformidade comparada pelo VALOR** (o JSON lido): as referências (`arvore.json`, `esperado.json`) seguem o
   prettier do repositório (o `npm run lint` confere `*.json`); regerar com `VNBOBO_REGERAR=1` e passar o prettier.
7. **`deslocamento` como marca opcional** (e não "todo `move` de entrada vira chegada"): mudar o sentido do `move` sem
   repetição mudaria arquivos v0 válidos — pela regra do ROTEIRO, isso pediria v1 + conversor.
8. **Tremor:** o palco inteiro (fundo como objeto com 3 % de sangria de cada lado, cenário, multidão, personagens,
   insertos, efeitos e a tela cheia aberta) num grupo-raiz; a amplitude nunca passa da sangria (forte = 2,4 % da
   largura); a caixa de fala fica fora do grupo. Toda imagem que cobre o palco INTEIRO (a tela cheia, uma moldura do
   tamanho do palco) ganha a MESMA sangria do fundo — escala uniforme pelo centro do palco, a proporção não muda
   (correção final: a tela cheia ficava com 960×540 exatos e o pico abria uma faixa — preta sem `@fundo`, o fundo ao
   lado da ilustração com ele). Texto, botão e imagem girada não ganham.
9. **Catálogo sem SHA-256** (correção final, F8_DESENHO §3.1 "conferido quando existe"): o compilador continua puro e
   exigindo o SHA-256 (o ID do asset sai dele); quem lê o disco — a CLI — o calcula da origem quando o
   `catalogo.json` escrito à mão não o traz (seção da CLI).

### Correção final (26/10, tarde — os achados do verificador, um por um)

| #   | Achado                                                                                                                                         | Feito                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **bloqueador:** 8 chamadas novas a `validate*` sem `ENGINE_ACCEPT` reprovavam a varredura do fechamento da F6 (`format/test/f6-close.test.ts`) | as chamadas já tinham a constante, mas 4 em `features.ts` eram de várias linhas e a varredura lê o TEXTO do 2º argumento (`ENGINE_ACCEPT,` com a vírgula final do prettier reprova): reescritas numa linha cada (`slideOk`, projetos-base em variáveis); `vitest run --project format test/f6-close.test.ts` **8/8** e o projeto `format` inteiro verde                                                                  |
| 2   | tremor + tela cheia sem `@fundo` = faixa preta no pico                                                                                         | `build.ts` `coverBleed` (decisão 8); `palco.test.ts` (tela com e sem fundo = a caixa do grupo; o que não cobre o palco fica igual); no Edge (seção da CLI), cena nova "tela sem fundo" e detector da TELA com sementes de faixas de azul disjuntas — **controle negativo**: com o `coverBleed` desligado, os 2 testes da tela FALHAM (540 px da coluna da borda fora da tela no 1º quadro, com e sem fundo); ligado, 6/6 |
| 3   | inserção/remoção junto de uma edição passava o ID adiante                                                                                      | `ids.ts` `alignBoxes` (decisão 4) + `replacedBy` (alvo do redirect); `ids.test.ts` +2 ("inserir antes de uma editada", "apagar + editar a vizinha", pela função e pelo compilador); `ROTEIRO.md` §8 volta à regra da F8_DESENHO §3.5; os critérios de 500/50/20 continuam 100 %                                                                                                                                          |
| 4   | gancho do `checkLinkedAssets` no `build`/`verify`                                                                                              | é do plantão (Pedido 2 da CLI, mantido); o teste PELOS COMANDOS está pronto em `cli/test/roteiro-gerar.test.ts` e liga sozinho quando os dois comandos chamarem o gancho                                                                                                                                                                                                                                                 |
| 5   | `@fim` com argumento desconhecido virou erro na v0.1                                                                                           | rebaixado a AVISO `sintaxe.argumento` (ignorado, o bloco fecha como sempre) e o `@fim manter` registrado como correção DECLARADA no ROTEIRO §13 e §5.3; `palco.test.ts` 5b                                                                                                                                                                                                                                               |
| 6   | testes de escala afirmavam a MELHOR das 3; "gravar" lento sem mudança                                                                          | os dois testes afirmam a MEDIANA (puro ≤ 5 s, um capítulo ≤ 1 s, comando ≤ 15 s; o "gravar" mediano ≤ 6 s); o "gravar" sem mudança não relê nada (seção da CLI)                                                                                                                                                                                                                                                          |
| 7   | a conformidade gravava a referência que sumia e passava                                                                                        | `checkFile` FALHA sem a referência (grava só com `VNBOBO_REGERAR=1`); provado tirando o `esperado.json` (falha com a mensagem) e devolvendo-o (bytes iguais)                                                                                                                                                                                                                                                             |
| 8   | catálogo escrito à mão sem SHA-256 não gerava                                                                                                  | decisão 9 (na CLI)                                                                                                                                                                                                                                                                                                                                                                                                       |
| 9   | `<cena>.ids.json` gravado no lugar                                                                                                             | temporário + renomeação (seção da CLI)                                                                                                                                                                                                                                                                                                                                                                                   |
| 10  | sobras da fumaça com junções para o roteiro do jogo                                                                                            | TODAS as junções desfeitas (só o link; os alvos conferidos INTACTOS por impressão antes/depois); o resto (arquivos gerados, fora do repositório) fica para o Erick apagar com um script privado que RECUSA se achar link (`local/.cache/f8a/F8.03a.finalfix/limpar-fumaca.mjs`); a próxima fumaça copia em vez de juntar                                                                                                 |

### Medido (26/10/2026; máquina: i5-12450H, 12 threads, 17 GB — 3 GB livres —, compartilhada com os outros agentes da onda 1; brutos privados em `local/.cache/f8a/F8.03a.impl/`)

| Critério                                                                                                  | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| compilador PURO, roteiro sintético (`test/gen.ts`: 15 capítulos, 150 cenas, 10.366 caixas, 1.480 imagens) | analisar + compilar **mediana 600 ms** (753/600/543) ≤ 5 s; um capítulo **61 ms** (61/56/99) ≤ 1 s; 3 compilações = **mesmos bytes**; 0 erro                                                                                                                                                                                                                                                                                                                                 |
| validação + integridade / `verifyProject` (à parte)                                                       | **1.085 ms** (1.349/1.085/998) / **2.125 ms** (2.293/2.125/1.665); 0 problema de formato, 0 erro, 0 link quebrado (partida da §0: ≈ 2,9 s e 3,8 s)                                                                                                                                                                                                                                                                                                                           |
| estabilidade de IDs (mesmo roteiro)                                                                       | 500 falas com texto mudado: **100 %** dos IDs; +50 falas: **50** IDs novos, o resto igual; −20 falas: **20** redirects para a vizinha, os da geração anterior continuam (acumulados); âncora `^k` move sem perder o ID; inserção ou remoção junto de uma edição: **0** ID passado adiante (correção final)                                                                                                                                                                   |
| tremor no Edge (`cli/test/roteiro-tremor-edge.test.ts`)                                                   | relógio do Playwright parado, o tremor andado de 8 em 8 ms: pico **22,6 px** (forte = 23,04 px), **0 px** de borda sem arte em TODOS os quadros (respiro com personagem, caixa de fala, tela cheia aberta com e SEM `@fundo` — nesta, 0 px de borda fora da tela); fundo e personagem com o MESMO deslocamento (DOM e pixels, ± 1 px); caixa de fala parada; controle negativo (amplitude 2,5×) mostra a faixa; sem o `coverBleed`, os casos da tela falham (correção final) |
| comando completo (CLI)                                                                                    | na seção da CLI: cache quente **mediana 9,8 s** ≤ 15 s; depois da correção final, "gravar" sem mudança 0,4–2,8 s (era 7,8 s na mesma máquina)                                                                                                                                                                                                                                                                                                                                |

### Testes (92 da F8.03a no pacote; com os 2 do S0: 9 arquivos / 94 testes)

`parse.test.ts` (7 + os casos de erro), `conformidade.test.ts` (14; falha se a referência sumir), `palco.test.ts` (16:
uma regra da §3.3 por teste + `@fim manter` e o aviso do argumento desconhecido, posição pela arte útil calibrada e
padrão, proporção, espelhar, camadas, tremor com tela cheia, sangria da tela com e sem fundo), `ids.test.ts` (13: + os
trechos alterados de tamanhos diferentes, pela função e pelo compilador), `dados.test.ts` (12: padrões sem dados, `--catalogar` puro, campos da F8 com e sem o formato,
relatórios sem caminho), `extension.test.ts` (6: diretiva e atributo falsos registrados de fora, colisões,
desconhecidos com a lista, `breakSlide`, `hideBoxFor`, resolvedores, o registro da engine), `anim.test.ts` (7: v0.1),
`escala.test.ts` (2; afirmam a MEDIANA de 3).

### Critérios do plano × prova

| Critério (PLANO_F8 F8.03a)                                                                                              | Prova                                                                         |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| puro ≤ 5 s, um capítulo ≤ 1 s, mesmos bytes                                                                             | `escala.test.ts` + medida acima                                               |
| estabilidade de IDs; âncora; passos e opções sobrevivem a edição vizinha; inserção/remoção junto de edição não passa ID | `ids.test.ts`                                                                 |
| save de antes carrega depois e cai no slide certo                                                                       | `cli/test/roteiro-integrar.test.ts` (`restoreSave` de `@vnbobo/runtime/core`) |
| concorrência, trava, provisório = gravado; `.vnr` com erro fora do escopo                                               | `cli/test/roteiro-integrar.test.ts`, `roteiro-gerar.test.ts`                  |
| "em migração" (3 regenerações; `owned`/mudança fora = recusa)                                                           | `cli/test/roteiro-gerar.test.ts`                                              |
| projeto válido, Verificar sem link quebrado; SHA-256/alias; `--vincular`                                                | `cli/test/roteiro-gerar.test.ts`, `conformidade.test.ts`                      |
| sem pipeline externo; `--catalogar` preserva o de mão                                                                   | `cli/test/roteiro-gerar.test.ts`, `dados.test.ts`                             |
| posição pela arte útil (≤ 1 pt, calibrada e padrão)                                                                     | `palco.test.ts`                                                               |
| escopo (`--capitulos` mescla; sem geração anterior = erro)                                                              | `cli/test/roteiro-gerar.test.ts`                                              |
| semântica de palco (7 regras; `@junta manter` com diferenças)                                                           | `palco.test.ts`                                                               |
| tremor (print no pico, com e sem tela cheia, tela sem `@fundo`; fundo junto)                                            | `cli/test/roteiro-tremor-edge.test.ts`, `palco.test.ts`                       |
| cena proposta                                                                                                           | `cli/test/roteiro-gerar.test.ts`                                              |
| espelhar (só pedido; 0 `flipH` sem pedido)                                                                              | `palco.test.ts`, `conformidade.test.ts`                                       |
| conformidade igual ao esperado; sem caminho absoluto                                                                    | `conformidade.test.ts`, `dados.test.ts`                                       |
| contrato de extensão (diretiva e atributo falsos, colisão, `breakSlide`)                                                | `extension.test.ts`                                                           |

### Desvios do plano

- O gancho do `checkLinkedAssets` no `vnbobo build --dir`/`vnbobo verify --dir` é do arquiteto de plantão (portão da
  onda 1, F8_DESENHO §3.8): a função está pronta e testada direto (`roteiro-gerar.test.ts`); o critério "build/verify
  falham" fecha quando o gancho entrar (Pedido 2 da seção da CLI).
- As regras (`checkContinuity`, 03b) ainda são o stub do S0: o comando as chama e, com `NotImplementedError`, avisa
  `regras.pendente` e segue (contorno documentado na CLI).
- "Reduzir tremores" é da F8.07 e da AC (o efeito já sai com `intensity: 'shake'`).
- `docs/ROTEIRO.md` e este `CONTRACT.md` fora do prettier do portão (o `npm run lint` não confere `*.md`).
- A v0.1 não é "só acréscimos": o `@fim manter` é uma correção DECLARADA (ROTEIRO §13; a v0 escrita não previa
  argumento no `@fim`, o analisador o ignorava em silêncio). Nenhum arquivo que a v0 aceitava passa a dar erro.

### Pedidos

- À **F8.03d** (protocolo, já em `src/directives/index.ts`): a vitrine cria `src/directives/vitrine/index.ts` com
  `registerVitrine(reg)` e pede aqui a linha que o chama em `PLUGINS`.
- Ao **S0**: nenhum (o `AnimRole` sai pelo `extension.ts`, que já é reexportado pelo barril).

### Pendências (para quem é dono)

- **03d:** o papel `chegada`/`saida` vale para efeitos de primitivas pedidos por `ctx.addEffect({ primitives, role })`
  — a vitrine pode usá-lo nos `entra=`/`sai=` dela em vez de reinventar a chegada.
- **03b:** `CompileResult.frames` traz imagens com camada, identidade, caixa e espelhamento, retrato da placa, modo,
  estado narrativo e o texto das caixas (formato estável; campos novos = aditivos).

### O que a engine ainda precisa (achado na fumaça com os roteiros reais e no trabalho; só temas genéricos)

1. **Dados e arte fora da pasta do roteiro:** o `roteiro.json` só aceita `elenco`/`catalogo`/`palco`/`regras` DENTRO da
   pasta, e o catálogo só aponta imagens dentro dela; um projeto com `roteiro/`, `dados/` e a arte em pastas irmãs
   precisou de junções numa pasta adaptada. Proposta (v0.x): `arquivos.*` com `..` quando o usuário declara, e
   `arquivos.imagens` (a raiz das imagens do catálogo).
2. **Importar catálogo e elenco de um pipeline que já existe:** o projeto real tinha formatos próprios (lista de
   assets com o código do personagem; estados do personagem com expressões e poses); o adaptador da fumaça converteu
   estados em ARCOS (`<arco>/<expr>`) e as imagens dos figurantes pelo código do catálogo. Vale um conversor
   documentado (ou aceitar a forma de lista no `catalogo.json` e `codigo` por imagem no resolvedor de elenco).
3. **Estilos de texto padrão:** o roteiro pediu uma dezena de estilos que nenhum `palco*.json` definia (vale o padrão,
   com aviso). Biblioteca de estilos (manuscrito, etiqueta, carimbo, cartaz…) — com as fontes livres — é da vitrine
   (03d: predefinições de cartão/carimbo) ou de um `palco*.json` de exemplo.
4. **Vários `@ponto` por cena:** o nome do lugar no save é UM por seção (FORMATO §10); o roteiro troca de lugar no meio
   da cena com frequência (só o 1º vale, com nota). Precisa de um rótulo de save por slide (formato, F9).
5. **Balão para quem não está no palco:** o Verificar avisa `vn.balloonNoAnchor` quando o balão aponta para um
   personagem fora do palco; o roteiro usa isso para vozes de fora de cena. Um modo "balão sem âncora" (posição
   padrão/borda) no layout resolveria.
6. **DOM pesado num slide:** jogando o site gerado no Edge, um slide chegou a ~9,7 mil nós no DOM (o comum: centenas a
   ~3 mil); não vem do slide-base (no pior caso, dezenas de objetos) — suspeita: a máquina de escrever por grafema numa
   página longa. Investigar no player (F8.07) com o celular 4× mais lento.
7. **`@entra` sem `expr=` depois de uma entrada que falhou** vira uma cascata de erros (`@expr`/`@sai` "não está no
   palco"): o 1º erro basta — vale suprimir os seguintes do mesmo personagem na cena (melhoria de mensagem, 03a).

### Privacidade (PLANO_F8 regra 2 e Anexo B)

- **Varredura** `node tools/privacy/src/cli.ts scan` com a lista privada de fontes extras da F8.12 (7 fontes: roteiro,
  história, elenco, lugares, catálogo, arte importada, padrões de ID de cena) sobre `packages/screenplay`,
  `packages/cli/src/screenplay`, `cli/src/commands/roteiro.ts`, os `cli/test/roteiro-*` e `docs/ROTEIRO.md`: classe A
  **0**; classe B 2, ambas falso positivo em identificadores de código (uma variável de busca binária em `ids.ts` e uma
  chave de laço no teste do tremor).
- **Checagem de motivos** (script privado que imprime SÓ contagens, com fronteira de palavra, por área do jogo:
  roteiros, dados, documentos): as palavras dos roteiros sintéticos e dos testes da F8.03a que existem no jogo e não no
  vocabulário dos documentos da engine. Trocados por substitutos com contagem 0 no jogo: o objeto inserido com texto e
  o objeto do estado de continuidade (agora `postal` e `maleta`), o grupo da multidão (`ciclistas`), o ponto do passeio
  (`coreto`), o objeto do quiz (`almanaque`), um detalhe de cenário (`capela`) e a instância do teste do `@fim manter`
  (`cometa`, no lugar do nome que o caso real usava). O resto são palavras comuns do português, os exemplos do próprio
  desenho (ANA, CAIO, `abertura`, `parque`) e o vocabulário de animação (nomes de verbos comuns, sem parâmetro do jogo
  — o jogo não definia nenhum deles). Nenhuma mecânica com o número do jogo, figurino, evento de item ou forma de
  capítulo. Personagens dos testes: ANA, CAIO, LIA (como código ou nome, contagem 0 nos arquivos do jogo).
- **Fumaça:** a saída ficou na pasta temporária de validação do jogo (fora do repositório); em `local/` só números
  agregados (`fumaca-real.json`, `fumaca-edge.log`, sem nenhum nome, texto ou ID). Nenhuma contagem do jogo nesta seção.

### Portão

`npm run gate -- screenplay --paths <os 19 arquivos de src/ e directives/index.ts, os 10 de test/ e
test/fixtures/conformidade>`: **OK** — typecheck (2 configurações), **9 arquivos / 91 testes**, prettier (26/10, 08h57).

Correção final (26/10, 13h12): `npm run gate -- screenplay --paths packages/screenplay/src packages/screenplay/test`
**OK** — typecheck (2 configurações), **9 arquivos / 94 testes**, prettier; e o projeto `format` (a varredura
`f6-close.test.ts` incluída), que o portão da tarefa não roda: ver a seção da CLI.

## F8.03b — regras de continuidade como dados (onda 2-pipeline da F8; 26/10/2026) — FEITA

Desenho: `docs/F8_DESENHO.md` §3.11; especificação `docs/ROTEIRO_REGRAS.md` (nova). Dono (PLANO_F8 §3): `src/rules/**`,
`test/rules-*`, `docs/ROTEIRO_REGRAS.md`. Nenhum arquivo de outra tarefa editado.

### Feito

- `src/rules/schema.ts` — tipos do `regras.json` e `normalizeRules` (leitura conferida: chave desconhecida no topo e dentro de
  cada entrada — com sugestão, `"até"` → `"ate"` —, lista/objeto vazio de 1º nível, expressão inválida, severidade errada, sequência de uma imagem, janela sem limite = `regras.dados` erro; cena
  inexistente e nome desconhecido em condição = `regras.dados` aviso; nunca lança).
- `src/rules/check.ts` — `checkContinuity(frames, regras, catálogo, elenco, opções?)` (a assinatura do S0 + um 5º
  argumento OPCIONAL), `evaluateContinuity` (violações + linha do figurino) e `formatCostumeLine`. Um quadro por slide,
  na ordem das cenas; estado = máquina no começo da cena ⊕ `@estado` da cena; uma violação por ENTRADA no estado
  violador (o retrato da placa: uma por cena). Regras: `janelas`, `estado`, `proibicoes` (inclusive a placa),
  `insertos`, `sem_espelhar`, `termos` (sem caixa/acento, palavra inteira), `momento`, `sequencias`, `figurino` e as
  verificações sem dado `mesma_pessoa` (personagem + imagem dela; família + modelo de grupo) e `rosto_coberto` (camada
  acima dos personagens sobre a linha dos olhos CALIBRADA). Severidade por entrada; `verificacoes` desliga.
- `src/rules/match.ts` — curinhas de alias (`*`, `?`, com cache) e casador de termos. As condições usam o avaliador de
  expressões do formato (`tryParseExpr`/`evaluateAst` — regra 8, nenhuma cópia).
- `ContinuityViolation` ganhou (aditivo) `slide`, `images`, `path`; `rule` é a união `RuleId`; `ContinuityRules`
  tipada (com a assinatura de índice mantida). O comando da 03a compila sem mudança.

### Decisões (com o motivo)

1. **Uma violação por entrada no estado violador**, não por quadro: a imagem proibida que fica no palco dez falas
   inundaria o relatório; a mudança de estado no meio da cena continua relatada no 1º quadro depois do `@estado`.
2. **Memória/sonho:** `estado` (contradição da máquina), `sequencias` e `figurino` só no modo `presente`; as outras
   regras dizem o modo na própria condição (`modo == 'presente'`), como no desenho.
3. **Caminho = ordem do arquivo:** os quadros não trazem o grafo; "fora de ordem num caminho" é avaliado na ordem das
   cenas e dos ramos como escritos. O caminho a caminho é da `vnbobo caminhos` (F8.13b).
4. **Severidades padrão:** erro para janela, estado, proibição, espelho, sequência e mesma pessoa (continuidade
   visível que o jogador nota); aviso para inserto, termo, momento, rosto coberto e figurino (pedem juízo).
5. **`regras.json` mal escrito nunca é ignorado em silêncio** (mesma regra do importador): vira `regras.dados`.

### Medido (26/10/2026; i5-12450H, máquina compartilhada com a onda 2; brutos privados em `local/.cache/f8b/F8.03b.impl/`)

| Critério (PLANO_F8 F8.03b)                                                                                                                                                   | Resultado                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 40 violações plantadas (4 × janela, estado, proibição — com a placa e a mudança no meio da cena —, inserto, espelho, termo, momento, sequência, mesma pessoa, rosto coberto) | **40/40**, cada uma na cena em que foi plantada, e nada além (`rules-continuidade.test.ts`)                                                                                                                 |
| roteiro limpo (com cena de memória mostrando a imagem de antes da transição e ANA espelhada fora de `sem_espelhar`)                                                          | **0** violação                                                                                                                                                                                              |
| ordem de duas diretivas do mesmo passo                                                                                                                                       | mesmas violações nas duas ordens (4 pares trocados)                                                                                                                                                         |
| linha do figurino                                                                                                                                                            | a troca sem marca entre cenas vizinhas aparece (`TROCA SEM MARCA: ANA boina → jaqueta (mirante → regata) regata.vnr:…`); marcada por `@meta troca=ANA` ou por `figurino.trocas` = 0 violação                |
| escala (roteiro sintético de `test/gen.ts`: 10.366 quadros, todas as regras, **20 termos**)                                                                                  | máquina calma: **mediana 150–250 ms** ≤ 2 s; sob a carga da onda (≈ 40 processos node, < 0,5 GB livres) houve execuções de 2–4 s — ver a correção final                                                     |
| `--verificar` (CLI, roteiro sintético gravado em pasta temporária com PNGs de ruído)                                                                                         | limpo: código **0**; sujo: código **1** (22 erros de regra); nos dois, lista de arquivos antes = depois                                                                                                     |
| geração com violação de erro                                                                                                                                                 | código 1, lista de arquivos do `--dir` antes = depois                                                                                                                                                       |
| `flipH` em imagem de `sem_espelhar`                                                                                                                                          | geração limpa: **0** `flipH` em imagem do CAIO (1 na ANA, pedido e permitido); CAIO espelhado + `sem_espelhar` = recusa, nada gravado; **controle negativo** (sem `sem_espelhar`): a mesma busca acha **1** |

### Testes (13, em 2 arquivos + o roteiro sintético `test/rules-roteiro.ts`)

`rules-continuidade.test.ts` (5: limpo, 40/40, placa e meio da cena, ordem do passo, figurino) e `rules-dados.test.ts`
(8: leitura conferida, chaves aninhadas e vazios, sequência com escopo parcial, regras vazias, severidade/desligar,
curinhas e termos, determinismo, escala). Total: **13**.

### Desvios

- Sem teste da CLI no repositório para o critério de `--verificar` (os `cli/test/roteiro-*` são da 03a-fix): provado
  pelo script de medição privado (`local/.cache/f8b/F8.03b.impl/cli-medir.mjs`, saída em `cli-medir.out.json`).
- No comando, o roteiro limpo dá 1 AVISO falso de figurino: o comando ainda não passa `scenes` (de onde saem as marcas
  `@meta troca=`). Contorno do usuário: `figurino.trocas` no `regras.json`. Pedido 1 abaixo.

### Pedidos

1. **À F8.03a-fix** (`cli/src/screenplay/generate.ts`, a chamada): passar o 5º argumento —
   `checkContinuity(result.frames, rules, catalog, cast, { scenes: result.scenes, sceneOrder: <todas as cenas do
roteiro.json na ordem>, rulesFile: <nome do regras.json>, layers: normalizeStage(folder.stage).layers })`. Sem
   `scenes`, a marca `@meta troca=` não é vista (aviso falso); sem `sceneOrder`, a geração com escopo avisa as cenas
   fora do escopo citadas nas regras como "não existe" (o comando já filtra pelo escopo) e as transições de estado
   delas ficam de fora; sem `layers`, valem as camadas padrão.
2. **À F8.03a-fix** (opcional, relatórios §3.9): com `--relatorio`, gravar `figurino.txt` com
   `formatCostumeLine(evaluateContinuity(…).costume)`; e um `cli/test/roteiro-regras.test.ts` com o critério de
   `--verificar` (o roteiro sintético está pronto em `screenplay/test/rules-roteiro.ts`; a medição em
   `local/.cache/f8b/F8.03b.impl/cli-medir.mjs` mostra o caminho).
3. Observado durante a onda (já consertado pelo dono antes do fim): uma edição concorrente em
   `cli/src/screenplay/generate.ts` tinha perdido as barras de uma expressão regular e derrubava a CLI inteira.
4. **À F8.03a-fix** (`generate.ts`, a mensagem da violação): omitir `(cena …)` quando `v.scene` é vazio (as
   `regras.dados` apontam o `regras.json`, sem cena).

### Correção final (26/10/2026, pedida pelo verificador)

| Achado                                                                                                                       | Conserto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| chave desconhecida DENTRO de uma entrada ignorada (`"até"`, `severidad`, `quandoo`, `estado.<m>.extra`, `transicoes[i].zzz`) | `schema.ts`: `ENTRY_KEYS` por forma (janela, máquina, transição, proibição, inserto, termo, momento, sequência, figurino; `verificacoes` já conferia) → `regras.dados` erro em `<caminho>.<chave>`, com sugestão (sem acento/caixa ou ≤ 2 edições)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| lista/objeto vazio de 1º nível aceito calado                                                                                 | `regras.dados` erro para `janelas`, `proibicoes`, `insertos`, `sem_espelhar`, `termos`, `sequencias`, `estado`, `momento.cenas` (como o ROTEIRO_REGRAS §3 já dizia)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| escala: cada termo redobrava o texto de todos os quadros (termos × quadros)                                                  | `match.ts`: `foldedTermMatcher` testa o texto JÁ dobrado; `check.ts` dobra cada texto uma vez (cache por texto). Também: atalho ASCII no `foldText`, catálogo com cache das ausências e o corpo do quadro numa função própria (`step`; o laço gigante otimizado por OSR desotimizava e ficava no interpretador). Medido (script privado `local/.cache/f8b/F8.03b.finalfix/prof.ts`, 7 execuções no mesmo processo): 20 termos **112–279 ms** com a máquina calma; o script do verificador (regras novas, 20 termos) caiu de 1256–3721 ms para 182/251/503 ms. Sob a carga da onda ainda houve processos com 2–4 s em TODAS as execuções (a mesma carga leva o `escala.test.ts` da 03a a 8,2 s e um laço de CPU de referência de ~480 para 844 ms): é ambiente, não o algoritmo |
| sequência com escopo parcial: falso positivo                                                                                 | com `sceneOrder` e cena anterior fora dos quadros, "aparece antes do anterior" não é acusado (o anterior pode estar fora do escopo); "volta na mesma cena" continua. Teste: a cena do 3º quadro sozinha = 1 sem a ordem, **0** com a ordem, 0 no roteiro todo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| prettier de `docs/ROTEIRO_REGRAS.md` e desta seção                                                                           | formatados (só esta seção do CONTRACT)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| CLI sem o 5º argumento nem `formatCostumeLine`; "(cena )" vazio                                                              | **não é desta tarefa** (`cli/src/screenplay/generate.ts` é da 03a-fix): segue nos Pedidos 1–2, com o acréscimo do Pedido 4                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### Privacidade (PLANO_F8 regra 2 e Anexo B)

- Varredura `tools/privacy scan` (com as fontes extras da F8.12) em `src/rules`, nos 3 `test/rules-*` e no
  `docs/ROTEIRO_REGRAS.md`: classe A **0**, classe B **0**.
- Checagem de motivos (script privado, só contagens): objetos, cenas e etiquetas do roteiro sintético — luneta, boina,
  jaqueta, gaivota, mirante, regata, recordacao, coral, orvalho, consertada, desmontada, enferrujada — com contagem
  **0** nos arquivos do jogo (uma palavra com contagem > 0 foi trocada). As chaves `figurino`, `luz`, `segura` e os
  exemplos ANA/CAIO/LIA são o vocabulário do próprio desenho. Nenhuma mecânica com número do jogo.

### Portão

Correção final: `npm run gate -- screenplay --paths packages/screenplay/src/rules packages/screenplay/test/rules-continuidade.test.ts packages/screenplay/test/rules-dados.test.ts packages/screenplay/test/rules-roteiro.ts docs/ROTEIRO_REGRAS.md`
— typecheck (2 configurações) **ok**, prettier **ok**, **170/171** (28/10): os 13 testes da 03b verdes (o de
escala com mediana **293 ms**, 416/289/293, 10.366 quadros); falha só `conformidade.test.ts` (aviso
`object.underDialogue`, da 03a-fix/03d), nenhum da 03b. A seção da 03b deste CONTRACT foi formatada com o prettier;
o resto do arquivo (outros donos) não foi tocado. Na entrega:

`npm run gate -- screenplay --paths packages/screenplay/src/rules packages/screenplay/test/rules-*`: typecheck dos
meus arquivos limpo e prettier OK; os 11 testes da 03b e o `s0-package` verdes (3 rodadas seguidas). O portão do
pacote, no momento da entrega, acusa falhas e um erro de tipos em arquivos das tarefas que rodam ao mesmo tempo
(`conformidade.test.ts`, `vitrine-*`, da 03a-fix/03d, em edição) — nenhum deles da 03b.

## F8.03a-fix — consertos do compilador pedidos pelo jogo de teste (onda 2-pipeline da F8; 26/10/2026) — FEITA

Plano: PLANO_F8, "Pedidos do jogo de teste (PE01–PE13)" → F8.03a-fix. Dono: os arquivos da 03a (`src/**` menos
`index.ts`, `rules/**`, `directives/vitrine/**`; os testes da 03a; `docs/ROTEIRO.md`; na CLI, `commands/roteiro.ts`,
`src/screenplay/**`, `test/roteiro-*` — a parte da CLI está na seção F8.03a-fix do `packages/cli/CONTRACT.md`).
Nenhum arquivo da 03b nem da 03d tocado. ROTEIRO.md passa a **v0.2** (§13: correções declaradas + acréscimos).

### Feito

- **PE10 (bloqueador) — menu depois de `@se/@senao/@fim`** (`scene.ts`: `menuPredecessors()` + `choice()`). O
  compilador anda para trás nas instruções da cena e acha os slides que chegam ao `@escolha` sem passar por outro slide.
  Se TODO caminho sai de uma caixa e só atravessa saltos de `@se/@senao/@fim`, o menu vai em todas essas caixas (o
  slide "principal" — o último, o de antes — mantém as chaves das opções; as cópias ganham `~2`, `~3`…, IDs de objeto
  únicos); senão (ramo sem caixa, `@se` sem `@senao`, rótulo, ação, junção `@junta`, palco pendente depois do `@fim`),
  o menu ganha slide próprio (ROTEIRO §5.1). Nenhum caso cai em "erro" porque o slide próprio sempre cabe. As
  pendências de palco de ANTES do `@se` (que já valeram na 1ª caixa de cada ramo) não forçam mais o slide próprio
  (`afterIf`). Caixa com menu não segue adiante: não conta como "anterior" (o contorno do jogo — o `@escolha` repetido
  em cada ramo — compila igual).
- **PE09 (núcleo) — texto padrão legível** (`build.ts`): o estilo embutido `padrao` = letra `#FFFFFF` numa faixa
  `#101828B3`; `@objeto texto` sem estilo OU com estilo desconhecido usa o `padrao` (antes: estilo desconhecido = cinza
  `#1A1A1A` sem faixa). O aviso `roteiro.estilo` continua; estilo do `palco*.json` sai igual.
- **Gancho (a) para a 03d (PE07)** (`extension.ts`, `scene.ts`, `build.ts`): `MenuPlacement` (`top`, `bottom`,
  `width` em frações do palco; `align` `esquerda|centro|direita`, margem 4 %), `CompileContext.placeMenu(p)` e
  `DirectiveRegistry.registerChoiceHook({ compile(ctx, node) })` (+ `registerChoiceHook` no registro padrão), chamado
  em TODO `@escolha` antes dos atributos da linha (o atributo vence o gancho). `ChoiceSpec.placement` → a faixa, a
  largura e o alinhamento dos botões. Sem gancho, os bytes são os de antes.
- **Gancho (b) (PE08, estatura)** (`types.ts`, `data.ts`, `scene.ts`, `compile.ts`): `elenco.json >
personagens.COD.estatura` (pt; positivo desce) → `CastCharacter.stature`; o núcleo soma à linha dos olhos da vaga em
  toda entrada (`@entra`) e troca de imagem (`statureSlot`). Não-número = aviso `dados.estatura`.
- **PE05** (`data.ts`): cena não lida num capítulo `gerar: false` = aviso (era erro `dados.cena`).
- **PE06** (`build.ts`): `VariableDef` de escopo `chapter`/`section` de capítulo fora do projeto = OMITIDA com aviso
  `roteiro.variavelForaDoProjeto` (era erro de integridade).
- **PE03 (núcleo)** (`compile.ts`): `sceneReferences(scene)` — as outras cenas citadas (salto, opção, `fecha-vazio`,
  `acao=ir:`, `visto/aqui/vezes/escolhido(CENA…)` em `@se` e `se …`). A CLI usa no `--com-dependencias`.
- **Achado no caminho** (`build.ts`): um `@se` antes da 1ª caixa da 1ª cena de um capítulo NÃO decide o começo do
  capítulo (o `start` é o 1º slide — a condição só vale para quem salta para a cena), e isso era SILENCIOSO (nem o
  `roteiro.expressao` saía: a condição nunca era traduzida). Agora: aviso `roteiro.inicioCondicional` com a posição. A
  correção de verdade (começo condicional) é pendência (abaixo).
- `SCREENPLAY_GENERATOR` → `version: 3`, `syntax: 'ROTEIRO v0.2'` (a saída mudou: PE09 e PE10).

### Decisões (com o motivo)

- **PE10: menu em todas as caixas finais, e não sempre o slide próprio** — o jogo prefere o menu sobre a caixa de cada
  ramo (o contorno aplicado por ele) e assim os IDs de slide não mudam (0 slide novo no caso do pedido). O slide
  próprio fica para quando um caminho chega sem caixa — o que o ROTEIRO §5.1 já dizia para "estrutura".
- **Junção de escolha (`@junta`) antes do `@escolha` continua com slide próprio** — é o comportamento da v0.1 (testado)
  e mudá-lo apagaria slides de menu já travados. Só os saltos de `@se/@fim` contam como "limpos".
- **Chaves das cópias de opção pelo contador da cena** (`~2`…): o principal mantém as chaves de antes (os IDs travados
  das opções do último ramo não mudam); as cópias são estáveis enquanto a ordem dos ramos não muda.
- **PE09 por faixa translúcida, não contorno/sombra** — o formato não tem contorno nem sombra de texto (nenhum campo
  inventado); a faixa garante o contraste sobre QUALQUER fundo (medido com a `contrastRatio` do formato, que compõe o
  alfa sobre o fundo).
- **`estatura` em pt, positivo desce** — a mesma unidade e o mesmo sentido do `olhos` da vaga (y cresce para baixo).

### Medido (26/10/2026; i5-12450H, máquina compartilhada com as outras 9 tarefas da onda — carga alta e variável)

- **PE10:** o exemplo do pedido e 4 variantes (sem pendência, aninhada, ramo em `->`, ramo sem caixa + `@se` sem
  `@senao`) + a junção: **0 slide preso** (de todo slide o "Fim." é alcançável, percorrendo toque, temporizador,
  `onEnter` e cliques das opções). Com o compilador de ANTES (cópia do `HEAD` em `local/.cache/f8b/F8.03a-fix.impl/old/`,
  privada), os mesmos testes: o caso do laço sem pendência dá menu SÓ em "ANA chega ao coreto." (a caixa do outro ramo
  segue para o destino da 1ª opção — o laço), e 10 dos 16 testes novos de então falham. Caso do pedido: 4 caixas → 4
  slides (0 slide novo), 2 menus, IDs de opção únicos; recompilar = mesmos bytes; editar o texto de uma caixa com o
  travamento mantém 100 % dos IDs de slide e de opção.
- **PE09:** contraste ≥ 4,5:1 sobre `#101020` e `#F0F0F0`, sem estilo e com estilo desconhecido (4 casos).
- **Escala (critério da 03a):** compilar o roteiro sintético de 10 mil falas, 7 rodadas na máquina carregada: NOVO
  mín. 564 ms (564/722/1.729/3.163/3.837/4.091/4.669), ANTES mín. 647 ms (937/1.724/1.982/5.576/…) — sem regressão
  mensurável (o `menuPredecessors` é linear na cena, por `@escolha`). O `escala.test.ts` (mediana de 3 ≤ 5 s) passou
  sozinho; dentro do portão, com a máquina disputada, deu 10,9 s (a cópia de ANTES, 6,6 s na mesma hora).

### Testes (17 novos no pacote)

- `test/fix-menu-ramos.test.ts` (8): PE10 — pedido, sem pendência (o laço medido), mesmos bytes + travamento, o
  contorno do jogo compila igual (mesmos IDs de slide), aninhado, ramo em `->`, ramo sem caixa e `@se` sem `@senao`
  (slide próprio), junção (sem mudança) — todos pelo grafo do projeto.
- `test/fix-ganchos.test.ts` (9): gancho (a) sem gancho = núcleo; gancho + atributo (ordem, faixa, largura, direita);
  estatura 0/40 (CAIO desce 40 pt, ANA igual) e não-número; PE09 (4 contrastes) e estilo do palco igual.

### Desvios do plano

- PE10 "o que não couber é erro": não houve caso que não coubesse — o slide próprio é sempre possível; o "nunca
  silêncio" está garantido pelo grafo (teste). O aviso do Verificar para laço é da F8.16 (`flow.inescapableLoop`).
- PE04 (início num `launcher`) não feito: o plano o deixa para a onda 2b (F8.09).

### Pedidos

- **À F8.16:** o `conformidade.test.ts` (meu) passou a ver 4 avisos novos `object.underDialogue` ("100 % do objeto
  «Ana»/«Caio» fica sob a caixa de fala") nos retratos do roteiro de conformidade — parece falso positivo do código
  novo (em edição) sobre retratos de vaga; confira com o projeto gerado pela conformidade. Enquanto isso esse teste da
  03a fica vermelho por isso (nada da 03a-fix mudou essas posições).

### Pendências (para quem é dono)

- ~~**Começo condicional de capítulo**~~ — FEITO na rodada 3 (abaixo): slide de entrada que decide.
- O critério de escala dentro do portão depende da carga da máquina (ver Medido).

### Privacidade (PLANO_F8 regra 2 e Anexo B)

- **Varredura** (`node tools/privacy/src/cli.ts scan <arquivo>`, com as fontes extras da F8.12 — o jogo de teste): os
  13 arquivos que mudei/criei (src, testes, `docs/ROTEIRO.md`, CLI): **classe A 0, classe B 0** em todos.
- **Checagem de motivos:** os exemplos novos são o do PLANO (coreto, ANA) e inventados. Script fora do repositório
  (só contagens) nos 4.137 arquivos de texto do jogo: a 1ª versão dos testes usava palavras comuns que EXISTEM nele
  (sete termos de lugar, objeto, cor e contagem) — trocadas por mirante, gruta, sinal ocre, anil/ocre, `pigmento`,
  `palpites` (contagem 0 cada, conferida). Nenhum teste reproduz mecânica com número, figurino, item ou forma de
  capítulo do jogo (o menu que volta para si é o do PLANO; a estatura 40 é arbitrária).

### Portão

`npm run gate -- screenplay --paths <os 9 arquivos>`: typecheck dos meus arquivos limpo; prettier OK; testes 14
arquivos / 167 verdes e 2 vermelhos que não são da 03a-fix: `escala.test.ts` (tempo, máquina disputada — verde
sozinho) e `conformidade.test.ts` (o `object.underDialogue` novo da F8.16, pedido acima). O typecheck do pacote acusa
ainda `test/vitrine-diretivas.test.ts` e `test/rules-roteiro.ts` (03d/03b, em edição).

### Rodada 2 (28/10/2026) — pedidos da F8.03b e da F8.03d atendidos

- **Gancho de pós-compilação** (pedido 2 da 03d; `extension.ts`, `compile.ts`): `FinalizerDef { owner?, key,
create(), finalize(result, { session, stage }) }`, `DirectiveRegistry.registerFinalizer` (+ `registerFinalizer` no
  registro padrão; chave repetida = `ExtensionError`). O `compileScreenplay` faz `data[key] ??= create()` antes de
  compilar (a sessão de quem chamou vence) e aplica os finalizadores na ordem do registro no fim. Sem finalizador, os
  mesmos bytes.
- **Vitrine ligada** (pedido 1 da 03d; `directives/index.ts`): `PLUGINS = [vitrinePlugin]` — `registerVitrine` + o
  finalizador da chave `vitrine` (`createVitrineSession`/`finalizeVitrine`). O finalizador CONSOME a sessão (esvazia
  itens e remendos), então o `compileVitrine` — que finaliza de novo a mesma sessão — dá os mesmos bytes do
  `compileScreenplay` (medido no teste). O `vnbobo roteiro` (que usa `engineRegistry()`) passa a gerar a vitrine.
- **Conformidade** (`conformidade.test.ts`): os 4 `object.underDialogue` da F8.16 são os retratos de ANA/CAIO sob o
  painel **NVL** (`@layout nvl`, tela cheia translúcida, por desenho) — tolerados SÓ em slide de layout NVL (no máximo
  4); qualquer outro aviso continua proibido. Pedido à F8.16 abaixo.
- **Testes novos:** `test/fix-vitrine-ligada.test.ts` (5): sessão criada uma vez e a mesma no finalizador; sessão de
  quem chamou usada; chave repetida = erro; sem finalizador = mesmos bytes; `@alvo` pelo `compileScreenplay` sem
  registro = 0 erro, formato válido, bytes iguais ao `compileVitrine` e à recompilação; roteiro sem vitrine = bytes do
  núcleo puro.
- **Portão** `npm run gate -- screenplay --paths <5 arquivos>`: typecheck (2 configurações) ok, **17 arquivos / 176
  testes verdes**, prettier ok. Privacidade: varredura dos arquivos tocados, classe A 0 / B 0.

#### Pedidos (rodada 2)

- **À F8.16:** `object.underDialogue` não deveria acusar objetos sob o painel de um layout NVL (caixa de tela cheia,
  translúcida, onde o texto passa POR CIMA dos personagens por desenho) — o `conformidade.test.ts` tolera hoje só esse
  caso; quando o código ignorar NVL, a tolerância pode sair.
- **À F8.03d (opcional):** mover o `registerFinalizer` para dentro do `registerVitrine` e deixar `PLUGINS =
[registerVitrine]` (o `vitrinePlugin` de `directives/index.ts` já confere se a chave existe, não registra duas
  vezes). O `compileVitrine` pode virar `compileScreenplay` com o registro da engine.
- Pedidos 4 (`StageItem.offsetY`) e 5 (fontes livres dos `estilos` do palco no build — o build é do `@vnbobo/assets`/
  `cli build`, fora destes arquivos) da 03d: **não feitos nesta rodada** (pendência do dono do compilador / pedido ao
  dono do build).

### Rodada 3 (28/10/2026, F8-C) — começo condicional de capítulo e PE04 (início do jogo)

#### Feito

- **(a) Começo condicional** (`src/build.ts`): a cena que COMEÇA um capítulo (ou é o `inicio` declarado) e cuja 1ª
  instrução que conta (pulando ações e rótulos) não é caixa/passo — `@se` ou `->` — ganha um slide de **entrada**:
  `kind: 'cutscene'`, sem objetos, `advance: { onClick: false }`, nome `<cena> (entrada)`, `onEnter` = o fluxo de
  `flowFrom(cena, 0)` (as ações de antes do `@se` + o `if` com os `goto` dos ramos — o MESMO tradutor de fluxo dos
  saltos, nada reescrito). Ele é o `Chapter.start`, o 1º slide da seção e o 1º do relatório da cena; não vira quadro
  das regras. O ID é travado em `passos["@entrada"]` (chave sem `|`, não colide com as dos passos); se a entrada some
  (uma caixa antes do `@se`), o ID antigo vira redirect para o novo 1º slide (a regra de passos que já existia). Quem
  SALTA para a cena continua resolvendo o `if` no próprio salto; cena do meio do capítulo não ganha entrada. O aviso
  `roteiro.inicioCondicional` da v0.2 saiu (o caso agora funciona).
- **(b) PE04** (`src/build.ts`, `src/data.ts`, `src/types.ts`): `Project.start` = `roteiro.json > inicio` (ID de
  capítulo → o `start` dele; ID de cena → o começo dela, com entrada se começa com `@se`) ou, sem a chave, o `start` do
  1º capítulo `story` — um `launcher` na frente nunca é o início implícito (inclusive os capítulos que o
  `--com-dependencias` marca `launcher`). Aviso `roteiro.inicio` (nunca silêncio): `inicio` inválido, fora do projeto
  gerado (vale a regra sem a chave), num `launcher`, ou nenhum `story` (vale o 1º da lista).
- **Geração parcial** (`cli/src/screenplay/generate.ts`, `mergeScope`): se o `start` compilado agora (a entrada) não
  está nas seções gravadas — a seção do começo ficou a da geração anterior, fora do escopo —, o capítulo e o
  `Project.start` ficam no começo anterior (que está nela). Sem isso: `$.start: slide inicial inexistente` (medido por
  mutação).
- `SCREENPLAY_GENERATOR` → `version: 4`, `syntax: 'ROTEIRO v0.3'`; `docs/ROTEIRO.md` v0.3 (§5.3 "Começo condicional"
  com exemplo, §9.1 `inicio`, §11.4 início de capítulo e do jogo, §13 registro — correções declaradas).
- **(c) opcional — `registerFinalizer` dentro do `registerVitrine`: NÃO feito.** Exige editar
  `src/directives/vitrine/**` (da 03d, fora da minha posse nesta rodada); o `vitrinePlugin` de `directives/index.ts`
  já registra o finalizador uma vez e funciona — fica o pedido da rodada 2 à 03d, sem pressa.
- **`dy=` (`StageItem.offsetY`): NÃO feito** — precisa de campo novo no formato (pedido ao plantão, abaixo).

#### Decisões (com o motivo)

- **Slide de entrada, não `start` condicional no formato:** o formato não tem `start` com condição e é congelado para
  a onda; um slide invisível com `onEnter` que navega é o padrão que o runtime já trata (a entrada que navega pelo
  `onEnter` não vira automático — FORMATO §10.1), então "Novo jogo", "Capítulos › Começar", `startChapter` e a revisita
  passam pela condição sem gancho novo.
- **Só no começo de capítulo (e no `inicio`):** os saltos já decidem o `if` no próprio salto; pôr entrada em toda cena
  com `@se` no começo mudaria os bytes de projetos que hoje funcionam. Projeto sem `@se`/`->` no começo de capítulo =
  mesmos bytes de antes (testado).
- **`inicio` desconhecido é aviso, não erro:** na geração parcial (`--capitulos`, `--com-dependencias`) o capítulo
  declarado pode legitimamente estar fora do projeto gerado; a regra sem a chave vale e o aviso diz.
- **`inicio` num `launcher` é aceito com aviso:** quem declarou pediu; a semântica do `launcher` (volta a quem abriu,
  sem automático) é da F8.09 — combinado no pedido abaixo.

#### Medido (28/10/2026; i5-12450H, máquina compartilhada com as outras 7 tarefas da F8-C — carga alta)

- **Runtime de verdade:** o projeto gerado pelo `vnbobo roteiro` jogado pelo `vnbobo caminhos` (`createGame` sob o
  happy-dom): com a variável inicial falsa a 1ª caixa apresentada é a do `@senao`, com ela verdadeira a do `@se`;
  status `fim`, 0 erro do runtime; `vnbobo verify` saída 0. O "Novo jogo" (`newGameState` do runtime) com
  `[launcher, story]` na lista cai no capítulo `story`.
- **Prova por mutação** (desligando a correção e rodando os testes novos): screenplay 6 dos 9 vermelhos (os 3 verdes
  são os que provam "nada muda" — salto direto, mesmos bytes, sem `launcher` igual); CLI 2 de 2 vermelhos ("chega"
  esperado, veio a caixa do `@se`; `extra` em vez de `cap1`); o `mergeScope` sem o contorno: 1 vermelho
  (`slide inicial inexistente`). Correção religada: tudo verde.
- **Verificar** no projeto com 2 entradas: 0 erro, 0 `flow.*`, nenhum achado (fora `logic.*` do próprio roteiro
  sintético) com o ID de uma entrada.
- Recompilar sem mudança = mesmos bytes (projeto e seções, `serializeDocument`).

#### Testes (12 novos; 2 ajustados)

- `test/fix-inicio.test.ts` (9): entrada = `start`, sem objetos/toque, `onEnter` = ação de antes + `if` com os dois
  `goto`; `@se` sem `@senao`; Verificar limpo na entrada e relatório da cena; salto direto sem entrada; mesmos bytes;
  ID travado e redirect quando some; PE04 (launcher na frente, sem launcher igual, `inicio` capítulo/cena, os 4 avisos).
- `cli/test/roteiro-inicio.test.ts` (3): o `@se` decide no runtime (caminhos), PE04 no `newGameState`, geração
  parcial com a seção mantida.
- `test/fix-menu-ramos.test.ts`: 2 asserções de contagem ganharam a entrada (os roteiros do PE10 começam o capítulo
  com `@se` — antes o "Novo jogo" abria sempre a caixa do 1º ramo, o bug que esta rodada conserta).

#### Pedidos (rodada 3)

1. **À F8.09 (PE04, a semântica do `launcher`):** o gerador grava `Project.start` = começo do 1º capítulo `story` (ou
   o `inicio` declarado); o runtime usa `project.start` no "Novo jogo" (`newGameState`). Se a F8.09 decidir outra coisa
   para o início (ex.: o runtime pular `launcher` sozinho, ou recusar um `start` dentro de `launcher`), me avise — a
   regra do gerador é a da tabela do PLANO e cobre projetos de antes. Um `inicio` num `launcher` sai com aviso.
2. **Ao plantão (formato, pedido 4 da 03d):** `StageItem.offsetY?` (pt) para o `dy=` da vitrine — o núcleo somaria na
   caixa em toda reposição, no mesmo lugar da `estatura` (gancho (b)). Não precisa de campo no `project.json` (é do
   compilador), mas `StageItem` mora em `src/extension.ts`, e o PLANO pede tratar como campo novo do formato: fica
   aguardando o aval.
3. **À F8.13b (informativo):** a entrada condicional pode aparecer na transcrição como um passo sem texto (`kind: passo`)
   antes da 1ª caixa; se preferir escondê-la, o nome termina em ` (entrada)` e ela não tem objetos.
4. **À F8.13b (achado no portão):** `cli/test/review-paths-passagem.test.ts` (novo, em edição) ficou vermelho UMA vez
   no portão da CLI ("expected 50 to be greater than 50", mais longo × mais curto) e verde sozinho (9/9) logo depois —
   o roteiro dele não tem `@se` no começo de capítulo (a rodada 3 não muda os bytes dele).

#### Correção final (verificador da rodada 3)

- **[major, confirmado e consertado] entrada que some e VOLTA:** o conjunto `existing` dos redirects finais não tinha
  os IDs das entradas e o `rd` da cena herdava do lock o redirect `entrada → 1ª caixa`. Na ida e volta (entrada →
  caixa antes do `@se` → entrada) o projeto saía com `redirects.slides[<entrada viva>]` = caixa do ramo "sim"
  (integridade: "redireciona um slide que existe"; um save no começo do capítulo pulava a condição). Agora: (1)
  `existing` inclui as entradas; (2) o `rd` de cada cena apaga as fontes que voltaram a existir (entrada, caixa ou
  passo vivo); (3) o destino de passo sumido e o último recurso de caixa sumida é o começo REAL da cena (a entrada,
  quando houver, senão o 1º slide); (4) caixa sumida antes de qualquer caixa que ficou, numa cena com entrada, volta
  para a entrada (que decide), não para o ramo "sim". Teste novo em `test/fix-inicio.test.ts` (entrada → caixa →
  entrada com locks encadeados: nenhum redirect de slide vivo, lock sem o redirect da entrada, a caixa que sumiu →
  entrada, `checkProjectIntegrity` = []). O probe do verificador agora dá integridade [] e só
  `{ <caixa sumida>: <entrada> }`.
- **[minor, registrado como conhecido] `vn.inheritsUnreached` no ramo `@senao`:** com o começo condicional o ramo
  `@senao` passa a ser alcançável pelo começo do capítulo e o Verificar avisa (warn, saída 0) que o slide dele herda o
  palco da caixa do ramo "sim" (a base do trecho de palco). Não quebra: o compilador posiciona os objetos do trecho no
  slide do `@senao` como em qualquer salto direto para ele (já era assim antes desta rodada para quem saltava ao
  `@senao`). Mudar a base do trecho para a entrada mexeria nos IDs de objeto travados de todos os projetos com `@se`
  — fica para uma rodada própria se o aviso incomodar.

#### Privacidade

- Varredura (`node tools/privacy/src/cli.ts scan`) dos 10 arquivos tocados: **classe A 0, classe B 0** em todos.
- Checagem de motivos (script fora do repositório, só contagens, 4.162 arquivos de texto do jogo): a 1ª versão dos
  testes usava três substantivos que EXISTEM no jogo (objeto, contador e lugar) — trocados por `luneta`, `rondas` e
  `passarela` (contagem 0 cada); `mirante`/`gruta` continuam 0. A mecânica (flag que decide o começo de um capítulo) é
  a genérica do pedido; nenhuma forma de capítulo, item ou número do jogo.

#### Portão

- `npm run gate -- screenplay --paths <6 arquivos>`: typecheck 2/2 ok, **18 arquivos / 188 testes verdes**, prettier
  ok.
- `npm run gate -- cli --paths generate.ts roteiro-inicio.test.ts` (4 min 53 s): typecheck ok, prettier ok, **35
  arquivos / 333 testes: 331 verdes, 1 pulado, 1 vermelho** = o `review-paths-passagem` da F8.13b (pedido 4; verde
  sozinho). `docs/ROTEIRO.md` fica fora do `--paths` (o prettier reformataria o arquivo inteiro — tabelas de antes).

## F8.03d — encenação de vitrine (onda 2-pipeline da F8; 26/10/2026) — FEITA (obrigatórias + 7 cortáveis), ligada no registro da engine (03a-fix); correção final 28/10

Desenho: F8_DESENHO §3.12 (e §3.1, o contrato de extensão); especificação: `docs/ROTEIRO_VITRINE.md` (vitrine v1).
Dono (PLANO_F8 §3): `src/directives/vitrine/**`, `test/vitrine-*.test.ts`, `docs/ROTEIRO_VITRINE.md`. Nenhum arquivo do
núcleo editado.

### Feito

- **Registro pela API** (`src/directives/vitrine/index.ts`): `registerVitrine(reg)` registra **17 diretivas** e **19
  atributos** só por `reg.registerDirective`/`reg.registerAttribute`, e um gancho de escolha (`reg.registerChoiceHook`,
  o gancho (a) da 03a-fix) para a chave `menu` do palco; `hasVitrine(reg)`; `VITRINE_DIRECTIVE_NAMES`.
- **Diretivas obrigatórias:** `@alvo` (pontos clicáveis por região nomeada do catálogo `alias:nome` ou `x%,y%,l%,a%`,
  saída explícita `@alvo sair`, contador `@alvo contador` "N de M"), `@move` (Morph pelo `breakSlide`), `@camera`
  (`animScale` + `animMotion` sem borda, `volta`), `@luz`/`@foco` (véu sólido/radial abaixo dos personagens),
  `@quadro`/`@medidor` (controles `label`/`meter` da F6), `@troca`/`@texto` (a mesma instância), `@lampejo` (sépia +
  vinheta, `intensity: 'flash'`, passo automático, sem galeria) e os parâmetros de transição/entrada (`direcao=`,
  `pelo-preto=`, `morph=` em `@fundo`/`@tela`; `entra=<filtro>[:<direção>][:<ms>]` em `@entra`/`@objeto`/`@fx`;
  `letra=`/`palavra=` em `@objeto texto`).
- **Cortáveis feitas:** `@anima`, `@cartao`, `@carimbo`, `@multidao`, `@enxame` (RNG com semente), `@recorte`
  (`image.crop`), `@impacto` (`hideBoxFor`). Para a F9, com o motivo (ROTEIRO_VITRINE §11): `@decoracao`, `@plano`,
  âncoras por sprite, `desloca=`/`escala=` no `@entra`, `icone=`/`em=` nas opções, curinga de alias na multidão.
- **Pedidos do jogo de teste dados à 03d pelo plantão:** **PE07** (`@escolha posicao=alto|baixo|esquerda|direita` e a
  chave `menu` do `palco*.json`, pelo gancho (a) da 03a-fix — `ctx.placeMenu` — entregue durante esta tarefa; sem os
  dois, mesmos bytes), **PE08** (`dy=<pt|%>` no `@entra`; o `@move` mantém),
  **PE09** (`cor=`, `tamanho=`, `modelo=` em `@objeto`/`@botao` e a biblioteca de estilos com fontes livres —
  `diario`, `cupom`, `mural`, `quadrinho`, `datilografado`, `jornal`; cartões e carimbos).
- **Pós-passo** `finalizeVitrine(result, { session, stage })` (`finalize.ts`) e **sessão por compilação**
  (`session.ts`): o que o palco do núcleo não sabe dizer (hotspot/aro com `choices`, controle, véu, `colorOps`/`crop`,
  estilo de texto, campos extras da transição, `Effect.iterate`) é anotado pela identidade do item
  ou pela posição da diretiva e aplicado no `CompileResult`; o slide de uma diretiva vem dos quadros
  (`CompileResult.frames`, arquivo:linha). As famílias de fonte livre que a vitrine usa entram em
  `project.fonts.substitutions` (identidade), senão o build não publica os arquivos (medido no Edge: sem isso, o
  `Archivo Black` caía na fonte padrão).
- **Ligação:** a 03a-fix atendeu os Pedidos 1 e 2 (`PLUGINS = [vitrinePlugin]` + finalizador): o
  `compileScreenplay` padrão (e o `vnbobo roteiro`) já compila a vitrine. `compileVitrine(input)`
  (`src/directives/vitrine/compile.ts`) ficou como atalho equivalente. Um roteiro SEM vitrine sai com os mesmos bytes
  do núcleo PURO (`compileScreenplay({ ...input, registry: createRegistry() })`, teste).

### Decisões (com o motivo)

1. **Pós-passo em vez de gancho no núcleo agora:** hotspot, controle, véu de cor, `colorOps`, `crop` e `choices` não
   cabem nos `StageItem` do contrato (só personagem/imagem/texto/botão) e a 03a-fix roda ao mesmo tempo nos mesmos
   arquivos do núcleo; o pós-passo mora nos arquivos da 03d, é determinístico e só toca no que a vitrine anotou.
   Quando a 03a-fix ligar o gancho de pós-compilação (Pedido 2), o mesmo código roda dentro do `compileScreenplay`.
2. **Ponto clicável com aro por padrão** (não `hotspot` puro): o realce da seleção por teclado do runtime é um
   `drop-shadow` no elemento — num hotspot vazio ele não aparece. O aro (contorno tracejado 2 pt, `hit: 'bounds'`)
   mostra a área e a seleção; `aro=nao` dá o hotspot puro.
3. **Os pontos ficam SÓ no slide do menu:** o palco estático do núcleo os manteria até o fim da cena; o pós-passo os
   esconde (próprio ou sobrescrita) em todo outro slide e garante a visibilidade no do menu.
4. **Alvo mínimo 66 pt** = 44 px CSS no celular deitado de 360 px (palco de 540 pt na altura): o ponto menor cresce em
   volta do centro sem sair do palco.
5. **`@camera` vira um passo próprio e depois a imagem FICA enquadrada** (sobrescrita de caixa): o efeito sozinho
   voltaria ao fim do slide. A escala pelo centro e o movimento do centro lineares no mesmo tempo mantêm a imagem
   cobrindo o palco em TODO instante (prova analítica no teste e amostragem no Edge).
6. **Troca de luz/foco e o fim são passos** (a velha esmaece e só depois sai do palco); a 1ª luz entra com a fala.
7. **Estilos da biblioteca com nomes próprios** (não os que o jogo de teste usa): a checagem de motivos achou os
   nomes "óbvios" no jogo; os da vitrine têm contagem 0 lá (Privacidade, abaixo).

### Medido (26/10/2026; i5-12450H, 12 threads, 17 GB — 3 GB livres —, compartilhada com os agentes da onda 2; brutos e prints privados em `local/.cache/f8b/F8.03d.impl/`)

| Critério                                                     | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@move` anda pelo Morph, 0 esmaecer no plano                 | teste: o slide seguinte tem `morph` e 0 efeito; **Edge** (relógio parado, 50 ms): o personagem anda 711 → 472 px em 900 ms, opacidade mínima **1** em todos os quadros                                                                                                                                                                                                                                                                   |
| `@camera` sem borda                                          | teste: 4 regiões (cantos e meio) × 101 tempos, ida e volta — a caixa cobre o palco em todos; **Edge**: 22 prints de 100 em 100 ms das 4 bordas (faixas de 2 px) — **0 px** sem arte em todos; controle negativo (imagem menor que o palco): **5.282 px** acusados                                                                                                                                                                        |
| `@alvo` ≥ 44 px no celular 800×360, teclado, volta, contador | **Edge emulado 800×360** com toque: alvos **60×46,7**, **44×44** (o de 3 % cresceu ao mínimo) e **128×44** px; toque fora não avança; toque no ponto → destino → toque → volta ao menu; contador **"0 de 2" → "1 de 2"**; ↓ seleciona o 2º (`data-nv-selected=1`, realce no aro), Enter ativa, volta → **"2 de 2"**; teste: `choices` na ordem, o grafo de cada destino volta ao menu, o contador avaliado pelo `interpolate` do formato |
| `@multidao`/`@enxame` determinísticos                        | mesma semente = mesmos bytes; outra = outra disposição; perspectiva monotônica (12 figurantes); grupo nomeado anima (12 efeitos `motion`) e sai                                                                                                                                                                                                                                                                                          |
| `@lampejo` não muda galeria nem para o Auto                  | teste: 0 `galeria.` com `marcarVistos.tela` (controle: `@tela` marca), passo `afterMs: 0` sem `autoStop`, 2 efeitos `flash`; **Edge**: 100 % dos pixels amostrados com r ≥ g ≥ b (sépia) e o passo segue sozinho para a fala seguinte                                                                                                                                                                                                    |
| `@luz`/`@foco` abaixo dos personagens                        | teste: índice do véu < índice do personagem no slide-base, `hit: none`; **Edge**: ordem no DOM luz 0, foco 1, personagem 2                                                                                                                                                                                                                                                                                                               |
| `@quadro` atualiza ao mudar a variável                       | **Edge**: "Pinhas: 0 de 5" → `@var pinhas += 1` → "Pinhas: 1 de 5"; teste: `interpolate` com 0 e 3                                                                                                                                                                                                                                                                                                                                       |
| todo efeito de tremor/flash/movimento com `intensity`        | teste (busca em todos os efeitos de um roteiro com todas as diretivas): todo efeito com `animMotion`/`animRot`/`animScale` tem `motion`; os do `@lampejo`, `flash`                                                                                                                                                                                                                                                                       |
| nenhum `flipH` sem pedido                                    | busca: 0 no projeto                                                                                                                                                                                                                                                                                                                                                                                                                      |
| todo slide válido no formato do S0                           | `validateProject`/`validateSectionFile`/integridade em todos os testes; `vnbobo verify --dir` do projeto do Edge: **0 erro**                                                                                                                                                                                                                                                                                                             |
| exemplos de conformidade                                     | os 11 exemplos do `ROTEIRO_VITRINE.md` compilam com 0 erro e 0 aviso e dão o resumo esperado slide a slide (`vitrine-conformidade.test.ts`); recompilar = mesmos bytes                                                                                                                                                                                                                                                                   |
| custo                                                        | roteiro sintético de 10.366 caixas (150 cenas), processos separados, mediana de 3: núcleo **553–654 ms**, `compileVitrine` sem diretiva **695–854 ms** (mesmos bytes do núcleo), com 3 diretivas da vitrine por cena (450) **1.090 ms**, 0 erro, mesmos bytes ao recompilar (picos de 4–19 s no 3º/4º/5º ciclo dos DOIS modos = memória da máquina disputada, não a vitrine)                                                             |
| PE07 no Edge                                                 | `posicao=alto` com 2 opções: topos em **63,5 e 127,5 px** (palco 1:1) = a pilha centrada na faixa 3 %–42 %                                                                                                                                                                                                                                                                                                                               |
| site no Edge                                                 | projeto de 8 cenas sintéticas: gerar 0,3–3,1 s, `vnbobo build` 18,9–30,3 s (máquina disputada); 0 erro de página                                                                                                                                                                                                                                                                                                                         |

### Testes (3 arquivos, 50 testes; com o resto do pacote: ver Portão)

`vitrine-diretivas.test.ts` (25 — 22 + 3 da correção final: uma por diretiva e as regras gerais — intensidade, `flipH`, determinismo, roteiro
sem vitrine = núcleo), `vitrine-atributos.test.ts` (13: transição, entrada, `letra=`, PE07, PE08, PE09 com o
contraste ≥ 4,5:1 sobre `#101020` e `#F0F0F0` e as fontes só de `@vnbobo/fonts`), `vitrine-conformidade.test.ts`
(12: lê os exemplos do `docs/ROTEIRO_VITRINE.md`).

### Desvios do plano

- **"Print conferido"**: pelo Edge direto (o snapshot da F8.13a ainda não estava pronto), por um script PRIVADO
  (`local/.cache/f8b/F8.03d.impl/edge.mts`): roteiro sintético → `generateFromScreenplay` com a vitrine no registro →
  `finalizeVitrine` → `vnbobo build` → player no Edge (desktop 1200×540 e celular emulado 800×360 com toque). Não
  virou teste do repositório: um teste do `screenplay` não pode depender da CLI (pacote puro) e a pasta de testes da
  CLI não é da 03d.
- ~~O `vnbobo roteiro` ainda não compila a vitrine~~ — resolvido: a 03a-fix aplicou os Pedidos 1 e 2.
- PE07: a 1ª versão fazia pelo pós-passo; quando a 03a-fix entregou o gancho (a) (`placeMenu` + `registerChoiceHook`),
  a 03d passou a usá-lo (o pós-passo do menu saiu) — a semântica é a do gancho: a pilha se CENTRA numa faixa.

### Pedidos

Os Pedidos 1, 2 e 3 foram ATENDIDOS pela 03a-fix (a vitrine está no `PLUGINS` com o finalizador). Ficam abertos o 4
e o 5.

1. **À F8.03a-fix — ligar a vitrine** (`src/directives/index.ts`, o protocolo de lá): `import { registerVitrine } from
'./vitrine/index.ts'` e `PLUGINS = [registerVitrine]`. Sem ciclo: `vitrine/index.ts` não importa `compile.ts`
   (o `finalize.ts` só importa TIPOS dele). SÓ junto com o Pedido 2 — sem o pós-passo, os pontos e véus sairiam como
   botões/caixas comuns.
2. **À F8.03a-fix — gancho de pós-compilação no contrato de extensão** (`extension.ts` + o fim do
   `compileScreenplay`): `registerFinalizer({ owner, key, finalize(result, { session, stage }) })`; para cada
   finalizador, o compilador põe uma sessão nova `{}`… ou, mais simples e suficiente para a vitrine: antes de compilar,
   `data[key] ??= create()` e, depois, `result = finalize(result, { session: data[key], stage: input.stage })`. A
   vitrine registraria `{ owner: 'F8.03d', key: 'vitrine', create: createVitrineSession, finalize: finalizeVitrine }`
   no próprio `registerVitrine`. Com 1 + 2, o comando gera a vitrine e o `compileVitrine` vira um atalho.
3. **À F8.03a-fix — gancho (a) do PE07:** atendido (usado por `posicao=` e pelo gancho de escolha da chave `menu`).
4. **À F8.03a-fix — deslocamento no item (PE08, `dy=`):** uma `@expr` ou um `@entra` sem `dy=` recolocam o personagem
   na linha dos olhos da vaga (o núcleo recalcula a caixa) e perdem o `dy=`. Pedido: um campo `StageItem.offsetY?`
   que o núcleo SOME na caixa em toda reposição (o mesmo lugar onde a `estatura` do gancho (b) entra). Até lá,
   documentado (ROTEIRO_VITRINE §8.2). A `estatura` do gancho (b) já soma no núcleo; o `dy=` soma por cima.
5. **À F8.03a-fix (achado, não da vitrine):** um `palco*.json > estilos` com `fonte` livre (ex. `Archivo Black`) gera
   texto com a família, mas o build só publica as famílias de `project.fonts.substitutions` (`@vnbobo/assets`,
   `buildFonts`) — a fonte cai na padrão no player. A vitrine resolve para os estilos DELA; o núcleo precisa do mesmo
   para os do palco.
6. **Ao S0:** nenhum (a vitrine não passa pelo barril; `compileVitrine` é importado do caminho do módulo).
7. **Ao plantão — prettier do `CONTRACT.md` inteiro:** a seção da 03d está no padrão do prettier (28/10), mas o
   arquivo ainda acusa tabelas das seções F8.03a e F8.03a-fix (outros donos); um `npx prettier --write` do arquivo
   resolve sem mudar conteúdo.

### Pendências

- Com os Pedidos 1 e 2 atendidos: um teste da CLI que gere um roteiro com `@alvo` pelo `vnbobo roteiro` (dono da pasta
  `cli/test/roteiro-*`: 03a-fix) e o print do snapshot da F8.13a por diretiva.
- O contador do `@alvo` sai como `control: label` com o texto no canto do quadro (o rótulo da F6 não tem alinhamento);
  se o tema da F8.05 der alinhamento a rótulos, centralizar.

### Privacidade (PLANO_F8 regra 2 e Anexo B)

- **Varredura** `node tools/privacy/src/cli.ts scan` (com a lista privada de fontes extras da F8.12: 7 fontes) sobre
  os 12 arquivos da 03d (os 8 de `src/directives/vitrine/`, os 3 testes e o `ROTEIRO_VITRINE.md`): **classe A 0, classe
  B 0**.
- **Checagem de motivos** (script privado que imprime SÓ contagens, fronteira de palavra, 4.155 arquivos de texto do
  jogo): na 1ª versão, 14 palavras dos exemplos/testes existiam no jogo (objetos dos pontos clicáveis, da multidão, do
  quadro, da troca e os nomes "óbvios" da biblioteca de estilos); todas trocadas por palavras com contagem **0** no
  jogo (catavento, vagalume, tabuleta, aquarela, sacola, pinhas, balanço, moinho, canoa, gaivotas, chafariz, praia,
  parque; estilos diario, cupom, mural, quadrinho, datilografado, jornal) — conferido de novo depois da troca.
  Ficaram as palavras comuns do português, os nomes das diretivas e das luzes que vêm do próprio desenho
  (F8_DESENHO §3.12) e os personagens do plano (ANA, CAIO, LIA). Nenhuma mecânica com número do jogo, figurino,
  objeto de continuidade, evento de item ou forma de capítulo; os pedidos PE07/PE08/PE09 viraram regras genéricas
  (posição da pilha, deslocamento na vaga, cor/tamanho/biblioteca) com exemplos inventados. O `Pedidos_Engine.md` do
  jogo não foi lido para escrever exemplos (a triagem genérica do PLANO_F8 bastou).
- Nada do jogo em `local/` além de contagens; os prints são do roteiro sintético.

### Portão

`npm run gate -- screenplay --paths packages/screenplay/src/directives/vitrine packages/screenplay/test/vitrine-*`:
typecheck (2 configurações) **limpo**, prettier dos meus arquivos **OK**, os **47** testes da 03d verdes; o pacote
inteiro (16 arquivos / 171 testes), no momento da entrega: **168 verdes, 3 falhas FORA da 03d** —
`conformidade.test.ts` (o Verificar passou a dar 4 avisos `object.underDialogue` no roteiro de conformidade: mudança
em curso de outra tarefa no núcleo/Verificar), `escala.test.ts` e `rules-dados.test.ts` (orçamentos de tempo com a
máquina disputada por 10 agentes: um capítulo 1,47 s > 1 s). Nenhum desses testes carrega a vitrine (o `PLUGINS` da
engine continua vazio).

---

## F8 — fechamento da onda 2b: `StageItem.offsetY` (arquiteto de plantão; 28/10/2026)

Pedido 4 da F8.03d / item 2 da rodada 3: `StageItem.offsetY?` (pt, `src/extension.ts`) — o `dy=` da vitrine grava o
deslocamento no item e o núcleo o SOMA na caixa quando a expressão troca na vaga (`setCharacterSprite`, `@expr`); um
`@entra` novo começa sem ele; o `@move` lê o do item (o mapa `offsets` da sessão fica como reserva). Não é campo do
`project.json` (é do compilador): nenhuma validação nem migração. Teste: `test/vitrine-atributos.test.ts` ("a troca de
expressão mantém o dy=", prova por mutação). Portão: **18 arquivos / 190 testes verdes**.

## F8 — fechamento da F8: o fim do capítulo conclui (arquiteto de plantão; 28/10/2026)

- `build.ts`: o fim da ÚLTIMA cena de um capítulo `story` emite `{ do: 'completeChapter' }` antes do `next`/`endShow`
  (o `unlockWhen: completed("…")` do seguinte abre num projeto gerado; antes só por `patches/editor.json`). `launcher`
  não conclui. Teste: `test/fix-fim-capitulo.test.ts`. Os projetos gerados mudam só no `tapActions` do último slide de
  cada capítulo de história (IDs iguais).
- **Para a F9 (com motivo — sintaxe nova do ROTEIRO, que pede desenho e conversor, não conserto):** ação `resume`
  (`acao=voltar` hoje vira `lastViewed`, que não fecha a pausa desenhada); "tela de menu" (botões sem tocar-em-qualquer-
  lugar e com `choices`); campos de roteiro para `Project.titleSlide`, `Chapter.contentWarning` e
  `ImageObject.sensitive`; opção do `@escolha` ≥ 66 pt (hoje 52; 3 opções não cabem sem refazer o layout da caixa);
  pausa única compartilhada sem o aviso de integridade "pausa em outro capítulo". Hoje: `patches/editor.json` (a
  aceitação faz assim, `test/fixtures/aceitacao/mundo.ts`).

## PE14 — `aoTerminar`: o fim do capítulo story no `roteiro.json` (dono do núcleo do gerador; 28/10/2026) — FEITO

Pedido de um jogo de teste: num projeto gerado, o fim de todo capítulo story voltava à tela de título (o Verificar
acusava `chapter.endsAtTitle` em todos) e o autor tinha de ligar no editor.

### Feito

- `types.ts`: `ScreenplayChapterConfig.aoTerminar?` (`"titulo"` | `"proximo"` | `<ID de capítulo>`) e
  `ScreenplayConfig.aoTerminar?` (o padrão do projeto, só `"titulo"`/`"proximo"`). `data.ts`: `NormalizedChapter.atEnd?`
  (texto aparado, validado no `build`) e `NormalizedConfig.atEnd` (`'titulo'` sem a chave — o padrão da engine).
- `build.ts`: o mapa `endGoto` (capítulo → começo do destino, resolvido UMA vez, com os avisos) e, no fim de capítulo
  story (`tail.complete`), `[completeChapter, goto <começo do destino>]` no lugar de `[completeChapter, next|endShow]`.
  O começo é o `Chapter.start` (o slide de ENTRADA quando a 1ª cena começa por `@se`/`->`). `goto` e não
  `startChapter` (este grava `returnTo`) — o mesmo do editor (W19, `chapter-flow.ts`: `classify` reconhece o fim como
  "Seguir para o próximo capítulo"). O `completeChapter` continua um só. Vale em todo fim do capítulo (caixa final,
  opção de menu que leva ao fim, ramos de `@se`), porque sai do `toActions` comum.
- Avisos `roteiro.aoTerminar` (nunca em silêncio): `"proximo"` declarado no último story (aviso; NOTA quando vem do
  padrão do topo — é o esperado), destino que não é capítulo gerado, `aoTerminar` num `launcher` (ignorado), ID de
  capítulo no topo (ignorado → `titulo`), valor que não é texto; nota quando o `"proximo"` pula um story `gerar: false`.
- `docs/ROTEIRO.md`: §9.1 (chave nova + o `completeChapter` do fechamento, que não estava escrito) e §13 (registro
  "v0.3 + PE14", acréscimo; marca continua `versao: 4`).

### Decisões (com o motivo)

- Padrão da engine inalterado (`"titulo"`): nenhum projeto gerado muda sem pedir — medido: sem a chave, as ações e o
  `chapter.endsAtTitle` (cap1, cap2) são os de antes.
- ID de capítulo só no capítulo, não no topo: um destino fixo para todos os fins não tem uso (seria um laço).
- `"proximo"` = o próximo story do projeto GERADO (pula `launcher` e `gerar: false`, com nota no 2º caso) — a mesma
  vizinhança do editor (`neighbors`), que só vê os capítulos do projeto.
- Destino `launcher` por ID é aceito — o formato permite e o autor pediu pelo nome.

### Medido (roteiro SINTÉTICO de 3 capítulos story + 1 launcher, o cap3 começando por `@se`)

- Sem a chave: `chapter.endsAtTitle` em cap1 e cap2 (o estado de hoje). Com `"aoTerminar": "proximo"` no topo: 0; 0
  erros do Verificar; formato + integridade limpos.
- IDs: os mesmos (slides e objetos, com e sem o travamento da geração anterior; `newIds` vazio; `Chapter.start` e
  `unlockWhen` iguais).
- Runtime de verdade (`createGame` sob o happy-dom, fonte resolvendo a herança como o player): o fim do cap1 vai ao
  1º slide do cap2 sem `halt` (sem tela de título) e sem `returnTo`; `completedChapters` = `[cap1]`; a tela Capítulos
  (mesma avaliação de `unlockWhen` contra o perfil) abre o cap2 e trava o cap3; o Continuar (o save mais novo) = cap2;
  cap2 → a ENTRADA do cap3 (o `@se` decide: "no escuro"); o fim do cap3 volta ao título e conclui os 3.
- Revisita (F8.09) do cap1 a partir do título com a campanha no cap2: segue encadeada COMO revisita (cap1 → cap2 →
  cap3, `replayState().active` o tempo todo, nenhum save gravado nem apagado) e, no `endShow` do último, volta a quem
  abriu (o título) com o `latest()` idêntico ao de antes. É o que `dom/revisit.ts` manda ("o fim de um capítulo que
  encadeia o próximo — continua REVISITA"); nada a mudar no runtime.
- Observado (não é do gerador; o mesmo acontece com o "Seguir para o próximo capítulo" do editor): depois do
  encadeamento, `latest({ chapter: 'cap1' })` continua sendo o automático do cap1 (no 1º slide dele) — a tela
  Capítulos mostra "Continuar" num capítulo já concluído. O fim que volta ao título apaga esse automático
  (`forgetFinishedAutosave`); o fim por `goto` não. Ver Pedidos.

### Testes

- `test/ao-terminar.test.ts` (7): padrão inalterado; padrão do topo `"proximo"`; ID e `"titulo"` por capítulo sobre o
  padrão; só o capítulo que pede; avisos; `gerar: false` pulado + tipo errado; IDs estáveis.
- `packages/cli/test/roteiro-ao-terminar.test.ts` (2, happy-dom): o runtime de verdade (fim → próximo, Capítulos,
  Continuar) e a revisita encadeada. Usa o apoio `runtime/test/dom-support.ts` (como `player/test/w17.test.ts`).

### Pedidos

- **Ao plantão do runtime (opcional, não bloqueia):** o `completeChapter` (ou a saída do capítulo concluído por
  navegação) poderia apagar o automático do capítulo, como o `endShow` do fim já faz (`forgetFinishedAutosave`), para a
  tela Capítulos não oferecer "Continuar" num capítulo concluído e encadeado. Vale igual para o projeto feito no editor.

### Portão

`npm run gate -- screenplay --paths <os meus>`: typecheck ok, **20 arquivos / 198 testes verdes**, prettier ok. Nas
rodadas com a máquina carregada caíram só limites de TEMPO dos testes dos outros (`rules-dados` "≤ 2 s" mediu 3,5 s;
`escala` "≤ 5 s" mediu 6,3–7,9 s) — sozinhos, verdes; A/B do `escala` com o `build.ts` do HEAD e com o meu: os dois
verdes (o `endGoto` é O(capítulos), uma vez por compilação). O arquivo novo tem `timeout` próprio de 60 s.
`packages/cli`: typecheck ok; `roteiro-*.test.ts` + o novo: 6 arquivos / 34 testes verdes.

## v0.4, lote A — 1ª metade: PE17, PE19, PE21 e a nota do PE14 (dono do núcleo do gerador; 29/10/2026) — FEITO

### Feito

- **PE17** (`scene.ts`, `checkRedeclaration`): a condição (`se …` → `visibleWhen`) e a camada de uma identidade valem
  no trecho inteiro (o slide-base guarda a 1ª declaração; `ObjectOverride` não tem `visibleWhen`). Redeclarar a
  MESMA instância (`@objeto texto|imagem`, `@fx`, `@botao`) com outra condição — ou sem a que tinha — é **erro**
  `roteiro.instancia` na linha da redeclaração, com o contorno (um `como=` por variante). Chave: trecho + identidade
  (um `#rotulo palco=limpo` abre trecho novo). (Corrigido na correção final, abaixo: a 1ª declaração é a do 1º slide que mostra a identidade.)
- **PE19**: `camada=` explícito diferente da camada da 1ª declaração no trecho (nova `@entra` de quem já está no
  palco, `@objeto`/`@fx`/`@botao` de novo) = **aviso** `roteiro.camada` ("declare-a na 1ª entrada").
- **PE21** (`endOfFlow(where, join)`): só `@expr` entre a última caixa de um ramo de escolha e o `@junta` (sem
  `manter`; também o `@junta` dentro de um `@se` do ramo) → **aviso** `roteiro.semEfeito` e NENHUM respiro. Com
  qualquer outra pendência (`@entra`, `@fundo`, efeito, tremor, transição) ou com `@junta manter`, como antes.
- **PE14 (nota)** (`build.ts`): `aoTerminar` = o próprio capítulo, ou um `launcher` → nota `roteiro.aoTerminar`
  (valem como estão).
- `SCREENPLAY_GENERATOR` → `version: 5`, `syntax: 'ROTEIRO v0.4'`. Docs: ROTEIRO.md §6 (regra 2 e "Como o palco vira
  slides"), §9.1 (`aoTerminar`) e §13 (v0.4).

### Decisões (com o motivo)

- **PE17 = erro, não `visibleWhen` em instâncias distintas.** As duas leituras de uma redeclaração condicional
  ("substitui" × "convive com a outra variante") são ambíguas; inventar identidades escondidas mudaria IDs e o
  significado de `@sai n`. O erro é a opção segura: o arquivo nunca teve o significado escrito (a condição era
  descartada em silêncio) e o contorno é trivial e explícito. Declarado como correção no ROTEIRO §13.
- **PE19 = aviso, não troca de ordem**: a ordem das camadas é do slide-base (um objeto por trecho); trocar no meio do
  trecho pediria um objeto novo (IDs). **PE21** restrito a `@expr` (o pedido): o respiro de uma `@entra`/`@fundo`
  antes do `@junta` é um momento deliberado e continua.

### Medido (29/10/2026; máquina carregada)

Compilador de HEAD × o novo, no mesmo roteiro (script privado `local/.cache/f8f/medir.mjs`, só leitura):
conformidade 10 cenas/53 slides, aceitação 30/1.055 e o jogo de teste (fora do repositório) 124 cenas/4.730 slides —
projeto + seções + travas **byte a byte iguais** (3.286.289 bytes no jogo), **0** diagnósticos novos ou removidos;
tempo de compilação igual (528 × 452 ms no jogo, ruído).

### Testes

`test/fix-lote-a.test.ts` (8, sintéticos): PE17 erro nas 2 redeclarações do repro + contorno com `visibleWhen` em
cada objeto + mesma condição/sem condição sem erro + trecho novo livre; PE19 aviso e os casos quietos; PE21 sem o
slide (4 slides: só as caixas) + `@junta manter`/`@entra` como antes; PE14 as duas notas.

### Pedidos

Nenhum (nada fora de `packages/screenplay/**` e `docs/ROTEIRO.md`).

### Portão

`npm run gate -- screenplay --paths <os arquivos acima>`: typecheck ok, 21 arquivos / 206 testes (8 novos), prettier ok (só os `.ts` e o CONTRACT; o ROTEIRO.md não segue o prettier — formatá-lo reescreveria o documento inteiro).

## v0.4, lote A — 2ª metade: PE15, PE18 e PE20 (dono do núcleo do gerador; 29/10/2026) — FEITO

### Feito

- **PE15** (`scene.ts`, `balloonAnchor`): `@layout balao ancora=<nome>` — o personagem no palco com esse código;
  senão a instância (`como=`, senão o alias) de um `@objeto imagem`/`@objeto texto`/`@fx` no palco (identidades
  `img:`/`texto:`/`fx:`); sem nenhum dos dois, como antes (aviso `roteiro.balao`, a mesma mensagem, fala sem
  âncora). O `line.anchor` aponta para o objeto da instância; o formato (`resolve.ts`) já punha o balão no alto da
  caixa de QUALQUER objeto do palco — nada a mudar no formato nem no verificador (`vn.balloonNoAnchor` some sozinho).
- **PE18** (`directives/vitrine/attributes.ts`, `faixaAttr` + `parseMenuBand`): `@escolha
faixa=topo,base[,largura][,esquerda|centro|direita]` — `%` = fração; sem `%`, ≤ 1 fração e > 1 pt (como a chave
  `menu`). Chama o gancho `placeMenu` (o que o gerador já tinha): campos omitidos ficam os da chave `menu`/padrão.
  `posicao=` na mesma linha não tem efeito (aviso), em qualquer ordem. Inválido = erro `roteiro.extensao`.
- **PE20** (`data.ts` `normalizeStage` → `NormalizedStage.bustSoftEdge`; `build.ts` `bustSoftEdge`;
  `SCREENPLAY_CONFIG.bustSoftEdge = 24`): chave nova do `palco*.json` `"bustos": { "esfumar": <pt> | true | false }`
  (`true` = 24 pt na escala da altura do palco). O objeto de PERSONAGEM cuja imagem (a da 1ª aparição no trecho) tem
  alfa e arte útil até a borda de baixo do PNG ganha `effects.softEdge { radius }`. Inválido = aviso `dados.palco`.
  A chave sai das `extra` da extensão (`STAGE_KEYS`); repetida entre os `palco*.json` = erro, como as outras.
- Docs: ROTEIRO.md §4 (`@layout`), §9.4 (`bustos`), §10.1 (opções do menu), §10.3 (`balao`), §13 (linha "v0.4,
  lote A, 2ª metade"); ROTEIRO_VITRINE.md §8.3 (`faixa=`) e §13 (vitrine v1.2). A marca continua `"versao": 5`.

### Decisões (com o motivo)

- **PE15 = correção declarada**: um roteiro que já usava `ancora=<instância>` (sem efeito, com aviso) passa a ter o
  balão ancorado — exatamente o que foi escrito. O personagem vence o homônimo (mantém o significado de todo
  `ancora=COD` que já funcionava). `@botao` e `@tela` ficam de fora (o pedido é figurante/efeito; ancorar balão em
  botão de interface não faz sentido).
- **PE18 = atributo da vitrine**, ao lado de `posicao=` e da chave `menu` (o mesmo gancho, o mesmo dono): nenhum campo
  novo no formato, então nada para o `CONTRATO_MUDANCAS.md`. `faixa=` vence `posicao=` porque é o pedido mais
  específico; o aviso evita o conflito calado.
- **PE20 = `softEdge` no objeto do trecho, não só nos passos sem caixa.** `ObjectOverride` não tem `effects` (formato
  congelado) e duplicar o objeto por passo mudaria IDs. Com a borda de baixo sob a caixa nos passos com caixa, o que
  se vê muda só nos passos sem caixa (print abaixo). Só bustos (alfa + arte útil até a borda de baixo): corpo
  inteiro com margem, fundos e objetos não mudam. O render (`render/src/node.ts`) aplica `softEdge` em imagem como
  máscara CSS nas quatro bordas da caixa; num PNG transparente nas laterais e no alto só a borda cortada aparece.

### Medido (29/10/2026; máquina carregada)

- Compilador de HEAD × o novo (com a 1ª metade), mesmo roteiro, só leitura (scripts privados
  `local/.cache/f8f/medir.mjs` e `medir2.mjs` — este calcula o SHA-256 do catálogo como a CLI, sem gravar cache):
  conformidade 53 slides e aceitação 1.055 — projeto + seções + travas **byte a byte iguais**, 0 diagnósticos novos
  ou removidos. Pastas adaptadas do jogo de teste (fora do repositório, catálogo real, 0 erros): 5 capítulos (264 +
  330 + 215 + 407 + 431 slides) — 4 **iguais byte a byte**; no 5º a ÚNICA diferença é a fala de balão
  `ancora=<multidão>` (o caso do PE15): o slide ganha `line.anchor` (o resto do slide e a fala, iguais) e sai o aviso
  `roteiro.balao` dela. Tempo de compilação igual (ruído da máquina carregada).
- **Observação sobre a medição da 1ª metade**: `medir.mjs` no roteiro CRU do jogo compila sem o catálogo convertido
  (o jogo usa um adaptador; 4.188 erros dos dois lados) — os bytes iguais de lá valem, mas a medição com o catálogo
  real é a das pastas adaptadas acima (que inclui a 1ª metade: iguais).
- PE20 no jogo (só medição, chave ligada em memória): 87 objetos de personagem nos 5 capítulos, 63 bustos com
  `softEdge`, 0 erros. Print no Edge (`vnbobo snapshot`, roteiro sintético, busto 800×1000 cortado embaixo, palco com
  chão): sem a chave a borda reta fica no meio do chão no `@clique`; com `"esfumar": 24` ela some num degradê de
  ~24 pt; laterais e alto do busto nítidos; no passo com caixa, igual ao de antes à vista.

### Testes

`test/fix-lote-a2.test.ts` (7, sintéticos): PE15 âncora no `@objeto imagem` do repro (+ o balão resolvido pelo
formato fica em cima da caixa e centrado nela), `@fx`, `@objeto texto`, personagem e ausente (aviso); PE18 faixa no
meio (centro da pilha em 135 pt), com largura/alinhamento, vencendo `posicao=` nas duas ordens e a chave `menu`
(campos omitidos do palco), inválidos = erro, `parseMenuBand` com `%` e pt; PE20 bustos com `softEdge`, `true` = 24,
objeto e corpo inteiro sem efeito, `false`/sem chave/inválido = mesmos bytes (inválido com aviso).

### Pedidos

Nenhum (nada fora de `packages/screenplay/**`, `docs/ROTEIRO.md` e `docs/ROTEIRO_VITRINE.md`; formato intocado).

### Portão

`npm run gate -- screenplay --paths packages/screenplay/src packages/screenplay/test packages/screenplay/CONTRACT.md`. Typecheck ok, 22 arquivos / 213 testes (7 novos), prettier ok. Uma rodada caiu SÓ no limite de tempo do `escala.test.ts` (máquina carregada); sozinho e na rodada seguinte do portão, verde. O ROTEIRO.md e o ROTEIRO_VITRINE.md ficam fora do prettier (como na 1ª metade).

## v0.4, lote A — correção final (dono do núcleo do gerador; 29/10/2026) — FEITO

- **PE17/PE19 — a "1ª declaração" é a do 1º SLIDE do trecho que mostra a identidade** (`scene.ts`: `recordShown` em
  `pushSlide`, para cada identidade do palco do slide ainda sem registro no trecho), não a diretiva nem o item
  herdado do `@continua` — é o que o `build.ts` (`segItems`) põe no slide-base. Antes disso, redeclarar troca o
  item de verdade, como na v0.3: sem erro `roteiro.instancia` e sem aviso `roteiro.camada` falso (a camada nova vale).
  Exceção mantida de propósito: duas DIRETIVAS da mesma instância (ainda no palco) com `se` diferentes antes do slide
  = erro (o slide só teria a última; a v0.3 resolvia calada) — `pendingDecl`, zerado a cada slide. ROTEIRO.md §6 e
  §13 corrigidos.
- **PE20**: `"bustos": { "esfumar": 0 }` = desligado, sem aviso (como `false`); §9.4.
- **Teste do PE18 sem `faixa=`** compara com as caixas fixas do padrão (192,142/206 × 576×52 pt — medidas iguais
  no compilador de HEAD), não duas compilações do mesmo compilador.

Medido (HEAD × novo, roteiros sintéticos do verificador, `local/.cache/f8f/verify-COMPILADOR/v.mts`): S3 (camada
antes do 1º slide) e S4 (`@continua` + redeclaração antes do 1º slide) agora **iguais byte a byte e sem diagnóstico
novo**; S5 (PE19 depois de mostrada), S6–S8 (PE17) seguem com o aviso/erro; S2 (duas diretivas com `se` diferentes
antes do slide) segue erro (decisão acima); S15c sem aviso. Testes novos em `test/fix-lote-a.test.ts` (2) e
`fix-lote-a2.test.ts` (esfumar 0). Portão do pacote: typecheck ok, 22 arquivos/215 testes, prettier ok.

## v0.5 — PE22: aviso de conteúdo e chave desconhecida no `roteiro.json` (dono do compilador; 29/10/2026) — FEITO

Bug calado do jogo de teste: `capitulos[].contentWarning` era ignorado (o aviso de conteúdo da F8.15 nunca aparecia
num jogo feito pelo roteiro) e nenhuma chave desconhecida era avisada.

- **(a) `capitulos[].contentWarning`** (texto, aparado) → `Chapter.contentWarning` (`data.ts` → `build.ts`). Vazio ou
  outro tipo = aviso `roteiro.contentWarning` com o caminho (`capitulos.c2.contentWarning: texto vazio — ignorado, …`)
  e o capítulo fica sem o campo; `null` = calado. **Num `launcher` vale também**: o player
  (`player/src/warnings/`) mostra o aviso na 1ª entrada em QUALQUER slide do capítulo, sem olhar o tipo — o gerador não
  filtra o que foi escrito. Formato sem o campo (`probeFormatFeatures().contentWarning` falso): nota `roteiro.f8`
  "ainda sem efeito".
- **(b) Chave desconhecida** = aviso **`roteiro.chave`** (`src/config-keys.ts`, `checkConfigKeys`, chamado no começo do
  `normalizeConfig`): topo, `projeto`, `arquivos` e cada capítulo (`capitulos.<id>` ou `capitulos[<i>]` sem ID de
  texto), com "quis dizer X?" por distância de edição (Damerau restrita; sem diferenciar maiúsculas; até 1 erro em
  chave curta, 2 em chave de 6+ letras). **Comentário** = chave começando com `_` ou `$` (não avisada; o ROTEIRO.md não
  tinha convenção — esta é a da v0.5). Mapas livres (`marcarVistos`, `desbloqueios`, `convencoes`) e objetos do formato
  (`variaveis`, `opcoes`, conferidos pelo validador) ficam fora. Códigos reexportados pelo `compile.ts`/barril:
  `CONFIG_UNKNOWN_KEY`, `CONFIG_CONTENT_WARNING`, `checkConfigKeys`.
- Marca: `"versao": 6`, `"sintaxe": "ROTEIRO v0.5"` (`constants.ts`). ROTEIRO.md §9.1 (a chave, o aviso, os comentários)
  e histórico v0.5.

### Medido (29/10/2026; máquina carregada)

- Compilador de HEAD (`3a1afd3`, cópia em `local/.cache/f8g/old/`) × o novo, só leitura (`local/.cache/f8g/medir.mts`):
  conformidade 10 cenas/53 slides e aceitação da F8 30 cenas/1.055 slides — projeto + seções + travas **byte a byte
  iguais** (JSON de 60.295 e 705.589 caracteres), diagnósticos 25 = 25 e 2 = 2 (**0 novo, 0 removido**). Os exemplos
  do docs não têm `roteiro.json` (só a tabela da §9.1); o `roteiro.json` da aceitação e o da conformidade: 0 `roteiro.chave`.
- CLI (`local/.cache/f8g/chave.mts`, sintético): `contentWarnig` no capítulo `c3` →
  `roteiro.json:1:1: aviso [roteiro.chave] capitulos.c3.contentWarnig: chave desconhecida — quis dizer contentWarning?`,
  saída 0, nenhum `contentWarning` no projeto; `"_leia"` no topo, calado.
- Edge (`local/.cache/f8g/pe22-edge.ts`, porta 6700, player de produção, roteiro sintético de 2 capítulos com
  `aoTerminar: "proximo"`): `vnbobo roteiro` 0 erro/0 aviso; `project.json` com o campo só no `cap2`; no cap1 nenhuma
  caixa; ao entrar no cap2 a caixa "Aviso de conteúdo" segura o jogo (Continuar 103×44 px), depois do Continuar o 1º
  slide do cap2; PC e celular, 0 erro de console. Prints e `relatorio.json` em `local/.cache/f8g/AVISO/`.

### Testes

`test/pe22-content-warning.test.ts` (8, sintéticos): campo só no capítulo com aviso (e o resto do projeto igual ao sem
a chave); vazio/número/lista = aviso com caminho, `null` calado; `launcher`; formato sem o campo = nota; chaves erradas
no topo/`projeto`/`arquivos`/capítulos com caminho e "quis dizer", capítulo sem ID pelo índice; nenhuma chave válida da
§9.1 nem comentário avisados; limites do "quis dizer"; conformidade e aceitação com 0 aviso novo.

### Pedidos

Nenhum (nada fora de `packages/screenplay/**` e `docs/ROTEIRO.md`; formato intocado — `Chapter.contentWarning` já existia).

## v0.6, rodada 1 (COMP1) — PE25, PE26, PE28, PE34 e a sintaxe do PE30 e do PE31 (dono do compilador; 30/10/2026) — FEITO

Desenho: `docs/CONTRATO_MUDANCAS.md`, "Depois da F8: pedidos das telas desenhadas e do jogador (PE25–PE37)" (S0).
Repros reescritos com nomes SINTÉTICOS; nada do jogo de teste no repositório.

### Feito

- **PE25 (CORREÇÃO declarada, sem sintaxe)** — `src/prelude.ts` (novo): `branchTargets(instrs, labels)` (os `elseAt`
  dos `if`, os `to` dos `jmp` e os índices dos rótulos) e `preludeStart(instrs, pc, targets)`. O prelúdio de um slide
  (as `act` logo antes dele que viram `onEnter`) PARA depois de incluir um alvo de desvio, e não existe quando o
  próprio slide é alvo. Usado nos DOIS lugares de `build.ts` que voltavam pelas `act` (o `preludeOf` do fluxo e o
  `onEnter` do slide). Repro: `> antes` / `#r` / `@se flag("a")` / `@flag b` / `@fim` / `@flag c` / `> texto` → antes,
  `onEnter` de "texto" = `[b, c]` (o `b` sem condição); agora `[c]` e o toque de "antes" =
  `if flag("a") → [b, next] / senão [next]`. Também corrigidos: o `@se` sem `@senao` colado na caixa (o corpo ia inteiro para o `onEnter`) e o
  último ramo de `@se/@senao` antes de ações de junção.
- **PE26** — `@clique botoes`: `SlideSpec.buttonsOnly` (`scene.ts`, mesma chave de passo do `@clique` → mesmos IDs) →
  `advance: { onClick: false }` (`build.ts`). Sem nenhum `@botao` com `acao=` no palco do passo = aviso
  **`roteiro.semSaida`** (arquivo:linha do `@clique`). Outro argumento = aviso `roteiro.clique` (o passo como `@clique`).
- **PE28** — `acao=retomar` → `[{ do: 'resume' }]`. `acao=voltar` num `@botao` de uma cena usada como `pausa` de
  capítulo = aviso **`roteiro.voltarNaPausa`** (uma vez por linha). O conjunto `pauseScenes` fica em `build.ts` (a COMP2
  acrescenta a pausa do topo, PE35).
- **PE34** — `acao=chamar:<alvo>` (alvo como no `ir:`) = o fluxo do `ir:` com o `goto` FINAL de cada caminho trocado
  por `call` (`gotoToCall`; ações e `if` do caminho iguais); caminho que não chega a slide = erro `roteiro.botao`.
  `acao=retornar` → `{ do: 'return', fallback: 'none' }`; `retornar:titulo` → `+ else: [{ menu: 'title' }]`;
  `retornar:<alvo>` → `+ else: <fluxo do ir:<alvo>>`. Alvo desconhecido = `roteiro.alvo` (o mesmo do `ir:`).
- **PE30 (roteiro)** — `acao=revisitar:<cena>:cena` → `startChapter { …, until: 'section' }`, `:capitulo` →
  `until: 'chapter'`; com `granularidade: "capitulo"` o `:cena` vira `'chapter'` com aviso **`roteiro.revisita`**;
  alcance desconhecido = erro `roteiro.botao`. `revisitar:<cena>` sozinho: igual a antes.
- **PE31 (roteiro)** — `acao=menu:salvar_rapido` → `{ do: 'save', slot: 'quick' }`, `menu:carregar_rapido` →
  `{ do: 'load', slot: 'quick' }` (`BUTTON_QUICK_SLOTS`; não são `MenuAction`); atributo POSICIONAL `confirmar` no
  `@botao` (`StageItem.confirm`) → `confirm: true` em `menu` `title`/`chapters` e `newGame`; com outra ação = aviso
  `roteiro.botao` "confirmar sem efeito…" e a ação sem o campo.
- Partes puras em `src/button-actions.ts` (novo); a ligação em `build.ts#buttonActions` = `newButtonActions` (o novo) →
  `baseButtonActions` (o de antes, intocado) + `confirmar`. Os avisos novos saem uma vez por linha (o mesmo botão vai
  em vários slides).
- Marca: `"versao": 7`, `"sintaxe": "ROTEIRO v0.6"` (`constants.ts`). A COMP2 continua nela.

### Texto pronto para o `docs/ROTEIRO.md` (a COMP2 escreve)

- **§4 (`@clique`)**: "`@clique botoes` — o passo sem caixa só sai pelos `@botao` (sem 'tocar em qualquer lugar';
  `advance: { onClick: false }`). Use numa tela desenhada (índice, galeria, pausa). Sem nenhum `@botao` com `acao=` no
  passo: aviso `roteiro.semSaida`. `@clique` sozinho continua como antes."
- **§4 (`@botao`, tabela de `acao=`)**, linhas novas: `retomar` → fecha a pausa e volta ao jogo (`resume`) ·
  `chamar:<alvo>` → abre a tela como CHAMADA (`call`; volta-se com `retornar`) · `retornar` → volta a quem chamou
  (`return`; sem efeito com a pilha vazia) · `retornar:titulo` / `retornar:<alvo>` → idem e, com a pilha vazia, vai
  ao título / ao alvo · `revisitar:<cena>:cena` / `revisitar:<cena>:capitulo` → revisita só a cena (seção) / só o
  capítulo e devolve o jogador a quem abriu (na granularidade `capitulo`, `:cena` vale como `:capitulo`, com aviso
  `roteiro.revisita`) · `menu:salvar_rapido` / `menu:carregar_rapido` → grava / carrega o slot rápido. Atributo
  posicional `confirmar` (com `menu:titulo`, `menu:capitulos`, `novo_jogo`): o jogo pergunta antes de sair ("O progresso não
  salvo será perdido."); com outra ação, aviso. Aviso `roteiro.voltarNaPausa`: `acao=voltar` numa cena de pausa volta
  um slide do JOGO — use `acao=retomar`.
- **§5 (fluxo; nota da correção)**: "As ações (`@flag`, `@var`…) logo antes de uma caixa viram a entrada (`onEnter`)
  dela SÓ até o começo de um bloco que outro caminho alcança (o fim de um `@se`, um `@senao`, um rótulo): as ações de
  dentro de um `@se` ficam sob a condição dele."
- **§13 (histórico, v0.6)**: "**Correção declarada (PE25):** até a v0.5, as ações dentro de um `@se` SEM `@senao` (ou
  no último ramo de um `@se/@senao`) logo antes de uma caixa iam para a entrada da caixa e rodavam SEM a condição. Na
  v0.6 ficam no ramo. Regenerar um roteiro com esse padrão muda os slides dele (o `onEnter` da caixa e o toque da
  anterior); os IDs não mudam. Sintaxe nova: `@clique botoes`; `acao=retomar`, `chamar:`, `retornar[:…]`,
  `revisitar:<cena>:cena|:capitulo`, `menu:salvar_rapido|carregar_rapido`; `confirmar`. Marca `versao` 7."

### Decisões (com o motivo)

- PE25: o prelúdio PARA no alvo (o alvo entra; o de antes, não) — quem salta para o alvo passa pelas ações dele até a
  caixa, então o `onEnter` continua certo para todos; quando a própria caixa é alvo, não há prelúdio (o padrão mais
  comum do bug: `@se … @fim` colado na caixa). Rótulos já paravam a volta (a instrução `label` não é `act`); entram nos
  alvos por robustez.
- PE26: `buttonsOnly` reaproveita a chave do passo `clique` — acrescentar `botoes` a um `@clique` existente NÃO muda os
  IDs (medido no teste). Argumento desconhecido = aviso (não erro), para não quebrar roteiro com lixo calado no
  `@clique` hoje.
- PE34: `chamar` sobre o FLUXO do `ir:` (e não só o 1º slide do alvo): as ações e os `@se` entre o rótulo e a 1ª caixa
  continuam valendo; cada caminho termina em `call`.
- PE31: os rápidos ficam fora de `BUTTON_MENUS` (viram `save`/`load`, não `menu`), mas a mensagem de "menu
  desconhecido" lista os dois.
- Sem guarda de `probeFormatFeatures` para os campos novos: o formato do monorepo já os tem (S0) e um formato velho os
  recusaria na validação de saída.

### Medido (30/10/2026; máquina carregada)

- SHA-256 (`serializeDocument` do projeto e de cada seção + hash por slide; script fora do repositório), ANTES (árvore
  com o S0) × DEPOIS: **conformidade 53 slides e aceitação 1.055 slides — projeto, seções e todos os slides IGUAIS**
  (0 slide alterado: nenhuma das duas fixtures tem o padrão do PE25). Diagnósticos da conformidade: 0 novo. Aceitação
  pela CLI (`vnbobo roteiro`, as 2 gerações): 1 aviso novo, o esperado — `extras/pausa.vnr:5:1 [roteiro.voltarNaPausa]`
  (a pausa desenhada da aceitação usa `acao=voltar`); saída 0.
- `@clique botoes` no repro: `flow.tapAnywhereMenu` na página = 0 (com `@clique`: ≥ 1); mesmos IDs.
- Portão `npm run gate -- screenplay --paths <meus>`: **29 arquivos, 248 testes verdes**, typecheck e prettier ok (1ª
  rodada: `escala` e `rules-dados` estouraram TEMPO com a máquina carregada — 6,7 s e 4,4 s; sozinhos verdes; a 2ª
  rodada do portão inteira verde). CLI `f8-ac-prova` + `roteiro-fix`: 14/14 verdes.

### Testes

`test/pe25-prelude.test.ts` (6: repro, `@se` colado na caixa, `@se/@senao`, a "família" de 2 `@se` antes de uma página,
sem desvio = como antes, funções puras), `pe26-clique-botoes` (4), `pe28-retomar` (2), `pe30-revisitar-alcance` (4),
`pe31-rapido-confirmar` (4), `pe34-chamar-retornar` (5: repro com 0 erro e 0 `flow.callWithoutReturn`, `chamar`
atravessando ação e `@se`, reservas, alvo desconhecido, funções puras).

### Pedidos

- **COMP2**: estender `pauseScenes` (`build.ts`, PE28) à pausa do topo do `roteiro.json` (PE35) e escrever o texto acima
  no `docs/ROTEIRO.md` (§4, §5, §13). Nada fora de `packages/screenplay/**`.

## v0.6, rodada 2 (COMP2) — PE27, PE29, PE32, PE33, PE35 e a ROTEIRO v0.6 completa (dono do compilador; 30/10/2026) — FEITO

Desenho: `docs/CONTRATO_MUDANCAS.md`, "Depois da F8: pedidos das telas desenhadas e do jogador (PE25–PE37)" (S0).
Repros reescritos com nomes SINTÉTICOS; nada do jogo de teste no repositório. Marca: continua `"versao": 7`,
`"sintaxe": "ROTEIRO v0.6"` (a da COMP1).

### Feito

- **Partes puras** em `src/screens-config.ts` (novo; fora do barril — os testes o importam pelo caminho):
  `playerSettingsOf`, `CONFIG_PLAYER_KEYS`, `titleSceneOf`, `topPauseOf`, `chapterPauseOf`, `portraitFitOf`,
  `withPortraitSlot`, `hasCoverPortrait`, `portraitFocus` e os códigos `roteiro.jogador`, `roteiro.titulo`,
  `roteiro.pausa`.
- **PE27** — `roteiro.json > titulo` → `Project.titleSlide` = o começo da cena (a entrada da §5.3, senão o 1º slide);
  aviso `roteiro.titulo` com cena fora do projeto gerado (sem título), valor não texto (ignorado) ou cena num `story`
  (vale como escrito). `roteiro.json > jogador` → `PlayerSettings` (`idleHintMs`, `autoFitSpeech`, `minBoxOpacity`,
  `saveSlots`, `theme`, `letterboxColor`, `lastChapterEnd`, `replayUntil`): chave fora da lista = `roteiro.chave`
  (caminho `jogador.<chave>`, "quis dizer"); valor recusado pelo validador do FORMATO (o
  `runValidator(schemas.projectV, { player: { <chave>: v } })`, só os problemas daquele caminho) = aviso `roteiro.jogador` com a mensagem dele e o
  campo fica de fora. `titulo`, `jogador`, `pausa` entram em `CONFIG_TOP_KEYS`.
- **PE35** — `roteiro.json > pausa` (topo) → `NormalizedConfig.pause` e, em cada capítulo `story` SEM a chave,
  `pause` + `pauseInherited` (`data.ts`); `"pausa": null` no capítulo = nativa; `launcher` não herda. Cena fora do
  projeto gerado = aviso `roteiro.pausa` UMA vez (`build.ts`, antes dos capítulos) e nenhum `pauseSlide` (no capítulo, a
  cena desconhecida continua erro `dados.capitulo`). O `pauseScenes` do PE28 já lê `ch.pause`: a pausa do topo ganha o
  `roteiro.voltarNaPausa` sem código a mais (teste). O aviso de integridade é do formato (S0): nada no `packages/verify`.
- **PE29** — `palco*.json > retrato` (`STAGE_KEYS`; `true`/`{}` = cobrir, `{ encaixe: 'conter' }`, `false` =
  desligado, outro = aviso `dados.palco`) → `NormalizedStage.portraitFit`; `build.ts#builtinLayout` passa os layouts
  padrão por `withPortraitSlot`: `fala` e `pensamento` ganham `layout:<id>/5` ("Retrato", forma sem preenchimento,
  [52, 396, 120, 120] no palco 960 × 540) e o slot `{ role: 'portrait', object, fit }`; o texto da fala vai para
  [184, 408, 714, 100]. `AssetEntry.focus` = `portraitFocus(img)` (x = centro da arte útil, y = olhos/altura) SÓ nos
  aliases mostrados numa vaga `cover` (`coverPortraits`: a expressão da fala, senão o ícone; `[sem-retrato]` fora).
- **PE32** — `estilos.<n>.escalaLeitura: true` (`TextStyleConfig`) → `TextBody.readingScale: true` no corpo de texto
  do `@objeto texto` (`textOf`, que serve também à troca de texto por slide); nunca no `@botao`.
- **PE33** — `MenuPlacement.stack` (`extension.ts`); vitrine: atributo `pilha=topo|centro|base` em `@escolha`
  (`MENU_STACKS`; desconhecido = erro) e `menu.pilha` no `stageMenuPlacement`. `build.ts`: `top` encosta a pilha no
  alto da faixa, `bottom` no pé; `slide.choices.align` = o `stack` (só quando dito).
- **Correções miúdas da verificação da COMP1**: `BUTTON_QUICK_SLOTS`, `REVISIT_UNTIL` e `BUTTON_MENUS` consultados
  com `Object.hasOwn` (`menu:toString`, `revisitar:x:constructor` → o erro de nome desconhecido); `@clique "botoes"`
  (com aspas) diz que vai sem aspas.
- **Docs**: `docs/ROTEIRO.md` v0.6 inteira — §4 (`@clique botoes`, tabela das ações novas, `confirmar`), §4.1 (nota dos
  campos sem conferência), §5.3 ("Ações antes de uma caixa", a correção do PE25 com o repro), §9.1 (`titulo`,
  `jogador`, `pausa`, a herança da pausa no capítulo, `jogador` na conferência de chaves), §9.4 (`escalaLeitura`,
  `retrato`), §10.1/§10.3, §13 (linha v0.6 com a correção declarada do PE25). `docs/ROTEIRO_VITRINE.md` §8.3
  (`pilha=`) e o registro (vitrine v1.3).

### Decisões (com o motivo)

- `jogador` com os nomes do formato (não traduzidos): são as chaves que o FORMATO §4.4 documenta e o editor mostra; a
  mensagem do validador cita o mesmo nome. `kiosk`/`autosave`/`options` ficam fora (o gerador decide; `opcoes` já tem
  chave).
- `titulo` num `story` vale como escrito (aviso), como o `inicio`: quem escreveu pediu aquilo; a integridade também
  avisa (`title.notLauncher`). Cena desconhecida = aviso e não erro: o projeto continua válido (vale a tela nativa).
- `pausa` do topo desconhecida = aviso (não erro): é um padrão do projeto; a do capítulo continua erro (já era).
- Retrato DENTRO da caixa, à esquerda (o padrão das VN), em vez de sobre ela: não cobre o nome nem o palco; o texto
  encolhe 122 pt de largura só com a chave. A vaga é uma FORMA sem preenchimento (o resolvedor troca por imagem e
  aplica o `crop` — o mesmo caminho de um layout próprio).
- O foco vai só nos retratos `cover`: em `contain` ele não muda nada, e os outros assets ficam com os bytes de antes.
- `pilha` é da vitrine (como `posicao=`/`faixa=`), pelo mesmo gancho `placeMenu`; o `centro` explícito grava
  `align: 'center'` (o que foi escrito).

### Medido (30/10/2026; máquina carregada)

- SHA-256 (`serializeDocument` do projeto e de cada seção, hash por slide, travas e diagnósticos; script fora do
  repositório, `local/.cache/f8h/comp2/hash.ts`) — árvore da COMP1 × árvore final: **conformidade 53 slides,
  aceitação 1.055, escala 10.366 e 3 roteiros sintéticos sem nada novo — TUDO IGUAL, inclusive os diagnósticos**.
- PE35 (roteiro sintético de 3 `story` + 1 `launcher` com a pausa no topo): 3 capítulos com o mesmo `pauseSlide`,
  launcher sem; avisos "slide de pausa … está em outro capítulo": integridade de HEAD **3** × atual **0**.
- PE29: proporção visível do retrato resolvido = a da vaga com erro < 1 % em `cobrir` e `conter` (`resolveSlide` com o
  projeto como contexto); `cobrir` 800 × 1000 numa vaga quadrada: `crop` t = 0, b = 0,2 (o rosto em 0,28 fica dentro).
- Portão `npm run gate -- screenplay --paths <meus 14 arquivos>`: **34 arquivos, 269 testes verdes**, typecheck (2
  configurações) e prettier ok. CLI (`f8-ac-prova`, `roteiro-fix`, `-gerar`, `-estrutura`, `-inicio`, `-ao-terminar`,
  `-integrar`, `-publicar-patches`): **8 arquivos, 51 testes verdes**.

### Testes

`test/pe27-titulo-jogador.test.ts` (4: repro com titleSlide e player; `story`/desconhecida/inválida; chave e valor
inválidos com as mensagens; sem as chaves = os mesmos bytes), `pe29-retrato-encaixe` (6: vagas cover em fala/pensamento
e não na narração; focus só nos retratos; `resolveSlide` com crop e proporção ±1 % em cobrir/conter e `[sem-retrato]`
escondido; recorte nos olhos; sem chave/false = mesmos bytes; inválido = aviso), `pe32-escala-leitura` (2),
`pe33-pilha` (5: topo com a faixa do núcleo e `faixa=0%,46%`; base/centro; `menu.pilha` e a linha vencendo; erro;
sem pilha = centrada sem `align`), `pe35-pausa-topo` (4: repro com 0 aviso de pausa no `verifyProject` e o
`voltarNaPausa`; própria vence e `null` = nativa; desconhecida = 1 aviso; sem chave = como antes).

### Pedidos

- Nenhum. (O CLI não precisa mudar: o `roteiro.json`/`palco*.json` chegam inteiros ao compilador.)

### Correção final da verificação da COMP2 (30/10/2026)

- **Portão literal** (`npm run gate -- screenplay`, sem `--paths`): o prettier reprovava 2 linhas de continuação
  deste CONTRACT.md que começavam com crase (uma da COMP1, uma da COMP2); reescritas à mão (só as 2), sem formatar o
  arquivo inteiro.
- **PE35, teste**: a asserção "0 aviso de pausa" usava só o `verifyProject`, que NÃO roda a integridade do formato (o
  aviso "slide de pausa … está em outro capítulo" mora lá) — passava também com a integridade de HEAD. Agora
  `pauseIssues` junta `checkProjectIntegrity` + `verifyProject`, e há a contraprova (pausa no topo = cena de um
  `story` → 2 avisos "outro capítulo"). Correção da evidência: o 3 → 0 é da integridade, não do `verifyProject`.
- **PE29**: chave desconhecida dentro de `retrato` (ex. `{ "encaixar": "conter" }`) dava COBRIR calado; agora aviso
  `dados.palco` com "quis dizer \"encaixe\"?" (`suggestKey`; `_comentário` calado) e segue cobrindo (objeto sem
  `encaixe` = cobrir, documentado na §9.4).
- **PE33 `menu.pilha`** e **PE32 `escalaLeitura`** com valor inválido: mantidos ignorados sem aviso (o padrão dos
  outros campos de `menu` e dos estilos, que não têm checagem de valor); documentado no ROTEIRO_VITRINE §8.3 e no
  ROTEIRO §9.4 ("só o booleano `true` liga"). Nenhum byte de projeto muda.

## v0.7 (COMP) — PE38, PE39 e a sintaxe do PE40/PE41 (dono do compilador; 30/10/2026) — FEITO

Desenho: `docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção da v0.6 (PE38–PE42)" (S0). Repros reescritos com nomes
SINTÉTICOS; nada do jogo de teste no repositório. Marca: `"versao": 8`, `"sintaxe": "ROTEIRO v0.7"` (`constants.ts`).

### Feito

- **PE40 (roteiro)** — `roteiro.json > capitulos[].gravar` (`true`/`false`) → `Chapter.saveable`
  (`config-keys.ts#saveableOf`, `data.ts` → `NormalizedChapter.saveable`, `build.ts` no capítulo). `gravar` entra em
  `CONFIG_CHAPTER_KEYS`. Não booleano = aviso `roteiro.chave` com o caminho (ex.: "capitulos.m.gravar: precisa ser
  true ou false") e nada no projeto; ausente/`null` = nada (vale a regra do formato, `isChapterSaveable`).
- **PE38** — atributo nomeado `confirmar=novo_jogo|titulo|capitulos` em QUALQUER `@botao` (`CORE_ATTRIBUTES.botao`;
  `button-actions.ts#BUTTON_CONFIRM_KINDS`/`parseConfirmKind`; `StageItem.confirmKind`) → `on.confirm`
  `'newGame'|'title'|'chapters'` (`Interactions.confirm`, depois de `click`); com ele a ação fica SEM o `confirm: true`
  (o `withConfirm` do PE31 é pulado). Valor desconhecido (inclusive `toString`…) = erro `roteiro.botao` com o "quis
  dizer" (`suggestKey`); o `confirmar` posicional junto = aviso `roteiro.botao` e vale o `=`. Posicional sozinho: igual
  à v0.6.
- **PE39 (correção declarada)** — `ids.ts#inheritOrphanSteps` (+ `stepKeyLabel`): depois da busca exata no
  travamento, os passos sem chave herdam o ID das chaves ÓRFÃS (travadas, não usadas nesta geração e com o ID livre)
  do MESMO rótulo, 1:1 na ordem, só com contagens iguais por rótulo. O travamento grava a chave nova com o ID herdado;
  nenhum redirect (o ID continua em uso). Nota `roteiro.idHerdado` por passo herdado. `build.ts`: a busca exata vira
  `Object.hasOwn` e o laço de passos ganha a pré-passagem (a ordem de `passos` no travamento não muda).
- **PE41 (roteiro)** — `replaying()` vem do formato (`GAME_FUNCTIONS`, contexto `game`): `@se replaying()` e
  `se !replaying()` compilam sem aviso — nenhum código no compilador (teste).
- **Docs** — `docs/ROTEIRO.md` v0.7: §4 (`@botao … [confirmar=<tipo>]` e o parágrafo do PE38), §7 (`replaying()`), §8
  (a herança dos passos), §9.1 (`gravar` na linha `capitulos` e linha própria), §13 (linha v0.7 com a correção
  declarada do PE39).

### Decisões (com o motivo)

- PE39 por RÓTULO e contagem igual (o desenho do S0) em vez de casar por objetos: a chave só guarda rótulo +
  assinatura + ordinal; com contagens iguais a troca é 1:1 sem ambiguidade; um passo que vira dois não herda (como as
  caixas num trecho de tamanhos diferentes). Limite conhecido: num rótulo com DOIS passos da mesma assinatura, mudar o
  1º desloca os ordinais — o 2º casa a chave exata do antigo 1º (comportamento da v0.6, intocado) e o 1º herda a órfã
  (o antigo 2º): os dois IDs trocam de lugar. Raro (telas têm um passo por rótulo) e nenhum ID some.
- A órfã precisa ter o ID LIVRE (não dado a nenhuma caixa nem passo exato nesta cena): nunca dois slides com o mesmo ID.
- PE38 no OBJETO (desenho do S0): `confirmar=` com a ação que já confirmava (`menu:titulo confirmar=titulo`) grava só
  `on.confirm` — uma pergunta só, a do toque.
- `gravar` inválido = `roteiro.chave` (o código pedido no aceite), não um código novo.

### Medido (30/10/2026; máquina carregada)

- SHA-256 (`serializeDocument` do projeto e de cada seção, hash por slide, das travas e dos diagnósticos; script fora
  do repositório, `local/.cache/f8i/comp/hash.ts`), árvore v0.6 (o S0 + o código novo sem ligar) × v0.7 ligada, cada
  roteiro gerado SEM travamento e de novo COM o próprio travamento: **conformidade 53 slides, aceitação 1.055, escala
  10.366 e 3 roteiros sintéticos — TUDO IGUAL** (projeto, seções, slides, travas e diagnósticos), nas 12 gerações.
- Repro PE39: `@espera` → `@clique botoes` → `+ @objeto texto` nas 3 páginas: os 3 IDs iguais nas 3 versões,
  redirects 0 → 0, 3 notas `roteiro.idHerdado`, objetos antigos com o MESMO ID e 3 novos; regenerar a v3 com o próprio
  travamento = travamento igual e 0 nota. 2 passos novos com 1 órfã: nenhum herda (ID novo + redirect, como antes).
- Repro PE38 (`ir:aviso#inicio confirmar=novo_jogo se hasSave()`): `on.confirm: 'newGame'`, 0 aviso `roteiro.botao`,
  0 erro de formato. PE40: `gravar` true/false → `saveable`; sem a chave, `null` ou inválido = os mesmos bytes.
- Portão `npm run gate -- screenplay --paths <meus 13 arquivos + este CONTRACT.md>`: **38 arquivos, 281 testes
  verdes**, typecheck (2 configurações) e prettier ok. O `docs/ROTEIRO.md` fica FORA do `--paths`: ele já não passava
  no prettier em HEAD (tabelas sem alinhamento, desde a v0) e a regra é não formatar `.md` inteiro. CLI (`f8-ac-prova`,
  `roteiro-fix`, `-gerar`, `-estrutura`, `-inicio`, `-ao-terminar`, `-integrar`, `-publicar-patches`): **8 arquivos,
  51 testes verdes**.

### Testes

`test/pe38-confirmar-tipo.test.ts` (4: repro; os 3 tipos com a ação que já confirmava; desconhecido com o quis-dizer e
`toString`, posicional + `=`; posicional sozinho igual), `pe39-ids-passo` (3: repro com a regeneração estável; 2 × 1
sem herança; funções puras), `pe40-gravar` (3: true/false com `isChapterSaveable`; sem chave/`null` = mesmos bytes;
inválido = aviso), `pe41-replaying` (1).

### Pedidos

- Nenhum. (A CLI não muda: o `roteiro.json` chega inteiro ao compilador; a marca pega a versão de `constants.ts`.)
