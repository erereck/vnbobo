/**
 * L02 (F6) — temporizadores (`TimerRunner`, critério (b)) e "Mostrar na sequência só quando…" (`showWhen`,
 * critério (c)) no núcleo (Node). Os critérios no relógio do jogo de verdade (pausa, sair do slide) estão em
 * `dom-logic.test.ts`.
 */
import {
  buildProjectIndex,
  emptyProject,
  emptyPlayerProfile,
  syncSectionCopies,
  type Project,
  type Section,
  type SequentialNav,
  type SlideId,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { createEvalContext, createRng, newGameState, runActions, sequentialRequest } from '../src/core/index.ts';
import { TimerRunner, sequenceSkip } from '../src/core/logic.ts';
import { fakeHost, NEVER } from './core-support.ts';

const FRAME = 1000 / 60;

/** Simula quadros de ~16,7 ms até `until` e devolve os instantes (ms) de cada disparo, por ID. */
function frames(
  runner: TimerRunner,
  until: number,
  onFire?: (id: string, t: number) => void,
  step = FRAME,
): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (let t = 0; t <= until; t += step)
    for (const timer of runner.due(t)) {
      const list = out.get(timer.id) ?? [];
      list.push(t);
      out.set(timer.id, list);
      onFire?.(timer.id, t);
    }
  return out;
}

describe('L02 (b) — temporizadores (`TimerRunner`)', () => {
  it('"Após N s": dispara UMA vez em `afterMs` ± 1 quadro', () => {
    const r = new TimerRunner([{ id: 't', afterMs: 1000, actions: [] }]);
    const fired = frames(r, 5000).get('t') ?? [];
    expect(fired).toHaveLength(1);
    expect(Math.abs((fired[0] as number) - 1000)).toBeLessThanOrEqual(FRAME);
  });

  it('"A cada N s" (`repeat`): 5 disparos em 5 × `afterMs`, cada um ± 1 quadro (sem deriva)', () => {
    const r = new TimerRunner([{ id: 't', afterMs: 1000, repeat: true, actions: [] }]);
    const fired = frames(r, 5000 + FRAME / 2).get('t') ?? [];
    expect(fired).toHaveLength(5);
    fired.forEach((t, i) => expect(Math.abs(t - 1000 * (i + 1)), `disparo ${i + 1}`).toBeLessThanOrEqual(FRAME));
  });

  it('`repeat` de 16 ms com uma lista que espera 100 ms NÃO empilha listas', () => {
    const r = new TimerRunner([{ id: 't', afterMs: 16, repeat: true, actions: [] }]);
    const running: { end: number }[] = [];
    let maxConcurrent = 0;
    for (let t = 0; t <= 1000; t += FRAME) {
      for (let i = running.length - 1; i >= 0; i--)
        if (t >= (running[i] as { end: number }).end) {
          running.splice(i, 1);
          r.end('t');
        }
      for (const timer of r.due(t)) {
        r.begin(timer.id);
        running.push({ end: t + 100 });
      }
      maxConcurrent = Math.max(maxConcurrent, running.length);
    }
    expect(maxConcurrent).toBe(1);
  });

  it('o jogo engasgou (quadro de 250 ms): um disparo só e o próximo volta à grade', () => {
    const r = new TimerRunner([{ id: 't', afterMs: 100, repeat: true, actions: [] }]);
    expect(r.due(350).map((t) => t.id)).toEqual(['t']);
    expect(r.due(399)).toEqual([]);
    expect(r.due(400).map((t) => t.id)).toEqual(['t']);
  });

  it('`afterMs` inválido (≤ 0 ou não finito) é ignorado', () => {
    const r = new TimerRunner([
      { id: 'z', afterMs: 0, actions: [] },
      { id: 'n', afterMs: Number.NaN, actions: [] },
    ]);
    expect(r.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// (c) "Mostrar na sequência só quando…" — 1.000 sequências sorteadas × modelo ingênuo
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Modelo INGÊNUO (escrito à parte, por filtragem — não é o laço do `resolveSequential`), com o fim do capítulo
 * do runtime: `next` sem destino = `Chapter.onEnd` (`endShow` ou `loop` → `start`).
 */
function naive(
  list: readonly SlideId[],
  hidden: ReadonlySet<SlideId>,
  skipped: ReadonlySet<SlideId>,
  from: SlideId,
  nav: SequentialNav,
  onEnd: 'endShow' | 'loop',
  start: SlideId,
): string | null {
  const at = list.indexOf(from);
  const shown = list.filter((id) => !hidden.has(id) && !skipped.has(id));
  let target: SlideId | null;
  if (nav === 'first') target = shown[0] ?? list[0] ?? null;
  else if (nav === 'last') target = shown.at(-1) ?? list.at(-1) ?? null;
  else if (hidden.has(from)) target = list[nav === 'next' ? at + 1 : at - 1] ?? null;
  else {
    const side = shown.filter((id) => (nav === 'next' ? list.indexOf(id) > at : list.indexOf(id) < at));
    target = (nav === 'next' ? side[0] : side.at(-1)) ?? null;
  }
  if (target !== null) return `slide:${target}`;
  if (nav !== 'next') return null;
  return onEnd === 'loop' ? `slide:${start}` : 'endShow';
}

describe('L02 (c) — "Mostrar na sequência só quando…" pela navegação do runtime', () => {
  it('1.000 sequências sorteadas (semente) = o modelo ingênuo (ocultos, pulados, tudo pulado, onEnd)', async () => {
    const r = mulberry32(20261019);
    const chance = (p: number): boolean => r() < p;
    const int = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
    let checked = 0;
    let toEnd = 0;
    let fromSkipped = 0;
    for (let q = 0; q < 1000; q++) {
      const len = int(1, 9);
      const list = Array.from({ length: len }, (_, i) => `c.s${i + 1}`);
      const hidden = new Set(list.filter(() => chance(0.25)));
      const everything = chance(0.1);
      const skipped = new Set(list.filter((id) => !hidden.has(id) && (everything || chance(0.3))));
      const onEnd = chance(0.5) ? 'loop' : 'endShow';
      const p: Project = emptyProject('seq', 'Seq', 'c', list[0] as string);
      const chapter = p.chapters[0] as Project['chapters'][number];
      chapter.onEnd = onEnd;
      // condição de verdade (variáveis do jogo): `C<i>` verdadeira = mostra; os ocultos também podem ter condição
      p.variables = list.map((_, i) => ({ name: `C${i + 1}`, type: 'boolean', initial: true, scope: 'series' }));
      const cut = int(0, len);
      const sec = (id: string, ids: string[]): Section => {
        const s: Section = { id, title: id, file: `chapters/c/${id}.json`, slides: ids };
        syncSectionCopies(
          s,
          new Map(
            ids.map((x) => [
              x,
              {
                hidden: hidden.has(x),
                ...(skipped.has(x) || chance(0.3) ? { showWhen: `C${list.indexOf(x) + 1}` } : {}),
              },
            ]),
          ),
        );
        return s;
      };
      chapter.sections = [sec('a', list.slice(0, cut)), sec('b', list.slice(cut))];
      const index = buildProjectIndex(p);
      const state = newGameState(p, { seed: 'seq' });
      for (const id of skipped) state.vars[`C${list.indexOf(id) + 1}`] = false;
      const rng = createRng('seq');
      const profile = emptyPlayerProfile(p.id);
      const ctx = () => createEvalContext({ state, rng, tables: new Map(), profile, slide: null });
      const skip = sequenceSkip(index, ctx);
      for (const from of list)
        for (const nav of ['next', 'prev', 'first', 'last'] as const) {
          const want = naive(list, hidden, skipped, from, nav, onEnd, chapter.start);
          const req = sequentialRequest(p, index, from, nav, skip);
          const got = req === null ? null : req.kind === 'slide' ? `slide:${req.slide}` : req.kind;
          expect(got, `${q} ${list.join(',')} h=${[...hidden]} s=${[...skipped]} ${from} ${nav}`).toBe(want);
          checked++;
          if (skipped.has(from)) fromSkipped++;
          if (want === 'endShow' || (nav === 'next' && want === `slide:${chapter.start}` && onEnd === 'loop')) toEnd++;
        }
      // a AÇÃO `next` do intérprete usa o mesmo `skip` (amostra: a partir do 1º slide)
      state.slideId = list[0] as string;
      const res = await runActions([{ do: 'next' }], {
        project: p,
        index,
        state,
        rng,
        host: fakeHost().host,
        eval: ctx(),
        signal: NEVER,
        ...(skip ? { skip } : {}),
      });
      const got =
        res.navigation === null
          ? null
          : res.navigation.kind === 'slide'
            ? `slide:${res.navigation.slide}`
            : res.navigation.kind;
      expect(got).toBe(naive(list, hidden, skipped, list[0] as string, 'next', onEnd, chapter.start));
    }
    expect(checked).toBeGreaterThan(4 * 1000);
    expect(fromSkipped).toBeGreaterThan(500);
    expect(toEnd).toBeGreaterThan(300);
    // ~1–2 s sozinho; com a máquina disputada (portões e Edge de outras tarefas) passou de 5 s
  }, 60_000);

  it('condição que FALHA ao avaliar: o slide NÃO é pulado (registrada 1×)', () => {
    const p = emptyProject('f', 'F', 'c', 'c.s1');
    const chapter = p.chapters[0] as Project['chapters'][number];
    chapter.sections = [
      {
        id: 'a',
        title: 'a',
        file: 'chapters/c/a.json',
        slides: ['c.s1', 'c.s2', 'c.s3'],
        conditional: { 'c.s2': 'Nada > "x" + 1' },
      },
    ];
    const index = buildProjectIndex(p);
    const state = newGameState(p, { seed: 'f' });
    const logs: string[] = [];
    const skip = sequenceSkip(
      index,
      () =>
        createEvalContext({
          state,
          rng: createRng('f'),
          tables: new Map(),
          profile: emptyPlayerProfile('f'),
          slide: null,
        }),
      (m) => logs.push(m),
    );
    expect(sequentialRequest(p, index, 'c.s1', 'next', skip)).toEqual({ kind: 'slide', slide: 'c.s2', via: 'next' });
    expect(sequentialRequest(p, index, 'c.s3', 'prev', skip)).toEqual({ kind: 'slide', slide: 'c.s2', via: 'prev' });
    expect(logs).toHaveLength(1);
  });

  it('projeto sem `showWhen`: nenhum predicado (custo zero)', () => {
    const p = emptyProject('z', 'Z', 'c', 'c.s1');
    expect(sequenceSkip(buildProjectIndex(p), () => ({ get: () => undefined }))).toBeUndefined();
  });
});
