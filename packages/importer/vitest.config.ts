import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'importer',
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // os `e2e-*` (o Worker no Edge, opt-in) moram no projeto `importer-e2e` (`vitest.e2e.config.ts`)
    exclude: ['test/e2e-*.test.ts', '**/node_modules/**'],
  },
});
