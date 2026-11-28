// @vitest-environment happy-dom
/**
 * Depois da F8 — PE55 (trilha WAIT do plantão f8n) no runtime: a revelação espera o fundo/`hold` SOLTO.
 * - a entrada PRÉ-CARREGA o fundo e o `hold` (`new Image()` + `decode()`, a MESMA URL da montagem): no site comum logo
 *   no começo; com pacotes, depois do `prepare` do fundo (nunca a URL provisória);
 * - o `ready()` venceu: espera a pré-carga até `t0 + 2·limit` (o teto extra do PE52), dentro do par `navigation` e antes
 *   do `reveal`; prazo vencido = `holdUndecoded` como antes;
 * - as `Image` ficam presas até o `<img>` completar ou a entrada morrer (`dispose`);
 * - o mundo da ENTRADA: Carregar um save com `setImage` pede e pré-carrega a imagem do save.
 * O `decode()` é controlado pelo teste por URL (happy-dom não baixa imagens). Tudo SINTÉTICO (teto de 200 ms do apoio).
 */
import type { Action, AssetId, SceneObject, Slide } from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ASSETS, button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const BG = 'b0b0b0b0b0b0b0b0';
const CG = 'c9c9c9c9c9c9c9c9';
const ALT = 'a1a1a1a1a1a1a1a1';
const TETO = 200; // o `readyTimeoutMs` do apoio
const act = (a: Record<string, unknown>) => a as unknown as Action;
const url = (a: AssetId): string => ASSETS.imageUrl({ asset: a });
const provisional = (a: AssetId): string => `data:image/png;base64,AAAA#${a}`;

function image(id: string, asset: string, x: number, y: number, w: number, h: number): SceneObject {
  return { id, name: id, kind: 'image', x, y, w, h, image: { asset } } as unknown as SceneObject;
}

// ---------------------------------------------------------------------------
// A "rede": o `decode()` de cada URL espera o teste soltar (`net.load`)
// ---------------------------------------------------------------------------

interface DecodeCall {
  src: string;
  /** `false` = a `Image` da pré-carga (fora do documento); `true` = o `<img>` do slide. */
  connected: boolean;
}
const net = {
  loaded: new Set<string>(),
  waits: new Map<string, (() => void)[]>(),
  calls: [] as DecodeCall[],
  load(u: string): void {
    this.loaded.add(u);
    for (const done of this.waits.get(u) ?? []) done();
    this.waits.delete(u);
  },
  preloads(u?: string): DecodeCall[] {
    return this.calls.filter((c) => !c.connected && (u === undefined || c.src === u));
  },
};
let original: unknown;
beforeEach(() => {
  net.loaded.clear();
  net.waits.clear();
  net.calls = [];
  const P = window.HTMLImageElement.prototype as unknown as { decode?: unknown };
  original = P.decode;
  P.decode = function (this: HTMLImageElement): Promise<void> {
    const src = this.getAttribute('src') ?? '';
    net.calls.push({ src, connected: this.isConnected });
    if (net.loaded.has(src) || src.startsWith('data:')) return Promise.resolve();
    return new Promise<void>((done) => {
      const list = net.waits.get(src) ?? [];
      list.push(done);
      net.waits.set(src, list);
    });
  };
});
const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
  (window.HTMLImageElement.prototype as unknown as { decode?: unknown }).decode = original;
});

/** `s2`: fundo de palco inteiro (BG) e, com `withCg`, uma CG de 60 % (CG). */
const slides = (withCg = false, extraS2: SceneObject[] = []) => [
  simpleSlide('cap1.s1', { objects: [button('cap1.s1/ir', [act({ do: 'goto', slide: 'cap1.s2' })])] }),
  simpleSlide('cap1.s2', {
    objects: [
      image('cap1.s2/fundo', BG, 0, 0, 960, 540),
      ...(withCg ? [image('cap1.s2/cg', CG, 100, 65, 760, 410)] : []),
      ...extraS2,
    ],
  }),
];

async function game(assets: AssetResolver, list = slides()): Promise<TestGame> {
  const project = syntheticProject(list);
  for (const a of [BG, CG, ALT])
    project.assets[a] = { kind: 'image', mime: 'image/png', file: `assets/${a}.png`, bytes: 1, w: 4, h: 4 } as never;
  // sem pré-carga de slides vizinhos (a entrada é FRIA)
  project.player.preload = { slidesAhead: 0, maxDecodedMB: 0 };
  const g = await makeGame({ project, slides: list, extra: { assets } });
  games.push(g);
  await g.game.start({ slide: 'cap1.s1' });
  await until(g, () => g.game.slide?.id === 'cap1.s1');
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
const bgImg = (g: TestGame): HTMLImageElement | null =>
  g.host.querySelector<HTMLImageElement>(`[data-nv-slide="cap1.s2"] img[src="${url(BG)}"]`);
const held = (g: TestGame): number => (g.game as unknown as { entryPreloads: Set<unknown> }).entryPreloads.size;
const revealAt = (g: TestGame, from: number): boolean =>
  g.events.slice(from).some((e) => e.type === 'reveal' && e.slide === 'cap1.s2');

/** Pacotes: os assets de `packed` só têm URL de verdade depois de soltos (`release`); o resto é SOLTO. */
function packedAssets(packed: readonly AssetId[]) {
  const ready = new Set<AssetId>();
  const prepares: AssetId[][] = [];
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
      !packed.includes(ref.asset) || ready.has(ref.asset) ? ASSETS.imageUrl(ref, pt) : provisional(ref.asset),
    prepare(set, _signal, o) {
      if (o?.background) return Promise.resolve();
      prepares.push([...set]);
      const mine = new Set([...set].filter((a) => packed.includes(a)));
      if (!mine.size) return Promise.resolve();
      return new Promise<void>((done) => {
        waiting.push({ set: mine, done });
        check();
      });
    },
  };
  return {
    resolver,
    prepares,
    release(a: AssetId) {
      ready.add(a);
      check();
    },
  };
}

describe('PE55 — site comum (sem pacotes): a revelação espera o fundo solto', () => {
  it('pré-carga no começo da entrada (1 Image, a URL da montagem); teto vencido → espera; o fundo chega → revela', async () => {
    const g = await game(ASSETS);
    const from = g.events.length;
    g.game.input({ type: 'click', object: 'cap1.s1/ir', t: 0 });
    await real(g, 40);
    expect(net.preloads().map((c) => c.src)).toEqual([url(BG)]);
    await real(g, TETO + 100); // o `ready()` venceu (200 ms), dentro do 2º teto
    expect(revealAt(g, from)).toBe(false);
    expect(seq(g, from)).toEqual(['nav+']);
    expect(g.game.slide?.id).toBe('cap1.s1');
    net.load(url(BG));
    await until(g, () => revealAt(g, from));
    expect(seq(g, from).slice(0, 2)).toEqual(['nav+', 'reveal:cap1.s2']);
    // o fundo NÃO ficou segurado (decodificado pela volta curta do `ready()`)
    expect(bgImg(g)?.style.opacity ?? '').toBe('');
    expect(g.events.some((e) => e.type === 'log' && /esperou o fundo/.test(e.message))).toBe(true);
    // 1 pré-carga do fundo por entrada; solta depois que o `<img>` completou
    expect(net.preloads(url(BG))).toHaveLength(1);
    await real(g, 50);
    expect(held(g)).toBe(0);
  });

  it('o fundo não chega até t0 + 2·limit: revela no prazo com holdUndecoded (como antes)', async () => {
    const g = await game(ASSETS);
    const from = g.events.length;
    const t = Date.now();
    g.game.input({ type: 'click', object: 'cap1.s1/ir', t: 0 });
    const end = Date.now() + 3000;
    while (!revealAt(g, from) && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 5));
      await g.sched.advance(16);
    }
    const dt = Date.now() - t;
    expect(dt).toBeGreaterThanOrEqual(2 * TETO - 20);
    expect(dt).toBeLessThan(2 * TETO + 400);
    expect(bgImg(g)?.style.opacity).toBe('0');
    expect(g.events.some((e) => e.type === 'log' && /o prazo venceu/.test(e.message))).toBe(true);
    // a pré-carga continua presa até o `<img>` completar
    expect(held(g)).toBe(1);
    net.load(url(BG));
    await real(g, 400);
    expect(bgImg(g)?.style.opacity ?? '').toBe('');
    expect(held(g)).toBe(0);
  });

  it('rede boa (tudo decodifica a tempo): nenhuma espera, nenhum aviso', async () => {
    const g = await game(ASSETS);
    net.load(url(BG));
    const from = g.events.length;
    g.game.input({ type: 'click', object: 'cap1.s1/ir', t: 0 });
    await until(g, () => revealAt(g, from));
    expect(
      g.events.slice(from).some((e) => e.type === 'log' && /não ficaram prontas|esperou o fundo/.test(e.message)),
    ).toBe(false);
  });

  it('dispose no meio da entrada: as Image são soltas', async () => {
    const g = await game(ASSETS);
    g.game.input({ type: 'click', object: 'cap1.s1/ir', t: 0 });
    await real(g, 40);
    expect(held(g)).toBe(1);
    g.game.destroy();
    await real(g, 50);
    expect(held(g)).toBe(0);
  });
});

describe('PE55 — com pacotes', () => {
  it('prepare dentro do teto + fundo solto: pré-carga na hora; espera o decode até t0 + 2·limit', async () => {
    const a = packedAssets([]);
    const g = await game(a.resolver);
    const from = g.events.length;
    g.game.input({ type: 'click', object: 'cap1.s1/ir', t: 0 });
    await real(g, 40);
    expect(net.preloads().map((c) => c.src)).toEqual([url(BG)]);
    await real(g, TETO + 100);
    expect(revealAt(g, from)).toBe(false);
    net.load(url(BG));
    await until(g, () => revealAt(g, from));
    expect(bgImg(g)?.style.opacity ?? '').toBe('');
    expect(net.preloads(url(BG))).toHaveLength(1);
  });

  it('fundo em pacote: imageUrl da pré-carga só depois do prepare do fundo (0 pedido provisório)', async () => {
    const a = packedAssets([BG]);
    const g = await game(a.resolver);
    const from = g.events.length;
    g.game.input({ type: 'click', object: 'cap1.s1/ir', t: 0 });
    await real(g, 100);
    expect(net.preloads()).toEqual([]);
    a.release(BG); // o pacote do fundo chegou dentro do teto
    await real(g, 30);
    expect(net.preloads().map((c) => c.src)).toEqual([url(BG)]);
    net.load(url(BG));
    await until(g, () => revealAt(g, from));
    expect(net.preloads(provisional(BG))).toEqual([]);
    expect(bgImg(g)?.style.opacity ?? '').toBe('');
  });

  it('misto (fundo em pacote + CG solta): a CG solta só pré-carrega depois do pacote do fundo; a revelação espera os dois', async () => {
    const a = packedAssets([BG]);
    const g = await game(a.resolver, slides(true));
    const from = g.events.length;
    const p0 = a.prepares.length;
    g.game.input({ type: 'click', object: 'cap1.s1/ir', t: 0 });
    await real(g, 100);
    expect(a.prepares[p0]?.slice().sort()).toEqual([BG, CG].sort());
    expect(net.preloads()).toEqual([]);
    a.release(BG);
    await real(g, 30);
    expect(
      net
        .preloads()
        .map((c) => c.src)
        .sort(),
    ).toEqual([url(BG), url(CG)].sort());
    net.load(url(BG));
    await real(g, TETO); // passou do teto: ainda espera a CG
    expect(revealAt(g, from)).toBe(false);
    net.load(url(CG));
    await until(g, () => revealAt(g, from));
    const cg = g.host.querySelector<HTMLImageElement>(`[data-nv-slide="cap1.s2"] img[src="${url(CG)}"]`);
    expect(cg?.style.opacity ?? '').toBe('');
  });
});

describe('PE55 — o mundo da ENTRADA', () => {
  it('Carregar um save com setImage no fundo: o prepare e a pré-carga usam a imagem do save', async () => {
    const list = [
      simpleSlide('cap1.s1'),
      simpleSlide('cap1.s2', {
        objects: [
          image('cap1.s2/fundo', BG, 0, 0, 960, 540),
          button('cap1.s2/troca', [act({ do: 'setImage', target: 'cap1.s2/fundo', asset: ALT })]),
        ],
      }),
    ];
    // o jogo A grava o save no s2 com o fundo trocado
    const a = packedAssets([]);
    const ga = await game(a.resolver, list);
    net.load(url(BG));
    net.load(url(ALT));
    await ga.game.goto('cap1.s2');
    await until(ga, () => ga.game.slide?.id === 'cap1.s2');
    ga.game.input({ type: 'click', object: 'cap1.s2/troca', t: 0 });
    await real(ga, 50);
    expect(ga.game.state.world.objects['cap1.s2/fundo']?.image).toBe(ALT);
    const save = await ga.game.save('1');
    ga.dispose();
    games.splice(games.indexOf(ga), 1);
    // o jogo B (frio, sem estado) carrega o save
    net.calls = [];
    const b = packedAssets([]);
    const project = syntheticProject(list);
    for (const x of [BG, ALT])
      project.assets[x] = { kind: 'image', mime: 'image/png', file: `assets/${x}.png`, bytes: 1, w: 4, h: 4 } as never;
    const gb = await makeGame({ project, slides: list, extra: { assets: b.resolver } });
    games.push(gb);
    await gb.game.start({ save });
    await until(gb, () => gb.game.slide?.id === 'cap1.s2');
    // o 1º `prepare` (o do fundo) e o do slide inteiro, com a imagem do SAVE (antes: só a do slide no do fundo)
    expect(b.prepares[0]).toEqual([ALT]);
    expect(b.prepares[1]).toContain(ALT);
    expect(net.preloads().map((c) => c.src)).toEqual([url(ALT)]);
  });
});
