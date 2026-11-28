/**
 * PNG EXATO no navegador (M1): decodificar sem o canvas (que pré-multiplica o alfa e perde a cor dos pixels meio
 * transparentes) e codificar RGBA 8 bits sem perda. PURO: o `inflate`/`deflate` (zlib) vêm de fora — no navegador e
 * no Worker, `DecompressionStream`/`CompressionStream('deflate')`; nos testes, o `zlib` do Node.
 *
 * Decodifica: tipos de cor 0, 2, 3, 4, 6; profundidades 1, 2, 4, 8, 16 (16 → o byte alto, como o libvips do servidor);
 * `tRNS` (paleta, cinza, RGB). Entrelaçado (Adam7): `null` (quem chama usa o caminho do canvas). Os pedaços de cor
 * (`gAMA`, `iCCP`, `sRGB`, `cHRM`) são ignorados, como no servidor (`sharp` → RGBA cru) — e devolvidos à parte para
 * quem quiser copiá-los na saída.
 */

export type ZlibFn = (data: Uint8Array) => Promise<Uint8Array>;

export interface DecodedPng {
  w: number;
  h: number;
  /** RGBA 8 bits, alfa direto (não pré-multiplicado). */
  rgba: Uint8ClampedArray;
  /** O arquivo DECLARA alfa (tipo 4/6 ou `tRNS`). */
  hasAlpha: boolean;
  /** Pedaços de cor do original (`gAMA`, `iCCP`, `sRGB`, `cHRM`), para copiar na saída se preciso. */
  colorChunks: { type: string; data: Uint8Array }[];
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIGNATURE[i]) return false;
  return true;
}

const u32 = (b: Uint8Array, o: number): number =>
  (((b[o] as number) << 24) | ((b[o + 1] as number) << 16) | ((b[o + 2] as number) << 8) | (b[o + 3] as number)) >>> 0;

/** Inflate/deflate (zlib) pelos fluxos do navegador (também no Worker e no Node ≥ 18). */
async function viaStream(data: Uint8Array, kind: 'compress' | 'decompress'): Promise<Uint8Array> {
  const stream =
    kind === 'compress'
      ? new CompressionStream('deflate')
      : (new DecompressionStream('deflate') as GenericTransformStream);
  const blob = new Blob([data as BlobPart]);
  const out = await new Response(
    blob.stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, Uint8Array>),
  ).arrayBuffer();
  return new Uint8Array(out);
}

export const streamInflate: ZlibFn = (d) => viaStream(d, 'decompress');
export const streamDeflate: ZlibFn = (d) => viaStream(d, 'compress');

/** Decodifica um PNG; `null` = não é PNG, é entrelaçado ou de um tipo que este decodificador não conhece. */
export async function decodePng(bytes: Uint8Array, inflate: ZlibFn = streamInflate): Promise<DecodedPng | null> {
  if (!isPng(bytes)) return null;
  let o = 8;
  let w = 0;
  let h = 0;
  let depth = 0;
  let type = -1;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  const colorChunks: { type: string; data: Uint8Array }[] = [];
  while (o + 8 <= bytes.length) {
    const len = u32(bytes, o);
    const t = String.fromCharCode(
      bytes[o + 4] as number,
      bytes[o + 5] as number,
      bytes[o + 6] as number,
      bytes[o + 7] as number,
    );
    const data = bytes.subarray(o + 8, o + 8 + len);
    if (data.length < len) return null;
    if (t === 'IHDR') {
      w = u32(data, 0);
      h = u32(data, 4);
      depth = data[8] as number;
      type = data[9] as number;
      interlace = data[12] as number;
    } else if (t === 'PLTE') palette = data;
    else if (t === 'tRNS') trns = data;
    else if (t === 'IDAT') idat.push(data);
    else if (t === 'gAMA' || t === 'iCCP' || t === 'sRGB' || t === 'cHRM') colorChunks.push({ type: t, data });
    else if (t === 'IEND') break;
    o += 12 + len;
  }
  if (!w || !h || interlace !== 0) return null;
  const channels = type === 0 ? 1 : type === 2 ? 3 : type === 3 ? 1 : type === 4 ? 2 : type === 6 ? 4 : 0;
  if (!channels || ![1, 2, 4, 8, 16].includes(depth)) return null;
  if (type === 3 && (!palette || depth > 8)) return null;
  if ((type === 2 || type === 4 || type === 6) && depth < 8) return null;
  let total = 0;
  for (const c of idat) total += c.length;
  const z = new Uint8Array(total);
  let k = 0;
  for (const c of idat) {
    z.set(c, k);
    k += c.length;
  }
  const raw = await inflate(z);
  const bpp = Math.max(1, (channels * depth) >> 3); // bytes por pixel para o filtro
  const stride = Math.ceil((w * channels * depth) / 8);
  if (raw.length < h * (stride + 1)) return null;
  // desfaz os filtros (linha anterior = a já desfeita); um laço apertado por tipo de filtro
  const lines = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)] as number;
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    const prev = dst - stride;
    const top = y === 0;
    if (f === 0) {
      lines.set(raw.subarray(src, src + stride), dst);
    } else if (f === 1) {
      for (let i = 0; i < stride; i++)
        lines[dst + i] = ((raw[src + i] as number) + (i >= bpp ? (lines[dst + i - bpp] as number) : 0)) & 255;
    } else if (f === 2) {
      if (top) lines.set(raw.subarray(src, src + stride), dst);
      else
        for (let i = 0; i < stride; i++)
          lines[dst + i] = ((raw[src + i] as number) + (lines[prev + i] as number)) & 255;
    } else if (f === 3) {
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? (lines[dst + i - bpp] as number) : 0;
        const b = top ? 0 : (lines[prev + i] as number);
        lines[dst + i] = ((raw[src + i] as number) + ((a + b) >> 1)) & 255;
      }
    } else if (f === 4) {
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? (lines[dst + i - bpp] as number) : 0;
        const b = top ? 0 : (lines[prev + i] as number);
        const c = i >= bpp && !top ? (lines[prev + i - bpp] as number) : 0;
        const p = a + b - c;
        const pa = p > a ? p - a : a - p;
        const pb = p > b ? p - b : b - p;
        const pc = p > c ? p - c : c - p;
        lines[dst + i] = ((raw[src + i] as number) + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    } else return null;
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  // caminhos rápidos dos casos comuns (8 bits RGBA/RGB sem tRNS)
  if (depth === 8 && type === 6) {
    rgba.set(lines);
    return { w, h, rgba, hasAlpha: true, colorChunks };
  }
  if (depth === 8 && type === 2 && !trns) {
    for (let p = 0, s = 0, d = 0; p < w * h; p++, s += 3, d += 4) {
      rgba[d] = lines[s] as number;
      rgba[d + 1] = lines[s + 1] as number;
      rgba[d + 2] = lines[s + 2] as number;
      rgba[d + 3] = 255;
    }
    return { w, h, rgba, hasAlpha: false, colorChunks };
  }
  const max = (1 << Math.min(depth, 8)) - 1;
  /** Amostra `s` (0-based) de uma linha, no valor ORIGINAL (16 bits inteiros). */
  const sample = (line: number, s: number): number => {
    if (depth === 8) return lines[line + s] as number;
    if (depth === 16) return ((lines[line + s * 2] as number) << 8) | (lines[line + s * 2 + 1] as number);
    const bit = s * depth;
    const byte = lines[line + (bit >> 3)] as number;
    return (byte >> (8 - depth - (bit & 7))) & max;
  };
  /** Valor original → 8 bits (16: o byte alto; 1/2/4: escala exata). */
  const to8 = (v: number): number => (depth === 16 ? v >> 8 : depth === 8 ? v : Math.round((v * 255) / max));
  const tr16 = (i: number): number => (trns ? ((trns[i] as number) << 8) | (trns[i + 1] as number) : -1);
  let hasAlpha = type === 4 || type === 6 || trns !== null;
  for (let y = 0; y < h; y++) {
    const line = y * stride;
    for (let x = 0; x < w; x++) {
      const o4 = (y * w + x) * 4;
      if (type === 0) {
        const g = sample(line, x);
        const v = to8(g);
        rgba[o4] = v;
        rgba[o4 + 1] = v;
        rgba[o4 + 2] = v;
        rgba[o4 + 3] = trns && g === tr16(0) ? 0 : 255;
      } else if (type === 2) {
        const r = sample(line, x * 3);
        const g = sample(line, x * 3 + 1);
        const b = sample(line, x * 3 + 2);
        rgba[o4] = to8(r);
        rgba[o4 + 1] = to8(g);
        rgba[o4 + 2] = to8(b);
        rgba[o4 + 3] = trns && r === tr16(0) && g === tr16(2) && b === tr16(4) ? 0 : 255;
      } else if (type === 3) {
        const i = sample(line, x);
        const pal = palette as Uint8Array;
        rgba[o4] = pal[i * 3] ?? 0;
        rgba[o4 + 1] = pal[i * 3 + 1] ?? 0;
        rgba[o4 + 2] = pal[i * 3 + 2] ?? 0;
        rgba[o4 + 3] = trns && i < trns.length ? (trns[i] as number) : 255;
      } else if (type === 4) {
        const v = to8(sample(line, x * 2));
        rgba[o4] = v;
        rgba[o4 + 1] = v;
        rgba[o4 + 2] = v;
        rgba[o4 + 3] = to8(sample(line, x * 2 + 1));
      } else {
        rgba[o4] = to8(sample(line, x * 4));
        rgba[o4 + 1] = to8(sample(line, x * 4 + 1));
        rgba[o4 + 2] = to8(sample(line, x * 4 + 2));
        rgba[o4 + 3] = to8(sample(line, x * 4 + 3));
      }
    }
  }
  if (type === 3 && !trns) hasAlpha = false;
  return { w, h, rgba, hasAlpha, colorChunks };
}

// ---------------------------------------------------------------------------
// Codificar
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: readonly Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts)
    for (let i = 0; i < p.length; i++) c = (CRC_TABLE[(c ^ (p[i] as number)) & 255] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const len = data.length;
  out[0] = len >>> 24;
  out[1] = (len >>> 16) & 255;
  out[2] = (len >>> 8) & 255;
  out[3] = len & 255;
  const t = new Uint8Array([type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3)]);
  out.set(t, 4);
  out.set(data, 8);
  const c = crc32([t, data]);
  out[8 + len] = c >>> 24;
  out[9 + len] = (c >>> 16) & 255;
  out[10 + len] = (c >>> 8) & 255;
  out[11 + len] = c & 255;
  return out;
}

export interface EncodeOptions {
  /** Sem alfa (todos os pixels opacos): grava RGB (tipo 2), menor. Padrão: decide pelos pixels. */
  alpha?: boolean;
  /** Pedaços de cor a copiar (do original). */
  colorChunks?: readonly { type: string; data: Uint8Array }[];
  /** Resolução (pontos por polegada) gravada em `pHYs` — a da imagem original. */
  dpi?: { x: number; y: number };
}

/**
 * RGBA 8 bits → PNG sem perda (filtro "Sub" em todas as linhas: uma passada, bom para fotos e desenhos). Imagem toda
 * opaca vira RGB (tipo 2), salvo `alpha: true`.
 */
export async function encodePng(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  deflate: ZlibFn = streamDeflate,
  opts: EncodeOptions = {},
): Promise<Uint8Array> {
  let alpha = opts.alpha;
  if (alpha === undefined) {
    alpha = false;
    for (let i = 3; i < rgba.length; i += 4) {
      if (rgba[i] !== 255) {
        alpha = true;
        break;
      }
    }
  }
  const ch = alpha ? 4 : 3;
  const stride = w * ch;
  const raw = new Uint8Array(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const o = y * (stride + 1);
    raw[o] = 1; // Sub
    const src = y * w * 4;
    let pr = 0;
    let pg = 0;
    let pb = 0;
    let pa = 0;
    for (let x = 0; x < w; x++) {
      const i = src + x * 4;
      const d = o + 1 + x * ch;
      const r = rgba[i] as number;
      const g = rgba[i + 1] as number;
      const b = rgba[i + 2] as number;
      raw[d] = (r - pr) & 255;
      raw[d + 1] = (g - pg) & 255;
      raw[d + 2] = (b - pb) & 255;
      pr = r;
      pg = g;
      pb = b;
      if (ch === 4) {
        const a = rgba[i + 3] as number;
        raw[d + 3] = (a - pa) & 255;
        pa = a;
      }
    }
  }
  const ihdr = new Uint8Array(13);
  ihdr[0] = w >>> 24;
  ihdr[1] = (w >>> 16) & 255;
  ihdr[2] = (w >>> 8) & 255;
  ihdr[3] = w & 255;
  ihdr[4] = h >>> 24;
  ihdr[5] = (h >>> 16) & 255;
  ihdr[6] = (h >>> 8) & 255;
  ihdr[7] = h & 255;
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  const parts = [new Uint8Array(SIGNATURE), chunk('IHDR', ihdr)];
  for (const c of opts.colorChunks ?? []) parts.push(chunk(c.type, c.data));
  if (opts.dpi && opts.dpi.x > 0 && opts.dpi.y > 0) {
    const phys = new Uint8Array(9);
    const put = (v: number, o: number): void => {
      phys[o] = v >>> 24;
      phys[o + 1] = (v >>> 16) & 255;
      phys[o + 2] = (v >>> 8) & 255;
      phys[o + 3] = v & 255;
    };
    put(Math.round(opts.dpi.x / 0.0254), 0);
    put(Math.round(opts.dpi.y / 0.0254), 4);
    phys[8] = 1; // metro
    parts.push(chunk('pHYs', phys));
  }
  parts.push(chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0)));
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let k = 0;
  for (const p of parts) {
    out.set(p, k);
    k += p.length;
  }
  return out;
}
