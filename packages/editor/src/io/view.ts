/**
 * Estado de VISÃO da persistência (`view.ext.io`, PLANO_F4 §1.12): o que a interface mostra sobre o
 * projeto aberto — somente leitura, diário a recuperar, seções que falharam, outra aba, estado
 * "em migração", gravação em andamento. Nunca entra na história.
 */
import type { EditorState, EditorStore } from '../doc/store.ts';

export const IO_EXT = 'io';

export interface RecoveryInfo {
  key: string;
  updatedAt: number;
  slides: number;
  project: boolean;
  assets: number;
  /** F6 (L01): tabelas e scripts guardados no diário (ausente = 0). */
  tables?: number;
  scripts?: number;
  /** Arquivos que mudaram no disco depois do diário (vazio = recupera sem perigo). */
  mismatch: string[];
}

export interface IoView {
  /** Motivo do somente leitura (`null` = grava). */
  readOnly: string | null;
  /** Diário oferecido ("Recuperar alterações não salvas?"). */
  recovery: RecoveryInfo | null;
  /** Seções que não puderam ser lidas ("Tentar de novo"). */
  failed: string[];
  /** Outra aba: abriu o mesmo projeto só leitura / soltou o projeto. */
  otherTab: 'readonly-opened' | 'released' | null;
  /** Projeto importado ainda "em migração" (Arquivo › Concluir migração). */
  migrating: boolean;
  /** Gravando agora. */
  saving: boolean;
  /** Fim da última gravação (ms) — a barra mostra "Salvo". */
  savedAt: number | null;
  /** Última gravação (diagnóstico: o cenário no Edge lê para medir onde foi o tempo). */
  lastSave: { status: string; ms: number; written: number; timings: Readonly<Record<string, number>> } | null;
}

export const EMPTY_IO_VIEW: IoView = {
  readOnly: null,
  recovery: null,
  failed: [],
  otherTab: null,
  migrating: false,
  saving: false,
  savedAt: null,
  lastSave: null,
};

/** Leitura tipada (`EMPTY_IO_VIEW` quando ainda não há) — referência estável para seletores. */
export function ioView(state: Pick<EditorState, 'view'>): IoView {
  return (state.view.ext[IO_EXT] as IoView | undefined) ?? EMPTY_IO_VIEW;
}

export function patchIoView(store: EditorStore, patch: Partial<IoView>): void {
  const cur = ioView(store.getState());
  const next = { ...cur, ...patch };
  if ((Object.keys(patch) as (keyof IoView)[]).every((k) => cur[k] === next[k])) return;
  store.getState().setViewExt(IO_EXT, next);
}
