// @vitest-environment happy-dom
/**
 * PE38 (depois da F8) — a pergunta nativa no OBJETO (`Interactions.confirm`): o botão que leva a um começo de jogo por
 * OUTRA cena (um aviso que depois termina em `newGame`). Repro SINTÉTICO: `demo.s1` tem o botão
 * `on: { confirm: 'newGame', click: [setVar money = 7, goto demo.s2] }`. Critérios (S0): Não = nada (variável e slide
 * iguais); Sim = a lista inteira; sem `confirm` no objeto = sem pergunta; sem `GameUi.confirm` = segue sem perguntar.
 */
import type { Action, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConfirmRequest, GameUi } from '../src/dom/game.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const act = (a: Record<string, unknown>) => a as unknown as Action;
const CLICK = [act({ do: 'setVar', name: 'money', op: 'set', value: '7' }), act({ do: 'goto', slide: 'demo.s2' })];

function slides(): Slide[] {
  const asked = button('demo.s1/novo', []);
  (asked as { on: unknown }).on = { confirm: 'newGame', click: CLICK };
  return [
    simpleSlide('demo.s1', { objects: [asked, button('demo.s1/livre', CLICK, { y: 100 })] }),
    simpleSlide('demo.s2'),
  ];
}

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(ui: GameUi): Promise<TestGame> {
  const list = slides();
  const p = syntheticProject(list);
  p.player.autosave = false;
  const g = await makeGame({ project: p, slides: list, ui });
  games.push(g);
  await g.game.start({ slide: 'demo.s1' });
  await until(g, () => g.game.slide?.id === 'demo.s1');
  await g.sched.advance(32);
  return g;
}

function asking(answer: boolean): { ui: GameUi; asked: ConfirmRequest[] } {
  const asked: ConfirmRequest[] = [];
  return {
    asked,
    ui: {
      confirm: (req) => {
        asked.push(req);
        return Promise.resolve(answer);
      },
    },
  };
}

describe('PE38 — confirmação no objeto (on.confirm)', () => {
  it('Não: nenhuma ação do clique roda', async () => {
    const { ui, asked } = asking(false);
    const g = await game(ui);
    const before = g.game.state.vars['money'];
    g.game.input({ type: 'click', object: 'demo.s1/novo', t: 0 });
    await until(g, () => asked.length === 1);
    await g.sched.advance(64);
    expect(asked).toEqual([{ kind: 'newGame' }]);
    expect(g.game.state.vars['money']).toBe(before);
    expect(g.game.slide?.id).toBe('demo.s1');
  });

  it('Sim: a lista inteira (variável e slide)', async () => {
    const { ui, asked } = asking(true);
    const g = await game(ui);
    g.game.input({ type: 'click', object: 'demo.s1/novo', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(asked).toEqual([{ kind: 'newGame' }]);
    expect(g.game.state.vars['money']).toBe(7);
  });

  it('sem confirm no objeto: sem pergunta (como antes)', async () => {
    const { ui, asked } = asking(false);
    const g = await game(ui);
    g.game.input({ type: 'click', object: 'demo.s1/livre', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(asked).toEqual([]);
    expect(g.game.state.vars['money']).toBe(7);
  });

  it('sem GameUi.confirm: segue sem perguntar', async () => {
    const g = await game({});
    g.game.input({ type: 'click', object: 'demo.s1/novo', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(g.game.state.vars['money']).toBe(7);
  });
});
