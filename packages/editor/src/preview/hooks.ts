/**
 * Os `PREVIEW_HOOKS` recolhidos dos arquivos das tarefas (`src/**\/*.preview.ts` — F6, L01; contrato em `ext.ts`).
 * Módulo separado da sessão para os testes darem a lista deles (`PreviewSessionOptions.hooks`) sem o glob.
 */
import { collectPreviewHooks, type PreviewHookDef } from './ext.ts';

/** As definições da prévia (vazia sem arquivo de tarefa: nada muda na prévia). */
export const PREVIEW_HOOK_DEFS: readonly PreviewHookDef[] = collectPreviewHooks(
  import.meta.glob('../**/*.preview.ts', { eager: true }),
);
