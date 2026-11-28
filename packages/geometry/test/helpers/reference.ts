/**
 * AVALIAÇÃO DE REFERÊNCIA dos 25 presets usados nos jogos (`GAME_PRESETS`), escrita à mão a
 * partir das fórmulas do `presetShapeDefinitions.xml` (ECMA-376), em forma fechada — sem passar
 * pelo motor de fórmulas nem pela conversão de arcos do pacote.
 *
 * Cada referência devolve, por subcaminho, a sequência de pontos-âncora do `d` esperado
 * (`M`, `L`, cada pedaço de arco de no máximo 90° com a elipse em que ele está, `Z`) e o
 * retângulo de texto. Arcos: pontos pela forma POLAR da elipse no ângulo visual
 * (`ellipsePointVisual`), divididos nos eixos (múltiplos de 90°) — uma formulação diferente da
 * paramétrica usada em `src/path.ts`.
 */
import type { PathFillMode } from '../../src/index.ts';
import { ellipsePointParam, ellipsePointVisual, type Ellipse, type Pt } from './svg.ts';

export type RefCmd =
  | readonly ['M', number, number]
  | readonly ['L', number, number]
  | readonly ['A', number, number, Ellipse]
  | readonly ['Z'];

export interface RefPath {
  fill: PathFillMode;
  stroke: boolean;
  cmds: RefCmd[];
}

export interface RefGeometry {
  paths: RefPath[];
  textRect: { x: number; y: number; w: number; h: number };
}

export type Adjust = Readonly<Record<string, number>>;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const rad = (deg: number): number => (deg * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;

/** Construtor de caminho de referência. */
class PathRef {
  readonly cmds: RefCmd[] = [];
  readonly fill: PathFillMode;
  readonly stroke: boolean;
  constructor(fill: PathFillMode = 'norm', stroke = true) {
    this.fill = fill;
    this.stroke = stroke;
  }
  M(x: number, y: number): this {
    this.cmds.push(['M', x, y]);
    return this;
  }
  L(x: number, y: number): this {
    this.cmds.push(['L', x, y]);
    return this;
  }
  Z(): this {
    this.cmds.push(['Z']);
    return this;
  }
  /**
   * Arco da elipse `e` do ângulo VISUAL `from` ao `to` (graus; `to < from` = anti-horário),
   * com uma âncora em cada eixo cruzado e no fim. `end` substitui o ponto final (para
   * conferir contra um ponto calculado de outro jeito). Raios nulos = nada (o arco não anda).
   */
  arc(e: Ellipse, from: number, to: number, end?: Pt): this {
    if (e.a === 0 && e.b === 0) return this;
    const eps = 1e-9;
    if (to > from) {
      for (let k = Math.floor(from / 90) + 1; k * 90 < to - eps; k++) {
        if (k * 90 > from + eps) this.cmds.push(['A', ...ellipsePointVisual(e, k * 90), e]);
      }
    } else if (to < from) {
      for (let k = Math.ceil(from / 90) - 1; k * 90 > to + eps; k--) {
        if (k * 90 < from - eps) this.cmds.push(['A', ...ellipsePointVisual(e, k * 90), e]);
      }
    }
    const p = end ?? ellipsePointVisual(e, to);
    this.cmds.push(['A', p[0], p[1], e]);
    return this;
  }
  /** Arco de CÍRCULO de raio `r` centrado em (`cx`, `cy`). */
  circle(cx: number, cy: number, r: number, from: number, to: number): this {
    return this.arc({ cx, cy, a: r, b: r }, from, to);
  }
  done(): RefPath {
    return { fill: this.fill, stroke: this.stroke, cmds: this.cmds };
  }
}

const box = (x: number, y: number, r: number, b: number): RefGeometry['textRect'] => ({
  x: Math.min(x, r),
  y: Math.min(y, b),
  w: Math.abs(r - x),
  h: Math.abs(b - y),
});

/** Elipse inscrita na caixa: contorno (4 quadrantes a partir da esquerda) e retângulo de texto. */
function inscribedEllipse(w: number, h: number): { path: PathRef; rect: RefGeometry['textRect'] } {
  const e = { cx: w / 2, cy: h / 2, a: w / 2, b: h / 2 };
  const path = new PathRef()
    .M(0, h / 2)
    .arc(e, 180, 270)
    .arc(e, 270, 360)
    .arc(e, 0, 90)
    .arc(e, 90, 180)
    .Z();
  const idx = (w / 2) * Math.cos(rad(45));
  const idy = (h / 2) * Math.sin(rad(45));
  return { path, rect: box(w / 2 - idx, h / 2 - idy, w / 2 + idx, h / 2 + idy) };
}

/** Uma referência por preset dos jogos. `adj` = ajustes do objeto (ausente = padrão). */
export const REFERENCES: Readonly<Record<string, (w: number, h: number, adj?: Adjust) => RefGeometry>> = {
  rect(w, h) {
    return { paths: [new PathRef().M(0, 0).L(w, 0).L(w, h).L(0, h).Z().done()], textRect: box(0, 0, w, h) };
  },

  roundRect(w, h, adj = {}) {
    const r = (Math.min(w, h) * clamp(adj['adj'] ?? 16667, 0, 50000)) / 100000;
    const p = new PathRef()
      .M(0, r)
      .circle(r, r, r, 180, 270)
      .L(w - r, 0)
      .circle(w - r, r, r, 270, 360)
      .L(w, h - r)
      .circle(w - r, h - r, r, 0, 90)
      .L(r, h)
      .circle(r, h - r, r, 90, 180)
      .Z();
    const il = r * 0.29289;
    return { paths: [p.done()], textRect: box(il, il, w - il, h - il) };
  },

  triangle(w, h, adj = {}) {
    const a = clamp(adj['adj'] ?? 50000, 0, 100000);
    const apex = (w * a) / 100000;
    const x1 = apex / 2;
    return { paths: [new PathRef().M(0, h).L(apex, 0).L(w, h).Z().done()], textRect: box(x1, h / 2, x1 + w / 2, h) };
  },

  notchedRightArrow(w, h, adj = {}) {
    const ss = Math.min(w, h);
    const a1 = clamp(adj['adj1'] ?? 50000, 0, 100000);
    const a2 = clamp(adj['adj2'] ?? 50000, 0, (100000 * w) / ss);
    const head = (ss * a2) / 100000; // comprimento da ponta
    const x2 = w - head;
    const half = (h * a1) / 200000; // meia espessura da haste
    const y1 = h / 2 - half;
    const y2 = h / 2 + half;
    const notch = (half * head) / (h / 2); // entalhe semelhante à ponta
    const p = new PathRef()
      .M(0, y1)
      .L(x2, y1)
      .L(x2, 0)
      .L(w, h / 2)
      .L(x2, h)
      .L(x2, y2)
      .L(0, y2)
      .L(notch, h / 2)
      .Z();
    return { paths: [p.done()], textRect: box(notch, y1, w - notch, y2) };
  },

  round2SameRect(w, h, adj = {}) {
    const ss = Math.min(w, h);
    const rt = (ss * clamp(adj['adj1'] ?? 16667, 0, 50000)) / 100000; // cantos de cima
    const rb = (ss * clamp(adj['adj2'] ?? 0, 0, 50000)) / 100000; // cantos de baixo
    const p = new PathRef()
      .M(rt, 0)
      .L(w - rt, 0)
      .circle(w - rt, rt, rt, 270, 360)
      .L(w, h - rb)
      .circle(w - rb, h - rb, rb, 0, 90)
      .L(rb, h)
      .circle(rb, h - rb, rb, 90, 180)
      .L(0, rt)
      .circle(rt, rt, rt, 180, 270)
      .Z();
    const tdx = rt * 0.29289;
    const bdx = rb * 0.29289;
    const il = rt - rb > 0 ? tdx : bdx;
    return { paths: [p.done()], textRect: box(il, tdx, w - il, h - bdx) };
  },

  ellipse(w, h) {
    const { path, rect } = inscribedEllipse(w, h);
    return { paths: [path.done()], textRect: rect };
  },

  rightArrow(w, h, adj = {}) {
    const ss = Math.min(w, h);
    const a1 = clamp(adj['adj1'] ?? 50000, 0, 100000);
    const a2 = clamp(adj['adj2'] ?? 50000, 0, (100000 * w) / ss);
    const x1 = w - (ss * a2) / 100000;
    const half = (h * a1) / 200000;
    const y1 = h / 2 - half;
    const y2 = h / 2 + half;
    // Borda direita do texto: onde a haste encontra a diagonal da ponta.
    const x2 = x1 + (y1 * (w - x1)) / (h / 2);
    const p = new PathRef()
      .M(0, y1)
      .L(x1, y1)
      .L(x1, 0)
      .L(w, h / 2)
      .L(x1, h)
      .L(x1, y2)
      .L(0, y2)
      .Z();
    return { paths: [p.done()], textRect: box(0, y1, x2, y2) };
  },

  pentagon(w, h) {
    // Pentágono regular esticado: raio horizontal (w/2)·1,05146, vertical (h/2)·1,10557,
    // centro vertical deslocado para o pé tocar o fundo.
    const rx = (w / 2) * 1.05146;
    const ry = (h / 2) * 1.10557;
    const cy = (h / 2) * 1.10557;
    const xOuter = rx * Math.cos(rad(18));
    const xInner = rx * Math.cos(rad(54));
    const yOuter = cy - ry * Math.sin(rad(18));
    const yFoot = cy + ry * Math.sin(rad(54));
    const p = new PathRef()
      .M(w / 2 - xOuter, yOuter)
      .L(w / 2, 0)
      .L(w / 2 + xOuter, yOuter)
      .L(w / 2 + xInner, yFoot)
      .L(w / 2 - xInner, yFoot)
      .Z();
    const it = (yOuter * xInner) / xOuter;
    return { paths: [p.done()], textRect: box(w / 2 - xInner, it, w / 2 + xInner, yFoot) };
  },

  chevron(w, h, adj = {}) {
    const ss = Math.min(w, h);
    const x1 = (ss * clamp(adj['adj'] ?? 50000, 0, (100000 * w) / ss)) / 100000;
    const x2 = w - x1;
    const p = new PathRef()
      .M(0, 0)
      .L(x2, 0)
      .L(w, h / 2)
      .L(x2, h)
      .L(0, h)
      .L(x1, h / 2)
      .Z();
    const wide = x2 - x1 > 0;
    return { paths: [p.done()], textRect: box(wide ? x1 : 0, 0, wide ? x2 : w, h) };
  },

  trapezoid(w, h, adj = {}) {
    const ss = Math.min(w, h);
    const maxAdj = (50000 * w) / ss;
    const a = clamp(adj['adj'] ?? 25000, 0, maxAdj);
    const x2 = (ss * a) / 100000;
    const p = new PathRef()
      .M(0, h)
      .L(x2, 0)
      .L(w - x2, 0)
      .L(w, h)
      .Z();
    const il = ((w / 3) * a) / maxAdj;
    const it = ((h / 3) * a) / maxAdj;
    return { paths: [p.done()], textRect: box(il, it, w - il, h) };
  },

  foldedCorner(w, h, adj = {}) {
    const fold = (Math.min(w, h) * clamp(adj['adj'] ?? 16667, 0, 50000)) / 100000;
    const lip = fold / 5;
    const x1 = w - fold;
    const y2 = h - fold;
    const body = new PathRef('norm', false).M(0, 0).L(w, 0).L(w, y2).L(x1, h).L(0, h).Z();
    const flap = new PathRef('darkenLess', false)
      .M(x1, h)
      .L(x1 + lip, y2 + lip)
      .L(w, y2)
      .Z();
    const outline = new PathRef('none', true)
      .M(x1, h)
      .L(x1 + lip, y2 + lip)
      .L(w, y2)
      .L(x1, h)
      .L(0, h)
      .L(0, 0)
      .L(w, 0)
      .L(w, y2);
    return { paths: [body.done(), flap.done(), outline.done()], textRect: box(0, 0, w, y2) };
  },

  line(w, h) {
    return { paths: [new PathRef().M(0, 0).L(w, h).done()], textRect: box(0, 0, w, h) };
  },

  wedgeRoundRectCallout(w, h, adj = {}) {
    const dxPos = (w * (adj['adj1'] ?? -20833)) / 100000;
    const dyPos = (h * (adj['adj2'] ?? 62500)) / 100000;
    const tip: Pt = [w / 2 + dxPos, h / 2 + dyPos];
    const r = (Math.min(w, h) * (adj['adj3'] ?? 16667)) / 100000;
    // Base da cauda: 2/12–5/12 ou 7/12–10/12 do lado, conforme o lado da ponta.
    const xa = (w * (dxPos > 0 ? 7 : 2)) / 12;
    const xb = (w * (dxPos > 0 ? 10 : 5)) / 12;
    const ya = (h * (dyPos > 0 ? 7 : 2)) / 12;
    const yb = (h * (dyPos > 0 ? 10 : 5)) / 12;
    // A cauda sai pelo lado em cuja direção a ponta mais avança (comparando na proporção da caixa).
    const vertical = Math.abs(dyPos) - Math.abs((dxPos * h) / w) > 0;
    const top: Pt = vertical && dyPos <= 0 ? tip : [xa, 0];
    const bottom: Pt = vertical && dyPos > 0 ? tip : [xa, h];
    const left: Pt = !vertical && dxPos <= 0 ? tip : [0, ya];
    const right: Pt = !vertical && dxPos > 0 ? tip : [w, ya];
    const p = new PathRef()
      .M(0, r)
      .circle(r, r, r, 180, 270)
      .L(xa, 0)
      .L(...top)
      .L(xb, 0)
      .L(w - r, 0)
      .circle(w - r, r, r, 270, 360)
      .L(w, ya)
      .L(...right)
      .L(w, yb)
      .L(w, h - r)
      .circle(w - r, h - r, r, 0, 90)
      .L(xb, h)
      .L(...bottom)
      .L(xa, h)
      .L(r, h)
      .circle(r, h - r, r, 90, 180)
      .L(0, yb)
      .L(...left)
      .L(0, ya)
      .Z();
    const il = r * 0.29289;
    return { paths: [p.done()], textRect: box(il, il, w - il, h - il) };
  },

  cube(w, h, adj = {}) {
    const d = (Math.min(w, h) * clamp(adj['adj'] ?? 25000, 0, 100000)) / 100000; // profundidade
    const xf = w - d; // borda direita da face da frente
    const yb = h - d; // fundo da face lateral
    const front = new PathRef('norm', false).M(0, d).L(xf, d).L(xf, h).L(0, h).Z();
    const side = new PathRef('darkenLess', false).M(xf, d).L(w, 0).L(w, yb).L(xf, h).Z();
    const topFace = new PathRef('lightenLess', false).M(0, d).L(d, 0).L(w, 0).L(xf, d).Z();
    const outline = new PathRef('none', true)
      .M(0, d)
      .L(d, 0)
      .L(w, 0)
      .L(w, yb)
      .L(xf, h)
      .L(0, h)
      .Z()
      .M(0, d)
      .L(xf, d)
      .L(w, 0)
      .M(xf, d)
      .L(xf, h);
    return { paths: [front.done(), side.done(), topFace.done(), outline.done()], textRect: box(0, d, xf, h) };
  },

  mathMultiply(w, h, adj = {}) {
    // Um "X" de duas barras de espessura `th` ao longo das diagonais, encurtadas nas pontas.
    const th = (Math.min(w, h) * clamp(adj['adj1'] ?? 23520, 0, 51965)) / 100000;
    const alpha = Math.atan2(h, w);
    const sa = Math.sin(alpha);
    const ca = Math.cos(alpha);
    const diag = Math.hypot(w, h);
    const lM = diag - (diag * 51965) / 100000;
    const xM = (ca * lM) / 2; // centro da ponta superior esquerda da barra
    const yM = (sa * lM) / 2;
    const A: Pt = [xM - (sa * th) / 2, yM + (ca * th) / 2];
    const B: Pt = [xM + (sa * th) / 2, yM - (ca * th) / 2];
    const yC = (w / 2 - B[0]) * Math.tan(alpha) + B[1]; // cruzamento no eixo vertical
    const xFE = (h / 2 - A[1]) / Math.tan(alpha); // cruzamento no eixo horizontal
    const p = new PathRef()
      .M(A[0], A[1])
      .L(B[0], B[1])
      .L(w / 2, yC)
      .L(w - B[0], B[1])
      .L(w - A[0], A[1])
      .L(w - A[0] - xFE, h / 2)
      .L(w - A[0], h - A[1])
      .L(w - B[0], h - B[1])
      .L(w / 2, h - yC)
      .L(B[0], h - B[1])
      .L(A[0], h - A[1])
      .L(A[0] + xFE, h / 2)
      .Z();
    return { paths: [p.done()], textRect: box(A[0], B[1], w - A[0], h - B[1]) };
  },

  snip2SameRect(w, h, adj = {}) {
    const ss = Math.min(w, h);
    const t = (ss * clamp(adj['adj1'] ?? 16667, 0, 50000)) / 100000; // recorte de cima
    const b = (ss * clamp(adj['adj2'] ?? 0, 0, 50000)) / 100000; // recorte de baixo
    const p = new PathRef()
      .M(t, 0)
      .L(w - t, 0)
      .L(w, t)
      .L(w, h - b)
      .L(w - b, h)
      .L(b, h)
      .L(0, h - b)
      .L(0, t)
      .Z();
    const il = (t - b > 0 ? t : b) / 2;
    return { paths: [p.done()], textRect: box(il, t / 2, w - il, (h - b + h) / 2) };
  },

  plus(w, h, adj = {}) {
    const k = (Math.min(w, h) * clamp(adj['adj'] ?? 25000, 0, 50000)) / 100000;
    const p = new PathRef()
      .M(0, k)
      .L(k, k)
      .L(k, 0)
      .L(w - k, 0)
      .L(w - k, k)
      .L(w, k)
      .L(w, h - k)
      .L(w - k, h - k)
      .L(w - k, h)
      .L(k, h)
      .L(k, h - k)
      .L(0, h - k)
      .Z();
    const wide = w - h > 0;
    return { paths: [p.done()], textRect: wide ? box(0, k, w, h - k) : box(k, 0, w - k, h) };
  },

  verticalScroll(w, h, adj = {}) {
    const ch = (Math.min(w, h) * clamp(adj['adj'] ?? 12500, 0, 25000)) / 100000;
    const c2 = ch / 2;
    const c4 = ch / 4;
    const x3 = ch + c2;
    const x4 = 2 * ch;
    const x6 = w - ch;
    const x7 = w - c2;
    const y3 = h - ch;
    const y4 = h - c2;
    const body = new PathRef('norm', false)
      .M(c2, h)
      .circle(c2, y4, c2, 90, 0)
      .L(c2, y4)
      .circle(c2, y4 - c4, c4, 90, -90)
      .L(ch, y3)
      .L(ch, c2)
      .circle(x3, c2, c2, 180, 270)
      .L(x7, 0)
      .circle(x7, c2, c2, 270, 450)
      .L(x6, ch)
      .L(x6, y4)
      .circle(x6 - c2, y4, c2, 0, 90)
      .Z()
      .M(x4, c2)
      .circle(x3, c2, c2, 0, 90)
      .circle(x3, ch - c4, c4, 90, 270)
      .Z();
    const shade = new PathRef('darkenLess', false)
      .M(x4, c2)
      .circle(x3, c2, c2, 0, 90)
      .circle(x3, ch - c4, c4, 90, 270)
      .Z()
      .M(ch, y4)
      .circle(c2, y4, c2, 0, 270)
      .circle(c2, y3 + c4, c4, 270, 450)
      .Z();
    const outline = new PathRef('none', true)
      .M(ch, y3)
      .L(ch, c2)
      .circle(x3, c2, c2, 180, 270)
      .L(x7, 0)
      .circle(x7, c2, c2, 270, 450)
      .L(x6, ch)
      .L(x6, y4)
      .circle(x6 - c2, y4, c2, 0, 90)
      .L(c2, h)
      .circle(c2, y4, c2, 90, 270)
      .Z()
      .M(x3, 0)
      .circle(x3, c2, c2, 270, 450)
      .circle(x3, ch - c4, c4, 90, 270)
      .L(x4, c2)
      .M(x6, ch)
      .L(x3, ch)
      .M(c2, y3)
      .circle(c2, y3 + c4, c4, 270, 450)
      .L(ch, y4)
      .M(c2, h)
      .circle(c2, y4, c2, 90, 0)
      .L(ch, y3);
    return { paths: [body.done(), shade.done(), outline.done()], textRect: box(ch, ch, x6, y4) };
  },

  horizontalScroll(w, h, adj = {}) {
    const ch = (Math.min(w, h) * clamp(adj['adj'] ?? 12500, 0, 25000)) / 100000;
    const c2 = ch / 2;
    const c4 = ch / 4;
    const y3 = ch + c2;
    const y4 = 2 * ch;
    const y6 = h - ch;
    const y7 = h - c2;
    const y5 = y6 - c2;
    const x3 = w - ch;
    const x4 = w - c2;
    const body = new PathRef('norm', false)
      .M(w, c2)
      .circle(x4, c2, c2, 0, 90)
      .L(x4, c2)
      .circle(x4 - c4, c2, c4, 0, 180)
      .L(x3, ch)
      .L(c2, ch)
      .circle(c2, y3, c2, 270, 180)
      .L(0, y7)
      .circle(c2, y7, c2, 180, 0)
      .L(ch, y6)
      .L(x4, y6)
      .circle(x4, y5, c2, 90, 0)
      .Z()
      .M(c2, y4)
      .circle(c2, y3, c2, 90, 0)
      .circle(ch - c4, y3, c4, 0, -180)
      .Z();
    const shade = new PathRef('darkenLess', false)
      .M(c2, y4)
      .circle(c2, y3, c2, 90, 0)
      .circle(ch - c4, y3, c4, 0, -180)
      .Z()
      .M(x4, ch)
      .circle(x4, c2, c2, 90, -180)
      .circle(x3 + c4, c2, c4, 180, 0)
      .Z();
    const outline = new PathRef('none', true)
      .M(0, y3)
      .circle(c2, y3, c2, 180, 270)
      .L(x3, ch)
      .L(x3, c2)
      .circle(x4, c2, c2, 180, 360)
      .L(w, y5)
      .circle(x4, y5, c2, 0, 90)
      .L(ch, y6)
      .L(ch, y7)
      .circle(c2, y7, c2, 0, 180)
      .Z()
      .M(x3, ch)
      .L(x4, ch)
      .circle(x4, c2, c2, 90, 0)
      .M(x4, ch)
      .L(x4, c2)
      .circle(x4 - c4, c2, c4, 0, 180)
      .M(c2, y4)
      .L(c2, y3)
      .circle(c2 + c4, y3, c4, 180, 360)
      .circle(c2, y3, c2, 0, 180)
      .M(ch, y3)
      .L(ch, y6);
    return { paths: [body.done(), shade.done(), outline.done()], textRect: box(ch, ch, x4, y6) };
  },

  wedgeEllipseCallout(w, h, adj = {}) {
    const e = { cx: w / 2, cy: h / 2, a: w / 2, b: h / 2 };
    const dxPos = (w * (adj['adj1'] ?? -20833)) / 100000;
    const dyPos = (h * (adj['adj2'] ?? 62500)) / 100000;
    // Direção da ponta em ângulo PARAMÉTRICO; a base da cauda fica ±11° em volta dela.
    const pang = deg(Math.atan2(dyPos * w, dxPos * h));
    const p1 = ellipsePointParam(e, pang + 11);
    const p2 = ellipsePointParam(e, pang - 11);
    // O arco vai de p1 até p2 no sentido horário, pelo lado longe da ponta (ângulos visuais).
    const v1 = deg(Math.atan2(p1[1] - e.cy, p1[0] - e.cx));
    let v2 = deg(Math.atan2(p2[1] - e.cy, p2[0] - e.cx));
    while (v2 <= v1) v2 += 360;
    const p = new PathRef()
      .M(w / 2 + dxPos, h / 2 + dyPos)
      .L(...p1)
      .arc(e, v1, v2, p2)
      .Z();
    return { paths: [p.done()], textRect: inscribedEllipse(w, h).rect };
  },

  noSmoking(w, h, adj = {}) {
    const dr = (Math.min(w, h) * clamp(adj['adj'] ?? 18750, 0, 50000)) / 100000; // espessura do anel
    const outer = inscribedEllipse(w, h);
    const inner = { cx: w / 2, cy: h / 2, a: w / 2 - dr, b: h / 2 - dr };
    // Barra na diagonal (ângulo visual da diagonal da caixa), de espessura `dr`: cada metade do
    // furo é um arco da elipse interna de 180° − 2·dang, começando dang antes da diagonal.
    const diagonal = deg(Math.atan2(h, w));
    // Raio polar da elipse interna na diagonal: a·b / √((b·cos θ)² + (a·sin θ)²).
    const th = rad(diagonal);
    const polar = (inner.a * inner.b) / Math.hypot(inner.b * Math.cos(th), inner.a * Math.sin(th));
    const dang = deg(Math.atan2(dr / 2, polar));
    const st1 = diagonal - dang;
    const sw = -180 + 2 * dang;
    const st2 = st1 - 180;
    const p = outer.path
      .M(...ellipsePointVisual(inner, st1))
      .arc(inner, st1, st1 + sw)
      .Z()
      .M(...ellipsePointVisual(inner, st2))
      .arc(inner, st2, st2 + sw)
      .Z();
    return { paths: [p.done()], textRect: outer.rect };
  },

  mathPlus(w, h, adj = {}) {
    const half = (Math.min(w, h) * clamp(adj['adj1'] ?? 23520, 0, 73490)) / 200000; // meia espessura
    const hx = (w * 73490) / 200000; // meio comprimento horizontal
    const hy = (h * 73490) / 200000;
    const [cx, cy] = [w / 2, h / 2];
    const p = new PathRef()
      .M(cx - hx, cy - half)
      .L(cx - half, cy - half)
      .L(cx - half, cy - hy)
      .L(cx + half, cy - hy)
      .L(cx + half, cy - half)
      .L(cx + hx, cy - half)
      .L(cx + hx, cy + half)
      .L(cx + half, cy + half)
      .L(cx + half, cy + hy)
      .L(cx - half, cy + hy)
      .L(cx - half, cy + half)
      .L(cx - hx, cy + half)
      .Z();
    return { paths: [p.done()], textRect: box(cx - hx, cy - half, cx + hx, cy + half) };
  },

  donut(w, h, adj = {}) {
    const dr = (Math.min(w, h) * clamp(adj['adj'] ?? 25000, 0, 50000)) / 100000;
    const outer = inscribedEllipse(w, h);
    const inner = { cx: w / 2, cy: h / 2, a: w / 2 - dr, b: h / 2 - dr };
    const p = outer.path
      .M(dr, h / 2)
      .arc(inner, 180, 90)
      .arc(inner, 90, 0)
      .arc(inner, 0, -90)
      .arc(inner, 270, 180)
      .Z();
    return { paths: [p.done()], textRect: outer.rect };
  },

  bentConnector2(w, h) {
    return { paths: [new PathRef('none', true).M(0, 0).L(w, 0).L(w, h).done()], textRect: box(0, 0, w, h) };
  },

  parallelogram(w, h, adj = {}) {
    const ss = Math.min(w, h);
    const maxAdj = (100000 * w) / ss;
    const a = clamp(adj['adj'] ?? 25000, 0, maxAdj);
    const slant = (ss * a) / 100000;
    const p = new PathRef()
      .M(0, h)
      .L(slant, 0)
      .L(w, 0)
      .L(w - slant, h)
      .Z();
    const q2 = (1 + (5 * a) / maxAdj) / 12;
    return { paths: [p.done()], textRect: box(q2 * w, q2 * h, w - q2 * w, h - q2 * h) };
  },
};
