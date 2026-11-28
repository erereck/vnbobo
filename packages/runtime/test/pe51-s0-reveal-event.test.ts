// @vitest-environment happy-dom
/**
 * Depois da F8 — S0 do plantão dos PE51–PE53 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção da 90f5214
 * (PE51–PE53)"): o gancho `GameEvent { type: 'reveal'; slide }` — a visão do slide que entra ficou visível, DENTRO do par
 * `navigation` (antes do fim) e só quando o slide entra (a navegação que falha não revela). O player usa para o sinal de
 * carga de uma navegação comum que demora (R1-04). Tudo SINTÉTICO.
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

/** Os eventos `navigation`/`reveal` desde `from`, como texto curto. */
const seq = (g: TestGame, from: number) =>
  g.events
    .slice(from)
    .filter((e) => e.type === 'navigation' || e.type === 'reveal')
    .map((e) => (e.type === 'reveal' ? `reveal:${e.slide}` : (e as { active: boolean }).active ? 'nav+' : 'nav-'));

describe('R1-04/PE52 (S0) — evento reveal', () => {
  it('sai dentro do par navigation, depois do prepare, com o slide que entrou', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const g = await game({ ...ASSETS, prepare: (set) => (set.has(IMG) ? gate : Promise.resolve()) });
    const from = g.events.length;
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await g.sched.advance(100);
    expect(seq(g, from)).toEqual(['nav+']);
    release();
    await until(g, () => seq(g, from).length === 3);
    expect(seq(g, from)).toEqual(['nav+', 'reveal:demo.s2', 'nav-']);
  });

  it('a navegação que falha não revela', async () => {
    const g = await game({
      ...ASSETS,
      prepare: (set) => (set.has(IMG) ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve()),
    });
    const from = g.events.length;
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await until(g, () => seq(g, from).length === 2);
    expect(seq(g, from)).toEqual(['nav+', 'nav-']);
  });
});
