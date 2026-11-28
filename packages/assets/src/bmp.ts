/**
 * Decodificador de BMP (puro). O `sharp` pré-compilado não lê BMP (o libvips dele vem sem
 * ImageMagick), e os jogos têm 41 BMPs disfarçados de `.png` (34 no ep2: 157,9 MB de 24 bpp).
 *
 * Suporta: cabeçalhos CORE (12), INFO (40), V2/V3 (52/56), V4 (108), V5 (124); 1/4/8 bpp com
 * paleta, RLE4/RLE8, 16 bpp (555 ou máscaras), 24 bpp, 32 bpp (BGRX ou máscaras); linhas de
 * baixo para cima (altura positiva) ou de cima para baixo (negativa).
 *
 * Alfa: só com máscara alfa explícita (BI_BITFIELDS/BI_ALPHABITFIELDS com máscara ≠ 0). Em
 * 32 bpp `BI_RGB` o 4º byte é ignorado (opaco), como faz o GDI+ — o PowerPoint é a referência.
 * Máscara alfa declarada com TODOS os alfas = 0 = opaco (sem canal alfa), como o decodificador
 * de BMP do Chromium: vários editores gravam assim, e a imagem não pode sumir.
 */

export interface DecodedImage {
  width: number;
  height: number;
  /** 3 = RGB, 4 = RGBA (só quando há alfa de verdade no arquivo: máscara alfa e algum alfa ≠ 0). */
  channels: 3 | 4;
  data: Uint8Array;
}

export class BmpDecodeError extends Error {
  override name = 'BmpDecodeError';
}

function u16(b: Uint8Array, o: number): number {
  return (b[o] as number) | ((b[o + 1] as number) << 8);
}
function u32(b: Uint8Array, o: number): number {
  return (
    ((b[o] as number) | ((b[o + 1] as number) << 8) | ((b[o + 2] as number) << 16) | ((b[o + 3] as number) << 24)) >>> 0
  );
}
function i32(b: Uint8Array, o: number): number {
  return u32(b, o) | 0;
}

/** Extrai um canal com máscara arbitrária e normaliza para 0..255. */
function maskReader(mask: number): (v: number) => number {
  if (mask === 0) return () => 0;
  let shift = 0;
  while (((mask >>> shift) & 1) === 0 && shift < 32) shift++;
  let bits = 0;
  while (((mask >>> (shift + bits)) & 1) === 1 && shift + bits < 32) bits++;
  const max = bits >= 32 ? 0xffffffff : (1 << bits) - 1;
  return (v: number) => Math.round((((v & mask) >>> shift) * 255) / max);
}

/** Decodifica um BMP em RGB/RGBA (linhas de cima para baixo). */
export function decodeBmp(bytes: Uint8Array): DecodedImage {
  const b = bytes;
  if (b.length < 26 || b[0] !== 0x42 || b[1] !== 0x4d) throw new BmpDecodeError('não é BMP');
  const pixelOffset = u32(b, 10);
  const dib = u32(b, 14);
  let width: number;
  let rawHeight: number;
  let bpp: number;
  let compression = 0;
  let paletteCount = 0;
  let paletteEntrySize = 4;
  if (dib === 12) {
    width = u16(b, 18);
    rawHeight = u16(b, 20);
    bpp = u16(b, 24);
    paletteEntrySize = 3;
  } else if (dib >= 40) {
    width = i32(b, 18);
    rawHeight = i32(b, 22);
    bpp = u16(b, 28);
    compression = u32(b, 30);
    paletteCount = u32(b, 46);
  } else {
    throw new BmpDecodeError(`cabeçalho DIB desconhecido (${dib})`);
  }
  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);
  if (width <= 0 || height <= 0 || width > 65535 || height > 65535) throw new BmpDecodeError('dimensões inválidas');

  // Máscaras (16/32 bpp)
  let rMask = 0;
  let gMask = 0;
  let bMask = 0;
  let aMask = 0;
  if (compression === 3 || compression === 6) {
    const at = dib >= 52 ? 14 + 40 : 14 + dib;
    rMask = u32(b, at);
    gMask = u32(b, at + 4);
    bMask = u32(b, at + 8);
    if (dib >= 56) aMask = u32(b, 14 + 52);
    else if (compression === 6) aMask = u32(b, at + 12);
  } else if (bpp === 16) {
    rMask = 0x7c00;
    gMask = 0x03e0;
    bMask = 0x001f;
  } else if (bpp === 32) {
    rMask = 0x00ff0000;
    gMask = 0x0000ff00;
    bMask = 0x000000ff;
  }
  const hasAlpha = (compression === 3 || compression === 6) && aMask !== 0;
  const channels: 3 | 4 = hasAlpha ? 4 : 3;
  const out = new Uint8Array(width * height * channels);

  // Paleta
  let palette: Uint8Array | null = null;
  if (bpp <= 8) {
    const n = paletteCount || 1 << bpp;
    const at = 14 + dib + (compression === 3 ? 12 : compression === 6 ? 16 : 0);
    palette = new Uint8Array(256 * 3);
    for (let i = 0; i < Math.min(n, 256); i++) {
      const p = at + i * paletteEntrySize;
      if (p + 2 >= b.length) break;
      palette[i * 3] = b[p + 2] as number;
      palette[i * 3 + 1] = b[p + 1] as number;
      palette[i * 3 + 2] = b[p] as number;
    }
  }
  const putIndex = (x: number, row: number, idx: number): void => {
    if (x >= width || row < 0 || row >= height || !palette) return;
    const y = topDown ? row : height - 1 - row;
    const o = (y * width + x) * channels;
    out[o] = palette[idx * 3] as number;
    out[o + 1] = palette[idx * 3 + 1] as number;
    out[o + 2] = palette[idx * 3 + 2] as number;
  };

  if (compression === 1 || compression === 2) {
    decodeRle(b, pixelOffset, compression === 1 ? 8 : 4, putIndex);
    return { width, height, channels, data: out };
  }
  if (compression !== 0 && compression !== 3 && compression !== 6) {
    throw new BmpDecodeError(`compressão BMP não suportada (${compression})`);
  }

  const stride = Math.floor((bpp * width + 31) / 32) * 4;
  if (pixelOffset + stride * (height - 1) + Math.ceil((bpp * width) / 8) > b.length) {
    throw new BmpDecodeError('BMP truncado');
  }
  const rd = maskReader(rMask);
  const gd = maskReader(gMask);
  const bd = maskReader(bMask);
  const ad = maskReader(aMask);
  for (let row = 0; row < height; row++) {
    const src = pixelOffset + row * stride;
    const y = topDown ? row : height - 1 - row;
    let o = y * width * channels;
    for (let x = 0; x < width; x++, o += channels) {
      if (bpp === 24) {
        const p = src + x * 3;
        out[o] = b[p + 2] as number;
        out[o + 1] = b[p + 1] as number;
        out[o + 2] = b[p] as number;
      } else if (bpp === 32 || bpp === 16) {
        const v = bpp === 32 ? u32(b, src + x * 4) : u16(b, src + x * 2);
        out[o] = rd(v);
        out[o + 1] = gd(v);
        out[o + 2] = bd(v);
        if (channels === 4) out[o + 3] = ad(v);
      } else if (bpp <= 8 && palette) {
        const bitPos = x * bpp;
        const byte = b[src + (bitPos >> 3)] as number;
        const idx = (byte >> (8 - bpp - (bitPos & 7))) & ((1 << bpp) - 1);
        out[o] = palette[idx * 3] as number;
        out[o + 1] = palette[idx * 3 + 1] as number;
        out[o + 2] = palette[idx * 3 + 2] as number;
      } else {
        throw new BmpDecodeError(`profundidade não suportada (${bpp} bpp)`);
      }
    }
  }
  if (channels === 4 && allAlphaZero(out)) return { width, height, channels: 3, data: dropAlpha(out) };
  return { width, height, channels, data: out };
}

/** Máscara alfa declarada mas TODOS os alfas = 0: muitos editores gravam assim (alfa não usado). */
function allAlphaZero(rgba: Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 0) return false;
  return true;
}

function dropAlpha(rgba: Uint8Array): Uint8Array {
  const n = rgba.length / 4;
  const out = new Uint8Array(n * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    out[j] = rgba[i] as number;
    out[j + 1] = rgba[i + 1] as number;
    out[j + 2] = rgba[i + 2] as number;
  }
  return out;
}

/** RLE8/RLE4 (linhas de baixo para cima; `row` = linha no arquivo). */
function decodeRle(
  b: Uint8Array,
  start: number,
  bits: 4 | 8,
  put: (x: number, row: number, idx: number) => void,
): void {
  let o = start;
  let x = 0;
  let row = 0;
  while (o + 1 < b.length) {
    const count = b[o] as number;
    const value = b[o + 1] as number;
    o += 2;
    if (count > 0) {
      for (let i = 0; i < count; i++) {
        const idx = bits === 8 ? value : i % 2 === 0 ? value >> 4 : value & 15;
        put(x++, row, idx);
      }
      continue;
    }
    if (value === 0) {
      x = 0;
      row++;
    } else if (value === 1) {
      return;
    } else if (value === 2) {
      x += b[o] as number;
      row += b[o + 1] as number;
      o += 2;
    } else {
      // Modo absoluto: `value` índices literais, alinhado a 16 bits.
      const n = value;
      if (bits === 8) {
        for (let i = 0; i < n; i++) put(x++, row, b[o + i] as number);
        o += n + (n & 1);
      } else {
        const nbytes = Math.ceil(n / 2);
        for (let i = 0; i < n; i++) {
          const byte = b[o + (i >> 1)] as number;
          put(x++, row, i % 2 === 0 ? byte >> 4 : byte & 15);
        }
        o += nbytes + (nbytes & 1);
      }
    }
  }
}
