/**
 * Contas do modo CORTAR (Formato da Imagem › Cortar; puro). No formato a caixa do objeto
 * (`x/y/w/h`) é o pedaço VISÍVEL e `image.crop` diz quanto da imagem original ficou de fora de
 * cada lado, em frações do tamanho da imagem (FORMATO §6.1; negativo = sobra em volta). Tudo no
 * referencial LOCAL do objeto (caixa `0..w × 0..h`, antes do espelho — o mesmo do render).
 *
 * - Puxar uma alça de corte move aquele lado da CAIXA; a imagem inteira fica parada (o "quadro"
 *   `fullFrame`), então o corte daquele lado muda e a caixa também.
 * - Arrastar dentro da imagem move a IMAGEM sob a caixa (a caixa fica; l/r e t/b trocam juntos).
 */
import type { Insets, Placement, Point, Rect } from '@vnbobo/format';
import { HANDLE_POS, regionPlacement, type HandleId } from './transform.ts';

/** Menor pedaço visível (pt) ao cortar. */
export const CROP_MIN_PT = 1;

export const NO_CROP: Insets = Object.freeze({ l: 0, t: 0, r: 0, b: 0 });

/** Retângulo (local) da imagem INTEIRA para a caixa `w × h` com o corte `c`. */
export function fullFrame(o: Pick<Placement, 'w' | 'h'>, c: Insets): Rect {
  const fw = 1 - c.l - c.r;
  const fh = 1 - c.t - c.b;
  const W = fw > 1e-9 ? o.w / fw : o.w;
  const H = fh > 1e-9 ? o.h / fh : o.h;
  return { x: -c.l * W, y: -c.t * H, w: W, h: H };
}

/** Corte de uma região `[x0,x1] × [y0,y1]` (local) dentro do quadro `f`. */
export function cropOfRegion(f: Rect, r: { x0: number; y0: number; x1: number; y1: number }): Insets {
  return {
    l: f.w > 0 ? (r.x0 - f.x) / f.w : 0,
    r: f.w > 0 ? (f.x + f.w - r.x1) / f.w : 0,
    t: f.h > 0 ? (r.y0 - f.y) / f.h : 0,
    b: f.h > 0 ? (f.y + f.h - r.y1) / f.h : 0,
  };
}

/**
 * Puxar a alça de corte `handle` até `q` (local): o lado da caixa vai até o mouse (no mínimo
 * `CROP_MIN_PT` do lado oposto); devolve o corte e a caixa nova (referencial do pai).
 */
export function cropByHandle(o: Placement, c: Insets, handle: HandleId, q: Point): { crop: Insets; box: Placement } {
  const f = fullFrame(o, c);
  const [hx, hy] = HANDLE_POS[handle];
  let x0 = 0;
  let x1 = o.w;
  let y0 = 0;
  let y1 = o.h;
  if (hx === 0) x0 = Math.min(q.x, x1 - CROP_MIN_PT);
  if (hx === 1) x1 = Math.max(q.x, x0 + CROP_MIN_PT);
  if (hy === 0) y0 = Math.min(q.y, y1 - CROP_MIN_PT);
  if (hy === 1) y1 = Math.max(q.y, y0 + CROP_MIN_PT);
  const region = { x0, y0, x1, y1 };
  return { crop: cropOfRegion(f, region), box: regionPlacement(o, region) };
}

/** Arrastar a imagem por `d` (local) sob a caixa parada. */
export function cropByPan(o: Pick<Placement, 'w' | 'h'>, c: Insets, d: Point): Insets {
  const f = fullFrame(o, c);
  const dx = f.w > 0 ? d.x / f.w : 0;
  const dy = f.h > 0 ? d.y / f.h : 0;
  return { l: c.l - dx, r: c.r + dx, t: c.t - dy, b: c.b + dy };
}
