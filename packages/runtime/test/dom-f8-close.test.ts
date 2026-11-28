// @vitest-environment happy-dom
/**
 * F8 — fechamento (plantão, 28/10/2026): os consertos da engine pedidos pela aceitação (F8.AC) e pelo pacote Windows
 * (F8.10). Dados SINTÉTICOS.
 *
 * - AC (10): as escolhas da SOBREPOSIÇÃO da pausa (a pausa desenhada) andam pelo teclado (↓/↑/Enter) e a escolha
 *   inicial aparece marcada;
 * - AC (2): a AÇÃO `load` (o Continuar do título desenhado) avisa o player (`saveLoaded`) — ele reconstrói o histórico;
 *   o `start({ save })` não avisa (quem chamou já sabe);
 * - F8.10: o IndexedDB que não abre com `UnknownError` (o banco preso pelo navegador anterior) é tentado de novo.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { RUNTIME_CONFIG, createIndexedDbBackend } from '../src/index.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

const press = (g: TestGame, action: string): void => {
  g.game.input({ type: 'action', action, down: true, t: 0 });
  g.game.input({ type: 'action', action, down: false, t: 0 });
};

describe('F8 fechamento — pausa desenhada pelo teclado (AC 10)', () => {
  it('↓ move a seleção nas escolhas da sobreposição e Enter ativa a escolhida', async () => {
    const a = simpleSlide('demo.s1');
    const ps = simpleSlide('demo.s9', {
      hidden: true,
      objects: [
        button('demo.s9/1', [{ do: 'setVar', name: 'money', op: 'set', value: '1' }]),
        button('demo.s9/2', [{ do: 'setVar', name: 'money', op: 'set', value: '2' }], { y: 80 }),
      ],
      choices: { items: ['demo.s9/1', 'demo.s9/2'] },
    });
    const p = syntheticProject([a, ps]);
    (p.chapters[0] as { pauseSlide?: string }).pauseSlide = 'demo.s9';
    const g = await makeGame({ project: p, slides: [a, ps] });
    games.push(g);
    await g.game.start();
    await g.sched.advance(32);
    g.game.pause();
    await until(g, () => g.game.view?.slide.id === 'demo.s9');
    await g.sched.advance(32);
    const sel = (): string | null =>
      g.host.querySelector<HTMLElement>('[data-nv-selected="1"]')?.getAttribute('data-nv-id') ??
      (g.game.view?.get('demo.s9/1')?.el.dataset['nvSelected'] === '1'
        ? 'demo.s9/1'
        : g.game.view?.get('demo.s9/2')?.el.dataset['nvSelected'] === '1'
          ? 'demo.s9/2'
          : null);
    // a escolha inicial aparece marcada (antes: nenhuma)
    expect(sel()).toBe('demo.s9/1');
    press(g, 'down');
    await g.sched.advance(16);
    expect(sel()).toBe('demo.s9/2');
    press(g, 'confirm');
    await g.sched.advance(32);
    expect(g.game.state.vars['money']).toBe(2);
    expect(g.game.paused).toBe(true);
  });
});

describe('F8 fechamento — carregar pela ação avisa o player (AC 2)', () => {
  it('`load` de um slot emite saveLoaded antes do slide; `start({ save })` não', async () => {
    const a = simpleSlide('demo.s1', { kind: 'dialogue' });
    const b = simpleSlide('demo.s2', { kind: 'dialogue' });
    const p = syntheticProject([a, b]);
    const g = await makeGame({ project: p, slides: [a, b] });
    games.push(g);
    await g.game.start();
    await g.sched.advance(32);
    const saved = await g.game.save('1');
    await g.game.request({ kind: 'load', slot: '1' });
    await g.sched.advance(32);
    const i = g.events.findIndex((e) => e.type === 'saveLoaded');
    expect(i).toBeGreaterThanOrEqual(0);
    const ev = g.events[i] as { type: 'saveLoaded'; slot: string; save: { slideId: string } };
    expect(ev.slot).toBe('1');
    expect(ev.save.slideId).toBe('demo.s1');
    // o slide do save vem DEPOIS do aviso (o player começa a sessão do leitor antes da fala entrar)
    expect(g.events.slice(i + 1).some((e) => e.type === 'slide' && e.slide === 'demo.s1')).toBe(true);
    // `latest` também (o Continuar do título desenhado)
    await g.game.request({ kind: 'load', slot: 'latest' });
    await g.sched.advance(32);
    expect(g.events.filter((e) => e.type === 'saveLoaded').length).toBe(2);
    // começar de um save pelo player: sem aviso
    const g2 = await makeGame({ project: p, slides: [a, b] });
    games.push(g2);
    await g2.game.start({ save: saved });
    await g2.sched.advance(32);
    expect(g2.events.some((e) => e.type === 'saveLoaded')).toBe(false);
  });
});

describe('F8 fechamento — IndexedDB preso tenta de novo (pedido da F8.10)', () => {
  /** Um `indexedDB` falso: as `fails` primeiras aberturas dão `name` como erro; depois abre. */
  function fakeIdb(fails: number, name: string): { factory: IDBFactory; opens: () => number } {
    let n = 0;
    const store = new Map<string, unknown>();
    const db = {
      objectStoreNames: { contains: () => true },
      transaction: () => {
        const t: Record<string, unknown> = {};
        const req = (result: unknown): Record<string, unknown> => {
          const r: Record<string, unknown> = { result };
          setTimeout(() => {
            (r['onsuccess'] as (() => void) | undefined)?.();
            (t['oncomplete'] as (() => void) | undefined)?.();
          }, 0);
          return r;
        };
        t['objectStore'] = () => ({
          get: (k: string) => req(store.get(k)),
          put: (v: unknown, k: string) => req(void store.set(k, v)),
          delete: (k: string) => req(void store.delete(k)),
        });
        return t;
      },
    };
    const factory = {
      open: () => {
        n++;
        const r: Record<string, unknown> = {};
        const fail = n <= fails;
        setTimeout(() => {
          if (fail) {
            r['error'] = Object.assign(new Error('preso'), { name });
            (r['onerror'] as (() => void) | undefined)?.();
          } else {
            r['result'] = db;
            (r['onsuccess'] as (() => void) | undefined)?.();
          }
        }, 0);
        return r;
      },
    } as unknown as IDBFactory;
    return { factory, opens: () => n };
  }

  const withIdb = async (factory: IDBFactory, fn: () => Promise<void>): Promise<void> => {
    const g = globalThis as { indexedDB?: IDBFactory | undefined };
    const before = g.indexedDB;
    const ms = RUNTIME_CONFIG.idbOpenRetryMs;
    (RUNTIME_CONFIG as { idbOpenRetryMs: number }).idbOpenRetryMs = 1;
    g.indexedDB = factory;
    try {
      await fn();
    } finally {
      g.indexedDB = before;
      (RUNTIME_CONFIG as { idbOpenRetryMs: number }).idbOpenRetryMs = ms;
    }
  };

  it('UnknownError nas primeiras aberturas: tenta de novo e abre', async () => {
    const f = fakeIdb(3, 'UnknownError');
    await withIdb(f.factory, async () => {
      const be = createIndexedDbBackend('teste-f8');
      await be.set('k', 1);
      expect(await be.get('k')).toBe(1);
      expect(f.opens()).toBe(4);
    });
  });

  it('desiste depois de idbOpenRetries; outros erros desistem na hora', async () => {
    const f = fakeIdb(99, 'UnknownError');
    await withIdb(f.factory, async () => {
      await expect(createIndexedDbBackend('teste-f8').get('k')).rejects.toThrow('preso');
      expect(f.opens()).toBe(RUNTIME_CONFIG.idbOpenRetries + 1);
    });
    const q = fakeIdb(99, 'QuotaExceededError');
    await withIdb(q.factory, async () => {
      await expect(createIndexedDbBackend('teste-f8').get('k')).rejects.toThrow('preso');
      expect(q.opens()).toBe(1);
    });
  });
});
