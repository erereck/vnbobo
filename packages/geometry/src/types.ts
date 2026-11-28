/**
 * Tipos do pacote (públicos, reexportados por `index.ts`, e internos dos dados de presets).
 *
 * Convenção: saídas no espaço da CAIXA DA FORMA em pt (0..w × 0..h), antes de
 * rotação/espelhamento (que o renderer aplica no contêiner).
 */
import type { CustomPath, Rect } from '@vnbobo/format';

export type PathFillMode = NonNullable<CustomPath['fill']>;

/** Um subcaminho pronto para SVG. */
export interface ResolvedPath {
  /** Dados de caminho SVG (`M`, `L`, `C`, `Q`, `A`, `Z`), coordenadas em pt da caixa. */
  d: string;
  /** Modo de preenchimento OOXML (`none` = não preencher este subcaminho). */
  fill: PathFillMode;
  /** Desenhar contorno neste subcaminho. */
  stroke: boolean;
}

export interface ResolvedGeometry {
  paths: ResolvedPath[];
  /** Retângulo de texto (pt, na caixa da forma). */
  textRect: Rect;
}

// ---------------------------------------------------------------------------
// Fontes OOXML (fórmulas ainda em texto) — entrada do importador
// ---------------------------------------------------------------------------

/** Guia OOXML: `<a:gd name="x1" fmla="(mul-div) w adj 100000"/>` (operador "*" seguido de "/"). */
export interface OoxmlGuide {
  name: string;
  fmla: string;
}

/** Ponto com coordenadas em texto OOXML (número literal ou nome de guia). */
export interface OoxmlPoint {
  x: string;
  y: string;
}

export type OoxmlPathCommandSource =
  | { c: 'moveTo'; pt: OoxmlPoint }
  | { c: 'lnTo'; pt: OoxmlPoint }
  | { c: 'cubicBezTo'; pts: [OoxmlPoint, OoxmlPoint, OoxmlPoint] }
  | { c: 'quadBezTo'; pts: [OoxmlPoint, OoxmlPoint] }
  | { c: 'arcTo'; wR: string; hR: string; stAng: string; swAng: string }
  | { c: 'close' };

export interface OoxmlPathSource {
  /** `w`/`h` do `a:path` (EMU); ausente = tamanho da forma. */
  w?: number;
  h?: number;
  fill?: PathFillMode;
  stroke?: boolean;
  extrusionOk?: boolean;
  commands: OoxmlPathCommandSource[];
}

/** `a:custGeom` como extraído do XML pelo importador (fórmulas ainda em texto). */
export interface OoxmlCustomGeometrySource {
  avLst: OoxmlGuide[];
  gdLst: OoxmlGuide[];
  /** `a:rect` (nomes de guia ou números). */
  rect?: { l: string; t: string; r: string; b: string };
  paths: OoxmlPathSource[];
}

// ---------------------------------------------------------------------------
// Dados gerados dos presets (`presets.data.ts`)
// ---------------------------------------------------------------------------

/** Valor de coordenada num preset: nome de guia (texto) ou literal numérico. */
export type PresetValue = string | number;

/**
 * Comando de caminho de preset, como no XML (ainda não avaliado):
 * `['M', x, y]`, `['L', x, y]`, `['C', x1, y1, x2, y2, x, y]`, `['Q', x1, y1, x, y]`,
 * `['A', wR, hR, stAng, swAng]` (ângulos em 1/60 000 de grau, como no XML), `['Z']`.
 */
export type PresetCommand =
  | readonly ['M', PresetValue, PresetValue]
  | readonly ['L', PresetValue, PresetValue]
  | readonly ['C', PresetValue, PresetValue, PresetValue, PresetValue, PresetValue, PresetValue]
  | readonly ['Q', PresetValue, PresetValue, PresetValue, PresetValue]
  | readonly ['A', PresetValue, PresetValue, PresetValue, PresetValue]
  | readonly ['Z'];

export interface PresetPathDefinition {
  /** `path@w` (espaço próprio do caminho); ausente = caixa da forma. */
  readonly w?: number;
  readonly h?: number;
  /** Ausente = `norm`. */
  readonly fill?: Exclude<PathFillMode, 'norm'>;
  /** Só presente quando `false` (padrão: contorno desenhado). */
  readonly stroke?: false;
  readonly cmds: readonly PresetCommand[];
}

/** Definição de um preset do ECMA-376 (`presetShapeDefinitions.xml`), compacta. */
export interface PresetDefinition {
  /** `avLst`: `[nome, fórmula]` — valores padrão dos ajustes (sempre `val N`). */
  readonly av: readonly (readonly [string, string])[];
  /** `gdLst`: `[nome, fórmula]`, avaliadas em ordem. */
  readonly gd: readonly (readonly [string, string])[];
  /** `rect` (retângulo de texto): `[l, t, r, b]`. Ausente = caixa inteira. */
  readonly rect?: readonly [PresetValue, PresetValue, PresetValue, PresetValue];
  readonly paths: readonly PresetPathDefinition[];
}
