/**
 * LUPA por toque longo (F5, P02 — pedido GAMES (5) da W7; `docs/PLANO_F5.md` §P02): as CARTAS da batalha do SUB são
 * grupos de formas com texto (não imagens) e, a 800×360, a descrição fica com 4–6 px CSS. Regra:
 *
 * - Só com o DEDO (toque/caneta), num slide do jogo sem labirinto (zona de início) nem hover por arrasto: o dedo
 *   parado (folga `ZOOM_CONFIG.slopPx`) por `holdMs` (500 ms) sobre um objeto com texto PEQUENO (< `smallTextPx`,
 *   12 px CSS na tela) abre a lupa. Toque curto continua sendo toque (o jogo nem fica sabendo da lupa); arrasto
 *   (passou da folga) e dois dedos também.
 * - FOCO (`pickZoomFocus`, pura): o objeto de CIMA (ordem de desenho) sob o dedo que tem texto pequeno visível — de
 *   preferência o GRUPO de nível mais alto que o contém (a carta inteira, não só a descrição); nunca um fundo de tela
 *   cheia (caixa ≥ `maxFocusFrac` do palco: 370 slides do ep1 do SUB têm foto de tela cheia).
 * - Ampliação: o menor texto legível do foco fica com ≥ `targetPx` (16 px CSS); se o foco couber maior, cresce até
 *   encher a lente (no máximo `maxScale`×). A lente mostra uma CÓPIA do slide naquele instante (sem mídia), centrada no
 *   foco; arrastar o dedo dentro dela anda pela região (o mesmo dedo que segurou também); tocar (sem arrastar), o ✕,
 *   Esc ou o Voltar do Android fecham.
 * - O gesto que abriu a lupa NÃO vira clique: o jogo recebe `pointercancel` (o `attachInput` do runtime solta o gesto
 *   sem `click` — a carta não é jogada) e o `pointerup` desse dedo não chega ao palco.
 * - `contextmenu` (o menu do toque longo do Android: "salvar imagem") e `-webkit-touch-callout` ficam bloqueados no
 *   palco (CSS + aqui).
 */
import type { Rect } from '@vnbobo/format';
import type { SlideView, Stage } from '@vnbobo/render';
import { shownNow } from './controlspot.ts';
import { button, h } from './ui.ts';

export const ZOOM_CONFIG = {
  /** Toque parado por este tempo abre a lupa (ms). */
  holdMs: 500,
  /** Folga do dedo parado (px de tela; a mesma do toque do runtime). */
  slopPx: 12,
  /** Texto abaixo disto (px CSS na tela) é "pequeno". */
  smallTextPx: 12,
  /** O menor texto do foco fica com pelo menos isto na lente (px CSS). */
  targetPx: 16,
  minScale: 1.5,
  maxScale: 8,
  /** Foco com caixa ≥ esta fração do palco é fundo (nunca é foco). */
  maxFocusFrac: 0.5,
  /** Texto menor que isto (pt) ou transparente é truque de layout, não texto para ler (o "Rei" de 1 pt da carta). */
  minLegiblePt: 3,
  /** Lente: fração da tela. */
  lensW: 0.94,
  lensH: 0.9,
} as const;

/** Candidato a foco (pura — `pickZoomFocus`). */
export interface ZoomCandidate {
  id: string;
  /** Caixa medida agora (pt do palco). */
  bounds: Rect;
  /** Ordem de desenho (maior = mais acima). */
  z: number;
  /** Profundidade (0 = objeto do topo do slide). */
  depth: number;
  group: boolean;
  /** Menor texto legível dele (px CSS na tela) — `Infinity` = sem texto. */
  minTextPx: number;
}

/**
 * Foco da lupa no ponto (pt do palco): entre os candidatos (objetos e grupos) que contêm o ponto, com texto pequeno
 * (de um grupo: o de qualquer filho) e caixa menor que `maxFocusFrac` do palco, o de CIMA na ordem de desenho;
 * subindo dele, o grupo de nível mais alto que ainda vale (a carta inteira — também com o dedo na figura dela, que
 * não tem texto). `null` = nada para ampliar.
 */
export function pickZoomFocus(
  cands: readonly ZoomCandidate[],
  p: { x: number; y: number },
  stage: { w: number; h: number },
  parents: ReadonlyMap<string, string | null>,
): ZoomCandidate | null {
  const stageArea = stage.w * stage.h;
  const inside = (r: Rect): boolean => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  const ok = (c: ZoomCandidate): boolean =>
    c.bounds.w > 0 &&
    c.bounds.h > 0 &&
    inside(c.bounds) &&
    c.bounds.w * c.bounds.h < ZOOM_CONFIG.maxFocusFrac * stageArea &&
    c.minTextPx < ZOOM_CONFIG.smallTextPx;
  const byId = new Map(cands.map((c) => [c.id, c]));
  let top: ZoomCandidate | null = null;
  for (const c of cands) if (ok(c) && (!top || c.z > top.z)) top = c;
  if (!top) return null;
  // sobe até o grupo de nível mais alto que ainda vale (a carta inteira)
  let focus: ZoomCandidate = top;
  for (let id = parents.get(top.id) ?? null; id; id = parents.get(id) ?? null) {
    const g = byId.get(id);
    if (g && ok(g)) focus = g;
  }
  return focus;
}

/** Cor CSS com alfa (rgba/hsla/#…AA) praticamente transparente? */
function transparentColor(c: string): boolean {
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (m) {
    const parts = (m[1] as string).split(/[\s,/]+/).filter(Boolean);
    const a = parts.length >= 4 ? Number.parseFloat(parts[3] as string) : 1;
    return Number.isFinite(a) && a < 0.1;
  }
  return c === 'transparent';
}

/** Menor texto LEGÍVEL de um elemento de objeto (px CSS do palco — 1 px = 1 pt); `Infinity` = nenhum. */
export function minTextPt(el: HTMLElement): number {
  let min = Infinity;
  const win = el.ownerDocument.defaultView;
  for (const span of el.querySelectorAll<HTMLElement>('.nv-r')) {
    if (!span.textContent?.trim()) continue;
    const size = Number.parseFloat(span.style.fontSize || win?.getComputedStyle(span).fontSize || '');
    if (!Number.isFinite(size) || size < ZOOM_CONFIG.minLegiblePt) continue;
    const color = span.style.color || win?.getComputedStyle(span).color || '';
    if (transparentColor(color)) continue;
    if (size < min) min = size;
  }
  return min;
}

export interface ZoomHost {
  root: HTMLElement;
  stage: Stage;
  /** Visão do jogo agora (sem a pausa por cima); `null` = lupa desligada. */
  view(): SlideView | null;
  /** Escala do palco (px de tela por pt). */
  scale(): number;
  /** A lupa vale agora (jogo na tela, sem pausa nem tela do player por cima, slide sem labirinto/hover por arrasto)? */
  enabled(): boolean;
  onChange?(open: boolean): void;
}

export interface ZoomState {
  open: boolean;
  focus: string | null;
  /** Ampliação sobre o palco na tela. */
  factor: number;
  /** Menor texto do foco na tela antes e DENTRO da lente (px CSS). */
  textPx: number;
  zoomedTextPx: number;
}

export interface ZoomController {
  readonly open: boolean;
  state(): ZoomState;
  /** Abre no ponto (px do cliente) — o toque longo chama; testes também. `false` = nada para ampliar ali. */
  openAt(clientX: number, clientY: number): boolean;
  close(): void;
  destroy(): void;
}

export function attachZoom(z: ZoomHost): ZoomController {
  const doc = z.root.ownerDocument;
  const win = doc.defaultView;
  const host = z.stage.host;
  let lens: { el: HTMLElement; content: HTMLElement; close(): void } | null = null;
  let st: ZoomState = { open: false, focus: null, factor: 1, textPx: 0, zoomedTextPx: 0 };
  /** Toque longo em andamento. */
  let press: {
    id: number;
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  /** Dedo que abriu a lupa: o resto do gesto dele é da lente (anda), nunca do palco. */
  let owner: { id: number; x: number; y: number; moved: boolean } | null = null;
  /** Dedo descido DENTRO da lente (andar/tocar para fechar). */
  let inLens: { id: number; x: number; y: number; moved: boolean } | null = null;
  let pan = { tx: 0, ty: 0, minTx: 0, maxTx: 0, minTy: 0, maxTy: 0 };
  let downs = 0;
  let synthetic = false;

  const cancelPress = (): void => {
    if (press) clearTimeout(press.timer);
    press = null;
  };

  const applyPan = (): void => {
    if (!lens) return;
    pan.tx = Math.min(pan.maxTx, Math.max(pan.minTx, pan.tx));
    pan.ty = Math.min(pan.maxTy, Math.max(pan.minTy, pan.ty));
    lens.content.style.transform = `translate(${pan.tx}px, ${pan.ty}px) scale(${st.factor * z.scale()})`;
  };

  const close = (): void => {
    if (!lens) return;
    lens.close();
    lens = null;
    owner = null;
    inLens = null;
    st = { open: false, focus: null, factor: 1, textPx: 0, zoomedTextPx: 0 };
    z.onChange?.(false);
  };

  const focusAt = (view: SlideView, p: { x: number; y: number }): { focus: ZoomCandidate } | null => {
    const s = z.scale() || 1;
    const cands: ZoomCandidate[] = [];
    const parents = new Map<string, string | null>();
    let zIndex = 0;
    const walk = (
      objs: readonly { id: string; kind: string; children?: readonly unknown[] }[],
      parent: string | null,
      depth: number,
    ): void => {
      for (const o of objs) {
        parents.set(o.id, parent);
        const hnd = view.get(o.id);
        const z0 = zIndex++;
        if (hnd && shownNow(hnd.el)) {
          const pt = minTextPt(hnd.el);
          cands.push({
            id: o.id,
            bounds: hnd.measuredBounds(),
            z: z0,
            depth,
            group: o.kind === 'group',
            minTextPx: pt * s,
          });
        }
        if (o.kind === 'group' && o.children) walk(o.children as typeof objs, o.id, depth + 1);
      }
    };
    walk(view.slide.objects, null, 0);
    const stage = {
      w: Number.parseFloat(z.stage.layer.style.width) || 960,
      h: Number.parseFloat(z.stage.layer.style.height) || 540,
    };
    const focus = pickZoomFocus(cands, p, stage, parents);
    return focus ? { focus } : null;
  };

  const openAt = (clientX: number, clientY: number): boolean => {
    const view = z.view();
    if (!view) return false;
    const p = z.stage.toStage(clientX, clientY);
    const found = focusAt(view, p);
    if (!found) return false;
    const { focus } = found;
    close();
    const s = z.scale() || 1;
    const vw = z.root.clientWidth || win?.innerWidth || 800;
    const vh = z.root.clientHeight || win?.innerHeight || 360;
    const lw = vw * ZOOM_CONFIG.lensW;
    const lh = vh * ZOOM_CONFIG.lensH;
    const b = focus.bounds;
    const legible =
      // 1 % de folga: a conta em ponto flutuante não pode deixar o texto em 15,9999 px
      focus.minTextPx > 0 && Number.isFinite(focus.minTextPx) ? (ZOOM_CONFIG.targetPx * 1.01) / focus.minTextPx : 2;
    const fill = Math.min(lw / (b.w * s), lh / (b.h * s));
    const factor = Math.min(
      ZOOM_CONFIG.maxScale,
      Math.max(ZOOM_CONFIG.minScale, legible, Math.min(fill, ZOOM_CONFIG.maxScale)),
    );
    const k = factor * s; // px de tela por pt dentro da lente
    // a cópia do slide como está agora (sem mídia, sem IDs de objeto: nada a confundir com o palco de verdade)
    const copy = view.root.cloneNode(true) as HTMLElement;
    for (const m of copy.querySelectorAll('video, audio, iframe')) m.remove();
    for (const el of [copy, ...copy.querySelectorAll<HTMLElement>('[data-nv-id]')]) {
      const id = el.dataset['nvId'];
      if (id === undefined) continue;
      el.removeAttribute('data-nv-id');
      el.dataset['nvZoomId'] = id;
    }
    copy.style.position = 'absolute';
    copy.style.left = '0';
    copy.style.top = '0';
    const content = h(doc, 'div', { class: 'nvp-zoom-content' }, copy);
    content.style.width = z.stage.layer.style.width;
    content.style.height = z.stage.layer.style.height;
    const lensBox = h(doc, 'div', { class: 'nvp-zoom-lens' }, content);
    lensBox.style.width = `${lw}px`;
    lensBox.style.height = `${lh}px`;
    const closeBtn = button(doc, { label: '✕', id: 'zoom-close', onClick: () => close() });
    closeBtn.classList.add('nvp-zoom-close');
    closeBtn.setAttribute('aria-label', 'Fechar a lupa');
    const el = h(
      doc,
      'div',
      { class: 'nvp-zoom', attrs: { 'data-nv-ui': '', role: 'dialog', 'aria-label': 'Lupa' } },
      lensBox,
      closeBtn,
    );
    z.root.appendChild(el);
    // centrado no foco; se o foco não couber, no ponto do dedo (dentro do foco)
    const cx = b.w * k <= lw ? b.x + b.w / 2 : Math.min(b.x + b.w, Math.max(b.x, p.x));
    const cy = b.h * k <= lh ? b.y + b.h / 2 : Math.min(b.y + b.h, Math.max(b.y, p.y));
    const stageW = Number.parseFloat(z.stage.layer.style.width) || 960;
    const stageH = Number.parseFloat(z.stage.layer.style.height) || 540;
    // limites: a região mostrada não sai do foco (com folga de meia lente) nem do palco
    pan = {
      tx: lw / 2 - cx * k,
      ty: lh / 2 - cy * k,
      minTx: Math.min(lw / 2 - (b.x + b.w) * k, lw - stageW * k),
      maxTx: Math.max(lw / 2 - b.x * k, 0),
      minTy: Math.min(lh / 2 - (b.y + b.h) * k, lh - stageH * k),
      maxTy: Math.max(lh / 2 - b.y * k, 0),
    };
    lens = {
      el,
      content,
      close: () => el.remove(),
    };
    st = {
      open: true,
      focus: focus.id,
      factor,
      textPx: focus.minTextPx,
      zoomedTextPx: focus.minTextPx * factor,
    };
    applyPan();
    // dedo dentro da lente: andar; tocar sem andar = fechar
    el.addEventListener('pointerdown', (e) => {
      const pe = e as PointerEvent;
      e.stopPropagation();
      if ((pe.target as Element | null)?.closest?.('.nvp-zoom-close')) return;
      inLens = { id: pe.pointerId, x: pe.clientX, y: pe.clientY, moved: false };
    });
    z.onChange?.(true);
    return true;
  };

  const move = (rec: { x: number; y: number; moved: boolean }, pe: PointerEvent): void => {
    const dx = pe.clientX - rec.x;
    const dy = pe.clientY - rec.y;
    if (!rec.moved && Math.hypot(dx, dy) <= ZOOM_CONFIG.slopPx) return;
    rec.moved = true;
    // anda pela região como uma lupa: o dedo para a direita mostra o que está à direita
    pan.tx -= dx;
    pan.ty -= dy;
    rec.x = pe.clientX;
    rec.y = pe.clientY;
    applyPan();
  };

  // ---- gestos (fase de CAPTURA na raiz: vê antes do palco e do runtime) ----
  const onDown = (e: Event): void => {
    const pe = e as PointerEvent;
    if (synthetic) return;
    // o 1º dedo (primário) desce sem outro na tela: zera a conta (um `pointerup` perdido não trava a lupa)
    if (pe.isPrimary) downs = 0;
    downs++;
    if (lens || owner) return;
    if (downs > 1) {
      cancelPress();
      return;
    }
    if (pe.pointerType === 'mouse' || !host.contains(pe.target as Node) || !z.enabled()) return;
    const id = pe.pointerId;
    const x = pe.clientX;
    const y = pe.clientY;
    cancelPress();
    press = {
      id,
      x,
      y,
      timer: setTimeout(() => {
        press = null;
        if (!z.enabled() || downs !== 1) return;
        if (!openAt(x, y)) return;
        owner = { id, x, y, moved: false };
        // o jogo solta o gesto sem clique (a carta não é jogada)
        const Ctor = win?.PointerEvent;
        if (Ctor) {
          synthetic = true;
          try {
            host.dispatchEvent(new Ctor('pointercancel', { pointerId: id, pointerType: 'touch', bubbles: true }));
          } finally {
            synthetic = false;
          }
        }
      }, ZOOM_CONFIG.holdMs),
    };
  };
  const onMove = (e: Event): void => {
    const pe = e as PointerEvent;
    if (synthetic) return;
    if (
      press &&
      pe.pointerId === press.id &&
      Math.hypot(pe.clientX - press.x, pe.clientY - press.y) > ZOOM_CONFIG.slopPx
    )
      cancelPress();
    if (owner && pe.pointerId === owner.id) {
      e.stopPropagation();
      move(owner, pe);
    } else if (inLens && pe.pointerId === inLens.id) move(inLens, pe);
  };
  const onUp = (e: Event): void => {
    const pe = e as PointerEvent;
    if (synthetic) return;
    downs = Math.max(0, downs - 1);
    if (press && pe.pointerId === press.id) cancelPress();
    if (owner && pe.pointerId === owner.id) {
      // o dedo que abriu a lupa solta: a lente fica aberta; o toque não chega ao palco
      e.stopPropagation();
      owner = null;
      return;
    }
    if (inLens && pe.pointerId === inLens.id) {
      const tapped = !inLens.moved && e.type === 'pointerup';
      inLens = null;
      if (tapped) close();
    }
  };
  /** Menu do toque longo (salvar imagem) e seleção: nunca no palco. */
  const onContext = (e: Event): void => {
    if (host.contains(e.target as Node)) e.preventDefault();
  };
  const onKey = (e: Event): void => {
    if (lens && (e as KeyboardEvent).key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  z.root.addEventListener('pointerdown', onDown, true);
  z.root.addEventListener('pointermove', onMove, true);
  z.root.addEventListener('pointerup', onUp, true);
  z.root.addEventListener('pointercancel', onUp, true);
  z.root.addEventListener('contextmenu', onContext, true);
  win?.addEventListener('keydown', onKey, true);

  return {
    get open() {
      return lens !== null;
    },
    state: () => ({ ...st }),
    openAt,
    close,
    destroy() {
      cancelPress();
      close();
      z.root.removeEventListener('pointerdown', onDown, true);
      z.root.removeEventListener('pointermove', onMove, true);
      z.root.removeEventListener('pointerup', onUp, true);
      z.root.removeEventListener('pointercancel', onUp, true);
      z.root.removeEventListener('contextmenu', onContext, true);
      win?.removeEventListener('keydown', onKey, true);
    },
  };
}
