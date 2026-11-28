// @vitest-environment node
/**
 * E06 — guias inteligentes (`canvas/snap.ts`, PURO): encaixe em borda/centro do slide e dos outros
 * objetos e no espaçamento igual, com o limiar de 6 px de TELA (6 pt a 100 %, 3 pt a 200 %, 12 pt a
 * 50 %); filho de grupo encaixa nos irmãos (o grupo dele não serve); oculto não conta; guias fixas;
 * alça de redimensionar só nos eixos dela; o `SNAP` (`canvas/guides/snap.ts`) no contrato do palco.
 */
import { emptySlide, type GroupObject, type ObjectId, type Rect, type ShapeObject, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
// só TIPOS do api.ts: importá-lo carrega as camadas do palco (Tiptap, render…) — ~70 s sob carga
import type { SnapMoveContext } from '../src/canvas/api.ts';
import { defaultGuides, normalizeGuides, readStoredGuides, writeStoredGuides } from '../src/canvas/guides/fixed.ts';
import { referenceBoxes, SNAP, snapMoveOf, snapPointOf, spacingShift } from '../src/canvas/guides/snap.ts';

const STAGE = { w: 960, h: 540 };
/** `SNAP_THRESHOLD_PX` do palco (`canvas/api.ts`): 6 px de TELA, como as guias do PowerPoint. */
const SNAP_THRESHOLD_PX = 6;

const rect = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<ShapeObject> = {},
): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x,
  y,
  w,
  h,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#3366CC' },
  ...extra,
});

const slideOf = (objects: Slide['objects']): Slide => ({ ...emptySlide('c.s1'), objects });

/** Contexto de mover `id` (caixa `box`) por `delta` na escala `scale`. */
function moveCtx(slide: Slide, id: ObjectId, box: Rect, delta: { x: number; y: number }, scale = 1): SnapMoveContext {
  return {
    slide,
    stage: STAGE,
    moving: new Set([id]),
    bounds: { ...box, x: box.x + delta.x, y: box.y + delta.y },
    delta,
    thresholdPt: SNAP_THRESHOLD_PX / scale,
  };
}

describe('guias inteligentes: alinhamento (6 px de tela)', () => {
  const ref = rect('c.s1/ref', 300, 100, 100, 60);
  const mover = rect('c.s1/m', 0, 300, 50, 40);
  const slide = slideOf([ref, mover]);
  const box = { x: 0, y: 300, w: 50, h: 40 };

  it('borda esquerda encaixa na borda esquerda do outro a até 6 pt (100 %) — 7 pt não', () => {
    // borda esquerda do móvel em 305 (5 pt da ref): encaixa em 300
    const r = snapMoveOf(moveCtx(slide, 'c.s1/m', box, { x: 305, y: 0 }), null)!;
    expect(r.delta.x).toBeCloseTo(300, 9);
    expect(r.guides.some((g) => g.x1 === 300 && g.x2 === 300 && g.kind === 'edge')).toBe(true);
    // a guia vai do móvel até a referência (y 100 → 340)
    const g = r.guides.find((x) => x.x1 === 300)!;
    expect([g.y1, g.y2]).toEqual([100, 340]);
    // 7 pt: nada encaixa no x (e nenhuma outra linha a menos de 6 pt)
    const far = snapMoveOf(moveCtx(slide, 'c.s1/m', box, { x: 307, y: 3 }), null);
    expect(far === null || Math.abs(far.delta.x - 307) < 1e-9).toBe(true);
  });

  it('o limiar é em px de TELA: a 200 % são 3 pt, a 50 % são 12 pt', () => {
    expect(snapMoveOf(moveCtx(slide, 'c.s1/m', box, { x: 302.9, y: 3 }, 2), null)!.delta.x).toBeCloseTo(300, 9);
    const at200 = snapMoveOf(moveCtx(slide, 'c.s1/m', box, { x: 303.1, y: 3 }, 2), null);
    expect(at200 === null || Math.abs(at200.delta.x - 303.1) < 1e-9).toBe(true);
    expect(snapMoveOf(moveCtx(slide, 'c.s1/m', box, { x: 311.9, y: 3 }, 0.5), null)!.delta.x).toBeCloseTo(300, 9);
  });

  it('centro com centro (guia de centro) e borda do slide; o mais perto vence', () => {
    // centro do móvel (25 + dx) perto do centro da ref (350): dx = 325 + 4
    const c = snapMoveOf(moveCtx(slide, 'c.s1/m', box, { x: 329, y: 0 }), null)!;
    expect(c.delta.x).toBeCloseTo(325, 9);
    expect(c.guides.some((g) => g.x1 === 350 && g.kind === 'center')).toBe(true);
    // borda direita no fim do slide (960): 50 + dx = 960 − 4
    const e = snapMoveOf(moveCtx(slide, 'c.s1/m', box, { x: 906, y: 0 }), null)!;
    expect(e.delta.x).toBeCloseTo(910, 9);
    expect(e.guides.some((g) => g.x1 === 960 && g.y1 === 0 && g.y2 === 540)).toBe(true);
    // centro do slide (y 270): o centro do móvel em 320 + dy → dy = −50 + 3
    const m = snapMoveOf(moveCtx(slide, 'c.s1/m', box, { x: 600, y: -47 }), null)!;
    expect(m.delta.y).toBeCloseTo(-50, 9);
  });

  it('oculto não conta; o próprio objeto não conta; filho de grupo encaixa nos irmãos', () => {
    const hidden = slideOf([rect('c.s1/h', 300, 100, 100, 60, { hidden: true }), mover]);
    const r = snapMoveOf(moveCtx(hidden, 'c.s1/m', box, { x: 305, y: 0 }), null);
    expect(r === null || Math.abs(r.delta.x - 305) < 1e-9).toBe(true);
    const group: GroupObject = {
      id: 'c.s1/g',
      name: 'g',
      kind: 'group',
      x: 100,
      y: 100,
      w: 400,
      h: 300,
      children: [rect('c.s1/a', 0, 0, 100, 50), rect('c.s1/b', 200, 200, 80, 40)],
    };
    const s = slideOf([group]);
    const boxes = referenceBoxes(s, new Set(['c.s1/b']));
    // o grupo NÃO entra (a caixa dele muda com o filho); o irmão entra, no lugar do slide
    expect(boxes.map((b) => b.id)).toEqual(['c.s1/a']);
    expect(boxes[0]).toMatchObject({ x: 100, y: 100, w: 100, h: 50 });
    // b (no slide em 300, 300) indo para x 104: encaixa na borda esquerda de a (100)
    const rb = snapMoveOf(
      {
        slide: s,
        stage: STAGE,
        moving: new Set(['c.s1/b']),
        bounds: { x: 104, y: 300, w: 80, h: 40 },
        delta: { x: -196, y: 0 },
        thresholdPt: 6,
      },
      null,
    )!;
    expect(rb.delta.x).toBeCloseTo(-200, 9);
    // movendo o GRUPO inteiro, o filho dele não é referência
    expect(referenceBoxes(s, new Set(['c.s1/g']))).toEqual([]);
  });
});

describe('guias inteligentes: espaçamento igual', () => {
  const a = rect('c.s1/a', 100, 200, 100, 50);
  const b = rect('c.s1/b', 400, 200, 100, 50);
  const m = rect('c.s1/m', 0, 400, 60, 50);

  it('no MEIO entre dois vizinhos (vãos iguais) — com as duas guias de espaçamento', () => {
    const slide = slideOf([a, b, m]);
    // vão livre 200..400; meio para 60 de largura = 270; proposto 274
    const r = snapMoveOf(
      {
        slide,
        stage: STAGE,
        moving: new Set(['c.s1/m']),
        bounds: { x: 274, y: 200, w: 60, h: 50 },
        delta: { x: 274, y: -200 },
        thresholdPt: 6,
      },
      null,
    )!;
    expect(r.delta.x).toBeCloseTo(270, 9);
    const spacing = r.guides.filter((g) => g.kind === 'spacing');
    expect(spacing).toHaveLength(2);
    expect(spacing.map((g) => g.x2 - g.x1)).toEqual([70, 70]);
  });

  it('o MESMO vão que já existe entre dois da fila, depois do último', () => {
    // a e b com vão de 200; o 3º depois de b: 500 + 200 = 700
    const hit = spacingShift({ x: 703, y: 200, w: 60, h: 50 }, [a, b], 'x', 6)!;
    expect(hit.d).toBeCloseTo(-3, 9);
    expect(hit.guides.map((g) => [g.x1, g.x2])).toEqual([
      [200, 400],
      [500, 700],
    ]);
    // fora do limiar: nada
    expect(spacingShift({ x: 710, y: 200, w: 60, h: 50 }, [a, b], 'x', 6)).toBeNull();
    // fora da faixa (não cruza na vertical): não é vizinho
    expect(spacingShift({ x: 703, y: 400, w: 60, h: 50 }, [a, b], 'x', 6)).toBeNull();
    // na vertical também
    const v = spacingShift(
      { x: 0, y: 302, w: 50, h: 40 },
      [
        { x: 0, y: 0, w: 50, h: 40 },
        { x: 0, y: 140, w: 50, h: 60 },
      ],
      'y',
      6,
    )!;
    expect(v.d).toBeCloseTo(-2, 9); // vão 100: 200 + 100 = 300
  });
});

describe('alça (snapPoint), guias fixas e registro', () => {
  const slide = slideOf([rect('c.s1/ref', 300, 100, 100, 60), rect('c.s1/m', 0, 0, 50, 40)]);

  it('alça só encaixa nos eixos dela', () => {
    const ctx = {
      slide,
      stage: STAGE,
      moving: new Set(['c.s1/m']),
      point: { x: 397, y: 163 },
      thresholdPt: 6,
    };
    const both = snapPointOf({ ...ctx, axes: { x: true, y: true } }, null)!;
    expect(both.point).toEqual({ x: 400, y: 160 });
    const onlyX = snapPointOf({ ...ctx, axes: { x: true, y: false } }, null)!;
    expect(onlyX.point).toEqual({ x: 400, y: 163 });
    expect(onlyX.guides.every((g) => g.x1 === g.x2)).toBe(true);
    expect(snapPointOf({ ...ctx, point: { x: 380, y: 30 }, axes: { x: true, y: true } }, null)).toBeNull();
  });

  it('guias fixas: encaixa nelas (sem desenhar guia inteligente por cima); padrão no centro; armazenamento', () => {
    const r = snapMoveOf(
      {
        slide,
        stage: STAGE,
        moving: new Set(['c.s1/m']),
        bounds: { x: 597, y: 450, w: 50, h: 40 },
        delta: { x: 597, y: 450 },
        thresholdPt: 6,
      },
      { v: [600], h: [] },
    )!;
    expect(r.delta.x).toBeCloseTo(600, 9);
    expect(r.guides.some((g) => g.x1 === 600)).toBe(false);
    expect(defaultGuides(STAGE)).toEqual({ v: [480], h: [270] });
    expect(normalizeGuides({ v: [3.004, 3.001, 1], h: [] })).toEqual({ v: [1, 3], h: [] });
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    expect(readStoredGuides(storage, 'p')).toBeNull();
    writeStoredGuides(storage, 'p', { v: [10, 10], h: [20] });
    expect(readStoredGuides(storage, 'p')).toEqual({ v: [10], h: [20] });
    mem.set('novelo.editor.guides.p', '{lixo');
    expect(readStoredGuides(storage, 'p')).toBeNull();
    const throwing = {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
    };
    expect(readStoredGuides(throwing, 'p')).toBeNull();
    expect(() => writeStoredGuides(throwing, 'p', { v: [], h: [] })).not.toThrow();
  });

  it('o SNAP segue o contrato do palco (CanvasSnapDef) e, quando ligado, src/canvas/snap.ts o reexporta', async () => {
    expect(SNAP.id).toBe('smart-guides');
    expect(typeof SNAP.snapMove).toBe('function');
    expect(typeof SNAP.snapPoint).toBe('function');
    // o gancho do E05 recolhe src/canvas/snap*.ts; o arquivo de ativação só reexporta este SNAP
    const active = import.meta.glob<{ SNAP?: unknown }>('../src/canvas/snap*.ts');
    for (const load of Object.values(active)) expect((await load()).SNAP).toBe(SNAP);
  });
});
