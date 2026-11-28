// @vitest-environment happy-dom
/**
 * R1 (F7) — o lado do player da recuperação de versão (`src/version/**`), em happy-dom, SEM os ganchos no `app.ts`
 * (o e2e `e2e-f7-version.test.ts` prova o player inteiro com eles):
 * - o resolvedor que troca de versão por dentro e avisa do asset desconhecido;
 * - (d) caches com DUAS versões: depois de "Baixar capítulo" de novo, o `novelo-game-data` só tem os pedaços citados
 *   pelo `build.json` novo, pelo `retained.json` e pelos outros capítulos baixados (contados);
 * - `attachVersionRecovery` com fonte, jogo e interface falsos: troca, slide apagado (com e sem destino), conferência
 *   pelo asset desconhecido, motor novo → service worker, "Atualizar" só em slide de escolha (nunca em fala, módulo,
 *   desafio…); com a fonte versionada DE VERDADE: o slide da tela apagado na versão nova → o jogo recebe a ponte até um
 *   slide da versão nova entrar; `attachVersionToApp` (o gancho de 3 linhas do `app.ts`);
 * - o aviso do `file://` (constantes do pedido, remoção, o `index.html` com o gancho continua sem script embutido).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildProjectIndex,
  resolveSequential,
  type BuildManifest,
  type Project,
  type SaveData,
  type Slide,
} from '@vnbobo/format';
import { createVersionedSlideSource } from '../../runtime/src/dom/version-recovery.ts';
import {
  makeVersion,
  publish,
  sid,
  switchableSite,
  withRetention,
  type PublishedSite,
  type SyntheticVersion,
} from '../../runtime/test/dom-f7-version-support.ts';
import { DATA_CACHE, MEDIA_CACHE, OFFLINE_CACHE, downloadChapter, planChapter, recordKey } from '../src/offline.ts';
import { UiLayer } from '../src/ui.ts';
import {
  FILE_NOTICE_BODY,
  FILE_NOTICE_HEAD,
  FILE_NOTICE_ID,
  VERSION_TEXT,
  attachVersionRecovery,
  attachVersionToApp,
  offersUpdateOn,
  parseRetained,
  pruneGameCaches,
  removeFileNotice,
  versionedAssetResolver,
  type VersionEventLike,
  type VersionGameLike,
  type VersionLike,
} from '../src/version/index.ts';
import { PLAYER_DIR, R1_PLAYER_HOOKS, applyHooks } from './e2e-f7-hooks.ts';

const BASE = 'https://jogo.test/game/';
const EIGHT = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------------------------------
// Cache API em memória COM `keys()` (a do `support/boot.ts` não tem)
// ---------------------------------------------------------------------------------------------------------------------

class KeyedCaches {
  readonly stores = new Map<string, Map<string, Response>>();
  open(name: string) {
    let m = this.stores.get(name);
    if (!m) this.stores.set(name, (m = new Map()));
    const store = m;
    return Promise.resolve({
      match: (url: string) => Promise.resolve(store.get(url)?.clone()),
      put: async (url: string, res: Response) => {
        const buf = await res.arrayBuffer();
        store.set(url, new Response(buf, { status: res.status, headers: res.headers }));
      },
      delete: (url: string) => Promise.resolve(store.delete(url)),
      keys: () => Promise.resolve([...store.keys()].map((url) => ({ url }))),
    });
  }
  urls(name: string): string[] {
    return [...(this.stores.get(name)?.keys() ?? [])];
  }
}

/** `fetch` do site publicado atual (JSON + "imagens" + `fonts.css`), com troca de versão. */
function siteFetch(first: PublishedSite): {
  fetch: (u: string, i?: RequestInit) => Promise<Response>;
  publish(s: PublishedSite): void;
} {
  let cur = first;
  return {
    publish: (s) => {
      cur = s;
    },
    fetch: (url) => {
      const rel = url.startsWith(BASE) ? url.slice(BASE.length) : url;
      if (rel.startsWith('media/')) return Promise.resolve(new Response('PNG', { status: 200 }));
      if (rel === 'fonts/fonts.css') return Promise.resolve(new Response('/* */', { status: 200 }));
      const body = cur.json[rel];
      if (body === undefined) return Promise.resolve(new Response('não achou', { status: 404 }));
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    },
  };
}

function offlineCtx(
  v: SyntheticVersion,
  site: PublishedSite,
  caches: KeyedCaches,
  fetch: (u: string, i?: RequestInit) => Promise<Response>,
) {
  return {
    project: v.project,
    manifest: site.manifest,
    gameBase: BASE,
    resolver: versionedAssetResolver(site.manifest, BASE),
    env: { caches, fetch },
  };
}

const chunkUrls = (caches: KeyedCaches): string[] =>
  caches
    .urls(DATA_CACHE)
    .filter((u) => u.startsWith(`${BASE}chapters/`))
    .sort();

// ---------------------------------------------------------------------------------------------------------------------

describe('R1 — resolvedor de imagens que troca de versão', () => {
  it('`swap` passa a resolver pelo manifesto novo; `onUnknown` só para asset fora do manifesto', () => {
    const va = makeVersion({ label: 'A', slides: EIGHT });
    const vb = makeVersion({ label: 'B', slides: EIGHT, changed: ['s5'] });
    const sa = publish(va);
    const sb = publish(vb);
    const r = versionedAssetResolver(sa.manifest, BASE);
    const unknown: string[] = [];
    r.onUnknown((a) => unknown.push(a));
    const aImg = Object.keys(va.project.assets)[0] as string;
    const bOnly = Object.keys(vb.project.assets).find((id) => !(id in va.project.assets)) as string;
    expect(r.imageUrl({ asset: aImg })).toBe(`${BASE}media/${aImg}.png`);
    expect(unknown).toEqual([]);
    r.imageUrl({ asset: bOnly });
    expect(unknown).toEqual([bOnly]);
    r.swap(sb.manifest);
    expect(r.manifest).toBe(sb.manifest);
    expect(r.imageUrl({ asset: bOnly })).toBe(`${BASE}media/${bOnly}.png`);
    expect(unknown).toEqual([bOnly]);
  });
});

describe('R1 — (d) caches com duas versões', () => {
  it('`parseRetained` aceita {files}, {sections}, lista; recusa caminhos perigosos; lixo = []', () => {
    expect(parseRetained({ files: ['chapters/c/m.0.aa.json', 'game/chapters/c/m.1.bb.json'] })).toEqual([
      'chapters/c/m.0.aa.json',
      'chapters/c/m.1.bb.json',
    ]);
    expect(parseRetained({ sections: { 'c/m': ['chapters/c/m.0.aa.json'] } })).toEqual(['chapters/c/m.0.aa.json']);
    expect(parseRetained(['chapters/x.json', '../fora.json', '/abs.json', 'a\\b.json', 3])).toEqual([
      'chapters/x.json',
    ]);
    expect(parseRetained('lixo')).toEqual([]);
    expect(parseRetained(null)).toEqual([]);
  });

  it('"Baixar capítulo" de novo na versão B: o cache só fica com os pedaços citados (B + retidos + outros baixados)', async () => {
    const va = makeVersion({ label: 'A', slides: EIGHT });
    const vb = makeVersion({ label: 'B', slides: EIGHT, changed: ['s1', 's5'] });
    const sa = publish(va);
    const sb = withRetention(publish(vb), sa);
    const caches = new KeyedCaches();
    const site = siteFetch(sa);
    // versão A: capítulo baixado (o service worker também guardou pedaços ao jogar — NetworkFirst)
    const ctxA = offlineCtx(va, sa, caches, site.fetch);
    const getA = async (f: string): Promise<unknown> => (await site.fetch(BASE + f)).json();
    await downloadChapter(ctxA, await planChapter(ctxA, 'cap', getA));
    expect(chunkUrls(caches)).toEqual(sa.chunks.map((c) => BASE + c).sort());
    // outro capítulo baixado (registro sintético) guarda um pedaço que só ele cita
    const other = `${BASE}chapters/cap2/main.0.cafecafe.json`;
    const data = await caches.open(DATA_CACHE);
    await data.put(other, new Response('{}'));
    const offline = await caches.open(OFFLINE_CACHE);
    await offline.put(
      recordKey({ gameBase: BASE, project: va.project }, 'cap2'),
      new Response(
        JSON.stringify({
          format: 'novelo-offline/1',
          projectId: va.project.id,
          chapter: 'cap2',
          builtAt: 'x',
          urls: [other],
          bytes: 2,
          savedAt: 'x',
        }),
      ),
    );
    // pedaço de OUTRO jogo na mesma origem: nunca é tocado
    const foreign = 'https://jogo.test/outro/game/chapters/cap/main.0.12345678.json';
    await data.put(foreign, new Response('{}'));
    // versão B publicada: baixar de novo
    site.publish(sb);
    const ctxB = offlineCtx(vb, sb, caches, site.fetch);
    await downloadChapter(ctxB, await planChapter(ctxB, 'cap', getA));
    const before = chunkUrls(caches);
    const retained = parseRetained(sb.json['retained.json']);
    const r = await pruneGameCaches({
      caches,
      gameBase: BASE,
      projectId: vb.project.id,
      manifest: sb.manifest,
      retained: [],
    });
    const after = chunkUrls(caches);
    const wantB = sb.chunks.map((c) => BASE + c);
    // sem o retained.json: só os de B e o do outro capítulo baixado
    expect(after).toEqual([...wantB, other].sort());
    expect(r).toEqual({
      scanned: before.length,
      removed: before.length - after.length,
      kept: after.length,
      downloaded: 2,
    });
    expect(caches.urls(DATA_CACHE)).toContain(foreign);
    expect(caches.urls(DATA_CACHE)).toContain(`${BASE}build.json`);
    expect(caches.urls(MEDIA_CACHE).length).toBeGreaterThan(0);
    // com a retenção: os retidos ficam (o "Baixar capítulo" de novo não leva os retidos; o service worker pode ter)
    for (const f of retained) await data.put(BASE + f, new Response('{}'));
    const r2 = await pruneGameCaches({
      caches,
      gameBase: BASE,
      projectId: vb.project.id,
      manifest: sb.manifest,
      retained,
    });
    expect(r2.removed).toBe(0);
    expect(chunkUrls(caches)).toEqual([...wantB, other, ...retained.map((f) => BASE + f)].sort());
    console.log(
      `[R1] (d) cache: ${before.length} pedaços antes → ${after.length} depois (B ${wantB.length} + outro capítulo 1); com retenção +${retained.length}`,
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// attachVersionRecovery
// ---------------------------------------------------------------------------------------------------------------------

function fakeSource(first: VersionLike) {
  const listeners = new Set<(e: VersionEventLike) => void>();
  let cur = first;
  const src = {
    checks: 0,
    on(l: (e: VersionEventLike) => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    version: () => cur,
    check() {
      src.checks++;
      return Promise.resolve(null);
    },
    emit(e: VersionEventLike) {
      if (e.type === 'version') cur = e.change.current;
      for (const l of [...listeners]) l(e);
    },
  };
  return src;
}

type FakeGameEvent = { type: string; open?: boolean; slide?: string };

function fakeGame(slide: Slide | null) {
  const listeners = new Set<(e: FakeGameEvent) => void>();
  const game = {
    slide,
    paused: false,
    halted: false,
    state: { chapterId: 'cap' },
    adopted: [] as Project[],
    gotos: [] as string[],
    halts: [] as string[],
    saves: [] as string[],
    on(l: (e: FakeGameEvent) => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    goto(id: string) {
      game.gotos.push(id);
      return Promise.resolve();
    },
    halt(reason?: string) {
      game.halts.push(reason ?? 'title');
      return Promise.resolve();
    },
    save(slot: string) {
      game.saves.push(slot);
      return Promise.resolve({} as SaveData);
    },
    adoptProject(p: Project) {
      game.adopted.push(p);
    },
    emit(e: FakeGameEvent) {
      for (const l of [...listeners]) l(e);
    },
  };
  return game;
}

const speech = (id: string): Slide => ({ id, advance: { onClick: false, tapAnywhere: true } }) as unknown as Slide;
const menu = (id: string): Slide => ({ id, advance: { onClick: false } }) as unknown as Slide;

function versions(): { a: VersionLike; b: VersionLike } {
  const va = makeVersion({ label: 'A', slides: EIGHT });
  const vb = makeVersion({ label: 'B', slides: EIGHT, changed: ['s5'] });
  return {
    a: { project: va.project, manifest: publish(va).manifest, generation: 0 },
    b: { project: vb.project, manifest: publish(vb).manifest, generation: 1 },
  };
}

function setup(game: ReturnType<typeof fakeGame>, opts: { noAdopt?: boolean; engine?: string } = {}) {
  const { a, b: b0 } = versions();
  const b: VersionLike = opts.engine
    ? { ...b0, manifest: { ...b0.manifest, engineVersion: opts.engine } as BuildManifest }
    : b0;
  const root = document.createElement('div');
  document.body.appendChild(root);
  const ui = new UiLayer(root);
  const src = fakeSource(a);
  const resolver = versionedAssetResolver(a.manifest, BASE);
  const adopted: [Project, BuildManifest][] = [];
  const logs: string[] = [];
  const caches = new KeyedCaches();
  const update = vi.fn(() => Promise.resolve());
  const win = {
    navigator: { serviceWorker: { getRegistration: () => Promise.resolve({ update }) } },
    fetch: () => Promise.resolve(new Response('não achou', { status: 404 })),
  } as unknown as Window & typeof globalThis;
  if (opts.noAdopt) (game as { adoptProject?: unknown }).adoptProject = undefined;
  const rec = attachVersionRecovery({
    source: src,
    game: game as unknown as VersionGameLike,
    resolver,
    ui,
    gameBase: BASE,
    adopt: (p, m) => adopted.push([p, m]),
    log: (l, m) => logs.push(`${l}: ${m}`),
    win,
    caches,
  });
  return { a, b, ui, src, resolver, adopted, logs, caches, update, rec, root };
}

describe('R1 — attachVersionRecovery (fonte, jogo e interface falsos)', () => {
  it('troca: resolvedor e app passam para B ANTES de o slide montar; o jogo adota agora e no próximo slide; toast', async () => {
    const game = fakeGame(speech(sid('s4')));
    const t = setup(game);
    t.src.emit({ type: 'version', change: { previous: t.a, current: t.b, trigger: { kind: 'slide' } } });
    expect(t.resolver.manifest).toBe(t.b.manifest);
    expect(t.adopted).toEqual([[t.b.project, t.b.manifest]]);
    expect(game.adopted).toEqual([t.b.project]);
    expect(t.root.querySelector('.nvp-toast')?.textContent).toBe(VERSION_TEXT.updated);
    game.emit({ type: 'slide' });
    expect(game.adopted).toEqual([t.b.project, t.b.project]);
    game.emit({ type: 'slide' });
    expect(game.adopted).toHaveLength(2); // só UMA vez depois da troca
    expect(await t.rec.lastPrune()).toEqual({ scanned: 0, removed: 0, kept: 0, downloaded: 0 });
    expect(t.update).not.toHaveBeenCalled(); // o motor não mudou
    expect(t.rec.stats().swaps).toBe(1);
  });

  it('motor novo (`engineVersion`): pede ao service worker para conferir a versão nova do app', async () => {
    const game = fakeGame(speech(sid('s4')));
    const t = setup(game, { engine: '9.9.9' });
    t.src.emit({ type: 'version', change: { previous: t.a, current: t.b, trigger: { kind: 'prefetch' } } });
    await vi.waitFor(() => expect(t.update).toHaveBeenCalledTimes(1));
  });

  it('slide apagado COM destino: vai para o destino depois da navegação que falhou', async () => {
    const game = fakeGame(speech(sid('s4')));
    const t = setup(game);
    t.src.emit({ type: 'version', change: { previous: t.a, current: t.b, trigger: { kind: 'slide' } } });
    t.src.emit({ type: 'removed', slide: sid('s6'), redirect: sid('s7') });
    expect(game.gotos).toEqual([]); // ainda não: a navegação que falhou termina primeiro
    await vi.waitFor(() => expect(game.gotos).toEqual([sid('s7')]));
    expect(t.root.querySelector('.nvp-version-removed-screen')).toBeNull();
    expect(t.rec.stats()).toMatchObject({ removed: 1, redirects: 1 });
  });

  it('slide apagado SEM destino: a tela "Este jogo foi atualizado" (uma só) leva ao título', async () => {
    const game = fakeGame(speech(sid('s4')));
    const t = setup(game);
    t.src.emit({ type: 'removed', slide: sid('s6') });
    t.src.emit({ type: 'removed', slide: sid('s6') });
    await vi.waitFor(() => expect(t.root.querySelectorAll('.nvp-version-removed-screen')).toHaveLength(1));
    expect(t.root.textContent).toContain(VERSION_TEXT.removedTitle);
    (t.root.querySelector('[data-nv-action="version-title"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(game.halts).toEqual(['title']));
    expect(t.root.querySelector('.nvp-version-removed-screen')).toBeNull();
  });

  it('asset fora do manifesto: UMA conferência da versão por geração', () => {
    const game = fakeGame(speech(sid('s4')));
    const t = setup(game);
    t.resolver.imageUrl({ asset: 'ffffffffffffffff' });
    t.resolver.imageUrl({ asset: 'eeeeeeeeeeeeeeee' });
    expect(t.src.checks).toBe(1);
    t.src.emit({ type: 'version', change: { previous: t.a, current: t.b, trigger: { kind: 'check' } } });
    t.resolver.imageUrl({ asset: 'ffffffffffffffff' });
    expect(t.src.checks).toBe(2);
  });

  it('sem o gancho `adoptProject` no jogo: troca o resto e avisa UMA vez no log', () => {
    const game = fakeGame(speech(sid('s4')));
    const t = setup(game, { noAdopt: true });
    t.src.emit({ type: 'version', change: { previous: t.a, current: t.b, trigger: { kind: 'slide' } } });
    game.emit({ type: 'slide' });
    expect(t.resolver.manifest).toBe(t.b.manifest);
    expect(t.logs.filter((l) => /ordem da versão anterior/.test(l))).toHaveLength(1);
  });

  it('"Atualizar" no jogo: só fora de slide de fala e sem pausa; o toque grava no slot do autosave e recarrega', async () => {
    const game = fakeGame(speech(sid('s4')));
    const t = setup(game);
    const apply = vi.fn();
    t.rec.offerUpdate(apply);
    expect(t.root.querySelector('.nvp-version-pill')).toBeNull(); // slide de fala
    game.slide = menu(sid('s5'));
    game.emit({ type: 'slide' });
    expect(t.root.querySelector('.nvp-version-pill')).not.toBeNull();
    game.paused = true;
    game.emit({ type: 'pause', open: true });
    expect(t.root.querySelector('.nvp-version-pill')).toBeNull();
    game.paused = false;
    game.emit({ type: 'pause', open: false });
    const b = t.root.querySelector('[data-nv-action="version-update"]') as HTMLButtonElement;
    expect(b.textContent).toBe(VERSION_TEXT.updatePill);
    b.click();
    await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    expect(game.saves).toEqual(['auto:cap']);
    game.slide = speech(sid('s6'));
    game.emit({ type: 'slide' });
    expect(t.root.querySelector('.nvp-version-pill')).toBeNull();
    t.rec.dispose();
    game.slide = menu(sid('s7'));
    game.emit({ type: 'slide' });
    expect(t.root.querySelector('.nvp-version-pill')).toBeNull();
  });

  it('"Atualizar" nunca em minigame/módulo, desafio, exploração, cena ou slide que passa sozinho (o dedo controla o jogo)', () => {
    const at = (extra: Record<string, unknown>, advance: Record<string, unknown> = { onClick: false }): Slide =>
      ({ id: sid('s5'), advance, ...extra }) as unknown as Slide;
    expect(offersUpdateOn(null)).toBe(false);
    expect(offersUpdateOn(speech(sid('s4')))).toBe(false);
    expect(offersUpdateOn(menu(sid('s5')))).toBe(true);
    expect(offersUpdateOn(at({ kind: 'system' }))).toBe(true);
    expect(offersUpdateOn(at({ kind: 'dialogue' }))).toBe(true);
    expect(offersUpdateOn(at({ module: { id: 'bird' } }))).toBe(false);
    expect(offersUpdateOn(at({ challenge: { title: 'x' } }))).toBe(false);
    expect(offersUpdateOn(at({ kind: 'minigame' }))).toBe(false);
    expect(offersUpdateOn(at({ kind: 'exploration' }))).toBe(false);
    expect(offersUpdateOn(at({ kind: 'cutscene' }))).toBe(false);
    expect(offersUpdateOn(at({}, { onClick: false, afterMs: 2000 }))).toBe(false);
    // no jogo: slide de módulo (Bird) com um service worker novo esperando → nenhum botão
    const game = fakeGame(at({ module: { id: 'bird' } }));
    const t = setup(game);
    t.rec.offerUpdate(vi.fn());
    game.emit({ type: 'slide', slide: sid('s5') });
    expect(t.root.querySelector('.nvp-version-pill')).toBeNull();
    expect(t.rec.stats().pillShown).toBe(false);
    game.slide = menu(sid('s6'));
    game.emit({ type: 'slide', slide: sid('s6') });
    expect(t.rec.stats().pillShown).toBe(true);
  });

  it('slide da TELA apagado na versão nova (troca pela pré-carga): o jogo navega pela PONTE até um slide de B entrar', async () => {
    const va = makeVersion({ label: 'A', slides: EIGHT });
    const vb = makeVersion({ label: 'B', slides: EIGHT.filter((s) => s !== 's4') });
    const sa = publish(va);
    const site = switchableSite(sa, BASE);
    const src = createVersionedSlideSource(BASE, va.project, {
      manifest: sa.manifest,
      fetch: (u) => site.fetch(u),
      retryDelaysMs: [],
    });
    const game = fakeGame(speech(sid('s4')));
    const root = document.createElement('div');
    document.body.appendChild(root);
    const ui = new UiLayer(root);
    const rec = attachVersionRecovery({
      source: src,
      game: game as unknown as VersionGameLike,
      resolver: versionedAssetResolver(sa.manifest, BASE),
      ui,
      gameBase: BASE,
      caches: null,
    });
    await src.get(sid('s4')); // o slide da tela veio de A
    site.publish(publish(vb));
    await src.prefetch([sid('s5')]); // o pedaço [s5, s6] de A sumiu: troca fora da navegação
    expect(src.version().generation).toBe(1);
    const bridge = game.adopted[0] as Project;
    expect(bridge).not.toBe(src.version().project);
    const idx = buildProjectIndex(bridge);
    expect(idx.location.has(sid('s4'))).toBe(true);
    expect(resolveSequential(idx, sid('s4'), 'next')).toBe(sid('s5'));
    expect(rec.stats().bridges).toBe(1);
    // o próximo slide (de B) entra: o jogo recebe a versão nova "pura"
    await src.get(sid('s5'));
    game.slide = speech(sid('s5'));
    game.emit({ type: 'slide', slide: sid('s5') });
    expect(game.adopted.at(-1)).toBe(src.version().project);
    game.emit({ type: 'slide', slide: sid('s6') });
    expect(game.adopted).toHaveLength(2);
    rec.dispose();
  });

  it('`attachVersionToApp` (o gancho do `app.ts` em 3 linhas): `listen` liga o log e o "guardar"; o `dispose` vai para a limpeza', () => {
    const { a, b } = versions();
    const root = document.createElement('div');
    document.body.appendChild(root);
    const src = fakeSource(a);
    const game = fakeGame(speech(sid('s4')));
    const cleanups: (() => void)[] = [];
    const rec = attachVersionToApp(
      src,
      game as unknown as VersionGameLike,
      versionedAssetResolver(a.manifest, BASE),
      new UiLayer(root),
      BASE,
      cleanups,
    );
    const kept: [Project, BuildManifest][] = [];
    const logs: string[] = [];
    rec.listen(
      (l, m) => logs.push(`${l}: ${m}`),
      (p, m) => kept.push([p, m]),
    );
    expect(cleanups).toHaveLength(1);
    src.emit({ type: 'log', level: 'info', message: 'olá' });
    src.emit({ type: 'version', change: { previous: a, current: b, trigger: { kind: 'slide' } } });
    expect(kept).toEqual([[b.project, b.manifest]]);
    expect(logs).toContain('info: olá');
    expect(rec.stats().swaps).toBe(1);
    cleanups[0]?.();
    src.emit({ type: 'version', change: { previous: b, current: a, trigger: { kind: 'slide' } } });
    expect(kept).toHaveLength(1); // desligado
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// file://
// ---------------------------------------------------------------------------------------------------------------------

describe('R1 — aviso do `index.html` aberto por `file://`', () => {
  it('`removeFileNotice` tira o bloco (e diz se havia)', () => {
    document.body.innerHTML = FILE_NOTICE_BODY;
    expect(document.getElementById(FILE_NOTICE_ID)).not.toBeNull();
    expect(removeFileNotice(document)).toBe(true);
    expect(document.getElementById(FILE_NOTICE_ID)).toBeNull();
    expect(removeFileNotice(document)).toBe(false);
  });

  it('o `index.html` com o gancho: bloco no `<body>`, estilo no `<head>`, NENHUM script embutido (CSP `script-src self`)', () => {
    const html = readFileSync(join(PLAYER_DIR, 'index.html'), 'utf8');
    const hooked = applyHooks('packages/player/index.html', html, R1_PLAYER_HOOKS).code;
    expect(hooked).toContain(FILE_NOTICE_HEAD);
    expect(hooked).toContain(FILE_NOTICE_BODY);
    const doc = new DOMParser().parseFromString(hooked, 'text/html');
    const scripts = [...doc.querySelectorAll('script')];
    expect(scripts.every((s) => s.getAttribute('src'))).toBe(true); // só scripts externos
    expect(doc.querySelector(`#${FILE_NOTICE_ID}`)?.textContent).toContain('Testar no navegador');
    // o bloco vem ANTES do #app (aparece sozinho, sem depender do player)
    const body = doc.body.innerHTML;
    expect(body.indexOf(FILE_NOTICE_ID)).toBeLessThan(body.indexOf('id="app"'));
    expect(doc.head.querySelector('style')?.textContent).toMatch(/animation: nvp-file-notice 0s linear 1\.5s forwards/);
  });
});
