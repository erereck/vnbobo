/**
 * Apoio dos testes: lê o `d` SVG que o pacote produz e amostra os segmentos, de forma
 * INDEPENDENTE da implementação (arcos pelo algoritmo do SVG 1.1, apêndice F.6.5:
 * parametrização por extremos → centro).
 */

export type Pt = readonly [number, number];

export type SvgSeg =
  | { c: 'M'; to: Pt }
  | { c: 'L'; from: Pt; to: Pt }
  | { c: 'C'; from: Pt; c1: Pt; c2: Pt; to: Pt }
  | { c: 'Q'; from: Pt; c1: Pt; to: Pt }
  | { c: 'A'; from: Pt; rx: number; ry: number; large: boolean; sweep: boolean; to: Pt }
  | { c: 'Z'; from: Pt; to: Pt };

const TOKEN_RE = /[MLCQAZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g;

/** Analisa o `d` (só os comandos absolutos que o pacote emite: M L C Q A Z). */
export function parsePath(d: string): SvgSeg[] {
  const tokens = d.match(TOKEN_RE) ?? [];
  const segs: SvgSeg[] = [];
  let i = 0;
  let cur: Pt = [0, 0];
  let start: Pt = [0, 0];
  const num = (): number => {
    const t = tokens[i++];
    if (t === undefined || /[A-Z]/.test(t)) throw new Error(`número esperado em "${d}" (token ${i - 1})`);
    return Number(t);
  };
  const pt = (): Pt => [num(), num()];
  while (i < tokens.length) {
    const c = tokens[i++];
    switch (c) {
      case 'M':
        cur = start = pt();
        segs.push({ c: 'M', to: cur });
        break;
      case 'L': {
        const to = pt();
        segs.push({ c: 'L', from: cur, to });
        cur = to;
        break;
      }
      case 'C': {
        const c1 = pt();
        const c2 = pt();
        const to = pt();
        segs.push({ c: 'C', from: cur, c1, c2, to });
        cur = to;
        break;
      }
      case 'Q': {
        const c1 = pt();
        const to = pt();
        segs.push({ c: 'Q', from: cur, c1, to });
        cur = to;
        break;
      }
      case 'A': {
        const rx = num();
        const ry = num();
        const rot = num();
        if (rot !== 0) throw new Error('rotação de eixo inesperada');
        const large = num() === 1;
        const sweep = num() === 1;
        const to = pt();
        segs.push({ c: 'A', from: cur, rx, ry, large, sweep, to });
        cur = to;
        break;
      }
      case 'Z':
        segs.push({ c: 'Z', from: cur, to: start });
        cur = start;
        break;
      default:
        throw new Error(`comando inesperado "${c}" em "${d}"`);
    }
  }
  return segs;
}

export interface SvgArcCenter {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Ângulo paramétrico inicial e varredura (rad), já com os sinalizadores aplicados. */
  theta1: number;
  dtheta: number;
}

function vecAngle(ux: number, uy: number, vx: number, vy: number): number {
  const sign = ux * vy - uy * vx < 0 ? -1 : 1;
  const dot = ux * vx + uy * vy;
  const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  return sign * Math.acos(Math.max(-1, Math.min(1, dot / len)));
}

/** SVG 1.1 F.6.5 (φ = 0): centro e ângulos de um arco dado por extremos. */
export function svgArcCenter(seg: Extract<SvgSeg, { c: 'A' }>): SvgArcCenter {
  const [x1, y1] = seg.from;
  const [x2, y2] = seg.to;
  let rx = Math.abs(seg.rx);
  let ry = Math.abs(seg.ry);
  const xp = (x1 - x2) / 2;
  const yp = (y1 - y2) / 2;
  const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const sign = seg.large !== seg.sweep ? 1 : -1;
  const coef = den === 0 ? 0 : sign * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * yp) / ry;
  const cyp = (-coef * ry * xp) / rx;
  const cx = cxp + (x1 + x2) / 2;
  const cy = cyp + (y1 + y2) / 2;
  const theta1 = vecAngle(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dtheta = vecAngle((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!seg.sweep && dtheta > 0) dtheta -= 2 * Math.PI;
  if (seg.sweep && dtheta < 0) dtheta += 2 * Math.PI;
  return { cx, cy, rx, ry, theta1, dtheta };
}

/** `n + 1` pontos ao longo de um segmento (inclui os extremos). `M` devolve só o ponto. */
export function sampleSeg(seg: SvgSeg, n = 16): Pt[] {
  const out: Pt[] = [];
  if (seg.c === 'M') return [seg.to];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    switch (seg.c) {
      case 'L':
      case 'Z':
        out.push([seg.from[0] + (seg.to[0] - seg.from[0]) * t, seg.from[1] + (seg.to[1] - seg.from[1]) * t]);
        break;
      case 'C': {
        const u = 1 - t;
        const f = (a: number, b: number, c: number, d: number): number =>
          u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
        out.push([f(seg.from[0], seg.c1[0], seg.c2[0], seg.to[0]), f(seg.from[1], seg.c1[1], seg.c2[1], seg.to[1])]);
        break;
      }
      case 'Q': {
        const u = 1 - t;
        const f = (a: number, b: number, c: number): number => u * u * a + 2 * u * t * b + t * t * c;
        out.push([f(seg.from[0], seg.c1[0], seg.to[0]), f(seg.from[1], seg.c1[1], seg.to[1])]);
        break;
      }
      case 'A': {
        if (seg.rx === 0 || seg.ry === 0) {
          out.push([seg.from[0] + (seg.to[0] - seg.from[0]) * t, seg.from[1] + (seg.to[1] - seg.from[1]) * t]);
          break;
        }
        const a = svgArcCenter(seg);
        const th = a.theta1 + a.dtheta * t;
        out.push([a.cx + a.rx * Math.cos(th), a.cy + a.ry * Math.sin(th)]);
        break;
      }
    }
  }
  return out;
}

/** Todos os números do `d`, exceto os sinalizadores e a rotação dos arcos. */
export function pathNumbers(d: string): number[] {
  const out: number[] = [];
  for (const s of parsePath(d)) {
    switch (s.c) {
      case 'M':
      case 'L':
        out.push(...s.to);
        break;
      case 'C':
        out.push(...s.c1, ...s.c2, ...s.to);
        break;
      case 'Q':
        out.push(...s.c1, ...s.to);
        break;
      case 'A':
        out.push(s.rx, s.ry, ...s.to);
        break;
      case 'Z':
        break;
    }
  }
  return out;
}

/** Elipse de referência: centro e semi-eixos. */
export interface Ellipse {
  cx: number;
  cy: number;
  a: number;
  b: number;
}

/** Ponto no ângulo VISUAL `deg` (direção a partir do centro) — forma polar da elipse. */
export function ellipsePointVisual(e: Ellipse, deg: number): Pt {
  const th = (deg * Math.PI) / 180;
  const c = Math.cos(th);
  const s = Math.sin(th);
  const r = (e.a * e.b) / Math.sqrt((e.b * c) ** 2 + (e.a * s) ** 2);
  return [e.cx + r * c, e.cy + r * s];
}

/** Ponto no ângulo PARAMÉTRICO `deg`. */
export function ellipsePointParam(e: Ellipse, deg: number): Pt {
  const th = (deg * Math.PI) / 180;
  return [e.cx + e.a * Math.cos(th), e.cy + e.b * Math.sin(th)];
}

/**
 * Limite SUPERIOR da distância de um ponto à elipse (comprimento): o ponto é
 * `C + ρ·(a·cos t, b·sin t)`; andar na direção radial até `ρ = 1` custa `|ρ − 1|·|(a cos t, b sin t)|`.
 */
export function ellipseResidual(e: Ellipse, p: Pt): number {
  const dx = (p[0] - e.cx) / e.a;
  const dy = (p[1] - e.cy) / e.b;
  const rho = Math.hypot(dx, dy);
  if (rho === 0) return Math.min(e.a, e.b);
  return Math.abs(rho - 1) * Math.hypot((dx / rho) * e.a, (dy / rho) * e.b);
}
