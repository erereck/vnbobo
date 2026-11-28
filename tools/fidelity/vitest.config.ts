import { defineProject } from 'vitest/config';

// Os testes que abrem o Edge ficam no projeto `fidelity-e2e` (vitest.e2e.config.ts), depois dos outros (T13).
export default defineProject({
  test: {
    name: 'fidelity',
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/e2e-fixture.test.ts', 'test/real-faults.test.ts', '**/node_modules/**'],
  },
});
