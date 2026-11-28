/**
 * Estado de VISÃO da guia Desenvolvedor (dono: L10): a janela **Editor de Scripts** (aberta, arquivo ativo, abas,
 * painel de baixo), o painel **Console** e a janela **Novo Script** (`view.ext.code`). Nada de documento aqui.
 */
import type { EditorStore, ViewState } from '../doc/store.ts';
import type { ScriptKind } from './templates.ts';

/** `view.ext.code`. */
export const CODE_EXT = 'code';

/** IDs das janelas (pelo store — `openModal`). */
export const SCRIPTS_MODAL = 'code.scripts';
export const NEW_SCRIPT_MODAL = 'code.newScript';
export const TRUST_MODAL = 'code.trust';

export type CodeBottomTab = 'problems' | 'console';

export interface CodeViewExt {
  /** Editor de Scripts aberto. */
  readonly open?: boolean | undefined;
  /** Arquivo ativo (`scripts/…` ou `import/vba/…` — só leitura). */
  readonly file?: string | undefined;
  /** Abas abertas (na ordem). */
  readonly tabs?: readonly string[] | undefined;
  /** Painel de baixo. */
  readonly bottom?: CodeBottomTab | undefined;
  /** Console solto (Desenvolvedor › Console) — também por cima da prévia. */
  readonly console?: boolean | undefined;
  /** O Console solto minimizado (só a barra). */
  readonly consoleMin?: boolean | undefined;
  /** Janela Novo Script (com o tipo escolhido, se veio do menu). */
  readonly newScript?: { readonly kind?: ScriptKind } | null | undefined;
  /** Linha a mostrar ao abrir (ir para o erro). */
  readonly line?: number | undefined;
  /** Com a prévia aberta, o Editor de Scripts aparece ENCAIXADO à direita, por cima dela (Alt+F11 na prévia). */
  readonly dock?: boolean | undefined;
}

const EMPTY: CodeViewExt = Object.freeze({});

/**
 * Largura do Editor de Scripts ENCAIXADO à direita da prévia (Alt+F11 nela). A prévia ENCOLHE do mesmo tanto (L11: com
 * a janela por cima, a metade direita do jogo — de onde vêm os inimigos do Heli —, o "Fogo" e o "Fechar (Esc)" ficavam
 * escondidos atrás do código).
 */
export const SCRIPTS_DOCK_WIDTH = 'min(720px, 46vw)';

/** O Editor de Scripts está encaixado na prévia aberta (a prévia deixa a faixa da direita para ele)? */
export function scriptsDocked(view: Pick<ViewState, 'ext' | 'preview'>): boolean {
  const c = codeExt(view);
  return view.preview !== null && c.open === true && c.dock === true;
}

export function codeExt(view: Pick<ViewState, 'ext'>): CodeViewExt {
  return (view.ext[CODE_EXT] as CodeViewExt | undefined) ?? EMPTY;
}

export function patchCodeExt(store: EditorStore, patch: Partial<CodeViewExt>): void {
  const st = store.getState();
  const next: Record<string, unknown> = { ...codeExt(st.view), ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  st.setViewExt(CODE_EXT, next);
}

/** Abre o Editor de Scripts (num arquivo — vira aba —, na linha pedida). */
export function openScripts(store: EditorStore, file?: string, line?: number): void {
  const cur = codeExt(store.getState().view);
  const tabs = file && !(cur.tabs ?? []).includes(file) ? [...(cur.tabs ?? []), file] : cur.tabs;
  patchCodeExt(store, { open: true, ...(file ? { file } : {}), ...(tabs ? { tabs } : {}), line });
}

/**
 * Fecha o Editor de Scripts. ANTES, o pendente do editor é descarregado (`flushPending`): o rascunho digitado entra
 * no documento (que fica "sujo" — Alterações não salvas, o aviso de sair da página), nunca some com a janela.
 */
export function closeScripts(store: EditorStore): void {
  store.getState().flushPending();
  patchCodeExt(store, { open: undefined, line: undefined });
}

/** Fecha uma aba (o ativo passa à vizinha) — o rascunho dela entra no documento antes, como no Fechar. */
export function closeTab(store: EditorStore, file: string): void {
  store.getState().flushPending();
  const cur = codeExt(store.getState().view);
  const tabs = (cur.tabs ?? []).filter((t) => t !== file);
  const i = (cur.tabs ?? []).indexOf(file);
  const active = cur.file === file ? (tabs[Math.min(i, tabs.length - 1)] ?? undefined) : cur.file;
  patchCodeExt(store, { tabs, file: active });
}

export function setBottomTab(store: EditorStore, bottom: CodeBottomTab): void {
  patchCodeExt(store, { bottom });
}

export function toggleConsole(store: EditorStore, open?: boolean): void {
  const cur = codeExt(store.getState().view).console === true;
  patchCodeExt(store, { console: (open ?? !cur) ? true : undefined });
}

export function openNewScript(store: EditorStore, kind?: ScriptKind): void {
  patchCodeExt(store, { newScript: kind ? { kind } : {} });
}

export function closeNewScript(store: EditorStore): void {
  patchCodeExt(store, { newScript: undefined });
}
