// @vitest-environment node
/**
 * Painel de Seleção (E07) — parte pura: linhas, ícones de interação, filtro, seleção por clique,
 * plano do arrastar e o comando de mover (mesmo pai = ordem de desenho; outro pai = reparentar
 * SEM mudar a aparência — matriz de mundo igual a 1e-6, caixa do grupo recalculada).
 * Depois de cada comando: válido + integridade; desfazer devolve o documento igual (`toEqual`).
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkProjectIntegrity,
  emptySlide,
  multiply,
  objectMatrix,
  serializeDocument,
  transformedBounds,
  validateProject,
  validateSectionFile,
  IDENTITY,
  type GroupObject,
  type Matrix2D,
  type ObjectId,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { planMorph } from '@vnbobo/runtime/core';
import { applyPatches } from 'immer';
import { afterAll, describe, expect, it } from 'vitest';
import { CommandError, runCommand, type DocCommand } from '../src/doc/command.ts';
import { reparentObjects } from '../src/doc/commands/objects.ts';
import { createDoc, placeOf, sectionFileOf, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { childrenOf, readObject } from '../src/doc/slide-view.ts';
import {
  BOX_TRAITS,
  clickSelection,
  dropTarget,
  groupTraits,
  interactionFlags,
  moveBlock,
  moveBlockText,
  NO_FLAGS,
  paneTree,
  planMove,
  stepRow,
  visibleRows,
  revealRow,
  type MovePlan,
  type PaneTree,
} from '../src/panes/selection/model.ts';
import { morphLinks, morphPairsChange, movedStructure } from '../src/panes/selection/morph.ts';
import { fixtureDoc, fixtureProject, LOCAL_PROJECTS, seqUlid } from './support.ts';

const run = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) =>
  runCommand(doc, cmd, args, { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

function expectValid(doc: EditorDoc): void {
  const pr = validateProject(JSON.parse(serializeDocument(doc.project)) as unknown);
  expect(pr.ok ? [] : pr.errors).toEqual([]);
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(JSON.parse(serializeDocument(f)) as unknown);
    expect(r.ok ? [] : r.errors).toEqual([]);
  }
  const issues = checkProjectIntegrity(doc.project, sectionFiles(doc)).filter((i) => i.severity === 'error');
  expect(issues).toEqual([]);
}

/** IDs válidos (`<slide>/<número>`) com nomes legíveis nos testes. */
const I = {
  bg: 'c.s1/1',
  g: 'c.s1/2',
  g1: 'c.s1/3',
  gg: 'c.s1/4',
  gg1: 'c.s1/5',
  gg2: 'c.s1/6',
  g2: 'c.s1/7',
  t: 'c.s1/8',
  top: 'c.s1/9',
} as const;
const NAME_OF: Record<string, string> = Object.fromEntries(Object.entries(I).map(([k, v]) => [v, k]));

const shape = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<ShapeObject> = {},
): ShapeObject => ({
  id,
  name: NAME_OF[id] ?? id,
  kind: 'shape',
  x,
  y,
  w,
  h,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#3366CC' },
  ...extra,
});

const group = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  children: SceneObject[],
  extra: Partial<GroupObject> = {},
): GroupObject => ({
  id,
  name: NAME_OF[id] ?? id,
  kind: 'group',
  x,
  y,
  w,
  h,
  children,
  ...extra,
});

/**
 * Slide sintético com grupos ANINHADOS, girados e espelhados, ícones de interação variados e uma
 * timeline (efeito, sequência interativa). Ordem de desenho: bg, g (gira 30°, espelho H), t, top.
 */
/**
 * Caixa JUSTA (como o importador grava: a união das caixas giradas dos filhos), de baixo para cima,
 * sem mudar a matriz de mundo de nada — os grupos do slide sintético nascem como os do PowerPoint.
 */
function tighten(list: SceneObject[]): SceneObject[] {
  return list.map((o) => {
    if (o.kind !== 'group') return o;
    const children = tighten(o.children);
    const u = union(children);
    const m = objectMatrix(o);
    const cx = u.x + u.w / 2;
    const cy = u.y + u.h / 2;
    const center = { x: m[0] * cx + m[2] * cy + m[4], y: m[1] * cx + m[3] * cy + m[5] };
    return {
      ...o,
      x: center.x - u.w / 2,
      y: center.y - u.h / 2,
      w: u.w,
      h: u.h,
      children: children.map((c) => ({ ...c, x: c.x - u.x, y: c.y - u.y })),
    };
  });
}

function union(children: readonly SceneObject[]): { x: number; y: number; w: number; h: number } {
  const boxes = children.map((c) => transformedBounds(objectMatrix(c), c.w, c.h));
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function paneSlide(): Slide {
  const slide = looseSlide();
  return { ...slide, objects: tighten(slide.objects) };
}

function looseSlide(): Slide {
  return {
    ...emptySlide('c.s1'),
    background: { type: 'solid', color: '#FFFFFF' },
    objects: [
      shape(I.bg, 0, 0, 960, 540),
      group(
        I.g,
        100,
        80,
        220,
        140,
        [
          shape(I.g1, 0, 0, 80, 40, { rot: 15 }),
          group(
            I.gg,
            90,
            50,
            110,
            70,
            [
              shape(I.gg1, 0, 0, 50, 30),
              shape(I.gg2, 60, 40, 50, 30, { rot: 45, ui: true, on: { click: [{ do: 'next' }] } }),
            ],
            { rot: 200, flipV: true },
          ),
          shape(I.g2, 140, 10, 60, 30, { flipH: true, flipV: true, rot: 10 }),
        ],
        { rot: 30, flipH: true },
      ),
      shape(I.t, 400, 300, 200, 50, {
        name: 'Título Ação',
        on: { hover: [{ do: 'next' }] },
        text: {
          insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
          anchor: 't',
          wrap: true,
          autofit: 'none',
          paragraphs: [
            {
              runs: [{ text: 'link', font: 'Arial', size: 18, color: '#000000', link: { click: [{ do: 'prev' }] } }],
            },
          ],
        },
      }),
      shape(I.top, 700, 40, 100, 100),
    ],
    timeline: {
      main: [
        {
          trigger: 'auto',
          effects: [
            {
              target: { object: I.g1 },
              class: 'entr',
              start: 'with',
              delay: 0,
              behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1 }],
            },
          ],
        },
      ],
      interactive: [
        {
          trigger: I.top,
          groups: [
            {
              trigger: 'click',
              effects: [
                {
                  target: { object: I.t },
                  class: 'emph',
                  start: 'click',
                  delay: 0,
                  behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1 }],
                },
              ],
            },
          ],
        },
      ],
    },
  } as Slide;
}

function paneDoc(slide: Slide = paneSlide()): EditorDoc {
  // o projeto da fixture (campos obrigatórios em dia) com um capítulo sintético
  const base = fixtureProject().project;
  const project: Project = {
    ...base,
    id: 'painel',
    start: slide.id,
    variables: [],
    chapters: [
      {
        id: 'c',
        title: 'C',
        start: slide.id,
        kind: 'story',
        onEnd: 'endShow',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: [slide.id] }],
      },
    ],
  };
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides: [slide] };
  return createDoc(project, [file]);
}

/** Matriz de mundo de cada objeto do slide. */
function worlds(objects: readonly SceneObject[], parent: Matrix2D = IDENTITY, out = new Map<ObjectId, Matrix2D>()) {
  for (const o of objects) {
    const m = multiply(parent, objectMatrix(o));
    out.set(o.id, m);
    if (o.kind === 'group') worlds(o.children, m, out);
  }
  return out;
}

/** Folhas (não grupos) — são elas que se veem; a matriz delas não pode mudar ao reparentar. */
function leafWorlds(slide: Slide): Map<ObjectId, Matrix2D> {
  const all = worlds(slide.objects);
  const leaves = new Map<ObjectId, Matrix2D>();
  const walk = (list: readonly SceneObject[]): void => {
    for (const o of list) {
      if (o.kind === 'group') walk(o.children);
      else leaves.set(o.id, all.get(o.id) as Matrix2D);
    }
  };
  walk(slide.objects);
  return leaves;
}

function expectSameWorlds(a: Map<ObjectId, Matrix2D>, b: Map<ObjectId, Matrix2D>, tol = 1e-6): void {
  expect([...b.keys()].sort()).toEqual([...a.keys()].sort());
  for (const [id, m] of a) {
    const n = b.get(id) as Matrix2D;
    for (let k = 0; k < 6; k++) {
      if (Math.abs((m[k] as number) - (n[k] as number)) > tol) {
        throw new Error(`${id}: matriz mudou (${m.join(', ')} → ${n.join(', ')})`);
      }
    }
  }
}

/**
 * A caixa de um grupo CONTÉM as caixas giradas dos filhos (o E01 recalcula os grupos tocados: os que
 * eram justos continuam justos; os folgados dos importados só crescem quando um filho sai deles).
 */
function expectContains(slide: Slide, groupId: ObjectId, exact = true): void {
  const g = readObject(paneDoc(slide), slide.id, groupId);
  if (!g || g.kind !== 'group') throw new Error('não é grupo');
  const u = union(g.children as SceneObject[]);
  const info = `${groupId}: caixa ${g.x},${g.y},${g.w},${g.h} × filhos ${u.x},${u.y},${u.w},${u.h}`;
  const tol = 0.05;
  expect(u.x, info).toBeGreaterThanOrEqual(-tol);
  expect(u.y, info).toBeGreaterThanOrEqual(-tol);
  expect(u.x + u.w, info).toBeLessThanOrEqual(g.w + tol);
  expect(u.y + u.h, info).toBeLessThanOrEqual(g.h + tol);
  // grupo que era JUSTO continua justo (encolhe quando um filho sai)
  if (exact) expect(Math.abs(u.w - g.w) + Math.abs(u.h - g.h) + Math.abs(u.x) + Math.abs(u.y), info).toBeLessThan(1e-3);
}

describe('linhas do painel', () => {
  it('o de cima primeiro, filhos logo abaixo do grupo, com nível, pai e posição de desenho', () => {
    const doc = fixtureDoc();
    const tree = paneTree(doc.slides['demo.s257']!);
    expect(tree.rows.map((r) => [r.object.name, r.depth, r.parent, r.index])).toEqual([
      ['Forma livre', 0, null, 2],
      ['Next', 0, null, 1],
      ['Seta', 1, 'demo.s257/7', 0],
      ['Caixa de fala', 0, null, 0],
    ]);
    // memoizado pela referência do slide congelado
    expect(paneTree(doc.slides['demo.s257']!)).toBe(tree);
    // a Seta recebe o toque (`ui`) e tem clique; a caixa de fala é animada (typewriter)
    expect(tree.byId.get('demo.s257/8')!.flags).toMatchObject({ ui: true, click: true });
    expect(tree.byId.get('demo.s257/5')!.flags.animated).toBe(true);
    expect(tree.byId.get('demo.s257/9')!.flags).toBe(NO_FLAGS);
  });

  it('ícones de interação: clique, hover, link de trecho, ui, alvo de animação e gatilho', () => {
    const slide = paneDoc().slides['c.s1']!;
    const f = interactionFlags(slide);
    expect(f.get(I.gg2)).toEqual({ click: true, hover: false, ui: true, animated: false, trigger: false });
    // hover da forma + clique do link de TRECHO + alvo da sequência interativa
    expect(f.get(I.t)).toEqual({ click: true, hover: true, ui: false, animated: true, trigger: false });
    expect(f.get(I.top)).toEqual({ click: false, hover: false, ui: false, animated: false, trigger: true });
    expect(f.get(I.g1)!.animated).toBe(true);
    expect(f.get(I.bg)).toBe(NO_FLAGS);
  });

  it('grupos recolhidos escondem os filhos; filtro sem acento/caixa mostra os grupos acima', () => {
    const tree = paneTree(paneDoc().slides['c.s1']!);
    const names = (rows: readonly { object: SceneObject }[]) => rows.map((r) => r.object.name);
    expect(names(visibleRows(tree))).toEqual(['top', 'Título Ação', 'g', 'g2', 'gg', 'gg2', 'gg1', 'g1', 'bg']);
    expect(names(visibleRows(tree, { collapsed: new Set([I.gg]) }))).toEqual([
      'top',
      'Título Ação',
      'g',
      'g2',
      'gg',
      'g1',
      'bg',
    ]);
    expect(names(visibleRows(tree, { collapsed: new Set([I.g]) }))).toEqual(['top', 'Título Ação', 'g', 'bg']);
    expect(names(visibleRows(tree, { filter: 'GG2' }))).toEqual(['g', 'gg', 'gg2']);
    expect(names(visibleRows(tree, { filter: 'titulo acao' }))).toEqual(['Título Ação']);
    // com filtro, o recolhimento não esconde o que bate
    expect(names(visibleRows(tree, { filter: 'gg1', collapsed: new Set([I.g]) }))).toEqual(['g', 'gg', 'gg1']);
  });
});

describe('seleção por clique', () => {
  const tree = paneTree(paneDoc().slides['c.s1']!);
  const rows = visibleRows(tree);
  it('clique simples, Ctrl alterna, Shift = intervalo (a âncora fica em 1º)', () => {
    expect(clickSelection(tree, rows, [I.bg], I.top, {}, null)).toEqual([I.top]);
    expect(clickSelection(tree, rows, [I.top], I.bg, { toggle: true }, null)).toEqual([I.top, I.bg]);
    expect(clickSelection(tree, rows, [I.top, I.bg], I.top, { toggle: true }, null)).toEqual([I.bg]);
    // intervalo de baixo para cima: bg (âncora) … t
    expect(clickSelection(tree, rows, [I.bg], I.t, { range: true }, I.bg)).toEqual([I.bg, I.g, I.t]);
  });
  it('grupo e filho nunca juntos (o grupo vence no intervalo; Ctrl troca um pelo outro)', () => {
    expect(clickSelection(tree, rows, [I.top], I.gg1, { range: true }, I.top)).toEqual([I.top, I.t, I.g]);
    expect(clickSelection(tree, rows, [I.g], I.gg2, { toggle: true }, null)).toEqual([I.gg2]);
    expect(clickSelection(tree, rows, [I.gg2, I.top], I.g, { toggle: true }, null)).toEqual([I.top, I.g]);
  });
  it('setas: próxima/anterior visível', () => {
    expect(stepRow(rows, [I.top], 1)).toBe(I.t);
    expect(stepRow(rows, [I.top], -1)).toBe(I.top);
    expect(stepRow(rows, [], 1)).toBe(I.top);
    expect(stepRow(rows, [], -1)).toBe(I.bg);
  });
});

describe('arrastar e soltar: destino e plano', () => {
  const slide = paneDoc().slides['c.s1']!;
  const tree = paneTree(slide);
  const rows = visibleRows(tree);
  const at = (id: string) => rows.findIndex((r) => r.id === id);

  it('metade de cima = por cima da linha no mesmo pai; de baixo = por baixo; grupo aberto = dentro, no topo', () => {
    expect(dropTarget(rows, at(I.t), 'before')).toEqual({ parent: null, index: 3, depth: 0 });
    expect(dropTarget(rows, at(I.t), 'after')).toEqual({ parent: null, index: 2, depth: 0 });
    expect(dropTarget(rows, at(I.g), 'after')).toEqual({ parent: I.g, index: 3, depth: 1 });
    expect(dropTarget(rows, at(I.g), 'after', new Set([I.g]))).toEqual({ parent: null, index: 1, depth: 0 });
    expect(dropTarget(rows, at(I.gg1), 'after')).toEqual({ parent: I.gg, index: 0, depth: 2 });
    expect(dropTarget(rows, 'end', 'after')).toEqual({ parent: null, index: 0, depth: 0 });
  });

  it('plano: reordenar no mesmo pai, entrar num grupo, sem efeito = null, grupo dentro de si = null', () => {
    // "top" para baixo de tudo
    const p1 = planMove(tree, slide, [I.top], { parent: null, index: 0, depth: 0 })!;
    expect(p1).toMatchObject({ parent: null, index: 0, sameParent: true });
    expect(p1.order).toEqual([I.top, I.bg, I.g, I.t]);
    // soltar onde já está
    expect(planMove(tree, slide, [I.top], { parent: null, index: 4, depth: 0 })).toBeNull();
    expect(planMove(tree, slide, [I.top], { parent: null, index: 3, depth: 0 })).toBeNull();
    // "t" e "bg" (ordem de desenho: bg antes de t) para dentro de gg, no topo
    const p2 = planMove(tree, slide, [I.t, I.bg], { parent: I.gg, index: 2, depth: 2 })!;
    expect(p2).toMatchObject({ parent: I.gg, index: 2, sameParent: false, ids: [I.bg, I.t] });
    expect(p2.order).toEqual([I.gg1, I.gg2, I.bg, I.t]);
    // o grupo dentro de si mesmo ou de um filho: impossível
    expect(planMove(tree, slide, [I.g], { parent: I.gg, index: 0, depth: 2 })).toBeNull();
    expect(planMove(tree, slide, [I.gg], { parent: I.gg, index: 0, depth: 2 })).toBeNull();
    // filho de um grupo que também vai: viaja dentro dele
    const p3 = planMove(tree, slide, [I.gg, I.gg1], { parent: null, index: 4, depth: 0 })!;
    expect(p3.ids).toEqual([I.gg]);
  });
});

/**
 * O soltar do painel despacha o `reparentObjects` do E01 com o plano: aqui conferimos que o plano
 * (linha de inserção) e o comando concordam — a lista do destino fica como o painel mostrou — e
 * que a aparência não muda (o teste das contas em si é do E01).
 */
describe('soltar no painel = reparentObjects (E01)', () => {
  it('mesmo pai: só a ordem de desenho muda (1 patch); desfazer devolve igual', () => {
    const doc = paneDoc();
    const r = run(doc, reparentObjects, { slide: 'c.s1', ids: [I.top], parent: null, index: 0 });
    expect(r.patches).toHaveLength(1);
    expect(childrenOf(r.doc, 'c.s1', null).map((o) => o.id)).toEqual([I.top, I.bg, I.g, I.t]);
    expectValid(r.doc);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    // dentro de um grupo também
    // índice = a linha de inserção, contada ANTES de tirar o movido (3 = por cima de tudo no grupo)
    const r2 = run(doc, reparentObjects, { slide: 'c.s1', ids: [I.g1], parent: I.g, index: 3 });
    expect(childrenOf(r2.doc, 'c.s1', I.g).map((o) => o.id)).toEqual([I.gg, I.g2, I.g1]);
    expect(leafWorlds(r2.doc.slides['c.s1']!)).toEqual(leafWorlds(doc.slides['c.s1']!));
  });

  it('sair de um grupo girado e espelhado: aparência igual (1e-6), caixas dos grupos contêm os filhos', () => {
    const doc = paneDoc();
    const before = leafWorlds(doc.slides['c.s1']!);
    const r = run(doc, reparentObjects, { slide: 'c.s1', ids: [I.gg2], parent: null, index: 4 });
    const s = r.doc.slides['c.s1']!;
    expect(childrenOf(r.doc, 'c.s1', null).map((o) => o.id)).toEqual([I.bg, I.g, I.t, I.top, I.gg2]);
    expectSameWorlds(before, leafWorlds(s));
    expectContains(s, I.gg);
    expectContains(s, I.g);
    // a pose ficou no referencial do slide: girada e espelhada (o grupo pai tinha flipH, o avô flipV)
    const moved = readObject(r.doc, 'c.s1', I.gg2)!;
    expect(moved.w).toBe(50);
    expect(moved.h).toBe(30);
    expectValid(r.doc);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  });

  it('entrar num grupo aninhado (e levar um grupo inteiro junto): aparência igual', () => {
    const doc = paneDoc();
    const before = leafWorlds(doc.slides['c.s1']!);
    const r = run(doc, reparentObjects, { slide: 'c.s1', ids: [I.top, I.bg], parent: I.gg, index: 1 });
    const s = r.doc.slides['c.s1']!;
    expect(childrenOf(r.doc, 'c.s1', I.gg).map((o) => o.id)).toEqual([I.gg1, I.bg, I.top, I.gg2]);
    expectSameWorlds(before, leafWorlds(s));
    expectContains(s, I.gg);
    expectContains(s, I.g);
    expectValid(r.doc);
    // a sequência interativa e as animações continuam apontando para os mesmos IDs
    expect(s.timeline?.interactive?.[0]?.trigger).toBe(I.top);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    // o grupo gg inteiro sai de g para o slide
    const r2 = run(doc, reparentObjects, { slide: 'c.s1', ids: [I.gg], parent: null, index: 1 });
    expectSameWorlds(before, leafWorlds(r2.doc.slides['c.s1']!));
    expectContains(r2.doc.slides['c.s1']!, I.g);
    expectValid(r2.doc);
  });

  it('grupo que fica vazio sai (como no PowerPoint); recusa grupo dentro de si e objeto de fora do slide', () => {
    const doc = fixtureDoc();
    // "Next" só tem a Seta: tirá-la para o slide apaga o grupo (um desfazer devolve tudo)
    const r = run(doc, reparentObjects, { slide: 'demo.s257', ids: ['demo.s257/8'], parent: null, index: 3 });
    expect(childrenOf(r.doc, 'demo.s257', null).map((o) => o.id)).toEqual([
      'demo.s257/5',
      'demo.s257/9',
      'demo.s257/8',
    ]);
    expectSameWorlds(leafWorlds(doc.slides['demo.s257']!), leafWorlds(r.doc.slides['demo.s257']!));
    expectValid(r.doc);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    const pd = paneDoc();
    expect(() => run(pd, reparentObjects, { slide: 'c.s1', ids: [I.g], parent: I.gg, index: 0 })).toThrow(CommandError);
    expect(() => run(pd, reparentObjects, { slide: 'c.s1', ids: ['nada'], parent: null, index: 0 })).toThrow(
      CommandError,
    );
  });

  it('propriedade: 300 movimentos aleatórios (semente fixa) — cada passo válido e com a aparência igual; desfazer tudo volta ao início', () => {
    let seed = 12345;
    const rnd = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const start = paneDoc();
    const base = leafWorlds(start.slides['c.s1']!);
    let doc = start;
    const inverses: Parameters<typeof applyPatches>[1][] = [];
    let applied = 0;
    let pruned = 0;
    for (let i = 0; i < 300; i++) {
      const slide = doc.slides['c.s1']!;
      const tree = paneTree(slide);
      const rows = visibleRows(tree);
      const ids = rows.filter(() => rnd() < 0.25).map((r) => r.id);
      if (!ids.length) ids.push(rows[Math.floor(rnd() * rows.length)]!.id);
      const target = dropTarget(
        rows,
        rnd() < 0.05 ? 'end' : Math.floor(rnd() * rows.length),
        rnd() < 0.5 ? 'before' : 'after',
      );
      const plan = target && planMove(tree, slide, ids, target);
      if (!plan) continue;
      const r = run(doc, reparentObjects, { slide: 'c.s1', ids: plan.ids, parent: plan.parent, index: plan.index });
      if (!r.patches.length) continue;
      if (paneTree(r.doc.slides['c.s1']!).rows.length < tree.rows.length) pruned++;
      expectSameWorlds(base, leafWorlds(r.doc.slides['c.s1']!));
      // a lista do destino ficou como o plano (a linha de inserção) disse — menos um grupo que esvaziou e saiu
      const alive = paneTree(r.doc.slides['c.s1']!).byId;
      expect(childrenOf(r.doc, 'c.s1', plan.parent).map((o) => o.id)).toEqual(plan.order.filter((id) => alive.has(id)));
      for (const g of tree.rows.filter((x) => x.object.kind === 'group' && alive.has(x.id))) {
        expectContains(r.doc.slides['c.s1']!, g.id);
      }
      if (i % 30 === 0) expectValid(r.doc);
      inverses.push(r.inverse);
      doc = r.doc;
      applied++;
    }
    expectValid(doc);
    expect(applied).toBeGreaterThan(100);
    console.log(`[E07] propriedade: ${applied} soltares aplicados (${pruned} esvaziaram um grupo, que saiu)`);
    for (const inv of inverses.reverse()) doc = applyPatches(doc, inv);
    expect(doc).toEqual(start);
  });
});

// ---------------------------------------------------------------------------
// Grupos que passam algo aos de dentro (oculto, animado, efeito, ação): entrar/sair é recusado
// ---------------------------------------------------------------------------

/** IDs do slide `c.s2` (nomes = as chaves). */
const T = {
  bg: 'c.s2/1',
  plain: 'c.s2/2',
  p1: 'c.s2/3',
  p2: 'c.s2/4',
  hid: 'c.s2/5',
  hs: 'c.s2/6',
  hs1: 'c.s2/7',
  hs2: 'c.s2/8',
  h1: 'c.s2/9',
  anim: 'c.s2/10',
  a1: 'c.s2/11',
  a2: 'c.s2/12',
  fx: 'c.s2/13',
  fxs: 'c.s2/14',
  fxs1: 'c.s2/15',
  fxs2: 'c.s2/16',
  fx1: 'c.s2/17',
  act: 'c.s2/18',
  c1: 'c.s2/19',
  c2: 'c.s2/20',
  top: 'c.s2/21',
} as const;
const T_NAME: Record<string, string> = Object.fromEntries(Object.entries(T).map(([k, v]) => [v, k]));
const ts = (id: string, x: number, y: number, extra: Partial<ShapeObject> = {}): ShapeObject =>
  shape(id, x, y, 40, 30, { name: T_NAME[id] as string, ...extra });
const tg = (id: string, box: readonly number[], children: SceneObject[], extra: Partial<GroupObject> = {}) =>
  group(id, box[0] as number, box[1] as number, box[2] as number, box[3] as number, children, {
    name: T_NAME[id] as string,
    ...extra,
  });

/**
 * Slide com grupos de TRAÇO: `hid` (oculto, girado, com o subgrupo comum `hs`), `anim` (alvo de
 * animação), `fx` (borda suave, espelhado, com o subgrupo comum `fxs`), `act` (ação ao clicar) — e um
 * grupo comum (`plain`). De baixo para cima: bg, plain, hid, anim, fx, act, top.
 */
function traitSlide(): Slide {
  const objects: SceneObject[] = [
    shape(T.bg, 0, 0, 960, 540, { name: 'bg' }),
    tg(T.plain, [40, 40, 100, 50], [ts(T.p1, 0, 0), ts(T.p2, 60, 20)]),
    tg(T.hid, [200, 60, 140, 70], [tg(T.hs, [0, 0, 90, 40], [ts(T.hs1, 0, 0), ts(T.hs2, 50, 10)]), ts(T.h1, 100, 40)], {
      rot: 20,
      hidden: true,
    }),
    tg(T.anim, [400, 60, 90, 60], [ts(T.a1, 0, 0), ts(T.a2, 50, 30)]),
    tg(
      T.fx,
      [560, 60, 140, 80],
      [tg(T.fxs, [0, 0, 90, 40], [ts(T.fxs1, 0, 0), ts(T.fxs2, 50, 10, { rot: 30 })]), ts(T.fx1, 100, 50)],
      { flipH: true, effects: { softEdge: { radius: 4 } } },
    ),
    tg(T.act, [40, 300, 90, 30], [ts(T.c1, 0, 0), ts(T.c2, 50, 0)], { on: { click: [{ do: 'next' }] } }),
    shape(T.top, 700, 400, 100, 60, { name: 'top' }),
  ];
  return {
    ...emptySlide('c.s2'),
    background: { type: 'solid', color: '#FFFFFF' },
    objects: tighten(objects),
    timeline: {
      main: [
        {
          trigger: 'auto',
          effects: [
            {
              target: { object: T.anim },
              class: 'emph',
              start: 'with',
              delay: 0,
              behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1 }],
            },
          ],
        },
      ],
    },
  } as Slide;
}

/**
 * O que o JOGO vê de cada folha: os grupos com traço acima dela (ID + traços, de fora para dentro) e
 * se começa oculta (ela ou um grupo acima) — e a caixa no MUNDO dos grupos com traço de caixa.
 */
interface GameSig {
  chains: Record<string, string[]>;
  hidden: Record<string, boolean>;
  boxes: Map<string, number[]>;
}

function gameSig(slide: Slide): GameSig {
  const all = worlds(slide.objects);
  const sig: GameSig = { chains: {}, hidden: {}, boxes: new Map() };
  const walk = (list: readonly SceneObject[], chain: string[], hiddenAbove: boolean): void => {
    for (const o of list) {
      const h = hiddenAbove || o.hidden === true;
      if (o.kind !== 'group') {
        sig.chains[o.id] = chain;
        sig.hidden[o.id] = h;
        continue;
      }
      const traits = groupTraits(slide, o);
      if (traits.some((t) => BOX_TRAITS.has(t))) sig.boxes.set(o.id, [...(all.get(o.id) as Matrix2D), o.w, o.h]);
      walk(o.children, traits.length ? [...chain, `${o.id}:${traits.join('+')}`] : chain, h);
    }
  };
  walk(slide.objects, [], false);
  return sig;
}

function expectSameGame(a: GameSig, b: GameSig): void {
  expect(b.chains).toEqual(a.chains);
  expect(b.hidden).toEqual(a.hidden);
  expect([...b.boxes.keys()].sort()).toEqual([...a.boxes.keys()].sort());
  for (const [id, box] of a.boxes) {
    const other = b.boxes.get(id) as number[];
    box.forEach((v, k) => expect(Math.abs(v - (other[k] as number)), `${id}[${k}]`).toBeLessThan(1e-6));
  }
}

describe('entrar/sair de grupo sem mudar o jogo (moveBlock)', () => {
  const doc = paneDoc(traitSlide());
  const slide = doc.slides['c.s2']!;
  const tree: PaneTree = paneTree(slide);
  const o = (id: string): SceneObject => tree.byId.get(id)!.object;
  const plan = (ids: string[], parent: string | null, index: number): MovePlan =>
    planMove(tree, slide, ids, { parent, index, depth: 0 })!;

  it('o slide de traços é válido', () => expectValid(doc));

  it('traços: oculto, animado, efeito, ação e cada um dos outros; grupo comum e forma = nenhum', () => {
    expect(groupTraits(slide, o(T.plain))).toEqual([]);
    expect(groupTraits(slide, o(T.hs))).toEqual([]);
    expect(groupTraits(slide, o(T.p1))).toEqual([]);
    expect(groupTraits(slide, o(T.hid))).toEqual(['hidden']);
    expect(groupTraits(slide, o(T.anim))).toEqual(['animated']);
    expect(groupTraits(slide, o(T.fx))).toEqual(['effects']);
    expect(groupTraits(slide, o(T.act))).toEqual(['action']);
    const g = o(T.plain) as GroupObject;
    expect(groupTraits(slide, { ...g, visibleWhen: 'true' })).toEqual(['condition']);
    expect(groupTraits(slide, { ...g, enabledWhen: 'true' })).toEqual(['condition']);
    expect(groupTraits(slide, { ...g, ui: true })).toEqual(['ui']);
    expect(groupTraits(slide, { ...g, hit: 'bounds' })).toEqual(['hit']);
    expect(groupTraits(slide, { ...g, hit: 'auto' })).toEqual([]);
    expect(groupTraits(slide, { ...g, raster: { asset: 'x', reason: 'manual' } } as GroupObject)).toEqual(['raster']);
    expect(groupTraits(slide, { ...g, identity: 'c:plain' })).toEqual(['identity']);
    // citado por uma ação de OUTRO objeto (ocultar o grupo) e gatilho de sequência interativa
    const hider = shape('c.s2/30', 0, 0, 10, 10, { on: { click: [{ do: 'hide', targets: [T.plain] }] } });
    expect(groupTraits({ ...slide, objects: [...slide.objects, hider] }, g)).toEqual(['referenced']);
    const trig = { ...slide, timeline: { ...slide.timeline!, interactive: [{ trigger: T.plain, groups: [] }] } };
    expect(groupTraits(trig, g)).toEqual(['trigger']);
    expect([...BOX_TRAITS].sort()).toEqual(['animated', 'effects', 'hit', 'identity', 'raster', 'referenced']);
  });

  it('recusa SAIR ou ENTRAR de grupo oculto, animado ou com ação (cita o grupo mais próximo)', () => {
    // a filha visível do grupo OCULTO para o topo do slide: no jogo apareceria desde o início
    const out = moveBlock(tree, slide, plan([T.h1], null, 7));
    expect(out).toEqual({ object: T.h1, group: T.hid, trait: 'hidden', how: 'leave' });
    expect(moveBlockText(tree, out!)).toEqual({
      short: 'não sai de “hid” (oculto)',
      long: 'Não dá para tirar “h1” do grupo “hid”: o grupo começa oculto no jogo, e fora dele “h1” mudaria no jogo.',
    });
    // de dentro do subgrupo COMUM hs: o citado é o oculto acima dele
    expect(moveBlock(tree, slide, plan([T.hs1], null, 7))).toMatchObject({ object: T.hs1, group: T.hid, how: 'leave' });
    // um objeto visível para DENTRO do oculto: sumiria
    const into = moveBlock(tree, slide, plan([T.top], T.hid, 2));
    expect(into).toEqual({ object: T.top, group: T.hid, trait: 'hidden', how: 'enter' });
    expect(moveBlockText(tree, into!).short).toBe('não entra em “hid” (oculto)');
    // sair do ANIMADO (perderia a animação) e do grupo com AÇÃO (perderia o clique); entrar neste
    expect(moveBlock(tree, slide, plan([T.a1], null, 7))).toMatchObject({
      group: T.anim,
      trait: 'animated',
      how: 'leave',
    });
    expect(moveBlock(tree, slide, plan([T.c2], T.plain, 2))).toMatchObject({
      group: T.act,
      trait: 'action',
      how: 'leave',
    });
    expect(moveBlock(tree, slide, plan([T.p1], T.act, 2))).toMatchObject({ object: T.p1, group: T.act, how: 'enter' });
    // seleção mista (um pode, o outro não): recusa e cita o que não pode
    expect(moveBlock(tree, slide, plan([T.p2, T.a2], null, 7))).toMatchObject({ object: T.a2, group: T.anim });
  });

  it('pode: grupos comuns, reordenar DENTRO de um grupo com traço, trocar de subgrupo dentro do oculto', () => {
    expect(moveBlock(tree, slide, plan([T.p1], null, 7))).toBeNull();
    expect(moveBlock(tree, slide, plan([T.top], T.plain, 0))).toBeNull();
    // mesmo pai: só a ordem de desenho (nem o oculto nem o animado recusam)
    const same = plan([T.h1], T.hid, 0);
    expect(same.sameParent).toBe(true);
    expect(moveBlock(tree, slide, same)).toBeNull();
    expect(moveBlock(tree, slide, plan([T.a1], T.anim, 2))).toBeNull();
    // do subgrupo comum hs para o próprio oculto: continua dentro dele (ocultar não depende da caixa)
    expect(moveBlock(tree, slide, plan([T.hs1], T.hid, 2))).toBeNull();
    // ...mas no grupo com EFEITO a caixa importa (a caixa dele seria recalculada): recusa "inside"
    const fx = moveBlock(tree, slide, plan([T.fxs1], T.fx, 2));
    expect(fx).toEqual({ object: T.fxs1, group: T.fx, trait: 'effects', how: 'inside' });
    expect(moveBlockText(tree, fx!).short).toBe('não troca de grupo dentro de “fx” (com efeito 3D/sombra)');
  });

  it('propriedade: 600 soltares aleatórios (semente fixa) — nos ACEITOS o jogo não muda (grupos com traço acima de cada folha, oculta ou não, caixa dos de traço de caixa); os recusados mudariam', () => {
    let seed = 777;
    const rnd = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const start = paneDoc(traitSlide());
    const base = leafWorlds(start.slides['c.s2']!);
    const game0 = gameSig(start.slides['c.s2']!);
    let cur = start;
    const inverses: Parameters<typeof applyPatches>[1][] = [];
    const count = { applied: 0, leave: 0, enter: 0, inside: 0 };
    for (let i = 0; i < 600; i++) {
      const s = cur.slides['c.s2']!;
      const t = paneTree(s);
      const rows = visibleRows(t);
      // 1 objeto na maioria das vezes (como se arrasta), às vezes 2–3
      const n = rnd() < 0.7 ? 1 : 2 + Math.floor(rnd() * 2);
      const ids = Array.from({ length: n }, () => rows[Math.floor(rnd() * rows.length)]!.id);
      const target = dropTarget(
        rows,
        rnd() < 0.05 ? 'end' : Math.floor(rnd() * rows.length),
        rnd() < 0.5 ? 'before' : 'after',
      );
      const p = target && planMove(t, s, ids, target);
      if (!p) continue;
      const args = { slide: 'c.s2', ids: p.ids, parent: p.parent, index: p.index };
      const block = moveBlock(t, s, p);
      if (block) {
        count[block.how]++;
        // sem a recusa, o jogo mudaria: quem sai/entra ganha ou perde um grupo com traço
        if (block.how !== 'inside') {
          const forced = run(cur, reparentObjects, args).doc.slides['c.s2']!;
          expect(gameSig(forced).chains).not.toEqual(gameSig(s).chains);
        }
        continue;
      }
      const r = run(cur, reparentObjects, args);
      if (!r.patches.length) continue;
      expectSameWorlds(base, leafWorlds(r.doc.slides['c.s2']!));
      expectSameGame(game0, gameSig(r.doc.slides['c.s2']!));
      if (i % 20 === 0) expectValid(r.doc);
      inverses.push(r.inverse);
      cur = r.doc;
      count.applied++;
    }
    expectValid(cur);
    console.log(`[E07] traços: ${JSON.stringify(count)} (aceitos / recusados por sair, entrar, caixa)`);
    expect(count.applied).toBeGreaterThan(60);
    expect(count.leave + count.enter).toBeGreaterThan(30);
    expect(count.inside).toBeGreaterThan(0);
    for (const inv of inverses.reverse()) cur = applyPatches(cur, inv);
    expect(cur).toEqual(start);
  });
});

// ---------------------------------------------------------------------------
// Transformar (Morph): o runtime casa só os objetos de TOPO, e o grupo inteiro como UMA peça
// ---------------------------------------------------------------------------

/** Cor própria de cada nome: o conteúdo (geometria + preenchimento) só casa com o mesmo nome. */
const MC = {
  Fundo: '#FFFFFF',
  Roda1: '#111111',
  Roda2: '#222222',
  Corpo: '#333333',
  Sol: '#FFCC00',
  Nuvem1: '#AAAAAA',
  Nuvem2: '#BBBBBB',
  Placa: '#00AA00',
  Voltar: '#0000AA',
  Caixa1: '#440000',
  Caixa2: '#004400',
} as const;
const ms = (id: string, name: keyof typeof MC, x: number, y: number, extra: Partial<ShapeObject> = {}): ShapeObject =>
  shape(id, x, y, 40, 30, { name, fill: { type: 'solid', color: MC[name] }, ...extra });
/** O "Carro" (grupo de 3 peças) do slide `s`, deslocado `dx`. */
const car = (s: string, dx: number): GroupObject =>
  group(
    `${s}/2`,
    100 + dx,
    300,
    120,
    60,
    [ms(`${s}/3`, 'Roda1', 0, 30), ms(`${s}/4`, 'Roda2', 80, 30), ms(`${s}/5`, 'Corpo', 20, 0, { w: 80 })],
    { name: 'Carro' },
  );

/**
 * Capítulo `m`: s1 (Fundo, Carro, Sol) → s2 entra com TRANSFORMAR (o Carro andou; Nuvens e Placa só
 * existem nele) → s3 entra com TRANSFORMAR (o Carro andou mais) → s4 (corte; botão "Voltar" = ir para
 * s2) → s5 (corte, sem vizinho com Transformar). s3–s5 numa 2ª seção (para o caso "não carregada").
 */
function morphDoc(loadSecond = true): EditorDoc {
  const slide = (id: string, objects: SceneObject[], morph = false): Slide =>
    ({
      ...emptySlide(id),
      background: { type: 'solid', color: '#FFFFFF' },
      objects: tighten(objects),
      ...(morph ? { transition: { type: 'morph', ms: 1000 } } : {}),
    }) as Slide;
  const fundo = (s: string) => ms(`${s}/1`, 'Fundo', 0, 0, { w: 960, h: 540 });
  const slides = [
    slide('m.s1', [fundo('m.s1'), car('m.s1', 0), ms('m.s1/6', 'Sol', 800, 40)]),
    slide(
      'm.s2',
      [
        fundo('m.s2'),
        car('m.s2', 200),
        group('m.s2/6', 400, 60, 200, 60, [ms('m.s2/7', 'Nuvem1', 0, 0), ms('m.s2/8', 'Nuvem2', 120, 20)], {
          name: 'Nuvens',
        }),
        ms('m.s2/9', 'Sol', 780, 50),
        ms('m.s2/10', 'Placa', 600, 400),
      ],
      true,
    ),
    slide('m.s3', [fundo('m.s3'), car('m.s3', 400), ms('m.s3/6', 'Sol', 760, 60)], true),
    slide('m.s4', [ms('m.s4/1', 'Voltar', 20, 20, { on: { click: [{ do: 'goto', slide: 'm.s2' }] } })]),
    slide('m.s5', [
      group('m.s5/1', 100, 100, 200, 60, [ms('m.s5/2', 'Caixa1', 0, 0), ms('m.s5/3', 'Caixa2', 100, 20)], {
        name: 'Caixas',
      }),
    ]),
  ];
  const base = fixtureProject().project;
  const project: Project = {
    ...base,
    id: 'morph',
    start: 'm.s1',
    variables: [],
    chapters: [
      {
        id: 'm',
        title: 'M',
        start: 'm.s1',
        kind: 'story',
        onEnd: 'endShow',
        sections: [
          { id: 'main', title: 'Principal', file: 'chapters/m/main.json', slides: ['m.s1', 'm.s2'] },
          { id: 'fim', title: 'Fim', file: 'chapters/m/fim.json', slides: ['m.s3', 'm.s4', 'm.s5'] },
        ],
      },
    ],
  };
  const files: SectionFile[] = [
    { format: 'novelo/1', chapter: 'm', section: 'main', slides: slides.slice(0, 2) },
    { format: 'novelo/1', chapter: 'm', section: 'fim', slides: slides.slice(2) },
  ];
  return createDoc(project, loadSecond ? files : files.slice(0, 1));
}

/**
 * O que o Transformar faz entre o slide `id` e cada vizinho, pelo `planMorph` do RUNTIME no slide de
 * verdade (depois do `reparentObjects`): cada par e, da peça DESTE lado, as folhas que ela leva e a
 * caixa dela (o que se move na tela) — nas duas hipóteses de visibilidade (a de início e "tudo
 * visível"). Igual antes e depois = a transição não mudou.
 */
function morphSig(doc: EditorDoc, id: string): string[] {
  const s = doc.slides[id]!;
  const leaves = (o: SceneObject): string[] => (o.kind === 'group' ? o.children.flatMap(leaves) : [o.id]);
  const r = (v: number | undefined): string => (v ?? 0).toFixed(3);
  const box = (o: SceneObject): string => [o.x, o.y, o.w, o.h, o.rot].map(r).join(',') + (o.flipH ? 'H' : '');
  const out: string[] = [];
  for (const link of morphLinks(doc, id)) {
    const other = doc.slides[link.slide];
    if (!other) {
      out.push(`${link.slide}:não carregado`);
      continue;
    }
    const hidden = new Set([...s.objects, ...other.objects].filter((o) => o.hidden === true).map((o) => o.id));
    for (const [name, vis] of [
      ['início', (x: string) => !hidden.has(x)],
      ['tudo', () => true],
    ] as const) {
      const plan = link.role === 'from' ? planMorph(other, s, vis) : planMorph(s, other, vis);
      for (const p of plan.pairs) {
        const mine = s.objects.find((o) => o.id === (link.role === 'from' ? p.to : p.from))!;
        out.push(`${link.slide}|${name}|${p.from}>${p.to}:${p.rule}|${leaves(mine).sort().join(',')}|${box(mine)}`);
      }
    }
  }
  return out.sort();
}

describe('Transformar: entrar/sair de grupo só quando a transição não muda (moveBlock + morph.ts)', () => {
  const doc = morphDoc();
  const at = (id: string) => {
    const slide = doc.slides[id]!;
    const tree = paneTree(slide);
    const links = morphLinks(doc, id);
    const block = (ids: string[], parent: string | null, index: number) =>
      moveBlock(tree, slide, planMove(tree, slide, ids, { parent, index, depth: 0 })!, links);
    return { slide, tree, links, block };
  };

  it('o projeto do Transformar é válido', () => expectValid(doc));

  it('vizinhos: quem entra com Transformar e de onde (anterior, ir para, seguinte); sem Transformar = nenhum', () => {
    const brief = (id: string) => morphLinks(doc, id).map((l) => `${l.role}:${l.slide}:${l.label}`);
    // s2 entra com Transformar vindo de s1 (anterior) e de s4 (botão "Voltar"); s3 entra vindo de s2
    expect(brief('m.s2')).toEqual(['from:m.s1:slide 1', 'from:m.s4:slide 4', 'to:m.s3:slide 3']);
    expect(brief('m.s1')).toEqual(['to:m.s2:slide 2']);
    expect(brief('m.s3')).toEqual(['from:m.s2:slide 2']);
    expect(brief('m.s4')).toEqual(['to:m.s2:slide 2']);
    expect(brief('m.s5')).toEqual([]);
    // memoizado pelo documento
    expect(morphLinks(doc, 'm.s2')).toBe(morphLinks(doc, 'm.s2'));
  });

  it('o slide DEPOIS do soltar, só na estrutura: quem sai do grupo fica no topo; grupo esvaziado sai', () => {
    const { slide, tree } = at('m.s2');
    const plan = planMove(tree, slide, ['m.s2/7'], { parent: null, index: 5, depth: 0 })!;
    const after = movedStructure(slide, plan);
    expect(after.objects.map((o) => o.name)).toEqual(['Fundo', 'Carro', 'Nuvens', 'Sol', 'Placa', 'Nuvem1']);
    expect((after.objects[2] as GroupObject).children.map((o) => o.name)).toEqual(['Nuvem2']);
    // o mesmo que o comando de verdade faz (ordem e grupos)
    const real = run(doc, reparentObjects, { slide: 'm.s2', ids: plan.ids, parent: null, index: plan.index });
    const names = (l: readonly SceneObject[]): unknown[] =>
      l.map((o) => (o.kind === 'group' ? [o.name, names(o.children)] : o.name));
    expect(names(after.objects)).toEqual(names(real.doc.slides['m.s2']!.objects));
    // as duas Nuvens para fora: o grupo vazio sai
    const both = planMove(tree, slide, ['m.s2/7', 'm.s2/8'], { parent: null, index: 5, depth: 0 })!;
    expect(movedStructure(slide, both).objects.map((o) => o.name)).toEqual([
      'Fundo',
      'Carro',
      'Sol',
      'Placa',
      'Nuvem1',
      'Nuvem2',
    ]);
  });

  it('recusa tirar uma peça do Carro (casado com o slide anterior e o seguinte) e pôr algo nele ou o Sol (casado) num grupo', () => {
    const { tree, block } = at('m.s2');
    const out = block(['m.s2/3'], null, 5);
    expect(out).toEqual({
      object: 'm.s2/3',
      group: 'm.s2/2',
      trait: 'morph',
      how: 'leave',
      morph: { slide: 'm.s1', role: 'from', label: 'slide 1' },
    });
    expect(moveBlockText(tree, out!)).toEqual({
      short: 'não sai de “Carro” (Transformar)',
      long:
        'Não dá para tirar “Roda1” do grupo “Carro”: este slide entra com a transição Transformar vindo do slide 1, ' +
        'e o Transformar leva cada objeto de fora de grupo, e cada grupo inteiro, como uma peça só — fora dele “Roda1” mudaria a transição.',
    });
    // a Nuvem1 (só esmaece) para DENTRO do Carro: o Carro casado mudaria (cita o Carro)
    const into = block(['m.s2/7'], 'm.s2/2', 3);
    expect(into).toMatchObject({ object: 'm.s2/7', group: 'm.s2/2', trait: 'morph', how: 'enter' });
    expect(moveBlockText(tree, into!).short).toBe('não entra em “Carro” (Transformar)');
    // o Sol (de topo, casado) para dentro das Nuvens
    const sol = block(['m.s2/9'], 'm.s2/6', 2);
    expect(sol).toMatchObject({ object: 'm.s2/9', group: 'm.s2/6', trait: 'morph', how: 'enter' });
    expect(moveBlockText(tree, sol!).short).toBe('não entra em “Nuvens” (Transformar)');
    // do lado de quem SAI: s1 → s2 (o seguinte entra com Transformar)
    const s1 = at('m.s1');
    const fromS1 = s1.block(['m.s1/3'], null, 3);
    expect(fromS1).toMatchObject({ trait: 'morph', how: 'leave', morph: { slide: 'm.s2', role: 'to' } });
    expect(moveBlockText(s1.tree, fromS1!).long).toMatch(/: o slide 2 entra com a transição Transformar vindo deste, /);
  });

  it('pode: o que só ESMAECE (Nuvens, Placa) entra e sai de grupo; reordenar no mesmo pai; slide sem vizinho com Transformar', () => {
    const { block } = at('m.s2');
    expect(block(['m.s2/7'], null, 5)).toBeNull(); // Nuvem1 para o topo: esmaece igual
    expect(block(['m.s2/10'], 'm.s2/6', 2)).toBeNull(); // Placa para dentro das Nuvens
    expect(block(['m.s2/4'], 'm.s2/2', 0)).toBeNull(); // Roda2 por baixo da Roda1, no MESMO grupo
    expect(at('m.s5').block(['m.s5/2'], null, 1)).toBeNull(); // Caixas: nenhum vizinho com Transformar
    // reordenar no mesmo pai é sempre aceito — e o painel AVISA quando mexe no Transformar. Desde a W6 (pedido 1
    // do E10) a ORDEM dos filhos não entra no conteúdo de um grupo: trocar as rodas do Carro não o faz esmaecer;
    // a Placa com as Nuvens (as duas esmaecem) também não muda nada
    const s2 = at('m.s2');
    const plan = (ids: string[], parent: string | null, index: number) =>
      planMove(s2.tree, s2.slide, ids, { parent, index, depth: 0 })!;
    expect(morphPairsChange(s2.slide, plan(['m.s2/4'], 'm.s2/2', 0), s2.links)).toBeNull();
    expect(morphPairsChange(s2.slide, plan(['m.s2/10'], null, 2), s2.links)).toBeNull();
  });

  it('vizinho ainda NÃO carregado (seção em segundo plano): não dá para conferir — recusa e diz por quê', () => {
    const partial = morphDoc(false);
    const slide = partial.slides['m.s2']!;
    const tree = paneTree(slide);
    const links = morphLinks(partial, 'm.s2');
    expect(links.map((l) => `${l.role}:${l.slide}`)).toEqual(['from:m.s1', 'unknown:m.s3']);
    const out = moveBlock(tree, slide, planMove(tree, slide, ['m.s2/7'], { parent: null, index: 5, depth: 0 })!, links);
    expect(out).toMatchObject({ trait: 'morph', morph: { slide: 'm.s3', role: 'unknown' } });
    expect(moveBlockText(tree, out!).long).toMatch(/o slide 3 ainda está carregando/);
  });

  it('propriedade: 600 soltares aleatórios no slide com Transformar (semente fixa) — nos ACEITOS (trocando de pai) a transição (pares, peças e caixas) e o jogo não mudam; os recusados pelo Transformar mudariam', () => {
    let seed = 4242;
    const rnd = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const start = morphDoc();
    const sig0 = morphSig(start, 'm.s2');
    expect(sig0.length).toBeGreaterThan(6);
    const game0 = gameSig(start.slides['m.s2']!);
    const base = leafWorlds(start.slides['m.s2']!);
    let cur = start;
    const inverses: Parameters<typeof applyPatches>[1][] = [];
    const count = { reorders: 0, applied: 0, morph: 0, morphWouldChange: 0, inside: 0 };
    for (let i = 0; i < 600; i++) {
      const s = cur.slides['m.s2']!;
      const t = paneTree(s);
      const rows = visibleRows(t);
      const n = rnd() < 0.75 ? 1 : 2;
      const ids = Array.from({ length: n }, () => rows[Math.floor(rnd() * rows.length)]!.id);
      const target = dropTarget(
        rows,
        rnd() < 0.05 ? 'end' : Math.floor(rnd() * rows.length),
        rnd() < 0.5 ? 'before' : 'after',
      );
      const p = target && planMove(t, s, ids, target);
      if (!p) continue;
      const args = { slide: 'm.s2', ids: p.ids, parent: p.parent, index: p.index };
      const block = moveBlock(t, s, p, morphLinks(cur, 'm.s2'));
      if (block) {
        expect(block.trait).toBe('morph');
        count.morph++;
        if (block.how === 'inside') count.inside++;
        // sem a recusa, a transição mudaria (o "dentro" do mesmo grupo de topo é recusado por segurança)
        const forced = run(cur, reparentObjects, args).doc;
        if (JSON.stringify(morphSig(forced, 'm.s2')) !== JSON.stringify(sig0)) count.morphWouldChange++;
        else expect(block.how).toBe('inside');
        continue;
      }
      // reordenar no mesmo pai muda a ordem de desenho DE PROPÓSITO — e a ordem dos filhos entra no
      // conteúdo do grupo que o Morph compara (o Carro deixaria de casar): fica de fora daqui
      if (p.sameParent) {
        count.reorders++;
        continue;
      }
      const r = run(cur, reparentObjects, args);
      if (!r.patches.length) continue;
      expect(morphSig(r.doc, 'm.s2')).toEqual(morphSig(cur, 'm.s2'));
      expectSameWorlds(base, leafWorlds(r.doc.slides['m.s2']!));
      expectSameGame(game0, gameSig(r.doc.slides['m.s2']!));
      if (i % 25 === 0) expectValid(r.doc);
      inverses.push(r.inverse);
      cur = r.doc;
      count.applied++;
    }
    expectValid(cur);
    console.log(
      `[E07] Transformar: ${JSON.stringify(count)} (reordenar fica de fora; aceitos trocando de pai; recusados pelo Transformar)`,
    );
    expect(count.applied).toBeGreaterThan(5);
    expect(count.morph).toBeGreaterThan(100);
    expect(count.morphWouldChange).toBe(count.morph - count.inside);
    for (const inv of inverses.reverse()) cur = applyPatches(cur, inv);
    expect(cur).toEqual(start);
  });
});

describe('Renomear numa linha que a lista não mostra (revealRow)', () => {
  const doc = paneDoc();
  const tree = paneTree(doc.slides['c.s1']!);
  it('o filtro que a esconde sai; grupos recolhidos acima dela abrem; já à vista = nada', () => {
    expect(revealRow(tree, { filter: 'zzz', collapsed: [] }, I.gg1)).toEqual({ filter: '' });
    expect(revealRow(tree, { filter: 'zzz', collapsed: [I.g, I.gg, I.top] }, I.gg1)).toEqual({
      filter: '',
      collapsed: [I.top],
    });
    expect(revealRow(tree, { filter: '', collapsed: [I.gg] }, I.gg2)).toEqual({ collapsed: [] });
    // o filtro mostra a linha (o nome bate): fica, e os grupos aparecem abertos com ele
    expect(revealRow(tree, { filter: 'gg', collapsed: [I.g] }, I.gg2)).toBeNull();
    expect(revealRow(tree, { filter: '', collapsed: [] }, I.gg2)).toBeNull();
    expect(revealRow(tree, { filter: '', collapsed: [] }, 'c.s1/999')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Dados reais (SUB, cópia; outros agentes reimportam local/projects)
// ---------------------------------------------------------------------------

const SUB = join(LOCAL_PROJECTS, 'subteste');
const hasSub = existsSync(join(SUB, 'project.json'));
let copyRoot: string | null = null;
afterAll(() => {
  if (copyRoot) rmSync(copyRoot, { recursive: true, force: true });
});

/** O SUB inteiro, de uma CÓPIA, lido uma vez para os testes abaixo (a integridade confere links entre capítulos). */
let subMemo: EditorDoc | null = null;
function subDoc(): EditorDoc {
  if (subMemo) return subMemo;
  copyRoot = mkdtempSync(join(tmpdir(), 'vnbobo-e07-'));
  const dir = join(copyRoot, 'subteste');
  cpSync(join(SUB, 'project.json'), join(dir, 'project.json'));
  cpSync(join(SUB, 'chapters'), join(dir, 'chapters'), { recursive: true });
  expect(readdirSync(dir)).toEqual(['chapters', 'project.json']);
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = p.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  subMemo = createDoc(p, files);
  return subMemo;
}

/** Só a seção do slide passa no `validateSectionFile` (a integridade do projeto inteiro é conferida à parte). */
function expectSectionValid(doc: EditorDoc, slide: string): void {
  const place = placeOf(doc.project, slide)!;
  const file = sectionFileOf(doc, place.chapter, place.section)!;
  const r = validateSectionFile(JSON.parse(serializeDocument(file)) as unknown);
  expect(r.ok ? [] : r.errors).toEqual([]);
}

/** Limite dos testes com o SUB inteiro (carregar + validar ~20 seções; a máquina costuma estar carregada). */
const SUB_TIMEOUT = 300_000;

describe.skipIf(!hasSub)('SUB real (cópia): slide de 173 objetos e Transformar', () => {
  it(
    'linhas em < 100 ms (Node); arrastar cada filho de grupo para o topo pelo plano do painel: recusa o que mudaria o jogo, o resto sai e volta igual',
    () => {
      const doc = subDoc();
      expectValid(doc);
      const slide = doc.slides['ep3.s2229']!;
      const t0 = performance.now();
      const tree = paneTree(slide);
      const rows = visibleRows(tree);
      const ms = performance.now() - t0;
      expect(rows).toHaveLength(173);
      console.log(`[E07] linhas do ep3.s2229 (173 objetos, 21 grupos): ${ms.toFixed(1)} ms (Node, a frio)`);
      expect(ms).toBeLessThan(100);
      const links = morphLinks(doc, slide.id);
      const base = leafWorlds(slide);
      const game0 = gameSig(slide);
      const morph0 = morphSig(doc, slide.id);
      // cada filho de grupo (que não esvazie o grupo) arrastado para o topo do slide PELO PLANO DO PAINEL
      // (`planMove` + `moveBlock` com os vizinhos do Transformar): os de grupos com traço (no SUB, os
      // ocultos: cartas, lojas) são recusados — e mudariam mesmo; os de grupos comuns saem e voltam sem
      // mudar o jogo, a transição nem a posição
      const count = {
        checked: 0,
        blocked: 0,
        blockedWouldChangeVisibility: 0,
        morphBlocked: 0,
        allowed: 0,
        backEqual: 0,
      };
      let last: EditorDoc | null = null;
      for (const r of rows.filter((x) => x.parent !== null)) {
        const parent = tree.byId.get(r.parent!)!.object as GroupObject;
        if (parent.children.length < 2) continue;
        const plan = planMove(tree, slide, [r.id], { parent: null, index: slide.objects.length, depth: 0 })!;
        expect(plan).toMatchObject({ parent: null, ids: [r.id], sameParent: false });
        const block = moveBlock(tree, slide, plan, links);
        // a conta do E01 vale para todos (posição igual; desfazer devolve o slide igual)
        const out = run(doc, reparentObjects, { slide: slide.id, ids: plan.ids, parent: null, index: plan.index });
        const moved = out.doc.slides[slide.id]!;
        expectSameWorlds(base, leafWorlds(moved));
        expect(applyPatches(out.doc, out.inverse).slides[slide.id]).toEqual(slide);
        const game = gameSig(moved);
        if (block?.trait === 'morph') {
          count.morphBlocked++;
          expect(morphSig(out.doc, slide.id)).not.toEqual(morph0);
        } else if (block) {
          count.blocked++;
          expect(game.chains).not.toEqual(game0.chains);
          // a filha VISÍVEL de um grupo oculto apareceria no jogo desde o início do slide
          if (Object.keys(game0.hidden).some((id) => game.hidden[id] !== game0.hidden[id]))
            count.blockedWouldChangeVisibility++;
        } else {
          count.allowed++;
          expectSameGame(game0, game);
          expect(morphSig(out.doc, slide.id)).toEqual(morph0);
          expectSectionValid(out.doc, slide.id);
          const back = run(out.doc, reparentObjects, {
            slide: slide.id,
            ids: [r.id],
            parent: r.parent,
            index: r.index,
          });
          expectSameWorlds(base, leafWorlds(back.doc.slides[slide.id]!));
          expectSameGame(game0, gameSig(back.doc.slides[slide.id]!));
          expectSectionValid(back.doc, slide.id);
          // devolver pelo painel = o slide de antes (JSON igual, não só a posição)
          if (JSON.stringify(back.doc.slides[slide.id]) === JSON.stringify(slide)) count.backEqual++;
          last = out.doc;
        }
        count.checked++;
      }
      // integridade do projeto inteiro UMA vez, depois de um soltar aceito (as outras seções não mudam)
      if (last) expectValid(last);
      console.log(
        `[E07] SUB ep3.s2229 (vizinhos com Transformar: ${links.length}), filhos de grupo arrastados para o topo pelo plano do painel: ${JSON.stringify(count)}`,
      );
      expect(count.checked).toBeGreaterThan(50);
      expect(count.blocked).toBeGreaterThan(0);
      expect(count.blockedWouldChangeVisibility).toBeGreaterThan(0);
      expect(count.allowed).toBeGreaterThan(0);
      expect(count.backEqual).toBe(count.allowed);
    },
    SUB_TIMEOUT,
  );

  it(
    'Transformar no SUB inteiro: em todo slide que troca Transformar com um vizinho, tirar um filho de grupo pelo painel ou é recusado ou não muda a transição (runtime `planMorph` no slide de verdade)',
    () => {
      const doc = subDoc();
      const count = { slides: 0, morphSlides: 0, tried: 0, allowed: 0, morphBlocked: 0, traitBlocked: 0, verified: 0 };
      const wrong: string[] = [];
      const t0 = performance.now();
      for (const id of Object.keys(doc.slides)) {
        count.slides++;
        const links = morphLinks(doc, id);
        if (!links.length) continue;
        count.morphSlides++;
        const slide = doc.slides[id]!;
        const tree = paneTree(slide);
        let sig0: string[] | null = null;
        for (const r of tree.rows) {
          if (r.parent === null) continue;
          const parent = tree.byId.get(r.parent)!.object as GroupObject;
          if (parent.children.length < 2) continue;
          const plan = planMove(tree, slide, [r.id], { parent: null, index: slide.objects.length, depth: 0 });
          if (!plan) continue;
          count.tried++;
          const block = moveBlock(tree, slide, plan, links);
          if (block && block.trait !== 'morph') {
            count.traitBlocked++;
            continue;
          }
          // os aceitos TODOS; dos recusados pelo Transformar, uma amostra (o 1º de cada slide)
          if (block && sig0) {
            count.morphBlocked++;
            continue;
          }
          sig0 ??= morphSig(doc, id);
          const out = run(doc, reparentObjects, { slide: id, ids: plan.ids, parent: null, index: plan.index });
          const same = JSON.stringify(morphSig(out.doc, id)) === JSON.stringify(sig0);
          count.verified++;
          if (block) {
            count.morphBlocked++;
            if (same && block.how !== 'inside') wrong.push(`recusado sem mudar: ${id} ${r.id} "${r.object.name}"`);
          } else {
            count.allowed++;
            if (!same) wrong.push(`aceito e MUDOU a transição: ${id} ${r.id} "${r.object.name}"`);
          }
        }
      }
      console.log(
        `[E07] SUB, Transformar × entrar/sair de grupo: ${JSON.stringify(count)} em ${(performance.now() - t0).toFixed(0)} ms`,
      );
      expect(wrong).toEqual([]);
      expect(count.morphSlides).toBeGreaterThan(100);
      // antes da recusa, 252 dos 275 soltares aceitos em slides com Transformar mudavam a transição
      expect(count.morphBlocked).toBeGreaterThan(200);
    },
    SUB_TIMEOUT,
  );
});
