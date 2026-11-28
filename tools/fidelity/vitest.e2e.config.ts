import { defineProject } from 'vitest/config';

/**
 * Testes da ferramenta de fidelidade que abrem o Edge instalado. No portão GLOBAL rodam no grupo 2 (depois dos
 * do player) e um arquivo por vez — ver `packages/player/vitest.e2e.config.ts` (T13).
 * `npm run gate -- fidelity` roda este projeto junto com o `fidelity`.
 */
export default defineProject({
  test: {
    name: 'fidelity-e2e',
    environment: 'node',
    include: ['test/e2e-fixture.test.ts', 'test/real-faults.test.ts'],
    fileParallelism: false,
    sequence: { groupOrder: 2 },
  },
});
