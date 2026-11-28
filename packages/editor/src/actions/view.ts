/**
 * Estado de visão da camada sem código (`view.ext.actions`, dono: E11): a janela Link aberta (para
 * quais objetos, ou para o TEXTO em edição), a janela de Inserir › Rótulo de Variável / Campo de
 * Texto, e o que o painel Configurações de Ação mostra (o objeto ou o slide; a aba).
 */
import type { ObjectId, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import type { EditorStore, ViewState } from '../doc/store.ts';

export const ACTIONS_EXT = 'actions';

/** Janela Link: objetos do slide, ou o trecho de texto da forma em edição (`text`). */
export interface LinkDialogState {
  slide: SlideId;
  ids: readonly ObjectId[];
  /** Link de TRECHO (texto selecionado na edição no lugar). */
  text: boolean;
}

/** Janela de Inserir › Rótulo de Variável / Campo de Texto (escolher a variável antes de desenhar). */
export type ControlDialogState = { kind: 'label' | 'textInput' };

/**
 * Painel Configurações de Ação: o objeto selecionado, o SLIDE (Ao Entrar/Ao Sair, Avançar, Escolhas; F6: Avançar após…
 * para, Mostrar na sequência só quando…, Só deixar avançar quando…, Regras do Slide, Minigame deste slide) ou, F6
 * (L06), o CAPÍTULO do slide (Regras do Capítulo).
 */
export type ActionsPaneMode = 'object' | 'slide' | 'chapter';
export type ActionsPaneTab = 'click' | 'hover';

/** Seção do modo Slide/Capítulo a destacar (e rolar até ela). */
export type ActionsPaneFocus =
  | 'enter'
  | 'exit'
  | 'advance'
  | 'choices'
  // F6 (L06)
  | 'showWhen'
  | 'advanceWhen'
  | 'rules'
  | 'chapterRules'
  | 'module';

export interface ActionsViewExt {
  link: LinkDialogState | null;
  control: ControlDialogState | null;
  mode: ActionsPaneMode;
  tab: ActionsPaneTab;
  /** Seção do modo slide a destacar (`game.choices` abre direto nas Escolhas). */
  focus: ActionsPaneFocus | null;
}

export const ACTIONS_DEFAULTS: ActionsViewExt = Object.freeze({
  link: null,
  control: null,
  mode: 'object',
  tab: 'click',
  focus: null,
});

export function actionsExt(view: Pick<ViewState, 'ext'>): ActionsViewExt {
  return (view.ext[ACTIONS_EXT] as ActionsViewExt | undefined) ?? ACTIONS_DEFAULTS;
}

export function setActionsExt(store: EditorStore, patch: Partial<ActionsViewExt>): void {
  const st = store.getState();
  const cur = actionsExt(st.view);
  const next = { ...cur, ...patch };
  if ((Object.keys(next) as (keyof ActionsViewExt)[]).some((k) => next[k] !== cur[k])) st.setViewExt(ACTIONS_EXT, next);
}

export function openLinkDialog(store: EditorStore, state: LinkDialogState | null): void {
  setActionsExt(store, { link: state });
}

export function openControlDialog(store: EditorStore, state: ControlDialogState | null): void {
  setActionsExt(store, { control: state });
}

/** Abre o painel Configurações de Ação (no modo e na aba pedidos). */
export function openActionsPane(
  env: EditorEnv,
  patch: Partial<Pick<ActionsViewExt, 'mode' | 'tab' | 'focus'>> = {},
): void {
  setActionsExt(env.store, { focus: null, ...patch });
  const st = env.store.getState();
  if (st.view.taskPane !== 'actions') st.setView({ taskPane: 'actions' });
}

/**
 * `onKeyDown` das janelas da camada sem código (Link, Rótulo de Variável/Campo de Texto): Esc fecha
 * SEMPRE. Uma dica (Tooltip do Fluent) que ficou aberta na faixa atrás da janela — o botão que a abriu —
 * faz `preventDefault` no Esc na captura do documento, e a `DialogSurface` ignora Esc já "tratado": o
 * 1º Esc era engolido (pendência da onda A do E03, "a dica que engole o 1º Esc"). Com uma lista
 * suspensa aberta DENTRO da janela, o Esc é dela (fecha só a lista).
 */
export function closeOnEscape(
  close: () => void,
): (e: { key: string; target: EventTarget | null; preventDefault(): void }) => void {
  return (e) => {
    if (e.key !== 'Escape') return;
    const t = e.target as { closest?: (sel: string) => unknown } | null;
    if (t?.closest?.('[aria-expanded="true"]')) return;
    e.preventDefault();
    close();
  };
}
