// @vitest-environment happy-dom
/**
 * PE41 (depois da F8) — numa REVISITA, `completeChapter` não marca no PERFIL um capítulo que a campanha não concluiu;
 * e a função `replaying()`. Repro SINTÉTICO: o launcher `x` abre a revisita de `a` (alcance `chapter`); `a` termina em
 * `[completeChapter, goto b.s1]`; `b` tem `unlockWhen: completed("a")`. Critérios (S0): `completedChapters` = `[]`
 * depois do fim da revisita e `completed("a")` falso (`b` bloqueado); fora da revisita, concluído como hoje; um objeto
 * com `visibleWhen: "replaying()"` visível só na revisita (inclusive no 1º slide dela, e some na volta).
 */
import {
  compileExpr,
  emptyPlayerProfile,
  type Action,
  type PlayerProfile,
  type Project,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { createProfileEvalContext } from '../src/core/eval-functions.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const act = (a: Record<string, unknown>) => a as unknown as Action;
const marker = (id: string): SceneObject =>
  ({ ...button(id, [], { x: 400, y: 300 }), visibleWhen: 'replaying()' }) as SceneObject;

function slides(): Slide[] {
  return [
    simpleSlide('x.s1', {
      objects: [
        button('x.s1/rever', [act({ do: 'startChapter', chapter: 'a', mode: 'replay', until: 'chapter' })]),
        button('x.s1/jogar', [act({ do: 'startChapter', chapter: 'a' })], { y: 100 }),
        marker('x.s1/marca'),
      ],
    }),
    simpleSlide('a.s1', { objects: [button('a.s1/next', [act({ do: 'next' })]), marker('a.s1/marca')] }),
    simpleSlide('a.s2', {
      objects: [button('a.s2/fim', [act({ do: 'completeChapter' }), act({ do: 'goto', slide: 'b.s1' })])],
    }),
    simpleSlide('b.s1'),
  ];
}

function project(list: Slide[]): Project {
  const p = syntheticProject(list);
  const sec = (ch: string, ids: string[]) => ({
    id: 'main',
    title: 'P',
    file: `chapters/${ch}/main.json`,
    slides: ids,
  });
  p.chapters = [
    { id: 'x', title: 'Extras', kind: 'launcher', start: 'x.s1', sections: [sec('x', ['x.s1'])] },
    { id: 'a', title: 'A', start: 'a.s1', sections: [sec('a', ['a.s1', 'a.s2'])] },
    { id: 'b', title: 'B', start: 'b.s1', unlockWhen: 'completed("a")', sections: [sec('b', ['b.s1'])] },
  ];
  p.start = 'x.s1';
  p.player.autosave = false;
  return p;
}

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(profile: PlayerProfile): Promise<TestGame> {
  const list = slides();
  const g = await makeGame({ project: project(list), slides: list, extra: { profile } });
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

function shown(g: TestGame, id: string): boolean {
  const el = g.game.view?.get(id)?.el;
  if (!el) return false;
  return el.style.visibility !== 'hidden' && el.style.display !== 'none';
}

const unlockedB = (profile: PlayerProfile, p: Project): boolean => {
  const when = p.chapters.find((c) => c.id === 'b')?.unlockWhen ?? 'true';
  return compileExpr(when).evaluate(createProfileEvalContext(profile)) === true;
};

describe('PE41 — revisita não conclui capítulo no perfil', () => {
  it("revisitar a (alcance chapter) até o fim: completedChapters = [] e completed('a') falso", async () => {
    const profile = emptyPlayerProfile('sintetico');
    const g = await game(profile);
    await click(g, 'x.s1/rever', 'a.s1');
    expect(g.game.replayState?.().active).toBe(true);
    await click(g, 'a.s1/next', 'a.s2');
    await click(g, 'a.s2/fim', 'x.s1');
    await g.game.flush();
    expect(g.game.replayState?.().active).toBe(false);
    expect(profile.completedChapters).toEqual([]);
    expect((await g.storage.profile()).completedChapters).toEqual([]);
    expect(unlockedB(profile, project(slides()))).toBe(false);
    expect(
      g.events.some((e) => e.type === 'log' && e.level === 'info' && e.message.includes('completeChapter "a"')),
    ).toBe(true);
  });

  it('fora da revisita: completeChapter conclui como hoje (b liberado)', async () => {
    const profile = emptyPlayerProfile('sintetico');
    const g = await game(profile);
    await click(g, 'x.s1/jogar', 'a.s1');
    expect(g.game.replayState?.().active).toBe(false);
    await click(g, 'a.s1/next', 'a.s2');
    await click(g, 'a.s2/fim', 'b.s1');
    await g.game.flush();
    expect(profile.completedChapters).toEqual(['a']);
    expect(unlockedB(profile, project(slides()))).toBe(true);
  });

  it('replaying(): visível só na revisita (no 1º slide dela) e some na volta', async () => {
    const g = await game(emptyPlayerProfile('sintetico'));
    expect(shown(g, 'x.s1/marca')).toBe(false);
    await click(g, 'x.s1/rever', 'a.s1');
    expect(shown(g, 'a.s1/marca')).toBe(true);
    await click(g, 'a.s1/next', 'a.s2');
    await click(g, 'a.s2/fim', 'x.s1');
    expect(shown(g, 'x.s1/marca')).toBe(false);
    // a mesma tela numa partida comum
    await click(g, 'x.s1/jogar', 'a.s1');
    expect(shown(g, 'a.s1/marca')).toBe(false);
  });
});
