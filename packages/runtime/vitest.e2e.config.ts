import { defineProject } from 'vitest/config';

/**
 * Testes do runtime no Microsoft Edge instalado (`e2e-*`; pulados sem Edge), no molde do `player-e2e`: no portão
 * GLOBAL rodam no grupo 1 (depois de todos os projetos do grupo 0) e um arquivo por vez — a medida de tempo da F5
 * (P01) não pode disputar a máquina com o resto do portão. `npm run gate -- runtime` roda este projeto junto.
 * O `e2e-f5` (P01) continua OPT-IN (`VNBOBO_E2E_F5=1`, ~330 s): é MEDIDA (CPU 4× emulada, p95 por slide), não
 * conferência (W9, pedido 2 da P01 — decisão em docs/CONTRATO_MUDANCAS.md "W9 onda 1").
 * Depois da F8 (plantão PE25–PE37): o `core-f8-passage` (F8.14 g, medida de tempo sem Edge) roda aqui também, no grupo
 * serial — os limites dele não mudaram.
 */
export default defineProject({
  test: {
    name: 'runtime-e2e',
    environment: 'node',
    include: ['test/e2e-*.test.ts', 'test/core-f8-passage.test.ts'],
    fileParallelism: false,
    sequence: { groupOrder: 1 },
  },
});
