// @vitest-environment happy-dom
/**
 * PE34 (depois da F8) — o repro de JOGO, SINTÉTICO: um launcher (`menu.s1`, o "#a") abre uma tela de consulta por
 * `call` ("Ver" → `tela.s1`, o índice "#i"); o índice e a página 2 (`tela.s2`, "#p2") navegam entre si por `goto`; o
 * "Voltar" do índice é `return` com reserva (`fallback: 'none'`, `else: [menu title]`). Antes (`lastViewed`), o Voltar
 * depois de Ver → P2 → Índice voltava à P2; agora volta a quem chamou (pilha 1 → 0). E da pausa DESENHADA: "Opções"
 * (`call` da tela) + "Voltar" (`return`) voltam ao MESMO slide do jogo, sem a pausa. Mais o PE31 no jogo: o
 * `GameUi.confirm` chega do intérprete (`host.confirm`), Não = a pausa continua aberta no mesmo slide.
 */
import type { Action, Project, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConfirmRequest } from '../src/dom/game.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const act = (a: Record<string, unknown>) => a as unknown as Action;
const BACK = act({ do: 'return', fallback: 'none', else: [{ do: 'menu', menu: 'title' }] });

function slides(): Slide[] {
  return [
    simpleSlide('menu.s1', { objects: [button('menu.s1/ver', [act({ do: 'call', slide: 'tela.s1' })])] }),
    simpleSlide('tela.s1', {
      objects: [
        button('tela.s1/p2', [act({ do: 'goto', slide: 'tela.s2' })]),
        button('tela.s1/voltar', [BACK], { y: 100 }),
      ],
    }),
    simpleSlide('tela.s2', { objects: [button('tela.s2/indice', [act({ do: 'goto', slide: 'tela.s1' })])] }),
    simpleSlide('cap.s1', { objects: [button('cap.s1/x', [act({ do: 'next' })])] }),
    simpleSlide('cap.s2'),
    simpleSlide('pausa.s1', {
      objects: [
        button('pausa.s1/opcoes', [act({ do: 'call', slide: 'tela.s1' })]),
        button('pausa.s1/titulo', [act({ do: 'menu', menu: 'title', confirm: true })], { y: 100 }),
      ],
    }),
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
    { id: 'menu', title: 'Menu', kind: 'launcher', start: 'menu.s1', sections: [sec('menu', ['menu.s1'])] },
    { id: 'tela', title: 'Tela', kind: 'launcher', start: 'tela.s1', sections: [sec('tela', ['tela.s1', 'tela.s2'])] },
    {
      id: 'cap',
      title: 'Capítulo',
      start: 'cap.s1',
      pauseSlide: 'pausa.s1',
      sections: [sec('cap', ['cap.s1', 'cap.s2']), { ...sec('cap', ['pausa.s1']), id: 'sis', hidden: ['pausa.s1'] }],
    },
  ];
  p.start = 'menu.s1';
  return p;
}

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function click(g: TestGame, object: string, then: () => boolean): Promise<void> {
  g.game.input({ type: 'click', object, t: 0 });
  await until(g, then);
  await g.sched.advance(32);
}

describe('PE34 — chamar/retornar nas telas desenhadas (jogo)', () => {
  it('Ver → P2 → Índice → Voltar volta ao launcher (#a), pilha 1 → 0', async () => {
    const list = slides();
    const g = await makeGame({ project: project(list), slides: list });
    games.push(g);
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'menu.s1');
    await click(g, 'menu.s1/ver', () => g.game.slide?.id === 'tela.s1');
    expect(g.game.state.callStack).toHaveLength(1);
    await click(g, 'tela.s1/p2', () => g.game.slide?.id === 'tela.s2');
    await click(g, 'tela.s2/indice', () => g.game.slide?.id === 'tela.s1');
    expect(g.game.state.callStack).toHaveLength(1);
    await click(g, 'tela.s1/voltar', () => g.game.slide?.id === 'menu.s1');
    expect(g.game.state.callStack).toHaveLength(0);
  });

  it('o índice aberto SEM call: o Voltar roda a reserva (título)', async () => {
    const list = slides();
    const g = await makeGame({ project: project(list), slides: list });
    games.push(g);
    await g.game.start({ slide: 'tela.s1' });
    await until(g, () => g.game.slide?.id === 'tela.s1');
    expect(g.game.state.callStack).toHaveLength(0);
    g.game.input({ type: 'click', object: 'tela.s1/voltar', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'halt'));
    expect(g.game.slide).toBeNull();
  });

  it('da pausa desenhada: chamar + retornar volta ao MESMO slide do jogo, sem a pausa', async () => {
    const list = slides();
    const g = await makeGame({ project: project(list), slides: list });
    games.push(g);
    await g.game.start({ chapter: { id: 'cap', mode: 'start' } });
    await until(g, () => g.game.slide?.id === 'cap.s1');
    await g.sched.advance(32);
    g.game.pause();
    await until(g, () => g.game.view?.slide.id === 'pausa.s1');
    await g.sched.advance(32);
    await click(g, 'pausa.s1/opcoes', () => g.game.slide?.id === 'tela.s1' && !g.game.paused);
    expect(g.game.state.callStack).toHaveLength(1);
    await click(g, 'tela.s1/voltar', () => g.game.slide?.id === 'cap.s1');
    expect(g.game.paused).toBe(false);
    expect(g.game.state.callStack).toHaveLength(0);
  });
});

describe('PE31 — confirmação no jogo (GameUi.confirm)', () => {
  async function pausedGame(answer: boolean): Promise<{ g: TestGame; asked: ConfirmRequest[] }> {
    const asked: ConfirmRequest[] = [];
    const list = slides();
    const g = await makeGame({
      project: project(list),
      slides: list,
      ui: {
        confirm: (req) => {
          asked.push(req);
          return Promise.resolve(answer);
        },
      },
    });
    games.push(g);
    await g.game.start({ chapter: { id: 'cap', mode: 'start' } });
    await until(g, () => g.game.slide?.id === 'cap.s1');
    await g.sched.advance(32);
    g.game.pause();
    await until(g, () => g.game.view?.slide.id === 'pausa.s1');
    await g.sched.advance(32);
    return { g, asked };
  }

  it('Não: a pausa continua aberta e o jogo no mesmo slide', async () => {
    const { g, asked } = await pausedGame(false);
    g.game.input({ type: 'click', object: 'pausa.s1/titulo', t: 0 });
    await until(g, () => asked.length === 1);
    await g.sched.advance(64);
    expect(asked).toEqual([{ kind: 'title' }]);
    expect(g.game.paused).toBe(true);
    expect(g.game.view?.slide.id).toBe('pausa.s1');
    expect(g.game.slide?.id).toBe('cap.s1');
    expect(g.events.some((e) => e.type === 'halt')).toBe(false);
  });

  it('Sim: sai para o título', async () => {
    const { g, asked } = await pausedGame(true);
    g.game.input({ type: 'click', object: 'pausa.s1/titulo', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'halt'));
    expect(asked).toEqual([{ kind: 'title' }]);
  });
});
