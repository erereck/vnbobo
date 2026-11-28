// @vitest-environment happy-dom
/**
 * PE40 (depois da F8) — as telas de menu (capítulo `launcher` num projeto com `Project.titleSlide`) não gravam, e o
 * Continuar ignora um save antigo que caiu numa delas. Repro SINTÉTICO: o título desenhado `menu.s1` → `goto menu.s2`
 * (outra tela do mesmo `launcher`), onde um botão faz `save { slot: 'quick' }`; o capítulo de história `cap`.
 * Critérios (S0): a ação não grava e emite `saveRefused 'place'` depois do `warn`; `Game.save` lança
 * `PlaceSaveRefusedError`; `saveBlock()` = `'place'` na tela, `'title'` no título, `null` na história; um `quick` ANTIGO
 * na tela + um automático de história mais velho: `load latest` vai à história e `hasSave()` = true; só o antigo:
 * `hasSave()` = false; `saveable: true` no launcher grava; sem `titleSlide`, a tela grava como antes.
 */
import type { Action, Project, SaveData, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { GameSaves } from '../src/dom/saves.ts';
import { createMemoryBackend, createSaveStore, type SaveStore } from '../src/dom/storage.ts';
import { PLACE_SAVE_REFUSED_TEXT, PlaceSaveRefusedError } from '../src/index.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const act = (a: Record<string, unknown>) => a as unknown as Action;

function slides(): Slide[] {
  return [
    simpleSlide('menu.s1', { objects: [button('menu.s1/ir', [act({ do: 'goto', slide: 'menu.s2' })])] }),
    simpleSlide('menu.s2', {
      objects: [
        button('menu.s2/quick', [act({ do: 'save', slot: 'quick' })]),
        button('menu.s2/jogar', [act({ do: 'goto', slide: 'cap.s1' })], { y: 100 }),
        button('menu.s2/continuar', [act({ do: 'load', slot: 'latest' })], { y: 200 }),
      ],
    }),
    simpleSlide('cap.s1', { objects: [button('cap.s1/quick', [act({ do: 'save', slot: 'quick' })])] }),
  ];
}

function project(list: Slide[], o: { title?: boolean; saveable?: boolean } = {}): Project {
  const p = syntheticProject(list);
  const sec = (ch: string, ids: string[]) => ({
    id: 'main',
    title: 'P',
    file: `chapters/${ch}/main.json`,
    slides: ids,
  });
  p.chapters = [
    {
      id: 'menu',
      title: 'Menu',
      kind: 'launcher',
      start: 'menu.s1',
      sections: [sec('menu', ['menu.s1', 'menu.s2'])],
      ...(o.saveable !== undefined ? { saveable: o.saveable } : {}),
    },
    { id: 'cap', title: 'Capítulo', start: 'cap.s1', sections: [sec('cap', ['cap.s1'])] },
  ];
  p.start = 'menu.s1';
  p.player.autosave = false;
  if (o.title !== false) p.titleSlide = 'menu.s1';
  return p;
}

/** O projeto do último jogo criado. */
let current: Project;
const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(o: { title?: boolean; saveable?: boolean; storage?: SaveStore } = {}): Promise<TestGame> {
  const list = slides();
  const p = project(list, o);
  current = p;
  const g = await makeGame({ project: p, slides: list, ...(o.storage ? { storage: o.storage } : {}) });
  games.push(g);
  await g.game.start({ slide: 'menu.s1' });
  await until(g, () => g.game.slide?.id === 'menu.s1');
  await g.sched.advance(32);
  return g;
}

async function click(g: TestGame, object: string, then?: string): Promise<void> {
  g.game.input({ type: 'click', object, t: 0 });
  if (then) await until(g, () => g.game.slide?.id === then);
  await g.sched.advance(32);
  await g.game.flush();
}

/** Um save SINTÉTICO de `base` em outro lugar, slot e hora. */
function moved(base: SaveData, over: Partial<SaveData>): SaveData {
  return { ...structuredClone(base), ...over };
}

describe('PE40 — telas de menu não gravam', () => {
  it('ação save quick na tela launcher: nada gravado, saveRefused place depois do warn', async () => {
    const g = await game();
    await click(g, 'menu.s1/ir', 'menu.s2');
    await click(g, 'menu.s2/quick');
    expect(await g.storage.read('quick')).toBeNull();
    const i = g.events.findIndex((e) => e.type === 'saveRefused');
    expect(g.events[i]).toEqual({ type: 'saveRefused', slot: 'quick', reason: 'place' });
    const warn = g.events.findIndex(
      (e) => e.type === 'log' && e.level === 'warn' && e.message.includes(PLACE_SAVE_REFUSED_TEXT),
    );
    expect(warn).toBeGreaterThanOrEqual(0);
    expect(warn).toBeLessThan(i);
  });

  it('Game.save lança PlaceSaveRefusedError; saveBlock: title no título, place na tela, null na história', async () => {
    const g = await game();
    expect(g.game.saveBlock?.()).toBe('title');
    await click(g, 'menu.s1/ir', 'menu.s2');
    expect(g.game.saveBlock?.()).toBe('place');
    const err = await g.game.save('1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PlaceSaveRefusedError);
    expect((err as Error).name).toBe('PlaceSaveRefusedError');
    expect(await g.storage.read('1')).toBeNull();
    await click(g, 'menu.s2/jogar', 'cap.s1');
    expect(g.game.saveBlock?.()).toBeNull();
    await click(g, 'cap.s1/quick');
    expect((await g.storage.read('quick'))?.slideId).toBe('cap.s1');
  });

  it('quick ANTIGO na tela + automático de história mais velho: load latest vai à história; hasSave true', async () => {
    const storage = createSaveStore('sintetico', createMemoryBackend());
    const g = await game({ storage });
    await click(g, 'menu.s1/ir', 'menu.s2');
    await click(g, 'menu.s2/jogar', 'cap.s1');
    const story = await g.game.save('auto:cap', { current: true });
    // o antigo: gravado ANTES desta versão (sem a regra), mais NOVO que o da história
    await storage.write(
      moved(story, {
        slotId: 'quick',
        slideId: 'menu.s2',
        chapterId: 'menu',
        timestamp: new Date(Date.parse(story.timestamp) + 60_000).toISOString(),
      }),
    );
    expect((await storage.latest())?.slideId).toBe('menu.s2'); // o armazenamento cru ainda o acha
    const saves = gameSaves(storage, current);
    expect((await saves.latest())?.slideId).toBe('cap.s1');
    expect(saves.hasSave()).toBe(true);
    // o Continuar do jogo (`load latest`) vai à história
    await g.game.start({ slide: 'menu.s2' });
    await until(g, () => g.game.slide?.id === 'menu.s2');
    await g.sched.advance(32);
    await click(g, 'menu.s2/continuar', 'cap.s1');
    expect(g.game.state.chapterId).toBe('cap');
    // o antigo segue na lista e carrega por escolha explícita
    expect((await storage.list()).map((i) => i.slot)).toContain('quick');
    expect((await storage.read('quick'))?.slideId).toBe('menu.s2');
  });

  it('só o antigo na tela: hasSave false e latest null', async () => {
    const storage = createSaveStore('sintetico', createMemoryBackend());
    const g = await game({ storage, title: true });
    await click(g, 'menu.s1/ir', 'menu.s2');
    await click(g, 'menu.s2/jogar', 'cap.s1');
    const story = await g.game.save('1');
    await storage.remove('1');
    await storage.write(moved(story, { slotId: 'quick', slideId: 'menu.s2', chapterId: 'menu' }));
    // um save antigo SEM chapterId: o capítulo vem do slide (`menu.s2` → `menu`)
    const noChapter = moved(story, { slotId: '2', slideId: 'menu.s2' });
    delete noChapter.chapterId;
    await storage.write(noChapter);
    const saves = gameSaves(storage, current);
    expect(storage.hasSave?.()).toBe(true);
    expect(saves.hasSave()).toBe(false);
    expect(await saves.latest()).toBeNull();
  });

  it('saveable: true no launcher grava (como antes)', async () => {
    const g = await game({ saveable: true });
    await click(g, 'menu.s1/ir', 'menu.s2');
    expect(g.game.saveBlock?.()).toBeNull();
    await click(g, 'menu.s2/quick');
    expect((await g.storage.read('quick'))?.slideId).toBe('menu.s2');
    expect(g.events.some((e) => e.type === 'saveRefused')).toBe(false);
  });

  it('sem titleSlide: a tela launcher grava e o latest é o de sempre', async () => {
    const g = await game({ title: false });
    expect(g.game.saveBlock?.()).toBeNull();
    await click(g, 'menu.s1/ir', 'menu.s2');
    await click(g, 'menu.s2/quick');
    expect((await g.storage.read('quick'))?.slideId).toBe('menu.s2');
    const saves = gameSaves(g.storage, current);
    expect((await saves.latest())?.slideId).toBe('menu.s2');
    expect(saves.hasSave()).toBe(true);
  });
});

/** Os saves de um jogo, sobre `storage` (o mesmo `GameSaves` do jogo; sem jogo andando). */
function gameSaves(storage: SaveStore, p: Project): GameSaves {
  return new GameSaves({
    storage,
    project: () => p,
    state: () => null,
    clock: () => new Date(),
    chapterOf: (id) => p.chapters.find((c) => c.id === id),
    log: () => undefined,
    saved: () => undefined,
    dropEntryAutosave: () => undefined,
    openSaveMenu: () => undefined,
  });
}
