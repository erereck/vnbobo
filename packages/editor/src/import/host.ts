/**
 * O HOSPEDEIRO do Worker de importação na página (F7, I2 — F7_DESENHO §11; pedido 4 da I1): monta o `start`, grava
 * cada asset pelo escritor e SÓ ENTÃO confirma (`ack` — a contrapressão: o Worker para quando passa de 64 MiB sem
 * confirmação), grava os arquivos de texto, repassa o progresso e cancela com o prazo de 1 s (`terminate`).
 *
 * A thread principal fica livre: a conversão roda no Worker; aqui só chegam os bytes TRANSFERIDOS (sem cópia) e vão
 * para o escritor como `Blob` (o `fetch` manda sem copiar na página); no máximo `concurrency` envios ao mesmo tempo
 * (fila curta — com envios sem fila o processo do navegador passou de 1 GiB na medida da I1).
 *
 * Dono: I2 (F7).
 */
import type { ImportReport, Issue } from '@vnbobo/format';
import { workerStoppedText } from '../io/stale.ts';
import {
  CANCEL_GRACE_MS,
  type HostToWorker,
  type ImportRunStats,
  type WorkerStart,
  type WorkerToHost,
} from './importer.ts';
import type { ImportWriter } from './writer.ts';

/** O que o hospedeiro usa de um `Worker` (um falso nos testes). */
export interface WorkerLike {
  postMessage(msg: HostToWorker, transfer?: Transferable[]): void;
  addEventListener(type: 'message', fn: (e: MessageEvent<WorkerToHost>) => void): void;
  addEventListener(type: 'error', fn: (e: ErrorEvent) => void): void;
  terminate(): void;
}

/** O Worker do Vite (`import.worker.ts`), quando o ambiente tem `Worker` de módulo; `null` nos testes. */
export function defaultImportWorker(): WorkerLike | null {
  if (typeof Worker !== 'function' || typeof window === 'undefined' || import.meta.env.MODE === 'test') return null;
  return new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}

export interface HostProgress {
  chapter: string;
  slide: number;
  of: number;
  /** Slides convertidos até agora (todos os capítulos). */
  slides: number;
}

export interface HostOptions {
  createWorker: () => WorkerLike;
  start: Omit<WorkerStart, 'type'>;
  writer: Pick<ImportWriter, 'putAsset' | 'putText'>;
  /**
   * Assets que o destino já tem (`<id>.<ext>` → bytes): vão no `start` (W16, `start.have`) e o Worker NÃO os manda
   * (nem relê da pasta de dados); um que chegue assim mesmo (Worker sem o `have`) é confirmado sem enviar.
   */
  have?: ReadonlyMap<string, number>;
  /** Envios de asset ao mesmo tempo (padrão 3). */
  concurrency?: number;
  onProgress?(p: HostProgress): void;
  onLog?(message: string): void;
}

export interface HostStats {
  /**
   * Assets enviados, os que o destino já tinha (todos: os que o Worker nem mandou — `done.stats.media.have` — e os
   * que chegaram e foram confirmados sem enviar) e os bytes enviados.
   */
  sent: number;
  skipped: number;
  /** W16: dos `skipped`, os que o Worker nem mandou à página (`start.have`) e os bytes deles. */
  skippedInWorker: number;
  skippedInWorkerBytes: number;
  bytes: number;
  /** Arquivos de texto gravados. */
  files: number;
  /** Maior número de envios na fila ao mesmo tempo. */
  maxQueue: number;
}

export type HostResult =
  | { status: 'done'; report: ImportReport; stats: ImportRunStats; workerMs: number; ms: number; host: HostStats }
  | { status: 'cancelled'; ms: number; host: HostStats }
  | { status: 'error'; message: string; issues?: readonly Issue[]; ms: number; host: HostStats };

export interface HostRun {
  readonly done: Promise<HostResult>;
  /** Pede para parar (o Worker para no próximo slide; sem resposta em 1 s, `terminate`). */
  cancel(): void;
}

/** Roda a importação num Worker e grava pelo escritor. */
export function hostImport(opts: HostOptions): HostRun {
  const t0 = performance.now();
  const limit = Math.max(1, opts.concurrency ?? 3);
  const stats: HostStats = {
    sent: 0,
    skipped: 0,
    skippedInWorker: 0,
    skippedInWorkerBytes: 0,
    bytes: 0,
    files: 0,
    maxQueue: 0,
  };
  let worker: WorkerLike;
  let settled = false;
  let resolveDone!: (r: HostResult) => void;
  const done = new Promise<HostResult>((r) => (resolveDone = r));
  const writes = new Set<Promise<void>>();
  let active = 0;
  const waiting: (() => void)[] = [];
  let failure: { message: string } | null = null;
  let cancelTimer: ReturnType<typeof setTimeout> | null = null;
  let slides = 0;

  const settle = (r: HostResult): void => {
    if (settled) return;
    settled = true;
    if (cancelTimer) clearTimeout(cancelTimer);
    try {
      worker.terminate();
    } catch {
      // já encerrado
    }
    resolveDone(r);
  };
  const ms = (): number => Math.round(performance.now() - t0);

  /** Para o Worker (falha do escritor ou cancelamento) com o prazo de 1 s. */
  const stop = (then: () => HostResult): void => {
    if (settled || cancelTimer) return;
    try {
      worker.postMessage({ type: 'cancel' });
    } catch {
      // o Worker já saiu
    }
    cancelTimer = setTimeout(() => settle(then()), CANCEL_GRACE_MS);
  };

  const track = (p: Promise<void>): void => {
    writes.add(p);
    void p.finally(() => writes.delete(p));
  };

  /** Vaga na fila de envios. */
  const slot = async (): Promise<void> => {
    if (active < limit) {
      active++;
      return;
    }
    await new Promise<void>((go) => waiting.push(go));
    active++;
  };
  const release = (): void => {
    active--;
    waiting.shift()?.();
  };

  const fail = (e: unknown): void => {
    if (failure) return;
    failure = { message: (e as Error)?.message ?? String(e) };
    const f = failure;
    stop(() => ({ status: 'error', message: f.message, ms: ms(), host: stats }));
  };

  /**
   * Confirma o asset DEVOLVENDO os bytes ao Worker (transferência — o `ack` não os cita; lá viram lixo do Worker): a
   * página não acumula centenas de MB de memória externa de assets já gravados (ou que o destino já tinha), e o coletor
   * da thread principal — lento com um projeto grande aberto — não para por eles (PLANO_F7 I2 (f)).
   */
  const ack = (m: Extract<WorkerToHost, { type: 'asset' }>): void => {
    const buf = m.bytes.buffer;
    try {
      worker.postMessage({ type: 'ack', seq: m.seq }, buf instanceof ArrayBuffer && buf.byteLength ? [buf] : []);
    } catch {
      worker.postMessage({ type: 'ack', seq: m.seq });
    }
  };

  const onAsset = (m: Extract<WorkerToHost, { type: 'asset' }>): void => {
    const key = `${m.id}.${m.ext}`;
    if (opts.have?.get(key) === m.bytes.length) {
      stats.skipped++;
      ack(m);
      return;
    }
    const job = (async () => {
      await slot();
      stats.maxQueue = Math.max(stats.maxQueue, active + waiting.length);
      try {
        if (failure) return;
        // o escritor COPIA os bytes (`Blob`) antes de resolver: depois disso eles podem voltar ao Worker
        await opts.writer.putAsset(m.id, m.ext, m.bytes);
        stats.sent++;
        stats.bytes += m.bytes.length;
        if (!settled) ack(m);
      } catch (e) {
        fail(e);
      } finally {
        release();
      }
    })();
    track(job);
  };

  const onFile = (m: Extract<WorkerToHost, { type: 'file' }>): void => {
    const job = (async () => {
      await slot();
      try {
        if (failure) return;
        await opts.writer.putText(m.path, m.bytes); // UTF-8 já pronto (transferido pelo Worker)
        stats.files++;
      } catch (e) {
        fail(e);
      } finally {
        release();
      }
    })();
    track(job);
  };

  const onMessage = (ev: MessageEvent<WorkerToHost>): void => {
    if (settled) return;
    const m = ev.data;
    switch (m.type) {
      case 'progress':
        slides++;
        opts.onProgress?.({ chapter: m.chapter, slide: m.slide, of: m.of, slides });
        return;
      case 'asset':
        return onAsset(m);
      case 'file':
        return onFile(m);
      case 'log':
        opts.onLog?.(m.message);
        return;
      case 'done': {
        const doneMsg = m;
        // W16: o que o Worker NEM mandou (o destino já tinha — `start.have`)
        stats.skippedInWorker = doneMsg.stats.media.have ?? 0;
        stats.skippedInWorkerBytes = doneMsg.stats.media.haveBytes ?? 0;
        stats.skipped += stats.skippedInWorker;
        // os arquivos de texto chegam antes do `done`: espera todos irem para o escritor
        void (async () => {
          while (writes.size) await Promise.allSettled([...writes]);
          if (failure) return settle({ status: 'error', message: failure.message, ms: ms(), host: stats });
          settle({
            status: 'done',
            report: doneMsg.report,
            stats: doneMsg.stats,
            workerMs: doneMsg.ms,
            ms: ms(),
            host: stats,
          });
        })();
        return;
      }
      case 'cancelled':
        if (failure) return settle({ status: 'error', message: failure.message, ms: ms(), host: stats });
        return settle({ status: 'cancelled', ms: ms(), host: stats });
      case 'error':
        return settle({
          status: 'error',
          message: m.message,
          ...(m.issues ? { issues: m.issues } : {}),
          ms: ms(),
          host: stats,
        });
    }
  };

  try {
    worker = opts.createWorker();
  } catch (e) {
    return {
      done: Promise.resolve({
        status: 'error',
        message: `O importador não pôde começar: ${(e as Error).message}`,
        ms: 0,
        host: stats,
      }),
      cancel: () => undefined,
    };
  }
  worker.addEventListener('message', onMessage);
  worker.addEventListener('error', (e: ErrorEvent) =>
    settle({ status: 'error', message: workerStoppedText('O importador', e.message), ms: ms(), host: stats }),
  );
  // W16 (pedido 10 da I2): o que o destino já tem vai no `start` — o Worker não manda esses bytes à página (o SUB
  // reimportado mandava ~470 MB só para voltarem no `ack`)
  const have = opts.have?.size ? { have: Object.fromEntries(opts.have) } : {};
  worker.postMessage({ type: 'start', ...opts.start, ...have });

  return {
    done,
    cancel: () => stop(() => ({ status: 'cancelled', ms: ms(), host: stats })),
  };
}
