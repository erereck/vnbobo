/**
 * FOLHA DE ENTRADA no topo da tela para os campos de texto nativos do slide (achado 6 da aceitação
 * da F0; G7 — PLANO_F2): a chave mestra do ep3 é um campo de 25 px no terço de BAIXO do palco, e
 * o teclado virtual do celular cobre essa metade. Escolha (registrada no CONTRACT): no aparelho de
 * TOQUE, tocar num campo do slide abre uma folha do player no TOPO da área visível (acima de onde o
 * teclado sobe) com um campo grande (≥ 44 px) e "OK"/"Cancelar". O teclado abre para o campo da
 * folha (o foco passa para ele no mesmo gesto). Por que não rolar/elevar o palco: o palco é uma
 * cena fixa 16:9 em tela cheia (sem rolagem), o teclado em paisagem cobre mais da metade da altura,
 * e a folha também deixa o texto legível com o campo do slide minúsculo.
 *
 * Confirmar (OK, Enter, ou tocar fora da folha) escreve o valor no campo do slide e dispara `change`
 * nele: o runtime (`attachInput`) transforma em `{ type: 'text' }` — o MESMO caminho do teclado do PC
 * (variável atualizada e `onSubmit`). Tocar fora confirma ANTES do toque chegar ao palco (o botão
 * "ok" do slide lê a variável já atualizada — mesma regra do campo nativo). Cancelar/Esc: nada muda.
 * No PC (mouse) o campo do slide é usado direto, como antes.
 *
 * A folha acompanha a viewport VISUAL (`visualViewport`: o teclado do Android encolhe só ela) para
 * continuar no topo do que está à vista.
 */
import { button, h } from './ui.ts';

export interface TextSheetOptions {
  /** Raiz do player (a folha entra aqui, por cima de tudo). */
  root: HTMLElement;
  /** Contêiner dos slides (onde moram os campos `.nv-input`). */
  host: HTMLElement;
  /** A folha vale agora? (aparelho de toque). Consultado a cada foco. */
  enabled(): boolean;
}

export interface TextSheet {
  /** Folha aberta agora (testes/diagnóstico). */
  readonly open: boolean;
  /** Fecha sem mudar nada (slide saiu, pausa, título). */
  cancel(): void;
  dispose(): void;
}

export function attachTextSheet(opts: TextSheetOptions): TextSheet {
  const doc = opts.root.ownerDocument;
  const win = doc.defaultView;
  let current: { field: HTMLInputElement; el: HTMLElement; input: HTMLInputElement; close(): void } | null = null;
  let disposed = false;

  const place = (): void => {
    const vv = win?.visualViewport;
    if (!current || !vv) return;
    // a raiz é `position: fixed` na viewport de LAYOUT; o teclado encolhe a VISUAL
    current.el.style.transform = `translateY(${Math.max(0, vv.offsetTop)}px)`;
    current.el.style.maxHeight = `${Math.max(120, vv.height)}px`;
  };

  const close = (commit: boolean): void => {
    const c = current;
    if (!c) return;
    current = null;
    if (commit && c.field.isConnected && c.field.value !== c.input.value) {
      c.field.value = c.input.value;
      // o runtime ouve `change` no host (texto CONFIRMADO → `{ type: 'text' }`)
      c.field.dispatchEvent(new Event('change', { bubbles: true }));
    }
    c.close();
  };

  /** Toque FORA da folha com ela aberta: confirma antes de o toque chegar ao palco. */
  const onOutsidePointer = (e: Event): void => {
    if (!current) return;
    const t = e.target as Node | null;
    if (t && current.el.contains(t)) return;
    close(true);
  };

  const open = (field: HTMLInputElement): void => {
    const input = h(doc, 'input', {
      class: 'nvp-input nvp-sheet-input',
      attrs: { 'data-nv-ui': '', 'data-nv-action': 'sheet-input', autocomplete: 'off', enterkeyhint: 'done' },
    });
    input.type = field.type === 'password' ? 'password' : 'text';
    if (field.inputMode) input.inputMode = field.inputMode;
    if (field.maxLength > 0) input.maxLength = field.maxLength;
    input.spellcheck = false;
    input.value = field.value;
    input.placeholder = field.placeholder || 'Digite aqui';
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        close(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
      }
    });
    const label = field.getAttribute('aria-label');
    const el = h(
      doc,
      'div',
      { class: 'nvp-sheet', attrs: { 'data-nv-ui': '', role: 'dialog', 'aria-label': label || 'Campo de texto' } },
      h(
        doc,
        'div',
        { class: 'nvp-sheet-row' },
        input,
        button(doc, { label: 'Cancelar', id: 'sheet-cancel', onClick: () => close(false) }),
        button(doc, { label: 'OK', primary: true, id: 'sheet-ok', onClick: () => close(true) }),
      ),
    );
    // o toque na folha não chega ao palco nem ao "tocar fora"
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    opts.root.appendChild(el);
    const vv = win?.visualViewport;
    const onVv = (): void => place();
    vv?.addEventListener('resize', onVv);
    vv?.addEventListener('scroll', onVv);
    doc.addEventListener('pointerdown', onOutsidePointer, true);
    current = {
      field,
      el,
      input,
      close: () => {
        vv?.removeEventListener('resize', onVv);
        vv?.removeEventListener('scroll', onVv);
        doc.removeEventListener('pointerdown', onOutsidePointer, true);
        if (doc.activeElement === input) input.blur();
        el.remove();
      },
    };
    place();
    // o foco passa para a folha no MESMO gesto (o teclado abre para ela, não para o campo pequeno)
    field.blur();
    input.focus();
    try {
      input.setSelectionRange(input.value.length, input.value.length);
    } catch {
      // tipo sem seleção
    }
  };

  const onFocusIn = (e: Event): void => {
    const field = e.target as HTMLInputElement | null;
    if (disposed || !field?.classList?.contains('nv-input') || !opts.enabled()) return;
    // o runtime pode ter tirado o foco (toque PERTO do campo puxado pelo ajuste de toque): não abre
    if (doc.activeElement !== field) return;
    if (current) close(true);
    open(field);
  };
  opts.host.addEventListener('focusin', onFocusIn);

  return {
    get open() {
      return current !== null;
    },
    cancel: () => close(false),
    dispose() {
      if (disposed) return;
      disposed = true;
      close(false);
      opts.host.removeEventListener('focusin', onFocusIn);
    },
  };
}
