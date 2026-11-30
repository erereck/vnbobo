/**
 * Lado da PÁGINA do Verificar Jogo (E13): manda ao Worker só o que mudou desde a última verificação e
 * pede o resultado. Critério do PLANO_F4: "Verificar no SUB inteiro < 3 s sem travar a interface".
 *
 * - O documento é imutável: slide com referência diferente da última enviada = mudou. A 1ª
 *   verificação manda tudo; as seguintes, só os slides tocados (e o `project` se mudou).
 * - O envio vai em LOTES (`batchSlides`) com uma folga entre eles (`yieldFn`): o `postMessage` clona
 *   o lote na hora, NA PÁGINA — o SUB inteiro (~45 MB de slides) de uma vez seria uma tarefa longa.
 * - Uma verificação de cada vez (fila): a 2ª espera a 1ª e já sai com o documento mais novo.
 * - Sem Worker (testes em happy-dom, navegador sem Worker de módulo) o MESMO motor roda na página.
 */
import type { Project, Slide, SlideId } from '@vnbobo/format';
import { workerStoppedText } from '../io/stale.ts';
import type { EditorDoc } from '../doc/model.ts';
import { scriptVarsOf } from '../code/exports.ts';
import { createVerifyEngine } from './engine.ts';
import type { EngineResult, FromVerifyWorker, ToVerifyWorker } from './protocol.ts';

/** O que o runner usa de um Worker (um falso nos testes). */
export interface WorkerLike {
  postMessage(msg: ToVerifyWorker): void;
  addEventListener(type: 'message', fn: (e: MessageEvent<FromVerifyWorker>) => void): void;
  addEventListener(type: 'error', fn: (e: ErrorEvent) => void): void;
  terminate(): void;
}

export interface VerifyProgress {
  /** Slides enviados nesta verificação / a enviar. */
  readonly sent: number;
  readonly total: number;
  readonly phase: 'send' | 'verify';
}

export interface VerifyRunOptions {
  onProgress?(p: VerifyProgress): void;
  /** Relógio do relatório (testes). */
  now?: number;
}

export interface VerifyRunStats {
  /** Slides enviados (os que mudaram). */
  readonly sent: number;
  /** Lotes enviados. */
  readonly batches: number;
  /** Na Worker (`true`) ou na página. */
  readonly worker: boolean;
  /** Tempo total (ms), do pedido ao resultado. */
  readonly ms: number;
}

export interface VerifyRunner {
  verify(doc: EditorDoc, opts?: VerifyRunOptions): Promise<{ result: EngineResult; stats: VerifyRunStats }>;
  /** Esquece o que foi enviado (projeto fechado): a próxima verificação manda tudo. */
  forget(): void;
  dispose(): void;
}

export interface RunnerOptions {
  /** Cria o Worker (`null` = rodar na página). Padrão: o `verify.worker.ts` do Vite, se houver `Worker`. */
  createWorker?: () => WorkerLike | null;
  /** Slides por lote (padrão 64 — ~1 MB clonado no SUB, poucos ms por lote). */
  batchSlides?: number;
  /** Folga entre lotes (padrão: uma volta da fila de mensagens). */
  yieldFn?: () => Promise<void>;
}

/** Uma volta da fila de tarefas sem o atraso mínimo do `setTimeout` encadeado. */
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
export function defaultWorker(): WorkerLike | null {
  if (typeof Worker !== 'function' || typeof window === 'undefined' || import.meta.env.MODE === 'test') return null;
  try {
    return new Worker(new URL('./verify.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
  } catch {
    return null;
  }
}

/** Worker "de mentira" que roda o motor na própria página (mesma conversa, respostas assíncronas). */
function inlineWorker(): WorkerLike {
  const engine = createVerifyEngine();
  const listeners: ((e: MessageEvent<FromVerifyWorker>) => void)[] = [];
  return {
    postMessage(msg) {
      const reply = engine.handle(msg);
      if (reply) {
        void Promise.resolve().then(() => {
          for (const fn of listeners) fn({ data: reply } as MessageEvent<FromVerifyWorker>);
        });
      }
    },
    addEventListener(type: string, fn: unknown) {
      if (type === 'message') listeners.push(fn as (e: MessageEvent<FromVerifyWorker>) => void);
    },
    terminate() {
      listeners.length = 0;
    },
  };
}

export function createVerifyRunner(opts: RunnerOptions = {}): VerifyRunner {
  const batch = Math.max(1, opts.batchSlides ?? 64);
  const pause = opts.yieldFn ?? macrotask;
  let worker: WorkerLike | null = null;
  let usesWorker = false;
  let sentProject: Project | null = null;
  const sent = new Map<SlideId, Slide>();
  /** F6 (L10): as opções mandadas (tabelas lidas por referência; variáveis dos scripts por valor). */
  let sentOptions: { data: unknown; vars: string } | null = null;
  let seq = 0;
  const pending = new Map<number, { ok(r: EngineResult): void; fail(e: Error): void }>();
  let queue: Promise<unknown> = Promise.resolve();

  const fail = (message: string): void => {
    for (const p of pending.values()) p.fail(new Error(message));
    pending.clear();
  };

  const ensure = (): WorkerLike => {
    if (worker) return worker;
    const real = (opts.createWorker ?? defaultWorker)();
    usesWorker = real !== null;
    const w = real ?? inlineWorker();
    w.addEventListener('message', (e: MessageEvent<FromVerifyWorker>) => {
      const msg = e.data;
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.type === 'result') p.ok(msg.result);
      else p.fail(new Error(msg.message));
    });
    w.addEventListener('error', (e: ErrorEvent) => {
      // o Worker morreu (erro de carga, falta de memória): perde a conta do que tinha — recomeça do zero
      worker?.terminate();
      worker = null;
      sentProject = null;
      sentOptions = null;
      sent.clear();
      fail(workerStoppedText('O verificador', e.message));
    });
    worker = w;
    return w;
  };

  async function once(
    doc: EditorDoc,
    o: VerifyRunOptions,
    retry = true,
  ): Promise<{ result: EngineResult; stats: VerifyRunStats }> {
    const t0 = performance.now();
    const w = ensure();
    if (doc.project !== sentProject) {
      w.postMessage({ type: 'project', project: doc.project });
      sentProject = doc.project;
    }
    // F6 (L10 — Pedido 2 da L03): as tabelas JÁ LIDAS e as variáveis que os scripts carregados leem/escrevem
    const scriptVars = scriptVarsOf(doc);
    const vars = JSON.stringify(scriptVars ?? null);
    if (!sentOptions || sentOptions.data !== doc.data || sentOptions.vars !== vars) {
      w.postMessage({
        type: 'options',
        options: {
          ...(Object.keys(doc.data).length ? { tables: doc.data } : {}),
          ...(scriptVars !== undefined ? { scriptVars } : {}),
        },
      });
      sentOptions = { data: doc.data, vars };
    }
    const changed: Slide[] = [];
    for (const [id, s] of Object.entries(doc.slides)) if (s && sent.get(id) !== s) changed.push(s);
    // o que saiu do documento deixa de contar como enviado (o Worker poda no `run`)
    if (sent.size > Object.keys(doc.slides).length)
      for (const id of [...sent.keys()]) if (!doc.slides[id]) sent.delete(id);
    let batches = 0;
    for (let i = 0; i < changed.length; i += batch) {
      const part = changed.slice(i, i + batch);
      w.postMessage({ type: 'slides', slides: part });
      for (const s of part) sent.set(s.id, s);
      batches++;
      o.onProgress?.({ sent: Math.min(i + batch, changed.length), total: changed.length, phase: 'send' });
      if (i + batch < changed.length) await pause();
    }
    o.onProgress?.({ sent: changed.length, total: changed.length, phase: 'verify' });
    const id = ++seq;
    const result = await new Promise<EngineResult>((ok, failRun) => {
      pending.set(id, { ok, fail: failRun });
      w.postMessage({ type: 'run', id, ...(o.now !== undefined ? { now: o.now } : {}) });
    });
    // slides que nem a página tem (seção que não abriu) faltam lá também; a mais = conta perdida
    let absent = 0;
    for (const c of doc.project.chapters)
      for (const sec of c.sections) for (const sid of sec.slides) if (!doc.slides[sid]) absent++;
    if (result.missing > absent) {
      // a conta do que foi enviado se perdeu (não deveria — ex. o Worker foi recriado): manda tudo de novo
      sentProject = null;
      sentOptions = null;
      sent.clear();
      w.postMessage({ type: 'reset' });
      if (retry) {
        const again = await once(doc, o, false);
        return { result: again.result, stats: { ...again.stats, ms: performance.now() - t0 } };
      }
    }
    return {
      result,
      stats: { sent: changed.length, batches, worker: usesWorker, ms: performance.now() - t0 },
    };
  }

  return {
    verify(doc, o = {}) {
      const run = queue.then(() => once(doc, o));
      queue = run.catch(() => undefined);
      return run;
    },
    forget() {
      sentProject = null;
      sentOptions = null;
      sent.clear();
      worker?.postMessage({ type: 'reset' });
    },
    dispose() {
      worker?.terminate();
      worker = null;
      sentProject = null;
      sentOptions = null;
      sent.clear();
      fail('Verificador encerrado.');
    },
  };
}
