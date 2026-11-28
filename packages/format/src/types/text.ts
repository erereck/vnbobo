/**
 * Texto estruturado (parágrafos → trechos), como no DrawingML — NUNCA HTML.
 *
 * O importador resolve a cadeia de herança do PowerPoint
 * (`defaultTextStyle` → mestre → `p:style/fontRef` → `lstStyle` → `pPr`/`rPr`)
 * e grava o estilo EFETIVO em cada trecho. Assim o renderer não precisa conhecer
 * temas nem mestres, e o editor edita valores concretos.
 */
import type { Action } from './actions.ts';
import type { Color, Deg, Fraction, Insets, Pt } from './common.ts';
import type { GradientFill, Glow, ImageFill, Line, NoFill, OuterShadow, Scene3D } from './paint.ts';

export type GenericFontFamily = 'serif' | 'sans-serif' | 'monospace' | 'cursive' | 'fantasy';

export type UnderlineStyle =
  | 'sng'
  | 'dbl'
  | 'heavy'
  | 'dotted'
  | 'dottedHeavy'
  | 'dash'
  | 'dashHeavy'
  | 'dashLong'
  | 'dashLongHeavy'
  | 'dotDash'
  | 'dotDashHeavy'
  | 'dotDotDash'
  | 'dotDotDashHeavy'
  | 'wavy'
  | 'wavyHeavy'
  | 'wavyDbl'
  | 'words';

/** Estilo efetivo de um trecho de texto. */
export interface RunStyle {
  /**
   * Família como autorada no PowerPoint, já resolvida do tema (`+mn-lt` → `Calibri`).
   * A fonte web usada de fato vem de `Project.fonts.substitutions[font]`.
   */
  font: string;
  /** Família para texto do Leste Asiático (`a:ea`), se diferente. */
  fontEa?: string;
  /** Família para scripts complexos (`a:cs`), se diferente. */
  fontCs?: string;
  /**
   * Família de símbolos (`a:sym`), se houver. Fontes de SÍMBOLOS (Wingdings, Webdings,
   * Symbol) gravam caracteres na área de uso privado (U+F020–U+F0FF), que viram "tofu" no
   * Android: o importador troca pelo equivalente Unicode quando há mapeamento (o texto
   * original vai para `ObjectOrigin.raw`) ou marca o objeto para `raster` (`symbolFont`),
   * sempre com aviso `text.symbolFont`. Nunca grava PUA cru em silêncio.
   */
  fontSym?: string;
  /** Classe genérica de fallback (derivada do `pitchFamily`/panose). Padrão `sans-serif`. */
  generic?: GenericFontFamily;
  /** Tamanho em pt (`sz` / 100). Não é escalado por grupos (igual ao PowerPoint). */
  size: Pt;
  bold?: boolean;
  italic?: boolean;
  underline?: UnderlineStyle;
  strike?: 'sng' | 'dbl';
  caps?: 'all' | 'small';
  /** Deslocamento de linha de base em fração do tamanho (0,3 = sobrescrito 30 %). */
  baseline?: Fraction;
  /** Espaçamento entre caracteres em pt (`spc` / 100). */
  spacing?: Pt;
  /** Tamanho mínimo para kerning em pt. */
  kern?: Pt;
  /** Cor sólida resolvida (com alpha). Sempre presente; serve de fallback se `fill` existir. */
  color: Color;
  /**
   * Preenchimento especial do texto (gradiente/imagem/nenhum). Prevalece sobre `color`.
   * Caixa de referência (gradiente e ladrilho): o retângulo de texto da forma (ver `ImageTile`).
   */
  fill?: GradientFill | ImageFill | NoFill;
  /** Contorno do texto (`a:ln` do `rPr`). */
  outline?: Line;
  shadow?: OuterShadow;
  glow?: Glow;
  /** Realce (marca-texto). */
  highlight?: Color;
  /** Idioma, ex. `pt-BR`. */
  lang?: string;
}

/**
 * Hyperlink em um trecho de texto. A APARÊNCIA de link já vem resolvida no estilo do trecho
 * pelo importador (`color` = `hlink` do tema e `underline: 'sng'`, como o PowerPoint desenha;
 * `ahyp:hlinkClr val="tx"` mantém a cor do texto): renderer e editor NÃO aplicam estilo de
 * link por cima. No toque, o trecho com link vence a ação da forma (teste de toque, objects.ts).
 */
export interface TextLink {
  click?: Action[];
  hover?: Action[];
}

/**
 * Trecho de texto. `text` pode conter `\n` (= quebra de linha `a:br`) e `\t`.
 * Nunca contém `\r` nem `\v`.
 */
export interface Run extends RunStyle {
  text: string;
  link?: TextLink;
  /** Campo dinâmico OOXML (`a:fld type=…`), mantido como texto estático. */
  field?: string;
}

/** Espaçamento: percentual da altura de linha (`pct`, 1 = 100 %) ou pontos absolutos. */
export type Spacing = { pct: Fraction } | { pt: Pt };

export type Bullet =
  | { type: 'none' }
  | { type: 'char'; char: string; font?: string; color?: Color; size?: Fraction }
  | { type: 'autoNum'; scheme: string; startAt?: number; font?: string; color?: Color; size?: Fraction };

/** Parada de tabulação (`a:tab`). */
export interface TabStop {
  /** Posição em pt a partir da margem esquerda do parágrafo. */
  pos: Pt;
  align: 'l' | 'ctr' | 'r' | 'dec';
}

export interface Paragraph {
  /** Padrão `l`. */
  align?: 'l' | 'ctr' | 'r' | 'just' | 'dist';
  /** Nível de recuo 0..8. Padrão 0. */
  level?: number;
  /** Margem esquerda em pt (`marL`). */
  marginLeft?: Pt;
  /** Recuo da primeira linha em pt (`indent`, pode ser negativo). */
  indent?: Pt;
  /**
   * Ausente = 100 % (`{ pct: 1 }`, o "simples" do PowerPoint; o render desenha `pct × 1,2` da
   * fonte, `LINE_PCT_FACTOR`). O importador omite o padrão.
   */
  lineSpacing?: Spacing;
  /** Ausente = 0. */
  spaceBefore?: Spacing;
  /** Ausente = 0. */
  spaceAfter?: Spacing;
  bullet?: Bullet;
  rtl?: boolean;
  /**
   * Distância entre tabulações padrão em pt (`defTabSz` resolvido na herança). Padrão 72
   * (o do PowerPoint — NÃO os 8 caracteres do CSS). O renderer converte para `tab-size`.
   */
  tabSize?: Pt;
  /** Paradas de tabulação explícitas (`a:tabLst`), em ordem crescente de `pos`. */
  tabs?: TabStop[];
  runs: Run[];
  /**
   * Estilo do fim de parágrafo (`endParaRPr`). Define a altura de um parágrafo
   * vazio — importante para fidelidade de quebras e posições.
   */
  endStyle?: RunStyle;
}

export type TextVertical = 'horz' | 'vert' | 'vert270' | 'wordArtVert' | 'eaVert' | 'mongolianVert' | 'wordArtVertRtl';

/** Corpo de texto de uma forma (`p:txBody`). */
export interface TextBody {
  /** Margens internas em pt (`lIns`/`tIns`/`rIns`/`bIns`). */
  insets: Insets;
  /** Âncora vertical. */
  anchor: 't' | 'ctr' | 'b' | 'just' | 'dist';
  /** `anchorCtr`: centraliza horizontalmente o bloco de texto. */
  anchorCenter?: boolean;
  /** `wrap="square"` = true; `wrap="none"` = false. */
  wrap: boolean;
  /**
   * `none` (noAutofit), `shape` (spAutoFit: a forma cresce — a altura gravada foi
   * calculada pelo PowerPoint), `normal` (normAutofit: o texto encolhe).
   */
  autofit: 'none' | 'shape' | 'normal';
  /** normAutofit: escala de fonte (1 = 100 %). */
  fontScale?: Fraction;
  /** normAutofit: redução de espaçamento de linha (0..1). */
  lineSpaceReduction?: Fraction;
  vert?: TextVertical;
  /** Rotação extra do texto (`bodyPr rot`), graus. */
  rot?: Deg;
  upright?: boolean;
  /** Câmera 3D do texto (`bodyPr/a:scene3d`). Extrusão de texto (`sp3d`) não tem campo (ver `Effects`). */
  scene3d?: Scene3D;
  columns?: { count: number; spacing: Pt };
  paragraphs: Paragraph[];
  /**
   * Papel do texto detectado pelo importador (heurística/perfil):
   * `dialogue` (fala), `speaker` (nome de quem fala), `data` (texto-dado invisível,
   * normalmente convertido em variável), `ui` (botões/HUD).
   */
  role?: 'dialogue' | 'speaker' | 'data' | 'ui';
  /**
   * Depois da F8 (PE32): este texto (de um objeto de cena — documento, cartaz, quadro) segue o TAMANHO DO TEXTO do
   * jogador (`PlayerPrefs.textScale`) como a fala: com escala ≠ 1 o render aumenta a letra e REAJUSTA (encolhe até
   * caber no retângulo de texto, sem transbordar). Só texto horizontal. Ausente/false = tamanho fixo (como antes).
   */
  readingScale?: boolean;
}
