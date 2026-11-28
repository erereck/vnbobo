import { defineProject } from 'vitest/config';

// W15 (pedido 4 do D1): os testes do pacote sobem git, PowerShell e servidores de verdade numa máquina COMPARTILHADA —
// o prazo de cada teste é o que os arquivos pesados já usavam (`vi.setConfig({ testTimeout: 90_000 })`), agora no
// projeto inteiro (um arquivo novo não esquece).
export default defineProject({
  test: {
    name: 'deploy',
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 90_000,
    hookTimeout: 90_000,
  },
});
