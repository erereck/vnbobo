/**
 * Telas da prévia F5 (E12) por cima do palco, em DOM puro como as do player (o jogo pede e espera
 * resposta por promessa — `GameUi`): mensagem, caixa de texto, cartão "Vencer / Perder / Pular",
 * pausa nativa, salvar/carregar (saves em MEMÓRIA: a prévia não suja os saves do jogador), tela de
 * título e capítulos, fim de jogo, painel de depuração (F2) e os controles de toque de um módulo.
 * Alvos ≥ 44 px. A camada é IRMÃ do palco (não filha): um toque numa tela não chega ao jogo.
 */

export type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props: { class?: string; text?: string; attrs?: Record<string, string> } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v);
  for (const c of children) if (c) el.append(c);
  return el;
}

export interface ButtonSpec {
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  /** `data-action` estável (testes). */
  id?: string;
}

export function button(doc: Document, b: ButtonSpec): HTMLButtonElement {
  const el = h(doc, 'button', {
    class: `nve-pv-btn${b.primary ? ' nve-pv-primary' : ''}`,
    text: b.label,
    attrs: { type: 'button', ...(b.id ? { 'data-action': b.id } : {}) },
  });
  el.disabled = !!b.disabled;
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!el.disabled) b.onClick();
  });
  return el;
}

const STYLE_ID = 'nve-preview-style';

/** Estilo das telas (uma vez por documento). */
export function ensurePreviewStyles(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.nve-pv-ui{position:absolute;inset:0;pointer-events:none;z-index:2;font-family:'Segoe UI',system-ui,sans-serif;color:#fff}
.nve-pv-screen{position:absolute;inset:0;display:flex;flex-direction:column;pointer-events:auto;background:rgba(0,0,0,.62);padding:8px 12px;box-sizing:border-box;overflow:auto}
.nve-pv-panel{margin:auto;display:flex;flex-direction:column;gap:10px;align-items:stretch;min-width:min(320px,90%);max-width:min(560px,96%);background:rgba(32,32,32,.94);border-radius:8px;padding:16px;box-shadow:0 6px 24px rgba(0,0,0,.5)}
.nve-pv-title{margin:0 0 4px;font-size:20px;font-weight:600}
.nve-pv-text{margin:0;font-size:15px;line-height:1.4;white-space:pre-line}
.nve-pv-small{margin:0;font-size:13px;opacity:.8;white-space:pre-line}
.nve-pv-row{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.nve-pv-col{display:flex;flex-direction:column;gap:8px}
.nve-pv-btn{min-height:44px;min-width:44px;padding:0 16px;border-radius:4px;border:1px solid #8a8a8a;background:#2d2d2d;color:#fff;font-size:15px;cursor:pointer;white-space:pre-line;text-align:center}
.nve-pv-btn:hover:not(:disabled){background:#3d3d3d}
.nve-pv-btn:disabled{opacity:.45;cursor:default}
.nve-pv-btn:focus-visible{outline:2px solid #fff;outline-offset:2px}
.nve-pv-locked{justify-content:stretch;flex-wrap:nowrap}
.nve-pv-locked .nve-pv-btn:first-child{flex:1}
.nve-pv-primary{background:#c43e1c;border-color:#c43e1c}
.nve-pv-primary:hover:not(:disabled){background:#a8341a}
.nve-pv-input{min-height:44px;font-size:16px;padding:0 10px;border-radius:4px;border:1px solid #8a8a8a;background:#111;color:#fff}
.nve-pv-toast{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);background:rgba(20,20,20,.92);color:#fff;padding:10px 16px;border-radius:6px;font-size:14px;pointer-events:none;max-width:90%;text-align:center}
.nve-pv-dev{position:absolute;top:8px;right:8px;width:min(340px,60%);max-height:calc(100% - 16px);overflow:auto;pointer-events:auto;background:rgba(20,20,20,.95);border:1px solid #555;border-radius:6px;padding:10px;font-size:13px;display:flex;flex-direction:column;gap:8px}
.nve-pv-dev table{border-collapse:collapse;width:100%}
.nve-pv-dev td{padding:2px 4px;border-bottom:1px solid #333;vertical-align:middle}
.nve-pv-dev input{width:100%;box-sizing:border-box;background:#111;color:#fff;border:1px solid #555;border-radius:3px;min-height:28px}
.nve-pv-controls{position:absolute;left:0;right:0;bottom:8px;display:flex;justify-content:center;gap:12px;pointer-events:auto}
.nve-pv-controls .nve-pv-btn{min-width:56px;min-height:56px;font-size:18px;background:rgba(45,45,45,.85)}
`;
  doc.head.appendChild(style);
}

/** Camada de telas por cima do palco. */
export class PreviewUi {
  readonly el: HTMLElement;
  readonly doc: Document;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pending = new Set<() => void>();

  constructor(parent: HTMLElement) {
    this.doc = parent.ownerDocument;
    ensurePreviewStyles(this.doc);
    this.el = h(this.doc, 'div', { class: 'nve-pv-ui', attrs: { 'data-testid': 'preview-ui' } });
    parent.appendChild(this.el);
  }

  /** Tela (painel centralizado); devolve o elemento e o fechamento. */
  screen(id: string, ...children: Child[]): { el: HTMLElement; close(): void } {
    const panel = h(this.doc, 'div', { class: 'nve-pv-panel' }, ...children);
    const el = h(this.doc, 'div', { class: 'nve-pv-screen', attrs: { role: 'dialog', 'data-screen': id } }, panel);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.appendChild(el);
    // o teclado vai para a tela (Enter/Espaço no 1º botão, como no player)
    queueMicrotask(() => el.querySelector<HTMLElement>('input, .nve-pv-primary, button')?.focus());
    return { el, close: () => el.remove() };
  }

  /** Fecha as telas abertas com este id (ou todas). */
  closeScreens(id?: string): void {
    for (const n of this.el.querySelectorAll<HTMLElement>('.nve-pv-screen'))
      if (id === undefined || n.dataset['screen'] === id) n.remove();
  }

  hasScreen(id: string): boolean {
    return !!this.el.querySelector(`.nve-pv-screen[data-screen="${id}"]`);
  }

  toast(text: string, ms = 2500): void {
    this.el.querySelector('.nve-pv-toast')?.remove();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    const el = h(this.doc, 'div', { class: 'nve-pv-toast', text, attrs: { role: 'status' } });
    this.el.appendChild(el);
    this.toastTimer = setTimeout(() => el.remove(), ms);
  }

  /**
   * Caixa que ESPERA resposta: resolve com a escolha, ou com `cancelValue` quando o `signal` aborta
   * (o slide que pediu saiu) ou no `destroy()` — ninguém fica esperando para sempre.
   */
  dialog<T>(
    cancelValue: T,
    signal: AbortSignal | undefined,
    build: (answer: (v: T) => void) => { close(): void },
  ): Promise<T> {
    return new Promise<T>((resolve) => {
      if (signal?.aborted) {
        resolve(cancelValue);
        return;
      }
      let settled = false;
      let screen: { close(): void } | null = null;
      const answer = (v: T): void => {
        if (settled) return;
        settled = true;
        this.pending.delete(cancel);
        signal?.removeEventListener('abort', cancel);
        screen?.close();
        resolve(v);
      };
      const cancel = (): void => answer(cancelValue);
      screen = build(answer);
      this.pending.add(cancel);
      signal?.addEventListener('abort', cancel, { once: true });
    });
  }

  modal(text: string, signal?: AbortSignal): Promise<void> {
    return this.dialog<void>(undefined, signal, (answer) =>
      this.screen(
        'modal',
        h(this.doc, 'p', { class: 'nve-pv-text', text }),
        h(
          this.doc,
          'div',
          { class: 'nve-pv-row' },
          button(this.doc, { label: 'OK', primary: true, id: 'ok', onClick: () => answer() }),
        ),
      ),
    );
  }

  prompt(
    req: { title?: string; placeholder?: string; maxLength?: number; numeric?: boolean; password?: boolean },
    signal?: AbortSignal,
  ): Promise<string | null> {
    return this.dialog<string | null>(null, signal, (answer) => {
      const input = h(this.doc, 'input', { class: 'nve-pv-input', attrs: { autocomplete: 'off' } });
      input.type = req.password ? 'password' : 'text';
      if (req.numeric) input.inputMode = 'numeric';
      if (req.placeholder) input.placeholder = req.placeholder;
      if (req.maxLength !== undefined) input.maxLength = req.maxLength;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') answer(input.value);
        // Esc no campo cancela a caixa (não encerra a apresentação)
        if (e.key === 'Escape') {
          e.preventDefault();
          answer(null);
        }
      });
      return this.screen(
        'prompt',
        req.title ? h(this.doc, 'p', { class: 'nve-pv-text', text: req.title }) : null,
        input,
        h(
          this.doc,
          'div',
          { class: 'nve-pv-row' },
          button(this.doc, { label: 'Cancelar', id: 'cancel', onClick: () => answer(null) }),
          button(this.doc, { label: 'OK', primary: true, id: 'ok', onClick: () => answer(input.value) }),
        ),
      );
    });
  }

  /** Caixas abertas que esperam resposta (testes de vazamento). */
  get pendingDialogs(): number {
    return this.pending.size;
  }

  destroy(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = null;
    for (const cancel of [...this.pending]) cancel();
    this.el.remove();
  }
}
