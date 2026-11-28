// @vitest-environment happy-dom
/**
 * PE37 (depois da F8) — o alvo de toque dos botões `ui` (`src/dom/choice-targets.ts`: `uiTouchRects`,
 * `uiTargetsApply`, `uiTouchView`). Puro + a visão montada no jogo (happy-dom). A medida com TOQUES de verdade no Edge
 * está em `e2e-pe37.test.ts`. Projetos SINTÉTICOS.
 */
import type { Project, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { uiTargetsApply, uiTouchRects, uiTouchView, type TouchBox } from '../src/dom/choice-targets.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const STAGE = { w: 960, h: 540 };
/** O mínimo do toque a 360×640 (escala 0,375): 44 / 0,375 pt. */
const MIN = 44 / 0.375;

const box = (id: string, x: number, y: number, w: number, h: number): TouchBox => ({ id, x, y, w, h });

describe('PE37 — retângulos de alvo (puro)', () => {
  it('botão sozinho: cresce por igual para os dois lados até o mínimo; a arte não muda', () => {
    const a = box('a', 380, 150, 200, 67.5);
    const r = uiTouchRects([a], [a], STAGE, MIN).get('a');
    expect(r?.h).toBeCloseTo(MIN, 6);
    expect((r?.y ?? 0) + (r?.h ?? 0) / 2).toBeCloseTo(150 + 67.5 / 2, 6);
    expect(r?.w).toBeCloseTo(200, 6); // já tinha a largura
    expect(a).toEqual(box('a', 380, 150, 200, 67.5));
  });

  it('dois botões a 30 pt: cada um fica com metade do vão e cresce para o lado LIVRE (sem sobrepor)', () => {
    const a = box('a', 380, 150, 200, 67.5);
    const b = box('b', 380, 247.5, 200, 67.5);
    const rects = uiTouchRects([a, b], [a, b], STAGE, MIN);
    const ra = rects.get('a');
    const rb = rects.get('b');
    expect(ra?.h).toBeCloseTo(MIN, 6);
    expect(rb?.h).toBeCloseTo(MIN, 6);
    // o pé de A e o topo de B no MEIO do vão (232,5)
    expect((ra?.y ?? 0) + (ra?.h ?? 0)).toBeCloseTo(232.5, 6);
    expect(rb?.y).toBeCloseTo(232.5, 6);
  });

  it('sem espaço livre bastante: cresce o que der, sem passar do meio do vão nem da borda do palco', () => {
    const a = box('a', 380, 0, 200, 20);
    const b = box('b', 380, 30, 200, 20);
    const c = box('c', 380, 60, 200, 20);
    const rects = uiTouchRects([b], [a, b, c], STAGE, MIN);
    expect(rects.get('b')).toEqual({ x: 380, y: 25, w: 200, h: 30 });
    const top = uiTouchRects([a], [a], STAGE, MIN).get('a');
    expect(top?.y).toBe(0);
    expect(top?.h).toBeCloseTo(MIN, 6);
  });

  it('arte sem ação pintada DEPOIS do botão, logo acima: para na borda dela e o resto vai para baixo', () => {
    const a: TouchBox = { ...box('a', 380, 150, 200, 40), order: 1 };
    const title: TouchBox = { ...box('t', 360, 100, 240, 48), order: 2 };
    const r = uiTouchRects([a], [a], STAGE, MIN, [title]).get('a');
    expect(r?.y).toBeCloseTo(148, 6);
    expect(r?.h).toBeCloseTo(MIN, 6);
    // pintada ANTES (por baixo, o cenário/uma moldura de fundo): não conta — cresce por igual
    const under = uiTouchRects([a], [a], STAGE, MIN, [{ ...title, order: 0 }]).get('a');
    expect((under?.y ?? 0) + (under?.h ?? 0) / 2).toBeCloseTo(170, 6);
    // a que toca o botão (o rótulo por cima dele) também não conta
    const label = uiTouchRects([a], [a], STAGE, MIN, [{ ...box('l', 390, 155, 100, 20), order: 3 }]).get('a');
    expect((label?.y ?? 0) + (label?.h ?? 0) / 2).toBeCloseTo(170, 6);
  });

  it('largura também: vizinho à direita na mesma faixa limita; o grupo que contém o botão não conta', () => {
    const a = box('a', 100, 100, 40, 40);
    const right = box('r', 160, 110, 40, 20);
    const group = box('g', 90, 90, 200, 200);
    const r = uiTouchRects([a], [a, right, group], STAGE, MIN).get('a');
    expect((r?.x ?? 0) + (r?.w ?? 0)).toBeCloseTo(150, 6); // o meio do vão de 20 pt
    expect(r?.w).toBeCloseTo(MIN, 6);
    expect(r?.h).toBeCloseTo(MIN, 6);
  });

  it('uiTargetsApply: projeto importado não; slide do PowerPoint (sldId) não; slide do VNbobo sim', () => {
    const ulid = { id: `demo.s01J${'0'.repeat(23)}` };
    expect(uiTargetsApply(ulid, {})).toBe(true);
    expect(uiTargetsApply({ id: 'demo.s256' }, {})).toBe(false);
    expect(uiTargetsApply(ulid, { import: {} as NonNullable<Project['import']> })).toBe(false);
  });
});

describe('PE37 — na visão montada (uiTouchView)', () => {
  const games: TestGame[] = [];
  afterEach(() => {
    for (const g of games.splice(0)) g.dispose();
  });

  const ID = `demo.s01J${'0'.repeat(23)}`;
  async function mount(slideId: string): Promise<TestGame> {
    const s: Slide = simpleSlide(slideId, {
      objects: [
        button(`${slideId}/1`, [{ do: 'setVar', name: 'money', op: 'add', value: '1' }], {
          x: 380,
          y: 150,
          w: 200,
          h: 67.5,
          ui: true,
        }),
        button(`${slideId}/2`, [{ do: 'setVar', name: 'money', op: 'add', value: '10' }], {
          x: 380,
          y: 247.5,
          w: 200,
          h: 67.5,
          ui: true,
        }),
      ],
    });
    const p = syntheticProject([s]);
    delete (p as { import?: unknown }).import;
    const g = await makeGame({ project: p, slides: [s] });
    games.push(g);
    await g.game.start();
    await until(g, () => g.game.slide?.id === slideId);
    return g;
  }

  it('toque acima do botão, fora do alvo centrado do render (10 pt além): acerta o botão; mouse e hover não', async () => {
    const g = await mount(ID);
    const view = g.game.view;
    if (!view) throw new Error('sem visão');
    const project = { stage: STAGE } as Pick<Project, 'import' | 'stage'>;
    const v = uiTouchView(view, project);
    expect(uiTouchView(view, project)).toBe(v); // a MESMA visão embrulhada
    expect(v.slide).toBe(view.slide);
    // centrado, o render amplia até 150 − (117,3 − 67,5)/2 = 125,1; o retângulo do PE37 vai até 150 − 34,8 = 115,2
    const y = 120;
    expect(view.hitTest(480, y, { touch: true, minTargetPt: MIN })).toBeNull();
    expect(v.hitTest(480, y, { touch: true, minTargetPt: MIN })?.target.id).toBe(`${ID}/1`);
    expect(v.hitTest(480, 110, { touch: true, minTargetPt: MIN })).toBeNull(); // fora do retângulo
    expect(v.hitTest(480, y, { minTargetPt: MIN })).toBeNull(); // mouse
    expect(v.hitTest(480, y, { touch: true, minTargetPt: MIN, interaction: 'hover' })).toBeNull();
    // abaixo do B, do mesmo jeito
    expect(v.hitTest(480, 315 + 20, { touch: true, minTargetPt: MIN })?.target.id).toBe(`${ID}/2`);
    // no vão: cada um com a sua metade (o render já decide; nada muda)
    expect(v.hitTest(480, 225, { touch: true, minTargetPt: MIN })?.target.id).toBe(`${ID}/1`);
    expect(v.hitTest(480, 240, { touch: true, minTargetPt: MIN })?.target.id).toBe(`${ID}/2`);
  });

  it('slide do PowerPoint (sldId): a própria visão, como antes', async () => {
    const g = await mount('demo.s256');
    const view = g.game.view;
    if (!view) throw new Error('sem visão');
    const v = uiTouchView(view, { stage: STAGE });
    expect(v).toBe(view);
    expect(v.hitTest(480, 120, { touch: true, minTargetPt: MIN })).toBeNull();
  });
});
