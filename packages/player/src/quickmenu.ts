/**
 * MENU RÁPIDO do player de VN (F5, P02 — `docs/PLANO_F5.md` §P02, "Controles no 800×360"): ⏩ Pular, Auto,
 * Histórico e Voltar num menu RECOLHÍVEL — UM alvo de 44 px (`--vnbobo-touch-min`) junto do ❚❚ — que abre a coluna
 * dos quatro. O alvo recolhido fica FORA das vagas do layout, das caixas de fala da Fala v0 (`text.role`), dos objetos
 * `ui` e dos alvos de toque do slide (retângulos do RESOLVIDO — `quickObstacles`). Regra de lugar (`quickSpot`, pura):
 *
 * 1. Com o ❚❚ na FAIXA lateral: logo abaixo dele, na mesma faixa (fora do palco); na faixa de cima, à esquerda dele.
 * 2. Sem faixa: junto do ❚❚ (embaixo, à esquerda, em cima) se o lugar estiver livre; senão o 1º canto livre pela
 *    regra do ❚❚ (`pauseSpot`), sem cobrir o próprio ❚❚; nenhum livre = o de menor sobreposição (`blocked > 0`).
 *
 * A coluna aberta é passageira (o jogador acabou de pedir): fica ao lado do alvo, dentro da tela, e fecha a cada
 * escolha, no Voltar do Android e num toque fora dela.
 */
import type { ObjectId, Rect, SceneObject } from '@vnbobo/format';
import { interactiveRects, pauseSpot, type PauseGeometry, type PauseSpot, type ViewLike } from './pausespot.ts';
import { savesWiring } from './saves/wire.ts';
import { button, h } from './ui.ts';

/** Espaço entre o ❚❚ e o alvo do menu (px; o mesmo `gap` da coluna). */
export const QUICK_GAP_PX = 8;

export interface QuickSpot {
  /** `band-right`/`band-top` = na faixa, fora do palco; `by-pause` = junto do ❚❚ sobre o palco; o resto = canto do ❚❚. */
  corner: string;
  x: number;
  y: number;
  onStage: boolean;
  /** pt² de obstáculos cobertos (0 = livre). */
  blocked: number;
  /** W18 (correção final, aditivo): pt² cobertos dos obstáculos de 2ª ordem (`soft`: o que o HUD mostra); 0 = nada. */
  covered?: number;
  /** Caixa do alvo em pt do palco. */
  stageRect: Rect;
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const hh = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && hh > 0 ? w * hh : 0;
}

/** O mínimo da visão que os obstáculos usam. */
export interface QuickViewLike extends ViewLike {
  objects: ReadonlyMap<string, { object: SceneObject; baseBounds(): Rect }>;
}

/**
 * Obstáculos do menu rápido (pt do palco, caixas de LAYOUT): os objetos do layout (vagas — `ResolvedSlide.layoutObjects`),
 * as caixas de fala/nome da Fala v0 (`text.role` `dialogue`/`speaker`), os objetos `ui` e os alvos de toque do slide.
 */
export function quickObstacles(view: QuickViewLike, layoutObjects: ReadonlySet<ObjectId>): Rect[] {
  const out: Rect[] = interactiveRects(view);
  for (const hnd of view.objects.values()) {
    const o = hnd.object;
    const speech = o.kind === 'shape' && (o.text?.role === 'dialogue' || o.text?.role === 'speaker');
    if (!layoutObjects.has(o.id) && !o.ui && !speech) continue;
    const b = hnd.baseBounds();
    if (b.w > 0 || b.h > 0) out.push(b);
  }
  return out;
}

/**
 * Onde fica o alvo do menu rápido (regra no topo do arquivo). `pause` = onde o ❚❚ está (ou `null`). `soft` (aditivo,
 * W18): obstáculos de 2ª ordem — o que o HUD do capítulo mostra sem toque (o placar): o lugar livre de tudo vence; sem
 * ele, o livre de `obstacles` que tapa menos deles (a mesma regra do ❚❚ — `pauseSpot`).
 */
export function quickSpot(
  g: PauseGeometry,
  obstacles: readonly Rect[],
  pause: PauseSpot | null,
  soft: readonly Rect[] = [],
): QuickSpot {
  const s = g.scale || 1;
  const size = g.size;
  const gap = QUICK_GAP_PX;
  const safe = g.safe ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const toStage = (x: number, y: number): Rect => ({
    x: (x - g.offsetX) / s,
    y: (y - g.offsetY) / s,
    w: size / s,
    h: size / s,
  });
  const top = Math.max(g.margin, safe.top);
  const bottom = Math.max(g.margin, safe.bottom);
  const left = Math.max(g.margin, safe.left);
  const right = Math.max(g.margin, safe.right);
  // 1. na faixa, junto do ❚❚
  if (pause && !pause.onStage) {
    if (pause.corner === 'band-right') {
      const y = pause.y + Math.max(size, pause.stageRect.h * s) + gap;
      if (y + size <= g.viewportH - bottom + 0.5)
        return { corner: 'band-right', x: pause.x, y, onStage: false, blocked: 0, stageRect: toStage(pause.x, y) };
    } else if (pause.corner === 'band-top') {
      const x = pause.x - size - gap;
      if (x >= left - 0.5)
        return { corner: 'band-top', x, y: pause.y, onStage: false, blocked: 0, stageRect: toStage(x, pause.y) };
    }
  }
  // 2. sobre o palco: obstáculos que contam (os de metade do palco ou mais não contam — regra do ❚❚)
  const stageW = (g.viewportW - 2 * g.offsetX) / s;
  const stageH = (g.viewportH - 2 * g.offsetY) / s;
  const avoid = [...obstacles.filter((r) => r.w * r.h < 0.5 * stageW * stageH), ...(pause ? [pause.stageRect] : [])];
  const others = soft.filter((r) => r.w * r.h < 0.5 * stageW * stageH);
  const overlapAt = (x: number, y: number, list: readonly Rect[]): number => {
    const r = toStage(x, y);
    const pad = 2;
    const probe = { x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad };
    let b = 0;
    for (const o of list) b += overlapArea(probe, o);
    return b;
  };
  const stageL = Math.max(g.offsetX + g.margin, left);
  const stageR = Math.min(g.viewportW - g.offsetX - g.margin, g.viewportW - right) - size;
  const stageT = Math.max(g.offsetY + g.margin, top);
  const stageB = Math.min(g.viewportH - g.offsetY - g.margin, g.viewportH - bottom) - size;
  const inside = (x: number, y: number): boolean =>
    x >= stageL - 0.5 && x <= stageR + 0.5 && y >= stageT - 0.5 && y <= stageB + 0.5;
  let best: QuickSpot | null = null;
  const consider = (corner: string, x: number, y: number, onStage: boolean): QuickSpot | null => {
    const blocked = onStage ? overlapAt(x, y, avoid) : 0;
    const covered = onStage ? overlapAt(x, y, others) : 0;
    const spot: QuickSpot = { corner, x, y, onStage, blocked, covered, stageRect: toStage(x, y) };
    const b = best as QuickSpot | null;
    if (!b || blocked < b.blocked || (blocked === b.blocked && covered < (b.covered ?? 0))) best = spot;
    return blocked === 0 && covered === 0 ? spot : null;
  };
  if (pause?.onStage) {
    const ph = Math.max(size, pause.stageRect.h * s);
    for (const [x, y] of [
      [pause.x, pause.y + ph + gap],
      [pause.x - size - gap, pause.y],
      [pause.x, pause.y - size - gap],
      [pause.x + size + gap, pause.y],
    ] as const) {
      if (!inside(x, y)) continue;
      const ok = consider('by-pause', x, y, true);
      if (ok) return ok;
    }
  }
  const corner = pauseSpot(g, avoid, undefined, others);
  const ok = consider(corner.corner, corner.x, corner.y, corner.onStage);
  if (ok) return ok;
  return best ?? { ...corner, blocked: corner.blocked };
}

export interface QuickMenuState {
  skip: boolean;
  auto: boolean;
  /** Há para onde voltar (a trilha do "voltar fala"). */
  canBack: boolean;
}

export interface QuickMenuActions {
  skip(): void;
  auto(): void;
  backlog(): void;
  back(): void;
}

/** O menu rápido no DOM (o alvo e a coluna aberta). Quem decide QUANDO e ONDE é o `vn.ts`. */
export class QuickMenu {
  readonly toggle: HTMLButtonElement;
  private panel: HTMLElement | null = null;
  private readonly doc: Document;
  private readonly root: HTMLElement;
  private readonly actions: QuickMenuActions;
  private state: QuickMenuState = { skip: false, auto: false, canBack: false };
  private spot: QuickSpot | null = null;
  private onOutside: ((e: Event) => void) | null = null;

  constructor(root: HTMLElement, actions: QuickMenuActions) {
    this.root = root;
    this.doc = root.ownerDocument;
    this.actions = actions;
    this.toggle = button(this.doc, { label: '≡', id: 'quick-menu', onClick: () => this.toggleOpen() });
    this.toggle.classList.add('nvp-quickbtn');
    this.toggle.setAttribute('aria-label', 'Menu rápido: pular, auto, histórico, voltar');
    this.toggle.setAttribute('aria-expanded', 'false');
    this.toggle.title = 'Menu rápido';
    root.appendChild(this.toggle);
    this.render();
  }

  get expanded(): boolean {
    return this.panel !== null;
  }

  setState(s: QuickMenuState): void {
    this.state = { ...s };
    this.render();
  }

  private render(): void {
    const { skip, auto } = this.state;
    // só escreve o que mudou: a cada slide o `vn.ts` reafirma o estado, e uma escrita à toa invalida o layout
    const label = skip ? '⏩' : auto ? 'A▶' : '≡';
    if (this.toggle.textContent !== label) this.toggle.textContent = label;
    if (this.toggle.classList.contains('nvp-quick-on') !== (skip || auto))
      this.toggle.classList.toggle('nvp-quick-on', skip || auto);
    if (this.panel) this.fillPanel(this.panel);
  }

  private fillPanel(panel: HTMLElement): void {
    const { skip, auto, canBack } = this.state;
    const act = (fn: () => void) => (): void => {
      // F8 (fechamento, AC (10)): a coluna fecha a cada escolha; quem escolheu pelo teclado fica com o foco no ≡ (o
      // botão do menu — padrão de botão de menu), não no <body>
      const keyboard = panel.contains(this.doc.activeElement);
      this.collapse();
      if (keyboard && !this.toggle.hidden) this.toggle.focus({ preventScroll: true });
      fn();
    };
    const items = [
      button(this.doc, { label: '⏩ Pular', id: 'quick-skip', onClick: act(() => this.actions.skip()) }),
      button(this.doc, { label: '▶ Auto', id: 'quick-auto', onClick: act(() => this.actions.auto()) }),
      button(this.doc, { label: '☰ Histórico', id: 'quick-backlog', onClick: act(() => this.actions.backlog()) }),
      button(this.doc, {
        label: '↶ Voltar',
        id: 'quick-back',
        disabled: !canBack,
        onClick: act(() => this.actions.back()),
      }),
    ];
    // F8.06: gravação e carga rápidas (slot `quick`) — só com a ligação dos saves (`saves/wire.ts`)
    const saves = savesWiring(this.doc);
    if (saves) {
      // revisita (F8.06), título desenhado (PE36) e telas de menu (PE40): o "Gravar rápido" desligado
      const blocked = saves.saveBlocked() !== null;
      items.push(
        button(this.doc, {
          label: '💾 Gravar rápido',
          id: 'quick-save',
          disabled: blocked,
          onClick: act(() => void saves.quickSave()),
        }),
        button(this.doc, {
          label: '⟲ Carregar rápido',
          id: 'quick-load',
          disabled: !saves.hasQuick(),
          onClick: act(() => void saves.quickLoad()),
        }),
      );
    }
    items[0]?.setAttribute('aria-pressed', String(skip));
    items[1]?.setAttribute('aria-pressed', String(auto));
    if (skip) items[0]?.classList.add('nvp-primary');
    if (auto) items[1]?.classList.add('nvp-primary');
    panel.replaceChildren(...items);
  }

  private toggleOpen(): void {
    if (this.panel) this.collapse();
    else this.expand();
  }

  expand(): void {
    if (this.panel) return;
    const panel = h(this.doc, 'div', {
      class: 'nvp-quickmenu',
      attrs: { 'data-nv-ui': '', role: 'menu', 'aria-label': 'Menu rápido' },
    });
    panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.fillPanel(panel);
    this.root.appendChild(panel);
    this.panel = panel;
    this.toggle.setAttribute('aria-expanded', 'true');
    this.placePanel();
    // toque fora da coluna (e do alvo) fecha — antes de chegar ao palco? Não: o toque no palco continua valendo
    this.onOutside = (e: Event): void => {
      const t = e.target as Node | null;
      if (t && (panel.contains(t) || this.toggle.contains(t))) return;
      this.collapse();
    };
    this.doc.addEventListener('pointerdown', this.onOutside, true);
  }

  collapse(): void {
    if (!this.panel) return;
    this.panel.remove();
    this.panel = null;
    this.toggle.setAttribute('aria-expanded', 'false');
    if (this.onOutside) this.doc.removeEventListener('pointerdown', this.onOutside, true);
    this.onOutside = null;
  }

  /** Mostra/esconde o alvo (fora do jogo, na pausa, num minigame). */
  setVisible(on: boolean): void {
    if (this.toggle.hidden === on) this.toggle.hidden = !on;
    if (!on) this.collapse();
  }

  get visible(): boolean {
    return !this.toggle.hidden;
  }

  /** Põe o alvo no lugar calculado (`quickSpot`). */
  place(spot: QuickSpot): void {
    this.spot = spot;
    const left = `${spot.x}px`;
    const top = `${spot.y}px`;
    if (this.toggle.style.left !== left) this.toggle.style.left = left;
    if (this.toggle.style.top !== top) this.toggle.style.top = top;
    if (this.toggle.dataset['corner'] !== spot.corner) this.toggle.dataset['corner'] = spot.corner;
    if (this.toggle.classList.contains('nvp-onstage') !== spot.onStage)
      this.toggle.classList.toggle('nvp-onstage', spot.onStage);
    this.placePanel();
  }

  get where(): QuickSpot | null {
    return this.spot;
  }

  /** A coluna aberta ao lado do alvo, dentro da tela. */
  private placePanel(): void {
    const panel = this.panel;
    const spot = this.spot;
    if (!panel || !spot) return;
    const vw = this.root.clientWidth || this.doc.defaultView?.innerWidth || 800;
    const vh = this.root.clientHeight || this.doc.defaultView?.innerHeight || 360;
    const r = panel.getBoundingClientRect();
    const size = this.toggle.getBoundingClientRect().width || 44;
    const pw = r.width || 150;
    const n = panel.childElementCount || 4;
    const ph = r.height || n * 44 + (n - 1) * QUICK_GAP_PX;
    const m = 6;
    let x = spot.x + size / 2 > vw / 2 ? spot.x - QUICK_GAP_PX - pw : spot.x + size + QUICK_GAP_PX;
    x = Math.min(Math.max(m, x), Math.max(m, vw - pw - m));
    const y = Math.min(Math.max(m, spot.y), Math.max(m, vh - ph - m));
    panel.style.left = `${x}px`;
    panel.style.top = `${y}px`;
  }

  destroy(): void {
    this.collapse();
    this.toggle.remove();
  }
}
