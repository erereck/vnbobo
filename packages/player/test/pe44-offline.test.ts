// @vitest-environment happy-dom
/**
 * Depois da F8 — PE44 (trilha BOOT), sem navegador: `warmFirstVisit` (o que a 1ª visita buscou SEM o service worker é
 * buscado de novo por ele: o par, o `fonts.css` e as fontes, os pedidos que ainda estavam no ar) e o aviso "sem
 * conexão" UMA vez por queda (o jogo SINTÉTICO de `support/vn.ts`, com a última parte numa seção que nunca baixou). O
 * Edge de verdade (`?sw=1`, offline pelo CDP): `e2e-pe44-pe45.test.ts`.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Game } from '@vnbobo/runtime';
import type { Project, SectionFile } from '@vnbobo/format';
import {
  OFFLINE_SECTION_TEXT,
  OfflineSectionNotice,
  cssUrls,
  warmFirstVisit,
  type ResourceLike,
  type WarmEnv,
} from '../src/sw-warm.ts';
import { boot, destroyApps, until } from './support/boot.ts';
import { filesFor, synthChapter } from './support/vn.ts';

afterEach(() => destroyApps());

const BASE = 'https://jogo.test/game/';

function fakeEnv(
  files: Record<string, string>,
  entries: ResourceLike[],
): WarmEnv & {
  calls: string[];
  emit(list: ResourceLike[]): void;
  stopped: boolean;
} {
  let cb: ((l: readonly ResourceLike[]) => void) | null = null;
  const env = {
    calls: [] as string[],
    stopped: false,
    fetch: async (url: string) => {
      env.calls.push(url);
      const body = files[url];
      if (body === undefined) throw new TypeError('Failed to fetch');
      return { ok: true, text: async () => body };
    },
    entries: () => entries,
    observe: (f: (l: readonly ResourceLike[]) => void) => {
      cb = f;
      return () => {
        env.stopped = true;
        cb = null;
      };
    },
    setTimeout: (fn: () => void) => {
      env.stop = fn;
      return 0;
    },
    stop: (): void => undefined,
    emit: (list: ResourceLike[]) => cb?.(list),
  };
  return env;
}

describe('PE44 — warmFirstVisit', () => {
  it('busca de novo pelo SW o que veio sem ele (+ o par e as fontes do fonts.css), sem repetir e só de game/', async () => {
    const css = "@font-face{src:url('a.woff2') format('woff2')}@font-face{src:url(\"b.woff2\")}";
    const files: Record<string, string> = {
      [`${BASE}project.json`]: '{}',
      [`${BASE}build.json`]: '{}',
      [`${BASE}fonts/fonts.css`]: css,
      [`${BASE}fonts/a.woff2`]: 'A',
      [`${BASE}fonts/b.woff2`]: 'B',
      [`${BASE}chapters/c/main.0.0123abcd.json`]: '{}',
      [`${BASE}media/x.webp`]: 'X',
      [`${BASE}media/late.webp`]: 'L',
    };
    const env = fakeEnv(files, [
      { name: `${BASE}project.json`, workerStart: 0, startTime: 10 },
      { name: `${BASE}chapters/c/main.0.0123abcd.json`, workerStart: 0, startTime: 10 },
      { name: `${BASE}media/x.webp#frag`, workerStart: 0, startTime: 10 },
      // já passou pelo SW: o runtime caching guardou
      { name: `${BASE}media/sw.webp`, workerStart: 12.5, startTime: 10 },
      // começou DEPOIS de o SW assumir (o "Baixar capítulo" pela Cache API, por exemplo): não se repete
      { name: `${BASE}media/depois.webp`, workerStart: 0, startTime: 60 },
      // fora de game/ (a casca está no precache) e outra origem
      { name: 'https://jogo.test/assets/index.js', workerStart: 0, startTime: 10 },
      { name: 'https://outro.test/game/media/y.webp', workerStart: 0, startTime: 10 },
    ]);
    const r = await warmFirstVisit(env, {
      gameBase: BASE,
      extra: [`${BASE}project.json`, `${BASE}build.json`, `${BASE}fonts/fonts.css`],
      controlledAt: 50,
    });
    expect(r.failed).toEqual([]);
    expect(new Set(env.calls)).toEqual(
      new Set([
        `${BASE}project.json`,
        `${BASE}build.json`,
        `${BASE}fonts/fonts.css`,
        `${BASE}fonts/a.woff2`,
        `${BASE}fonts/b.woff2`,
        `${BASE}chapters/c/main.0.0123abcd.json`,
        `${BASE}media/x.webp`,
      ]),
    );
    expect(env.calls.length).toBe(7);
    // o pedido que ainda estava no ar quando o SW assumiu termina depois (sem SW): entra; o que veio pelo SW, não
    env.emit([
      { name: `${BASE}media/late.webp`, workerStart: 0, startTime: 10 },
      { name: `${BASE}media/x.webp`, workerStart: 0, startTime: 10 },
      { name: `${BASE}media/viaSw.webp`, workerStart: 3, startTime: 10 },
    ]);
    await until(() => env.calls.includes(`${BASE}media/late.webp`));
    expect(env.calls.length).toBe(8);
    // fim da janela: para de observar
    (env as unknown as { stop: () => void }).stop();
    expect(env.stopped).toBe(true);
  });

  it('falha de rede no meio: registrada, o resto continua', async () => {
    const env = fakeEnv({ [`${BASE}build.json`]: '{}' }, [
      { name: `${BASE}media/sumiu.webp`, workerStart: 0, startTime: 10 },
    ]);
    const r = await warmFirstVisit(env, { gameBase: BASE, extra: [`${BASE}build.json`], windowMs: 0 });
    expect(r.failed).toEqual([`${BASE}media/sumiu.webp`]);
    expect(r.urls).toEqual([`${BASE}build.json`, `${BASE}media/sumiu.webp`]);
  });

  it('cssUrls: absolutas contra o CSS, sem data:', () => {
    expect(
      cssUrls('url(x.woff2) url(\'data:font/woff2;base64,AA\') url( "../y.woff2" )', `${BASE}fonts/fonts.css`),
    ).toEqual([`${BASE}fonts/x.woff2`, `${BASE}y.woff2`]);
  });
});

describe('PE44 — aviso "sem conexão" uma vez por queda', () => {
  it('OfflineSectionNotice: 1 aviso por queda; rearma com online ou uma entrada que deu certo; falha sem rede não avisa', () => {
    const n = new OfflineSectionNotice();
    expect([1, 2, 3, 4, 5].map(() => n.failed(true))).toEqual([true, false, false, false, false]);
    n.online();
    expect(n.failed(true)).toBe(true);
    n.entered();
    expect(n.failed(false)).toBe(false);
    expect(n.failed(true)).toBe(true);
  });

  it('no jogo: seção nunca baixada sem rede — 5 toques = 1 aviso; a rede volta → o toque seguinte entra', async () => {
    const s = synthChapter({ lines: 4 });
    const project = s.project as Project;
    const main = s.section as SectionFile;
    // a última fala e o FIM vão para uma seção própria (um pedaço que o jogo ainda não buscou)
    const sec = project.chapters[0]!.sections[0]!;
    const moved = sec.slides.slice(4);
    sec.slides = sec.slides.slice(0, 4);
    project.chapters[0]!.sections.push({ id: 'extra', title: 'Extra', file: 'chapters/cap/extra.json', slides: moved });
    const extra = { ...main, section: 'extra', slides: main.slides.filter((x) => moved.includes(x.id)) } as SectionFile;
    const mainOnly = { ...main, slides: main.slides.filter((x) => !moved.includes(x.id)) } as SectionFile;
    project.player = { ...project.player, preload: { slidesAhead: 0, maxDecodedMB: 150 } };
    const files = filesFor(project, { 'chapters/cap/main.json': mainOnly, 'chapters/cap/extra.json': extra });
    const { app, root, fetch } = await boot('?slide=c.s4', { files, deps: { touch: () => true, modules: [] } });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'c.s4');
    const toasts: string[] = [];
    const mo = new MutationObserver((list) => {
      for (const m of list)
        for (const n of m.addedNodes)
          if (n instanceof HTMLElement && n.classList.contains('nvp-toast')) toasts.push(n.textContent ?? '');
    });
    mo.observe(root, { childList: true, subtree: true });
    fetch.offline = true;
    const tries = (): number => app.hooks.errors().filter((e) => /não carregou/.test(e)).length;
    // completa a fala antes (o 1º toque da fala não avança — DECISOES #8)
    g.tap();
    await new Promise((r) => setTimeout(r, 300));
    for (let i = 0; i < 5; i++) {
      const before = tries();
      g.tap();
      await until(() => tries() > before, 1500).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 200));
    }
    // cada falha aparece nos registros do app e do jogo (2 linhas); nem todo toque tenta de novo (medido: 2 de 5)
    expect(tries()).toBeGreaterThanOrEqual(4);
    expect(app.hooks.slide()).toBe('c.s4');
    expect(toasts.filter((t) => t === OFFLINE_SECTION_TEXT)).toHaveLength(1);
    // a rede volta: o próximo toque entra (nada automático)
    fetch.offline = false;
    window.dispatchEvent(new Event('online'));
    g.tap();
    await until(() => app.hooks.slide() === 'c.s5', 3000);
    expect(toasts.filter((t) => t === OFFLINE_SECTION_TEXT)).toHaveLength(1);
    mo.disconnect();
  }, 30_000);

  it('com rede: uma falha que não é de rede (404) não mostra o aviso', async () => {
    const s = synthChapter({ lines: 4 });
    const project = s.project as Project;
    const main = s.section as SectionFile;
    const sec = project.chapters[0]!.sections[0]!;
    const moved = sec.slides.slice(4);
    sec.slides = sec.slides.slice(0, 4);
    project.chapters[0]!.sections.push({ id: 'extra', title: 'Extra', file: 'chapters/cap/extra.json', slides: moved });
    const extra = { ...main, section: 'extra', slides: main.slides.filter((x) => moved.includes(x.id)) } as SectionFile;
    const mainOnly = { ...main, slides: main.slides.filter((x) => !moved.includes(x.id)) } as SectionFile;
    project.player = { ...project.player, preload: { slidesAhead: 0, maxDecodedMB: 150 } };
    const files = filesFor(project, { 'chapters/cap/main.json': mainOnly, 'chapters/cap/extra.json': extra });
    // o pedaço da seção sumiu do servidor (404): falha que não é de rede
    for (const k of Object.keys(files)) if (k.startsWith('chapters/cap/extra')) delete files[k];
    const { app, root } = await boot('?slide=c.s4', { files, deps: { touch: () => true, modules: [] } });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'c.s4');
    for (let i = 0; i < 3; i++) {
      g.tap();
      await new Promise((r) => setTimeout(r, 80));
    }
    expect(app.hooks.errors().some((e) => /não carregou/.test(e))).toBe(true);
    expect(root.textContent).not.toContain(OFFLINE_SECTION_TEXT);
  });
});
