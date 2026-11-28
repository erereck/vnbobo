/**
 * Geometria de formas: preset OOXML + ajustes, ou caminho personalizado.
 *
 * As definições dos presets (fórmulas do ECMA-376 `presetShapeDefinitions.xml`) são
 * portadas UMA vez no pacote `@vnbobo/geometry`, usado por importador, renderer e editor.
 * O formato guarda só o nome e os valores de ajuste — exatamente como o PowerPoint.
 */
import type { Fraction } from './common.ts';

/** Nome OOXML `ST_ShapeType`, ex. `rect`, `roundRect`, `notchedRightArrow`. */
export type ShapePreset = string;

export interface PresetGeometry {
  preset: ShapePreset;
  /**
   * Valores de `avLst` nas unidades OOXML do preset (ex. `{ "adj": 16667 }` para
   * `roundRect` = 16,667 % do menor lado). Ausente = padrões do preset.
   */
  adjust?: Record<string, number>;
}

/**
 * Comando de caminho, compacto (tupla). Coordenadas no espaço próprio do caminho
 * (`CustomPath.w` × `CustomPath.h`), já com fórmulas/guias avaliadas no import.
 *
 * - `['M', x, y]` moveTo
 * - `['L', x, y]` lineTo
 * - `['C', x1, y1, x2, y2, x, y]` cubicBezTo
 * - `['Q', x1, y1, x, y]` quadBezTo
 * - `['A', wR, hR, stAng, swAng]` arcTo OOXML (raios no espaço do caminho, ângulos em graus,
 *   relativo ao ponto atual — NÃO é o arco do SVG; `@vnbobo/geometry` converte)
 * - `['Z']` close
 */
export type PathCommand =
  | ['M', number, number]
  | ['L', number, number]
  | ['C', number, number, number, number, number, number]
  | ['Q', number, number, number, number]
  | ['A', number, number, number, number]
  | ['Z'];

/**
 * Caminho de forma livre. `w`/`h` > 0 SEMPRE (o validador exige): o importador grava o
 * `path@w/h` do OOXML (EMU); quando o OOXML não traz (ou traz 0), grava o tamanho da caixa
 * do objeto em EMU — os comandos continuam no mesmo espaço. O renderer escala
 * (caixa.w / w, caixa.h / h).
 */
export interface CustomPath {
  /** Largura do espaço de coordenadas do caminho (> 0). */
  w: number;
  /** Altura do espaço de coordenadas do caminho (> 0). */
  h: number;
  /** Modo de preenchimento OOXML. Padrão `norm`. `none` = só contorno. */
  fill?: 'norm' | 'none' | 'lighten' | 'lightenLess' | 'darken' | 'darkenLess';
  /** Desenhar contorno neste caminho. Padrão true. */
  stroke?: boolean;
  commands: PathCommand[];
}

export interface CustomGeometry {
  custom: {
    paths: CustomPath[];
    /**
     * Retângulo de texto em frações da caixa da forma (posições absolutas:
     * l/t = início, r/b = fim). Ausente = caixa inteira.
     */
    textRect?: { l: Fraction; t: Fraction; r: Fraction; b: Fraction };
  };
}

export type Geometry = PresetGeometry | CustomGeometry;

export function isPresetGeometry(g: Geometry): g is PresetGeometry {
  return 'preset' in g;
}
