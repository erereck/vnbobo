/**
 * **Marcar Áreas para Manter / Remover** (M1): os traços do usuário viram um mapa por pixel (0 = sem marca, 1 =
 * manter, 2 = remover) que a sugestão respeita (as marcas vencem). PURO.
 *
 * Um traço é uma linha (pontos em PIXELS da imagem) com a largura do pincel; o mais novo vence onde dois se cruzam
 * (como no PowerPoint). Clique sem arrastar = um ponto (um disco).
 */

export type MarkKind = 'keep' | 'remove';

export const MARK_NONE = 0;
export const MARK_KEEP = 1;
export const MARK_REMOVE = 2;

export interface Stroke {
  readonly kind: MarkKind;
  /** Pontos em pixels da imagem (x para a direita, y para baixo). */
  readonly points: readonly { readonly x: number; readonly y: number }[];
  /** Raio do pincel em pixels da imagem. */
  readonly radius: number;
}

/** Raio padrão do pincel: ~0,6 % do maior lado (no mínimo 2 px) — fino o bastante para passar entre dois objetos. */
export function defaultBrushRadius(w: number, h: number): number {
  return Math.max(2, Math.round(Math.max(w, h) * 0.006));
}

/** Desenha um segmento (cápsula de raio `r`) no mapa. */
function stampSegment(
  out: Uint8Array,
  w: number,
  h: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  v: number,
): void {
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r));
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + t * dx - px;
      const ey = ay + t * dy - py;
      if (ex * ex + ey * ey <= r2) out[y * w + x] = v;
    }
  }
}

/** Mapa de marcas (`null` = nenhum traço). */
export function rasterizeStrokes(strokes: readonly Stroke[], w: number, h: number): Uint8Array | null {
  if (!strokes.length) return null;
  const out = new Uint8Array(w * h);
  for (const s of strokes) {
    const v = s.kind === 'keep' ? MARK_KEEP : MARK_REMOVE;
    const r = Math.max(0.5, s.radius);
    const pts = s.points;
    if (!pts.length) continue;
    const first = pts[0] as { x: number; y: number };
    if (pts.length === 1) stampSegment(out, w, h, first.x, first.y, first.x, first.y, r, v);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1] as { x: number; y: number };
      const b = pts[i] as { x: number; y: number };
      stampSegment(out, w, h, a.x, a.y, b.x, b.y, r, v);
    }
  }
  return out;
}
