// @vitest-environment happy-dom
/**
 * F8.04 no player (happy-dom) — título desenhado e saída (F8_DESENHO §5.1). Projeto SINTÉTICO
 * (`f8-title-fixture.ts`).
 *
 * App de verdade (`bootPlayer`):
 * - com `titleSlide`, o título nativo NUNCA monta (observador desde antes do "Toque para jogar"): abertura, "Sair para o
 *   título" da pausa e o fim do capítulo (`endShow` sem `returnTo`, jogo sem `import`) caem no título desenhado;
 * - Continuar desabilitado sem save; gravar e voltar ao título o habilita sem recarregar;
 * - Esc no título desenhado não abre nada; Tab/Shift+Tab andam pelas escolhas (o Enter ativa);
 * - `titleSlide` que não existe = o nativo; projeto sem `titleSlide` = o nativo de antes (sem "Sair" no site).
 *
 * `onMenu`/`showTitle` com um hospedeiro FALSO (os ganchos que o plantão liga no `app.ts` montados aqui):
 * - `quit` chama `capabilities.quit`; sem a capacidade só retoma; o que falha avisa e retoma;
 * - `backlog` abre o Histórico com as falas (`backlogEntries`) e, ao fechar, retoma o MESMO slide;
 * - Carregar aberto do título desenhado: apagar o último save refaz o título ao voltar (o Continuar desabilita).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuildManifest, Project, SaveData } from '@vnbobo/format';
import type { Game, SaveStore } from '@vnbobo/runtime';
import { onMenu, QUIT_FAILED_TEXT, type MenusHost } from '../src/title/menus.ts';
import { QUIT_LABEL, showTitle, titleSlideOf, type TitleHost } from '../src/title/title.ts';
import { UiLayer } from '../src/ui.ts';
import type { BacklogEntry } from '../src/vnreader.ts';
import { TITLE, TITLE_BUTTONS, titleSection, withDesignedTitle } from './f8-title-fixture.ts';
import { boot, click, defaultFiles, destroyApps, fixtureProject, until, type FakeFiles } from './support/boot.ts';

afterEach(() => {
  destroyApps();
  vi.restoreAllMocks();
});

function designedFiles(edit: (p: Project) => void = () => undefined): FakeFiles {
  const files = defaultFiles();
  const p = withDesignedTitle(fixtureProject());
  edit(p);
  files['project.json'] = p;
  const m = files['build.json'] as BuildManifest;
  m.sections['menu/m'] = ['chapters/menu/m.0.json'];
  files['chapters/menu/m.0.json'] = titleSection();
  return files;
}

const disabled = (game: Game | null, id: string): string | null | undefined =>
  game?.view?.get(id)?.el.getAttribute('aria-disabled');
const selectedId = (game: Game | null): string | null => {
  for (const id of Object.values(TITLE_BUTTONS)) if (game?.view?.get(id)?.el.dataset['nvSelected'] === '1') return id;
  return null;
};

function key(root: HTMLElement, k: string, shift = false): KeyboardEvent {
  const e = new KeyboardEvent('keydown', {
    key: k,
    code: k === 'Escape' ? 'Escape' : k,
    shiftKey: shift,
    bubbles: true,
    cancelable: true,
  });
  root.ownerDocument.body.dispatchEvent(e);
  return e;
}

describe('F8.04 — título desenhado no app', () => {
  it('o nativo NUNCA monta; Continuar desabilitado sem save; save + voltar ao título o habilita; Esc não faz nada', async () => {
    const { app, root } = await boot('', { files: designedFiles(), tap: false });
    const native: string[] = [];
    const mo = new MutationObserver(() => {
      if (root.querySelector('.nvp-title-menu-screen, .nvp-title')) native.push(app.hooks.screen?.() ?? '?');
    });
    mo.observe(root, { childList: true, subtree: true });
    await app.hooks.tapToPlay?.();
    await until(() => app.hooks.slide() === TITLE);
    const game = app.hooks.game?.() ?? null;
    expect(disabled(game, TITLE_BUTTONS.cont)).toBe('true');
    expect(selectedId(game)).toBe(TITLE_BUTTONS.newGame);
    // Esc: nenhuma pausa abre, o título continua
    const esc = key(root, 'Escape');
    expect(esc.defaultPrevented).toBe(true);
    await new Promise((r) => setTimeout(r, 60));
    expect(game?.paused).toBe(false);
    expect(root.querySelector('.nvp-pause-screen')).toBeNull();
    expect(app.hooks.slide()).toBe(TITLE);
    // Tab / Shift+Tab andam pelas escolhas (sem nunca o Continuar desabilitado)
    const seen = new Set<string | null>();
    for (let i = 0; i < 5; i++) {
      key(root, 'Tab');
      await until(() => selectedId(game) !== null);
      await new Promise((r) => setTimeout(r, 40));
      seen.add(selectedId(game));
    }
    key(root, 'Tab', true);
    await new Promise((r) => setTimeout(r, 40));
    seen.add(selectedId(game));
    expect(seen.has(TITLE_BUTTONS.cont)).toBe(false);
    // no site (sem `capabilities.quit`) o "Sair" desenhado nem monta (pedido 1 da F8.04, ligado pelo plantão)
    expect(game?.view?.get(TITLE_BUTTONS.quit)).toBeFalsy();
    expect([...seen].sort()).toEqual([TITLE_BUTTONS.newGame, TITLE_BUTTONS.load, TITLE_BUTTONS.backlog].sort());
    // Novo jogo (clique) → a história; gravar; "Sair para o título" da pausa → o título DESENHADO, já habilitado
    game?.input({ type: 'click', object: TITLE_BUTTONS.newGame, t: 0 });
    await until(() => app.hooks.slide() === 'demo.s256');
    await game?.save('1');
    await game?.halt('title');
    await until(() => app.hooks.slide() === TITLE);
    expect(disabled(game, TITLE_BUTTONS.cont)).toBeNull();
    expect(selectedId(game)).toBe(TITLE_BUTTONS.cont);
    // Continuar → o save; o fim do capítulo de história (sem returnTo, jogo sem import) cai no título desenhado
    game?.input({ type: 'click', object: TITLE_BUTTONS.cont, t: 0 });
    await until(() => app.hooks.slide() === 'demo.s256');
    expect(game?.state.chapterId).toBe('demo');
    // (o `request` rejeita: nenhum slide entra no jogo — ele sai para o título, e o app mostra o desenhado)
    await game?.request({ kind: 'endShow' } as never).catch(() => undefined);
    await until(() => app.hooks.slide() === TITLE);
    mo.disconnect();
    expect(native).toEqual([]);
    expect(app.hooks.screen?.()).toBe('game');
  });

  it('Carregar aberto do título: apagar o último save e voltar refaz o título (Continuar desabilita, sem recarregar)', async () => {
    const { app, root } = await boot('', { files: designedFiles() });
    await until(() => app.hooks.slide() === TITLE);
    const game = app.hooks.game?.() ?? null;
    // depois da F8 (PE36): no título desenhado nada é gravado — o save vem de um slide de história
    await game?.goto('demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    await game?.save('1');
    // o título refeito pelo caminho de sempre (o "Sair para o título") habilita
    await game?.halt('title');
    await until(() => app.hooks.slide() === TITLE && disabled(game, TITLE_BUTTONS.cont) === null);
    game?.input({ type: 'click', object: TITLE_BUTTONS.load, t: 0 });
    await until(() => root.querySelector('[data-nv-action="delete-1"]') !== null);
    click(root, 'delete-1');
    await until(() => root.querySelector('[data-nv-action="confirm-ok"]') !== null);
    click(root, 'confirm-ok');
    await until(() => root.querySelector('[data-nv-action="delete-1"]') === null);
    const back = root.querySelector<HTMLButtonElement>('[data-nv-action="back"]');
    expect(back).not.toBeNull();
    back?.click();
    await until(() => app.hooks.slide() === TITLE && !game?.paused && disabled(game, TITLE_BUTTONS.cont) === 'true');
    expect(root.querySelector('.nvp-title-menu-screen')).toBeNull();
  });

  it('titleSlide que não existe = o título nativo; sem titleSlide = o nativo de antes, sem "Sair" no site', async () => {
    const broken = await boot('', { files: designedFiles((p) => (p.titleSlide = 'menu.s99')) });
    await until(() => broken.app.hooks.screen?.() === 'title');
    expect(broken.root.querySelector('.nvp-title-menu-screen')).not.toBeNull();
    const plain = await boot('');
    await until(() => plain.app.hooks.screen?.() === 'title');
    expect(plain.root.querySelector('[data-nv-action="exit-game"]')).toBeNull();
    expect(plain.root.querySelector('[data-nv-action="new-game"]')).not.toBeNull();
    expect(titleSlideOf(withDesignedTitle(fixtureProject()))).toBe(TITLE);
    expect(titleSlideOf(fixtureProject())).toBeNull();
  });

  it('título nativo com o hospedeiro que sabe sair (FALSO): "Sair" aparece e chama capabilities.quit', async () => {
    const quit = vi.fn();
    const { root } = await boot('', { deps: { host: { capabilities: { quit } } } });
    await until(() => root.querySelector('[data-nv-action="exit-game"]') !== null);
    expect(root.querySelector('[data-nv-action="exit-game"]')?.textContent).toBe(QUIT_LABEL);
    click(root, 'exit-game');
    expect(quit).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------------------------
// onMenu com hospedeiro falso
// ---------------------------------------------------------------------------------------------

function fakeMenus(over: Partial<MenusHost> & { slide?: string; hasSave?: () => boolean } = {}) {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const ui = new UiLayer(parent);
  const calls: string[] = [];
  const game = {
    resume: () => calls.push('resume'),
    get slide() {
      return over.slide ? { id: over.slide } : null;
    },
  } as unknown as Game;
  const project = withDesignedTitle(fixtureProject());
  const storage = { hasSave: over.hasSave ?? (() => false) } as unknown as SaveStore;
  let slotsBack: (() => void) | null = null;
  const host: MenusHost = {
    requireGame: () => game,
    pauseOpen: () => false,
    showNativePause: () => calls.push('pause'),
    showSlots: async (mode, onBack) => {
      calls.push(`slots:${mode}`);
      slotsBack = onBack;
    },
    showSettings: () => calls.push('settings'),
    toast: (t) => calls.push(`toast:${t}`),
    toggleDev: () => calls.push('dev'),
    capabilities: {},
    ui: () => ui,
    project: () => project,
    storage: () => storage,
    showTitle: async () => void calls.push('title'),
    note: (level, m) => calls.push(`${level}:${m}`),
    ...over,
  };
  return { host, calls, ui, back: () => slotsBack?.() };
}

describe('F8.04 — menus quit e backlog (hospedeiro falso)', () => {
  it('quit: chama capabilities.quit (o jogo fecha — não retoma)', () => {
    const quit = vi.fn();
    const f = fakeMenus({ capabilities: { quit } });
    onMenu(f.host, 'quit');
    expect(quit).toHaveBeenCalledTimes(1);
    expect(f.calls).not.toContain('resume');
  });

  it('quit sem a capacidade (site): registra e retoma; quit que falha: avisa e retoma', async () => {
    const f = fakeMenus();
    onMenu(f.host, 'quit');
    expect(f.calls).toContain('resume');
    expect(f.calls.some((c) => c.startsWith('warn:'))).toBe(true);
    const g = fakeMenus({ capabilities: { quit: () => Promise.reject(new Error('rota ausente')) } });
    onMenu(g.host, 'quit');
    await new Promise((r) => setTimeout(r, 0));
    expect(g.calls).toContain(`toast:${QUIT_FAILED_TEXT}`);
    expect(g.calls).toContain('resume');
    const h = fakeMenus({
      capabilities: {
        quit: () => {
          throw new Error('x');
        },
      },
    });
    onMenu(h.host, 'quit');
    expect(h.calls).toContain('resume');
  });

  it('backlog: o Histórico abre com as falas (gancho backlogEntries montado aqui) e fechar retoma o MESMO slide', () => {
    const entries = [{ seq: 1, slide: 'demo.s257', name: 'ANA', text: 'Oi.' }] as unknown as BacklogEntry[];
    const f = fakeMenus({ backlogEntries: () => entries, slide: 'demo.s257' });
    onMenu(f.host, 'backlog');
    const screen = f.ui.el.querySelector('.nvp-backlog-screen');
    expect(screen).not.toBeNull();
    expect(screen?.textContent).toContain('Oi.');
    expect(f.calls).not.toContain('resume');
    (f.ui.el.querySelector('[data-nv-action="backlog-close"]') as HTMLButtonElement).click();
    expect(f.calls).toEqual(['resume']);
    expect(f.ui.el.querySelector('.nvp-backlog-screen')).toBeNull();
    // sem o gancho: abre vazio (não quebra)
    const g = fakeMenus();
    onMenu(g.host, 'backlog');
    expect(g.ui.el.querySelector('.nvp-backlog-screen')?.textContent).toContain('Nenhuma fala');
  });

  it('Carregar do título desenhado: índice que mudou → refaz o título; que não mudou → só retoma', () => {
    let any = true;
    const f = fakeMenus({ slide: TITLE, hasSave: () => any });
    onMenu(f.host, 'load');
    any = false;
    f.back();
    expect(f.calls).toEqual(['slots:load', 'title']);
    const g = fakeMenus({ slide: TITLE, hasSave: () => true });
    onMenu(g.host, 'load');
    g.back();
    expect(g.calls).toEqual(['slots:load', 'resume']);
    // fora do título: o de sempre
    const h = fakeMenus({ slide: 'demo.s257', hasSave: () => any });
    onMenu(h.host, 'save');
    any = true;
    h.back();
    expect(h.calls).toEqual(['slots:save', 'resume']);
  });
});

describe('F8.04 — showTitle (hospedeiro falso)', () => {
  it('com titleSlide: começa no slide do título e não desenha a tela nativa', async () => {
    const calls: string[] = [];
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const ui = new UiLayer(parent);
    const host = {
      doc: document,
      ui: () => ui,
      project: () => withDesignedTitle(fixtureProject()),
      storage: () => ({ latest: async () => null as SaveData | null }) as unknown as SaveStore,
      enterTitleScreen: () => calls.push('enterTitle'),
      clearScreens: () => calls.push('clear'),
      startGame: async (from: { slide?: string }) => void calls.push(`start:${from.slide}`),
      capabilities: {},
      requireGame: () => {
        throw new Error('sem jogo');
      },
    } as unknown as TitleHost;
    await showTitle(host);
    expect(calls).toEqual(['clear', `start:${TITLE}`]);
    expect(ui.el.querySelector('.nvp-title-menu-screen')).toBeNull();
  });
});
