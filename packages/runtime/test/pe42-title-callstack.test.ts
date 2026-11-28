// @vitest-environment happy-dom
/**
 * PE42 (depois da F8) — entrar no título desenhado (`Project.titleSlide`) por qualquer via que não seja `call` zera a
 * pilha de chamadas. Repro SINTÉTICO: o título `menu.s1` chama (`call`) a tela `tela.s1`; de lá o jogador sai para o
 * título (o player: `halt('title')` + `start({ slide: titleSlide })`, que reaproveita o estado vivo). Antes: a pilha
 * no título crescia 1, 2, 3…; agora 0 em todos os ciclos. `call`/`return` a partir do título (PE34) como antes.
 */
import type { Action, Project, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const act = (a: Record<string, unknown>) => a as unknown as Action;

function slides(): Slide[] {
  return [
    simpleSlide('menu.s1', {
      objects: [
        button('menu.s1/ver', [act({ do: 'call', slide: 'tela.s1' })]),
        button('menu.s1/voltar', [act({ do: 'return' })], { y: 100 }),
      ],
    }),
    simpleSlide('hist.s1', { objects: [button('hist.s1/titulo', [act({ do: 'call', slide: 'menu.s1' })])] }),
    simpleSlide('tela.s1', {
      objects: [
        button('tela.s1/voltar', [act({ do: 'return' })]),
        button('tela.s1/titulo', [act({ do: 'goto', slide: 'menu.s1' })], { y: 100 }),
      ],
    }),
  ];
}

function project(list: Slide[], title = true): Project {
  const p = syntheticProject(list);
  const sec = (ch: string, ids: string[]) => ({
    id: 'main',
    title: 'P',
    file: `chapters/${ch}/main.json`,
    slides: ids,
  });
  p.chapters = [
    { id: 'menu', title: 'Menu', kind: 'launcher', start: 'menu.s1', sections: [sec('menu', ['menu.s1'])] },
    { id: 'tela', title: 'Tela', kind: 'launcher', start: 'tela.s1', sections: [sec('tela', ['tela.s1'])] },
    { id: 'hist', title: 'História', kind: 'story', start: 'hist.s1', sections: [sec('hist', ['hist.s1'])] },
  ];
  p.start = 'menu.s1';
  p.player.autosave = false;
  if (title) p.titleSlide = 'menu.s1';
  return p;
}

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(title = true): Promise<TestGame> {
  const list = slides();
  const g = await makeGame({ project: project(list, title), slides: list });
  games.push(g);
  await g.game.start({ slide: 'menu.s1' });
  await until(g, () => g.game.slide?.id === 'menu.s1');
  await g.sched.advance(32);
  return g;
}

async function click(g: TestGame, object: string, then: string): Promise<void> {
  g.game.input({ type: 'click', object, t: 0 });
  await until(g, () => g.game.slide?.id === then);
  await g.sched.advance(32);
}

async function toTitle(g: TestGame): Promise<void> {
  await g.game.halt('title');
  await g.game.start({ slide: 'menu.s1' });
  await until(g, () => g.game.slide?.id === 'menu.s1');
  await g.sched.advance(32);
}

describe('PE42 — o título zera a pilha de chamadas', () => {
  it('10 ciclos título → call → sair para o título: pilha 0 em todos', async () => {
    const g = await game();
    const depths: number[] = [];
    for (let i = 0; i < 10; i++) {
      await click(g, 'menu.s1/ver', 'tela.s1');
      expect(g.game.state.callStack).toHaveLength(1);
      await toTitle(g);
      depths.push(g.game.state.callStack.length);
    }
    expect(depths).toEqual(Array<number>(10).fill(0));
  });

  it('goto ao título de dentro da tela chamada: pilha 0', async () => {
    const g = await game();
    await click(g, 'menu.s1/ver', 'tela.s1');
    await click(g, 'tela.s1/titulo', 'menu.s1');
    expect(g.game.state.callStack).toHaveLength(0);
  });

  it('call/return a partir do título como antes (PE34): 1 na tela, 0 na volta', async () => {
    const g = await game();
    await click(g, 'menu.s1/ver', 'tela.s1');
    expect(g.game.state.callStack.map((f) => f.returnTo)).toEqual(['menu.s1']);
    await click(g, 'tela.s1/voltar', 'menu.s1');
    expect(g.game.state.callStack).toHaveLength(0);
  });

  it('sem titleSlide: igual a antes (o goto não mexe na pilha)', async () => {
    const g = await game(false);
    await click(g, 'menu.s1/ver', 'tela.s1');
    await click(g, 'tela.s1/titulo', 'menu.s1');
    expect(g.game.state.callStack).toHaveLength(1);
  });

  it('return ao título mantém os quadros de baixo: história call título call tela return', async () => {
    const g = await game();
    await g.game.goto('hist.s1');
    await until(g, () => g.game.slide?.id === 'hist.s1');
    await g.sched.advance(32);
    await click(g, 'hist.s1/titulo', 'menu.s1');
    expect(g.game.state.callStack.map((f) => f.returnTo)).toEqual(['hist.s1']);
    await click(g, 'menu.s1/ver', 'tela.s1');
    await click(g, 'tela.s1/voltar', 'menu.s1');
    expect(g.game.state.callStack.map((f) => f.returnTo)).toEqual(['hist.s1']);
    await click(g, 'menu.s1/voltar', 'hist.s1');
    expect(g.game.state.callStack).toHaveLength(0);
  });
});
