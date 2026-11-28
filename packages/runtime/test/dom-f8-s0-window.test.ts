// @vitest-environment happy-dom
/**
 * F8 — S0 marco 1, a JANELA no runtime, no JOGO (`dom/game-runtime.ts`; `docs/F8_DESENHO.md` §1, critério (h) do S0):
 * `startChapter { mode: 'replay' }` entra na REVISITA (plantão, fechamento da 2b: os ganchos da F8.09 ligados);
 * os menus `backlog`/`quit` são registrados e ignorados sem congelar o jogo (F8.04); o provedor `saves` está ligado às
 * expressões (`hasSave()` — o índice síncrono da F8.06) e as funções de passagem respondem o valor
 * inerte (F8.14). Projeto SINTÉTICO.
 */
import type { Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameSaves } from '../src/dom/saves.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
  vi.restoreAllMocks();
});

async function game(slides: Slide[]): Promise<TestGame> {
  const project = syntheticProject(slides);
  project.variables = [{ name: 'n', type: 'number', scope: 'series', initial: 0 }];
  const g = await makeGame({ project, slides });
  games.push(g);
  await g.game.start();
  await g.sched.advance(16);
  return g;
}

const logs = (g: TestGame): string[] => g.events.flatMap((e) => (e.type === 'log' ? [`${e.level}: ${e.message}`] : []));

describe('janela do S0 no jogo', () => {
  it('startChapter replay: entra na revisita (ganchos da F8.09 ligados) com at + set', async () => {
    const slides = [
      simpleSlide('demo.s1', {
        objects: [
          button('demo.s1/1', [{ do: 'startChapter', chapter: 'demo', mode: 'replay', at: 'demo.s2', set: { n: 3 } }]),
          button('demo.s1/2', [{ do: 'goto', slide: 'demo.s2' }], { y: 100 }),
        ],
      }),
      simpleSlide('demo.s2'),
    ];
    const g = await game(slides);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(g.game.replayState?.().active).toBe(true);
    expect(g.game.state.vars['n']).toBe(3);
    expect(logs(g).some((l) => /startChapter "replay".*ignorada/.test(l))).toBe(false);
  });

  // F8.04 (onda 2b): a janela acabou — `backlog`/`quit` congelam e saem como evento `menu` (o player trata; dom-f8-title)
  it('menu backlog sai como evento menu (F8.04); sem a capacidade quit (site) o "Sair" nem monta', async () => {
    const slides = [
      simpleSlide('demo.s1', {
        objects: [
          button('demo.s1/1', [{ do: 'menu', menu: 'backlog' }]),
          button('demo.s1/2', [{ do: 'menu', menu: 'quit' }], { y: 100 }),
          button('demo.s1/3', [{ do: 'goto', slide: 'demo.s2' }], { y: 200 }),
        ],
      }),
      simpleSlide('demo.s2'),
    ];
    const g = await game(slides);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(16);
    expect(g.game.paused).toBe(true);
    g.game.resume();
    // plantão (pedido 1 da F8.04): `quitlessSlide` no `loadResolved` — o botão `menu: 'quit'` some no site
    expect(g.game.view?.get('demo.s1/2')).toBeFalsy();
    expect(g.events.filter((e) => e.type === 'menu')).toEqual([{ type: 'menu', menu: 'backlog' }]);
    expect(g.game.slide?.id).toBe('demo.s1');
    g.game.input({ type: 'click', object: 'demo.s1/3', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('expressões do jogo: hasSave() verdadeiro com save gravado (índice da F8.06); here/times/chosen da passagem (F8.14)', async () => {
    const slides = [
      simpleSlide('demo.s1', {
        objects: [
          button('demo.s1/1', [{ do: 'setVar', name: 'n', op: 'set', value: 'hasSave() ? 1 : 2' }]),
          button(
            'demo.s1/2',
            [{ do: 'setVar', name: 'n', op: 'add', value: 'times("demo.s1") * 10 + (here("demo.s1") ? 100 : 0)' }],
            { y: 100 },
          ),
          button('demo.s1/3', [{ do: 'setVar', name: 'n', op: 'add', value: 'chosen("demo.s1") == null ? 1000 : 0' }], {
            y: 200,
          }),
        ],
      }),
    ];
    const g = await game(slides);
    await g.game.save('1');
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/3', t: 0 });
    // F8.14: times = 1 e here verdadeiro na passagem de agora; nenhuma escolha (o slide não tem choices). hasSave():
    // o índice da F8.06 já viu o save gravado acima = 1 (fixado no fechamento da onda 2a — CONTRATO_MUDANCAS)
    expect(g.game.evaluate('hasSave()')).toBe(true);
    await until(g, () => g.game.state.vars['n'] === 1111);
    expect(logs(g).filter((l) => l.startsWith('error'))).toEqual([]);
  });

  it('o provedor saves está LIGADO: hasSave() pergunta aos saves do jogo (dom/saves.ts — a F8.06 dá o índice)', async () => {
    const spy = vi.spyOn(GameSaves.prototype, 'hasSave').mockReturnValue(true);
    const slides = [
      simpleSlide('demo.s1', {
        objects: [button('demo.s1/1', [{ do: 'setVar', name: 'n', op: 'set', value: 'hasSave() ? 1 : 2' }])],
      }),
    ];
    const g = await game(slides);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.state.vars['n'] === 1);
    expect(spy).toHaveBeenCalled();
  });
});
