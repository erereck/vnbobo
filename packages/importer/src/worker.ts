/**
 * Worker de REFERÊNCIA da importação no navegador (F7, I1 — F7_DESENHO §11): o módulo que o hospedeiro carrega com
 * `new Worker(new URL('…/worker.ts', import.meta.url), { type: 'module' })`. Só liga o protocolo
 * (`worker-serve.ts`, `worker-protocol.ts`) ao `self` do Worker; o editor (I2) só hospeda.
 *
 * Dono: I1 (F7).
 */
import { serveImportWorker, type WorkerScopeLike } from './worker-serve.ts';

// Só dentro de um Worker de verdade (importar no Node ou numa página não liga nada).
const g = globalThis as { WorkerGlobalScope?: abstract new () => unknown };
if (typeof g.WorkerGlobalScope === 'function' && globalThis instanceof g.WorkerGlobalScope)
  serveImportWorker(globalThis as unknown as WorkerScopeLike);
