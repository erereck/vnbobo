import react from '@vitejs/plugin-react';
import { defineProject } from 'vitest/config';

/**
 * Testes do editor: happy-dom por padrão (React + @vnbobo/render); arquivos que precisam do
 * Node puro (servidor de projetos) começam com `// @vitest-environment node`.
 */
export default defineProject({
  plugins: [react()],
  test: {
    name: 'editor',
    environment: 'happy-dom',
    include: ['test/**/*.test.{ts,tsx}'],
    // W9 (fim da onda 2): o `finished` das animações canceladas fica TRATADO, como no navegador (happy-dom não
    // marca; o Fluent cancela as de presença ao desmontar) — ver o arquivo
    setupFiles: ['test/setup-dom.ts'],
    // o portão GLOBAL roda todos os pacotes em paralelo (importadores, Edge do player…): com a CPU
    // disputada, montar o app com o Fluent passa dos 5 s padrão (medido: falhava só no global). W5: 30 → 60 s —
    // com vários agentes, casos de app de várias tarefas passaram dos 30 s (pedido 4 do E03, sugestão do E04);
    // um valor aqui em vez de cada tarefa pôr o seu. Medidas de TEMPO continuam por `process.cpuUsage`.
    testTimeout: 60_000,
  },
});
