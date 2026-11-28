# Verificação

> O gargalo do projeto não é escrever código, é **verificar** (análise §6). Toda entrega diz como foi verificada.

## 1. Portões

**Por tarefa** (agentes das ondas — só o que é seu; vermelho de outro agente não bloqueia):

```bash
npm run gate -- <pacote> --paths <seus caminhos>   # typecheck do pacote + vitest --project + prettier --check
```

**Global** (arquiteto, T13 e qualquer integração):

```bash
npm run typecheck   # tsc em todos os pacotes (+ tsconfig.src.json de pureza)
npm test            # vitest em todos os projetos
npm run lint        # prettier --check (código)
```

Os testes que abrem o Edge ficam nos projetos `player-e2e`, `runtime-e2e` (W9) e `fidelity-e2e` (`vitest.e2e.config.ts`
de cada pacote): no portão global eles rodam DEPOIS dos outros (`sequence.groupOrder`) e um arquivo por vez; o `npm run
gate -- player|runtime|fidelity` roda o projeto do pacote e o `-e2e` dele. MEDIDAS longas no Edge ficam OPT-IN (rodadas à
mão e na aceitação da fase): o `e2e-f5` do runtime (`VNBOBO_E2E_F5=1`, ~330 s, CPU emulada — F5/P01), o playthrough
longo do player (`VNBOBO_E2E_REAL=1`) e as medidas do player de VN nos 3 jogos (`VNBOBO_E2E_VN_REAL=1`, ~5 min — F5/P02:
3 tamanhos de texto × 30 falas × 3 jogos, com o piso do reajuste sempre exigido, e o menu rápido em 30 slides de cada
jogo; com `VNBOBO_E2E_PERF=1` também os limiares de tempo do `e2e-vn`). Os roteiros do editor no Edge
(`packages/editor/e2e/*.ts`, `node <arquivo>`) rodam à mão: os da F5 estão listados no PLANO_F5, seção V08 ("Entrada").

Nada é entregue com o portão vermelho. Teste novo para todo comportamento novo; `it.todo` só em
esqueleto, e só nos arquivos de teste do DONO (`core-*`, `dom-*`, `text-*`… — PLANO_F0, matriz).

## 2. Testes automatizados (vitest)

| Onde | Ambiente | O que cobre |
|---|---|---|
| `packages/format/test` | node | validador, integridade, expressões, IDs, transformações, migrações, navegação sequencial |
| `packages/geometry/test` | node | presets em vários tamanhos, fórmulas, arcos OOXML |
| `packages/render/test` | happy-dom | estrutura do DOM, handles, hit test, mundo aplicado |
| `packages/runtime/test` | node (`core-*`) / happy-dom (`dom-*`, 1ª linha `// @vitest-environment happy-dom`) | ações, timeline amostrada (determinística), Morph, saves, RNG, entrada gravada; storage com backend em memória e áudio com `AudioContext` falso (IndexedDB/Web Audio reais só no Edge) |
| `packages/importer/test` | node | módulos com XML SINTÉTICO; integração opcional com os originais (ver §5) |
| `packages/assets/test` | node | sniff, conversões sharp, cache |
| `packages/verify/test` | node | grafo de fluxo sobre a fixture e projetos sintéticos |
| `packages/player/test` | happy-dom + **Edge instalado** (`e2e-*`, pulados sem Edge) | telas, URL, pausa, slots; fixture jogada do título ao fim, `?still=` < 2 s, vazamento em 100 trocas, áudio com a política de autoplay real, Voltar do Android, retrato, teclado, rede instável (1 requisição abortada, offline, rede lenta — aceitação da F0), CSS publicado; SUB real (`e2e-real`; playthrough longo só com `VNBOBO_E2E_REAL=1`) |
| `packages/cli/test` | node (+ Edge na prévia) | despachante e opções, catálogo, import/build/verify/report sobre projetos sintéticos, capa, servidores; reais com `skipIf` |
| `tools/fidelity/test` | node + Edge | categorias da sanidade sobre projetos sintéticos, falhas injetadas em dados reais (`skipIf`), comando inteiro |
| `packages/modules/test` | node (+ happy-dom na conformidade) | registro, kit (config, sorteio uniforme × VBA, AABB, relógios, sprites, arrasto, HUD), hospedeiro falso, CONFORMIDADE falso × navegador (mesmo rastro), pureza do `src/**`, fumaça com os projetos importados (`skipIf`); regras e ligação de cada minigame (G1–G6, `docs/PLANO_F2.md`) |
| `packages/editor/test` | happy-dom | documento, comandos, história, atalhos, faixa (a fumaça no Edge é `npm run e2e -w @vnbobo/editor`) |

Regras:
- **Determinismo**: RNG com semente; relógios injetáveis (`now`); nada de `Date.now()` em asserção.
- **Fixtures sintéticas** no repositório (a `minimal` do formato é a base). Conteúdo real dos jogos
  só em testes que leem `local/` e são pulados se o arquivo não existir (`it.skipIf`).
- Teste da simulação SEM DOM sempre que possível (`runtime/src/core`).

## 3. Checagem de sanidade visual (`vnbobo fidelity <projeto>`; DECISOES #19)

Os jogos recriados NÃO precisam ficar 1:1 com o PowerPoint: a régua é "a mesma animação no mesmo objeto, no
mesmo momento, e a mesma finalidade". A ferramenta (`tools/fidelity`, contrato no `CONTRACT.md` dela) acha
sozinha os slides suspeitos, em 5 categorias + pixel:

| Categoria | O que acusa | Camadas |
|---|---|---|
| `objeto` | objeto faltando ou sobrando | importação (XML original lido de novo × projeto) e render (projeto × DOM montado) |
| `geometria` | posição/tamanho grosseiramente errados (importação: centro > 6 pt ou tamanho > 12 % e > 4 pt; render: 1,5 pt) | importação, render |
| `animacao` / `transicao` | animação trocada (canal, objeto, momento ± 60 ms) ou transição trocada (desenho, duração ±20 %, sentido) | timeline EXECUTADA pelo runtime do player, amostrada no Edge; transições observadas quadro a quadro |
| `texto` | texto cortado, transbordando sobre outro texto ou fora de um balão pintado | letras medidas no DOM |
| `erro` | console, asset faltando, slide que não monta, erro do jogo | player |
| `pixel` | só ORDENA suspeitos e dá evidência; nunca vira erro sozinho | pixelmatch 640×360 (`threshold` 0,1) × `local/renders/<key>/sNNNN.png` |

- Severidade: `erro` = finalidade quebrada; `aviso` = visível mas com a finalidade de pé; `info` = contexto
  (aproximação conhecida, lógica do jogo esconde, pixel).
- Captura no Edge headless (`playwright-core`, `channel: 'msedge'`; **não baixar browsers**) a 640×360 via
  `?still=<slideId>&mode=static` (modo `end` = fim da timeline), pela prévia da CLI (`--build`: o site publicado).
- Saídas em `local/fidelity/<id>/`: `index.html` (offline, piores primeiro, filtros), `sanity.json`
  (`novelo-sanity/1`), `fidelity.json` (`FidelitySummary`, lido pelo `vnbobo report`). Com `--chapter`/`--slides`
  grava `*.parcial.*` (o relatório completo fica intacto). Cache por slide: só recaptura o que mudou.
- Diferença média de pixels: REGISTRADA por capítulo (critério da F0), não perseguida. Diferenças esperadas:
  fontes substitutas, 3D/bisel, sombras em perspectiva, transições exóticas aproximadas.
- Números da F0: §8.

## 4. Verificador de fluxo (`vnbobo verify <projeto>`)

Percorre todas as ações a partir de `project.start`, dos inícios de capítulo e das pausas
(`Chapter.pauseSlide`): slides inalcançáveis, becos sem saída, links para slides inexistentes, `call` sem
`return`, navegação em `onExit` (ignorada pelo runtime), `visible()` de objeto de outro slide, alvos de
toque pequenos, metadados privados (inclusive `origin.raw`). Erros bloqueiam o build.

Conferência com a análise (critic_paths): os percentuais de leitura "só com navegação" da análise
(11 %/39 %/54 % de ep1/ep2/ep3) medem o protótipo Python como estava (sem `NovoJogo`, sem as macros de
hover, minigames que travam) e NÃO servem de régua para o projeto importado. A régua é qualitativa e por
capítulo (`ChapterFlowStats.endReachable`): só com navegação o FIM do ep1, do ep2 e do Salve não é
alcançável (o jogador trava num minigame, como o `final reachable=False` da análise); com os resultados
dos desafios (puláveis), o fim de todos os capítulos é alcançável. Órfãos que a análise aponta e o
verificador confirma: Salve posição 637; JANTAR 453 e 458. Números do verificador (fim da onda 1, importação
em memória): ep3 real 156 ms a frio (critério < 2 s); projeto sintético do tamanho do SUB (2.473 slides,
32.742 objetos) 291 ms. Nos projetos GRAVADOS (T13, `vnbobo verify`): SUB inteiro 543–718 ms de verificação
(+ ~1 s de leitura), Salve 142 ms, JANTAR 168 ms; 0 erros nos 3 (§8).

**F6 (L03, 19/10/2026 — detalhe em `packages/verify/CONTRACT.md`, seção "L03 da F6")**:

- **Arestas novas** do grafo: temporizador (`site` `slide.timer:<id>`; condicional só com `when`), regra do slide
  (`slide.watch:<id>`, sempre condicional), **Regra do Capítulo** (de CADA slide do capítulo, campo próprio
  `rule: <capítulo>`, passiva), **HUD** (montagem `via: 'hud'` e a navegação dos botões do HUD a partir do slide de
  baixo, `overlay` = slide do HUD, passivas), "mostrar na sequência só quando…" (o slide E o seguinte que não pula,
  condicionais) e "só deixar avançar quando…" (toque/auto-avanço condicionais). Alcançável só por temporizador ou
  regra NÃO é inalcançável; arestas passivas não livram de beco sem saída.
- **Códigos novos**: as três regras adiadas da F4 — `flow.tapAnywhereMenu` (aviso; só conta botão que RECEBE o toque
  na fala), `anim.clickGroupInDialogue` (aviso), `text.smallOnPhone` (info, 1 por slide, < 12 px no 800×360) — e
  `logic.varUndeclared` (erro), `logic.varNeverWritten`/`varNeverRead` (info), `logic.conditionConstant`,
  `logic.watchSelfTrigger`, `logic.hudCoversUi`, `logic.itemUnknown`, `logic.imageExprAssets`, `logic.meterRange`,
  `logic.tableType` (avisos), `logic.hudIgnoredField`, `logic.linkIntoConditional`, `script.opaque` (info) e
  `logic.hudOnEnterWrites` (erro). Expressões pelo `forEachExprSite` do formato (a lista única); variáveis de
  módulos da engine pelos padrões das configs; scripts por `VerifyOptions.scriptVars` (`'any'` desliga as regras de
  variável — padrão quando há script); tabelas por `VerifyOptions.tables` (sem elas, `itemUnknown`/`tableType` não
  rodam).
- **`buildMapGraph`** (o Mapa do Jogo da L09): o grafo condensado em blocos (cadeias lineares, mesma seção),
  determinístico; pausa/HUD/regra do capítulo em arestas laterais e selos.
- Medido nos 3 jogos (cópias dos JSON): os achados de antes IDÊNTICOS em JSON (SUB 280, Salve 6, JANTAR 63); novos
  só `text.smallOnPhone` (SUB 438, Salve 600, JANTAR 110) e `flow.tapAnywhereMenu` (SUB 3, JANTAR 2); 0 `logic.*`.
  Mapa: SUB 313 blocos / 889 arestas (+631 laterais), Salve 170 / 405, JANTAR 149 / 250.
- **Correção final (W13)**: nas mensagens, os lugares com ID saem sem `:` (`slide.timer[t1].when`,
  `chapter.watch[cw1].when do capítulo a «Parte 1»`) — o painel do editor dá nome e lugar também aos achados de
  temporizador, regra e Regra do Capítulo; `logic.hudCoversUi` usa a regra de toque do player (num slide comum,
  qualquer clique que o toque alcança; num "tocar em qualquer lugar", só `ui`); "Ir para" de Regra do Capítulo para
  slide/capítulo inexistente = `flow.deadLink` sem slide (fora de `summary.deadLinks`, que pede o slide de origem);
  `logic.hudOnEnterWrites` também pega `setFlag`/`completeChapter` (gravam no perfil a cada montagem).

**W17–W18 (caças a bugs pelo uso real)**: `expr.typeMismatch` (aviso; comparação `variável <op> literal` de outro
tipo), `script.varUndeclared` (aviso; script que grava variável não declarada) e `visited("<slide que não existe>")`
como `expr.unknownRef` (fechamento da W17); **`anim.triggerNotUi`** (aviso; fechamento da W18): gatilho de sequência
interativa ("Gatilho › Ao Clicar em") sem "Recebe Toque" (`ui`) num slide "tocar em qualquer lugar" efetivo — o toque
nele vira "qualquer lugar" e avança o slide (a animação nunca toca); mesma regra do grafo e do `hitTest` (`uiOnly`: o
`ui` entre a folha tocada e o dono do clique). Nos 3 jogos: 0 achado novo (SUB 721, Salve 606, JANTAR 175 — os
mesmos da W17).

**W19 (3ª caça; fechamento)**: **`asset.unsupportedFormat`** (aviso): objeto (imagem, vídeo, som, pôster) ou ação
("Tocar som…", "Trocar imagem…") que cita um asset que EXISTE mas que o navegador não mostra/toca (`kind: 'other'` —
WMF/EMF, WMV/ASF, AVI, MIDI…), onde ele está gravado (slide cru e layout). O build não publica o arquivo e a versão
publicada tira a referência (o vídeo vira a imagem parada, a imagem some, o som fica mudo). No 1º conserto era aviso da
INTEGRIDADE (o painel mostrava em "Outros avisos do projeto"); agora tem grupo próprio no painel ("Imagens, sons ou
vídeos que o navegador não mostra"). As frases são as do formato (`webFormatIssue`/`webActionIssue`). O Mapa: a volta
(`return`) de uma região aberta só pela pausa/HUD (a Mochila) vai para as laterais (autor-03). Nos 3 jogos: 0 achado
novo (SUB 721, Salve 606, JANTAR 175 — nenhum tem asset `other`).

## 5. Integração com os jogos reais (só na máquina do Erick)

- Catálogo: `local/games.json`. Originais SOMENTE LEITURA.
- `vnbobo import subteste --only ep3:1-40` para iterar rápido (grava em `local/projects/subteste.parcial/`; prévia
  e fidelidade usam esse nome; o build recusa projeto parcial sem `--allow partial`); depois o capítulo inteiro;
  depois tudo.
- Comparar contagens com `local/analise/relatorios/census_tabelas.md` (slides, ocultos, shapes,
  animações, transições, Morph) — divergência = bug do importador até prova em contrário. Divergências
  JÁ explicadas na onda 1: os 2 `p:timing` do ep2 dentro de `mc:AlternateContent`, que o censo não viu
  (efeitos 4.220 em vez de 4.215; anim 5.945, set 4.044, animMotion 62); fade sem `p14:dur` = 180 (a
  tabela do censo omite a linha `spd=med`).
- Os testes com dados reais (`skipIf`) rodam no `npm test` quando `local/` existe: importador (censo nos
  6 originais), geometria, assets (ep2), runtime (protótipo). Os de `local/projects/<id>/` (render,
  verificador, parte 2 do runtime, CLI, fidelidade) rodam porque os 3 projetos estão importados (T13).
- O protótipo Python (`local/prototipo/pptx2web.py`) é a referência de comportamento em caso de dúvida.

## 6. Celular de verdade (F1 em diante)

- `vnbobo preview <projeto> --host` + QR code; testar no Android do Erick e do amigo.
- Checklist: toque para jogar destrava áudio; tela cheia e paisagem; gire o celular; tocar avança fala;
  1º toque completa o typewriter; pausa e voltar sem reiniciar; save/continuar; código de save;
  alvos ≥ 44 px; memória estável numa sequência de 100 slides. Da aceitação da F0: abrir um capítulo com a
  rede ruim e em modo avião ("Carregando…" → "Sem conexão" → "Tentar de novo"); o teclado virtual não cobre o
  campo de senha do ep3; o ❚❚ não cobre nada numa tela 16:9 (sem faixa lateral); bytes por sessão nos dados
  móveis (decidir `preload` e transcodificação da música).
- Emulação no Playwright (Edge com viewport móvel e toque) para regressão automática — já feita na F0 pelo
  SITE CONSTRUÍDO dos 3 jogos (§8, item 5); o teste no Android de verdade é da F1.

## 7. Revisão adversarial

No fim de cada fase (e antes de congelar o formato), um agente revisor confere: correção, licenças
(DEPENDENCIAS.md, fontes), privacidade (nada de caminhos locais, conteúdo real fora de `local/`),
regras de `docs/DIRECAO.md`.

## 8. Critérios da F0 — conferência final (T13, 13/10/2026)

Tudo pela CLI, depois de reimportar os 3 jogos (`vnbobo import` → `build` → `verify` → `fidelity` completo) e no
Edge instalado. Tabela por capítulo (avisos por código, macros, peso, sanidade, tempos, playthrough) em
`local/F0_STATUS.md` (privado); scripts em `local/.cache/t13/`.

1. **Os 6 arquivos importam sem erro e validam** — ✅ SUB TESTE() (launcher + ep1–ep3) 2.473 slides em 29 s, Salve
   820 em 6,8 s, JANTAR 1.042 em 5,8 s; **0 erros** de importação (SUB 3.080 avisos/4.346 info, Salve 23/1.305,
   JANTAR 32/1.010 — todos com código, nada descartado em silêncio); o projeto gravado passa em
   `validateProject` + `validateSectionFile` e tem **0 erros e 0 avisos de integridade**; patches 10/10 (SUB) e
   2/2 (Salve) aplicados. Macros de clique resolvidas: launcher 100 %, ep1 84,0 % (58 inexistentes no VBA do
   original), ep2 94,1 % (16), ep3 96,3 %, JANTAR 100 % (o Salve não usa macro de clique).
2. **Prévia no PC de qualquer jogo (links simples)** — ✅ `vnbobo preview` (Vite) dos 3 jogos no Edge 1280×720:
   servidor em 94–470 ms, abrir a página → 1º slide (com o toque e o título) em 3,2–4,3 s (a frio, Vite de
   desenvolvimento), 15 passos
   pelos links em cada jogo, 0 erros de console, 0 exceções, 0 requisições falhas.
3. **Relatório de fidelidade de todos os slides com média registrada** — ✅ `vnbobo fidelity` sem filtro nos 4.335
   slides importados (checagem de sanidade, §3): SUB 2.473 slides em 979 s, **3,25 %** de diferença média de pixels
   (antes da correção do `satMod`: 3,73 %; os 81 slides com duotom do SUB foram de 18,8 % para 4,0 %, os outros
   2.392 ficaram iguais, 3,22 %; conferência do duotom 100/115 → 115/115, Δ médio de cor 4,4 → 0,8/255), 2 erros/3
   avisos/282 info; Salve 820 slides em 365 s, **4,77 %**, 0/0/17;
   JANTAR 1.042 slides em 448 s, **3,22 %**, 1/6/17 (os 21 slides com duotom: 4,46 % → 4,25 %). Todos os erros e avisos são de TEXTO (fonte substituta quebrando a linha, ou texto do
   original que já transbordava); nenhum objeto faltando ou sobrando, nenhuma animação ou transição trocada;
   transições observadas no Edge: 47 (SUB 22, Salve 11, JANTAR 14), 0 diferentes. Relatórios em `local/fidelity/<id>/index.html`.
4. **Verificador roda em todos** — ✅ **0 erros** nos 3 (o build não é bloqueado): SUB 2.421/2.473 alcançáveis (52
   inalcançáveis = labirintos trocados por desafio e ocultos; decisão menor), fim de ep1, ep2 e ep3 alcançável;
   Salve 819/820 (a órfã 637); JANTAR 1.040/1.042 (as cópias órfãs 453/458). Avisos: alvos de toque pequenos
   (SUB 157, Salve 5, JANTAR 61), risco de transbordo com a fonte substituta (SUB 114). Tempo: SUB 543–718 ms
   (+ ~1 s de leitura), Salve 142–149 ms, JANTAR 168–212 ms.
5. **Jogado de verdade no Edge, pelo SITE CONSTRUÍDO** (`local/dist/<id>` servido em `/<id>/` como no GitHub
   Pages; política de autoplay real; Android emulado 800×360 paisagem com `isMobile`/`hasTouch`, toques de verdade
   e CPU 4×; PC 1280×720 com mouse e teclado) — ✅ nos 6 roteiros (3 jogos × Android/PC):
   **0 erros de console, 0 exceções, 0 requisições falhas** (só `ERR_ABORTED` de mídia cancelada ao sair do slide, ≤ 2
   por roteiro), **0 travas, 0 slides forçados**.
   - **SUB TESTE()** (Android: 384 passos, 380 slides, 8,9 min; PC: 391 passos, 387 slides, 8,0 min): Toque para
     jogar → Novo jogo → launcher → **ep3 inteiro** (desafios pulados no cartão): pausa do capítulo (sobreposição) →
     Salvar → slot 1 → volta à pausa → Continuar, o slide não reinicia; quebra-cabeças do PC (teclado numérico,
     senha, labirinto); **fechar a aba e reabrir → Continuar = o mesmo slide (`ep3.s2746`) e as mesmas 6
     variáveis**; fim do ep3 ("SALVAR PROGRESSO" → slot 2) → "VOLTAR PRO MENU" → launcher, com o ep3 concluído no
     perfil; título → **Carregar slot 1 = `ep3.s2611` com as variáveis do save**; Capítulos → **ep1 do início até
     o tutorial de batalha** (106–110 passos; o desafio "Batalha: Zenonic" pulado); Capítulos → **ep2, 50 slides**.
   - **Salve a Pátria e JANTAR** (53 slides cada, nos dois aparelhos): pausa nativa → Salvar → Continuar; fechar e
     reabrir → Continuar = mesmo slide e variáveis; pausa → Carregar slot 1 = slide e variáveis do save; no PC,
     Espaço/Enter avançam a fala.
   - **Áudio**: com a política de autoplay real, o `AudioContext` fica `running` depois do toque em "Toque para
     jogar" nos 6 roteiros, e a mídia do 1º slide toca (SUB, Salve; o 1º slide do JANTAR não tem som).
   - **Código de save**: o save REAL do slot 1 de cada jogo vira código (`NV1.…`; 564 caracteres no SUB, de 767 de
     JSON) e volta idêntico; o código é recusado por outro jogo. (A tela do código no player é F1.)
   - **Tempos** (site construído, servidor local): navegação → "Toque para jogar" 160–190 ms no PC e 430–630 ms no
     Android com CPU 4×; toque → título 145–416 ms; Novo jogo → 1º slide 97–349 ms (JANTAR 1,1–1,5 s: inclui o
     esmaecer de 1 s do original); troca de slide sem a transição: mediana 3–4 ms no PC e 10–32 ms no Android 4×,
     p90 ≤ 73 ms, máx. 890 ms. Memória ao longo do ep3: nós 493 → 275, heap 5,6 → 7,5 MB. Abrir cada capítulo a frio ("Começar"/"Novo jogo" → 1º slide na tela): 0,13–0,86 s; no ep2 e no
     JANTAR 1,3–2,2 s, que são a transição do 1º slide no original (1,5 s e 1 s; buscar + montar + pronto < 70 ms).
   - As poucas chegadas "fora do esperado" do bot são slides com `afterMs` 0 que passam antes da próxima leitura
     (o jogo vai para onde o grafo diz).
6. **Portão GLOBAL** — ✅ `npm run typecheck` (21 configurações), `npm test` **82/82 arquivos: 1.734 testes passaram, 3 pulados**
   (o playthrough longo do player, que só roda com `VNBOBO_E2E_REAL=1`, e 2 casos do verificador que só valem para o
   SUB), 330 s; `npm run lint` (`.ts/.tsx/.json/.css/.html`). Os testes com os originais e com os projetos
   importados (`skipIf`) RODARAM. Depois da rodada final de correção (item 7): `npm run typecheck` (21 configurações,
   6 s), `npm test` **83/83 arquivos: 1.749 testes passaram, 3 pulados** (os mesmos), 371 s; `npm run lint` e
   `npm ls --workspaces` sem erro.
7. **Aceitação independente e rodada final de correção** (13/10/2026) — um revisor de aceitação reproduziu os itens 1–6
   (**F0 ACEITA**) e achou 1 problema maior: quando o 1º slide de Novo jogo/Começar/Continuar/Carregar não carregava
   (rede instável ou offline), o jogador ficava numa tela preta sem saída. Corrigido (ARQUITETURA §13) e conferido:
   - testes novos: `runtime/test/dom-runtime.test.ts` (rejeição de `start`/`request`, pausa sem slide, `halt` que
     abandona o carregamento, novo começo que substitui o anterior, slide que chega congelado por baixo da pausa,
     tabela buscada de novo, toast do `unsupported`), `dom-adapters.test.ts` (novas tentativas), `player.test.ts`
     (tela "Tentar de novo"), e no Edge `player/test/e2e-network.test.ts` (`route.abort` UMA vez no 1º pedaço;
     offline; rede lenta com o ❚❚ e o Voltar) e o CSS publicado (`e2e-system.test.ts`);
   - no SITE CONSTRUÍDO do SUB (Android emulado, CPU 4×; `local/.cache/t13/accept-fix.ts`): 1 requisição abortada
     do 1º pedaço do ep3 → o ep3 começa em ~1,4 s (2 pedidos, 0 erros); pedaço sempre falhando → "Tentar de novo" em
     ~2,6 s, o Voltar do Android leva ao título e, com a rede de volta, "Tentar de novo" começa o capítulo; offline →
     "Sem conexão" em ~5 s e, online de novo, o jogo começa com as 4 tabelas (antes elas ficavam faltando); rede lenta
     → "Carregando…", o ❚❚ abre a pausa nativa e "Sair para o título" abandona o carregamento; a pausa sobreposta do
     ep3 com véu escuro + desfoque, e os botões dos módulos da F2b com o aviso "Disponível numa próxima versão.";
   - os 6 roteiros do item 5 refeitos com o player novo: todas as fases ok, 0 erros de console, 0 exceções, 0 travas
     (SUB Android 384 passos/380 slides, PC 386/382; Salve e JANTAR 53 slides cada); o bot passou a preferir o slide
     MENOS visitado (só "visto/não visto" o fazia oscilar num menu em ciclo do ep2 — o player antigo oscilava igual);
   - o peso publicado por capítulo passou a somar a música (SUB: ep1 66 MiB, ep2 90 MiB, ep3 23 MiB, das quais 46/71/
     18,5 MiB são faixas de música): `preload` × transcodificar a música fica para a F1, com bytes medidos no Android.
