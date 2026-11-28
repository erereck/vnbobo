import { defineProject } from 'vitest/config';

// Testes no Edge (`e2e-*`) ficam no projeto `player-e2e` (vitest.e2e.config.ts): rodam DEPOIS dos outros e um
// arquivo por vez, para não disputar a máquina com o resto do portão global (T13).
export default defineProject({
  test: {
    name: 'player',
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
    exclude: ['test/e2e-*.test.ts', '**/node_modules/**'],
  },
});
