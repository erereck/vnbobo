/**
 * Imagens SINTÉTICAS com a máscara verdadeira para medir o Remover Plano de Fundo (M1 — PLANO_F7, critério (a)).
 * Nada de imagem dos jogos: tudo gerado aqui, com semente (mesmas imagens em toda rodada).
 *
 * Cada imagem = fundo (liso, gradiente, ruído, gradiente + ruído) + formas desenhadas com ANTIALIAS por
 * superamostragem 4×4 (a cobertura de cada pixel é a máscara verdadeira, 0..1) e, em algumas, borda borrada
 * (desfoque de 1 px, "borda suavizada"). Mistura no espaço do sRGB (como um desenho de verdade é rasterizado).
 */
import { MARK_KEEP, type Stroke } from '../src/image-tools/marks.ts';

export type Rgb = readonly [number, number, number];

/** Gerador com semente (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(r: () => number): number {
  const u = Math.max(1e-9, r());
  const v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Dentro da forma? (x, y em pixels, contínuo). */
type Inside = (x: number, y: number) => boolean;

export interface Shape {
  inside: Inside;
  /** Cor da forma no ponto (pode variar: textura/gradiente). */
  color: (x: number, y: number) => Rgb;
}

export interface Background {
  kind: 'flat' | 'gradient' | 'noise' | 'gradient-noise';
  a: Rgb;
  b?: Rgb;
  /** Ruído (desvio padrão por canal, 0..255). */
  noise?: number;
  /** Direção do gradiente (graus). */
  angle?: number;
}

export interface SynthSpec {
  name: string;
  w: number;
  h: number;
  bg: Background;
  shapes: Shape[];
  /** Desfoque de 1 px na borda (raio da caixa). */
  blur?: boolean;
  seed?: number;
}

export interface SynthImage {
  name: string;
  w: number;
  h: number;
  rgba: Uint8ClampedArray;
  /** Cobertura verdadeira (0..1) por pixel: a máscara verdadeira. */
  cover: Float32Array;
}

const SS = 4;

export function render(spec: SynthSpec): SynthImage {
  const { w, h } = spec;
  const r = rng(spec.seed ?? 1);
  const n = w * h;
  const cover = new Float32Array(n);
  const fgCol = new Float32Array(n * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let c = 0;
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          // a forma de CIMA vence (a última da lista)
          for (let k = spec.shapes.length - 1; k >= 0; k--) {
            const s = spec.shapes[k] as Shape;
            if (!s.inside(px, py)) continue;
            const col = s.color(px, py);
            s0 += col[0];
            s1 += col[1];
            s2 += col[2];
            c++;
            break;
          }
        }
      }
      const p = y * w + x;
      cover[p] = c / (SS * SS);
      if (c) {
        fgCol[p * 3] = s0 / c;
        fgCol[p * 3 + 1] = s1 / c;
        fgCol[p * 3 + 2] = s2 / c;
      }
    }
  }
  let cov = cover;
  if (spec.blur) {
    // borda borrada: a cobertura passa por uma caixa 3×3 (a cor da forma fica)
    cov = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        let c = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            s += cover[yy * w + xx] as number;
            c++;
          }
        }
        cov[y * w + x] = s / c;
      }
    }
    // cor da forma onde a cobertura cresceu pelo desfoque: a do vizinho com forma
    for (let p = 0; p < n; p++) {
      if ((cover[p] as number) > 0 || (cov[p] as number) === 0) continue;
      const x = p % w;
      const y = (p - x) / w;
      for (let dy = -1; dy <= 1 && fgCol[p * 3] === 0; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const q = (y + dy) * w + (x + dx);
          if (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h || !(cover[q] as number)) continue;
          fgCol[p * 3] = fgCol[q * 3] as number;
          fgCol[p * 3 + 1] = fgCol[q * 3 + 1] as number;
          fgCol[p * 3 + 2] = fgCol[q * 3 + 2] as number;
          break;
        }
      }
    }
  }
  const rgba = new Uint8ClampedArray(n * 4);
  const bg = spec.bg;
  const ang = ((bg.angle ?? 90) * Math.PI) / 180;
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const span = Math.abs(ux) * w + Math.abs(uy) * h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      let b0 = bg.a[0];
      let b1 = bg.a[1];
      let b2 = bg.a[2];
      if ((bg.kind === 'gradient' || bg.kind === 'gradient-noise') && bg.b) {
        const t0 = ((x - (ux < 0 ? w : 0)) * ux + (y - (uy < 0 ? h : 0)) * uy) / span;
        const t = Math.max(0, Math.min(1, t0));
        b0 += (bg.b[0] - b0) * t;
        b1 += (bg.b[1] - b1) * t;
        b2 += (bg.b[2] - b2) * t;
      }
      if (bg.kind === 'noise' || bg.kind === 'gradient-noise') {
        const s = bg.noise ?? 8;
        b0 += gauss(r) * s;
        b1 += gauss(r) * s;
        b2 += gauss(r) * s;
      }
      const c = cov[p] as number;
      rgba[p * 4] = c * (fgCol[p * 3] as number) + (1 - c) * b0;
      rgba[p * 4 + 1] = c * (fgCol[p * 3 + 1] as number) + (1 - c) * b1;
      rgba[p * 4 + 2] = c * (fgCol[p * 3 + 2] as number) + (1 - c) * b2;
      rgba[p * 4 + 3] = 255;
    }
  }
  return { name: spec.name, w, h, rgba, cover: cov };
}

// ---------------------------------------------------------------------------
// Formas
// ---------------------------------------------------------------------------

const solid = (c: Rgb) => (): Rgb => c;

export function circle(cx: number, cy: number, r: number, color: Rgb | ((x: number, y: number) => Rgb)): Shape {
  return {
    inside: (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r,
    color: typeof color === 'function' ? color : solid(color),
  };
}

export function ring(cx: number, cy: number, r0: number, r1: number, color: Rgb): Shape {
  return {
    inside: (x, y) => {
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      return d <= r1 * r1 && d >= r0 * r0;
    },
    color: solid(color),
  };
}

export function roundRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rad: number,
  color: Rgb | ((x: number, y: number) => Rgb),
  holes: readonly (readonly [number, number, number, number])[] = [],
): Shape {
  return {
    inside: (x, y) => {
      if (x < x0 || x > x1 || y < y0 || y > y1) return false;
      for (const [a, b, c, d] of holes) if (x >= a && x <= c && y >= b && y <= d) return false;
      const cx = Math.max(x0 + rad, Math.min(x1 - rad, x));
      const cy = Math.max(y0 + rad, Math.min(y1 - rad, y));
      return (x - cx) ** 2 + (y - cy) ** 2 <= rad * rad;
    },
    color: typeof color === 'function' ? color : solid(color),
  };
}

export function polygon(pts: readonly (readonly [number, number])[], color: Rgb): Shape {
  return {
    inside: (x, y) => {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i] as readonly [number, number];
        const [xj, yj] = pts[j] as readonly [number, number];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    },
    color: solid(color),
  };
}

export function star(cx: number, cy: number, r0: number, r1: number, k: number, color: Rgb): Shape {
  const pts: [number, number][] = [];
  for (let i = 0; i < 2 * k; i++) {
    const a = (Math.PI * i) / k - Math.PI / 2;
    const r = i % 2 ? r0 : r1;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return polygon(pts, color);
}

/** Cor com textura (listras suaves + variação) — primeiro plano "de verdade", não liso. */
export function textured(a: Rgb, b: Rgb, period = 14): (x: number, y: number) => Rgb {
  return (x, y) => {
    const t = 0.5 + 0.5 * Math.sin((x + y * 0.6) / period);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  };
}

// ---------------------------------------------------------------------------
// As 20 imagens do critério (a)
// ---------------------------------------------------------------------------

const W = 320;
const H = 240;
const WHITE: Rgb = [250, 250, 250];
const SKY: Rgb = [176, 214, 240];
const DARK: Rgb = [40, 44, 60];
const RED: Rgb = [210, 60, 50];
const SKIN: Rgb = [236, 196, 160];
const GREEN: Rgb = [70, 150, 80];

export function syntheticSet(): SynthSpec[] {
  return [
    {
      name: '01 liso, círculo escuro',
      w: W,
      h: H,
      bg: { kind: 'flat', a: WHITE },
      shapes: [circle(160, 120, 70, DARK)],
    },
    {
      name: '02 liso, estrela vermelha',
      w: W,
      h: H,
      bg: { kind: 'flat', a: WHITE },
      shapes: [star(160, 120, 40, 95, 5, RED)],
    },
    {
      name: '03 liso, anel (buraco)',
      w: W,
      h: H,
      bg: { kind: 'flat', a: SKY },
      shapes: [ring(160, 120, 38, 90, RED)],
    },
    {
      name: '04 liso, retângulo com 2 buracos',
      w: W,
      h: H,
      bg: { kind: 'flat', a: WHITE },
      shapes: [
        roundRect(50, 40, 270, 200, 18, GREEN, [
          [80, 70, 140, 130],
          [180, 110, 240, 170],
        ]),
      ],
    },
    {
      name: '05 liso, cor parecida com o fundo',
      w: W,
      h: H,
      bg: { kind: 'flat', a: [200, 200, 205] },
      shapes: [roundRect(70, 50, 250, 190, 30, [170, 176, 196])],
    },
    {
      name: '06 liso, borda borrada',
      w: W,
      h: H,
      bg: { kind: 'flat', a: WHITE },
      blur: true,
      shapes: [circle(150, 120, 80, SKIN), circle(230, 90, 30, DARK)],
    },
    {
      name: '07 gradiente vertical, círculo',
      w: W,
      h: H,
      bg: { kind: 'gradient', a: [120, 170, 230], b: [250, 240, 220], angle: 90 },
      shapes: [circle(160, 130, 75, RED)],
    },
    {
      name: '08 gradiente horizontal, estrela',
      w: W,
      h: H,
      bg: { kind: 'gradient', a: [30, 60, 120], b: [220, 230, 250], angle: 0 },
      shapes: [star(160, 120, 45, 100, 6, [250, 200, 40])],
    },
    {
      name: '09 gradiente diagonal, anel',
      w: W,
      h: H,
      bg: { kind: 'gradient', a: [240, 240, 240], b: [180, 200, 230], angle: 35 },
      shapes: [ring(160, 120, 30, 85, DARK)],
    },
    {
      name: '10 gradiente, forma texturizada',
      w: W,
      h: H,
      bg: { kind: 'gradient', a: [250, 230, 210], b: [200, 220, 250], angle: 90 },
      shapes: [roundRect(60, 40, 260, 210, 40, textured([90, 60, 140], [170, 120, 200]))],
    },
    {
      name: '11 ruído, círculo',
      w: W,
      h: H,
      bg: { kind: 'noise', a: [210, 215, 225], noise: 8 },
      shapes: [circle(160, 120, 75, DARK)],
      seed: 11,
    },
    {
      name: '12 ruído forte, estrela',
      w: W,
      h: H,
      bg: { kind: 'noise', a: [235, 235, 235], noise: 12 },
      shapes: [star(160, 125, 40, 98, 5, RED)],
      seed: 12,
    },
    {
      name: '13 ruído, anel',
      w: W,
      h: H,
      bg: { kind: 'noise', a: SKY, noise: 6 },
      shapes: [ring(160, 120, 35, 88, [240, 140, 40])],
      seed: 13,
    },
    {
      name: '14 ruído, cor parecida',
      w: W,
      h: H,
      bg: { kind: 'noise', a: [190, 200, 210], noise: 4 },
      shapes: [circle(160, 120, 80, [150, 170, 196])],
      seed: 14,
    },
    {
      name: '15 gradiente + ruído, duas formas',
      w: W,
      h: H,
      bg: { kind: 'gradient-noise', a: [230, 230, 250], b: [250, 220, 200], noise: 6, angle: 60 },
      shapes: [circle(100, 120, 60, GREEN), roundRect(180, 60, 290, 190, 12, RED)],
      seed: 15,
    },
    {
      name: '16 liso, personagem cortado na borda de baixo',
      w: W,
      h: H,
      bg: { kind: 'flat', a: WHITE },
      shapes: [roundRect(95, 130, 225, 260, 40, [60, 90, 170]), circle(160, 95, 48, SKIN)],
    },
    {
      name: '17 liso, forma com olhos claros (detalhe da cor do fundo)',
      w: W,
      h: H,
      bg: { kind: 'flat', a: WHITE },
      shapes: [
        circle(160, 120, 85, [230, 150, 90]),
        circle(130, 105, 9, WHITE),
        circle(190, 105, 9, WHITE),
        circle(130, 105, 4, DARK),
        circle(190, 105, 4, DARK),
      ],
    },
    {
      name: '18 liso, barras finas (4 px)',
      w: W,
      h: H,
      bg: { kind: 'flat', a: WHITE },
      shapes: [
        roundRect(40, 60, 280, 64, 0, DARK),
        roundRect(40, 120, 280, 124, 0, DARK),
        roundRect(158, 30, 162, 210, 0, RED),
        circle(160, 180, 30, GREEN),
      ],
    },
    {
      name: '19 ruído + borda borrada, forma texturizada',
      w: W,
      h: H,
      bg: { kind: 'noise', a: [245, 240, 230], noise: 6 },
      blur: true,
      shapes: [
        star(160, 120, 55, 105, 7, [120, 70, 40]),
        circle(160, 120, 40, textured([200, 90, 60], [240, 170, 90])),
      ],
      seed: 19,
    },
    {
      name: '20 gradiente, letra C (vão aberto) e buraco quadrado',
      w: W,
      h: H,
      bg: { kind: 'gradient', a: [255, 250, 235], b: [235, 225, 255], angle: 90 },
      shapes: [
        polygon(
          [
            [100, 40],
            [220, 40],
            [220, 80],
            [140, 80],
            [140, 160],
            [220, 160],
            [220, 200],
            [100, 200],
          ],
          DARK,
        ),
        roundRect(240, 60, 300, 180, 6, RED, [[255, 95, 285, 145]]),
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// Medidas
// ---------------------------------------------------------------------------

export interface Iou {
  /** IoU binário: alfa ≥ 128 contra cobertura ≥ 0,5. */
  binary: number;
  /** IoU "suave": Σ min(α, c) / Σ max(α, c). */
  soft: number;
  /** Pixels errados no binário. */
  errors: number;
}

export function iou(rgba: Uint8Array | Uint8ClampedArray, cover: Float32Array): Iou {
  let inter = 0;
  let union = 0;
  let sMin = 0;
  let sMax = 0;
  let errors = 0;
  for (let p = 0; p < cover.length; p++) {
    const a = (rgba[p * 4 + 3] as number) / 255;
    const c = cover[p] as number;
    const pa = a >= 0.5;
    const pc = c >= 0.5;
    if (pa && pc) inter++;
    if (pa || pc) union++;
    if (pa !== pc) errors++;
    sMin += Math.min(a, c);
    sMax += Math.max(a, c);
  }
  return { binary: union ? inter / union : 1, soft: sMax ? sMin / sMax : 1, errors };
}

/**
 * O "usuário de teste": olha os erros da tentativa atual e põe UMA marca no maior pedaço errado (≥ 20 px) —
 * "remover" onde devia ser fundo, "manter" onde devia ficar —, um traço curto no meio dele com o pincel que cabe.
 * `null` = nenhum pedaço errado grande o bastante para marcar.
 */
export function oracleStroke(rgba: Uint8Array | Uint8ClampedArray, img: SynthImage): Stroke | null {
  const { w, h, cover } = img;
  const n = w * h;
  const err = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const pa = (rgba[p * 4 + 3] as number) >= 128;
    const pc = (cover[p] as number) >= 0.5;
    if (pa !== pc) err[p] = pc ? MARK_KEEP : 2;
  }
  // componentes (vizinhança 8) dos erros do MESMO tipo
  const seen = new Uint8Array(n);
  let best: number[] | null = null;
  let bestKind = 0;
  for (let p0 = 0; p0 < n; p0++) {
    if (!err[p0] || seen[p0]) continue;
    const kind = err[p0] as number;
    const comp = [p0];
    seen[p0] = 1;
    for (let i = 0; i < comp.length; i++) {
      const p = comp[i] as number;
      const x = p % w;
      const y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (seen[q] || err[q] !== kind) continue;
          seen[q] = 1;
          comp.push(q);
        }
      }
    }
    if (!best || comp.length > best.length) {
      best = comp;
      bestKind = kind;
    }
  }
  if (!best || best.length < 20) return null;
  // o ponto mais "de dentro": o que tem mais vizinhos do mesmo erro num raio crescente
  const inComp = new Uint8Array(n);
  for (const p of best) inComp[p] = 1;
  let center = best[0] as number;
  let depth = -1;
  for (const p of best) {
    const x = p % w;
    const y = (p - x) / w;
    let d = 0;
    while (d < 30) {
      const r = d + 1;
      let ok = true;
      for (let k = -r; k <= r && ok; k++) {
        for (const [xx, yy] of [
          [x + k, y - r],
          [x + k, y + r],
          [x - r, y + k],
          [x + r, y + k],
        ] as const) {
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || !inComp[yy * w + xx]) {
            ok = false;
            break;
          }
        }
      }
      if (!ok) break;
      d++;
    }
    if (d > depth) {
      depth = d;
      center = p;
    }
  }
  const cx = (center % w) + 0.5;
  const cy = Math.floor(center / w) + 0.5;
  const radius = Math.max(0.5, Math.min(6, depth));
  return { kind: bestKind === MARK_KEEP ? 'keep' : 'remove', points: [{ x: cx, y: cy }], radius };
}
