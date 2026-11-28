// @vitest-environment happy-dom
/**
 * Depois da F8 (PE36) no player (happy-dom, app de verdade — `bootPlayer`), projeto SINTÉTICO (`f8-title-fixture.ts`
 * + um botão "Gravar" no título): com o jogo NO título desenhado (`Project.titleSlide`):
 * - nada de ❚❚ (`pause`) nem ≡ (`quick-menu`) visíveis; Esc não pausa;
 * - F5 (gravação rápida), `Game.save` (o Salvar das telas) e a ação `save` de um botão NÃO gravam — aviso
 *   "No título não há o que gravar";
 * - num slide de história, ❚❚ e ≡ como antes, e a gravação também; projeto sem `titleSlide`: igual a antes.
 * Mais: o aviso "Gravação rápida feita" também para a gravação no slot `quick` que não veio do F5/≡ (PE31).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuildManifest, Project, SceneObject, SectionFile } from '@vnbobo/format';
import type { Game, KeyValueBackend } from '@vnbobo/runtime';
import { TITLE_SAVE_REFUSED_TEXT, TitleSaveRefusedError } from '../../runtime/src/dom/saves.ts';
import { gameConfirm } from '../src/confirm.ts';
import { QUICK_SAVED_TEXT, TITLE_SAVE_TEXT, onTitleSlide } from '../src/saves/wire.ts';
import { TITLE, titleSection, withDesignedTitle } from './f8-title-fixture.ts';
import { boot, defaultFiles, destroyApps, fixtureProject, until, type FakeFiles } from './support/boot.ts';

afterEach(() => {
  destroyApps();
  vi.restoreAllMocks();
});

/** O botão sintético "Gravar" do título (a ação `save` com slot). */
const SAVE_BTN = 'menu.s1/9';

function designedFiles(): FakeFiles {
  const files = defaultFiles();
  files['project.json'] = withDesignedTitle(fixtureProject());
  const m = files['build.json'] as BuildManifest;
  m.sections['menu/m'] = ['chapters/menu/m.0.json'];
  const section: SectionFile = titleSection();
  const slide = section.slides[0];
  if (!slide) throw new Error('sem slide de título');
  slide.objects.push({
    id: SAVE_BTN,
    name: 'Gravar',
    kind: 'shape',
    x: 700,
    y: 30,
    w: 200,
    h: 72,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#2E4A7A' },
    on: { click: [{ do: 'save', slot: '2' }] },
    ui: true,
  } as SceneObject);
  files['chapters/menu/m.0.json'] = section;
  return files;
}

/** Botões do player VISÍVEIS (no DOM e sem `hidden`) com estes `data-nv-action`. */
function visibleActions(root: HTMLElement, ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    for (const el of root.querySelectorAll<HTMLElement>(`[data-nv-action="${id}"]`)) {
      if (!el.hidden && !el.closest('[hidden]')) out.push(id);
    }
  }
  return out;
}

async function saveKeys(backend: KeyValueBackend): Promise<string[]> {
  return (await backend.keys('')).filter((k) => /save/i.test(k) && !/index|profile/i.test(k)).sort();
}

const toastText = (root: HTMLElement): string | null => root.querySelector('.nvp-toast')?.textContent ?? null;
const FLOATING = ['pause', 'quick-menu'] as const;

function key(root: HTMLElement, k: string, code = k): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, code, bubbles: true, cancelable: true });
  root.ownerDocument.body.dispatchEvent(e);
  return e;
}

describe('PE36 — o título desenhado não tem ❚❚ nem ≡ e não grava', () => {
  it('o texto do aviso é o mesmo no runtime e no player', () => {
    expect(TITLE_SAVE_TEXT).toBe(TITLE_SAVE_REFUSED_TEXT);
    expect(onTitleSlide({}, { slide: null } as unknown as Game)).toBe(false);
    expect(onTitleSlide({ titleSlide: 'a' }, null)).toBe(false);
  });

  it('no título: 0 botões flutuantes, Esc sem pausa, F5/Salvar/ação save sem slot; na história: como antes', async () => {
    const { app, root, backend } = await boot('', { files: designedFiles(), tap: false });
    await app.hooks.tapToPlay?.();
    await until(() => app.hooks.slide() === TITLE);
    const game = app.hooks.game?.() as Game;
    await new Promise((r) => setTimeout(r, 30));
    // antes: 2 (❚❚ e ≡) — agora nenhum
    expect(visibleActions(root, FLOATING)).toEqual([]);
    // Esc: o título não pausa
    key(root, 'Escape');
    await new Promise((r) => setTimeout(r, 40));
    expect(game.paused).toBe(false);
    const before = await saveKeys(backend);
    // F5 (gravação rápida)
    const f5 = key(root, 'F5');
    expect(f5.defaultPrevented).toBe(true);
    await until(() => toastText(root) === TITLE_SAVE_TEXT);
    // o Salvar das telas (Game.save)
    await expect(game.save('1')).rejects.toBeInstanceOf(TitleSaveRefusedError);
    // a ação `save` de um botão do título
    root.querySelector('.nvp-toast')?.remove();
    game.input({ type: 'click', object: SAVE_BTN, t: 0 });
    await until(() => toastText(root) === TITLE_SAVE_TEXT);
    await new Promise((r) => setTimeout(r, 30));
    expect(await saveKeys(backend)).toEqual(before);
    // a história: ❚❚ e ≡ voltam, e a gravação (rápida e manual) grava
    await game.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    await until(() => visibleActions(root, FLOATING).length === 2);
    expect(visibleActions(root, FLOATING).sort()).toEqual(['pause', 'quick-menu']);
    root.querySelector('.nvp-toast')?.remove();
    key(root, 'F5');
    await until(() => toastText(root) === QUICK_SAVED_TEXT);
    const s = await game.save('1');
    expect(s.slideId).toBe('demo.s256');
    const after = await saveKeys(backend);
    expect(after.length).toBeGreaterThanOrEqual(before.length + 2);
    // de volta ao título (por um goto): os flutuantes somem de novo
    await game.goto(TITLE);
    await until(() => app.hooks.slide() === TITLE);
    await until(() => visibleActions(root, FLOATING).length === 0);
  });

  it('correção final: Voltar do Android, aba escondida e Salvar das telas no título — sem pausa e sem pergunta', async () => {
    const { app, root, backend } = await boot('', { files: designedFiles(), tap: false });
    await app.hooks.tapToPlay?.();
    await until(() => app.hooks.slide() === TITLE);
    const game = app.hooks.game?.() as Game;
    await new Promise((r) => setTimeout(r, 30));
    const before = await saveKeys(backend);
    // o Voltar do Android (popstate) no título: a regra da raiz (aviso), nada de pausa nativa
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await new Promise((r) => setTimeout(r, 30));
    expect(game.paused).toBe(false);
    expect(toastText(root)).toBe('Aperte Voltar de novo para sair');
    // a aba/o app escondido: o título não pausa (ao voltar, nada de pausa por cima)
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 30));
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    expect(game.paused).toBe(false);
    // o Salvar das telas aberto no título: o aviso direto, sem a lista nem o "Substituir?"
    root.querySelector('.nvp-toast')?.remove();
    let back = 0;
    await (app as unknown as { showSlots(m: 'save', b: () => void): Promise<void> }).showSlots('save', () => back++);
    expect(back).toBe(1);
    expect(toastText(root)).toBe(TITLE_SAVE_TEXT);
    expect(root.querySelector('[data-nv-action="slot-1"]')).toBeNull();
    expect(root.querySelector('[role="alertdialog"]')).toBeNull();
    expect(await saveKeys(backend)).toEqual(before);
    // na história, o Voltar abre a pausa como antes
    await game.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await until(() => game.paused);
  });

  it('correção final (PE31): Voltar com a confirmação aberta na pausa = Não — a pausa continua aberta', async () => {
    const { app, root } = await boot('', { files: designedFiles(), tap: false });
    await app.hooks.tapToPlay?.();
    await until(() => app.hooks.slide() === TITLE);
    const game = app.hooks.game?.() as Game;
    await game.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    game.pause();
    await until(() => game.paused);
    const ui = (app as unknown as { ui: import('../src/ui.ts').UiLayer }).ui;
    const answer = gameConfirm(ui, { kind: 'title' }, undefined);
    expect(root.querySelector('.nvp-game-confirm')).not.toBeNull();
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    expect(await answer).toBe(false);
    await new Promise((r) => setTimeout(r, 30));
    expect(root.querySelector('.nvp-game-confirm')).toBeNull();
    expect(game.paused).toBe(true);
    expect(app.hooks.slide()).toBe('demo.s256');
  });

  it('a gravação no slot quick que não veio do F5/≡ (a ação de um botão) avisa "Gravação rápida feita"', async () => {
    const { app, root } = await boot('', { files: designedFiles(), tap: false });
    await app.hooks.tapToPlay?.();
    await until(() => app.hooks.slide() === TITLE);
    const game = app.hooks.game?.() as Game;
    await game.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    root.querySelector('.nvp-toast')?.remove();
    await game.save('1');
    expect(toastText(root)).toBe('Jogo salvo');
    await game.save('quick');
    expect(toastText(root)).toBe(QUICK_SAVED_TEXT);
  });

  it('sem titleSlide: igual a antes (❚❚ e ≡ no slide de história; a gravação grava)', async () => {
    const files = defaultFiles();
    const p = files['project.json'] as Project;
    expect(p.titleSlide).toBeUndefined();
    const { app, root } = await boot('', { files });
    await until(() => app.hooks.screen?.() === 'title');
    const game = app.hooks.game?.() as Game;
    await app.hooks.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    await until(() => visibleActions(root, FLOATING).length === 2);
    const s = await game.save('1');
    expect(s.slideId).toBe('demo.s256');
  });
});
