// @vitest-environment happy-dom
/**
 * Depois da F8 — S0 do plantão dos PE43–PE46 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da validação D7 (PE43–PE46)"): os
 * dois ganchos que o S0 ligou no runtime para as trilhas trabalharem em paralelo.
 * - PE43: `AssetResolver.prepare` é chamado ANTES de montar um slide carregado, com os assets do slide (fundo, objetos,
 *   ações) e as imagens do mundo; rejeitar = o slide não entra (o anterior continua) — o caminho do pedaço que não veio.
 * - PE44: a entrada que falhou emite `loadFailed` com `network` (o `fetch` que não respondeu) — uma vez por tentativa.
 * Sem `prepare` (todo resolvedor de antes): nada muda. Tudo SINTÉTICO.
 */
import type { Action, AssetId, SceneObject } from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import { afterEach, describe, expect, it } from 'vitest';
import { ASSETS, button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const IMG = 'aaaaaaaaaaaaaaaa';
const SWAP = 'bbbbbbbbbbbbbbbb';
const act = (a: Record<string, unknown>) => a as unknown as Action;

function image(id: string, asset: string): SceneObject {
  return { id, name: id, kind: 'image', x: 0, y: 0, w: 100, h: 100, image: { asset } } as unknown as SceneObject;
}

const slides = () => [
  simpleSlide('demo.s1', {
    objects: [button('demo.s1/ir', [act({ do: 'goto', slide: 'demo.s2' })])],
  }),
  simpleSlide('demo.s2', {
    objects: [
      image('demo.s2/img', IMG),
      button('demo.s2/troca', [act({ do: 'setImage', object: 'demo.s2/img', asset: SWAP })], { y: 200 }),
    ],
  }),
];

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(assets: AssetResolver): Promise<TestGame> {
  const list = slides();
  const project = syntheticProject(list);
  for (const a of [IMG, SWAP])
    project.assets[a] = { kind: 'image', mime: 'image/png', file: `assets/${a}.png`, bytes: 1, w: 4, h: 4 } as never;
  const g = await makeGame({ project, slides: list, extra: { assets } });
  games.push(g);
  await g.game.start({ slide: 'demo.s1' });
  await until(g, () => g.game.slide?.id === 'demo.s1');
  await g.sched.advance(32);
  return g;
}

describe('PE43 (S0) — AssetResolver.prepare antes de montar', () => {
  it('chamado com os assets do slide (objeto e ação) antes da entrada; o slide entra', async () => {
    const calls: AssetId[][] = [];
    const g = await game({ ...ASSETS, prepare: (set) => (calls.push([...set].sort()), Promise.resolve()) });
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(calls.some((c) => c.includes(IMG) && c.includes(SWAP))).toBe(true);
  });

  it('prepare que rejeita (rede): o slide não entra, o anterior continua e sai loadFailed { network: true }', async () => {
    let fail = true;
    const g = await game({
      ...ASSETS,
      prepare: (set) => (fail && set.has(IMG) ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve()),
    });
    for (let i = 0; i < 2; i++) {
      g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
      await g.sched.advance(200);
    }
    expect(g.game.slide?.id).toBe('demo.s1');
    const failed = g.events.filter((e) => e.type === 'loadFailed');
    expect(failed).toEqual([
      { type: 'loadFailed', slide: 'demo.s2', network: true },
      { type: 'loadFailed', slide: 'demo.s2', network: true },
    ]);
    fail = false;
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('falha que não é de rede: loadFailed { network: false }; sem prepare: nenhum evento e entra como antes', async () => {
    const g = await game({
      ...ASSETS,
      prepare: (set) => (set.has(IMG) ? Promise.reject(new Error('quebrado')) : Promise.resolve()),
    });
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await g.sched.advance(200);
    expect(g.events.filter((e) => e.type === 'loadFailed')).toEqual([
      { type: 'loadFailed', slide: 'demo.s2', network: false },
    ]);
    const plain = await game(ASSETS);
    plain.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await until(plain, () => plain.game.slide?.id === 'demo.s2');
    expect(plain.events.some((e) => e.type === 'loadFailed')).toBe(false);
  });
});
