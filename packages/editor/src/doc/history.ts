/**
 * História de desfazer/refazer (docs/EDITOR.md §4.2): pilhas de PATCHES do Immer, não de
 * cópias do documento — uma entrada custa o tamanho da mudança, não do projeto (o SUB tem
 * 2.473 slides). Pura e imutável (cada operação devolve uma história nova).
 *
 * Coalescência: entradas com a mesma `coalesceKey` dentro de `coalesceMs` viram UMA (digitar
 * num campo do painel Formatar, setas do teclado movendo um objeto). Arrastar com o mouse NÃO
 * coalesce: o palco mostra a prévia e só despacha o comando no fim do gesto.
 */
import type { Patch } from 'immer';
import type { Selection } from './selection.ts';

export interface HistoryEntry {
  /** Crescente; 0 = "nenhuma entrada" (documento como foi aberto). */
  readonly id: number;
  /** Rótulo pt-BR ("Duplicar Slide") — vira "Desfazer Duplicar Slide". */
  readonly label: string;
  readonly patches: readonly Patch[];
  readonly inverse: readonly Patch[];
  readonly selectionBefore: Selection;
  readonly selectionAfter: Selection;
  /** Instante da última mudança (ms, relógio injetado). */
  readonly at: number;
  readonly coalesceKey?: string;
}

export interface History {
  readonly past: readonly HistoryEntry[];
  readonly future: readonly HistoryEntry[];
  readonly nextId: number;
  /** Máximo de entradas guardadas (as mais antigas saem). */
  readonly limit: number;
  /**
   * ID da última entrada DESCARTADA pelo limite (0 = nenhuma). Desfazer tudo depois de o limite
   * descartar entradas NÃO volta ao documento aberto: volta ao estado depois desta entrada — o
   * `topId` precisa dizer isso, senão um projeto nunca gravado (`cleanId` 0) pareceria limpo com
   * mudanças aplicadas (o título perde o "•" e o aviso de saída não arma).
   */
  readonly floorId: number;
}

export const HISTORY_DEFAULTS = {
  /** O PowerPoint guarda 20 por padrão (até 150); aqui é barato guardar mais. */
  limit: 500,
  /** Janela da coalescência. */
  coalesceMs: 1000,
} as const;

export function emptyHistory(limit: number = HISTORY_DEFAULTS.limit): History {
  return { past: [], future: [], nextId: 1, limit, floorId: 0 };
}

export type NewEntry = Omit<HistoryEntry, 'id'>;

/** Empilha uma mudança (limpa o "refazer"). Coalesce com o topo quando a chave bate. */
export function pushEntry(h: History, entry: NewEntry, coalesceMs: number = HISTORY_DEFAULTS.coalesceMs): History {
  const top = h.past[h.past.length - 1];
  if (
    top &&
    entry.coalesceKey !== undefined &&
    top.coalesceKey === entry.coalesceKey &&
    entry.at - top.at <= coalesceMs
  ) {
    // id NOVO: se o topo era o ponto da última gravação, o documento volta a ficar "sujo".
    const merged: HistoryEntry = {
      ...top,
      id: h.nextId,
      patches: [...top.patches, ...entry.patches],
      inverse: [...entry.inverse, ...top.inverse],
      selectionAfter: entry.selectionAfter,
      at: entry.at,
    };
    return { ...h, past: [...h.past.slice(0, -1), merged], future: [], nextId: h.nextId + 1 };
  }
  const added: HistoryEntry = { ...entry, id: h.nextId };
  const past = [...h.past, added];
  let floorId = h.floorId;
  if (past.length > h.limit) {
    const dropped = past.splice(0, past.length - h.limit);
    floorId = (dropped[dropped.length - 1] as HistoryEntry).id;
  }
  return { past, future: [], nextId: h.nextId + 1, limit: h.limit, floorId };
}

/** Tira o topo do "desfazer" (o chamador aplica `entry.inverse`). */
export function takeUndo(h: History): { entry: HistoryEntry; history: History } | null {
  const entry = h.past[h.past.length - 1];
  if (!entry) return null;
  return { entry, history: { ...h, past: h.past.slice(0, -1), future: [...h.future, entry] } };
}

/** Tira o topo do "refazer" (o chamador aplica `entry.patches`). */
export function takeRedo(h: History): { entry: HistoryEntry; history: History } | null {
  const entry = h.future[h.future.length - 1];
  if (!entry) return null;
  return { entry, history: { ...h, past: [...h.past, entry], future: h.future.slice(0, -1) } };
}

/**
 * ID do estado atual: a entrada no topo; sem entradas, o PISO (`floorId`: 0 = documento como foi
 * aberto; senão o estado depois da última entrada descartada pelo limite). O documento está
 * "limpo" quando bate com o da gravação.
 */
export function topId(h: History): number {
  return h.past[h.past.length - 1]?.id ?? h.floorId;
}
