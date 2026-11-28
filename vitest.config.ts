import { defineConfig } from 'vitest/config';

// W19 (rename — o projeto se chamava Novelo até 24/10/2026): as variáveis ANTIGAS `NOVELO_*` (os opt-in dos testes no
// Edge, `NOVELO_TEST`…) continuam valendo — viram `VNBOBO_*` quando a nova não foi definida, antes de os projetos e os
// processos dos testes começarem (eles herdam o ambiente deste).
for (const [k, v] of Object.entries(process.env))
  if (k.startsWith('NOVELO_') && v !== undefined && process.env[`VNBOBO_${k.slice(7)}`] === undefined)
    process.env[`VNBOBO_${k.slice(7)}`] = v;

// F8 onda 1 (pedido 4 do S1): com a máquina dividida por vários agentes, o número padrão de processos perdeu arquivos
// (0xC0000142); `VNBOBO_MAX_WORKERS=4` limita sem mudar o padrão (sem a variável, o Vitest decide como antes).
const maxWorkers = Number(process.env['VNBOBO_MAX_WORKERS']) || undefined;

export default defineConfig({
  test: {
    ...(maxWorkers ? { maxWorkers } : {}),
    // Os testes que abrem o Edge (player-e2e, runtime-e2e, importer-e2e, fidelity-e2e) têm config própria e rodam em
    // grupos DEPOIS do resto (`sequence.groupOrder`), um arquivo por vez (T13: no portão global o Edge disputava a
    // máquina). O `importer-e2e` é opt-in (`VNBOBO_E2E_I1=1`): sem a variável, pulado.
    projects: [
      'packages/*',
      'tools/*',
      'packages/player/vitest.e2e.config.ts',
      'packages/runtime/vitest.e2e.config.ts',
      'packages/importer/vitest.e2e.config.ts',
      'tools/fidelity/vitest.e2e.config.ts',
    ],
  },
});
