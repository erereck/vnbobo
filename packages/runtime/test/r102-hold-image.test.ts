// @vitest-environment happy-dom
/**
 * Depois da F8 — R1-02 (trilha STAGE do plantão f8m) no runtime: a MAIOR imagem visível que não é fundo (uma CG) também
 * segura a revelação da entrada que venceu o teto, dentro do MESMO teto extra do PE52.
 * - `entryHoldAssetIds`: `hold` = UMA imagem não-fundo, a de maior cobertura, se ≥ `LOAD_HOLD_MIN_COVER` (0,4);
 * - a entrada pede fundo ∪ {hold} primeiro (o `prepare` que abre a leva) e depois o slide inteiro;
 * - teto vencido sem a CG: espera por ela até mais um teto; não chegou em 2 tetos: revela assim mesmo.
 * Tudo SINTÉTICO (teto explícito de 200 ms do apoio).
 */
import type { Action, AssetId, SceneObject, Slide } from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import { afterEach, describe, expect, it } from 'vitest';
import { RUNTIME_CONFIG } from '../src/core/config.ts';
import { entryHoldAssetIds } from '../src/dom/game-runtime.ts';
import { ASSETS, button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const BG = 'b0b0b0b0b0b0b0b0';
const CG = 'c9c9c9c9c9c9c9c9';
const CG2 = 'cacacacacacacaca';
const CHAR = 'c1c1c1c1c1c1c1c1';
const STAGE = { w: 960, h: 540 };
const act = (a: Record<string, unknown>) => a as unknown as Action;

function image(id: string, asset: string, x: number, y: number, w: number, h: number, extra: object = {}): SceneObject {
  return { id, name: id, kind: 'image', x, y, w, h, image: { asset }, ...extra } as unknown as SceneObject;
}
const slide = (objects: SceneObject[], background: object = { type: 'solid', color: '#000000' }): Slide =>
  ({ ...simpleSlide('demo.s9', { objects }), background }) as unknown as Slide;

/** CG de 760×410 (60 % do palco) centrada; personagem 300×480 (~28 %). */
const cg = (asset = CG) => image(`cg-${asset}`, asset, 100, 65, 760, 410);
const char = () => image('char', CHAR, 330, 60, 300, 480);

describe('R1-02 — entryHoldAssetIds', () => {
  it('CG de 60 % → hold; personagem de ~28 % → nada', () => {
    expect(RUNTIME_CONFIG.LOAD_HOLD_MIN_COVER).toBe(0.4);
    expect(entryHoldAssetIds(slide([cg()]), STAGE).hold).toBe(CG);
    const r = entryHoldAssetIds(slide([char()]), STAGE);
    expect(r.hold).toBeNull();
    expect([...r.background]).toEqual([]);
  });

  it('fundo + CG → os dois (o fundo em background, a CG em hold)', () => {
    const r = entryHoldAssetIds(slide([image('f', BG, 0, 0, 960, 540), cg(), char()]), STAGE);
    expect([...r.background]).toEqual([BG]);
    expect(r.hold).toBe(CG);
  });

  it('duas grandes → só a maior; oculta não conta; dentro de grupo conta', () => {
    const smaller = image('cg2', CG2, 200, 100, 640, 360); // ~44 %
    expect(entryHoldAssetIds(slide([smaller, cg()]), STAGE).hold).toBe(CG);
    expect(entryHoldAssetIds(slide([cg(), { ...smaller, w: 800, h: 450 } as SceneObject]), STAGE).hold).toBe(CG2);
    expect(entryHoldAssetIds(slide([{ ...cg(), hidden: true } as SceneObject, smaller]), STAGE).hold).toBe(CG2);
    const g = {
      id: 'g',
      name: 'g',
      kind: 'group',
      x: 0,
      y: 0,
      w: 960,
      h: 540,
      children: [cg()],
    } as unknown as SceneObject;
    expect(entryHoldAssetIds(slide([g]), STAGE).hold).toBe(CG);
  });

  it('empate de cobertura → a de cima na ordem de desenho (a última)', () => {
    expect(entryHoldAssetIds(slide([cg(CG), cg(CG2)]), STAGE).hold).toBe(CG2);
    expect(entryHoldAssetIds(slide([cg(CG2), cg(CG)]), STAGE).hold).toBe(CG);
  });

  it('a CG com o mesmo asset do fundo não vira hold', () => {
    const r = entryHoldAssetIds(slide([cg(BG)], { type: 'image', image: { asset: BG } }), STAGE);
    expect(r.hold).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// A entrada (como no teste do PE52)
// ---------------------------------------------------------------------------

const slides = (objects: SceneObject[]) => [
  simpleSlide('demo.s1', { objects: [button('demo.s1/ir', [act({ do: 'goto', slide: 'demo.s2' })])] }),
  simpleSlide('demo.s2', { objects }),
];

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

function gatedAssets() {
  const ready = new Set<AssetId>();
  const calls: AssetId[][] = [];
  const waiting: { set: ReadonlySet<AssetId>; done: () => void }[] = [];
  const mineOf = new Set<AssetId>([BG, CG, CHAR]);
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
      const mine = new Set([...set].filter((a) => mineOf.has(a)));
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

async function game(assets: AssetResolver, objects: SceneObject[]): Promise<TestGame> {
  const list = slides(objects);
  const project = syntheticProject(list);
  for (const a of [BG, CG, CHAR])
    project.assets[a] = { kind: 'image', mime: 'image/png', file: `assets/${a}.png`, bytes: 1, w: 4, h: 4 } as never;
  const g = await makeGame({ project, slides: list, extra: { assets } });
  games.push(g);
  await g.game.start({ slide: 'demo.s1' });
  await until(g, () => g.game.slide?.id === 'demo.s1');
  await g.sched.advance(32);
  return g;
}

async function real(g: TestGame, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 10));
    await g.sched.advance(16);
  }
}

/** A URL definitiva da CG pintada no slide. */
const cgPainted = (g: TestGame): boolean =>
  (g.host.querySelector('[data-nv-slide="demo.s2"]')?.outerHTML ?? '').includes(ASSETS.imageUrl({ asset: CG }));

describe('R1-02 — a entrada espera a CG (mesmo teto extra do PE52)', () => {
  it('pede fundo ∪ {CG} primeiro (fundo antes), depois o slide inteiro', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver, [image('demo.s2/f', BG, 0, 0, 960, 540), cg(), char()]);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 50);
    expect(a.calls[0]).toEqual([BG, CG]);
    expect([...(a.calls[1] ?? [])].sort()).toEqual([BG, CG, CHAR].sort());
    for (const x of [BG, CG, CHAR]) a.release(x);
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('teto vencido sem a CG: não revela; a CG chega → revela com ela na URL certa', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver, [cg(), char()]);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 300); // passou do teto (200 ms), dentro do 2º
    expect(g.game.slide?.id).toBe('demo.s1');
    a.release(CG);
    await real(g, 150);
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(cgPainted(g)).toBe(true);
  });

  it('a CG não chega em mais um teto: revela assim mesmo (nenhum teto a mais)', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver, [cg()]);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 300);
    expect(g.game.slide?.id).toBe('demo.s1');
    await real(g, 300); // 600 ms > 2 tetos
    expect(g.game.slide?.id).toBe('demo.s2');
  });

  it('só personagem (sem fundo nem CG): um prepare, o teto de sempre', async () => {
    const a = gatedAssets();
    const g = await game(a.resolver, [char()]);
    g.game.input({ type: 'click', object: 'demo.s1/ir', t: 0 });
    await real(g, 330);
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(a.calls).toEqual([[CHAR]]);
  });
});
