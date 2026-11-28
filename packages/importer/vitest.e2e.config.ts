import { defineProject } from 'vitest/config';

/**
 * Testes do importador no Microsoft Edge instalado (`e2e-*`: o Worker de importação no build de produção — I1, F7).
 * OPT-IN por variável (`VNBOBO_E2E_I1=1`; sem ela, e sem Edge, pulados) — é MEDIDA, não conferência. Como o
 * `player-e2e`: grupo 1 do portão global, um arquivo por vez. `npm run gate -- importer` roda este projeto junto.
 *   VNBOBO_E2E_I1=1 npx vitest run --project importer-e2e
 */
export default defineProject({
  test: {
    name: 'importer-e2e',
    environment: 'node',
    include: ['test/e2e-*.test.ts'],
    fileParallelism: false,
    sequence: { groupOrder: 1 },
  },
});
