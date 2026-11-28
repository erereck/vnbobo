/**
 * @vnbobo/format — o CONTRATO do formato novelo/1.
 *
 * Tudo que atravessa fronteira entre pacotes (importador → projeto → build → player/editor)
 * está tipado e validado aqui. Mudou o formato? Mude aqui primeiro, com teste e (se
 * incompatível) migração. Ver docs/FORMATO.md.
 */
export * from './constants.ts';
export * from './errors.ts';
export * from './types/index.ts';
export * from './ids.ts';
export * from './units.ts';
export * from './color.ts';
export * from './transform.ts';
export * from './hash.ts';
export * from './walk.ts';
export * from './resolve.ts';
export * from './project-index.ts';
export * from './defaults.ts';
export * from './rules.ts';
export * from './serialize.ts';
export * from './game-functions.ts';
export * from './derivation.ts';
// Efeitos Artísticos e Filtro do Slide (arquiteto, 27/10/2026)
export * from './artistic.ts';
export * from './settings.ts';
export * from './script-modules.ts';
// depois da F8 (PE43): pacotes de mídia do build
export * from './build-media.ts';
// depois da F8 (PE53): a conta de imagens de um slide resolvido (offline e pacotes)
export * from './play-assets.ts';
export * from './expr/index.ts';
export * from './migrations/index.ts';
export * from './validate/index.ts';
