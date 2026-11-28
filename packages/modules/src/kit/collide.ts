/**
 * Colisão por CAIXA alinhada aos eixos (AABB), em pt do palco — a mesma regra do `InCollision` e do
 * `CursorOnShape` do VBA (caixa, sem rotação nem forma livre; DECISOES #19: mesma finalidade). Puro:
 * recebe `Rect` (use `obj.bounds()`), para a simulação rodar sem objetos.
 */
import type { Rect } from '@vnbobo/format';

export interface Point {
  x: number;
  y: number;
}

/** Sobreposição estrita (bordas encostadas NÃO colidem — igual ao `ctx.overlaps`). */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Ponto dentro da caixa (bordas incluídas — igual ao `input.tapped`). */
export function contains(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/** Índice da 1ª caixa que contém o ponto, ou -1. */
export function indexContaining(rects: readonly Rect[], p: Point): number {
  return rects.findIndex((r) => contains(r, p));
}

/** Caixa encolhida (`d` > 0) ou aumentada (`d` < 0) dos dois lados; nunca negativa. */
export function inset(r: Rect, dx: number, dy: number = dx): Rect {
  const w = Math.max(0, r.w - 2 * dx);
  const h = Math.max(0, r.h - 2 * dy);
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

/** Caixa de colisão menor que o desenho (fração do tamanho, centrada) — o `Coll` do Bird. */
export function hitbox(r: Rect, fraction: number): Rect {
  const f = Math.max(0, Math.min(1, fraction));
  return inset(r, (r.w * (1 - f)) / 2, (r.h * (1 - f)) / 2);
}

export function center(r: Rect): Point {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/** Caixa centrada num ponto. */
export function centeredAt(p: Point, w: number, h: number): Rect {
  return { x: p.x - w / 2, y: p.y - h / 2, w, h };
}

/** A caixa saiu do palco (com folga `margin`)? `side` limita a um lado. */
export function offstage(
  r: Rect,
  stage: { w: number; h: number },
  margin = 0,
  side?: 'left' | 'right' | 'top' | 'bottom',
): boolean {
  const left = r.x + r.w < -margin;
  const right = r.x > stage.w + margin;
  const top = r.y + r.h < -margin;
  const bottom = r.y > stage.h + margin;
  if (side === 'left') return left;
  if (side === 'right') return right;
  if (side === 'top') return top;
  if (side === 'bottom') return bottom;
  return left || right || top || bottom;
}

/** Limita `v` a [min, max]. */
export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
