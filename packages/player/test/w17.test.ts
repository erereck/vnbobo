// @vitest-environment happy-dom
/**
 * W17 (caça a bugs pelo uso real) — consertos do grupo player no app do jogador (happy-dom, fixture `minimal`, Cache
 * API em memória). Cada bloco nomeia o achado (`local/.cache/w17/CONFIRM.*.json`, privado). No Edge (service worker
 * de verdade): `e2e-w17.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BuildManifest, Slide } from '@vnbobo/format';
import { createMemoryBackend } from '@vnbobo/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ASSETS,
  button as rtButton,
  makeGame,
  simpleSlide,
  syntheticProject,
  until as rtUntil,
} from '../../runtime/test/dom-support.ts';
import type { TestGame } from '../../runtime/test/dom-support.ts';
import { GAME_DATA_TIMEOUT_MS, HASHED_CHUNK_RE, gameDataFetch } from '../src/netcache.ts';
import {
  DATA_CACHE,
  OFFLINE_CACHE,
  PIN_CACHE,
  progressPercent,
  downloadChapter,
  type CacheStorageLike,
  type ChapterPlan,
  type OfflineContext,
} from '../src/offline.ts';
import type { PlayerDeps } from '../src/app.ts';
import { UiLayer } from '../src/ui.ts';
import { attachVersionRecovery } from '../src/version/index.ts';
import {
  BOOT_NOTICE_BODY,
  BOOT_NOTICE_HEAD,
  BOOT_NOTICE_ID,
  FILE_NOTICE_ID,
  removeBootNotice,
} from '../src/version/file-notice.ts';
import {
  MemoryCaches,
  boot,
  click,
  defaultFiles,
  destroyApps,
  fakeFetch,
  fixtureManifest,
  until,
  type FakeFiles,
} from './support/boot.ts';

const PLAYER_DIR = resolve(import.meta.dirname, '..');

afterEach(() => {
  destroyApps();
  vi.restoreAllMocks();
});

const btn = (root: HTMLElement, action: string): HTMLElement | null =>
  root.querySelector(`[data-nv-action="${action}"]`);
const status = (root: HTMLElement): string => root.querySelector('.nvp-offline-status')?.textContent ?? '';
const gameBase = (): string => new URL('./game/', document.baseURI).href;

// ---------------------------------------------------------------------------------------------------------------------
// netcache — os JSON do jogo pelo cache quando a rede não ajuda (J03)
// ---------------------------------------------------------------------------------------------------------------------

describe('J03 — `gameDataFetch`: pedaço com hash do cache sem rede; nome fixo espera a rede só um prazo', () => {
  const CHUNK = 'https://jogo.test/game/chapters/demo/main.0.0123abcd.json';
  const FIXED = 'https://jogo.test/game/build.json';
  async function cachesWith(entries: Record<string, string>): Promise<MemoryCaches> {
    const caches = new MemoryCaches();
    const c = await caches.open(DATA_CACHE);
    for (const [url, body] of Object.entries(entries)) await c.put(url, new Response(body));
    return caches;
  }
  const hang = (): Promise<Response> => new Promise<Response>(() => undefined);

  it('o padrão do nome com hash é o que o `vnbobo build` publica', () => {
    expect(HASHED_CHUNK_RE.test(new URL(CHUNK).pathname)).toBe(true);
    expect(HASHED_CHUNK_RE.test('/game/chapters/demo/main.0.json')).toBe(false);
    expect(HASHED_CHUNK_RE.test('/game/build.json')).toBe(false);
  });

  it('pedaço com hash no cache: sai do cache e NÃO vai à rede (rede de 25 s não pesa)', async () => {
    const net = vi.fn(hang);
    const f = gameDataFetch({ fetch: net, caches: await cachesWith({ [CHUNK]: '{"ok":1}' }) });
    const r = await f(CHUNK);
    expect(await r.json()).toEqual({ ok: 1 });
    expect(net).not.toHaveBeenCalled();
  });

  it('nome fixo com cópia no cache e a rede parada: o cache depois do prazo', async () => {
    const f = gameDataFetch({ fetch: hang, caches: await cachesWith({ [FIXED]: '{"v":1}' }), timeoutMs: 30 });
    const t0 = Date.now();
    expect(await (await f(FIXED)).json()).toEqual({ v: 1 });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(GAME_DATA_TIMEOUT_MS).toBeLessThanOrEqual(5000);
  });

  it('a rede responde a tempo: vale a rede (a versão nova chega); a rede falha: o cache; nada no cache: o erro', async () => {
    const caches = await cachesWith({ [FIXED]: '{"v":1}' });
    const online = gameDataFetch({ fetch: () => Promise.resolve(new Response('{"v":2}')), caches, timeoutMs: 500 });
    expect(await (await online(FIXED)).json()).toEqual({ v: 2 });
    const offline = gameDataFetch({ fetch: () => Promise.reject(new TypeError('Failed to fetch')), caches });
    expect(await (await offline(FIXED)).json()).toEqual({ v: 1 });
    await expect(offline('https://jogo.test/game/data/tabela.json')).rejects.toThrow('Failed to fetch');
    // sem a Cache API (sem service worker): o fetch puro
    const plain = gameDataFetch({ fetch: () => Promise.resolve(new Response('{"v":3}')), caches: null });
    expect(await (await plain(CHUNK)).json()).toEqual({ v: 3 });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// J02 — o capítulo baixado continua jogável sem internet depois de uma visita online a uma versão nova
// ---------------------------------------------------------------------------------------------------------------------

/** O jogo publicado com o pedaço da seção com HASH no nome (como o `vnbobo build`) e o `builtAt` dado. */
function hashedFiles(hash: string, builtAt: string, title: string): FakeFiles {
  const files = defaultFiles();
  const chunk = `chapters/demo/main.0.${hash}.json`;
  const manifest = files['build.json'] as BuildManifest;
  manifest.builtAt = builtAt;
  manifest.sections = { 'demo/main': [chunk] };
  (files['project.json'] as { title: string }).title = title;
  files[chunk] = files['chapters/demo/main.0.json'];
  delete files['chapters/demo/main.0.json'];
  return files;
}

async function downloadDemo(root: HTMLElement): Promise<void> {
  click(root, 'chapters');
  await until(() => btn(root, 'offline-download-demo') !== null);
  click(root, 'offline-download-demo');
  await until(() => btn(root, 'offline-confirm-demo') !== null || status(root).startsWith('Baixado'));
  if (btn(root, 'offline-confirm-demo')) click(root, 'offline-confirm-demo');
  await until(() => status(root).startsWith('Baixado'), 5000);
}

describe('J02 — capítulo baixado sem internet depois de abrir online uma versão nova', () => {
  it('v1 baixada; a v2 chega (o SW troca o par no cache); sem internet: Continuar joga a versão BAIXADA', async () => {
    const caches = new MemoryCaches();
    const backend = createMemoryBackend();
    const v1 = hashedFiles('aaaaaaaa', '2026-10-20T00:00:00.000Z', 'Jogo v1');
    const first = await boot('', { files: v1, backend, deps: { offline: { caches, fetch: fakeFetch(v1) } } });
    await until(() => first.app.hooks.screen?.() === 'title');
    await downloadDemo(first.root);
    expect(
      (
        await (
          await caches.open(PIN_CACHE)
        ).match(
          `${new URL('../__novelo-offline-pin/minimal/', gameBase()).href}${encodeURIComponent('2026-10-20T00:00:00.000Z')}/build.json`,
        )
      )?.ok,
    ).toBe(true);
    // joga um pouco (o automático grava)
    click(first.root, 'back');
    await until(() => btn(first.root, 'new-game') !== null);
    click(first.root, 'new-game');
    await until(() => first.app.hooks.slide() === 'demo.s256');
    // o demo.s256 é `system` (sem automático): a fala seguinte grava
    await first.app.hooks.goto('demo.s257');
    await until(() => first.app.hooks.slide() === 'demo.s257');
    await first.app.hooks.game?.()?.flush();
    destroyApps();
    // o autor publica a v2 (pedaço com outro hash); a 1ª visita ONLINE: o SW guarda o par novo no cache de dados
    const v2 = hashedFiles('bbbbbbbb', '2026-10-22T00:00:00.000Z', 'Jogo v2');
    const data = await caches.open(DATA_CACHE);
    for (const f of ['project.json', 'build.json'])
      await data.put(`${gameBase()}${f}`, new Response(JSON.stringify(v2[f])));
    // com internet: a versão nova, e o título AVISA que o capítulo baixado precisa ser baixado de novo
    const online = await boot('', { files: v2, backend, deps: { offline: { caches, fetch: fakeFetch(v2) } } });
    await until(() => online.app.hooks.screen?.() === 'title');
    await until(() =>
      (online.root.querySelector('.nvp-offline-stale')?.textContent ?? '').includes('baixe o capítulo de novo'),
    );
    expect(online.root.querySelector('.nvp-title')?.textContent).toBe('Jogo v2');
    destroyApps();
    // SEM internet: a rede falha (o par do cache é o da v2, que cita um pedaço nunca baixado)
    const net = fakeFetch(v2);
    net.offline = true;
    const off = await boot('', {
      files: v2,
      backend,
      deps: { offline: { caches, fetch: net }, fetch: (u: string) => net(u), reachTimeoutMs: 200 },
    });
    await until(() => off.app.hooks.screen?.() === 'title');
    expect(off.root.querySelector('.nvp-title')?.textContent).toBe('Jogo v1');
    await until(() => (off.root.querySelector('.nvp-offline-stale')?.textContent ?? '').includes('versão baixada'));
    click(off.root, 'continue');
    await until(() => off.app.hooks.slide() === 'demo.s257', 5000);
    expect(off.root.querySelector('.nvp-start-error')).toBeNull();
  });

  it('Remover o capítulo apaga a cópia do par (nada sobra no cache das cópias)', async () => {
    const caches = new MemoryCaches();
    const v1 = hashedFiles('aaaaaaaa', '2026-10-20T00:00:00.000Z', 'Jogo v1');
    const { app, root } = await boot('', { files: v1, deps: { offline: { caches, fetch: fakeFetch(v1) } } });
    await until(() => app.hooks.screen?.() === 'title');
    await downloadDemo(root);
    expect(caches.keys(PIN_CACHE)).toHaveLength(2);
    click(root, 'offline-remove-demo');
    await until(() => btn(root, 'offline-download-demo') !== null);
    expect(caches.keys(PIN_CACHE)).toEqual([]);
    expect(caches.keys(OFFLINE_CACHE)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// J03 no app — rede que não anda, capítulo baixado: abre e começa sem esperar a rede
// ---------------------------------------------------------------------------------------------------------------------

describe('J03 — rede que não anda com o capítulo baixado', () => {
  it('a abertura e o 1º slide vêm do cache (o fetch dos JSON nunca responde)', async () => {
    const caches = new MemoryCaches();
    const backend = createMemoryBackend();
    const v1 = hashedFiles('aaaaaaaa', '2026-10-20T00:00:00.000Z', 'Jogo v1');
    const first = await boot('', { files: v1, backend, deps: { offline: { caches, fetch: fakeFetch(v1) } } });
    await until(() => first.app.hooks.screen?.() === 'title');
    await downloadDemo(first.root);
    destroyApps();
    const hang = (): Promise<Response> => new Promise<Response>(() => undefined);
    const t0 = Date.now();
    const lie = await boot('', {
      files: v1,
      backend,
      deps: { offline: { caches, fetch: hang }, fetch: hang, dataTimeoutMs: 100 },
    });
    await until(() => lie.app.hooks.screen?.() === 'title', 3000);
    click(lie.root, 'new-game');
    await until(() => lie.app.hooks.slide() === 'demo.s256', 3000);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// J06 — o título ganha "Capítulos" quando o service worker passa a controlar a página (1ª visita)
// ---------------------------------------------------------------------------------------------------------------------

describe('J06 — 1ª visita a um jogo de 1 capítulo: "Capítulos" aparece quando o SW assume', () => {
  it('sem controle no título → `controllerchange` → o título redesenha com "Capítulos"', async () => {
    const sw = new EventTarget() as EventTarget & { controller: object | null };
    sw.controller = null;
    Object.defineProperty(window.navigator, 'serviceWorker', { value: sw, configurable: true });
    Object.defineProperty(window, 'caches', { value: new MemoryCaches(), configurable: true });
    try {
      // `offline` AUSENTE (o padrão do navegador: a Cache API com o SW controlando) — o `boot` de teste põe `null`
      const { app, root } = await boot('', { deps: { offline: undefined } as unknown as PlayerDeps });
      await until(() => app.hooks.screen?.() === 'title');
      expect(btn(root, 'chapters')).toBeNull();
      sw.controller = {};
      sw.dispatchEvent(new Event('controllerchange'));
      await until(() => btn(root, 'chapters') !== null);
    } finally {
      delete (window.navigator as unknown as Record<string, unknown>)['serviceWorker'];
      delete (window as unknown as Record<string, unknown>)['caches'];
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// J08 — a porcentagem do "Baixar capítulo" pelos BYTES
// ---------------------------------------------------------------------------------------------------------------------

describe('J08 — "Baixando… N %" pelos bytes do plano', () => {
  it('3 arquivos pequenos prontos e a música grande faltando: ~ 1 %, não 75 %', async () => {
    const caches = new MemoryCaches();
    const big = 'x'.repeat(20_000);
    const files: Record<string, string> = { 'a.json': '1', 'b.json': '2', 'c.json': '3', 'media/m.m4a': big };
    let release: (() => void) | null = null;
    const fetch = (url: string): Promise<Response> => {
      const key = url.replace(/^.*\/game\//, '');
      const body = files[key] ?? '';
      if (key === 'media/m.m4a') return new Promise((r) => (release = () => r(new Response(body))));
      return Promise.resolve(new Response(body));
    };
    const ctx = {
      project: { id: 'p', chapters: [] },
      manifest: { ...fixtureManifest, builtAt: 'b1' },
      gameBase: 'https://jogo.test/game/',
      resolver: ASSETS,
      env: { caches: caches as unknown as CacheStorageLike, fetch },
    } as unknown as OfflineContext;
    const plan: ChapterPlan = {
      chapter: 'demo',
      chapters: ['demo'],
      files: [
        { url: 'https://jogo.test/game/media/m.m4a', cache: 'novelo-game-media', bytes: 20_000 },
        { url: 'https://jogo.test/game/a.json', cache: DATA_CACHE, bytes: 100 },
        { url: 'https://jogo.test/game/b.json', cache: DATA_CACHE, bytes: 100 },
        { url: 'https://jogo.test/game/c.json', cache: DATA_CACHE, bytes: 100 },
      ],
      bytes: 20_300,
      chunks: 0,
      scripts: [],
    };
    const seen: number[] = [];
    const done = downloadChapter(ctx, plan, { onProgress: (p) => seen.push(progressPercent(p)) });
    await until(() => seen.length === 3);
    expect(seen).toEqual([0, 0, 1]);
    (release as unknown as () => void)();
    await done;
    expect(seen[seen.length - 1]).toBe(100);
    expect(progressPercent({ done: 3, total: 4, bytes: 0, plannedDone: 0, plannedTotal: 0 })).toBe(75);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// J09 — "Carregando…" estático no `index.html`, antes do JavaScript do player
// ---------------------------------------------------------------------------------------------------------------------

describe('J09 — o `index.html` mostra "Carregando…" antes do JavaScript do player', () => {
  it('bloco VISÍVEL de cara (sem atraso), antes do aviso do `file://` e do #app; sem script embutido', () => {
    const html = readFileSync(join(PLAYER_DIR, 'index.html'), 'utf8');
    expect(html).toContain(BOOT_NOTICE_HEAD);
    expect(html).toContain(BOOT_NOTICE_BODY);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const el = doc.getElementById(BOOT_NOTICE_ID);
    expect(el?.textContent).toBe('Carregando…');
    const css = [...doc.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
    const rule = css.slice(css.indexOf('.nvp-boot {'), css.indexOf('}', css.indexOf('.nvp-boot {')));
    expect(rule).not.toMatch(/visibility:\s*hidden|display:\s*none|animation/);
    const body = doc.body.innerHTML;
    expect(body.indexOf(BOOT_NOTICE_ID)).toBeLessThan(body.indexOf(FILE_NOTICE_ID));
    expect(body.indexOf(FILE_NOTICE_ID)).toBeLessThan(body.indexOf('id="app"'));
    expect([...doc.querySelectorAll('script')].every((s) => s.getAttribute('src'))).toBe(true);
  });

  it('o `main.ts` tira o estático logo depois de o player montar o "Carregando…" dele', () => {
    document.body.innerHTML = BOOT_NOTICE_BODY;
    expect(removeBootNotice(document)).toBe(true);
    expect(document.getElementById(BOOT_NOTICE_ID)).toBeNull();
    expect(removeBootNotice(document)).toBe(false);
    const main = readFileSync(join(PLAYER_DIR, 'src', 'main.ts'), 'utf8');
    expect(main.indexOf('removeBootNotice(document)')).toBeGreaterThan(main.indexOf('bootPlayer({ root, params })'));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// codigo-02 — o "Versão nova do jogo — Atualizar" guarda o que o jogador fez no slide
// ---------------------------------------------------------------------------------------------------------------------

describe('codigo-02 — o save do "Atualizar" é o estado de AGORA', () => {
  const games: TestGame[] = [];
  afterEach(() => {
    for (const g of games.splice(0)) g.dispose();
  });

  it('compra na loja → "Atualizar" → recarrega → Continuar: Dinheiro 70 e a Espada continuam', async () => {
    const loja: Slide = simpleSlide('demo.s1', {
      objects: [
        rtButton('demo.s1/1', [
          { do: 'setVar', name: 'Dinheiro', op: 'add', value: '-30' },
          { do: 'giveItem', list: 'Itens', item: '"Espada"' },
        ]),
      ],
    });
    const slides = [loja, simpleSlide('demo.s2')];
    const p = syntheticProject(slides, {
      variables: [
        { name: 'Dinheiro', type: 'number', initial: 100, scope: 'series' },
        { name: 'Itens', type: 'list', initial: [], scope: 'series' },
      ],
    });
    const g = await makeGame({ project: p, slides });
    games.push(g);
    await g.game.start();
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await rtUntil(g, () => g.game.state.vars['Dinheiro'] === 70);
    const root = document.createElement('div');
    document.body.appendChild(root);
    const ui = new UiLayer(root);
    const src = { on: () => () => undefined, version: () => ({ project: p, manifest: {} as never, generation: 0 }) };
    const rec = attachVersionRecovery({
      source: src as never,
      game: g.game as never,
      resolver: ASSETS as never,
      ui,
      gameBase: 'https://jogo.test/game/',
      win: null,
      caches: null,
    });
    const apply = vi.fn();
    rec.offerUpdate(apply);
    const pill = root.querySelector('[data-nv-action="version-update"]') as HTMLButtonElement | null;
    expect(pill).not.toBeNull();
    pill?.click();
    await vi.waitFor(() => expect(apply).toHaveBeenCalled());
    const saved = await g.storage.read('auto:demo');
    expect(saved?.vars).toMatchObject({ Dinheiro: 70, Itens: ['Espada'] });
    // "recarregar": jogo novo, o mesmo armazenamento, Continuar (o mais recente)
    const latest = await g.storage.latest();
    const g2 = await makeGame({ project: p, slides, storage: g.storage });
    games.push(g2);
    await g2.game.start({ save: latest as NonNullable<typeof latest> });
    await rtUntil(g2, () => g2.game.slide?.id === 'demo.s1');
    expect(g2.game.state.vars).toMatchObject({ Dinheiro: 70, Itens: ['Espada'] });
  });
});
