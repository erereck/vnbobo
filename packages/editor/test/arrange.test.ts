// @vitest-environment node
/**
 * E06 — Organizar (`doc/commands/arrange.ts`): Agrupar/Desagrupar mantêm a matriz de MUNDO de cada
 * objeto (critério: 50 objetos aleatórios girados/espelhados em grupos aninhados, 1e-6), regras do
 * PowerPoint (mesmo pai, travado, lugar do grupo, herança ao desagrupar, avisos), Alinhar/Distribuir
 * pela caixa GIRADA no slide (filho de grupo girado anda na direção certa) e o Pincel de Formatação.
 * Depois de cada comando: válido + integridade; desfazer = documento igual.
 */
import {
  emptySlide,
  transformedBounds,
  type GroupObject,
  type Matrix2D,
  type ObjectId,
  type SceneObject,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { applyPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import { CommandError, runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  alignObjects,
  formatObjects,
  formatOf,
  groupObjects,
  ungroupObjects,
  type AlignOp,
} from '../src/doc/commands/arrange.ts';
import { worldMatrixOf } from '../src/doc/commands/objects.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION, type Selection } from '../src/doc/selection.ts';
import { childrenOf, placeOfObject, readObject, walkObjects } from '../src/doc/slide-view.ts';
import { docProblems, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const SLIDE = 'a.s10';

function ctxOf(selection: Selection = EMPTY_SELECTION, newUlid = seqUlid()): CommandContext {
  return { selection, newUlid, now: 0 };
}

/** Roda e confere: válido, integridade e desfazer = igual. */
function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A, ctx = ctxOf()) {
  const r = runCommand(doc, cmd, args, ctx);
  expect(docProblems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

/** Gerador determinístico (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shape = (id: string, r: () => number): ShapeObject => {
  const o: ShapeObject = {
    id,
    name: `Forma ${id.split('/')[1]}`,
    kind: 'shape',
    x: Math.round(r() * 800 * 1000) / 1000,
    y: Math.round(r() * 450 * 1000) / 1000,
    w: Math.round((5 + r() * 150) * 1000) / 1000,
    h: Math.round((5 + r() * 90) * 1000) / 1000,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#3366CC' },
  };
  if (r() < 0.6) o.rot = Math.round(r() * 3600) / 10 || 7;
  if (r() < 0.3) o.flipH = true;
  if (r() < 0.3) o.flipV = true;
  return o;
};

/** O projeto sintético com 50 objetos aleatórios no slide `a.s10` (alguns em grupos aninhados). */
function randomDoc(seed: number): { doc: EditorDoc; leaves: ObjectId[] } {
  const r = rng(seed);
  const leaves: ObjectId[] = [];
  let n = 0;
  const leaf = (): ShapeObject => {
    const s = shape(`${SLIDE}/${++n}`, r);
    leaves.push(s.id);
    return s;
  };
  const group = (children: SceneObject[]): GroupObject => {
    const g: GroupObject = {
      id: `${SLIDE}/${++n}`,
      name: `Agrupar ${n}`,
      kind: 'group',
      x: Math.round(r() * 300),
      y: Math.round(r() * 200),
      w: 400,
      h: 300,
      children,
    };
    if (r() < 0.7) g.rot = Math.round(r() * 3600) / 10 || 30;
    if (r() < 0.4) g.flipH = true;
    if (r() < 0.4) g.flipV = true;
    return g;
  };
  const objects: SceneObject[] = [];
  while (leaves.length < 50) {
    const k = r();
    if (k < 0.55) objects.push(leaf());
    else if (k < 0.85) objects.push(group([leaf(), leaf(), leaf()]));
    else objects.push(group([leaf(), group([leaf(), leaf()]), leaf()]));
  }
  const { project, sections } = syntheticProject();
  for (const f of sections) f.slides = f.slides.map((s) => (s.id === SLIDE ? { ...s, objects } : s));
  return { doc: createDoc(project, sections), leaves: leaves.slice(0, 50) };
}

function worlds(doc: EditorDoc, ids: readonly ObjectId[]): Map<ObjectId, Matrix2D> {
  return new Map(ids.map((id) => [id, worldMatrixOf(doc, SLIDE, id) as Matrix2D]));
}

function maxError(a: Map<ObjectId, Matrix2D>, b: Map<ObjectId, Matrix2D>): number {
  let max = 0;
  for (const [id, m] of a) {
    const n = b.get(id);
    if (!n) return Infinity;
    for (let i = 0; i < 6; i++) max = Math.max(max, Math.abs((m[i] as number) - (n[i] as number)));
  }
  return max;
}

const groupsIn = (doc: EditorDoc): ObjectId[] => {
  const out: ObjectId[] = [];
  walkObjects(doc, SLIDE, (o) => {
    if (o.kind === 'group') out.push(o.id);
  });
  return out;
};

describe('Agrupar/Desagrupar: a aparência não muda', () => {
  it('50 objetos aleatórios (girados, espelhados, grupos aninhados): 40 agrupar/desagrupar → mundo de cada um igual (1e-6); desfazer tudo = original', () => {
    const { doc: start, leaves } = randomDoc(20261015);
    const before = worlds(start, leaves);
    const r = rng(7);
    const ulid = seqUlid();
    let doc = start;
    const inverses: Parameters<typeof applyPatches>[1][] = [];
    let grouped = 0;
    let ungrouped = 0;
    for (let step = 0; step < 40; step++) {
      const groups = groupsIn(doc);
      const parents: (ObjectId | null)[] = [null, ...groups];
      const parent = parents[Math.floor(r() * parents.length)] ?? null;
      const kids = childrenOf(doc, SLIDE, parent).map((o) => o.id);
      let result;
      if (r() < 0.55 && kids.length >= 2) {
        const pick = kids.filter(() => r() < 0.5);
        if (pick.length < 2) pick.splice(0, pick.length, kids[0] as string, kids[kids.length - 1] as string);
        result = runCommand(doc, groupObjects, { slide: SLIDE, ids: pick }, ctxOf(EMPTY_SELECTION, ulid));
        grouped++;
      } else if (groups.length) {
        const g = groups[Math.floor(r() * groups.length)] as string;
        result = runCommand(doc, ungroupObjects, { slide: SLIDE, ids: [g] }, ctxOf(EMPTY_SELECTION, ulid));
        ungrouped++;
      } else continue;
      inverses.push(result.inverse);
      doc = result.doc;
      expect(maxError(before, worlds(doc, leaves))).toBeLessThan(1e-6);
      expect(docProblems(doc)).toEqual([]);
    }
    expect(grouped).toBeGreaterThan(10);
    expect(ungrouped).toBeGreaterThan(10);
    // desfazer os passos do sorteio (do último ao primeiro) volta ao documento de partida
    expect(inverses.reduceRight((d, inv) => applyPatches(d, inv), doc)).toEqual(start);
    // desagrupar TUDO: só as folhas no slide, cada uma no mesmo lugar
    let guard = 0;
    while (groupsIn(doc).length && guard++ < 100) {
      const outer: string[] = [];
      for (const o of childrenOf(doc, SLIDE, null)) if (o.kind === 'group') outer.push(o.id);
      doc = runCommand(doc, ungroupObjects, { slide: SLIDE, ids: outer }, ctxOf(EMPTY_SELECTION, ulid)).doc;
    }
    expect(groupsIn(doc)).toEqual([]);
    expect(childrenOf(doc, SLIDE, null)).toHaveLength(50);
    expect(maxError(before, worlds(doc, leaves))).toBeLessThan(1e-6);
    expect(docProblems(doc)).toEqual([]);
  });

  it('agrupar: grupo no lugar do de cima, caixa = união, nome "Grupo N", seleção no grupo; dentro de grupo girado e espelhado', () => {
    const doc = syntheticDoc();
    // a.s1: [grupo 10 (girado 30°, espelhado), forma 30]
    const r = run(doc, groupObjects, { slide: 'a.s1', ids: ['a.s1/30', 'a.s1/10'] });
    const top = childrenOf(r.doc, 'a.s1', null);
    expect(top).toHaveLength(1);
    const g = top[0] as GroupObject;
    expect(g.kind).toBe('group');
    expect(g.name).toBe('Grupo 1');
    expect(g.children.map((c) => c.id)).toEqual(['a.s1/10', 'a.s1/30']); // ordem de desenho mantida
    expect(r.selection).toEqual({ slide: 'a.s1', slides: ['a.s1'], objects: [g.id] });
    // caixa justa = união das caixas giradas
    const b30 = transformedBounds(worldMatrixOf(r.doc, 'a.s1', 'a.s1/30')!, 100, 50);
    expect(g.x + g.w).toBeCloseTo(b30.x + b30.w, 6);
    // dois filhos do grupo girado+espelhado: o grupo novo nasce DENTRO dele, mundo igual
    const ids = ['a.s1/11', 'a.s1/12'];
    const w0 = new Map(ids.map((id) => [id, worldMatrixOf(doc, 'a.s1', id)!]));
    const r2 = run(doc, groupObjects, { slide: 'a.s1', ids });
    const newId = r2.selection!.objects[0] as string;
    expect(placeOfObject(r2.doc, 'a.s1', newId)?.parent).toBe('a.s1/10');
    expect(placeOfObject(r2.doc, 'a.s1', 'a.s1/11')?.parent).toBe(newId);
    for (const id of ids) {
      const m = worldMatrixOf(r2.doc, 'a.s1', id)!;
      for (let i = 0; i < 6; i++) expect(m[i]).toBeCloseTo(w0.get(id)![i] as number, 6);
    }
    // a animação do filho continua apontando para ele (o formato anima filho de grupo)
    expect(r2.doc.slides['a.s1']!.timeline!.main[0]!.effects[0]!.target.object).toBe('a.s1/11');
  });

  it('agrupar recusa: 1 objeto, pais diferentes, travado', () => {
    const doc = syntheticDoc();
    expect(() => runCommand(doc, groupObjects, { slide: 'a.s1', ids: ['a.s1/30'] }, ctxOf())).toThrow(CommandError);
    expect(() => runCommand(doc, groupObjects, { slide: 'a.s1', ids: ['a.s1/30', 'a.s1/11'] }, ctxOf())).toThrow(
      /mesmo grupo/,
    );
    const locked = runCommand(
      doc,
      { id: 't', label: 't', apply: (d) => void Object.assign(d.slides['a.s5']!.objects[0]!, { locked: true }) },
      undefined,
      ctxOf(),
    ).doc;
    expect(() => runCommand(locked, groupObjects, { slide: 'a.s5', ids: ['a.s5/2', 'a.s5/3'] }, ctxOf())).toThrow(
      /bloqueado/,
    );
    // o grupo e um filho dele juntos: vale o grupo (1 objeto) → recusa
    expect(() => runCommand(doc, groupObjects, { slide: 'a.s1', ids: ['a.s1/10', 'a.s1/11'] }, ctxOf())).toThrow(
      /dois ou mais/,
    );
  });

  it('desagrupar: filhos no lugar do grupo, herdam ações/oculto/ui do grupo, avisos da animação e das citações', () => {
    const doc = syntheticDoc();
    // o grupo 10 é alvo de uma animação (ênfase) no fixture
    const withRules = runCommand(
      doc,
      {
        id: 't',
        label: 't',
        apply: (d) => {
          const g = d.slides['a.s1']!.objects[0] as GroupObject;
          g.hidden = true;
          g.on = { click: [{ do: 'goto', slide: 'a.s5' }] };
          (d.slides['a.s2']!.objects[0] as ShapeObject).on = { click: [{ do: 'hide', targets: ['a.s1/10'] }] };
        },
      },
      undefined,
      ctxOf(),
    ).doc;
    const kids = (withRules.slides['a.s1']!.objects[0] as GroupObject).children.map((c) => c.id);
    const w0 = new Map(kids.map((id) => [id, worldMatrixOf(withRules, 'a.s1', id)!]));
    const r = run(withRules, ungroupObjects, { slide: 'a.s1', ids: ['a.s1/10'] });
    expect(childrenOf(r.doc, 'a.s1', null).map((o) => o.id)).toEqual([...kids, 'a.s1/30']);
    expect(r.selection!.objects).toEqual(kids);
    for (const id of kids) {
      const m = worldMatrixOf(r.doc, 'a.s1', id)!;
      for (let i = 0; i < 6; i++) expect(m[i]).toBeCloseTo(w0.get(id)![i] as number, 6);
    }
    const shape11 = readObject(r.doc, 'a.s1', 'a.s1/11')!;
    expect(shape11.hidden).toBe(true);
    expect(shape11.on?.click).toEqual([{ do: 'goto', slide: 'a.s5' }]);
    // o hotspot já tinha clique próprio: fica com o dele
    expect(readObject(r.doc, 'a.s1', 'a.s1/14')!.on?.click).toEqual([{ do: 'prev' }]);
    expect(r.messages.join(' ')).toMatch(/animação de 1 grupo/);
    expect(r.messages.join(' ')).toMatch(/1 ação/);
    // a animação do grupo saiu; a do filho ficou
    const targets = r.doc.slides['a.s1']!.timeline!.main.flatMap((g) => g.effects.map((e) => e.target.object));
    expect(targets).toEqual(['a.s1/11']);
    expect(() => runCommand(doc, ungroupObjects, { slide: 'a.s1', ids: ['a.s1/30'] }, ctxOf())).toThrow(/grupo/);
  });
});

describe('Alinhar e Distribuir (caixa girada no slide)', () => {
  const box = (doc: EditorDoc, slide: string, id: string) => {
    const o = readObject(doc, slide, id)!;
    return transformedBounds(worldMatrixOf(doc, slide, id)!, o.w, o.h);
  };

  it.each<[AlignOp, (b: ReturnType<typeof box>) => number]>([
    ['left', (b) => b.x],
    ['center', (b) => b.x + b.w / 2],
    ['right', (b) => b.x + b.w],
    ['top', (b) => b.y],
    ['middle', (b) => b.y + b.h / 2],
    ['bottom', (b) => b.y + b.h],
  ])('%s aos selecionados: a borda/centro igual — inclusive o filho de grupo girado+espelhado', (op, edge) => {
    const doc = syntheticDoc();
    const ids = ['a.s1/30', 'a.s1/21']; // forma de topo + filho do grupo aninhado (45°, flipV) do grupo (30°, flipH)
    const r = run(doc, alignObjects, { slide: 'a.s1', ids, op });
    const values = ids.map((id) => edge(box(r.doc, 'a.s1', id)));
    expect(Math.abs((values[0] as number) - (values[1] as number))).toBeLessThan(0.01);
    // a referência é a união: o valor extremo (ou o centro dela) não muda
    const b0 = ids.map((id) => box(doc, 'a.s1', id));
    const union = {
      x0: Math.min(...b0.map((b) => b.x)),
      x1: Math.max(...b0.map((b) => b.x + b.w)),
      y0: Math.min(...b0.map((b) => b.y)),
      y1: Math.max(...b0.map((b) => b.y + b.h)),
    };
    const expected = {
      left: union.x0,
      center: (union.x0 + union.x1) / 2,
      right: union.x1,
      top: union.y0,
      middle: (union.y0 + union.y1) / 2,
      bottom: union.y1,
    }[op as 'left'];
    expect(values[0]).toBeCloseTo(expected, 2);
  });

  it('um objeto só = ao slide; "Alinhar ao Slide" com vários', () => {
    const doc = syntheticDoc();
    const one = run(doc, alignObjects, { slide: 'a.s1', ids: ['a.s1/30'], op: 'right' });
    expect(box(one.doc, 'a.s1', 'a.s1/30').x + 100).toBeCloseTo(960, 6);
    const two = run(doc, alignObjects, { slide: 'a.s5', ids: ['a.s5/2', 'a.s5/3'], op: 'bottom', to: 'slide' });
    expect(box(two.doc, 'a.s5', 'a.s5/2').y + 40).toBeCloseTo(540, 6);
    expect(box(two.doc, 'a.s5', 'a.s5/3').y + 40).toBeCloseTo(540, 6);
  });

  it('distribuir: 3+ aos selecionados (o 1º e o último ficam), espaços iguais; ao slide com 2; recusa com 2 aos selecionados', () => {
    const slide: Slide = {
      ...emptySlide('a.s10'),
      objects: [
        { ...shapeAt('a.s10/1', 0, 100, 50), rot: 90 },
        shapeAt('a.s10/2', 70, 100, 30),
        shapeAt('a.s10/3', 300, 100, 80),
        shapeAt('a.s10/4', 500, 100, 20),
      ],
    };
    const doc = withSlide(slide);
    const ids = ['a.s10/1', 'a.s10/2', 'a.s10/3', 'a.s10/4'];
    const r = run(doc, alignObjects, { slide: 'a.s10', ids, op: 'distributeH' });
    const bs = ids.map((id) => box(r.doc, 'a.s10', id));
    expect(bs[0]!.x).toBeCloseTo(box(doc, 'a.s10', 'a.s10/1').x, 6);
    expect(bs[3]!.x).toBeCloseTo(500, 6);
    const gaps = [1, 2, 3].map((i) => bs[i]!.x - (bs[i - 1]!.x + bs[i - 1]!.w));
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0] as number, 6);
    expect(() =>
      runCommand(doc, alignObjects, { slide: 'a.s10', ids: ids.slice(0, 2), op: 'distributeV' }, ctxOf()),
    ).toThrow(/três ou mais/);
    const toSlide = run(doc, alignObjects, { slide: 'a.s10', ids: ids.slice(1, 3), op: 'distributeH', to: 'slide' });
    expect(box(toSlide.doc, 'a.s10', 'a.s10/2').x).toBeCloseTo(0, 6);
    expect(box(toSlide.doc, 'a.s10', 'a.s10/3').x + 80).toBeCloseTo(960, 6);
  });

  it('travado entra na referência mas não se move (aviso)', () => {
    const slide: Slide = {
      ...emptySlide('a.s10'),
      objects: [{ ...shapeAt('a.s10/1', 10, 0, 50), locked: true }, shapeAt('a.s10/2', 200, 50, 50)],
    };
    const doc = withSlide(slide);
    const r = run(doc, alignObjects, { slide: 'a.s10', ids: ['a.s10/1', 'a.s10/2'], op: 'top' });
    expect(readObject(r.doc, 'a.s10', 'a.s10/1')!.y).toBe(0);
    expect(readObject(r.doc, 'a.s10', 'a.s10/2')!.y).toBe(0);
    const right = run(doc, alignObjects, { slide: 'a.s10', ids: ['a.s10/1', 'a.s10/2'], op: 'right' });
    expect(readObject(right.doc, 'a.s10', 'a.s10/1')!.x).toBe(10);
    expect(right.messages.join(' ')).toMatch(/bloqueado/);
  });
});

describe('Pincel de Formatação', () => {
  it('copia preenchimento, contorno, efeitos e estilo do texto; aplica numa entrada (conteúdo do texto fica)', () => {
    const doc = syntheticDoc();
    const f = formatOf(doc, 'a.s7', 'a.s7/2')!; // caixa de fala com texto
    expect(f.fill).toEqual({ type: 'solid', color: '#3366CC' });
    expect(f.line).toBeNull();
    expect(f.text).toMatchObject({ font: 'Comic Sans MS', size: 20, color: '#FFFFFF' });
    const painted = { ...f, fill: { type: 'solid' as const, color: '#00FF00' }, text: { ...f.text!, size: 30 } };
    const r = run(doc, formatObjects, {
      targets: [
        { slide: 'a.s1', ids: ['a.s1/11', 'a.s1/30'] },
        { slide: 'a.s7', ids: ['a.s7/3'] },
      ],
      format: painted,
    });
    const s11 = readObject(r.doc, 'a.s1', 'a.s1/11') as ShapeObject;
    expect(s11.fill).toEqual({ type: 'solid', color: '#00FF00' });
    expect(s11.text!.paragraphs[0]!.runs[0]).toMatchObject({ text: 'Olá, mundo.', size: 30 });
    expect((readObject(r.doc, 'a.s7', 'a.s7/3') as ShapeObject).fill).toEqual({ type: 'solid', color: '#00FF00' });
    // grupo = os filhos; imagem recebe contorno; `null` tira
    const line = { width: 3, fill: { type: 'solid' as const, color: '#FF0000' } };
    const g = run(doc, formatObjects, { targets: [{ slide: 'a.s1', ids: ['a.s1/10'] }], format: { line } });
    expect((readObject(g.doc, 'a.s1', 'a.s1/12') as { line?: unknown }).line).toEqual(line);
    expect((readObject(g.doc, 'a.s1', 'a.s1/21') as ShapeObject).line).toEqual(line);
    const off = run(g.doc, formatObjects, { targets: [{ slide: 'a.s1', ids: ['a.s1/12'] }], format: { line: null } });
    expect('line' in (readObject(off.doc, 'a.s1', 'a.s1/12') as object)).toBe(false);
    // nada a mudar = sem patch
    expect(
      runCommand(
        off.doc,
        formatObjects,
        { targets: [{ slide: 'a.s1', ids: ['a.s1/12'] }], format: { line: null } },
        ctxOf(),
      ).patches,
    ).toEqual([]);
    expect(formatOf(doc, 'a.s1', 'a.s1/14')).toBeNull(); // área de toque: nada para copiar
  });
});

function shapeAt(id: string, x: number, y: number, w: number): ShapeObject {
  return {
    id,
    name: id,
    kind: 'shape',
    x,
    y,
    w,
    h: 40,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#3366CC' },
  };
}

function withSlide(slide: Slide): EditorDoc {
  const { project, sections } = syntheticProject();
  for (const f of sections) f.slides = f.slides.map((s) => (s.id === slide.id ? slide : s));
  return createDoc(project, sections);
}
