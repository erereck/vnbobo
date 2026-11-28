/**
 * Onde pôr o DIRECIONAL dos minigames (`dpad` — a cirurgia do Salve) sem tapar o que o jogador precisa LER (W7,
 * aceitação dos jogos). A 800×360 o direcional de 168 px no canto de baixo à esquerda entrava 98 px no palco e
 * cobria 34 % da caixa da resposta de baixo à esquerda em 3 das 13 cirurgias (s676, s683, s985 — uma leitura de
 * 5 s para achar a resposta certa). Regra (a mesma ideia do ❚❚ — `pausespot.ts`):
 *
 * 1. Candidatos na FAIXA DE BAIXO, da esquerda para a direita (passo `DPAD_STEP_PX`), até o centro do direcional
 *    passar de `DPAD_MAX_CENTER_FRAC` da largura (o polegar esquerdo ainda alcança; a metade direita é do OK):
 *    primeiro no tamanho normal (braço `--nvp-dpad-arm`, 56 px), depois no COMPACTO (braço `DPAD_COMPACT_ARM_PX`,
 *    44 px — o alvo mínimo do projeto; o direcional é UM alvo, a direção sai do ângulo do dedo).
 * 2. O 1º candidato LIVRE vence: livre = o círculo do direcional (a caixa dele, com `DPAD_CLEARANCE_PX` de folga) não
 *    encosta em nenhuma caixa de CONTEÚDO do slide (objeto com texto, que recebe toque ou figura PEQUENA sem texto —
 *    a seta da cirurgia —, visível agora ou que vai aparecer; pt do palco → px). A ordem prefere o lugar de sempre (canto de baixo à esquerda, tamanho normal): ele só sai dali quando
 *    tapa algo. Caixas com ≥ metade do palco não contam (fundos, botões invisíveis de tela cheia).
 * 3. Nenhum livre → o de MENOR sobreposição (empate: o mais à esquerda, o normal antes do compacto), marcado
 *    `blocked > 0` — o app o desenha mais transparente (`nvp-dpad-ghost`).
 *
 * Puro (sem DOM): o `app.ts` lê a visão (`contentRects`) e aplica `left` e o tamanho.
 */
import type { Rect, SceneObject } from '@vnbobo/format';
import { PAUSE_IGNORE_TARGET_FRAC, hasInteraction } from './pausespot.ts';

/** Passo dos candidatos na faixa de baixo (px). */
export const DPAD_STEP_PX = 8;
/** O centro do direcional não passa desta fração da largura da tela. */
export const DPAD_MAX_CENTER_FRAC = 0.5;
/** Braço do direcional compacto (px): o alvo mínimo do projeto (`--vnbobo-touch-min`). */
export const DPAD_COMPACT_ARM_PX = 44;
/** Figuras sem texto com até esta fração do palco contam como conteúdo para o direcional (a seta da cirurgia). */
export const DPAD_SPRITE_FRAC = 0.02;
/** Folga em volta do direcional ao testar o conteúdo (px). */
export const DPAD_CLEARANCE_PX = 4;

export interface DpadGeometry {
  /** Área do player (px CSS). */
  viewportW: number;
  viewportH: number;
  /** Encaixe do palco: px por pt e faixas. */
  scale: number;
  offsetX: number;
  offsetY: number;
  /** Braço do direcional normal (px; `--nvp-dpad-arm`). */
  arm: number;
  /** Margem até a borda (px; a do CSS `.nvp-ctl-cluster`). */
  margin: number;
  safe?: { top: number; right: number; bottom: number; left: number };
}

export interface DpadSpot {
  /** Canto de cima à esquerda do direcional (px, relativo à área do player). */
  left: number;
  top: number;
  /** Lado do direcional (px) e o braço usado. */
  size: number;
  arm: number;
  compact: boolean;
  /** Área (px²) de conteúdo que ele (com a folga) cobre; 0 = livre. */
  blocked: number;
  /** Está no lugar de sempre (canto de baixo à esquerda, tamanho normal)? */
  standard: boolean;
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Onde fica o direcional para estas caixas de conteúdo (pt do palco). */
export function dpadSpot(g: DpadGeometry, content: readonly Rect[]): DpadSpot {
  const safe = g.safe ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const s = g.scale || 1;
  const stageArea = ((g.viewportW - 2 * g.offsetX) / s) * ((g.viewportH - 2 * g.offsetY) / s);
  // conteúdo em px da área do player
  const boxes = content
    .filter((r) => r.w * r.h < PAUSE_IGNORE_TARGET_FRAC * stageArea)
    .map((r) => ({ x: g.offsetX + r.x * s, y: g.offsetY + r.y * s, w: r.w * s, h: r.h * s }));
  const left0 = Math.max(g.margin, safe.left);
  const bottom = Math.max(g.margin, safe.bottom);
  const pad = DPAD_CLEARANCE_PX;
  let best: DpadSpot | null = null;
  for (const arm of [g.arm, Math.min(g.arm, DPAD_COMPACT_ARM_PX)]) {
    const size = arm * 3;
    const top = g.viewportH - bottom - size;
    const maxLeft = Math.max(left0, g.viewportW * DPAD_MAX_CENTER_FRAC - size / 2);
    for (let left = left0; left <= maxLeft + 0.01; left += DPAD_STEP_PX) {
      const probe = { x: left - pad, y: top - pad, w: size + 2 * pad, h: size + 2 * pad };
      let blocked = 0;
      for (const b of boxes) blocked += overlapArea(probe, b);
      const spot: DpadSpot = {
        left,
        top,
        size,
        arm,
        compact: arm !== g.arm,
        blocked,
        standard: arm === g.arm && left === left0,
      };
      if (blocked === 0) return spot;
      if (!best || blocked < best.blocked) best = spot;
    }
    if (arm === Math.min(g.arm, DPAD_COMPACT_ARM_PX)) break;
  }
  return best as DpadSpot;
}

/** O mínimo da visão do render que a regra usa (testável sem montar slide). */
export interface ContentViewLike {
  slide: { choices?: { items?: readonly string[] } | undefined; objects?: readonly SceneObject[] };
  objects: ReadonlyMap<string, { object: SceneObject; el?: HTMLElement | null; baseBounds(): Rect }>;
}

/** O elemento está visível agora (o runtime esconde com `visibility`/`display` inline)? */
export function shownNow(el: HTMLElement | null | undefined): boolean {
  if (!el) return true;
  const check = (el as HTMLElement & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
  if (typeof check === 'function' && el.isConnected) {
    try {
      return check.call(el, { visibilityProperty: true });
    } catch {
      // cai na regra simples
    }
  }
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    if (n.style.display === 'none' || n.style.visibility === 'hidden') return false;
    if (n.style.visibility === 'visible') return true;
  }
  return true;
}

/**
 * Caixas (pt, layout) do que o jogador precisa ver no slide: objetos com texto (não vazio) e os que recebem toque,
 * que estão VISÍVEIS agora ou VÃO aparecer — não ocultos no slide (`hidden`, nem dentro de um grupo oculto): as
 * respostas da cirurgia entram com animação, então na hora em que o direcional aparece elas ainda não estão na tela
 * (medido no Edge). Grupos contam pelos filhos (a caixa de cada folha com texto). `spriteMaxArea` (pt²): conta também
 * as figuras/imagens PEQUENAS sem texto (a seta `Cursor` da cirurgia, que mostra a resposta escolhida) — o direcional
 * usa; os botões flutuantes da pausa não.
 */
export function contentRects(view: ContentViewLike, opts: { spriteMaxArea?: number } = {}): Rect[] {
  const items = new Set(view.slide.choices?.items ?? []);
  // ocultos no próprio slide (o objeto ou um grupo acima dele): só contam se o runtime os mostrou
  const hiddenInSlide = new Set<string>();
  const walk = (objs: readonly SceneObject[] | undefined, hidden: boolean): void => {
    for (const o of objs ?? []) {
      const h = hidden || o.hidden === true;
      if (h) hiddenInSlide.add(o.id);
      if (o.kind === 'group') walk(o.children, h);
    }
  };
  walk(view.slide.objects, false);
  const out: Rect[] = [];
  for (const h of view.objects.values()) {
    const o = h.object;
    if (o.kind === 'group') continue;
    const text =
      o.kind === 'shape' &&
      (o.text?.paragraphs ?? []).some((p) => (p.runs ?? []).some((r) => String(r.text ?? '').trim() !== ''));
    const sprite = !text && opts.spriteMaxArea !== undefined && (o.kind === 'shape' || o.kind === 'image');
    if (!text && !sprite && !hasInteraction(o, items)) continue;
    if (hiddenInSlide.has(o.id) && !shownNow(h.el)) continue;
    const b = h.baseBounds();
    if (sprite && !hasInteraction(o, items) && b.w * b.h > (opts.spriteMaxArea ?? 0)) continue;
    if (b.w > 0 && b.h > 0) out.push(b);
  }
  return out;
}

/**
 * W18 (correção final): caixas (pt, layout) do que o HUD do capítulo (`Game.hudView`) MOSTRA agora — o placar, o
 * dinheiro, as vidas, um painel —, com ou sem toque: obstáculo de 2ª ordem do ❚❚ e do menu rápido (`pauseSpot(…,
 * soft)`). O HUD fica por cima de todo slide do capítulo; antes só os botões dele contavam (`hudRects`) e o ❚❚ ia para
 * o canto de cima à esquerda, sobre o "0 pts". Contam as folhas visíveis agora (`shownNow`) que desenham algo: texto,
 * preenchimento, contorno, imagem, vídeo, controle — não a área de toque invisível (`hotspot`) nem a forma sem nada.
 */
export function hudContentRects(hud: ContentViewLike | null | undefined): Rect[] {
  if (!hud) return [];
  const out: Rect[] = [];
  for (const h of hud.objects.values()) {
    const o = h.object;
    if (o.kind === 'group' || o.kind === 'hotspot') continue;
    if (o.kind === 'shape') {
      const text = (o.text?.paragraphs ?? []).some((p) =>
        (p.runs ?? []).some((r) => String(r.text ?? '').trim() !== ''),
      );
      const painted = (o.fill && o.fill.type !== 'none') || !!o.line || !!o.raster;
      if (!text && !painted) continue;
    }
    if (!shownNow(h.el)) continue;
    const b = h.baseBounds();
    if (b.w > 0 && b.h > 0) out.push(b);
  }
  return out;
}
