/**
 * Onde ficam as ALÇAS de um objeto selecionado (puro): a camada `layers/selection.tsx` desenha e
 * a ferramenta `tools/select.ts` acerta o clique pela MESMA conta. Tamanhos em px de TELA
 * (convertidos para pt pela escala do palco), como no PowerPoint: as alças não crescem com o zoom.
 *
 * - 8 alças de tamanho nos cantos e no meio dos lados da caixa LOCAL (giram com o objeto);
 *   objeto pequeno na tela mostra só os cantos; linha reta (lado 0) só as duas pontas.
 * - Alça de rotação acima do meio do lado de cima (no sentido "para cima" do objeto).
 * - Objeto travado: nenhuma alça (só o contorno).
 * - Acerto (`handleAt`): a alça MAIS PERTO dentro da folga vence, mas só onde o ponto está mais perto
 *   dela do que do CENTRO do objeto — o miolo de um objeto fino ou pequeno na tela (uma linha de
 *   texto a 12 px, o palco pequeno de uma tela baixa) é do MOVER, não da alça de cima/baixo. Com o
 *   DEDO (`pointerType: 'touch'`) a folga vira um alvo de 44 px (CLAUDE.md: alvos de toque).
 */
import { applyToPoint, type Geometry, type Matrix2D, type Placement, type Point } from '@vnbobo/format';
import { adjustHandles } from './adjust.ts';
import { HANDLE_POS, HANDLES, type HandleId } from './transform.ts';

export const HANDLE_UI = {
  /** Lado do quadradinho/círculo da alça (px de tela). */
  sizePx: 8,
  /** Folga para acertar a alça com o mouse (px de tela, além da metade do tamanho). */
  slopPx: 3,
  /** Distância da alça de rotação até o lado de cima (px de tela). */
  rotateOffsetPx: 22,
  /** Abaixo disto (px de tela, nos dois lados) só os cantos aparecem. */
  smallPx: 24,
  /** Alvo de TOQUE (px de tela, lado do quadrado em volta da alça). */
  touchPx: 44,
} as const;

export interface HandleLayout {
  /** Alças de tamanho visíveis (pt do palco). */
  resize: readonly { id: HandleId; point: Point }[];
  /** Alça de rotação (e o ponto do lado de cima onde a haste começa); `null` = sem rotação. */
  rotate: { point: Point; base: Point } | null;
  /** Centro do objeto (pt do palco): o miolo, mais perto dele do que de uma alça, é do mover. */
  center?: Point;
}

/**
 * Alças de um objeto com matriz de mundo `world` na escala `scale` (px por pt). `locked` = sem
 * alças; `resizable: false` = só a de rotação (ex.: modo Cortar mostra as dele).
 */
export function handleLayout(
  world: Matrix2D,
  o: Pick<Placement, 'w' | 'h'>,
  scale: number,
  opts: { locked?: boolean; rotatable?: boolean } = {},
): HandleLayout {
  if (opts.locked) return { resize: [], rotate: null };
  const at = (fx: number, fy: number): Point => applyToPoint(world, { x: fx * o.w, y: fy * o.h });
  // tamanho NA TELA de cada lado (a matriz pode girar/espelhar, sem escala)
  const len = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y) * scale;
  const wPx = len(at(0, 0), at(1, 0));
  const hPx = len(at(0, 0), at(0, 1));
  let ids: readonly HandleId[] = HANDLES;
  if (o.h === 0 && o.w > 0) ids = ['w', 'e'];
  else if (o.w === 0 && o.h > 0) ids = ['n', 's'];
  else if (wPx < HANDLE_UI.smallPx && hPx < HANDLE_UI.smallPx) ids = ['nw', 'ne', 'se', 'sw'];
  const resize = ids.map((id) => {
    const [fx, fy] = HANDLE_POS[id];
    return { id, point: at(fx, fy) };
  });
  const center = at(0.5, 0.5);
  // objeto de 0 × 0: as alças estão no centro (sem miolo para mover)
  if (o.w === 0 && o.h === 0) return { resize, rotate: null };
  if (opts.rotatable === false) return { resize, rotate: null, center };
  const base = at(0.5, 0);
  // "para cima" do objeto: do centro para o meio do lado de cima (linha horizontal: perpendicular)
  let ux = base.x - center.x;
  let uy = base.y - center.y;
  let n = Math.hypot(ux, uy);
  if (n < 1e-9) {
    const right = at(1, 0.5);
    ux = right.y - center.y;
    uy = -(right.x - center.x);
    n = Math.hypot(ux, uy) || 1;
  }
  const d = HANDLE_UI.rotateOffsetPx / scale;
  return { resize, rotate: { base, point: { x: base.x + (ux / n) * d, y: base.y + (uy / n) * d } }, center };
}

/** Folga de acerto de uma alça (pt do palco): mouse/caneta = alça + 3 px; dedo = 44 px. */
export function handleReach(scale: number, pointerType?: string): number {
  return (pointerType === 'touch' ? HANDLE_UI.touchPx / 2 : HANDLE_UI.sizePx / 2 + HANDLE_UI.slopPx) / scale;
}

/**
 * Alça sob o ponto (pt do palco), ou `null`: a MAIS PERTO dentro da folga (quadrada nas de tamanho,
 * circular na de rotação), desde que o ponto esteja mais perto dela do que do centro do objeto.
 */
export function handleAt(
  layout: HandleLayout,
  p: Point,
  scale: number,
  opts: { pointerType?: string } = {},
): HandleId | 'rotate' | null {
  const r = handleReach(scale, opts.pointerType);
  const toCenter = layout.center ? Math.hypot(p.x - layout.center.x, p.y - layout.center.y) : Infinity;
  let best: HandleId | 'rotate' | null = null;
  let bestDist = Infinity;
  const consider = (id: HandleId | 'rotate', at: Point, inReach: boolean): void => {
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (inReach && d < toCenter && d < bestDist) {
      best = id;
      bestDist = d;
    }
  };
  if (layout.rotate) {
    const q = layout.rotate.point;
    consider('rotate', q, Math.hypot(p.x - q.x, p.y - q.y) <= r);
  }
  for (const hnd of layout.resize) {
    consider(hnd.id, hnd.point, Math.abs(p.x - hnd.point.x) <= r && Math.abs(p.y - hnd.point.y) <= r);
  }
  return best;
}

const RESIZE_CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const;

/** Cursor de redimensionar pela DIREÇÃO da alça na tela (o objeto pode estar girado). */
export function resizeCursor(world: Matrix2D, o: Pick<Placement, 'w' | 'h'>, h: HandleId): string {
  const [fx, fy] = HANDLE_POS[h];
  const c = applyToPoint(world, { x: o.w / 2, y: o.h / 2 });
  const p = applyToPoint(world, { x: fx * o.w, y: fy * o.h });
  const a = ((Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI + 360) % 180; // 0..180
  return RESIZE_CURSORS[Math.round(a / 45) % 4] as string;
}

/** Cursor de girar (seta circular), como o do PowerPoint. */
export const ROTATE_CURSOR =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 20 20'><path d='M15.5 7A6.5 6.5 0 1 0 16 12' fill='none' stroke='white' stroke-width='4'/><path d='M15.5 7A6.5 6.5 0 1 0 16 12' fill='none' stroke='black' stroke-width='1.6'/><path d='M12 7h4.5V2.5z' fill='black' stroke='white' stroke-width='0.8'/></svg>\") 10 10, crosshair";

/** Losangos de ajuste de um objeto (mundo), na ordem do `ahLst`; objeto sem preset/ajuste = vazio. */
export function adjustLayout(
  world: Matrix2D,
  o: Pick<Placement, 'w' | 'h'> & { geometry?: Geometry | undefined },
): { index: number; local: Point; point: Point }[] {
  return adjustHandles(o.geometry, o.w, o.h).map((a) => ({
    index: a.index,
    local: a.point,
    point: applyToPoint(world, a.point),
  }));
}

/** Losango sob o ponto (pt do palco) — o índice no `ahLst` —, ou `null`. */
export function adjustAt(layout: readonly { index: number; point: Point }[], p: Point, scale: number): number | null {
  const r = (HANDLE_UI.sizePx / 2 + HANDLE_UI.slopPx) / scale;
  // o de cima por último (desenhado por cima): procura de trás para a frente
  for (let i = layout.length - 1; i >= 0; i--) {
    const a = layout[i]!;
    if (Math.abs(p.x - a.point.x) + Math.abs(p.y - a.point.y) <= r * 1.2) return a.index;
  }
  return null;
}
