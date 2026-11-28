/**
 * Palco (E05): a ferramenta Selecionar e a de Cortar dirigidas por ponteiro (os MESMOS
 * `onPointerDown/Move/Up` que o `SlideCanvas` chama), os atalhos do palco pelo roteamento real
 * (`handleShortcut`) e os menus Girar ▾/Selecionar ▾ da faixa. Conferido: UM comando por gesto,
 * prévia só no slide montado (`preview`) com o re-render suspenso e solto, desfazer exato,
 * travado não se move, Esc cancela o arrasto.
 */
import {
  applyToPoint,
  checkProjectIntegrity,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type GroupObject,
  type ObjectId,
  type Placement,
  type SectionFile,
  type ShapeObject,
  transformedBounds,
} from '@vnbobo/format';
import { NEUTRAL_VISUAL, renderSlide, type SlideView, type VisualState } from '@vnbobo/render';
import { produce, type Draft } from 'immer';
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { canvasExt, type CanvasApi, type CanvasPointer } from '../src/canvas/api.ts';
import { createGestureStore } from '../src/canvas/gesture.ts';
import { adjustLayout, handleLayout, HANDLE_UI } from '../src/canvas/handles.ts';
import { TOOL as CROP } from '../src/canvas/tools/crop.ts';
import { cancelCanvasGesture, groupResizeVisuals, previewVisual, TOOL as SELECT } from '../src/canvas/tools/select.ts';
import { locate } from '../src/canvas/transform.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { KEY_MIN_SIDE_PT } from '../src/commands-ui/canvas.commands.ts';
import { handleShortcut } from '../src/commands-ui/shortcuts.ts';
import { worldMatrixIn } from '../src/doc/commands/canvas.ts';
import { createDoc, orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { viewSlide, readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { fakeClock, fixtureProject, seqUlid } from './support.ts';

const S = 'demo.s258';
const A = `${S}/11`; // forma solta (100,100 50×40)
const G = `${S}/20`; // grupo (300,200 100×80) com dois filhos
const G1 = `${S}/21`;
const L = `${S}/40`; // travado
const H = `${S}/41`; // oculto
const I = `${S}/60`; // imagem

const shape = (id: string, p: Partial<ShapeObject> & Placement): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#4472C4' },
  ...p,
});

function caseDoc(): EditorDoc {
  const { project, sections } = fixtureProject();
  const files = sections.map((f) => structuredClone(f)) as SectionFile[];
  const slide = files[0]!.slides.find((s) => s.id === S)!;
  const group: GroupObject = {
    id: G,
    name: 'Grupo',
    kind: 'group',
    x: 300,
    y: 200,
    w: 100,
    h: 80,
    children: [shape(G1, { x: 0, y: 0, w: 40, h: 30 }), shape(`${S}/22`, { x: 60, y: 50, w: 40, h: 30 })],
  };
  slide.objects = [
    shape(A, { x: 100, y: 100, w: 50, h: 40 }),
    group,
    shape(L, { x: 10, y: 400, w: 30, h: 30, locked: true }),
    shape(H, { x: 600, y: 50, w: 40, h: 40, hidden: true }),
    {
      id: I,
      name: 'Foto',
      kind: 'image',
      x: 600,
      y: 300,
      w: 150,
      h: 100,
      image: { asset: 'b0bddbff73a4d537', crop: { l: 0.1, t: 0, r: 0.1, b: 0 } },
    },
  ];
  return createDoc(project, files);
}

function expectValid(doc: EditorDoc): void {
  const pr = validateProject(JSON.parse(serializeDocument(doc.project)) as unknown);
  expect(pr.ok ? [] : pr.errors).toEqual([]);
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(JSON.parse(serializeDocument(f)) as unknown);
    expect(r.ok ? [] : r.errors).toEqual([]);
  }
  expect(checkProjectIntegrity(doc.project, sectionFiles(doc)).filter((i) => i.severity === 'error')).toEqual([]);
}

function expectPoint(a: { x: number; y: number }, b: { x: number; y: number }, tol = 0.002): void {
  expect(Math.abs(a.x - b.x), `x ${a.x} × ${b.x}`).toBeLessThanOrEqual(tol);
  expect(Math.abs(a.y - b.y), `y ${a.y} × ${b.y}`).toBeLessThanOrEqual(tol);
}

interface Harness {
  store: EditorStore;
  env: EditorEnv;
  api: CanvasApi;
  clock: ReturnType<typeof fakeClock>;
  doc0: EditorDoc;
  previews: Map<ObjectId, Partial<VisualState>>[];
  counters: { suspended: number; released: number };
}

/** Palco falso: o `api` que o `SlideCanvas` monta, sem DOM (escala 2 = 200 %). */
function harness(scale = 2, doc0: EditorDoc = caseDoc()): Harness {
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid() });
  store.getState().open(doc0, 'casos');
  store.getState().select({ slide: S, slides: [S], objects: [] });
  const env: EditorEnv = { store, source: null, assets: null };
  const previews: Map<ObjectId, Partial<VisualState>>[] = [];
  const counters = { suspended: 0, released: 0 };
  const api: CanvasApi = {
    env,
    get slideId() {
      return S;
    },
    get slide() {
      return viewSlide(store.getState().doc, S)!;
    },
    scale,
    gesture: createGestureStore(),
    view: () => null,
    suspendRerender: () => {
      counters.suspended++;
      let done = false;
      return () => {
        if (!done) counters.released++;
        done = true;
      };
    },
    screenToSlide: (x, y) => ({ x: x / scale, y: y / scale }),
    preview: (v) => void previews.push(new Map(v)),
    clearPreview: () => void previews.push(new Map()),
    hasLayer: () => false,
  };
  return { store, env, api, clock, doc0, previews, counters };
}

const P = (x: number, y: number, m: Partial<CanvasPointer> = {}): CanvasPointer => ({
  x,
  y,
  button: 0,
  shift: false,
  ctrl: false,
  alt: false,
  detail: 1,
  ...m,
});

/**
 * Arrasta de `a` até `b` em `steps` movimentos (como o mouse de verdade). A ferramenta é lida a
 * cada evento, como o `SlideCanvas` (que renderiza entre eles): o clique fora do Cortar sai do
 * modo e o resto do gesto vai para a Selecionar.
 */
function drag(h: Harness, a: [number, number], b: [number, number], m: Partial<CanvasPointer> = {}, steps = 5) {
  const tool = () => (h.store.getState().view.tool === 'crop' ? CROP : SELECT);
  tool().onPointerDown(P(a[0], a[1], m), h.api);
  for (let i = 1; i <= steps; i++) {
    tool().onPointerMove!(P(a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps, m), h.api);
  }
  tool().onPointerUp!(P(b[0], b[1], m), h.api);
}

const click = (h: Harness, x: number, y: number, m: Partial<CanvasPointer> = {}) => drag(h, [x, y], [x, y], m, 0);
const obj = (h: Harness, id: ObjectId) => readObject(h.store.getState().doc!, S, id)!;
const past = (h: Harness) => h.store.getState().history.past;
const sel = (h: Harness) => h.store.getState().selection.objects;
/** Translação da matriz de mundo (o canto 0,0 do objeto no slide). */
const at = (h: Harness, id: ObjectId) => {
  const m = worldMatrixIn(h.store.getState().doc!, S, id)!;
  return { x: m[4], y: m[5] };
};

const G2 = `${S}/22`; // 2º filho do grupo (60,50 40×30 → no slide 360,250)
const G3 = `${S}/23`; // 3º filho, só em `threeChildren` (0,50 40×30 → no slide 300,250)
const ASSET = 'b0bddbff73a4d537';

/** O grupo com TRÊS filhos (o 3º no canto de baixo à esquerda). */
function threeChildren(): EditorDoc {
  return produce(caseDoc(), (d) => {
    const g = d.slides[S]!.objects.find((o) => o.id === G) as Draft<GroupObject>;
    g.children.push(shape(G3, { x: 0, y: 50, w: 40, h: 30 }) as Draft<ShapeObject>);
  });
}

function key(h: Harness, k: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean } = {}) {
  const reg = createRegistry();
  const e = new KeyboardEvent('keydown', {
    key: k,
    ctrlKey: !!mods.ctrl,
    shiftKey: !!mods.shift,
    altKey: !!mods.alt,
    bubbles: true,
    cancelable: true,
  });
  return handleShortcut(e, reg, h.env);
}

afterEach(() => void cancelCanvasGesture());

describe('ferramenta Selecionar: clique, laço, grupos', () => {
  it('clique seleciona; clique no vazio limpa; Shift soma e tira', () => {
    const h = harness();
    click(h, 120, 120);
    expect(h.store.getState().selection.objects).toEqual([A]);
    expect(h.store.getState().view.focus).toBe('canvas');
    click(h, 310, 210, { shift: true });
    expect(h.store.getState().selection.objects).toEqual([A, G]);
    click(h, 310, 210, { shift: true });
    expect(h.store.getState().selection.objects).toEqual([A]);
    click(h, 500, 20);
    expect(h.store.getState().selection.objects).toEqual([]);
    expect(past(h)).toHaveLength(0);
  });

  it('laço: pega só os inteiros dentro; não vira comando', () => {
    const h = harness();
    drag(h, [90, 90], [420, 300]);
    expect(h.store.getState().selection.objects).toEqual([A, G]);
    expect(h.api.gesture!.getState().kind).toBe('idle');
    expect(past(h)).toHaveLength(0);
  });

  it('duplo clique com o editor de texto (E09): seleciona a FOLHA; quem inicia a edição é a camada `text`', () => {
    const h = harness();
    // sem a camada de texto: o duplo clique é um clique comum (o 1º nível: o grupo)
    click(h, 310, 210, { detail: 2 });
    expect(h.store.getState().selection.objects).toEqual([G]);
    h.store.getState().select({ objects: [] });
    // com a camada `text`: vai direto à forma dentro do grupo, sem ligar `editingText` (o
    // `dblclick` da camada do E09 liga, com o cursor no ponto) e sem comando
    (h.api as { hasLayer?: (id: string) => boolean }).hasLayer = (id) => id === 'text';
    click(h, 310, 210, { detail: 2 });
    expect(h.store.getState().selection.objects).toEqual([G1]);
    expect(h.store.getState().view.editingText).toBeNull();
    expect(past(h)).toHaveLength(0);
    // travado: não entra (clique comum)
    h.store.getState().select({ objects: [] });
    click(h, 20, 410, { detail: 2 });
    expect(h.store.getState().selection.objects).toEqual([L]);
  });

  it('2º clique ENTRA no grupo; arrastar com o grupo selecionado move o GRUPO; Esc sai do grupo', () => {
    const h = harness();
    click(h, 310, 210);
    expect(h.store.getState().selection.objects).toEqual([G]);
    // arrastar começando num filho do grupo selecionado: move o grupo
    drag(h, [310, 210], [330, 210]);
    expect(obj(h, G)).toMatchObject({ x: 320, y: 200 });
    expect(obj(h, G1)).toMatchObject({ x: 0, y: 0 });
    // soltar sem arrastar: entra no grupo
    click(h, 330, 210);
    expect(h.store.getState().selection.objects).toEqual([G1]);
    expect(key(h, 'Escape')).toBe('ran');
    expect(h.store.getState().selection.objects).toEqual([G]);
    expect(key(h, 'Escape')).toBe('ran');
    expect(h.store.getState().selection.objects).toEqual([]);
  });
});

describe('ferramenta Selecionar: arrastar, alças, travado, Esc', () => {
  it('arrastar = prévia no slide montado + UM comando no fim; desfazer exato', () => {
    const h = harness(2);
    drag(h, [120, 120], [145, 110]);
    const after = obj(h, A);
    expect(after).toMatchObject({ x: 125, y: 90 });
    expect(past(h)).toHaveLength(1);
    expect(past(h)[0]!.label).toBe('Mover objeto');
    // prévia: setVisual com o deslocamento NA TELA (pt do palco)
    const last = h.previews.filter((m) => m.size).at(-1)!;
    expect(last.get(A)).toMatchObject({ tx: 25, ty: -10, sx: 1, sy: 1, rot: 0 });
    expect(h.counters).toEqual({ suspended: 1, released: 1 });
    expectValid(h.store.getState().doc!);
    h.store.getState().undo();
    expect(h.store.getState().doc).toEqual(h.doc0);
  });

  it('movimento menor que 3 px de tela é clique; Shift = um eixo; Alt não quebra', () => {
    const h = harness(2);
    drag(h, [120, 120], [121, 120.5]);
    expect(past(h)).toHaveLength(0);
    drag(h, [120, 120], [160, 128], { shift: true });
    expect(obj(h, A)).toMatchObject({ x: 140, y: 100 });
    drag(h, [150, 110], [150, 130], { alt: true });
    expect(obj(h, A)).toMatchObject({ x: 140, y: 120 });
  });

  it('Ctrl+arrastar copia: o original fica e a cópia fica selecionada', () => {
    const h = harness();
    click(h, 120, 120);
    drag(h, [120, 120], [220, 120], { ctrl: true });
    expect(obj(h, A)).toMatchObject({ x: 100, y: 100 });
    const sel = h.store.getState().selection.objects;
    expect(sel).toHaveLength(1);
    expect(sel[0]).not.toBe(A);
    expect(obj(h, sel[0]!)).toMatchObject({ x: 200, y: 100, w: 50, h: 40 });
    expect(past(h).at(-1)!.label).toBe('Copiar objeto');
    // os originais não receberam prévia (as cópias são desenhadas pela camada)
    expect(h.previews.every((m) => !m.has(A))).toBe(true);
  });

  it('alça "se" redimensiona; a de rotação gira (Shift = 15°); seleção múltipla acompanha', () => {
    const h = harness(1);
    click(h, 120, 120);
    click(h, 310, 210, { shift: true });
    // canto "se" da forma A: (150, 140)
    drag(h, [150, 140], [170, 160]);
    expect(obj(h, A)).toMatchObject({ x: 100, y: 100, w: 70, h: 60 });
    // o grupo acompanhou pelos mesmos fatores (1,4 × 1,5), ancorado no próprio canto
    expect(obj(h, G)).toMatchObject({ x: 300, y: 200, w: 140, h: 120 });
    expect(past(h).at(-1)!.label).toBe('Redimensionar');
    // rotação de A: a alça fica acima do meio do lado de cima
    h.store.getState().select({ objects: [A] });
    const a = obj(h, A);
    const loc = locate(h.api.slide.objects, A)!;
    const rot = handleLayout(loc.world, a, 1).rotate!.point;
    const c = applyToPoint(loc.world, { x: a.w / 2, y: a.h / 2 });
    drag(h, [rot.x, rot.y], [c.x + 100, c.y - 2], { shift: true }); // ~89° → 90°
    expect(obj(h, A).rot).toBe(90);
    expect(past(h).at(-1)!.label).toBe('Girar');
    expectValid(h.store.getState().doc!);
  });

  it('losango num objeto GIRADO: arrastar na tela move a alça no referencial dele (um "Ajustar forma")', () => {
    const h = harness(1);
    const R = `${S}/70`;
    const rr = shape(R, { x: 500, y: 100, w: 100, h: 60, rot: 90, geometry: { preset: 'roundRect' } });
    const doc = produce(caseDoc(), (d) => void d.slides[S]!.objects.push(rr as Draft<ShapeObject>));
    h.store.getState().open(doc, 'casos');
    h.store.getState().select({ slide: S, slides: [S], objects: [R] });
    const loc = locate(h.api.slide.objects, R)!;
    const [d0] = adjustLayout(loc.world, loc.object as ShapeObject);
    // girado 90°: o eixo x LOCAL aponta para BAIXO na tela — 10 pt para baixo = x1 + 10 pt
    drag(h, [d0!.point.x, d0!.point.y], [d0!.point.x + 3, d0!.point.y + 10]);
    const g = (obj(h, R) as ShapeObject).geometry;
    // x1 = min(w, h) · adj / 100 000 (60 pt): 10,0002 → 20,0002 pt
    const adj = 'preset' in g ? g.adjust?.['adj'] : undefined;
    expect(Math.abs((adj ?? 0) - 33334)).toBeLessThanOrEqual(1);
    expect(obj(h, R)).toMatchObject({ x: 500, y: 100, w: 100, h: 60, rot: 90 });
    expect(past(h)).toHaveLength(1);
    expect(past(h)[0]!.label).toBe('Ajustar forma');
    expectValid(h.store.getState().doc!);
    h.store.getState().undo();
    expect((obj(h, R) as ShapeObject).geometry).toEqual({ preset: 'roundRect' });
  });

  it('travado: seleciona, não mostra alças e não se move (a barra avisa)', () => {
    const h = harness();
    drag(h, [20, 410], [80, 410]);
    expect(h.store.getState().selection.objects).toEqual([L]);
    expect(obj(h, L)).toMatchObject({ x: 10, y: 400 });
    expect(past(h)).toHaveLength(0);
    expect(h.store.getState().messages.at(-1)!.text).toMatch(/bloqueado/);
    expect(key(h, 'ArrowRight')).toBe('ran'); // a tecla é do palco (não rola a página); o objeto fica
    expect(obj(h, L)).toMatchObject({ x: 10 });
  });

  it('Esc no meio do arrasto cancela: nada gravado, prévia desfeita, re-render solto', () => {
    const h = harness();
    SELECT.onPointerDown(P(120, 120), h.api);
    SELECT.onPointerMove!(P(160, 150), h.api);
    expect(h.api.gesture!.getState().kind).toBe('move');
    expect(key(h, 'Escape')).toBe('ran');
    SELECT.onPointerUp!(P(160, 150), h.api);
    expect(past(h)).toHaveLength(0);
    expect(h.previews.at(-1)!.size).toBe(0);
    expect(h.counters.released).toBe(h.counters.suspended);
    expect(h.api.gesture!.getState().kind).toBe('idle');
    expect(obj(h, A)).toMatchObject({ x: 100, y: 100 });
  });

  it('"Mostrar Objetos Ocultos": oculto só é clicável com ele ligado', () => {
    const h = harness();
    click(h, 620, 70);
    expect(h.store.getState().selection.objects).toEqual([]);
    createRegistry().run('view.showHidden', h.env);
    expect(h.store.getState().view.showHidden).toBe(true);
    click(h, 620, 70);
    expect(h.store.getState().selection.objects).toEqual([H]);
  });

  it('"Selecionar Objetos": arrastar sobre um objeto faz laço (não move); Esc sai do modo', () => {
    const h = harness();
    createRegistry().run('select.objects', h.env);
    expect(canvasExt(h.store.getState().view).marqueeOnly).toBe(true);
    drag(h, [110, 110], [420, 300]);
    expect(obj(h, A)).toMatchObject({ x: 100, y: 100 });
    expect(h.store.getState().selection.objects).toEqual([G]);
    expect(key(h, 'Escape')).toBe('ran');
    expect(canvasExt(h.store.getState().view).marqueeOnly).toBe(false);
  });
});

describe('teclado do palco (roteamento real)', () => {
  it('setas 2 pt, Ctrl 0,5 pt — no sentido da tela, coalescendo numa entrada', () => {
    const h = harness();
    click(h, 120, 120);
    expect(key(h, 'ArrowRight')).toBe('ran');
    h.clock.advance(200);
    expect(key(h, 'ArrowRight')).toBe('ran');
    h.clock.advance(200);
    expect(key(h, 'ArrowDown', { ctrl: true })).toBe('ran');
    expect(obj(h, A)).toMatchObject({ x: 104, y: 100.5 });
    expect(past(h)).toHaveLength(1);
    // foco nas miniaturas: a seta é delas (não move o objeto)
    h.store.getState().setView({ focus: 'slides' });
    key(h, 'ArrowRight');
    expect(obj(h, A)).toMatchObject({ x: 104 });
  });

  it('Shift+setas mudam o tamanho; Alt+→ gira 15°; menu Girar: 90° e inverter', () => {
    const h = harness();
    click(h, 120, 120);
    key(h, 'ArrowRight', { shift: true });
    expect(obj(h, A)).toMatchObject({ x: 100, w: 52 });
    key(h, 'ArrowRight', { alt: true });
    expect(obj(h, A).rot).toBe(15);
    const reg = createRegistry();
    reg.run('object.rotate90Right', h.env);
    expect(obj(h, A).rot).toBe(105);
    reg.run('object.flipHorizontal', h.env);
    expect(obj(h, A)).toMatchObject({ rot: 255, flipH: true });
    reg.run('object.flipVertical', h.env);
    expect(obj(h, A)).toMatchObject({ rot: 105, flipH: true, flipV: true });
    expectValid(h.store.getState().doc!);
  });

  it('Selecionar Tudo (Ctrl+T no perfil português, Ctrl+A) e Tab/Shift+Tab', () => {
    const h = harness();
    h.store.getState().setView({ focus: 'canvas' });
    expect(key(h, 't', { ctrl: true })).toBe('ran');
    expect(h.store.getState().selection.objects).toEqual([A, G, L, I]); // o oculto fica de fora
    h.store.getState().select({ objects: [] });
    expect(key(h, 'Tab')).toBe('ran');
    expect(h.store.getState().selection.objects).toEqual([A]);
    expect(key(h, 'Tab')).toBe('ran');
    expect(h.store.getState().selection.objects).toEqual([G]);
    expect(key(h, 'Tab', { shift: true })).toBe('ran');
    expect(h.store.getState().selection.objects).toEqual([A]);
  });
});

describe('Cortar (ferramenta + comando)', () => {
  it('Cortar entra no modo; alça "e" corta a direita numa entrada; Enter termina', () => {
    const h = harness(1);
    click(h, 650, 350);
    expect(h.store.getState().selection.objects).toEqual([I]);
    createRegistry().run('picture.crop', h.env);
    expect(h.store.getState().view).toMatchObject({ cropping: I, tool: 'crop' });
    // alça "e" da caixa (750, 350) → 50 pt para dentro
    drag(h, [750, 350], [700, 350]);
    const img = obj(h, I);
    expect(img).toMatchObject({ x: 600, y: 300, w: 100, h: 100 });
    expect(img.kind === 'image' && img.image.crop!.r).toBeCloseTo(0.1 + 50 / 187.5, 4);
    expect(past(h).at(-1)!.label).toBe('Cortar imagem');
    expectValid(h.store.getState().doc!);
    h.store.getState().setView({ focus: 'canvas' });
    expect(key(h, 'Enter')).toBe('ran');
    expect(h.store.getState().view).toMatchObject({ cropping: null, tool: 'select' });
  });

  it('clique fora da imagem termina o corte e vale como clique da Selecionar', () => {
    const h = harness(1);
    click(h, 650, 350);
    createRegistry().run('picture.crop', h.env);
    click(h, 120, 120);
    expect(h.store.getState().view).toMatchObject({ cropping: null, tool: 'select' });
    expect(h.store.getState().selection.objects).toEqual([A]);
  });
});

describe('vários filhos de um grupo e seleção misturada', () => {
  it('com filhos selecionados, Shift+clique soma/tira o FILHO (não o grupo); clique simples fica no nível', () => {
    const h = harness(1, threeChildren());
    click(h, 310, 210); // o grupo
    click(h, 310, 210); // 2º clique: entra (G1)
    expect(sel(h)).toEqual([G1]);
    click(h, 370, 260, { shift: true });
    expect(sel(h)).toEqual([G1, G2]);
    click(h, 310, 260, { shift: true });
    expect(sel(h)).toEqual([G1, G2, G3]); // o 3º FILHO, não o grupo-pai
    click(h, 370, 260, { ctrl: true });
    expect(sel(h)).toEqual([G1, G3]); // Ctrl tira o filho
    click(h, 310, 260); // clique simples num dos selecionados: fica só ele
    expect(sel(h)).toEqual([G3]);
    click(h, 370, 260); // num irmão: o irmão (continua dentro do grupo)
    expect(sel(h)).toEqual([G2]);
    click(h, 120, 120); // fora do grupo: o objeto de topo
    expect(sel(h)).toEqual([A]);
    // Shift+clique num objeto de topo com um filho selecionado: soma no nível dele, sem o grupo
    click(h, 310, 210);
    click(h, 310, 210);
    click(h, 120, 120, { shift: true });
    expect(sel(h)).toEqual([G1, A]);
    expect(past(h)).toHaveLength(0);
  });

  it('arrastar com 2 filhos selecionados move SÓ os dois (o 3º fica parado na tela); 1 entrada; desfazer exato', () => {
    const h = harness(1, threeChildren());
    h.store.getState().select({ objects: [G1, G2] });
    const [a1, a2, a3] = [at(h, G1), at(h, G2), at(h, G3)];
    drag(h, [370, 260], [390, 270]);
    expect(sel(h)).toEqual([G1, G2]);
    expectPoint(at(h, G1), { x: a1.x + 20, y: a1.y + 10 });
    expectPoint(at(h, G2), { x: a2.x + 20, y: a2.y + 10 });
    expectPoint(at(h, G3), a3);
    // o grupo (justo) foi refeito em volta dos filhos: 120 × 80 a partir de y = 210
    expect(obj(h, G)).toMatchObject({ x: 300, y: 210, w: 120, h: 80 });
    expect(past(h)).toHaveLength(1);
    expectValid(h.store.getState().doc!);
    h.store.getState().undo();
    expect(h.store.getState().doc).toEqual(h.doc0);
  });

  it('seleção misturada [filho, grupo-pai] (vinda de fora): arrastar, setas e Alt+→ mexem o filho UMA vez', () => {
    const h = harness(1);
    h.store.getState().setView({ focus: 'canvas' });
    h.store.getState().select({ objects: [G1, G] });
    const a1 = at(h, G1);
    drag(h, [310, 210], [340, 230]);
    expect(obj(h, G)).toMatchObject({ x: 330, y: 220 });
    expect(obj(h, G1)).toMatchObject({ x: 0, y: 0 });
    expectPoint(at(h, G1), { x: a1.x + 30, y: a1.y + 20 });
    h.store.getState().select({ objects: [G1, G] });
    key(h, 'ArrowRight');
    expect(obj(h, G)).toMatchObject({ x: 332 });
    expect(obj(h, G1)).toMatchObject({ x: 0 });
    key(h, 'ArrowRight', { alt: true });
    expect(obj(h, G).rot).toBe(15);
    expect(obj(h, G1).rot).toBeUndefined();
    expectValid(h.store.getState().doc!);
  });

  it('Shift+laço em volta do grupo de um filho selecionado: fica o grupo (nunca os dois)', () => {
    const h = harness(1);
    click(h, 310, 210);
    click(h, 310, 210);
    expect(sel(h)).toEqual([G1]);
    drag(h, [90, 90], [420, 300], { shift: true });
    expect(sel(h)).toEqual([A, G]);
  });

  it('Shift+← num GRUPO para em 1 pt: os filhos não colapsam e voltam com Shift+→', () => {
    const h = harness(1);
    click(h, 310, 210);
    for (let i = 0; i < 60; i++) key(h, 'ArrowLeft', { shift: true });
    expect(obj(h, G).w).toBe(KEY_MIN_SIDE_PT);
    expect(obj(h, G2)).toMatchObject({ x: 0.6, w: 0.4 });
    for (let i = 0; i < 5; i++) key(h, 'ArrowRight', { shift: true });
    expect(obj(h, G).w).toBe(11);
    expect(obj(h, G2)).toMatchObject({ x: 6.6, w: 4.4 });
    expect(past(h)).toHaveLength(1); // as teclas seguidas coalescem
    expectValid(h.store.getState().doc!);
  });

  it('Selecionar Tudo: com o foco nas miniaturas a TECLA não é do palco (é dos SLIDES — E14); no palco, os objetos', () => {
    const h = harness();
    h.store.getState().setView({ focus: 'slides' });
    // a tecla vai ao "Selecionar todos os slides" das miniaturas (E14, como o PowerPoint): nenhum OBJETO selecionado
    expect(key(h, 'a', { ctrl: true })).toBe('ran');
    expect(sel(h)).toEqual([]);
    expect(h.store.getState().selection.slides).toEqual(orderedSlideIds(h.store.getState().doc!.project));
    // o botão da faixa age onde está o foco: no palco, todos os objetos do slide
    h.store.getState().select({ slide: S, slides: [S], objects: [] });
    h.store.getState().setView({ focus: 'canvas' });
    createRegistry().run('object.selectAll', h.env);
    expect(sel(h)).toEqual([A, G, L, I]);
    expect(h.store.getState().view.focus).toBe('canvas');
  });
});

describe('Cortar: grupo travado, clique sem arrastar', () => {
  it('imagem dentro de grupo TRAVADO: Cortar desabilitado; o modo forçado não corta (o clique vai para a Selecionar)', () => {
    const P26 = `${S}/26`;
    const doc = produce(caseDoc(), (d) => {
      const g = d.slides[S]!.objects.find((o) => o.id === G) as Draft<GroupObject>;
      g.locked = true;
      g.children.push({ id: P26, name: 'Foto', kind: 'image', x: 0, y: 50, w: 40, h: 30, image: { asset: ASSET } });
    });
    const h = harness(1, doc);
    h.store.getState().select({ objects: [P26] });
    const reg = createRegistry();
    expect(reg.isEnabled(reg.get('picture.crop')!, h.env)).toBe(false);
    reg.run('picture.crop', h.env);
    expect(h.store.getState().view.cropping).toBeNull();
    // forçado (outra seleção, outro caminho): a ferramenta não corta e volta à Selecionar
    h.store.getState().setView({ cropping: P26, tool: 'crop' });
    drag(h, [340, 265], [320, 265]); // a alça "e" da imagem
    expect(h.store.getState().view).toMatchObject({ cropping: null, tool: 'select' });
    expect(obj(h, P26)).toMatchObject({ x: 0, y: 50, w: 40, h: 30 });
    expect(past(h)).toHaveLength(0);
  });

  it('no Cortar, clique sem arrastar (na imagem ou numa alça) não grava nada', () => {
    const h = harness(1);
    click(h, 650, 350);
    createRegistry().run('picture.crop', h.env);
    click(h, 660, 340); // dentro: deslizar
    click(h, 750, 350); // na alça "e"
    drag(h, [660, 340], [661, 340.5]); // abaixo do limiar de arrasto
    expect(past(h)).toHaveLength(0);
    expect(h.store.getState().view.cropping).toBe(I);
    expect(h.api.gesture!.getState().kind).toBe('idle');
    expect(h.counters.released).toBe(h.counters.suspended);
  });
});

describe('prévia de GRUPO redimensionado = o que é gravado (render de verdade)', () => {
  const N = `${S}/23`;
  const N1 = `${S}/24`;
  /** O grupo com um filho girado 30° e um grupo aninhado girado 90° (com uma folha). */
  function turned(): EditorDoc {
    return produce(caseDoc(), (d) => {
      const g = d.slides[S]!.objects.find((o) => o.id === G) as Draft<GroupObject>;
      (g.children[0] as Draft<ShapeObject>).rot = 30;
      g.children.push({
        id: N,
        name: 'Aninhado',
        kind: 'group',
        x: 50,
        y: 5,
        w: 30,
        h: 20,
        rot: 90,
        children: [shape(N1, { x: 0, y: 0, w: 30, h: 20, flipH: true })],
      } as Draft<GroupObject>);
    });
  }

  /** O slide montado pelo MESMO render do palco, com o `preview` do `SlideCanvas` ligado nele. */
  function mountView(h: Harness): SlideView {
    const doc = h.store.getState().doc!;
    const container = document.createElement('div');
    document.body.append(container);
    const view = renderSlide(container, viewSlide(doc, S)!, {
      project: doc.project,
      assets: { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' },
      mode: 'editor',
    });
    let shown = new Set<ObjectId>();
    h.api.preview = (v) => {
      h.previews.push(new Map(v));
      for (const id of shown) if (!v.has(id)) view.get(id)!.setVisual({ ...NEUTRAL_VISUAL });
      for (const [id, s] of v) view.get(id)!.setVisual({ ...NEUTRAL_VISUAL, ...s });
      shown = new Set(v.keys());
    };
    return view;
  }

  const recorded = (h: Harness, id: ObjectId) => {
    const o = obj(h, id);
    return transformedBounds(worldMatrixIn(h.store.getState().doc!, S, id)!, o.w, o.h);
  };

  it('só largura (não proporcional): as FOLHAS vão até a pose gravada; o grupo não é escalado inteiro', () => {
    const h = harness(1, turned());
    const view = mountView(h);
    click(h, 320, 215); // o grupo (pelo filho girado)
    expect(sel(h)).toEqual([G]);
    // alça "e" do grupo (400, 240) → 50 pt para a direita: sx = 1,5, sy = 1
    SELECT.onPointerDown(P(400, 240), h.api);
    for (const x of [410, 430, 450]) SELECT.onPointerMove!(P(x, 240), h.api);
    const last = h.previews.at(-1)!;
    expect([...last.keys()].sort()).toEqual([G1, G2, N1].sort()); // folhas; nem o grupo nem o aninhado
    const live = new Map([G1, G2, N1].map((id) => [id, view.get(id)!.measuredBounds()]));
    SELECT.onPointerUp!(P(450, 240), h.api);
    expect(obj(h, G)).toMatchObject({ x: 300, w: 150, h: 80 });
    for (const id of [G1, G2, N1]) {
      const a = live.get(id)!;
      const b = recorded(h, id);
      for (const k of ['x', 'y', 'w', 'h'] as const)
        expect(Math.abs(a[k] - b[k]), `${id}.${k}`).toBeLessThanOrEqual(0.01);
    }
    // a aproximação antiga (escala do grupo inteiro) erraria o filho girado em vários pt
    const naive = renderSlide(document.createElement('div'), viewSlide(h.doc0, S)!, {
      project: h.doc0.project,
      assets: { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' },
      mode: 'editor',
    });
    const g0 = locate(viewSlide(h.doc0, S)!.objects, G)!;
    naive.get(G)!.setVisual({ ...NEUTRAL_VISUAL, ...previewVisual(g0, { x: 300, y: 200, w: 150, h: 80 }) });
    const off = naive.get(G1)!.measuredBounds();
    expect(Math.abs(off.w - recorded(h, G1).w)).toBeGreaterThan(5);
    naive.dispose();
    view.dispose();
  });

  it('proporcional (Shift) ou sem filho girado: a escala do grupo inteiro já é exata (um setVisual só)', () => {
    const h = harness(1, turned());
    click(h, 320, 215);
    drag(h, [400, 280], [450, 340], { shift: true }); // canto "se", proporcional
    expect(
      h.previews
        .filter((m) => m.size)
        .at(-1)!
        .has(G),
    ).toBe(true);
    const g = locate(viewSlide(h.doc0, S)!.objects, G)!;
    expect(groupResizeVisuals(g, { x: 300, y: 200, w: 150, h: 120 })).toBeNull(); // 1,5 × 1,5
    expect(groupResizeVisuals(g, { x: 300, y: 200, w: 150, h: 80 })!.size).toBe(3);
    // sem nenhum descendente girado fora de 0°/180°: nulo também (o caso de `caseDoc`)
    const flat = locate(viewSlide(caseDoc(), S)!.objects, G)!;
    expect(groupResizeVisuals(flat, { x: 300, y: 200, w: 150, h: 80 })).toBeNull();
    // grupo aninhado pintado pela imagem pronta (as folhas dele não aparecem): a aproximação
    const rasterDoc = produce(turned(), (d) => {
      const n = (d.slides[S]!.objects.find((o) => o.id === G) as Draft<GroupObject>).children.find(
        (c) => c.id === N,
      ) as Draft<GroupObject>;
      n.raster = { asset: ASSET, reason: 'shape3d' };
    });
    const rg = locate(viewSlide(rasterDoc, S)!.objects, G)!;
    expect(groupResizeVisuals(rg, { x: 300, y: 200, w: 150, h: 80 })).toBeNull();
  });
});

describe('faixa: Girar ▾ e Selecionar ▾', () => {
  it('os dois controles são reais e todos os itens apontam para comandos registrados', () => {
    const controls = createControlRegistry();
    const reg = createRegistry();
    for (const id of ['arrange.rotate', 'select.menu']) {
      const def = controls.get(id)!;
      expect(def.pending).toBeUndefined();
      expect(def.component).toBeTypeOf('function');
      // com ícone, a faixa adaptativa pode encolher o controle para "só ícone" (pedido 2 do E03)
      expect(def.icon, id).toBeTruthy();
    }
    for (const id of [
      'object.rotate90Right',
      'object.rotate90Left',
      'object.flipVertical',
      'object.flipHorizontal',
      'object.selectAll',
      'select.objects',
      'view.selectionPane',
      'picture.crop',
      'view.showHidden',
      'object.rotateLeft',
      'object.rotateRight',
    ]) {
      expect(reg.get(id)?.pending, id).toBeUndefined();
    }
  });

  it('alças: 8 + rotação na tela a 200 %; o tamanho é de px de tela', () => {
    const h = harness(2);
    const loc = locate(h.api.slide.objects, A)!;
    const l = handleLayout(loc.world, loc.object, 2);
    expect(l.resize).toHaveLength(8);
    expect(l.rotate!.point.y).toBeCloseTo(100 - HANDLE_UI.rotateOffsetPx / 2, 9);
  });
});
