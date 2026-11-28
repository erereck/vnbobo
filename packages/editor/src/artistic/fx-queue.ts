/**
 * FILA das imagens pequenas da aba Efeitos Artísticos (miniaturas da galeria e prévia do palco), num Worker PRÓPRIO
 * das ferramentas de imagem (`image-tools/engine.ts`: `fxBase` + `fxApply`) — assar um efeito pesado nunca trava a
 * página, e a fila do palco (`color-bake.ts`, no Worker compartilhado) não espera as 64 miniaturas.
 *
 * - BASE: a imagem do alvo decodificada UMA vez, com as operações de cor não artísticas, reduzida (`maxPixels`) e
 *   guardada no Worker pelo `token` (o Worker esquece as mais antigas: a fila manda de novo, uma vez);
 * - PEDIDO: `fxApply` com os efeitos; prioridade menor sai antes (prévia do palco = 0, miniatura à vista = 1, fora da
 *   vista = 2); um de cada vez no Worker, para a prioridade valer; `cancel()` tira da fila o que ainda não saiu.
 *
 * Os resultados ficam em cache (URL `blob:` por token + efeitos, a usada há mais tempo sai e tem a URL solta).
 */
import type { AssetId, ColorOp } from '@vnbobo/format';
import { createImageToolsClient, type ImageToolsClient } from '../image-tools/client.ts';
import { FX_BASE_MISSING } from '../image-tools/protocol.ts';

export const FX_QUEUE = Object.freeze({
  /** Miniatura da galeria: px da base (≈ 160 × 120). */
  thumbPixels: 19_200,
  /** Prévia do palco (docs/EFEITOS_ARTISTICOS.md §3.2: ≤ 0,5 MP). */
  previewPixels: 500_000,
  /** Imagens prontas guardadas. */
  cacheEntries: 240,
  /** Pedidos ao Worker ao mesmo tempo (1 = a prioridade vale de verdade). */
  inFlight: 1,
});

/** De onde vem a base: os bytes do asset (e as cores não artísticas) ou a amostra sintética. */
export interface FxSource {
  /** Nome estável da base (asset + operações de base + tamanho). */
  token: string;
  /** Bytes do asset (ausente = amostra). */
  load?: () => Promise<Blob>;
  asset?: AssetId;
  baseOps: readonly ColorOp[];
  mime?: string;
  maxPixels: number;
}

export interface FxResult {
  url: string;
  w: number;
  h: number;
  /** Tempo no Worker (ms). */
  ms: number;
}

interface Job {
  key: string;
  source: FxSource;
  ops: readonly ColorOp[];
  priority: number;
  seq: number;
  done: (r: FxResult | null) => void;
  cancelled: boolean;
}

export interface FxQueueDeps {
  client: () => ImageToolsClient;
  createUrl(b: Blob): string;
  revokeUrl(u: string): void;
}

export interface FxQueue {
  /** A imagem com `ops` (do cache ou da fila). `null` = cancelado/falhou. */
  render(
    source: FxSource,
    ops: readonly ColorOp[],
    priority: number,
  ): { promise: Promise<FxResult | null>; cancel(): void };
  /** Já pronta (sem pedir)? */
  cached(source: FxSource, ops: readonly ColorOp[]): FxResult | undefined;
  /** Muda a prioridade de um pedido que ainda espera. */
  reprioritize(source: FxSource, ops: readonly ColorOp[], priority: number): void;
  /** Esvazia a fila (não o cache). */
  clearQueue(): void;
  stats(): { cached: number; queued: number; running: number; renders: number; workerMs: number };
  dispose(): void;
}

export const fxKey = (source: FxSource, ops: readonly ColorOp[]): string => `${source.token}#${JSON.stringify(ops)}`;

export function createFxQueue(over: Partial<FxQueueDeps> = {}): FxQueue {
  let client: ImageToolsClient | null = null;
  const deps: FxQueueDeps = {
    client: () => (client ??= createImageToolsClient()),
    createUrl: (b) => URL.createObjectURL(b),
    revokeUrl: (u) => URL.revokeObjectURL(u),
    ...over,
  };
  const cache = new Map<string, FxResult>();
  const bases = new Map<string, Promise<boolean>>();
  const waiting: Job[] = [];
  const shared = new Map<string, Job[]>();
  let running = 0;
  let seq = 0;
  let renders = 0;
  let workerMs = 0;
  let disposed = false;

  const put = (key: string, r: FxResult): void => {
    cache.set(key, r);
    for (const [k, v] of cache) {
      if (cache.size <= FX_QUEUE.cacheEntries) break;
      cache.delete(k);
      deps.revokeUrl(v.url);
    }
  };

  const ensureBase = (s: FxSource, force = false): Promise<boolean> => {
    let p = force ? undefined : bases.get(s.token);
    if (!p) {
      p = (async () => {
        const blob = s.load ? await s.load() : undefined;
        const r = await deps.client().request({
          type: 'fxBase',
          token: s.token,
          ...(blob ? { blob } : {}),
          ops: s.baseOps,
          ...(s.mime ? { mime: s.mime } : {}),
          maxPixels: s.maxPixels,
        });
        if (r.type !== 'fxBased') throw new Error(r.type === 'error' ? r.message : 'resposta inesperada');
        return true;
      })().catch(() => {
        bases.delete(s.token);
        return false;
      });
      bases.set(s.token, p);
    }
    return p;
  };

  const runJob = async (job: Job): Promise<FxResult | null> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!(await ensureBase(job.source, attempt > 0))) return null;
      const r = await deps.client().request({ type: 'fxApply', token: job.source.token, ops: job.ops });
      if (r.type === 'fxApplied') {
        workerMs += r.ms;
        renders++;
        return { url: deps.createUrl(r.blob), w: r.w, h: r.h, ms: r.ms };
      }
      if (r.type === 'error' && r.message === FX_BASE_MISSING) continue;
      return null;
    }
    return null;
  };

  const pump = (): void => {
    while (!disposed && running < FX_QUEUE.inFlight && waiting.length) {
      waiting.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      const job = waiting.shift() as Job;
      // o pedido da fila serve a todos que esperam a mesma imagem; ninguém mais esperando = pula
      if (!shared.get(job.key)?.length) {
        shared.delete(job.key);
        continue;
      }
      running++;
      void runJob(job)
        .catch(() => null)
        .then((r) => {
          running--;
          const all = shared.get(job.key) ?? [];
          shared.delete(job.key);
          if (r && !disposed) put(job.key, r);
          for (const j of all) j.done(disposed ? null : r);
          pump();
        });
    }
  };

  return {
    render(source, ops, priority) {
      const key = fxKey(source, ops);
      const hit = cache.get(key);
      if (hit) {
        cache.delete(key);
        cache.set(key, hit);
        return { promise: Promise.resolve(hit), cancel: () => undefined };
      }
      let resolve!: (r: FxResult | null) => void;
      const promise = new Promise<FxResult | null>((r) => (resolve = r));
      const job: Job = { key, source, ops, priority, seq: ++seq, done: resolve, cancelled: false };
      const same = shared.get(key);
      if (same) {
        same.push(job);
        // quem espera o mesmo resultado sobe a prioridade do pedido que já está na fila
        const queued = waiting.find((j) => j.key === key);
        if (queued && priority < queued.priority) queued.priority = priority;
      } else {
        shared.set(key, [job]);
        waiting.push(job);
        pump();
      }
      return {
        promise,
        cancel: () => {
          job.cancelled = true;
          const list = shared.get(key);
          if (!list) return;
          const rest = list.filter((j) => j !== job);
          job.done(null);
          if (rest.length) {
            shared.set(key, rest);
            return;
          }
          const i = waiting.findIndex((j) => j.key === key);
          if (i >= 0) {
            waiting.splice(i, 1);
            shared.delete(key);
          } else shared.set(key, rest); // já no Worker: o resultado entra no cache
        },
      };
    },
    cached(source, ops) {
      return cache.get(fxKey(source, ops));
    },
    reprioritize(source, ops, priority) {
      const key = fxKey(source, ops);
      const j = waiting.find((x) => x.key === key);
      if (j) j.priority = priority;
    },
    clearQueue() {
      for (const j of waiting.splice(0)) {
        for (const x of shared.get(j.key) ?? []) x.done(null);
        shared.delete(j.key);
      }
    },
    stats: () => ({ cached: cache.size, queued: waiting.length, running, renders, workerMs }),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const j of waiting.splice(0)) j.done(null);
      shared.clear();
      for (const r of cache.values()) deps.revokeUrl(r.url);
      cache.clear();
      bases.clear();
      client?.dispose();
      client = null;
    },
  };
}

let shared: FxQueue | null = null;

/** A fila do editor (criada na 1ª vez). */
export function fxQueue(): FxQueue {
  shared ??= createFxQueue();
  return shared;
}

/** Troca a fila do editor (testes). `null` = volta ao padrão na próxima chamada. */
export function setFxQueue(q: FxQueue | null): void {
  if (shared && shared !== q) shared.dispose();
  shared = q;
}
