// @vitest-environment happy-dom
/**
 * F8 — fechamento da onda 2b (arquiteto de plantão): os ganchos pedidos pela F8.04/F8.07/F8.09/F8.14/F8.15 ligados no
 * PRÓPRIO `game-runtime.ts` (sem montar nada no teste). Projeto SINTÉTICO (capítulo `demo`, variável `n`).
 *
 * - F8.04 (pedido 3): voltar de uma tela por cima (Salvar) reavalia a visão — `visibleWhen: "hasSave()"` aparece sem
 *   trocar de slide; uma escolha que ficou desabilitada perde a seleção;
 * - F8.15 (pedido 1): a opção sensível do projeto vale no jogo e cada troca vai ao registro;
 * - F8.14 (pedido 1): a visão é reavaliada depois da entrada (`times()` do próprio slide no salto para si mesmo — o
 *   contorno `pendingPassage` também acerta este caso: o teste é de regressão, não distingue os dois).
 */
import type { ImageObject, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(slides: Slide[], over: (p: ReturnType<typeof syntheticProject>) => void = () => {}) {
  const project = syntheticProject(slides);
  project.variables = [{ name: 'n', type: 'number', scope: 'series', initial: 0 }];
  over(project);
  const g = await makeGame({ project, slides });
  games.push(g);
  await g.game.start();
  await g.sched.advance(16);
  return g;
}

function shown(g: TestGame, id: string): boolean {
  const el = g.game.view?.get(id)?.el;
  if (!el) return false;
  return el.style.visibility !== 'hidden' && el.style.display !== 'none';
}

const logs = (g: TestGame): string[] => g.events.flatMap((e) => (e.type === 'log' ? [e.message] : []));

describe('plantão 2b — ganchos ligados no jogo', () => {
  it('F8.04: voltar do Salvar reavalia hasSave() no slide atual (sem nova entrada)', async () => {
    const slides = [
      simpleSlide('demo.s1', {
        objects: [
          button('demo.s1/save', [{ do: 'menu', menu: 'save' }]),
          button('demo.s1/flag', [], { y: 100, visibleWhen: 'hasSave()' }),
        ],
      }),
    ];
    const g = await game(slides);
    expect(shown(g, 'demo.s1/flag')).toBe(false);
    g.game.input({ type: 'click', object: 'demo.s1/save', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'menu' && e.menu === 'save'));
    // a tela do player grava por cima (o jogo congelado) e fecha
    await g.game.save('1');
    g.game.resume();
    await g.sched.advance(16);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(shown(g, 'demo.s1/flag')).toBe(true);
  });

  it('F8.04: voltar do Salvar tira a seleção de uma escolha que ficou desabilitada', async () => {
    const slides = [
      simpleSlide('demo.s1', {
        objects: [
          button('demo.s1/a', [], { enabledWhen: '!hasSave()' }),
          button('demo.s1/b', [], { y: 100 }),
          button('demo.s1/save', [{ do: 'menu', menu: 'save' }], { y: 200 }),
        ],
        choices: { items: ['demo.s1/a', 'demo.s1/b'] },
      }),
    ];
    const g = await game(slides);
    const sel = (id: string) => g.game.view?.get(id)?.el.dataset['nvSelected'];
    expect(sel('demo.s1/a')).toBe('1');
    g.game.input({ type: 'click', object: 'demo.s1/save', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'menu' && e.menu === 'save'));
    await g.game.save('1');
    g.game.resume();
    await g.sched.advance(16);
    expect(sel('demo.s1/a')).toBe('0');
    expect(sel('demo.s1/b')).toBe('1');
  });

  it('F8.15: a opção sensível do projeto vale no jogo e cada troca vai ao registro', async () => {
    const img = (id: string, asset: string, extra: Partial<ImageObject> = {}): ImageObject => ({
      id,
      name: id,
      kind: 'image',
      x: 10,
      y: 10,
      w: 100,
      h: 80,
      image: { asset },
      ...extra,
    });
    const SENS = 'c'.repeat(16);
    const ALT = 'd'.repeat(16);
    const slides = [simpleSlide('demo.s1', { objects: [img('demo.s1/1', SENS, { sensitive: { alt: ALT } })] })];
    const g = await game(slides, (p) => {
      p.player = {
        ...p.player,
        options: [{ id: 'suave_zz', label: 'Suavizar', default: true, role: 'sensitive' }],
      };
    });
    const html = g.game.view?.get('demo.s1/1')?.el.outerHTML ?? '';
    expect(html).not.toContain(SENS);
    expect(logs(g).some((m) => m.includes('conteúdo sensível') && m.includes('demo.s1/1'))).toBe(true);
  });

  it('F8.14: depois da entrada, times() do próprio slide vale a entrada (salto para si mesmo)', async () => {
    const slides = [
      simpleSlide('demo.s1', {
        objects: [
          button('demo.s1/again', [{ do: 'goto', slide: 'demo.s1' }]),
          button('demo.s1/twice', [], { y: 100, visibleWhen: 'times("demo.s1") >= 2' }),
        ],
      }),
    ];
    const g = await game(slides);
    expect(shown(g, 'demo.s1/twice')).toBe(false);
    g.game.input({ type: 'click', object: 'demo.s1/again', t: 0 });
    await until(g, () => shown(g, 'demo.s1/twice'), 2000);
    expect(g.game.slide?.id).toBe('demo.s1');
  });
});
