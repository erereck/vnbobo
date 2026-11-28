/**
 * Preenchimentos, contornos, efeitos e referências de imagem.
 *
 * Decisão: cores são gravadas JÁ RESOLVIDAS (tema + modificadores lumMod/lumOff/
 * alpha/shade/tint aplicados no import). A referência ao tema NÃO é guardada:
 * a migração é só de ida (DECISOES #3) e o editor não terá temas antes da F6.
 * Uma paleta de projeto pode ser adicionada depois sem quebrar o formato.
 */
import type { ArtisticEffectId } from '../artistic.ts';
import type { AssetId, Color, Deg, Fraction, Insets, Pt, RectAlign } from './common.ts';

// ---------------------------------------------------------------------------
// Imagens
// ---------------------------------------------------------------------------

/**
 * Operação de cor a ser "assada" nos pixels pelo pipeline de assets (build).
 * O player nunca aplica essas operações em tempo real: ele pede ao
 * `AssetResolver` a variante já processada (chave = `imageVariantKey`).
 *
 * Os efeitos `a14:imgEffect` (remover fundo, artísticos, brilho/contraste do
 * Office 2010+) já vêm assados no blip pelo PowerPoint e NÃO aparecem aqui.
 */
export type ColorOp =
  /**
   * "Definir cor transparente": pixels com cor `from` viram `to`. `tolerance` (F7, W15 — aditivo e opcional): fração
   * 0..1 da distância POR CANAL (|Δ| ≤ round(tolerance × 255) em R, G e B); ausente = a tolerância do PowerPoint
   * pelo formato de ORIGEM da imagem (JPEG 15, PNG/TIFF 1, BMP 0, outros 9 — `@vnbobo/assets`, `color-ops.ts`).
   */
  | { op: 'clrChange'; from: Color; to: Color; tolerance?: Fraction }
  /** Duotom: luminância mapeada entre `dark` e `light`. */
  | { op: 'duotone'; dark: Color; light: Color }
  /** Escala de cinza. */
  | { op: 'grayscale' }
  /** Preto e branco com limiar 0..1. */
  | { op: 'biLevel'; threshold: Fraction }
  /** Brilho/contraste legados (`a:lum bright/contrast`), cada um em -1..1. */
  | { op: 'lum'; bright: number; contrast: number }
  /**
   * Efeito ARTÍSTICO (27/10/2026 — `docs/EFEITOS_ARTISTICOS.md`; aditivo e opcional). Assado como as outras: o build
   * (`@vnbobo/assets` `applyColorOps`) e o editor usam o MESMO kernel puro (`@vnbobo/assets/effects`).
   * - `effect`: um de `ARTISTIC_EFFECT_IDS` (ID desconhecido = recusado pelo validador).
   * - `amount`: mistura com a imagem de ENTRADA da op, 0..1 (0 = identidade exata; 1 = pleno). Ausente = 1.
   *   É a "Transparência" do PowerPoint ao contrário (amount = 1 − transparência).
   * - `params`: ajustes do efeito (nomes e faixas no registro; ausente = o padrão do registro; valor fora da faixa é
   *   GRAMPEADO pelo kernel; nome desconhecido é ignorado). Tamanhos são FRAÇÃO do menor lado da imagem.
   * - `seed`: semente do ruído (inteiro 0..2³¹−1; ausente = 0) — mesmo dado = mesmos pixels.
   * No máximo `ARTISTIC_LIMITS.maxPerImage` por `colorOps`. Entra na chave da variante como qualquer op.
   */
  | { op: 'artistic'; effect: ArtisticEffectId; amount?: Fraction; params?: ArtisticParams; seed?: number };

/** Parâmetros de um efeito artístico: número, liga/desliga ou texto curto (cor `#RRGGBB[AA]` ou opção kebab-case). */
export type ArtisticParams = Record<string, number | boolean | string>;

export type ColorOpName = ColorOp['op'];

/** Referência a uma imagem (usada por objetos imagem, preenchimentos e pôsteres). */
export interface ImageRef {
  asset: AssetId;
  /**
   * Recorte (`srcRect`) em frações do tamanho da imagem: l/t/r/b = quanto cortar de
   * cada lado. Valores negativos = "encolher" a imagem dentro do quadro (padding).
   */
  crop?: Insets;
  /** Opacidade 0..1 (`alphaModFix`). Padrão 1. */
  alpha?: Fraction;
  /** Operações de cor a assar, na ordem do XML. */
  colorOps?: ColorOp[];
  /** Versão vetorial original (`asvg:svgBlip`), se houver. O `asset` continua sendo o PNG. */
  svg?: AssetId;
}

// ---------------------------------------------------------------------------
// Preenchimentos
// ---------------------------------------------------------------------------

export interface NoFill {
  type: 'none';
}

export interface SolidFill {
  type: 'solid';
  color: Color;
}

export interface GradientStop {
  /** Posição 0..1 ao longo do gradiente. */
  pos: Fraction;
  color: Color;
}

export interface GradientFill {
  type: 'gradient';
  /** `linear` (lin), ou os caminhos OOXML `circle`→radial, `rect`, `shape`. */
  kind: 'linear' | 'radial' | 'rect' | 'shape';
  /** Só para `linear`: ângulo em graus, 0 = esquerda→direita, sentido horário. */
  angle?: Deg;
  /** `lin scaled="1"`: o ângulo é escalado com a proporção da caixa. */
  scaled?: boolean;
  /** Para gradientes de caminho: `fillToRect` em frações (foco). */
  focus?: Insets;
  /**
   * `a:tileRect` em frações da caixa de referência: o retângulo em que o gradiente é
   * desenhado (fora dele, as cores das pontas). Negativo = para fora. Padrão 0 (a caixa).
   */
  tileRect?: Insets;
  stops: GradientStop[];
  /** Gira junto com a forma (padrão true). */
  rotateWithShape?: boolean;
}

/**
 * Lado a lado (`a:tile`), já RESOLVIDO em pt pelo importador. No PowerPoint, "100 %" é o
 * tamanho natural da imagem = px × 72 / dpi DA PRÓPRIA IMAGEM (`blipFill dpi="0"` em todos
 * os jogos); como o build reencoda e redimensiona, guardar a escala deixaria o dado ambíguo.
 *   w = pxW × 72 / dpiX × sx      h = pxH × 72 / dpiY × sy      (dpi padrão 96 sem metadado)
 * `sx/sy` originais ficam em `ObjectOrigin.raw` (dica para o editor).
 *
 * CAIXA DE REFERÊNCIA (origem e alinhamento do ladrilho): forma → a caixa do objeto;
 * fundo → o slide; preenchimento de TEXTO (`RunStyle.fill`) → o retângulo de texto da forma
 * (caixa − `insets`, ou `textRect` da geometria) — decisão a confirmar pela fidelidade
 * (T08/T12) no título com textura do launcher.
 */
export interface ImageTile {
  /** Tamanho de um ladrilho em pt. */
  w: Pt;
  h: Pt;
  /** Deslocamento (`tx`/`ty`) em pt, a partir do ponto de alinhamento. */
  offsetX: Pt;
  offsetY: Pt;
  flip?: 'none' | 'x' | 'y' | 'xy';
  /** Ponto da caixa de referência onde o 1º ladrilho é ancorado (`algn`). Padrão `tl`. */
  align?: RectAlign;
}

export interface ImageFill {
  type: 'image';
  image: ImageRef;
  /** `stretch` (padrão) ou `tile` (lado a lado). */
  mode: 'stretch' | 'tile';
  /** `fillRect` em frações da caixa (deslocamentos internos do esticar). Padrão 0. */
  stretchInsets?: Insets;
  /** Obrigatório quando `mode = 'tile'` (o validador confere). */
  tile?: ImageTile;
  rotateWithShape?: boolean;
}

/** Padrão OOXML (`pattFill`). O renderer pode aproximar pela cor de frente. */
export interface PatternFill {
  type: 'pattern';
  /** Nome OOXML `ST_PresetPatternVal`, ex. `pct50`, `dkDnDiag`. */
  preset: string;
  fg: Color;
  bg: Color;
}

/**
 * Preenchimento. `grpFill` (herdar do grupo) é resolvido no import copiando o preenchimento
 * do grupo para o filho — EXATO só para cor sólida (os 1.273 casos dos jogos são sólidos).
 * Gradiente/imagem de grupo copiados ficam relativos à caixa do FILHO (o PowerPoint usa a
 * do grupo): o importador avisa `fill.groupGradient`.
 */
export type Fill = NoFill | SolidFill | GradientFill | ImageFill | PatternFill;

// ---------------------------------------------------------------------------
// Contornos
// ---------------------------------------------------------------------------

export type LineDashPreset =
  | 'solid'
  | 'dot'
  | 'dash'
  | 'lgDash'
  | 'dashDot'
  | 'lgDashDot'
  | 'lgDashDotDot'
  | 'sysDash'
  | 'sysDot'
  | 'sysDashDot'
  | 'sysDashDotDot';

/** Tracejado: preset ou personalizado (traço/espaço em múltiplos da largura). */
export type LineDash = LineDashPreset | { custom: { dash: number; space: number }[] };

export interface LineEnd {
  type: 'none' | 'triangle' | 'stealth' | 'diamond' | 'oval' | 'arrow';
  w?: 'sm' | 'med' | 'lg';
  len?: 'sm' | 'med' | 'lg';
}

/** Contorno. Ausência do campo `line` = sem contorno. */
export interface Line {
  /** Largura em pt. `0` (`a:ln w="0"`) = linha fina de 1 px CSS de tela, como no PowerPoint. */
  width: Pt;
  /** Cor sólida ou gradiente (gradiente de contorno pode ser aproximado pelo renderer). */
  fill: SolidFill | GradientFill;
  dash?: LineDash;
  cap?: 'flat' | 'round' | 'square';
  join?: 'round' | 'bevel' | 'miter';
  compound?: 'sng' | 'dbl' | 'thickThin' | 'thinThick' | 'tri';
  /** `ctr` (padrão) ou `in` (contorno para dentro). */
  align?: 'ctr' | 'in';
  /** Ponta no início do caminho. */
  head?: LineEnd;
  /** Ponta no fim do caminho. */
  tail?: LineEnd;
}

// ---------------------------------------------------------------------------
// Efeitos
// ---------------------------------------------------------------------------

export interface OuterShadow {
  color: Color;
  /** Raio de desfoque em pt. */
  blur: Pt;
  /** Distância em pt. */
  dist: Pt;
  /** Direção em graus (0 = para a direita, sentido horário). */
  dir: Deg;
  /** Escala/inclinação (sombra em perspectiva). Padrões: 1, 1, 0, 0. */
  sx?: Fraction;
  sy?: Fraction;
  kx?: Deg;
  ky?: Deg;
  align?: RectAlign;
  rotateWithShape?: boolean;
}

export interface InnerShadow {
  color: Color;
  blur: Pt;
  dist: Pt;
  dir: Deg;
}

export interface Glow {
  color: Color;
  radius: Pt;
}

export interface Reflection {
  blur: Pt;
  startAlpha: Fraction;
  startPos: Fraction;
  endAlpha: Fraction;
  endPos: Fraction;
  dist: Pt;
  dir: Deg;
  fadeDir: Deg;
  sx: Fraction;
  sy: Fraction;
  kx: Deg;
  ky: Deg;
  align: RectAlign;
  rotateWithShape: boolean;
}

/**
 * Câmera 3D (`a:scene3d/a:camera`) de uma forma plana, grupo ou corpo de texto. É a maior
 * parte do impacto visual do 3D dos jogos (formas inclinadas, cartas isométricas) e o
 * renderer reproduz com CSS 3D: câmeras `orthographic*`/`isometric*`/`oblique*` = afim
 * (rotateX/rotateY/rotateZ sem perspectiva); `perspective*` = `perspective()` com o `fov`.
 */
export interface Scene3D {
  /** Preset OOXML `ST_PresetCameraType`, ex. `orthographicFront`, `isometricOffAxis2Right`. */
  camera: string;
  /** `a:rot` da câmera em graus (lat = em torno de X, lon = em torno de Y, rev = em torno de Z). */
  lat: Deg;
  lon: Deg;
  rev: Deg;
  /** Campo de visão (graus) das câmeras em perspectiva. */
  fov?: Deg;
  /** `zoom` da câmera (1 = 100 %). */
  zoom?: Fraction;
}

/**
 * Efeitos de forma. Extrusão/bisel/material (`a:sp3d`) NÃO têm campo: o importador guarda o
 * XML em `origin.raw`, avisa `effect.3d` e o objeto pode receber um `raster` (imagem
 * pronta). A câmera (`scene3d`) é suportada.
 */
export interface Effects {
  outerShadow?: OuterShadow;
  innerShadow?: InnerShadow;
  glow?: Glow;
  softEdge?: { radius: Pt };
  reflection?: Reflection;
  scene3d?: Scene3D;
}
