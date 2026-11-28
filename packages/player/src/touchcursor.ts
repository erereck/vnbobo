/**
 * CURSOR DE TOQUE dos labirintos de hover (G7b — `docs/PLANO_F2.md`; pedido 7 da G5; DECISOES #8 "labirinto com
 * avatar arrastado"). Quem decide ONDE ele está é o runtime (`attachInput` em `@vnbobo/runtime`): nos slides com
 * `touch.startZone`, no toque, o ponto do hover é um cursor que anda relativo ao dedo; a cada mudança ele avisa pelo
 * evento `TOUCH_CURSOR_EVENT` no `host` do palco (`detail` = pt do palco, ou `null` = escondido). Aqui só se
 * DESENHA: um anel de pelo menos 44 px (`--vnbobo-touch-min`) com o PONTO de teste marcado no centro — o dedo está
 * longe dele, como num touchpad, e sem o desenho o jogador não saberia onde o hover está. Não pega toque
 * (`pointer-events: none`) e acompanha o encaixe do palco (`refresh` no redimensionamento).
 *
 * DICA DE 1ª VEZ (W7, aceitação dos jogos): só o anel não ensina a regra — o amigo tocava no destino (não faz nada)
 * ou tentava arrastar o próprio anel. Quando o cursor APARECE (entrada num labirinto, no toque), uma faixa curta diz
 * o que fazer (`TOUCH_CURSOR_HINT`); ela some no 1º arrasto (o cursor andou) e não volta mais nesta visita depois que
 * o jogador já guiou o cursor de verdade (`HINT_LEARNED_PT` somados). Fica do lado da tela LONGE do cursor (em cima
 * se ele está embaixo, e vice-versa) e não pega toque (o arrasto pode começar em cima dela).
 */
import { TOUCH_CURSOR_EVENT, type TouchCursorDetail } from '@vnbobo/runtime';

/** Texto da dica de 1ª vez (o símbolo é o desenho do cursor). */
export const TOUCH_CURSOR_HINT = 'Arraste o dedo em qualquer lugar da tela para mover o ◯ — sem encostar nas paredes.';

/** Movimento somado do cursor (pt do palco) a partir do qual a dica não aparece mais nesta visita. */
export const HINT_LEARNED_PT = 60;

/** Encaixe do palco na área do player (`StageFit`): px por pt e faixas. */
export interface CursorFit {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface TouchCursorLayer {
  /** Reposiciona (o encaixe do palco mudou). */
  refresh(): void;
  /**
   * Onde está (diagnóstico/testes): pt do palco, centro em px do cliente e lado medido em px; `null` = escondido.
   * `hint` = o texto da dica de 1ª vez se ela está na tela (senão `null`).
   */
  state(): { x: number; y: number; clientX: number; clientY: number; sizePx: number; hint: string | null } | null;
  destroy(): void;
}

export function attachTouchCursor(o: {
  /** Onde o desenho entra (a raiz do player — a mesma origem do `host`). */
  root: HTMLElement;
  /** `stage.host`: de onde vem o evento. */
  host: HTMLElement;
  fit: () => CursorFit | null;
  /** Texto da dica de 1ª vez (padrão `TOUCH_CURSOR_HINT`); `null` = sem dica. */
  hint?: string | null;
}): TouchCursorLayer {
  const doc = o.root.ownerDocument;
  const hintText = o.hint === undefined ? TOUCH_CURSOR_HINT : o.hint;
  let el: HTMLElement | null = null;
  let at: TouchCursorDetail | null = null;
  let hintEl: HTMLElement | null = null;
  /** Onde o cursor apareceu (a dica some quando ele sai dali) e quanto ele já andou nesta visita. */
  let shownAt: TouchCursorDetail | null = null;
  let travelled = 0;

  const hideHint = (): void => {
    if (hintEl) hintEl.hidden = true;
  };

  const placeHint = (): void => {
    if (!hintEl || hintEl.hidden || !at) return;
    const f = o.fit();
    const vh = o.root.clientHeight || doc.defaultView?.innerHeight || 0;
    const cy = f ? f.offsetY + at.y * f.scale : 0;
    // do lado LONGE do cursor: cursor na metade de baixo → dica em cima, e vice-versa
    const top = vh <= 0 || cy > vh / 2;
    hintEl.classList.toggle('nvp-touchhint-top', top);
    hintEl.classList.toggle('nvp-touchhint-bottom', !top);
  };

  const showHint = (): void => {
    if (!hintText || travelled >= HINT_LEARNED_PT) return;
    if (!hintEl) {
      hintEl = doc.createElement('div');
      hintEl.className = 'nvp-touchhint';
      hintEl.setAttribute('role', 'status');
      hintEl.textContent = hintText;
      o.root.appendChild(hintEl);
    }
    hintEl.hidden = false;
    placeHint();
  };

  const place = (): void => {
    const f = o.fit();
    if (!at || !f) {
      if (el) el.hidden = true;
      return;
    }
    if (!el) {
      el = doc.createElement('div');
      el.className = 'nvp-touchcursor';
      el.setAttribute('aria-hidden', 'true');
      const dot = doc.createElement('div');
      dot.className = 'nvp-touchcursor-dot';
      el.appendChild(dot);
      o.root.appendChild(el);
    }
    el.hidden = false;
    // o centro do anel = o ponto do hover (o CSS centra o anel em `left`/`top`)
    el.style.left = `${f.offsetX + at.x * f.scale}px`;
    el.style.top = `${f.offsetY + at.y * f.scale}px`;
  };

  const onCursor = (e: Event): void => {
    const d = (e as CustomEvent<TouchCursorDetail | null>).detail;
    const prev = at;
    at = d ? { x: d.x, y: d.y } : null;
    if (!at) {
      shownAt = null;
      hideHint();
    } else if (!prev) {
      // apareceu (entrada num labirinto no toque): a dica de 1ª vez
      shownAt = at;
      showHint();
    } else {
      travelled += Math.hypot(at.x - prev.x, at.y - prev.y);
      // o 1º arrasto: o cursor saiu de onde apareceu — a dica já cumpriu o papel
      if (shownAt && Math.hypot(at.x - shownAt.x, at.y - shownAt.y) > 0.5) {
        shownAt = null;
        hideHint();
      }
    }
    place();
  };
  o.host.addEventListener(TOUCH_CURSOR_EVENT, onCursor);

  return {
    refresh() {
      place();
      placeHint();
    },
    state() {
      if (!at || !el || el.hidden) return null;
      const r = el.getBoundingClientRect();
      return {
        x: at.x,
        y: at.y,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
        sizePx: Math.min(r.width, r.height),
        hint: hintEl && !hintEl.hidden ? hintEl.textContent : null,
      };
    },
    destroy() {
      o.host.removeEventListener(TOUCH_CURSOR_EVENT, onCursor);
      el?.remove();
      el = null;
      hintEl?.remove();
      hintEl = null;
      at = null;
    },
  };
}
