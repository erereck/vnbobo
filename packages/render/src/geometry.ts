/**
 * Geometria das formas para o renderer: `resolveGeometry` de `@vnbobo/geometry` com queda
 * para RETÂNGULO (+ aviso uma vez por preset) quando o preset é desconhecido ou o pacote
 * ainda não o resolve. Também achata caminhos SVG em polígonos para o teste de toque
 * (pontos dentro da área pintada / perto do contorno), sem depender de layout do DOM.
 */
import { resolveGeometry, type ResolvedGeometry, type ResolvedPath } from '@vnbobo/geometry';
import { isPresetGeometry, type Geometry, type Rect } from '@vnbobo/format';

/** Avisos já emitidos (um por motivo), para não inundar o console. */
const warned = new Set<string>();

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[vnbobo/render] ${message}`);
}

export function rectGeometry(w: number, h: number): ResolvedGeometry {
  return {
    paths: [{ d: `M0 0 L${w} 0 L${w} ${h} L0 ${h} Z`, fill: 'norm', stroke: true }],
    textRect: { x: 0, y: 0, w, h },
  };
}

/**
 * Memória das geometrias resolvidas (celular: a 1ª montagem do slide mais pesado gastava ~13 %
 * do JS resolvendo presets — cartas e botões repetidos com a mesma caixa). Preset: chave por
 * preset + caixa + ajustes, com limite (o mais antigo sai). Forma livre: por OBJETO de geometria
 * (o mesmo slide remontado). O resultado é compartilhado e SÓ LEITURA (ninguém o altera).
 */
const PRESET_CACHE_MAX = 2048;
const presetCache = new Map<string, ResolvedGeometry>();
const customCache = new WeakMap<object, Map<string, ResolvedGeometry>>();

function presetKey(preset: string, w: number, h: number, adjust: Record<string, number> | undefined): string {
  let k = `${preset}|${w}|${h}`;
  if (adjust) for (const a of Object.keys(adjust).sort()) k += `|${a}=${adjust[a]}`;
  return k;
}

/**
 * Resolve a geometria na caixa `w × h` (pt). Sem geometria (imagem sem máscara) = retângulo.
 * Erro (preset desconhecido, pacote incompleto, dados inválidos) = retângulo + aviso único.
 * Resultados memorizados (ver `presetCache`): não altere o objeto devolvido.
 */
export function shapeGeometry(geometry: Geometry | undefined, w: number, h: number): ResolvedGeometry {
  if (!geometry) return rectGeometry(w, h);
  if (isPresetGeometry(geometry) && geometry.preset === 'rect' && !geometry.adjust) return rectGeometry(w, h);
  if (isPresetGeometry(geometry)) {
    const key = presetKey(geometry.preset, w, h, geometry.adjust);
    const hit = presetCache.get(key);
    if (hit) return hit;
    const g = resolveUncached(geometry, w, h);
    if (presetCache.size >= PRESET_CACHE_MAX) presetCache.delete(presetCache.keys().next().value as string);
    presetCache.set(key, g);
    return g;
  }
  const size = `${w}|${h}`;
  let byBox = customCache.get(geometry);
  const hit = byBox?.get(size);
  if (hit) return hit;
  const g = resolveUncached(geometry, w, h);
  if (!byBox) customCache.set(geometry, (byBox = new Map()));
  byBox.set(size, g);
  return g;
}

function resolveUncached(geometry: Geometry, w: number, h: number): ResolvedGeometry {
  try {
    const g = resolveGeometry(geometry, w, h);
    if (!g || !Array.isArray(g.paths)) throw new Error('resultado inválido');
    return g;
  } catch (e) {
    const name = isPresetGeometry(geometry) ? geometry.preset : 'custom';
    const err = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    warnOnce(`${name}|${e instanceof Error ? e.name : ''}`, `geometria "${name}" desenhada como retângulo (${err})`);
    return rectGeometry(w, h);
  }
}

/** A geometria é o retângulo inteiro da caixa (permite atalhos: caixa = área). */
export function isRectGeometry(geometry: Geometry | undefined): boolean {
  return !geometry || (isPresetGeometry(geometry) && geometry.preset === 'rect');
}

// ---------------------------------------------------------------------------
// Achatamento de caminhos SVG (para teste de toque)
// ---------------------------------------------------------------------------

export type Polyline = { pts: number[]; closed: boolean };

const CURVE_STEPS = 16;

function tokenize(d: string): (string | number)[] {
  const out: (string | number)[] = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  for (let m = re.exec(d); m; m = re.exec(d)) {
    if (m[1]) out.push(m[1]);
    else if (m[2]) out.push(Number(m[2]));
  }
  return out;
}

/** Converte o arco SVG (parametrização por extremidades) em pontos. */
function arcPoints(
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  phiDeg: number,
  largeArc: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
  out: number[],
): void {
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) {
    out.push(x2, y2);
    return;
  }
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let coef = den === 0 ? 0 : Math.sqrt(Math.max(0, num / den));
  if (largeArc === sweep) coef = -coef;
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number): number => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  else if (sweep && dt < 0) dt += 2 * Math.PI;
  const steps = Math.max(2, Math.ceil((Math.abs(dt) / (Math.PI / 2)) * CURVE_STEPS));
  for (let i = 1; i <= steps; i++) {
    const t = t1 + (dt * i) / steps;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    out.push(cos * ex - sin * ey + cx, sin * ex + cos * ey + cy);
  }
}

/** Achata um `d` SVG (absoluto ou relativo, todos os comandos) em polilinhas. */
export function flattenPath(d: string): Polyline[] {
  const toks = tokenize(d);
  const lines: Polyline[] = [];
  let cur: Polyline | null = null;
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrl: [number, number] | null = null;
  let lastQuad: [number, number] | null = null;
  let cmd = '';
  let i = 0;
  const nextNum = (): number => {
    const t = toks[i++];
    return typeof t === 'number' ? t : NaN;
  };
  const start = (nx: number, ny: number): void => {
    cur = { pts: [nx, ny], closed: false };
    lines.push(cur);
  };
  const lineTo = (nx: number, ny: number): void => {
    if (!cur) start(x, y);
    (cur as Polyline | null)?.pts.push(nx, ny);
  };
  while (i < toks.length) {
    const t = toks[i];
    if (typeof t === 'string') {
      cmd = t;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        if (cur) (cur as Polyline).closed = true;
        x = sx;
        y = sy;
        cur = null;
        lastCtrl = lastQuad = null;
        continue;
      }
    } else if (!cmd) {
      i++;
      continue;
    }
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        const nx = nextNum() + ox;
        const ny = nextNum() + oy;
        if (Number.isNaN(nx) || Number.isNaN(ny)) return lines;
        start(nx, ny);
        x = sx = nx;
        y = sy = ny;
        cmd = rel ? 'l' : 'L';
        lastCtrl = lastQuad = null;
        break;
      }
      case 'L': {
        const nx = nextNum() + ox;
        const ny = nextNum() + oy;
        if (Number.isNaN(nx) || Number.isNaN(ny)) return lines;
        lineTo(nx, ny);
        x = nx;
        y = ny;
        lastCtrl = lastQuad = null;
        break;
      }
      case 'H': {
        const nx = nextNum() + ox;
        if (Number.isNaN(nx)) return lines;
        lineTo(nx, y);
        x = nx;
        lastCtrl = lastQuad = null;
        break;
      }
      case 'V': {
        const ny = nextNum() + oy;
        if (Number.isNaN(ny)) return lines;
        lineTo(x, ny);
        y = ny;
        lastCtrl = lastQuad = null;
        break;
      }
      case 'C':
      case 'S': {
        let c1x: number;
        let c1y: number;
        if (cmd.toUpperCase() === 'C') {
          c1x = nextNum() + ox;
          c1y = nextNum() + oy;
        } else {
          c1x = lastCtrl ? 2 * x - lastCtrl[0] : x;
          c1y = lastCtrl ? 2 * y - lastCtrl[1] : y;
        }
        const c2x = nextNum() + ox;
        const c2y = nextNum() + oy;
        const nx = nextNum() + ox;
        const ny = nextNum() + oy;
        if ([c1x, c1y, c2x, c2y, nx, ny].some(Number.isNaN)) return lines;
        if (!cur) start(x, y);
        for (let k = 1; k <= CURVE_STEPS; k++) {
          const s = k / CURVE_STEPS;
          const u = 1 - s;
          (cur as Polyline | null)?.pts.push(
            u * u * u * x + 3 * u * u * s * c1x + 3 * u * s * s * c2x + s * s * s * nx,
            u * u * u * y + 3 * u * u * s * c1y + 3 * u * s * s * c2y + s * s * s * ny,
          );
        }
        lastCtrl = [c2x, c2y];
        lastQuad = null;
        x = nx;
        y = ny;
        break;
      }
      case 'Q':
      case 'T': {
        let qx: number;
        let qy: number;
        if (cmd.toUpperCase() === 'Q') {
          qx = nextNum() + ox;
          qy = nextNum() + oy;
        } else {
          qx = lastQuad ? 2 * x - lastQuad[0] : x;
          qy = lastQuad ? 2 * y - lastQuad[1] : y;
        }
        const nx = nextNum() + ox;
        const ny = nextNum() + oy;
        if ([qx, qy, nx, ny].some(Number.isNaN)) return lines;
        if (!cur) start(x, y);
        for (let k = 1; k <= CURVE_STEPS; k++) {
          const s = k / CURVE_STEPS;
          const u = 1 - s;
          (cur as Polyline | null)?.pts.push(
            u * u * x + 2 * u * s * qx + s * s * nx,
            u * u * y + 2 * u * s * qy + s * s * ny,
          );
        }
        lastQuad = [qx, qy];
        lastCtrl = null;
        x = nx;
        y = ny;
        break;
      }
      case 'A': {
        const rx = nextNum();
        const ry = nextNum();
        const rot = nextNum();
        const large = nextNum();
        const sweep = nextNum();
        const nx = nextNum() + ox;
        const ny = nextNum() + oy;
        if ([rx, ry, rot, large, sweep, nx, ny].some(Number.isNaN)) return lines;
        if (!cur) start(x, y);
        arcPoints(x, y, rx, ry, rot, large !== 0, sweep !== 0, nx, ny, (cur as unknown as Polyline).pts);
        x = nx;
        y = ny;
        lastCtrl = lastQuad = null;
        break;
      }
      default:
        i++;
    }
  }
  return lines;
}

/**
 * Ponto dentro de UM caminho pela regra par-ímpar sobre todas as suas polilinhas (subcaminhos
 * sobrepostos fazem furo, como `fill-rule: evenodd`); cada polilinha é fechada implicitamente.
 * Para vários caminhos (união), `pointInFill`.
 */
export function pointInPolylines(lines: readonly Polyline[], px: number, py: number): boolean {
  let inside = false;
  for (const { pts } of lines) {
    const n = pts.length / 2;
    if (n < 3) continue;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = pts[2 * i] as number;
      const yi = pts[2 * i + 1] as number;
      const xj = pts[2 * j] as number;
      const yj = pts[2 * j + 1] as number;
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx - px;
  const cy = ay + t * dy - py;
  return cx * cx + cy * cy;
}

/** Distância mínima do ponto ao contorno (segmentos; fechados ligam o último ao primeiro). */
export function distanceToPolylines(lines: readonly Polyline[], px: number, py: number): number {
  // acumula distâncias AO QUADRADO (raiz só no fim)
  let best = Infinity;
  for (const { pts, closed } of lines) {
    const n = pts.length / 2;
    if (n === 1) {
      const dx = (pts[0] as number) - px;
      const dy = (pts[1] as number) - py;
      best = Math.min(best, dx * dx + dy * dy);
    }
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n;
      best = Math.min(
        best,
        segDist2(
          px,
          py,
          pts[2 * i] as number,
          pts[2 * i + 1] as number,
          pts[2 * j] as number,
          pts[2 * j + 1] as number,
        ),
      );
    }
  }
  return Math.sqrt(best);
}

/** Geometria pronta para teste de toque (achatada sob demanda e guardada). */
export interface HitShape {
  /**
   * Áreas preenchidas, UMA lista de polilinhas por caminho: par-ímpar dentro do caminho e UNIÃO
   * entre caminhos — o SVG pinta um `<path>` por caminho (ex. a dobra do `foldedCorner`, os olhos
   * do `smileyFace`, que se sobrepõem ao corpo).
   */
  fill: Polyline[][];
  stroke: Polyline[];
}

export function hitShapeOf(paths: readonly ResolvedPath[]): HitShape {
  const fill: Polyline[][] = [];
  const stroke: Polyline[] = [];
  for (const p of paths) {
    const lines = flattenPath(p.d);
    if (p.fill !== 'none') fill.push(lines);
    if (p.stroke) stroke.push(...lines);
  }
  return { fill, stroke };
}

/** Ponto dentro de ALGUM caminho preenchido (`HitShape.fill`). */
export function pointInFill(fill: readonly (readonly Polyline[])[], px: number, py: number): boolean {
  return fill.some((lines) => pointInPolylines(lines, px, py));
}

export function pointInRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}
