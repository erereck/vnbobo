/**
 * Contagem de AVISOS da barra de status (E03) — contrato com o Verificar Jogo (E13): quem verifica
 * publica o resumo com `setWarnings`; a barra mostra "N avisos" e o clique roda `game.verify`.
 * Até o E13, o App publica os problemas de integridade da ABERTURA (`checkProjectIntegrity`).
 */
import type { EditorStore, ViewState } from '../doc/store.ts';

/** `view.ext[WARNINGS_EXT]`. */
export const WARNINGS_EXT = 'warnings';

export interface WarningsSummary {
  /** Quantos achados (erros + avisos). */
  readonly count: number;
  /** Quem contou: `open` (integridade ao abrir) ou `verify` (Verificar Jogo, E13). */
  readonly source: 'open' | 'verify';
}

export function warningsOf(view: Pick<ViewState, 'ext'>): WarningsSummary | null {
  const w = view.ext[WARNINGS_EXT] as WarningsSummary | undefined;
  return w && typeof w.count === 'number' ? w : null;
}

export function setWarnings(store: EditorStore, summary: WarningsSummary | null): void {
  const cur = warningsOf(store.getState().view);
  if (cur?.count === summary?.count && cur?.source === summary?.source) return;
  store.getState().setViewExt(WARNINGS_EXT, summary ?? undefined);
}
