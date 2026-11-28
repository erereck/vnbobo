/**
 * **Cortar para Proporção** (M1; Formato da Imagem › Cortar ▾ › Proporção no PowerPoint): 1:1, 4:3, 16:9, 9:16 e
 * as viradas. PURO — devolve o `crop` e a caixa para o comando `picture.crop` que já existe (`doc/commands/canvas.ts`,
 * E05), numa entrada de desfazer.
 *
 * Como o PowerPoint: o MAIOR pedaço com a proporção pedida que cabe na imagem INTEIRA, centrado no meio do pedaço
 * visível hoje (preso para não sair da imagem), na MESMA escala (pt por pixel da imagem): a caixa encolhe ou cresce
 * para o pedaço novo. A proporção é a da CAIXA no slide (pt), não a dos pixels — uma imagem esticada também fica
 * 1:1 na tela.
 */
import type { Insets, Placement } from '@vnbobo/format';
import { cropOfRegion, fullFrame, NO_CROP } from '../canvas/crop.ts';
import { regionPlacement } from '../canvas/transform.ts';

export interface CropRatio {
  readonly id: string;
  /** Rótulo da interface ("1:1"). */
  readonly label: string;
  /** Largura ÷ altura. */
  readonly value: number;
}

export const CROP_RATIOS: readonly CropRatio[] = Object.freeze([
  { id: '1x1', label: '1:1', value: 1 },
  { id: '4x3', label: '4:3', value: 4 / 3 },
  { id: '3x4', label: '3:4', value: 3 / 4 },
  { id: '16x9', label: '16:9', value: 16 / 9 },
  { id: '9x16', label: '9:16', value: 9 / 16 },
]);

export interface RatioCrop {
  readonly crop: Insets;
  /** Caixa nova (referencial do pai) — o pedaço visível. */
  readonly box: Placement;
}

/**
 * Corte e caixa para a proporção `ratio` (largura ÷ altura) de uma imagem com a caixa `o` e o corte `crop` de hoje.
 * `null` = já está nessa proporção, com o maior pedaço possível (nada a mudar).
 */
export function cropToRatio(o: Placement, crop: Insets | undefined, ratio: number): RatioCrop | null {
  if (!(ratio > 0) || !(o.w > 0) || !(o.h > 0)) return null;
  const c = crop ?? NO_CROP;
  const f = fullFrame(o, c);
  // o maior retângulo com a proporção dentro da imagem inteira
  let rw = f.w;
  let rh = rw / ratio;
  if (rh > f.h) {
    rh = f.h;
    rw = rh * ratio;
  }
  // centrado no meio do pedaço visível de hoje, preso dentro da imagem
  const cx = Math.max(f.x + rw / 2, Math.min(f.x + f.w - rw / 2, o.w / 2));
  const cy = Math.max(f.y + rh / 2, Math.min(f.y + f.h - rh / 2, o.h / 2));
  const region = { x0: cx - rw / 2, y0: cy - rh / 2, x1: cx + rw / 2, y1: cy + rh / 2 };
  const next = cropOfRegion(f, region);
  const eps = 1e-6;
  const same =
    Math.abs(next.l - c.l) < eps &&
    Math.abs(next.r - c.r) < eps &&
    Math.abs(next.t - c.t) < eps &&
    Math.abs(next.b - c.b) < eps;
  if (same) return null;
  return { crop: next, box: regionPlacement(o, region) };
}
