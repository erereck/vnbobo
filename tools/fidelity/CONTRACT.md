# @vnbobo/fidelity — contrato

**Responsabilidade (DECISOES #19):** CHECAGEM DE SANIDADE de cada slide importado — não meta de pixel.
Os jogos recriados não precisam ficar 1:1 com o PowerPoint; a régua é "a mesma animação no mesmo
objeto, no mesmo momento, e a mesma finalidade". A ferramenta acha, sozinha, slides com:

| Categoria                    | O que é                                                            | Camadas que acham                                                                                        |
| ---------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| (a) `objeto`                 | objeto faltando ou sobrando                                        | importação (XML original × projeto), render (projeto × DOM montado)                                      |
| (b) `geometria`              | posição/tamanho grosseiramente errados                             | importação, render                                                                                       |
| (c) `animacao` / `transicao` | animação ou transição trocada, em outro objeto ou outro momento    | importação; runtime (timeline EXECUTADA pelo player × efeitos importados); transições observadas no Edge |
| (d) `texto`                  | texto cortado ou transbordando                                     | render (letras medidas no DOM)                                                                           |
| (e) `erro`                   | erro de console, asset faltando, slide que não monta, erro do jogo | player                                                                                                   |
| `pixel`                      | só ORDENA suspeitos e dá evidência (nunca vira erro sozinho)       | pixel (render do PowerPoint, 640×360)                                                                    |

**Dono:** T12 FIDELITY — `tools/fidelity/**` e `packages/cli/src/commands/fidelity.ts` (testes do comando
em `tools/fidelity/test/cli.test.ts`).

**Estado (onda 2, 13/10/2026): FEITO.** Roda nos 3 jogos inteiros (todos os slides), relatório HTML
offline com os piores primeiro e filtros, `fidelity.json` (`FidelitySummary`) e as conferências das
"Entradas da onda 2" no nível da DECISOES #19 (abaixo). Números em "Medido".

## Como rodar

```bash
npm run vnbobo -- fidelity <projeto> [--chapter ep3] [--slides 1-40,45|<id>] [--mode static|end] [--build]
```

- Sem `--build`: a PRÉVIA da CLI (`startPreviewServer`, dados ao vivo da pasta do projeto) com o player
  CONSTRUÍDO (`resolvePlayerDist`: `packages/player/dist` em dia ou o bundle em `local/.cache/player`).
  Com `--build`: `buildSite` + `serveStatic` (o site que vai ser publicado).
- Opções (T13, Pedido 3): `--concurrency <n>` (páginas do Edge, padrão 4), `--no-cache` (captura tudo de novo),
  `--no-transitions`; as variáveis `VNBOBO_FIDELITY_CONCURRENCY`, `VNBOBO_FIDELITY_NO_CACHE=1` e
  `VNBOBO_FIDELITY_TRANSITIONS=0` continuam valendo como padrão.
- Entradas pelo catálogo (`catalogGameOf` + `sources[].renders`): renders `local/renders/<chave>/sNNNN.png`
  e o XML original já extraído `local/extract/<chave>/raw/` (nunca o `.pptm`); relatório de importação
  `import/report.json` (removidos COM aviso não viram "faltando").
- Saídas em `local/fidelity/<projeto>/`: `index.html` (offline, `file://`), `sanity.json` (achados,
  formato `novelo-sanity/1`), `fidelity.json` (`FidelitySummary`, lido pelo `vnbobo report`), `shots/`
  (capturas WebP), `diffs/` (máscara 160×90), `features/` (recortes nosso × PowerPoint), `cache/`. E
  `local/fidelity/index.html` com todos os projetos.

## API (`src/index.ts`)

- `runFidelity(opts)` → `{ summary: FidelitySummary, slides: SlideFidelity[], htmlReport, sanity: SanityReport }`.
  Opções do PLANO (`projectId`, `baseUrl`, `rendersByChapter`, `outDir`, `slides?`, `mode?`, `threshold?`,
  `concurrency?`, `log?`) + aditivas: `project`/`sections` ou `projectDir`, `xmlByChapter`, `importReport`,
  `cacheDir`, `noCache`, `transitions`, `now`.
- `renderFidelityHtml(run)` (= `renderSanityHtml(run.sanity)`), `compareImages` (métrica oficial),
  `compareLow`/`regionDiff`/`bandDiff`/`diffBlobs`/`regionColor` (pixels tolerantes), `renderFileName`.
- Peças testáveis: `expectSlide` (o que o slide importado promete), `parseSlideXml`/`openXmlDump`
  (leitura independente do OOXML), `compareWithXml` (camada de importação), `analyzeSlide` (render,
  texto, runtime, player, pixel), `classifyFrames`/`auditTransitions` (transições no Edge),
  `checkFeatures` (conferências da onda 2), `SANITY_CODES` (catálogo dos achados), `SANITY_CONFIG` (limiares).

## Como funciona

1. **Expectativas** (`expect.ts`, sem navegador): objetos com a caixa no palco (`worldBounds`), oculto,
   `visibleWhen`, câmera 3D que projeta, caixa pintada; efeitos com janela (início/fim pelo
   `iterationUnits`/duração natural), instante de aparecer/sumir, CANAIS que a animação deve mexer
   (aparecer, mover, escalar, girar, esmaecer, recortar), caminho de movimento; transição esperada.
2. **Importação** (`ooxml.ts` + `structural.ts`): o XML original é lido DE NOVO (só o analisador XML é
   compartilhado com o importador) — formas com a caixa pela convenção de grupos (FORMATO §2.2),
   efeitos (classe, preset, subtipo, alvo, grupo, gatilho, atraso absoluto, assinatura dos
   comportamentos) e transição — e comparado com o projeto. O que o importador removeu COM aviso não
   conta (nada é descartado em silêncio).
3. **Captura no Edge** (`capture.ts` + `page.ts`; `playwright-core`, `channel: 'msedge'`, NUNCA baixar
   navegador): páginas reaproveitadas (`__vnbobo.still(id)`), viewport 640×360 escala 1, GIF/WebP
   animado congelado no 1º quadro (ImageDecoder), captura só do slide, e duas sondas:
   - **repouso** (`pageStaticProbe`): cada objeto montado — desenhado de fato (visibilidade computada,
     `content-visibility` na cadeia, opacidade acumulada), caixa no DOM (pt), `visibleWhen` avaliado,
     imagens carregadas, letras do texto (retângulos dos nós de texto) × caixa, fonte computada,
     fontes que falharam, objetos no DOM sem objeto na visão;
   - **timeline executada** (`pageTimelineProbe`): a timeline COMPILADA pelo runtime do player, amostrada
     pelo `applySample` dele numa grade de tempos (todos os grupos disparados em sequência, inclusive
     `click` e interativos; repetição infinita: uma volta inteira) e lida do DOM a cada instante
     (visível, opacidade, centro, tamanho, rotação, escala, recorte, partes de texto visíveis).
     Objetos ocultos no início são revelados pelo MUNDO (`visible: true` + `setVisible`), como a ação
     do jogo faria, para sondar os efeitos deles.
   - console, pedidos que falharam e `__vnbobo.errors()` enquanto o slide está na tela.
4. **Pixels** (`pixels.ts`, só ordenam): métrica oficial (pixelmatch 640×360, `threshold` 0,1 — a mesma da
   F0) e a tolerante (160×90, limiar 0,2), cuja máscara atribui diferença a objetos/faixas.
5. **Análise** (`analyze.ts`, pura, refeita a cada execução a partir do cache — recalibrar limiar não
   recaptura) e **transições** (`transitions.ts`: para cada tipo+direção+via preto, 2 pares reais;
   o jogo começa no anterior com `?slide=`, chega pelo auto-avanço ou `goto`, e cada quadro das
   camadas do palco é gravado: desenho, duração e SENTIDO do movimento).
6. **Conferências da onda 2** (`features.ts`) e **saídas** (`report.ts`: HTML autocontido).

## Testes no portão

`e2e-fixture.test.ts` e `real-faults.test.ts` (abrem o Edge) formam o projeto `fidelity-e2e` (`vitest.e2e.config.ts`,
T13): no portão global rodam por último, um arquivo por vez; `npm run gate -- fidelity` roda os dois projetos.

## Regras

- Severidade: `erro` = finalidade quebrada (objeto faltando/sobrando, caixa longe, animação que não
  acontece/termina errada, texto cortado ou por cima de outro texto, asset/console); `aviso` = visível
  mas com a finalidade de pé (animação com canal trocado, outro momento, texto saindo de um balão
  PINTADO); `info` = contexto (lógica do jogo esconde, aproximação conhecida da #19, pixel).
- Texto: a referência é a caixa do OBJETO; letras medidas pelos retângulos dos nós de texto (sem a
  entrelinha). Caixa sem preenchimento nem contorno: transbordo é `info` (ninguém vê a borda), salvo
  ≥ 2 linhas (`aviso`) ou corte/sobreposição (`erro`). A faixa "igual ao PowerPoint" (comparação
  tolerante) só anota — ela é cega para traço fino de letra.
- Geometria: importação = centro a mais de 6 pt ou tamanho > 12 % e > 4 pt; render = 1,5 pt (o DOM
  tem de bater com o formato). Câmera 3D que projeta (≠ `orthographicFront` sem rotação) fica fora
  das medidas de caixa/texto.
- Animação: "mesma animação" = os canais que o efeito importado mexe foram executados; "mesmo
  momento" = aparecer/sumir dentro de 60 ms + 1,5 passo da amostragem; estado final conferido na
  1ª amostra depois do fim (antes do próximo efeito no mesmo objeto).
- Transições: desenho, duração (±20 % ou 120 ms) e sentido do movimento; nas aproximadas da #19
  (`cover`/`pull`/`split`/`zoom`/`circle`/`other`) o sentido é só nota.
- Cache por slide (`cache/<slide>.json.gz`): chave = versão da sonda + `index.html` servido (bundles com
  hash) + manifesto de assets + palco/fontes/variáveis + slide (JSON) + modo + limiares de pixel + render.
- Dados reais só em `local/`; fixtures dos testes sintéticas (CLAUDE.md).

## Medido (13/10/2026, Edge 155, preview da CLI, 4 páginas; máquina compartilhada com outros agentes)

**Todos os slides dos 3 jogos** (sonda v9, `local/fidelity/<id>/`):

| Jogo / capítulo | Slides | Efeitos visuais sondados | erro | aviso | info | Diferença média (oficial / tolerante) | Captura a frio           |
| --------------- | ------ | ------------------------ | ---- | ----- | ---- | ------------------------------------- | ------------------------ |
| SUB menu        | 5      | 49/49                    | 0    | 0     | 0    | 3,44 % / 1,94 %                       |                          |
| SUB ep1         | 1 071  | 1 107/1 107              | 0    | 1     | 194  | 4,15 % / 0,81 %                       |                          |
| SUB ep2         | 1 125  | 1 056/1 056              | 1    | 0     | 77   | 3,47 % / 0,38 %                       |                          |
| SUB ep3         | 272    | 189/189                  | 1    | 2     | 11   | 3,15 % / 0,51 %                       | 191,8 s (+22 transições) |
| **SUB inteiro** | 2 473  | 2 401/2 401              | 2    | 3     | 282  | 3,73 %                                | 898 s                    |
| Salve a Pátria  | 820    | 1 718/1 718              | 0    | 0     | 17   | 4,77 % / 0,60 %                       | 307 s                    |
| JANTAR          | 1 042  | 65/65                    | 1    | 6     | 17   | 3,22 % / 0,51 %                       | 431 s                    |

- **Critério do PLANO (ep3 < 5 min; relatório offline; média registrada): cumprido.** ep3 a frio
  191,8 s (272 slides a ~360 ms/slide com 4 páginas + 22 transições observadas; 3 min 15 s com a subida da
  prévia); com cache, o ep3 refaz a análise em 5,3 s e o SUB inteiro em 49 s.
- **Animação:** 0 efeitos com animação trocada, em outro objeto ou outro momento nos 4 335 slides
  (4 184 efeitos com alvo visual, todos sondados — inclusive os de objetos ocultos no início, revelados
  pelo mundo); 1 `anim.approx` (info: parte de efeito sem suporte). **Transições:** 47 amostras (22 SUB,
  11 Salve, 14 JANTAR) — desenho, duração e sentido iguais ao esperado em todas.
- **Objetos/geometria:** 0 faltando, sobrando ou fora do lugar (importação e render). `import.hidden` (info)
  = objeto que o perfil oculta e o PowerPoint mostra (97 SUB, 5 Salve), todos da lógica do jogo.
- **Texto (os únicos erro/aviso):** ver "Achados para os donos". **Console/rede/erros do jogo:** 0.
- Tempo por slide (SUB, mediana / p95): montar 152 / 874 ms, sonda de repouso 24 / 105 ms, timeline
  37 / 334 ms.
- **Sensibilidade, falhas INJETADAS no ep3 real** (`real-faults.test.ts`, 1 por slide, + 6 controles):
  todas viraram o achado certo (erro/aviso), no objeto certo; os 6 controles, nada.

  | Falha                                          | Achado                                                                    |
  | ---------------------------------------------- | ------------------------------------------------------------------------- |
  | site: objeto movido 80 pt                      | `render.geometry` (erro)                                                  |
  | site: objeto oculto                            | `render.objectMissing` (erro)                                             |
  | site: objeto a mais                            | `render.objectExtra` (erro)                                               |
  | site: voar trocado por esmaecer                | `anim.channels` (aviso: "devia mover; executou aparecer/sumir, esmaecer") |
  | site: entrada 2,5 s atrasada                   | `anim.endState` + `anim.notExecuted` (erro), `anim.timing` (aviso)        |
  | site: texto 3× maior                           | `text.cut` (erro)                                                         |
  | site: texto longo 2× maior (sem sair do slide) | `text.overflow` (aviso: cobre outro desenho)                              |
  | site: imagem faltando (404)                    | `render.imageBroken` + `player.request` + `player.console` (erro)         |
  | site: esmaecer trocado por empurrar            | transição observada `push` × `fade` (`ok: false`); controle `fade` igual  |
  | projeto: objeto sumido                         | `import.objectMissing` + `render.objectExtra` (erro)                      |
  | projeto: objeto movido                         | `import.geometry` + `render.geometry` (erro)                              |
  | projeto: entrada vira saída                    | `import.effectKind` + `anim.endState` (erro)                              |
  | projeto: efeito 1,5 s depois                   | `import.effectTiming` (aviso), `anim.startState`/`anim.notExecuted`       |
  | projeto: efeito em outro objeto                | `import.effectTarget` (erro) + runtime                                    |
  | projeto: efeito sumido                         | `import.effectMissing` (erro)                                             |
  | projeto: transição trocada                     | `import.transition` (erro)                                                |

- Fixture `minimal` no Edge pela prévia: 4 slides, 0 erro/aviso, typewriter sondado; projeto mutado ×
  site servido → `render.geometry`, `render.objectExtra` (×2), `anim.*`.

### Achados para os donos (DECISOES #19: legibilidade, não pixel)

- **T08/T03 (texto, fonte substituta):** ep3 s2761 (pos. 157) e s2779 (pos. 173) — Agency FB → Saira
  Condensed quebra "… .ppsx" em 2 linhas e cai sobre o nome de baixo (erro em s2761); ep2 s2585 (pos. 1079) — texto em árabe (Comic Sans → Comic Relief + fonte de reserva) ocupa 1,7 linha a mais e cobre a
  caixa de cima (erro).
- **Herdados do original (para o Erick decidir):** JANTAR s1515–s1520 (pos. 755–760, números saindo do
  selo; a mesma medida nos 6) e s1668 (pos. 907, título cortado no topo) — conferidos lado a lado s1516 e
  s1668: o PowerPoint desenha igual (fonte sem substituta de métrica compatível, então a ferramenta não
  rebaixa sozinha); ep1 s1293 (pos. 1023, texto "glitch" de propósito; rebaixado a aviso).
- **T06 (duotom):** uma família do ep2 (s1755–s1761, s1772–s1774, s1800–s1803, objeto 13) sai menos laranja
  que no PowerPoint: média (151, 121, 110) × (152, 103, 77), Δ 22. O resto do duotom dos 2 jogos fica
  dentro (SUB 100/115, JANTAR 50/50). Mesma finalidade (#19), sem bloqueio.
- **T10 (transição aproximada):** `split dir="in"` (ep1 s1266) abre do centro como o `out`. Aproximada pela
  #19; nota no relatório.

## Conferências da onda 2 (PLANO_F0 §3, "Entradas da onda 2" — T12), nível DECISOES #19

Calculadas a cada execução (`features.ts`, seção "Conferências da onda 2" do relatório, com recortes
nosso × PowerPoint em `features/`). Renders do PowerPoint só em repouso: o MEIO de uma animação do
original não é observável; onde a régua depende dele, o veredito diz.

| Item                                              | Ocorrências                               | Medida                                                                                                                                                                                                                                                                                                                                        | Veredito                                                         |
| ------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `wipe` de entrada (lado nomeado aparece primeiro) | 33 SUB                                    | `wipe(left)` 32/32 e `wipe(down)` 1/1 (dentro do Bounce) revelam a partir do lado nomeado; `wipe(up)`/`wipe(right)`: 0 nos jogos. Evidência do lado do PowerPoint nos dados: o subtipo do preset é o lado de onde o efeito parte (Voar: 61/61, 68/68, 196/196, 243/243 no SUB) e o Wipe "da esquerda" (subtipo 8) é gravado como `wipe(left)` | **confirmado** (cima/baixo por analogia)                         |
| `wipe` de saída (lado nomeado some primeiro)      | 1 SUB                                     | só no Bounce de saída: `wipe(down)` some por baixo, 1/1                                                                                                                                                                                                                                                                                       | **confirmado**                                                   |
| Bounce (entrada e saída)                          | ep2 s2366, s2399                          | 3 quiques decrescentes (176 → 55 → 19 pt, razão ~1/3 como as fórmulas), anda 240 pt (¼ do slide), achata em cada pouso; entrada termina a 0 pt do lugar; saída afunda com a borda de baixo visível parada (variação 3,9 pt) e some                                                                                                            | **confirmado**                                                   |
| Objeto com dois caminhos encadeados               | 5 (ep2 s1585/13 + 4 do launcher/ep1)      | no dado o 2º caminho começa no fim do 1º (0 pt); executado: emenda sem salto (0–0,6 pt) e fim no fim do último caminho (erro 0–0,2 pt)                                                                                                                                                                                                        | **confirmado**                                                   |
| Morph, caso (c) (grupo casa pelo conteúdo)        | 56 slides SUB                             | Morph observado no Edge 2/2 igual; destino em repouso × PowerPoint 0 % (mediana tolerante). O par intermediário de grupos não é observável sem vídeo                                                                                                                                                                                          | **aproximado** (mesma finalidade; (c) fica)                      |
| Duotom                                            | SUB 115, JANTAR 50                        | cor média da região: SUB 100/115 dentro (Δ ≤ 18), JANTAR 50/50; fora: uma família do ep2 (ver Achados)                                                                                                                                                                                                                                        | **aproximado** (SUB) / **confirmado** (JANTAR)                   |
| Contornos compostos `dbl`/`thinThick`/`tri`       | 0 nos 3 jogos                             | só `thickThin` existe: 41/41 molduras (girada, região inteira) com Δcor ≤ 1,7                                                                                                                                                                                                                                                                 | **sem ocorrência** (dbl/thinThick/tri); thickThin **confirmado** |
| Contorno de imagem por fora (F1)                  | SUB 10, JANTAR 13                         | faixa da borda: 10/10 e 13/13 dentro (meia largura de deslocamento não muda a finalidade)                                                                                                                                                                                                                                                     | **confirmado** no nível #19; o ajuste fino segue F1              |
| Caixa do texto com textura (título do launcher)   | 9 SUB (3 em slides de pausa, descartados) | 6/6: cor média dentro das letras Δ ≤ 7,4 (textura no mesmo lugar); o traço muda com a fonte substituta                                                                                                                                                                                                                                        | **confirmado**                                                   |
| Câmera 3D (`scene3d`)                             | SUB 1 041, Salve 43                       | projeção conferida em 206/206 (SUB) e 40/40 (Salve) regiões; descartadas 648+3 com extrusão/bisel própria e 103 por vizinho com extrusão (aproximação conhecida `effect.3d`), 84 sob objeto que a lógica esconde; `orthographicFront` sem rotação (identidade) fora                                                                           | **confirmado** (a câmera); extrusão/bisel seguem aproximados     |
| GIF/WebP animado congelado no `?still=`           | SUB 3, JANTAR 16                          | todos congelados no 1º quadro (0 falhas); 3 capturas do mesmo slide em instantes diferentes: 0 pixel diferente (ep3 s2742, ep1 s621, JANTAR s807, s1205)                                                                                                                                                                                      | **confirmado** na ferramenta (o player ainda não: Pedido 2)      |
| Sentido das transições (`dir` = movimento)        | SUB 10, Salve 2, JANTAR 4                 | push d/u/l/r e wipe r/l: executado = esperado em todas; `split in` executado como `out`                                                                                                                                                                                                                                                       | **confirmado** (push/wipe); split aproximado                     |

## Testes (`npm run gate -- fidelity --paths tools/fidelity packages/cli/src/commands/fidelity.ts`)

- `structural.test.ts` (sintético): leitura do OOXML (grupo com `chOff/chExt`, oculto, efeito,
  transição), cada achado da camada de importação, removido COM aviso não conta, expectativas
  (canais, janela, caminho), cópias de referências do runtime iguais (`effectNaturalDuration`,
  `fallbackTransitionMs`).
- `analyze.test.ts` (sondas sintéticas): render (não desenhado, desenhado sem dever, fora do lugar,
  não montado, sobrando, imagem quebrada, `visibleWhen`), texto (aviso/erro/corte/fonte), runtime
  (esmaecer certo, trocado por mover, nunca aparece, já visível, outro momento, voar, caminho curto,
  salto, timeline não sondada), player, ordenação, transições (empurrar para cima, wipe, via preto,
  morph, flash, corte, sentido esperado).
- `fidelity.test.ts`: métrica oficial, máscara tolerante/faixa/cor, cache, HTML offline (escape do
  `</script>`, sem recurso externo, todos os códigos), conferências com traços sintéticos (wipe,
  caminhos encadeados, duotom com imagens geradas).
- `cli.test.ts`: `--slides`/`--chapter`, entradas do catálogo, resumo no terminal, índice dos projetos.
- `e2e-fixture.test.ts` (Edge; pulado sem ele): o comando inteiro na fixture `minimal` servida pela
  prévia (4 slides, 0 erro/aviso, `fidelity.json` válido no `ImportReport`, 2ª execução 100 % cache) e
  4 falhas (projeto mutado × site servido) detectadas.
- `real-faults.test.ts` (só com `local/`): 14 falhas injetadas no ep3 real + transição trocada + 6
  controles (ver "Medido").

## Desvios

- `src/index.ts` (barril) é editado pela T12: o pacote inteiro é da T12 na matriz.
- A sonda da timeline usa membros INTERNOS do jogo (`stillRun`, `prepareTimeline`, `applySample`,
  `evalBool`, `view`): `window.__vnbobo` não expõe amostragem (Pedido 1). Se o T10 renomear, a sonda
  devolve `ok: false` e cada slide com efeito ganha `anim.probe` (não passa em silêncio).
- `naturalDurationMs` e `FALLBACK_TRANSITION_MS` são CÓPIAS do runtime (o barril dele traz DOM e a CLI
  checa esta ferramenta sem a lib DOM); um teste confere as duas (Pedido 4).
- `fidelity.json` continua com a métrica oficial da F0 (`diff` 640×360); os achados vão em `sanity.json`.
- Execução com `--chapter`/`--slides` grava `fidelity.parcial.json`/`sanity.parcial.json`/`index.parcial.html`
  (mesmas capturas e cache): o relatório completo e o `fidelity.json` do `vnbobo report` não são sobrescritos.

## Pendências

- Meio das animações e das transições do PowerPoint: sem vídeo do original, só o repouso é comparável
  com o PowerPoint; o resto é conferido contra as fórmulas do XML executadas pelo runtime.
- Texto: a medida é do layout (caixa de letra); glifo decorativo que sai da caixa de letra não aparece.

## Pedidos

**Decisões da T13 (13/10/2026; `docs/CONTRATO_MUDANCAS.md`, "Pedidos da onda 2"):** 1 e 2 **ADIADOS para a F1**
(a sonda funciona e um nome trocado vira `anim.probe`, não passa em silêncio); 3 **ACEITO** (`fidelity
--concurrency <n> --no-cache --no-transitions`; as variáveis continuam como padrão); 4 **ACEITO**
(`@vnbobo/runtime/core` existe — a troca das cópias conferidas por teste fica com o T12); 5 **ACEITO**
(`@vnbobo/importer` declarado); 6 **ACEITO** (VERIFICACAO §3, ARQUITETURA §1); 7 informativo; 8 **FEITO**
(`vnbobo fidelity` completo dos 3 jogos, números na VERIFICACAO §3 e em `local/F0_STATUS.md`). Portão global: o
teste de ponta a ponta com a fixture ganhou 300 s e o `afterAll` 60 s (estourava só com os 82 arquivos em
paralelo).

**Rodada completa da T13 (13/10/2026, depois da correção do `satMod` no importador e da reimportação):** mesmos
achados (SUB 2/3/282, Salve 0/0/17, JANTAR 1/6/17; 47 transições observadas, 0 diferentes); diferença média SUB
**3,25 %** (era 3,73 %: os 81 slides com duotom 18,8 % → 4,0 %, os outros 2.392 iguais), Salve 4,77 %, JANTAR 3,22 %
(21 slides com duotom 4,46 % → 4,25 %); conferência do duotom: 115/115 no SUB, 50/50 no JANTAR. Tempo a frio: SUB
979 s, Salve 365 s, JANTAR 448 s.

1. **T10 (`window.__vnbobo`):** gancho PÚBLICO de amostragem da timeline do slide montado no `?still=`
   (ex. `timeline(): { groups: {key, end, trigger}[] }` e `sample(t, opts?: { reveal?: ObjectId[] })`), para a
   sonda não depender de `stillRun`/`prepareTimeline`/`applySample`/`evalBool` (privados do `GameRuntime`).
2. **T10:** congelar GIF/WebP animado no 1º quadro no `?still=` (hoje a ferramenta congela com
   `ImageDecoder`; fora dela a captura de um GIF depende do instante).
3. **Arquiteto (`cli/src/index.ts`):** opções `fidelity --concurrency <n>`, `--no-cache`, `--no-transitions`
   (hoje `VNBOBO_FIDELITY_CONCURRENCY`, `VNBOBO_FIDELITY_NO_CACHE=1`, `VNBOBO_FIDELITY_TRANSITIONS=0`) e o
   `usage` citando-as.
4. **Arquiteto:** subcaminho puro `@vnbobo/runtime/core` (sem DOM) para a ferramenta usar
   `effectNaturalDuration` e `RUNTIME_CONFIG` direto (hoje cópias conferidas por teste).
5. **Arquiteto (`tools/fidelity/package.json` + lockfile):** declarar `@vnbobo/importer` (o `ooxml.ts` usa
   `parseXml`) — hoje resolvido pelo link do workspace. Não mexi no `package.json` (sem `npm install`).
6. **Arquiteto (docs):** VERIFICACAO §3 e ARQUITETURA (linhas "pixel a pixel"/"comparação com os renders")
   descreverem a checagem de sanidade (DECISOES #19): categorias, camadas, severidades, `sanity.json`,
   relatório parcial (`*.parcial.*`) e os números acima.
7. **T06 (informativo):** a família de duotom do ep2 em "Achados" (Δ 22, menos laranja).
8. **T13:** usar `vnbobo fidelity <jogo>` sem filtro para o número oficial (o filtro grava `*.parcial.*`).

## P04 (F5) — checagem sobre o slide RESOLVIDO (W9, 16/10/2026)

Dono na F5 (PLANO_F5 §3): `tools/fidelity/**` (o resto da P04 e as medições: `packages/cli/CONTRACT.md`, seção "P04").

- **Feito:** `runFidelity` resolve as seções logo depois de carregar (`resolveSections(project, sections)` em
  `src/run.ts`: UM `createSlideResolver`; sem campos da F5 = a MESMA seção e o MESMO slide) e TUDO depois disso usa o
  resolvido: expectativas (`expectSlide` vê o palco herdado, os objetos do layout e a máquina de escrever
  sintetizada), camada de importação contra o XML original, chave do cache (o JSON do RESOLVIDO: mudar a BASE refaz a
  captura de quem herda dela — com o cru, a captura velha seria reaproveitada), transições e conferências da onda 2.
  `loadProjectFolder` valida com `{ f5: 'accept' }`. Herança que não fecha = erro claro com os slides (a integridade
  já recusa o build). O `vnbobo fidelity` (`cli/src/commands/fidelity.ts`, da T12) passa o projeto lido (cru) e não
  precisou mudar.
- **Medido (amostra no Edge, prévia da CLI com o MESMO player e o MESMO cache, projetos de um instantâneo):** SUB ep3
  1–40, Salve 200–239, JANTAR cap1 300–339 — ANTES da P04: 120 slides capturados, 0 erro / 0 aviso (SUB 11 info, Salve
  1, JANTAR 0); DEPOIS: **120 de 120 do cache** (as chaves, que incluem o slide, são as mesmas) e **os mesmos achados**,
  um por um. Nos jogos importados o resolvido é o próprio slide (teste com os 3 jogos no CONTRACT da CLI), então a
  chave de TODO slide é a mesma de antes: a rodada completa daria os mesmos achados com o mesmo player.
- **Testes:** `test/f5.test.ts` (4): lê e resolve a fixture `vn` (vinculado com o palco herdado, a vaga e a máquina
  de escrever nas expectativas; o cru não teria nada); sem F5 = a mesma seção; mudar a base muda o que entra na chave
  de quem herda; herança quebrada = erro com o slide.
- **Pendência:** capturar no Edge um projeto com campos da F5 depende do player resolver (P01; até lá o player recusa
  pela guarda e o slide vira `player.*`). Depois da P01: `vnbobo fidelity` na fixture `vn` e num importado compactado
  (V07/V08) — os objetos do layout de um compactado precisam casar com as formas do XML original (camada de
  importação), assunto da V07.

### Resposta do arquiteto (W9, fim da onda 1 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 onda 1")

Pedido 4 da V07a: **ACEITO** — a camada ESTRUTURAL (casar por `origin.shapeId` com o XML) pula os slides com campos
da F5 (`linkedSlideIds` das seções cruas, `run.ts`; teste em `test/f5.test.ts`). As outras camadas continuam sobre o
resolvido. Os 3 jogos não têm F5: nada muda neles.
