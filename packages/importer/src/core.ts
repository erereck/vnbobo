/**
 * `@vnbobo/importer/core` — o NÚCLEO PURO da importação (F7, I1 — F7_DESENHO §11): o que roda num Web Worker do
 * navegador e, com os mesmos módulos, na CLI (a entrada Node — `@vnbobo/importer` — só acrescenta arquivo, pasta,
 * `node:crypto` e a gravação). Nada de `node:*` aqui nem em nada que este arquivo importe: conferido pelo
 * typecheck de pureza (`test/core-pure/`; a entrada `./core` no `package.json` e o `tsconfig.src.json` do pacote
 * são pedidos ao arquiteto — `CONTRACT.md`, seção I1).
 *
 * `importProject(options)` = `importProjectCore`: fontes como `ByteSource` (`blobByteSource(file)`), pasta de dados
 * como `DataDirSource` (`filesDataDir`, `walkDirectory`), perfil como DADO, mídia em FLUXO para um `AssetSink`,
 * `signal`/`onProgress`; devolve o projeto validado e os arquivos de texto (`projectFiles`). Os perfis embutidos
 * dos jogos NÃO entram aqui (nem no bundle do Worker).
 *
 * Dono: I1 (F7).
 */
export {
  IMPORTER_VERSION,
  ImportCancelledError,
  ImportValidationError,
  dataFilesFrom,
  importProjectCore as importProject,
  importProjectCore,
  projectFiles,
  type CoreImportOptions,
  type CoreImportSource,
  type ImportHooks,
  type ImportProgress,
  type ImportResult,
  type ImportRunStats,
  type PreparedDataFiles,
  type ProjectTextFile,
} from './pipeline.ts';
export type { AssetSink, DataDirSource, ImportSettings, ImportSourceSpec } from './context.ts';
export { blobByteSource, bufferByteSource, ZipReader, type BlobLike, type ByteSource } from './pkg/zip-core.ts';
export { openPackageFromSource, type OoxmlPackage } from './pkg/package.ts';
export {
  JS_DIGEST,
  sha256,
  sha256Hex,
  subtleCrypto,
  toHex,
  webDigest,
  type DigestHex,
  type DigestProvider,
} from './media/sha256.ts';
export {
  MEDIA_RETAIN_LIMIT,
  createAssetRegistry,
  type AssetStreamStats,
  type KnownBytes,
  type StreamingAssetRegistry,
} from './media/media.ts';
export {
  PRESENTATION_RE,
  blobReaderSync,
  describeGameFolder,
  fileTreeFromInput,
  filesDataDir,
  memoryDataDir,
  normalizeRelPath,
  subTree,
  walkDirectory,
  type DirectoryHandleLike,
  type FileHandleLike,
  type FileLike,
  type FileTree,
} from './sources.ts';
export { serveImportWorker, type WorkerScopeLike } from './worker-serve.ts';
export {
  CANCEL_GRACE_MS,
  type HostToWorker,
  type WorkerDataDir,
  type WorkerSource,
  type WorkerStart,
  type WorkerToHost,
} from './worker-protocol.ts';
