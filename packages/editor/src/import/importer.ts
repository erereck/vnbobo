/**
 * O que a PÁGINA do editor usa do importador (F7, I2): só os módulos LEVES e puros do núcleo da I1 — fontes (pasta do
 * jogo, arquivos de um `<input>`/handle) e o protocolo do Worker. A conversão em si (o núcleo inteiro, ~150 KB gzip)
 * só entra no bundle do Worker (`import.worker.ts`), nunca na thread principal.
 *
 * Um lugar só para o caminho: a entrada `@vnbobo/importer/core` (W15 — antes, caminho relativo ao fonte do importador).
 * O empacotador só leva para a página o que é usado daqui (as fontes e o protocolo): o tamanho do bundle principal foi
 * conferido igual antes/depois da troca (`editor/CONTRACT.md`, W15).
 *
 * Dono: I2 (F7).
 */
export {
  CANCEL_GRACE_MS,
  PRESENTATION_RE,
  describeGameFolder,
  fileTreeFromInput,
  normalizeRelPath,
  subTree,
  walkDirectory,
  type DirectoryHandleLike,
  type FileLike,
  type FileTree,
  type HostToWorker,
  type ImportRunStats,
  type WorkerDataDir,
  type WorkerSource,
  type WorkerStart,
  type WorkerToHost,
} from '@vnbobo/importer/core';
