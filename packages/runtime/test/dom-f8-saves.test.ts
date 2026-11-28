// @vitest-environment happy-dom
/**
 * F8.06 — saves completos no RUNTIME (F8_DESENHO §5.3), projeto SINTÉTICO:
 * - o índice SÍNCRONO de saves (`SaveStore.hasSave`/`indexed`) → `GameSaves.hasSave()` → `hasSave()` nas expressões;
 * - a miniatura sem captura (`saveThumbAsset`): tela cheia visível, senão o fundo; o mundo vale; toda gravação leva;
 * - a revisita: com `replaying()` nada é gravado;
 * - gravação/carga RÁPIDA (slot `quick`): restaura slide, variáveis e música;
 * - o histórico reconstruído (`historyBacklog`, `Backlog.prepend`) e as teclas rápidas (`quickSaveActionFor`).
 */
import type { SaveData, SceneObject, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS } from '../src/core/config.ts';
import { QUICK_SAVE_BINDINGS, quickSaveActionFor } from '../src/core/input.ts';
import { Backlog, historyBacklog, READER_CONFIG } from '../src/core/reader.ts';
import { GameSaves, ReplaySaveRefusedError } from '../src/dom/saves.ts';
import { createMemoryBackend, createSaveStore, saveThumbAsset, type KeyValueBackend } from '../src/dom/storage.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const BG = 'aaaaaaaaaaaaaaa1';
const CG = 'bbbbbbbbbbbbbbb2';
const CG2 = 'ccccccccccccccc3';
const STAGE = { w: 960, h: 540 };

function image(id: string, asset: string, extra: Partial<SceneObject> = {}): SceneObject {
  return {
    id,
    name: id,
    kind: 'image',
    x: 0,
    y: 0,
    w: 960,
    h: 540,
    image: { asset },
    ...extra,
  } as SceneObject;
}

const bgSlide = (id: string, extra: Partial<Slide> = {}): Slide =>
  simpleSlide(id, { background: { type: 'image', image: { asset: BG }, mode: 'stretch' }, ...extra });

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(
  slides: Slide[],
  opts: { storage?: ReturnType<typeof createSaveStore>; tracks?: boolean; autosave?: boolean } = {},
): Promise<TestGame> {
  const project = syntheticProject(slides);
  if (!opts.autosave) project.player.autosave = false;
  if (opts.tracks) project.tracks = [{ id: 'trilha1', asset: 'eeeeeeeeeeeeeee5' }];
  project.variables = [{ name: 'n', type: 'number', scope: 'series', initial: 0 }];
  const g = await makeGame({ project, slides, ...(opts.storage ? { storage: opts.storage } : {}) });
  games.push(g);
  return g;
}

describe('miniatura sem captura — saveThumbAsset', () => {
  it('tela cheia visível > fundo; a de cima vence; escondida/ui/pequena não conta; o mundo vale', () => {
    const slide = bgSlide('demo.s1', { objects: [image('a', CG), image('b', CG2)] });
    expect(saveThumbAsset(slide, undefined, STAGE)).toBe(CG2);
    expect(saveThumbAsset(bgSlide('x', { objects: [image('a', CG, { hidden: true })] }), undefined, STAGE)).toBe(BG);
    expect(saveThumbAsset(bgSlide('x', { objects: [image('a', CG, { ui: true })] }), undefined, STAGE)).toBe(BG);
    expect(saveThumbAsset(bgSlide('x', { objects: [image('a', CG, { w: 400 })] }), undefined, STAGE)).toBe(BG);
    // 90% da área conta
    expect(saveThumbAsset(bgSlide('x', { objects: [image('a', CG, { w: 912, h: 513 })] }), undefined, STAGE)).toBe(CG);
    // mundo: `hide` gravado tira; `show` de uma escondida põe; `setImage` troca
    const world = { objects: { b: { visible: false }, a: { image: 'ddddddddddddddd4' } } } as never;
    expect(saveThumbAsset(slide, world, STAGE)).toBe('ddddddddddddddd4');
    const shown = { objects: { a: { visible: true } } } as never;
    expect(saveThumbAsset(bgSlide('x', { objects: [image('a', CG, { hidden: true })] }), shown, STAGE)).toBe(CG);
    // sem imagem nenhuma
    expect(saveThumbAsset(simpleSlide('x'), undefined, STAGE)).toBeUndefined();
  });

  it('toda gravação leva a miniatura do slide na tela (manual, por ação, automático)', async () => {
    const slides = [
      bgSlide('demo.s1', {
        objects: [
          button('demo.s1/1', [
            { do: 'save', slot: '2' },
            { do: 'goto', slide: 'demo.s2' },
          ]),
        ],
      }),
      bgSlide('demo.s2', { objects: [image('cg', CG)] }),
    ];
    const g = await game(slides, { autosave: true });
    await g.game.start();
    await g.sched.advance(16);
    expect((await g.game.save('1')).thumb).toBe(BG);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    await g.sched.advance(2000);
    await g.game.flush();
    const store = g.storage;
    expect((await store.read('2'))?.thumb).toBe(BG);
    expect((await store.read('auto:demo'))?.thumb).toBe(CG);
    expect((await store.list()).find((i) => i.slot === 'auto:demo')?.thumb).toBe(CG);
  });
});

describe('índice síncrono de saves — hasSave()', () => {
  it('carregado ao abrir, atualizado a cada gravação e apagamento; hasSave() nas expressões', async () => {
    const backend = createMemoryBackend();
    const store0 = createSaveStore('sintetico', backend);
    await store0.ready?.();
    expect(store0.hasSave?.()).toBe(false);
    expect(store0.indexed?.()).toEqual([]);
    const slides = [
      simpleSlide('demo.s1', {
        objects: [button('demo.s1/1', [{ do: 'setVar', name: 'n', op: 'set', value: 'hasSave() ? 1 : 2' }])],
      }),
    ];
    const g = await game(slides, { storage: store0 });
    await g.game.start();
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.state.vars['n'] === 2);
    await g.game.save('1');
    expect(store0.hasSave?.()).toBe(true);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.state.vars['n'] === 1);
    // um armazenamento NOVO sobre o mesmo banco (reabrir o navegador) já sabe, depois de carregar o índice
    const store1 = createSaveStore('sintetico', backend);
    expect(store1.hasSave?.()).toBe(false);
    await store1.ready?.();
    expect(store1.hasSave?.()).toBe(true);
    expect(store1.indexed?.()?.map((i) => i.slot)).toEqual(['1']);
    await store1.remove('1');
    expect(store1.hasSave?.()).toBe(false);
  });

  it('gravação antes do índice carregar vale por cima da leitura; save de outro jogo/corrompido não conta', async () => {
    const mem = createMemoryBackend();
    await mem.set('novelo:sintetico:save:3', { lixo: true });
    await mem.set('novelo:outro:save:1', { lixo: true });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const slow: KeyValueBackend = { ...mem, keys: async (p) => (await gate, mem.keys(p)) };
    const store = createSaveStore('sintetico', slow);
    const g = await game([simpleSlide('demo.s1')], { storage: store });
    await g.game.start();
    await g.sched.advance(16);
    const writing = g.game.save('quick');
    release();
    await writing;
    await store.ready?.();
    expect(store.indexed?.()?.map((i) => i.slot)).toEqual(['quick']);
    expect(store.hasSave?.()).toBe(true);
  });

  it('24 slots: os slots 10..99 gravam e entram no índice; os antigos (1..9) continuam', async () => {
    const g = await game([simpleSlide('demo.s1')]);
    await g.game.start();
    await g.sched.advance(16);
    for (const s of ['1', '9', '12', '24']) await g.game.save(s);
    expect(g.storage.indexed?.()?.map((i) => i.slot)).toEqual(['1', '12', '24', '9']);
    expect((await g.storage.read('24'))?.slideId).toBe('demo.s1');
  });
});

describe('revisita: nada é gravado (SavesHost.replaying)', () => {
  it('manual recusa, ação e automático são ignorados', async () => {
    const store = createSaveStore('sintetico', createMemoryBackend());
    const project = syntheticProject([simpleSlide('demo.s1')]);
    const logs: string[] = [];
    let replay = true;
    const state = {
      slideId: 'demo.s1',
      chapterId: 'demo',
      vars: {},
      world: { objects: {} },
      callStack: [],
      history: ['demo.s1'],
      visited: ['demo.s1'],
      bgm: null,
      playtimeMs: 0,
      rng: '1',
    } as never;
    const saves = new GameSaves({
      storage: store,
      project: () => project,
      state: () => state,
      clock: () => new Date('2026-10-26T00:00:00Z'),
      chapterOf: () => project.chapters[0],
      log: (_l, m) => logs.push(m),
      saved: () => undefined,
      dropEntryAutosave: () => undefined,
      openSaveMenu: () => undefined,
      replaying: () => replay,
    });
    await expect(saves.save(state, '1')).rejects.toBeInstanceOf(ReplaySaveRefusedError);
    await saves.saveFromAction('2');
    expect(saves.entryAutosave(simpleSlide('demo.s1'), 'goto')).toBeNull();
    await saves.writeSave({ slotId: 'auto:demo' } as SaveData);
    expect(store.indexed?.()).toEqual([]);
    expect(logs.join('\n')).toMatch(/revisita/);
    replay = false;
    await saves.save(state, '1');
    expect(store.indexed?.()?.map((i) => i.slot)).toEqual(['1']);
  });
});

describe('gravação e carga rápidas (slot quick)', () => {
  it('restauram slide, variáveis e música', async () => {
    const slides = [
      simpleSlide('demo.s1', {
        bgm: { track: 'trilha1' },
        objects: [
          button('demo.s1/1', [
            { do: 'setVar', name: 'n', op: 'set', value: '7' },
            { do: 'goto', slide: 'demo.s2' },
          ]),
        ],
      }),
      simpleSlide('demo.s2', {
        objects: [
          button('demo.s2/1', [
            { do: 'setVar', name: 'n', op: 'set', value: '99' },
            { do: 'goto', slide: 'demo.s3' },
          ]),
        ],
      }),
      simpleSlide('demo.s3', { bgm: null }),
    ];
    const g = await game(slides, { tracks: true });
    await g.game.start();
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    const quick = await g.game.save('quick');
    expect(quick.vars['n']).toBe(7);
    expect(quick.bgm?.track).toBe('trilha1');
    g.game.input({ type: 'click', object: 'demo.s2/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s3');
    expect(g.game.state.bgm).toBeNull();
    const back = await g.storage.read('quick');
    expect(back).not.toBeNull();
    await g.game.start({ save: back as SaveData });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(g.game.state.vars['n']).toBe(7);
    expect(g.game.state.bgm?.track).toBe('trilha1');
  });

  it('teclas: F5 grava, F9 carrega; o projeto troca/desliga; tecla de outra ação nunca grava', () => {
    expect(quickSaveActionFor('F5')).toBe('quickSave');
    expect(quickSaveActionFor('F9')).toBe('quickLoad');
    expect(quickSaveActionFor('KeyQ')).toBeNull();
    expect(quickSaveActionFor('F5', { quickSave: { keys: ['KeyQ'] } })).toBeNull();
    expect(quickSaveActionFor('KeyQ', { quickSave: { keys: ['KeyQ'] } })).toBe('quickSave');
    expect(quickSaveActionFor('F9', { quickLoad: { keys: [] } })).toBeNull();
    // o projeto deu F5 a outra ação: é dela
    expect(quickSaveActionFor('F5', { chart: { keys: ['F5'] } })).toBeNull();
    // nenhuma tecla rápida padrão é de uma ação padrão
    const used = new Set(Object.values(DEFAULT_BINDINGS).flatMap((b) => b.keys));
    for (const b of Object.values(QUICK_SAVE_BINDINGS)) for (const k of b.keys) expect(used.has(k)).toBe(false);
    // uma tecla padrão de outra ação, posta pelo projeto como rápida, não vale (Enter é do confirmar)
    expect(quickSaveActionFor('Enter', { quickSave: { keys: ['Enter'] } })).toBeNull();
  });
});

describe('histórico reconstruído ao carregar', () => {
  const lineSlide = (i: number): Slide =>
    ({
      ...simpleSlide(`demo.l${i}`),
      line: { text: [{ text: `Fala ${i}` }] },
    }) as unknown as Slide;

  it('até 100 falas do SaveData.history, na ordem, sem o slide atual; slide sumido pula', async () => {
    const ids = Array.from({ length: 130 }, (_, i) => `demo.l${i}`);
    const lookup = (id: string): Promise<{ slide: Slide; line: never } | null> => {
      const i = Number(id.slice(6));
      if (i === 120) return Promise.resolve(null);
      const s = lineSlide(i);
      return Promise.resolve({ slide: s, line: { text: `Fala ${i}`, runs: [] } as never });
    };
    const entries = await historyBacklog(ids, lookup);
    expect(READER_CONFIG.restoredLines).toBe(100);
    expect(entries).toHaveLength(100);
    expect(entries.at(-1)?.text).toBe('Fala 128'); // o 129 é o atual
    expect(entries.some((e) => e.text === 'Fala 120')).toBe(false);
    expect(entries.every((e) => e.seq < 0)).toBe(true);
    const seqs = entries.map((e) => e.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    // no histórico da sessão: antes da fala do slide carregado; o "voltar fala" não as corta
    const b = new Backlog();
    b.push(1, 'demo.l129', [{ text: 'Fala 129', source: 'line' }]);
    const epoch = b.epoch;
    b.prepend(entries);
    expect(
      b
        .entries()
        .map((e) => e.text)
        .slice(-2),
    ).toEqual(['Fala 128', 'Fala 129']);
    b.truncateFrom(1);
    expect(b.size).toBe(100);
    b.clear();
    expect(b.epoch).toBe(epoch + 1);
  });

  it('histórico vazio ou só o atual = nada', async () => {
    expect(await historyBacklog([], () => Promise.resolve(null))).toEqual([]);
    expect(await historyBacklog(['demo.l1'], () => Promise.reject(new Error('x')))).toEqual([]);
  });
});
