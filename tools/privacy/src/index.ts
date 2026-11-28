/**
 * @vnbobo/privacy — varredura de privacidade "nada dos jogos na engine" (classes A/B com o dicionário montado de
 * `local/`), conferência do que é DISTRIBUÍDO, exportação pública da engine (MIT) com `node_modules` montado por
 * junções, `THIRD_PARTY.md` gerado e o checklist da publicação. Node. Desenho: `docs/F7_DESENHO.md` §16; plano:
 * `docs/PLANO_F7.md` L1; passo a passo do autor: `docs/PUBLICAR_ENGINE.md`.
 *
 * Este barril é do ARQUITETO DA F7 (S0) no PLANO_F7 §3; como o S0 desta rodada foi reduzido, a 1ª versão saiu com o
 * L1 (pedido no CONTRACT). Linha de comando: `src/cli.ts` e `src/export.ts`.
 */
export * from './config.ts';
export * from './common-words.ts';
export * from './normalize.ts';
export * from './dictionary.ts';
export * from './local-dictionary.ts';
export * from './matcher.ts';
export * from './fonts.ts';
export * from './allowlist.ts';
export * from './sources.ts';
export * from './scan.ts';
export * from './report.ts';
export * from './owners.ts';
export * from './third-party.ts';
export * from './patch.ts';
export * from './checklist.ts';
export * from './api.ts';
