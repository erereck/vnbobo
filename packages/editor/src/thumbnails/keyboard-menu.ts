/**
 * Menu de contexto pelo TECLADO (Shift+F10, tecla Menu) nas listas de slides — faixa de miniaturas e
 * Classificação de Slides: abre junto do slide ATIVO, como no PowerPoint.
 *
 * O Chromium manda esse `contextmenu` com as coordenadas do CENTRO do elemento com o foco, não 0,0
 * (medido no Edge: 800,515 com a grade a 1600 × 900; a faixa, 115,9), então a origem não dá para
 * deduzir das coordenadas: vem da TECLA. O keydown de Shift+F10/tecla Menu MARCA; o `contextmenu`
 * seguinte consome a marca. (No Chromium, Shift+F10 dispara no keydown; a tecla Menu no Windows, no
 * keyup — a marca atravessa os dois.) Qualquer outra tecla ou um ponteiro apertado desfaz a marca:
 * o botão direito do mouse continua abrindo no ponto do clique. Sem layout (happy-dom) ou noutro
 * navegador, `contextmenu` em 0,0 também conta como teclado (a regra do menu do E03).
 */
import { useMemo, useRef } from 'react';

interface KeyLike {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** Shift+F10 ou a tecla Menu (sem Ctrl/Alt/Meta). */
export function isContextMenuKey(e: KeyLike): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  return e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey);
}

/** Ponto onde o menu abre junto de um elemento (o mesmo recuo do menu do E03: até 24 px para dentro). */
export function menuPointNear(el: Element | null | undefined): { x: number; y: number } | null {
  const r = el?.getBoundingClientRect();
  if (!r) return null;
  return { x: r.left + Math.min(24, r.width / 2), y: r.top + Math.min(24, r.height / 2) };
}

/** O elemento do slide `slide` desenhado dentro de `list` (senão o 1º selecionado desenhado). */
export function slideElementIn(list: Element | null | undefined, slide: string | null): Element | null {
  if (!list) return null;
  if (slide) {
    for (const el of list.querySelectorAll('[data-slide]')) if (el.getAttribute('data-slide') === slide) return el;
  }
  return list.querySelector('[data-slide][aria-selected="true"]');
}

export interface KeyboardMenuMark {
  /** `onKeyDown` da lista: marca Shift+F10/tecla Menu; qualquer outra tecla desmarca. */
  onKeyDown(e: KeyLike): void;
  /** `onPointerDownCapture` da lista: ponteiro apertado desmarca (o botão direito abre no ponto). */
  onPointerDown(): void;
  /** No `contextmenu`: veio do teclado? Consome a marca. */
  fromKeyboard(e: { clientX: number; clientY: number }): boolean;
}

export function useKeyboardMenuMark(): KeyboardMenuMark {
  const mark = useRef(false);
  return useMemo(
    () => ({
      onKeyDown(e) {
        mark.current = isContextMenuKey(e);
      },
      onPointerDown() {
        mark.current = false;
      },
      fromKeyboard(e) {
        const keyboard = mark.current || (e.clientX === 0 && e.clientY === 0);
        mark.current = false;
        return keyboard;
      },
    }),
    [],
  );
}
