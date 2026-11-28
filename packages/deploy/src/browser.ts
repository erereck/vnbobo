/**
 * `@vnbobo/deploy/browser` — a parte PURA do `@vnbobo/deploy` (sem Node, sem rede): os tipos, as constantes, as regras
 * do `publish.json`, os limites das hospedagens, o plano e as regras do que vai para cada destino. É o que a página do
 * editor usa (`editor/src/deploy/**`) — antes por caminho relativo até `packages/deploy/src` (W16, fechamento: pedido
 * D2 1b / S0, desenho da tarefa D).
 *
 * Fora daqui (Node): o redator (`Buffer` para as variantes), o cofre, o transporte, o motorista, o `git`, as
 * hospedagens. O `tsconfig.src.json` checa este arquivo e tudo o que ele importa sem os tipos do Node nem o DOM.
 *
 * Entrada do ARQUITETO (como o barril): API nova aqui = pedido no CONTRACT.
 */
export * from './types.ts';
export * from './config.ts';
export * from './publish-file.ts';
export * from './limits.ts';
export { planDeploy, limitRefusals, type PlanDeployInput, type RemoteState, type PublishedState } from './plan.ts';
export {
  exclusionReason,
  partitionForTarget,
  citedPaths,
  parseBuildManifest,
  retainedPaths,
  KIT_FILES,
} from './rules.ts';
