/**
 * Constantes da troca de artes em lote (A1 — docs/PLANO_F7.md, F7_DESENHO §15). Regra do Erick: constantes em
 * config. Os limiares do PAR são os da análise (o PowerPoint de artes do SUB: dHash 0–5 e proporção ±3 % acharam os
 * 10 originais maiores); os do palco são os MESMOS do build (`@vnbobo/assets`, `ASSET_PIPELINE_DEFAULTS` — conferido
 * por teste: o editor não importa o pacote Node do pipeline).
 */
export const ART_SWAP = {
  /** dHash: a imagem reduzida a 9 × 8 em cinza; 8 comparações por linha = 64 bits. */
  hashCols: 9,
  hashRows: 8,
  /** Par: distância de Hamming entre os dHash ≤ isto (análise: 0–5), contada nos bits FIRMES nas duas. */
  maxDistance: 5,
  /** Bit FIRME do dHash: os dois vizinhos diferem pelo menos isto (cinza 0–255) — `signature.ts`. */
  hashMinStep: 4,
  /** Par só com pelo menos estes bits firmes em comum (menos que isso = imagem quase lisa: não dá para dizer). */
  minHashBits: 16,
  /** Proposta MARCADA por padrão só com distância ≤ isto (e candidata maior, cor apertada — `match.ts`). */
  markDistance: 3,
  /** Par: proporções (largura ÷ altura) que diferem no máximo isto (relativo ao maior; análise: ±3 %). */
  maxAspectDelta: 0.03,
  /**
   * "Do mesmo tamanho" (recomprimida, nunca marcada): lado médio a ≤ 2 % do da atual. Vale também para o RESULTADO de
   * uma versão vetorial (a imagem que o jogo passa a desenhar).
   */
  sameSizeTolerance: 0.02,
  /**
   * Conferência de COR e de DETALHE (a análise só usou o dHash): o PowerPoint de artes do SUB tem VARIANTES do mesmo
   * personagem — outra roupa, outra cor, sem a pupila — com dHash 0–4, que seriam pares (e as MAIORES, marcadas).
   * Miniatura 16 × 16 da cor visível (`signature.ts`), só nas células quase todas visíveis nas duas: diferença média
   * por canal (0–255) acima disto não é par. Medido (CONTRACT, A1): pares verdadeiros reais média ≤ 2,3 e pior célula
   * ≤ 9 (a única maior, 55,7, é de uma candidata MENOR — fora ou desmarcada de qualquer jeito); artes sintéticas
   * reduzidas/recomprimidas/cortadas ≤ 4,8 e ≤ 37; as 13 variantes reais média ≥ 3,5 e, as de média < 12, pior célula
   * ≥ 66,7; detalhe trocado sintético pior célula ≥ 84.
   */
  maxColorMean: 6,
  /** A célula mais diferente acima disto não é par (pega o detalhe trocado que a média dilui — a pupila: 99). */
  maxColorCell: 50,
  /** Célula entra na comparação de cor só se estiver visível pelo menos nesta fração NAS DUAS. */
  minCellCover: 0.9,
  /**
   * Conferência de FORMA (`signature.ts`, `inkGap`): a tinta da ATUAL que a candidata não cobre. Medido (CONTRACT, A1;
   * máscara 64 × 64, vizinhança de 1 célula = 1,6 % do lado): pares verdadeiros reais 0 (SUB × PowerPoint de artes e
   * SUB × o próprio ep2: 0,0000 em todos) e sintéticos ≤ 0,0007 (cortes de 1–1,5 %, JPEG sobre branco); silhuetas de
   * personagens DIFERENTES ≥ 0,0215 (a de 32 × 32 deixava 0,0067).
   */
  maskSide: 64,
  /** Vizinhança (células) em que a cobertura da candidata vale para a tinta da atual (corte de 1–2 % na borda). */
  inkRadius: 1,
  /** "Branco" (não é tinta) pelo canal mais escuro: rampa de `inkWhiteFrom` (tinta) a `inkWhiteTo` (branco). */
  inkWhiteFrom: 225,
  inkWhiteTo: 250,
  /** Par só se a candidata cobre a FORMA da atual: tinta da atual sem cobertura ≤ isto. */
  maxInkGap: 0.01,
  /**
   * MARCADA só com a forma praticamente toda coberta (≤ isto): entre 0,2 % e 1 % o par fica desmarcado — silhuetas
   * em que só uma parte pequena mudou de lugar (sintéticas: 0,5–2 % da forma de verdade).
   */
  markInkGap: 0.002,
  /**
   * MARCADA por padrão só com a cor APERTADA (o par usa os limites largos acima): pior célula ≤ isto e média ≤
   * `markColorMean`. Medido (CONTRACT, A1): os pares verdadeiros reais com distância ≤ 3 que viram marcados têm pior
   * célula ≤ 5 e média ≤ 0,63; outra EXPRESSÃO do mesmo personagem (olhos/boca ≈ 1 % da área) fica em 10–37 e um detalhe
   * pequeno (0,3–1 %) sobre o desenho em 16–49 — o par continua, desmarcado ("parecida, confira").
   */
  markColorCell: 8,
  markColorMean: 2,
  /**
   * Distância 4–5 também é marcada com a cor MUITO apertada: média ≤ `markFarColorMean` e pior célula ≤
   * `markFarColorCell` (o fundo maior do SUB que ficava de fora — d = 4, média 0,22, pior célula 9).
   */
  markFarColorMean: 1,
  markFarColorCell: 10,
  /**
   * Duas candidatas para a MESMA imagem "empatam" quando a pior célula de uma fica a menos disto da outra: se elas não
   * forem a mesma arte entre si, a linha fica desmarcada ("várias parecidas, confira").
   */
  tieColorCell: 3,
  /**
   * Duas CANDIDATAS são a mesma arte entre si (a mesma imagem em dois tamanhos: tanto faz qual — vale a melhor para o
   * jogo) só com a cor quase igual: pior célula ≤ isto e média ≤ `sameArtColorMean` (expressões diferentes: ≥ 10).
   */
  sameArtColorCell: 4,
  sameArtColorMean: 1,
  /**
   * …e a FORMA igual nos DOIS sentidos (`inkGap` ≤ isto de uma para a outra e da outra para uma): a mesma pose com um
   * acessório a mais fora da silhueta (a gota de suor ao lado da cabeça) não é a mesma arte — vira empate.
   */
  sameArtInkGap: 0.002,
  /** Lado da miniatura de cor (16 → 16 × 16 células, cada uma com RGB + cobertura). */
  thumbSide: 16,
  /** Lado máximo decodificado para a assinatura (o dHash não precisa de mais; decodificar menor é mais rápido). */
  decodeMaxSide: 256,
  /** Palco de referência do build (px) — o tamanho NECESSÁRIO de uma imagem sai daqui (`usage.ts`). */
  targetStagePx: { w: 1920, h: 1080 },
  /** Teto do lado de uma imagem publicada (px), como o do build. */
  maxSidePx: 4096,
  /** Candidatas lidas ao mesmo tempo (decodificar é a parte cara). */
  concurrency: 4,
  /** Extensões aceitas numa PASTA de imagens (o formato real é conferido pelos bytes). */
  folderExtensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'] as readonly string[],
  /** Arquivos maiores que isto numa pasta são ignorados (não são arte de jogo; protege a memória). */
  maxFileBytes: 64 * 1024 * 1024,
  /** Máximo de arquivos lidos de uma pasta (protege de escolher a pasta errada, ex. "Documentos"). */
  maxFolderFiles: 5000,
} as const;
