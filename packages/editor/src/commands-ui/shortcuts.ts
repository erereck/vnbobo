/**
 * Atalhos de teclado (os do PowerPoint, nos perfis "em português" e "em inglês" —
 * docs/EDITOR.md §3.6). Forma canônica: modificadores na ordem `Ctrl+Alt+Shift+` + tecla
 * (`KeyboardEvent.key` em maiúscula para letras; nomes como `Delete`, `PageDown`, `F5`, `ArrowUp`).
 *
 * Regra de segurança: uma tecla que no PowerPoint é do editor e no NAVEGADOR recarrega, imprime,
 * abre outra página ou sai da página (F5, Ctrl+R, Ctrl+S, Ctrl+P, Alt+←…) NUNCA chega ao
 * navegador — mesmo quando o comando ainda é planejado, está desabilitado ou o foco está num
 * campo de texto. Ctrl+N, Ctrl+W e Ctrl+T o Chromium não entrega à página numa ABA comum (numa
 * janela de app — `--app=`, o lançador — entrega; medição no E03); o aviso de saída
 * (`beforeunload`, App) cobre o Ctrl+W.
 *
 * Quem vale com o quê aberto (estado no store, não no App): prévia aberta → só escopo `preview`;
 * janela modal (`view.modals`) → só `global` e escopo `modal`; foco num campo de texto → só
 * `global` e escopo `textEdit` (e `modal` dentro de uma janela). F6 (W13 onda 2, Pedido 3 da L09): num MODO DE
 * EXIBIÇÃO de tarefa (`view.mode` ≠ Normal/Classificação — o Mapa do Jogo), os escopos `slides`, `canvas` e `textEdit`
 * NÃO valem (as miniaturas e o palco estão escondidos atrás do modo); o modo trata o resto (o Mapa filtra também os
 * comandos gerais que agem na seleção — `mapKeyVerdict`).
 */
import type { EditorEnv } from '../app/env.tsx';
import { BUILTIN_VIEW_MODES } from '../app/view-modes.ts';
import { pendingNote, type CommandScope, type UiCommandRegistry } from './registry.ts';

/** Escopos que um modo de exibição de TAREFA (o Mapa) esconde: o atalho deles não roda com o modo aberto. */
export const TASK_MODE_HIDDEN_SCOPES: ReadonlySet<CommandScope> = new Set(['slides', 'canvas', 'textEdit']);

/** `view.mode` é um modo de exibição de TAREFA (não Normal nem Classificação de Slides)? */
export function isTaskViewMode(mode: string): boolean {
  return !(BUILTIN_VIEW_MODES as readonly string[]).includes(mode);
}

/**
 * Pontuação pela POSIÇÃO física (`KeyboardEvent.code`), não pelo caractere (`key`) — como os
 * atalhos do Office no Windows, que são teclas VIRTUAIS: no ABNT2 a tecla à direita do P é `´`
 * (tecla MORTA: `key` = `Dead`) e o `[` fica onde o teclado americano tem o `]`; Ctrl+[ / Ctrl+]
 * (fonte −1/+1) e Ctrl+Shift+< / > (fonte menor/maior) ficam no MESMO lugar nos dois teclados
 * (docs/EDITOR.md §3.6). `[sem Shift, com Shift]`; sem `code` (eventos sintéticos), vale o `key`.
 */
const BY_CODE: Readonly<Record<string, readonly [string, string]>> = {
  BracketLeft: ['[', '['],
  BracketRight: [']', ']'],
  Backslash: ['\\', '\\'],
  Comma: [',', '<'],
  Period: ['.', '>'],
};

export function shortcutOf(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> & { readonly code?: string },
): string | null {
  const key = e.key;
  if (!key || key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta') return null;
  const positional = e.code ? BY_CODE[e.code] : undefined;
  // o Espaço ANTES do "1 caractere": `key` = ' ' viraria "Ctrl+ " e Ctrl+Espaço (Limpar Formatação)
  // nunca casaria (Pedido do E09)
  const name = positional
    ? positional[e.shiftKey ? 1 : 0]
    : key === ' ' || key === 'Spacebar'
      ? 'Space'
      : key.length === 1
        ? key.toUpperCase()
        : key === 'Del'
          ? 'Delete'
          : key;
  const mods = [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : ''].filter(Boolean);
  return [...mods, name].join('+');
}

/** Nomes de tecla para MOSTRAR (dicas, menus, Pesquisar): setas como no teclado, "Espaço"… */
const KEY_LABELS: Readonly<Record<string, string>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Space: 'Espaço',
  Escape: 'Esc',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
};

/** Atalho canônico (`Ctrl+ArrowUp`) como texto da interface (`Ctrl+↑`). */
export function displayShortcut(key: string): string {
  return key
    .split('+')
    .map((p) => KEY_LABELS[p] ?? p)
    .join('+');
}

/**
 * Teclas do NAVEGADOR que o editor sempre segura (recarregar, salvar página, imprimir, abrir,
 * localizar, histórico, downloads, favoritos, código-fonte, inspecionar, voltar/avançar, ajuda,
 * navegação por cursor…) — quase todas são atalhos do PowerPoint também.
 */
export const RESERVED_BROWSER_KEYS: ReadonlySet<string> = new Set([
  'F1',
  'F3',
  'Shift+F3',
  'F5',
  'Shift+F5',
  'Ctrl+F5',
  'F6',
  'Shift+F6',
  'F7',
  'F12',
  'Ctrl+R',
  'Ctrl+Shift+R',
  'Ctrl+S',
  'Ctrl+Shift+S',
  'Ctrl+O',
  'Ctrl+P',
  'Ctrl+F',
  'Ctrl+H',
  'Ctrl+E',
  'Ctrl+L',
  'Ctrl+K',
  'Ctrl+J',
  'Ctrl+G',
  'Ctrl+Shift+G',
  'Ctrl+D',
  'Ctrl+Shift+D',
  'Ctrl+M',
  'Ctrl+B',
  'Ctrl+I',
  'Ctrl+U',
  'Ctrl+Shift+C',
  'Ctrl+Shift+O',
  'Ctrl+Shift+B',
  'Ctrl+Shift+Delete',
  'Alt+Home',
  'Alt+ArrowLeft',
  'Alt+ArrowRight',
  // Falante (Ctrl+1..9, E15): num campo que não é a aba Fala (Anotações, Formatar) a tecla trocava de ABA no navegador
  // (pedido 1 do E15, W6)
  'Ctrl+1',
  'Ctrl+2',
  'Ctrl+3',
  'Ctrl+4',
  'Ctrl+5',
  'Ctrl+6',
  'Ctrl+7',
  'Ctrl+8',
  'Ctrl+9',
]);

/**
 * Atalhos que o Chromium NÃO entrega à página numa ABA comum (abre janela/aba, fecha a aba).
 * Medido no Edge 155 (E03, `e2e/E03-window.ts --os-keys`, teclas do SISTEMA por `keybd_event`):
 * - aba comum: Ctrl+N (janela nova), Ctrl+T (aba nova) e Ctrl+W (fecha a aba; com alteração não
 *   gravada, o aviso de saída aparece) NÃO chegam à página — nem em TELA CHEIA com Keyboard Lock
 *   (`navigator.keyboard.lock()` = ok, e mesmo assim não chegam);
 * - janela de APLICATIVO (`msedge --app=<url>`, como o lançador abre): os três CHEGAM; Ctrl+N
 *   (Negrito no perfil pt) e Ctrl+T (Selecionar Tudo) são segurados pelo editor; Ctrl+W não é
 *   atalho do editor e fecha a janela (com o aviso de saída se houver alteração não gravada).
 * Por isso a barra de status mostra UMA dica fora do modo aplicativo (`isAppWindow`).
 */
export const NOT_INTERCEPTABLE_KEYS: readonly string[] = [
  'Ctrl+N',
  'Ctrl+W',
  'Ctrl+T',
  'Ctrl+Shift+N',
  'Ctrl+Shift+T',
  'Ctrl+Shift+W',
];

/**
 * O editor está numa janela de APLICATIVO (`--app=`, lançador) — onde Ctrl+N/T chegam à página?
 * Medido: `display-mode: standalone` vale na janela `--app` e não numa aba (`window.toolbar.visible`
 * e afins são `true` nas duas, não servem).
 */
export function isAppWindow(win: Pick<Window, 'matchMedia'> | undefined = globalThis.window): boolean {
  try {
    return win?.matchMedia?.('(display-mode: standalone)').matches === true;
  } catch {
    return false;
  }
}

/** O alvo do evento é um campo onde o teclado é do texto (input, textarea, contenteditable)? */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset'].includes(type);
  }
  return el.isContentEditable === true;
}

const INTERACTIVE_ROLES = new Set([
  'button',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'checkbox',
  'radio',
  'switch',
  'slider',
  'spinbutton',
  'combobox',
  'treeitem',
  'link',
]);

/**
 * O alvo é um CONTROLE (botão, aba, item de menu, controle deslizante…)? Teclas sem Ctrl/Alt
 * (Enter, Espaço, Delete, setas) num controle são dele — Enter num botão da faixa não pode
 * também criar um slide.
 */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'button' || (tag === 'a' && el.hasAttribute('href'))) return true;
  if (tag === 'input') return true;
  const role = el.getAttribute('role');
  return role !== null && INTERACTIVE_ROLES.has(role);
}

export interface ShortcutContext {
  /**
   * Força "janela modal aberta" (testes). Padrão: `view.modals` do store — Backstage, Localizar,
   * Configurações de Ação… (`openModal`): só os comandos `global` e de escopo `modal` valem (o
   * documento está escondido/bloqueado).
   */
  modal?: boolean;
  /** Força "prévia aberta" (testes). Padrão: `view.preview` do store. */
  preview?: boolean;
}

/**
 * - `ran`: um comando rodou;
 * - `pending`: a tecla é de um comando planejado (a barra de mensagens diz "em breve");
 * - `blocked`: nada rodou, mas a tecla é do editor (comando desabilitado) ou do navegador perigoso;
 * - `none`: a tecla não é nossa (o navegador/campo fica com ela).
 * O chamador faz `preventDefault` em tudo menos `none`.
 */
export type ShortcutOutcome = 'ran' | 'pending' | 'blocked' | 'none';

/**
 * Teclas que o ProseMirror SEGURA sozinho no texto em edição (`captureKeyDown`: Ctrl+B/I/Y/Z, para o navegador não
 * aplicar o negrito/itálico DELE no `contenteditable`) — mesmo quando o texto não as usa. No perfil português o
 * Ctrl+B é o SALVAR (o negrito é Ctrl+N): com o `preventDefault` do ProseMirror o roteador desistia (`defaultPrevented`)
 * e nada era salvo nem formatado (achado do verificador da W7 no Edge). A sessão de texto marca a tecla que não usou
 * (`yieldKeyToApp`) e o roteador a trata mesmo assim.
 */
export const EDITOR_CAPTURED_KEYS: ReadonlySet<string> = new Set(['Ctrl+B', 'Ctrl+I', 'Ctrl+Y', 'Ctrl+Z']);

const yielded = new WeakSet<Event>();

/** O campo de texto não usou a tecla (só a segurou do navegador): ela continua sendo do app. */
export function yieldKeyToApp(e: Event): void {
  yielded.add(e);
}

export function handleShortcut(
  e: KeyboardEvent,
  registry: UiCommandRegistry,
  env: EditorEnv,
  ctx: ShortcutContext = {},
): ShortcutOutcome {
  // um campo (Tiptap, menu) já tratou — menos a tecla que ele só segurou do navegador (`yieldKeyToApp`)
  if (e.defaultPrevented && !yielded.has(e)) return 'none';
  const key = shortcutOf(e);
  if (!key) return 'none';
  const typing = isTypingTarget(e.target);
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d+$/.test(e.key);
  if (plain && !typing && isInteractiveTarget(e.target)) return 'none';
  const view = env.store.getState().view;
  const preview = ctx.preview ?? view.preview !== null;
  const modal = ctx.modal ?? view.modals.length > 0;
  const taskMode = isTaskViewMode(view.mode);
  let matched = false;
  for (const cmd of registry.forKey(key)) {
    const scope = cmd.scope ?? 'app';
    // o modo de exibição da tarefa (o Mapa) cobre as miniaturas e o palco: os atalhos deles não rodam
    if (taskMode && !preview && !modal && TASK_MODE_HIDDEN_SCOPES.has(scope)) continue;
    if (preview) {
      if (scope !== 'preview') continue;
    } else if (scope === 'preview') {
      continue;
    } else if (modal && !cmd.global && scope !== 'modal') {
      continue;
    } else if (!modal && scope === 'modal') {
      continue;
    }
    if (typing && !cmd.global && scope !== 'textEdit' && scope !== 'modal') continue;
    if (cmd.keyWhen && !cmd.keyWhen(env, key)) continue;
    matched = true;
    if (cmd.pending) {
      env.store.getState().notify('info', `${cmd.label}: ${pendingNote(cmd)}.`);
      return 'pending';
    }
    if (!registry.isEnabled(cmd, env)) continue;
    env.store.getState().flushPending();
    void cmd.run(env);
    return 'ran';
  }
  if (RESERVED_BROWSER_KEYS.has(key)) return 'blocked';
  return matched && !typing ? 'blocked' : 'none';
}
