/**
 * R1 (F7) — REPUBLICAR SEM MISTURAR VERSÕES, o lado do player (PLANO_F7 R1, F7_DESENHO §10). A fonte de slides que
 * relê a versão publicada mora no runtime (`runtime/src/dom/version-recovery.ts`); aqui ficam o resolvedor de imagens
 * que troca de versão, a ligação com o app (toast, slide apagado, "Atualizar" fora de slide de fala), a limpeza dos
 * caches e o aviso do `index.html` aberto por `file://`. Os ganchos no `app.ts`, no `main.ts` e no `index.html` são
 * PEDIDOS (CONTRACT.md do player, seção R1; o do `app.ts` usa `attachVersionToApp`, 3 linhas) — este módulo funciona e
 * é testado sem eles.
 */
export { attachVersionToApp, type AppVersionRecovery, type VersionAdopt, type VersionLog } from './app-hook.ts';
export { versionedAssetResolver, type VersionedAssetResolver } from './assets.ts';
export {
  browserCaches,
  parseRetained,
  pruneGameCaches,
  readRetained,
  type PrunableCache,
  type PrunableCaches,
  type PruneOptions,
  type PruneReport,
} from './caches.ts';
export {
  FILE_NOTICE_BODY,
  FILE_NOTICE_DELAY_S,
  FILE_NOTICE_HEAD,
  FILE_NOTICE_ID,
  removeFileNotice,
} from './file-notice.ts';
export {
  VERSION_TEXT,
  attachVersionRecovery,
  offersUpdateOn,
  type AttachVersionOptions,
  type VersionEventLike,
  type VersionGameLike,
  type VersionLike,
  type VersionRecovery,
  type VersionSourceLike,
} from './recovery.ts';
