# Efeitos Artísticos e Filtro do Slide — desenho e catálogo final (arquiteto, 27–28/10/2026)

> Pedido do Erick (27/10/2026), a pedido de um amigo: "adicione a aba efeitos artísticos com vários parecidos com o do
> PowerPoint e muitos novos". Este documento é o DESENHO NORMATIVO das tarefas que vêm depois (5 famílias de kernels,
> editor, filtro do slide). Registro das mudanças em arquivos compartilhados: `docs/CONTRATO_MUDANCAS.md`, "Efeitos
> artísticos e filtro do slide — arquiteto, 27/10" e "Efeitos artísticos — fechamento" (28/10). **Situação (28/10):
> ENTREGUE** — 64/64 efeitos com kernel (nenhum `pending`), 14 presets do filtro, aba no editor; catálogo do §1.4
> medido; fechamento no §7.

**Duas coisas diferentes, de propósito:**

|                          | Efeito artístico de IMAGEM                                                                       | Filtro do SLIDE                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| O quê                    | 64 efeitos (22 do PowerPoint + 42 novos) numa imagem                                             | Clima da cena inteira (memória, noite, terror, VHS…)               |
| Dado                     | `ColorOp { op: 'artistic', effect, amount?, params?, seed? }` em `ImageRef.colorOps`             | `Slide.filter?: SlideFilter`                                       |
| Onde roda                | ASSADO em pixels: build (`@vnbobo/assets` `applyColorOps`) e editor (mesma função, no navegador) | AO VIVO no `@vnbobo/render` (CSS `filter` + camadas baratas)       |
| Custo no celular         | ZERO (o jogo baixa a imagem pronta)                                                              | Uma camada de composição; granulação animada opcional e desligável |
| Fidelidade editor × jogo | Exata (mesmo kernel puro, mesmos bytes de entrada)                                               | Exata (mesmo DOM do render nos dois)                               |

---

## 1. Efeitos artísticos de imagem

### 1.1 Dado (formato)

`ColorOp` ganha a variante `artistic` (`packages/format/src/types/paint.ts`; IDs em `packages/format/src/artistic.ts`):

- `effect`: um de `ARTISTIC_EFFECT_IDS` (64, kebab-case ASCII, ESTÁVEIS — nunca renomear nem reaproveitar). ID
  desconhecido = ERRO de validação (um consumidor antigo recusa, falha alta — regra da F8).
- `amount` 0..1 (ausente = 1): mistura com a imagem de ENTRADA da op. 0 = identidade EXATA. É a "Transparência" do
  PowerPoint ao contrário (amount = 1 − transparência; a interface mostra "Transparência" como o PowerPoint).
- `params`: `Record<string, number | boolean | string>` (≤ 12 chaves camelCase; texto = cor `#RRGGBB[AA]` ou opção
  kebab-case). Nomes e faixas vêm do REGISTRO (`@vnbobo/assets/effects`); o formato não conhece a faixa de cada
  efeito — o kernel GRAMPEIA (`resolveArtisticParams`) e ignora chave desconhecida.
- `seed` inteiro 0..2³¹−1 (ausente = 0): semente do ruído. Mesmo dado = mesmos pixels em qualquer máquina.
- No máximo `ARTISTIC_LIMITS.maxPerImage` = 3 efeitos artísticos por `colorOps` (a galeria TROCA o efeito; o painel
  pode EMPILHAR até 3, ex.: Pixel Art + Tela CRT).
- ORDEM: as ops rodam na ordem da lista. O editor grava: cor transparente → cor → correções → ARTÍSTICOS (por último,
  como o PowerPoint, que aplica o artístico sobre a imagem corrigida).
- Chave da variante: `imageVariantKey` já hasheia a lista inteira — a op nova entra sem mudança.
- Projetos antigos: idênticos (nenhum campo novo obrigatório; nenhuma migração; `novelo/1` igual).

### 1.2 Execução (build e editor)

- `applyColorOps(rgba, ops, { width, height, frames? })` (`@vnbobo/assets/color-ops`): `width`/`height` passam a ser
  OBRIGATÓRIOS quando há `artistic` (lança sem eles — falha alta); as outras ops continuam por pixel. GIF animado:
  `height` = altura da tira e `frames` = quadros; cada quadro roda sozinho com semente `seed + índice`.
- Build: `variant.ts` já passa o tamanho (aplicado nesta mudança). Chave do CACHE do build: + `fx` = etiqueta de versão
  dos kernels usados (`artisticKernelTag`: `"blur@1,noir@p"`) — SÓ quando há efeito artístico (o cache dos projetos de
  antes continua valendo). Família que mudar a saída de um kernel SOBE `version` no registro.
- Editor: `packages/editor/src/insert/color-bake.ts` (e `image-tools/engine.ts`) passam `width`/`height` do canvas —
  tarefa do editor (§3). Até lá, a assadura de uma imagem com efeito artístico falha e o editor mostra o original.
- TAMANHO DE TRABALHO (`ARTISTIC_RUNTIME.workMaxPixels`): `light` sempre no tamanho cheio; `medium` acima de 4 MP e
  `heavy` acima de 2 MP rodam numa cópia reduzida (média de área) e voltam ao tamanho original (bilinear) antes da
  mistura. Como todo tamanho é fração do menor lado, o visual é o mesmo; isto cumpre "≤ 3 s numa imagem de 4 MP".
- O editor reduz a no máximo 16 MP antes de assar (`COLOR_BAKE.maxPixels`); o build assa no tamanho natural. Imagens
  ≤ 16 MP: bytes idênticos. Maiores: mesmo visual (parâmetros relativos).

### 1.3 Regras dos kernels (contrato — `test/effects-support.ts`, `describeEffectContract`)

1. **Puro** (sem Node/DOM; `tsconfig.src.json` confere): roda em Web Worker no editor.
2. **Independente da resolução**: todo tamanho é FRAÇÃO DO MENOR LADO (`unit: 'side'`, `sidePx`). Teste: o dobro do
   tamanho dá a mesma aparência média (±20/255 por canal).
3. **Alfa reto** (RGBA não pré-multiplicado). Três modos (`ArtisticEffectDef.alpha`):
   - `preserve` — o DESPACHO copia o alfa da entrada (transparente continua transparente, garantido); o kernel cuida
     do RGB e pondera desfoques pelo alfa (`blurRgba`, `kuwahara`, `resizeRgba`, `mixImages` do kit) — sem halo escuro;
   - `warp` — distorção geométrica/desfoque: o alfa anda com os pixels (`sampleBilinear` pré-multiplicado);
   - `shape` — usa o CONTORNO do alfa de propósito (silhueta, adesivo, aura, fantasma, holograma, pixel art,
     ponto-cruz) e pode criar/alterar alfa, SEMPRE dentro do quadro (o objeto nunca cresce).
     Universal: imagem toda transparente continua toda transparente.
4. **Determinístico**: ruído só por `createRng(seed)`, `hash2`, `valueNoise`, `fbm` do kit; nunca `Math.random`, data
   ou ordem de objeto. `seeded: true` = a semente muda o resultado; `false` = não muda (testado).
5. **`amount`**: o kernel NÃO aplica; o despacho mistura (`mixImages`; 0 = cópia exata, 1 = efeito).
6. **Orçamento no Node** (`ARTISTIC_RUNTIME.budgetMsPerMp`): leve ≤ 120 ms/MP, médio ≤ 350 ms/MP, pesado ≤ 1,5 s/MP;
   teto 3 s numa imagem de 4 MP. O teste de contrato mede numa imagem de 0,26 MP com folga 5× (desde o fechamento; era 2,5×) (o portão roda junto
   com outras suítes) e, desde o fechamento (28/10), **1 aquecimento + o MÍNIMO de 3 execuções** (`minRunMs`; um
   disparo frio oscilava 2–5× sob carga) com tempo-limite de 60 s nos testes que rodam o efeito várias vezes;
   `EFX_BENCH=1` mede em 4 MP sem folga.
7. Kernel devolve imagem NOVA do mesmo tamanho; nunca altera a entrada.

### 1.4 Catálogo (64 efeitos)

Gerado do REGISTRO (`packages/assets/src/effects/*.ts` — a fonte única de nomes, categorias e parâmetros; mudou lá,
regere aqui). Tamanhos "× menor lado" = fração do menor lado da imagem. "Algoritmo" é o ESBOÇO de referência — a
família pode melhorar, mantendo o visual descrito, os parâmetros e o contrato. Categorias da galeria:
Desenho e Traço · Pintura · Textura e Material · Foto e Cinema · Desfoque e Distorção · Retrô e Digital · Visões
Especiais · Quadrinhos e Pôster · Personagem (pelo contorno).

**Resumo medido (28/10, Node 26, máquina livre; `local/.cache/efx/ACCEPT/bench.ts`: cena sintética, 1 MP = mínimo
de 2 após aquecimento; 4 MP = 1 execução, já com o tamanho de trabalho):**

| Categoria da galeria       | Efeitos |
| -------------------------- | ------- |
| Desenho e Traço            | 12      |
| Pintura                    | 7       |
| Textura e Material         | 7       |
| Foto e Cinema              | 10      |
| Desfoque e Distorção       | 8       |
| Retrô e Digital            | 6       |
| Visões Especiais           | 5       |
| Quadrinhos e Pôster        | 5       |
| Personagem (pelo contorno) | 4       |
| **Total**                  | **64**  |

| Custo  | Efeitos | Orçamento (ms/MP) | Mediana medida | Pior medido     |
| ------ | ------- | ----------------- | -------------- | --------------- |
| leve   | 16      | 120               | 54             | 114             |
| médio  | 36      | 350               | 165            | 308 (marker)    |
| pesado | 12      | 1.500             | 428            | 887 (oil-paint) |

22 efeitos com nome do PowerPoint (todos os 22 da galeria dele) + 42 novos. Nenhum passa do orçamento do seu custo; o
mais lento em 4 MP é a Aquarela (2,46 s; teto 3 s). Linhas dos efeitos do polimento visual (§7.3) remedidas em 28/10. No editor, a assadura roda num Worker (a página não trava).

#### Família pp-sketch — Desenho e Traço (`src/effects/pp-sketch.ts`, 12 efeitos)

- **`marker` — Marcador** · Desenho e Traço · PowerPoint: Marcador / Marker · custo médio · semente não · alfa preserva · medido 308 ms/MP, 0,92 s em 4 MP · versão 3
  - Visual: Cores chapadas de caneta hidrográfica com contorno escuro.
  - Parâmetros: `size` Tamanho 0.002–0.03 × menor lado, padrão 0.008
  - Algoritmo: Suavizar preservando bordas (Kuwahara pequeno, raio = size); posterizar só a LUZ em níveis suaves (alisados ~1 px, sem escada em degradê), croma como vetor um pouco mais vivo (cinza continua cinza); contorno em resolução cheia com limiar relativo (percentil 90) e luz do original nos traços finos; listra de traço de ±3 % aplicada depois.
- **`pencil-grayscale` — Lápis – Escala de Cinza** · Desenho e Traço · PowerPoint: Lápis – Escala de Cinza / Pencil Grayscale · custo médio · semente sim · alfa preserva · medido 129 ms/MP, 0,56 s em 4 MP · versão 2
  - Visual: Desenho a grafite em tons de cinza sobre papel.
  - Parâmetros: `size` Tamanho do Lápis 0.001–0.012 × menor lado, padrão 0.003
  - Algoritmo: Cinza → "color dodge" do cinza com o desfoque do negativo (sigma ∝ size) = esboço; multiplicar por hachura de ruído direcional (valueNoise esticado a 45°, semente) para o grão do grafite.
- **`pencil-sketch` — Esboço a Lápis** · Desenho e Traço · PowerPoint: Esboço a Lápis / Pencil Sketch · custo médio · semente sim · alfa preserva · medido 200 ms/MP, 0,89 s em 4 MP
  - Visual: Esboço rápido: traços hachurados seguindo as formas.
  - Parâmetros: `pressure` Pressão 0–1, padrão 0.5
  - Algoritmo: Como o pencil-grayscale, mas com traços: linhas curtas orientadas pela tangente (perpendicular ao gradiente do Sobel), densidade ∝ escuridão × pressão; papel levemente amarelado; mantém ≈ 15 % da cor.
- **`line-drawing` — Desenho de Linha** · Desenho e Traço · PowerPoint: Desenho de Linha / Line Drawing · custo médio · semente não · alfa preserva · medido 76 ms/MP, 0,43 s em 4 MP · versão 2
  - Visual: Só as linhas de contorno, pretas sobre branco.
  - Parâmetros: `size` Tamanho do Lápis 0.0005–0.006 × menor lado, padrão 0.0015; `detail` Detalhe 0–1, padrão 0.5
  - Algoritmo: Diferença de gaussianas (DoG) sobre a luminância (sigma ∝ size) com limiar suave controlado por detail → linha preta sobre branco; sem sombreamento.
- **`chalk-sketch` — Esboço com Giz** · Desenho e Traço · PowerPoint: Esboço com Giz / Chalk Sketch · custo médio · semente sim · alfa preserva · medido 202 ms/MP, 1,00 s em 4 MP
  - Visual: Giz claro e colorido riscado sobre fundo escuro.
  - Parâmetros: `pressure` Pressão 0–1, padrão 0.5
  - Algoritmo: Fundo = luminância escurecida e azulada (quadro-negro); traços claros onde há borda/luz: hachura diagonal de ruído (semente) × luz da imagem × pressão; cor da imagem dessaturada nos traços.
- **`crisscross-etching` — Gravação Cruzada** · Desenho e Traço · PowerPoint: Gravação Cruzada / Crisscross Etching · custo médio · semente não · alfa preserva · medido 101 ms/MP, 0,57 s em 4 MP · versão 2
  - Visual: Gravura em metal: hachuras cruzadas mais densas no escuro.
  - Parâmetros: `pressure` Pressão 0–1, padrão 0.5; `spacing` Espaçamento 0.003–0.02 × menor lado, padrão 0.006
  - Algoritmo: Hachuras em 2–4 ângulos (0°, 45°, 90°, 135°) de período spacing; cada camada liga quando a luminância cai abaixo de um limiar (a pressão desloca os limiares); traço antisserrilhado; tinta escura sobre papel claro com leve tom da imagem.
- **`plastic-wrap` — Embalagem Plástica** · Textura e Material · PowerPoint: Embalagem Plástica / Plastic Wrap · custo médio · semente não · alfa preserva · medido 132 ms/MP, 0,49 s em 4 MP · versão 2
  - Visual: Como se embrulhada em filme plástico brilhante.
  - Parâmetros: `smoothness` Suavidade 0–1, padrão 0.5; `highlight` Reflexo 0–1, padrão 0.6
  - Algoritmo: Suavizar a luminância (sigma ∝ smoothness); normal do relevo pelo gradiente; especular onde a curvatura é alta (dot(normal, luz)ⁿ) somado em branco × highlight; leve escurecimento nas dobras.
- **`cutout` — Recorte** · Desenho e Traço · PowerPoint: Recorte / Cutout · custo médio · semente não · alfa preserva · medido 165 ms/MP, 0,54 s em 4 MP · versão 3
  - Visual: Colagem de papel recortado em poucos tons.
  - Parâmetros: `shades` Número de Tons 2–8, padrão 4
  - Algoritmo: Desfoque leve; posterizar a luminância em `shades` tons; cada tom recebe a cor média dos pixels daquele tom (paleta da própria imagem); fronteiras secas entre tons (papel recortado).
- **`photocopy` — Fotocópia** · Desenho e Traço · PowerPoint: Fotocópia / Photocopy · custo leve · semente sim · alfa preserva · medido 57 ms/MP, 0,30 s em 4 MP · versão 3
  - Visual: Xerox: preto e branco duro com toner falhado.
  - Parâmetros: `detail` Detalhe 0–1, padrão 0.5
  - Algoritmo: Limiar adaptativo: cinza − desfoque(cinza, sigma ∝ 1 − detail) → preto e branco com transição curta; ruído de toner (pontos e falhas, semente) e leve sujeira de fbm nas áreas pretas.
- **`glow-edges` — Bordas Brilhantes** · Desenho e Traço · PowerPoint: Bordas Brilhantes / Glow Edges · custo médio · semente não · alfa preserva · medido 291 ms/MP, 0,60 s em 4 MP
  - Visual: Contornos coloridos brilhando sobre preto.
  - Parâmetros: `width` Largura 0.001–0.01 × menor lado, padrão 0.003; `brightness` Brilho 0–1, padrão 0.7
  - Algoritmo: Sobel da luminância suavizada; a magnitude normalizada vira brilho; cor = matiz da imagem saturada; fundo preto; desfoque da borda somado (screen) para o brilho; width = espessura.
- **`charcoal` — Carvão** · Desenho e Traço · Novo · custo médio · semente sim · alfa preserva · medido 150 ms/MP, 0,57 s em 4 MP
  - Visual: Carvão esfumado: preto aveludado, borrões e papel áspero.
  - Parâmetros: `pressure` Pressão 0–1, padrão 0.6; `smudge` Esfumado 0–0.02 × menor lado, padrão 0.006; `paper` Papel cor, padrão #EFEBE3
  - Algoritmo: Luminância → curva escura e contrastada; esfumar com desfoque (smudge); papel áspero (fbm, semente) multiplicado; traços diagonais de carvão nas sombras; pressão = densidade do preto; fundo `paper`.
- **`woodcut` — Xilogravura** · Desenho e Traço · Novo · custo médio · semente sim · alfa preserva · medido 168 ms/MP, 0,67 s em 4 MP
  - Visual: Cordel: tinta preta entalhada em sulcos sobre papel.
  - Parâmetros: `levels` Níveis 2–4, padrão 2; `lineWidth` Largura do Sulco 0.001–0.01 × menor lado, padrão 0.003; `ink` Tinta cor, padrão #1A1410; `paper` Papel cor, padrão #F2E8D0; `grain` Veio da Madeira sim/não, padrão sim; `direction` Sulcos {contour, horizontal}, padrão contour
  - Algoritmo: Luminância suavizada → `levels` tons; nos tons intermediários, sulcos paralelos (seguindo as curvas de nível ou horizontais) de largura ∝ escuridão (lineWidth); veio da madeira (fbm esticado) opcional; `ink` sobre `paper`.

#### Família pp-paint — Pintura, Textura e Luz do PowerPoint (`src/effects/pp-paint.ts`, 12 efeitos)

- **`paint-strokes` — Pinceladas** · Pintura · PowerPoint: Pinceladas / Paint Strokes · custo pesado · semente sim · alfa preserva · medido 533 ms/MP, 1,57 s em 4 MP
  - Visual: Pinceladas curtas e visíveis seguindo as formas.
  - Parâmetros: `intensity` Intensidade 0–1, padrão 0.5; `size` Tamanho do Pincel 0.004–0.03 × menor lado, padrão 0.01
  - Algoritmo: Imagem suavizada como fonte de cor; tensor de estrutura dá a direção; carimbar pinceladas elípticas curtas (comprimento ∝ size, largura ≈ size/3) numa grade com jitter (semente), cor amostrada no centro, relevo do traço × intensity; ordem aleatória.
- **`paint-brush` — Pincel** · Pintura · PowerPoint: Pincel / Paint Brush · custo pesado · semente sim · alfa preserva · medido 548 ms/MP, 1,65 s em 4 MP
  - Visual: Pintura de pincel macio, contornos borrados.
  - Parâmetros: `size` Tamanho do Pincel 0.002–0.02 × menor lado, padrão 0.006
  - Algoritmo: Kuwahara simples (4 quadrantes, raio ∝ size) + desfoque direcional curto ao longo da tangente para o borrado de pincel macio; leve textura de cerdas (ruído esticado).
- **`glow-diffused` — Brilho Difuso** · Foto e Cinema · PowerPoint: Brilho Difuso / Glow Diffused · custo médio · semente sim · alfa preserva · medido 138 ms/MP, 0,45 s em 4 MP
  - Visual: Luz branca difusa e granulada nas partes claras.
  - Parâmetros: `diffusion` Difusão 0–1, padrão 0.5
  - Algoritmo: Cinza levemente tingido; realces (luminância > 0,6) desfocados (sigma ∝ diffusion) e somados em screen com grão branco (semente); contraste geral reduzido.
- **`blur` — Desfoque** · Desfoque e Distorção · PowerPoint: Desfoque / Blur · custo leve · semente não · alfa anda junto (distorção) · medido 30 ms/MP, 0,10 s em 4 MP
  - Visual: Desfoque suave e uniforme.
  - Parâmetros: `radius` Raio 0–0.05 × menor lado, padrão 0.01
  - Algoritmo: Desfoque gaussiano ponderado pelo alfa (`blurRgba`, sigma = radius × menor lado) — a borda da figura amacia (alfa `warp`).
- **`light-screen` — Tela Clara** · Textura e Material · PowerPoint: Tela Clara / Light Screen · custo leve · semente não · alfa preserva · medido 28 ms/MP, 0,15 s em 4 MP
  - Visual: Clareado por trás de uma tela de malha fina.
  - Parâmetros: `grid` Tamanho da Grade 0.002–0.02 × menor lado, padrão 0.006
  - Algoritmo: Clarear (screen com branco ~40 %) + malha fina de período grid (linhas claras/escuras multiplicadas); sem desfoque (orçamento leve): malha menor que ~1,2 px vira um véu com a mesma luz média.
- **`watercolor-sponge` — Esponja de Aquarela** · Pintura · PowerPoint: Esponja de Aquarela / Watercolor Sponge · custo pesado · semente sim · alfa preserva · medido 375 ms/MP, 1,43 s em 4 MP
  - Visual: Aquarela aplicada com esponja: manchas porosas.
  - Parâmetros: `size` Tamanho do Pincel 0.002–0.02 × menor lado, padrão 0.006
  - Algoritmo: Cor suavizada e posterizada; textura de esponja (fbm + Voronoi pequeno, semente) modulando saturação e luz; bordas entre regiões escurecidas.
- **`film-grain` — Granulação do Filme** · Foto e Cinema · PowerPoint: Granulação do Filme / Film Grain · custo leve · semente sim · alfa preserva · medido 43 ms/MP, 0,15 s em 4 MP
  - Visual: Grão de película fotográfica.
  - Parâmetros: `size` Tamanho do Grão 0–1, padrão 0.4; `strength` Força 0–1, padrão 0.5
  - Algoritmo: Ruído gaussiano espacialmente correlacionado (valueNoise na escala de size), mais forte nos meios-tons (L·(1−L)); somado na luminância × strength.
- **`mosaic-bubbles` — Bolhas de Mosaico** · Textura e Material · PowerPoint: Bolhas de Mosaico / Mosaic Bubbles · custo médio · semente sim · alfa preserva · medido 212 ms/MP, 0,99 s em 4 MP
  - Visual: Mosaico de bolhas arredondadas com brilho.
  - Parâmetros: `pressure` Pressão 0–1, padrão 0.5; `size` Tamanho 0.01–0.06 × menor lado, padrão 0.025
  - Algoritmo: Voronoi (célula ∝ size, semente); cor média por célula; sombreamento radial de bolha (claro no alto à esquerda, escuro na borda) com contraste ∝ pressure; borda fina entre bolhas.
- **`glass` — Vidro** · Desfoque e Distorção · PowerPoint: Vidro / Glass · custo médio · semente sim · alfa anda junto (distorção) · medido 189 ms/MP, 0,62 s em 4 MP
  - Visual: Visto através de vidro canelado/fosco.
  - Parâmetros: `scaling` Escala 0–1, padrão 0.5; `size` Tamanho do Relevo 0.004–0.05 × menor lado, padrão 0.015
  - Algoritmo: Mapa de deslocamento de vidro canelado/fosco (fbm em blocos, semente, escala size); deslocar a amostragem (`sampleBilinear`) por scaling × size; leve realce nas cristas.
- **`cement` — Cimento** · Textura e Material · PowerPoint: Cimento / Cement · custo médio · semente sim · alfa preserva · medido 246 ms/MP, 0,67 s em 4 MP
  - Visual: Pintado num muro de cimento rachado.
  - Parâmetros: `cracking` Rachaduras 0–1, padrão 0.5
  - Algoritmo: Textura de cimento (fbm em várias oitavas, semente) + rachaduras (bordas finas de Voronoi, densidade ∝ cracking); emboss da textura; imagem dessaturada ~50 % multiplicada.
- **`texturizer` — Texturizador** · Textura e Material · PowerPoint: Texturizador / Texturizer · custo leve · semente sim · alfa preserva · medido 54 ms/MP, 0,25 s em 4 MP
  - Visual: Impresso em tela de pintura com relevo.
  - Parâmetros: `scaling` Escala 0.005–0.05 × menor lado, padrão 0.015; `relief` Relevo 0–1, padrão 0.5
  - Algoritmo: Trama de tela (senoides cruzadas + ruído, escala ∝ scaling); emboss com luz do alto à esquerda (força relief) multiplicado sobre a imagem.
- **`pastels-smooth` — Pastéis Suaves** · Pintura · PowerPoint: Pastéis Suaves / Pastels Smooth · custo médio · semente sim · alfa preserva · medido 236 ms/MP, 0,84 s em 4 MP · versão 3
  - Visual: Giz pastel claro e esfumado.
  - Parâmetros: `scaling` Escala 0.002–0.02 × menor lado, padrão 0.006
  - Algoritmo: Suavizar e clarear (screen leve), dessaturar ~20 %; traços de pastel (ruído diagonal esticado, semente, escala scaling) modulando o brilho; papel (fbm) fraco.

#### Família cinema — Foto, Cinema e Memória (`src/effects/cinema.ts`, 13 efeitos)

- **`sepia-memory` — Sépia (Memória)** · Foto e Cinema · Novo · custo médio · semente não · alfa preserva · medido 146 ms/MP, 0,55 s em 4 MP
  - Visual: Lembrança: sépia quente, levemente lavada e macia.
  - Parâmetros: `tone` Tom 0–1, padrão 0.6; `fade` Desbotar 0–1, padrão 0.2; `softness` Maciez 0–0.01 × menor lado, padrão 0.002
  - Algoritmo: Matriz sépia misturada por tone; pretos levantados (fade); desfoque leve (softness) somado em screen para o brilho de lembrança.
- **`old-photo` — Foto Antiga** · Foto e Cinema · Novo · custo médio · semente sim · alfa preserva · medido 185 ms/MP, 0,69 s em 4 MP
  - Visual: Foto de álbum: sépia, vinheta, arranhões e manchas.
  - Parâmetros: `age` Idade 0–1, padrão 0.6; `scratches` Arranhões 0–1, padrão 0.5; `stains` Manchas 0–1, padrão 0.4; `vignette` Vinheta 0–1, padrão 0.5
  - Algoritmo: Sépia + contraste reduzido (age); vinheta irregular (fbm); arranhões = linhas finas quase verticais claras/escuras (semente, quantidade ∝ scratches); manchas amareladas de fbm (stains); grão.
- **`noir` — Noir** · Foto e Cinema · Novo · custo leve · semente sim · alfa preserva · medido 67 ms/MP, 0,34 s em 4 MP · versão 2
  - Visual: Filme policial: preto e branco duro, sombras fundas.
  - Parâmetros: `contrast` Contraste 0–1, padrão 0.6; `vignette` Vinheta 0–1, padrão 0.5; `grain` Granulação 0–1, padrão 0.2
  - Algoritmo: Cinza com curva em S forte (contrast); vinheta preta (vignette); grão fino (grain, semente).
- **`vignette` — Vinheta** · Foto e Cinema · Novo · custo leve · semente não · alfa preserva · medido 45 ms/MP, 0,14 s em 4 MP
  - Visual: Bordas escurecidas que puxam o olhar para o centro.
  - Parâmetros: `size` Tamanho 0–1, padrão 0.5; `softness` Suavidade 0–1, padrão 0.5; `roundness` Arredondamento 0–1, padrão 0.5; `color` Cor cor, padrão #000000
  - Algoritmo: Máscara radial: distância normalizada ao centro (elipse da proporção misturada com círculo por roundness); smoothstep entre size e size + softness; misturar `color` (com o alfa da cor).
- **`cinema-duotone` — Duotom de Cinema** · Foto e Cinema · Novo · custo médio · semente não · alfa preserva · medido 60 ms/MP, 0,26 s em 4 MP
  - Visual: Sombras frias e luzes quentes (azul-petróleo e laranja).
  - Parâmetros: `shadows` Sombras cor, padrão #0B3D5C; `highlights` Realces cor, padrão #FF9E5E; `contrast` Contraste 0–1, padrão 0.3
  - Algoritmo: Split-toning: sombras puxadas para `shadows`, realces para `highlights` (soft-light), preservando a luminância; curva em S leve (contrast).
- **`faded-film` — Filme Desbotado** · Foto e Cinema · Novo · custo leve · semente sim · alfa preserva · medido 53 ms/MP, 0,25 s em 4 MP
  - Visual: Pretos lavados, cor gasta, filme de 35 mm velho.
  - Parâmetros: `fade` Desbotar 0–1, padrão 0.5; `warmth` Temperatura -1–1, padrão 0.3; `grain` Granulação 0–1, padrão 0.2
  - Algoritmo: Curva com pretos levantados e brancos rebaixados (fade); temperatura por ganho R/B (warmth −1 frio … +1 quente); dessaturar ~25 %; grão leve (semente).
- **`tilt-shift` — Miniatura (Tilt-Shift)** · Desfoque e Distorção · Novo · custo pesado · semente não · alfa anda junto (distorção) · medido 278 ms/MP, 0,94 s em 4 MP
  - Visual: Cidade de brinquedo: faixa nítida, resto desfocado e saturado.
  - Parâmetros: `focus` Posição do Foco 0–1, padrão 0.5; `band` Largura do Foco 0–1, padrão 0.25; `blur` Desfoque 0–0.04 × menor lado, padrão 0.012; `saturation` Saturação 0–1, padrão 0.4
  - Algoritmo: Máscara vertical: 0 na faixa de foco (focus ± band/2), sobe suave fora; desfoque (blur) misturado pela máscara (2–3 níveis); saturação e contraste extras (saturation).
- **`motion-blur` — Desfoque de Movimento** · Desfoque e Distorção · Novo · custo médio · semente não · alfa anda junto (distorção) · medido 117 ms/MP, 0,50 s em 4 MP
  - Visual: Rastro de velocidade numa direção.
  - Parâmetros: `angle` Ângulo 0–360 °, padrão 0; `length` Comprimento 0–0.2 × menor lado, padrão 0.04
  - Algoritmo: Média ao longo da direção `angle` (comprimento length × lado; caixa iterada ao longo da linha = O(1) por pixel), pré-multiplicada (o alfa anda junto).
- **`zoom-blur` — Desfoque de Zoom** · Desfoque e Distorção · Novo · custo pesado · semente não · alfa anda junto (distorção) · medido 229 ms/MP, 0,86 s em 4 MP
  - Visual: Impacto: raios de movimento saindo de um ponto.
  - Parâmetros: `centerX` Centro X 0–1, padrão 0.5; `centerY` Centro Y 0–1, padrão 0.5; `strength` Força 0–1, padrão 0.3
  - Algoritmo: Amostras ao longo do raio a partir de (centerX, centerY), escala 1 → 1 − strength × k; acumulação pré-multiplicada; mais forte longe do centro.
- **`chromatic-aberration` — Aberração Cromática** · Desfoque e Distorção · Novo · custo médio · semente não · alfa anda junto (distorção) · medido 118 ms/MP, 0,46 s em 4 MP · versão 2
  - Visual: Franjas vermelhas e azuis de lente barata ou tontura.
  - Parâmetros: `shift` Deslocamento 0–0.02 × menor lado, padrão 0.006; `radial` Radial sim/não, padrão sim
  - Algoritmo: R amostrado deslocado para fora e B para dentro (radial ∝ distância ao centro; senão horizontal), G fixo; deslocamento = shift × lado; alfa = máximo dos três canais.
- **`dreamy-glow` — Sonho (Brilho Suave)** · Foto e Cinema · Novo · custo pesado · semente não · alfa preserva · medido 383 ms/MP, 1,19 s em 4 MP
  - Visual: Brilho etéreo nas luzes, como um sonho ou memória feliz.
  - Parâmetros: `glow` Brilho 0–1, padrão 0.6; `radius` Raio 0.005–0.05 × menor lado, padrão 0.02; `tint` Tom cor, padrão #FFE6F2
  - Algoritmo: Realces (curva) desfocados (radius) e somados em screen × glow, tingidos por `tint`; contraste −10 %, saturação +10 %.
- **`light-rays` — Raios de Luz** · Foto e Cinema · Novo · custo pesado · semente não · alfa preserva · medido 283 ms/MP, 0,93 s em 4 MP · versão 2
  - Visual: Raios de sol atravessando a cena a partir de um ponto.
  - Parâmetros: `sourceX` Origem X 0–1, padrão 0.5; `sourceY` Origem Y 0–1, padrão 0.1; `length` Comprimento 0–1, padrão 0.5; `threshold` Limiar 0–1, padrão 0.7; `color` Cor cor, padrão #FFF2CC
  - Algoritmo: Máscara de luz = luminância acima de threshold (suave); acumulação radial a partir de (sourceX, sourceY) com decaimento (≈ 64 passos, no tamanho de trabalho), comprimento ∝ length; somada em screen com `color`.
- **`water-ripple` — Ondas na Água** · Desfoque e Distorção · Novo · custo médio · semente não · alfa anda junto (distorção) · medido 157 ms/MP, 0,48 s em 4 MP · versão 2
  - Visual: Reflexo na água: ondulações concêntricas.
  - Parâmetros: `amplitude` Amplitude 0–0.03 × menor lado, padrão 0.008; `wavelength` Comprimento de Onda 0.01–0.2 × menor lado, padrão 0.05; `centerX` Centro X 0–1, padrão 0.5; `centerY` Centro Y 0–1, padrão 0.5
  - Algoritmo: Deslocamento radial da amostragem por amplitude × sin(2π·d / wavelength), amortecido longe do centro; `sampleBilinear` pré-multiplicado.

#### Família retro — Retrô, Digital e Visões (`src/effects/retro.ts`, 13 efeitos)

- **`pixel-art` — Pixel Art** · Retrô e Digital · Novo · custo médio · semente não · alfa pelo contorno · medido 38 ms/MP, 0,14 s em 4 MP · versão 3
  - Visual: Sprite de videogame: pixels grandes e paleta limitada.
  - Parâmetros: `cell` Tamanho do Pixel 0.003–0.05 × menor lado, padrão 0.012; `palette` Paleta {auto, pico-8, nes, sweetie-16, endesga-32}, padrão auto; `colors` Cores (automática) 4–64, padrão 16; `outline` Contorno sim/não, padrão não
  - Algoritmo: Reduzir por média de área a células de cell × lado; quantizar a cor na paleta fixa (distância perceptual) ou `auto` (mediana de corte determinística com `colors` cores); alfa por célula com limiar 0,5 (pixels inteiros); contorno opcional de 1 célula escura onde a figura toca o transparente; ampliar por vizinho mais próximo.
- **`dither-8bit` — 8 Bits (Pontilhado)** · Retrô e Digital · Novo · custo leve · semente não · alfa preserva · medido 30 ms/MP, 0,12 s em 4 MP
  - Visual: Computador antigo: poucas cores com pontilhado ordenado.
  - Parâmetros: `cell` Tamanho do Ponto 0.001–0.02 × menor lado, padrão 0.006; `levels` Níveis por Canal 2–8, padrão 3; `palette` Paleta {rgb, cga, mono}, padrão rgb
  - Algoritmo: Células de cell; pontilhado ordenado Bayer 8×8 antes de quantizar em `levels` níveis por canal (ou paleta CGA/mono); ampliar por vizinho mais próximo.
- **`game-boy` — Game Boy** · Retrô e Digital · Novo · custo leve · semente não · alfa preserva · medido 40 ms/MP, 0,14 s em 4 MP
  - Visual: Quatro tons de verde de console portátil antigo.
  - Parâmetros: `cell` Tamanho do Pixel 0.001–0.03 × menor lado, padrão 0.006; `contrast` Contraste 0–1, padrão 0.5; `palette` Paleta {dmg, pocket, light}, padrão dmg; `dither` Pontilhado sim/não, padrão sim
  - Algoritmo: Células de cell; luminância com contraste; 4 tons da paleta (dmg #0F380F #306230 #8BAC0F #9BBC0F; pocket e light com os seus); Bayer 4×4 opcional (dither).
- **`crt` — Tela CRT** · Retrô e Digital · Novo · custo médio · semente não · alfa anda junto (distorção) · medido 205 ms/MP, 0,82 s em 4 MP
  - Visual: Televisão de tubo: linhas, máscara RGB e tela curva.
  - Parâmetros: `lineSpacing` Espaçamento das Linhas 0.002–0.01 × menor lado, padrão 0.004; `mask` Máscara RGB 0–1, padrão 0.5; `curvature` Curvatura 0–1, padrão 0.3; `glow` Brilho 0–1, padrão 0.3
  - Algoritmo: Barril (curvature) por `sampleBilinear` (fora da tela = preto dentro do quadro, alfa da figura deslocado junto); linhas de varredura de período lineSpacing; máscara de abertura RGB (trios verticais) × mask; bloom dos claros (glow).
- **`vhs` — VHS** · Retrô e Digital · Novo · custo médio · semente sim · alfa preserva · medido 164 ms/MP, 0,57 s em 4 MP
  - Visual: Fita de vídeo: cor vazando, ruído e falha de trilha.
  - Parâmetros: `noise` Ruído 0–1, padrão 0.4; `bleed` Vazamento de Cor 0–0.01 × menor lado, padrão 0.004; `tracking` Falha de Trilha 0–1, padrão 0.3
  - Algoritmo: Separar luma/croma: desfocar e deslocar a croma na horizontal (bleed); ruído de linha (semente, noise); faixas de falha de trilha perto do pé (tracking: deslocamentos horizontais); leve sobressaturação.
- **`glitch` — Glitch** · Retrô e Digital · Novo · custo leve · semente sim · alfa anda junto (distorção) · medido 28 ms/MP, 0,14 s em 4 MP
  - Visual: Erro digital: faixas deslocadas e canais separados.
  - Parâmetros: `intensity` Intensidade 0–1, padrão 0.5; `blocks` Faixas 2–40, padrão 12; `rgbSplit` Separação RGB 0–0.02 × menor lado, padrão 0.006
  - Algoritmo: Dividir em `blocks` faixas de altura aleatória (semente); deslocar algumas na horizontal (intensity); separar R e B (rgbSplit) em algumas; blocos 8×8 corrompidos ocasionais.
- **`halftone` — Meio-Tom (Retícula)** · Quadrinhos e Pôster · Novo · custo médio · semente não · alfa preserva · medido 160 ms/MP, 0,73 s em 4 MP
  - Visual: Impressão de jornal/gibi: pontos de tamanhos variados.
  - Parâmetros: `cell` Tamanho da Retícula 0.004–0.04 × menor lado, padrão 0.01; `angle` Ângulo 0–90 °, padrão 45; `mode` Cores {cmyk, mono}, padrão cmyk
  - Algoritmo: Grade girada (angle; CMYK = 15°/75°/0°/45°) de passo cell; ponto circular de raio ∝ √(tinta) da cor média da célula; antisserrilhado pela distância; CMYK subtrativo sobre branco (ou só preto em `mono`).
- **`hologram` — Holograma** · Visões Especiais · Novo · custo leve · semente sim · alfa pelo contorno · medido 114 ms/MP, 0,97 s em 4 MP
  - Visual: Projeção azul translúcida com linhas e tremulação.
  - Parâmetros: `color` Cor cor, padrão #4FE8FF; `lines` Linhas 0.002–0.02 × menor lado, padrão 0.005; `flicker` Tremulação 0–1, padrão 0.3; `transparency` Transparência 0–1, padrão 0.3
  - Algoritmo: Luminância tingida por `color`; linhas horizontais (lines); faixas de tremulação (semente, flicker); alfa da figura × (1 − transparency) × (0,6 + 0,4·L); bordas (Sobel) somadas.
- **`night-vision` — Visão Noturna** · Visões Especiais · Novo · custo leve · semente sim · alfa preserva · medido 77 ms/MP, 0,30 s em 4 MP · versão 2
  - Visual: Óculos de visão noturna: verde, ruidoso e estourado.
  - Parâmetros: `gain` Ganho 0–1, padrão 0.6; `noise` Ruído 0–1, padrão 0.4; `scope` Lente Circular sim/não, padrão sim
  - Algoritmo: Luminância com ganho (gain) e curva; verde-fósforo; ruído forte (noise, semente); bloom dos claros; `scope` = vinheta preta circular de lente dentro do quadro.
- **`thermal` — Câmera Térmica** · Visões Especiais · Novo · custo leve · semente não · alfa preserva · medido 69 ms/MP, 0,70 s em 4 MP
  - Visual: Mapa de calor: azul frio a amarelo quente.
  - Parâmetros: `palette` Paleta {iron, rainbow, white-hot}, padrão iron; `smooth` Suavizar 0–0.02 × menor lado, padrão 0.004
  - Algoritmo: Luminância suavizada (smooth) → tabela de 256 cores (iron: preto→roxo→vermelho→laranja→amarelo→branco; rainbow; white-hot).
- **`x-ray` — Raio-X** · Visões Especiais · Novo · custo médio · semente não · alfa preserva · medido 177 ms/MP, 1,01 s em 4 MP · versão 2
  - Visual: Chapa de raio-X: negativo azulado com brilho.
  - Parâmetros: `contrast` Contraste 0–1, padrão 0.5; `tint` Tom cor, padrão #9FD8FF; `glow` Brilho 0–1, padrão 0.4
  - Algoritmo: Negativo da luminância com curva (contrast), tingido por `tint`; bordas (Sobel) clareadas; desfoque dos claros somado (glow).
- **`neon` — Neon** · Visões Especiais · Novo · custo médio · semente não · alfa preserva · medido 260 ms/MP, 0,81 s em 4 MP
  - Visual: Letreiro de neon: contornos saturados brilhando no escuro.
  - Parâmetros: `width` Largura do Tubo 0.001–0.01 × menor lado, padrão 0.003; `glow` Brilho 0.002–0.04 × menor lado, padrão 0.012; `saturation` Saturação 0–1, padrão 0.8; `darkness` Escurecer Fundo 0–1, padrão 0.85
  - Algoritmo: Bordas da imagem suavizada (espessura width) coloridas com a cor saturada (saturation); brilho = desfoque das bordas (glow) somado 2×; fundo = imagem escurecida por darkness.
- **`posterize` — Pôster (Posterizar)** · Quadrinhos e Pôster · Novo · custo médio · semente não · alfa preserva · medido 263 ms/MP, 0,68 s em 4 MP · versão 3
  - Visual: Cartaz serigrafado: poucas faixas de cor chapada.
  - Parâmetros: `levels` Níveis 2–16, padrão 5; `smooth` Suavizar 0–0.01 × menor lado, padrão 0.003
  - Algoritmo: Filtro sigma (preserva bordas, raio = smooth); paleta tirada da PRÓPRIA imagem — round(levels × 2,5) cores em OKLab (corte pela caixa de maior erro + k-médias, croma pesada, destaques de matiz garantidos, "tinta" dos 0,1 % mais escuros); cada pixel vai para a cor mais próxima, sem pontilhar; maioria 3×3 tira salpicos.

#### Família art — Arte, Quadrinhos e Personagem (`src/effects/art.ts`, 14 efeitos)

- **`oil-paint` — Pintura a Óleo** · Pintura · Novo · custo pesado · semente não · alfa preserva · medido 887 ms/MP, 2,12 s em 4 MP · versão 3
  - Visual: Tela a óleo: manchas de tinta espessa com relevo.
  - Parâmetros: `radius` Raio do Pincel 0.002–0.02 × menor lado, padrão 0.006; `relief` Relevo 0–1, padrão 0.3
  - Algoritmo: Kuwahara generalizado (8 setores com peso gaussiano; raio = radius × lado) no tamanho de trabalho; relevo de tinta = emboss da luminância do resultado × relief.
- **`watercolor` — Aquarela** · Pintura · Novo · custo pesado · semente sim · alfa preserva · medido 822 ms/MP, 2,46 s em 4 MP · versão 2
  - Visual: Aquarela molhada: cores que escorrem, bordas escuras, papel.
  - Parâmetros: `flow` Escorrer 0.004–0.03 × menor lado, padrão 0.01; `granulation` Granulação 0–1, padrão 0.4; `edges` Bordas Escuras 0–1, padrão 0.5; `paper` Textura de Papel sim/não, padrão sim
  - Algoritmo: Simplificar a cor (Kuwahara/mediana pequeno); escorrer = desfoque com deslocamento por fbm (flow); bordas escuras das manchas (edges = mancha − desfoque); granulação do pigmento (granulation); papel (fbm) multiplicado.
- **`pointillism` — Pontilhismo** · Pintura · Novo · custo médio · semente sim · alfa preserva · medido 172 ms/MP, 0,63 s em 4 MP
  - Visual: Seurat: a imagem feita de pontinhos de cor pura.
  - Parâmetros: `dotSize` Tamanho do Ponto 0.003–0.02 × menor lado, padrão 0.009; `density` Densidade 0–1, padrão 0.7; `paper` Papel cor, padrão #F5F0E6
  - Algoritmo: Fundo `paper`; carimbar pontos redondos de diâmetro dotSize numa grade com jitter (semente), densidade ∝ density; cor do centro com matiz/brilho levemente variados; ordem aleatória.
- **`stained-glass` — Vitral** · Textura e Material · Novo · custo pesado · semente sim · alfa preserva · medido 555 ms/MP, 1,68 s em 4 MP
  - Visual: Vitral de igreja: cacos de cor unidos por chumbo.
  - Parâmetros: `cell` Tamanho do Caco 0.02–0.12 × menor lado, padrão 0.05; `lead` Espessura do Chumbo 0.001–0.01 × menor lado, padrão 0.003; `glow` Luz 0–1, padrão 0.3
  - Algoritmo: Voronoi (cell, semente); cor média saturada por caco; chumbo escuro onde edge < lead; luz radial clara no centro de cada caco × glow; leve textura de vidro (fbm).
- **`cross-stitch` — Ponto-Cruz** · Textura e Material · Novo · custo médio · semente sim · alfa pelo contorno · medido 128 ms/MP, 0,53 s em 4 MP · versão 2
  - Visual: Bordado em tecido: cada pixel um X de linha.
  - Parâmetros: `cell` Tamanho do Ponto 0.006–0.03 × menor lado, padrão 0.016; `colors` Cores de Linha 4–32, padrão 12; `fabric` Tecido cor, padrão #F4EFE4
  - Algoritmo: Células de cell; cor quantizada em `colors`; em cada célula um X (duas diagonais, espessura ≈ cell/4, sombreado de linha) sobre a trama do tecido; célula com alfa < 0,5 = transparente (pontos inteiros).
- **`blueprint` — Planta Azul** · Desenho e Traço · Novo · custo pesado · semente não · alfa preserva · medido 334 ms/MP, 1,24 s em 4 MP · versão 2
  - Visual: Planta de engenharia: linhas brancas sobre azul com grade.
  - Parâmetros: `lineWidth` Largura da Linha 0.0005–0.006 × menor lado, padrão 0.0015; `grid` Grade 0–0.1 × menor lado, padrão 0.04; `paper` Papel cor, padrão #1E4D8C
  - Algoritmo: Fundo `paper` (azul); linhas finas brancas (DoG, lineWidth); grade clara de passo grid; leve textura; nada da cor original.
- **`comic` — Quadrinhos** · Quadrinhos e Pôster · Novo · custo pesado · semente não · alfa preserva · medido 428 ms/MP, 1,28 s em 4 MP · versão 4
  - Visual: Gibi colorido: cores em faixas e contorno de nanquim.
  - Parâmetros: `levels` Níveis de Sombra 3–6, padrão 4; `outline` Contorno 0–0.008 × menor lado, padrão 0.002; `saturation` Saturação 0–1, padrão 0.6
  - Algoritmo: Cel shading: luminância em `levels` faixas aplicada sobre a cor saturada (saturation); contorno preto (DoG/Sobel, espessura outline).
- **`manga` — Mangá** · Quadrinhos e Pôster · Novo · custo médio · semente não · alfa preserva · medido 221 ms/MP, 1,42 s em 4 MP
  - Visual: Página de mangá: nanquim preto e retícula nas sombras.
  - Parâmetros: `tone` Retícula 0.003–0.02 × menor lado, padrão 0.006; `ink` Nanquim 0.0005–0.006 × menor lado, padrão 0.0015; `levels` Tons 2–4, padrão 3
  - Algoritmo: Luminância suavizada: claros = papel; meios-tons = retícula de pontos (tone) em 1–2 densidades; escuros = nanquim; contorno preto (ink); sem cor.
- **`pop-art` — Pop Art** · Quadrinhos e Pôster · Novo · custo médio · semente não · alfa preserva · medido 178 ms/MP, 0,83 s em 4 MP
  - Visual: Cartaz pop: cores berrantes chapadas e pontos Ben-Day.
  - Parâmetros: `scheme` Esquema {warhol, lichtenstein}, padrão warhol; `dots` Pontos Ben-Day sim/não, padrão sim; `cell` Tamanho do Ponto 0.004–0.03 × menor lado, padrão 0.01
  - Algoritmo: Luminância em 4 faixas mapeadas para cores berrantes (warhol: serigrafia; lichtenstein: primárias + preto); pontos Ben-Day (cell) nas faixas médias; contorno preto grosso.
- **`silhouette` — Silhueta (Mistério)** · Personagem (pelo contorno) · Novo · custo leve · semente não · alfa pelo contorno · medido 99 ms/MP, 0,41 s em 4 MP · versão 2
  - Visual: Personagem misterioso: só a sombra, com luz no contorno.
  - Parâmetros: `color` Cor cor, padrão #0A0A14; `rim` Luz no Contorno 0–1, padrão 0.3; `rimColor` Cor da Luz cor, padrão #6F8BFF
  - Algoritmo: RGB = `color` onde há figura (alfa mantido); luz de contorno = distância à borda interna (`distanceTransform` do lado de fora) pequena → `rimColor` × rim. Imagem OPACA (sem alfa): silhueta pela luminância e contorno pelo Sobel.
- **`sticker-outline` — Contorno de Adesivo** · Personagem (pelo contorno) · Novo · custo médio · semente não · alfa pelo contorno · medido 73 ms/MP, 0,31 s em 4 MP · versão 2
  - Visual: Adesivo recortado: borda branca grossa em volta da figura.
  - Parâmetros: `width` Largura 0.004–0.04 × menor lado, padrão 0.015; `color` Cor cor, padrão #FFFFFF; `shadow` Sombra 0–1, padrão 0.45
  - Algoritmo: Distância de cada pixel transparente à figura (`distanceToShape`); onde ≤ width × lado: vira `color` opaco (antisserrilhado pela distância) — DENTRO do quadro (o objeto não cresce: figura encostada na borda perde o contorno daquele lado); sombra suave deslocada (shadow).
- **`outer-aura` — Aura (Brilho Externo)** · Personagem (pelo contorno) · Novo · custo médio · semente sim · alfa pelo contorno · medido 98 ms/MP, 0,38 s em 4 MP
  - Visual: Poder ou magia: brilho colorido em volta da figura.
  - Parâmetros: `radius` Raio 0.005–0.08 × menor lado, padrão 0.03; `color` Cor cor, padrão #8FD3FF; `strength` Força 0–1, padrão 0.7; `flames` Chamas 0–1, padrão 0
  - Algoritmo: Distância à figura → brilho exp(−d / radius) × strength em `color` nos pixels de fora (alfa novo = brilho); flames > 0 modula o raio com fbm subindo (semente); a figura intacta por cima.
- **`ghost` — Fantasma** · Personagem (pelo contorno) · Novo · custo leve · semente não · alfa pelo contorno · medido 74 ms/MP, 0,39 s em 4 MP
  - Visual: Espírito: translúcido, azulado e sumindo embaixo.
  - Parâmetros: `transparency` Transparência 0–1, padrão 0.5; `tint` Tom cor, padrão #CFE8FF; `blur` Desfoque 0–0.02 × menor lado, padrão 0.004; `fadeBottom` Sumir Embaixo 0–1, padrão 0.5
  - Algoritmo: Cor tingida por `tint` (screen) e levemente desfocada (blur); alfa × (1 − transparency) × rampa que some embaixo (fadeBottom, pela altura dentro da caixa da figura).
- **`swirl` — Redemoinho** · Desfoque e Distorção · Novo · custo médio · semente não · alfa anda junto (distorção) · medido 67 ms/MP, 0,30 s em 4 MP
  - Visual: Torção em espiral: tontura, portal, transe.
  - Parâmetros: `angle` Ângulo -720–720 °, padrão 180; `radius` Raio 0–1, padrão 0.5; `centerX` Centro X 0–1, padrão 0.5; `centerY` Centro Y 0–1, padrão 0.5
  - Algoritmo: Dentro do raio (radius × meia-diagonal) em volta do centro: girar a coordenada de amostragem por angle × (1 − d/r)²; `sampleBilinear` pré-multiplicado.

---

## 2. Filtro do Slide (ao vivo)

### 2.1 Dado

`Slide.filter?: SlideFilter` (`packages/format/src/types/slide.ts`), do PRÓPRIO slide (como `hud`/`autoStop`: um slide
vinculado não herda; para a cena inteira o editor grava em cada slide pelo alcance "Aplicar a"). Campos (todos
opcionais; validador com faixas fechadas):

| Campo                                | Faixa                                          | Neutro  | CSS / camada                                                                                                       |
| ------------------------------------ | ---------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| `preset`                             | `SLIDE_FILTER_PRESET_IDS`                      | —       | ponto de partida                                                                                                   |
| `intensity`                          | 0..1                                           | 1       | aproxima TUDO do neutro (0 = sem filtro)                                                                           |
| `scope`                              | `stage` \| `all`                               | `stage` | `stage` = fundo + objetos do palco; FORA: objetos `ui` e os do layout de fala (`layout:*`)                         |
| `brightness`, `contrast`, `saturate` | 0..3                                           | 1       | `brightness()` `contrast()` `saturate()`                                                                           |
| `sepia`, `grayscale`, `invert`       | 0..1                                           | 0       | `sepia()` `grayscale()` `invert()`                                                                                 |
| `hueRotate`                          | −180..180°                                     | 0       | `hue-rotate()`                                                                                                     |
| `blur`                               | 0..20 pt                                       | 0       | `blur()` (pt do palco; o render converte)                                                                          |
| `tint`                               | `{ color, amount, blend? }` \| null            | —       | camada de cor com `mix-blend-mode` (`multiply` padrão, `screen`, `overlay`, `soft-light`, `color`)                 |
| `vignette`                           | `{ amount, color?, size?, softness? }` \| null | —       | `radial-gradient` por cima                                                                                         |
| `grain`                              | `{ amount, size?, animated? }` \| null         | —       | textura de ruído (gerada 1× por canvas pequeno, `background-repeat`), animada por deslocamento em passos (~12 fps) |
| `scanlines`                          | `{ amount, spacing? }` \| null                 | —       | `repeating-linear-gradient`                                                                                        |

Regra única (formato): `resolveSlideFilter(filter)` → valores EFETIVOS (neutro ← preset ← ajustes do slide, campo a
campo; camada do slide substitui a do preset inteira; `null` desliga a do preset; depois `intensity`). `null` = sem
filtro. Render, editor e verificador usam ESTA função (não reescrevem a mescla).

### 2.2 Presets (`SLIDE_FILTER_PRESETS`, formato)

| ID            | Nome           | Para quê                                                          |
| ------------- | -------------- | ----------------------------------------------------------------- |
| `memory`      | Memória        | lembrança calma (sépia leve, vinheta quente, maciez)              |
| `flashback`   | Flashback      | volta no tempo (dessaturado, claro, vinheta branca, grão animado) |
| `black-white` | Preto e Branco | sem cor                                                           |
| `noir`        | Noir           | P&B duro, vinheta preta, grão                                     |
| `dream`       | Sonho          | claro, rosado, desfocado, vinheta clara                           |
| `night`       | Noite          | dia → noite (escuro, azulado)                                     |
| `sunset`      | Entardecer     | laranja dourado                                                   |
| `cold`        | Frio           | inverno, tristeza, hospital                                       |
| `tension`     | Tensão         | avermelhado e fechado                                             |
| `horror`      | Terror         | esverdeado, granulado, quase sem cor                              |
| `vhs`         | VHS            | linhas, ruído, cor estourada                                      |
| `faded`       | Desbotado      | foto lavada                                                       |
| `old-film`    | Filme Antigo   | sépia, grão, vinheta                                              |
| `trance`      | Transe         | alucinação/magia (matiz girado)                                   |

### 2.3 Render (`@vnbobo/render`, DOM compartilhado por player, editor e miniaturas)

- Em `renderSlide` (`render/src/slide.ts`), quando `resolveSlideFilter(slide.filter)` ≠ null: os nós do fundo e dos
  objetos do ESCOPO vão para um contêiner `div.nv-filter` (a ordem z dos objetos se mantém: com `scope: 'stage'`, os
  objetos `ui` e `layout:*` ficam FORA e POR CIMA, na ordem relativa deles — fala e botões nunca ficam atrás do
  filtro); `filter:` CSS no contêiner; camadas `tint`/`vignette`/`scanlines`/`grain` como irmãos absolutos com
  `pointer-events: none` logo acima dele. A sobreposição (`overlay`, pausa) não leva filtro.
- Granulação animada: SÓ com `RenderContext.motion !== 'reduced'` e sem `prefers-reduced-motion`; a animação é CSS
  (`steps()`), sem JS por quadro; parada no `dispose()` (limpeza total). Celular fraco (o player decide: `deviceMemory`
  ≤ 2 ou o modo leve) → `motion: 'reduced'`. Campo novo `RenderContext.motion` JÁ adicionado ao barril (esta
  mudança).
- `blur` em pt → px pela escala do palco (o render já trabalha em pt dentro do palco escalado: usar a unidade do
  palco). Desfoque CSS grande é caro no celular: o render limita a 8 px de tela no modo `reduced`.
- Hit test (`render/src/hit.ts`): o filtro não muda a geometria — nada a fazer, mas o contêiner não pode interceptar
  eventos.
- Morph e transições: o slide de saída e o de entrada são montados com o PRÓPRIO filtro; a transição (fade, push…)
  mistura os dois como hoje. No Morph, o contêiner `nv-filter` dos dois lados recebe a interpolação dos valores
  resolvidos (CSS `filter` interpola sozinho entre listas de funções na MESMA ordem — o render sempre emite as 8
  funções na mesma ordem); entrar/sair de "sem filtro" = interpolar de/para o neutro.
- Miniaturas (editor, saves) usam o mesmo render — já saem com o filtro (sem granulação animada: `mode: 'still'`).

---

## 3. A aba "Efeitos Artísticos" do editor (UX)

### 3.1 Faixa

Aba NOVA, não contextual (sempre visível, como Design/Transições), entre **Design** e **Transições**:
`id: 'artisticEffects'`, rótulo **Efeitos Artísticos**, KeyTip **`Y`** (livre; a tarefa confere em `keytips.ts`).
Grupos (IDs de controle/comando — o item aparece desabilitado até a tarefa dona registrar o ID; padrão de
`ribbon/tabs.ts`):

| Grupo (id)                         | Itens (ID — tipo — rótulo)                                                                                                                                                                                                                                                                                                                                                                                                                                     | Dono                                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `imageEffects` "Efeitos da Imagem" | `artistic.gallery` — galeria grande (categorias, 64 miniaturas, selo "em breve" nos pendentes) · `artistic.amount` — caixa numérica "Transparência" 0–100 % · `artistic.options` — comando "Opções de Efeitos Artísticos…" (abre o painel) · `artistic.reseed` — comando "Nova Variação" (semente nova; desabilitado em efeito sem semente) · `artistic.layers` — menu "Camadas ▾" (até 3 empilhados: subir/descer/remover)                                    | editor                                                                                   |
| `compare` "Comparar"               | `artistic.compare` — alternância "Comparar com o Original" (segurar ou clicar; só no palco, não grava) · `artistic.reset` — comando "Redefinir Efeitos" (remove só as ops `artistic` da seleção)                                                                                                                                                                                                                                                               | editor                                                                                   |
| `slideFilter` "Filtro do Slide"    | `slideFilter.gallery` — galeria dos 14 presets + "Nenhum" · `slideFilter.intensity` — caixa numérica "Intensidade" 0–100 % · `slideFilter.options` — comando "Ajustes do Filtro…" (abre a seção do painel) · `slideFilter.includeSpeech` — alternância "Incluir a Caixa de Fala" (`scope: 'all'`) · `slideFilter.applyToAll` — comando "Aplicar a Todos" (os slides do alcance "Aplicar a"; sem alcance = o capítulo) · `slideFilter.reset` — "Remover Filtro" | filtro do slide (registra os IDs num arquivo SEU; o editor só põe os itens em `tabs.ts`) |

Paridade com o PowerPoint: no **Formato da Imagem › Ajustar**, item `picture.artisticEffects` "Efeitos Artísticos ▾"
(menu: a MESMA galeria compacta + "Opções de Efeitos Artísticos…"), depois de `picture.color`. No painel **Formatar
Imagem**, seção **Efeitos Artísticos** (galeria pequena, "Transparência", os parâmetros do efeito gerados da
especificação — número = controle deslizante + caixa com a unidade, booleano = caixa de seleção, cor = seletor,
escolha = lista —, Nova Variação, Camadas, Redefinir). O Filtro do Slide ganha seção própria no painel **Formatar
Plano de Fundo** ("Filtro do Slide").

### 3.2 Comportamento

- **Prévia ao passar o mouse** (galeria e presets): NÃO entra no Desfazer nem marca o documento sujo — estado
  transitório do editor (fora do `doc`), aplicado só no palco; sai ao tirar o mouse/fechar a galeria; clique = UMA
  entrada de Desfazer ("Efeito Artístico: Lápis"). Prévia de imagem = assadura REDUZIDA (≤ 0,5 MP, no Worker, com
  `amount` 1) em cache por (asset, efeito, parâmetros) e com atraso de 120 ms (passar rápido pela galeria não enfileira
  64 assaduras). Miniaturas da galeria: a imagem selecionada reduzida a ~96 px, assadas sob demanda e guardadas.
- **Controles deslizantes** (amount e parâmetros): arrastar = prévia (assadura reduzida); soltar = grava (1 Desfazer
  por gesto), como o Brilho de Correções hoje.
- **Comparar com o Original**: alterna o palco para as variantes SEM as ops `artistic` (não muda o dado).
- **Redefinir**: remove só os efeitos artísticos (cores e correções ficam).
- **Multisseleção**: aplica o mesmo efeito/parâmetros a todos os ALVOS selecionados (1 Desfazer); controles mostram
  valor misto vazio quando diferem.
- **ALVOS**: (1) objeto imagem (`ImageObject.image.colorOps`); (2) forma com preenchimento de imagem
  (`fill.image.colorOps`); (3) plano de fundo de imagem do slide (`background.image.colorOps`) — com nada selecionado
  a galeria age no fundo de imagem do slide (como "Formatar Plano de Fundo"). Fora: preenchimento de imagem de TEXTO,
  vídeo, SVG (o `asset` PNG recebe; o `svg` é ignorado na variante — avisar "o efeito usa a versão em imagem").
- **Personagens**: retratos/expressões são `AssetId` do personagem (sem `ImageRef`), então o efeito vai no OBJETO que
  mostra o personagem no palco: a imagem própria do slide ou a vaga `portrait` do layout — nesta, pela sobrescrita do
  slide (`overrides[id].colorOps`, já aceita pelo `resolve.ts`) com o alcance "Aplicar a" da F5 (só nesta fala / esta
  cena / todos os slides do layout). A vaga troca SÓ a imagem: o efeito segue o personagem quando ele troca de
  expressão (silhueta do "personagem misterioso" numa cena inteira = um clique). O build gera retrato × ops (o plano
  já percorre o slide RESOLVIDO).
- **F5**: o alcance "Aplicar a" vale para efeitos de objetos herdados/do layout (vira sobrescrita) e para o Filtro do
  Slide (grava em cada slide do alcance). Slide vinculado NÃO herda o filtro (decisão: o filtro é do slide, como
  `hud`; "Aplicar a" resolve a cena inteira sem semântica nova de herança).
- **Morph**: imagem com efeito diferente nos dois slides = variantes diferentes; o Morph já cruza a imagem (fade
  entre as duas URLs). Nada novo.
- **Desempenho do editor**: assadura no Worker (`image-tools`), no máximo 2 simultâneas (`COLOR_BAKE.concurrency`), a
  mais nova substitui a que esperava; a variante final é a do tamanho cheio (a mesma do build).
- Busca da faixa ("Diga-me"): cada efeito pelo nome pt-BR e en (o `powerpoint` do registro).

### 3.3 API do registro para o editor (`@vnbobo/assets/effects`, puro)

`ARTISTIC_EFFECTS` (ordem da galeria) · `ARTISTIC_CATEGORIES` (rótulos pt-BR) · `artisticEffect(id)` ·
`effectsOfFamily` · `resolveArtisticParams(def, params)` · `applyArtistic(rgba, w, h, op)` /
`applyArtisticFrames` · `artisticKernelTag(ops)` (incluir na chave de cache do editor) · `pendingArtisticEffects()` ·
tipos `ArtisticEffectDef` (`label`, `look` = dica, `category`, `powerpoint?`, `cost`, `seeded`, `alpha`, `params:
ParamSpec[]`, `pending?`, `version?`), `ParamSpec` (`number` com `unit` `side|fraction|deg|count`, `min`, `max`,
`default`, `step?`; `boolean`; `color`; `choice` com `choices`). Do formato: `ARTISTIC_EFFECT_IDS`,
`isArtisticEffectId`, `ARTISTIC_LIMITS`, `SLIDE_FILTER_PRESETS`, `resolveSlideFilter`, `NEUTRAL_SLIDE_FILTER`.

---

## 4. Arquivos desta mudança (arquiteto)

- Formato: `src/artistic.ts` (NOVO), `src/types/paint.ts` (`artistic`, `ArtisticParams`), `src/types/slide.ts`
  (`Slide.filter`, `SlideFilter`, `SlideFilterPresetId`, `SlideFilterBlend`), `src/validate/schemas.ts`
  (`colorOpV.artistic`, limite de 3, `slideFilterV`), `src/index.ts` (barril), `test/efx-format.test.ts` (NOVO).
- `@vnbobo/assets`: `src/effects/{types,kit,index}.ts` (NOVOS), `src/effects/{pp-sketch,pp-paint,cinema,retro,art}.ts`
  (esqueletos), `src/color-ops.ts` (despacho), `src/variant.ts` (tamanho + `fx` no cache), `src/index.ts` (barril),
  `package.json` (`./effects`), `tsconfig.src.json`, testes `effects-registry`, `effects-support` e os 5 de família.
- Render: `src/index.ts` (`RenderContext.motion`).

## 5. Famílias e matriz de propriedade

| Família                             | Arquivo                                    | Teste                                            | Efeitos | PowerPoint | Pesados |
| ----------------------------------- | ------------------------------------------ | ------------------------------------------------ | ------- | ---------- | ------- |
| `pp-sketch` Desenho e Traço         | `packages/assets/src/effects/pp-sketch.ts` | `packages/assets/test/effects-pp-sketch.test.ts` | 12      | 10         | —       |
| `pp-paint` Pintura, Textura e Luz   | `packages/assets/src/effects/pp-paint.ts`  | `packages/assets/test/effects-pp-paint.test.ts`  | 12      | 12         | 3       |
| `cinema` Foto, Cinema e Memória     | `packages/assets/src/effects/cinema.ts`    | `packages/assets/test/effects-cinema.test.ts`    | 13      | —          | 4       |
| `retro` Retrô, Digital e Visões     | `packages/assets/src/effects/retro.ts`     | `packages/assets/test/effects-retro.test.ts`     | 13      | —          | —       |
| `art` Arte, Quadrinhos e Personagem | `packages/assets/src/effects/art.ts`       | `packages/assets/test/effects-art.test.ts`       | 14      | —          | 4       |

(Pesados ATUAIS, depois das reclassificações medidas: pp-paint `paint-strokes`, `paint-brush`,
`watercolor-sponge`; cinema `tilt-shift`, `zoom-blur`, `dreamy-glow`, `light-rays`; art `oil-paint`, `watercolor`,
`stained-glass`, `blueprint`.)

Regras das famílias: editar SÓ o seu arquivo e o seu teste; tirar `pending` de cada efeito entregue; não renomear ID
nem chave de parâmetro já publicada (pode AJUSTAR faixa/padrão/rótulo e acrescentar parâmetro — e regerar o §1.4);
ajudante novo útil a mais de uma família = privado no seu arquivo + "Pedido" no `packages/assets/CONTRACT.md` (o
arquiteto promove ao kit); testes de visual com imagens SINTÉTICAS (`synth`); para OLHAR a qualidade, folhas de
contato só em `local/.cache/efx/sheets/` (privado). Portão: `npm run gate -- assets --paths <seu arquivo> <seu teste>`.

| Tarefa           | Arquivos (dono único)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arquiteto (esta) | formato (`artistic.ts`, `types/{paint,slide}.ts`, `schemas.ts`, barril), `assets/src/effects/{types,kit,index}.ts`, `assets/src/{color-ops,variant,index}.ts`, `assets/package.json`, `assets/tsconfig.src.json`, `assets/test/{effects-support,effects-registry}.ts`, `render/src/index.ts`, este documento, `CONTRATO_MUDANCAS`                                                                                                                                                                                                                                         |
| 5 famílias       | o arquivo e o teste da família (tabela acima)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Editor           | `packages/editor/**`: `ribbon/{tabs,controls,keytips}.ts`, `doc/store.ts` (`RibbonTabId` + `'artisticEffects'`), `insert/color-bake.ts` e `image-tools/{engine,client,image-tools.worker}.ts` (width/height + `artisticKernelTag` na chave), `panes/format/{model,apply,FormatPane,format.ribbon}.ts(x)` (`splitColorOps` com grupo `artistic` próprio — hoje um `artistic` cairia em `color` e o Recolorir o apagaria —, seção do painel), pasta NOVA `src/artistic/**` (galeria, prévia, comparar, comandos `artistic.*` e `picture.artisticEffects`), testes do editor |
| Filtro do slide  | `packages/render/src/filter.ts` (NOVO) + o trecho do filtro em `render/src/slide.ts`, testes do render; `packages/editor/src/slide-filter/**` (NOVO: controles `slideFilter.*`, seção "Filtro do Slide" do Formatar Plano de Fundo como contribuição), testes; no player, só o ponto que monta o `RenderContext` para passar `motion` (se o arquivo estiver nas edições pausadas da F8-B, NÃO mexer: o render cai no `prefers-reduced-motion`)                                                                                                                            |

Ninguém além do arquiteto toca `kit.ts`/`index.ts`/`types.ts` do registro, o formato e os barris.

## 6. Testes

- Formato (`test/efx-format.test.ts`): IDs (64, únicos, kebab), presets = tipo, validação (aceita/recusa: efeito,
  `amount`, semente, parâmetros, limite de 3, campo estranho = aviso), chave da variante, `resolveSlideFilter`.
- Registro (`test/effects-registry.test.ts`): cobertura exata dos IDs, 22 do PowerPoint nas famílias pp-*, tamanhos
  das famílias, metadados, `resolveArtisticParams`, despacho (identidade, `preserve` garantido, tamanho de trabalho,
  GIF quadro a quadro, `applyColorOps` exige o tamanho), kit (PRNG, ruído, desfoque sem halo, Sobel, misturas, HSL,
  amostragem, Voronoi, Kuwahara, distância).
- Contrato por efeito (`describeEffectContract`, em cada teste de família): identidade, determinismo, vazio = vazio,
  alfa, extremos, semente, resolução, orçamento — os 4 últimos ligam quando o efeito sai de `pending`.
- Visual por efeito (famílias): uma propriedade do visual por efeito, em imagem sintética (ex.: "Desenho de Linha"
  deixa ≥ 80 % de pixels claros num degradê; "Vinheta" escurece o canto e não o centro; "Contorno de Adesivo" pinta
  pixels transparentes perto da figura e nenhum longe; "Pixel Art" dá blocos constantes do tamanho da célula).
- Editor: prévia fora do Desfazer; 1 Desfazer por clique; multisseleção; Comparar não suja o documento; `splitColorOps`
  preserva o artístico ao Recolorir; ida e volta do formato.
- Filtro: DOM do render (contêiner, ordem z com `scope`, camadas, `motion: 'reduced'` sem animação, `dispose`
  limpa), e no Edge (porta própria 5940–5999) a medição de quadros com granulação animada num perfil de celular.

---

## 7. Fechamento (arquiteto, 28/10/2026)

**Entregue:** 64/64 efeitos com kernel (nenhum `pending`), 22 do PowerPoint + 42 novos, em 9 categorias (§1.4);
14 presets do Filtro do Slide; aba **Efeitos Artísticos** (KeyTip Y), item no Formato da Imagem › Ajustar e seção no
painel Formatar Imagem; o Filtro do Slide no render (player, editor e miniaturas) e no Morph do runtime.

**Pedidos das tarefas atendidos:**

- Orçamento de tempo (todas as famílias pediram): `test/effects-support.ts` mede **1 aquecimento + o mínimo de 3**
  (`minRunMs`), folga 5× fora do `EFX_BENCH` (no portão global com 4 processos um efeito leve chegou a 3,4× o
  medido livre) e os testes que rodam o efeito várias vezes têm tempo-limite de 60 s (o "amount 0", resolução,
  orçamento). Com 6 arquivos em paralelo: 654/654 verdes em 28 s.
- Custos reclassificados pelas medições (IDs inalterados; catálogo §1.4 regerado do registro com o tempo medido de cada
  efeito): pp-paint `paint-brush`, `watercolor-sponge` → pesado; cinema `dreamy-glow`, `tilt-shift`, `zoom-blur` →
  pesado e `sepia-memory`, `chromatic-aberration`, `cinema-duotone` → médio; retro `x-ray`, `posterize` → médio;
  art `blueprint` → pesado (fechamento: 368 ms/MP na máquina livre, acima dos 350 do médio; versão 2 porque acima de
  2 MP a saída muda). Esboços corrigidos no §1.4: `blur` (σ = raio × menor lado) e `light-screen` (sem desfoque).
- Barril do render: `FILTER_CLASS` e `inFilterScope` exportados; o Morph do runtime (`dom/browser.ts`) usa os MESMOS
  em vez de repetir o critério (teste em `render/test/render-filter.test.ts`).
- Registros nos CONTRACT.md de format, assets, render e editor (seções "Efeitos Artísticos — fechamento").

**Não atendidos (com motivo):** promover ao kit os ajudantes rápidos de pp-sketch/pp-paint (`blurFast`, `sobelFast`,
amostragem com cache de linha, desfoque intercalado) — trocar o kit mudaria bytes de outras famílias (versões, caches
e as somas dos testes) no fechamento; fica para uma rodada de desempenho com medição antes/depois. Preferência
"Reduzir movimento" no player e a medição num Android físico fraco — pendências (§7.4).

### 7.1 Medições

- **Kernels** (§1.4, Node 26, máquina livre): leve mediana 54 ms/MP (pior 114), médio 160 (pior 315), pesado 383
  (pior 949, Pintura a Óleo); o mais lento em 4 MP: Pintura a Óleo 2,55 s (teto 3 s).
- **Ponta a ponta** (Edge, build de produção; `local/.cache/efx/ACCEPT/e2e-accept.ts`, 46/46): projeto novo "Novela
  visual" → 2 imagens sintéticas (cena 800 × 500 e sprite 400 × 500 com transparência) inseridas 6 vezes → Pintura a
  Óleo, Aquarela (os 2 mais pesados), Esboço a Lápis, Contorno de Adesivo, Tela CRT e Granulação do Filme + Filtro
  "Memória" → Ctrl+B → `vnbobo build` → o site no Edge de mesa e no Android emulado (800 × 360):
  - palco do editor = `applyColorOps` no Node: diferença 0 nas opacas, ≤ 1/255 (pré-multiplicado, arredondamento do
    canvas) nas com transparência;
  - o arquivo publicado é, **byte a byte**, o WebP (q80) desses mesmos pixels — a única diferença para o palco é a
    compressão do WebP (média 0,35–3,0/255);
  - o filtro aparece no site (mesa e Android) com o MESMO `filter:` do palco; 0 erros de console/HTTP/jogo;
  - assadura no editor (Worker) por efeito nessas imagens: 0,56–0,96 s;
  - **tempo extra de build** com os 6 efeitos: +898 ms (1987 ms sem → 2885 ms com, cache frio);
    com o cache quente, 1825 ms (a variante assada fica no cache).
- **Projeto antigo (sem efeitos) = build de antes:** o mesmo projeto e a fixture `minimal` construídos pelo código do
  commit anterior aos efeitos (`git archive HEAD`) e pelo atual: `project.json`, pedaços das seções e TODAS as
  imagens idênticos (sha256). Diferem só o bundle do player (código novo), `index.html`/`sw.js` (nomes e revisões do
  bundle), `build.json` (`builtAt`, a marca da engine) e as miniaturas de save `game/media/thumbs/` +
  `BuildManifest.thumbs` — estas da F8.06 (F8-B, em andamento), não dos efeitos.

### 7.3 Polimento visual (28/10)

O arquiteto olhou as folhas de contato e achou defeitos que os testes não pegavam (Marcador em escada, Pôster com faixa
cinza, Fotocópia de céu preto…). Três grupos olharam efeito por efeito (cena sintética, sprite e arte real PRIVADA só
como entrada para olhar) e consertaram com testes sintéticos novos que falham na versão anterior. Kernel mudou ⇒
versão subiu (a variante é refeita no build e no editor); os demais efeitos têm os bytes iguais (somas dos testes).

| Efeito                                     | Versão | O que mudou                                                                                                                                                              |
| ------------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `marker` Marcador                          | 1 → 3  | sem escada no degradê (salto entre vizinhos 54,6 → 5,4), sem faixa cinza nem risco rosa; contorno sem auréola nem linha dupla                                            |
| `photocopy` Fotocópia                      | 1 → 3  | papel branco com traço e escuros (limiar local + absoluto, saída binária com ~1 px de antisserrilhado); sem céu preto, sem manchas                                       |
| `cutout` Recorte                           | 1 → 3  | paleta dos pixels originais, grupos pequenos fundidos; sem aro no sol; texto e traços finos sólidos                                                                      |
| `plastic-wrap` Embalagem Plástica          | 1 → 2  | relevo derivado na cópia reduzida (sem grade/xadrez); reflexo em tela, sombra só na dobra                                                                                |
| `line-drawing` Desenho de Linha            | 1 → 2  | sem chuvisco em 640 px (pré-borrão ≥ 1 px, limiar ≥ 3× a mediana)                                                                                                        |
| `crisscross-etching` Gravação Cruzada      | 1 → 2  | espaçamento mínimo de 3 px                                                                                                                                               |
| `pencil-grayscale` Lápis – Escala de Cinza | 1 → 2  | período mínimo de 2,5 px                                                                                                                                                 |
| `pastels-smooth` Pastéis Suaves            | 1 → 3  | grão de giz curto, clareado de leve, direção ondulando; sem "chuva" clara no escuro                                                                                      |
| `posterize` Pôster                         | 1 → 3  | paleta OKLab da própria imagem (sem cinza inventado: 21,4 % → 0 %), destaques de matiz, tinta; Suavizar padrão 0,003                                                     |
| `pixel-art` Pixel Art                      | 1 → 3  | paleta "auto" = a mesma do Pôster (pele não sai amarela; matizes pequenos ficam)                                                                                         |
| `night-vision` Visão Noturna               | 1 → 2  | imagem com transparência não ganha a lente circular (cortava a cabeça)                                                                                                   |
| `x-ray` Raio-X                             | 1 → 2  | faixa robusta da luma suavizada (mesmo resultado em 640/1280/1920)                                                                                                       |
| `watercolor` Aquarela                      | 1 → 2  | sem halo escuro na borda da figura (amostra deformada completada com a cor do próprio pixel)                                                                             |
| `cross-stitch` Ponto-Cruz                  | 1 → 2  | paleta da própria imagem (croma reservado: a boca fica vermelha); célula inteira e grade centralizada                                                                    |
| `sticker-outline` Contorno de Adesivo      | 1 → 2  | sombra padrão 0,3 → 0,45 e fio escuro translúcido na borda do branco: aparece sobre o xadrez                                                                             |
| `silhouette` Silhueta                      | 1 → 2  | sem salpico na imagem opaca (14,7 % → 2,5 %)                                                                                                                             |
| `oil-paint` Pintura a Óleo                 | 1 → 3  | pincelada nítida em 640 px (grão e alisamento proporcionais)                                                                                                             |
| `comic` Quadrinhos                         | 1 → 4  | faixas da luz da entrada, sem salpico (desvio 12,8 → 2,8); **custo → pesado** (mede ~430 ms/MP, acima dos 350 do médio) e por isso versão 4 (acima de 2 MP a saída muda) |

Filtro do Slide: as linhas do **VHS** viraram um ladrilho PNG de um período com perfil suave (o gradiente fazia moiré no
palco reduzido). Tempos remedidos no §1.4 (Node 26; a máquina estava com outros processos — controles inalterados
ficaram a 0,8–1,2× da medição livre): todos dentro do orçamento do custo, nenhum acima de 2,5 s em 4 MP.

### 7.4 Pendências

- Medir o Filtro do Slide num Android FÍSICO fraco (a granulação animada já desliga com `deviceMemory` ≤ 2 e com
  `prefers-reduced-motion`); preferência "Reduzir movimento" do player passar `motion: 'reduced'`.
- Acelerar a Pintura a Óleo/Aquarela em imagem de 4 MP no editor (~10 s no Worker contando PNG; a página não trava).
- Promover ao kit os ajudantes rápidos (acima).
- Roteiro → efeitos/filtro: pedido genérico registrado em `docs/PLANO_F8.md` §8.
- Polimento (28/10): Pixel Art com 16 cores ainda faceta degradês 2D (próprio do estilo, sem pontilhado).

**Decidido (arquiteto, 28/10) — `amount` continua sendo MISTURA com o original, também nos efeitos que deformam.** O
controle da interface é a "Transparência" do PowerPoint (= 1 − `amount`), que no PowerPoint mistura o efeito com a
imagem original — inclusive no Vidro, que deforma. Por isso **Tela CRT**, **Redemoinho**, **Glitch**, **Ondas na
Água**, **Aberração Cromática** e **Vidro** com Transparência parcial mostram as duas imagens, como lá. Para deformar
MENOS, cada um já tem o seu ajuste de força (Curvatura, Ângulo, Intensidade, Amplitude, Deslocamento, Escala), e a
dica da Transparência no editor aponta para ele nesses efeitos (`packages/editor/src/artistic/params.tsx`). Passar o
`amount` ao kernel mudaria o significado do campo do formato só para alguns efeitos e quebraria a paridade.
