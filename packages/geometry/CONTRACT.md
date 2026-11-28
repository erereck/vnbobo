# @vnbobo/geometry — contrato

**Responsabilidade:** transformar geometria OOXML (presets do ECMA-376 + `custGeom`) em caminhos SVG
na caixa da forma, e avaliar fórmulas de guias. Puro. Usado por render (desenhar), importer (avaliar
`custGeom`) e editor (alças de ajuste, F4).

**Dono:** T01 GEOMETRY — `packages/geometry/**`.

**Estado:** **implementado (T01, onda 1, 12/10/2026)** — zero `NotImplementedError`; portão da tarefa
verde (`npm run gate -- geometry --paths packages/geometry`: typecheck 2 configs, 672 testes, prettier).
Rodada de correção (revisão adversarial: `pass`, 2 minors, ambos confirmados e corrigidos): o texto
sobre `horizontalScroll`/`mc:Fallback` estava errado (ver "Outros números medidos" e a nota de contorno
esboçado em Semântica); o teste dos `custGeom` reais passou a conferir a geometria ponto a ponto. Código
de `src/` e dados gerados sem mudança nesta rodada (`gen-presets --check`: em dia). Números do achado 1
reconferidos por varredura independente (regex própria, fora dos testes).

## API pública (`src/index.ts`)

- `resolveGeometry(geometry, w, h): ResolvedGeometry` — `{ paths: { d, fill, stroke }[], textRect }`, em pt
  da caixa (0..w × 0..h), antes de rotação/espelhamento. Preset desconhecido → `UnknownPresetError`.
- `hasPreset(name)`, `listPresets()` (os 187, em ordem alfabética), `presetDefaults(name)` (cópia do
  `avLst`; desconhecido → `UnknownPresetError`).
- `commandsToSvgPath(commands, pathW, pathH, w, h)` — converte `PathCommand[]` do formato (inclusive
  `['A', wR, hR, stAng, swAng]`, o arcTo OOXML relativo ao ponto atual, ângulos em graus) em `d` SVG
  escalado. `pathW/pathH ≤ 0` = sem escala.
- `evaluateGuides(guides, vars)` — motor de fórmulas com os 17 operadores
  (`*/ +- +/ ?: abs at2 cat2 cos max min mod pin sat2 sin sqrt tan val`; ângulos em 1/60 000°) e as
  variáveis embutidas `w h l t r b hc vc ss ls`, `wd2..wd32`, `hd2..hd32`, `ssd2..ssd32`,
  `cd2 cd4 3cd4 cd8 3cd8 5cd8 7cd8` (derivadas de `vars.w`/`vars.h`). Devolve o ambiente completo
  (embutidas + `vars` + guias).
- `evaluateCustomGeometry(src, wEmu, hEmu): CustomGeometry` — para o IMPORTADOR: avalia guias de um
  `custGeom` e devolve comandos numéricos + `textRect` em frações. Já grava `w/h` do caminho = caixa em
  EMU quando o `a:path` não traz `w/h` (ou traz 0) — o T02 NÃO precisa fazer isso (item 6 da tabela do
  CONTRACT do importador). Fórmula inválida → `GeometryFormulaError` (→ aviso `geometry.customEval`).
- `UnknownPresetError`, **`GeometryFormulaError`** (novo, aditivo: `formula` = texto que falhou),
  `GAME_PRESETS` (os 25 presets da lista dos jogos).
- Tipos: `ResolvedGeometry`, `ResolvedPath`, `PathFillMode`, `OoxmlGuide`, `OoxmlPoint`,
  `OoxmlPathCommandSource`, `OoxmlPathSource`, `OoxmlCustomGeometrySource` (sem mudança de forma).

Módulos internos: `formula.ts` (motor), `path.ts` (comandos → SVG, `arcTo`), `presets.ts` +
`presets.data.ts` (gerado), `custom.ts`, `resolve.ts`, `types.ts`, `errors.ts`. O `index.ts` virou só
reexportação (+ `GAME_PRESETS`) — os stubs moravam nele; nomes e assinaturas públicos não mudaram.

## Semântica (normativa para render/importer/editor)

- **Fórmulas** em ponto flutuante (sem truncar para EMU). Casos que o padrão não define: divisão por
  zero → 0; `sqrt` de negativo → 0; resultado não finito → 0 (forma de lado 0 vira caminho degenerado,
  nunca `NaN`). Argumentos A MAIS são ignorados (o próprio XML oficial tem `+- xH 0 dxB 0` nas setas
  circulares); de menos, operador ou guia desconhecida → `GeometryFormulaError`. Uma guia só vê as
  embutidas, os ajustes e as guias ANTERIORES; repetir um nome sobrescreve (o `parallelogram` faz isso).
- **Ajustes** (`PresetGeometry.adjust`): só sobrepõem nomes que o preset declara no `avLst`; os demais
  são ignorados; valor não finito → padrão. Os `pin` do preset limitam a faixa (como no PowerPoint).
- **`arcTo`**: ângulos VISUAIS (direção do raio a partir do centro), não paramétricos — é o que os
  presets exigem (`pie`, `wedgeEllipseCallout` e `noSmoking` calculam o ponto inicial com essa
  conversão) e o que LibreOffice/POI fazem; conferido visualmente contra o render do PowerPoint (abaixo).
  A conversão é feita no espaço do CAMINHO (escala não uniforme preserva o ângulo paramétrico). Cada arco
  sai em pedaços SVG `A` de no máximo 90°, divididos nos eixos (sem ambiguidade de `large-arc`; volta
  inteira representável). Raios 0 nos dois eixos: o arco não anda; num eixo só: vira `L`. Raio negativo:
  pedaço com o sentido invertido (contínuo).
- **`d`**: comandos absolutos `M L C Q A Z`, números com até 3 casas (0,001 pt), sem `-0`/expoente.
  Caminho que não começa com `M` ganha `M` no ponto atual; depois de `Z` o ponto atual volta ao início do
  subcaminho; `Z` de subcaminho vazio é omitido (os 6 `accent*Callout*` do padrão têm
  `moveTo, close, lnTo` — sem isso apareceria um ponto de "cap" no contorno).
- **`textRect`**: retângulo do `rect` do preset (ou caixa inteira); invertido é normalizado (w/h ≥ 0).
  Forma livre: frações → pt (bordas em pt e depois a diferença).
- **Modos de preenchimento** (`ResolvedPath.fill`) para o render (T08): `none` = só contorno; os demais
  pintam com a cor do preenchimento modificada. **Medido** no render do PowerPoint (cubo do ep2):
  `darkenLess` ≈ RGB × 0,80 e `lightenLess` ≈ 20 % em direção ao branco; `darken`/`lighten` (sem uso nos
  jogos) provavelmente × 0,60 / 40 % [A VERIFICAR].
- **Contorno "esboçado"** (nota para T02/T08): a geometria de uma forma é só o `a:prstGeom`/`a:custGeom`
  FILHO DIRETO de `p:spPr`. O `a:prstGeom` dentro de `a:ln/a:extLst/a:ext/ask:lineSketchStyleProps` é só
  o preset ORIGINAL que o Office guarda para regerar o traço à mão — deve ser IGNORADO. Nos jogos, as
  234 formas esboçadas (ep1 194, ep2 38, ep3 2; originais rect 178, ellipse 54, horizontalScroll 2)
  trazem no `spPr` um `custGeom` multi-caminho: contorno (`fill="none"`) + preenchimento (`stroke="0"`);
  o `horizontalScroll` esboçado tem 4 caminhos (inclusive um `darkenLess`). O pacote já desenha esses
  `custGeom` certo (conferência ponto a ponto abaixo); o T02 já lê só filhos diretos de `spPr`.

## Dados

`scripts/gen-presets.ts` (CLI; `npm run gen:presets -w @vnbobo/geometry`, `--check` só confere) usa
`scripts/presets-source.ts` (puro: parser com `saxes` via `scripts/xml-tree.ts`, validação, errata,
renderização) para ler `modern-openxml/presetShapeDefinitions` (string com o XML do ECMA-376; MIT;
devDependency) e gerar `src/presets.data.ts` (commitado; ignorado pelo Prettier), com a **proveniência
no cabeçalho e em `PRESET_SOURCE`** (pacote, versão, licença, SHA-256 do XML). Formato:
`{ av: [nome, fmla][], gd: [nome, fmla][], rect?: [l,t,r,b], paths: { w?, h?, fill?, stroke?, cmds }[] }`
(tipos em `src/types.ts`; `rect` omitido quando é `l t r b`; ângulos do `A` em 1/60 000°).

O gerador VALIDA cada definição (operadores e aridade, toda referência definida antes do uso, ajustes
`val N`, nenhum nome sobrepondo embutida, 187 presets) e falha se algo não bater. Errata da fonte:
`upDownArrow` vem duplicado (idêntico; mantido uma vez) e `upArrow` não vem — transcrito do ECMA-376 em
`ERRATA_PRESETS_XML` e conferido por teste como espelho vertical exato do `downArrow`. Omitidos de
propósito: `ahLst` (alças) e `cxnLst` (conexões), sem uso no player.

Tamanho (medido): **169 388 bytes** de texto como commitado; gzip **28 068 bytes** (nível 6) /
27 463 (nível 9). Como JSON compacto (aproxima o minificado): 159 455 bytes; gzip 26 509 (nível 6) /
25 916 (nível 9). Não há orçamento de peso para este arquivo nos docs — os números são só informativos.
Podar guias que só servem a alças/conexões economizaria ~4 % (estimativa) — não feito, para manter os
dados iguais à fonte.

## Critérios de pronto (PLANO_F0 T01) — medidos

1. **Os 25 `GAME_PRESETS` em 3 proporções batem (0,01 pt) com a avaliação de referência** —
   `test/presets.test.ts`: referência escrita à mão em forma fechada (`test/helpers/reference.ts`; arcos
   pela forma POLAR da elipse, independente da conversão paramétrica do pacote), em 100×50, 50×100,
   80×80 e 237,5×61,25, com o padrão e 1–4 ajustes extra por preset (dos dois lados de cada `?:`):
   pontos, centros/raios dos arcos e amostras na elipse ≤ 0,01 pt. **Nos dados reais**: 1 743
   combinações distintas (preset × tamanho × ajuste) dos 6 jogos conferidas com a mesma referência
   (`test/real-data.test.ts`).
2. **Todos os ~187 presets resolvem sem erro** — 187/187 em 9 tamanhos (inclusive 0×50, 50×0, 0×0,
   1×1000), com ajustes extremos (±1e6, 0), sem `NaN`; homogêneos (pt = EMU ÷ 12 700, < 0,002 pt).
3. **`custGeom` sintético com `*/ +- ?: at2 sat2 pin` correto** — `test/custom.test.ts` (valores
   conferidos à mão; o resultado passa em `validateSlide` do formato).
4. **Zero `NotImplementedError`** — `test/geometry.test.ts` chama toda a API pública.

Outros números medidos (máquina do Erick, dados em `local/extract`):

- 4 340 slides; **42 199 `prstGeom` em 24 presets com contagem por preset IGUAL ao censo**
  (`census_tabelas.md`: rect 30 993, roundRect 6 042, …, parallelogram 1) e **4 084 `custGeom` = censo**.
  Contam só os filhos diretos de `p:spPr` fora de `mc:Fallback`, como no censo. A contagem bruta de
  `<a:prstGeom` é 42 442 = 42 199 + **234 presets originais de contorno esboçado**
  (`ask:lineSketchStyleProps`, ver Semântica) + **9 `rect` em `mc:Fallback`** (as imagens que substituem
  controles ActiveX `p:control`; nenhum `custGeom` em `mc:Fallback`).
- **`horizontalScroll`** (da lista `GAME_PRESETS`) **não é geometria desenhada em slide nenhum**: só
  aparece (2×, ep3) como preset original de contorno esboçado; o que se desenha ali é o `custGeom` do
  `spPr`. (Correção: a versão anterior deste contrato dizia "só dentro de `mc:Fallback`" — errado.)
- Todos os ajustes reais usam nomes declarados pelo preset.
- `resolveGeometry`: 42 199 formas reais em 248–601 ms = **5,9–14,2 µs/forma** conforme a carga da
  máquina (o teto medido com os outros agentes da onda rodando em paralelo; 173 formas ≈ 1–2,5 ms).
- `evaluateCustomGeometry` + `resolveGeometry`: 4 084 `custGeom` reais (32 735 comandos) em
  **184–432 ms** (≈ 45–105 µs cada, idem), e **conferidos ponto a ponto** contra o esperado calculado direto do
  XML (literal × `ext` ÷ `path@w` ÷ 12 700): **43 548 pontos, maior desvio 0,0005 pt** (o arredondamento
  a 3 casas do `d`); `fill`/`stroke` iguais aos atributos (238 caminhos sem contorno, 236 `fill="none"`,
  2 `darkenLess`); `textRect` = caixa inteira (todo `a:rect` real é `l t r b`). 3 603 dos 4 322 caminhos
  têm `path@w/h` ≠ `ext` (razão ≈ 1,5), então um erro de escala espaço-do-caminho → caixa seria pego (o
  teste foi conferido com mutações numa cópia privada do pacote, cada uma reprovada: ignorar `path@w/h`
  → desvios de 5 a 519 pt; perder `stroke="0"` ou o `fill` do caminho → `fill/stroke` divergente;
  `textRect` errado → "≠ caixa inteira").
- Checagem VISUAL manual (sobreposição do contorno no PNG do PowerPoint, 4×): 13 formas reais —
  `wedgeEllipseCallout` não quadrado (×2, ajustes reais), `noSmoking`, `verticalScroll`,
  `wedgeRoundRectCallout`, `cube`, `mathMultiply`, `donut`, `foldedCorner`, `parallelogram` espelhado,
  `mathPlus`, `plus` girado 333,8°, `snip2SameRect` girado 270° — todas coincidem (arcos visuais
  confirmados). Imagens só no scratchpad (privadas, fora do repositório).

## Testes

`test/geometry.test.ts` (API pública, sem stubs), `formula.test.ts` (17 operadores um a um, embutidas,
ordem, erros), `path.test.ts` (linhas/curvas, escala, `arcTo` vs amostragem numérica < 0,01 pt em
círculos/elipses/varredura negativa/volta inteira/mais de uma volta, degenerados), `presets.test.ts`
(catálogo, 187 em 9 tamanhos, homogeneidade, ajustes extremos, **snapshot do `d` de cada preset em
100×50** em `__snapshots__/`, errata do `upArrow`, 25 presets vs referência), `custom.test.ts`,
`presets-data.test.ts` (o arquivo gerado é idêntico à saída do gerador; proveniência; validação do
gerador), `real-data.test.ts` (`skipIf` sem `local/extract`: contagens do censo, contorno esboçado,
tempo, 25 presets vs referência em todas as combinações reais, `custGeom` ponto a ponto com o XML).
Apoio: `test/helpers/{svg,reference,compare}.ts` (leitor de `d` com o algoritmo F.6.5 do SVG para arcos).

Exemplo de conversão `a:custGeom` (árvore XML) → `OoxmlCustomGeometrySource` para o T02: função
`customSource` em `test/real-data.test.ts` (usada nos 4 084 casos reais).

## Desvios

- `src/index.ts` (onde estavam os stubs) foi reescrito como reexportação; a API pública ganhou
  `GeometryFormulaError` (aditivo). Nada mais mudou de nome/forma.
- O gerador ficou em `packages/geometry/scripts/` (como o esqueleto já previa), não em `scripts/**` da raiz.
- `GAME_PRESETS` (no barril, do esqueleto) mantém `horizontalScroll`, que nos slides não é geometria
  desenhada — só o preset original de 2 contornos esboçados (o censo lista 24 presets). Inofensivo;
  resolve e é testado igual aos outros.

## Pendências (fases seguintes)

- F4 (editor): alças de ajuste — reincluir `ahLst` (e `cxnLst`, se houver conectores) no gerador;
  `presetGuides()` (interno, `src/presets.ts`) já devolve o ambiente avaliado para posicioná-las.
- Fatores exatos de `darken`/`lighten` (sem uso nos jogos) para o T08 — confirmar quando houver caso.

## Pedidos

- (arquiteto, informativo) Registrar a adição aditiva `GeometryFormulaError` na API de `@vnbobo/geometry`
  e que `evaluateCustomGeometry` já cobre o item 6 do CONTRACT do importador (`w/h` do caminho = caixa
  em EMU, nunca 0) — o T02 pode remover esse passo do plano dele.
- Nenhum pedido de mudança no formato, em barril de outro pacote, em config ou dependência.
