/**
 * Worker do MAPA DO JOGO (F6, L09): o grafo (`buildMapGraph`, ~130–200 ms no SUB) e o layout em camadas fora da
 * página — a interface não trava ao abrir o mapa. Criado por `runner.ts` com
 * `new Worker(new URL('./map.worker.ts', import.meta.url), { type: 'module' })` (o Vite empacota). É o ÚNICO
 * Worker novo da L09: os achados vêm do Worker do Verificar que já existe (E13), não daqui.
 */
import { createMapEngine } from './engine.ts';
import type { FromMapWorker, ToMapWorker } from './protocol.ts';

interface WorkerScope {
  onmessage: ((e: MessageEvent<ToMapWorker>) => void) | null;
  postMessage(msg: FromMapWorker): void;
}

const scope = globalThis as unknown as WorkerScope;
const engine = createMapEngine();

scope.onmessage = (e) => {
  const reply = engine.handle(e.data);
  if (reply) scope.postMessage(reply);
};
