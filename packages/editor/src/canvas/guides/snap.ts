/**
 * GUIAS INTELIGENTES (dono: E06 — docs/EDITOR.md §3.4) — as linhas vermelhas tracejadas do PowerPoint
 * que aparecem ao arrastar: a borda ou o centro do objeto encaixa na borda/centro do SLIDE, dos
 * OUTROS objetos e das guias fixas (Exibir › Guias), e o objeto encaixa no ESPAÇAMENTO IGUAL (o
 * mesmo vão entre ele e os vizinhos, ou o vão que já existe entre dois objetos da fila).
 *
 * PURO (sem DOM): a ferramenta Selecionar do E05 pergunta a cada movimento (`SNAP.snapMove` ao
 * arrastar, `SNAP.snapPoint` na alça de redimensionar; Alt = sem encaixe), corrige o deslocamento e
 * põe as guias no gesto (`gesture.guides`), que a camada `layers/guides.tsx` desenha. O limiar vem
 * em pt (`SNAP_THRESHOLD_PX` = 6 px de TELA ÷ escala): perto na tela, em qualquer zoom.
 *
 * ATIVAÇÃO (CONTRACT do editor, E06 › Pedidos): o palco recolhe `src/canvas/snap*.ts` (`collectSnaps`,
 * glob ANSIOSO de `api.ts`), mas a ferramenta Selecionar chama `collectSnaps()` no CARREGAMENTO do
 * módulo (`const SNAPS = collectSnaps()`), e o `api.ts` importa as camadas — que importam a
 * Selecionar — ANTES do glob dos encaixes: com qualquer `snap*.ts` presente, quem importa o `api.ts`
 * primeiro (o palco, `canvas.commands.ts`, testes do E05) cai em "Cannot access … before
 * initialization" (medido). Por isso o encaixe mora AQUI até a Selecionar ler os encaixes na 1ª vez
 * que precisa; então `src/canvas/snap.ts` = `export { SNAP } from './guides/snap.ts';` liga tudo.
 *
 * Referências: caixas ALINHADAS (no slide) das caixas giradas dos objetos visíveis que não estão
 * sendo movidos — os de topo, e os IRMÃOS de um filho de grupo que está sendo movido (o grupo dele
 * não serve: a caixa do grupo vai mudar junto); objetos ocultos não contam.
 */
import {
  IDENTITY,
  multiply,
  objectMatrix,
  transformedBounds,
  type Matrix2D,
  type ObjectId,
  type Point,
  type Rect,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import type { CanvasSnapDef, SnapMoveContext, SnapPointContext } from '../api.ts';
import type { SnapGuide } from '../gesture.ts';
import { activeFixedGuides, type FixedGuides } from './fixed.ts';

/** Caixa de referência (pt do slide). */
export interface SnapBox extends Rect {
  id: ObjectId;
}

/** Uma linha onde dá para encaixar (x de uma vertical ou y de uma horizontal). */
export interface SnapLine {
  v: number;
  kind: 'edge' | 'center';
  /** Caixa dona da linha (`null` = o slide; `guide` = guia fixa). */
  box: Rect | null;
  guide?: boolean;
}

/** Distância abaixo da qual duas linhas "coincidem" (para desenhar as guias). */
const SAME_PT = 0.01;

const cache = new WeakMap<Slide, { key: string; boxes: SnapBox[] }>();

/**
 * Caixas de referência de um slide para um conjunto em movimento: os objetos visíveis que não se
 * movem; dentro do GRUPO de um objeto em movimento, os irmãos dele (o grupo não). Memoizado por
 * slide + conjunto (o gesto pergunta a cada movimento do mouse).
 */
export function referenceBoxes(slide: Slide, moving: ReadonlySet<ObjectId>): SnapBox[] {
  const key = [...moving].sort().join('|');
  const hit = cache.get(slide);
  if (hit && hit.key === key) return hit.boxes;
  // grupos que contêm algo em movimento (a caixa deles muda junto: entram os filhos, não eles)
  const holders = new Set<ObjectId>();
  const scan = (list: readonly SceneObject[], path: readonly ObjectId[]): void => {
    for (const o of list) {
      if (moving.has(o.id)) for (const g of path) holders.add(g);
      if (o.kind === 'group') scan(o.children, [...path, o.id]);
    }
  };
  scan(slide.objects, []);
  const boxes: SnapBox[] = [];
  const visit = (list: readonly SceneObject[], parent: Matrix2D): void => {
    for (const o of list) {
      if (o.hidden || moving.has(o.id)) continue;
      const world = multiply(parent, objectMatrix(o));
      if (o.kind === 'group' && holders.has(o.id)) {
        visit(o.children, world);
        continue;
      }
      boxes.push({ id: o.id, ...transformedBounds(world, o.w, o.h) });
    }
  };
  visit(slide.objects, IDENTITY);
  cache.set(slide, { key, boxes });
  return boxes;
}

/** Linhas de encaixe num eixo: slide (bordas e centro), caixas de referência e guias fixas. */
export function snapLines(
  axis: 'x' | 'y',
  stage: { w: number; h: number },
  boxes: readonly Rect[],
  guides: FixedGuides | null,
): SnapLine[] {
  const size = axis === 'x' ? stage.w : stage.h;
  const out: SnapLine[] = [
    { v: 0, kind: 'edge', box: null },
    { v: size / 2, kind: 'center', box: null },
    { v: size, kind: 'edge', box: null },
  ];
  for (const b of boxes) {
    const a = axis === 'x' ? b.x : b.y;
    const s = axis === 'x' ? b.w : b.h;
    out.push(
      { v: a, kind: 'edge', box: b },
      { v: a + s / 2, kind: 'center', box: b },
      { v: a + s, kind: 'edge', box: b },
    );
  }
  for (const g of (axis === 'x' ? guides?.v : guides?.h) ?? [])
    out.push({ v: g, kind: 'edge', box: null, guide: true });
  return out;
}

/** Linhas do objeto em movimento num eixo (borda inicial, centro, borda final). */
function movingLines(b: Rect, axis: 'x' | 'y'): { v: number; kind: 'edge' | 'center' }[] {
  const a = axis === 'x' ? b.x : b.y;
  const s = axis === 'x' ? b.w : b.h;
  return [
    { v: a, kind: 'edge' },
    { v: a + s / 2, kind: 'center' },
    { v: a + s, kind: 'edge' },
  ];
}

/** Melhor correção (`ref − linha do objeto`) dentro do limiar; empate: borda com borda. */
function bestShift(
  mine: readonly { v: number; kind: 'edge' | 'center' }[],
  refs: readonly SnapLine[],
  threshold: number,
): number | null {
  let best: { d: number; score: number } | null = null;
  for (const m of mine) {
    for (const r of refs) {
      const d = r.v - m.v;
      const ad = Math.abs(d);
      if (ad > threshold + 1e-9) continue;
      // o "mais perto" vence; empate (1e-6): borda×borda antes de centro
      const score = ad + (m.kind === 'edge' && r.kind === 'edge' ? 0 : 1e-6);
      if (!best || score < best.score) best = { d, score };
    }
  }
  return best ? best.d : null;
}

const overlaps = (a0: number, a1: number, b0: number, b1: number): boolean => a0 < b1 - 1e-9 && b0 < a1 - 1e-9;

/** Candidato de ESPAÇAMENTO IGUAL num eixo: deslocamento + as guias dos vãos iguais. */
interface SpacingHit {
  d: number;
  guides: SnapGuide[];
}

/**
 * Espaçamento igual no eixo `axis` para a caixa `b` (os vizinhos são as caixas que cruzam a faixa
 * dela no OUTRO eixo): (1) no meio entre o vizinho de antes e o de depois; (2) com o mesmo vão que
 * já existe entre dois vizinhos seguidos da fila, depois do último ou antes do primeiro.
 */
export function spacingShift(b: Rect, boxes: readonly Rect[], axis: 'x' | 'y', threshold: number): SpacingHit | null {
  const pos = (r: Rect): number => (axis === 'x' ? r.x : r.y);
  const len = (r: Rect): number => (axis === 'x' ? r.w : r.h);
  const cross0 = (r: Rect): number => (axis === 'x' ? r.y : r.x);
  const crossLen = (r: Rect): number => (axis === 'x' ? r.h : r.w);
  const row = boxes
    .filter((r) => overlaps(cross0(r), cross0(r) + crossLen(r), cross0(b), cross0(b) + crossLen(b)))
    .sort((p, q) => pos(p) - pos(q));
  const before = row.filter((r) => pos(r) + len(r) <= pos(b) + threshold);
  const after = row.filter((r) => pos(r) >= pos(b) + len(b) - threshold);
  const candidates: { at: number; pairs: [Rect, Rect][] }[] = [];
  const near = before[before.length - 1];
  const next = after[0];
  // (1) no meio
  if (near && next && pos(next) - (pos(near) + len(near)) >= len(b)) {
    const at = (pos(near) + len(near) + pos(next) - len(b)) / 2;
    candidates.push({ at, pairs: [] });
  }
  // (2) o vão que já existe entre dois vizinhos seguidos (antes ou depois)
  for (let i = before.length - 1; i > 0; i--) {
    const p = before[i] as Rect;
    const q = before[i - 1] as Rect;
    const gap = pos(p) - (pos(q) + len(q));
    if (gap <= 0) continue;
    candidates.push({ at: pos(p) + len(p) + gap, pairs: [[q, p]] });
    break;
  }
  for (let i = 0; i + 1 < after.length; i++) {
    const p = after[i] as Rect;
    const q = after[i + 1] as Rect;
    const gap = pos(q) - (pos(p) + len(p));
    if (gap <= 0) continue;
    candidates.push({ at: pos(p) - gap - len(b), pairs: [[p, q]] });
    break;
  }
  let best: { at: number; pairs: [Rect, Rect][]; d: number } | null = null;
  for (const c of candidates) {
    const d = c.at - pos(b);
    if (Math.abs(d) > threshold + 1e-9) continue;
    if (!best || Math.abs(d) < Math.abs(best.d)) best = { ...c, d };
  }
  if (!best) return null;
  const moved: Rect = axis === 'x' ? { ...b, x: b.x + best.d } : { ...b, y: b.y + best.d };
  const segs: [Rect, Rect][] = [...best.pairs];
  if (near && pos(near) + len(near) <= pos(moved) + SAME_PT) segs.push([near, moved]);
  if (next && pos(next) >= pos(moved) + len(moved) - SAME_PT) segs.push([moved, next]);
  const gap = (p: Rect, q: Rect): number => pos(q) - (pos(p) + len(p));
  const target = best.pairs.length ? gap(...(best.pairs[0] as [Rect, Rect])) : null;
  const guides: SnapGuide[] = [];
  for (const [p, q] of segs) {
    if (target !== null && Math.abs(gap(p, q) - target) > 0.05) continue;
    const c0 = Math.max(cross0(p), cross0(q));
    const c1 = Math.min(cross0(p) + crossLen(p), cross0(q) + crossLen(q));
    const mid = c1 > c0 ? (c0 + c1) / 2 : (cross0(p) + crossLen(p) / 2 + cross0(q) + crossLen(q) / 2) / 2;
    const a = pos(p) + len(p);
    const z = pos(q);
    guides.push(
      axis === 'x'
        ? { x1: a, y1: mid, x2: z, y2: mid, kind: 'spacing' }
        : { x1: mid, y1: a, x2: mid, y2: z, kind: 'spacing' },
    );
  }
  return { d: best.d, guides };
}

/** Guias das linhas que coincidem com a caixa já encaixada (do objeto até a referência). */
export function alignmentGuides(
  b: Rect,
  xs: readonly SnapLine[],
  ys: readonly SnapLine[],
  stage: { w: number; h: number },
): SnapGuide[] {
  const out = new Map<string, SnapGuide>();
  const add = (axis: 'x' | 'y', v: number, kind: 'edge' | 'center', lo: number, hi: number): void => {
    const key = `${axis}:${v.toFixed(2)}:${kind}`;
    const old = out.get(key);
    if (axis === 'x') {
      const g = { x1: v, y1: lo, x2: v, y2: hi, kind };
      out.set(key, old ? { ...g, y1: Math.min(old.y1, lo), y2: Math.max(old.y2, hi) } : g);
    } else {
      const g = { x1: lo, y1: v, x2: hi, y2: v, kind };
      out.set(key, old ? { ...g, x1: Math.min(old.x1, lo), x2: Math.max(old.x2, hi) } : g);
    }
  };
  for (const [axis, refs] of [
    ['x', xs],
    ['y', ys],
  ] as const) {
    const mine = movingLines(b, axis);
    for (const m of mine) {
      for (const r of refs) {
        if (r.guide || Math.abs(r.v - m.v) > SAME_PT) continue;
        const kind = m.kind === 'center' && r.kind === 'center' ? 'center' : 'edge';
        if (!r.box) {
          // borda/centro do slide: a guia atravessa o slide
          add(axis, r.v, kind, 0, axis === 'x' ? stage.h : stage.w);
          continue;
        }
        const lo = axis === 'x' ? Math.min(b.y, r.box.y) : Math.min(b.x, r.box.x);
        const hi = axis === 'x' ? Math.max(b.y + b.h, r.box.y + r.box.h) : Math.max(b.x + b.w, r.box.x + r.box.w);
        add(axis, r.v, kind, lo, hi);
      }
    }
  }
  return [...out.values()];
}

/** Encaixe do conjunto em MOVIMENTO (a resposta do `SNAP.snapMove`). */
export function snapMoveOf(
  ctx: SnapMoveContext,
  guides: FixedGuides | null = activeFixedGuides(),
): { delta: Point; guides: SnapGuide[] } | null {
  const boxes = referenceBoxes(ctx.slide, ctx.moving);
  const xs = snapLines('x', ctx.stage, boxes, guides);
  const ys = snapLines('y', ctx.stage, boxes, guides);
  const b = ctx.bounds;
  let dx = bestShift(movingLines(b, 'x'), xs, ctx.thresholdPt);
  let dy = bestShift(movingLines(b, 'y'), ys, ctx.thresholdPt);
  // espaçamento igual: vence só quando chega mais perto que o alinhamento
  const afterY: Rect = { ...b, y: b.y + (dy ?? 0) };
  const sx = spacingShift(afterY, boxes, 'x', ctx.thresholdPt);
  let spacing: SnapGuide[] = [];
  if (sx && (dx === null || Math.abs(sx.d) < Math.abs(dx) - 1e-9)) {
    dx = sx.d;
    spacing = sx.guides;
  }
  const afterX: Rect = { ...b, x: b.x + (dx ?? 0) };
  const sy = spacingShift(afterX, boxes, 'y', ctx.thresholdPt);
  if (sy && (dy === null || Math.abs(sy.d) < Math.abs(dy) - 1e-9)) {
    dy = sy.d;
    spacing = [...spacing.filter((g) => g.y1 === g.y2), ...sy.guides];
  }
  if (dx === null && dy === null) return null;
  const final: Rect = { ...b, x: b.x + (dx ?? 0), y: b.y + (dy ?? 0) };
  return {
    delta: { x: ctx.delta.x + (dx ?? 0), y: ctx.delta.y + (dy ?? 0) },
    guides: [...alignmentGuides(final, xs, ys, ctx.stage), ...spacing],
  };
}

/** Encaixe de um PONTO (alça de redimensionar): só os eixos que a alça mexe. */
export function snapPointOf(
  ctx: SnapPointContext,
  guides: FixedGuides | null = activeFixedGuides(),
): { point: Point; guides: SnapGuide[] } | null {
  const boxes = referenceBoxes(ctx.slide, ctx.moving);
  const xs = snapLines('x', ctx.stage, boxes, guides);
  const ys = snapLines('y', ctx.stage, boxes, guides);
  const one = (v: number): { v: number; kind: 'edge' }[] => [{ v, kind: 'edge' }];
  const dx = ctx.axes.x ? bestShift(one(ctx.point.x), xs, ctx.thresholdPt) : null;
  const dy = ctx.axes.y ? bestShift(one(ctx.point.y), ys, ctx.thresholdPt) : null;
  if (dx === null && dy === null) return null;
  const point = { x: ctx.point.x + (dx ?? 0), y: ctx.point.y + (dy ?? 0) };
  const dot: Rect = { x: point.x, y: point.y, w: 0, h: 0 };
  const lines = alignmentGuides(dot, dx === null ? [] : xs, dy === null ? [] : ys, ctx.stage).filter((g) =>
    g.x1 === g.x2 ? dx !== null : dy !== null,
  );
  return { point, guides: lines };
}

export const SNAP: CanvasSnapDef = {
  id: 'smart-guides',
  snapMove: (ctx) => snapMoveOf(ctx),
  snapPoint: (ctx) => snapPointOf(ctx),
};
