/**
 * Contornos de TECLADO do palco (dono: E05). São pedidos ao E03 e ao E04 na seção E05 do
 * `CONTRACT.md` e continuam inofensivos quando os donos atenderem:
 *
 * 1. **Alt usado com o mouse não abre as KeyTips**, como no Office. O Alt apertado com o botão do
 *    mouse segurado no palco (Alt = sem encaixe, `tools/select.ts`) e solto no meio do arrasto, ou
 *    depois de soltar o botão, abria as letras. Com elas na tela, o Esc ia para as KeyTips e não
 *    cancelava mais o arrasto. O controlador das KeyTips (`ribbon/KeyTips.tsx`, E03) escuta em
 *    CAPTURA na janela antes de todos e consome o Alt solto, então o palco não chega antes dele.
 *    Por isso o palco FECHA as letras que abrirem nessas condições (num microtask, antes de o
 *    navegador pintar) e segura o Alt solto que sobrar: sem o `preventDefault`, o navegador
 *    levaria o foco do teclado para a barra dele (medido pelo E03 com teclas do sistema).
 * 2. **Selecionar Tudo com o foco nas miniaturas**: a tecla não é do palco (`keyWhen` de
 *    `object.selectAll`) e ninguém a trata ainda (o "selecionar todos os slides" é pedido ao
 *    E04). O navegador selecionava o texto da página (Ctrl+A) ou, na janela de aplicativo, abria
 *    outra aba (Ctrl+T). O palco segura a tecla DEPOIS de todos os atalhos: o ouvinte de bolha é
 *    acrescentado durante o próprio evento e fica no fim da fila, qualquer que seja a ordem de
 *    montagem. Se um comando já tratou a tecla (`defaultPrevented`), não faz nada.
 */
import { isTypingTarget, shortcutOf } from '../commands-ui/shortcuts.ts';
import type { EditorStore, KeyboardProfile } from '../doc/store.ts';
import { KEYTIPS_EXT, keyTipStateOf } from '../ribbon/keytips.ts';

/** Teclas do Selecionar Tudo (as do comando planejado `object.selectAll`, nos dois perfis). */
export const SELECT_ALL_KEYS: {
  readonly keys: readonly string[];
  readonly keysByProfile: Readonly<Partial<Record<KeyboardProfile, readonly string[]>>>;
} = {
  keys: ['Ctrl+A'],
  // Ctrl+T numa ABA comum abre outra aba (o Chromium não entrega): Ctrl+A fica como reserva
  keysByProfile: { pt: ['Ctrl+T', 'Ctrl+A'] },
};

export interface CanvasKeyGuardDeps {
  store: EditorStore;
  /** Há um botão do mouse segurado no palco (gesto da ferramenta em andamento)? */
  pressed(): boolean;
}

export interface CanvasKeyGuard {
  /** Evento de ponteiro do palco com o botão segurado: o Alt dele conta como "usado com o mouse". */
  pointer(e: { altKey: boolean }): void;
  dispose(): void;
}

/** Liga os contornos na janela; `dispose` desliga tudo. */
export function installCanvasKeyGuards(deps: CanvasKeyGuardDeps, win: Window = window): CanvasKeyGuard {
  const { store, pressed } = deps;
  /** O Alt foi apertado (ou estava apertado) com o botão do mouse segurado no palco. */
  let altWithMouse = false;
  let closing = false;
  const timers = new Set<number>();
  const later = (fn: () => void): void => {
    const t = win.setTimeout(() => {
      timers.delete(t);
      fn();
    }, 0);
    timers.add(t);
  };

  const closeKeyTips = (): void => {
    const st = store.getState();
    if (st.view.keyTips) st.setView({ keyTips: false });
    if (st.view.ext[KEYTIPS_EXT] !== undefined) st.setViewExt(KEYTIPS_EXT, undefined);
  };

  // as letras ABRIRAM: com o botão segurado no palco, ou pelo Alt solto que foi usado com o mouse
  // (o Alt sozinho abre no nível de cima, sem letra digitada), fecham antes de pintar
  const unsubscribe = store.subscribe((s, prev) => {
    if (closing) return;
    const now = keyTipStateOf(s.view);
    if (!now || keyTipStateOf(prev.view)) return;
    const byAltTap = now.level === 'root' && !now.typed;
    if (!pressed() && !(altWithMouse && byAltTap)) return;
    altWithMouse = false;
    closing = true;
    // o `openKeyTips` muda 2 campos em seguida: fechar no fim dele (antes da pintura)
    queueMicrotask(() => {
      closing = false;
      if (keyTipStateOf(store.getState().view)) closeKeyTips();
    });
  });

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Alt') {
      // Alt NOVO sem o botão segurado: a marca de um gesto anterior não vale mais (o Alt solto
      // dele pode ter sido consumido pelas KeyTips sem abrir nada — janela modal, por exemplo)
      if (!e.repeat) altWithMouse = pressed();
      else if (pressed()) altWithMouse = true;
      return;
    }
    holdSelectAll(e);
  };

  // Alt solto que as KeyTips NÃO consumiram (não estava armado) depois de usado com o mouse: o
  // navegador levaria o foco do teclado para a barra dele
  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.key !== 'Alt' || !altWithMouse) return;
    e.preventDefault();
    // limpa depois do evento (as KeyTips, se escutarem depois do palco, ainda veem a marca)
    later(() => (altWithMouse = false));
  };

  const onBlur = (): void => {
    altWithMouse = false;
  };

  /** Selecionar Tudo com o foco nas miniaturas e ninguém tratando: segura a tecla no fim da fila. */
  const holdSelectAll = (e: KeyboardEvent): void => {
    const st = store.getState();
    const view = st.view;
    if (!st.doc || view.focus !== 'slides' || view.modals.length > 0 || view.preview !== null) return;
    if (e.defaultPrevented || isTypingTarget(e.target)) return;
    const key = shortcutOf(e);
    const keys = SELECT_ALL_KEYS.keysByProfile[view.keyboardProfile] ?? SELECT_ALL_KEYS.keys;
    if (!key || !keys.includes(key)) return;
    const last = (ev: Event): void => {
      win.removeEventListener('keydown', last);
      if (ev === e && !e.defaultPrevented) e.preventDefault();
    };
    win.addEventListener('keydown', last);
    // propagação parada por um campo antes da janela: o ouvinte não roda; sai no próximo ciclo
    later(() => win.removeEventListener('keydown', last));
  };

  win.addEventListener('keydown', onKeyDown, { capture: true });
  win.addEventListener('keyup', onKeyUp, { capture: true });
  win.addEventListener('blur', onBlur);
  return {
    pointer(e) {
      if (e.altKey) altWithMouse = true;
    },
    dispose() {
      unsubscribe();
      win.removeEventListener('keydown', onKeyDown, { capture: true });
      win.removeEventListener('keyup', onKeyUp, { capture: true });
      win.removeEventListener('blur', onBlur);
      for (const t of timers) win.clearTimeout(t);
      timers.clear();
    },
  };
}
