// @vitest-environment happy-dom
/**
 * Depois da F8 (PE46, trilha REVEAL): a ENTRADA fria em rede lenta.
 * - O teto do `ready()` (`entryReadyTimeoutMs`): o explícito (`GameOptions.readyTimeoutMs`) vence; sem ele, 8 s quando
 *   `navigator.connection.effectiveType` diz rede lenta (`slow-2g`/`2g`/`3g` — o "Slow 4G" do DevTools informa `3g`) e
 *   4 s no resto (sem a API também).
 * - A raiz da visão nova fica `visibility: hidden` da montagem até a revelação (logo antes da transição): nunca pinta
 *   pela metade por cima do quadro anterior; o teto vencido segura as imagens não decodificadas
 *   (`SlideView.holdUndecoded`) e o slide entra; com o `ready()` a tempo nada é segurado.
 * O `decode()` é controlado pelo teste (happy-dom não baixa imagens); a medida quadro a quadro no Edge (Slow 4G) está
 * em `player/test/e2e-pe46-reveal.test.ts`. Tudo SINTÉTICO.
 */
import type { Action, SceneObject } from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RUNTIME_CONFIG } from '../src/core/config.ts';
import { entryReadyTimeoutMs } from '../src/dom/game-runtime.ts';
import { button, flush, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const nav = (effectiveType?: string): Navigator =>
  (effectiveType === undefined ? {} : { connection: { effectiveType } }) as unknown as Navigator;

describe('PE46 — teto do ready() da entrada', () => {
  it('3g/2g/slow-2g → 8 s; 4g → 4 s; sem a API → 4 s; o explícito vence', () => {
    expect(RUNTIME_CONFIG.readyTimeoutMs).toBe(4000);
    expect(RUNTIME_CONFIG.readyTimeoutSlowMs).toBe(8000);
    expect(entryReadyTimeoutMs(undefined, nav('3g'))).toBe(8000);
    expect(entryReadyTimeoutMs(undefined, nav('2g'))).toBe(8000);
    expect(entryReadyTimeoutMs(undefined, nav('slow-2g'))).toBe(8000);
    expect(entryReadyTimeoutMs(undefined, nav('4g'))).toBe(4000);
    expect(entryReadyTimeoutMs(undefined, nav())).toBe(4000);
    expect(entryReadyTimeoutMs(undefined, null)).toBe(4000);
    expect(entryReadyTimeoutMs(undefined, { connection: {} } as unknown as Navigator)).toBe(4000);
    expect(entryReadyTimeoutMs(1234, nav('3g'))).toBe(1234);
    expect(entryReadyTimeoutMs(0, nav('4g'))).toBe(0);
  });
});

const IMG = 'cccccccccccccccc';
const act = (a: Record<string, unknown>) => a as unknown as Action;
const image = (id: string, asset: string): SceneObject =>
  ({ id, name: id, kind: 'image', x: 0, y: 0, w: 100, h: 100, image: { asset } }) as unknown as SceneObject;

/** `decode()` pendentes (o teste resolve). */
let pending: (() => void)[] = [];
let original: unknown;
beforeEach(() => {
  pending = [];
  const P = window.HTMLImageElement.prototype as unknown as { decode?: unknown };
  original = P.decode;
  P.decode = () => new Promise<void>((done) => pending.push(done));
});
const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
  (window.HTMLImageElement.prototype as unknown as { decode?: unknown }).decode = original;
});

const TETO = 150;

async function game(): Promise<TestGame> {
  const list = [
    simpleSlide('demo.s1', { objects: [button('demo.s1/ir', [act({ do: 'goto', slide: 'demo.s2' })])] }),
    simpleSlide('demo.s2', { objects: [image('demo.s2/img', IMG)] }),
  ];
  const project = syntheticProject(list);
  project.assets[IMG] = { kind: 'image', mime: 'image/png', file: `assets/${IMG}.png`, bytes: 1, w: 4, h: 4 } as never;
  // sem pré-carga (a entrada é FRIA)
  project.player.preload = { slidesAhead: 0, maxDecodedMB: 0 };
  const g = await makeGame({ project, slides: list, extra: { readyTimeoutMs: TETO } });
  games.push(g);
  await g.game.start({ slide: 'demo.s1' });
  await until(g, () => g.game.slide?.id === 'demo.s1');
  await g.sched.advance(32);
  return g;
}

const rootOf = (g: TestGame, id: string): HTMLElement | null =>
  g.host.querySelector<HTMLElement>(`.nv-slide[data-nv-slide="${id}"]`);
const realWait = async (ms: number): Promise<void> => {
  await new Promise((r) => setTimeout(r, ms));
  await flush(2);
};

describe('PE46 — a visão nova invisível até a revelação', () => {
  it('teto vencido: raiz escondida enquanto espera; entra com a imagem segurada até o decode()', async () => {
    const g = await game();
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await g.sched.advance(16);
    await realWait(TETO / 3);
    const root = rootOf(g, 'demo.s2');
    expect(root).not.toBeNull();
    expect(root?.style.visibility).toBe('hidden');
    // o quadro anterior continua na tela, sem mexer
    expect(rootOf(g, 'demo.s1')?.style.visibility ?? '').toBe('');
    expect(g.game.slide?.id).toBe('demo.s1');
    await realWait(TETO * 1.5);
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(root?.style.visibility).toBe('');
    const img = root?.querySelector('img') as HTMLImageElement;
    expect(img.style.opacity).toBe('0');
    expect(g.game.errors().some((e) => e.includes(`não ficaram prontas em ${TETO} ms`))).toBe(true);
    for (const done of pending.splice(0)) done();
    await realWait(RUNTIME_CONFIG.revealFadeMs + 100);
    expect(img.style.opacity).toBe('');
  });

  it('ready() a tempo: nada segurado, raiz visível depois da entrada', async () => {
    const g = await game();
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await g.sched.advance(16);
    await realWait(TETO / 3);
    expect(rootOf(g, 'demo.s2')?.style.visibility).toBe('hidden');
    for (const done of pending.splice(0)) done();
    await until(g, () => g.game.slide?.id === 'demo.s2');
    const root = rootOf(g, 'demo.s2') as HTMLElement;
    expect(root.style.visibility).toBe('');
    expect((root.querySelector('img') as HTMLImageElement).style.opacity).toBe('');
    expect(g.game.errors().some((e) => e.includes('não ficaram prontas'))).toBe(false);
  });
});
