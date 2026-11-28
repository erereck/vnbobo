/**
 * **Remover Plano de Fundo — a sugestão** (M1, docs/F7_DESENHO.md §14): separa o FUNDO (sai) do PRIMEIRO PLANO
 * (fica) sem IA, como o PowerPoint: crescimento de região a partir da BORDA da imagem com tolerância de cor em Lab
 * + as marcas do usuário. PURO (roda no Worker; os testes medem a qualidade com máscaras sintéticas).
 *
 * Tudo sobre o Lab SUAVIZADO 3×3 (`labSmooth`: o ruído cai ~3×). Passos:
 * 1. **Modelo da borda**: mediana dos pixels opacos da moldura de 1 px e o ruído dela (p90 da diferença entre
 *    vizinhos da borda) → tolerância AUTOMÁTICA (lisa: 6; com ruído: mais) e o limite de DEGRAU.
 * 2. **Inundação com referência que acompanha** (média móvel exponencial): um vizinho entra no fundo se está a até
 *    `tolerance` da REFERÊNCIA do pixel de onde veio (que anda 10 % na direção de cada pixel aceito: um gradiente
 *    é seguido devagar) E se o DEGRAU até ele é pequeno (uma borda, mesmo suavizada, é um degrau maior que o do
 *    fundo — sem isso a referência "subia a rampa" da borda e levava um objeto de cor parecida inteiro). Vizinhança
 *    4 no FUNDO (8 no primeiro plano): não vaza por um contorno diagonal de 1 px.
 * 3. **Freio** (fundo com ruído, tolerância alta): só entra cor que o fundo TEM (modelo de cor de uma inundação
 *    estrita antes).
 * 4. **Manter**: os pixels marcados são barreira; a partir deles, uma inundação traz de volta o que é da cor da
 *    marca e mais perto dela do que do fundo. **Remover**: sementes sem o freio.
 * 5. **Buracos**: regiões fechadas da cor do fundo (o meio de um "O", o vão entre o braço e o corpo) saem se são
 *    lisas como o fundo e não são minúsculas; encostar numa marca "manter" protege.
 * 6. Limpeza: ilhas pequenas do primeiro plano parecidas com o fundo saem; (opcional) abrir/fechar de 1 px.
 *
 * O resultado é a máscara binária; a borda suave (alfa fracionário) é do `matte.ts`.
 */
import { L_WEIGHT, labSmooth, rgbToLab, rgbToLabFast, type Lab } from './lab.ts';
import { MARK_KEEP, MARK_REMOVE } from './marks.ts';

export interface SegmentOptions {
  /**
   * Tolerância de cor (ΔE76). Padrão `'auto'`: pelo RUÍDO da borda — 6 num fundo liso (separa um objeto de cor
   * parecida), mais num fundo com ruído (foto, JPEG).
   */
  tolerance?: number | 'auto';
  /** Regiões fechadas da cor do fundo também saem. Padrão: sim. */
  holes?: boolean;
  /** Mapa das marcas (`marks.ts`): 0 nada, 1 manter, 2 remover. */
  marks?: Uint8Array | null;
  /** Vizinhança da inundação do fundo. Padrão 4. */
  connectivity?: 4 | 8;
  /** Quanto a referência anda na direção de cada pixel aceito (0..1). Padrão 0,1. */
  smoothing?: number;
  /** Limite de degrau (ΔE entre vizinhos no Lab suavizado). Padrão: pelo ruído da borda. `Infinity` = sem. */
  step?: number;
  /** Abrir e fechar de 1 px (cruz) no primeiro plano. Padrão: não (a borda suave já limpa as farpas). */
  morphology?: boolean;
  /** Freio contra vazamento (modelo de cor do fundo) com tolerância acima de `guardFrom`. Padrão: sim. */
  guard?: boolean;
  /** Tira ilhas pequenas do primeiro plano que parecem ruído do fundo. Padrão: sim. */
  islands?: boolean;
}

export const SEGMENT_DEFAULTS = Object.freeze({
  tolerance: 'auto' as number | 'auto',
  /** Tolerância automática: `base + noise × p90` da diferença entre vizinhos da borda, presa em [min, max]. */
  autoBase: 3,
  autoNoise: 0.8,
  autoMin: 6,
  autoMax: 32,
  /** Limite de degrau: `max(stepMin, stepNoise × p90)`. */
  stepMin: 1.25,
  stepNoise: 2,
  holes: true,
  connectivity: 4 as 4 | 8,
  smoothing: 0.1,
  morphology: false,
  islands: true,
  /** O freio (modelo de cor do fundo) vale com tolerância acima disto — fundo com ruído. */
  guardFrom: 8,
  /** Pixels com alfa abaixo disto já são fundo (PNG recortado). */
  transparentBelow: 16,
  /** Ilha do primeiro plano menor que esta fração da imagem (e parecida com o fundo) sai. */
  islandFraction: 0.0005,
  /** Buraco menor que esta fração da imagem (ou que `holeMinPx`) fica. */
  holeFraction: 0.0005,
  holeMinPx: 24,
});

export interface SegmentStats {
  /** Tolerância usada (a automática, quando pedida) e o limite de degrau (ΔE). */
  readonly tolerance: number;
  readonly step: number;
  /** Pixels de fundo (saem). */
  readonly background: number;
  /** Regiões fechadas convertidas em fundo. */
  readonly holes: number;
  /** Ilhas do primeiro plano tiradas. */
  readonly islands: number;
  /** Pixels que a marca "manter" trouxe de volta do fundo. */
  readonly kept: number;
  /** O freio (modelo de cor do fundo) foi usado. */
  readonly guarded: boolean;
  /** Mediana da borda (Lab), o ruído dela (p90 da diferença entre vizinhos, ΔE) e o espalhamento (ΔE médio). */
  readonly border: {
    readonly L: number;
    readonly a: number;
    readonly b: number;
    readonly noise: number;
    readonly spread: number;
  };
  readonly ms: Readonly<Record<string, number>>;
}

export interface SegmentResult {
  /** Por pixel: 1 = primeiro plano (fica), 0 = fundo (sai). */
  readonly mask: Uint8Array;
  readonly stats: SegmentStats;
}

/** Estado de cada pixel durante a segmentação. */
const UNKNOWN = 0;
const BG = 1;
const KEEP = 2;
const SEEN = 3;

/** As distâncias no Lab suavizado (soma de 9 amostras) saem ×81: ΔE² × `S2`. */
const S2 = 81;

/** Valores por entrada da fila: índice, x, referência (3) e o Lab do próprio pixel (3). */
const STRIDE = 8;

/**
 * Fila de largura (índice + referência Lab + o Lab do pixel) que cresce sob demanda. O Lab do pixel vai JUNTO (lido
 * uma vez, quando ele entra): na hora de sair da fila a linha dele já saiu da memória rápida — reler `L[p]` era 14 %
 * da inundação (perfil de 18/10). Medido: −10 a −35 % na inundação das imagens grandes do SUB (uma entrada compacta de
 * 40 bytes com três vistas do mesmo buffer saiu MAIS lenta).
 */
class RefQueue {
  /** Entradas intercaladas: [índice, x, r0, r1, r2, l0, l1, l2] (Float64: exato para qualquer índice). */
  buf: Float64Array;
  head = 0;
  size = 0;
  mask: number;
  constructor(cap = 1 << 15) {
    this.buf = new Float64Array(cap * STRIDE);
    this.mask = cap - 1;
  }
  push(i: number, x: number, a: number, b: number, c: number, l0: number, l1: number, l2: number): void {
    if (this.size > this.mask) this.grow();
    const t = ((this.head + this.size) & this.mask) * STRIDE;
    const f = this.buf;
    f[t] = i;
    f[t + 1] = x;
    f[t + 2] = a;
    f[t + 3] = b;
    f[t + 4] = c;
    f[t + 5] = l0;
    f[t + 6] = l1;
    f[t + 7] = l2;
    this.size++;
  }
  /** Esvazia (a memória fica para a próxima tentativa). */
  reset(): void {
    this.head = 0;
    this.size = 0;
  }
  /** Dobra a capacidade copiando em DOIS blocos (o anel pode dar a volta) — antes era uma cópia por entrada. */
  private grow(): void {
    const old = this.mask + 1;
    const buf = new Float64Array(old * 2 * STRIDE);
    const start = this.head * STRIDE;
    const used = this.size * STRIDE;
    const first = Math.min(used, old * STRIDE - start);
    buf.set(this.buf.subarray(start, start + first), 0);
    if (first < used) buf.set(this.buf.subarray(0, used - first), first);
    this.buf = buf;
    this.head = 0;
    this.mask = old * 2 - 1;
  }
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** O que a inundação lê (um objeto por tentativa; a função é de módulo para o JIT otimizar o laço). */
interface FloodCtx {
  readonly w: number;
  readonly n: number;
  readonly L: Uint16Array;
  readonly rgba: Uint8Array | Uint8ClampedArray;
  readonly state: Uint8Array;
  readonly queue: RefQueue;
  readonly smooth: number;
  /** A imagem tem pixel quase transparente (senão o laço nem lê o alfa). */
  readonly anyClear: boolean;
  readonly clear: number;
  /** Mediana da borda (unidades do Lab suavizado). */
  readonly mL: number;
  readonly mA: number;
  readonly mB: number;
}

/**
 * Inundação do fundo (vizinhança 4) a partir do que está na fila: entra o vizinho a até `limit2` da REFERÊNCIA,
 * com degrau até `step2` e (com `guard`) cor que o fundo tem. A referência só anda com pixel CLARAMENTE do fundo
 * (até metade da tolerância): um pixel misturado da borda de um objeto entra, mas não arrasta a referência — senão
 * ela "andava" ao longo do contorno, a cada pixel misturado, até o objeto inteiro caber na tolerância.
 */
function floodRun(F: FloodCtx, limit2: number, step2: number, guard: Uint8Array | null, conn8: boolean): void {
  const { w, n, L, rgba, state, queue, smooth, anyClear, clear, mL, mA, mB } = F;
  const half2 = 0.25 * limit2;
  const LW = L_WEIGHT;
  const nb = new Int32Array(8);
  const kMax = conn8 ? 8 : 4;
  while (queue.size) {
    const s = queue.head;
    const e = s * STRIDE;
    const qb = queue.buf;
    const p = qb[e] as number;
    const x = qb[e + 1] as number;
    const r0 = qb[e + 2] as number;
    const r1 = qb[e + 3] as number;
    const r2 = qb[e + 4] as number;
    // o Lab do próprio pixel veio na fila (não relê `L[p]`)
    const p0 = qb[e + 5] as number;
    const p1 = qb[e + 6] as number;
    const p2 = qb[e + 7] as number;
    queue.head = (s + 1) & queue.mask;
    queue.size--;
    const left = x > 0;
    const right = x < w - 1;
    const up = p >= w;
    const down = p < n - w;
    nb[0] = left ? p - 1 : -1;
    nb[1] = right ? p + 1 : -1;
    nb[2] = up ? p - w : -1;
    nb[3] = down ? p + w : -1;
    if (conn8) {
      nb[4] = up && left ? p - w - 1 : -1;
      nb[5] = up && right ? p - w + 1 : -1;
      nb[6] = down && left ? p + w - 1 : -1;
      nb[7] = down && right ? p + w + 1 : -1;
    }
    const pOpaque = !anyClear || (rgba[p * 4 + 3] as number) >= clear;
    for (let k = 0; k < kMax; k++) {
      const q = nb[k] as number;
      if (q < 0 || state[q] !== UNKNOWN) continue;
      const xq = k === 0 || k === 4 || k === 6 ? x - 1 : k === 1 || k === 5 || k === 7 ? x + 1 : x;
      if (anyClear && (rgba[q * 4 + 3] as number) < clear) {
        state[q] = BG;
        queue.push(q, xq, r0, r1, r2, 0, 0, 0);
        continue;
      }
      const o = q * 3;
      const l0 = L[o] as number;
      const l1 = L[o + 1] as number;
      const l2 = L[o + 2] as number;
      if (guard !== null && !guard[cellOf(l0, l1, l2)]) continue;
      if (r0 < 0) {
        // vindo de um pixel transparente: só segue se este for da cor do fundo da borda
        const ml = l0 - mL;
        const ma = l1 - mA;
        const mb = l2 - mB;
        if (LW * ml * ml + ma * ma + mb * mb > limit2) continue;
        state[q] = BG;
        queue.push(q, xq, l0, l1, l2, l0, l1, l2);
        continue;
      }
      if (pOpaque) {
        const sl = l0 - p0;
        const sa = l1 - p1;
        const sb = l2 - p2;
        if (LW * sl * sl + sa * sa + sb * sb > step2) continue;
      }
      const dl = l0 - r0;
      const da = l1 - r1;
      const db = l2 - r2;
      const d2 = LW * dl * dl + da * da + db * db;
      if (d2 > limit2) continue;
      state[q] = BG;
      if (d2 <= half2) queue.push(q, xq, r0 + smooth * dl, r1 + smooth * da, r2 + smooth * db, l0, l1, l2);
      else queue.push(q, xq, r0, r1, r2, l0, l1, l2);
    }
  }
}

/** Mediana de um histograma com `count` valores. */
function histMedian(hist: Uint32Array, count: number): number {
  let acc = 0;
  const half = count / 2;
  for (let v = 0; v < hist.length; v++) {
    acc += hist[v] as number;
    if (acc >= half) return v;
  }
  return hist.length - 1;
}

/**
 * Segmentador de UMA imagem: o Lab é calculado uma vez e reaproveitado a cada nova tentativa (tolerância mudada,
 * marca nova) — no Worker, só a inundação roda de novo.
 */
export interface Segmenter {
  readonly w: number;
  readonly h: number;
  /** Lab suavizado (`labSmooth`: soma 3×3 das unidades quantizadas; 3 valores por pixel). */
  lab(): Uint16Array;
  segment(opts?: SegmentOptions): SegmentResult;
}

export function createSegmenter(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Segmenter {
  const n = w * h;
  if (rgba.length < n * 4) throw new Error('imagem menor que w × h × 4');
  let labCache: Uint16Array | null = null;
  let labMs = 0;
  const lab = (): Uint16Array => {
    if (!labCache) {
      const t = now();
      labCache = labSmooth(rgba, w, h);
      labMs = now() - t;
    }
    return labCache;
  };
  const state = new Uint8Array(n);
  // memória de trabalho reaproveitada entre tentativas (numa imagem de 2500×2496, alocar 25 MB a cada marca nova
  // custava pausas de coleta de lixo de centenas de ms)
  const scratchU8 = new Uint8Array(n);
  const scratchI32 = new Int32Array(n);
  const maskBuf = new Uint8Array(n);
  // filas reaproveitadas entre tentativas (crescer de 32 mil entradas até a frente de uma inundação de 6 milhões de
  // pixels custava ~50 ms a cada marca nova)
  const queue = new RefQueue(1 << 16);
  const keepQueue = new RefQueue(1 << 12);
  /** Pixels da borda, em volta (sentido horário), sem repetir os cantos. */
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x);
  for (let y = 1; y < h; y++) border.push(y * w + w - 1);
  if (h > 1) for (let x = w - 2; x >= 0; x--) border.push((h - 1) * w + x);
  if (w > 1) for (let y = h - 2; y > 0; y--) border.push(y * w);
  /** A imagem tem pixel quase transparente? (uma vez por imagem: numa opaca, ler o alfa inteiro custava ~30 ms.) */
  let anyClearCache: boolean | null = null;
  const hasClear = (): boolean => {
    if (anyClearCache === null) {
      anyClearCache = false;
      const clear = SEGMENT_DEFAULTS.transparentBelow;
      for (let i = 3; i < n * 4; i += 4) {
        if ((rgba[i] as number) < clear) {
          anyClearCache = true;
          break;
        }
      }
    }
    return anyClearCache;
  };
  return {
    w,
    h,
    lab,
    segment(opts = {}) {
      const ms: Record<string, number> = {};
      const L = lab();
      ms['lab'] = labMs;
      labMs = 0;
      const smooth = Math.max(0, Math.min(1, opts.smoothing ?? SEGMENT_DEFAULTS.smoothing));
      const conn8 = (opts.connectivity ?? SEGMENT_DEFAULTS.connectivity) === 8;
      const marks = opts.marks ?? null;
      const clear = SEGMENT_DEFAULTS.transparentBelow;
      state.fill(UNKNOWN);
      const opaque = (p: number): boolean => (rgba[p * 4 + 3] as number) >= clear;
      const dist2 = (p: number, q: number): number => {
        const dl = (L[p * 3] as number) - (L[q * 3] as number);
        const da = (L[p * 3 + 1] as number) - (L[q * 3 + 1] as number);
        const db = (L[p * 3 + 2] as number) - (L[q * 3 + 2] as number);
        return L_WEIGHT * dl * dl + da * da + db * db;
      };

      // --- 1. modelo da borda ------------------------------------------------------------------------------
      let t = now();
      const hL = new Uint32Array(2296);
      const hA = new Uint32Array(2296);
      const hB = new Uint32Array(2296);
      let borderCount = 0;
      for (const p of border) {
        if (!opaque(p)) continue;
        hL[L[p * 3] as number]!++;
        hA[L[p * 3 + 1] as number]!++;
        hB[L[p * 3 + 2] as number]!++;
        borderCount++;
      }
      const mL = borderCount ? histMedian(hL, borderCount) : 0;
      const mA = borderCount ? histMedian(hA, borderCount) : 1152;
      const mB = borderCount ? histMedian(hB, borderCount) : 1152;
      const d2Med = (p: number): number => {
        const dl = (L[p * 3] as number) - mL;
        const da = (L[p * 3 + 1] as number) - mA;
        const db = (L[p * 3 + 2] as number) - mB;
        return L_WEIGHT * dl * dl + da * da + db * db;
      };
      // ruído: p90 da diferença entre pixels vizinhos da borda (um gradiente quase não pesa; um objeto que toca a
      // borda só pesa nos poucos saltos dele)
      const diffs: number[] = [];
      for (let k = 1; k < border.length; k++) {
        const p = border[k - 1] as number;
        const q = border[k] as number;
        if (opaque(p) && opaque(q)) diffs.push(Math.sqrt(dist2(p, q) / S2));
      }
      diffs.sort((a, b) => a - b);
      const noise = diffs.length ? (diffs[Math.floor(diffs.length * 0.9)] as number) : 0;
      const asked = opts.tolerance ?? SEGMENT_DEFAULTS.tolerance;
      const D = SEGMENT_DEFAULTS;
      const tol =
        asked === 'auto'
          ? Math.round(Math.max(D.autoMin, Math.min(D.autoMax, D.autoBase + D.autoNoise * noise)))
          : Math.max(0.5, asked);
      const tol2 = tol * tol * S2;
      const step = opts.step ?? Math.max(D.stepMin, D.stepNoise * noise);
      const step2 = step === Infinity ? Infinity : step * step * S2;
      let spreadSum = 0;
      let spreadN = 0;
      for (const p of border) {
        if (!opaque(p)) continue;
        const d2 = d2Med(p);
        if (d2 <= tol2) {
          spreadSum += Math.sqrt(d2 / S2);
          spreadN++;
        }
      }
      const spread = spreadN ? spreadSum / spreadN : 0;
      ms['border'] = now() - t;

      // --- 2. marcas ---------------------------------------------------------------------------------------
      const lockKeep = (): void => {
        if (marks) for (let p = 0; p < n; p++) if (marks[p] === MARK_KEEP) state[p] = KEEP;
      };
      lockKeep();

      // --- 3. inundação do fundo -----------------------------------------------------------------------------
      t = now();
      queue.reset();
      const anyClear = hasClear();
      const F: FloodCtx = { w, n, L, rgba, state, queue, smooth, anyClear, clear, mL, mA, mB };
      const seed = (p: number): void => {
        if (state[p] !== UNKNOWN) return;
        state[p] = BG;
        if (!opaque(p)) queue.push(p, p % w, -1, 0, 0, 0, 0, 0);
        else {
          const l0 = L[p * 3] as number;
          const l1 = L[p * 3 + 1] as number;
          const l2 = L[p * 3 + 2] as number;
          queue.push(p, p % w, l0, l1, l2, l0, l1, l2);
        }
      };
      const nbr = new Int32Array(8);
      const flood = (limit2: number, stepLimit2: number, guard: Uint8Array | null): void =>
        floodRun(F, limit2, stepLimit2, guard, conn8);

      // 3a. freio: com tolerância alta (fundo com ruído), primeiro uma inundação ESTRITA (60 % da tolerância) só
      // para conhecer as cores do fundo; o modelo = essas cores + meia tolerância em volta
      let guard: Uint8Array | null = null;
      if (tol > D.guardFrom && (opts.guard ?? true)) {
        const core2 = 0.36 * tol2;
        for (const p of border) if (!opaque(p) || d2Med(p) <= core2) seed(p);
        flood(core2, step2, null);
        guard = colorModel(L, state, BG, n, tol / 2);
        state.fill(UNKNOWN);
        lockKeep();
      }
      ms['guard'] = now() - t;
      t = now();
      for (const p of border) if (!opaque(p) || d2Med(p) <= tol2) seed(p);
      flood(tol2, step2, guard);
      // 3b. marcas "remover": sem o freio e sem o degrau (a pessoa disse que aquilo sai)
      if (marks) {
        for (let p = 0; p < n; p++) if (marks[p] === MARK_REMOVE) seed(p);
        flood(tol2, Infinity, null);
      }
      ms['flood'] = now() - t;

      // --- 4. manter: devolve o que é da cor da marca e mais perto dela que do fundo -------------------------
      t = now();
      let kept = 0;
      if (marks) {
        const kq = keepQueue;
        kq.reset();
        const visited = scratchU8.fill(0);
        for (let p = 0; p < n; p++) {
          if (marks[p] !== MARK_KEEP || !opaque(p)) continue;
          visited[p] = 1;
          kq.push(p, p % w, L[p * 3] as number, L[p * 3 + 1] as number, L[p * 3 + 2] as number, 0, 0, 0);
        }
        while (kq.size) {
          const s = kq.head;
          const e = s * STRIDE;
          const p = kq.buf[e] as number;
          const r0 = kq.buf[e + 2] as number;
          const r1 = kq.buf[e + 3] as number;
          const r2 = kq.buf[e + 4] as number;
          kq.head = (s + 1) & kq.mask;
          kq.size--;
          const x = p % w;
          nbr[0] = x > 0 ? p - 1 : -1;
          nbr[1] = x < w - 1 ? p + 1 : -1;
          nbr[2] = p >= w ? p - w : -1;
          nbr[3] = p < n - w ? p + w : -1;
          for (let k = 0; k < 4; k++) {
            const q = nbr[k] as number;
            if (q < 0 || visited[q] || marks[q] === MARK_REMOVE || !opaque(q)) continue;
            const o = q * 3;
            const dl = (L[o] as number) - r0;
            const da = (L[o + 1] as number) - r1;
            const db = (L[o + 2] as number) - r2;
            const dKeep = L_WEIGHT * dl * dl + da * da + db * db;
            if (dKeep > tol2 || dKeep >= d2Med(q)) continue;
            visited[q] = 1;
            if (state[q] === BG) kept++;
            state[q] = KEEP;
            kq.push(q, q % w, r0 + smooth * dl, r1 + smooth * da, r2 + smooth * db, 0, 0, 0);
          }
        }
      }
      ms['keep'] = now() - t;

      // --- 5. buracos -------------------------------------------------------------------------------------
      // candidatos = pixels ainda não decididos com cor que o FUNDO TEM (modelo das cores do miolo do fundo — sem
      // os 2 px junto da fronteira, que têm cor misturada); componentes grandes e com a textura do fundo saem.
      // Num fundo em gradiente o vão tem a cor do gradiente NAQUELE lugar — que existe no fundo, não na mediana
      t = now();
      let holes = 0;
      if (opts.holes ?? D.holes) {
        const minArea = Math.max(D.holeMinPx, Math.round(D.holeFraction * n));
        const maxStd = Math.max(3, spread * 1.5 + 1);
        const minStd = spread * 0.5 - 1;
        // o miolo do fundo = duas erosões pela cruz = distância (quarteirão) ≥ 3 até um pixel que não é fundo; a borda
        // da imagem conta como fundo. Transformada de distância em duas passadas (presa em 3), no lugar das 4 passadas
        // com 4 vizinhos de antes
        const core = scratchU8;
        for (let y = 0, p = 0; y < h; y++) {
          for (let x = 0; x < w; x++, p++) {
            if (state[p] !== BG) {
              core[p] = 0;
              continue;
            }
            let d = 3;
            if (x > 0) d = Math.min(d, (core[p - 1] as number) + 1);
            if (y > 0) d = Math.min(d, (core[p - w] as number) + 1);
            core[p] = d;
          }
        }
        for (let y = h - 1, p = n - 1; y >= 0; y--) {
          for (let x = w - 1; x >= 0; x--, p--) {
            let d = core[p] as number;
            if (!d) continue;
            if (x < w - 1) d = Math.min(d, (core[p + 1] as number) + 1);
            if (y < h - 1) d = Math.min(d, (core[p + w] as number) + 1);
            core[p] = d;
          }
        }
        for (let p = 0; p < n; p++) core[p] = (core[p] as number) >= 3 ? 1 : 0;
        ms['holesErode'] = now() - t;
        const model = colorModel(L, core, 1, n, Math.max(2, tol / 2));
        ms['holesModel'] = now() - t - (ms['holesErode'] as number);
        const list = scratchI32;
        // candidato (cor que o fundo tem, opaco, ainda não decidido) calculado UMA vez por pixel — o laço abaixo
        // olhava o mesmo pixel por até 4 vizinhos; o miolo (`core`) já virou o modelo e a memória guarda a marca
        const cand = core;
        for (let p = 0; p < n; p++) {
          const o = p * 3;
          cand[p] =
            state[p] === UNKNOWN &&
            opaque(p) &&
            model[cellOf(L[o] as number, L[o + 1] as number, L[o + 2] as number)] === 1
              ? 1
              : 0;
        }
        const candidate = (q: number): boolean => cand[q] === 1 && state[q] === UNKNOWN;
        for (let p0 = 0; p0 < n; p0++) {
          if (state[p0] !== UNKNOWN || !candidate(p0)) continue;
          // componente (vizinhança 4) dos candidatos a partir de p0
          let head = 0;
          let tail = 0;
          list[tail++] = p0;
          state[p0] = SEEN;
          let touchesKeep = false;
          let s0 = 0;
          let s1 = 0;
          let s2 = 0;
          while (head < tail) {
            const p = list[head++] as number;
            s0 += L[p * 3] as number;
            s1 += L[p * 3 + 1] as number;
            s2 += L[p * 3 + 2] as number;
            const x = p % w;
            nbr[0] = x > 0 ? p - 1 : -1;
            nbr[1] = x < w - 1 ? p + 1 : -1;
            nbr[2] = p >= w ? p - w : -1;
            nbr[3] = p < n - w ? p + w : -1;
            for (let k = 0; k < 4; k++) {
              const q = nbr[k] as number;
              if (q < 0) continue;
              if (state[q] === KEEP) touchesKeep = true;
              if (!candidate(q)) continue;
              state[q] = SEEN;
              list[tail++] = q;
            }
          }
          const area = tail;
          if (touchesKeep || area < minArea) continue;
          const c0 = s0 / area;
          const c1 = s1 / area;
          const c2 = s2 / area;
          let v = 0;
          for (let k = 0; k < area; k++) {
            const p = list[k] as number;
            const dl = (L[p * 3] as number) - c0;
            const da = (L[p * 3 + 1] as number) - c1;
            const db = (L[p * 3 + 2] as number) - c2;
            v += Math.sqrt((L_WEIGHT * dl * dl + da * da + db * db) / S2);
          }
          const std = v / area;
          // recusado: fica no primeiro plano (marcado como visto até o fim, para não recomeçar daqui)
          if (std > maxStd || std < minStd) continue;
          holes++;
          for (let k = 0; k < area; k++) {
            const p = list[k] as number;
            state[p] = BG;
            queue.push(p, p % w, c0, c1, c2, L[p * 3] as number, L[p * 3 + 1] as number, L[p * 3 + 2] as number);
          }
        }
        for (let p = 0; p < n; p++) if (state[p] === SEEN) state[p] = UNKNOWN;
        ms['holesScan'] = now() - t - (ms['holesErode'] as number) - (ms['holesModel'] as number);
        // o buraco cresce até a borda real dele
        flood(tol2, step2, guard);
      }
      ms['holes'] = now() - t;

      // --- 6. acabamento da fronteira -----------------------------------------------------------------------
      // a suavização 3×3 e o limite de degrau param a inundação 1–2 px ANTES da borda verdadeira (a janela já
      // "vê" o objeto); duas voltas de crescimento limitado com a cor CRUA de cada pixel contra a do fundo vizinho
      // trazem esses pixels (a borda suave do `matte.ts` só olha 1 px de cada lado da fronteira)
      t = now();
      {
        const rawDiffs: number[] = [];
        for (let k = 1; k < border.length; k++) {
          const p = border[k - 1] as number;
          const q = border[k] as number;
          if (!opaque(p) || !opaque(q)) continue;
          const a = rgbToLab(rgba[p * 4] as number, rgba[p * 4 + 1] as number, rgba[p * 4 + 2] as number);
          const b = rgbToLab(rgba[q * 4] as number, rgba[q * 4 + 1] as number, rgba[q * 4 + 2] as number);
          rawDiffs.push(Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b));
        }
        rawDiffs.sort((a, b) => a - b);
        const rawNoise = rawDiffs.length ? (rawDiffs[Math.floor(rawDiffs.length * 0.9)] as number) : 0;
        const tolRaw = Math.max(0.5 * tol, Math.min(tol, 2 + 0.75 * rawNoise));
        const tolRaw2 = tolRaw * tolRaw;
        let front: number[] = [];
        for (let p = 0; p < n; p++) {
          if (state[p] !== UNKNOWN || !opaque(p)) continue;
          const x = p % w;
          if (
            (x > 0 && state[p - 1] === BG) ||
            (x < w - 1 && state[p + 1] === BG) ||
            (p >= w && state[p - w] === BG) ||
            (p < n - w && state[p + w] === BG)
          )
            front.push(p);
        }
        const c: Lab = { L: 0, a: 0, b: 0 };
        for (let round = 0; round < 2 && front.length; round++) {
          const grown: number[] = [];
          for (const q of front) {
            if (state[q] !== UNKNOWN) continue;
            rgbToLabFast(rgba[q * 4] as number, rgba[q * 4 + 1] as number, rgba[q * 4 + 2] as number, c);
            const x = q % w;
            nbr[0] = x > 0 ? q - 1 : -1;
            nbr[1] = x < w - 1 ? q + 1 : -1;
            nbr[2] = q >= w ? q - w : -1;
            nbr[3] = q < n - w ? q + w : -1;
            for (let k = 0; k < 4; k++) {
              const b = nbr[k] as number;
              if (b < 0 || state[b] !== BG || !opaque(b)) continue;
              const dl = c.L - (L[b * 3] as number) / 9 / 2.55;
              const da = c.a - ((L[b * 3 + 1] as number) / 9 - 128);
              const db = c.b - ((L[b * 3 + 2] as number) / 9 - 128);
              if (dl * dl + da * da + db * db <= tolRaw2) {
                grown.push(q);
                break;
              }
            }
          }
          for (const q of grown) state[q] = BG;
          const next: number[] = [];
          for (const q of grown) {
            const x = q % w;
            if (x > 0 && state[q - 1] === UNKNOWN && opaque(q - 1)) next.push(q - 1);
            if (x < w - 1 && state[q + 1] === UNKNOWN && opaque(q + 1)) next.push(q + 1);
            if (q >= w && state[q - w] === UNKNOWN && opaque(q - w)) next.push(q - w);
            if (q < n - w && state[q + w] === UNKNOWN && opaque(q + w)) next.push(q + w);
          }
          front = next;
        }
      }
      ms['edge'] = now() - t;

      // --- 7. máscara + limpeza ----------------------------------------------------------------------------
      t = now();
      const mask = maskBuf;
      for (let p = 0; p < n; p++) mask[p] = state[p] === BG ? 0 : 1;
      if (opts.morphology ?? D.morphology) openClose(mask, w, h);
      let islands = 0;
      if (opts.islands ?? D.islands) islands = removeIslands(mask, w, h, L, marks, mL, mA, mB, tol);
      if (marks) {
        for (let p = 0; p < n; p++) {
          const m = marks[p];
          if (m === MARK_KEEP) mask[p] = 1;
          else if (m === MARK_REMOVE) mask[p] = 0;
        }
      }
      let background = 0;
      for (let p = 0; p < n; p++) if (!mask[p]) background++;
      ms['clean'] = now() - t;
      return {
        mask,
        stats: {
          tolerance: tol,
          step,
          background,
          holes,
          islands,
          kept,
          guarded: guard !== null,
          border: { L: mL / 9 / 2.55, a: mA / 9 - 128, b: mB / 9 - 128, noise, spread },
          ms,
        },
      };
    },
  };
}

/** Célula do modelo de cor (L/4, a/2, b/2 do Lab quantizado) de um valor do Lab suavizado (soma de 9). */
function cellOf(l: number, a: number, b: number): number {
  // ⌊l/36⌋ e ⌊a/18⌋ por multiplicação e deslocamento (exatos para 0..2295 — conferido valor a valor)
  return (((l * 1821) >> 16) << 14) | (((a * 3641) >> 16) << 7) | ((b * 3641) >> 16);
}

/**
 * Modelo de cor do fundo: as células (64 × 128 × 128; 1 MB) das cores dos pixels com `state === value`, dilatadas
 * por `radius` ΔE (elipsoide: 1 célula de L = 1,57 ΔE; de a/b = 2 ΔE).
 */
export function colorModel(L: Uint16Array, state: Uint8Array, value: number, n: number, radius: number): Uint8Array {
  const seen = new Uint8Array(64 * 128 * 128);
  const cells: number[] = [];
  for (let p = 0; p < n; p++) {
    if (state[p] !== value) continue;
    const c = cellOf(L[p * 3] as number, L[p * 3 + 1] as number, L[p * 3 + 2] as number);
    if (!seen[c]) {
      seen[c] = 1;
      cells.push(c);
    }
  }
  const out = new Uint8Array(seen.length);
  const rL = Math.floor(radius / (4 / 2.55));
  const rAB = Math.floor(radius / 2);
  const offsets: [number, number, number][] = [];
  const r = Math.max(1e-9, radius);
  for (let dl = -rL; dl <= rL; dl++) {
    for (let da = -rAB; da <= rAB; da++) {
      for (let db = -rAB; db <= rAB; db++) {
        const e = (dl * 4) / 2.55 / r;
        const f = (da * 2) / r;
        const g = (db * 2) / r;
        if (e * e + f * f + g * g <= 1) offsets.push([dl, da, db]);
      }
    }
  }
  for (const c of cells) {
    const cl = c >> 14;
    const ca = (c >> 7) & 127;
    const cb = c & 127;
    for (const [dl, da, db] of offsets) {
      const l = cl + dl;
      const a = ca + da;
      const b = cb + db;
      if (l < 0 || l > 63 || a < 0 || a > 127 || b < 0 || b > 127) continue;
      out[(l << 14) | (a << 7) | b] = 1;
    }
  }
  return out;
}

/** Abrir e fechar de 1 px com a cruz (some farpa e furo de 1 px). `mask` muda no lugar. */
export function openClose(mask: Uint8Array, w: number, h: number): void {
  const tmp = new Uint8Array(mask.length);
  const pass = (src: Uint8Array, dst: Uint8Array, erode: boolean): void => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const v = src[p] as number;
        // fora da imagem conta como o próprio pixel: a borda da imagem não come o objeto que a toca
        const l = x > 0 ? (src[p - 1] as number) : v;
        const r = x < w - 1 ? (src[p + 1] as number) : v;
        const u = y > 0 ? (src[p - w] as number) : v;
        const d = y < h - 1 ? (src[p + w] as number) : v;
        dst[p] = erode ? v & l & r & u & d : v | l | r | u | d;
      }
    }
  };
  pass(mask, tmp, true);
  pass(tmp, mask, false);
  pass(mask, tmp, false);
  pass(tmp, mask, true);
}

/**
 * Ilhas do primeiro plano (vizinhança 8) menores que `islandFraction` da imagem E parecidas com o fundo (ΔE médio
 * até 2 × a tolerância): ruído que a inundação não pegou. Detalhe forte (um ponto escuro num fundo claro) fica.
 * Ilha tocada por marca "manter" fica. Devolve quantas saíram.
 *
 * Por TRECHOS de linha (pixels seguidos do primeiro plano) unidos entre linhas vizinhas — não pixel a pixel: o
 * objeto grande (milhões de pixels) vira poucos milhares de trechos, e só as ilhas pequenas são lidas pixel a pixel
 * (as somas de cor). Mesmo resultado da busca pixel a pixel de antes (somas inteiras), ~5× menos trabalho.
 */
function removeIslands(
  mask: Uint8Array,
  w: number,
  h: number,
  L: Uint16Array,
  marks: Uint8Array | null,
  mL: number,
  mA: number,
  mB: number,
  tol: number,
): number {
  const n = w * h;
  const minArea = Math.max(4, Math.round(SEGMENT_DEFAULTS.islandFraction * n));
  // trechos: início e fim (índices de pixel, inclusive) e o pai na união
  let cap = 1 << 14;
  let starts = new Int32Array(cap);
  let ends = new Int32Array(cap);
  let parent = new Int32Array(cap);
  let runs = 0;
  const find = (r: number): number => {
    while (parent[r] !== r) {
      const g = parent[parent[r] as number] as number;
      parent[r] = g;
      r = g;
    }
    return r;
  };
  // varredura da imagem inteira pulando 4 pixels de fundo de uma vez (palavra de 32 bits zerada): numa imagem com
  // pouco primeiro plano, quase tudo é fundo
  const words = mask.byteOffset % 4 === 0 ? new Uint32Array(mask.buffer, mask.byteOffset, n >> 2) : null;
  let curRow = -1;
  let curFirst = 0;
  let prevFirst = 0;
  let prevEnd = 0;
  let j = 0;
  for (let p = 0; p < n;) {
    if (words !== null && (p & 3) === 0) {
      while (p + 4 <= n && words[p >> 2] === 0) p += 4;
      if (p >= n) break;
    }
    if (!mask[p]) {
      p++;
      continue;
    }
    const y = (p / w) | 0;
    const row = y * w;
    const rowEnd = row + w;
    let e = p;
    while (e + 1 < rowEnd && mask[e + 1]) e++;
    if (y !== curRow) {
      // linha nova: os trechos da de cima só valem se ela for a linha logo acima
      if (y === curRow + 1) {
        prevFirst = curFirst;
        prevEnd = runs;
      } else {
        prevFirst = runs;
        prevEnd = runs;
      }
      curRow = y;
      curFirst = runs;
      j = prevFirst;
    }
    if (runs === cap) {
      cap *= 2;
      const grow = (a: Int32Array<ArrayBuffer>): Int32Array<ArrayBuffer> => {
        const b = new Int32Array(cap);
        b.set(a);
        return b;
      };
      starts = grow(starts);
      ends = grow(ends);
      parent = grow(parent);
    }
    const r = runs++;
    starts[r] = p;
    ends[r] = e;
    parent[r] = r;
    // une com os trechos da linha de cima que encostam (8 vizinhos: uma coluna além de cada ponta)
    const lo = p - w - 1;
    const hi = e - w + 1;
    while (j < prevEnd && (ends[j] as number) < lo) j++;
    for (let k = j; k < prevEnd && (starts[k] as number) <= hi; k++) {
      const a = find(r);
      const b = find(k);
      if (a !== b) {
        if (a < b) parent[b] = a;
        else parent[a] = b;
      }
    }
    p = e + 1;
  }
  // área de cada componente; as pequenas: somas de cor (inteiras) e a marca "manter"
  const area = new Int32Array(runs);
  const root = new Int32Array(runs);
  for (let r = 0; r < runs; r++) {
    const g = find(r);
    root[r] = g;
    area[g] = (area[g] as number) + (ends[r] as number) - (starts[r] as number) + 1;
  }
  const s0 = new Int32Array(runs);
  const s1 = new Int32Array(runs);
  const s2 = new Int32Array(runs);
  const keep = new Uint8Array(runs);
  for (let r = 0; r < runs; r++) {
    const g = root[r] as number;
    if ((area[g] as number) >= minArea) continue;
    let a = 0;
    let b = 0;
    let c = 0;
    let kept = false;
    for (let p = starts[r] as number, e = ends[r] as number; p <= e; p++) {
      a += L[p * 3] as number;
      b += L[p * 3 + 1] as number;
      c += L[p * 3 + 2] as number;
      if (marks !== null && marks[p] === MARK_KEEP) kept = true;
    }
    s0[g] = (s0[g] as number) + a;
    s1[g] = (s1[g] as number) + b;
    s2[g] = (s2[g] as number) + c;
    if (kept) keep[g] = 1;
  }
  // decide por componente (1 = sai) e apaga os trechos
  const out = keep;
  let removed = 0;
  for (let g = 0; g < runs; g++) {
    if (root[g] !== g) continue;
    const tail = area[g] as number;
    if (keep[g] || tail >= minArea) {
      out[g] = 0;
      continue;
    }
    const md = Math.sqrt(
      (L_WEIGHT * ((s0[g] as number) / tail - mL) ** 2 +
        ((s1[g] as number) / tail - mA) ** 2 +
        ((s2[g] as number) / tail - mB) ** 2) /
        S2,
    );
    if (md > 2 * tol) {
      out[g] = 0;
      continue;
    }
    out[g] = 2;
    removed++;
  }
  for (let r = 0; r < runs; r++) {
    if (out[root[r] as number] !== 2) continue;
    mask.fill(0, starts[r] as number, (ends[r] as number) + 1);
  }
  return removed;
}
