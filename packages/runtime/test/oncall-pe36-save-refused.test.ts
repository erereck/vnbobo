// @vitest-environment happy-dom
/**
 * Depois da F8 (plantão dos pedidos PE25–PE37, pedido do PLAYER): a AÇÃO `save` com slot recusada sai como evento
 * próprio do jogo (`GameEvent 'saveRefused'`, `reason: 'title' | 'replay'`), logo depois do registro `warn` de sempre;
 * e o texto da recusa no título está no barril (`TITLE_SAVE_REFUSED_TEXT`). Projeto SINTÉTICO.
 */
import type { Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RevisitSession } from '../src/dom/revisit.ts';
import {
  ReplaySaveRefusedError,
  TITLE_SAVE_REFUSED_TEXT,
  TitleSaveRefusedError,
  type GameEvent,
} from '../src/index.ts';
import { button, makeGame, simpleSlide, syntheticProject, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
  vi.restoreAllMocks();
});

async function game(title: boolean): Promise<{ g: TestGame; events: GameEvent[] }> {
  const slides: Slide[] = [
    simpleSlide('demo.s1', { objects: [button('demo.s1/1', [{ do: 'save', slot: '2' }])] }),
    simpleSlide('demo.s2'),
  ];
  const project = syntheticProject(slides);
  project.player.autosave = false;
  if (title) project.titleSlide = 'demo.s1';
  const g = await makeGame({ project, slides });
  games.push(g);
  const events: GameEvent[] = [];
  g.game.on((e) => events.push(e));
  await g.game.start();
  await g.sched.advance(16);
  return { g, events };
}

describe('plantão — evento saveRefused e recusas no barril', () => {
  it('o barril exporta o texto e os erros (o player não duplica o texto)', () => {
    expect(TITLE_SAVE_REFUSED_TEXT).toBe('No título não há o que gravar');
    expect(new TitleSaveRefusedError().message).toBe(TITLE_SAVE_REFUSED_TEXT);
    expect(new ReplaySaveRefusedError()).toBeInstanceOf(Error);
  });

  it('no título desenhado: a ação save não grava e sai saveRefused title depois do warn', async () => {
    const { g, events } = await game(true);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(16);
    await g.game.flush();
    expect(await g.storage.read('2')).toBeNull();
    const i = events.findIndex((e) => e.type === 'saveRefused');
    expect(events[i]).toEqual({ type: 'saveRefused', slot: '2', reason: 'title' });
    const warn = events.findIndex(
      (e) => e.type === 'log' && e.level === 'warn' && e.message.includes(TITLE_SAVE_REFUSED_TEXT),
    );
    expect(warn).toBeGreaterThanOrEqual(0);
    expect(warn).toBeLessThan(i);
  });

  it('na revisita: saveRefused replay; fora do título e da revisita: grava e não recusa', async () => {
    const { g, events } = await game(false);
    vi.spyOn(RevisitSession.prototype, 'state').mockReturnValue({ active: true });
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(16);
    expect(events.filter((e) => e.type === 'saveRefused')).toEqual([
      { type: 'saveRefused', slot: '2', reason: 'replay' },
    ]);
    vi.restoreAllMocks();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(16);
    await g.game.flush();
    expect((await g.storage.read('2'))?.slideId).toBe('demo.s1');
    expect(events.filter((e) => e.type === 'saveRefused')).toHaveLength(1);
  });
});
