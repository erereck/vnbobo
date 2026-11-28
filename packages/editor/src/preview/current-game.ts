/**
 * A PARTIDA da prévia aberta (F6, L01 — `usePreviewGame()`): painéis do editor que mostram o jogo AO VIVO (a coluna
 * "Valor agora" das Variáveis da L05, o Console da L10, o "Testar agora" da L06) leem daqui, sem conhecer a janela
 * da prévia. A sessão (`preview/session.ts`) publica ao criar o jogo e tira ao destruir (`dispose`) — só UMA prévia
 * fica aberta por janela do editor.
 *
 * O `Game` é o do `@vnbobo/runtime` (o MESMO do celular): ler `game.state.vars` e chamar `game.setVar` (modo dev)
 * vale; navegar fica com a prévia. Nada daqui entra no documento nem na história.
 */
import type { Game } from '@vnbobo/runtime';
import { useSyncExternalStore } from 'react';

let current: Game | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of [...listeners]) fn();
}

/** A sessão da prévia publica a partida (substitui a anterior). */
export function setPreviewGame(game: Game): void {
  if (current === game) return;
  current = game;
  emit();
}

/** A sessão tira a SUA partida ao fechar (outra mais nova não é tirada por engano). */
export function clearPreviewGame(game: Game): void {
  if (current !== game) return;
  current = null;
  emit();
}

/** A partida da prévia aberta agora, ou `null` (sem prévia). */
export function previewGame(): Game | null {
  return current;
}

/** Avisa quando a prévia abre/fecha (devolve o cancelamento). */
export function subscribePreviewGame(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Gancho do React: a partida da prévia aberta, ou `null`; redesenha quando a prévia abre ou fecha. */
export function usePreviewGame(): Game | null {
  return useSyncExternalStore(subscribePreviewGame, previewGame, () => null);
}
