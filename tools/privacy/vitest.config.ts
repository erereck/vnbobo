import { defineProject } from 'vitest/config';

// Projeto `privacy` (PLANO_F7 S0/L1). Os testes com dados reais leem `local/` com `skipIf`; a medida completa
// (linha de base, distribuídos, exportação + portão na árvore exportada) é o comando `node tools/privacy/src/cli.ts`.
export default defineProject({
  test: { name: 'privacy', environment: 'node', include: ['test/**/*.test.ts'], testTimeout: 60_000 },
});
