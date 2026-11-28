/**
 * Geradores de imagens SINTÉTICAS para os testes (nada de conteúdo real dos jogos).
 */
import { crc32 } from 'node:zlib';
import type { AssetEntry, Project, SectionFile, Slide } from '@vnbobo/format';
import sharp from 'sharp';

/** Pixel RGB(A) por coordenada. */
export type PixelFn = (x: number, y: number) => [number, number, number, number?];

function le16(v: number): number[] {
  return [v & 255, (v >> 8) & 255];
}
function le32(v: number): number[] {
  return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
}
function be32(v: number): number[] {
  return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
}

/** BMP 24 bpp (BITMAPINFOHEADER), linhas de baixo para cima, com `ppm` px/m opcional. */
export function bmp24(w: number, h: number, px: PixelFn, ppm = 0, topDown = false): Uint8Array {
  const stride = Math.floor((24 * w + 31) / 32) * 4;
  const size = 54 + stride * h;
  const out = new Uint8Array(size);
  out.set([0x42, 0x4d, ...le32(size), 0, 0, 0, 0, ...le32(54)], 0);
  out.set(
    [...le32(40), ...le32(w), ...le32(topDown ? -h : h), ...le16(1), ...le16(24), ...le32(0), ...le32(stride * h)],
    14,
  );
  out.set([...le32(ppm), ...le32(ppm), ...le32(0), ...le32(0)], 38);
  for (let row = 0; row < h; row++) {
    const y = topDown ? row : h - 1 - row;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = px(x, y);
      const o = 54 + row * stride + x * 3;
      out[o] = b;
      out[o + 1] = g;
      out[o + 2] = r;
    }
  }
  return out;
}

/** BMP 32 bpp com BI_BITFIELDS e máscara alfa (cabeçalho V4, 108 bytes). */
export function bmp32Alpha(w: number, h: number, px: PixelFn): Uint8Array {
  const dib = 108;
  const off = 14 + dib;
  const size = off + w * h * 4;
  const out = new Uint8Array(size);
  out.set([0x42, 0x4d, ...le32(size), 0, 0, 0, 0, ...le32(off)], 0);
  out.set([...le32(dib), ...le32(w), ...le32(h), ...le16(1), ...le16(32), ...le32(3), ...le32(w * h * 4)], 14);
  out.set([...le32(0x00ff0000), ...le32(0x0000ff00), ...le32(0x000000ff), ...le32(0xff000000)], 14 + 40);
  for (let row = 0; row < h; row++) {
    const y = h - 1 - row;
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = px(x, y);
      out.set([b, g, r, a], off + (row * w + x) * 4);
    }
  }
  return out;
}

/** BMP 8 bpp com paleta (opcionalmente RLE8). `index(x, y)` → índice; paleta [r,g,b][]. */
export function bmp8(
  w: number,
  h: number,
  palette: [number, number, number][],
  index: (x: number, y: number) => number,
  rle = false,
): Uint8Array {
  const pal = palette.flatMap(([r, g, b]) => [b, g, r, 0]);
  const off = 54 + pal.length;
  const rows: number[] = [];
  if (rle) {
    for (let row = 0; row < h; row++) {
      const y = h - 1 - row;
      let x = 0;
      while (x < w) {
        const v = index(x, y);
        let n = 1;
        while (x + n < w && n < 255 && index(x + n, y) === v) n++;
        rows.push(n, v);
        x += n;
      }
      rows.push(0, 0);
    }
    rows.push(0, 1);
  } else {
    const stride = Math.floor((8 * w + 31) / 32) * 4;
    for (let row = 0; row < h; row++) {
      const y = h - 1 - row;
      for (let x = 0; x < stride; x++) rows.push(x < w ? index(x, y) : 0);
    }
  }
  const size = off + rows.length;
  const out = new Uint8Array(size);
  out.set([0x42, 0x4d, ...le32(size), 0, 0, 0, 0, ...le32(off)], 0);
  out.set(
    [...le32(40), ...le32(w), ...le32(h), ...le16(1), ...le16(8), ...le32(rle ? 1 : 0), ...le32(rows.length)],
    14,
  );
  out.set([...le32(0), ...le32(0), ...le32(palette.length), ...le32(0)], 38);
  out.set(pal, 54);
  out.set(rows, off);
  return out;
}

/** Bytes RGBA de uma função de pixel. */
export function rgbaOf(w: number, h: number, px: PixelFn): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = px(x, y);
      out.set([r, g, b, a], (y * w + x) * 4);
    }
  return out;
}

/** Remove todos os chunks de um tipo (o libvips grava `pHYs` de 1000 px/m por conta própria). */
export function withoutPngChunk(bytes: Uint8Array, type: string): Uint8Array {
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let o = 8;
  while (o + 8 <= bytes.length) {
    const len =
      ((bytes[o] as number) << 24) |
      ((bytes[o + 1] as number) << 16) |
      ((bytes[o + 2] as number) << 8) |
      (bytes[o + 3] as number);
    const t = String.fromCharCode(...bytes.subarray(o + 4, o + 8));
    if (t !== type) parts.push(bytes.subarray(o, o + 12 + len));
    o += 12 + len;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** PNG RGBA via sharp (sem `pHYs`). */
export async function png(w: number, h: number, px: PixelFn): Promise<Uint8Array> {
  const out = await sharp(rgbaOf(w, h, px), { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toBuffer();
  return withoutPngChunk(new Uint8Array(out), 'pHYs');
}

/** Insere um `pHYs` logo depois do IHDR (unidade 1 = metro). */
export function withPhys(pngBytes: Uint8Array, ppmX: number, ppmY: number, unit = 1): Uint8Array {
  const body = new Uint8Array([...[0x70, 0x48, 0x59, 0x73], ...be32(ppmX), ...be32(ppmY), unit]);
  const chunk = new Uint8Array([...be32(9), ...body, ...be32(crc32(body))]);
  const at = 8 + 25; // assinatura + IHDR (4+4+13+4)
  const out = new Uint8Array(pngBytes.length + chunk.length);
  out.set(pngBytes.subarray(0, at), 0);
  out.set(chunk, at);
  out.set(pngBytes.subarray(at), at + chunk.length);
  return out;
}

/** JPEG via sharp (sem metadados). */
export async function jpeg(w: number, h: number, px: PixelFn, quality = 80): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp(rgbaOf(w, h, px), { raw: { width: w, height: h, channels: 4 } })
      .removeAlpha()
      .jpeg({ quality })
      .toBuffer(),
  );
}

function segment(marker: number, payload: number[]): number[] {
  const len = payload.length + 2;
  return [0xff, marker, (len >> 8) & 255, len & 255, ...payload];
}

/** Remove APP0/APP1 existentes e insere os segmentos dados logo depois do SOI. */
export function withJpegSegments(jpg: Uint8Array, segments: number[][]): Uint8Array {
  const parts: number[] = [0xff, 0xd8, ...segments.flat()];
  let o = 2;
  while (o + 4 <= jpg.length) {
    const marker = jpg[o + 1] as number;
    if (marker === 0xda) break;
    const len = ((jpg[o + 2] as number) << 8) | (jpg[o + 3] as number);
    if (marker !== 0xe0 && marker !== 0xe1) parts.push(...jpg.subarray(o, o + 2 + len));
    o += 2 + len;
  }
  const out = new Uint8Array(parts.length + (jpg.length - o));
  out.set(parts, 0);
  out.set(jpg.subarray(o), parts.length);
  return out;
}

/** APP0 JFIF com unidade (0 proporção, 1 dpi, 2 pontos/cm) e densidade. */
export function jfifSegment(units: number, x: number, y: number): number[] {
  return segment(0xe0, [
    0x4a,
    0x46,
    0x49,
    0x46,
    0,
    1,
    2,
    units,
    (x >> 8) & 255,
    x & 255,
    (y >> 8) & 255,
    y & 255,
    0,
    0,
  ]);
}

/** APP1 EXIF (little-endian) com XResolution/YResolution/ResolutionUnit e Orientation. */
export function exifSegment(xRes: number, yRes: number, unit: number, orientation = 1): number[] {
  // TIFF: cabeçalho (8) + IFD0 com 4 entradas (2 + 4·12 + 4) + 2 RATIONAL (16)
  const ifdOff = 8;
  const entries = 4;
  const dataOff = ifdOff + 2 + entries * 12 + 4;
  const tiff: number[] = [0x49, 0x49, 0x2a, 0x00, ...le32(ifdOff), ...le16(entries)];
  const entry = (tag: number, type: number, count: number, value: number[]): number[] => [
    ...le16(tag),
    ...le16(type),
    ...le32(count),
    ...value,
  ];
  tiff.push(...entry(0x0112, 3, 1, [...le16(orientation), 0, 0]));
  tiff.push(...entry(0x011a, 5, 1, le32(dataOff)));
  tiff.push(...entry(0x011b, 5, 1, le32(dataOff + 8)));
  tiff.push(...entry(0x0128, 3, 1, [...le16(unit), 0, 0]));
  tiff.push(...le32(0));
  tiff.push(...le32(xRes), ...le32(1), ...le32(yRes), ...le32(1));
  // Um texto "privado" para conferir que o EXIF some na saída.
  return segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff, ...[...'GPS-PRIVADO'].map((c) => c.charCodeAt(0))]);
}

/** GIF animado (via sharp) com quadros de cores sólidas e atrasos dados. */
export async function animatedGif(
  w: number,
  h: number,
  colors: [number, number, number, number][],
  delays: number[],
): Promise<Uint8Array> {
  const frames = colors.length;
  const raw = new Uint8Array(w * h * frames * 4);
  colors.forEach((c, f) => {
    for (let i = 0; i < w * h; i++) raw.set(c, (f * w * h + i) * 4);
  });
  return new Uint8Array(
    await sharp(raw, { raw: { width: w, height: h * frames, channels: 4, pageHeight: h } })
      .gif({ delay: delays, loop: 0 })
      .toBuffer(),
  );
}

/** Cabeçalho EOT mínimo (como as `.fntdata` embutidas pelo PowerPoint), versão 2.2. */
export function eotBytes(): Uint8Array {
  const b = new Uint8Array(96);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, b.length, true); // EOTSize
  dv.setUint32(8, 0x00020002, true); // Version
  dv.setUint16(34, 0x504c, true); // MagicNumber
  return b;
}

/** Decodifica qualquer saída em RGBA (para conferir pixels). */
export async function decodeRgba(bytes: Uint8Array): Promise<{ data: Uint8Array; w: number; h: number }> {
  const r = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(r.data), w: r.info.width, h: r.info.height };
}

// ---------------------------------------------------------------------------
// Projetos sintéticos
// ---------------------------------------------------------------------------

export function assetEntry(id: string, over: Partial<AssetEntry> = {}): AssetEntry {
  return {
    kind: 'image',
    mime: 'image/png',
    file: `assets/${id}.png`,
    bytes: 1,
    originalName: `${id}.png`,
    origin: [{ file: 'sintetico.pptx' }],
    ...over,
  };
}

/** Projeto mínimo (só o que o pipeline lê), com um capítulo e uma seção. */
export function syntheticProject(
  assets: Record<string, AssetEntry>,
  slides: Slide[],
): {
  project: Project;
  sections: SectionFile[];
} {
  const project = {
    format: 'novelo/1',
    id: 'sintetico',
    title: 'Sintético',
    version: '0.0.0',
    locale: 'pt-BR',
    stage: { w: 960, h: 540 },
    start: slides[0]?.id ?? 'c.s1',
    chapters: [
      {
        id: 'c',
        title: 'C',
        start: slides[0]?.id ?? 'c.s1',
        sections: [{ id: 'main', title: 'Main', file: 'chapters/c/main.json', slides: slides.map((s) => s.id) }],
      },
    ],
    variables: [],
    tables: [],
    tracks: [],
    characters: [],
    fonts: { substitutions: {} },
    player: {},
    assets,
    modules: [],
    contentVersion: 1,
  } as unknown as Project;
  const sections: SectionFile[] = [{ format: 'novelo/1', chapter: 'c', section: 'main', slides }];
  return { project, sections };
}

/** Slide mínimo com objetos dados. */
export function slide(id: string, objects: Slide['objects'], extra: Partial<Slide> = {}): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'none' },
    objects,
    advance: { onClick: false },
    ...extra,
  } as Slide;
}
