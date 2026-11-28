/**
 * Matemática de transformação 2D (convenção normativa de `types/objects.ts`).
 *
 * Matriz afim `[a, b, c, d, e, f]` (mesma ordem do CSS `matrix()` e do SVG):
 *   x' = a·x + c·y + e
 *   y' = b·x + d·y + f
 * Eixo Y para baixo; rotação positiva = horária na tela.
 */
import type { Point, Rect } from './types/common.ts';

export type Matrix2D = readonly [number, number, number, number, number, number];

export const IDENTITY: Matrix2D = [1, 0, 0, 1, 0, 0];

/** Produto `m1 · m2` (aplica `m2` primeiro). */
export function multiply(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

export function translate(tx: number, ty: number): Matrix2D {
  return [1, 0, 0, 1, tx, ty];
}

export function scale(sx: number, sy: number): Matrix2D {
  return [sx, 0, 0, sy, 0, 0];
}

/** Rotação horária (na tela) em graus. */
export function rotate(deg: number): Matrix2D {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
}

export function applyToPoint(m: Matrix2D, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

export function determinant(m: Matrix2D): number {
  return m[0] * m[3] - m[1] * m[2];
}

/** Inversa (lança se singular). */
export function invert(m: Matrix2D): Matrix2D {
  const det = determinant(m);
  if (Math.abs(det) < 1e-12) throw new Error('Matriz singular');
  const [a, b, c, d, e, f] = m;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** Espelhada (determinante negativo): o renderer contra-espelha o TEXTO neste caso. */
export function isMirrored(m: Matrix2D): boolean {
  return determinant(m) < 0;
}

/** Caixa + transformação de um objeto (subconjunto de `ObjectBase`). */
export interface Placement {
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
}

/**
 * Matriz local: pontos da caixa do objeto (0..w × 0..h) → referencial do pai.
 *   M = T(x + w/2, y + h/2) · R(rot) · S(±1, ±1) · T(-w/2, -h/2)
 */
export function objectMatrix(o: Placement): Matrix2D {
  const cx = o.w / 2;
  const cy = o.h / 2;
  let m = translate(o.x + cx, o.y + cy);
  if (o.rot) m = multiply(m, rotate(o.rot));
  if (o.flipH || o.flipV) m = multiply(m, scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1));
  return multiply(m, translate(-cx, -cy));
}

/** Matriz no slide de um objeto dada a cadeia `[ancestral do topo, …, objeto]`. */
export function worldMatrix(chain: readonly Placement[]): Matrix2D {
  let m = IDENTITY;
  for (const p of chain) m = multiply(m, objectMatrix(p));
  return m;
}

/** Caixa alinhada aos eixos (no referencial de `m`) que contém o retângulo 0..w × 0..h transformado. */
export function transformedBounds(m: Matrix2D, w: number, h: number): Rect {
  const pts = [
    applyToPoint(m, { x: 0, y: 0 }),
    applyToPoint(m, { x: w, y: 0 }),
    applyToPoint(m, { x: 0, y: h }),
    applyToPoint(m, { x: w, y: h }),
  ];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Caixa no slide do último objeto da cadeia. */
export function worldBounds(chain: readonly Placement[]): Rect {
  const last = chain[chain.length - 1];
  if (!last) return { x: 0, y: 0, w: 0, h: 0 };
  return transformedBounds(worldMatrix(chain), last.w, last.h);
}

/** Interseção de retângulos alinhados (colisão AABB, usada por módulos). */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
