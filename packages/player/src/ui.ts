/**
 * Telas e caixas do player em DOM puro (sem framework — DIRECAO #23). Mobile-first: alvos
 * ≥ 44 px (`--vnbobo-touch-min`), textos legíveis em 360 px de altura, tudo por cima do palco.
 * Cada tela devolve o elemento e um `close()`; quem abre decide o que fazer com a escolha.
 * Elementos de interface levam `data-nv-ui` (o toque neles não chega ao jogo).
 */

export type Child = Node | string | null | undefined | false;

/** Cria um elemento com classe, atributos e filhos. */
export function h<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props: {
    class?: string;
    text?: string;
    attrs?: Record<string, string>;
    on?: Record<string, (e: Event) => void>;
  } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v);
  for (const [k, fn] of Object.entries(props.on ?? {})) el.addEventListener(k, fn);
  for (const c of children) if (c) el.append(c);
  return el;
}

export interface ButtonSpec {
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  /** Identificador estável para testes/bot (`data-nv-action`). */
  id?: string;
}

export function button(doc: Document, b: ButtonSpec): HTMLButtonElement {
  const el = h(doc, 'button', {
    class: `nvp-btn${b.primary ? ' nvp-primary' : ''}`,
    text: b.label,
    attrs: { type: 'button', 'data-nv-ui': '', ...(b.id ? { 'data-nv-action': b.id } : {}) },
  });
  el.disabled = !!b.disabled;
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!el.disabled) b.onClick();
  });
  return el;
}

/** Folga (px) para um toque NÃO primário ainda contar como toque no botão quando o dedo escorrega. */
const SECONDARY_TAP_SLOP_PX = 12;

/**
 * Botão flutuante do JOGO que precisa responder a um 2º dedo — o ❚❚ com o polegar segurando ↑ no Heli (G7,
 * pedido 5 da G3). O navegador só gera `click` para o ponteiro PRIMÁRIO: um toque NÃO primário que começa no botão
 * (capturado) e termina dentro dele (± `SECONDARY_TAP_SLOP_PX`) age no `pointerup`. O primário, o mouse e o
 * teclado seguem pelo `click` de sempre — nunca os dois caminhos para o mesmo toque.
 */
export function actOnSecondaryPointers(el: HTMLButtonElement, act: () => void): void {
  const down = new Set<number>();
  el.addEventListener('pointerdown', (e) => {
    const pe = e as PointerEvent;
    if (pe.isPrimary) return;
    e.stopPropagation();
    down.add(pe.pointerId);
    try {
      el.setPointerCapture?.(pe.pointerId);
    } catch {
      // ponteiro já solto
    }
  });
  el.addEventListener('pointerup', (e) => {
    const pe = e as PointerEvent;
    if (!down.delete(pe.pointerId)) return;
    e.stopPropagation();
    const r = el.getBoundingClientRect();
    const s = SECONDARY_TAP_SLOP_PX;
    const inside =
      pe.clientX >= r.left - s && pe.clientX <= r.right + s && pe.clientY >= r.top - s && pe.clientY <= r.bottom + s;
    if (inside && !el.disabled && el.isConnected) act();
  });
  // cancelado (gesto do sistema) ou captura perdida sem `pointerup` (o `pointerup` chega antes do
  // `lostpointercapture`): esquece sem agir
  const forget = (e: Event): void => void down.delete((e as PointerEvent).pointerId);
  el.addEventListener('pointercancel', forget);
  el.addEventListener('lostpointercapture', forget);
}

/** Camada de interface por cima do palco (pilha de telas). */
export class UiLayer {
  readonly el: HTMLElement;
  private readonly doc: Document;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  /** Cancelamentos das caixas que esperam resposta (modal, prompt, cartão): `clear()` chama todos. */
  private readonly pending = new Set<() => void>();
  /**
   * W18 (celular-04): as caixas que o Voltar do Android FECHA (mensagem e caixa de texto do slide), na ordem em que
   * abriram — `back()` cancela a de cima, como o Cancelar dela; e os campos das caixas de texto abertas (`refocus`).
   */
  private readonly backable: (() => void)[] = [];
  private readonly openInputs: HTMLInputElement[] = [];

  constructor(parent: HTMLElement) {
    this.doc = parent.ownerDocument;
    this.el = h(this.doc, 'div', { class: 'nvp-ui', attrs: { 'data-nv-ui': '' } });
    parent.appendChild(this.el);
  }

  /** Tela cheia (título, capítulos, pausa nativa…): devolve o painel e o fechamento. */
  screen(cls: string, ...children: Child[]): { el: HTMLElement; close(): void } {
    const panel = h(this.doc, 'div', { class: `nvp-panel ${cls}` }, ...children);
    const el = h(
      this.doc,
      'div',
      { class: `nvp-screen ${cls}-screen`, attrs: { 'data-nv-ui': '', role: 'dialog' } },
      panel,
    );
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.appendChild(el);
    return {
      el,
      close: () => el.remove(),
    };
  }

  /** Mensagem rápida (não bloqueia). */
  toast(text: string, ms = 2500): void {
    this.el.querySelector('.nvp-toast')?.remove();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    const el = h(this.doc, 'div', { class: 'nvp-toast', text, attrs: { role: 'status' } });
    this.el.appendChild(el);
    this.toastTimer = setTimeout(() => el.remove(), ms);
  }

  /**
   * Caixa que ESPERA resposta: `build(answer)` monta a tela; a promessa resolve com a resposta,
   * ou com `cancelValue` quando `signal` aborta (o slide que pediu saiu) ou no `clear()` — a tela
   * fecha e ninguém fica esperando para sempre.
   */
  dialog<T>(
    cancelValue: T,
    signal: AbortSignal | undefined,
    build: (answer: (v: T) => void) => { close(): void },
    /** W18 (celular-04): o Voltar do Android fecha esta caixa (`back()`), respondendo `cancelValue`. */
    opts: { back?: boolean } = {},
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
        const at = this.backable.indexOf(cancel);
        if (at >= 0) this.backable.splice(at, 1);
        signal?.removeEventListener('abort', cancel);
        screen?.close();
        resolve(v);
      };
      const cancel = (): void => answer(cancelValue);
      screen = build(answer);
      this.pending.add(cancel);
      if (opts.back) this.backable.push(cancel);
      signal?.addEventListener('abort', cancel, { once: true });
    });
  }

  /**
   * W18 (celular-04): Voltar do Android com uma caixa do slide aberta (mensagem, caixa de texto): fecha a de cima como
   * o Cancelar dela (a mensagem, como o OK). `true` = fechou uma. Antes a pausa abria POR CIMA da caixa e, ao
   * Continuar, o campo ficava sem foco (o teclado do celular não voltava).
   */
  back(): boolean {
    const cancel = this.backable[this.backable.length - 1];
    if (!cancel) return false;
    cancel();
    return true;
  }

  /**
   * W18 (celular-04): devolve o foco ao campo da caixa de texto aberta (a de cima) — a pausa que abriu por cima dela
   * (❚❚) fechou. Chamado no mesmo toque do Continuar: o teclado do celular volta. `true` = havia campo.
   */
  refocus(): boolean {
    const input = this.openInputs[this.openInputs.length - 1];
    if (!input?.isConnected) return false;
    if (this.doc.activeElement !== input) input.focus();
    return true;
  }

  /** Mensagem que espera o OK. */
  modal(text: string, signal?: AbortSignal): Promise<void> {
    return this.dialog<void>(
      undefined,
      signal,
      (answer) =>
        this.screen(
          'nvp-modal',
          h(this.doc, 'p', { class: 'nvp-text', text }),
          h(
            this.doc,
            'div',
            { class: 'nvp-row' },
            button(this.doc, { label: 'OK', primary: true, id: 'ok', onClick: () => answer() }),
          ),
        ),
      { back: true },
    );
  }

  /** Caixa de texto (ação `prompt`). `null` = cancelado. */
  prompt(
    req: {
      title?: string;
      placeholder?: string;
      maxLength?: number;
      numeric?: boolean;
      password?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<string | null> {
    return this.dialog<string | null>(
      null,
      signal,
      (answer) => {
        const input = h(this.doc, 'input', { class: 'nvp-input', attrs: { 'data-nv-ui': '', autocomplete: 'off' } });
        input.type = req.password ? 'password' : 'text';
        if (req.numeric) input.inputMode = 'numeric';
        if (req.placeholder) input.placeholder = req.placeholder;
        if (req.maxLength !== undefined) input.maxLength = req.maxLength;
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') answer(input.value);
          e.stopPropagation();
        });
        const s = this.screen(
          'nvp-modal',
          req.title ? h(this.doc, 'p', { class: 'nvp-text', text: req.title }) : null,
          input,
          h(
            this.doc,
            'div',
            { class: 'nvp-row' },
            button(this.doc, { label: 'Cancelar', id: 'cancel', onClick: () => answer(null) }),
            button(this.doc, { label: 'OK', primary: true, id: 'ok', onClick: () => answer(input.value) }),
          ),
        );
        setTimeout(() => input.focus(), 0);
        this.openInputs.push(input);
        return {
          close: () => {
            const at = this.openInputs.indexOf(input);
            if (at >= 0) this.openInputs.splice(at, 1);
            s.close();
          },
        };
      },
      { back: true },
    );
  }

  /** Caixas abertas que esperam resposta (diagnóstico/testes). */
  get pendingDialogs(): number {
    return this.pending.size;
  }

  /** Fecha todas as telas; as caixas que esperavam resposta resolvem como canceladas. */
  clear(): void {
    for (const cancel of [...this.pending]) cancel();
    this.backable.length = 0;
    this.openInputs.length = 0;
    this.el.querySelectorAll('.nvp-screen').forEach((n) => n.remove());
  }

  destroy(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.clear();
    this.el.remove();
  }
}

/** Duração legível (tempo de jogo nos slots). */
export function formatPlaytime(ms: number): string {
  const min = Math.floor(ms / 60000);
  const hh = Math.floor(min / 60);
  return hh > 0 ? `${hh} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`;
}

/** Data/hora curta em pt-BR. */
export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

/** O mínimo do projeto que o rótulo do save usa (testável sem projeto inteiro). */
export interface LabelProject {
  chapters: readonly {
    id: string;
    title: string;
    kind?: string;
    sections: readonly { title?: string; slides: readonly string[] }[];
  }[];
}

/**
 * Rótulo de um save para o JOGADOR (W7, aceitação dos jogos): num jogo de vários capítulos de história, o capítulo
 * antes do nome da seção ("Episódio 1 · Ch 1 - Parte 2") — a seção do PowerPoint sozinha ("Ch 1 - Parte 2",
 * "Prólogo") soava interna. Lido do projeto pelo slide do save (vale também para os saves antigos, que guardaram só
 * a seção); num jogo de um capítulo (ou no launcher), a seção, como antes.
 * F6 (W13 onda 2, Pedido 1 da L07): o NOME DO LOCAL de um Ponto de save (`SaveAction.label` → `SaveData.label`, ex.
 * "Parque") vale no lugar da seção — é o rótulo gravado que não é o padrão do runtime (o título da seção do slide, ou
 * o do capítulo para seção sem título). Custo aceito: um save de uma seção RENOMEADA depois mostra o nome antigo dela.
 */
export function saveLabel(
  project: LabelProject,
  s: { slideId: string; label?: string | undefined; chapterId?: string | undefined },
): string {
  const ch =
    project.chapters.find((c) => c.sections.some((sec) => sec.slides.includes(s.slideId))) ??
    project.chapters.find((c) => c.id === s.chapterId);
  if (!ch) return s.label ?? s.slideId;
  const sec = ch.sections.find((x) => x.slides.includes(s.slideId));
  const place = sec && s.label && s.label !== sec.title && s.label !== ch.title ? s.label : '';
  const part = place || sec?.title || s.label || '';
  const stories = project.chapters.filter((c) => (c.kind ?? 'story') !== 'launcher').length;
  if (stories <= 1 || (ch.kind ?? 'story') === 'launcher') return part || ch.title;
  return !part || part === ch.title ? ch.title : `${ch.title} · ${part}`;
}

/**
 * Nome de um slot na lista de saves: `Slot N`, `Rápido` ou `Automático`; o automático POR CAPÍTULO (`auto:<id>`)
 * ganha " — <capítulo>" só quando o rótulo do save (`saveLabel`) não começa pelo capítulo (W7: "Automático —
 * Episódio 1" em cima de "Episódio 1 · Prólogo" repetia o episódio).
 */
export function slotTitle(slot: string, chapters: readonly { id: string; title: string }[], label = ''): string {
  if (slot === 'quick') return 'Rápido';
  if (!slot.startsWith('auto')) return `Slot ${slot}`;
  const chapter = slot.includes(':')
    ? (chapters.find((c) => `auto:${c.id}` === slot)?.title ?? slot.slice(slot.indexOf(':') + 1))
    : null;
  return chapter && !label.startsWith(chapter) ? `Automático — ${chapter}` : 'Automático';
}
