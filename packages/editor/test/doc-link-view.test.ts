// @vitest-environment node
/**
 * V02 — marco 1 (docs/PLANO_F5.md §2): o SLIDE VISTO resolvido (`viewSlide`, `resolvedOf`, `rawSlide`,
 * `timelineSlide`), `inheritanceOf`/`dependentsOf` reais, o pseudo-slide `layout:<id>` e a escrita por
 * operações com ALCANCE (`patchObject(…, { scope })`, `removeObjectsIn`, listas), inclusive a vaga da
 * fala gravando `line.runs` do slide de origem. Fixture SINTÉTICA `vn` e o gerador de falas.
 */
import { produce, type Draft } from 'immer';
import { hasF5Fields, type Paragraph, type Run, type ShapeObject, type Slide, type TextBody } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { defineCommand } from '../src/doc/command.ts';
import { transformObjects } from '../src/doc/commands/objects.ts';
import { setBackground } from '../src/doc/commands/format.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import {
  childrenOf,
  DEFAULT_EDIT_SCOPE,
  dependentsOf,
  editScope,
  inheritanceOf,
  insertObjects,
  layoutSlideId,
  objectLink,
  OVERRIDABLE_KEYS,
  patchObject,
  placeOfObject,
  rawSlide,
  readObject,
  removeObjectsIn,
  reorderObjectsIn,
  resolvedOf,
  setEditScope,
  timelineSlide,
  viewSlide,
  walkObjects,
  writeBackground,
  type EditScope,
} from '../src/doc/slide-view.ts';
import { f5Problems, run, shown, syntheticLines, vnDoc } from './doc-link-support.ts';
import { fixtureDoc } from './support.ts';

/** Comando de teste: um patch com alcance explícito. */
const patch = defineCommand<{ slide: string; id: string; p: Record<string, unknown>; scope?: EditScope }>({
  id: 'test.patch',
  label: 'patch',
  apply(draft, a) {
    patchObject(draft, a.slide, a.id, a.p, undefined, a.scope ? { scope: a.scope } : {});
  },
});

const remove = defineCommand<{ slide: string; ids: string[]; scope?: EditScope }>({
  id: 'test.remove',
  label: 'remove',
  apply(draft, a) {
    removeObjectsIn(draft, a.slide, new Set(a.ids), a.scope ? { scope: a.scope } : {});
  },
});

describe('slide visto resolvido (marco 1)', () => {
  it('sem F5 = a MESMA referência; vinculado = o resolvido (estável, congelado, sem campos da F5)', () => {
    const plain = fixtureDoc();
    for (const id of Object.keys(plain.slides)) expect(viewSlide(plain, id)).toBe(plain.slides[id]);
    const doc = vnDoc();
    const v = viewSlide(doc, 'cena.s2') as Slide;
    expect(v).not.toBe(doc.slides['cena.s2']);
    expect(hasF5Fields(v)).toBe(false);
    expect(Object.isFrozen(v) && Object.isFrozen(v.objects) && Object.isFrozen(v.objects[0])).toBe(true);
    expect(viewSlide(doc, 'cena.s2')).toBe(v); // estável (seletores do zustand)
    // herdados da base + vagas do layout por cima
    const ids = v.objects.map((o) => o.id);
    expect(ids.slice(0, 3)).toEqual(['cena.s1/2', 'cena.s1/3', 'cena.s1/4']);
    expect(ids).toContain('layout:fala/2');
    expect(v.background).toEqual(doc.slides['cena.s1']?.background);
    // a sobrescrita aparece; a fala está na vaga
    expect(shown(doc, 'cena.s2', 'cena.s1/2', 'flipH')).toBe(true);
    const text = shown(doc, 'cena.s2', 'layout:fala/2', 'text') as TextBody;
    expect(text.paragraphs[0]?.runs.map((r) => r.text).join('')).toBe('Oi, Ana.');
  });

  it('rawSlide = o CRU; timelineSlide = objetos vistos + timeline CRUA (sem a máquina de escrever do layout)', () => {
    const doc = vnDoc();
    expect(rawSlide(doc, 'cena.s2')).toBe(doc.slides['cena.s2']);
    const v = viewSlide(doc, 'cena.s2') as Slide;
    expect(v.timeline?.main[0]?.effects.length).toBeGreaterThan(0); // sintetizada pelo layout
    const t = timelineSlide(doc, 'cena.s2') as Slide;
    expect(t.timeline).toBe(doc.slides['cena.s2']?.timeline); // o cru não tem timeline
    expect(t.objects).toBe(v.objects);
    expect(timelineSlide(doc, 'cena.s2')).toBe(t);
    const plain = fixtureDoc();
    const id = Object.keys(plain.slides)[0] as string;
    expect(timelineSlide(plain, id)).toBe(plain.slides[id]);
  });

  it('mudar a base muda o visto dos dependentes (Immer invalida) e só deles', () => {
    const doc = vnDoc();
    const before = { s2: viewSlide(doc, 'cena.s2'), s8: viewSlide(doc, 'cena.s8') };
    const r = run(doc, patch, { slide: 'cena.s1', id: 'cena.s1/3', p: { y: 10 }, scope: 'all' });
    expect(viewSlide(r.doc, 'cena.s2')).not.toBe(before.s2);
    expect(shown(r.doc, 'cena.s2', 'cena.s1/3', 'y')).toBe(10);
    expect(viewSlide(r.doc, 'cena.s8')).toBe(before.s8); // outra família (NVL)
  });

  it('base ainda não carregada: o visto mostra só os próprios (estável) e resolvedOf = null', () => {
    const doc = vnDoc();
    const { ['cena.s1']: _gone, ...rest } = doc.slides;
    const partial: EditorDoc = { ...doc, slides: rest };
    expect(resolvedOf(partial, 'cena.s2')).toBeNull();
    const v = viewSlide(partial, 'cena.s2') as Slide;
    expect(hasF5Fields(v)).toBe(false);
    expect(v.objects).toEqual([]);
    expect(viewSlide(partial, 'cena.s2')).toBe(v);
  });

  it('inheritanceOf / dependentsOf / objectLink respondem', () => {
    const doc = vnDoc();
    expect(inheritanceOf(doc, 'cena.s2', 'cena.s1/2')).toEqual({ base: 'cena.s1', overridden: true, keys: ['flipH'] });
    expect(inheritanceOf(doc, 'cena.s2', 'cena.s1/3')).toEqual({ base: 'cena.s1', overridden: false, keys: [] });
    expect(inheritanceOf(doc, 'cena.s2', 'layout:fala/2')).toMatchObject({
      base: layoutSlideId('fala'),
      layout: { id: 'fala' },
    });
    expect(inheritanceOf(doc, 'cena.s1', 'cena.s1/2')).toBeNull();
    expect(dependentsOf(doc, 'cena.s1').sort()).toEqual(['cena.s2', 'cena.s3', 'cena.s4', 'cena.s5', 'cena.s6'].sort());
    expect(dependentsOf(doc, 'cena.s7')).toEqual(['cena.s8', 'cena.s9']);
    expect(objectLink(doc, 'cena.s2', 'layout:fala/2')).toMatchObject({ origin: 'layout', slot: 'dialogue' });
    expect(objectLink(doc, 'cena.s5', 'cena.s1/2')).toMatchObject({ origin: 'inherited', definer: 'cena.s1' });
    expect(objectLink(doc, 'cena.s1', 'cena.s1/2')).toMatchObject({ origin: 'own', dependents: 5 });
  });

  it('OVERRIDABLE_KEYS = a lista ÚNICA do formato (12)', () => {
    expect([...OVERRIDABLE_KEYS].sort()).toEqual(
      ['x', 'y', 'w', 'h', 'rot', 'flipH', 'flipV', 'hidden', 'text', 'image', 'fill', 'line'].sort(),
    );
  });

  it('leitura no rascunho vê o estado atual também dos herdados (congelado)', () => {
    const doc = vnDoc();
    produce(doc, (d: Draft<EditorDoc>) => {
      const o = readObject(d, 'cena.s3', 'cena.s1/2');
      expect(o?.x).toBe(doc.slides['cena.s1']?.objects[0]?.x);
      patchObject(d, 'cena.s3', 'cena.s1/2', { x: 5 }, undefined, { scope: 'here' });
      const after = readObject(d, 'cena.s3', 'cena.s1/2');
      expect(after?.x).toBe(5);
      expect(Object.isFrozen(after)).toBe(true);
      expect(placeOfObject(d, 'cena.s3', 'cena.s1/2')).toEqual({ parent: null, index: 0, ancestors: [] });
      expect(childrenOf(d, 'cena.s3', null).map((x) => x.id)).toContain('layout:fala/2');
      const seen: string[] = [];
      walkObjects(d, 'cena.s3', (x) => seen.push(x.id));
      expect(seen).toContain('cena.s1/4');
    });
  });

  it('pseudo-slide layout:<id>: o Slide Mestre edita os objetos do layout pelas MESMAS operações', () => {
    const doc = vnDoc();
    const id = layoutSlideId('fala');
    const v = viewSlide(doc, id) as Slide;
    expect(v.objects.map((o) => o.id)).toEqual(doc.project.layouts?.[0]?.objects?.map((o) => o.id));
    expect(rawSlide(doc, id)).toBe(v);
    expect(readObject(doc, id, 'layout:fala/1')?.x).toBe(80);
    const r = run(doc, patch, { slide: id, id: 'layout:fala/1', p: { x: 90 } });
    expect(r.doc.project.layouts?.[0]?.objects?.[0]?.x).toBe(90);
    // TODAS as falas com o layout veem
    expect(shown(r.doc, 'cena.s2', 'layout:fala/1', 'x')).toBe(90);
    expect(shown(r.doc, 'cena.s5', 'layout:fala/1', 'x')).toBe(90);
    expect(Object.keys(r.doc.slides).filter((k) => r.doc.slides[k] !== doc.slides[k])).toEqual([]);
    const ins = run(
      r.doc,
      defineCommand<null>({
        id: 'test.ins',
        label: 'ins',
        apply(d) {
          insertObjects(d, id, { parent: null }, [
            { ...(doc.project.layouts?.[0]?.objects?.[0] as ShapeObject), id: 'layout:fala/9' },
          ]);
        },
      }),
      null,
    );
    expect(ins.doc.project.layouts?.[0]?.objects?.map((o) => o.id)).toContain('layout:fala/9');
    expect(f5Problems(ins.doc)).toEqual([]);
  });
});

describe('escrita com ALCANCE (patchObject) — no resolvido', () => {
  const doc12 = (): EditorDoc => syntheticLines({ scenes: [{ lines: 12 }], objects: 6 });
  const s = (n: number): string => `c.s${n}`;
  const SPRITE = 'c.s1/2';
  const xs = (doc: EditorDoc): unknown[] => Array.from({ length: 12 }, (_, i) => shown(doc, s(i + 1), SPRITE, 'x'));

  it('herdado: Só nesta fala → só a 3; Daqui em diante → 3–12; Sequência toda → as 12', () => {
    const doc = doc12();
    const old = shown(doc, s(1), SPRITE, 'x');
    const here = run(doc, patch, { slide: s(3), id: SPRITE, p: { x: 500 }, scope: 'here' }).doc;
    expect(xs(here)).toEqual(xs(doc).map((v, i) => (i === 2 ? 500 : v)));
    expect(here.slides[s(3)]?.overrides?.[SPRITE]).toEqual({ x: 500 });
    const fwd = run(doc, patch, { slide: s(3), id: SPRITE, p: { x: 500 }, scope: 'forward' }).doc;
    expect(xs(fwd)).toEqual([old, old, ...Array(10).fill(500)]);
    const all = run(doc, patch, { slide: s(3), id: SPRITE, p: { x: 500 }, scope: 'all' }).doc;
    expect(xs(all)).toEqual(Array(12).fill(500));
    expect(all.slides[s(1)]?.objects[1]?.x).toBe(500); // no slide que DEFINE
    for (const d of [here, fwd, all]) expect(f5Problems(d, { orphans: true })).toEqual([]);
  });

  it('Sequência toda limpa as cópias IGUAIS ao valor de antes; as diferentes ficam', () => {
    let doc = doc12();
    // falas 4–6 com a pose da 3 (cópias da Nova Fala), a 9 com pose própria
    doc = run(doc, patch, { slide: s(3), id: SPRITE, p: { x: 300 }, scope: 'here' }).doc;
    for (const n of [4, 5, 6]) doc = run(doc, patch, { slide: s(n), id: SPRITE, p: { x: 300 }, scope: 'here' }).doc;
    doc = run(doc, patch, { slide: s(9), id: SPRITE, p: { x: 900 }, scope: 'here' }).doc;
    const r = run(doc, patch, { slide: s(4), id: SPRITE, p: { x: 777 }, scope: 'all' }).doc;
    expect(xs(r).map((v, i) => (i === 8 ? 'própria' : v))).toEqual([
      ...Array(8).fill(777),
      'própria',
      ...Array(3).fill(777),
    ]);
    expect(shown(r, s(9), SPRITE, 'x')).toBe(900);
    for (const n of [3, 4, 5, 6]) expect(r.slides[s(n)]?.overrides).toBeUndefined();
  });

  it('próprio da BASE: Só nesta fala → as 11 dependentes continuam iguais (compensação); Sequência toda → as 12', () => {
    const doc = doc12();
    const before = xs(doc);
    const here = run(doc, patch, { slide: s(1), id: SPRITE, p: { x: 640 }, scope: 'here' }).doc;
    expect(xs(here)).toEqual([640, ...before.slice(1)]);
    // ADV: os 11 são dependentes DIRETOS — cada um ganhou a compensação
    for (let n = 2; n <= 12; n++) expect(here.slides[s(n)]?.overrides?.[SPRITE]).toEqual({ x: before[0] });
    const all = run(doc, patch, { slide: s(1), id: SPRITE, p: { x: 640 }, scope: 'all' }).doc;
    expect(xs(all)).toEqual(Array(12).fill(640));
    expect(f5Problems(here)).toEqual([]);
  });

  it('cadeia NVL: Só nesta fala = só a 3 (compensação na seguinte); Daqui em diante grava só na 3 (desce sozinho)', () => {
    const doc = syntheticLines({ scenes: [{ lines: 10, kind: 'nvl' }] });
    const before = Array.from({ length: 10 }, (_, i) => shown(doc, s(i + 1), SPRITE, 'x'));
    const here = run(doc, patch, { slide: s(3), id: SPRITE, p: { x: 50 }, scope: 'here' }).doc;
    expect(Array.from({ length: 10 }, (_, i) => shown(here, s(i + 1), SPRITE, 'x'))).toEqual(
      before.map((v, i) => (i === 2 ? 50 : v)),
    );
    expect(here.slides[s(4)]?.overrides?.[SPRITE]).toEqual({ x: before[0] });
    const fwd = run(doc, patch, { slide: s(3), id: SPRITE, p: { x: 50 }, scope: 'forward' }).doc;
    expect(Array.from({ length: 10 }, (_, i) => shown(fwd, s(i + 1), SPRITE, 'x'))).toEqual(
      before.map((v, i) => (i >= 2 ? 50 : v)),
    );
    const written = Object.keys(fwd.slides).filter((k) => fwd.slides[k] !== doc.slides[k]);
    expect(written).toEqual([s(3)]);
  });

  it('chave NÃO sobrescrevível num herdado: recusa fora de "Sequência toda" (com a explicação); nome vai a quem define', () => {
    const doc = doc12();
    expect(() =>
      run(doc, patch, { slide: s(3), id: SPRITE, p: { geometry: { preset: 'ellipse' } }, scope: 'here' }),
    ).toThrow(/Sequência toda|Desvincule/);
    const all = run(doc, patch, { slide: s(3), id: SPRITE, p: { geometry: { preset: 'ellipse' } }, scope: 'all' }).doc;
    expect((all.slides[s(1)]?.objects[1] as ShapeObject).geometry).toEqual({ preset: 'ellipse' });
    const named = run(doc, patch, { slide: s(3), id: SPRITE, p: { name: 'Ana' }, scope: 'here' }).doc;
    expect(named.slides[s(1)]?.objects[1]?.name).toBe('Ana');
  });

  it('objeto do LAYOUT: Sequência toda = sobrescrita na RAIZ da cena (outra cena com o mesmo layout intacta); layout = o Slide Mestre', () => {
    const doc = syntheticLines({ scenes: [{ lines: 5 }, { lines: 5 }] });
    const box = 'layout:fala/1';
    const scene = (d: EditorDoc, from: number): unknown[] =>
      Array.from({ length: 5 }, (_, i) => shown(d, s(from + i), box, 'y'));
    const all = run(doc, patch, { slide: s(3), id: box, p: { y: 10 }, scope: 'all' }).doc;
    expect(scene(all, 1)).toEqual(Array(5).fill(10));
    expect(scene(all, 6)).toEqual(scene(doc, 6));
    expect(all.slides[s(1)]?.overrides?.[box]).toEqual({ y: 10 });
    const lay = run(doc, patch, { slide: s(3), id: box, p: { y: 20 }, scope: 'layout' }).doc;
    expect([...scene(lay, 1), ...scene(lay, 6)]).toEqual(Array(10).fill(20));
    expect(Object.keys(lay.slides).filter((k) => lay.slides[k] !== doc.slides[k])).toEqual([]);
    const here = run(doc, patch, { slide: s(3), id: box, p: { y: 30 }, scope: 'here' }).doc;
    expect(scene(here, 1)).toEqual(scene(doc, 1).map((v, i) => (i === 2 ? 30 : v)));
    for (const d of [all, lay, here]) expect(f5Problems(d)).toEqual([]);
  });

  it('o alcance padrão vem do seletor (setEditScope) e os comandos das tarefas (transformObjects) seguem', () => {
    expect(editScope()).toBe(DEFAULT_EDIT_SCOPE);
    const doc = doc12();
    try {
      setEditScope('here');
      const r = run(doc, transformObjects, { slide: s(5), items: [{ id: SPRITE, x: 333 }] }).doc;
      expect(shown(r, s(5), SPRITE, 'x')).toBe(333);
      expect(shown(r, s(6), SPRITE, 'x')).toBe(shown(doc, s(6), SPRITE, 'x'));
    } finally {
      setEditScope(DEFAULT_EDIT_SCOPE);
    }
  });

  it('desfazer devolve o documento igual (toEqual) em todos os alcances', async () => {
    const { applyPatches } = await import('immer');
    const doc = doc12();
    for (const scope of ['here', 'forward', 'all'] as const) {
      for (const [slide, id] of [
        [s(3), SPRITE],
        [s(1), SPRITE],
        [s(4), 'layout:fala/1'],
      ] as const) {
        const r = run(doc, patch, { slide, id, p: { x: 1, y: 2 }, scope });
        expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
      }
    }
  });
});

describe('vaga da fala e Fala v0 (a fala é DADO do slide de origem)', () => {
  it('digitar na vaga dialogue (ADV) grava line.runs do slide, nunca overrides.text da vaga', () => {
    const doc = vnDoc();
    const o = readObject(doc, 'cena.s2', 'layout:fala/2') as ShapeObject;
    const text = o.text as TextBody;
    const p0 = text.paragraphs[0] as TextBody['paragraphs'][number];
    const body: TextBody = {
      ...text,
      paragraphs: [
        {
          ...p0,
          runs: [
            { ...(p0.runs[0] as Run), text: 'Olá, ' },
            { ...(p0.runs[0] as Run), text: 'Ana', bold: true },
          ],
        },
      ],
    };
    const r = run(doc, setTextBody, { slide: 'cena.s2', id: 'layout:fala/2', text: body });
    expect(r.doc.slides['cena.s2']?.line?.runs).toEqual([{ text: 'Olá, ' }, { text: 'Ana', bold: true }]);
    expect(r.doc.slides['cena.s2']?.overrides?.['layout:fala/2']).toBeUndefined();
    expect(f5Problems(r.doc)).toEqual([]);
  });

  it('NVL: o parágrafo i grava a fala i da página (no slide de ORIGEM); o "Nome: " sai', () => {
    const doc = vnDoc();
    const o = readObject(doc, 'cena.s8', 'layout:nvl/1') as ShapeObject;
    const text = o.text as TextBody;
    expect(text.paragraphs.map((p) => p.runs.map((r) => r.text).join(''))).toEqual([
      'Era uma vez uma cidade.',
      'Ana: Eu lembro.',
    ]);
    const edited: TextBody = {
      ...text,
      paragraphs: text.paragraphs.map((p, i) =>
        i === 0 ? { ...p, runs: [{ ...(p.runs[0] as Run), text: 'Era uma vez outra cidade.' }] } : p,
      ),
    };
    const r = run(doc, setTextBody, { slide: 'cena.s8', id: 'layout:nvl/1', text: edited });
    expect(r.doc.slides['cena.s7']?.line?.runs).toEqual([{ text: 'Era uma vez outra cidade.' }]);
    expect(r.doc.slides['cena.s8']?.line?.runs).toEqual([{ text: 'Eu lembro.' }]);
  });

  it('chat: a mensagem (ID sintético) grava a fala dela', () => {
    const doc = vnDoc();
    const v = viewSlide(doc, 'cena.s11') as Slide;
    const msgs = v.objects.filter((o) => o.kind === 'shape' && o.text?.role === 'dialogue');
    expect(msgs).toHaveLength(2);
    const first = msgs[0] as ShapeObject;
    const t = first.text as TextBody;
    const p0 = t.paragraphs[0] as Paragraph;
    const edited: TextBody = { ...t, paragraphs: [{ ...p0, runs: [{ ...(p0.runs[0] as Run), text: 'Onde?' }] }] };
    const r = run(doc, setTextBody, { slide: 'cena.s11', id: first.id, text: edited });
    expect(r.doc.slides['cena.s10']?.line?.runs).toEqual([{ text: 'Onde?' }]);
  });

  it('Fala v0 num vinculado: o texto da caixa é SÓ desta fala, qualquer que seja o alcance', () => {
    // vinculado sem layout: a caixa com role é herdada da base
    let doc = syntheticLines({ scenes: [{ lines: 4 }] });
    const base = doc.slides['c.s1'] as Slide;
    const box: ShapeObject = {
      id: 'c.s1/50',
      name: 'Caixa',
      kind: 'shape',
      x: 10,
      y: 400,
      w: 900,
      h: 100,
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
      text: {
        insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
        anchor: 't',
        wrap: true,
        autofit: 'none',
        paragraphs: [{ runs: [{ text: 'fala', font: 'Arimo', size: 20, color: '#000000' }] }],
        role: 'dialogue',
      },
    };
    const slides = {
      ...doc.slides,
      'c.s1': { ...base, layout: null, objects: [...base.objects, box] },
    } as EditorDoc['slides'];
    doc = { ...doc, slides };
    const body: TextBody = {
      ...(box.text as TextBody),
      paragraphs: [{ runs: [{ text: 'nova', font: 'Arimo', size: 20, color: '#000000' }] }],
    };
    const r = run(doc, patchWithScope, { slide: 'c.s3', id: box.id, text: body, scope: 'forward' }).doc;
    expect(shown(r, 'c.s3', box.id, 'text')).toEqual(body);
    expect(shown(r, 'c.s4', box.id, 'text')).toEqual(box.text);
    expect(Object.keys(r.slides).filter((k) => r.slides[k] !== doc.slides[k])).toEqual(['c.s3']);
  });
});

const patchWithScope = defineCommand<{ slide: string; id: string; text: TextBody; scope: EditScope }>({
  id: 'test.patchText',
  label: 'texto',
  apply(draft, a) {
    patchObject(draft, a.slide, a.id, { text: a.text }, 'shape', { scope: a.scope });
  },
});

describe('plano de fundo com ALCANCE (o cru do vinculado grava o marcador da herança)', () => {
  const doc12 = (): EditorDoc => syntheticLines({ scenes: [{ lines: 12 }], objects: 6 });
  const s = (n: number): string => `c.s${n}`;
  const RED = { type: 'solid', color: '#FF0000' } as const;
  const bgs = (doc: EditorDoc): string[] =>
    Array.from({ length: 12 }, (_, i) => JSON.stringify(viewSlide(doc, s(i + 1))?.background));
  const bg = defineCommand<{ slide: string; scope?: EditScope }>({
    id: 'test.bg',
    label: 'fundo',
    apply(draft, a) {
      writeBackground(draft, a.slide, RED, a.scope ? { scope: a.scope } : {});
    },
  });

  it('Só nesta fala → só a 3 (fundo próprio); Daqui em diante → 3–12; Sequência toda → na base; a base: compensação', () => {
    const doc = doc12();
    const old = JSON.stringify(viewSlide(doc, s(1))?.background);
    const red = JSON.stringify(RED);
    const here = run(doc, bg, { slide: s(3), scope: 'here' }).doc;
    expect(bgs(here)).toEqual(bgs(doc).map((v, i) => (i === 2 ? red : v)));
    expect(here.slides[s(3)]?.inherits).toEqual({ from: s(1), ownBackground: true });
    const fwd = run(doc, bg, { slide: s(3), scope: 'forward' }).doc;
    expect(bgs(fwd)).toEqual([old, old, ...Array(10).fill(red)]);
    const all = run(doc, bg, { slide: s(3), scope: 'all' }).doc;
    expect(bgs(all)).toEqual(Array(12).fill(red));
    expect(all.slides[s(1)]?.background).toEqual(RED);
    expect(all.slides[s(3)]?.inherits?.ownBackground).toBeUndefined();
    // a base, Só nesta fala: as 11 que herdam ficam com o fundo de antes (fundo próprio de compensação)
    const baseHere = run(doc, bg, { slide: s(1), scope: 'here' }).doc;
    expect(bgs(baseHere)).toEqual([red, ...Array(11).fill(old)]);
    // Sequência toda depois de um "só nesta fala": a cópia igual ao de antes volta a herdar
    const twice = run(here, bg, { slide: s(5), scope: 'all' }).doc;
    expect(bgs(twice)).toEqual(Array(12).fill(red));
    for (const d of [here, fwd, all, baseHere, twice]) expect(f5Problems(d)).toEqual([]);
    // slide sem vínculo e sem dependentes: direto, como na F4
    const plain = fixtureDoc();
    const first = Object.keys(plain.slides)[0] as string;
    const r = run(plain, bg, { slide: first });
    expect(r.doc.slides[first]?.background).toEqual(RED);
    expect(hasF5Fields(r.doc.slides[first] as Slide)).toBe(false);
  });

  it('Formatar Plano de Fundo (o comando da faixa) num vinculado: válido, só pelo alcance', () => {
    const doc = doc12();
    setEditScope('here');
    try {
      const r = run(doc, setBackground, { slides: [s(4)], fill: RED });
      expect(r.doc.slides[s(4)]?.inherits?.ownBackground).toBe(true);
      expect(f5Problems(r.doc)).toEqual([]);
      const allR = run(doc, setBackground, { all: true, fill: RED });
      expect(bgs(allR.doc)).toEqual(Array(12).fill(JSON.stringify(RED)));
      expect(f5Problems(allR.doc)).toEqual([]);
    } finally {
      setEditScope(DEFAULT_EDIT_SCOPE);
    }
  });
});

describe('listas num vinculado', () => {
  const s = (n: number): string => `c.s${n}`;

  it('excluir herdado: aqui = removed; daqui em diante = trecho; sequência toda = no slide que define (limpa os descendentes)', () => {
    const doc = syntheticLines({ scenes: [{ lines: 6 }], objects: 4 });
    // a fala 4 sobrescreve o objeto (vai ficar órfã se ele sair da base)
    const prepared = run(doc, patch, { slide: s(4), id: 'c.s1/2', p: { x: 1 }, scope: 'here' }).doc;
    const here = run(prepared, remove, { slide: s(3), ids: ['c.s1/2'], scope: 'here' }).doc;
    expect(here.slides[s(3)]?.removed).toEqual(['c.s1/2']);
    expect(shown(here, s(3), 'c.s1/2', 'x')).toBeUndefined();
    expect(shown(here, s(5), 'c.s1/2', 'x')).toBeDefined();
    const fwd = run(prepared, remove, { slide: s(3), ids: ['c.s1/2'], scope: 'forward' }).doc;
    for (let n = 3; n <= 6; n++) expect(shown(fwd, s(n), 'c.s1/2', 'x')).toBeUndefined();
    expect(shown(fwd, s(2), 'c.s1/2', 'x')).toBeDefined();
    expect(fwd.slides[s(4)]?.overrides).toBeUndefined();
    const all = run(prepared, remove, { slide: s(3), ids: ['c.s1/2'], scope: 'all' }).doc;
    for (let n = 1; n <= 6; n++) expect(shown(all, s(n), 'c.s1/2', 'x')).toBeUndefined();
    expect(all.slides[s(4)]?.overrides).toBeUndefined();
    for (const d of [here, fwd, all]) expect(f5Problems(d, { orphans: true })).toEqual([]);
  });

  it('próprios de um vinculado: inserir/reordenar só entre os próprios; herdados não mudam de ordem', () => {
    const doc = syntheticLines({ scenes: [{ lines: 3 }], objects: 3 });
    const own = (id: string): ShapeObject => ({ ...(doc.slides['c.s1']?.objects[0] as ShapeObject), id, name: id });
    const r = run(
      doc,
      defineCommand<null>({
        id: 'test.list',
        label: 'list',
        apply(d) {
          insertObjects(d, s(2), { parent: null, index: 0 }, [own('c.s2/1'), own('c.s2/2')]);
          const ids = childrenOf(d, s(2), null).map((o) => o.id);
          const i1 = ids.indexOf('c.s2/1');
          const swapped = [...ids];
          swapped[i1] = 'c.s2/2';
          swapped[i1 + 1] = 'c.s2/1';
          expect(reorderObjectsIn(d, s(2), null, swapped)).toBe(true);
          const bad = [...ids].reverse();
          expect(() => reorderObjectsIn(d, s(2), null, bad)).toThrow(/herdados/);
        },
      }),
      null,
    ).doc;
    expect(r.slides[s(2)]?.objects.map((o) => o.id)).toEqual(['c.s2/2', 'c.s2/1']);
    const top = viewSlide(r, s(2))?.objects.map((o) => o.id) ?? [];
    expect(top.indexOf('c.s2/2')).toBeGreaterThan(top.indexOf('c.s1/99'));
    expect(top.indexOf('c.s2/1')).toBeLessThan(top.indexOf('layout:fala/1'));
    expect(f5Problems(r)).toEqual([]);
  });
});
