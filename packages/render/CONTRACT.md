# @vnbobo/render — contrato

**Responsabilidade:** montar slides no DOM (HTML + SVG + CSS) a partir do formato, igual no player,
no editor (F4) e na captura de fidelidade. Expor HANDLES por objeto para o runtime animar e o editor
manipular. Não conhece navegação, ações, tempo nem áudio.

**Dono:** T08 RENDER — `packages/render/**`.

**Estado (12/10/2026): FEITO (T08, onda 1) + DUAS rodadas de CORREÇÃO da revisão adversarial.**
Zero `NotImplementedError`; portão da tarefa verde (`npm run gate -- render --paths packages/render`:
typecheck das 2 configurações, 51 testes + 1 de integração `skipIf`, prettier). Na 2ª revisão o
portão estava VERMELHO (prettier em `test/render.test.ts`, no teste do Pedido 5 do T09 acrescentado
depois do relatório): formatado e conferido.

**Onda 2 (12/10/2026, agente de pendências pequenas):** `OverlayRenderContext` local trocado pelo
`RenderContext.overlay` do barril; 1ª montagem preparada para o celular (`content-visibility: hidden` nos
ocultos + geometria memorizada — Critérios 3); Pedidos todos decididos (seção Pedidos). Portão da tarefa
verde: typecheck (2 configurações), 54 testes (2 novos + `real-project` com `local/projects/subteste`),
Prettier.

**Correção da revisão da onda 2:** mudaram só a documentação e o comentário de `applySkip`; o
comportamento é o mesmo. O A/B quadro a quadro da revisão estava errado, porque comparava os dois braços
entre si. Refeito contra o estado final de cada braço, ele mostrou que o `content-visibility` muda a tela
final em 3 dos 83 slides com revelação: ep2 s948, s994 e s1111. A diferença é serrilhado nas bordas,
visível só com zoom. A causa está isolada: ao revelar um objeto, o Chromium repinta os vizinhos que estão
no meio de uma animação, e eles guardam a pintura daquele estado. Ficaram duas mitigações validadas no
Edge, deixadas como pendência para o Android (Regras, Critérios 3, Pendências).

**Correção r3 da onda 2 (13/10/2026) — cópias do DOM.** A revisão achou um consumidor que o "Mesma
imagem" não cobria: o `clone()` do hospedeiro de módulos (T10, `runtime/src/dom/module-host.ts`) copia o
`.nv-o` com `cloneNode(true)` e mostra a cópia trocando só a `visibility`. A cópia de um MOLDE oculto
herda o `content-visibility: hidden` e não desenha nada. Conferido no Edge com o `startModule` real
(`local/.cache/followups-fix/r3/clone3.ts`): retângulo clonado 0 de 3 724 px; filho visível de um grupo
clonado 0 de 3 150 px. Com a correção de uma linha pedida ao T10 (tirar o `content-visibility` da cópia),
fica igual à referência sem `content-visibility`: 3 724 de 3 724 e 3 150 de 3 150 px, e o filho OCULTO do
grupo continua oculto (0 de 3 100 px). 0 erros de console. Nenhum módulo real clona hoje (os minigames
são da F2b). O render não muda de comportamento: o contrato das cópias foi para as Regras, com um teste
que o fixa, e a correção virou Pedido ao T10 (Pedidos, Pendências). Contornos só no render foram
descartados (Regras, "Cópias do DOM"). Também corrigido o comentário do `dispose()` sobre mídia
desanexada (Pedido 6 do T10). Portão da tarefa verde: typecheck (2 configurações), 55 testes (1 novo +
`real-project` com `local/projects/subteste`), Prettier.

## API pública (`src/index.ts`)

- `renderSlide(container, slide, ctx: RenderContext): SlideView`
  - `RenderContext`: `project` (`stage`, `fonts`), `assets: AssetResolver`, `mode` (`player`/`editor`/`still`),
    `world?` (aplicado na montagem, precedência `effectiveOverride`), `evaluate?` (`visibleWhen`/`enabledWhen`),
    `interpolate?` (textos `{expr}`), `document?` (testes).
  - **`overlay?: boolean`** (no barril desde o fim da onda 1): monta o slide como SOBREPOSIÇÃO (pausa
    normativa, FORMATO §5.6) — sem o fundo do slide, raiz transparente: `renderSlide(c, s, { ...ctx, overlay:
true })`. (A extensão local `OverlayRenderContext` de `slide.ts` foi removida na onda 2.)
  - `SlideView`: `root`, `objects` (todos, inclusive filhos de grupos), `get`, `byName`,
    `hitTest(x, y, opts) → HitResult | null` (`{ painted, target }` + **`link?`** quando o alvo é um
    trecho com link — ver abaixo), **`refresh()`** (aditivo, ver Desvios), `ready()`
    (imagens decodificadas + fontes), `dispose()`.
  - **Link de trecho no resultado do toque** (`HitResult.link`, `RunLinkHit` — no barril desde o fim da
    onda 1): `link: { paragraph, run, actions }` quando o ponto está sobre um trecho com `Run.link` da
    interação pedida; aí `target` = `painted` = a forma, e quem consome deve rodar `link.actions` (NÃO
    `target.object.on`). `LinkedHitResult` (`hit.ts`) ficou como sinônimo compatível.
  - `AssetResolver.imageUrl(ref, displayPt)`: o render passa o tamanho em **pt do palco** (caixa da
    imagem/ladrilho/raster) — o resolver que quiser escolher resolução multiplica pela escala do palco ×
    `devicePixelRatio` (doc do barril corrigida no fim da onda 1).
  - `HitTestOptions`: `touch`, `minTargetPt`, `interaction` (`click`/`hover`), `uiOnly` (slide `tapAnywhere`).
  - `ObjectHandle`: `el`, `textParts()` (letras agrupadas por palavra, palavras, parágrafos, fundo),
    `setVisual(state, part?)`, `resetVisual()`, `baseBounds()`, `measuredBounds()`, `partBounds(part)`,
    `setVisible`, `setText`, `setImage`, `setPosition`, `setEnabled`, `media()`.
- `VisualState` (`tx, ty` em pt; `sx, sy`; `rot` graus somados; `opacity`; `visible` ou null; `clip` CSS).
- `createStage(host, project, opts): Stage` — palco 960×540 (1 px CSS = 1 pt) escalado com faixas;
  `fit(w, h)`, `toStage(clientX, clientY)`, `destroy()`.
- `installFontCss(doc, url)`, `waitForSlideFonts(doc, slide, project)`.

Módulos: `slide.ts` (`renderSlide`, `SlideView`, `ready`/`dispose`), `node.ts` (montagem por `kind` +
`ObjectHandle`), `text.ts` (texto HTML, marcadores, `textParts`), `paint.ts` (preenchimentos/contornos em
SVG), `effects.ts` (sombras, brilho, borda suave, reflexo, sombra em perspectiva, câmera 3D),
`geometry.ts` (`resolveGeometry` com queda para retângulo + achatamento de caminhos para o toque),
`hit.ts` (teste de toque normativo), `stage.ts`, `fonts.ts`, `css.ts` (folha base `.nv-*`, cores).

## Regras de renderização (como foram implementadas)

- **DOM de um objeto**: `.nv-o` (posição `x/y/w/h` no referencial do pai; `transform` = translação
  animada + rotação + espelho × escala animada, origem no centro) › `.nv-c` (câmera 3D, aparência de
  desabilitado) › `.nv-shadow` (sombra em perspectiva) + `.nv-paint` (SVG/imagem + filtros — imagem:
  preenchimento por baixo, `.nv-imgfx` (sombra interna) › `.nv-imgbox` (recorte/máscara) › `.nv-area` ›
  `<img>`, contorno por cima; os filhos dos grupos ficam DENTRO dele) + `.nv-text` + `img.nv-raster`. Convenção de grupos do FORMATO §2.2
  (`objectMatrix`): `baseBounds()` = `worldBounds` do formato (testado com grupo girado/espelhado e filho
  com `y` negativo). `pointer-events: none` em tudo: o toque é decidido por `hitTest` (só `.nv-input`
  recebe eventos).
- **Visibilidade**: `visibility` (não `display`, para o texto continuar medível); mundo `visible:false`
  ou `visibleWhen` falso escondem e NADA (nem a timeline, nem partes de texto) mostra; mundo
  `visible:true` tira o `hidden` base; `setVisual.visible` decide o resto. Uma letra pode aparecer com o
  PRÓPRIO objeto oculto pela timeline (typewriter sem fundo), nunca com o objeto oculto pelo mundo/
  `visibleWhen` nem com um GRUPO ancestral oculto (por qualquer motivo): no CSS um descendente com
  `visibility: visible` fura o `hidden` do ancestral, então a parte só recebe `visible` quando nada a
  esconde de fora, e as partes da subárvore são recalculadas quando a visibilidade do objeto ou de um
  ancestral muda (antes: letra de filho de grupo escondido pelo mundo aparecia; letra já visível
  continuava na tela depois de `setVisible(false)`).
- **Oculto = conteúdo pulado** (onda 2, desempenho no celular): objeto oculto também recebe
  `content-visibility: hidden` no `.nv-o` — o conteúdo (pintura, texto, filhos do grupo) sai do
  estilo/layout/pintura até o objeto aparecer (mundo, `visibleWhen`, timeline); o navegador mantém o
  estado e as APIs de medição continuam certas (forçam o cálculo). Exceção: depois de `textParts()` o
  objeto NÃO é pulado (as letras podem aparecer com o próprio objeto oculto); `setText` descarta as
  partes e o objeto oculto volta a ser pulado. Partes de descendentes de grupo oculto nunca aparecem,
  então o grupo oculto é sempre pulado. Conferido no Edge: mesmos pixels no `still` e mesmas `partBounds`
  (ver Critérios 3). **Limite conhecido (medido na correção da onda 2):** quando um objeto sai do
  `content-visibility`, o Chromium repinta também OUTROS objetos visíveis. Um objeto que está no meio de
  uma animação nesse quadro guarda a pintura daquele estado até algo repintá-lo. O efeito mudou a tela em
  3 dos 83 slides dos jogos que revelam objetos pela timeline: ep2 s948 (imagens de um grupo no meio do
  "balanço" ficam um pouco mais serrilhadas), ep2 s994 (letras do typewriter com zoom) e ep2 s1111 (texto
  no meio de esmaecer). A diferença só se vê com zoom. Duas mitigações foram validadas e estão em
  Pendências; a decisão depende do Android.
- **Cópias do DOM de um objeto** (correção r3 da onda 2): o estado "oculto" de um `.nv-o` são DUAS
  propriedades inline, `visibility: hidden` e (quando pulado) `content-visibility: hidden`. Uma cópia
  (`el.cloneNode(true)`) leva as duas, na raiz e nos descendentes ocultos. Para MOSTRAR a cópia, tire as
  duas da raiz dela (`style.visibility = ''` e `style.removeProperty('content-visibility')`). Trocar só a
  `visibility` deixa a cópia pulada, sem desenho nenhum (medido no Edge: 0 px). Os descendentes ocultos
  da cópia continuam ocultos, o que está certo. A cópia é DOM solto: o render não a conhece (sem handle,
  `hitTest` ou `dispose` próprios). O único consumidor hoje é o `clone()` dos módulos (T10, Pedido).
  Descartados como contorno só no render: (1) trocar o estilo inline por uma regra de folha
  `.nv-skip[style*="visibility: hidden"]` — funciona no Edge (cópia mostrada deixa de ser pulada,
  `local/.cache/followups-fix/r3/attrsel.ts`), mas casa com o TEXTO serializado do atributo `style`
  (um `backface-visibility: hidden` inline casaria, um `setAttribute('style', 'visibility:hidden')` não)
  e troca o mecanismo das medições de pixels e do A/B (Critérios 3), que teriam de ser refeitas;
  (2) sobrescrever o `cloneNode` do elemento ou vigiar o DOM com `MutationObserver` — esconde o contrato
  e não cobre outras formas de cópia. A correção de uma linha no consumidor mantém um contrato só,
  explícito e testado.
- **Geometria memorizada** (onda 2): `shapeGeometry` guarda o resultado por preset + caixa + ajustes
  (até 2 048, o mais antigo sai) e, na forma livre, por objeto de geometria + caixa. O resultado é
  compartilhado e só leitura.
- **`setVisual`**: `tx/ty` em pt do PALCO, convertidos para o referencial do pai (filho de grupo girado
  anda na direção certa); `rot` somado à base; `sx/sy` multiplicam o espelho; só `transform`, `opacity`,
  `visibility` e `clip-path`. Em partes (`textParts`) a translação é convertida para o referencial do
  BLOCO de texto = objeto e grupos × `tl.linear` (rotação do corpo, `vert270` = 180°, contra-espelho);
  o fundo usa o referencial do objeto. `measuredBounds()`/`hitTest` usam a pose ANIMADA atual.
- **Texto** (`text.ts`): parágrafos em blocos, trechos em `<span>` com o estilo efetivo; pilha
  `cssFontStack` (substituta → autorada → genérica), `weight`/`sizeAdjust` da substituta; px = pt;
  `.nv-p` com `font-size: 0` (a maior fonte da linha manda, parágrafo vazio usa o `endStyle`);
  `lineSpacing.pct` = 1,2 × pct (aproximação do protótipo); `kern` ausente = sem kerning; sem quebra
  (`wrap: false`) = linha flexível centralizada pelo alinhamento; âncora = `justify-content`; `autofit:
shape` mantém a altura gravada com `overflow: visible`; `normal` aplica `fontScale` e
  `lineSpaceReduction`; `tab-size` = `tabSize` (72 pt); `tabs` explícitas aproximadas pelo `tab-size`;
  marcadores (`char`, números automáticos nos esquemas comuns); contra-espelho (`scaleX(-1)`) quando o
  determinante acumulado é negativo (flipV vira 180°); efeitos de trecho (contorno = `-webkit-text-stroke`,
  sombra/brilho = `text-shadow`, realce, caps, espaçamento, sobrescrito); preenchimento de texto
  (gradiente/imagem/ladrilho) = fundo do bloco de texto com `background-clip: text`, caixa = retângulo de
  texto da forma. **Sombra/brilho de trecho com preenchimento especial** = `filter: drop-shadow()` no
  bloco de texto (brilho 2×, depois a sombra; depois os efeitos da forma sem pintura): `text-shadow` é
  pintado POR CIMA do fundo recortado e escurecia o gradiente (título de fim de capítulo do ep3 s2880).
  Os 24 corpos com preenchimento especial dos jogos têm um só trecho, então o filtro do bloco é exato;
  com trechos de efeitos diferentes vale o 1º trecho especial que tenha efeito (aproximação).
- **Sem ligaduras** (`font-variant-ligatures: none` na folha base): o PowerPoint não aplica ligaduras
  padrão ("fi" sai f + i com o pingo — conferido no Salve s749, Rubik); e assim o texto dividido tem os
  mesmos glifos do texto inteiro.
- **`textParts()`**: letras/palavras pela MESMA definição do runtime (`iterationUnits`); palavras e
  letras viram `inline-block` (transformáveis); uma palavra pode atravessar trechos (um `.nv-w` com dois
  estilos) e um GRAFEMA também (marcas combinantes noutro trecho entram na mesma `.nv-ch`, com o estilo
  do próprio trecho — caso real no ep1, texto "zalgo"). **Layout preservado** (`alignSplitLayout`):
  `inline-block` perde kerning entre letras e as quebras DENTRO da palavra (hífen, palavra maior que a
  linha) — isso mudava a quebra de linha de falas reais com typewriter (Salve, ep1). Por isso, antes de
  dividir, mede cada letra no texto inteiro (`Range`), e depois reproduz: `<br class="nv-brk">` onde as
  linhas quebravam (no meio da palavra, a palavra fica `inline`, `.nv-wi`, e perde a transformação
  própria; as letras continuam transformáveis), parágrafo `pre` alinhado à esquerda, marcador no lugar
  medido e `margin-left` (na palavra para a 1ª letra dela, senão na letra) levando cada letra à posição
  medida. Sem layout (happy-dom) nada disso acontece. Com fontes ainda carregando, refaz quando elas
  terminam (medindo em `.nv-flow`: partes `inline`, frações de px de diferença). Fica de fora (divisão
  simples, como antes): parágrafos RTL ou com letras RTL, com tabulação, corpos verticais ou em colunas,
  e slide fora do documento no momento do `textParts()`.
- **Formas**: `resolveGeometry` (`@vnbobo/geometry`); erro → retângulo + aviso único no console.
  Modos de caminho `darken*/lighten*` = camada preta/branca com 20 %/40 % por cima (medidas do T01).
  Gradientes linear (`scaled`, `rotateWithShape`), radial e `rect/shape` (radial elíptico, aproximação),
  `tileRect`; padrões `pattFill` = bitmap 8×8 de 0,75 pt; imagem esticada (`stretchInsets`) ou ladrilho
  em pt (`align`, `flip`, deslocamento) via `<pattern>`; contorno com `dash` (múltiplos da largura),
  `cap`/`join`, pontas (marcadores), `align: in` (traço duplo recortado), `width: 0` = 1 px de TELA
  (`vector-effect: non-scaling-stroke`), contorno em gradiente.
- **Contorno COMPOSTO** (`Line.compound`, `paint.ts` `compoundStroke`): um traço só com a largura que
  cobre as faixas, recortado por uma máscara SVG que mantém só a tinta (pintada por LADO — fora =
  retângulo grande menos a área, dentro = a área, via `clipPath` par-ímpar). Faixas de fora para dentro
  (`COMPOUND_BANDS`): `thickThin` = 3/5 grossa, 1/5 vão, 1/5 fina — CALIBRADO no ep1 s703 (as 41
  molduras de 18 pt dos jogos; medido 0,60/0,20/0,19 e 0,60/0,19/0,21); `thinThick` = espelho; `dbl`
  1/3 cada e `tri` 1/6, 1/6, 2/6, 1/6, 1/6 por analogia [A VERIFICAR, sem caso real]. Posição: em
  IMAGEM a moldura fica INTEIRA por fora da foto (medido no ep1 s703: 11,9–12,2 px de 12 entre a borda
  da foto e o fim da moldura, nas bordas de baixo e da esquerda); em forma, centrada (especificação;
  sem caso real) e `align: in` para dentro. Caminho aberto (preset `line`, arcos) = linha simples.
- **Efeitos** (`effects.ts`): sombra externa = `drop-shadow()` (`rotateWithShape: false` desconta
  rotação/espelho do deslocamento); brilho = 2 `drop-shadow`; sombra interna = filtro SVG pelo ALFA
  (formas: nos caminhos; **imagens**: numa camada `.nv-imgfx` em volta do recorte, por cima da foto e
  por baixo do contorno — segue a máscara e a silhueta de PNG recortado: o PNG recortado do ep2 s330 com
  `box-shadow: inset` escurecia o retângulo inteiro) com a região do filtro dimensionada pelo desfoque
  (folga ≥ 1,5 × blur + dist: as fotos do ep2 têm blur 100 pt em caixas de ~230 × 156, e a região fixa
  de 10 % enfraquecia a sombra); `softEdge` =
  máscara CSS (imagem retangular) ou filtro SVG; `reflection` = `-webkit-box-reflect`. **Sombra em
  PERSPECTIVA** (`sx/sy/kx/ky`: 269 imagens no ep1, 79 no ep2, 389 no JANTAR, todas `p:pic`) = camada
  própria por baixo da pintura: cópia da pintura → silhueta colorida e desfocada (filtro SVG) → M = S·K
  (inclinação, depois escala) em torno do ponto `align` → deslocamento; com `rotateWithShape: false` M
  vale no referencial do slide (M_local = N⁻¹·M·N). Em grupos e texto, aproximada pelo `drop-shadow`.
- **Câmera 3D** (`scene3d` de forma, grupo e texto): CSS `perspective(d) rotateZ(−rev) rotateX(−lat)
rotateY(−lon)` — CALIBRADO nos renders do PowerPoint (ver Critérios); ortográficas/isométricas sem
  `perspective()`; d = (altura do palco / 2) / tan(fov / 2), fov padrão 45°. Câmera sem `a:rot` usa a
  rotação do preset (`CAMERA_PRESETS`, 3 presets conferidos nos renders). Extrusão/bisel (`sp3d`) não
  são desenhados (diferença aceita; candidatos a `raster`).
- **`raster`** não `stale`: `img.nv-raster` na `box` (ou na caixa) NO LUGAR de pintura + texto (o
  texto fica no DOM, `opacity: 0`); `stale` ou `setText` → vetor. Toque = caixa do raster.
- **Imagens**: `<img>` com URL de `assets.imageUrl(ref, displayPx)` (operações de cor já assadas);
  `crop` (inclusive negativo) por contêiner `overflow: hidden`; `alpha` → `opacity`; máscara não
  retangular por `clip-path: path()`; `ImageObject.fill` pintado POR BAIXO (recortado pela geometria);
  `stretchInsets` posiciona a imagem; contorno por cima. Fundo do slide: sólido em CSS, `none` = preto,
  imagem/gradiente/padrão/ladrilho num `<svg>` do tamanho do palco; com `overlay` (sobreposição da
  pausa), nenhum fundo (raiz transparente).
- **Mídia**: `<audio>`/`<video>` (`playsinline`, `loop`, volume; `preload` só no modo `player`);
  `hideWhenStopped` acompanha os eventos do elemento; o runtime toca. `dispose()` para e libera SÓ a
  mídia que ainda está DENTRO da raiz do slide. **Regra para o runtime (T10, canal carry):** para tocar
  entre slides, MOVA o elemento da raiz para outro contêiner NO DOCUMENTO antes do `dispose` (é o que o
  T10 faz). Um elemento desanexado também é poupado pelo render, mas NÃO continua tocando: pela
  especificação HTML, mídia removida do documento é pausada pelo navegador (medido pelo T10 no Edge,
  Pedido 6 dele; o texto antigo daqui e do comentário de `dispose()` dizia o contrário — corrigido na
  correção r3 da onda 2, sem mudar comportamento).
- **Controles**: `textInput` = `<input>` (`data-variable`, `maxLength`, `inputMode` numérico,
  desabilitado fora do modo `player`); `label` = texto com template (`interpolate`), reavaliado no
  `refresh()`; sem `style` (opcional no formato), `label` usa a mesma fonte padrão do `textInput`
  (pilha de Arial, 0,55 × altura, preto) — a folha base zera a fonte no slide.
- **Teste de toque** (`hit.ts`, regra normativa): folha PINTADA mais de cima com a pose animada
  (invisível, opacidade animada 0, mídia `hideWhenStopped` parada, `hit: 'none'` no objeto ou num
  ancestral e filhos sob `raster` são transparentes); **link de trecho primeiro** (`Run.link`, FORMATO
  §6.2): ponto sobre um trecho da folha com link da interação pedida devolve `painted` = `target` = a
  forma e `link`, vencendo a ação da própria forma e a dos grupos (como no PowerPoint); área do trecho
  = os retângulos de linha dos `.nv-r` dele, medidos no navegador (`getClientRects` com o pose zerado,
  convertidos pela transformação 2D do bloco de texto — rotação, `vert270`, contra-espelho — e pela
  pose animada do objeto; câmera 3D ignorada como nos objetos); sem layout (happy-dom) = o retângulo do
  texto inteiro para o 1º trecho com link. Depois, interação procurada na folha e nos grupos ancestrais
  (gatilho de sequência interativa conta como clique); sem interação → `null` (TAPA os de baixo);
  desabilitado tapa e não dispara; `uiOnly` = precisa haver `ui` entre a folha e o dono (no link de
  trecho, a própria folha); `hit: 'auto'` por tipo (imagem/mídia = máscara ou caixa, ignorando alfa;
  forma com preenchimento, até alfa 0 = geometria; sem preenchimento = contorno com tolerância de 3 pt
  e retângulo do texto; controle/hotspot = caixa). Geometria achatada em polígonos, sem layout do DOM:
  par-ímpar DENTRO de cada caminho e **UNIÃO entre caminhos** (como o SVG pinta: a dobra do
  `foldedCorner` e os olhos do `smileyFace` voltaram a ser tocáveis); a máscara de imagem com vários
  caminhos também é a união (`clipPath` SVG). **Ampliação no toque**: só clique, só quando o teste
  normal deu `null`. Se a folha pintada no ponto tem trechos com link (e nenhuma interação própria), só
  eles podem ser ampliados (trecho pequeno dentro da própria forma — o caso do painel do ep3 s2743).
  Senão, candidatos = objetos com clique e trechos com link de clique, menores que `minTargetPt`, cuja
  caixa ampliada contém o ponto e que estão ACIMA do objeto pintado no ponto; vence o mais próximo.
  Interpretação de "só onde não há outro objeto pintado" (FORMATO §6; Pedido para emendar o texto
  normativo): um fundo pintado SEM interação por baixo (o cenário em tela cheia do SUB) não impede a
  ampliação; um objeto pintado por cima, ou um com interação própria no ponto, impede. Sem essa
  leitura, nenhum slide do SUB teria ampliação (o cenário é um objeto pintado em todo ponto).
  `uiOnly` na ampliação segue a mesma regra do toque direto (Pedido 5 do T09).
- **`refresh()`**: reavalia `visibleWhen`/`enabledWhen` (`evaluate`) e rótulos com template.
- **Ciclo de vida**: `dispose()` idempotente remove a raiz, os listeners de mídia, as fontes de imagem e
  esvazia os mapas; nenhuma consulta por seletor fica presa ao documento (ver Critérios, memória).
- **Modos**: `player` (interativo), `editor` (campos desabilitados), `still` (captura).

## Critérios de pronto (PLANO_F0 T08) — medidos

Medições feitas com o projeto importado pelo importador ATUAL (originais só lidos) numa pasta de rascunho
fora do repositório, montado pelo `@vnbobo/render` no **Edge** (playwright-core, `channel: 'msedge'`,
640×360, fontes livres do `@vnbobo/fonts`, imagens pelas variantes do `@vnbobo/assets`
`variantOnDemand`) e comparado com `local/renders/<key>/sNNNN.png` (pixelmatch, threshold 0,1).

1. **Fixture `minimal` monta sem erro em happy-dom e no Edge** — happy-dom: teste "fixture minimal:
   monta 4 slides…" (um handle por objeto, ids, palco 960×540). Edge: 4 slides, **0 erros/avisos de
   console**, capturas conferidas a olho (botão com preset+ajuste+contorno+sombra, grupo "Next" com filho
   girado 90° e espelhado = seta para cima, fala com dois estilos).
2. **Slides reais do ep3 visualmente corretos (20 slides)** — conferidos lado a lado com o PowerPoint:
   2, 4, 6, 7, 40, 42, 60, 80, 100, 116, 118, 120, 132, 142, 153, 175, 200, 225, 250, 268, mais os piores
   (3, 125, 129, 138, 144, 152, 272). Corretos; diferenças restantes = fontes substitutas (largura/peso:
   Trebuchet→Fira Sans, Ink Free→Patrick Hand, Algerian→Cinzel Decorative; o render do PowerPoint também
   usou reserva no Algerian), emoji colorido × monocromático, extrusão/bisel 3D não desenhada, e o que o
   IMPORTADOR esconde de propósito (pausa do ep3 s3 sem o fundo e as cartas = 86 %; vitórias do ep1).
   **Números**: ep3 inteiro (272) diferença média **3,22 %** (mediana 2,80 %), **0 erros de console**;
   depois da rodada de correção **3,20 %** (mediana 2,80 %; nenhum slide piorou mais que 0,02 ponto;
   s272 9,03 → 8,46 % com o título em gradiente azul igual ao do PowerPoint);
   ep1 inteiro (1 071) média **5,14 %** (mediana 2,48 %; era 6,01 % antes das correções desta tarefa;
   **5,01 %**, mediana 2,45 %, depois da 2ª correção — contorno composto e sombra interna de imagem);
   ep2 inteiro (1 125) média **3,68 %** (mediana 2,54 %); todos com **0 erros de console**; JANTAR em
   amostra (8 slides com sombra em perspectiva) 1,3–6,4 %; Salve em amostra (21 slides, 1 a cada 40)
   média 4,47 %. Os maiores desvios do ep1/ep2 NÃO são do
   render: vitórias/pausas escondidas pelo perfil, `useBgFill` e `duotone` (Pedidos), fala removida
   (Pedidos). Lançador (5 slides): título com textura em
   ladrilho no texto bate com o PowerPoint (a decisão "caixa = retângulo de texto" não é distinguível
   ali: as margens são 0).
3. **Montar 173 shapes < 50 ms no Edge** — **CUMPRIDO para a montagem (`renderSlide`), NÃO para
   montagem + layout na 1ª montagem; no celular, nenhum dos dois.** Maior slide do SUB (ep3 s3 e ep1
   s4, 173 objetos). O caso REAL do player é a 1ª montagem de cada slide (JIT aquecido por outros
   slides, mas este slide nunca montado): medido na 2ª correção montando 30 outros slides do ep3 e
   depois o s3 uma vez, 5 páginas novas (`perf2`, o mesmo método da revisão): `renderSlide`
   **14–35 ms** (mediana 17 ms) e montagem + estilo + layout forçado **45–74 ms** (mediana 55 ms; ~29 ms
   são layout do texto). Com CPU 4× mais lenta (emulação de celular): montagem **122–204 ms** (mediana 134) e montagem + layout **319–414 ms** (mediana 336). (A revisão mediu no mesmo método 19,5–29 /
   53–76 ms e 164–213 / 412–473 ms.) O número antigo do relatório ("132 ms com 4×", 8,3 / 13,5 ms no
   computador) era a mediana de 40 REMONTAGENS do mesmo slide — caso que o player não faz; fica só
   como regime: `renderSlide` 8,3 ms, montagem + layout 13,5 ms (pior 98 ms = 1ª montagem). Ver
   Pendências (F1). Teste de toque: 0,011 ms por chamada (0,089 ms com 4×); sobre um link de trecho,
   com a medição do layout, 0,032 ms.

   **Onda 2 (pendências pequenas, 12/10/2026) — preparação para o celular.** Onde ia o tempo (perfil de
   CPU do Edge na 1ª montagem do ep3 s3 com CPU 4×, JIT aquecido por 30 slides, 4–5 páginas novas): o
   slide é a PAUSA do ep3 — 173 objetos, **149 ocultos na montagem** (cartas, telas do inventário…), 1 462
   elementos — e metade do custo era estilo + layout de conteúdo que nem aparece (`get offsetHeight`
   262 ms); o JS da montagem (~200 ms) é espalhado (pintura 85, texto 60, geometria 27, nenhuma função
   dominante). Feito o que era barato: (1) `content-visibility: hidden` nos objetos ocultos (ver Regras,
   "Oculto = conteúdo pulado"); (2) geometria memorizada (resolver presets caiu de ~13 % para ~6 % do JS
   da montagem). Medido em A/B ALTERNADO na mesma sessão (5 pares; "antes" = o mesmo render tirando o
   `content-visibility` antes do layout; máquina compartilhada com outros agentes, por isso os absolutos
   estão acima dos da 2ª correção):

   | Slide (Edge, 1ª montagem)                                    | montagem + layout: antes → agora (medianas) | 1º quadro: antes → agora |
   | ------------------------------------------------------------ | ------------------------------------------- | ------------------------ |
   | ep3 s3, pausa (173 obj.), CPU 4×                             | 430–820 (722) → 213–489 (**341**) ms        | 834 → **382** ms         |
   | ep3 s3, sem limitação de CPU                                 | 67–92 (84) → 26–60 (**44**) ms              | 95 → **47** ms           |
   | ep1 s4, pausa do ep1 (173 obj.), CPU 4×                      | 414–801 (582) → 182–447 (**402**) ms        | 626 → **414** ms         |
   | ep3 s100, slide comum (11 obj., 0 ocultos), CPU 4×, 10 pares | 18 → 18 ms (igual, ruído)                   | 30 → 34 ms (ruído)       |

   Fica a montagem em JS (~130–380 ms com 4× na pausa, mediana ~265; ~20–35 ms no computador) — ver
   Pendências (F1). **Mesma imagem e mesmas medições** (Edge, `still`, captura de cada slide com e sem o
   `content-visibility`): ep3 272 slides (159 objetos pulados), ep1 1 071 (933), ep2 1 125 (314): pixels
   IGUAIS em todos, fora 2 slides com GIF animado (ep3 s138, ep1 s365 — 0 objetos pulados neles: o
   quadro do GIF muda entre as duas capturas); `partBounds` da 1ª e da última letra de **5 444** textos
   divididos (600 + 2 665 + 2 179) com diferença **0 pt**; 0 erros de console. Scripts em
   `local/.cache/pend-onda2/harness/` (`perf3.ts` perfil, `perf4.ts` A/B, `cvcheck.ts` conferência).

   **Com a timeline do runtime** (revisão adversarial da onda 2 + correção; `compileTimeline`/`sampleTimeline`
   reais + `setVisual`, A/B com e sem `content-visibility`):
   - Nos 2 468 slides, amostrados em 5 instantes: 0 erros de console e 0 diferença de `partBounds`.
   - **A revisão errou o A/B quadro a quadro.** Ela tocou a timeline logo depois da montagem e comparou
     os dois braços entre si. Assim, no ep2 s948, os DOIS braços ficavam com a pintura velha (4 310 px
     cada) e a diferença entre eles dava 0. Na correção, cada braço é comparado com o próprio estado final
     mostrado direto. Antes de tocar, `t = 0` é aplicado na montagem e pintado, como o `GameRuntime` faz
     (`applySample(0)` + transição). Medi os 83 slides que revelam objetos pela timeline (ep1 44, ep2 32,
     ep3 7), quadro a quadro, com fases de 0 e 7 ms. O `content-visibility` muda a tela final em **3
     slides do ep2, todos reproduzíveis**:
     - s948: imagens de um grupo, 4 310 px, Δ 134.
     - s994: letras do typewriter, 788 px, Δ 74.
     - s1111: texto de uma caixa, 497 px, Δ 78 (sem `content-visibility`: 115 px, Δ 1).

     ep1 e ep3: 0. Nos 3, a diferença é serrilhado ou antisserrilhado um pouco diferente nas bordas, visível
     só com zoom.

   - **Causa (isolada no s948).** Quando um objeto sai do `content-visibility`, o Chromium repinta
     também os VIZINHOS visíveis. No s948, a imagem `/10` aparece em t ≈ 512 ms com o grupo vizinho girado
     −0,4° no "balanço". No s994, uma imagem aparece com as letras no meio do zoom (`sx` 0,46–0,96). No
     s1111, duas imagens aparecem com o texto no meio de esmaecer ou mover. Cada vizinho guarda a pintura
     daquele estado. No s948, quatro testes isolam a causa:
     - Manter o `/10` oculto naquele quadro: 0 px.
     - Tirar só a rotação do grupo naquele quadro: 0 px.
     - Qualquer rotação ou escala do vizinho reproduz o defeito, até 0,01° ou `sx` 0,999.
     - Forçar UMA nova pintura do grupo quando ele volta à pose neutra corrige: 4 310 → 0 px. Pode ser no
       `.nv-o`, nos filhos ou nas `<img>`.

     Sem o `content-visibility`, repintar as imagens com o grupo girado causa o mesmo defeito, e tocar
     sem pintar `t = 0` antes deixa os dois braços com a pintura velha. Ou seja, o defeito é do Chromium
     com conteúdo repintado no meio de uma animação; o `content-visibility` só acrescenta repinturas, uma
     a cada revelação.

   - **Mitigações validadas** (ver Pendências):
     - (a) Repintar quando a pose volta ao neutro: validada só no s948 (0 px). Cobre rotação e escala, não
       o esmaecer do s1111.
     - (b) Tirar o `content-visibility` de todos os objetos depois do 1º quadro: s948 e s994 dão 0 px, e o
       s1111 fica igual ao braço sem `content-visibility` (Δ 1). O ganho da 1ª montagem continua, mas o
       custo de estilo e layout dos ocultos vai para depois do 1º quadro.
   - Revelações por AÇÃO (mundo: `show`/`hide` nos menus) ficam fora dessa varredura. Elas só causam o
     defeito se algo estiver animando naquele momento.
   - "Mesma imagem", portanto, vale para o `still` e para 80 dos 83 slides com revelação na reprodução.
     Scripts em `local/.cache/review-FOLLOWUPS/` (`abshot.ts`, `blur.ts`) e
     `local/.cache/followups-fix/` (`exp1`–`exp18.ts`; A/B correto: `exp12.ts`; varredura: `exp13.ts`).

Outros números medidos:

- **Câmera 3D calibrada**: carta em perspectiva do ep1 s163 (lat 327,6°, lon 329°, rev 10°): ajuste dos
  4 cantos com erro RMS de 7,9 pt (d ≈ 750 pt) — o melhor das 48 combinações de ordem/sinal entre as que
  acertam os casos ortográficos (a seguinte fica em 11,3 pt; as que ajustam melhor, 6,8 pt, invertem a
  inclinação dos casos ortográficos); texto 3D do ep3 s132 e cartas isométricas do ep1 s119 /
  ep2 s505 com a inclinação certa; presets `isometricOffAxis2Left` (ep2 s5, s513), `isometricOffAxis1Right`
  (ep2 s44: diferença 1,7 % → 1,0 %) e `isometricRightUp` (ep2 s454). Diferenças: ep1 s163 8,8 → 6,2 %,
  s172 4,8 → 2,1 %; ep2 s43 7,4 → 5,0 %; ep3 s132 8,3 → 7,2 %.
- **Sombra em perspectiva**: ep2 s505 12,3 → 9,7 % (sombras deitadas no chão iguais às do PowerPoint).
- **Integração em happy-dom** (`test/real-project.test.ts`, série SUB inteira): **2 473 slides, 30 909
  objetos, 105 173 letras** montados, com toque numa grade, `textParts()` e `dispose()`, em 22,8 s, sem
  erro e com a memória estável (a versão anterior com `querySelectorAll(':scope > …')` crescia ~2 MB por
  slide no happy-dom por causa do cache de seletores; trocado por filhos diretos). Também nos outros dois
  jogos: JANTAR 1 046 slides / 10 341 objetos / 42 743 letras (5,9 s) e Salve 821 / 6 615 / 39 589 (5,1 s).
- `partBounds()` no Edge: igual com e sem animação do objeto, da palavra e da letra (o objeto animado
  mede 128 px de largura na letra; a medida base não muda).

Rodada de CORREÇÃO (revisão adversarial; medições no Edge com os projetos atuais em `local/.cache`):

- **Links de trecho** (ep3 s2743, painel sem `on` com dois trechos com link — `next` e `goto` do
  menu; o 1º é o único caminho para o slide seguinte): antes 0 pontos alcançáveis; agora a varredura da forma (grade de 2 pt) acha o 1º link
  exatamente na caixa do trecho (602–690 × 362–398 pt; o `<span>` mede 602,2 × 360,2, 90 × 39) e o 2º
  em 618–676 × 400–436; fora deles a forma tapa; com a forma animada (`tx` 30) o link anda junto; com
  `textParts()` (alinhamento) a área continua a do trecho; toque ampliado (53 pt) logo abaixo do 2º
  trecho acha o link. Integração happy-dom: SUB 1/1 forma com link de clique alcançável.
- **Gradiente no texto + sombra/brilho** (ep3 s272): letras azuis como no PowerPoint (antes
  acinzentadas); diferença do slide 9,03 → 8,46 % (o resto é fonte substituta mais fina com contorno
  branco de 3 pt).
- **`textParts()` = layout do texto inteiro** (sonda letra a letra: posição de cada caractere antes ×
  depois de dividir), só nos alvos REAIS de typewriter (efeitos com `iterate`): ep1 488 slides, pior
  **0,02 pt** (antes 503 pt — "espaço-tempo" quebrava no hífen e passou a não quebrar); ep2 677, pior
  **0,12 pt** (fora 1 slide com texto árabe, pulado de propósito: 548 pt, igual a antes); Salve 711, pior
  **0,22 pt** (antes 820 pt: kerning da Rubik e ligadura "fi" mudavam a quebra de linha em 9 slides e
  deslocavam até 9 pt em dezenas); ep3 154, pior **0,05 pt**. (A causa NÃO era altura de linha — a
  sonda mostrou deslocamento vertical 0 —, e sim kerning/ligaduras/quebras dentro da palavra.) Dividindo TODOS os textos do ep3 (modo
  do harness): pior 0,17 pt; captura "dividido × inteiro" média **0,01 %** e pior **0,17 %** (s129;
  antes 0,10 % / 2,4 %), 0 erros de console. Custo do `textParts()` com o alinhamento: 1,4–4 ms
  (falas de 44–139 letras).
- **Caminhos múltiplos**: `foldedCorner`/`smileyFace` sem pontos pintados perdidos (antes 24 e 44 na
  grade de 4 pt).

2ª rodada de CORREÇÃO (mesmo harness da revisão, com os projetos importados por ela em
`local/.cache/review-T08/r2/`; Edge, 640×360, variantes do `@vnbobo/assets`):

- **Contorno composto + sombra interna de imagem** (molduras do ep1 s696–719, 41 fotos com `thickThin`
  18 pt + `innerShdw` 6 pt): média dos 24 slides **9,65 → 3,77 %** (s703 14,8 → 4,8 %); perfil de
  luminância atravessando a moldura igual ao do PowerPoint (grossa, vão branco, fina, foto escurecida
  na borda). Sombras internas do ep2 (s317–349 e s1119, 34 fotos, blur 100 pt): **5,07 → 3,39 %**
  (s1119 8,4 → 6,4 %; o PNG recortado do s330 só ficou certo com o filtro pelo ALFA).
- **ep3 inteiro**: 3,20 % (mediana 2,80 %), nenhum slide mudou mais que 0,1 ponto, 0 erros de console.
- **ep1 inteiro**: 5,14 → **5,01 %** (mediana 2,46 → 2,45 %), 0 erros de console; 24 slides melhoraram
  (os das molduras). 37 slides do fim (s1032–1070) ficaram 0,15–0,3 ponto acima dos números da
  revisão, mas NÃO pelo render: o DOM deles não passa pelo código mudado (imagens simples e um contorno
  simples), a máscara da diferença é só borda da imagem de fundo em tela cheia, e um navegador novo com
  o PRÓPRIO cache de variantes da revisão reproduz os meus números (s1032 2,11 %, a revisão 1,83 %) —
  eram os últimos slides da captura dela (ambiente de captura).
- **Sobreposição** (`overlay`): pausa do ep3 (s2229) montada por cima do s2609 no Edge = raiz
  transparente, slide congelado visível por baixo, véus `#0000004D` por cima, 0 erros de console.
- **Integração happy-dom** (`real-project.test.ts`) com os projetos ep1 e ep2 da revisão: passa.

## Testes

`test/render.test.ts` (happy-dom): montagem da fixture; fundos (e sobreposição `overlay` sem fundo);
convenção de grupos (`worldBounds`);
texto (pilha de fontes, px = pt, `endStyle`, kerning, âncora, `wrap: false`, espaçamento, `tab-size` 72,
marcadores); contra-espelho; `textParts` (`iterationUnits`, palavra entre trechos, grafema entre trechos,
idempotência, sem layout = sem alinhamento, `alignSplitLayout` com layout simulado: quebra forçada no
hífen, palavra `inline`, kerning, alinhamento centralizado, marcador, desfazer, texto RTL fora);
imagem (crop negativo, alpha, `colorOps` na referência), `ImageObject.fill` + `stretchInsets` +
máscara; sombra interna de imagem (camada com filtro pelo alfa, região com folga do desfoque, máscara
não retangular dentro da camada); contorno composto (faixas `thickThin`, por fora na imagem, centrado
na forma, caminho aberto = linha simples); preenchimentos (sólido com alfa 0, gradientes, ladrilho em
pt espelhado, padrão, linha `width: 0`); efeitos (inclusive gradiente no texto com sombra/brilho como
`drop-shadow` do bloco); folha base (sem ligaduras); mundo (precedência, `visibleWhen`, `refresh`),
`effectiveOverride` do formato contra uma tabela CONGELADA dos resultados da referência do runtime;
`setVisual` (grupo girado), partes (letra com o objeto oculto pela timeline; NUNCA com o mundo ou um
grupo ancestral escondendo, inclusive depois — recálculo ao mudar a visibilidade; translação pelo
referencial do bloco com `vert270`, rotação do corpo e espelho), oculto = `content-visibility: hidden`
(base, mundo, grupo, timeline; nunca depois de `textParts()`; de volta depois de `setText`), cópia do
DOM de objeto oculto (leva `visibility` E `content-visibility`, na raiz e nos descendentes ocultos;
mostrar = tirar as duas da raiz; o descendente oculto continua oculto — contrato do Pedido ao T10), geometria
memorizada (preset/caixa/ajustes; forma livre por objeto), mutações de mundo; `raster`; `scene3d` (convenção
calibrada, presets, inclinações dos casos reais); sombra em perspectiva (camada, filtro, matriz,
`align`, objeto girado com `rotateWithShape: false`, troca de imagem); controles (rótulo sem estilo com
fonte padrão) e mídia; `dispose` (mídia, listeners, carry movido para outro contêiner OU desanexado);
`ready`; teste de toque (contorno × área,
PNG transparente, botão invisível, tampa, `hit: 'none'`, grupo, ampliação, pose animada, `uiOnly`
(também na ampliação: `ui` acima do dono não vale),
desabilitado, gatilho, hotspot, polígonos, links de trecho sem layout e com layout simulado — área por
trecho, precedência sobre a ação da forma, espelho, pose animada, ampliação dentro da forma e sobre
fundo —, mídia `hideWhenStopped` parada transparente, UNIÃO de caminhos em `foldedCorner`/`smileyFace`
e na máscara de imagem, distância a polilinha de um ponto); palco; fontes. `test/real-project.test.ts`:
integração `skipIf` com `local/projects/subteste` (ou `VNBOBO_RENDER_PROJECT`), agora também
conferindo que os links de trecho visíveis são alcançáveis.

## Desvios

- `src/index.ts` (onde estavam os stubs): as funções viraram reexportações dos módulos (`slide.ts`,
  `stage.ts`, `fonts.ts`) com os MESMOS nomes e assinaturas; interfaces intactas. **Aditivo**:
  `SlideView.refresh()` (o runtime chama quando variáveis mudam, para `visibleWhen`/`enabledWhen` e
  rótulos com template — sem ele a única saída seria remontar o slide). Pedido de registro abaixo.
- `effectiveOverride`: a implementação única mora no formato (`@vnbobo/format`, `rules.ts`, movida pelo
  arquiteto no fim da onda 1); `node.ts` só a reexporta para os testes, que a conferem contra uma
  tabela congelada dos resultados da referência do runtime.
- `pointer-events: none` no slide inteiro (o toque é sempre `hitTest`); só campos de texto recebem
  eventos do DOM.
- `HitResult.link`: hoje no barril (o arquiteto acrescentou); `LinkedHitResult` (`hit.ts`) é sinônimo.
- ~~Aditivo fora do barril: `overlay` (`OverlayRenderContext`)~~ e ~~`imageUrl` em px de tela~~ —
  resolvidos no fim da onda 1 (`RenderContext.overlay` e `displayPt` no barril); a extensão local saiu
  na onda 2.
- **Mudança visível**: `font-variant-ligatures: none` em todo o texto (fidelidade ao PowerPoint; ver
  Regras).

## Pendências

- **T10 (antes da F2b): clone de molde oculto nos módulos** (Regras, "Cópias do DOM"; Pedido abaixo).
  Até o `clone()` de `runtime/src/dom/module-host.ts` tirar o `content-visibility` da cópia, o padrão
  `ctx.obj('Molde').clone()` + `visible = true` com um molde OCULTO não desenha nada (Edge: 0 px).
  Hoje nenhum módulo real clona; os minigames que usam esse padrão (tiros, inimigos) são da F2b. Se o
  T10 não adotar, a alternativa é o render oferecer um auxiliar de cópia no barril (arquiteto).
- **F1 (celular)**: o estilo/layout dos ocultos saiu da 1ª montagem (onda 2: pausa do ep3 com CPU 4×,
  1º quadro 834 → 382 ms, mediana; ver Critérios 3). O que sobra é o JS de montar o DOM inteiro —
  inclusive dos 149 objetos ocultos da pausa (~130–380 ms com 4×). Próximos passos, em ordem de
  custo/benefício: (a) **T10**: pré-montar o slide seguinte e o `pauseSlide` do capítulo no tempo ocioso
  (`requestIdleCallback`/depois do `ready()` do atual) num contêiner fora da tela — com os ocultos
  pulados, anexar ao palco depois custa pouco; (b) render: construir o conteúdo (pintura/texto) de
  objetos ocultos só quando aparecerem ou forem medidos — mexe em quase todo o `ObjectHandle`
  (`textParts`, `partBounds`, `linkAreas`, `setText`/`setImage`, teste de toque), por isso não entrou
  como "barato"; (c) reaproveitar a visão entre slides com o mesmo palco. Medir no Android real (T12/T13)
  antes de (b).
- **T12/T13 (Android real): repintura de vizinhos ao revelar** (limite do "Oculto = conteúdo pulado",
  Critérios 3). Quando um objeto sai do `content-visibility`, os vizinhos que estão no meio de uma
  animação guardam a pintura daquele estado. Nos jogos isso deixou 3 slides do ep2 levemente mais
  serrilhados ou com antisserrilhado diferente nas bordas: s948, s994 e s1111, visível só com zoom.
  Conferir no celular, com DPR 2–3, se a diferença aparece. Se aparecer, escolher entre as duas mitigações
  validadas no Edge:
  - **(b), recomendada.** Tirar o `content-visibility` de todos os objetos depois do 1º quadro: os 3
    slides ficam iguais ao braço sem `content-visibility`. Pode ser um método do `SlideView` chamado pelo
    player (T10) quando ficar ocioso, em lotes. Como é método novo no barril, vira Pedido ao arquiteto
    quando for decidido. O custo é o estilo e o layout dos ocultos, que hoje saem
    da 1ª montagem e iriam para depois do 1º quadro. Na pausa do ep3 com CPU 4×, a economia medida é de
    130–380 ms (medianas da implementação e da revisão). Medir no Android se o lote trava uma animação.
  - **(a).** Forçar UMA nova pintura do objeto quando a pose volta ao neutro (no s948, 4 310 → 0 px). Cobre
    só rotação e escala, não o esmaecer do s1111, e o truque para forçar a pintura depende do comportamento
    interno do Chromium.

  Não apliquei nenhuma das duas nesta rodada (DECISOES #19: a diferença é de pixel, sem mudar finalidade
  nem legibilidade). Também não está medido se cada revelação, por repintar vizinhos, custa tempo de
  pintura no celular.

- `textParts()` mede o layout: chame com o slide no documento (montado). Fora do documento, a divisão
  é a simples (o layout pode mudar como antes); fontes que carregam DEPOIS são tratadas (realinha ao
  terminar). Texto RTL/vertical/em colunas/com tabulação: divisão simples. Palavra com quebra de linha
  no meio (`.nv-wi`) não aceita transformação própria (as letras aceitam).
- Toque em link de trecho: a área é a das linhas do trecho medidas no navegador; câmera 3D do texto
  ignorada (como nos objetos); hover nunca é ampliado (regra).
- **T12 (fidelidade)**: GIF/WebP animado deixa a captura `still` não determinística (ep3 s138 oscila
  9,0–11,3 %); congelar o 1º quadro (variante estática no `?still=`). Conferir os presets de câmera
  restantes e a distância da perspectiva com outros tamanhos (só há um caso medido).
- Extrusão/bisel/material 3D (`sp3d`) e sombra com perspectiva em grupos/texto: aproximados.
- `tabs` explícitas (`a:tabLst`) aproximadas pelo `tab-size`.
- Contorno composto: só `thickThin` em imagem tem caso real (calibrado); `dbl`/`thinThick`/`tri`, a
  posição centrada nas FORMAS e caminhos abertos (linha simples) ficam [A VERIFICAR na T12].
- Contorno SIMPLES de imagem plana: centrado, mas no PowerPoint sai por fora (ep2 s668; Pedido F1).
- Sombra interna: o desfoque σ = blur / 2 (a mesma conta das outras sombras). A mistura em sRGB
  (como o `box-shadow`) foi testada e ficou pior no total (ep1 s696–719 3,77 → 3,70 %, mas ep2
  s317–349 + s1119 3,39 → 3,67 %): ficou a padrão do SVG (linearRGB).

## Pedidos

Situação na onda 2 (12/10/2026): TODOS os pedidos das rodadas anteriores foram DECIDIDOS pelo arquiteto no fim da
onda 1 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos", linhas do T08; ARQUITETURA §11). O achado do duotom virou pedido do
T06 ao T02 (Pedido 10 de `assets/CONTRACT.md`).

**ATENDIDO pela T13 (13/10/2026; era aberto na correção r3) — ao T10:** no `clone()` de `runtime/src/dom/module-host.ts`,
logo depois de `const copy = el.cloneNode(true) as HTMLElement;`, acrescentar
`copy.style.removeProperty('content-visibility');`. Motivo: a cópia de um molde oculto herda o
`content-visibility: hidden` e o setter `visible` do clone só troca a `visibility` (Regras, "Cópias do
DOM"). Tirar na hora da cópia é o mais simples: a cópia ainda oculta custa só o estilo/layout de um objeto, e
os descendentes ocultos continuam ocultos pela própria `visibility`. Validado no Edge com essa linha numa
cópia do `module-host.ts` (`local/.cache/followups-fix/r3/clone3.ts`): retângulo 0 → 3 724 de 3 724 px,
filho visível de grupo 0 → 3 150 de 3 150 px, filho oculto 0 px — igual à referência sem
`content-visibility`. Teste sugerido em `test/dom-*.test.ts`: clonar um molde oculto, `visible = true`, e
conferir que a cópia não tem `visibility` nem `content-visibility` inline. Alternativa, se o arquiteto
preferir não deixar o T10 depender do DOM do render: um auxiliar de cópia no barril do render.

**Recebidos do T10** (`runtime/CONTRACT.md`, seção T10, "Pedidos"): o 6 (comentário de `dispose()` sobre
mídia desanexada) foi ATENDIDO nesta correção, só documentação. O 3 (`preload = 'metadata'` na mídia do modo
`player`, para não baixar ~19 MB do vídeo do launcher sem tocar) NÃO foi aplicado: fica fora do achado da
revisão e muda rede e tempo de início da mídia. Fica com o arquiteto. O `ready()` não espera mídia, então a
troca não mexe nele.

| Pedido (resumo)                                                                                    | Decisão                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Emendar a regra da ampliação no toque (FORMATO §6) com o texto implementado                        | **ACEITO** (FORMATO §6, `objects.ts`, `HitTestOptions.touch`; T09 já usava, T10 avisado no PLANO)                                                                                                                                                                                       |
| `RenderContext.overlay?: boolean` no barril                                                        | **ACEITO**; **adotado na onda 2** (a extensão local `OverlayRenderContext` saiu; T10 monta o `pauseSlide` com `overlay: true`)                                                                                                                                                          |
| Doc de `AssetResolver.imageUrl`: pt do PALCO                                                       | **ACEITO** (parâmetro `displayPt` no barril)                                                                                                                                                                                                                                            |
| Canal carry: tirar a mídia da raiz ANTES do `dispose()` (T10)                                      | **ENCAMINHADO ao T10** (PLANO_F0, "Entradas da onda 2")                                                                                                                                                                                                                                 |
| Contorno de imagem plana por fora (`Line.align: 'out'` em `p:pic` sem `sp3d`)                      | **ADIADO para a F1** (só ep2 s668, 2,5 %; DECISOES #19)                                                                                                                                                                                                                                 |
| Registrar a mudança em `render/src/index.ts` (stubs → reexportação; `refresh()`; `HitResult.link`) | **ACEITO** (registrado)                                                                                                                                                                                                                                                                 |
| `Scene3D` sem distinguir `a:rot` 0/0/0 explícito de ausente                                        | **RECUSADO até aparecer caso real**                                                                                                                                                                                                                                                     |
| T02: `useBgFill` (83 formas)                                                                       | **JÁ ATENDIDO** pelo T02 (ep1 ~38 % → 1,9 %; ep2 s693 65 % → 2,5 %)                                                                                                                                                                                                                     |
| T05: regra `df-of` apagava a fala do arco 771–858 do ep1                                           | **JÁ ATENDIDO** pelo T05 (regra removida)                                                                                                                                                                                                                                               |
| T06: `duotone` diferente do PowerPoint (~35 %)                                                     | **ENCAMINHADO ao T06**, conferido na onda 2: a fórmula do T06 está certa (ajuste por pixel, erro 0,77/255); a diferença vem da cor `light` resolvida pelo importador (saturação limitada em 1 no `satMod`) — Pedido 10 do T06 ao T02; finalidade e legibilidade mantidas (DECISOES #19) |
| T10: `clone()` dos módulos tira o `content-visibility` da cópia (correção r3)                      | **ATENDIDO** pela T13 (linha em `module-host.ts` + teste em `runtime/test/dom-runtime.test.ts`)                                                                                                                                                                                         |
| Do T10 (Pedido 6 dele): comentário de `dispose()` sobre mídia desanexada                           | **ATENDIDO** na correção r3 (`slide.ts`, Regras "Mídia", comentário do teste; sem mudar comportamento)                                                                                                                                                                                  |
| Do T10 (Pedido 3 dele): `preload = 'metadata'` na mídia do modo `player`                           | **RECUSADO por ora** pela T13 (vídeos dos 3 jogos com 0,3–0,6 MB; reavaliar na F1 com bytes por sessão)                                                                                                                                                                                 |

Atendidos antes (conferidos no código): `HitResult.link?: RunLinkHit` no barril; `InputEvent` com o link do trecho
(`runtime/src/core/input.ts`); `effectiveOverride` no formato; `uiOnly` na ampliação (Pedido 5 do T09).

## P01 — F5 no render (W9, 16/10/2026)

Dono: P01 (`docs/PLANO_F5.md` §P01 e §3: `packages/render/src/**`, `render/test/*f5*`, esta seção). Regra da F5:
**nada da F5 entra no render** — ele só recebe o slide RESOLVIDO (um slide `novelo/1` comum, sem `inherits`/`line`/
`overrides`/`removed`/`layout`; quem resolve é a fonte do runtime, seção "P01" do `runtime/CONTRACT.md`). Dois
aditivos:

### Feito

1. **Montagem com o mundo pela LINHAGEM** (`node.ts`, FORMATO §5.3.5/§6): `effectiveOverride(world, id, identity)` →
   `effectiveOverrideOf(world, object)` — a cópia desvinculada (`aliases`) vê o mundo gravado no ID do original e no do
   original do original (o mais próximo vence, campo a campo); o gravado no ID da própria cópia vence tudo. Sem
   `aliases`, igual a antes.
2. **Escala do texto de FALA do jogador** (o "tamanho do texto" da P02): `RenderContext.textScale?: number`
   (ausente/1 = nada muda) vale SÓ nas formas com `text.role` `dialogue` ou `speaker` e texto horizontal — multiplica a
   escala do corpo (`autofit: 'normal'` + `fontScale` × a do próprio corpo) e os espaços EM PT dos parágrafos
   (antes/depois, entrelinha exata; os em % já seguem a letra — sem isso uma página NVL cheia não caberia nem no piso).
   Com `textScale ≠ 1` o render **REAJUSTA** a caixa medindo no DOM, como o "Reduzir o texto" do editor (E09): mede na
   escala pedida (pose zerada, `withFlatPose`: altura do 1º ao último parágrafo com as margens deles e a palavra mais
   larga que a linha); se transborda, ESTIMA a escala que cabe pela razão medida (altura ~ escala², 2ª tentativa
   linear; palavra sem quebra ~ escala) e refina pela secante (em log) entre a maior que coube e a menor que não coube
   até 4 % da pedida — no máximo 5 medidas além da 1ª (a busca binária da 1ª versão fazia 9 e custava 3× mais). O que
   já transbordava em 1 também encolhe; nunca abaixo de ¼ da pedida (nem o piso cabendo, fica o piso). Mede na
   montagem e quando o mundo troca o texto (`setText`); o `ready()` só refaz o reajuste das caixas medidas com alguma
   fonte ainda carregando (`document.fonts.status`; com as fontes prontas — todo slide depois do 1º — a medida vale).
   Imagem pronta (`raster`) de uma caixa reajustada vira vetor (`stale`: mostraria o tamanho de antes). Sem layout
   (happy-dom, raiz fora do documento) fica a escala pedida. `SlideView.setTextScale?(scale): ObjectId[]` troca a
   escala do slide montado e devolve os IDs reconstruídos (as partes de texto antigas deles não valem mais — o runtime
   invalida as que guardou).

### Medido (Edge, build de produção do player, Android emulado 800×360 + CPU 4×; 300 slides SINTÉTICOS do gerador da P01 — 30 % em páginas NVL de até 30 falas, 4 % de falas de ~300 caracteres —, mediana de 3; `local/.cache/w9/P01/scale.ts`)

| Escala do texto de fala | montagem p95               | preparo da troca p95 (busca + montagem + pronto)      |
| ----------------------- | -------------------------- | ----------------------------------------------------- |
| 1 (nada muda)           | 8,4 ms                     | 9,8 ms                                                |
| 1,5                     | 39,9 ms (1ª versão: 121,6) | 41,0 ms (1ª versão: 216,0 — o `ready()` refazia tudo) |
| 0,75                    | 45,4 ms (1ª versão: 75,8)  | 47,0 ms (1ª versão: 142,0)                            |

Transbordo (`runtime/test/e2e-f5.test.ts`, 15 falas longas + 15 de amostra, 1,5× e 0,75×, 255 caixas): pior 0 pt;
a fala curta ADV fica exatamente em 36 px (1,5×) / 18 px (0,75×); as longas encolhem e nunca abaixo de ¼.

### Desvios

- Os dois campos (`RenderContext.textScale`, `SlideView.setTextScale?`) ficam nas interfaces de `src/index.ts` (onde os
  TIPOS do render moram — nenhum export novo). O PLANO_F5 §3 dá `render/src/**` à P01; registrado como Pedido 1
  porque o arquivo é o barril.
- O nome do PLANO era "`RenderOptions`, nome livre": ficou no `RenderContext` que todo consumidor já passa.

### Testes (`test/render-f5.test.ts`, happy-dom — 5)

Mundo pela linhagem (cópia, cópia de cópia, o do próprio ID vence, sem linhagem igual a antes); escala ausente/1 =
nada muda; só `dialogue`/`speaker` (multiplica a do corpo: 24 → 36 px, 0,5 × 18 → 13,5 px; vertical, `data` e sem papel
ficam); `setTextScale` reconstrói só as caixas de fala, devolve os IDs, voltar a 1 devolve o tamanho; texto trocado pelo
mundo mantém a escala. O REAJUSTE (que mede no DOM) é conferido no Edge (`runtime/test/e2e-f5.test.ts`).
**Portão da tarefa** (`npm run gate -- render --paths packages/render/src packages/render/test/render-f5.test.ts
packages/render/CONTRACT.md`): VERDE — typecheck (2 configurações), 3 arquivos / 60 testes, Prettier.

### Pendências

- O reajuste custa ~30–35 ms a mais por troca (p95, CPU 4×) no pior caso sintético quando o jogador muda o tamanho do
  texto; a P02 mede nos 3 jogos (critério dela). Se pesar, o próximo passo é medir todas as caixas de fala do slide numa
  só passada de layout (hoje é caixa a caixa).

### Pedidos da P01 (render)

1. **Arquiteto de plantão — RATIFICAR a edição no barril** (`docs/CONTRATO_MUDANCAS.md`): `RenderContext.textScale?`
   e `SlideView.setTextScale?` (opcionais, aditivos, nenhum export novo; +14 linhas) em `src/index.ts`, e a montagem
   com `effectiveOverrideOf`. A verificação da W9 confirmou o desvio (minor): o CLAUDE.md (inegociável 6) dá os barris
   `src/index.ts` ao arquiteto, e o PLANO_F5 §3 dá `render/src/**` à P01. Decisão: ratificar ou mover os tipos. A P01
   NÃO os move: os dois campos são membros de interfaces que já moram no barril, e a outra saída seria aumentar as
   interfaces a partir de outro arquivo (`declare module`), o que espalharia os tipos do render. Contorno: nenhum (já
   estão no lugar; nenhum consumidor quebra).

### Resposta do arquiteto (W9, fim da onda 1 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 onda 1")

Pedido 1: **RATIFICADO** — `RenderContext.textScale?` e `SlideView.setTextScale?` ficam no barril (membros opcionais
de interfaces que já moram nele). O piso do reajuste com escala > 1 (a fala nunca menor que o original quando o
jogador pede maior — achado da I01) foi ENCAMINHADO à P02 (critério dela); a mudança é uma linha (`SPEECH_FIT_FLOOR`).

### Mudança do arquiteto (W9, fim da onda 2 — Pedido 2 da P02; `docs/CONTRATO_MUDANCAS.md`, "W9 — F5: fim da onda 2")

**PISO do reajuste do texto de fala com escala > 1** (`node.ts#fitSpeech`): quando a escala pedida é maior que 1 e o
texto não cabe nela, o reajuste mede também em 1; se cabe, 1 é o piso da busca (a fala nunca fica MENOR que no tamanho
Normal); se nem em 1 cabe (já transbordava), fica o piso de antes (`SPEECH_FIT_FLOOR × pedida`, encolhe até caber). Custo:
uma medida a mais por caixa de fala que não cabe na escala pedida, só com `textScale` > 1. Teste:
`test/render-f5.test.ts`, "piso do reajuste" (3 casos, com um layout FALSO e determinístico — quebra de linha em degraus —
que falha sem o piso: 23,94 px no lugar de 24). Medido no Edge pelo player (`player/test/e2e-vn-real.test.ts`, 30 falas de
cada jogo, 1 / 1,25 / 1,5): caixas que cabiam no Normal e ficavam menores — SUB 3/61, Salve 57/57 (até 0,887×), JANTAR
2/59 — passam a **0/0/0**; transbordo igual (SUB/Salve 0 pt, JANTAR ≤ 0,17 pt). A escala 1 continua sem tocar em nada.

## L02 — lógica da F6 no render (W13, 19/10/2026) — dono: L02 (`render/src/**`, `render/test/*meter*|*hud*`)

> Plano: `docs/PLANO_F6.md` §L02 (marco 1b); semântica normativa: FORMATO §5.9.4–§5.9.5. A parte do jogo (HUD do
> capítulo, reavaliação, registros) está no `runtime/CONTRACT.md`, seção "L02". Marco 1b **PRONTO** (19/10, 03h52).

### Feito

1. **Contador/Barra — `control meter`** (`node.ts`, `buildMeter`/`refreshMeter`): `track` (o fundo inteiro, SVG),
   `fill` num `div.nv-meter-fill` recortado por `clip-path: inset()` na fração, crescendo para `direction`
   (`right` padrão, `left`, `up`, `down` — `meterClip`), cantos `radius` (no invólucro `div.nv-meter`, que recorta os
   dois) e `label` (modelo `{…}`, `div.nv-meter-label` centralizado, com o `style` do controle; sem `style` = Arial
   0,55 × altura, preto). Fração **normativa** (`meterFraction`): `clamp((value − min) / (max − min), 0, 1)`, `min`
   padrão 0; `max ≤ min` ou valor que não é número = **0**; `segments` (inteiro ≥ 1) arredonda para BAIXO por
   segmento. **Sem avaliador** (`RenderContext.interpolate` ausente — palco do editor sem jogo, miniaturas) = **1** (a
   barra cheia mostra o preenchimento). A fração vai em `data-nv-fraction` do preenchimento (testes, editor).
2. **"Trocar imagem conforme…" — `ImageObject.imageExpr`** (`exprAsset`, `refreshImageExpr`): o `AssetId` que a
   expressão dá; `null`/`""`/inválido/asset que o projeto não tem = a imagem BASE (o render não tem registro — o jogo
   registra 1× por objeto e valor). **Precedência** (FORMATO §5.9.5): `imageExpr` válida, depois a imagem do MUNDO
   (`setImage`), depois a base; a imagem trocada perde o recorte/operações da base (como o `setImage` de sempre). A
   pintura só é refeita quando o asset muda.
3. **Campo de Texto (`control textInput`) com itálico e sublinhado do `style`** (pendência do E14): o `<input>` recebe
   `font-style` e `text-decoration-line/-style/-color` (antes só fonte, tamanho, peso e cor).
4. **Reavaliação** (`ObjectNode.refresh`, que o jogo já chama quando algo muda — a cada quadro quando algo depende de
   `slideTime()`): `visibleWhen`/`enabledWhen`/rótulos de sempre + barras + `imageExpr`.
5. **O desenho do HUD como camada reutilizável**: o HUD do capítulo é um slide comum montado com
   `renderSlide(…, { overlay: true })` (raiz transparente, a mesma sobreposição da pausa normativa) — o jogo o põe numa
   camada própria (`runtime` `RUNTIME_CONFIG.hudZIndex`); o editor (L08, HUD no palco Normal e nas miniaturas) usa o
   MESMO `renderSlide` + `hudVisibleOn` (puro, `@vnbobo/runtime`) para decidir se ele aparece num slide. O teste de
   toque do HUD é o `SlideView.hitTest` da visão do HUD (o runtime testa o HUD ANTES do slide — `runtime/CONTRACT.md`).
6. `css.ts`: `.nv-meter`, `.nv-meter-fill`, `.nv-meter-label` no `BASE_CSS`.

### Decisões e desvios

- **O VALOR de uma expressão sai do modelo `{expr}`** (`exprText` → `RenderContext.interpolate`): o barril do render só
  tem `evaluate` (booleano) e `interpolate` (modelo) para perguntar ao jogo; o texto do valor é o do `formatValue` do
  formato (número com até 9 casas). Expressão com `{`/`}` (um texto literal com chave — raro numa barra ou imagem) não
  cabe no modelo e conta como inválida. Sem mudar o barril (Pedido 1 abaixo). As funções puras (`exprText`,
  `exprNumber`, `exprAsset`, `meterFraction`, `meterClip`) moram em `node.ts` (não estão no barril: o editor desenha a
  barra pelo `renderSlide`).
- `exprAsset` confere o asset contra `ctx.project.assets` quando o projeto vem inteiro (jogo e editor passam o
  `Project`; o tipo do barril pede só `stage`/`fonts`).

### Testes (`test/render-meter.test.ts`, happy-dom, 7)

Fração nos 4 sentidos (o `inset()` de cada um), segmentos para baixo, `max ≤ min` = 0, valor não numérico = 0, trilho/
preenchimento/cantos/rótulo com `style`, `meterClip`/`exprNumber` (chave na expressão = inválida), `imageExpr` válida
troca a imagem, inválida/inexistente/`null` = a base com o recorte da base, precedência `imageExpr` > mundo > base, e o
`<input>` com `font-style`/`text-decoration`. No jogo (runtime, happy-dom e Edge): a barra do HUD muda no MESMO quadro do
`setVar`, a barra de tempo desce com `slideTime()`, as casas da mochila pela tabela e o aviso 1× do asset inválido.

### Portão

`npm run gate -- render --paths packages/render/src packages/render/test/render-meter.test.ts packages/render/CONTRACT.md`
— resultado no `runtime/CONTRACT.md`, seção "L02 › Portão".

### Pendências

- Barra com `fill` em gradiente: o gradiente vale na caixa INTEIRA (o recorte mostra a parte dele), não "esticado" na
  fração — é o comportamento de uma barra de PowerPoint recortada; se o T0/L08 pedirem o outro, é uma linha no
  `layer(fill)` (caixa = fração).

### Pedidos da L02 (render)

1. **Arquiteto de plantão — barril `src/index.ts`** (opcional, aditivo): um membro
   `RenderContext.value?(expr: string): ExprValue | undefined` — o VALOR de uma expressão (o jogo e o editor já têm o
   avaliador); com ele o `exprText` deixa de passar pelo modelo `{expr}` (a troca é um lugar — `exprText` em `node.ts`)
   e a expressão com chave literal passa a valer. Contorno (em uso): o `interpolate`. Teste: `render-meter.test.ts`
   ("`meterClip` e `exprNumber`").

## W17 — conserto do grupo player: caça a bugs pelo uso real (dono de player/runtime/render/modules nesta onda, 23/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W17 — conserto do grupo player"; o resto da W17 do grupo:
`runtime/CONTRACT.md` e `player/CONTRACT.md`, W17.

### Feito

- **erick-06 (major) — o áudio inserido ficava invisível no palco e na miniatura do editor.** `src/node.ts`
  `buildMedia`: "Ocultar quando não estiver tocando" (`MediaSpec.hideWhenStopped`, o padrão do Inserir › Áudio)
  vale só na APRESENTAÇÃO (`RenderContext.mode === 'player'`). No editor (`'editor'`, o palco) e nas imagens paradas
  (`'still'`, as miniaturas) a mídia nunca toca: escondida, ela sumia de vez (só as alças, quando selecionada) — o
  ícone fica visível e tocável, como no modo Normal do PowerPoint. A captura do JOGO parado (`Game.still`, o
  `?still=` da fidelidade) continua como a apresentação: o runtime esconde essas mídias lá (`runtime/CONTRACT.md`,
  W17). Nos 3 jogos os 7 ícones assim ficam FORA do palco (x < 0; conferido em `local/projects`): nenhuma captura muda.

### Testes

- `test/render-w17.test.ts` (NOVO, 3, happy-dom): no `player` continua escondido; no `editor` e no `still`, visível.
  A/B (sem o `mode === 'player'`): **2 vermelhos**.
- Portão `render` (23/10, 24 s): **OK** — 5 arquivos, 73 testes; prettier dos 2 arquivos.

### Pedidos

Nenhum (`RenderContext` não mudou: o modo já dizia o que precisava).

## W17 — fechamento (arquiteto de plantão; 23/10/2026)

Os 2 pedidos do grupo editor ao render ficaram **ADIADOS** (próxima fase do render; contornos ativos no editor):

- **ROB-05** (soltar as imagens no `SlideView.dispose` com a `<img>` ainda no documento): o contorno do editor
  (`editor/src/thumbnails/thumb-cache.ts` `disposeView`) resolve o vazamento medido (nós constantes em 6–8 ciclos);
  trazer para o `dispose` do render muda o ciclo de vida de CADA slide do player (pendurar a raiz no documento de novo
  a cada navegação custa um recálculo de estilo) — medir no player (Android 800×360) antes.
- **ROB-06** (pedir a imagem de novo no `error`): no editor o vigia do servidor resolve; no player a falha de rede tem
  o caminho próprio (`netcache`, capítulo baixado, recuperação de versão) — repetir no render dobraria pedidos de
  imagem que não existe. Desenhar junto com o player.

## W18 — fechamento (arquiteto de plantão; 23/10/2026)

- **Pedido 4 do grupo editor (avancado-07)** + **achado deste plantão**: `src/css.ts` (`BASE_CSS`) — `text-indent:0` no
  marcador (`.nv-bu`) E nas partes divididas (`.nv-w`, `.nv-ch`). O `text-indent` do parágrafo (`Paragraph.indent`,
  `text.ts`) é HERDADO e um `inline-block` o aplica à PRÓPRIA 1ª linha: (1) o glifo do marcador com recuo deslocado
  saía `indent` à esquerda da caixa do span — 27 pt FORA da caixa de texto numa lista do editor; no SUB, 34 slides
  (102 marcadores, margem 13,5 / recuo −13,5) com o glifo fora da forma (num deles: 831,8 px com a forma em 840,9 →
  agora 845,0 = a área de texto); (2) o texto DIVIDIDO (`textParts`: máquina de escrever, efeito por letra/palavra) de
  um parágrafo com recuo andava o recuo de novo em cada palavra/letra — medido no Edge: até −161 px numa lista com
  recuo deslocado e +36 px num recuo de 1ª linha de 36 (o `alignSplitLayout` alinha as CAIXAS, não os glifos). Nos 3
  jogos hoje nenhum objeto dividido tem recuo (0), mas a lista do editor passa a gravar o recuo deslocado (abaixo) e
  uma lista numa caixa de fala com máquina de escrever cairia nisso. O recuo continua valendo na linha do parágrafo
  (`.nv-p`); `.nv-flow` (medida) é `inline` (o `text-indent` não se aplica). Com isso o editor liga
  `DEFAULT_LIST_HANG_PT = LIST_HANG_PT` (`editor/CONTRACT.md`, W18 — fechamento).
- **Testes:** `runtime/test/e2e-w18-text.test.ts` (Edge, render de produção): glifo do marcador = margem da área
  (±0,6 px) e o texto 27 px depois; dividir não move glifo (pior caso 0,1 px). **2 de 2 vermelhos** sem a regra (A/B).
  `editor/e2e/W18-editor.ts` (palco, F2 e F5 com e sem recuo deslocado) **18/18**.

## W19 — conserto do grupo player: 3ª caça a bugs (dono de player/runtime/render/modules nesta onda, 24/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W19 — conserto do grupo player"; o resto do grupo: `runtime/CONTRACT.md`
e `player/CONTRACT.md`, W19.

### Feito

- **PPTX-11 (minor) — áudio com "Ocultar durante a apresentação" aparecia no jogo enquanto tocava, e um toque nele
  pausava a música.** `src/node.ts` `buildMedia`: no jogo (`mode: 'player'`), o ÁUDIO com `hideWhenStopped` (o
  `showWhenStopped="0"` do PowerPoint — o que o "Reproduzir em segundo plano" marca, e o padrão do Inserir › Áudio do
  editor) fica escondido e FORA do toque o tempo todo (`mediaHidden` fixo, sem ouvir os eventos do elemento), como no
  PowerPoint, onde o ícone desse áudio nunca aparece na apresentação. O VÍDEO segue o nome da opção (some só parado,
  aparece tocando). No editor e nas miniaturas o ícone continua visível (W17, erick-06). `rebuildPaint` reaplica o
  escondido à pintura nova (antes uma troca de imagem/`imageExpr` numa mídia escondida a mostrava).
- Nos 3 jogos importados os 7 ícones de áudio com a opção ficam FORA do palco (x < 0; W17): nada muda neles.

### Testes

- NOVO `test/render-w19.test.ts` (5): o áudio com a opção, tocando, continua escondido e o toque passa por ele (vai ao
  objeto de baixo); sozinho no canto, tocando, o toque não acerta nada; o vídeo some parado e aparece/recebe o toque
  tocando; editor e miniatura mostram o ícone; áudio SEM a opção aparece e recebe o toque. **2 de 5 vermelhos** sem o
  conserto (os 3 verdes são controles).
- `test/render.test.ts`: os 2 testes que usavam um ÁUDIO para a regra "parado/tocando" (toque transparente; o
  `dispose` sem listeners) passaram a usar um VÍDEO — é dele a regra agora.
- No Edge (build de PRODUÇÃO, Android 800×360 com toque, o projeto SINTÉTICO "A Ilha do Farol" da lente pptx —
  `local/.cache/w19/FIX/player/pptx-check.mjs`): slide 1 com o "tema" tocando — **antes** o ícone visível (21×21 px no
  canto) e o toque nele PAUSOU a música; **depois** a pintura `hidden`, o toque no lugar dele conta como toque no palco
  e a música segue tocando (no canal carry, no slide seguinte).
- Portão `render` (24/10 ~09h58, 30 s): **OK** — 6 arquivos, 78 testes; typecheck (2 configurações) e o Prettier dos
  caminhos desta tarefa.

### Pedidos

- Ao grupo editor (`editor/src/panes/format/FormatPane.tsx`, a caixa "Ocultar durante a apresentação (quando
  parado)"): para ÁUDIO o "(quando parado)" deixou de valer — o ícone some sempre no jogo. Sugestão: "Ocultar durante
  a apresentação" para áudio e "Ocultar quando não estiver tocando" para vídeo.
- Ao arquiteto (formato): o comentário de `MediaSpec.hideWhenStopped` (`format/src/types/objects.ts`) e a linha do
  FORMATO §6 — "áudio: nunca aparece no jogo (PowerPoint: Ocultar durante a apresentação); vídeo: some parado".

## Efeitos Artísticos — FILTRO DO SLIDE ao vivo (27/10/2026) — dono: tarefa do filtro (`render/src/filter.ts`, o trecho do filtro em `render/src/slide.ts`)

Desenho: `docs/EFEITOS_ARTISTICOS.md` §2. Pedido do Erick (a pedido de um amigo): aba Efeitos Artísticos.

### Feito

- **`src/filter.ts` (NOVO)**: `createSlideFilter` monta o contêiner `div.nv-filter` (CSS `filter` com as 8 funções
  SEMPRE na mesma ordem — brilho, contraste, saturação, sépia, cinza, matiz, inversão, desfoque — `slideFilterCss`) e as
  camadas irmãs `.nv-fl` (`tint` com `mix-blend-mode`, `vignette` = `radial-gradient` elíptico até o canto — livre até
  `size`, cheia `softness` depois —, `scan` = `repeating-linear-gradient`, `grain` = ruído SVG `feTurbulence` com
  semente fixa ladrilhado, sem canvas), todas sem toque. Folha própria (`style[data-nv-render-filter]`, 1× por
  documento); granulação animada só por CSS (`steps(1,end)`, 8 posições fixas, 660 ms ≈ 12 fps, transform no
  compositor), desligada por `@media (prefers-reduced-motion: reduce)`. Constantes em `FILTER_LIMITS`.
- **`renderSlide`**: com `resolveSlideFilter(slide.filter)` ≠ null (a regra do formato; nada reescrito) e sem
  `overlay`, o fundo (o SVG e também a COR sólida, no contêiner) e os objetos de topo do ESCOPO vão para o contêiner;
  `scope: 'stage'` deixa os `ui` e os `layout:*` FORA e POR CIMA, na ordem relativa deles (`inFilterScope`). Raiz com
  `isolation: isolate`. `motion: 'reduced'` ou `mode: 'still'` = granulação estática; `reduced` limita o desfoque a
  8 pt. O `dispose` tira a animação (cleanup) e remove tudo. Teste de toque intacto (geometria).
- **Runtime (fora do render, mínimo; nenhum arquivo da F8-B)**: `runtime/src/dom/game-runtime.ts` passa
  `motion: 'reduced'` em celular fraco (`deviceMemory` ≤ 2 ou ≤ 2 núcleos; o player não tem preferência de "reduzir
  movimento" — o CSS segue o `prefers-reduced-motion`). `runtime/src/dom/browser.ts` `runMorph`: o objeto pareado que
  mora no `.nv-filter` sobe para uma CÓPIA do contêiner na camada do Morph (continua filtrado) com o `filter:`
  interpolado número a número (de/para o neutro quando um lado não tem filtro); as camadas sobem por cima — filtro
  igual nos dois lados: as de entrada cheias e as de saída escondidas (composição exata); diferente: cruzam
  (saída 1−e, entrada e). Tudo volta ao lugar no fim. (Antes disso o Morph ignorava objetos fora da raiz.)
  Com filtro → SEM filtro (fim de flashback): não há contêiner de entrada; os objetos de topo da raiz de entrada que
  estariam no escopo do filtro de SAÍDA (escopo lido do JSON em `data-nv-filter-key`; mesmo critério de
  `inFilterScope`) também vão para a cópia, e o `filter:` vai do de saída ao neutro — sem salto no 1º quadro
  (correção final; medido no Edge: vermelho da bola do par 157 → 159 → … → 230 em ~20 passos, antes saltava).
- **Editor** (`editor/src/slide-filter/**`, NOVO): controles `slideFilter.gallery` (Nenhum + 14 presets com a
  miniatura do slide atual — o render de verdade, `still` — e a prévia grande ao passar o mouse, fora do documento),
  `slideFilter.intensity` (0–100 %), `slideFilter.options` (abre Formatar Plano de Fundo), `slideFilter.includeSpeech`
  (`scope: 'all'`), `slideFilter.applyToAll`, `slideFilter.reset`; seção "Filtro do Slide" no Formatar Plano de Fundo
  (`slide-filter.format.tsx`: preset, intensidade, 8 ajustes, tom/mistura, vinheta, granulação/animada, linhas). Comando
  `slideFilter.set` (`command.ts`): grava o `filter` CRU (não herdado), normaliza (faixas do formato, padrões fora,
  vazio some), preset novo zera os ajustes e mantém escopo/intensidade. Alvos (`model.ts`): seleção da faixa + alcance
  "Aplicar a" num vinculado (aqui / daqui em diante / sequência toda / layout); "Aplicar a Todos" = o alcance (menos
  "Só nesta fala"), senão o capítulo. Uma entrada no Desfazer por mudança; arrastar = uma por gesto (coalescência).

### Medido

- Edge, build de PRODUÇÃO do player, Android emulado 800×360 com toque, CPU 4× (CDP), cena sintética com o sprite
  andando a cada quadro por JS (`player/test/e2e-slide-filter.test.ts`): sem filtro 60,2 fps; Memória 60,3; Noite
  60,4; Terror com granulação ANIMADA 60,3; Terror com granulação parada 59,9; VHS (desfoque + linhas + granulação
  animada) 60,3 — 0 quadros > 50 ms em todos (pior quadro 17–33 ms). Ressalva: o headless entrega no máximo 60 e a
  GPU é a da máquina; não substitui um Android de verdade.
- Sem piscar (luminância média do palco amostrada durante a troca): Esmaecer sem filtro → Memória 141,5 → 157,6
  monotônico; Morph Memória → Noite 157,6 → 51,6 monotônico (nenhuma amostra fora do caminho).
- `prefers-reduced-motion`: `animationName` `nv-fl-grain` → `none`. Textura da granulação carregada no Edge.
- Editor (build de produção, porta 5951, `editor/e2e/EFX-slide-filter.ts`): galeria com 16 montagens do slide,
  prévia sem sujar o documento nem o Desfazer, clique = 1 entrada, palco e miniatura filtrados com a fala fora,
  Intensidade 50 %, Ctrl+Z, painel (preset, Brilho arrastado = 1 entrada, Remover, Ctrl+Z), sem estouro horizontal,
  0 erros de console/página/HTTP. Prints (privados): `local/.cache/efx/e2e-filtro/`.

### Testes

- `render/test/render-filter.test.ts` (10, happy-dom): contêiner e ordem z com `scope`, `all`, fundo de imagem
  dentro, 8 funções na ordem, camadas, `reduced`/`still`, sobreposição sem filtro, `dispose`, `inFilterScope`.
- `runtime/test/dom-slide-filter.test.ts` (3): Morph com filtros diferentes, iguais e de "sem filtro".
- `editor/test/slide-filter.test.ts` (11): comando, normalização, validador do formato, alcances, Desfazer.
- `player/test/e2e-slide-filter.test.ts` (4, Edge) e `editor/e2e/EFX-slide-filter.ts` (roteiro no Edge).

### Pedidos

- Ao arquiteto (barril `render/src/index.ts`): exportar `slideFilterCss`/`FILTER_LIMITS` se outro pacote precisar
  (hoje o runtime reconhece o contêiner pelo DOM: `.nv-filter`, `data-nv-filter-layer`, `data-nv-filter-key`).
- Ao player: uma preferência "Reduzir movimento" (`PlayerPrefs.reduceMotion`) que passe `motion: 'reduced'`.

## Efeitos Artísticos — fechamento (arquiteto, 28/10/2026)

- Barril: `FILTER_CLASS` e `inFilterScope` exportados (pedido da tarefa do filtro); o Morph do runtime
  (`runtime/src/dom/browser.ts`) usa os dois em vez de repetir o critério do escopo. Teste no
  `test/render-filter.test.ts` ("barril do render").
- Conferido no Edge (mesa e Android emulado): o `filter:` do site = o do palco do editor.
- Pendências: medir num Android físico fraco; `slideFilterCss`/`FILTER_LIMITS` continuam fora do barril (ninguém
  de fora usa).
- **Polimento visual (28/10):** linhas de varredura do VHS = ladrilho PNG de UM período com perfil suave
  (`scanlineProfile`/`scanlineGradient`; o gradiente fazia moiré no palco reduzido) — docs/EFEITOS_ARTISTICOS.md §7.3.

---

## F8.07 — Leitura e acessibilidade, a parte do render (onda 2b; 28/10/2026)

Dono: `render/src/{index,css}.ts`. Desenho: F8_DESENHO §5.4.

### Feito

- `renderSlide` (agora uma função em `index.ts` sobre a de `slide.ts`, mesma assinatura): (1) `motion` ausente e o
  contêiner dentro de um `[data-nv-motion="reduced"]` (`MOTION_ATTR`, a raiz do player com "Reduzir movimento") =
  `motion: 'reduced'` — o Filtro do Slide monta a granulação ESTÁTICA (o `filter.ts` não mudou); (2) `autoFitSpeech`
  (`RenderContext.project.player.autoFitSpeech`, campo opcional no tipo) no modo `player`: a escala 1 da fala vira
  `AUTO_FIT_SCALE` (1,0001) — liga o reajuste de `textScale ≠ 1` (`node.ts#fitSpeech`): coube, fica (invisível); não
  coube, o piso é 1 quando cabe em 1, senão encolhe até caber. O `SlideView.setTextScale(1)` também passa a
  `AUTO_FIT_SCALE`. Sem os dois: o mesmo de sempre.
- `css.ts`: `[data-nv-motion="reduced"] .nv-fl-grain-anim{animation:none}` — marcar a raiz depois para a granulação já
  montada na hora (a regra irmã da do `prefers-reduced-motion`).

### Decisões

- Contorno com a escala 1,0001 em vez de um campo novo no `node.ts`/`slide.ts` (não são da F8.07): o caminho de
  reajuste é o MESMO, testado desde a F5; a diferença de 0,01 % não aparece. Pedido opcional abaixo.

### Medido (Edge, build de produção, 800×360; `player/test/e2e-f8-reading`, 3 rodadas iguais)

- Fala ~2× a caixa (760×100 pt, 24 pt): sem `autoFitSpeech` o conteúdo ocupa **1,86×** a caixa (transborda); com o
  campo **0,87×** no tamanho 1,0 e **0,84×** no 1,5.
- Filtro do Slide: `render-filter`, `dom-slide-filter`, `e2e-slide-filter` 21/21; `runtime/test/dom-f8-reading` e
  `player/test/dom-f8-reading`: a raiz marcada → sem `.nv-fl-grain-anim`.

### Pedidos

| #   | Pedido                                                                                                         | Por quê                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | (opcional, dono de `node.ts`) `speechTarget` aceitar um "reajuste em 1" explícito (ex. `MountContext.autoFit`) | trocaria o contorno `AUTO_FIT_SCALE` por um campo; nada muda para quem joga |

---

## Depois da F8 — PE32 e PE29, a parte do render (agente RENDER, 30/10/2026)

Dono: `render/src/{node,slide,paint}.ts`, `render/test/pe29-*`, `pe32-*`. Desenho: `docs/CONTRATO_MUDANCAS.md`,
"Depois da F8: pedidos das telas desenhadas e do jogador (PE25–PE37)". Repros SINTÉTICOS.

### Feito

- **PE32 (escala de leitura no texto do palco).** `node.ts#speechTarget` aceita, além de `dialogue`/`speaker`, a
  forma com `TextBody.readingScale === true` (qualquer `role`, só texto horizontal): a MESMA escala do jogador
  (`RenderContext.textScale`), o MESMO reajuste sem transbordo (`fitSpeech`: piso 1 quando cabe em 1, senão encolhe
  até caber), o mesmo `SlideView.setTextScale` e o mesmo `autoFitSpeech` (`AUTO_FIT_SCALE`, então com o campo do
  projeto o documento também reajusta no tamanho 1). Uma linha de código; `slide.ts` não mudou (já pergunta ao
  `speechTarget`). Sem o campo (ou `false`), ou com a escala 1: o DOM de sempre.
- **PE29 (encaixe do retrato).** NENHUMA mudança de código: o resolvedor (`portraitFitCrop`, formato) entrega o
  encaixe como `ImageRef.crop`, e o render já desenhava crop NEGATIVO (sobra transparente: `<img>` em % menor que a
  `.nv-area` com `overflow:hidden`; no preenchimento de forma, `<image>` SVG menor dentro do `<svg overflow=hidden>`
  do `<pattern>`) e POSITIVO (corte) sem distorcer, no objeto imagem e no preenchimento de imagem de forma. Fixado
  por teste e medido no Edge (abaixo).

### Testes (happy-dom)

- `test/pe32-reading-scale.test.ts` (3): readingScale + 1,5 → 20 pt vira 30 pt (qualquer papel; vertical, `false` e
  sem o campo ficam em 20); sem o campo/escala 1 → `innerHTML` idêntico; `setTextScale(1,25)` refaz só os com o campo
  e `setTextScale(1)` volta ao DOM de antes.
- `test/pe29-portrait-fit.test.ts` (6): 400×800 em 80×80 — `contain` (`{l:−0,5,r:−0,5}`) → `<img>` 40×80 em x 20;
  `cover` → 80×160 em y −40 (centro), y −56 (foco y 0,6), y 0 (foco y 0,2, preso à borda); o mesmo no `<image>` do
  preenchimento de forma (`overflow=hidden`); crop ausente → `0%/0%/100%/100%` e `<image>` 80×80 na origem.

### Medido (Edge instalado, headless, perfil temporário; harness sintético montado com vite, sem servidor/porta)

- PE32, objeto 400×220 pt, letra 20 pt: texto curto em 1,5 → altura da letra **×1,500** (`20px` → `30px`). Texto
  que cabe em 1: 1 / 1,25 / 1,5 → 20 / 20,004 / 20,157 px, `scrollHeight ≤ clientHeight` (220 ≤ 220) nas 3 (o piso
  1 da fala: a quebra de linha não deixa crescer mais sem transbordar). Texto que já transborda em 1 (456 px em
  220): em 1 fica como hoje (transborda, escala 1 = DOM de hoje); 1,25 / 1,5 → 13,54 / 13,27 px e cabe; com
  `autoFitSpeech` também em 1 → 13,62 px e cabe. Sem o campo: DOM igual em 1 e 1,5. `setTextScale(1,5)` refaz (só o
  objeto com o campo) e cabe. Custo: as 13 montagens + reajustes do harness em 62 ms.
- PE29 (pixels da captura, imagem vermelha em cima / azul embaixo): `contain` → 40 colunas com imagem a partir da
  coluna 20, 40+40 linhas (inteira, sem distorção), igual no objeto imagem e no preenchimento de forma; `cover`
  centrado → 80 colunas, 40 vermelhas/40 azuis; `cover` foco y 0,6 → 24 vermelhas/56 azuis (= recorte t 0,35);
  sem crop → esticada (80 colunas, 40/40). `getBoundingClientRect` do `<img>`: 20,0,40,80 / 0,−40,80,160 /
  0,−56,80,160 / 0,0,80,80.

### Decisões e desvios

- PE32 por `speechTarget` (não um caminho novo): o reajuste é o testado desde a F5; o documento se comporta
  exatamente como a fala. Consequência declarada: com `autoFitSpeech` no projeto, um texto `readingScale` que
  transborda no tamanho 1 também encolhe (era o objetivo do campo do jogador; sem `readingScale`, nada muda).
- O teste de toque (`hit.ts`) segue a caixa/máscara do objeto: a sobra transparente do `contain` continua tocável
  (como um PNG com transparência hoje). Retrato não costuma ter `on.click`; não mudado.
- `AssetResolver.imageUrl(ref, displayPt)` continua recebendo o tamanho da ÁREA (como para todo crop importado); no
  `cover` a imagem mostrada é maior que a área. Os resolvedores atuais (player) ignoram `displayPt`; não mudado
  para não alterar importados.

### Pedidos

| #   | Pedido                                                                                                                              | Por quê                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1   | (arquiteto, barril `index.ts`) a doc de `RenderContext.textScale`/`setTextScale` citar também `TextBody.readingScale` (PE32) | a doc do barril fala só de dialogue/speaker |

## Depois da F8: PE46 — `SlideView.holdUndecoded`, a parte do render (trilha REVEAL; 31/10/2026)

### Feito

- `slide.ts`: `holdUndecoded({ fadeMs })` (interface do S0 em `index.ts`). Segura cada imagem AINDA NÃO DECODIFICADA:
  `<img>` (objetos de imagem e rasters) incompleto, e `<image>` SVG (fundo, preenchimentos de padrão, imagens
  recortadas) cuja URL o `ready()` ainda não decodificou. A imagem fica com `style.opacity = 0` e, no 1º `decode()`
  que terminar (o do elemento — `SVGImageElement.decode` no Chromium — ou o do `ready()` para a mesma URL), esmaece em
  `fadeMs` a partir do instante do `decode()` (inteira em ≤ `fadeMs` + 1 quadro) até a opacidade de ANTES (a da imagem
  translúcida, `style` ou atributo `opacity`). Devolve quantas segurou; idempotente; `dispose` cancela o rAF do
  esmaecer. Só mexe no estilo do elemento da imagem (objeto, animação e toque iguais). `ready()` passou a anotar as URLs
  SVG já decodificadas.

### Testes

`test/pe46-hold-undecoded.test.ts` (happy-dom, `decode()` controlado): segura `<img>` + `<image>`; idempotente; cada
uma revela no seu `decode()` (o fundo esmaece, o quadro continua invisível); a translúcida volta a 0,5; `fadeMs` 0;
URL já decodificada pelo `ready()` não é segurada; dispose no meio do esmaecer congela. Medida no Edge: ver a seção
PE46 do `packages/runtime/CONTRACT.md`.

### Limite conhecido

Imagens em CSS do texto (marcadores de imagem) não são seguradas (raras; pequenas). Um `setImage` durante o
esmaecer: o fim do esmaecer devolve a opacidade de antes do teto.

## Depois da F8: PE47 — `SlideView.rebindImages`, a parte do render (trilha LOAD; 31/10/2026)

### Feito

- `slide.ts`: a montagem pede as URLs de imagem por um resolvedor que as ANOTA (`recordingResolver`: uma anotação por
  referência + tamanho, a última URL; `mediaUrl`/`prepare` passam direto). `rebindImages({ fadeMs })` (interface do S0
  em `index.ts`) pede de novo cada URL anotada ao `AssetResolver` de verdade e troca no DOM as que MUDARAM: `<img>`
  (objetos e rasters), `<image>` SVG (fundo, padrões, recortes — e `defs.imageUrls`) e o `background-image` do texto
  (este troca depois do `decode()` da URL nova, sem esmaecer). Cada `<img>`/`<image>` trocada fica invisível até o
  `decode()` da URL nova e esmaece em `fadeMs` até a opacidade de ANTES (a mesma regra do `holdUndecoded`). Devolve
  quantos elementos trocou; nada mudou = 0 (idempotente); depois do `dispose` = 0.
- O segurar virou um registro por elemento (`held: Map<Element, {restore, target, gen}>`): segurar de novo (o rebind
  depois do `holdUndecoded`) mantém a opacidade ORIGINAL e cancela o esmaecer anterior pela geração.
- A troca é por URL: se o resolvedor dá a MESMA URL provisória a duas imagens que depois divergem, nenhuma das duas é
  trocada (não há como saber qual elemento é qual). O player dá uma provisória por arquivo (`pendingImageUrl`).

### Testes

`test/pe47-rebind-images.test.ts` (happy-dom, `decode()` controlado, 4 testes): só a imagem cujo pacote chegou troca;
invisível até o `decode()` e volta à opacidade dela (a translúcida a 0,5); o fundo SVG troca; idempotente; depois do
`holdUndecoded`; resolvedor de antes = 0; dispose = 0; a mesma provisória para duas = 0. Os 104 testes do render
continuam verdes.

### Pedidos

Nenhum.

## Depois da F8: PE52 — a provisória transparente, a parte do render (trilha VIEW do plantão f8l; 31/10/2026)

Nada mudou no render. O critério do S0 ("`render/src/slide.ts` SÓ se a medida mostrar elemento provisório visível com o
PNG transparente") não disparou: com `MISS_IMAGE_URL` transparente (player), os elementos na URL provisória continuam
com opacidade > 0 (22–42 amostras no repro do Edge) mas não pintam nada — **0 pixel azul** em 292 capturas da tela, e o
`rebindImages` do PE47 segue segurando em opacidade 0 até o `decode()` da certa e esmaecendo em `revealFadeMs`. O
`holdUndecoded` (critério `complete && naturalWidth > 0`) e o `decodedUrls` ficam como estão.

### Pedidos

Nenhum.
