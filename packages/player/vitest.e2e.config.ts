import { defineProject } from 'vitest/config';

/**
 * Testes do player no Microsoft Edge instalado (`e2e-*`; pulados sem Edge). No portão GLOBAL rodam no grupo
 * 1 (depois de todos os projetos do grupo 0) e um arquivo por vez: com os 80 arquivos em paralelo o Edge
 * disputava a máquina com o censo do importador e o `browser.close()` passava de 60 s (T13).
 * `npm run gate -- player` roda este projeto junto com o `player`.
 */
export default defineProject({
  test: {
    name: 'player-e2e',
    environment: 'happy-dom',
    include: ['test/e2e-*.test.ts'],
    fileParallelism: false,
    sequence: { groupOrder: 1 },
  },
});
