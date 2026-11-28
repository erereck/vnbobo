/**
 * Lado da PÁGINA das ferramentas de imagem (M1): manda pedidos ao Worker (`image-tools.worker.ts`) e espera a
 * resposta de cada um (pelo `id`). Sem Worker (testes em happy-dom, navegador sem Worker de módulo) o MESMO motor
 * roda na página (`createImageToolsEngine` com as dependências dadas).
 *
 * Um cliente para o editor inteiro (`imageToolsClient()`): a janela da ferramenta e o assar da pasta do computador
 * dividem o Worker.
 */
import { browserDeps } from './browser-deps.ts';
import { createImageToolsEngine, type EngineDeps } from './engine.ts';
import type { FromImageWorker, ToImageWorker } from './protocol.ts';

/** O que o cliente usa de um Worker (um falso nos testes). */
export interface WorkerLike {
  postMessage(msg: ToImageWorker): void;
  addEventListener(type: 'message', fn: (e: MessageEvent<FromImageWorker>) => void): void;
  addEventListener(type: 'error', fn: (e: ErrorEvent) => void): void;
  terminate(): void;
}

/** Pedido sem o `id` (o cliente numera). */
export type ImageToolsRequest = ToImageWorker extends infer T
  ? T extends { id: number }
    ? Omit<T, 'id'>
    : never
  : never;

export interface ImageToolsClient {
  request(msg: ImageToolsRequest): Promise<FromImageWorker>;
  /** Número para uma sessão nova (uma imagem aberta na janela). */
  newSession(): number;
  /** Roda num Worker de verdade? */
  readonly usesWorker: boolean;
  dispose(): void;
}

export interface ClientOptions {
  /** Cria o Worker (`null` = rodar na página). Padrão: o do Vite, se houver `Worker`. */
  createWorker?: () => WorkerLike | null;
  /** Dependências do motor quando roda na página (padrão: as do navegador). */
  deps?: () => EngineDeps;
}

export function defaultWorker(): WorkerLike | null {
  if (typeof Worker !== 'function' || typeof window === 'undefined' || import.meta.env.MODE === 'test') return null;
  try {
    return new Worker(new URL('./image-tools.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
  } catch {
    return null;
  }
}

/** Worker "de mentira" que roda o motor na página (mesma conversa, respostas assíncronas). */
function inlineWorker(deps: EngineDeps): WorkerLike {
  const engine = createImageToolsEngine(deps);
  const listeners: ((e: MessageEvent<FromImageWorker>) => void)[] = [];
  return {
    postMessage(msg) {
      void engine.handle(msg).then(({ reply }) => {
        for (const fn of listeners) fn({ data: reply } as MessageEvent<FromImageWorker>);
      });
    },
    addEventListener(type: string, fn: unknown) {
      if (type === 'message') listeners.push(fn as (e: MessageEvent<FromImageWorker>) => void);
    },
    terminate() {
      listeners.length = 0;
    },
  };
}

export function createImageToolsClient(opts: ClientOptions = {}): ImageToolsClient {
  const real = (opts.createWorker ?? defaultWorker)();
  const worker = real ?? inlineWorker((opts.deps ?? browserDeps)());
  let seq = 0;
  let sessions = 0;
  const pending = new Map<number, (r: FromImageWorker) => void>();
  worker.addEventListener('message', (e: MessageEvent<FromImageWorker>) => {
    const done = pending.get(e.data.id);
    if (!done) return;
    pending.delete(e.data.id);
    done(e.data);
  });
  worker.addEventListener('error', (e: ErrorEvent) => {
    for (const [id, done] of pending) done({ type: 'error', id, message: e.message || 'o Worker parou' });
    pending.clear();
  });
  return {
    usesWorker: real !== null,
    newSession: () => ++sessions,
    request(msg) {
      const id = ++seq;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        worker.postMessage({ ...msg, id } as ToImageWorker);
      });
    },
    dispose() {
      for (const [id, done] of pending) done({ type: 'error', id, message: 'fechado' });
      pending.clear();
      worker.terminate();
    },
  };
}

/** Lê os bytes de uma imagem pela URL de mídia da fonte (servidor, pasta, `blob:` pendente). */
export type ImageLoader = (url: string) => Promise<Blob>;

const fetchImage: ImageLoader = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`não foi possível ler a imagem (HTTP ${r.status})`);
  return r.blob();
};

let loader: ImageLoader = fetchImage;

/** Bytes da imagem que a janela abre (o `fetch` de sempre; os testes trocam por `setImageLoader`). */
export function loadImageBlob(url: string): Promise<Blob> {
  return loader(url);
}

/** Troca a leitura dos bytes (testes em happy-dom, onde a URL `memory://` não tem `fetch`). `null` = o padrão. */
export function setImageLoader(fn: ImageLoader | null): void {
  loader = fn ?? fetchImage;
}

let shared: ImageToolsClient | null = null;

/** O cliente do editor (criado na 1ª vez que alguém precisa). */
export function imageToolsClient(): ImageToolsClient {
  shared ??= createImageToolsClient();
  return shared;
}

/** Troca o cliente do editor (testes: o motor na página com dependências de teste). `null` = volta ao padrão. */
export function setImageToolsClient(c: ImageToolsClient | null): void {
  if (shared && shared !== c) shared.dispose();
  shared = c;
}
