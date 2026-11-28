/**
 * Worker das FERRAMENTAS DE IMAGEM (M1): Remover Plano de Fundo, Cor Transparente com tolerância e as cores assadas
 * da pasta do computador rodam AQUI (o motor `engine.ts` com as dependências de verdade — `browser-deps.ts`); a
 * página só manda o `Blob` e recebe a prévia e o PNG. Criado por `client.ts` com
 * `new Worker(new URL('./image-tools.worker.ts', import.meta.url), { type: 'module' })` (o Vite empacota).
 */
import { browserDeps } from './browser-deps.ts';
import { createImageToolsEngine } from './engine.ts';
import type { FromImageWorker, ToImageWorker } from './protocol.ts';

interface WorkerScope {
  onmessage: ((e: MessageEvent<ToImageWorker>) => void) | null;
  postMessage(msg: FromImageWorker, transfer: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerScope;
const engine = createImageToolsEngine(browserDeps());

scope.onmessage = (e) => {
  void engine.handle(e.data).then(({ reply, transfer }) => scope.postMessage(reply, transfer));
};
