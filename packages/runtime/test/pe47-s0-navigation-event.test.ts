// @vitest-environment happy-dom
/**
 * Depois da F8 — S0 do plantão dos PE47–PE50 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção do itch.io
 * (PE47–PE50)"): o gancho `GameEvent { type: 'navigation'; active }` — o par começo/fim de cada navegação aceita (o
 * player mostra o sinal de carga numa tela de menu durante uma entrada fria). A descartada (outra em andamento) não
 * emite; a que falha também fecha o par. Tudo SINTÉTICO.
 */
import type { Action, SceneObject } from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import { afterEach, describe, expect, it } from 'vitest';
import { ASSETS, button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const IMG = 'aaaaaaaaaaaaaaaa';
const act = (a: Record<string, unknown>) => a as unknown as Action;

function image(id: string, asset: string): SceneObject {
  return { id, name: id, kind: 'image', x: 0, y: 0, w: 100, h: 100, image: { asset } } as unknown as SceneObject;
}

const slides = () => [
  simpleSlide('demo.s1', { objects: [button('demo.s1/ir', [act({ do: 'goto', slide: 'demo.s2' })])] }),
  simpleSlide('demo.s2', { objects: [image('demo.s2/img', IMG)] }),
];

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(assets: AssetResolver): Promise<TestGame> {
  const list = slides();
  const project = syntheticProject(list);
  project.assets[IMG] = { kind: 'image', mime: 'image/png', file: `assets/${IMG}.png`, bytes: 1, w: 4, h: 4 } as never;
  const g = await makeGame({ project, slides: list, extra: { assets } });
  games.push(g);
  await g.game.start({ slide: 'demo.s1' });
  await until(g, () => g.game.slide?.id === 'demo.s1');
  await g.sched.advance(32);
  return g;
}

const nav = (g: TestGame) =>
  g.events.filter((e) => e.type === 'navigation').map((e) => (e as { active: boolean }).active);

describe('PE47 (S0) — evento navigation', () => {
  it('par começo/fim em cada navegação; o toque durante a navegação não abre outra', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const g = await game({ ...ASSETS, prepare: (set) => (set.has(IMG) ? gate : Promise.resolve()) });
    const before = nav(g).length;
    expect(before % 2).toBe(0);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await g.sched.advance(100);
    expect(nav(g).slice(before)).toEqual([true]);
    // toque de novo com a navegação em curso: ignorado (nenhum par novo)
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await g.sched.advance(100);
    expect(nav(g).slice(before)).toEqual([true]);
    release();
    await until(g, () => g.game.slide?.id === 'demo.s2');
    await until(g, () => nav(g).length === before + 2);
    expect(nav(g).slice(before)).toEqual([true, false]);
  });

  it('a navegação que falha também fecha o par', async () => {
    const g = await game({
      ...ASSETS,
      prepare: (set) => (set.has(IMG) ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve()),
    });
    const before = nav(g).length;
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await until(g, () => nav(g).length === before + 2);
    expect(nav(g).slice(before)).toEqual([true, false]);
    expect(g.game.slide?.id).toBe('demo.s1');
  });
});
