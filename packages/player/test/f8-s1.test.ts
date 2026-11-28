// @vitest-environment happy-dom
/**
 * F8 (S1) — a extração mecânica do player: os módulos novos (`title/`, `saves/`, `settings/`, `chapters/`) não alcançam
 * o boot do app; `PlayerScreens` mantém a API; o CSS de cada tela mora no módulo e vem DEPOIS da base; e os ganchos
 * `onMenu` (F8.04) e `host.capabilities` (F8.04, F8.10) ligados — vazios (nada muda). Projeto: a fixture `minimal`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { menuEffect } from '../../runtime/src/core/menu.ts';
import { PlayerScreens } from '../src/screens.ts';
import { onMenu } from '../src/title/menus.ts';
import type { SectionFile } from '@vnbobo/format';
import { boot, defaultFiles, destroyApps, until } from './support/boot.ts';

vi.mock('../src/title/menus.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/title/menus.ts')>();
  return { ...real, onMenu: vi.fn(real.onMenu) };
});
vi.mock('../../runtime/src/core/menu.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../runtime/src/core/menu.ts')>();
  return { ...real, menuEffect: vi.fn(real.menuEffect) };
});

const SRC = resolve(import.meta.dirname, '..', 'src');

beforeEach(() => vi.clearAllMocks());
afterEach(() => destroyApps());

/** Os módulos do player que `file` alcança (imports relativos, em profundidade, COM subpastas). */
function reach(file: string, seen = new Set<string>()): Set<string> {
  const abs = resolve(SRC, file);
  const key = relative(SRC, abs).split('\\').join('/');
  if (seen.has(key)) return seen;
  seen.add(key);
  const text = readFileSync(abs, 'utf8');
  for (const m of text.matchAll(/from '(\.{1,2}\/[\w./-]+\.ts)'/g)) {
    const next = resolve(dirname(abs), m[1] as string);
    if (next.startsWith(SRC)) reach(relative(SRC, next), seen);
  }
  return seen;
}

describe('módulos extraídos', () => {
  it('nenhum alcança o boot do app (app/index/main) — nem pelas subpastas; screens.ts alcança os de saves e configurações', () => {
    const mods = [
      'screens.ts',
      'title/title.ts',
      'title/menus.ts',
      'chapters/chapters.ts',
      'saves/slots.ts',
      'saves/code.ts',
      'saves/file.ts',
      'saves/import.ts',
      'settings/index.ts',
      'settings/controls.ts',
      'settings/options.ts',
      'settings/display.ts',
      'settings/audio.ts',
    ];
    for (const m of mods) {
      const r = reach(m);
      expect([m, r.has('app.ts') || r.has('index.ts') || r.has('main.ts')]).toEqual([m, false]);
    }
    const fromScreens = reach('screens.ts');
    for (const m of mods.filter((x) => x.startsWith('saves/') || x.startsWith('settings/')))
      expect(fromScreens.has(m)).toBe(true);
  });

  it('PlayerScreens com a MESMA API (a prévia do editor e os testes usam)', () => {
    for (const name of [
      'nativePause',
      'slots',
      'loadSlot',
      'saveCode',
      'pasteCode',
      'pickSaveFile',
      'importFile',
      'importSave',
      'range',
      'select',
      'speedSelect',
      'settings',
      'vnSettings',
      'challenge',
      'gameOver',
    ])
      expect(typeof (PlayerScreens.prototype as unknown as Record<string, unknown>)[name]).toBe('function');
  });
});

describe('CSS de cada módulo', () => {
  const css = (f: string): string => readFileSync(resolve(SRC, f), 'utf8');
  const FILES = [
    'title/title.css',
    'saves/saves.css',
    'settings/settings.css',
    'chapters/chapters.css',
    'quickmenu.css',
  ];

  it('o main.ts importa a base e DEPOIS o CSS de cada módulo (as regras deles vêm depois das da base, como antes)', () => {
    const main = css('main.ts');
    const at = (f: string): number => main.indexOf(`import './${f}';`);
    expect(at('style.css')).toBeGreaterThan(-1);
    let last = at('style.css');
    for (const f of FILES) {
      expect(existsSync(resolve(SRC, f))).toBe(true);
      expect(at(f)).toBeGreaterThan(last);
      last = at(f);
    }
  });

  it('cada regra movida mora num lugar só (nenhuma ficou duplicada na base)', () => {
    const base = css('style.css');
    const moved = [
      ['title/title.css', ['.nvp-update {', '.nvp-offline-stale {']],
      ['saves/saves.css', ['.nvp-slots {', '.nvp-slot {', '.nvp-code {', '.nvp-error {']],
      ['settings/settings.css', ['.nvp-range {', '.nvp-toggle input {', '.nvp-help {']],
      ['chapters/chapters.css', ['.nvp-chapter.nvp-locked {', '.nvp-chapter-main,', '.nvp-offline-status {']],
      ['quickmenu.css', ['.nvp-quickbtn {', '.nvp-quickmenu {', '.nvp-quickmenu > .nvp-btn.nvp-primary {']],
    ] as const;
    for (const [file, rules] of moved)
      for (const r of rules) {
        expect([file, r, css(file).includes(`\n${r}`)]).toEqual([file, r, true]);
        expect([r, base.includes(`\n${r}`)]).toEqual([r, false]);
      }
  });
});

describe('ganchos onMenu e host.capabilities', () => {
  /** A fixture com um botão de MENU (`{ do: 'menu', menu: 'settings' }`) no 1º slide. */
  function filesWithMenuButton(): ReturnType<typeof defaultFiles> {
    const files = defaultFiles();
    const sec = files['chapters/demo/main.0.json'] as SectionFile;
    const first = sec.slides[0];
    const model = first?.objects.find((o) => o.id === 'demo.s256/3');
    if (!first || !model) throw new Error('fixture mudou');
    const b = JSON.parse(JSON.stringify(model)) as typeof model;
    b.id = 'demo.s256/9';
    b.on = { click: [{ do: 'menu', menu: 'settings' }] };
    first.objects.push(b);
    return files;
  }

  it('o menu pedido pelo jogo chega ao `onMenu` (title/menus.ts) com o que o hospedeiro sabe fazer; o jogo recebe o MESMO hospedeiro', async () => {
    const quit = vi.fn();
    const host = { capabilities: { quit } };
    const { app, root } = await boot('', { deps: { host }, files: filesWithMenuButton() });
    (root.querySelector('[data-nv-action="new-game"]') as HTMLButtonElement).click();
    await until(() => app.hooks.slide() === 'demo.s256');
    // a pausa do ❚❚ sai como menu `pause` (o jogo emite): o gancho recebe as capacidades
    app.hooks.game?.()?.pause();
    await until(() => !!root.querySelector('.nvp-pause-screen'));
    expect(vi.mocked(onMenu).mock.calls.find((c) => c[1] === 'pause')?.[0].capabilities).toBe(host.capabilities);
    (root.querySelector('[data-nv-action="resume"]') as HTMLButtonElement).click();
    await until(() => !root.querySelector('.nvp-pause-screen') && app.hooks.game?.()?.paused === false);
    // o menu pedido por AÇÃO passa pelo efeito do núcleo com as capacidades que o player deu ao jogo
    app.hooks.game?.()?.input({ type: 'click', object: 'demo.s256/9', t: 0 });
    await until(() => !!root.querySelector('.nvp-settings-screen'));
    expect(vi.mocked(menuEffect).mock.calls.find((c) => c[0] === 'settings')?.[1]).toBe(host.capabilities);
    expect(vi.mocked(onMenu).mock.calls.find((c) => c[1] === 'settings')?.[0].capabilities).toBe(host.capabilities);
    expect(quit).not.toHaveBeenCalled();
  });

  it('sem `host`: nenhuma capacidade (o site) — no player e no jogo', async () => {
    const { app, root } = await boot('', { files: filesWithMenuButton() });
    (root.querySelector('[data-nv-action="new-game"]') as HTMLButtonElement).click();
    await until(() => app.hooks.slide() === 'demo.s256');
    app.hooks.game?.()?.input({ type: 'click', object: 'demo.s256/9', t: 0 });
    await until(() => !!root.querySelector('.nvp-settings-screen'));
    expect(vi.mocked(onMenu).mock.calls.find((c) => c[1] === 'settings')?.[0].capabilities).toEqual({});
    expect(vi.mocked(menuEffect).mock.calls.find((c) => c[0] === 'settings')?.[1]).toEqual({});
  });
});
