/**
 * Contas das ALÇAS e dos gestos do palco (puro; docs/EDITOR.md §3.4/§5.3, FORMATO §2.2). Tudo no
 * referencial certo:
 *
 * - **mundo** = pt do palco (o que o mouse dá, `CanvasPointer`);
 * - **pai** = referencial em que `x/y/w/h` do objeto estão gravados (o slide ou a caixa do
 *   grupo — `parent` = matriz do pai no mundo);
 * - **local** = caixa do objeto `0..w × 0..h` ANTES do espelho (`objectMatrix` leva local → pai).
 *
 * Um filho de grupo girado anda na direção do mouse (o deslocamento do mundo vai para o pai pela
 * inversa da parte linear), as alças agem no referencial LOCAL do objeto (redimensionar um objeto
 * girado não o desloca) e girar/espelhar pelo teclado ou menu é no sentido da TELA mesmo com o
 * pai espelhado. O comando `transformOnCanvas` (doc) grava e cuida da árvore (escala dos filhos,
 * caixa do grupo).
 */
import {
  applyToPoint,
  determinant,
  IDENTITY,
  invert,
  multiply,
  normalizeDeg,
  objectMatrix,
  type Matrix2D,
  type ObjectId,
  type Placement,
  type Point,
  type Rect,
  type SceneObject,
} from '@vnbobo/format';

/** As 8 alças de tamanho, pelo lugar na caixa local (como no PowerPoint). */
export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const HANDLES: readonly HandleId[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Fração (0, 0,5 ou 1) da caixa local onde fica cada alça. */
export const HANDLE_POS: Readonly<Record<HandleId, readonly [number, number]>> = {
  nw: [0, 0],
  n: [0.5, 0],
  ne: [1, 0],
  e: [1, 0.5],
  se: [1, 1],
  s: [0.5, 1],
  sw: [0, 1],
  w: [0, 0.5],
};

export const isCorner = (h: HandleId): boolean => h.length === 2;

/** Objeto com a matriz do pai e a de mundo. */
export interface Located {
  object: SceneObject;
  /** Pai → mundo. */
  parent: Matrix2D;
  /** Local → mundo. */
  world: Matrix2D;
  /** Grupos acima (do topo para baixo). */
  ancestors: readonly SceneObject[];
}

/** Acha o objeto `id` na árvore (slide visto) com as matrizes. */
export function locate(
  objects: readonly SceneObject[],
  id: ObjectId,
  parent: Matrix2D = IDENTITY,
  ancestors: readonly SceneObject[] = [],
): Located | null {
  for (const o of objects) {
    const world = multiply(parent, objectMatrix(o));
    if (o.id === id) return { object: o, parent, world, ancestors };
    if (o.kind === 'group') {
      const inner = locate(o.children, id, world, [...ancestors, o]);
      if (inner) return inner;
    }
  }
  return null;
}

/** Parte linear (sem translação). */
export const linear = (m: Matrix2D): Matrix2D => [m[0], m[1], m[2], m[3], 0, 0];

/** Vetor do mundo → vetor no referencial `m` (inversa da parte linear). */
export function vectorInto(m: Matrix2D, v: Point): Point {
  try {
    return applyToPoint(invert(linear(m)), v);
  } catch {
    return { x: 0, y: 0 };
  }
}

/** Ponto do mundo → caixa local do objeto (pré-espelho); `null` se a matriz for singular. */
export function toLocal(world: Matrix2D, p: Point): Point | null {
  try {
    return applyToPoint(invert(world), p);
  } catch {
    return null;
  }
}

/** Os 4 cantos no mundo (nw, ne, se, sw). */
export function cornersOf(world: Matrix2D, w: number, h: number): Point[] {
  return [
    applyToPoint(world, { x: 0, y: 0 }),
    applyToPoint(world, { x: w, y: 0 }),
    applyToPoint(world, { x: w, y: h }),
    applyToPoint(world, { x: 0, y: h }),
  ];
}

/** Lugar de uma alça no mundo. */
export function handlePoint(world: Matrix2D, o: Placement, h: HandleId): Point {
  const [fx, fy] = HANDLE_POS[h];
  return applyToPoint(world, { x: fx * o.w, y: fy * o.h });
}

/** Centro do objeto no mundo. */
export const centerOf = (world: Matrix2D, o: Placement): Point => applyToPoint(world, { x: o.w / 2, y: o.h / 2 });

/** Pai espelhado (determinante negativo): girar no sentido da tela = girar ao contrário no local. */
export const mirrored = (m: Matrix2D): boolean => determinant(m) < 0;

// ---------------------------------------------------------------------------
// Mover
// ---------------------------------------------------------------------------

/** Mover por `d` (mundo): o deslocamento vai para o referencial do pai. */
export function moved(o: Placement, parent: Matrix2D, d: Point): { x: number; y: number } {
  const l = vectorInto(parent, d);
  return { x: o.x + l.x, y: o.y + l.y };
}

/** Shift ao arrastar: só no eixo de maior deslocamento (horizontal ou vertical). */
export function constrainAxis(d: Point): Point {
  return Math.abs(d.x) >= Math.abs(d.y) ? { x: d.x, y: 0 } : { x: 0, y: d.y };
}

// ---------------------------------------------------------------------------
// Redimensionar
// ---------------------------------------------------------------------------

export interface ResizeOptions {
  /** Shift (e imagens, como o "Bloquear proporção" do PowerPoint): mantém a proporção nos cantos. */
  proportional?: boolean;
  /** Ctrl: a partir do centro (o lado oposto anda junto). */
  fromCenter?: boolean;
}

/**
 * Caixa nova para uma REGIÃO `[x0, x1] × [y0, y1]` da caixa local antiga, espelhada em x/y
 * (`mx`/`my`) quando o lado passou do oposto (como o PowerPoint, que espelha a forma). A rotação
 * não muda; o centro novo é a matriz antiga aplicada ao centro da região.
 */
export function regionPlacement(
  o: Placement,
  r: { x0: number; y0: number; x1: number; y1: number },
  mx = false,
  my = false,
): Placement {
  const w = Math.abs(r.x1 - r.x0);
  const h = Math.abs(r.y1 - r.y0);
  const c = applyToPoint(objectMatrix(o), { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });
  const p: Placement = { x: c.x - w / 2, y: c.y - h / 2, w, h };
  if (o.rot) p.rot = o.rot;
  if ((o.flipH ?? false) !== mx) p.flipH = true;
  if ((o.flipV ?? false) !== my) p.flipV = true;
  return p;
}

/** Extremos de um eixo para o fator `f` (com sinal) a partir da alça na fração `hf` (0, 0,5, 1). */
function axisRange(size: number, hf: number, f: number, fromCenter: boolean): [number, number] {
  if (hf === 0.5) return [0, size];
  const a = fromCenter ? size / 2 : hf === 1 ? 0 : size;
  const e = a + f * (hf * size - a);
  const other = fromCenter ? a - f * (hf * size - a) : a;
  return [Math.min(e, other), Math.max(e, other)];
}

/**
 * Redimensiona por FATORES com sinal (negativo = passou do lado oposto: espelha), ancorado no
 * lado oposto da alça (ou no centro). É assim que os OUTROS objetos de uma seleção múltipla
 * acompanham a alça puxada (cada um no próprio referencial, como no PowerPoint).
 */
export function resizeByFactors(o: Placement, handle: HandleId, fx: number, fy: number, fromCenter = false): Placement {
  const [hx, hy] = HANDLE_POS[handle];
  const [x0, x1] = axisRange(o.w, hx, hx === 0.5 ? 1 : fx, fromCenter);
  const [y0, y1] = axisRange(o.h, hy, hy === 0.5 ? 1 : fy, fromCenter);
  return regionPlacement(o, { x0, y0, x1, y1 }, hx !== 0.5 && fx < 0, hy !== 0.5 && fy < 0);
}

/**
 * Redimensiona pela posição da alça `q` na caixa LOCAL (já corrigida do ponto onde a alça foi
 * pega). Devolve a caixa nova e os fatores com sinal (para os outros objetos selecionados).
 * Lado 0 (linha) não tem fator: o lado vira o que o mouse disser.
 */
export function resizeFromPointer(
  o: Placement,
  handle: HandleId,
  q: Point,
  opts: ResizeOptions = {},
): { placement: Placement; fx: number; fy: number } {
  const [hx, hy] = HANDLE_POS[handle];
  const fromCenter = opts.fromCenter ?? false;
  const factor = (size: number, hf: number, v: number): number => {
    if (hf === 0.5) return 1;
    const a = fromCenter ? size / 2 : hf === 1 ? 0 : size;
    const span = hf * size - a;
    return span !== 0 ? (v - a) / span : Number.NaN;
  };
  let fx = factor(o.w, hx, q.x);
  let fy = factor(o.h, hy, q.y);
  if (opts.proportional && isCorner(handle) && Number.isFinite(fx) && Number.isFinite(fy)) {
    // projeção do mouse na DIAGONAL (âncora → alça): suave e com sinal (passou = espelha)
    const ax = fromCenter ? o.w / 2 : hx === 1 ? 0 : o.w;
    const ay = fromCenter ? o.h / 2 : hy === 1 ? 0 : o.h;
    const dx = hx * o.w - ax;
    const dy = hy * o.h - ay;
    const len2 = dx * dx + dy * dy;
    const f = len2 > 0 ? ((q.x - ax) * dx + (q.y - ay) * dy) / len2 : 1;
    fx = f;
    fy = f;
  }
  if (Number.isFinite(fx) && Number.isFinite(fy)) {
    return { placement: resizeByFactors(o, handle, fx, fy, fromCenter), fx, fy };
  }
  // lado 0 (linha reta): a região vai do lado fixo até o mouse
  const range = (size: number, hf: number, v: number): [number, number, boolean] => {
    if (hf === 0.5) return [0, size, false];
    const a = fromCenter ? size / 2 : hf === 1 ? 0 : size;
    const other = fromCenter ? 2 * a - v : a;
    const dir = hf === 1 ? 1 : -1;
    return [Math.min(v, other), Math.max(v, other), (v - a) * dir < 0];
  };
  const [x0, x1, mx] = range(o.w, hx, q.x);
  const [y0, y1, my] = range(o.h, hy, q.y);
  return {
    placement: regionPlacement(o, { x0, y0, x1, y1 }, mx, my),
    fx: Number.isFinite(fx) ? fx : 1,
    fy: Number.isFinite(fy) ? fy : 1,
  };
}

// ---------------------------------------------------------------------------
// Girar e espelhar
// ---------------------------------------------------------------------------

/** Ângulo (graus, horário) do vetor `c → p` na tela. */
export const angleOf = (c: Point, p: Point): number => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;

/** Passo da rotação com Shift (graus), como no PowerPoint. */
export const ROTATE_SNAP_DEG = 15;

/**
 * Rotação local nova para girar `deltaScreen` graus NA TELA (horário +): com o pai espelhado o
 * local gira ao contrário. `snap` = passos de 15° no ângulo final.
 */
export function rotated(o: Placement, parent: Matrix2D, deltaScreen: number, snap = false): number {
  const local = mirrored(parent) ? -deltaScreen : deltaScreen;
  let rot = (o.rot ?? 0) + local;
  if (snap) rot = Math.round(rot / ROTATE_SNAP_DEG) * ROTATE_SNAP_DEG;
  return normalizeDeg(rot);
}

/** Rotação (graus) de uma matriz linear ORTONORMAL sem espelho. */
function rotationOf(m: Matrix2D): number {
  return normalizeDeg((Math.atan2(m[1], m[0]) * 180) / Math.PI);
}

/**
 * Inverter Horizontalmente/Verticalmente NA TELA (Organizar › Girar), em volta do próprio
 * centro: espelho em torno do eixo vertical (`h`) ou horizontal (`v`) da tela, levado para o
 * referencial do pai; a flag pedida troca e a rotação é recalculada (num objeto de topo girado
 * θ°, inverter dá −θ°, como no PowerPoint).
 */
export function flipped(
  o: Placement,
  parent: Matrix2D,
  axis: 'h' | 'v',
): { rot: number; flipH: boolean; flipV: boolean } {
  const f: Matrix2D = axis === 'h' ? [-1, 0, 0, 1, 0, 0] : [1, 0, 0, -1, 0, 0];
  const p = linear(parent);
  let pInv: Matrix2D;
  try {
    pInv = invert(p);
  } catch {
    pInv = IDENTITY;
  }
  const flipH = (o.flipH ?? false) !== (axis === 'h');
  const flipV = (o.flipV ?? false) !== (axis === 'v');
  const l = linear(objectMatrix({ ...o, x: 0, y: 0 }));
  // L' = P⁻¹·F·P·L ; R(rot') = L'·S(flip')
  const target = multiply(multiply(multiply(pInv, f), p), l);
  const r = multiply(target, [flipH ? -1 : 1, 0, 0, flipV ? -1 : 1, 0, 0]);
  return { rot: rotationOf(r), flipH, flipV };
}

/** Diferença de ângulos em (−180, 180]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d <= -180) d += 360;
  if (d > 180) d -= 360;
  return d;
}

/** Caixa alinhada (mundo) que contém os pontos. */
export function boundsOf(points: readonly Point[]): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Retângulo normalizado entre dois pontos (laço). */
export function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

export const containsRect = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;
