/**
 * Tela do HISTÓRICO de falas (backlog — F5, P02; `docs/PLANO_F5.md` §P02): as falas vistas na sessão
 * (`@vnbobo/runtime` `core/reader.ts`, `Backlog`), a mais nova embaixo e já à vista, com o nome do falante numa
 * etiqueta na COR dele (fundo da cor, texto claro ou escuro pelo contraste — o nome fica legível em qualquer cor,
 * inclusive o azul-escuro de um kit) e os trechos com ênfase (`LineRun`: negrito, itálico, sublinhado, tachado,
 * cor, realce). Tocar numa fala NÃO navega (v1). Fecha pelo "Fechar", Esc, Voltar do Android e a roda do mouse para
 * baixo com a lista já no fim.
 *
 * DOM puro (como `ui.ts`); a tela é montada na hora de abrir (50 falas: poucos milissegundos — medido no Edge, ver
 * CONTRACT, seção P02): as `BACKLOG_FIRST_ITEMS` mais novas na hora, as antigas por cima em FATIAS de
 * `BACKLOG_CHUNK_ITEMS` por quadro (o histórico cheio — 300 — não vira uma tarefa longa logo depois de abrir). A lista
 * segue o FIM (a fala mais nova à vista) até o jogador mexer nela; as antigas entram sem mudar o que está à vista.
 * Os itens não encolhem na coluna (`flex: none`): com `content-visibility` (só nas antigas, fora da vista) um item
 * ainda não desenhado encolhia até caber e a lista abria longe da fala mais nova.
 */
import type { BacklogEntry } from './vnreader.ts';
import { button, h, type UiLayer } from './ui.ts';

/** Falas montadas na abertura (as mais novas — o que cabe na tela e mais um pouco); as outras logo depois. */
export const BACKLOG_FIRST_ITEMS = 16;

/** Falas antigas inseridas por quadro depois da abertura (fatias; medido no Edge com CPU 4×, CONTRACT P02). */
export const BACKLOG_CHUNK_ITEMS = 48;

/** Luminância relativa (WCAG) de `#RRGGBB`. */
function luminance(hex: string): number {
  const n = (i: number): number => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * n(1) + 0.7152 * n(3) + 0.0722 * n(5);
}

/** Cor do texto da etiqueta sobre a cor do falante: preto em cor clara, branco em cor escura. */
export function nameInk(color: string): string {
  if (!/^#[0-9a-fA-F]{6}/.test(color)) return '#FFFFFF';
  return luminance(color.slice(0, 7)) > 0.4 ? '#111111' : '#FFFFFF';
}

/** Um item do histórico (nome + fala). `old` = entrou depois da abertura, fora da vista (`content-visibility`). */
export function backlogItem(doc: Document, e: BacklogEntry, old = false): HTMLElement {
  const text = h(doc, 'p', { class: 'nvp-backlog-text' });
  if (e.runs?.length) {
    for (const r of e.runs) {
      const span = h(doc, 'span', { text: r.text });
      if (r.bold) span.style.fontWeight = '700';
      if (r.italic) span.style.fontStyle = 'italic';
      const deco = [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ');
      if (deco) span.style.textDecoration = deco;
      if (r.color) span.style.color = r.color.slice(0, 7);
      if (r.highlight) span.style.backgroundColor = r.highlight.slice(0, 7);
      text.appendChild(span);
    }
  } else text.textContent = e.text;
  const item = h(doc, 'div', {
    class: old ? 'nvp-backlog-item nvp-backlog-old' : 'nvp-backlog-item',
    attrs: { 'data-nv-slide': e.slide },
  });
  if (e.name) {
    const name = h(doc, 'span', { class: 'nvp-backlog-name', text: e.name });
    if (e.color) {
      name.style.backgroundColor = e.color.slice(0, 7);
      name.style.color = nameInk(e.color);
    }
    item.appendChild(name);
  }
  item.appendChild(text);
  return item;
}

export interface BacklogScreen {
  readonly el: HTMLElement;
  /** A lista que rola (o foco fica nela: Enter/Espaço não chegam ao jogo — `[data-nv-ui]`). */
  readonly list: HTMLElement;
  close(): void;
}

/**
 * Abre o histórico. `onClose` é chamado uma vez, por qualquer caminho (o botão, Esc, a roda, `close()`).
 */
export function showBacklog(ui: UiLayer, live: readonly BacklogEntry[], onClose: () => void): BacklogScreen {
  const doc = ui.el.ownerDocument;
  // cópia: as fatias entram nos quadros seguintes e o histórico do jogo pode mudar no meio (um slide com tempo)
  const entries = [...live];
  const list = h(doc, 'div', {
    class: 'nvp-backlog-list',
    attrs: { role: 'log', 'aria-label': 'Histórico de falas', tabindex: '-1', 'data-nv-ui': '' },
  });
  if (entries.length === 0)
    list.appendChild(h(doc, 'p', { class: 'nvp-small', text: 'Nenhuma fala ainda nesta sessão.' }));
  // as mais novas primeiro (o que aparece na tela); as de cima entram logo depois, sem a tela esperar por elas
  const first = Math.max(0, entries.length - BACKLOG_FIRST_ITEMS);
  const frag = doc.createDocumentFragment();
  for (const e of entries.slice(first)) frag.appendChild(backlogItem(doc, e));
  list.appendChild(frag);
  let closed = false;
  // F8 (fechamento, AC (10)): o foco volta para quem abriu (o ≡ do menu rápido, o botão da pausa nativa) — o <body>
  // (aberto por um botão desenhado ou pela roda) fica como está: o teclado continua com o jogo
  const origin = doc.activeElement instanceof HTMLElement && doc.activeElement !== doc.body ? doc.activeElement : null;
  const close = (): void => {
    if (closed) return;
    closed = true;
    const hadFocus = s.el.contains(doc.activeElement);
    s.close();
    onClose();
    if (origin && hadFocus) {
      // o botão de origem pode voltar a aparecer só no quadro seguinte (o ≡ some com o Histórico aberto): algumas
      // tentativas curtas, e só enquanto o foco não foi para outro lugar
      const win = doc.defaultView;
      const tryFocus = (left: number): void => {
        const now = doc.activeElement;
        if (!origin.isConnected || (now && now !== doc.body)) return;
        if (!origin.closest('[hidden]')) origin.focus({ preventScroll: true });
        else if (left > 0) win?.setTimeout(() => tryFocus(left - 1), 50);
      };
      win?.setTimeout(() => tryFocus(8), 0);
    }
  };
  const s = ui.screen(
    'nvp-backlog',
    h(
      doc,
      'div',
      { class: 'nvp-backlog-head' },
      h(doc, 'h2', { class: 'nvp-subtitle', text: 'Histórico' }),
      button(doc, { label: 'Fechar', primary: true, id: 'backlog-close', onClick: close }),
    ),
    list,
  );
  // teclado: Esc fecha aqui (não chega ao runtime, que abriria a pausa); o resto fica com a lista focada
  s.el.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  // roda para baixo com a lista já no fim = fechar (a roda para cima abriu)
  s.el.addEventListener(
    'wheel',
    (e) => {
      const we = e as WheelEvent;
      if (we.deltaY > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight - 2) close();
    },
    { passive: true },
  );
  // a mais nova à vista: a lista segue o FIM até o jogador mexer nela (dedo, roda, teclado)
  let follow = true;
  const stop = (): void => void (follow = false);
  for (const ev of ['pointerdown', 'wheel', 'keydown', 'touchstart'])
    list.addEventListener(ev, stop, { passive: true, capture: true });
  const toEnd = (): void => {
    if (follow) list.scrollTop = list.scrollHeight;
  };
  toEnd();
  const win = doc.defaultView;
  /** O próximo passo depois do quadro seguinte (o quadro da tela aberta pinta antes). */
  const later = (fn: () => void): void => {
    if (win?.requestAnimationFrame) win.requestAnimationFrame(() => win.setTimeout(fn, 0));
    else fn();
  };
  // as mais antigas entram EM CIMA, em fatias, depois de a tela aparecer, sem mudar o que está à vista (a distância
  // até o fim fica a mesma — no fim, continua no fim)
  let left = first;
  const chunk = (): void => {
    if (closed || left <= 0) return;
    const from = Math.max(0, left - BACKLOG_CHUNK_ITEMS);
    const fromEnd = list.scrollHeight - list.scrollTop;
    const older = doc.createDocumentFragment();
    for (const e of entries.slice(from, left)) older.appendChild(backlogItem(doc, e, true));
    list.insertBefore(older, list.firstChild);
    left = from;
    if (follow) toEnd();
    else list.scrollTop = list.scrollHeight - fromEnd;
    if (left > 0) later(chunk);
  };
  later(() => {
    // depois do 1º layout de verdade (fontes, quebras de linha): o fim de novo
    if (closed) return;
    toEnd();
    chunk();
  });
  try {
    list.focus({ preventScroll: true });
  } catch {
    // sem foco (happy-dom antigo)
  }
  return { el: s.el, list, close };
}

/**
 * Aquece a tela do histórico UMA vez, fora da vista (o jogo chama num momento ocioso depois do 1º slide): a 1ª
 * montagem pagava a forma do texto/fonte da interface e o estilo das classes novas — ~140 ms de layout a mais no Edge
 * com CPU 4× (medido no SUB ep3); depois do aquecimento, a 1ª abertura custa o mesmo que as outras.
 */
export function warmBacklog(ui: UiLayer): void {
  const doc = ui.el.ownerDocument;
  const sample: BacklogEntry[] = Array.from({ length: 8 }, (_, i) => ({
    seq: i,
    slide: '',
    name: 'Nome',
    color: '#4472C4',
    text: 'Áá Éé Íí Óó Úú Çç ãõ — “Texto de exemplo”, com pontuação… 0123456789?!',
    source: 'box',
  }));
  const s = ui.screen(
    'nvp-backlog',
    h(doc, 'div', { class: 'nvp-backlog-list' }, ...sample.map((e) => backlogItem(doc, e))),
  );
  s.el.style.visibility = 'hidden';
  s.el.setAttribute('aria-hidden', 'true');
  s.el.removeAttribute('role');
  void s.el.getBoundingClientRect();
  void s.el.querySelector('.nvp-backlog-text')?.getBoundingClientRect();
  s.close();
}
