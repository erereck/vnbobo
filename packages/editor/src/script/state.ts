/**
 * Estado de visão do MODO ROTEIRO (dono: V03 — docs/PLANO_F5.md V03): `view.ext.script` — aberto, a linha em
 * edição pedida (a Nova Fala por Enter leva o cursor para a linha nova) e o COLAR pendente (a janela que pergunta
 * os nomes antes de aplicar). Nunca entra na história.
 */
import type { SlideId } from '@vnbobo/format';
import type { EditorStore, ViewState } from '../doc/store.ts';
import { PASTE_MODAL, SCRIPT_EXT } from '../speech/ids.ts';

export { PASTE_MODAL, SCRIPT_EXT };

/** O texto colado esperando a janela (`text/plain` e `text/html`). */
export interface PendingPaste {
  readonly text: string;
  readonly html?: string;
  /** A fala de onde o colar parte. */
  readonly after: SlideId;
}

export interface ScriptViewExt {
  readonly open?: boolean;
  /** Pedido de edição de uma linha (cresce a cada pedido). */
  readonly editSeq?: number;
  readonly paste?: PendingPaste;
}

const EMPTY: ScriptViewExt = Object.freeze({});

export function scriptExt(view: Pick<ViewState, 'ext'>): ScriptViewExt {
  return (view.ext[SCRIPT_EXT] as ScriptViewExt | undefined) ?? EMPTY;
}

function patchScript(
  store: EditorStore,
  patch: { readonly [K in keyof ScriptViewExt]?: ScriptViewExt[K] | undefined },
): void {
  const st = store.getState();
  const next: Record<string, unknown> = { ...scriptExt(st.view), ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  st.setViewExt(SCRIPT_EXT, next);
}

export function isScriptOpen(view: Pick<ViewState, 'ext'>): boolean {
  return scriptExt(view).open === true;
}

/** Abre/fecha o Modo Roteiro (o pendente do campo em edição é gravado antes — quem chama já fez `flushPending`). */
export function setScriptOpen(store: EditorStore, open: boolean): void {
  patchScript(store, {
    open: open || undefined,
    ...(open ? { editSeq: (scriptExt(store.getState().view).editSeq ?? 0) + 1 } : {}),
  });
}

/** Pede para a linha do slide ativo entrar em edição (depois da Nova Fala). */
export function requestScriptEdit(store: EditorStore): void {
  patchScript(store, { editSeq: (scriptExt(store.getState().view).editSeq ?? 0) + 1 });
}

/** Abre a janela do colar com o texto (`null` fecha). */
export function openPaste(store: EditorStore, paste: PendingPaste | null): void {
  patchScript(store, { paste: paste ?? undefined });
}
