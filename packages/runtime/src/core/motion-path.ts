/**
 * Caminhos de movimento (`AnimMotionBehavior.path`) — interno do núcleo (não exportado pelo
 * barril). Sintaxe SVG com M/L/C/Z (também H/V e as minúsculas relativas, por tolerância),
 * coordenadas em FRAÇÕES do slide, relativas à posição original do alvo. O `E` final do
 * PowerPoint já sai no importador; se sobrar, é ignorado. Números com expoente
 * (`1.66667E-6`) são números.
 *
 * O ponto em `u` é tomado por COMPRIMENTO DE ARCO medido em pt do palco (frações × W/H), não
 * em frações: num palco 16:9 a velocidade aparente é a do PowerPoint. Um `M` no meio do
 * caminho abre um subcaminho: o salto até ele não é percorrido nem conta no comprimento.
 */

interface Point {
  x: number;
  y: number;
}

type Segment = { kind: 'line'; p0: Point; p1: Point } | { kind: 'cubic'; p0: Point; c1: Point; c2: Point; p1: Point };

export interface MotionPath {
  readonly segments: readonly Segment[];
  /** Primeiro ponto (u = 0), em frações. */
  readonly start: Point;
}

const TOKEN = /[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
/** Amostras por cúbica para a tabela de comprimento de arco. */
const CUBIC_SAMPLES = 32;

/** Analisa o caminho. Lança `SyntaxError` se estiver malformado. */
export function parseMotionPath(d: string): MotionPath {
  const tokens = d.match(TOKEN) ?? [];
  const segments: Segment[] = [];
  let i = 0;
  let cmd = '';
  let cur: Point = { x: 0, y: 0 };
  let subStart: Point = { x: 0, y: 0 };
  let start: Point | null = null;
  const num = (): number => {
    const t = tokens[i++];
    const n = t === undefined ? Number.NaN : Number(t);
    if (!Number.isFinite(n)) throw new SyntaxError(`caminho de movimento inválido: "${d.slice(0, 60)}"`);
    return n;
  };
  const isNum = (t: string | undefined): boolean => t !== undefined && !/^[A-Za-z]$/.test(t);
  while (i < tokens.length) {
    const t = tokens[i] as string;
    if (/^[A-Za-z]$/.test(t)) {
      cmd = t;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        if (cur.x !== subStart.x || cur.y !== subStart.y) segments.push({ kind: 'line', p0: cur, p1: subStart });
        cur = subStart;
        continue;
      }
      if (cmd === 'E' || cmd === 'e') continue;
    } else if (!cmd) throw new SyntaxError(`caminho de movimento sem comando inicial: "${d.slice(0, 60)}"`);
    if (!isNum(tokens[i])) continue;
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? cur.x : 0;
    const oy = rel ? cur.y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        cur = { x: ox + num(), y: oy + num() };
        subStart = cur;
        start ??= cur;
        cmd = rel ? 'l' : 'L'; // pares seguintes = lineto (SVG)
        break;
      }
      case 'L': {
        const p1 = { x: ox + num(), y: oy + num() };
        start ??= cur;
        segments.push({ kind: 'line', p0: cur, p1 });
        cur = p1;
        break;
      }
      case 'H': {
        const p1 = { x: ox + num(), y: cur.y };
        segments.push({ kind: 'line', p0: cur, p1 });
        cur = p1;
        break;
      }
      case 'V': {
        const p1 = { x: cur.x, y: oy + num() };
        segments.push({ kind: 'line', p0: cur, p1 });
        cur = p1;
        break;
      }
      case 'C': {
        const c1 = { x: ox + num(), y: oy + num() };
        const c2 = { x: ox + num(), y: oy + num() };
        const p1 = { x: ox + num(), y: oy + num() };
        start ??= cur;
        segments.push({ kind: 'cubic', p0: cur, c1, c2, p1 });
        cur = p1;
        break;
      }
      default:
        throw new SyntaxError(`comando de caminho não suportado "${cmd}"`);
    }
  }
  return { segments, start: start ?? { x: 0, y: 0 } };
}

function cubicAt(s: Extract<Segment, { kind: 'cubic' }>, t: number): Point {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const e = t * t * t;
  return {
    x: a * s.p0.x + b * s.c1.x + c * s.c2.x + e * s.p1.x,
    y: a * s.p0.y + b * s.c1.y + c * s.c2.y + e * s.p1.y,
  };
}

/**
 * Trechos retos (cada reta; cada cúbica em `CUBIC_SAMPLES` cordas) + comprimento ACUMULADO no
 * fim de cada trecho (em pt), por tamanho de palco. Cada trecho guarda o próprio ponto de
 * partida: o salto de um `M` no meio do caminho (novo subcaminho) NÃO é trecho e não gasta
 * comprimento — como `getPointAtLength` do SVG.
 */
interface ArcTable {
  from: Point[];
  to: Point[];
  /** `ends[i]` = comprimento percorrido no FIM do trecho i. */
  ends: number[];
  first: Point;
  last: Point;
}

const tables = new WeakMap<MotionPath, Map<string, ArcTable>>();

function arcTable(path: MotionPath, w: number, h: number): ArcTable {
  let byStage = tables.get(path);
  if (!byStage) {
    byStage = new Map();
    tables.set(path, byStage);
  }
  const key = `${w}x${h}`;
  const cachedTable = byStage.get(key);
  if (cachedTable) return cachedTable;
  const from: Point[] = [];
  const to: Point[] = [];
  const ends: number[] = [];
  let length = 0;
  const piece = (a: Point, b: Point): void => {
    length += Math.hypot((b.x - a.x) * w, (b.y - a.y) * h);
    from.push(a);
    to.push(b);
    ends.push(length);
  };
  for (const s of path.segments) {
    if (s.kind === 'line') piece(s.p0, s.p1);
    else {
      let prev = s.p0;
      for (let k = 1; k <= CUBIC_SAMPLES; k++) {
        const q = cubicAt(s, k / CUBIC_SAMPLES);
        piece(prev, q);
        prev = q;
      }
    }
  }
  const firstSeg = path.segments[0];
  const lastSeg = path.segments[path.segments.length - 1];
  const table = { from, to, ends, first: firstSeg ? firstSeg.p0 : path.start, last: lastSeg ? lastSeg.p1 : path.start };
  byStage.set(key, table);
  return table;
}

/**
 * Ponto do caminho no progresso `u` (0..1) POR COMPRIMENTO DE ARCO, em frações do slide.
 * `rotateDeg` (`rAng`) gira o caminho em torno da origem (em pt, sentido horário).
 */
export function motionPointAt(path: MotionPath, u: number, stageW: number, stageH: number, rotateDeg = 0): Point {
  const { from, to, ends, first, last } = arcTable(path, stageW, stageH);
  const total = ends.length ? (ends[ends.length - 1] as number) : 0;
  let p: Point;
  if (total <= 0) p = u >= 1 ? last : first;
  else {
    const target = Math.min(1, Math.max(0, u)) * total;
    // 1º trecho cujo fim alcança o alvo
    let lo = 0;
    let hi = ends.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((ends[mid] as number) < target) lo = mid + 1;
      else hi = mid;
    }
    const l0 = lo > 0 ? (ends[lo - 1] as number) : 0;
    const l1 = ends[lo] as number;
    const f = l1 > l0 ? (target - l0) / (l1 - l0) : 1;
    const a = from[lo] as Point;
    const b = to[lo] as Point;
    p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  }
  if (!rotateDeg) return p;
  const r = (rotateDeg * Math.PI) / 180;
  const px = p.x * stageW;
  const py = p.y * stageH;
  return {
    x: (px * Math.cos(r) - py * Math.sin(r)) / stageW,
    y: (px * Math.sin(r) + py * Math.cos(r)) / stageH,
  };
}
