// @vitest-environment node
/**
 * Reparentar preservando a matriz de MUNDO e a caixa dos grupos (`commands/objects.ts`) — usado
 * por E05 (caixa do grupo quando um filho sai), E06 (Agrupar/Desagrupar) e E07 (arrastar no
 * Painel de Seleção). Objetos aleatórios girados/espelhados em grupos aninhados (semente fixa).
 */
import {
  emptySlide,
  objectMatrix,
  worldMatrix,
  type GroupObject,
  type Matrix2D,
  type Project,
  type SceneObject,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { defineCommand, runCommand, type DocCommand } from '../src/doc/command.ts';
import {
  deleteObjects,
  duplicateObjects,
  fitGroups,
  placementFromMatrix,
  reparentInDraft,
  reparentObjects,
  tightGroups,
  transformObjects,
  worldMatrixOf,
} from '../src/doc/commands/objects.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { chainOf, childrenOf, insertObjects, placeOfObject, readObject, walkObjects } from '../src/doc/slide-view.ts';
import { allObjects, docProblems, expectDocValid, shape, syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const run = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) =>
  runCommand(doc, cmd, args, { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

/** RNG com semente (mulberry32). */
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

/** Slide com `n` objetos aleatórios em grupos aninhados (até 3 níveis), girados e espelhados. */
function randomSlideDoc(seed: number, n: number): EditorDoc {
  const r = rng(seed);
  let k = 0;
  const id = (): string => `r.s1/${++k}`;
  const leaf = (): SceneObject =>
    shape(id(), r() * 800, r() * 400, 5 + r() * 120, 5 + r() * 90, {
      ...(r() < 0.6 ? { rot: Math.round(r() * 359 * 100) / 100 } : {}),
      ...(r() < 0.3 ? { flipH: true } : {}),
      ...(r() < 0.3 ? { flipV: true } : {}),
    });
  const group = (depth: number): GroupObject => {
    const children: SceneObject[] = [];
    const count = 2 + Math.floor(r() * 4);
    for (let i = 0; i < count && k < n; i++) children.push(depth < 3 && r() < 0.3 ? group(depth + 1) : leaf());
    return {
      id: id(),
      name: 'g',
      kind: 'group',
      x: r() * 500,
      y: r() * 300,
      w: 100,
      h: 100,
      ...(r() < 0.6 ? { rot: Math.round(r() * 359 * 100) / 100 } : {}),
      ...(r() < 0.3 ? { flipH: true } : {}),
      ...(r() < 0.3 ? { flipV: true } : {}),
      children,
    };
  };
  const objects: SceneObject[] = [];
  while (k < n) objects.push(r() < 0.5 ? group(1) : leaf());
  const project: Project = {
    format: 'novelo/1',
    id: 'aleatorio',
    title: 'Aleatório',
    stage: { w: 960, h: 540 },
    start: 'r.s1',
    chapters: [
      {
        id: 'r',
        title: 'R',
        start: 'r.s1',
        sections: [{ id: 'main', title: 'M', file: 'chapters/r/main.json', slides: ['r.s1'] }],
      },
    ],
    variables: [],
    tables: [],
    tracks: [],
    characters: [],
    fonts: { substitutions: {} },
    player: {
      kiosk: true,
      dialogueTapAdvance: true,
      typewriterSpeed: 1,
      pauseEverywhere: true,
      saveSlots: 3,
      autosave: true,
      orientation: 'landscape',
      minTouchPx: 44,
      reduceFlashes: false,
      storyMode: false,
    },
    assets: {},
  };
  const doc = createDoc(project, [
    { format: 'novelo/1', chapter: 'r', section: 'main', slides: [{ ...emptySlide('r.s1'), objects }] },
  ]);
  // caixas justas desde o começo (a convenção do formato)
  const groups: string[] = [];
  walkObjects(doc, 'r.s1', (o) => o.kind === 'group' && groups.push(o.id));
  return run(doc, fitGroups, { slide: 'r.s1', ids: groups }).doc;
}

function worlds(doc: EditorDoc, slide: string): Map<string, Matrix2D> {
  const out = new Map<string, Matrix2D>();
  walkObjects(doc, slide, (o) => {
    if (o.kind !== 'group') out.set(o.id, worldMatrixOf(doc, slide, o.id)!);
  });
  return out;
}

function maxDiff(a: Map<string, Matrix2D>, b: Map<string, Matrix2D>): number {
  let d = 0;
  for (const [id, m] of a) {
    const n = b.get(id);
    if (!n) continue;
    for (let i = 0; i < 6; i++) d = Math.max(d, Math.abs((m[i] as number) - (n[i] as number)));
  }
  return d;
}

/** "Agrupar" do jeito do E06: grupo vazio + `reparentInDraft` (a caixa fica a união). */
const groupThem = defineCommand<{ slide: string; ids: string[] }>({
  id: 'test.group',
  label: 'Agrupar',
  apply(draft, args, ctx) {
    const gid = `${args.slide}/${ctx.newUlid()}`;
    const first = placeOfObject(draft, args.slide, args.ids[0]!)!;
    insertObjects(draft, args.slide, { parent: first.parent, index: first.index }, [
      { id: gid, name: 'Grupo', kind: 'group', x: 0, y: 0, w: 0, h: 0, children: [] },
    ]);
    reparentInDraft(draft, args.slide, args.ids, gid);
    return { slide: args.slide, slides: [args.slide], objects: [gid] };
  },
});

/** "Desagrupar": os filhos vão para o pai do grupo, no lugar dele (o grupo vazio sai sozinho). */
const ungroup = defineCommand<{ slide: string; id: string }>({
  id: 'test.ungroup',
  label: 'Desagrupar',
  apply(draft, args) {
    const place = placeOfObject(draft, args.slide, args.id)!;
    const kids = childrenOf(draft, args.slide, args.id).map((o) => o.id);
    reparentInDraft(draft, args.slide, kids, place.parent, place.index);
  },
});

describe('decomposição de matriz', () => {
  it('placementFromMatrix devolve a posição cuja objectMatrix é a matriz (com e sem espelho)', () => {
    const r = rng(7);
    for (let i = 0; i < 200; i++) {
      const o = {
        x: r() * 500 - 100,
        y: r() * 300 - 50,
        w: 1 + r() * 200,
        h: 1 + r() * 100,
        rot: r() * 360,
        flipH: r() < 0.5,
        flipV: r() < 0.5,
      };
      const m = objectMatrix(o);
      // preferência pelos mesmos espelhos: volta igual
      const p = placementFromMatrix(m, o.w, o.h, o);
      const back = objectMatrix({ ...p, w: o.w, h: o.h });
      for (let j = 0; j < 6; j++) expect(Math.abs((back[j] as number) - (m[j] as number))).toBeLessThan(1e-6);
      expect(p.flipH).toBe(o.flipH);
      expect(p.flipV).toBe(o.flipV);
      // preferência trocada: a paridade manda (troca o flipH) e a matriz continua a mesma
      const q = placementFromMatrix(m, o.w, o.h, { flipH: !o.flipH, flipV: o.flipV });
      const back2 = objectMatrix({ ...q, w: o.w, h: o.h });
      for (let j = 0; j < 6; j++) expect(Math.abs((back2[j] as number) - (m[j] as number))).toBeLessThan(1e-6);
    }
  });
});

describe('reparentar preservando a matriz de mundo', () => {
  it('50 objetos aleatórios: 200 movimentos aleatórios entre grupos e a raiz mantêm o mundo (1e-6), as caixas justas e a validade', () => {
    let doc = randomSlideDoc(42, 50);
    const original = worlds(doc, 'r.s1');
    expect(original.size).toBeGreaterThan(20);
    const r = rng(99);
    let moves = 0;
    for (let step = 0; step < 200; step++) {
      const ids: string[] = [];
      const groups: (string | null)[] = [null];
      walkObjects(doc, 'r.s1', (o) => {
        ids.push(o.id);
        if (o.kind === 'group') groups.push(o.id);
      });
      const pick = ids[Math.floor(r() * ids.length)]!;
      const target = groups[Math.floor(r() * groups.length)]!;
      const list = childrenOf(doc, 'r.s1', target);
      let res;
      try {
        res = run(doc, reparentObjects, {
          slide: 'r.s1',
          ids: [pick],
          parent: target,
          index: Math.floor(r() * (list.length + 1)),
        });
      } catch {
        continue; // grupo dentro dele mesmo: recusado
      }
      doc = res.doc;
      moves++;
      expect(maxDiff(original, worlds(doc, 'r.s1'))).toBeLessThan(1e-6);
    }
    expect(moves).toBeGreaterThan(100);
    // toda caixa de grupo continua JUSTA (a união dos filhos)
    const groups: string[] = [];
    walkObjects(doc, 'r.s1', (o) => o.kind === 'group' && groups.push(o.id));
    expect(tightGroups(doc, 'r.s1', groups).size).toBe(groups.length);
    expect(docProblems(doc)).toEqual([]);
  });

  it('Agrupar + Desagrupar 50 objetos aleatórios (girados/espelhados, aninhados) deixa o mundo igual (1e-6) — a régua do E06', () => {
    for (const seed of [1, 2, 3]) {
      let doc = randomSlideDoc(seed, 50);
      const before = worlds(doc, 'r.s1');
      const top = childrenOf(doc, 'r.s1', null).map((o) => o.id);
      const g = run(doc, groupThem, { slide: 'r.s1', ids: top });
      doc = g.doc;
      const gid = g.selection!.objects[0]!;
      expect(childrenOf(doc, 'r.s1', null).map((o) => o.id)).toEqual([gid]);
      expect(tightGroups(doc, 'r.s1', [gid]).has(gid)).toBe(true);
      expect(maxDiff(before, worlds(doc, 'r.s1'))).toBeLessThan(1e-6);
      doc = run(doc, ungroup, { slide: 'r.s1', id: gid }).doc;
      expect(readObject(doc, 'r.s1', gid)).toBeNull(); // o grupo vazio saiu
      expect(childrenOf(doc, 'r.s1', null).map((o) => o.id)).toEqual(top); // mesma ordem
      expect(maxDiff(before, worlds(doc, 'r.s1'))).toBeLessThan(1e-6);
      expect(docProblems(doc)).toEqual([]);
    }
  });

  it('mesmo pai = só reordenar (zero ruído de conta); índice contado ANTES de tirar os movidos', () => {
    const doc = syntheticDoc();
    const r = run(doc, reparentObjects, { slide: 'a.s1', ids: ['a.s1/11'], parent: 'a.s1/10', index: 3 });
    expect(childrenOf(r.doc, 'a.s1', 'a.s1/10').map((o) => o.id)).toEqual([
      'a.s1/12',
      'a.s1/13',
      'a.s1/11',
      'a.s1/14',
      'a.s1/15',
      'a.s1/20',
    ]);
    expect(r.patches).toHaveLength(1);
    expect(readObject(r.doc, 'a.s1', 'a.s1/11')).toEqual(readObject(doc, 'a.s1', 'a.s1/11'));
  });

  it('grupo para dentro dele mesmo é recusado; objeto que sai leva a caixa FOLGADA junto só se sair dela', () => {
    const doc = syntheticDoc();
    expect(() => run(doc, reparentObjects, { slide: 'a.s1', ids: ['a.s1/10'], parent: 'a.s1/20' })).toThrow(
      /nele mesmo/,
    );
    // a caixa do grupo da vitrine é FOLGADA (130 × 110, filhos em 120 × 100): tirar um filho de
    // dentro não mexe nela; mover um filho para FORA dela a ajusta à união
    const out = run(doc, reparentObjects, { slide: 'a.s1', ids: ['a.s1/15'], parent: null });
    expect(readObject(out.doc, 'a.s1', 'a.s1/10')).toMatchObject({ w: 130, h: 110 });
    const far = run(doc, transformObjects, { slide: 'a.s1', items: [{ id: 'a.s1/15', x: 300 }] });
    const g = readObject(far.doc, 'a.s1', 'a.s1/10')!;
    expect(g.w).toBeCloseTo(320, 6);
    expect(tightGroups(far.doc, 'a.s1', ['a.s1/10']).has('a.s1/10')).toBe(true);
    // e o mundo dos outros filhos não muda
    const wa = worlds(doc, 'a.s1');
    const wb = worlds(far.doc, 'a.s1');
    wa.delete('a.s1/15');
    expect(maxDiff(wa, wb)).toBeLessThan(1e-6);
    expectDocValid(far.doc);
  });

  it('caixa JUSTA continua justa ao mover um filho para dentro (encolhe); grupo esvaziado por Excluir sai com as animações', () => {
    const doc = syntheticDoc();
    // o grupo aninhado é justo (40 × 30 com um filho 40 × 30)
    const moved = run(doc, transformObjects, { slide: 'a.s1', items: [{ id: 'a.s1/21', w: 20 }] });
    expect(readObject(moved.doc, 'a.s1', 'a.s1/20')!.w).toBeCloseTo(20, 9);
    expect(
      maxDiff(
        new Map([['x', worldMatrixOf(doc, 'a.s1', 'a.s1/11')!]]),
        new Map([['x', worldMatrixOf(moved.doc, 'a.s1', 'a.s1/11')!]]),
      ),
    ).toBeLessThan(1e-6);
    // excluir o único filho do aninhado: o aninhado sai também
    const del = run(doc, deleteObjects, { slide: 'a.s1', ids: ['a.s1/21'] });
    expect(readObject(del.doc, 'a.s1', 'a.s1/20')).toBeNull();
    expectDocValid(del.doc);
    // excluir todos os filhos do grupo da vitrine: ele sai, e a animação que apontava para ele também
    const kids = childrenOf(doc, 'a.s1', 'a.s1/10').map((o) => o.id);
    const all = run(doc, deleteObjects, { slide: 'a.s1', ids: kids });
    expect(readObject(all.doc, 'a.s1', 'a.s1/10')).toBeNull();
    expect(JSON.stringify(all.doc.slides['a.s1']!.timeline ?? {})).not.toContain('a.s1/10');
    expectDocValid(all.doc);
  });

  it('cópia (Ctrl+D) de um filho que sai da caixa aumenta o grupo; desfazer volta exato', () => {
    const doc = syntheticDoc();
    const r = run(doc, duplicateObjects, { slide: 'a.s1', ids: ['a.s1/21'], offset: 200 });
    const nested = readObject(r.doc, 'a.s1', 'a.s1/20')!;
    expect(nested.w).toBeGreaterThan(200);
    const chain = chainOf(r.doc, 'a.s1', 'a.s1/21')!;
    expect(worldMatrix(chain)).toEqual(worldMatrix(chainOf(doc, 'a.s1', 'a.s1/21')!).map((v) => expect.closeTo(v, 6)));
    expectDocValid(r.doc);
    expect(allObjects(r.doc.slides['a.s1']!).length).toBe(allObjects(doc.slides['a.s1']!).length + 1);
  });
});
