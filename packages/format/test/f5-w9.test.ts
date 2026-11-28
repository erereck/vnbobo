/**
 * F5 — pedidos da ONDA 1 (W9) ao formato, um caso SINTÉTICO por pedido (o caso que falhava):
 * entrada da caixa no `remapLayoutIds` (V05), retrato da vaga mantendo o quadro do modelo e com texto
 * alternativo (V07a), código de aviso da caixa ambígua (I01) e o `Intl.Segmenter` reaproveitado nas
 * partes de texto (P01: o resultado não muda).
 */
import { describe, expect, it } from 'vitest';
import {
  checkProjectIntegrity,
  emptyProject,
  findObject,
  forEachLayoutReference,
  iterationUnits,
  remapLayoutIds,
  resolveSlide,
  WARNING_CODES,
  type ImageObject,
  type LayoutDef,
  type LayoutEffect,
  type DialogueLine,
  type Paragraph,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideLookup,
  type TextBody,
} from '../src/index.ts';

const A = 'aaaaaaaaaaaaaaaa';
const B = 'bbbbbbbbbbbbbbbb';

const text = (t: string): TextBody => ({
  insets: { l: 0, t: 0, r: 0, b: 0 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ runs: [{ text: t, font: 'X', size: 14, color: '#FFFFFF' }] }],
});
const shape = (id: string, extra: Partial<ShapeObject> = {}): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x: 10,
  y: 10,
  w: 50,
  h: 50,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#FF0000' },
  ...extra,
});
const slide = (id: string, extra: Partial<Slide> = {}): Slide => ({
  id,
  hidden: false,
  background: { type: 'solid', color: '#000000' },
  objects: [],
  advance: { onClick: false },
  ...extra,
});
const asset = (file: string) => ({
  kind: 'image' as const,
  mime: 'image/png',
  file,
  bytes: 1,
  originalName: file,
  origin: [],
});
function world(slides: Slide[], extra: Partial<Project>) {
  const map = new Map(slides.map((s) => [s.id, s] as const));
  const project = {
    ...emptyProject('p', 'P', 'c', (slides[0] as Slide).id),
    assets: { [A]: asset('assets/a.png'), [B]: asset('assets/b.png') },
    ...extra,
  } as Project;
  project.chapters[0]!.sections = [{ id: 'm', title: 'm', file: 'chapters/c/m.json', slides: slides.map((s) => s.id) }];
  const section: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'm', slides };
  const lookup: SlideLookup = (id) => map.get(id);
  return { project, section, lookup };
}
const FADE: LayoutEffect = {
  class: 'entr',
  presetId: 10,
  presetSubtype: 0,
  behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
};

describe('remapLayoutIds / forEachLayoutReference: a entrada da caixa (pedido 1 da V05)', () => {
  const L: LayoutDef = {
    id: 'rt',
    name: 'Retrato e tecla',
    objects: [shape('layout:rt/1', { text: text('modelo') }), shape('layout:rt/5')],
    slots: [{ role: 'dialogue', object: 'layout:rt/1' }],
    entrances: [{ object: 'layout:rt/5', effect: FADE, delayMs: 100 }],
  };

  it('duplicar o layout com o mapa dos IDs leva a entrada junto (antes ficava no objeto do ORIGINAL)', () => {
    const map = new Map([
      ['layout:rt/1', 'layout:rt2/1'],
      ['layout:rt/5', 'layout:rt2/5'],
    ]);
    const copy = { ...remapLayoutIds(L, { objects: map }), id: 'rt2', name: 'Cópia' };
    expect(copy.entrances?.[0]?.object).toBe('layout:rt2/5');
    expect(copy.slots?.[0]?.object).toBe('layout:rt2/1');
    // o original não muda (cópia)
    expect(L.entrances?.[0]?.object).toBe('layout:rt/5');
    const w = world([slide('c.s1', { layout: 'rt2', line: { runs: [{ text: 'oi' }] } })], { layouts: [L, copy] });
    expect(checkProjectIntegrity(w.project, [w.section]).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('a entrada aparece no percurso das referências do layout', () => {
    const refs: string[] = [];
    forEachLayoutReference(L, (r) => {
      if (!r.definition) refs.push(`${r.where}:${r.id}`);
    });
    expect(refs).toContain('layout.entrance:layout:rt/5');
  });
});

describe('vaga de retrato: troca só a imagem e ganha texto alternativo (pedidos 1 e 2 da V07a)', () => {
  const insets = { l: -0.07, t: -0.07, r: -0.07, b: 0 };
  const layoutWith = (portrait: SceneObject): LayoutDef => ({
    id: 'v',
    name: 'Vaga',
    objects: [shape('layout:v/1', { text: text('modelo') }), portrait],
    slots: [
      { role: 'dialogue', object: 'layout:v/1' },
      { role: 'portrait', object: portrait.id },
    ],
  });
  const resolved = (l: LayoutDef, line: DialogueLine) => {
    const w = world([slide('c.s1', { layout: 'v', line })], {
      layouts: [l],
      characters: [{ id: 'ana', name: 'Ana', icon: B }],
    });
    expect(checkProjectIntegrity(w.project, [w.section]).filter((i) => i.severity === 'error')).toEqual([]);
    return resolveSlide(w.project, 'c.s1', w.lookup).slide;
  };

  it('FORMA com preenchimento de imagem: mantém stretchInsets/tile/rotateWithShape do modelo e troca só o asset', () => {
    const model = shape('layout:v/3', {
      fill: {
        type: 'image',
        image: { asset: A, crop: { l: 0.1, t: 0, r: 0, b: 0 } },
        mode: 'stretch',
        stretchInsets: insets,
        rotateWithShape: true,
      },
    });
    const s = resolved(layoutWith(model), { speaker: 'ana', runs: [{ text: 'oi' }] });
    const o = findObject(s.objects, 'layout:v/3')?.object as ShapeObject;
    expect(o.fill).toEqual({
      type: 'image',
      image: { asset: B },
      mode: 'stretch',
      stretchInsets: insets,
      rotateWithShape: true,
    });
    // ladrilho do modelo também fica
    const tiled = shape('layout:v/3', {
      fill: {
        type: 'image',
        image: { asset: A },
        mode: 'tile',
        tile: { offsetX: 0, offsetY: 0, w: 10, h: 10, align: 'tl', flip: 'none' },
      },
    });
    const t = findObject(resolved(layoutWith(tiled), { speaker: 'ana', runs: [{ text: 'oi' }] }).objects, 'layout:v/3')
      ?.object as ShapeObject;
    expect(t.fill).toMatchObject({ type: 'image', image: { asset: B }, mode: 'tile', tile: { w: 10, h: 10 } });
  });

  it('FORMA sem imagem no modelo: imagem esticada (como antes)', () => {
    const s = resolved(layoutWith(shape('layout:v/3')), { speaker: 'ana', runs: [{ text: 'oi' }] });
    expect((findObject(s.objects, 'layout:v/3')?.object as ShapeObject).fill).toEqual({
      type: 'image',
      image: { asset: B },
      mode: 'stretch',
    });
  });

  it('IMAGEM: mantém alpha/colorOps do modelo; o que é da imagem do modelo (crop, svg) sai', () => {
    const model: ImageObject = {
      id: 'layout:v/3',
      name: 'Retrato',
      kind: 'image',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      image: { asset: A, alpha: 0.5, colorOps: [{ op: 'grayscale' }], crop: { l: 0.2, t: 0, r: 0, b: 0 }, svg: A },
    };
    const o = findObject(resolved(layoutWith(model), { speaker: 'ana', runs: [{ text: 'oi' }] }).objects, 'layout:v/3')
      ?.object as ImageObject;
    expect(o.image).toEqual({ asset: B, alpha: 0.5, colorOps: [{ op: 'grayscale' }] });
  });

  it('texto alternativo = o NOME MOSTRADO quando o modelo não tem; "???" continua "???"; o do modelo vence', () => {
    const plain = shape('layout:v/3');
    const alt = (l: LayoutDef, line: DialogueLine) =>
      (findObject(resolved(l, line).objects, 'layout:v/3')?.object as ShapeObject).alt;
    expect(alt(layoutWith(plain), { speaker: 'ana', runs: [{ text: 'oi' }] })).toBe('Ana');
    expect(alt(layoutWith(plain), { speaker: 'ana', name: '???', runs: [{ text: 'oi' }] })).toBe('???');
    expect(alt(layoutWith({ ...plain, alt: 'Quem fala' }), { speaker: 'ana', runs: [{ text: 'oi' }] })).toBe(
      'Quem fala',
    );
    // sem retrato a vaga some (nada muda)
    const none = findObject(
      resolved(layoutWith(plain), { runs: [{ text: 'narração' }] }).objects,
      'layout:v/3',
    )?.object;
    expect(none?.hidden).toBe(true);
    expect(none?.alt).toBeUndefined();
  });
});

describe('catálogo de avisos: caixa de fala ambígua (pedido 1 da I01)', () => {
  it('text.roleAmbiguous existe com severidade info', () => {
    expect(WARNING_CODES['text.roleAmbiguous'].severity).toBe('info');
    expect(WARNING_CODES['text.roleAmbiguous'].description).toMatch(/^Papel de fala ambíguo/);
  });
});

describe('partes de texto com o Segmenter reaproveitado (pedido 4 da P01)', () => {
  it('o mesmo resultado em chamadas seguidas, com grafemas compostos', () => {
    const ps: Paragraph[] = [
      { runs: [{ text: 'Olá 👍🏽 mãe', font: 'X', size: 10, color: '#000000' }] },
      { runs: [{ text: 'é ok', font: 'X', size: 10, color: '#000000' }] },
    ];
    const first = iterationUnits(ps, 'letter');
    for (let i = 0; i < 5; i++) expect(iterationUnits(ps, 'letter')).toEqual(first);
    // Olá(3) + emoji com tom (1) + mãe(3) = 7 no 1º; é com acento combinado (1) + ok(2) = 3 no 2º
    expect(first.filter((u) => u.paragraph === 0)).toHaveLength(7);
    expect(first.filter((u) => u.paragraph === 1)).toHaveLength(3);
    expect(iterationUnits(ps, 'word').map((u) => u.end - u.start)).toEqual([3, 4, 3, 2, 2]);
  });
});
