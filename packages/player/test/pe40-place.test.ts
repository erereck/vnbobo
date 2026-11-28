// @vitest-environment happy-dom
/**
 * Depois da F8 (PE40) no player (happy-dom, app de verdade — `bootPlayer`), projeto SINTÉTICO (`pe40-fixture.ts`):
 * numa TELA DE MENU (capítulo `launcher` num jogo com título desenhado — `isSaveablePlace` do formato):
 * - F5 não grava: aviso `PLACE_SAVE_TEXT`, nenhum save novo;
 * - o "Gravar rápido" do ≡ e o Salvar da pausa nativa ficam desligados; a tela de saves aberta ali tem os slots
 *   desligados e o aviso;
 * - a ação `save` de um botão (recusada pelo runtime com `saveRefused` `'place'`) avisa o mesmo texto;
 * - na história tudo como antes;
 * - uma gravação rápida ANTIGA que caiu na tela: F9 no título não a abre ("Nenhuma gravação rápida"); o Continuar do
 *   título NATIVO (`latest({ accept })`) vai ao save de história mais velho; o save segue na lista do Carregar.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuildManifest, Project, SaveData } from '@vnbobo/format';
import { PLACE_SAVE_REFUSED_TEXT, type Game, type KeyValueBackend, type SaveStore } from '@vnbobo/runtime';
import {
  continueAccept,
  isSaveRefusalError,
  PLACE_SAVE_TEXT,
  QUICK_SAVED_TEXT,
  REPLAY_SAVE_TEXT,
  saveBlockOf,
  saveRefusalText,
  TITLE_SAVE_TEXT,
} from '../src/saves/wire.ts';
import { TITLE } from './f8-title-fixture.ts';
import { MENU_BUTTONS, MENU_SCREEN, menuSection, withMenuScreen } from './pe40-fixture.ts';
import { boot, defaultFiles, destroyApps, fixtureProject, until, type FakeFiles } from './support/boot.ts';

afterEach(() => {
  destroyApps();
  vi.restoreAllMocks();
});

function menuFiles(designed = true): FakeFiles {
  const files = defaultFiles();
  files['project.json'] = withMenuScreen(fixtureProject(), { designed });
  const m = files['build.json'] as BuildManifest;
  m.sections['menu/m'] = ['chapters/menu/m.0.json'];
  files['chapters/menu/m.0.json'] = menuSection();
  return files;
}

async function saveKeys(backend: KeyValueBackend): Promise<string[]> {
  return (await backend.keys('')).filter((k) => /save/i.test(k) && !/index|profile/i.test(k)).sort();
}

const toastText = (root: HTMLElement): string | null => root.querySelector('.nvp-toast')?.textContent ?? null;
const clearToast = (root: HTMLElement): void => root.querySelector('.nvp-toast')?.remove();
const btn = (root: HTMLElement, id: string): HTMLButtonElement | null =>
  root.querySelector<HTMLButtonElement>(`[data-nv-action="${id}"]`);

function key(root: HTMLElement, k: string): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true });
  root.ownerDocument.body.dispatchEvent(e);
  return e;
}

const storageOf = (app: unknown): SaveStore => (app as { storage: SaveStore }).storage;

/** Um save "antigo" no lugar dado (a partir de um save de verdade), com o horário dado. */
function moved(s: SaveData, slot: string, slideId: string, chapterId: string, timestamp: string): SaveData {
  return { ...s, slotId: slot, slideId, chapterId, timestamp } as SaveData;
}

describe('PE40 — regras puras do player', () => {
  const project = withMenuScreen(fixtureProject());
  const g = (id: string | null, extra: Partial<Game> = {}): Game =>
    ({ slide: id === null ? null : { id }, ...extra }) as unknown as Game;

  it('saveBlockOf: runtime primeiro; sem ele, replay > title > place (o lugar pelo slide)', () => {
    expect(saveBlockOf(project, g(TITLE))).toBe('title');
    expect(saveBlockOf(project, g(MENU_SCREEN))).toBe('place');
    expect(saveBlockOf(project, g('demo.s256'))).toBeNull();
    expect(saveBlockOf(project, g(null))).toBeNull();
    expect(saveBlockOf(project, g(MENU_SCREEN, { replayState: () => ({ active: true }) } as Partial<Game>))).toBe(
      'replay',
    );
    // o runtime decide quando sabe (aqui, diz que grava)
    expect(saveBlockOf(project, g(MENU_SCREEN, { saveBlock: () => null }))).toBeNull();
    expect(saveBlockOf(project, g('demo.s256', { saveBlock: () => 'place' }))).toBe('place');
    // projeto sem titleSlide (importado): o launcher grava, como antes
    const plain = fixtureProject();
    plain.chapters.unshift({ ...(project.chapters[0] as Project['chapters'][number]) });
    expect(saveBlockOf(plain, g(MENU_SCREEN))).toBeNull();
    // saveable:false escrito vale sem titleSlide
    expect(saveBlockOf(withMenuScreen(fixtureProject(), { designed: false }), g(MENU_SCREEN))).toBe('place');
  });

  it('textos e o filtro do Continuar', () => {
    expect(PLACE_SAVE_TEXT).toBe(PLACE_SAVE_REFUSED_TEXT);
    expect(saveRefusalText('place')).toBe(PLACE_SAVE_TEXT);
    expect(saveRefusalText('title')).toBe(TITLE_SAVE_TEXT);
    expect(saveRefusalText('replay')).toBe(REPLAY_SAVE_TEXT);
    const accept = continueAccept(project);
    expect(accept({ slideId: MENU_SCREEN, chapterId: 'menu' })).toBe(false);
    expect(accept({ slideId: MENU_SCREEN })).toBe(false);
    expect(accept({ slideId: TITLE })).toBe(false);
    expect(accept({ slideId: 'demo.s256', chapterId: 'demo' })).toBe(true);
    const e = new Error(PLACE_SAVE_TEXT);
    e.name = 'PlaceSaveRefusedError';
    expect(isSaveRefusalError(e)).toBe(true);
    expect(isSaveRefusalError(new Error('x'))).toBe(false);
  });
});

describe('PE40 — a tela de menu não grava (app no happy-dom)', () => {
  it('F5, ≡, pausa nativa, tela de saves e a ação save na tela de menu; na história como antes', async () => {
    const { app, root, backend } = await boot('', { files: menuFiles(), tap: false });
    await app.hooks.tapToPlay?.();
    await until(() => app.hooks.slide() === TITLE);
    const game = app.hooks.game?.() as Game;
    await game.goto(MENU_SCREEN);
    await until(() => app.hooks.slide() === MENU_SCREEN);
    await new Promise((r) => setTimeout(r, 30));
    const before = await saveKeys(backend);
    // F5: aviso e nada gravado
    clearToast(root);
    const f5 = key(root, 'F5');
    expect(f5.defaultPrevented).toBe(true);
    await until(() => toastText(root) === PLACE_SAVE_TEXT);
    // o ≡: "Gravar rápido" desligado
    await until(() => btn(root, 'quick-menu') !== null);
    btn(root, 'quick-menu')?.click();
    await until(() => btn(root, 'quick-save') !== null);
    expect(btn(root, 'quick-save')?.disabled).toBe(true);
    btn(root, 'quick-menu')?.click();
    // a ação save de um botão da tela (o runtime recusa — com o evento 'place' — ou, runtime de antes, grava)
    if (typeof game.saveBlock === 'function') {
      expect(game.saveBlock()).toBe('place');
      clearToast(root);
      game.input({ type: 'click', object: MENU_BUTTONS.save, t: 0 });
      await until(() => toastText(root) === PLACE_SAVE_TEXT);
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(await saveKeys(backend)).toEqual(before);
    // a pausa nativa: Salvar desligado
    game.pause();
    await until(() => btn(root, 'save') !== null);
    expect(btn(root, 'save')?.disabled).toBe(true);
    // o motivo, ligado ao botão (plantão): nota com aria-describedby
    expect(btn(root, 'save')?.getAttribute('aria-describedby')).toBe('pause-save-note');
    expect(root.querySelector('#pause-save-note')?.textContent).toBe(PLACE_SAVE_TEXT + '.');
    // a tela de saves aberta ali (ex.: `menu: 'save'`): slots desligados, com o aviso
    await (app as unknown as { showSlots(m: 'save', b: () => void): Promise<void> }).showSlots('save', () => undefined);
    await until(() => btn(root, 'slot-1') !== null);
    expect(btn(root, 'slot-1')?.disabled).toBe(true);
    expect(root.querySelector('.nvp-slots')?.textContent).toContain(PLACE_SAVE_TEXT);
    btn(root, 'back')?.click();
    game.resume();
    await until(() => !game.paused);
    expect(await saveKeys(backend)).toEqual(before);
    // a história: tudo como antes
    await game.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    clearToast(root);
    key(root, 'F5');
    await until(() => toastText(root) === QUICK_SAVED_TEXT);
    btn(root, 'quick-menu')?.click();
    await until(() => btn(root, 'quick-save') !== null);
    expect(btn(root, 'quick-save')?.disabled).toBe(false);
    btn(root, 'quick-menu')?.click();
    game.pause();
    await until(() => btn(root, 'save') !== null);
    expect(btn(root, 'save')?.disabled).toBe(false);
    expect(root.querySelector('#pause-save-note')).toBeNull();
    game.resume();
    expect((await saveKeys(backend)).length).toBe(before.length + 1);
  });

  it('quick antigo na tela de menu: F9 no título não a abre; a lista do Carregar ainda a mostra', async () => {
    const { app, root } = await boot('', { files: menuFiles(), tap: false });
    await app.hooks.tapToPlay?.();
    await until(() => app.hooks.slide() === TITLE);
    const game = app.hooks.game?.() as Game;
    await game.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    const story = await game.save('1');
    const storage = storageOf(app);
    // o quick ANTIGO (de antes do conserto) caiu na tela de menu, e é o mais novo de todos
    await storage.write(moved(story, 'quick', MENU_SCREEN, 'menu', '2099-01-01T00:00:00.000Z'));
    await game.goto(TITLE);
    await until(() => app.hooks.slide() === TITLE);
    clearToast(root);
    const f9 = key(root, 'F9');
    expect(f9.defaultPrevented).toBe(true);
    await until(() => toastText(root) === 'Nenhuma gravação rápida');
    await new Promise((r) => setTimeout(r, 30));
    expect(app.hooks.slide()).toBe(TITLE);
    // o ≡ da história: "Carregar rápido" desligado (não há gravação rápida que valha)
    await game.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    await until(() => btn(root, 'quick-menu') !== null);
    btn(root, 'quick-menu')?.click();
    await until(() => btn(root, 'quick-load') !== null);
    expect(btn(root, 'quick-load')?.disabled).toBe(true);
    btn(root, 'quick-menu')?.click();
    // o Continuar ignora; a lista do Carregar ainda tem o slot (carrega por escolha explícita)
    expect(
      (await storage.latest({ accept: continueAccept((app as unknown as { project: Project }).project) }))?.slideId,
    ).toBe('demo.s256');
    await (app as unknown as { showSlots(m: 'load', b: () => void): Promise<void> }).showSlots('load', () => undefined);
    await until(() => btn(root, 'slot-quick') !== null);
    expect(btn(root, 'slot-quick')?.disabled).toBe(false);
  });

  it('título NATIVO (sem titleSlide, launcher com saveable:false): o Continuar vai à história', async () => {
    const { app, root } = await boot('', { files: menuFiles(false) });
    await until(() => app.hooks.screen?.() === 'title');
    const game = app.hooks.game?.() as Game;
    await app.hooks.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    const story = await game.save('1');
    await storageOf(app).write(moved(story, 'quick', MENU_SCREEN, 'menu', '2099-01-01T00:00:00.000Z'));
    await (app as unknown as { showTitle(): Promise<void> }).showTitle();
    await until(() => btn(root, 'continue') !== null);
    expect(btn(root, 'continue')?.textContent).toBe(
      `Continuar — ${(app as unknown as { saveLabel(s: SaveData): string }).saveLabel(story)}`,
    );
    btn(root, 'continue')?.click();
    await until(() => app.hooks.slide() === 'demo.s256');
  });
});
