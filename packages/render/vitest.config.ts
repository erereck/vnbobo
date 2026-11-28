import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'render', environment: 'happy-dom', include: ['test/**/*.test.ts'] },
});
