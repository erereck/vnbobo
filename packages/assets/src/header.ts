/**
 * Cabeçalho de imagens lido DIRETO dos bytes, de forma síncrona e pura (sem Node/DOM, sem
 * decodificar pixels): dimensões, DPI gravado no arquivo, canal alfa declarado e animação.
 *
 * Existe para quem não pode esperar o `sharp` (assíncrono): o registro de assets do importador
 * (`AssetRegistry.add` é síncrono) e, no futuro, o editor no navegador. `probeAsset` usa a
 * mesma função e completa o resto (áudio/vídeo, SVG) com bibliotecas assíncronas.
 * Exportado também por `@vnbobo/assets/sniff` (entrada pura).
 *
 * DPI (`AssetEntry.dpi`, usado para resolver ladrilhos em pt — FORMATO §6.1):
 * - PNG: `pHYs` com unidade 1 (metro) → px/m × 0,0254. Unidade 0 (só proporção) = sem DPI.
 * - JPEG: JFIF (APP0) com unidade 1 (dpi) ou 2 (pontos/cm × 2,54); se o JFIF não tiver unidade,
 *   EXIF (`XResolution`/`YResolution`, `ResolutionUnit` 2 = polegada [padrão], 3 = cm).
 *   Ordem igual à do WIC/GDI+ do Windows (JFIF primeiro).
 * - BMP: `biXPelsPerMeter`/`biYPelsPerMeter` quando > 0.
 * - GIF/WebP: sem DPI (o PowerPoint usa 96).
 * Sem metadado = `dpi` ausente (quem consome usa 96, como o PowerPoint).
 */

export interface ImageHeader {
  mime: string;
  /** Largura e altura em px (para animações: o quadro/tela lógica). */
  w: number;
  h: number;
  /**
   * Canal alfa DECLARADO (PNG tipo 4/6 ou `tRNS`, GIF com cor transparente, WebP com alfa, BMP
   * 32 bpp com máscara alfa). Não diz se há pixel transparente de verdade (isso exige decodificar).
   */
  alphaChannel: boolean;
  /** Quadros (GIF/WebP/APNG animados); 1 = estático. */
  frames: number;
  /**
   * Duração de um ciclo da animação em ms, com a regra dos navegadores: quadro com atraso
   * ≤ 10 ms vale 100 ms (é como o GIF aparece no Chromium; o WebP gerado grava esse valor).
   */
  durationMs?: number;
  /** Atrasos por quadro (ms, já com a regra acima) — só animações. */
  delays?: number[];
  /** DPI gravado no arquivo (ver regras no topo). */
  dpi?: { x: number; y: number };
  /** JPEG: `Orientation` do EXIF (1 = normal), quando existir. */
  orientation?: number;
}

/** Quadros com atraso até este valor (ms) valem `GIF_DEFAULT_DELAY_MS` (regra dos navegadores). */
export const GIF_MIN_DELAY_MS = 10;
export const GIF_DEFAULT_DELAY_MS = 100;

const INCH_PER_METER = 0.0254;

function u16be(b: Uint8Array, o: number): number {
  return ((b[o] as number) << 8) | (b[o + 1] as number);
}
function u16le(b: Uint8Array, o: number): number {
  return (b[o] as number) | ((b[o + 1] as number) << 8);
}
function u24le(b: Uint8Array, o: number): number {
  return (b[o] as number) | ((b[o + 1] as number) << 8) | ((b[o + 2] as number) << 16);
}
function u32be(b: Uint8Array, o: number): number {
  return (
    (((b[o] as number) << 24) | ((b[o + 1] as number) << 16) | ((b[o + 2] as number) << 8) | (b[o + 3] as number)) >>> 0
  );
}
function u32le(b: Uint8Array, o: number): number {
  return (
    ((b[o] as number) | ((b[o + 1] as number) << 8) | ((b[o + 2] as number) << 16) | ((b[o + 3] as number) << 24)) >>> 0
  );
}
function i32le(b: Uint8Array, o: number): number {
  return u32le(b, o) | 0;
}
function ascii(b: Uint8Array, o: number, n: number): string {
  let s = '';
  for (let i = o; i < Math.min(b.length, o + n); i++) s += String.fromCharCode(b[i] as number);
  return s;
}

/** Arredonda DPI a 3 casas (3780 px/m → 96,012). */
function roundDpi(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function dpiOf(x: number, y: number): { x: number; y: number } | undefined {
  if (!(x > 0) || !(y > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  return { x: roundDpi(x), y: roundDpi(y) };
}

/** Atraso efetivo de um quadro (regra dos navegadores). */
export function effectiveFrameDelay(ms: number): number {
  return ms <= GIF_MIN_DELAY_MS ? GIF_DEFAULT_DELAY_MS : ms;
}

function readPng(b: Uint8Array): ImageHeader | null {
  if (b.length < 33 || ascii(b, 12, 4) !== 'IHDR') return null;
  const w = u32be(b, 16);
  const h = u32be(b, 20);
  const colorType = b[25] as number;
  let alphaChannel = colorType === 4 || colorType === 6;
  let frames = 1;
  let dpi: ImageHeader['dpi'];
  let o = 8;
  while (o + 8 <= b.length) {
    const len = u32be(b, o);
    const type = ascii(b, o + 4, 4);
    const data = o + 8;
    if (type === 'IDAT' || type === 'IEND') break;
    if (type === 'pHYs' && len >= 9 && data + 9 <= b.length) {
      if (b[data + 8] === 1) dpi = dpiOf(u32be(b, data) * INCH_PER_METER, u32be(b, data + 4) * INCH_PER_METER);
    } else if (type === 'tRNS') {
      alphaChannel = true;
    } else if (type === 'acTL' && len >= 8 && data + 8 <= b.length) {
      frames = Math.max(1, u32be(b, data));
    }
    o = data + len + 4;
  }
  return { mime: 'image/png', w, h, alphaChannel, frames, ...(dpi ? { dpi } : {}) };
}

/** EXIF (TIFF dentro do APP1): resolução e orientação do IFD0. */
function readExif(b: Uint8Array, start: number, end: number): { dpi?: ImageHeader['dpi']; orientation?: number } {
  if (end - start < 8) return {};
  const le = ascii(b, start, 2) === 'II';
  if (!le && ascii(b, start, 2) !== 'MM') return {};
  const r16 = (o: number): number => (le ? u16le(b, o) : u16be(b, o));
  const r32 = (o: number): number => (le ? u32le(b, o) : u32be(b, o));
  const ifd = start + r32(start + 4);
  if (ifd + 2 > end) return {};
  const count = r16(ifd);
  let xRes = 0;
  let yRes = 0;
  let unit = 2;
  let orientation: number | undefined;
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > end) break;
    const tag = r16(e);
    const type = r16(e + 2);
    const rational = (): number => {
      const off = start + r32(e + 8);
      if (type !== 5 || off + 8 > end) return 0;
      const den = r32(off + 4);
      return den ? r32(off) / den : 0;
    };
    if (tag === 0x011a) xRes = rational();
    else if (tag === 0x011b) yRes = rational();
    else if (tag === 0x0128 && type === 3) unit = r16(e + 8);
    else if (tag === 0x0112 && type === 3) orientation = r16(e + 8);
  }
  const factor = unit === 3 ? 2.54 : unit === 2 ? 1 : 0;
  const dpi = factor ? dpiOf(xRes * factor, yRes * factor) : undefined;
  return { ...(dpi ? { dpi } : {}), ...(orientation !== undefined ? { orientation } : {}) };
}

/** Marcadores SOFn do JPEG (início de quadro; exclui DHT C4, JPG C8 e DAC CC). */
export const JPEG_SOF: ReadonlySet<number> = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function readJpeg(b: Uint8Array): ImageHeader | null {
  let o = 2;
  let w = 0;
  let h = 0;
  let jfifDpi: ImageHeader['dpi'];
  let exif: ReturnType<typeof readExif> = {};
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) {
      o++;
      continue;
    }
    const marker = b[o + 1] as number;
    if (marker === 0xff) {
      o++;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      o += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break;
    const len = u16be(b, o + 2);
    const seg = o + 4;
    const end = Math.min(b.length, o + 2 + len);
    if (marker === 0xe0 && ascii(b, seg, 5) === 'JFIF\0' && seg + 12 <= end) {
      const units = b[seg + 7] as number;
      const xd = u16be(b, seg + 8);
      const yd = u16be(b, seg + 10);
      if (units === 1) jfifDpi = dpiOf(xd, yd);
      else if (units === 2) jfifDpi = dpiOf(xd * 2.54, yd * 2.54);
    } else if (marker === 0xe1 && ascii(b, seg, 6) === 'Exif\0\0') {
      exif = readExif(b, seg + 6, end);
    } else if (JPEG_SOF.has(marker) && seg + 5 <= end) {
      h = u16be(b, seg + 1);
      w = u16be(b, seg + 3);
    }
    o += 2 + len;
  }
  if (!w || !h) return null;
  const dpi = jfifDpi ?? exif.dpi;
  return {
    mime: 'image/jpeg',
    w,
    h,
    alphaChannel: false,
    frames: 1,
    ...(dpi ? { dpi } : {}),
    ...(exif.orientation !== undefined ? { orientation: exif.orientation } : {}),
  };
}

function readGif(b: Uint8Array): ImageHeader | null {
  if (b.length < 13) return null;
  const w = u16le(b, 6);
  const h = u16le(b, 8);
  const packed = b[10] as number;
  let o = 13;
  if (packed & 0x80) o += 3 * (1 << ((packed & 7) + 1));
  let frames = 0;
  let alphaChannel = false;
  const delays: number[] = [];
  let pendingDelay = 0;
  const skipSubBlocks = (p: number): number => {
    while (p < b.length) {
      const n = b[p] as number;
      p += 1;
      if (n === 0) break;
      p += n;
    }
    return p;
  };
  while (o < b.length) {
    const t = b[o] as number;
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = b[o + 1] as number;
      if (label === 0xf9 && o + 7 < b.length) {
        if ((b[o + 3] as number) & 1) alphaChannel = true;
        pendingDelay = u16le(b, o + 4) * 10;
      }
      o = skipSubBlocks(o + 2);
    } else if (t === 0x2c) {
      if (o + 10 > b.length) break;
      const ip = b[o + 9] as number;
      o += 10;
      if (ip & 0x80) o += 3 * (1 << ((ip & 7) + 1));
      o += 1; // LZW min code size
      o = skipSubBlocks(o);
      frames++;
      delays.push(effectiveFrameDelay(pendingDelay));
      pendingDelay = 0;
    } else {
      break;
    }
  }
  frames = Math.max(1, frames);
  const animated = frames > 1;
  return {
    mime: 'image/gif',
    w,
    h,
    alphaChannel,
    frames,
    ...(animated ? { delays, durationMs: delays.reduce((a, d) => a + d, 0) } : {}),
  };
}

function readBmp(b: Uint8Array): ImageHeader | null {
  if (b.length < 26) return null;
  const dib = u32le(b, 14);
  if (dib === 12) return { mime: 'image/bmp', w: u16le(b, 18), h: u16le(b, 20), alphaChannel: false, frames: 1 };
  if (dib < 40 || b.length < 54) return null;
  const w = i32le(b, 18);
  const h = Math.abs(i32le(b, 22));
  const bpp = u16le(b, 28);
  const compression = u32le(b, 30);
  const xppm = i32le(b, 38);
  const yppm = i32le(b, 42);
  // Máscara alfa: V3+ (dentro do cabeçalho) ou BI_ALPHABITFIELDS (logo depois do cabeçalho de 40).
  let alphaMask = 0;
  if (bpp === 32 || bpp === 16) {
    if (dib >= 56 && b.length >= 14 + 56) alphaMask = u32le(b, 14 + 52);
    else if (compression === 6 && b.length >= 14 + 40 + 16) alphaMask = u32le(b, 14 + 40 + 12);
  }
  const alphaChannel = (compression === 3 || compression === 6) && alphaMask !== 0;
  const dpi = dpiOf(xppm * INCH_PER_METER, yppm * INCH_PER_METER);
  return { mime: 'image/bmp', w: Math.abs(w), h, alphaChannel, frames: 1, ...(dpi ? { dpi } : {}) };
}

function readWebp(b: Uint8Array): ImageHeader | null {
  let o = 12;
  let w = 0;
  let h = 0;
  let alphaChannel = false;
  let frames = 0;
  const delays: number[] = [];
  while (o + 8 <= b.length) {
    const type = ascii(b, o, 4);
    const len = u32le(b, o + 4);
    const d = o + 8;
    if (type === 'VP8X' && d + 10 <= b.length) {
      const flags = b[d] as number;
      alphaChannel = alphaChannel || (flags & 0x10) !== 0;
      w = u24le(b, d + 4) + 1;
      h = u24le(b, d + 7) + 1;
    } else if (type === 'VP8 ' && !w && d + 10 <= b.length) {
      w = u16le(b, d + 6) & 0x3fff;
      h = u16le(b, d + 8) & 0x3fff;
    } else if (type === 'VP8L' && !w && d + 5 <= b.length) {
      const bits = u32le(b, d + 1);
      w = (bits & 0x3fff) + 1;
      h = ((bits >> 14) & 0x3fff) + 1;
      alphaChannel = alphaChannel || ((bits >> 28) & 1) === 1;
    } else if (type === 'ALPH') {
      alphaChannel = true;
    } else if (type === 'ANMF' && d + 16 <= b.length) {
      frames++;
      delays.push(effectiveFrameDelay(u24le(b, d + 12)));
    }
    o = d + len + (len & 1);
  }
  if (!w || !h) return null;
  frames = Math.max(1, frames);
  const animated = frames > 1;
  return {
    mime: 'image/webp',
    w,
    h,
    alphaChannel,
    frames,
    ...(animated ? { delays, durationMs: delays.reduce((a, x) => a + x, 0) } : {}),
  };
}

/**
 * Lê o cabeçalho de PNG, JPEG, GIF, BMP e WebP. `null` = não é imagem rasterizada conhecida
 * (SVG, WMF/EMF, WDP…) ou cabeçalho corrompido.
 */
export function readImageHeader(bytes: Uint8Array): ImageHeader | null {
  const b = bytes;
  try {
    if (b.length >= 8 && u32be(b, 0) === 0x89504e47 && u32be(b, 4) === 0x0d0a1a0a) return readPng(b);
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return readJpeg(b);
    if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return readGif(b);
    if (ascii(b, 0, 2) === 'BM') return readBmp(b);
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return readWebp(b);
    return null;
  } catch {
    return null;
  }
}
