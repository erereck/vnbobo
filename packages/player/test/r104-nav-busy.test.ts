// @vitest-environment happy-dom
/**
 * Depois da F8 — R1-04 (trilha VIEW do plantão f8l) no player: uma navegação que demora a partir de um slide COMUM do
 * jogo mostra o mesmo "Carregando…" (`.nvp-busy`, `role="status"`) depois de `BUSY_DELAY_GAME_MS`; ele some na
 * revelação (`reveal`), no fim da navegação, no `loadFailed` e no `halt`. A navegação que revela antes do atraso não
 * mostra nada. Sem guarda nova (nenhum `.nvp-entry-guard`). App de verdade (`bootPlayer`, fixture `minimal`); os
 * eventos do runtime são entregues ao app como o `game.on` faria. Tudo SINTÉTICO.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { GameEvent } from '@vnbobo/runtime';
import { BUSY_DELAY_GAME_MS } from '../src/app.ts';
import { boot, destroyApps, until } from './support/boot.ts';

afterEach(() => destroyApps());

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const busy = (root: HTMLElement): HTMLElement | null => root.querySelector('.nvp-busy');

async function inGame() {
  const b = await boot('?slide=demo.s257');
  await until(() => b.app.hooks.slide() === 'demo.s257');
  const send = (e: GameEvent): void => (b.app as unknown as { onGameEvent(e: GameEvent): void }).onGameEvent(e);
  const slide = 'demo.s257';
  return { ...b, send, slide };
}

describe('R1-04 — "Carregando…" numa navegação comum que demora', () => {
  it('aparece depois de BUSY_DELAY_GAME_MS (1 s) e some na revelação; sem guarda', async () => {
    expect(BUSY_DELAY_GAME_MS).toBe(1000);
    const { root, send, slide } = await inGame();
    send({ type: 'navigation', active: true });
    await wait(BUSY_DELAY_GAME_MS - 300);
    expect(busy(root)).toBeNull();
    await wait(450);
    expect(busy(root)?.textContent).toBe('Carregando…');
    expect(busy(root)?.getAttribute('role')).toBe('status');
    expect(root.querySelector('.nvp-entry-guard')).toBeNull();
    send({ type: 'reveal', slide });
    expect(busy(root)).toBeNull();
    send({ type: 'navigation', active: false });
  });

  it('a navegação que revela antes do atraso não mostra nada', async () => {
    const { root, send, slide } = await inGame();
    send({ type: 'navigation', active: true });
    await wait(200);
    send({ type: 'reveal', slide });
    await wait(BUSY_DELAY_GAME_MS + 200);
    expect(busy(root)).toBeNull();
    send({ type: 'navigation', active: false });
  });

  it('some no fim da navegação, no loadFailed e no halt', async () => {
    const { root, send, slide } = await inGame();
    for (const end of [
      { type: 'navigation', active: false },
      { type: 'loadFailed', slide, network: false },
    ] as GameEvent[]) {
      send({ type: 'navigation', active: true });
      await wait(BUSY_DELAY_GAME_MS + 150);
      expect(busy(root)).not.toBeNull();
      send(end);
      expect(busy(root), end.type).toBeNull();
      send({ type: 'navigation', active: false });
    }
    send({ type: 'navigation', active: true });
    await wait(BUSY_DELAY_GAME_MS + 150);
    expect(busy(root)).not.toBeNull();
    send({ type: 'halt', reason: 'title' } as GameEvent);
    expect(busy(root)).toBeNull();
  });
});
