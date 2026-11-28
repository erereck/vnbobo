/**
 * Worker do Verificar Jogo (E13): o `verifyProject` do SUB inteiro leva ~0,7 s — fora da página, a
 * interface não trava (PLANO_F4 E13). Criado por `runner.ts` com
 * `new Worker(new URL('./verify.worker.ts', import.meta.url), { type: 'module' })` (o Vite empacota).
 */
import { createVerifyEngine } from './engine.ts';
import type { FromVerifyWorker, ToVerifyWorker } from './protocol.ts';

interface WorkerScope {
  onmessage: ((e: MessageEvent<ToVerifyWorker>) => void) | null;
  postMessage(msg: FromVerifyWorker): void;
}

const scope = globalThis as unknown as WorkerScope;
const engine = createVerifyEngine();

scope.onmessage = (e) => {
  const reply = engine.handle(e.data);
  if (reply) scope.postMessage(reply);
};
