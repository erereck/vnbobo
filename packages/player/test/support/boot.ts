/**
 * Apoio dos testes happy-dom do player (G7): a fixture `minimal` servida por um `fetch` FALSO (com
 * `json()`, `text()`, `arrayBuffer()` e cabeçalhos — o download offline usa), áudio falso e o
 * `bootPlayer` com dependências trocáveis. Projeto/seção podem ser trocados por teste (`files`).
 */
import type { BuildManifest, Project, SectionFile } from '@vnbobo/format';
import { createMemoryBackend, type AudioContextLike, type KeyValueBackend } from '@vnbobo/runtime';
import project from '../../../format/fixtures/minimal/project.json' with { type: 'json' };
import section from '../../../format/fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import { bootPlayer, parsePlayerUrl, type PlayerApp, type PlayerDeps } from '../../src/index.ts';

export const fixtureManifest: BuildManifest = {
  format: 'novelo-build/1',
  projectId: 'minimal',
  builtAt: '2026-10-12T00:00:00.000Z',
  engineVersion: '0.0.0',
  images: {
    b0bddbff73a4d537: { file: 'media/b0bddbff73a4d537.webp', mime: 'image/webp', bytes: 10, w: 4, h: 4 },
  },
  media: {},
  fontsCss: 'fonts/fonts.css',
  sections: { 'demo/main': ['chapters/demo/main.0.json'] },
  chunkSlides: 50,
  tables: {},
  totalBytes: 10,
};

/** Cópias frescas da fixture (o teste pode mexer à vontade). */
export function fixtureProject(): Project {
  return JSON.parse(JSON.stringify(project)) as Project;
}
export function fixtureSection(): SectionFile {
  return JSON.parse(JSON.stringify(section)) as SectionFile;
}

/** Arquivos servidos (relativos a `game/`): JSON (objeto) ou texto/binário (string). */
export type FakeFiles = Record<string, unknown>;

export function defaultFiles(): FakeFiles {
  return {
    'project.json': fixtureProject(),
    'build.json': JSON.parse(JSON.stringify(fixtureManifest)) as BuildManifest,
    'chapters/demo/main.0.json': fixtureSection(),
    'fonts/fonts.css': "@font-face{font-family:X;src:url('x.woff2') format('woff2')}",
    'fonts/x.woff2': 'WOFF2',
    'media/b0bddbff73a4d537.webp': 'RIFFWEBP',
  };
}

export interface FakeFetch {
  (url: string, init?: RequestInit): Promise<Response>;
  /** URLs pedidas (sem a base). */
  calls: string[];
  /** Desliga a "rede" (falha como `fetch` offline). */
  offline: boolean;
}

/** `fetch` falso que responde `Response` de verdade (happy-dom tem `Response`). */
export function fakeFetch(files: FakeFiles): FakeFetch {
  const f = ((url: string): Promise<Response> => {
    const key = url.replace(/^.*\/game\//, '');
    f.calls.push(key);
    if (f.offline) return Promise.reject(new TypeError('Failed to fetch'));
    const body = files[key];
    if (body === undefined) return Promise.resolve(new Response('não achou', { status: 404 }));
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return Promise.resolve(
      new Response(text, { status: 200, headers: { 'content-length': String(new TextEncoder().encode(text).length) } }),
    );
  }) as FakeFetch;
  f.calls = [];
  f.offline = false;
  return f;
}

export function fakeAudioContext(): AudioContextLike {
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
  return {
    state: 'running',
    currentTime: 0,
    destination: {},
    resume: () => Promise.resolve(),
    suspend: () => Promise.resolve(),
    close: () => Promise.resolve(),
    createGain: () => ({ gain: param(), connect() {} }),
    decodeAudioData: () => Promise.resolve({}),
    createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
    createMediaElementSource: () => ({ connect() {} }),
  } as unknown as AudioContextLike;
}

/** Cache API em memória (`CacheStorage` mínimo do download offline). */
export class MemoryCaches {
  readonly stores = new Map<string, Map<string, Response>>();
  open(name: string): Promise<{
    match(url: string): Promise<Response | undefined>;
    put(url: string, res: Response): Promise<void>;
    delete(url: string): Promise<boolean>;
  }> {
    let m = this.stores.get(name);
    if (!m) {
      m = new Map();
      this.stores.set(name, m);
    }
    const store = m;
    return Promise.resolve({
      match: (url: string) => Promise.resolve(store.get(url)?.clone()),
      put: async (url: string, res: Response) => {
        // como a Cache API: guarda o corpo (lido agora)
        const buf = await res.arrayBuffer();
        store.set(url, new Response(buf, { status: res.status, headers: res.headers }));
      },
      delete: (url: string) => Promise.resolve(store.delete(url)),
    });
  }
  keys(name: string): string[] {
    return [...(this.stores.get(name)?.keys() ?? [])];
  }
}

export interface Booted {
  app: PlayerApp;
  root: HTMLElement;
  fetch: FakeFetch;
  backend: KeyValueBackend;
}

const apps: PlayerApp[] = [];

/** Fecha os apps abertos (chame no `afterEach`). */
export function destroyApps(): void {
  for (const a of apps.splice(0)) a.destroy();
  document.body.innerHTML = '';
}

export async function boot(
  search: string,
  opts: { files?: FakeFiles; deps?: PlayerDeps; backend?: KeyValueBackend; tap?: boolean } = {},
): Promise<Booted> {
  const root = document.createElement('div');
  root.style.width = '800px';
  root.style.height = '360px';
  document.body.appendChild(root);
  const files = opts.files ?? defaultFiles();
  const fetch = fakeFetch(files);
  const backend = opts.backend ?? createMemoryBackend();
  const app = await bootPlayer({
    root,
    params: parsePlayerUrl(search),
    deps: {
      fetch: (u: string) => fetch(u),
      backend,
      audioContext: fakeAudioContext,
      skipTransitions: true,
      fonts: false,
      offline: null,
      ...opts.deps,
    },
  });
  apps.push(app);
  await app.hooks.ready;
  if (opts.tap !== false) await app.hooks.tapToPlay?.();
  return { app, root, fetch, backend };
}

export const click = (root: HTMLElement, action: string): void => {
  const b = root.querySelector(`[data-nv-action="${action}"]`) as HTMLButtonElement | null;
  if (!b) throw new Error(`botão ${action} não está na tela (${root.textContent?.slice(0, 300)})`);
  b.click();
};

export async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('condição não chegou');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** Evento de ponteiro (happy-dom) com id e posição. */
export function pointer(
  el: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  id: number,
  x = 0,
  y = 0,
  pointerType = 'touch',
): void {
  el.dispatchEvent(
    new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, pointerType, bubbles: true, cancelable: true }),
  );
}
