/**
 * O Worker de importação do EDITOR (F7, I2): o Worker de referência da I1 (núcleo puro do importador), carregado
 * pelo Vite com `new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' })` (`host.ts`). Só liga
 * o protocolo (`worker-protocol.ts`) ao `self` — o editor só HOSPEDA; a conversão é a mesma da CLI.
 *
 * W15: pela entrada `@vnbobo/importer/core` (pendência I2 6); o contorno `worker-env.ts` (um `require` falso para o
 * `cfb` do VBA no formato `iife`) SAIU — os Workers do editor são ES desde o G9 (`vite.config.ts`, `worker.format`),
 * e o `test/import-worker-bundle.test.ts` confere o VBA lido no bundle de PRODUÇÃO sem ele.
 *
 * Dono: I2 (F7).
 */
import { serveImportWorker, type WorkerScopeLike } from '@vnbobo/importer/core';

serveImportWorker(self as unknown as WorkerScopeLike);
