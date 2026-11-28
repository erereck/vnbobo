// @vitest-environment happy-dom
/**
 * Depois da F8 (PE47, trilha LOAD) no runtime: o teto da ENTRADA (`entryReadyTimeoutMs`; aqui o explícito de 200 ms
 * do apoio) conta do COMEÇO do `AssetResolver.prepare` (os pacotes de mídia do slide):
 * - o `prepare` que não acaba no teto NÃO segura a entrada: o slide monta com a URL provisória do resolvedor e, quando
 *   os pacotes chegam, `SlideView.rebindImages` troca as imagens (a cada `LOAD_REBIND_POLL_MS` e no fim);
 * - rejeitou ANTES do teto = o slide não entra (`loadFailed`, como no PE43/PE44);
 * - rejeitou DEPOIS de entrar = registro `warn` + `loadFailed { network }`; o slide continua;
 * - a pré-carga chama `prepare` com `{ background: true }`.
 * Tudo SINTÉTICO.
 */
import type { Action, AssetId, SceneObject } from '@vnbobo/format';
import type { AssetResolver, PrepareOptions } from '@vnbobo/render';
import { afterEach, describe, expect, it } from 'vitest';
import { RUNTIME_CONFIG } from '../src/core/config.ts';
import { ASSETS, button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const IMG = 'aaaaaaaaaaaaaaaa';
const NEXT = 'cccccccccccccccc';
const act = (a: Record<string, unknown>) => a as unknown as Action;

function image(id: string, asset: string): SceneObject {
  return { id, name: id, kind: 'image', x: 0, y: 0, w: 100, h: 100, image: { asset } } as unknown as SceneObject;
}

const slides = () => [
  simpleSlide('demo.s1', { objects: [button('demo.s1/ir', [act({ do: 'goto', slide: 'demo.s2' })])] }),
  simpleSlide('demo.s2', { objects: [image('demo.s2/img', IMG)] }),
  simpleSlide('demo.s3', { objects: [image('demo.s3/img', NEXT)] }),
];

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(assets: AssetResolver): Promise<TestGame> {
  const list = slides();
  const project = syntheticProject(list);
  for (const a of [IMG, NEXT])
    project.assets[a] = { kind: 'image', mime: 'image/png', file: `assets/${a}.png`, bytes: 1, w: 4, h: 4 } as never;
  const g = await makeGame({ project, slides: list, extra: { assets } });
  games.push(g);
  await g.game.start({ slide: 'demo.s1' });
  await until(g, () => g.game.slide?.id === 'demo.s1');
  await g.sched.advance(32);
  return g;
}

/** Espera tempo REAL (o teto e o vigia usam `setTimeout`/`setInterval`) andando o relógio manual junto. */
async function real(g: TestGame, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 10));
    await g.sched.advance(16);
  }
}

/** Resolvedor com pacote "a caminho": provisória por asset até o teste soltar o `prepare`. */
function gatedAssets() {
  const ready = new Set<AssetId>();
  const calls: { assets: AssetId[]; opts: PrepareOptions | undefined }[] = [];
  const gates: (() => void)[] = [];
  const fails: ((e: Error) => void)[] = [];
  const resolver: AssetResolver = {
    ...ASSETS,
    imageUrl: (ref, pt) =>
      ready.has(ref.asset) ? ASSETS.imageUrl(ref, pt) : `data:image/png;base64,AAAA#${ref.asset}`,
    prepare(set, _signal, o) {
      calls.push({ assets: [...set], opts: o });
      if (!set.has(IMG)) return Promise.resolve();
      return new Promise<void>((done, fail) => {
        gates.push(() => {
          for (const a of set) ready.add(a);
          done();
        });
        fails.push(fail);
      });
    },
  };
  return {
    resolver,
    calls,
    release: () => gates.splice(0).forEach((f) => f()),
    reject: (e: Error) => fails.splice(0).forEach((f) => f(e)),
  };
}

const imgSrc = (g: TestGame): string | null =>
  g.host.querySelector('[data-nv-slide="demo.s2"] img')?.getAttribute('src') ?? null;

describe('PE47 — o teto da entrada conta do começo do prepare', () => {
  it('prepare que não acaba no teto: o slide entra com a provisória; o pacote chega → rebind com a URL nova', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 400);
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(imgSrc(g)).toBe(`data:image/png;base64,AAAA#${IMG}`);
    expect(g.events.filter((e) => e.type === 'loadFailed')).toEqual([]);
    a.release();
    await real(g, RUNTIME_CONFIG.LOAD_REBIND_POLL_MS + 100);
    expect(imgSrc(g)).toBe(ASSETS.imageUrl({ asset: IMG }));
  });

  it('prepare que rejeita ANTES do teto: o slide não entra (loadFailed), como antes', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await g.sched.advance(32);
    a.reject(new TypeError('Failed to fetch'));
    await real(g, 100);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.events.filter((e) => e.type === 'loadFailed')).toEqual([
      { type: 'loadFailed', slide: 'demo.s2', network: true },
    ]);
  });

  it('prepare que rejeita DEPOIS de entrar: warn + loadFailed { network }; o slide continua', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 400);
    expect(g.game.slide?.id).toBe('demo.s2');
    a.reject(new TypeError('Failed to fetch'));
    await real(g, 100);
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(g.events.filter((e) => e.type === 'loadFailed')).toEqual([
      { type: 'loadFailed', slide: 'demo.s2', network: true },
    ]);
    expect(
      g.events.some(
        (e) => e.type === 'log' && e.level === 'warn' && /imagens não carregaram depois da entrada/.test(e.message),
      ),
    ).toBe(true);
  });

  it('prepare a tempo: nada muda (sem provisória, sem rebind); a pré-carga pede como FUNDO', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await g.sched.advance(32);
    a.release();
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(imgSrc(g)).toBe(ASSETS.imageUrl({ asset: IMG }));
    await real(g, 100);
    // o slide que entra: primeiro plano; a pré-carga (o próximo, inclusive o demo.s2 visto do demo.s1): FUNDO
    expect(a.calls.some((c) => c.assets.includes(IMG) && c.opts?.background !== true)).toBe(true);
    const pre = a.calls.filter((c) => c.assets.includes(NEXT));
    expect(pre.length).toBeGreaterThan(0);
    for (const c of pre) expect(c.opts).toEqual({ background: true });
  });
});

describe('PE47 — a entrada que falha libera a tela de origem', () => {
  it('load (Continuar) que falha: o toque seguinte em outro botão funciona', async () => {
    const list = [
      simpleSlide('demo.s1', {
        objects: [
          button('demo.s1/cont', [act({ do: 'load', slot: 'latest' })]),
          button('demo.s1/carregar', [act({ do: 'menu', menu: 'load' })], { y: 200 }),
          button('demo.s1/ir', [act({ do: 'goto', slide: 'demo.s2' })], { y: 400 }),
        ],
      }),
      simpleSlide('demo.s2', {
        objects: [
          image('demo.s2/img', IMG),
          button('demo.s2/volta', [act({ do: 'goto', slide: 'demo.s1' })], { y: 200 }),
        ],
      }),
    ];
    const project = syntheticProject(list);
    project.assets[IMG] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${IMG}.png`,
      bytes: 1,
      w: 4,
      h: 4,
    } as never;
    let fail = false;
    const assets: AssetResolver = {
      ...ASSETS,
      prepare: (set) => (fail && set.has(IMG) ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve()),
    };
    const g = await makeGame({ project, slides: list, extra: { assets } });
    games.push(g);
    await g.game.start({ slide: 'demo.s1' });
    await until(g, () => g.game.slide?.id === 'demo.s1');
    await g.sched.advance(32);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    await g.sched.advance(32);
    await g.game.save('1');
    g.game.input({ type: 'click', object: 'demo.s2/volta', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s1');
    await g.sched.advance(100);
    fail = true;
    g.game.input({ type: 'click', object: 'demo.s1/cont', t: 0 });
    await real(g, 100);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.events.some((e) => e.type === 'loadFailed')).toBe(true);
    g.game.input({ type: 'click', object: 'demo.s1/carregar', t: 0 });
    await real(g, 100);
    expect(g.events.some((e) => e.type === 'menu')).toBe(true);
  });
});
