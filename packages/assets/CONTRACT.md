# @vnbobo/assets — contrato

**Responsabilidade:** pipeline de imagens, mídia e fontes do BUILD (Node + sharp), e detecção de
formato pelos bytes (`./sniff`, puro, usado também pelo importador).

**Dono:** T06 ASSETS — `packages/assets/**`.

**Estado:** PRONTO (T06, onda 1 da F0). `sniff` + cabeçalho puro, `probeAsset`, `planImageVariants`,
`buildImageVariant`, `bakeColorOps` (5 operações), GIF → WebP animado, cache, `buildAssets`,
`variantOnDemand`. Sem `NotImplementedError`. 66 testes (`test/*.test.ts`; o 66º no fechamento da W8), 1 deles com os originais
(pulado sem `local/`) e 2 com o ffmpeg (pulados sem ele). Duas rodadas de correção da revisão adversarial
aplicadas (ver "Correções da revisão" e "2ª rodada"). **W8 (16/10/2026, DECISOES #20):** música e efeitos
em AAC-LC `.m4a` com o ffmpeg do `ffmpeg-static` (`src/audio.ts`; seção "W8" abaixo).

## API

- `./sniff` (PURO, sem Node/DOM): `sniff(bytes) → { mime, ext, kind } | null` (PNG, JPEG, GIF, BMP,
  WebP, WAV, WDP, WMF com e sem cabeçalho "placeable", EMF, MP4/M4A, MP3, OGG, WOFF/WOFF2/TTF/OTF,
  EOT — as `.fntdata` do PowerPoint: `application/vnd.ms-fontobject`, `kind: 'font'`, nunca publicada —,
  SVG com/sem BOM; as 1.597 partes de mídia/fonte dos 6 arquivos são todas reconhecidas) e
  `readImageHeader(bytes) → { mime, w, h, alphaChannel, frames, delays?, durationMs?, dpi?, orientation? } | null`
  (SÍNCRONO: PNG `pHYs`/`tRNS`/`acTL`, JPEG JFIF/EXIF/SOF, GIF, BMP, WebP VP8/VP8L/VP8X/ANMF) —
  serve ao `AssetRegistry.add` (síncrono) do importador.
- `./color-ops` (PURO, sem sharp; entrada aditiva da W5 — arquiteto de plantão, pedido 5 do editor / 4 do E02):
  `applyColorOps(rgba, ops, opts)` (síncrono, a MESMA função que o `bakeColorOps` do pipeline usa),
  `clrChangeToleranceFor(mime)`, `CLR_CHANGE_TOLERANCE`, `parseHexColor`, `lumTable`, `isOpaqueRgba` — para o
  editor assar as cores no navegador (pasta do computador aberta sem servidor; E08). Conferido pelo
  `tsconfig.src.json` (pureza) e por um teste que compara com o `bakeColorOps`.
- `.` (Node):
  - `ASSET_PIPELINE_DEFAULTS` / `pipelineSettings(over?)` / `ASSET_PIPELINE_VERSION` (entra na chave do cache).
  - `planImageVariants(project, sections, opts?) → ImageVariantRequest[]` (PURO, `plan.ts`). O plano
    completo, com as listas do relatório, é `planImages(...) → { requests, unplaced, svgOnly }` (em
    `src/plan.ts`; reexportado pelo barril desde o fim da onda 1 — Pedido 8 aceito).
  - `buildImageVariant(req, entry, opts) → BuiltFile` (gera com cache e publica em `gameDir/media/`).
  - `bakeColorOps(rgba, ops, { clrChangeTolerance? }) → Promise<Uint8Array>` (cópia; `applyColorOps` síncrono).
  - `probeAsset(bytes, { exactAlpha? }) → { mime, kind, w?, h?, hasAlpha?, animated?, durationMs?, dpi? }`.
  - `buildAssets(project, sections, opts) → { images, media, fontsCss, totalBytes, report }`
    (`report: AssetBuildReport`: variantes, cache × convertidas, por codificador, `sharedFiles`
    (variantes com arquivo idêntico a outra), bytes por tipo (cada arquivo uma vez), `skipped[]` com
    motivo, `pruned[]` (arquivos de um build anterior apagados de `game/media`/`game/fonts`),
    `notes[]`, ms).
  - `variantOnDemand(project, key, opts) → { path, mime }` (prévia: arquivo pronto NO CACHE).
  - Utilitários exportados: `convertImage` (sem cache), `ensureVariant` (com cache; `VariantContext.convert?`
    troca/observa a conversão — padrão `convertImage`; W16: `VariantContext.identity?` + `projectFileIdentity` —
    o pedido quente não relê o original, `VARIANT_DIGEST_MEMO`), `outputSize`, `naturalRequest`, `decodeBmp`,
    `stripJpegMetadata`, `mp4VideoSize`, `buildFonts`, `cacheGet/cachePut`.
- `AssetBuildOptions`: `{ projectDir, gameDir, cacheDir, concurrency?, log?, readAsset?, settings?, ffmpeg? }`
  (`readAsset` = de onde ler os bytes originais; padrão `projectDir/entry.file`, recusando caminhos
  que saem da pasta; `ffmpeg` (W8) = ausente: automático — `VNBOBO_FFMPEG`, senão o pacote `ffmpeg-static` —,
  `null`/`false`: não converter áudio, texto: caminho do executável).
- `AssetBuildReport.audio` (W8, aditivo): `{ ffmpeg (versão | null), missing?, target, files, transcoded,
kept, copied, failed, fromCache, encoded, sourceBytes, publishedBytes, notices[] }` — `notices` = as notas
  que o AUTOR deve ver (áudio sem conversão; conversões que falharam), que o `vnbobo build` repete nas notas
  do build (o Publicar do editor mostra essas).
- `src/audio.ts` (W8; no barril desde o fechamento da W8 — Pedido 11: `findFfmpeg`, `FfmpegOption`,
  `AUDIO_PIPELINE_VERSION`, `ffmpegStaticPath` e o tipo `AudioBuildStats` do `build.ts`): `findFfmpeg(option?)` (preguiçoso, uma vez por processo,
  nunca lança), `ensureAudio(bytes, mime, ctx)` (com cache), `audioEncodeParams`, `ffmpegArgs`,
  `chooseAudioOutput`, `mp4PresentationMs`, `ffmpegStaticPath(from?)`, `AUDIO_PIPELINE_VERSION`.
- As imagens de `raster` (`RasterImage.asset`) e os `fill` de `ImageObject`/`MediaObject` entram no
  plano de variantes. TODA imagem (`kind: 'image'`) de `project.assets` é publicada — inclusive as que
  só as tabelas/módulos usam (arte das cartas) —, menos as alternativas `ImageRef.svg`. As SEÇÕES em
  pedaços (`BuildManifest.sections`/`chunkSlides`) são escritas pelo `vnbobo build` (T11), não por
  este pacote.

## Saída publicada (relativa a `game/`)

| O quê                                                        | Caminho                                                          | Manifesto                      |
| ------------------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------ |
| Variante de imagem (estática ou animada)                     | `media/<imageVariantKey>.<8 hex do conteúdo>.<webp\|jpg>`        | `images[imageVariantKey]`      |
| Áudio convertido para AAC-LC (W8; `audio/mp4`)               | `media/<AssetId>.<8 hex do conteúdo>.m4a`                        | `media[AssetId]`               |
| Áudio que fica como está (sem ffmpeg / não compensa) e vídeo | `media/<AssetId>.<ext>`                                          | `media[AssetId]`               |
| Fontes livres (`@fontsource`) + licenças                     | `fonts/*.woff2`, `fonts/LICENSE-<pacote>.txt`, `fonts/fonts.css` | `fontsCss = 'fonts/fonts.css'` |
| Fonte própria do projeto (`fonts.faces`, licença declarada)  | `fonts/<AssetId>.<ext>`                                          | `media[AssetId]`               |

O nome da variante muda quando o CONTEÚDO muda (cache do navegador/PWA nunca serve versão velha).
Conteúdo IDÊNTICO (mesmo SHA-256) é publicado uma vez só: as chaves seguintes apontam para o arquivo
da primeira (ordem do plano = ordem das chaves; determinístico).

`game/media/` e `game/fonts/` são SÓ deste pacote. No fim de cada `buildAssets`, todo arquivo dessas
duas pastas que não está no resultado (`images` ∪ `media` ∪ arquivos de fonte + `fonts.css` +
licenças) é APAGADO e listado em `report.pruned`: variantes de tamanho/cor antigos, imagens, áudios e
fontes que o autor tirou do projeto (peso morto e privacidade). Uma pasta `game/` reaproveitada fica
igual a uma vazia. Só arquivos diretos das duas pastas; uma subpasta estranha fica, com nota (este
pacote não cria subpastas). Comparação de nomes sem maiúsculas/minúsculas (num disco que as ignora,
o arquivo velho com outra caixa É o publicado). O resto de `game/` não é tocado. Consequência: uma
chamada por jogo, com TODAS as seções; nunca duas chamadas (por capítulo, em paralelo) na mesma
`gameDir` — a segunda apagaria a saída da primeira.

## Regras (análise §4.10) e valores escolhidos

- Formato real pelos bytes; `.wdp`/WMF/EMF (tipo `other`) nunca publicados → `report.skipped`.
- BMP: decodificador próprio (`bmp.ts`) — o sharp pré-compilado NÃO lê BMP. 1/4/8 bpp (paleta, RLE4/8),
  16/24/32 bpp, máscaras; alfa só com máscara explícita (32 bpp `BI_RGB` = opaco, como o GDI+) e com
  algum alfa ≠ 0 (máscara declarada com TODOS os alfas = 0 = opaco, como o Chromium — vários editores
  gravam assim e a imagem sumiria).
  Conferido nos fundos BMP do ep2 (6 slides): erro médio contra o render 0,4–7 (com os objetos por
  cima) × 22–100 invertido; o WebP publicado acrescenta ~1 nível.
- Uma versão por (asset, `colorOps`): chave `imageVariantKey(ref)`. Tamanho = maior EXIBIDO num palco
  1920×1080 (pt × 2): caixa ÷ (1 − recorte) × (1 − inserções), ladrilho em pt, `raster.box`, pôster,
  texto (caixa da forma), `animScale` > 1 (teto 4×); teto `maxSidePx` 4096. A saída mantém a proporção
  e cobre os DOIS lados (`outputSize`); nunca amplia (0 de 718 na série SUB); escala ≥ 0,9 não
  redimensiona (`resizeThreshold`: reduzir 5–10 % só borra).
- `AssetEntry.displayMax` (do importador) é UM valor por ASSET, somando os usos de TODAS as variantes:
  NÃO entra nas chaves que o plano calcula dos slides (cada chave fica no maior tamanho em que ELA
  aparece; com o valor do asset, a variante sem `colorOps` que só aparece pequena herdava o tamanho
  da variante com `colorOps`). Só vale como mínimo para imagem sem uso em slide (abaixo). Medido nos
  3 jogos: o plano cobre o `displayMax` de todo asset usado (659 + 100 + 436, 0 faltando).
- `setImage` — plano em DUAS passadas, porque o alvo (`ObjectRef`) vale em QUALQUER slide (FORMATO §8:
  ObjectId de outro slide; identidade = todos os objetos com ela, e o override de mundo persiste):
  1. usos diretos + a maior caixa (com `animScale`) de cada ObjectId e de cada identidade no projeto
     inteiro (slides e `layouts`); 2) os `setImage` resolvidos por essas tabelas globais. `{asset}` → a
     caixa do alvo; `{assetExpr}` → a maior caixa desses alvos vale para TODAS as imagens do projeto
     (qualquer uma pode ser a sorteada, inclusive a que aparece pequena em outro lugar), menos as
     alternativas `ImageRef.svg`. Alvo que não existe em lugar nenhum: a ação falha em runtime
     (registrada e ignorada; o validador avisa) e não exibe nada → não aumenta nenhuma imagem. O render
     troca a imagem SEM o recorte/`colorOps` da antiga (chave = o próprio asset), esticada na caixa.
- Imagem SEM uso em slide (só nas tabelas — `Data/Cartas`, `Data/Tipos` —, módulos, personagens):
  publicada com no máximo o PALCO INTEIRO (`targetStagePx` × `zoomFactor`, cobrindo 1920×1080; nunca
  amplia) — o tamanho real só se conhece em runtime e nada aparece maior que o palco sem recorte —, ou
  o `displayMax` do importador se for maior (nenhuma nos jogos). Nota no `report.notes` com quantas. A
  prévia (`variantOnDemand`) usa o MESMO plano (mesmo arquivo).
- Codificação: WebP q80 (esforço 4); + WebP SEM PERDAS para saídas ≤ 512×512 px (fica o menor);
  - JPEG ORIGINAL quando não precisa redimensionar nem assar cor — fica o MENOR. Sem metadados
    (privacidade): só ficam APP0 `JFIF` (SEM a miniatura), APP2 `ICC_PROFILE` e APP14 `Adobe`; saem
    EXIF/XMP, APP2 MPF (2ª imagem dos celulares), IPTC, COM, JFXX (miniatura) e TUDO depois do EOI.
    Percorre os dados comprimidos (JPEG progressivo). Só com orientação EXIF 1, 1/3 componentes e
    SOF0/SOF1/SOF2 de 8 bits (sem perdas SOF3, 12 bits e aritmético SOF9–15 o sharp lê, o navegador
    não: saem em WebP). Nos 120 JPEGs dos jogos: pixels idênticos ao original, 326 KB de metadados a menos.
    Alfa removido quando 100 % opaco (medido nos pixels, depois das `colorOps`).
- Perfil ICC embutido é APLICADO (conversão para sRGB do sharp; o JPEG original mantém o perfil e o
  navegador aplica). Medido: o PowerPoint também aplica (21 imagens com ICC; nas 7 Adobe RGB/"Generic
  RGB", 15 slides comparados, o ICC aplicado bate melhor com o render em TODOS — ex. JANTAR s756 erro
  médio 9,4 × 16,4 ignorando o perfil).
- `ColorOp` assadas em RGBA 8 bits (sRGB; cinza/16 bits/CMYK convertidos antes), na ordem do XML,
  ANTES de redimensionar (senão o `clrChange` deixa halo):
  - `clrChange`: |Δ| ≤ tol por canal (R, G e B) → cor `to`, alfa × alfa de `to`. **Tolerância por formato
    de origem** (valores do LibreOffice, tdf#149670): JPEG 15, PNG/TIFF 1, BMP 0, outros 9
    (`CLR_CHANGE_TOLERANCE`). JPEG 15 CONFERIDO contra o render (JANTAR s217, placa JPEG F6F6F6 girada
    sobre a foto: cada passo de 0 a 15 melhora os pixels que muda — 96/89/93/87/74/67 % deles —, 15 → 20
    piora; erro médio da região 17,9 com t=0, 4,6 com t=15). PNG inconclusivo (s4 prefere 0, s1043 ~6–9;
    diferenças < 0,1 no erro médio) → mantém 1. **F7 (W15, AC1 — pedido 3 da T1, G13)**: o `clrChange.tolerance`
    do PROJETO (fração 0..1 por canal, `round(tolerance × 255)`) vale mais que a do formato de origem; ausente = a
    regra acima (nenhum site dos 3 jogos muda: nenhum produtor grava o campo hoje). Teste: `color-ops.test.ts`
    ("clrChange com `tolerance`").
  - `duotone`: interpolação `dark` → `light` pela luminância Rec. 601 inteira `(R·76+G·151+B·29)>>8`.
  - `grayscale`: a mesma luminância. `biLevel`: luminância ≥ limiar·255 → branco.
  - `lum`: fórmula do PowerPoint (LibreOffice `msoBrightness`): `(x + b/2 − 128)·m + 128 + b/2`,
    b = bright·255, m = c ≥ 0 ? 128/(128 − 127c) : (128 + 127c)/128.
  - Os `a14:imgEffect` (brilho/contraste, desfoque… do Office 2010+) já vêm ASSADOS no blip e não viram
    `ColorOp` — conferido: blip cru × render erro 2,2 (ep2 s233) / 15,3 (s861) contra 45,8 / 36,9
    aplicando o brilho de novo; e `a:lum` nunca aparece junto com `a14:brightnessContrast` nos jogos.
- GIF/WebP animado → WebP animado (com e sem perdas, fica o menor), `loop`, atrasos (≤ 10 ms → 100 ms,
  como os navegadores mostram o GIF), `colorOps` em todos os quadros, redimensionado QUADRO A QUADRO
  (redimensionar a tira empilhada misturava as bordas de quadros vizinhos e, com `colorOps`, juntava
  todos os quadros numa imagem só). O libwebp funde quadros consecutivos IDÊNTICOS somando os atrasos
  (JANTAR: 123 → 122 e 92 → 90 quadros, exatamente os idênticos; mesma duração 12.300 / 6.140 ms).
- SVG usado como imagem: rasterizado no tamanho exibido. `ImageRef.svg` (svgBlip) NÃO é publicado (o
  `asset` PNG é o que o render pede; SVG pode trazer metadados privados) — nem pelo `setImage {assetExpr}`
  nem como imagem sem uso; nota no `report.notes` com quantas (30 na série SUB, 5 no Salve).
- Áudio (W8): MP3/WAV/M4A/OGG… → AAC-LC 96 kbps `.m4a` com o ffmpeg (regras e medições na seção "W8");
  sem ffmpeg, ou quando o AAC não economiza 10 %, vai como está (nota). Vídeo (MP4) copiado como está.
- Fontes: `requiredFaces(project.fonts.substitutions)` → `locateFontFiles` → `game/fonts/` + `fonts.css` +
  licenças (tabela padrão inteira: 68 faces → 135 `.woff2` + 23 licenças, 3,76 MB). Fontes do projeto
  (`fonts.faces`) só com `license` declarada, formato WEB pelos bytes (woff2/woff/ttf/otf) e família que
  não seja proprietária (chave de `DEFAULT_SUBSTITUTIONS`); EOT/`.fntdata` nunca (motivo explícito em
  `report.skipped`; nota com quantas fontes do projeto ficaram de fora).
- Cache: SHA-256(bytes de entrada) + parâmetros (+ `ASSET_PIPELINE_VERSION`, hoje 3) em
  `cacheDir/<2 hex>/<chave>.{data,json}`, gravação atômica; conversões simultâneas da mesma variante são
  compartilhadas (UMA conversão — teste conta as chamadas do conversor).
- `probeAsset`: `hasAlpha` = canal alfa DECLARADO no cabeçalho (rápido); `{ exactAlpha: true }`
  decodifica e diz se há pixel não opaco. DPI: PNG `pHYs` (metro), JPEG JFIF (dpi/cm) senão EXIF, BMP
  px/m; sem metadado = ausente (o PowerPoint usa 96). Áudio/vídeo: duração (`music-metadata`), vídeo MP4
  com dimensões do `tkhd`.

## T06 — feito, medições, desvios, pendências

### Medições nos originais (somente leitura)

**Referência: o IMPORTADOR REAL** (`importProject` com `write: false`, bytes num registro próprio),
assets GRAVADOS numa pasta de projeto e `buildAssets` REAL com o leitor PADRÃO do disco (igual ao
`vnbobo build`): frio → quente → projeto editado. Script privado
`local/.cache/t06-verify/fix2/real-build.ts` (12/10/2026, 2ª rodada de correção,
`ASSET_PIPELINE_VERSION` 3, cache frio; a máquina estava dividida com os outros agentes da onda, então
os tempos absolutos variam — a 1ª rodada mediu 37,3 s frio lendo da memória):

| Critério (PLANO_F0 T06)                                             | Medido                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Imagens da série SUB ≤ 40 MB (análise: 32,5 MB com GIF/áudio/vídeo) | **26,7 MB** de imagens: 728 imagens no projeto (469,8 MB de origem) → 698 publicadas em 718 variantes (16 com arquivo compartilhado) + 30 alternativas `ImageRef.svg` fora de propósito; nenhuma imagem do projeto fica de fora. Mídia 128,7 MB, fontes 3,42 MB à parte |
| 34 BMPs do ep2 (157,9 MB) → ~3–4 MB                                 | **34 BMPs, 157,86 MB → 3,33 MB** (ep1: 4 BMPs 24,9 → 0,61 MB; ep3: 1, 1,8 → 0,03 MB)                                                                                                                                                                                    |
| Segunda execução usa o cache (< 10 % do tempo)                      | 1ª: 46,3 s (718 convertidas); 2ª, no mesmo processo logo depois: **1,88 s (4,1 %)**, 718 do cache, manifesto idêntico (revisor, mesmo método: 54,8 → 2,61 s, 4,8 %). Num processo separado: Salve 0,25 s, JANTAR 0,6 s                                                  |
| WAV copiado (sem ffmpeg — nota)                                     | 2 WAV do ep2 copiados; nota em `report.notes`                                                                                                                                                                                                                           |

2ª rodada, contra o build da 1ª (nomes = 8 hex do conteúdo): série SUB 714 dos 718 arquivos
idênticos — mudam SÓ as 4 variantes que o `displayMax` inflava, todas menores (ex. 449×355 → 192×152);
JANTAR 440 de 442 (as 2 do revisor: 1152×537 → 974×454, 45,0 → 35,6 KB; 244×358 → 190×279); Salve 100
de 100. As 6 que mudaram são PNG (os números dos BMPs acima não mudam). Pesos iguais (SUB 26,69 MB,
Salve 3,41 MB, JANTAR 19,8 MB). Codificadores SUB: 681 WebP, 30 WebP
sem perdas, 4 JPEG originais, 3 WebP animados. `game/media` = manifesto exatamente (760 arquivos na
série SUB, 449 no JANTAR, 101 no Salve; 0 órfãos, 0 faltando) e as 120 URLs do `fonts.css` existem.
Projeto editado (sem as 39 imagens das tabelas e com as 20 primeiras imagens de slide pela metade) na
MESMA `game/`: SUB 47 arquivos apagados = exatamente os velhos que saíram, `game/media` = novo
manifesto; JANTAR 9; Salve 4.

1ª rodada: as 39 imagens só das tabelas (37 `Data/Cartas`, 2 `Data/Tipos`; 3,95 MB de origem) saem com
1,30 MB (maior lado 1.923 px; erro médio RGB × origem reduzida ao mesmo tamanho: mediana 1,9, pior 7,9;
alfa exato; nenhuma ampliada). As outras 679 variantes saem com os MESMOS arquivos (mesmos 8 hex do
conteúdo) do build independente do revisor: a correção não mudou nada do que já era publicado. Salve:
3,41 MB de imagens, 100 variantes (5 alternativas SVG fora), 5,8 s → 0,14 s; JANTAR: 19,8 MB, 442
variantes, 21,0 s → 0,36 s — os dois com os 100 e 442 arquivos idênticos aos do revisor. O cenário da
revisão (`setImage {assetExpr}` com alvo inexistente injetado no 1º slide) deixa o plano IDÊNTICO nos
três jogos (antes: 679 → 761 variantes, 25,4 → 40,9 MB).

Medição anterior sem o importador (`node packages/assets/scripts/measure-originals.ts subteste --fresh`;
o script faz o papel do importador só no que o pipeline precisa — imagens por slide + layouts/mestres
usados, tamanho exibido com escala de grupos, recorte, inserções, ladrilho com DPI, `colorOps`; mídia
embutida —, NÃO lê as tabelas; relatório em `local/.cache/assets-measure/<jogo>/report.json`; versão 2):
25,4 MB de imagens (659 imagens únicas → 679 variantes: 24,77 MB estáticas + 0,62 MB de 3 GIFs → WebP
animado), 30,1 MB com o áudio/vídeo embutido; 34,5 s → 0,8 s.

Codificadores com o importador real (SUB, 1ª rodada): 680 WebP, 31 WebP sem perdas, 4 JPEG originais,
3 WebP animados; nada em `skipped`. Detalhes da medição anterior (sem as tabelas), por capítulo (cada imagem
conta em todo capítulo que a usa): launcher 8,6 → 0,58 MB; ep1 136,5 → 11,98 MB;
ep2 281,3 → 12,83 MB; ep3 45,1 → 3,16 MB (análise: 0,6 / 12,0 / 12,7 / 2,3 + GIF). GIFs da série: 3, todos com os
mesmos quadros, atrasos e `loop` (um reduzido 600×338 → 449×253 quadro a quadro, um com `colorOps`).
Salve: 3,42 MB de imagens (6,8 MB com mídia; análise 6,9), 4,8 s → 0,1 s. JANTAR: 20,6 MB de imagens
(17,8 + 2,8 de 5 GIFs; 25,8 MB com 2,8 MB de WAV sem conversão; análise ~23 MB convertendo GIF e WAV),
19,9 s → 0,5 s. Variantes com conteúdo idêntico (mesma arte importada como PNG e BMP…): 16 na série SUB
(0,75 MB economizados), 2 no Salve, 1 no JANTAR.

Conferência contra os renders do PowerPoint (`local/renders`; scripts privados em
`local/.cache/t06-verify/`, somente leitura dos originais):

- `duotone` (ep1, slide 625) — média RGB numa área livre render [30, 25, 37] × nosso [30, 24, 37];
  `lum bright −10 %` (JANTAR, slide 181) — erro 9,8 com a fórmula do PowerPoint × 15,5–17,2 com as
  alternativas (25,4 sem efeito).
- `clrChange` JPEG = 15 (JANTAR s217) e perfil ICC aplicado (7 imagens, 15 slides) — ver Regras.
- `a14:imgEffect` já assado no blip — ver Regras.
- BMPs do ep2 (orientação e decodificação) — ver Regras.
- `sniff` nas 1.597 partes de `ppt/media` e `ppt/fonts` dos 6 arquivos: 0 sem formato (antes: 9 WMF
  sem cabeçalho "placeable" e 19 `.fntdata` EOT davam `null`).
- Ladrilhos: as 12 imagens com `a:tile` têm DPI sem ambiguidade (JFIF unidade 1, `pHYs` ou nenhum → 96);
  nenhum JPEG dos jogos tem orientação EXIF ≠ 1 e nenhum `eXIf` de PNG tem orientação/GPS.

### Decisões (com motivo)

- `index.ts` deste pacote era o arquivo dos stubs (não um barril de reexportação): foi reescrito
  mantendo TODOS os nomes e assinaturas (só acréscimos: parâmetros opcionais, campos opcionais,
  `report` no retorno de `buildAssets`, novos utilitários). Implementação em módulos (`plan.ts`,
  `variant.ts`, `color-ops.ts`, `header.ts`, `bmp.ts`, `probe.ts`, `fonts.ts`, `build.ts`, `cache.ts`, `config.ts`).
- GIF animado convertido vai em `images[imageVariantKey]` (e não em `media`): o player resolve `ImageRef`
  por `images` (`createBuildAssetResolver`), e `colorOps` também valem para GIF.
- Nomes de arquivo com 8 hex do conteúdo (cache do PWA sem versão velha).
- Falha numa variante não derruba o build: vai para `report.skipped` com o motivo + log (o player cai no
  fallback e registra asset ausente).
- Conteúdo idêntico publicado uma vez (`sharedFiles`): as conversões rodam em paralelo, mas a
  publicação segue a ordem do plano, então o dono do nome é sempre a 1ª chave (determinístico).
- EOT (`.fntdata`) reconhecido como `kind: 'font'` (é fonte; o verificador já trata
  `application/vnd.ms-fontobject` como fonte) e recusado na publicação por formato — não por nome.
- `ASSET_PIPELINE_VERSION` 1 → 2 (GIF quadro a quadro; JPEG original sem miniatura/MPF/trailer) → 3
  (JPEG original só SOF0/1/2 de 8 bits; BMP com alfa todo zero = opaco): o cache antigo é ignorado
  sozinho. Nos três jogos as saídas não mudaram (mesmos arquivos), só as entradas raras afetadas.
- Imagem sem uso em slide → teto do PALCO INTEIRO (e não o tamanho natural com teto 4096, a outra
  opção da revisão): sem recorte, nada aparece maior que o palco, e uma arte de 2471 px (a maior das
  cartas) não precisa ir inteira. Vale também quando há `setImage {assetExpr}` (fica o maior dos dois):
  um módulo (F2b) pode mostrar a carta em tamanho desconhecido.
- Alvo de `setImage` inexistente no projeto inteiro → NÃO aumenta nada (a revisão sugeria "natural só
  quando o alvo não existe em lugar nenhum"). Motivo: FORMATO §8.1.5 — a ação falha em runtime
  (registrada e ignorada) e não mostra imagem nenhuma; o validador já avisa (`objeto inexistente` /
  `nenhum objeto com identidade`). Com "natural" para esse caso, o próprio cenário da revisão
  (identidade `fora:do-slide`, que não existe) continuaria levando a série a 40,9 MB. O asset de um
  `setImage {asset}` sem alvo continua publicado (regra das imagens sem uso).
- `layouts` (F5, inertes em novelo/1) entram na 1ª passada: o validador aceita os objetos deles como
  alvo, e as imagens deles saem no tamanho da caixa em vez do teto do palco.

### Correções da revisão adversarial (rodada de correção, 12/10/2026)

1. **(major) Imagens só das tabelas não eram publicadas nem relatadas** — CONFIRMADO (39 na série SUB:
   37 `Data/Cartas` + 2 `Data/Tipos`, `ref=false` em todos os slides; a prévia as servia, o site
   não). Corrigido: toda imagem do projeto entra no plano (regra acima), nota no relatório; a prévia
   usa o mesmo pedido. Medido: 39 publicadas, `missing = []` nos três jogos.
2. **(minor) Um `setImage {assetExpr}` fora do slide levava TODAS as imagens ao natural**, inclusive as
   30 alternativas `ImageRef.svg`; `{asset}` por identidade só via o mesmo slide — CONFIRMADO.
   Corrigido com as duas passadas (caixas globais por ObjectId/identidade, alvo inexistente não conta,
   alternativas SVG fora do conjunto dinâmico). Cenário da revisão: plano idêntico ao sem a ação.
3. **(minor) Testes fracos** — CONFIRMADO. O de ordem agora exige 0 pixels opacos com G > 30 (halo) e
   prova, no próprio teste, que a ordem errada deixa > 100; o de concorrência conta as chamadas do
   conversor (`VariantContext.convert`) com 3 pedidos simultâneos: exatamente 1.
4. **(minor) JPEG original sem perdas/12 bits/aritmético** — CONFIRMADO (risco para imagens novas do
   editor; nos jogos só SOF0/SOF2). Corrigido: só SOF0/1/2 de 8 bits; teste com os marcadores trocados.
5. **(minor) BMP 32 bpp com máscara alfa e todos os alfas = 0 saía transparente** — CONFIRMADO (nos
   jogos todos os BMPs são de 24 bpp). Corrigido: vira RGB opaco; teste em `header.test.ts`.

### Correções da revisão adversarial (2ª rodada, 12/10/2026)

Veredito da revisão: "pass", com 2 minors. Os dois foram conferidos antes de mexer e corrigidos.

1. **(minor) `buildAssets` nunca apagava o que sobrava em `game/media` e `game/fonts`** — CONFIRMADO
   (leitura de `build.ts`/`fonts.ts`; sonda do revisor: 2 órfãos, um deles de um asset removido). Um
   novo build na mesma pasta subia peso morto e conteúdo que o autor tirou do projeto. Corrigido no
   próprio pacote (e não só como regra para a T11): limpeza no fim do build (ver "Saída publicada"),
   `report.pruned`. Sonda do revisor repetida (`local/.cache/t06-verify/fix2/stale.ts`): 0 órfãos.
   Dados reais: ver Medições (`game/media` = manifesto; projeto editado → apagados = velhos − novos).
   Teste: `build.test.ts` (foto reduzida, GIF e fonte OTF removidos, arquivo solto e subpasta
   estranha; terceira execução não apaga nada).
2. **(minor) `AssetEntry.displayMax` (por ASSET) aplicado como mínimo em CADA variante** — CONFIRMADO.
   Conferido nos dados reais (`local/.cache/t06-verify/fix2/dmax-check.ts` e `dmax-cover.ts`): as 6
   variantes infladas (4 SUB, 2 JANTAR) são TODAS inflação entre variantes — outra chave do mesmo
   asset já cobria o `displayMax` —, e o plano cobre o `displayMax` de todos os 1.195 assets usados
   (0 casos em que o importador viu um uso maior que o plano). Corrigido: `displayMax` só vale para
   imagem sem uso em slide. Depois: 0 variantes infladas nos três jogos (372,0 → 371,6 MP na série
   SUB, 170,6 → 170,4 no JANTAR). Teste: `plan.test.ts` (variante sem `colorOps` pequena + com
   `colorOps` grande e `displayMax` do asset; imagem sem uso com `displayMax` maior e menor que o palco).

### Desvios

- `probeAsset.hasAlpha` padrão = canal DECLARADO (não "há pixel transparente"): decodificar ~1.200 PNGs
  na importação estouraria o orçamento de tempo da T02; o build mede a opacidade de verdade.
- WebP sem perdas e JPEG original como candidatos extras (não pedidos explicitamente): ficam só quando
  são MENORES; 35 dos 718 casos na série SUB.
- `AssetBuildReport.sharedFiles` (campo novo, aditivo) e `imageBytes` passa a contar cada arquivo uma vez.
- `AssetBuildReport.pruned` (campo novo, aditivo): `buildAssets` agora APAGA arquivos velhos de
  `game/media`/`game/fonts` (antes só escrevia).

### Pendências

- ~~WAV → AAC/Opus exige ffmpeg~~ — feito na W8 (AAC, não Opus: seção "W8").
- APNG (`acTL`): publicado como imagem estática (1º quadro); nenhum nos jogos.
- `clrChange` em PNG: tolerância 1 (LibreOffice) mantida; os 2 casos dos jogos que discriminam
  apontam em direções opostas (ver Regras). Revisitar na fidelidade (T12) se aparecer halo. BMP (0) e
  "outros" (9) sem caso nos jogos.
- JPEG com orientação EXIF ≠ 1: publicado com os pixels como estão (sem girar); não há caso nos jogos
  para conferir o que o PowerPoint faz. Imagens novas do editor (F4) podem precisar de `autoOrient`.
- Cores do duotom: a fórmula daqui está CONFERIDA por pixel (onda 2, abaixo). A diferença de cor que
  sobra vem da cor resolvida pelo importador (T02, Pedido 10): são 102 slides com mudança visível, em 4
  famílias de cor, todas conferidas por pixel na correção da onda 2.
- Imagem simples (poucas cores) reduzida pouco pode sair MAIOR em bytes que no tamanho natural (a
  reamostragem cria cores novas): 2 casos na 2ª rodada (3,2 → 3,9 KB e 2,6 → 3,9 KB). Um candidato
  "tamanho natural" quando for menor economizaria < 2 KB nos jogos; fica para depois.

### Onda 2 — conferência do `duotone` (pendência do PLANO_F0 §3; DECISOES #19)

Pergunta: o duotom assado troca a finalidade ou a legibilidade (render ~35 % diferente em ep1 s796–814/839–841 e
ep2 s419–443)? Medido (scripts privados em `local/.cache/pend-onda2/`; originais só leitura):

- **A fórmula daqui está certa.** Ajuste por pixel no ep2 s419 (foto em tela cheia, sem nada por cima na metade de
  cima: 128 000 pixels do render do PowerPoint × a luminância Rec. 601 da origem): o modelo `saída = dark + (light −
dark)·v` em sRGB reproduz o PowerPoint com erro médio de **0,77/255 por canal** — desde que `light` seja
  **`#FFAB7C`**. Com a cor que o importador grava (`#FFCEBE`) o erro é **21,8/255**. O caso roxo (ep1 s625,
  `#7030A0` tint 45 % satMod 400 %) já batia: erro 1,68 com `#CAA6FB`.
- **A causa está na cor, não no duotom:** `accent2` (`#ED7D31`) com `tint 45000` + `satMod 400000`. O importador
  (T02, `theme/theme.ts`, `applyModifiers`) limita a saturação HSL a 1 ANTES de voltar a RGB
  (`hslToRgb(h, clamp01(s·4), l)` → `#FFCEBE`); o PowerPoint usa a saturação SEM limite e só corta os canais RGB
  em [0, 1] — reproduzido exatamente: `#FFAB7C` (o mesmo valor do ajuste por pixel). No roxo a saturação não passa
  de 1 (0,89), por isso as duas contas dão igual.
- **Finalidade e legibilidade: mantidas** (DECISOES #19). O efeito continua um "recolorir" quente/sépia do mesmo
  fundo — só mais rosado/acinzentado que o laranja do PowerPoint; nenhum texto fica por cima dessas áreas sem a
  própria caixa (ep1 s796: título numa faixa escura; ep2 s419: personagens por cima da foto). Não é grosseiro →
  nada mudado aqui. A correção é barata e é do T02: **Pedido 10**.
- Impacto da correção (varredura dos XMLs crus de `local/extract`, cores com `satMod`/`satOff`): SUB ep1 27, ep2 83,
  ep3 2, JANTAR 50 cores mudariam (máx. Δ 66/255); Salve e launcher 0. As que mudam muito: os duotons
  `accent2/accent5` tint 45 % satMod 400 % (`#FFCEBE` → `#FFAB7C`, `#B9D7FF` → `#97D2FF`), `#C00000` tint 45 %
  satMod 400 % do JANTAR (`#FFAAAA` → `#FF9191`), `accent4` shade 45 % satMod 135 % (`#B38600` → `#D29500`) e brilhos
  `accent4` satMod 175 % alpha 40 % (`#FFC000` → `#FFF000` — este SEM conferência no render: o brilho é desfocado e
  translúcido; conferir antes de aplicar a regra a cores que já têm S = 1).
- **Correção da revisão (onda 2): todas as famílias de duotom medidas.** A revisão apontou que só o `#FFCEBE`
  tinha sido medido; as outras cores eram extrapoladas. Fiz um ajuste por pixel de cada família no render do
  PowerPoint (`local/.cache/followups-fix/duofit2.ts`). O script respeita caixa, rotação, espelho e recorte e
  usa só pixels opacos da origem. Uso o erro MEDIANO, porque outros objetos cobrem parte da imagem e
  atrapalham do mesmo jeito todos os candidatos. A coluna "ajuste" é o erro mediano por canal (/255),
  com a cor atual → a cor sem o limite de S:

  | Cor gravada → sem limite de S      | Origem                                       | Slides                                                                               | Ajuste                                                                                                                                                                     |
  | ---------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `light` `#FFCEBE` → `#FFAB7C`      | `accent2` tint 45 % satMod 400 %             | ep1 s796–815/839–841 (23, fundo em ladrilho), ep2 s419–443 (25), JANTAR s812–819 (8) | ep2 s419: 20,1 → 0,9; ep1 s840 (1º ladrilho): 21,1 → 1,3; JANTAR s812: 15,7 → 1,4. O ajuste livre dá `#FFAB7C`/`#FFAC7D`                                                   |
  | `light` `#B9D7FF` → `#97D2FF`      | `accent5` tint 45 % satMod 400 %             | ep2 s350–368 (19)                                                                    | s350, imagem girada 20° e espelhada: 14,2 → 8,6. O ajuste livre dá `#8FC6F1` = `#97D2FF` × 0,945 nos 3 canais (mesmo matiz; os 5 % de brilho a menos ficam sem explicação) |
  | `light` `#FFAAAA` → `#FF9191`      | `#C00000` tint 45 % satMod 400 % (JANTAR)    | JANTAR s653–665 (13)                                                                 | s653: 9,9 → 3,7; s659: 4,7 → 1,9. O ajuste livre dá `#FC8A83`/`#F78585`                                                                                                    |
  | `dark` `#B38600` → `#D29500`       | `accent4` shade 45 % satMod 135 % (S já = 1) | ep2 s962–974 e s1122 (14)                                                            | s1122, 7 415 pixels: 14,6 → 0,25, e o ajuste livre dá exatamente `#D29500`. No s962 ficou inconclusivo: só 56 pixels de penas finas, misturados ao fundo                   |
  | `light` `#C2FFA8` → `#C1FFA6`      | `accent6` tint 45 % satMod 400 %             | ep2 s916–918 (3)                                                                     | muda ≤ 2/255 (0,54 → 0,47): irrelevante                                                                                                                                    |
  | `light` `#CAA6FB` (igual nas duas) | `#7030A0` tint 45 % satMod 400 % (S ≤ 1)     | ep1 s625–653 (29)                                                                    | 0,35, já certo                                                                                                                                                             |

  O ajuste inconclusivo da revisão no ep2 s350 vinha de duas coisas que ela não considerou: a rotação de 20°
  e o espelho. A regra sem limite também vale para cor que já tinha S = 1 (s1122), que era o "ponto a
  conferir" acima. Fica sem medição só o brilho `accent4` satMod 175 % em si, porque o brilho é desfocado e
  translúcido.

### Pedidos (ao arquiteto)

**T13 (13/10/2026):** o 10 foi **ACEITO e aplicado** pela T13 em `importer/src/theme/theme.ts` (+ teste com
`#FFAB7C`/`#D29500`); depois da reimportação o build reassou 11 variantes (SUB 5, JANTAR 6). O log do `buildAssets`
usa vírgula decimal (Pedido 6 do T11, aplicado pela T13 em `build.ts`).

Situação na onda 2 (12/10/2026), pelas decisões do arquiteto em `docs/CONTRATO_MUDANCAS.md` ("Pedidos"): 1, 2, 4 e
6 **JÁ ATENDIDOS**; 3 **RECUSADO na F0** (pacote `ooxml` comum só quando o editor importar no navegador, F7; o
contorno por caminho relativo continua); 5 **ENCAMINHADO ao T11**; 7 e 8 **ACEITOS** (FORMATO §6.1; barril
reexporta `planImages`/`ImagePlan`); 9 informativo, **ENCAMINHADO** a T10/T11. Novo nesta rodada: **10**.

1. **Documentação no formato** (`format/src/types/build.ts`): o comentário de `BuildManifest.media` cita
   "GIF animado convertido"; aqui o GIF convertido vai em `images` (ver Decisões). Ajustar o comentário.
2. **`AssetEntry.hasAlpha`** (`format/src/types/project.ts`): documentar o significado ("canal alfa
   declarado"; o build mede a opacidade real).
3. **Script de medição e teste de originais** importam o leitor de ZIP/XML do importador por caminho
   relativo (`packages/importer/src/pkg/{zip,xml}.ts`, do arquiteto, só leitura). Se preferir, expor
   esses leitores num lugar compartilhado; até lá o contorno funciona (typecheck do pacote verde).
4. **Para T02** (via arquiteto): `createAssetRegistry` pode preencher `w/h/dpi/hasAlpha/animated/durationMs`
   de imagens SINCRONAMENTE com `readImageHeader` de `@vnbobo/assets/sniff` (duração de áudio só pelo
   `probeAsset`, assíncrono). `dpi` é o que os ladrilhos precisam (FORMATO §6.1).
5. **Para T11** (via arquiteto): `buildAssets(project, sections, { projectDir, gameDir, cacheDir:
local/.cache/assets, log })` devolve também `report` (peso/skipped/notas) para o relatório do build;
   `variantOnDemand` devolve o caminho NO CACHE + MIME (servir com esse `Content-Type`). Duas chaves de
   `images` podem apontar para o MESMO arquivo (conteúdo idêntico): não apagar/copiar por chave.
   `game/media/` e `game/fonts/` são do `buildAssets`: não precisa esvaziar `game/` antes (o que sobrou
   de um build anterior é apagado no fim — `report.pruned`), mas também NÃO grave outros arquivos
   nessas duas pastas (seriam apagados no build seguinte) e chame UMA vez por jogo com TODAS as seções
   (nunca por capítulo nem em paralelo na mesma `gameDir`).
6. **Para T02** (via arquiteto): `sniff` agora reconhece os 9 WMF dos jogos (sem cabeçalho "placeable").
   Antes vinham `null` → `application/octet-stream`, e o aviso `image.vector` de `shapes.ts` (que testa
   `mime === 'image/wmf'`) NÃO disparava: as imagens sumiam em silêncio. Agora o aviso sai. E `.fntdata`
   → `application/vnd.ms-fontobject`, extensão `eot`, `kind: 'font'` (se o registro as receber).
7. **FORMATO §6.1** (arquiteto): duas afirmações agora têm medida (ver Regras) e podem perder o tom de
   suposição: os `a14:imgEffect` vêm assados no blip; o PowerPoint aplica o perfil ICC embutido.
8. **Barril** (`packages/assets/src/index.ts`, opcional): reexportar `planImages`/`ImagePlan` de
   `plan.ts` se a T11 quiser as listas (`unplaced`, `svgOnly`) além das notas do `report`. Não mexi no
   `index.ts` nesta rodada (regra dos barris); `buildAssets` já usa o plano completo.
9. **Para T05/T10/T11** (via arquiteto): as imagens só das tabelas (`Data/Cartas`, `Data/Tipos`) agora
   saem em `images[<AssetId>]` (chave = o próprio AssetId, sem `colorOps`) — é o que
   `table("cartas", x, "img")` → `setImage`/`ModuleContext.setImage` resolve por
   `createBuildAssetResolver`. Quando a F2b emitir `setImage {assetExpr}` com o alvo real da batalha,
   a caixa dele passa a valer para todas as imagens (sem mudar nada aqui).
10. **Para T02** (via arquiteto; onda 2, conferência do duotom acima): em `theme/theme.ts` (`applyModifiers`), não
    limitar a saturação em `satMod`/`satOff` antes de `hslToRgb` (passar `s·v` / `s+v` sem `clamp01`, só ≥ 0) e
    deixar o corte dos canais RGB que o laço já faz. Evidência: ajuste por pixel no render do PowerPoint,
    família por família (tabela da conferência acima). A cor sem limite é a do PowerPoint nas 4 famílias que
    mudam de forma visível: `#FFCEBE` → `#FFAB7C` (ep2 s419, ep1 s840, JANTAR s812), `#B9D7FF` → `#97D2FF`
    (ep2 s350, mesmo matiz), `#FFAAAA` → `#FF9191` (JANTAR s653/s659) e o `dark` `#B38600` → `#D29500` (ep2
    s1122, cor que já tinha S = 1). Nada muda quando S·v ≤ 1 (roxo do ep1 s625). Isso corrige o duotom de **102
    slides** (ep1 s796–815/839–841; ep2 s350–368, s419–443, s962–974 e s1122; JANTAR s653–665/812–819) sem
    tocar aqui: o build reassa pela chave da variante. Os 3 slides do ep2 s916–918 mudam ≤ 2/255. Fora do que
    foi medido: as outras cores com `satMod`/`satOff` (contagem no "Impacto da correção") seguem a mesma regra,
    e o brilho `accent4` satMod 175 % (`#FFC000` → `#FFF000`) não foi medido em si. Conferir esse brilho com o
    render (T12) antes de dá-lo como corrigido. Pela DECISOES #19 não é bloqueio (mesma finalidade).

## W8 — música com o ffmpeg (16/10/2026, DECISOES #20; trilha ÁUDIO)

O build converte música e efeitos para **AAC-LC 96 kbps em `.m4a`** com o ffmpeg do pacote `ffmpeg-static`
5.3.0 (binário ffmpeg 6.1.1, GPL-3.0, só na máquina de build: `docs/DEPENDENCIAS.md`). Código: `src/audio.ts`
(procura do ffmpeg, parâmetros, conversão com cache, conferência da saída) e `buildMedia` em `src/build.ts`.
Medições com scripts privados em `local/.cache/w8/` (originais só leitura; nada de lá no repositório).

### Inventário (65 áudios nos 3 jogos)

- **SUB** (série inteira, 56): 54 MP3 = 127,14 MB (48 CBR 128 kbps, 6 VBR; 48 a 44,1 kHz e 6 a 48 kHz; 46 são
  faixas de música de fundo/zonas, 8 mídias de slide com recorte/laço/`playAcrossSlides`) + 2 WAV = 0,80 MB (um
  estéreo 44,1 kHz, um MONO 11 kHz 8 bits).
- **Salve** (1): 1 MP3 128 kbps de 2,30 MB (mídia de slide em laço). **JANTAR** (8): 7 MP3 = 2,06 MB (um MONO 24 kHz
  de 4 KB) + 1 WAV estéreo de 2,83 MB (laço, 6 slides). Os vídeos (MP4: 2 + 2) não mudam.

### Escolha do formato por MEDIÇÃO

Alvo: tocar no Chrome do Android e no Safari do iPhone por `<audio>` + `MediaElementSource` → `GainNode` (o caminho
do player). **Opus fora** (pouco confiável no iOS, DECISOES #20). Comparadas 5 codificações das 65 faixas (mono só
quando a origem é mono, com metade da taxa; mesma taxa de amostragem da origem):

| Opção                     | SUB (MB)  | Salve    | JANTAR   | Duração do `<audio>` × original | `currentTime = P` (erro) | SNR*     | > 15 kHz* |
| ------------------------- | --------- | -------- | -------- | ------------------------------- | ------------------------ | -------- | --------- |
| original                  | 127,94    | 2,30     | 4,89     | —                               | até 132 ms (VBR)         | —        | —         |
| **AAC-LC 96 kbps (.m4a)** | **93,75** | **1,74** | **1,29** | **≤ 1 ms**                      | **0–3 ms; máx. 39 ms**   | 12–24 dB | ±2 dB     |
| AAC-LC 112 kbps           | 109,55    | 2,07     | 1,50     | ≤ 1 ms                          | máx. 33 ms               | 14–27 dB | ±1,3 dB   |
| AAC-LC 128 kbps           | 125,32    | 2,39     | 1,71     | ≤ 1 ms                          | máx. 31 ms               | 16–30 dB | ±1,1 dB   |
| MP3 VBR V6 (LAME)         | 103,42    | 2,11     | 1,37     | 0 ms                            | **até 278 ms**           | —        | —         |
| MP3 VBR V7 (LAME)         | 92,89     | 1,93     | 1,20     | 0 ms                            | **até 258 ms**           | 14–25 dB | até −7 dB |

\* Indicadores NÃO perceptuais (ffmpeg `astats` em 8 faixas): SNR da forma de onda contra a origem decodificada e
energia acima de 15 kHz (saída − origem). Precisão medida no **Edge** (Chromium, o motor do Chrome do Android) em 12
faixas representativas (3 de zona, 4 mídias com `trimStartMs`, os 3 WAV, 2 do JANTAR): `duration` no
`loadedmetadata`, e — tocando DE VERDADE pelo `<audio>` → `MediaElementSource` — o ponto do conteúdo que sai depois
de `currentTime = P` (P = o `trimStartMs` ou o meio da faixa), por correlação com a origem.

- **AAC-LC 96 kbps**: o menor que cumpre a precisão. O MP4 (`-f ipod`, marca `M4A `) leva a **edit list** (`elst`)
  que tira o atraso do codificador (1.024 amostras de "priming"): o navegador já mostra a duração e as posições do
  original — nenhuma compensação no player. Recorte e laço não andam (≤ 3 ms em 13 de 16 buscas; as outras 3 —
  31, 39 e −26 ms — são de 2 mídias curtas em que o próprio MP3 original dá 18–33 ms e o AAC 128 10–31 ms: em boa
  parte é a medição, e todas ficam abaixo dos ~50 ms).
- **MP3 VBR recusado**: do mesmo tamanho (V7), mas a busca (pelo índice Xing, de 100 pontos) erra até ~260 ms — o
  `trimStartMs` e o reinício do laço andariam (limite da tarefa: ~50 ms). **AAC 112/128 recusados**: 112 economiza
  14 % no SUB (18 MB), 128 só 2 %; o 96 economiza 27 % (34 MB). Se o Erick ouvir perda no celular, a troca é UMA
  constante (`audioBitrateKbps`), e o cache refaz sozinho (a taxa entra na chave).
- **Não piorar música pequena** (`audioMinSavings` 10 %): MP3/M4A/WAV só são trocados se o AAC economizar 10 %. Caso
  real: o MP3 mono de 4 KB do JANTAR (o AAC daria 6,7 KB) fica MP3. WAV sempre compensa (0,78 MB → 48 KB; 2,83 MB →
  131 KB; o mono 8 bits de 24 KB → 14 KB). Formato que não toca em todo lugar (OGG…) converte sempre.
- Saída: mesma taxa de amostragem (teto 48 kHz), estéreo → estéreo, mono → mono (48 kbps), SEM metadados
  (`-map_metadata -1`: título/comentário/capa não vão para o site), `faststart` (o `moov` antes dos dados: toca sem
  baixar o fim) e `bitexact` (o mesmo arquivo em toda execução e em toda máquina com o mesmo ffmpeg).
- **Conferência de cada saída** (`ensureAudio`): é M4A pelos bytes, tem duração, e a duração apresentada (`elst`)
  bate com a da origem (`music-metadata`) a 250 ms ou 2 % — senão a conversão "falha" e vai o original (nota).

### Integração no `buildAssets`

- Áudio e vídeo rodam EM PARALELO com as imagens (`mediaJob`); as conversões em paralelo entre si
  (`audioConcurrency` 0 = núcleos − 1, até 8). Pedidos simultâneos da mesma conversão são compartilhados.
- **Cache** por SHA-256 da origem + parâmetros + versão do ffmpeg + `AUDIO_PIPELINE_VERSION` (o mesmo `cache.ts`
  das imagens). Arquivo publicado `media/<AssetId>.<8 hex do conteúdo>.m4a` (`game/media` tem cache `immutable`:
  o nome muda se a conversão mudar); manifesto com `mime: 'audio/mp4'` e os bytes reais (o "Baixar capítulo" e o
  service worker usam esses). O que fica como está mantém `media/<AssetId>.<ext>` (como antes).
- **ffmpeg preguiçoso**: só é procurado se houver áudio, uma vez por processo: opção `ffmpeg` → `VNBOBO_FFMPEG`
  (caminho ou `off`) → `ffmpeg-static` (que respeita `FFMPEG_BIN`); confere `-version`. **Sem binário** (instalação
  sem devDependencies, pacote portátil do editor) ou com falha de uma conversão: o original é publicado, o build
  NUNCA quebra, e a nota diz o motivo (sem caminho local: as mensagens do ffmpeg passam por um filtro; um caminho
  que é uma PASTA é recusado antes do `spawn` — fechamento da W8). Essas notas
  vão também para `report.audio.notices` → notas do build → Publicar do editor.
- A semântica do player não muda: `trimStartMs`/`trimEndMs`, laço, volume, `playAcrossSlides` e as zonas de música
  são do runtime, que só recebe outro arquivo no manifesto (`packages/runtime/src/dom/audio.ts` NÃO foi tocado).

### Medido nos 3 sites (`npm run vnbobo -- build <id>`)

| Site   | Site antes → depois (MB) | Áudio antes → depois (MB)     | "Baixar capítulo" (plano do player, tudo frio)                             |
| ------ | ------------------------ | ----------------------------- | -------------------------------------------------------------------------- |
| SUB    | 174,33 → **140,14**      | 127,94 → 93,75 (56 em AAC)    | menu 7,36 → 7,07; ep1 75,10 → 60,33; ep2 101,75 → 81,99; ep3 31,51 → 26,65 |
| Salve  | 12,57 → **12,02**        | 2,30 → 1,74 (1 em AAC)        | 11,80 → 11,24                                                              |
| JANTAR | 30,60 → **27,00**        | 4,89 → 1,28 (7 em AAC, 1 MP3) | 29,89 → 26,28                                                              |

- No navegador (Edge, Android emulado, depois do menu): o botão "Baixar capítulo" do SUB pede **51,4 / 72,0 / 23,6 MB**
  (ep1/ep2/ep3; o ep2 pedia 90,9 MB na W7), Salve 7,0 MB, JANTAR 21,6 MB; o Salve baixado de verdade trafegou
  7,13 MB (1,74 MB de `.m4a`).
- **Tempo do build** (cache de assets vazio numa pasta à parte, máquina compartilhada com a outra trilha): SUB frio
  **51,0 s** de assets com o ffmpeg × 42,5 s sem (as 56 conversões rodam junto com as imagens; ~8 min de CPU para as 65 faixas dos 3 jogos);
  com cache **3,0 s** × 2,9 s. JANTAR frio 20,7 s / cache 1,5 s; Salve 5,6 s / 0,4 s. Com cache: 0 conversões.
  **O tempo frio depende da máquina** (verificação independente, PC ocupado por outros processos): SUB frio 127,5 s
  com o ffmpeg × 70,4 s sem, cache 6,3 s; JANTAR 32,0/35,5/2,7 s; Salve 8,5/8,7/0,6 s; só o áudio do SUB (56 faixas,
  8 ffmpeg em paralelo) 49 s. O guia diz "de 1 a 2 minutos" no 1º Publicar do SUB (§2.10).

### Jogado no Edge (`playwright-core`, Android emulado 800 × 360 com toque + PC)

Zonas de música do SUB (ep1: a faixa da zona continua sem reiniciar entre s283–s285 — o `currentTime` só cresce, 3,0 → 5,3
→ 7,0 s —, troca para Batalha e volta), música que atravessa slides (launcher `menu.s259` e `ep1.s261` em
`[data-nv-carry]`; ep3 s2725 → s2726; créditos do JANTAR s1794–s1798 no MESMO `<audio>` com o tempo crescendo, 2,9 →
8,9 s), recortes (início em 0,74 s e 6,97 s = os `trimStartMs` 742/6.965; fim parando em 1,77 s e ~13,35 s), laços
(WAV do JANTAR e mídia do SUB voltando ao início), volumes Música 50 % / Efeitos 30 % (ganhos 0,5/0,3 e de volta a
1), pausa e retomada (`AudioContext` suspenso → `running`, mídia parada no mesmo ponto e retomada dele), "Baixar
capítulo" com o tamanho novo e **o capítulo baixado tocando SEM internet** (Salve: a `.m4a` do slide em laço tocou
de 0,15 a 8,9 s do Cache Storage; SUB ep3 baixado — 23,6 MB, 15,9 MB de `.m4a` — e a mídia com recorte tocando de
1,6 s em diante, 0 erro de mídia). 0 erros de jogo/console/página; as únicas "falhas" de rede são `net::ERR_ABORTED`
de mídia cuja carga o próprio navegador cancelou ao trocar de slide/desmontar o elemento (nenhum `<audio>` com
`error`).

**Pacote portátil de verdade** (zip montado agora, 58 MB, descompactado FORA do repositório, servidor do pacote com
PATH sem Node): nenhum arquivo `ffmpeg` no zip; o Publicar de um projeto sintético com música WAV gerou o site com
`media/<id>.wav` (`audio/wav`), sem erro, e a nota "áudio sem conversão — sem o conversor de áudio (pacote
ffmpeg-static) nesta instalação — normal no pacote portátil: 1 arquivo(s)…" apareceu nas notas do Publicar.

### Desvios / integração

- `packages/cli/src/commands/build.ts` (correção mínima, registrada aqui e no relatório da W8): depois do
  `buildAssets`, `notes.push(...(assets.report.audio?.notices ?? []))` — o Publicar do editor mostra só as notas do
  build e precisa dizer quando a música foi sem conversão —, e o terminal imprime as notas sem repetir (`new Set`).
  Portão da CLI verde (63 testes) e os testes do Publicar do editor também (28).
- `AssetBuildReport.audio` e `CacheMeta.durationMs/channels/sampleRate` (aditivos). Nenhum código de aviso novo.
- O `ffmpeg-static` é achado pela resolução normal do Node a partir do código: o pacote portátil descompactado
  DENTRO da pasta do repositório (não é o uso real) acharia o do repositório e converteria; fora dele, não acha.

### Pendências

- **Safari do iPhone**: não há iPhone aqui; o AAC-LC em MP4 com edit list é o formato do próprio iTunes/Apple Music
  (ouvir e conferir um recorte no aparelho: `docs/TESTE_COM_PESSOAS.md`, do arquiteto).
- **Ouvir** a 96 kbps no celular (os indicadores acima não são perceptuais). Pior caso medido: SNR 12 dB numa
  faixa VBR V2 do SUB; se incomodar, `audioBitrateKbps: 112`.

### Pedidos (W8)

11. **Barril** (`src/index.ts`, do arquiteto): reexportar de `./audio.ts` `findFfmpeg`, `FfmpegOption`,
    `AUDIO_PIPELINE_VERSION`, `ffmpegStaticPath` e, de `./build.ts`, o tipo `AudioBuildStats`; e trocar no comentário
    do topo "WAV → (pendente: sem ffmpeg no ambiente) copiar como está" por "áudio → AAC-LC `.m4a` com o ffmpeg do
    `ffmpeg-static` quando houver (W8)". Hoje a CLI lê `report.audio` pelo tipo estrutural.
12. **Editor** (via arquiteto, opcional): o `userNotes` do Publicar pode traduzir a nota "áudio sem conversão — …"
    para a frase do guia ("a música vai sem compressão neste computador; o jogo funciona igual, só fica mais
    pesado").

**Decisões do arquiteto de plantão (fechamento da W8, `docs/CONTRATO_MUDANCAS.md` "Pedidos da W8 — áudio"):** 11
**ACEITO** (barril e comentário do topo); 12 **ACEITO** (`editor/dev/publish-route.ts` `userNotes`: "A música foi
publicada sem compressão (N arquivo(s), X MB): este computador não tem o conversor de áudio — normal no pacote
portátil…" — ou "desligada"/"não funcionou", conforme o motivo — e "N música(s) não puderam ser comprimidas…"; teste `editor/test/w8-publish-notes.test.ts`; o guia
§2.10 cita a frase nova). A correção da CLI (`notices` nas notas do build, `new Set`) foi registrada no
CONTRATO_MUDANCAS e no CONTRACT da CLI. Os 2 minors da verificação independente (`local/.cache/w8/AUDIO.verify.json`)
foram corrigidos pelo arquiteto: (1) `findFfmpeg` com um caminho que é PASTA (opção ou `VNBOBO_FFMPEG`) dava
`spawn <caminho> ENOENT` no motivo — agora recusa antes ("o caminho do ffmpeg (option) é uma pasta, não o programa")
e o erro do `spawn` passa pelo mesmo filtro (teste novo em `audio.test.ts`); (2) o tempo frio depende da máquina
(acima e no guia).

## P04 (F5) — plano de imagens sobre o slide RESOLVIDO (W9, 16/10/2026)

Dono na F5 (PLANO_F5 §3): só `src/plan.ts` e `test/plan*.test.ts` deste pacote (o resto da P04 está em
`packages/cli/CONTRACT.md`, seção "P04", com as medições). O que a trilha de áudio fez (`audio.ts`, `buildMedia`)
não mudou.

- **Feito:** `planImages`/`planImageVariants` percorrem o RESOLVIDO de cada slide (`createSlideResolver`, UM por
  plano; FORMATO §5.3.7): palco herdado, pose sobrescrita (`overrides.w/h` muda o tamanho pedido; `overrides.image` =
  a Pose ▾ na caixa do sprite), objetos do layout com o retrato da fala na vaga (`characterImage`), mensagens do chat
  e a timeline com os efeitos sintetizados (uma entrada/`custom` com `animScale` aumenta a imagem). Imagens dos
  personagens (`icon`/`sprites`) são sempre publicadas (na vaga, no tamanho dela; sem uso resolvido, como as outras
  sem uso em slide: o palco inteiro) e nunca caem em `svgOnly`. Cadeia que não fecha (`InheritanceError`) → o slide
  entra CRU e vai para **`ImagePlan.unresolved`** (campo novo, aditivo — o tipo já estava no barril). Slide sem campos
  da F5 = o MESMO objeto: os 3 jogos têm o mesmo plano (os 3 sites saíram byte a byte iguais — CONTRACT da CLI).
  Quem ganha sem mudar nada: `buildAssets` (que recebe da CLI as seções já resolvidas), `variantOnDemand` (prévia),
  `server-preview.ts` e `editor/dev/preview-route.ts`.
- **Testes:** `test/plan-f5.test.ts` (6): fixture `vn` como está; enriquecida (sprite com w/h dobrados no passo de
  movimento → 640×1200 px contra 320×600 do cru; Pose ▾ 320×600; retratos 160×160 pela fala; sprite de personagem
  sem uso → palco); entrada com "Zoom" no retrato (240×240); personagem nunca "só SVG"; cadeia quebrada →
  `unresolved`; determinístico e independente da ordem.
- **Desvio:** nenhum na API (só o campo `unresolved`).
- **Pedido (arquiteto/dono de `src/build.ts`):** (1) `planFingerprint` do `variantOnDemand` não inclui
  `project.characters`: trocar o sprite/ícone de um personagem sem mexer nas seções mantém o plano velho na prévia (a
  variante ainda sai, pelo `naturalRequest`, no tamanho natural) — incluir `JSON.stringify(project.characters)`;
  (2) opcional: `referencedMedia`/`unpublishableImages` resolverem sozinhos (hoje dependem de quem chama passar as
  seções resolvidas — o `buildSite` passa; contorno documentado no CONTRACT da CLI).

## Critérios de pronto e testes

`docs/PLANO_F0.md` T06. Testes: `test/assets.test.ts` (sniff, inclusive WMF sem "placeable", EOT, OTF),
`header.test.ts` (DPI PNG/JPEG/BMP, BMP — inclusive máscara alfa com todos os alfas = 0 → opaco —, GIF,
`probeAsset`), `color-ops.test.ts` (cada `ColorOp` com pixels), `variant.test.ts` (BMP → WebP no tamanho
exibido, JPEG menor mantido sem EXIF, JPEG sem miniatura/MPF/JFXX/trailer com pixels idênticos — normal
e progressivo —, JPEG original só SOF0/1/2 de 8 bits, PNG opaco sem alfa, sem perdas, `clrChange` antes
do redimensionamento sem halo (com o controle da ordem errada), GIF animado com quadros e tempos, GIF
com `colorOps` + redimensionado sem misturar quadros, SVG, cache com UMA conversão para pedidos
simultâneos), `plan.test.ts` (fixture `minimal`, casos sintéticos, `setImage` com expressão, alvo em
outro slide por ObjectId/identidade/layout, alvo inexistente, imagens sem uso em slide e alternativas
SVG, `displayMax` do asset que não infla a variante pequena), `build.test.ts` (build completo, imagem só
da tabela publicada + notas, segunda execução do cache, conteúdo idêntico compartilhado, fontes — EOT
recusada, OTF publicada —, prévia com o mesmo pedido do build, novo build na mesma pasta apaga o que
saiu do resultado), `originals.test.ts` (ep2 real: 34 BMPs/157,9 MB; pulado sem `local/`), `audio.test.ts` (W8:
parâmetros — mono, taxa —, argumentos do ffmpeg, original × AAC, duração apresentada do MP4 por `elst`/`mdhd`,
procura do ffmpeg sem lançar — desligado, caminho inexistente, programa errado, `ffmpeg-static` ausente — e, com o
ffmpeg, o `buildAssets` de verdade: WAV/MP3 → `.m4a` com a mesma duração (≤ 1 ms), mono mono, sem metadados,
`moov` antes do `mdat`, MP3 pequeno mantido, arquivo corrompido publicado como está com nota sem caminho local, 2ª
execução do cache, saída determinística num cache frio, e o site antes sem ffmpeg perdendo os WAV/MP3 velhos).

### Resposta do arquiteto (W9, fim da onda 1 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 onda 1")

Pedido 3 da P04 (`build.ts`, do arquiteto): **ACEITO** — o `planFingerprint` do `variantOnDemand` inclui
`project.characters` (trocar o sprite de um personagem refaz o plano da prévia). Teste lento do `build.test.ts` com
30 s (pedido 7 da P04).

## Fechamento da F7 (W15, 22/10/2026 — arquiteto da F7 de plantão): o ambiente do ffmpeg (pedido B1 5)

O pedido B1 5 do PLANO_F7 §2.2 ("`spawn` do ffmpeg com `env` explícito e mínimo — arquiteto, dono do `@vnbobo/assets`")
**FEITO**: `src/audio.ts` — `ffmpegEnv(env?, platform?)` (exportado só para o teste; o barril não muda) e o `runProgram`
(o `-version` da procura e a conversão) com `env: ffmpegEnv()`. No Windows o filho recebe só `SystemRoot`/`windir`,
`PATH` = `<SystemRoot>\System32;<SystemRoot>` e `TEMP`/`TMP`; fora dele, `PATH` padrão e `TMPDIR`. Nada mais do ambiente
do editor/CLI passa ao ffmpeg (um token numa variável, `NODE_OPTIONS`, a pasta do usuário) — 2ª camada: o
`@vnbobo/deploy` já apaga as variáveis dele cedo (o canário da AC1 já dava 0 no ffmpeg). Saída igual (o cache do áudio
não muda: a chave é a versão do ffmpeg e os parâmetros). Testes: `audio.test.ts` +3 (Windows, fora do Windows, o padrão
lê `process.env` sem levar o canário); os de conversão de verdade com o `ffmpeg-static` continuam verdes COM o ambiente
mínimo (o WAV/MP3 → `.m4a` de 840 ms). Portão do pacote: 10 arquivos / 80 testes. No pacote portátil não há ffmpeg (a
procura para antes do `spawn`); o `server.mjs` muda só nesta função. Registro: `docs/CONTRATO_MUDANCAS.md`, "W15 —
fechamento da F7".

## W16 — D: desenho da entrada própria dos AVISOS DE LICENÇA (`@vnbobo/assets/notices`) — NÃO aplicado (22/10/2026)

Pendência do fechamento da F7 ("Pedidos da W15 — fechamento da F7": o `tools/privacy/src/notices.ts` importado por
caminho relativo por `packages/player/vite.config.ts`, `packages/editor/vite.config.ts` e
`packages/editor/launcher/package.ts`; o subcaminho `@vnbobo/privacy/notices` pediria o `@vnbobo/privacy` no player e
fecharia o ciclo player → privacy → cli → player). Nesta onda os 4 arquivos que mudariam são de OUTRAS tarefas
(`tools/privacy/**` e os dois `vite.config.ts`/o lançador estão sendo mexidos pelas tarefas A, B e C da W16): por isso
o desenho fica registrado aqui e em `docs/CONTRATO_MUDANCAS.md` ("W16 — D", pedido ao arquiteto), sem código.

**Desenho (zero aresta nova no grafo do workspace, nenhuma instalação):**

- o módulo vai INTEIRO (o mesmo texto; só `node:fs`, `node:path` e o TIPO `Plugin` do Vite) para
  `packages/assets/src/notices.ts`, com `"./notices": "./src/notices.ts"` no `exports` deste pacote. O
  `@vnbobo/assets` depende só de `@vnbobo/fonts` e `@vnbobo/format` (nenhum dos dois depende de player, CLI ou
  privacidade) e JÁ é `devDependency` do player e do editor — os 3 consumidores passam a importar
  `@vnbobo/assets/notices` sem dependência nova e sem ciclo (conferido nos `package.json` de hoje: player
  `devDependencies` tem `@vnbobo/assets`; editor idem; `@vnbobo/assets` → `@vnbobo/fonts`, `@vnbobo/format`);
- o `vite` (só tipo) já está içado na raiz; para o pacote declarar o que usa: `"vite": "8.3.4"` nas
  `devDependencies` daqui (a MESMA versão do player/editor/CLI — a linha do `package-lock.json` como a da W15 do
  importador, sem baixar nada);
- `tools/privacy/src/notices.ts` vira `export * from '@vnbobo/assets/notices';` (a privacidade já depende da CLI, que
  depende deste pacote) — o `tools/privacy/test/notices.test.ts` continua valendo sem mudar (ou muda para
  `packages/assets/test/`);
- os 3 imports trocam para `from '@vnbobo/assets/notices'` (`player/vite.config.ts:26`, `editor/vite.config.ts:14`,
  `editor/launcher/package.ts:52`) e o `CLI_CONFIG.playerSources` (`packages/cli/src/config.ts`) troca
  `'tools/privacy/src/notices.ts'` por `'packages/assets/src/notices.ts'` (a lista que diz quando o bundle do player
  está velho — 1 bundle novo do player, esperado);
- conferir: `npm run gate -- assets`, `tools/privacy` (`notices.test.ts`), `editor` (`launcher-licenses`), `cli`
  (`licenses-w15`) e um `npm run portatil` seco (o `THIRD_PARTY.txt` igual).

Alternativa considerada e recusada: um pacote NOVO só de build (`tools/build-notices`) — também sem ciclo, mas pede
`package.json` novo, a junção do workspace (um `npm install` local que regrava o `package-lock.json`) e mais um nome
para manter, sem ganho sobre o `@vnbobo/assets`, que já é a peça de BUILD da mídia (sharp/libvips e ffmpeg, justamente
os avisos que o portátil leva).

Conferido (`local/.cache/w16/D/graph-check.mjs`, os `package.json` de `packages/*` e `tools/*`, dependências +
`devDependencies` `@vnbobo/*`): hoje **0 ciclos**; com o desenho (a privacidade passando a depender do `@vnbobo/assets`)
**0 ciclos** e o `@vnbobo/assets` não alcança player, CLI, privacidade nem editor; com o subcaminho recusado
(`@vnbobo/privacy` no player) **1 ciclo**: `@vnbobo/cli → @vnbobo/player → @vnbobo/privacy → @vnbobo/cli`.

## W16 — D: a variante QUENTE sem reler o original (dono do `@vnbobo/assets` nesta onda; 22/10/2026)

Achado ao medir o item 4 da tarefa D (o clique no Mapa do Jogo esperando as imagens do palco): o servidor do editor
pede `variantOnDemand` a CADA imagem do palco e a cada miniatura, e o pedido QUENTE (variante já no cache) custava a
impressão digital do plano com uma consulta ao disco POR SEÇÃO, em série (SUB: 19), mais a leitura do ORIGINAL inteiro e o
SHA-256 dele — sob o limite de 3 conversões do servidor, uma fila de pedidos quentes atrás de miniaturas frias.

- `src/variant.ts`: `AssetIdentity` + `VariantContext.identity?` + `projectFileIdentity(projectDir)` (caminho, tamanho,
  `mtimeNs`, `ctimeNs` e inode — `null` fora da pasta ou sem arquivo); `ensureVariant` lembra o SHA-256 dos bytes por
  identidade (`VARIANT_DIGEST_MEMO` = 8.192 entradas, as mais recentes): o pedido quente custa uma consulta de metadados
  mais o `cacheGet`, sem ler o original. A CHAVE do cache é a MESMA de antes (`sha256(sha256(bytes) \n parâmetros)` — os
  caches existentes valem) e, quando vai converter, os bytes lidos AGORA mandam (o arquivo mudou sem mudar a identidade →
  a chave segue os bytes, e a memória também). Sem `identity` (leitor próprio — `readAsset`), igual a antes.
- `src/build.ts`: o contexto padrão (`readAsset` ausente) usa `projectFileIdentity`; `planFingerprint` consulta as
  seções EM PARALELO (o mesmo texto, na mesma ordem).
- `src/index.ts`: exporta `projectFileIdentity`, `VARIANT_DIGEST_MEMO` e o tipo `AssetIdentity`.

**Medido** (`local/.cache/w16/D/variant-ab.{ts,json}`, 22/10 16h37, a cópia do HEAD do pacote × o de agora no MESMO
processo e no MESMO cache, 20 imagens por jogo, 3 rodadas alternadas, máquina com as outras tarefas):

| Jogo (seções) | pedido quente, um por vez (mediana / p90) | 20 quentes com o limite de 3 do servidor |
| ------------- | ----------------------------------------- | ---------------------------------------- |
| SUB (19)      | 15,3 / 35,8 ms → **7,3 / 15,2 ms**        | 188–242 ms → **59–130 ms**               |
| Salve (11)    | 6,8 / 12,1 ms → **3,5 / 6,6 ms**          | 101–105 ms → **28–48 ms**                |
| JANTAR (11)   | 6,1 / 11,6 ms → **3,7 / 7,2 ms**          | 57–67 ms → **35–43 ms**                  |

Com o disco disputado (a tarefa A apagando/criando dezenas de milhares de links ao mesmo tempo, 16h0x) o mesmo pedido
quente chegou a 311–403 ms (antes; `variant-prof.ts`) — a parte que some é exatamente a das idas ao disco.

**Testes:** `test/variant-warm-w16.test.ts` (NOVO, 6): o 1º pedido lê e converte, os 3 seguintes vêm do cache com 0
leituras (o código de antes lê a cada pedido: 4); a chave é a de antes (um contexto sem identidade acha a mesma entrada;
`cacheGet` pela fórmula antiga); identidade nova relê e gera a variante dos bytes novos; bytes trocados SEM mudar a
identidade + variante nova → a entrada fica na chave dos bytes lidos; identidade `null` = lê sempre;
`projectFileIdentity` muda com o arquivo, `null` fora da pasta/sem arquivo, e o caminho completo com o leitor padrão
converte uma vez só.

**Sem regressão:** `npm run gate -- assets` (22/10, 17h43) **OK** — typecheck (2 configurações), **11 arquivos / 86
testes**, Prettier dos caminhos desta tarefa. Os 3 sites construídos de novo com o pacote novo (`vnbobo build`, 17h42,
`local/.cache/w16/D/dist-depois2/`) × os de 10h03: `game/**` IDÊNTICO arquivo a arquivo nos 3 (`compare-dist2.mjs`; só
o app do player mudou — `index-*.js`, `index.html`, `sw.js` —, pelas mudanças da tarefa C no player). O importador usa só
`@vnbobo/assets/sniff` (não mudou).

## W16 — fechamento (arquiteto de plantão; 23/10/2026): `@vnbobo/assets/notices` APLICADO e o barril ratificado

- O desenho da tarefa D (seção "W16 — D: desenho" acima) **APLICADO** como estava: NOVO `src/notices.ts` (o módulo
  inteiro, o mesmo código + um parágrafo no cabeçalho dizendo de onde veio); `"./notices": "./src/notices.ts"` no
  `exports`; `"vite": "8.3.4"` nas `devDependencies` (só o TIPO `Plugin`; a linha do `package-lock.json` à mão, como a do
  importador na W15 — nada baixado nem instalado); os 3 consumidores importam `@vnbobo/assets/notices`
  (`player/vite.config.ts`, `editor/vite.config.ts`, `editor/launcher/package.ts`); `tools/privacy/src/notices.ts` só
  reexporta (com `@vnbobo/assets` nas dependências da privacidade — 0 ciclos, conferido pela D); o
  `CLI_CONFIG.playerSources` aponta o arquivo novo. O `tools/privacy/test/notices.test.ts` testa pelo reexporto (sem
  mudar). Como o `assets/src` já está nas fontes do lançador (`EDITOR_SOURCE_PACKAGES`), uma mudança nos avisos agora
  remonta o editor (antes, em `tools/privacy`, não remontava).
- Conferido: `npm run typecheck` 27 ok; `notices` (privacidade), `launcher-licenses`, `licenses-w15`,
  `launcher-freshness` 20/20; o player remontado pela impressão nova (`local/.cache/player/e503ebffc7718c70`) com o
  `LICENSES.txt` IGUAL byte a byte ao de antes (4.560 B); um `npm run portatil` seco (`--out` numa pasta temporária,
  30 s, 56,3 MB, 603 arquivos): os 34 arquivos de licença (o `THIRD_PARTY.txt` do editor e do servidor, o
  `LICENSES.txt` do player, as licenças do Node/LGPL/fontes) IGUAIS aos do zip da W15; mudaram só o `index.html`/`sw.js`
  e o `.vnbobo-player.json` do player, o `server.mjs`, o `index.html` do editor e o `LEIA-ME.txt` (o código da W16). O zip
  de `local/dist/vnbobo-editor` não foi regravado.
- O barril (`src/index.ts`: `projectFileIdentity`, `VARIANT_DIGEST_MEMO`, `type AssetIdentity` — a tarefa D editou o
  barril do arquiteto; verificador da D, achado 2): **RATIFICADO** (leitura do cache de variantes, aditiva; o teste
  `variant-warm-w16` usa pelo barril).
- Portão `assets` e o GLOBAL: `docs/CONTRATO_MUDANCAS.md`, "W16 — fechamento".

## W19 — rename "Novelo" → "VNbobo" (arquiteto do rename; 24/10/2026)

Decisão #23 do Erick. Codemod em todo o repositório (escopo `@vnbobo/*`, textos, identificadores, rotas, variáveis) com
os identificadores PERSISTIDOS protegidos; inventário completo e motivos em `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".
Neste pacote: o ffmpeg do build vem de `VNBOBO_FFMPEG` (`FFMPEG_ENV`) ou, sem ela, do antigo `NOVELO_FFMPEG`
(`LEGACY_FFMPEG_ENV`); os avisos de licença dizem "VNbobo". Correção final da W19: o motivo "conversão de áudio
desligada (<variável>=off)" cita a variável que foi lida (`NOVELO_FFMPEG` quando só ela existe). Teste: `audio.test.ts`.

## W19 — conserto do grupo pipeline (3ª caça a bugs pelo uso real; 24/10/2026)

- **PPTX-03 — `sniff` reconhece a mídia que o navegador NÃO toca** (`src/sniff.ts`): ASF (`video/x-ms-asf`, `.asf` —
  WMV/WMA, pelo GUID do cabeçalho), AVI (`video/x-msvideo`), MIDI (`audio/midi`, `.mid`) e AIFF/AIFC (`audio/aiff`).
  Todos `kind: 'other'` — nada muda no que o build publica (continuam fora, com o motivo `formato não publicável
  (<mime>)` em vez de `application/octet-stream`); o importador avisa `media.unsupportedFormat` com o nome do formato.
  O asset de um WMV reimportado passa a ser gravado `assets/<id>.asf` (antes a extensão do nome).
- O que cita esses arquivos sai da versão PUBLICADA na CLI (`cli/src/unpublishable.ts`); este pacote não mudou o build.
- Teste NOVO `test/sniff-w19.test.ts` (2; A/B: sem o trecho, 1 de 2 vermelho — o outro é o controle). Os 3 jogos: os
  mesmos assets e mimes (importação antes/depois idêntica — ver o CONTRACT do importador, W19).

## F8.06 — Miniaturas de save (`src/thumb.ts`, onda 2a; 26/10/2026)

`THUMB_CONFIG` (320 px, ≤ 30 KB, qualidades WebP 74→22, `media/thumbs/`), `isThumbFullscreenObject` (= a regra do
runtime), `thumbCandidates(project, sections)` (fundos de imagem + telas cheias dos slides RESOLVIDOS), `makeThumb`,
`buildThumbs({ candidates, images, gameDir, cacheDir })` (da imagem JÁ publicada; cache em disco por bytes, parâmetros
e versão). Testes: `test/thumb-f8.test.ts` (5: ruído 1920×1080 → 320×180 WebP ≤ 30 KB; sem ampliar; paridade com o
runtime em 200 caixas; cache — 2ª vez 0 geradas; o `buildSite` publica `BuildManifest.thumbs` e o `@vnbobo/cli/site` é o
mesmo `buildSite`). Medido: build da fixture sintética com 2 imagens de ruído ≈ 5,4 s; miniaturas 1.938 e 1.284 bytes.
Portão: os 2 testes do `build.test.ts` (`buildAssets`, de outro dono) estouram o prazo de 5 s com a máquina disputada e
passam sozinhos.

### Pedidos

| Para | Pedido | Situação |
|---|---|---|
| arquiteto de plantão (barril `src/index.ts`) | `export { THUMB_CONFIG, ThumbTooLargeError, buildThumbs, isThumbFullscreenObject, makeThumb, thumbCandidates, type ThumbBuildResult } from './thumb.ts';` — e a CLI troca o import relativo (contorno) pelo do barril | **APLICADO** (plantão, fechamento da 2a; a CLI importa do barril) |

### Correção final (28/10/2026, apontamentos do verificador)

- **Teto de 30 KB garantido**: `makeThumb` cabe DENTRO de 320×320 (`fit: inside`, sem ampliar — a imagem alta também é
  limitada); nem a menor qualidade cabe = encolhe a caixa (`THUMB_CONFIG.scales` 1→0,25); nem assim =
  `ThumbTooLargeError`, que o `buildThumbs` põe em `failed` (a CLI já avisa); nunca publica acima do teto.
  `THUMB_CONFIG.version` 2 (o cache refaz). Medido (ruído xorshift puro, 1 amostra): 2560×1440 → 320×180 5.254 B;
  1920×1080 → 9.134 B; 1080×1920 → 180×320 9.486 B; 1080×2400 → 144×320 5.112 B; 300×4000 → 24×320 442 B (antes:
  477.352 B publicados acima do teto); ~150–360 ms cada.
- **Paridade com o `setImage`**: `thumbCandidates` também inclui o asset FIXO de todo `setImage` (em qualquer lugar
  das seções) cujo alvo, por ID ou `{ identity }`, é uma imagem de tela cheia — o runtime grava o asset trocado pelo
  mundo. `setImage` com `assetExpr` não é resolvível no build (o slot fica sem miniatura, com o rótulo; documentado).
- **`visibleWhen`**: o build já gera candidato para toda tela cheia (com ou sem condição); no runtime,
  `saveThumbAsset` ganhou o avaliador opcional (`SavesHost.visibleWhen`; ligação pedida ao plantão no runtime).
- **Variante de cor**: o fallback casa só `<asset>-<16 hex>` (`imageVariantKey`), não outro asset com o mesmo prefixo.
- Testes novos em `thumb-f8.test.ts` (10 no total): alta/estreita e retrato na caixa e no teto; erro quando nada cabe;
  prefixo de outro asset não serve; `setImage` por ID e por identity; `visibleWhen` com e sem avaliador.

## Efeitos Artísticos (arquiteto, 27/10/2026)

Desenho normativo: `docs/EFEITOS_ARTISTICOS.md`. Puro (sem Node/DOM; `tsconfig.src.json` confere `src/effects/**`).

- `@vnbobo/assets/effects` (export NOVO): `ARTISTIC_EFFECTS`, `ARTISTIC_CATEGORIES`, `artisticEffect`,
  `effectsOfFamily`, `resolveArtisticParams`, `applyArtistic`, `applyArtisticFrames`, `artisticKernelTag`,
  `pendingArtisticEffects`, `ARTISTIC_RUNTIME` (tamanho de trabalho por custo: médio 4 MP, pesado 2 MP; orçamento
  120/350/1500 ms por MP; teto 3 s em 4 MP), tipos `ArtisticEffectDef`/`ParamSpec`.
- `src/effects/kit.ts`: ajudantes compartilhados e testados (dono: arquiteto).
- `src/effects/{pp-sketch,pp-paint,cinema,retro,art}.ts`: uma família por arquivo, dono = a tarefa da família;
  hoje ESQUELETOS (64 `pending`).
- `applyColorOps`: `ColorOpsOptions.{width,height,frames}` — obrigatórios com `artistic` (lança sem eles).
  `variant.ts` passa o tamanho; a chave do cache ganha `fx` (versões dos kernels) só quando há efeito artístico.
- Testes: `test/effects-registry.test.ts` (registro, kit, despacho) e `test/effects-support.ts` (imagens sintéticas e o
  CONTRATO por efeito, chamado por `test/effects-<família>.test.ts`).

### Pedidos (Efeitos Artísticos)

As famílias pedem aqui ajudantes novos do kit (com o caso sintético); o arquiteto promove.

## Efeitos Artísticos — fechamento (arquiteto, 28/10/2026)

- **Famílias entregues** (64/64, nenhum `pending`): pp-sketch 12 (`src/effects/pp-sketch.ts`), pp-paint 12
  (`pp-paint.ts`), cinema 13 (`cinema.ts`), retro 13 (`retro.ts`), art 14 (`art.ts`; alfa `shape` em
  cross-stitch/silhouette/sticker-outline/outer-aura/ghost e `warp` em swirl). Testes por família:
  `test/effects-<família>.test.ts` (contrato + visual + soma FNV-1a por kernel).
- **Custos atuais** (medidos; catálogo em docs/EFEITOS_ARTISTICOS.md §1.4): 16 leves, 37 médios, 11 pesados
  (paint-strokes, paint-brush, watercolor-sponge, tilt-shift, zoom-blur, dreamy-glow, light-rays, oil-paint,
  watercolor, stained-glass, blueprint). `blueprint` → pesado e versão 2 no fechamento.
- **Versões > 1** (o cache refaz a variante): noir, chromatic-aberration, light-rays, water-ripple, blueprint.
- `test/effects-support.ts`: orçamento = 1 aquecimento + mínimo de 3 (`minRunMs`), folga 5× fora do `EFX_BENCH`, tempo-limite de 60 s nos testes
  pesados do contrato.
- Fidelidade: o build (`variant.ts`) e o editor assam com a MESMA `applyColorOps`; o arquivo publicado é o WebP
  byte a byte desses pixels (conferido no Edge).
- Pedidos de promover ao kit os ajudantes rápidos de pp-sketch/pp-paint: **ADIADO** (mudaria bytes de outras famílias
  no fechamento) — rodada de desempenho futura.
- **Polimento visual (28/10):** versões novas — marker 3, photocopy 3, cutout 3, plastic-wrap 2, line-drawing 2,
  crisscross-etching 2, pencil-grayscale 2, pastels-smooth 3, posterize 3, pixel-art 3, night-vision 2, x-ray 2,
  watercolor 2, cross-stitch 2, sticker-outline 2, silhouette 2, oil-paint 3, comic 4 (`comic` → pesado: ~430 ms/MP);
  custos agora 16 leves, 36 médios, 12 pesados. O que mudou e por quê: docs/EFEITOS_ARTISTICOS.md §7.3. Pendente
  (pedido): o kernel receber o `amount` (CRT e Redemoinho com Intensidade parcial só misturam com o original).

## F8-C — tema e famílias citadas no build (dono do build do assets, onda 2b; 28/10/2026)

Atende o **pedido 4 da F8.05** (imagens e famílias do tema) e o **pedido 5 da F8.03d** (famílias dos estilos do
`palco*.json` no texto gerado). Arquivos: `src/build.ts`, `src/fonts.ts`, `test/build-f8-theme.test.ts` (novo);
`player/src/version/version.css` (a linha do pedido 3 da F8.05).

### Feito

- **Imagens do tema** (`withThemeImages`, `build.ts`): cada asset de `playerSettingsAssetIds(project.player)` que é
  imagem ganha o pedido pela CHAVE SIMPLES (`manifest.images[<AssetId>]`, o que `imageUrl({ asset })` do player
  procura), com no mínimo o palco inteiro (`outputSize` nunca amplia: sai no tamanho natural até 1920×1080). Antes, a
  imagem só usada pelo tema saía como "sem uso em slide" (mesma chave, por acaso), mas a que também aparecia num slide
  com `colorOps` NÃO tinha a chave simples (o tema caía na cor) e a que aparecia numa caixa pequena saía pequena
  (botão 320×96 publicado 80×24 — teste). Contadas à parte: `report.themeImages` + nota "N imagem(ns) do tema do
  player…" (não entram mais na nota "sem uso em slide"). A prévia (`variantOnDemand`) usa o MESMO plano e a impressão
  digital inclui as imagens do tema. Sem tema: o mesmo array de pedidos (teste `toBe`).
- **Famílias citadas direto** (`directFontFamilies` + `planDirectFamilies`, `fonts.ts`): `player.theme.fonts`
  (`title`/`ui`/`reading`) e o texto (`font`/`fontEa`/`fontCs` em qualquer lugar das seções e do `project.json`, menos
  `fonts`/`assets`/`import`; `fontSym` nunca). Família já coberta por `fonts.substitutions` ou por `fonts.faces` →
  nada novo. Família de `WEB_FONTS` (sem diferenciar maiúsculas; grafia oficial no CSS) → publicada como a substituta
  de si mesma (`requiredFaces`: os mesmos pesos/itálicos de sempre) → `report.fontFamilies` + nota. Qualquer outra
  (inclusive Microsoft/Monotype — `proprietary: true`) → **aviso `text.fontUnknown`** (código de `WARNING_CODES`) em
  `report.fontWarnings` + nota `text.fontUnknown: …` + log; NUNCA arquivo. `buildFonts(…, { sections })` (opção nova,
  aditiva; sem ela, só tema + `project.json`). Nenhuma família citada direto → `fonts.css` byte a byte como antes.
- `version.css`: `.nvp-version-pill .nvp-btn` fundo → `var(--vnbobo-hint-bg)` (sem tema, o mesmo `rgba(0,0,0,.78)`).

### Medido (28/10/2026; Windows 11, Edge instalado; 8 tarefas em paralelo na máquina)

- **Projeto sintético → `vnbobo build --dir` (produção) → site estático em 127.0.0.1:6070 → Edge Android emulado
  800×360** (fixture `vn` + tema com `Chewy`/`Nunito` e 2 imagens com ruído e gradiente; script privado
  `local/.cache/f8c/e2e-theme.mjs`): build 8,0 s; `fonts.css` com Chewy, Nunito e Comic Relief (a fixture usa
  `Comic Relief` direto no texto sem substituição — antes do conserto o build NÃO a publicava); as 2 imagens do tema
  no manifesto (192×192 e 240×72, WebP) e pedidas pela página; `document.fonts`: Chewy 400 e Nunito 400 `loaded`;
  título computado `Chewy, system-ui, sans-serif`; **0 requisição falha, 0 erro de página**; print conferido (título
  em Chewy, botão em Nunito, painel e botão com as imagens do tema).
- Pílula de versão no Edge: fora do `#app` (sem tema) `rgba(0, 0, 0, 0.78)` — igual a antes; dentro do `#app` com o
  tema `rgba(28, 42, 56, 0.94)` (= `--vnbobo-hint-bg` do tema).
- Testes: `build-f8-theme.test.ts` 5/5; `build.test.ts` sem mudança; CLI `build-f7`, `commands`, `dir-engine`,
  `commands-server` 81/81; player `theme-css` + `version-w15` 7/7.
- **Portão** `npm run gate -- assets --paths src/build.ts src/fonts.ts test/build-f8-theme.test.ts`: OK (typecheck
  2/2, 21 arquivos / 781 testes, prettier).
- **Portão do player** `npm run gate -- player --paths src/version/version.css test/theme-css.test.ts` (8 tarefas em
  paralelo): prettier OK; 50 de 55 arquivos verdes (325 testes), `theme-css` verde. FALHOU só por arquivos de OUTRAS
  tarefas em andamento: typecheck em `test/settings-f8-audio.test.ts` l. 151 (F8.08); `e2e-vn`/`e2e-f8-sensitive` não
  compilam (`titleSlideOf` não exportado por `title/title.ts`, F8.04); `g7`/`player.test` "pausa sobreposta" (telas das
  Configurações, F8.07). Nenhum toca `version/**` nem o `theme-css`.
- Privacidade (Anexo B): só nomes inventados ("Fonte Inventada Sem Arquivo"), famílias livres do pacote e uma da
  Microsoft como caso negativo; IDs `pnl0000000000000`…; nenhuma contagem/nome/dimensão do jogo de teste.

### Desvios

- `player/test/theme-css.test.ts` (do plantão desde o fechamento da 2a): tirei SÓ a linha
  `'version/version.css .nvp-version-pill .nvp-btn background'` da lista de cores fixas restantes — o próprio plano
  manda a linha sair quando o dono troca a cor (a F8.09 faz o mesmo com a do `chapters.css`).

### Pedidos

1. **Plantão (`player/src/style.css`):** a regra de contorno `.nvp-themed .nvp-version-pill .nvp-btn { background:
   var(--vnbobo-hint-bg) }` ficou redundante (mesmo valor) — pode sair.
2. **Dono de `cli/src/server-preview.ts` (prévia):** passar `{ sections }` em `buildFonts(project, gameWork, …)` para
   a prévia publicar também as famílias citadas no TEXTO (hoje ela já pega as do tema e do `project.json`).
3. **Editor (Publicar):** nada — usa o mesmo `buildAssets`. Opcional: mostrar `report.fontWarnings` nas notas do
   Publicar (já saem em `report.notes`).
