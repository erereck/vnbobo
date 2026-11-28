/**
 * Os CONTROLES das Configurações: interruptor, deslizante 0..1 e caixa de seleção — cada mudança é GRAVADA na hora
 * (`ScreensHost.persistProfile`; o deslizante, com limite durante o arrasto). Extraído de `screens.ts`
 * (`PlayerScreens.toggle`/`range`/`select`) na F8 (S1, extração mecânica — nada mudou). Estilo: `settings.css`. Dono
 * depois do S1: F8.07 (o volume, `audio.ts` da F8.08, usa o `rangeControl` daqui).
 */
import type { ScreensHost, ToggleFn } from '../screens.ts';
import { h } from '../ui.ts';

/**
 * W18 (celular-05): quanto o dedo anda (px) até o gesto num deslizante de volume se decidir — na horizontal, é o
 * deslizante; na vertical, é a rolagem da lista (o volume não muda). Abaixo disso o toque ainda pode ser um toque.
 */
const RANGE_SLOP_PX = 8;

/** Interruptor que grava na hora. */
export function toggleControl(host: ScreensHost): ToggleFn {
  return (label, get, set, id) => {
    const doc = host.doc;
    const input = h(doc, 'input', { attrs: { type: 'checkbox', 'data-nv-ui': '', 'data-nv-action': id } });
    input.checked = get();
    input.addEventListener('change', () => {
      set(input.checked);
      host.persistProfile();
    });
    return h(doc, 'label', { class: 'nvp-toggle' }, input, h(doc, 'span', { text: label }));
  };
}

/**
 * Deslizante 0..1 (grava durante o arrasto, com limite, e no fim). F8.07: `bounds` = outra faixa (na unidade de
 * `get`/`set` — ex. a opacidade da caixa de `minBoxOpacity` a 1, o tamanho do texto de 1 a 2), em passos de 1 %.
 */
export function rangeControl(
  host: ScreensHost,
  label: string,
  get: () => number,
  set: (v: number) => void,
  id: string,
  bounds: { min: number; max: number } = { min: 0, max: 1 },
): HTMLElement {
  const doc = host.doc;
  const input = h(doc, 'input', {
    attrs: {
      type: 'range',
      min: String(Math.round(bounds.min * 100)),
      max: String(Math.round(bounds.max * 100)),
      'data-nv-ui': '',
      'data-nv-action': id,
    },
  });
  input.value = String(Math.round(get() * 100));
  const apply = (final: boolean): void => {
    set(Number(input.value) / 100);
    host.persistProfile(!final);
  };
  // W18 (celular-05): o TOQUE só mexe no volume quando o gesto é do deslizante — um toque (sem arrastar) ou um arrasto
  // na HORIZONTAL. O Chromium leva o valor ao ponto do dedo já no `touchstart`, mesmo quando o gesto vira ROLAGEM da
  // lista (as barras ocupam boa parte das linhas das Configurações no celular deitado): rolar com o dedo em cima da
  // barra da Música a deixava em 20 (e gravava). Enquanto o gesto não se decide, nada é aplicado; virou rolagem
  // (`pointercancel`/arrasto vertical), o valor volta ao de antes. Mouse e teclado: como sempre.
  let touch: { id: number; start: string; x: number; y: number; slide: boolean; scroll: boolean } | null = null;
  let forget: ReturnType<typeof setTimeout> | null = null;
  const restore = (): void => {
    if (touch && input.value !== touch.start) input.value = touch.start;
  };
  input.addEventListener('pointerdown', (e) => {
    if (forget) clearTimeout(forget);
    forget = null;
    touch =
      e.pointerType === 'mouse'
        ? null
        : { id: e.pointerId, start: input.value, x: e.clientX, y: e.clientY, slide: false, scroll: false };
  });
  input.addEventListener('pointermove', (e) => {
    const t = touch;
    if (!t || t.id !== e.pointerId || t.slide || t.scroll) return;
    const dx = Math.abs(e.clientX - t.x);
    const dy = Math.abs(e.clientY - t.y);
    if (dx > RANGE_SLOP_PX && dx > dy) {
      t.slide = true;
      apply(false);
    } else if (dy > RANGE_SLOP_PX) {
      t.scroll = true;
      restore();
    }
  });
  input.addEventListener('pointercancel', (e) => {
    const t = touch;
    if (!t || t.id !== e.pointerId || t.slide) return;
    // o navegador ficou com o gesto (rolagem): o valor volta e o resto do gesto não conta
    t.scroll = true;
    restore();
  });
  input.addEventListener('pointerup', (e) => {
    const t = touch;
    if (!t || t.id !== e.pointerId) return;
    if (t.scroll) restore();
    else apply(true); // toque parado (o valor do ponto tocado) ou arrasto na horizontal
  });
  // o gesto acaba de vez no fim do toque: o `change` que o deslizante manda no `touchend` ainda é dele
  const endTouch = (): void => {
    if (touch?.scroll) restore();
    if (forget) clearTimeout(forget);
    forget = setTimeout(() => {
      forget = null;
      touch = null;
    }, 0);
  };
  input.addEventListener('touchend', endTouch);
  input.addEventListener('touchcancel', endTouch);
  input.addEventListener('keydown', () => {
    touch = null;
  });
  input.addEventListener('input', () => {
    if (touch && !touch.slide) {
      if (touch.scroll) restore();
      return; // toque ainda não decidido (ou rolagem): espera
    }
    apply(false);
  });
  // `change` = o dedo soltou (ou teclado): grava já o valor final
  input.addEventListener('change', () => {
    if (touch && !touch.slide) {
      if (touch.scroll) restore();
      return; // o `pointerup` decide (e grava)
    }
    apply(true);
  });
  return h(doc, 'label', { class: 'nvp-range' }, h(doc, 'span', { text: label }), input);
}

/** Caixa de seleção que grava na hora (`data-nv-action` = `id`). */
export function selectControl(
  host: ScreensHost,
  label: string,
  id: string,
  options: readonly string[],
  current: number,
  onPick: (i: number) => void,
): HTMLElement {
  const doc = host.doc;
  const select = h(doc, 'select', { class: 'nvp-input', attrs: { 'data-nv-ui': '', 'data-nv-action': id } });
  options.forEach((text, i) => select.appendChild(h(doc, 'option', { text, attrs: { value: String(i) } })));
  // depois de anexar as opções (marcar `selected` antes de anexar não vale em todo DOM — o happy-dom ignorava)
  if (current >= 0) select.selectedIndex = current;
  select.addEventListener('change', () => {
    onPick(Number(select.value));
    host.persistProfile();
  });
  return h(doc, 'label', { class: 'nvp-range' }, h(doc, 'span', { text: label }), select);
}
