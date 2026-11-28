/** `Geometry` do formato (preset ou forma livre) → caminhos SVG na caixa. */
import { isPresetGeometry, type Geometry } from '@vnbobo/format';
import { commandsToSvgPath } from './path.ts';
import { resolvePreset } from './presets.ts';
import type { ResolvedGeometry } from './types.ts';

/**
 * Resolve qualquer geometria do formato para caminhos SVG na caixa `w × h` (pt).
 * Preset desconhecido → lança `UnknownPresetError` (o renderer cai para retângulo e o
 * importador já terá avisado com `geometry.unknownPreset`).
 *
 * Forma livre: cada caminho é escalado do seu espaço (`w × h` do caminho) para a caixa;
 * `textRect` (frações) vira pt; ausente = caixa inteira. Retângulos de texto invertidos
 * (`r < l`) são normalizados (largura/altura nunca negativas).
 */
export function resolveGeometry(geometry: Geometry, w: number, h: number): ResolvedGeometry {
  if (isPresetGeometry(geometry)) return resolvePreset(geometry.preset, w, h, geometry.adjust);
  const { paths, textRect: tr } = geometry.custom;
  let textRect = { x: 0, y: 0, w, h };
  if (tr) {
    // Bordas em pt primeiro, depois a diferença (evita o ruído de (0,8 − 0,2)·300).
    const [l, r] = [tr.l * w, tr.r * w];
    const [t, b] = [tr.t * h, tr.b * h];
    textRect = { x: Math.min(l, r), y: Math.min(t, b), w: Math.abs(r - l), h: Math.abs(b - t) };
  }
  return {
    paths: paths.map((p) => ({
      d: commandsToSvgPath(p.commands, p.w, p.h, w, h),
      fill: p.fill ?? 'norm',
      stroke: p.stroke ?? true,
    })),
    textRect,
  };
}
