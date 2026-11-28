// @vitest-environment happy-dom
/**
 * W18 (2ª rodada da caça a bugs pelo uso real) — consertos do grupo player no app do jogador (happy-dom, fixture
 * `minimal` mexida por teste, Cache API em memória). Cada bloco nomeia o achado (`local/.cache/w18/CONFIRM.*.json`,
 * privado). No Edge (toque e service worker de verdade): `e2e-w18.test.ts`.
 */
import type { BuildManifest, Chapter, Project, SectionFile, Slide } from '@vnbobo/format';
import { RUNTIME_CONFIG, createMemoryBackend, createSaveStore } from '@vnbobo/runtime';
import { deflateSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OFFLINE_STALE_OLD_TEXT,
  OFFLINE_STALE_TEXT,
  START_ERROR_OLD_DOWNLOAD_TEXT,
  type PlayerDeps,
} from '../src/app.ts';
import { DATA_CACHE, MEDIA_CACHE, OFFLINE_CACHE, PIN_CACHE, type OfflineRecord } from '../src/offline.ts';
import { hudRects, pauseSpot } from '../src/pausespot.ts';
import { SAVE_TEXT_MAX_CHARS, SAVE_TOO_BIG_TEXT, SaveImportError, parseSaveText } from '../src/savecode.ts';
import {
  MemoryCaches,
  boot,
  click,
  defaultFiles,
  destroyApps,
  fakeFetch,
  pointer,
  until,
  type FakeFetch,
  type FakeFiles,
} from './support/boot.ts';

const happy = (): { setViewport?(v: object): void } | undefined =>
  (window as unknown as { happyDOM?: { setViewport?(v: object): void } }).happyDOM;

let hidden = false;
afterEach(() => {
  destroyApps();
  vi.restoreAllMocks();
  hidden = false;
  happy()?.setViewport?.({ width: 1024, height: 768 });
});
Object.defineProperty(document, 'visibilityState', {
  configurable: true,
  get: () => (hidden ? 'hidden' : 'visible'),
});

const btn = (root: HTMLElement, action: string): HTMLElement | null =>
  root.querySelector(`[data-nv-action="${action}"]`);
const status = (root: HTMLElement): string => root.querySelector('.nvp-offline-status')?.textContent ?? '';
const toast = (root: HTMLElement): string => root.querySelector('.nvp-toast')?.textContent ?? '';
const notice = (root: HTMLElement): string => root.querySelector('.nvp-offline-stale')?.textContent ?? '';
const gameBase = (): string => new URL('./game/', document.baseURI).href;
const back = (): void => void window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
const tick = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** `until` com condição assíncrona (Cache API, armazenamento). */
async function untilAsync(cond: () => Promise<boolean>, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!(await cond())) {
    if (Date.now() - t0 > ms) throw new Error('condição não chegou');
    await tick(10);
  }
}

/** Os arquivos da fixture com a seção mexida (`edit` recebe os slides e o projeto). */
function filesWith(edit: (slides: Slide[], project: Project, files: FakeFiles) => void): FakeFiles {
  const files = defaultFiles();
  const section = files['chapters/demo/main.0.json'] as SectionFile;
  edit(section.slides as Slide[], files['project.json'] as Project, files);
  return files;
}

// ---------------------------------------------------------------------------------------------------------------------
// MAL-02 — código/arquivo de save sem teto de tamanho
// ---------------------------------------------------------------------------------------------------------------------

function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * W18 (correção final): só uma rede de segurança contra TRAVAR (folgada para a máquina cheia — o teto de 400 ms quebrou
 * no portão com os outros grupos: 677 ms). A prova de que a recusa não infla nem lê o JSON é de comportamento: o motivo
 * `tooBig`, o `JSON.parse` que não roda aqui e, no runtime, os bytes que o inflate chega a entregar
 * (`runtime/test/core-w18.test.ts`).
 */
const SANITY_MS = 3000;

describe('MAL-02 — save colado/aberto grande demais', { timeout: 60_000 }, () => {
  it('a bomba de deflate (68 KB que inflariam 50 MB) colada em Carregar › Colar código: recusa curta e rápida', async () => {
    const code = RUNTIME_CONFIG.saveCodePrefix + b64url(deflateSync(new Uint8Array(50 * 1024 * 1024), { level: 9 }));
    expect(code.length).toBeLessThan(100_000);
    const t0 = performance.now();
    let err: unknown = null;
    try {
      parseSaveText(code, 'minimal');
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(SaveImportError);
    expect((err as SaveImportError).reason).toBe('tooBig');
    expect(performance.now() - t0).toBeLessThan(SANITY_MS);
    // pela interface: Carregar › Colar código › Carregar
    const { app, root } = await boot('');
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'load');
    await until(() => btn(root, 'paste-code') !== null);
    click(root, 'paste-code');
    const area = root.querySelector<HTMLTextAreaElement>('[data-nv-action="paste-text"]');
    if (!area) throw new Error('sem a caixa do código');
    area.value = code;
    click(root, 'paste-load');
    expect(root.querySelector('.nvp-paste .nvp-error')?.textContent).toBe(SAVE_TOO_BIG_TEXT);
  });

  it('texto acima do teto: recusa SEM procurar o código nem ler o JSON', () => {
    // um "save" em JSON de 6 MB (o mesmo teto vale para o código no meio de um texto) — feito FORA da medida
    const text = `{"x":"${'a'.repeat(6 * 1024 * 1024)}"}`;
    const parse = vi.spyOn(JSON, 'parse');
    const t0 = performance.now();
    let err: unknown = null;
    try {
      parseSaveText(text, 'minimal');
    } catch (e) {
      err = e;
    }
    const ms = performance.now() - t0;
    expect(parse).not.toHaveBeenCalled(); // antes: lia os 6 MB como JSON
    expect((err as SaveImportError | null)?.reason).toBe('tooBig');
    expect((err as Error).message).toBe(SAVE_TOO_BIG_TEXT);
    expect(SAVE_TEXT_MAX_CHARS).toBeLessThan(text.length);
    expect(ms).toBeLessThan(SANITY_MS);
  });

  it('Importar arquivo grande demais: o aviso, sem ler o arquivo', async () => {
    const { app, root } = await boot('');
    await until(() => app.hooks.screen?.() === 'title');
    const read = vi.fn(() => Promise.resolve(''));
    const file = { size: SAVE_TEXT_MAX_CHARS + 1, text: read } as unknown as Blob;
    await app.importFile(file);
    expect(read).not.toHaveBeenCalled();
    expect(toast(root)).toBe(SAVE_TOO_BIG_TEXT);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// celular-01 — o app sai da frente enquanto o capítulo carrega (rede lenta): o jogo começa PAUSADO
// ---------------------------------------------------------------------------------------------------------------------

/** A fixture com uma TABELA que só chega quando o teste mandar (o começo do capítulo na rede lenta). */
function slowTableBoot(): { files: FakeFiles; deps: PlayerDeps; release: () => void } {
  const files = filesWith((slides, project, f) => {
    project.tables = [{ id: 'cartas', file: 'data/cartas.json' }];
    (f['build.json'] as BuildManifest).tables = { cartas: 'data/cartas.json' };
    f['data/cartas.json'] = [];
    // o 1º slide anda sozinho (o jogo que roda escondido avança sem ninguém tocar)
    const s0 = slides.find((s) => s.id === 'demo.s256') as Slide;
    s0.advance = { onClick: false, afterMs: 300 };
  });
  const net = fakeFetch(files);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  const fetch = (u: string): Promise<Response> => (u.endsWith('data/cartas.json') ? gate.then(() => net(u)) : net(u));
  return { files, deps: { fetch }, release };
}

describe('celular-01 — saiu do app com o capítulo ainda carregando', () => {
  it('a pausa do segundo plano pedida na janela do carregamento vale: o 1º slide entra pausado e não avança', async () => {
    const { files, deps, release } = slowTableBoot();
    const { app, root } = await boot('', { files, deps });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await tick();
    // a janela: tela de jogo, sem slide, jogo ainda parado (as tabelas carregando)
    expect(app.hooks.screen?.()).toBe('game');
    expect(app.hooks.game?.()?.halted).toBe(true);
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    release();
    await until(() => app.hooks.slide() === 'demo.s256');
    await tick(50);
    expect(app.hooks.game?.()?.paused).toBe(true);
    expect(btn(root, 'resume')).not.toBeNull(); // a pausa nativa ("Continuar") esperando a volta do jogador
    await tick(700); // o auto-avanço de 300 ms não roda escondido
    expect(app.hooks.slide()).toBe('demo.s256');
    hidden = false;
    click(root, 'resume');
    await until(() => app.hooks.slide() === 'demo.s257', 3000);
  });

  it('escondido quando o `start` termina (sem evento na janela): o player pausa também', async () => {
    const { files, deps, release } = slowTableBoot();
    const { app, root } = await boot('', { files, deps });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'new-game');
    await tick();
    hidden = true; // sem o evento (o navegador perdeu/atrasou): a conferência do fim do `start` cobre
    release();
    await until(() => app.hooks.slide() === 'demo.s256');
    await tick(50);
    expect(app.hooks.game?.()?.paused).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// celular-02 — Voltar do Android em Capítulos com o download em andamento
// ---------------------------------------------------------------------------------------------------------------------

/** Download em que a IMAGEM fica pendurada até o teste soltar (o meio do download). */
function slowDownload(): { files: FakeFiles; caches: MemoryCaches; net: FakeFetch; deps: PlayerDeps; release(): void } {
  const files = defaultFiles();
  const net = fakeFetch(files);
  const caches = new MemoryCaches();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  // como o fetch do navegador: o download cancelado (sinal abortado) rejeita na hora
  const fetch = (u: string, init?: RequestInit): Promise<Response> =>
    u.endsWith('.webp') && init?.method !== 'HEAD'
      ? new Promise<Response>((resolve, reject) => {
          const signal = init?.signal;
          signal?.addEventListener('abort', () => reject(new DOMException('cancelado', 'AbortError')), { once: true });
          void gate.then(() => (signal?.aborted ? undefined : resolve(net(u))));
        })
      : net(u);
  return { files, caches, net, deps: { offline: { caches, fetch } }, release: () => release() };
}

async function startDownload(root: HTMLElement): Promise<void> {
  click(root, 'chapters');
  await until(() => btn(root, 'offline-download-demo') !== null);
  click(root, 'offline-download-demo');
  // o tamanho já calculado neste aparelho (o `localStorage` de outro teste) baixa sem perguntar
  await until(() => btn(root, 'offline-confirm-demo') !== null || status(root).startsWith('Baixando'));
  if (btn(root, 'offline-confirm-demo')) click(root, 'offline-confirm-demo');
  await until(() => status(root).startsWith('Baixando'));
}

describe('celular-02 — o download de "Baixar capítulo" e o Voltar do Android', () => {
  it('o Voltar do Android em Capítulos cancela o download (como o botão Voltar da tela)', async () => {
    const d = slowDownload();
    const { app, root } = await boot('', { files: d.files, deps: d.deps });
    await until(() => app.hooks.screen?.() === 'title');
    await startDownload(root);
    back();
    await until(() => app.hooks.screen?.() === 'title');
    await until(() => toast(root) === 'Download cancelado');
    d.release();
    await tick(100);
    // nada ficou marcado como baixado e a tela reaberta oferece baixar
    expect(d.caches.keys(OFFLINE_CACHE)).toEqual([]);
    click(root, 'chapters');
    await until(() => btn(root, 'offline-download-demo') !== null);
    expect(status(root)).toBe('Jogar sem internet:');
  });

  it('saiu de Capítulos sem cancelar (Começar): a tela reaberta mostra o progresso e o Cancelar', async () => {
    const d = slowDownload();
    const { app, root } = await boot('', { files: d.files, deps: d.deps });
    await until(() => app.hooks.screen?.() === 'title');
    await startDownload(root);
    click(root, 'chapter-start-demo');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.game?.()?.halt('title');
    await until(() => app.hooks.screen?.() === 'title' && btn(root, 'chapters') !== null);
    click(root, 'chapters');
    await until(() => status(root) !== '' && status(root) !== 'Jogar sem internet: …');
    expect(status(root)).toMatch(/^Baixando… \d+ %/);
    expect(btn(root, 'offline-cancel-demo')).not.toBeNull();
    expect(btn(root, 'offline-download-demo')).toBeNull();
    // o Cancelar da linha reaberta cancela o download de verdade
    click(root, 'offline-cancel-demo');
    await until(() => toast(root) === 'Download cancelado');
    d.release();
    await until(() => btn(root, 'offline-download-demo') !== null);
    expect(d.caches.keys(OFFLINE_CACHE)).toEqual([]);
  });

  it('e termina na linha reaberta: "Baixado"', async () => {
    const d = slowDownload();
    const { app, root } = await boot('', { files: d.files, deps: d.deps });
    await until(() => app.hooks.screen?.() === 'title');
    await startDownload(root);
    click(root, 'chapter-start-demo');
    await until(() => app.hooks.slide() === 'demo.s256');
    await app.hooks.game?.()?.halt('title');
    await until(() => btn(root, 'chapters') !== null);
    click(root, 'chapters');
    await until(() => btn(root, 'offline-cancel-demo') !== null);
    d.release();
    await until(() => status(root).startsWith('Baixado'));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// celular-03 — o ❚❚ por cima da Mochila do HUD do capítulo
// ---------------------------------------------------------------------------------------------------------------------

const MOCHILA = { x: 798, y: 12, w: 146, h: 66 };

/** A fixture com o HUD do capítulo: a Mochila no canto de cima à direita (onde o editor a põe). */
function hudFiles(): FakeFiles {
  return filesWith((slides, project) => {
    const hud: Slide = {
      id: 'demo.s300',
      hidden: true,
      kind: 'system',
      background: { type: 'solid', color: '#000000' },
      advance: { onClick: false },
      objects: [
        {
          id: 'demo.s300/1',
          name: 'Mochila',
          kind: 'shape',
          ...MOCHILA,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#336699' },
          on: { click: [{ do: 'message', text: 'mochila' }] },
        } as Slide['objects'][number],
      ],
    };
    slides.push(hud);
    const ch = project.chapters[0] as Chapter;
    const sec = ch.sections[0] as Chapter['sections'][number];
    sec.slides.push(hud.id);
    sec.hidden = [...(sec.hidden ?? []), hud.id];
    ch.hud = { slide: hud.id };
  });
}

const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

describe('celular-03 — o ❚❚ fica longe dos botões do HUD do capítulo', () => {
  it('celular 16:9 deitado (640×360, sem faixa): o ❚❚ não cobre a Mochila do HUD', async () => {
    const { app } = await boot('', { files: hudFiles() });
    happy()?.setViewport?.({ width: 640, height: 360 });
    window.dispatchEvent(new Event('resize'));
    await until(() => app.hooks.screen?.() === 'title');
    await app.hooks.goto('demo.s257');
    await until(() => app.hooks.slide() === 'demo.s257');
    await until(() => app.hooks.game?.()?.hudView !== null);
    window.dispatchEvent(new Event('resize'));
    const spot = app.hooks.pauseSpot?.();
    expect(spot?.onStage).toBe(true);
    // antes: o canto de cima à direita, 38 % da Mochila coberta (o toque nela abria a pausa)
    expect(spot?.corner).not.toBe('tr');
    expect(overlap(spot?.stageRect ?? MOCHILA, MOCHILA)).toBe(0);
    expect(spot?.blocked).toBe(0);
  });

  it('`hudRects`: todo objeto com toque do HUD conta (mesmo sem `ui`, mesmo num HUD de fala)', () => {
    const view = {
      slide: { advance: { tapAnywhere: true } },
      objects: new Map([
        [
          'h/1',
          {
            object: { id: 'h/1', kind: 'shape', on: { click: [{ do: 'next' }] } },
            baseBounds: () => ({ ...MOCHILA }),
          },
        ],
        ['h/2', { object: { id: 'h/2', kind: 'shape' }, baseBounds: () => ({ x: 0, y: 0, w: 50, h: 50 }) }],
      ]),
    } as unknown as Parameters<typeof hudRects>[0];
    expect(hudRects(view)).toEqual([MOCHILA]);
    expect(hudRects(null)).toEqual([]);
    const g = { viewportW: 640, viewportH: 360, scale: 640 / 960, offsetX: 0, offsetY: 0, size: 44, margin: 6 };
    expect(pauseSpot(g, []).corner).toBe('tr');
    expect(pauseSpot(g, hudRects(view)).corner).toBe('tl');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// celular-04 — Voltar do Android com a caixa "Digitar a senha" aberta
// ---------------------------------------------------------------------------------------------------------------------

function promptFiles(): FakeFiles {
  return filesWith((slides, project) => {
    project.variables = [...project.variables, { name: 'Senha', type: 'string', initial: '', scope: 'series' }];
    const s = slides.find((x) => x.id === 'demo.s257') as Slide;
    s.onEnter = [{ do: 'prompt', variable: 'Senha', title: 'Senha', numeric: true }];
  });
}

describe('celular-04 — Voltar do Android com a caixa de texto do slide aberta', () => {
  it('fecha a caixa como o Cancelar dela — sem a pausa por cima', async () => {
    // a caixa do `onEnter` segura o `start` até a resposta: o toque para jogar não é esperado inteiro
    const { app, root } = await boot('?slide=demo.s257', { files: promptFiles(), tap: false });
    void app.hooks.tapToPlay?.();
    await until(() => root.querySelector('.nvp-modal input') !== null);
    back();
    await tick();
    expect(root.querySelector('.nvp-modal')).toBeNull();
    expect(app.hooks.game?.()?.paused).toBe(false);
    expect(btn(root, 'resume')).toBeNull();
    expect(app.hooks.game?.()?.state.vars['Senha']).toBe('');
    // o Voltar seguinte (sem caixa) abre a pausa, como sempre
    back();
    await until(() => app.hooks.game?.()?.paused === true);
  });

  it('saiu do app com a caixa aberta → voltou → Continuar: o campo volta a ter o foco (o teclado volta)', async () => {
    // a caixa do `onEnter` segura o `start` até a resposta: o toque para jogar não é esperado inteiro
    const { app, root } = await boot('?slide=demo.s257', { files: promptFiles(), tap: false });
    void app.hooks.tapToPlay?.();
    await until(() => root.querySelector('.nvp-modal input') !== null);
    await tick(20);
    const input = root.querySelector<HTMLInputElement>('.nvp-modal input');
    expect(document.activeElement).toBe(input);
    // o Android tira o app da frente (trocar de app para ver a senha): a pausa abre por cima da caixa e o foco sai
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    input?.blur();
    await until(() => btn(root, 'resume') !== null);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    click(root, 'resume');
    expect(app.hooks.game?.()?.paused).toBe(false);
    expect(document.activeElement).toBe(input);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// celular-05 — rolar as Configurações com o dedo em cima da barra de volume
// ---------------------------------------------------------------------------------------------------------------------

async function musicVolume(backend: ReturnType<typeof createMemoryBackend>): Promise<number | undefined> {
  return (await createSaveStore('minimal', backend).profile()).prefs.volume?.music;
}

/**
 * Plantão (fechamento da 2b — pedido 1 da F8.08): com `audioChannels` ligado, projeto SEM áudio mostra o aviso e
 * nenhuma barra; estes testes da barra da Música ganham uma faixa sintética (o arquivo nunca é tocado aqui).
 */
function musicFiles(): FakeFiles {
  const files = defaultFiles();
  const p = files['project.json'] as Project;
  const id = 'ab'.repeat(8);
  p.assets[id] = {
    kind: 'audio',
    mime: 'audio/wav',
    file: `assets/${id}.wav`,
    bytes: 44,
    durationMs: 1000,
    originalName: 'tema.wav',
    origin: [{ file: 'sintetico', part: 'tema.wav' }],
  } as Project['assets'][string];
  p.tracks = [{ id: 'Tema', asset: id, loop: true }];
  return files;
}

describe('celular-05 — barra de volume e o gesto de rolar', () => {
  /** O que o Chromium faz num toque que começa na barra: leva o valor ao ponto do dedo já no início. */
  function touchStartOn(input: HTMLInputElement, value: string): void {
    pointer(input, 'pointerdown', 7, 300, 168);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  it('arrasto VERTICAL começando na barra (rolagem): o volume não muda nem é gravado', async () => {
    const backend = createMemoryBackend();
    const { app, root } = await boot('', { backend, files: musicFiles() });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'settings');
    const music = root.querySelector<HTMLInputElement>('[data-nv-action="volume-music"]');
    if (!music) throw new Error('sem a barra da Música');
    expect(music.value).toBe('100');
    touchStartOn(music, '20');
    pointer(music, 'pointermove', 7, 302, 150);
    pointer(music, 'pointercancel', 7, 302, 120); // o navegador ficou com o gesto: rolagem
    music.dispatchEvent(new Event('touchend', { bubbles: true }));
    music.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(600); // a gravação adiada do arrasto (400 ms) teria acontecido
    expect(music.value).toBe('100');
    expect(await musicVolume(backend)).not.toBe(0.2);
  });

  it('controle: um TOQUE parado na barra e um arrasto na HORIZONTAL mudam o volume (e gravam)', async () => {
    const backend = createMemoryBackend();
    const { app, root } = await boot('', { backend, files: musicFiles() });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'settings');
    const music = root.querySelector<HTMLInputElement>('[data-nv-action="volume-music"]');
    if (!music) throw new Error('sem a barra da Música');
    touchStartOn(music, '40');
    pointer(music, 'pointerup', 7, 300, 168);
    music.dispatchEvent(new Event('touchend', { bubbles: true }));
    music.dispatchEvent(new Event('change', { bubbles: true }));
    await untilAsync(async () => (await musicVolume(backend)) === 0.4);
    expect(await musicVolume(backend)).toBe(0.4);
    await tick(20);
    touchStartOn(music, '45');
    pointer(music, 'pointermove', 7, 340, 170);
    music.value = '70';
    music.dispatchEvent(new Event('input', { bubbles: true }));
    pointer(music, 'pointerup', 7, 360, 170);
    music.dispatchEvent(new Event('touchend', { bubbles: true }));
    music.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(50);
    expect(await musicVolume(backend)).toBe(0.7);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// REG-01 / VER-04 — o capítulo baixado e as republicações
// ---------------------------------------------------------------------------------------------------------------------

/** O jogo publicado com o pedaço da seção com HASH no nome (como o `vnbobo build`), o `builtAt` e a imagem grande. */
function hashedFiles(hash: string, builtAt: string): FakeFiles {
  const files = defaultFiles();
  const chunk = `chapters/demo/main.0.${hash}.json`;
  const manifest = files['build.json'] as BuildManifest;
  manifest.builtAt = builtAt;
  manifest.sections = { 'demo/main': [chunk] };
  // a imagem "pesa" 5 MB no manifesto (o que o plano conta): a pergunta do download mostra a diferença
  const img = manifest.images['b0bddbff73a4d537'];
  if (img) img.bytes = 5 * 1024 * 1024;
  files[chunk] = files['chapters/demo/main.0.json'];
  delete files['chapters/demo/main.0.json'];
  return files;
}
const V1 = '2026-10-20T00:00:00.000Z';
const V2 = '2026-10-22T00:00:00.000Z';

async function downloadDemo(root: HTMLElement): Promise<void> {
  click(root, 'chapters');
  await until(() => btn(root, 'offline-download-demo') !== null);
  click(root, 'offline-download-demo');
  await until(() => btn(root, 'offline-confirm-demo') !== null || status(root).startsWith('Baixado'));
  if (btn(root, 'offline-confirm-demo')) click(root, 'offline-confirm-demo');
  await until(() => status(root).startsWith('Baixado'), 5000);
}

/** v1 baixada e jogada até o demo.s257 (o automático gravado). */
async function downloadedV1(caches: MemoryCaches, backend: ReturnType<typeof createMemoryBackend>): Promise<void> {
  const v1 = hashedFiles('aaaaaaaa', V1);
  const first = await boot('', { files: v1, backend, deps: { offline: { caches, fetch: fakeFetch(v1) } } });
  await until(() => first.app.hooks.screen?.() === 'title');
  await downloadDemo(first.root);
  click(first.root, 'back');
  await until(() => btn(first.root, 'new-game') !== null);
  click(first.root, 'new-game');
  await until(() => first.app.hooks.slide() === 'demo.s256');
  await first.app.hooks.goto('demo.s257');
  await until(() => first.app.hooks.slide() === 'demo.s257');
  await first.app.hooks.game?.()?.flush();
  destroyApps();
}

/** A 1ª visita ONLINE à versão nova: o service worker guarda o par novo no cache de dados. */
async function swStoresPair(caches: MemoryCaches, files: FakeFiles): Promise<void> {
  const data = await caches.open(DATA_CACHE);
  for (const f of ['project.json', 'build.json'])
    await data.put(`${gameBase()}${f}`, new Response(JSON.stringify(files[f])));
}

async function record(caches: MemoryCaches): Promise<OfflineRecord | null> {
  const c = await caches.open(OFFLINE_CACHE);
  const key = caches.keys(OFFLINE_CACHE)[0];
  return key ? ((await (await c.match(key))?.json()) as OfflineRecord) : null;
}

describe('REG-01 — republicação sem mudar o conteúdo do capítulo baixado', () => {
  it('só o `builtAt` mudou: nenhum aviso, "Baixado", sem baixar mídia nem pedaços; sem internet joga a versão nova', async () => {
    const caches = new MemoryCaches();
    const backend = createMemoryBackend();
    await downloadedV1(caches, backend);
    const v2 = hashedFiles('aaaaaaaa', V2); // o mesmo pedaço (mesmo hash), a mesma mídia
    await swStoresPair(caches, v2);
    const net = fakeFetch(v2);
    const online = await boot('', { files: v2, backend, deps: { offline: { caches, fetch: net } } });
    await until(() => online.app.hooks.screen?.() === 'title');
    await untilAsync(async () => (await record(caches))?.builtAt === V2);
    await tick(50);
    expect(notice(online.root)).toBe(''); // antes: "Há uma versão nova do jogo: baixe o capítulo de novo…"
    // nada de mídia nem de pedaço com hash pela rede (só os de nome fixo: o par, o fonts.css)
    expect(net.calls.filter((c) => c.startsWith('media/') || c.startsWith('chapters/'))).toEqual([]);
    // a cópia do par agora é a da v2 (a da v1 saiu)
    expect(caches.keys(PIN_CACHE).every((k) => k.includes(encodeURIComponent(V2)))).toBe(true);
    expect(caches.keys(PIN_CACHE)).toHaveLength(2);
    click(online.root, 'chapters');
    await until(() => status(online.root).startsWith('Baixado'));
    destroyApps();
    // sem internet: abre a versão nova mesmo (não há o que "baixar de novo"), sem aviso, e Continuar joga
    const off = fakeFetch(v2);
    off.offline = true;
    const o = await boot('', {
      files: v2,
      backend,
      deps: { offline: { caches, fetch: off }, fetch: (u: string) => off(u), reachTimeoutMs: 200 },
    });
    await until(() => o.app.hooks.screen?.() === 'title');
    await tick(100);
    expect(notice(o.root)).toBe('');
    click(o.root, 'continue');
    await until(() => o.app.hooks.slide() === 'demo.s257', 5000);
    expect(o.root.querySelector('.nvp-start-error')).toBeNull();
  });

  it('conteúdo mudou de verdade: o aviso diz que sem internet abre a baixada; o "Baixar de novo" pergunta só o que falta', async () => {
    const caches = new MemoryCaches();
    const backend = createMemoryBackend();
    await downloadedV1(caches, backend);
    const v2 = hashedFiles('bbbbbbbb', V2); // o pedaço mudou (outro hash); a imagem (5 MB) é a mesma
    await swStoresPair(caches, v2);
    const net = fakeFetch(v2);
    const online = await boot('', { files: v2, backend, deps: { offline: { caches, fetch: net } } });
    await until(() => online.app.hooks.screen?.() === 'title');
    await until(() => notice(online.root) !== '');
    expect(notice(online.root)).toBe(OFFLINE_STALE_TEXT);
    expect(notice(online.root)).toContain('Sem internet, abre a versão baixada');
    click(online.root, 'chapters');
    await until(() => btn(online.root, 'offline-download-demo') !== null);
    expect(status(online.root)).toBe('Há uma versão nova deste capítulo para baixar.');
    click(online.root, 'offline-download-demo');
    await until(() => btn(online.root, 'offline-confirm-demo') !== null);
    // antes: "Baixar 5,0 MB" (o capítulo inteiro); agora o que falta: o pedaço novo e os de nome fixo
    expect(status(online.root)).toMatch(/^Baixar \d+ KB para jogar sem internet\?/);
    const before = net.calls.length;
    click(online.root, 'offline-confirm-demo');
    await until(() => status(online.root).startsWith('Baixado'));
    expect(net.calls.slice(before).filter((c) => c.startsWith('media/'))).toEqual([]);
  });
});

describe('VER-04 — capítulo baixado numa versão anterior à W17 (sem a cópia do par)', () => {
  /** O download da v1 SEM a cópia do par (como um download feito na W16 ou antes). */
  async function oldDownload(caches: MemoryCaches, backend: ReturnType<typeof createMemoryBackend>): Promise<void> {
    await downloadedV1(caches, backend);
    const pins = await caches.open(PIN_CACHE);
    for (const k of caches.keys(PIN_CACHE)) await pins.delete(k);
  }

  it('conteúdo mudou: o título e a falha sem internet dizem a verdade (baixado numa versão anterior)', async () => {
    const caches = new MemoryCaches();
    const backend = createMemoryBackend();
    await oldDownload(caches, backend);
    const v2 = hashedFiles('bbbbbbbb', V2);
    await swStoresPair(caches, v2);
    const online = await boot('', { files: v2, backend, deps: { offline: { caches, fetch: fakeFetch(v2) } } });
    await until(() => notice(online.root) !== '');
    expect(notice(online.root)).toBe(OFFLINE_STALE_OLD_TEXT);
    destroyApps();
    const off = fakeFetch(v2);
    off.offline = true;
    const o = await boot('', {
      files: v2,
      backend,
      deps: { offline: { caches, fetch: off }, fetch: (u: string) => off(u), reachTimeoutMs: 200 },
    });
    await until(() => o.app.hooks.screen?.() === 'title');
    await until(() => notice(o.root) !== '');
    expect(notice(o.root)).toBe(OFFLINE_STALE_OLD_TEXT);
    click(o.root, 'continue');
    await until(() => o.root.querySelector('.nvp-start-error') !== null, 8000);
    // antes: "Esta parte do jogo ainda não foi baixada. Confira a internet e tente de novo."
    await until(() => (o.root.querySelector('.nvp-start-error .nvp-text')?.textContent ?? '').includes('anterior'));
    expect(o.root.querySelector('.nvp-start-error .nvp-text')?.textContent).toBe(START_ERROR_OLD_DOWNLOAD_TEXT);
  });

  it('controle: conteúdo igual — a visita online adota o download antigo e sem internet ele joga', async () => {
    const caches = new MemoryCaches();
    const backend = createMemoryBackend();
    await oldDownload(caches, backend);
    const v2 = hashedFiles('aaaaaaaa', V2);
    await swStoresPair(caches, v2);
    const online = await boot('', { files: v2, backend, deps: { offline: { caches, fetch: fakeFetch(v2) } } });
    await until(() => online.app.hooks.screen?.() === 'title');
    await untilAsync(async () => (await record(caches))?.builtAt === V2);
    destroyApps();
    const off = fakeFetch(v2);
    off.offline = true;
    const o = await boot('', {
      files: v2,
      backend,
      deps: { offline: { caches, fetch: off }, fetch: (u: string) => off(u), reachTimeoutMs: 200 },
    });
    await until(() => o.app.hooks.screen?.() === 'title');
    click(o.root, 'continue');
    await until(() => o.app.hooks.slide() === 'demo.s257', 5000);
    expect(o.root.querySelector('.nvp-start-error')).toBeNull();
    expect(caches.keys(MEDIA_CACHE).length).toBeGreaterThan(0);
  });
});
