/**
 * Barril do NÚCLEO de `vnbobo roteiro` (F8.03a) para quem gera do roteiro fora da linha de comando — hoje o servidor
 * do editor (Arquivo › Atualizar do roteiro, F8.03c: `editor/dev/screenplay-route.ts`). Exportado como
 * `@vnbobo/cli/screenplay`: só o gerador, a trava e a marca, sem o resto da CLI (o barril `.` puxaria os comandos todos
 * para o servidor do portátil). Dono: arquiteto de plantão (F8, depois do fechamento).
 */
export { CliError } from '../config.ts';
export {
  diagnosticLines,
  generateFromScreenplay,
  RoteiroUsageError,
  violationLine,
  type RoteiroOutcome,
  type RoteiroRun,
} from './generate.ts';
export { acquireFolderLock, LOCK_FILE, type FolderLockInfo, type LockOptions } from './lock.ts';
export { editorState, MARK_FILE, readMark, type GeneratorMark } from './mark.ts';
// a frase da recusa da guarda de estrutura — o editor classifica a recusa por ela (`structure-changed`)
export { STRUCTURE_REFUSAL } from './structure.ts';
