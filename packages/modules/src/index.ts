/**
 * @vnbobo/modules — os módulos da engine (minigames) escritos SÓ com a API pública de módulos do
 * runtime (`ModuleContext`, `@vnbobo/runtime/core`), o REGISTRO `builtin:<nome>` e o KIT comum.
 * Contrato: `CONTRACT.md`. Plano das tarefas G1–G8: `docs/PLANO_F2.md`. Barril do arquiteto dos
 * minigames (acrescentar export = pedido).
 *
 * Puro (sem DOM/Node — `tsconfig.src.json`): roda no player, na prévia do editor e nos testes (com o
 * hospedeiro falso de `@vnbobo/modules/testing`).
 */
export * from './types.ts';
export * from './registry.ts';
export * from './kit/index.ts';
