import { defineProject } from 'vitest/config';

// Testes no Edge (`e2e-*`) ficam no projeto `runtime-e2e` (vitest.e2e.config.ts): rodam DEPOIS dos outros e um
// arquivo por vez, como os do player (W9). Depois da F8 (plantão PE25–PE37): o teste de TEMPO `core-f8-passage`
// (F8.14 g, p95) também — com a máquina carregada ele perdia a disputa no grupo 0.
export default defineProject({
  test: {
    name: 'runtime',
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/e2e-*.test.ts', 'test/core-f8-passage.test.ts', '**/node_modules/**'],
  },
});
