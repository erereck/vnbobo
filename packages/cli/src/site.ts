/**
 * `@vnbobo/cli/site` — SÓ o gerador de sites (o `vnbobo build` por função) e o servidor estático, sem o despachante
 * da linha de comando. O barril principal (`@vnbobo/cli`) puxa `import`, `preview` (Vite) e `fidelity`
 * (playwright-core), que não empacotam: o Publicar do EDITOR importa por aqui, e o pacote portátil
 * (`editor/launcher/package.ts`) embute esta entrada no `server.mjs` (pedidos 1 e 2 do E13, W6).
 *
 * O grafo daqui não pode ganhar `commands/{import,preview,fidelity}.ts`, `server-preview.ts` nem `vite` estático
 * (`test/site-entry.test.ts` confere). O `vite` só é carregado sob demanda pelo build (player desatualizado no
 * repositório, `scripts/` do projeto) — no pacote portátil o player vem pronto (`playerDist`).
 *
 * W7 (pedido do GUIDE ao E02/arquiteto): `resolvePlayerDist` sai por aqui para o lançador do repositório e o gerador
 * do pacote portátil (`editor/launcher/{vnbobo,package}.ts`) usarem o MESMO player em dia que o `vnbobo build`.
 */
export {
  buildSite,
  BuildBlockedError,
  bundleScriptModule,
  ENGINE_VERSION,
  PublishRefusedError,
  resolvePlayerDist,
  type BuildOptions,
  type BuildResult,
  type PlayerDist,
} from './commands/build.ts';
// F6 (Pedido 1 da L04-A, W13 onda 1): o empacotador SEGURO dos scripts e a CSP do site — para a rota dos scripts da
// L10 e o editor (o `vite` continua só sob demanda: `test/site-entry.test.ts`)
export {
  bundleScript,
  checkScriptModuleIds,
  kitEntry,
  ScriptNeedsBundlerError,
  SCRIPT_BUNDLE_LIMITS,
  SCRIPT_MODULE_ID_RE,
  unsafeCodeWarnings,
  type ScriptBundle,
  type ScriptBundleOptions,
  type ScriptBundler,
} from './scripts.ts';
export { indexHtmlCspProblems, PLAYER_CSP, withPlayerCsp } from './csp.ts';
export { serveStatic, type RunningServer, type StaticServerOptions } from './server.ts';
export { REPO_ROOT, distDir, vnboboPaths, projectDir, type VnboboPaths } from './paths.ts';
export { CliError, checkPublishable, type PublishCheck } from './config.ts';
// W19 (fechamento; pedido 8 do grupo pipeline): a versão publicada sem referência ao que o build NÃO publica (EMF,
// WMV…) — puro (só `@vnbobo/format`); o "Jogar no Celular" do editor (`editor/dev/preview-route.ts`) aplica igual à
// prévia da CLI (`server-preview.ts`)
export {
  describeUnpublished,
  unpublishedAssetIds,
  withoutUnpublishedAssets,
  type UnpublishedRef,
} from './unpublishable.ts';
