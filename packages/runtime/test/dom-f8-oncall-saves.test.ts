// @vitest-environment happy-dom
/**
 * F8 — fechamento da onda 2a (arquiteto de plantão): a ligação dos saves da F8.06 no JOGO (`dom/game-runtime.ts`,
 * literal do `new GameSaves`). Pedidos do `runtime/CONTRACT.md` (F8.06): (1) `replaying` = a revisita ativa — o
 * manual recusa com `ReplaySaveRefusedError`, o automático e a ação `save` não gravam; (2) `visibleWhen` = avaliado no
 * slide na tela — a miniatura conta a tela cheia que a condição MOSTRA. Projeto SINTÉTICO.
 */
import type { SceneObject, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReplaySaveRefusedError } from '../src/dom/saves.ts';
import { RevisitSession } from '../src/dom/revisit.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const BG = 'aaaaaaaaaaaaaaa1';
const CG = 'bbbbbbbbbbbbbbb2';

function image(id: string, asset: string, extra: Partial<SceneObject> = {}): SceneObject {
  return { id, name: id, kind: 'image', x: 0, y: 0, w: 960, h: 540, image: { asset }, ...extra } as SceneObject;
}

const bgSlide = (id: string, extra: Partial<Slide> = {}): Slide =>
  simpleSlide(id, { background: { type: 'image', image: { asset: BG }, mode: 'stretch' }, ...extra });

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
  vi.restoreAllMocks();
});

async function game(slides: Slide[], autosave = false): Promise<TestGame> {
  const project = syntheticProject(slides);
  project.player.autosave = autosave;
  project.variables = [{ name: 'n', type: 'number', scope: 'series', initial: 0 }];
  const g = await makeGame({ project, slides });
  games.push(g);
  await g.game.start();
  await g.sched.advance(16);
  return g;
}

describe('plantão 2a — saves ligados no GameRuntime', () => {
  it('revisita ativa: o manual recusa, a ação save e o automático não gravam', async () => {
    const slides = [
      bgSlide('demo.s1', {
        objects: [
          button('demo.s1/1', [{ do: 'save', slot: '2' }]),
          button('demo.s1/2', [{ do: 'goto', slide: 'demo.s2' }], { y: 100 }),
        ],
      }),
      bgSlide('demo.s2'),
    ];
    const g = await game(slides, true);
    await g.game.flush();
    const before = await g.storage.list(); // o automático da entrada, gravado ANTES da revisita
    vi.spyOn(RevisitSession.prototype, 'state').mockReturnValue({ active: true });
    expect(g.game.replayState?.().active).toBe(true);
    await expect(g.game.save('1')).rejects.toBeInstanceOf(ReplaySaveRefusedError);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    await g.game.flush();
    expect(await g.storage.read('1')).toBeNull();
    expect(await g.storage.read('2')).toBeNull();
    expect(await g.storage.list()).toEqual(before);
    // sem a revisita, grava de novo
    vi.restoreAllMocks();
    expect((await g.game.save('1')).slideId).toBe('demo.s2');
  });

  it('miniatura: a tela cheia com visibleWhen verdadeiro conta; falso cai no fundo', async () => {
    const slides = [
      bgSlide('demo.s1', {
        objects: [
          image('demo.s1/cg', CG, { visibleWhen: 'n == 1' }),
          button('demo.s1/1', [{ do: 'setVar', name: 'n', op: 'set', value: '1' }], { y: 300 }),
        ],
      }),
    ];
    const g = await game(slides);
    expect((await g.game.save('1')).thumb).toBe(BG);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.state.vars['n'] === 1);
    expect((await g.game.save('2')).thumb).toBe(CG);
  });
});
