/**
 * Lado da PÁGINA do Mapa do Jogo (F6, L09): manda ao Worker do mapa (`map.worker.ts`) só o que mudou desde a última
 * vez e pede o grafo + layout — o molde do runner do Verificar (E13, `verify/runner.ts`):
 *
 * - documento imutável: slide com referência diferente da última enviada = mudou; a 1ª vez manda tudo, as
 *   seguintes só os slides tocados (e o `project` se mudou) — reabrir o mapa sem editar não clona nada;
 * - envio em LOTES com uma volta da fila entre eles: o `postMessage` clona o lote na hora, NA PÁGINA (o SUB tem
 *   ~17 MB de slides — de uma vez seria uma tarefa longa);
 * - um pedido de cada vez (fila); Worker que morre ou perde a conta = recomeça mandando tudo;
 * - sem `Worker` (happy-dom, Node) o MESMO motor roda na página.
 */
import type { ChapterId, Project, SectionId, Slide, SlideId } from '@vnbobo/format';
import { workerStoppedText } from '../io/stale.ts';
import type { EditorDoc } from '../doc/model.ts';
import { createMapEngine } from './engine.ts';
import type { MapResult } from './model.ts';
import type { FromMapWorker, ToMapWorker } from './protocol.ts';

/** O que o runner usa de um Worker (um falso nos testes). */
export interface MapWorkerLike {
  postMessage(msg: ToMapWorker): void;
  addEventListener(type: 'message', fn: (e: MessageEvent<FromMapWorker>) => void): void;
  addEventListener(type: 'error', fn: (e: ErrorEvent) => void): void;
  terminate(): void;
}

export interface MapRunStats {
  /** Slides enviados nesta vez (os que mudaram) e em quantos lotes. */
  readonly sent: number;
  readonly batches: number;
  /** No Worker (`true`) ou na página. */
  readonly worker: boolean;
  /** Tempo total (ms), do pedido ao resultado, e só o envio dos lotes. */
  readonly ms: number;
  readonly sendMs: number;
}

export interface MapRunner {
  run(
    doc: EditorDoc,
    chapter: ChapterId | null,
    section: SectionId | null,
  ): Promise<{ result: MapResult; stats: MapRunStats }>;
  /** Esquece o que foi enviado (outro projeto): a próxima vez manda tudo. */
  forget(): void;
  dispose(): void;
}

export interface MapRunnerOptions {
  /** Cria o Worker (`null` = rodar na página). Padrão: o `map.worker.ts` do Vite, se houver `Worker`. */
  createWorker?: () => MapWorkerLike | null;
  /** Slides por lote (padrão 64, como o Verificar). */
  batchSlides?: number;
  /** Folga entre lotes (padrão: uma volta da fila de mensagens). */
  yieldFn?: () => Promise<void>;
}

function macrotask(): Promise<void> {
  if (typeof MessageChannel === 'function') {
    return new Promise((done) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => {
        ch.port1.close();
        done();
      };
      ch.port2.postMessage(0);
    });
  }
  return new Promise((done) => setTimeout(done, 0));
}

/** O Worker do Vite, quando o ambiente tem `Worker` (no happy-dom/Node não há: roda na página). */
export function defaultMapWorker(): MapWorkerLike | null {
  if (typeof Worker !== 'function' || typeof window === 'undefined' || import.meta.env.MODE === 'test') return null;
  try {
    return new Worker(new URL('./map.worker.ts', import.meta.url), { type: 'module' }) as unknown as MapWorkerLike;
  } catch {
    return null;
  }
}

/** Worker "de mentira": o motor na própria página, respostas assíncronas. */
function inlineWorker(): MapWorkerLike {
  const engine = createMapEngine();
  const listeners: ((e: MessageEvent<FromMapWorker>) => void)[] = [];
  return {
    postMessage(msg) {
      const reply = engine.handle(msg);
      if (reply)
        void Promise.resolve().then(() => {
          for (const fn of listeners) fn({ data: reply } as MessageEvent<FromMapWorker>);
        });
    },
    addEventListener(type: string, fn: unknown) {
      if (type === 'message') listeners.push(fn as (e: MessageEvent<FromMapWorker>) => void);
    },
    terminate() {
      listeners.length = 0;
    },
  };
}

export function createMapRunner(opts: MapRunnerOptions = {}): MapRunner {
  const batch = Math.max(1, opts.batchSlides ?? 64);
  const pause = opts.yieldFn ?? macrotask;
  let worker: MapWorkerLike | null = null;
  let usesWorker = false;
  let sentProject: Project | null = null;
  const sent = new Map<SlideId, Slide>();
  let seq = 0;
  const pending = new Map<number, { ok(r: MapResult): void; fail(e: Error): void }>();
  let queue: Promise<unknown> = Promise.resolve();
  let lastError = '';

  const fail = (message: string): void => {
    for (const p of pending.values()) p.fail(new Error(message));
    pending.clear();
  };

  const ensure = (): MapWorkerLike => {
    if (worker) return worker;
    const real = (opts.createWorker ?? defaultMapWorker)();
    usesWorker = real !== null;
    const w = real ?? inlineWorker();
    w.addEventListener('message', (e: MessageEvent<FromMapWorker>) => {
      const msg = e.data;
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.type === 'result') p.ok(msg.result);
      else p.fail(new Error(msg.message));
    });
    w.addEventListener('error', (e: ErrorEvent) => {
      // só o Worker ATUAL (um antigo, já trocado, não zera o novo)
      if (worker !== w) return;
      w.terminate();
      worker = null;
      sentProject = null;
      sent.clear();
      lastError = workerStoppedText('O Mapa do Jogo', e.message);
      fail(lastError);
    });
    worker = w;
    return w;
  };

  async function once(
    doc: EditorDoc,
    chapter: ChapterId | null,
    section: SectionId | null,
    retry = true,
  ): Promise<{ result: MapResult; stats: MapRunStats }> {
    const t0 = performance.now();
    const w = ensure();
    const restart = async (): Promise<{ result: MapResult; stats: MapRunStats }> => {
      if (!retry) throw new Error(lastError || 'O Mapa do Jogo parou.');
      const again = await once(doc, chapter, section, false);
      return { result: again.result, stats: { ...again.stats, ms: performance.now() - t0 } };
    };
    if (doc.project !== sentProject) {
      w.postMessage({ type: 'project', project: doc.project });
      sentProject = doc.project;
    }
    const changed: Slide[] = [];
    for (const [id, s] of Object.entries(doc.slides)) if (s && sent.get(id) !== s) changed.push(s);
    if (sent.size > Object.keys(doc.slides).length)
      for (const id of [...sent.keys()]) if (!doc.slides[id]) sent.delete(id);
    let batches = 0;
    for (let i = 0; i < changed.length; i += batch) {
      const part = changed.slice(i, i + batch);
      w.postMessage({ type: 'slides', slides: part });
      for (const s of part) sent.set(s.id, s);
      batches++;
      if (i + batch < changed.length) {
        await pause();
        // o Worker morreu NA PAUSA (o `error` já zerou `worker` e a conta do enviado): o resto iria para um Worker
        // terminado e a resposta do `run` nunca viria — a fila travava e todo pedido seguinte ficava em "Montando o
        // mapa…" (achado do verificador). Recomeça uma vez num Worker novo, mandando tudo; de novo = falha.
        if (worker !== w) return restart();
      }
    }
    if (worker !== w) return restart();
    const sendMs = performance.now() - t0;
    const id = ++seq;
    const result = await new Promise<MapResult>((ok, failRun) => {
      pending.set(id, { ok, fail: failRun });
      w.postMessage({ type: 'run', id, chapter, section });
    });
    let absent = 0;
    for (const c of doc.project.chapters)
      for (const sec of c.sections) for (const sid of sec.slides) if (!doc.slides[sid]) absent++;
    if (result.missing > absent) {
      // a conta do que foi enviado se perdeu (o Worker foi recriado): manda tudo de novo
      sentProject = null;
      sent.clear();
      w.postMessage({ type: 'reset' });
      if (retry) {
        const again = await once(doc, chapter, section, false);
        return { result: again.result, stats: { ...again.stats, ms: performance.now() - t0 } };
      }
    }
    return {
      result,
      stats: { sent: changed.length, batches, worker: usesWorker, ms: performance.now() - t0, sendMs },
    };
  }

  return {
    run(doc, chapter, section) {
      const r = queue.then(() => once(doc, chapter, section));
      queue = r.catch(() => undefined);
      return r;
    },
    forget() {
      sentProject = null;
      sent.clear();
      worker?.postMessage({ type: 'reset' });
    },
    dispose() {
      worker?.terminate();
      worker = null;
      sentProject = null;
      sent.clear();
      fail('Mapa do Jogo encerrado.');
    },
  };
}
