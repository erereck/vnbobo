// @vitest-environment happy-dom
/**
 * Depois da F8 — PE52 (trilha VIEW do plantão f8l) no runtime: a fala espera o FUNDO.
 * - `backgroundAssetIds`: a imagem de `Slide.background` e as dos objetos de imagem de 1º nível, visíveis, que cobrem
 *   ≥ `LOAD_BACKGROUND_MIN_COVER` do palco (com a imagem trocada no mundo);
 * - a entrada pede o fundo ANTES do resto (`prepare(fundo)` e depois `prepare(todos)`);
 * - venceu o teto sem o fundo: espera o fundo até MAIS um teto (o par `navigation` aberto, sem `reveal`); o fundo chega →
 *   revela com o fundo na URL certa e o resto com a provisória (o vigia troca depois); o fundo não chega em 2 tetos →
 *   revela assim mesmo (como antes, com a provisória);
 * - sem fundo de imagem: o teto de sempre.
 * Tudo SINTÉTICO (teto explícito de 200 ms do apoio).
 */
import type { Action, AssetId, SceneObject, Slide } from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import { afterEach, describe, expect, it } from 'vitest';
import { RUNTIME_CONFIG } from '../src/core/config.ts';
import { backgroundAssetIds } from '../src/dom/game-runtime.ts';
import { ASSETS, button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const BG = 'b0b0b0b0b0b0b0b0';
const CHAR = 'c1c1c1c1c1c1c1c1';
const act = (a: Record<string, unknown>) => a as unknown as Action;
const STAGE = { w: 960, h: 540 };

function image(id: string, asset: string, x = 0, y = 0, w = 100, h = 100, extra: object = {}): SceneObject {
  return { id, name: id, kind: 'image', x, y, w, h, image: { asset }, ...extra } as unknown as SceneObject;
}

describe('PE52 — backgroundAssetIds', () => {
  const base = (objects: SceneObject[], background: object = { type: 'solid', color: '#000000' }): Slide =>
    ({ ...simpleSlide('demo.s9', { objects }), background }) as unknown as Slide;

  it('a imagem de Slide.background conta sempre', () => {
    const s = base([], { type: 'image', image: { asset: BG }, mode: 'stretch' });
    expect([...backgroundAssetIds(s, STAGE)]).toEqual([BG]);
  });

  // PE54 (STAGE, f8m): a imagem dentro do grupo passou a contar (era 'fora do 1º nível não')
  it('objeto de imagem que cobre ≥ 95 % do palco conta (PE54: também dentro de grupo); um menor ou um oculto não', () => {
    const s = base([
      image('a', BG, -10, -10, 980, 560),
      image('b', CHAR, 0, 0, 960, 500),
      image('c', 'dddddddddddddddd', 0, 0, 960, 540, { hidden: true }),
      {
        id: 'g',
        name: 'g',
        kind: 'group',
        x: 0,
        y: 0,
        w: 960,
        h: 540,
        children: [image('g1', 'eeeeeeeeeeeeeeee', 0, 0, 960, 540)],
      } as unknown as SceneObject,
    ]);
    expect(RUNTIME_CONFIG.LOAD_BACKGROUND_MIN_COVER).toBe(0.95);
    expect([...backgroundAssetIds(s, STAGE)].sort()).toEqual([BG, 'eeeeeeeeeeeeeeee'].sort());
  });

  it('o mundo vale: imagem trocada e visibilidade', () => {
    const s = base([image('a', BG, 0, 0, 960, 540), image('c', 'dddddddddddddddd', 0, 0, 960, 540, { hidden: true })]);
    const world = { objects: { a: { image: CHAR }, c: { visible: true } }, identities: {} } as never;
    expect([...backgroundAssetIds(s, STAGE, world)].sort()).toEqual([CHAR, 'dddddddddddddddd'].sort());
    const hidden = { objects: { a: { visible: false } }, identities: {} } as never;
    expect([...backgroundAssetIds(s, STAGE, hidden)]).toEqual([]);
  });
});

const slides = (withBg: boolean) => [
  simpleSlide('demo.s1', { objects: [button('demo.s1/ir', [act({ do: 'goto', slide: 'demo.s2' })])] }),
  {
    ...simpleSlide('demo.s2', { objects: [image('demo.s2/char', CHAR, 300, 40, 300, 480)] }),
    ...(withBg ? { background: { type: 'image', image: { asset: BG }, mode: 'stretch' } } : {}),
  } as unknown as Slide,
];

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

/** Resolvedor com um portão POR ASSET: o `prepare` acaba quando todos os assets dele foram soltos. */
function gatedAssets() {
  const ready = new Set<AssetId>();
  const calls: AssetId[][] = [];
  const waiting: { set: ReadonlySet<AssetId>; done: () => void }[] = [];
  const check = (): void => {
    for (const w of [...waiting])
      if ([...w.set].every((a) => ready.has(a))) {
        waiting.splice(waiting.indexOf(w), 1);
        w.done();
      }
  };
  const resolver: AssetResolver = {
    ...ASSETS,
    imageUrl: (ref, pt) =>
      ready.has(ref.asset) ? ASSETS.imageUrl(ref, pt) : `data:image/png;base64,AAAA#${ref.asset}`,
    prepare(set, _signal, o) {
      if (o?.background) return Promise.resolve();
      const mine = new Set([...set].filter((a) => a === BG || a === CHAR));
      if (!mine.size) return Promise.resolve();
      calls.push([...mine]);
      return new Promise<void>((done) => {
        waiting.push({ set: mine, done });
        check();
      });
    },
  };
  return {
    resolver,
    calls,
    release: (a: AssetId) => {
      ready.add(a);
      check();
    },
  };
}

async function game(assets: AssetResolver, withBg: boolean): Promise<TestGame> {
  const list = slides(withBg);
  const project = syntheticProject(list);
  for (const a of [BG, CHAR])
    project.assets[a] = { kind: 'image', mime: 'image/png', file: `assets/${a}.png`, bytes: 1, w: 4, h: 4 } as never;
  const g = await makeGame({ project, slides: list, extra: { assets } });
  games.push(g);
  await g.game.start({ slide: 'demo.s1' });
  await until(g, () => g.game.slide?.id === 'demo.s1');
  await g.sched.advance(32);
  return g;
}

/** Espera tempo REAL (o teto usa `setTimeout`) andando o relógio manual junto. */
async function real(g: TestGame, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 10));
    await g.sched.advance(16);
  }
}

const seq = (g: TestGame, from: number) =>
  g.events
    .slice(from)
    .filter((e) => e.type === 'navigation' || e.type === 'reveal')
    .map((e) => (e.type === 'reveal' ? `reveal:${e.slide}` : (e as { active: boolean }).active ? 'nav+' : 'nav-'));

const charSrc = (g: TestGame): string | null =>
  g.host.querySelector('[data-nv-slide="demo.s2"] img')?.getAttribute('src') ?? null;

/** A URL de fundo pintada na raiz do slide (o `<img>`/`<image>`/`background-image` que tiver o asset do fundo). */
const bgPainted = (g: TestGame): boolean =>
  (g.host.querySelector('[data-nv-slide="demo.s2"]')?.outerHTML ?? '').includes(ASSETS.imageUrl({ asset: BG }));

describe('PE52 — a entrada pede o fundo primeiro e espera por ele', () => {
  it('prepare(fundo) antes de prepare(todos)', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver, true);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 50);
    expect(a.calls[0]).toEqual([BG]);
    expect([...(a.calls[1] ?? [])].sort()).toEqual([BG, CHAR].sort());
    a.release(BG);
    a.release(CHAR);
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('teto vencido sem o fundo: não revela (navigation aberto); o fundo chega → revela com ele, o resto provisório', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver, true);
    const from = g.events.length;
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 300); // passou do teto (200 ms), dentro do 2º
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(seq(g, from)).toEqual(['nav+']);
    a.release(BG);
    await real(g, 150);
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(seq(g, from)).toContain('reveal:demo.s2');
    expect(bgPainted(g)).toBe(true);
    expect(charSrc(g)).toBe(`data:image/png;base64,AAAA#${CHAR}`);
    a.release(CHAR);
    await real(g, RUNTIME_CONFIG.LOAD_REBIND_POLL_MS + 100);
    expect(charSrc(g)).toBe(ASSETS.imageUrl({ asset: CHAR }));
  });

  it('o fundo não chega em mais um teto: revela assim mesmo (como antes)', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver, true);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 300);
    expect(g.game.slide?.id).toBe('demo.s1');
    await real(g, 300); // 600 ms > 2 tetos
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(bgPainted(g)).toBe(false);
    expect(g.events.some((e) => e.type === 'log' && /nem o fundo, depois de mais um teto/.test(e.message))).toBe(true);
  });

  it('sem fundo de imagem: entra no teto de sempre', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver, false);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 330);
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(a.calls).toEqual([[CHAR]]);
  });
});
