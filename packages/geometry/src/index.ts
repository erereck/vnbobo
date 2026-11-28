/**
 * @vnbobo/geometry — geometria das formas OOXML → caminhos SVG.
 *
 * Usado por: renderer (desenhar), importador (avaliar `custGeom` com guias), editor (alças).
 * Puro (sem DOM/Node). Contrato completo: CONTRACT.md.
 *
 * Convenção: todas as saídas estão no espaço da CAIXA DA FORMA em pt (0..w × 0..h),
 * antes de rotação/espelhamento (que o renderer aplica no contêiner).
 *
 * Módulos: `formula.ts` (motor de fórmulas), `path.ts` (comandos → SVG, `arcTo` OOXML),
 * `presets.ts` + `presets.data.ts` (os 187 presets do ECMA-376, gerados por
 * `scripts/gen-presets.ts`), `custom.ts` (`custGeom` → formato), `resolve.ts`.
 */
export type {
  OoxmlCustomGeometrySource,
  OoxmlGuide,
  OoxmlPathCommandSource,
  OoxmlPathSource,
  OoxmlPoint,
  PathFillMode,
  ResolvedGeometry,
  ResolvedPath,
} from './types.ts';
export { GeometryFormulaError, UnknownPresetError } from './errors.ts';
export { resolveGeometry } from './resolve.ts';
export { hasPreset, listPresets, presetDefaults } from './presets.ts';
export { commandsToSvgPath } from './path.ts';
export { evaluateGuides } from './formula.ts';
export { evaluateCustomGeometry } from './custom.ts';

/**
 * Presets encontrados nos 3 jogos (censo da análise + relatório de viabilidade).
 * Critério de pronto da F0: todos estes renderizam igual ao PowerPoint.
 */
export const GAME_PRESETS = [
  'rect',
  'roundRect',
  'triangle',
  'notchedRightArrow',
  'round2SameRect',
  'ellipse',
  'rightArrow',
  'pentagon',
  'chevron',
  'trapezoid',
  'foldedCorner',
  'line',
  'wedgeRoundRectCallout',
  'cube',
  'mathMultiply',
  'snip2SameRect',
  'plus',
  'verticalScroll',
  'horizontalScroll',
  'wedgeEllipseCallout',
  'noSmoking',
  'mathPlus',
  'donut',
  'bentConnector2',
  'parallelogram',
] as const;
