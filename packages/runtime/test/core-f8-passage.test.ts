/**
 * F8.14 — estado de PASSAGEM no NÚCLEO (`core/passage.ts`, `core/state.ts`, `core/save.ts`, `core/logic.ts`;
 * `docs/F8_DESENHO.md` §2; FORMATO §10.5): as regras de começo/continuação/restauração, as variáveis de seção, o
 * save/checkpoint/quadro de `call`, as dependências das regras e as medidas do critério (g) (entrada de slide e tamanho
 * do save num projeto SINTÉTICO de 10 mil falas). Projetos SINTÉTICOS.
 */
import {
  buildProjectIndex,
  emptyPlayerProfile,
  evalExpr,
  type EntryVia,
  type Project,
  type ProjectIndex,
  type SlideId,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  ChangeTracker,
  createEvalContext,
  createRng,
  crosses,
  enterSlide,
  exprDeps,
  makeCheckpoint,
  newGameState,
  restoreSave,
  retryState,
  snapshotSave,
  startChapterState,
  takeEntrySnapshot,
  type GameState,
} from '../src/core/index.ts';
import { onChoiceActivated, onSlideEntered, passageVersion } from '../src/core/passage.ts';

/** Capítulo `c1` com as seções `a` (a1..a3), `b` (b1..b2) e `z` (z1); variáveis de seção em `a` e `b`. */
function makeProject(): Project {
  return {
    format: 'novelo/1',
    id: 'sintetico',
    title: 'Sintético',
    stage: { w: 960, h: 540 },
    start: 'c1.a1',
    chapters: [
      {
        id: 'c1',
        title: 'Um',
        start: 'c1.a1',
        sections: [
          { id: 'a', title: 'A', file: 'chapters/c1/a.json', slides: ['c1.a1', 'c1.a2', 'c1.a3'] },
          { id: 'b', title: 'B', file: 'chapters/c1/b.json', slides: ['c1.b1', 'c1.b2'] },
          { id: 'z', title: 'Z', file: 'chapters/c1/z.json', slides: ['c1.z1'] },
        ],
      },
    ],
    variables: [
      { name: 'tries', type: 'number', initial: 0, scope: 'section', chapter: 'c1', section: 'a' },
      { name: 'picked', type: 'list', initial: [], scope: 'section', chapter: 'c1', section: 'b' },
      { name: 'money', type: 'number', initial: 5, scope: 'series' },
    ],
    tables: [],
    tracks: [],
    player: {},
  } as unknown as Project;
}

interface World {
  project: Project;
  index: ProjectIndex;
  state: GameState;
  enter(slide: SlideId, via?: EntryVia, fresh?: boolean): void;
  ev(src: string): unknown;
}

function world(): World {
  const project = makeProject();
  const index = buildProjectIndex(project);
  const w: World = {
    project,
    index,
    state: newGameState(project, { seed: 's' }),
    enter(slide, via = 'goto', fresh = false) {
      const from = w.state.history.at(-1) ?? null;
      enterSlide(w.state, slide, index, via);
      onSlideEntered({ state: w.state, project, index }, from, slide, { via, fresh, loaded: false });
      takeEntrySnapshot(w.state);
    },
    ev(src) {
      const ctx = createEvalContext({
        state: w.state,
        rng: createRng('x'),
        tables: new Map(),
        profile: emptyPlayerProfile(project.id),
        slide: null,
      });
      return evalExpr(src, ctx);
    },
  };
  w.enter('c1.a1', 'newGame', true);
  return w;
}

const choose = (w: World, slide: SlideId, item: string) =>
  onChoiceActivated({ state: w.state, project: w.project, index: w.index }, slide, item);

describe('F8.14: começo, continuação e as funções', () => {
  it('dentro da seção a passagem continua; toda entrada soma 1 (inclusive a reentrada); fora dela, false/0/null', () => {
    const w = world();
    w.enter('c1.a2');
    w.enter('c1.a1');
    w.enter('c1.a1'); // reentrada por salto no MESMO slide
    expect(w.state.passage).toEqual({ section: 'c1/a', visits: { 'c1.a1': 3, 'c1.a2': 1 }, chosen: {} });
    expect(w.ev('[here("c1.a2"), here("c1.a3"), times("c1.a1"), chosen("c1.a1")]')).toEqual([true, false, 3, null]);
    choose(w, 'c1.a1', 'c1.a1/x');
    choose(w, 'c1.a1', 'c1.a1/y');
    expect(w.ev('chosen("c1.a1")')).toBe('c1.a1/y');
    choose(w, 'c1.b1', 'c1.b1/x'); // menu de outra seção: ignorado
    expect(w.state.passage?.chosen).toEqual({ 'c1.a1': 'c1.a1/y' });
    w.enter('c1.b1');
    expect(w.ev('[here("c1.a2"), times("c1.a1"), chosen("c1.a1"), visited("c1.a2")]')).toEqual([false, 0, null, true]);
  });

  it('newGame e startChapter SEMPRE começam passagem (mesmo na mesma seção); variáveis de seção no initial', () => {
    const w = world();
    w.state.vars['tries'] = 4;
    w.enter('c1.a2');
    expect(w.state.vars['tries']).toBe(4);
    const s = startChapterState(w.state, w.project, w.index, 'c1');
    w.state = s;
    w.enter('c1.a1', 'startChapter', true);
    expect(w.state.passage).toEqual({ section: 'c1/a', visits: { 'c1.a1': 1 }, chosen: {} });
    expect(w.state.vars['tries']).toBe(0);
    w.state.vars['tries'] = 2;
    w.enter('c1.a1', 'newGame', true);
    expect(w.state.vars['tries']).toBe(0);
  });

  it('variável de seção vale initial fora dela; na volta, passagem nova e initial de novo', () => {
    const w = world();
    w.state.vars['tries'] = 3;
    w.state.vars['money'] = 9;
    w.enter('c1.b1');
    expect(w.state.vars['tries']).toBe(0);
    expect(w.state.vars['money']).toBe(9); // série: não muda
    w.state.vars['picked'] = ['x'];
    w.enter('c1.a1');
    expect(w.state.vars['picked']).toEqual([]);
  });
});

describe('F8.14: call/return', () => {
  it('call para outra seção: o quadro guarda a passagem do chamador e as variáveis dela ficam; return a devolve', () => {
    const w = world();
    w.enter('c1.a2');
    choose(w, 'c1.a2', 'c1.a2/1');
    w.state.vars['tries'] = 2;
    const caller = structuredClone(w.state.passage);
    w.enter('c1.b1', 'call');
    expect(w.state.callStack.at(-1)?.passage).toEqual(caller);
    expect(w.state.passage?.section).toBe('c1/b');
    expect(w.state.vars['tries']).toBe(2); // suspensa, não saiu
    w.state.vars['picked'] = ['q'];
    w.enter('c1.b2'); // dentro do chamado
    w.enter('c1.a2', 'return');
    expect(w.state.passage).toEqual({ ...caller, visits: { ...caller?.visits, 'c1.a2': 2 } });
    expect(w.state.vars['tries']).toBe(2);
    expect(w.state.vars['picked']).toEqual([]); // o chamado acabou: initial
    expect(w.ev('chosen("c1.a2")')).toBe('c1.a2/1');
  });

  it('call dentro da MESMA seção continua a passagem; o return também (o que o chamado fez conta)', () => {
    const w = world();
    w.enter('c1.a3', 'call');
    w.enter('c1.a1', 'return');
    expect(w.state.passage).toEqual({ section: 'c1/a', visits: { 'c1.a1': 2, 'c1.a3': 1 }, chosen: {} });
  });

  it('call aninhado: as duas passagens suspensas guardam as variáveis; return sem passagem no quadro = nova', () => {
    const w = world();
    w.state.vars['tries'] = 1;
    w.enter('c1.b1', 'call');
    w.state.vars['picked'] = ['p'];
    w.enter('c1.z1', 'call');
    expect([w.state.vars['tries'], w.state.vars['picked']]).toEqual([1, ['p']]);
    w.enter('c1.b1', 'return');
    expect(w.state.vars['picked']).toEqual(['p']);
    // quadro antigo (save de antes da F8): sem passagem guardada — o return começa passagem nova
    delete w.state.callStack[0]?.passage;
    w.enter('c1.a1', 'return');
    expect(w.state.passage).toEqual({ section: 'c1/a', visits: { 'c1.a1': 1 }, chosen: {} });
    expect(w.state.vars['tries']).toBe(0);
  });
});

describe('F8.14: save, load, "voltar fala", checkpoint e retry', () => {
  it('o save leva a passagem (a pilha também); carregar restaura sem somar a entrada', () => {
    const w = world();
    w.enter('c1.a2');
    choose(w, 'c1.a2', 'c1.a2/1');
    w.enter('c1.b1', 'call');
    const save = snapshotSave(w.state, w.project, '1', new Date(0), 'current');
    expect(save.passage?.section).toBe('c1/b');
    expect(save.callStack[0]?.passage?.chosen).toEqual({ 'c1.a2': 'c1.a2/1' });
    const restored = restoreSave(save, w.project, w.index).state;
    expect(restored.passage).toEqual(save.passage);
    expect(restored.callStack[0]?.passage).toEqual(save.callStack[0]?.passage);
    w.state = restored;
    w.enter(restored.slideId, 'load', true);
    expect(w.state.passage).toEqual(save.passage); // a entrada já tinha sido contada
    w.enter('c1.a2', 'return');
    expect(w.ev('chosen("c1.a2")')).toBe('c1.a2/1');
  });

  it('autosave/"voltar fala" gravam o instantâneo de entrada (com a entrada contada)', () => {
    const w = world();
    w.enter('c1.a2');
    choose(w, 'c1.a2', 'c1.a2/9'); // depois do instantâneo: não vai
    const entry = snapshotSave(w.state, w.project, 'auto:1', new Date(0), 'entry');
    expect(entry.passage).toEqual({ section: 'c1/a', visits: { 'c1.a1': 1, 'c1.a2': 1 }, chosen: {} });
  });

  it('save sem passage (de antes da F8) e save de outra seção: passagem nova, contando a entrada', () => {
    const w = world();
    w.enter('c1.a2');
    const save = snapshotSave(w.state, w.project, '1', new Date(0), 'current');
    delete save.passage;
    w.state = restoreSave(save, w.project, w.index).state;
    expect(w.state.passage).toBeUndefined();
    w.enter(w.state.slideId, 'load', true);
    expect(w.state.passage).toEqual({ section: 'c1/a', visits: { 'c1.a2': 1 }, chosen: {} });
  });

  it('restoreSave: a passagem segue os redirecionamentos e perde os slides que não existem mais', () => {
    const w = world();
    w.enter('c1.a2');
    choose(w, 'c1.a2', 'c1.a2/1');
    const save = snapshotSave(w.state, w.project, '1', new Date(0), 'current');
    save.passage = { section: 'c1/a', visits: { 'c1.old': 2, 'c1.a2': 1, 'c1.gone': 1 }, chosen: { 'c1.old': 'o/1' } };
    w.project.redirects = { slides: { 'c1.old': 'c1.a3' }, objects: { 'o/1': 'c1.a3/1' } };
    const s = restoreSave(save, w.project, w.index).state;
    expect(s.passage).toEqual({ section: 'c1/a', visits: { 'c1.a3': 2, 'c1.a2': 1 }, chosen: { 'c1.a3': 'c1.a3/1' } });
  });

  it('checkpoint guarda a passagem; retry com checkpoint a restaura sem somar; checkpoint antigo = nova', () => {
    const w = world();
    w.enter('c1.a2');
    w.state.checkpoint = makeCheckpoint(w.state);
    const kept = structuredClone(w.state.passage);
    w.enter('c1.a3');
    w.enter('c1.b1');
    w.state = retryState(w.state, w.index) as GameState;
    w.enter(w.state.slideId, 'retry', true);
    expect(w.state.passage).toEqual(kept);
    delete w.state.checkpoint?.passage;
    w.state = retryState(w.state, w.index) as GameState;
    w.enter(w.state.slideId, 'retry', true);
    expect(w.state.passage).toEqual({ section: 'c1/a', visits: { 'c1.a2': 1 }, chosen: {} });
  });
});

describe('F8.14: regras (core/logic.ts) — dependências da passagem', () => {
  it('here/times/chosen dependem da passagem (não "sempre"); entrada contada, escolha e passagem nova mudam', () => {
    for (const src of ['here("c1.a1")', 'times("c1.a1") > 1', 'chosen("c1.a1") == "x"']) {
      const d = exprDeps(src);
      expect(d.always, src).toBe(false);
      expect(d.passage, src).toBe(true);
    }
    const w = world();
    const t = new ChangeTracker();
    t.reset(w.state, { profile: 0 });
    const v0 = passageVersion(w.state);
    w.enter('c1.a1'); // reentrada: posição e visitados iguais — só a passagem muda
    expect(passageVersion(w.state).version).toBe(v0.version + 1);
    const c1 = t.take(w.state, { profile: 0 });
    expect([c1.position, c1.visited, c1.passage]).toEqual([false, false, true]);
    expect(crosses(exprDeps('times("c1.a1") > 1'), c1)).toBe(true);
    expect(crosses(exprDeps('money > 1'), c1)).toBe(false);
    choose(w, 'c1.a1', 'c1.a1/1');
    expect(t.take(w.state, { profile: 0 }).passage).toBe(true);
    choose(w, 'c1.a1', 'c1.a1/1'); // a mesma escolha de novo: nada muda
    expect(t.take(w.state, { profile: 0 }).passage).toBeFalsy();
    w.enter('c1.b1');
    expect(t.take(w.state, { profile: 0 }).passage).toBe(true);
  });
});

describe('F8.14 (g): medidas num projeto sintético de 10 mil falas', () => {
  /** 14 capítulos, 120 seções, 10.000 slides (1 fala por slide — o pior caso para a passagem). */
  function bigProject(): Project {
    const p = makeProject();
    p.chapters = [];
    p.variables = [{ name: 'money', type: 'number', initial: 0, scope: 'series' }];
    let n = 0;
    for (let c = 1; c <= 14; c++) {
      const chapter = `cap${String(c).padStart(2, '0')}`;
      const sections: Project['chapters'][number]['sections'] = [];
      for (let k = 1; k <= (c <= 8 ? 9 : 8); k++) {
        const slides: SlideId[] = [];
        for (let i = 0; i < 84 && n < 10_000; i++) slides.push(`${chapter}.s${String(++n).padStart(5, '0')}`);
        sections.push({ id: `sec${k}`, title: `S${k}`, file: `chapters/${chapter}/sec${k}.json`, slides });
        p.variables.push({
          name: `local_${c}_${k}`,
          type: 'number',
          initial: 0,
          scope: 'section',
          chapter,
          section: `sec${k}`,
        });
      }
      p.chapters.push({ id: chapter, title: chapter, start: sections[0]?.slides[0] ?? '', sections });
    }
    p.start = p.chapters[0]?.start ?? '';
    return p;
  }

  function p95(xs: number[]): number {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.floor(s.length * 0.95)] ?? 0;
  }

  it(
    'entrada de slide: p95 com a passagem − sem ≤ 1 ms; o save cresce ≤ 2 KB no capítulo maior',
    { timeout: 60_000 },
    () => {
      const project = bigProject();
      const index = buildProjectIndex(project);
      const all = project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides));
      expect(all.length).toBe(10_000);
      const run = (withPassage: boolean): number[] => {
        const state = newGameState(project, { seed: 's' });
        const times: number[] = [];
        // 1 a cada 4 slides do projeto inteiro (2.500 entradas: o instantâneo copia os visitados, que crescem)
        for (let i = 0; i < all.length; i += 4) {
          const slide = all[i] as SlideId;
          // a cada 30 entradas um salto para trás (o laço de um menu)
          const target = i % 120 === 116 ? (all[i - 8] as SlideId) : slide;
          const t0 = performance.now();
          enterSlide(state, target, index, i === 0 ? 'newGame' : 'goto');
          if (withPassage)
            onSlideEntered({ state, project, index }, null, target, {
              via: i === 0 ? 'newGame' : 'goto',
              fresh: i === 0,
              loaded: false,
            });
          takeEntrySnapshot(state);
          times.push(performance.now() - t0);
        }
        return times;
      };
      run(true); // aquecimento
      run(false);
      const without = p95(run(false));
      const withP = p95(run(true));
      // eslint-disable-next-line no-console
      console.log(`[F8.14 g] entrada p95: sem passagem ${without.toFixed(4)} ms, com ${withP.toFixed(4)} ms`);
      expect(withP - without).toBeLessThanOrEqual(1);

      // tamanho: atravessa o capítulo MAIOR inteiro (9 seções × 84 slides) com uma escolha a cada 30 falas
      const state = newGameState(project, { seed: 's' });
      const ch = project.chapters[0]!;
      const base = JSON.stringify(snapshotSave(state, project, '1', new Date(0), 'current')).length;
      let worst = 0;
      for (const sec of ch.sections)
        for (const slide of sec.slides) {
          enterSlide(state, slide, index, 'goto');
          onSlideEntered({ state, project, index }, null, slide, { via: 'goto', fresh: false, loaded: false });
          // uma escolha a cada 30 falas (os menus do capítulo)
          if (Number(slide.slice(-5)) % 30 === 0) onChoiceActivated({ state, project, index }, slide, `${slide}/1`);
          const save = snapshotSave(state, project, '1', new Date(0), 'current');
          const withoutPassage = { ...save };
          delete withoutPassage.passage;
          worst = Math.max(worst, JSON.stringify(save).length - JSON.stringify(withoutPassage).length);
        }
      // eslint-disable-next-line no-console
      console.log(
        `[F8.14 g] save: base ${base} B; a passagem soma no máximo ${worst} B (seção de 84 slides, uma escolha a cada 30)`,
      );
      expect(worst).toBeLessThanOrEqual(2048);
    },
  );
});
