// @vitest-environment node
/**
 * Palco (E05): contas das alças e dos gestos (`canvas/transform.ts`, `crop.ts`, `handles.ts`) e o
 * comando que grava (`doc/commands/canvas.ts`) — sempre conferidos pela MATRIZ DE MUNDO (FORMATO
 * §2.2): o que o usuário vê na tela é o que tem que bater, em qualquer referencial (filho de grupo
 * girado e espelhado, grupo aninhado, objeto espelhado ao passar do lado oposto).
 */
import {
  applyToPoint,
  checkProjectIntegrity,
  multiply,
  objectMatrix,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type GroupObject,
  type Matrix2D,
  type Placement,
  type Point,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
} from '@vnbobo/format';
import { produce, type Draft } from 'immer';
import { describe, expect, it } from 'vitest';
import { cropByHandle, cropByPan, cropOfRegion, fullFrame, NO_CROP } from '../src/canvas/crop.ts';
import { handleAt, handleLayout, handleReach, HANDLE_UI, resizeCursor } from '../src/canvas/handles.ts';
import { objectsInRect, pickLeaf, pickObject } from '../src/canvas/pick.ts';
import {
  angleDelta,
  constrainAxis,
  cornersOf,
  flipped,
  locate,
  moved,
  regionPlacement,
  resizeByFactors,
  resizeFromPointer,
  rotated,
} from '../src/canvas/transform.ts';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  applyTransform,
  childrenUnion,
  cropImage,
  isTight,
  parentMatrixIn,
  setAdjust,
  transformOnCanvas,
  worldMatrixIn,
} from '../src/doc/commands/canvas.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION, type Selection } from '../src/doc/selection.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { fixtureDoc, fixtureProject, seqUlid } from './support.ts';

const TOL = 0.01; // pt — o critério do E05 ("valores no JSON conferem com a conta das matrizes")

const ctx = (selection: Selection = EMPTY_SELECTION): CommandContext => ({
  selection,
  newUlid: seqUlid(),
  now: 0,
});
const run = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A, selection?: Selection) =>
  runCommand(doc, cmd, args, ctx(selection));

function expectValid(doc: EditorDoc): void {
  const pr = validateProject(JSON.parse(serializeDocument(doc.project)) as unknown);
  expect(pr.ok ? [] : pr.errors).toEqual([]);
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(JSON.parse(serializeDocument(f)) as unknown);
    expect(r.ok ? [] : r.errors).toEqual([]);
  }
  expect(checkProjectIntegrity(doc.project, sectionFiles(doc)).filter((i) => i.severity === 'error')).toEqual([]);
}

function expectPoint(a: Point, b: Point, tol = TOL): void {
  expect(Math.abs(a.x - b.x), `x ${a.x} × ${b.x}`).toBeLessThanOrEqual(tol);
  expect(Math.abs(a.y - b.y), `y ${a.y} × ${b.y}`).toBeLessThanOrEqual(tol);
}

function expectMatrix(a: Matrix2D, b: Matrix2D, tol = TOL): void {
  for (let i = 0; i < 6; i++) expect(Math.abs(a[i]! - b[i]!), `m[${i}] ${a[i]} × ${b[i]}`).toBeLessThanOrEqual(tol);
}

/** Cantos no mundo (pt) — a comparação "na tela". */
const corners = (m: Matrix2D, p: { w: number; h: number }): Point[] => cornersOf(m, p.w, p.h);

const shape = (id: string, p: Partial<ShapeObject> & Placement): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#4472C4' },
  ...p,
});

/**
 * A fixture `minimal` com o slide vazio `demo.s258` recheado de casos difíceis: forma solta,
 * grupo GIRADO 30° e ESPELHADO com um filho girado e um grupo aninhado, grupo folgado, objeto
 * travado, imagem pronta (`raster`) e uma imagem cortada.
 */
function caseDoc(): EditorDoc {
  const { project, sections } = fixtureProject();
  const files = sections.map((f) => structuredClone(f)) as SectionFile[];
  const slide = files[0]!.slides.find((s) => s.id === 'demo.s258')!;
  const asset = 'b0bddbff73a4d537';
  const nested: GroupObject = {
    id: 'demo.s258/23',
    name: 'Aninhado',
    kind: 'group',
    x: 0,
    y: 40,
    w: 40,
    h: 40,
    children: [
      shape('demo.s258/24', { x: 0, y: 0, w: 20, h: 40 }),
      shape('demo.s258/25', { x: 20, y: 0, w: 20, h: 40 }),
    ],
  };
  const group: GroupObject = {
    id: 'demo.s258/20',
    name: 'Grupo girado',
    kind: 'group',
    x: 300,
    y: 200,
    w: 100,
    h: 80,
    rot: 30,
    flipH: true,
    children: [
      shape('demo.s258/21', { x: 0, y: 0, w: 40, h: 30 }),
      shape('demo.s258/22', { x: 60, y: 50, w: 40, h: 30 }),
      nested,
    ],
  };
  const loose: GroupObject = {
    id: 'demo.s258/30',
    name: 'Grupo folgado',
    kind: 'group',
    x: 600,
    y: 100,
    w: 200,
    h: 200,
    children: [shape('demo.s258/31', { x: 50, y: 50, w: 20, h: 20 })],
  };
  slide.objects = [
    shape('demo.s258/11', { x: 100, y: 100, w: 50, h: 40, identity: 'demo:a' }),
    group,
    loose,
    shape('demo.s258/40', { x: 10, y: 400, w: 30, h: 30, locked: true }),
    shape('demo.s258/50', {
      x: 700,
      y: 400,
      w: 100,
      h: 50,
      raster: { asset, reason: 'decorativeFont' },
    }),
    {
      id: 'demo.s258/60',
      name: 'Foto',
      kind: 'image',
      x: 100,
      y: 300,
      w: 150,
      h: 100,
      rot: 45,
      image: { asset, crop: { l: 0.1, t: 0.2, r: 0.3, b: 0 } },
    },
  ];
  return createDoc(project, files);
}

const S = 'demo.s258';
const world = (doc: EditorDoc, id: string): Matrix2D => worldMatrixIn(doc, S, id)!;

describe('contas das alças (canvas/transform.ts)', () => {
  const doc = caseDoc();
  const objects = doc.slides[S]!.objects;

  it('mover: o deslocamento da TELA vale para filho de grupo girado e espelhado', () => {
    for (const id of ['demo.s258/11', 'demo.s258/21', 'demo.s258/25']) {
      const loc = locate(objects, id)!;
      const d = { x: 37.5, y: -12.25 };
      const next = { ...loc.object, ...moved(loc.object, loc.parent, d) };
      const after = multiply(loc.parent, objectMatrix(next));
      const expected = multiply([1, 0, 0, 1, d.x, d.y], loc.world);
      expectMatrix(after, expected, 1e-9);
    }
    expect(constrainAxis({ x: 10, y: -3 })).toEqual({ x: 10, y: 0 });
    expect(constrainAxis({ x: 2, y: -3 })).toEqual({ x: 0, y: -3 });
  });

  it('redimensionar: a alça anda até o mouse e o lado oposto fica (objeto girado)', () => {
    const o: Placement = { x: 100, y: 50, w: 80, h: 40, rot: 30 };
    const m0 = objectMatrix(o);
    // alça "se" puxada para (100, 60) no referencial LOCAL
    const r = resizeFromPointer(o, 'se', { x: 100, y: 60 });
    expect(r.placement.w).toBeCloseTo(100, 9);
    expect(r.placement.h).toBeCloseTo(60, 9);
    expect(r.placement.rot).toBe(30);
    const m1 = objectMatrix(r.placement);
    // canto "nw" (âncora) parado na tela; o "se" foi para onde o mouse levou
    expectPoint(applyToPoint(m1, { x: 0, y: 0 }), applyToPoint(m0, { x: 0, y: 0 }), 1e-9);
    expectPoint(applyToPoint(m1, { x: 100, y: 60 }), applyToPoint(m0, { x: 100, y: 60 }), 1e-9);
    expect([r.fx, r.fy]).toEqual([1.25, 1.5]);
    // alça de lado: só um eixo
    const e = resizeFromPointer(o, 'e', { x: 50, y: 999 }).placement;
    expect([e.w, e.h]).toEqual([50, 40]);
    expectPoint(applyToPoint(objectMatrix(e), { x: 0, y: 20 }), applyToPoint(m0, { x: 0, y: 20 }), 1e-9);
  });

  it('passar do lado oposto ESPELHA (como o PowerPoint) e a âncora não sai do lugar', () => {
    const o: Placement = { x: 10, y: 10, w: 40, h: 20, rot: 15 };
    const r = resizeFromPointer(o, 'e', { x: -30, y: 10 });
    expect(r.placement.w).toBeCloseTo(30, 9);
    expect(r.placement.flipH).toBe(true);
    expect(r.fx).toBeCloseTo(-0.75, 9);
    // o lado antigo da esquerda (âncora, x = 0) continua no mesmo lugar da tela
    const m0 = objectMatrix(o);
    const m1 = objectMatrix(r.placement);
    expectPoint(applyToPoint(m1, { x: 0, y: 0 }), applyToPoint(m0, { x: 0, y: 0 }), 1e-9);
    expectPoint(applyToPoint(m1, { x: 30, y: 20 }), applyToPoint(m0, { x: -30, y: 20 }), 1e-9);
  });

  it('Shift = proporção pela diagonal; Ctrl = a partir do centro; linha reta sem fator', () => {
    const o: Placement = { x: 0, y: 0, w: 100, h: 50 };
    const p = resizeFromPointer(o, 'se', { x: 200, y: 60 }, { proportional: true }).placement;
    expect(p.w / p.h).toBeCloseTo(2, 9);
    const c = resizeFromPointer(o, 'e', { x: 150, y: 25 }, { fromCenter: true }).placement;
    expect(c.w).toBeCloseTo(200, 9);
    expect(c.x + c.w / 2).toBeCloseTo(50, 9); // centro parado
    const line: Placement = { x: 10, y: 10, w: 0, h: 80 };
    const l = resizeFromPointer(line, 'e', { x: 30, y: 40 });
    expect(l.placement.w).toBeCloseTo(30, 9);
    expect(l.fx).toBe(1);
  });

  it('outros objetos da seleção acompanham pelos MESMOS fatores, cada um no seu referencial', () => {
    const b: Placement = { x: 300, y: 100, w: 60, h: 30, rot: 90 };
    const q = resizeByFactors(b, 'se', 1.5, 2);
    expect([q.w, q.h]).toEqual([90, 60]);
    expectPoint(applyToPoint(objectMatrix(q), { x: 0, y: 0 }), applyToPoint(objectMatrix(b), { x: 0, y: 0 }), 1e-9);
    // região espelhada nos dois eixos
    const m = regionPlacement(b, { x0: -60, y0: -30, x1: 0, y1: 0 }, true, true);
    expect([m.flipH, m.flipV]).toEqual([true, true]);
  });

  it('girar no sentido da TELA: pai espelhado gira ao contrário; Shift = passos de 15°', () => {
    const o: Placement = { x: 0, y: 0, w: 10, h: 10, rot: 10 };
    expect(rotated(o, [1, 0, 0, 1, 0, 0], 20)).toBe(30);
    expect(rotated(o, [-1, 0, 0, 1, 0, 0], 20)).toBe(350);
    expect(rotated(o, [1, 0, 0, 1, 0, 0], 23, true)).toBe(30);
    expect(rotated(o, [1, 0, 0, 1, 0, 0], -25, true)).toBe(345);
    expect(angleDelta(350, 10)).toBe(20);
    expect(angleDelta(10, 350)).toBe(-20);
    // filho de grupo espelhado: o canto gira horário NA TELA
    const loc = locate(objects, 'demo.s258/21')!;
    const c = applyToPoint(loc.world, { x: 20, y: 15 });
    const before = applyToPoint(loc.world, { x: 40, y: 15 });
    const next = { ...loc.object, rot: rotated(loc.object, loc.parent, 90) };
    const after = applyToPoint(multiply(loc.parent, objectMatrix(next)), { x: 40, y: 15 });
    // vetor centro→ponto girado 90° horário: (dx, dy) → (−dy, dx)
    expectPoint({ x: after.x - c.x, y: after.y - c.y }, { x: -(before.y - c.y), y: before.x - c.x }, 1e-9);
  });

  it('inverter na TELA: no topo, θ vira −θ; dentro de grupo girado/espelhado a imagem espelha no eixo da tela', () => {
    const top: Placement = { x: 0, y: 0, w: 10, h: 5, rot: 30 };
    expect(flipped(top, [1, 0, 0, 1, 0, 0], 'h')).toEqual({ rot: expect.closeTo(330, 9), flipH: true, flipV: false });
    for (const id of ['demo.s258/22', 'demo.s258/24']) {
      for (const axis of ['h', 'v'] as const) {
        const loc = locate(objects, id)!;
        const f = flipped(loc.object, loc.parent, axis);
        const next = { ...loc.object, rot: f.rot, flipH: f.flipH, flipV: f.flipV };
        const after = multiply(loc.parent, objectMatrix(next));
        const c = applyToPoint(loc.world, { x: loc.object.w / 2, y: loc.object.h / 2 });
        // espelho em volta do centro, no eixo da tela
        const mirror: Matrix2D = axis === 'h' ? [-1, 0, 0, 1, 2 * c.x, 0] : [1, 0, 0, -1, 0, 2 * c.y];
        expectMatrix(after, multiply(mirror, loc.world), 1e-9);
      }
    }
  });
});

describe('alças: lugar, clique e cursor (handles.ts)', () => {
  it('8 alças + rotação; objeto pequeno só cantos; linha só as pontas; travado nenhuma', () => {
    const big = handleLayout(objectMatrix({ x: 0, y: 0, w: 200, h: 100 }), { w: 200, h: 100 }, 1);
    expect(big.resize.map((h) => h.id)).toEqual(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);
    expect(big.rotate!.point.y).toBeCloseTo(-HANDLE_UI.rotateOffsetPx, 9);
    expect(handleLayout(objectMatrix({ x: 0, y: 0, w: 10, h: 10 }), { w: 10, h: 10 }, 1).resize).toHaveLength(4);
    expect(
      handleLayout(objectMatrix({ x: 0, y: 0, w: 100, h: 0 }), { w: 100, h: 0 }, 1).resize.map((h) => h.id),
    ).toEqual(['w', 'e']);
    expect(handleLayout(objectMatrix({ x: 0, y: 0, w: 100, h: 50 }), { w: 100, h: 50 }, 1, { locked: true })).toEqual({
      resize: [],
      rotate: null,
    });
  });

  it('acerto pelo mouse em px de TELA (o zoom não muda o tamanho da alça)', () => {
    const m = objectMatrix({ x: 100, y: 100, w: 200, h: 100 });
    for (const scale of [0.5, 1, 2]) {
      const l = handleLayout(m, { w: 200, h: 100 }, scale);
      expect(handleAt(l, { x: 300 + 6 / scale, y: 200 }, scale)).toBe('se');
      expect(handleAt(l, { x: 300 + 9 / scale, y: 200 }, scale)).toBeNull();
      expect(handleAt(l, l.rotate!.point, scale)).toBe('rotate');
    }
  });

  it('o MIOLO de um objeto fino ou pequeno na tela é do mover; a alça mais perto vence', () => {
    // barra de 200 × 10 px (uma linha de texto a 12 px, o palco pequeno de uma tela baixa): antes, o
    // centro caía na folga da alça "n" (7 px) e arrastar pelo meio REDIMENSIONAVA
    const bar = handleLayout(objectMatrix({ x: 0, y: 0, w: 200, h: 10 }), { w: 200, h: 10 }, 1);
    expect(handleAt(bar, { x: 100, y: 5 }, 1)).toBeNull();
    expect(handleAt(bar, { x: 100, y: 4 }, 1)).toBeNull();
    expect(handleAt(bar, { x: 100, y: 1 }, 1)).toBe('n');
    expect(handleAt(bar, { x: 100, y: -3 }, 1)).toBe('n');
    expect(handleAt(bar, { x: 100, y: 9 }, 1)).toBe('s');
    // girado e em zoom: a mesma regra em px de TELA
    const turned = objectMatrix({ x: 50, y: 50, w: 100, h: 8, rot: 90 });
    const tl = handleLayout(turned, { w: 100, h: 8 }, 2);
    const c = tl.center!;
    expect(handleAt(tl, c, 2)).toBeNull();
    expect(handleAt(tl, tl.resize.find((h) => h.id === 'n')!.point, 2)).toBe('n');
    // pequeno (só os cantos): centro move, canto e folga de fora redimensionam
    const small = handleLayout(objectMatrix({ x: 0, y: 0, w: 12, h: 12 }), { w: 12, h: 12 }, 1);
    expect(handleAt(small, { x: 6, y: 6 }, 1)).toBeNull();
    expect(handleAt(small, { x: 1, y: 1 }, 1)).toBe('nw');
    expect(handleAt(small, { x: -4, y: -4 }, 1)).toBe('nw');
    expect(handleAt(small, { x: 11, y: 12 }, 1)).toBe('se');
    // linha curta (lado 0): o meio move, as pontas redimensionam
    const line = handleLayout(objectMatrix({ x: 0, y: 0, w: 10, h: 0 }), { w: 10, h: 0 }, 1);
    expect(handleAt(line, { x: 2, y: 0 }, 1)).toBe('w');
    expect(handleAt(line, { x: 5, y: 0 }, 1)).toBeNull();
    expect(handleAt(line, { x: 9, y: 1 }, 1)).toBe('e');
    // objeto grande: igual a antes (a folga de dentro continua da alça)
    const big = handleLayout(objectMatrix({ x: 100, y: 100, w: 200, h: 100 }), { w: 200, h: 100 }, 1);
    expect(handleAt(big, { x: 300 - 6, y: 200 - 6 }, 1)).toBe('se');
    expect(handleAt(big, { x: 200, y: 100 + 6 }, 1)).toBe('n');
    // 0 × 0: as alças continuam acertáveis
    const dot = handleLayout(objectMatrix({ x: 5, y: 5, w: 0, h: 0 }), { w: 0, h: 0 }, 1);
    expect(handleAt(dot, { x: 5, y: 5 }, 1)).not.toBeNull();
  });

  it('com o DEDO a alça é um alvo de 44 px; entre duas alças ao alcance, a mais perto', () => {
    const big = handleLayout(objectMatrix({ x: 100, y: 100, w: 200, h: 100 }), { w: 200, h: 100 }, 1);
    const touch = { pointerType: 'touch' };
    expect(handleReach(1, 'touch')).toBe(HANDLE_UI.touchPx / 2);
    expect(handleReach(2, 'mouse')).toBe((HANDLE_UI.sizePx / 2 + HANDLE_UI.slopPx) / 2);
    expect(handleAt(big, { x: 315, y: 200 }, 1)).toBeNull();
    expect(handleAt(big, { x: 315, y: 200 }, 1, touch)).toBe('se');
    expect(handleAt(big, { x: 285, y: 185 }, 1)).toBeNull();
    expect(handleAt(big, { x: 285, y: 185 }, 1, touch)).toBe('se');
    // rotação (22 px acima) × alça "n": com o dedo as duas alcançam; vence a mais perto
    expect(big.rotate!.point).toEqual({ x: 200, y: 100 - HANDLE_UI.rotateOffsetPx });
    expect(handleAt(big, { x: 200, y: 92 }, 1, touch)).toBe('n');
    expect(handleAt(big, { x: 200, y: 82 }, 1, touch)).toBe('rotate');
    expect(handleAt(big, { x: 200, y: 92 }, 1)).toBeNull();
    // o miolo continua do mover também com o dedo
    expect(handleAt(big, { x: 200, y: 150 }, 1, touch)).toBeNull();
  });

  it('cursor pela direção da alça na tela (gira com o objeto)', () => {
    expect(resizeCursor(objectMatrix({ x: 0, y: 0, w: 10, h: 10 }), { w: 10, h: 10 }, 'e')).toBe('ew-resize');
    expect(resizeCursor(objectMatrix({ x: 0, y: 0, w: 10, h: 10, rot: 90 }), { w: 10, h: 10 }, 'e')).toBe('ns-resize');
    expect(resizeCursor(objectMatrix({ x: 0, y: 0, w: 10, h: 10 }), { w: 10, h: 10 }, 'se')).toBe('nwse-resize');
  });
});

describe('clique, laço e geometria pintada (pick.ts)', () => {
  const objects = caseDoc().slides[S]!.objects;

  it('geometria pintada decide quando sabe; sem ela (Node), a caixa', () => {
    // centro da forma "a"
    expect(pickObject(objects, 125, 120)).toBe('demo.s258/11');
    // "pintado" falso: o clique passa para o de baixo (nada aqui)
    expect(pickObject(objects, 125, 120, { painted: () => false })).toBeNull();
    expect(pickObject(objects, 125, 120, { painted: () => null })).toBe('demo.s258/11');
  });

  it('duplo clique acha a folha mais funda; laço pega só os inteiros (de topo)', () => {
    const loc = locate(objects, 'demo.s258/24')!;
    const c = applyToPoint(loc.world, { x: 10, y: 20 });
    expect(pickObject(objects, c.x, c.y)).toBe('demo.s258/20');
    expect(pickLeaf(objects, c.x, c.y)).toBe('demo.s258/24');
    expect(objectsInRect(objects, { x: 90, y: 90, w: 70, h: 60 })).toEqual(['demo.s258/11']);
    expect(objectsInRect(objects, { x: 90, y: 90, w: 50, h: 60 })).toEqual([]);
  });
});

describe('cortar (crop.ts)', () => {
  it('o quadro da imagem inteira não se mexe ao puxar uma alça; arrastar desliza a imagem', () => {
    const o: Placement = { x: 100, y: 300, w: 150, h: 100, rot: 45 };
    const c = { l: 0.1, t: 0.2, r: 0.3, b: 0 };
    const f = fullFrame(o, c);
    expect(f.w).toBeCloseTo(250, 9);
    expect(f.h).toBeCloseTo(125, 9);
    expect(cropOfRegion(f, { x0: 0, y0: 0, x1: o.w, y1: o.h })).toEqual({
      l: expect.closeTo(0.1, 9),
      t: expect.closeTo(0.2, 9),
      r: expect.closeTo(0.3, 9),
      b: expect.closeTo(0, 9),
    });
    const r = cropByHandle(o, c, 'w', { x: -25, y: 0 }); // lado esquerdo até o fim da imagem
    expect(r.crop.l).toBeCloseTo(0, 9);
    expect(r.box.w).toBeCloseTo(175, 9);
    // a imagem inteira continua no mesmo lugar da TELA (canto do quadro)
    const corner = (p: Placement, cc: typeof c): Point => {
      const ff = fullFrame(p, cc);
      return applyToPoint(objectMatrix(p), { x: ff.x, y: ff.y });
    };
    expectPoint(corner(r.box, r.crop), corner(o, c), 1e-9);
    const pan = cropByPan(o, c, { x: 25, y: 0 });
    expect(pan.l).toBeCloseTo(0, 9);
    expect(pan.r).toBeCloseTo(0.4, 9);
    expect(fullFrame({ w: 10, h: 10 }, NO_CROP)).toMatchObject({ w: 10, h: 10 });
  });
});

describe('comando transformOnCanvas (doc/commands/canvas.ts)', () => {
  it('mover objeto de topo: grava x/y (0,001 pt), válido; desfazer devolve o documento', () => {
    const doc = caseDoc();
    const r = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/11', x: 120.12345, y: 90 }] });
    expect(readObject(r.doc, S, 'demo.s258/11')).toMatchObject({ x: 120.123, y: 90, w: 50, h: 40 });
    expectValid(r.doc);
    expect(r.patches.length).toBeGreaterThan(0);
  });

  it('filho de grupo GIRADO e ESPELHADO sai da caixa: o grupo se reajusta e NINGUÉM mais muda na tela', () => {
    const doc = caseDoc();
    const before = new Map(
      ['demo.s258/21', 'demo.s258/22', 'demo.s258/24', 'demo.s258/25'].map((id) => [id, world(doc, id)]),
    );
    const g1 = locate(doc.slides[S]!.objects, 'demo.s258/21')!;
    const d = { x: -60, y: 45 }; // na tela
    const target = moved(g1.object, g1.parent, d);
    const r = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/21', ...target }] });
    expectValid(r.doc);
    // o movido foi para onde a TELA mandou
    expectMatrix(world(r.doc, 'demo.s258/21'), multiply([1, 0, 0, 1, d.x, d.y], before.get('demo.s258/21')!));
    // os outros, intactos na tela (só o referencial do grupo mudou)
    for (const id of ['demo.s258/22', 'demo.s258/24', 'demo.s258/25']) expectMatrix(world(r.doc, id), before.get(id)!);
    const g = readObject(r.doc, S, 'demo.s258/20')!;
    expect(g.kind === 'group' && isTight(childrenUnion(g.children)!, g.w, g.h)).toBe(true);
    expect(g.rot).toBe(30);
    expect(g.flipH).toBe(true);
  });

  it('grupo FOLGADO (do import) só se reajusta quando um filho sai dele', () => {
    const doc = caseDoc();
    const inside = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/31', x: 100, y: 100 }] });
    expect(readObject(inside.doc, S, 'demo.s258/30')).toMatchObject({ x: 600, y: 100, w: 200, h: 200 });
    const out = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/31', x: 250, y: 50 }] });
    expect(readObject(out.doc, S, 'demo.s258/30')).toMatchObject({ x: 850, y: 150, w: 20, h: 20 });
    expectMatrix(world(out.doc, 'demo.s258/31'), [1, 0, 0, 1, 850, 150]);
  });

  it('grupo redimensionado: filhos escalam (convenção do importador), aninhados também', () => {
    const doc = caseDoc();
    const r = run(doc, transformOnCanvas, {
      slide: S,
      items: [{ id: 'demo.s258/20', x: 300, y: 200, w: 150, h: 40 }],
      label: 'Redimensionar',
    });
    expectValid(r.doc);
    expect(readObject(r.doc, S, 'demo.s258/22')).toMatchObject({ x: 90, y: 25, w: 60, h: 15 });
    expect(readObject(r.doc, S, 'demo.s258/23')).toMatchObject({ x: 0, y: 20, w: 60, h: 20 });
    expect(readObject(r.doc, S, 'demo.s258/25')).toMatchObject({ x: 30, y: 0, w: 30, h: 20 });
    const g = readObject(r.doc, S, 'demo.s258/20')!;
    expect(g.kind === 'group' && isTight(childrenUnion(g.children)!, g.w, g.h)).toBe(true);
  });

  it('imagem pronta: mudar o tamanho marca `stale`; só mover, não', () => {
    const doc = caseDoc();
    const moveOnly = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/50', x: 710 }] });
    expect((readObject(moveOnly.doc, S, 'demo.s258/50') as ShapeObject).raster!.stale).toBeUndefined();
    const resized = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/50', w: 120 }] });
    expect((readObject(resized.doc, S, 'demo.s258/50') as ShapeObject).raster!.stale).toBe(true);
    expectValid(resized.doc);
  });

  it('imagem pronta de um GRUPO acima fica `stale` quando um filho muda (o raster não o mostra mais)', () => {
    const asset = 'b0bddbff73a4d537';
    const doc = produce(caseDoc(), (d) => {
      const g = d.slides[S]!.objects.find((o) => o.id === 'demo.s258/20') as Draft<GroupObject>;
      g.raster = { asset, reason: 'shape3d' };
    });
    const r = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/24', x: 2 }] });
    const g = readObject(r.doc, S, 'demo.s258/20') as GroupObject;
    expect(g.raster).toEqual({ asset, reason: 'shape3d', stale: true });
    expectValid(r.doc);
    // mexer em outro objeto (fora do grupo) não toca o raster do grupo
    const other = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/11', x: 5 }] });
    expect((readObject(other.doc, S, 'demo.s258/20') as GroupObject).raster!.stale).toBeUndefined();
  });

  it('girar/espelhar: 0° e espelho falso SAEM do JSON; ângulo normalizado', () => {
    const doc = caseDoc();
    const a = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/11', rot: -30, flipV: true }] });
    expect(readObject(a.doc, S, 'demo.s258/11')).toMatchObject({ rot: 330, flipV: true });
    const b = run(a.doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/11', rot: 360, flipV: false }] });
    const o = readObject(b.doc, S, 'demo.s258/11')!;
    expect('rot' in o).toBe(false);
    expect('flipV' in o).toBe(false);
    expect(applyTransform({ x: 0, y: 0, w: 1, h: 1 }, { rot: 359.99999 })).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('Ctrl+arrastar = CÓPIA: originais ficam, cópias logo acima, sem identity, seleção nas cópias', () => {
    const doc = caseDoc();
    const r = run(
      doc,
      transformOnCanvas,
      {
        slide: S,
        items: [
          { id: 'demo.s258/11', x: 200, y: 100 },
          { id: 'demo.s258/21', x: -10, y: 0 },
        ],
        copy: true,
      },
      { slide: S, slides: [S], objects: ['demo.s258/11', 'demo.s258/21'] },
    );
    expectValid(r.doc);
    expect(r.selection!.objects).toHaveLength(2);
    const [ca, cg] = r.selection!.objects as [string, string];
    expect(readObject(r.doc, S, 'demo.s258/11')).toMatchObject({ x: 100, y: 100 });
    expect(readObject(r.doc, S, ca)).toMatchObject({ x: 200, y: 100, w: 50, h: 40, name: 'demo.s258/11' });
    expect('identity' in readObject(r.doc, S, ca)!).toBe(false);
    const top = r.doc.slides[S]!.objects.map((o) => o.id);
    expect(top.indexOf(ca)).toBe(top.indexOf('demo.s258/11') + 1);
    // cópia de filho fica no mesmo grupo (e o grupo se reajusta se ela sair)
    const g = readObject(r.doc, S, 'demo.s258/20')!;
    expect(g.kind === 'group' && g.children.some((c) => c.id === cg)).toBe(true);
  });

  it('objeto travado (ou dentro de grupo travado) é recusado e nada muda', () => {
    const doc = caseDoc();
    expect(() => run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/40', x: 0 }] })).toThrow(/bloqueado/);
    // grupo travado protege os filhos (e os do grupo aninhado) nos TRÊS comandos do palco
    const asset = 'b0bddbff73a4d537';
    const locked = produce(caseDoc(), (d) => {
      const g = d.slides[S]!.objects.find((o) => o.id === 'demo.s258/20') as Draft<GroupObject>;
      g.locked = true;
      g.children.push({ id: 'demo.s258/26', name: 'Foto', kind: 'image', x: 50, y: 0, w: 40, h: 30, image: { asset } });
    });
    for (const id of ['demo.s258/21', 'demo.s258/24', 'demo.s258/26']) {
      expect(() => run(locked, transformOnCanvas, { slide: S, items: [{ id, x: 5 }] }), id).toThrow(
        /Grupo girado.*bloqueado/,
      );
    }
    const img = readObject(locked, S, 'demo.s258/26')!;
    const cut = cropByHandle(img, NO_CROP, 'e', { x: 20, y: 0 });
    expect(() => run(locked, cropImage, { slide: S, id: 'demo.s258/26', ...cut })).toThrow(/bloqueado/);
    expect(() => run(locked, setAdjust, { slide: S, id: 'demo.s258/21', adjust: { adj: 1 } })).toThrow(/bloqueado/);
    // destravado, os mesmos pedidos passam
    expect(
      run(caseDoc(), setAdjust, { slide: S, id: 'demo.s258/21', adjust: { adj: 1 } }).patches.length,
    ).toBeGreaterThan(0);
  });

  it('itens com um GRUPO e um filho dele: vale o grupo — o filho anda e gira UMA vez', () => {
    const doc = caseDoc();
    const [g, c] = ['demo.s258/20', 'demo.s258/21'];
    const before = world(doc, c);
    const go = readObject(doc, S, g)!;
    for (const items of [
      [
        { id: c, x: 999, y: 999, rot: 90 },
        { id: g, x: go.x + 10, y: go.y + 5 },
      ],
      [
        { id: g, x: go.x + 10, y: go.y + 5 },
        { id: c, x: 999, y: 999, rot: 90 },
      ],
    ]) {
      const r = run(doc, transformOnCanvas, { slide: S, items });
      expectValid(r.doc);
      // o filho fica parado no referencial do grupo; na tela, anda o que o grupo andou (uma vez)
      expect(readObject(r.doc, S, c)).toMatchObject({ x: 0, y: 0, w: 40, h: 30 });
      expect(readObject(r.doc, S, c)!.rot).toBeUndefined();
      expectMatrix(world(r.doc, c), multiply([1, 0, 0, 1, 10, 5], before));
    }
    // repetido: vale o 1º
    const twice = run(doc, transformOnCanvas, {
      slide: S,
      items: [
        { id: 'demo.s258/11', x: 110 },
        { id: 'demo.s258/11', x: 500 },
      ],
    });
    expect(readObject(twice.doc, S, 'demo.s258/11')).toMatchObject({ x: 110 });
  });

  it('grupo com filhos não chega a largura/altura 0 (escalar por 0 não volta)', () => {
    const doc = caseDoc();
    expect(() => run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/20', w: 0 }] })).toThrow(/zero/);
    expect(() => run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/23', h: 0 }] })).toThrow(/zero/);
    // uma forma pode (linha reta), e um grupo pequeno também
    expect(
      readObject(
        run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/11', h: 0 }] }).doc,
        S,
        'demo.s258/11',
      )!.h,
    ).toBe(0);
    const tiny = run(doc, transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/20', w: 1 }] });
    expectValid(tiny.doc);
    expect(readObject(tiny.doc, S, 'demo.s258/22')).toMatchObject({ x: 0.6, w: 0.4 });
  });

  it('desfazer volta o documento IGUAL (história do store) depois de cada caso', async () => {
    const { createEditorStore } = await import('../src/doc/store.ts');
    const store = createEditorStore({ newUlid: seqUlid() });
    const doc = caseDoc();
    store.getState().open(doc);
    store.getState().dispatch(transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/21', x: -50, y: 90 }] });
    store.getState().dispatch(transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/20', w: 10, h: 10 }] });
    store.getState().dispatch(transformOnCanvas, { slide: S, items: [{ id: 'demo.s258/11', x: 5 }], copy: true });
    expect(store.getState().history.past).toHaveLength(3);
    while (store.getState().undo());
    expect(store.getState().doc).toEqual(doc);
  });
});

describe('comandos cropImage e setAdjust', () => {
  it('cortar grava corte + caixa numa entrada; tudo 0 tira o corte; corte que esconde tudo é recusado', () => {
    const doc = caseDoc();
    const o = readObject(doc, S, 'demo.s258/60')!;
    const r = cropByHandle(o, { l: 0.1, t: 0.2, r: 0.3, b: 0 }, 'e', { x: 120, y: 0 });
    const res = run(doc, cropImage, { slide: S, id: 'demo.s258/60', crop: r.crop, box: r.box });
    expectValid(res.doc);
    const img = readObject(res.doc, S, 'demo.s258/60')!;
    expect(img.kind === 'image' && img.image.crop!.r).toBeCloseTo(0.42, 5);
    expect(img.w).toBeCloseTo(120, 3);
    expect(img.rot).toBe(45);
    const none = run(doc, cropImage, {
      slide: S,
      id: 'demo.s258/60',
      crop: { l: 0, t: 0, r: 0, b: 0 },
      box: { x: 0, y: 0, w: 250, h: 125 },
    });
    const n = readObject(none.doc, S, 'demo.s258/60')!;
    expect(n.kind === 'image' && 'crop' in n.image).toBe(false);
    expect(() =>
      run(doc, cropImage, { slide: S, id: 'demo.s258/60', crop: { l: 0.6, t: 0, r: 0.5, b: 0 }, box: o }),
    ).toThrow(/esconder/);
    expect(() => run(doc, cropImage, { slide: S, id: 'demo.s258/11', crop: NO_CROP, box: o })).toThrow(/imagens/);
  });

  it('cortar um FILHO de grupo: para fora refaz a caixa; para dentro mantém o grupo justo; irmãos parados; raster do grupo stale', () => {
    const asset = 'b0bddbff73a4d537';
    const doc = produce(caseDoc(), (d) => {
      const g = d.slides[S]!.objects.find((o) => o.id === 'demo.s258/20') as Draft<GroupObject>;
      g.w = 120; // justo com a imagem na borda direita
      g.raster = { asset, reason: 'shape3d' };
      g.children.push({
        id: 'demo.s258/26',
        name: 'Foto',
        kind: 'image',
        x: 80,
        y: 10,
        w: 40,
        h: 20,
        image: { asset },
      });
    });
    const g0 = readObject(doc, S, 'demo.s258/20') as GroupObject;
    expect(isTight(childrenUnion(g0.children)!, g0.w, g0.h)).toBe(true);
    const sibs = ['demo.s258/21', 'demo.s258/22', 'demo.s258/24', 'demo.s258/25'];
    const before = new Map(sibs.map((id) => [id, world(doc, id)]));
    const img = readObject(doc, S, 'demo.s258/26')!;
    const parent0 = parentMatrixIn(doc, S, 'demo.s258/26');
    for (const [handle, q, w] of [
      ['n', { x: 20, y: -20 }, 120], // para FORA (corte negativo): sai por cima
      ['e', { x: 20, y: 10 }, 100], // para DENTRO: a borda direita do grupo encolhe
    ] as const) {
      const cut = cropByHandle(img, NO_CROP, handle, q);
      const r = run(doc, cropImage, { slide: S, id: 'demo.s258/26', ...cut });
      expectValid(r.doc);
      const g = readObject(r.doc, S, 'demo.s258/20') as GroupObject;
      expect(isTight(childrenUnion(g.children)!, g.w, g.h), handle).toBe(true);
      expect(g.w).toBeCloseTo(w, 2);
      expect(g.raster!.stale).toBe(true);
      for (const id of sibs) expectMatrix(world(r.doc, id), before.get(id)!);
      // a imagem foi para onde o corte mandou: a caixa nova no referencial ANTIGO do grupo, na tela
      expectMatrix(world(r.doc, 'demo.s258/26'), multiply(parent0, objectMatrix(cut.box)));
    }
  });

  it('corte IGUAL ao gravado (mesmos valores, chaves em outra ordem): nada muda, nenhuma entrada', () => {
    const doc = produce(caseDoc(), (d) => {
      const img = d.slides[S]!.objects.find((o) => o.id === 'demo.s258/60') as Draft<SceneObject>;
      // como o importador grava (b, l, r, t)
      if (img.kind === 'image') img.image = { asset: img.image.asset, crop: { b: 0, l: 0.1, r: 0.3, t: 0.2 } };
    });
    const o = readObject(doc, S, 'demo.s258/60')!;
    const same = run(doc, cropImage, { slide: S, id: 'demo.s258/60', crop: { l: 0.1, t: 0.2, r: 0.3, b: 0 }, box: o });
    expect(same.patches).toEqual([]);
    expect(same.doc).toBe(doc);
  });

  it('losango e corte deixam `stale` a imagem pronta da forma e a dos grupos acima', () => {
    const asset = 'b0bddbff73a4d537';
    const doc = produce(caseDoc(), (d) => {
      const g = d.slides[S]!.objects.find((o) => o.id === 'demo.s258/20') as Draft<GroupObject>;
      g.raster = { asset, reason: 'shape3d' };
      const n = g.children.find((c) => c.id === 'demo.s258/23') as Draft<GroupObject>;
      n.raster = { asset, reason: 'shape3d' };
      const leaf = n.children[0] as Draft<ShapeObject>;
      leaf.geometry = { preset: 'roundRect' };
      leaf.raster = { asset, reason: 'decorativeFont' };
    });
    const r = run(doc, setAdjust, { slide: S, id: 'demo.s258/24', adjust: { adj: 30000 } });
    expectValid(r.doc);
    for (const id of ['demo.s258/24', 'demo.s258/23', 'demo.s258/20']) {
      expect((readObject(r.doc, S, id) as ShapeObject | GroupObject).raster!.stale, id).toBe(true);
    }
    // fora do grupo, nada muda no raster de ninguém
    const other = run(doc, setAdjust, { slide: S, id: 'demo.s258/11', adjust: { adj: 1 } });
    expect((readObject(other.doc, S, 'demo.s258/20') as GroupObject).raster!.stale).toBeUndefined();
  });

  it('losango: muda só o ajuste pedido, arredondado; forma livre recusa', () => {
    const doc = fixtureDoc();
    const r = run(doc, setAdjust, { slide: 'demo.s256', id: 'demo.s256/3', adjust: { adj: 30000.4 } });
    expect(readObject(r.doc, 'demo.s256', 'demo.s256/3')).toMatchObject({
      geometry: { preset: 'roundRect', adjust: { adj: 30000 } },
    });
    expectValid(r.doc);
    expect(() => run(doc, setAdjust, { slide: 'demo.s257', id: 'demo.s257/9', adjust: { adj: 1 } })).toThrow(/ajustes/);
  });
});

describe('caixa justa × folgada', () => {
  it('childrenUnion usa as caixas GIRADAS', () => {
    const u = childrenUnion([{ x: 5, y: -5, w: 30, h: 40, rot: 90 } as SceneObject])!;
    expect(u).toEqual({
      x: expect.closeTo(0, 9),
      y: expect.closeTo(0, 9),
      w: expect.closeTo(40, 9),
      h: expect.closeTo(30, 9),
    });
  });

  it('a fixture tem o grupo "Next" justo (seta girada 90° e espelhada)', () => {
    const g = readObject(fixtureDoc(), 'demo.s257', 'demo.s257/7')!;
    expect(g.kind === 'group' && isTight(childrenUnion(g.children)!, g.w, g.h)).toBe(true);
    const c = corners(worldMatrixIn(fixtureDoc(), 'demo.s257', 'demo.s257/7')!, g);
    expect(c[0]).toEqual({ x: 880, y: 470 });
  });
});
