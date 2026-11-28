/**
 * Estado de visão do painel FORMATAR (`view.ext.format`, dono: E08): qual guia está aberta e se o
 * painel mostra o objeto selecionado ou o Plano de Fundo do slide (Design › Formatar Plano de Fundo).
 */
import type { EditorEnv } from '../../app/env.tsx';
import type { ViewState } from '../../doc/store.ts';

/** Guias do painel, como as do PowerPoint (ícones no topo do painel). */
export type FormatTab = 'fill' | 'effects' | 'size' | 'picture' | 'textbox' | 'audio';

export interface FormatViewExt {
  /** `object` = a seleção (ou o fundo, sem seleção); `background` = Formatar Plano de Fundo. */
  mode: 'object' | 'background';
  tab: FormatTab;
}

export const FORMAT_EXT = 'format';
export const FORMAT_DEFAULTS: FormatViewExt = Object.freeze({ mode: 'object', tab: 'fill' });

export function formatExt(view: Pick<ViewState, 'ext'>): FormatViewExt {
  return (view.ext[FORMAT_EXT] as FormatViewExt | undefined) ?? FORMAT_DEFAULTS;
}

export function setFormatExt(env: EditorEnv, patch: Partial<FormatViewExt>): void {
  const st = env.store.getState();
  const next = { ...formatExt(st.view), ...patch };
  const cur = formatExt(st.view);
  if (next.mode !== cur.mode || next.tab !== cur.tab) st.setViewExt(FORMAT_EXT, next);
}

/** Abre o painel Formatar (no modo e na guia pedidos). */
export function openFormatPane(env: EditorEnv, patch: Partial<FormatViewExt> = {}): void {
  setFormatExt(env, patch);
  const st = env.store.getState();
  if (st.view.taskPane !== 'format') st.setView({ taskPane: 'format' });
}
