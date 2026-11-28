// @vitest-environment happy-dom
/**
 * PE30 (depois da F8) — o ALCANCE da revisita (`StartChapterAction.until`, `PlayerSettings.replayUntil`;
 * `dom/revisit.ts`). Projeto SINTÉTICO: o capítulo `a` com as seções `a1` (`a.s1`, `a.s2`), `a2` (`a.s3`) e `a3`
 * (`a.s4`), que termina em `[completeChapter, goto b.s1]` (o encadeamento do roteiro); o capítulo `b`; um `launcher`
 * `x` com os botões de revisita (quem abre). Critérios:
 * - `until: 'section'` em `a1` → no fim de `a1` (a entrada em `a.s3`) de volta ao botão, `replayState` inativo;
 * - `until: 'chapter'` → joga `a1..a3` e volta, NUNCA entra em `b`;
 * - sem `until` e sem `replayUntil` → entra em `b` como antes (F8.09);
 * - `replayUntil: 'chapter'` + `startChapter replay` sem `until` → como `'chapter'`; vale também para a revisita da
 *   lista nativa de Capítulos (`start({ chapter: { mode: 'replay' } })`), que volta à tela de título;
 * - a pausa (sobreposição) não conta como entrada; `call`/`return` também não.
 */
import type { Action, Project, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const act = (a: Record<string, unknown>) => a as unknown as Action;
const next = (id: string) => button(`${id}/next`, [act({ do: 'next' })]);

function slides(): Slide[] {
  return [
    simpleSlide('x.s1', {
      objects: [
        button('x.s1/sec', [act({ do: 'startChapter', chapter: 'a', mode: 'replay', until: 'section' })]),
        button('x.s1/cap', [act({ do: 'startChapter', chapter: 'a', mode: 'replay', until: 'chapter' })], { y: 100 }),
        button('x.s1/sem', [act({ do: 'startChapter', chapter: 'a', mode: 'replay' })], { y: 200 }),
        button('x.s1/a2', [act({ do: 'startChapter', chapter: 'a', mode: 'replay', at: 'a.s3', until: 'section' })], {
          y: 300,
        }),
      ],
    }),
    simpleSlide('a.s1', {
      objects: [next('a.s1'), button('a.s1/call', [act({ do: 'call', slide: 'b.s9' })], { y: 100 })],
    }),
    simpleSlide('a.s2', { objects: [next('a.s2')] }),
    simpleSlide('a.s3', {
      objects: [
        next('a.s3'),
        button('a.s3/go', [act({ do: 'gameOver' })], { y: 100 }),
        button('a.s3/again', [act({ do: 'startChapter', chapter: 'a' })], { y: 200 }),
      ],
    }),
    simpleSlide('a.s4', {
      objects: [button('a.s4/fim', [act({ do: 'completeChapter' }), act({ do: 'goto', slide: 'b.s1' })])],
    }),
    simpleSlide('b.s1', { objects: [next('b.s1')] }),
    simpleSlide('b.s9', { objects: [button('b.s9/back', [act({ do: 'return' })])] }),
    simpleSlide('p.s1'),
  ];
}

function project(list: Slide[], replayUntil?: 'section' | 'chapter'): Project {
  const p = syntheticProject(list);
  const sec = (ch: string, id: string, ids: string[]) => ({
    id,
    title: id,
    file: `chapters/${ch}/${id}.json`,
    slides: ids,
  });
  p.chapters = [
    { id: 'x', title: 'Extras', kind: 'launcher', start: 'x.s1', sections: [sec('x', 'main', ['x.s1'])] },
    {
      id: 'a',
      title: 'A',
      start: 'a.s1',
      pauseSlide: 'p.s1',
      sections: [sec('a', 'a1', ['a.s1', 'a.s2']), sec('a', 'a2', ['a.s3']), sec('a', 'a3', ['a.s4'])],
    },
    { id: 'b', title: 'B', start: 'b.s1', sections: [sec('b', 'main', ['b.s1', 'b.s9'])] },
    { id: 'p', title: 'Pausa', kind: 'launcher', start: 'p.s1', sections: [sec('p', 'main', ['p.s1'])] },
  ];
  p.start = 'x.s1';
  if (replayUntil) p.player.replayUntil = replayUntil;
  return p;
}

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(replayUntil?: 'section' | 'chapter'): Promise<TestGame> {
  const list = slides();
  const g = await makeGame({ project: project(list, replayUntil), slides: list });
  games.push(g);
  await g.game.start({ slide: 'x.s1' });
  await until(g, () => g.game.slide?.id === 'x.s1');
  await g.sched.advance(32);
  return g;
}

async function click(g: TestGame, object: string, then: string): Promise<void> {
  g.game.input({ type: 'click', object, t: 0 });
  await until(g, () => g.game.slide?.id === then);
  await g.sched.advance(32);
}

const entered = (g: TestGame): string[] =>
  g.events.flatMap((e) => (e.type === 'slide' ? [(e as { slide: string }).slide] : []));

describe('PE30 — alcance da revisita', () => {
  it("until 'section' em a1: no fim de a1, de volta ao botão com replayState inativo", async () => {
    const g = await game();
    await click(g, 'x.s1/sec', 'a.s1');
    expect(g.game.replayState?.()).toEqual({ active: true, chapter: 'a', opener: 'x.s1', until: 'section' });
    await click(g, 'a.s1/next', 'a.s2');
    expect(g.game.replayState?.().active).toBe(true);
    await click(g, 'a.s2/next', 'x.s1');
    expect(g.game.replayState?.().active).toBe(false);
    expect(entered(g)).not.toContain('a.s3');
    expect(g.game.state.chapterId).toBe('x');
  });

  it("until 'section' começando em a2 (at): termina ao entrar em a3", async () => {
    const g = await game();
    await click(g, 'x.s1/a2', 'a.s3');
    await click(g, 'a.s3/next', 'x.s1');
    expect(entered(g)).not.toContain('a.s4');
    expect(g.game.replayState?.().active).toBe(false);
  });

  it("until 'chapter': joga a1..a3 e volta; nunca entra em b", async () => {
    const g = await game();
    await click(g, 'x.s1/cap', 'a.s1');
    await click(g, 'a.s1/next', 'a.s2');
    await click(g, 'a.s2/next', 'a.s3');
    await click(g, 'a.s3/next', 'a.s4');
    expect(g.game.replayState?.().active).toBe(true);
    await click(g, 'a.s4/fim', 'x.s1');
    expect(g.game.replayState?.().active).toBe(false);
    expect(entered(g)).not.toContain('b.s1');
  });

  it('sem until e sem replayUntil: entra em b como antes (F8.09)', async () => {
    const g = await game();
    await click(g, 'x.s1/sem', 'a.s1');
    expect(g.game.replayState?.()).toEqual({ active: true, chapter: 'a', opener: 'x.s1' });
    await click(g, 'a.s1/next', 'a.s2');
    await click(g, 'a.s2/next', 'a.s3');
    await click(g, 'a.s3/next', 'a.s4');
    await click(g, 'a.s4/fim', 'b.s1');
    expect(g.game.replayState?.().active).toBe(true);
  });

  it("replayUntil 'chapter' no projeto: o botão sem until vira 'chapter'", async () => {
    const g = await game('chapter');
    await click(g, 'x.s1/sem', 'a.s1');
    expect(g.game.replayState?.().until).toBe('chapter');
    await click(g, 'a.s1/next', 'a.s2');
    await click(g, 'a.s2/next', 'a.s3');
    await click(g, 'a.s3/next', 'a.s4');
    await click(g, 'a.s4/fim', 'x.s1');
    expect(entered(g)).not.toContain('b.s1');
    expect(g.game.replayState?.().active).toBe(false);
  });

  it('replayUntil vale para a revisita da lista nativa de Capítulos (volta ao título)', async () => {
    const g = await game('section');
    await g.game.halt('chapters');
    await g.game.start({ chapter: { id: 'a', mode: 'replay' as 'start' } });
    await until(g, () => g.game.slide?.id === 'a.s1');
    await g.sched.advance(32);
    expect(g.game.replayState?.()).toEqual({ active: true, chapter: 'a', opener: null, until: 'section' });
    await click(g, 'a.s1/next', 'a.s2');
    const halts = g.events.filter((e) => e.type === 'halt').length;
    g.game.input({ type: 'click', object: 'a.s2/next', t: 0 });
    await until(g, () => g.events.filter((e) => e.type === 'halt').length > halts);
    expect(g.game.slide).toBeNull();
    expect(g.game.replayState?.().active).toBe(false);
    expect(entered(g)).not.toContain('a.s3');
  });

  it("gameOver + retry numa revisita 'section' começada em a2: recomeça em a.s3 e ainda termina no fim de a2", async () => {
    const g = await game();
    await click(g, 'x.s1/a2', 'a.s3');
    g.game.input({ type: 'click', object: 'a.s3/go', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'gameOver'));
    await g.game.request({ kind: 'retry' });
    await until(g, () => g.game.slide?.id === 'a.s3');
    await g.sched.advance(32);
    expect(g.game.replayState?.()).toEqual({ active: true, chapter: 'a', opener: 'x.s1', until: 'section' });
    await click(g, 'a.s3/next', 'x.s1');
    expect(entered(g)).not.toContain('a.s4');
    expect(g.game.replayState?.().active).toBe(false);
  });

  it("startChapter comum ao MESMO capítulo dentro de until 'chapter' mantém o alcance", async () => {
    const g = await game();
    await click(g, 'x.s1/cap', 'a.s1');
    await click(g, 'a.s1/next', 'a.s2');
    await click(g, 'a.s2/next', 'a.s3');
    await click(g, 'a.s3/again', 'a.s1');
    expect(g.game.replayState?.()).toEqual({ active: true, chapter: 'a', opener: 'x.s1', until: 'chapter' });
    await click(g, 'a.s1/next', 'a.s2');
    await click(g, 'a.s2/next', 'a.s3');
    await click(g, 'a.s3/next', 'a.s4');
    await click(g, 'a.s4/fim', 'x.s1');
    expect(entered(g)).not.toContain('b.s1');
    expect(g.game.replayState?.().active).toBe(false);
  });

  it('a pausa (sobreposição) e o call/return não contam como saída do alcance', async () => {
    const g = await game();
    await click(g, 'x.s1/sec', 'a.s1');
    g.game.pause();
    await until(g, () => g.game.view?.slide.id === 'p.s1');
    await g.sched.advance(32);
    expect(g.game.replayState?.().active).toBe(true);
    g.game.resume();
    await until(g, () => !g.game.paused);
    await g.sched.advance(32);
    await click(g, 'a.s1/call', 'b.s9');
    expect(g.game.replayState?.().active).toBe(true);
    await click(g, 'b.s9/back', 'a.s1');
    expect(g.game.replayState?.().active).toBe(true);
    await click(g, 'a.s1/next', 'a.s2');
    expect(g.game.replayState?.().active).toBe(true);
  });
});
