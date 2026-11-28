/**
 * `@vnbobo/deploy/testing` — hospedagens FALSAS em `127.0.0.1` (F7_DESENHO §17), o CANÁRIO do token (PLANO_F7 regra
 * 3), o contexto de teste (`testDeployContext`) e a leitura de objetos do git. Só para testes e roteiros (B1 marco 2,
 * D2, AC1 usam). Este módulo PODE abrir servidores (`node:http`): o contrato "sem rede" vale para `src/**` (menos
 * `src/transport.ts`), não para `testing/**`.
 *
 * Primeira versão: S0 (arquiteto da F7, 17/10/2026). `testing/**` inteiro (este barril incluído) é do D1.
 */
export * from './canary.ts';
export * from './fake-hosts.ts';
export * from './context.ts';
export { parseCommit, parsePack, parseTree, type CommitInfo, type GitObject, type TreeEntry } from './git-objects.ts';
