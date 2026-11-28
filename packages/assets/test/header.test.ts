import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  convertImage,
  decodeBmp,
  effectiveFrameDelay,
  pipelineSettings,
  probeAsset,
  readImageHeader,
} from '../src/index.ts';
import { readImageHeader as readFromSniffEntry } from '../src/sniff.ts';
import {
  animatedGif,
  bmp24,
  bmp32Alpha,
  bmp8,
  exifSegment,
  jfifSegment,
  jpeg,
  png,
  withJpegSegments,
  withPhys,
} from './helpers.ts';

const red = (): [number, number, number] => [255, 0, 0];

describe('readImageHeader: DPI lido de PNG/JPEG/BMP sintéticos', () => {
  it('PNG com pHYs em metro → dpi; sem pHYs → ausente; unidade 0 → ausente', async () => {
    const base = await png(3, 2, red);
    expect(readImageHeader(base)).toMatchObject({ mime: 'image/png', w: 3, h: 2, frames: 1, alphaChannel: true });
    expect(readImageHeader(base)?.dpi).toBeUndefined();
    // 3780 px/m = 96,012 dpi; 11811 px/m = 299,999 dpi
    expect(readImageHeader(withPhys(base, 3780, 11811))?.dpi).toEqual({ x: 96.012, y: 299.999 });
    expect(readImageHeader(withPhys(base, 3780, 3780, 0))?.dpi).toBeUndefined();
  });

  it('JPEG: JFIF em dpi e em pontos/cm; JFIF sem unidade cai no EXIF; orientação', async () => {
    const base = await jpeg(8, 4, red);
    expect(readImageHeader(base)).toMatchObject({ mime: 'image/jpeg', w: 8, h: 4, alphaChannel: false });
    expect(readImageHeader(withJpegSegments(base, [jfifSegment(1, 300, 150)]))?.dpi).toEqual({ x: 300, y: 150 });
    expect(readImageHeader(withJpegSegments(base, [jfifSegment(2, 100, 100)]))?.dpi).toEqual({ x: 254, y: 254 });
    const exifOnly = withJpegSegments(base, [jfifSegment(0, 1, 1), exifSegment(72, 72, 2, 6)]);
    expect(readImageHeader(exifOnly)).toMatchObject({ dpi: { x: 72, y: 72 }, orientation: 6 });
    // JFIF com unidade vence o EXIF
    const both = withJpegSegments(base, [jfifSegment(1, 200, 200), exifSegment(72, 72, 2)]);
    expect(readImageHeader(both)?.dpi).toEqual({ x: 200, y: 200 });
    // EXIF em centímetros
    expect(readImageHeader(withJpegSegments(base, [exifSegment(100, 50, 3)]))?.dpi).toEqual({ x: 254, y: 127 });
  });

  it('BMP: px/m do cabeçalho; 0 = sem DPI', () => {
    expect(readImageHeader(bmp24(5, 3, red, 3780))).toMatchObject({
      mime: 'image/bmp',
      w: 5,
      h: 3,
      dpi: { x: 96.012, y: 96.012 },
    });
    expect(readImageHeader(bmp24(5, 3, red))?.dpi).toBeUndefined();
    expect(readImageHeader(bmp32Alpha(2, 2, () => [0, 0, 0, 128]))?.alphaChannel).toBe(true);
  });

  it('GIF animado: quadros, atrasos com a regra ≤ 10 ms → 100 ms, duração do ciclo', async () => {
    const gif = await animatedGif(
      4,
      3,
      [
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0, 0, 255, 255],
      ],
      [0, 50, 200],
    );
    const h = readImageHeader(gif);
    expect(h).toMatchObject({ mime: 'image/gif', w: 4, h: 3, frames: 3, delays: [100, 50, 200], durationMs: 350 });
    expect(effectiveFrameDelay(10)).toBe(100);
    expect(effectiveFrameDelay(20)).toBe(20);
  });

  it('desconhecido / não raster → null; a entrada pura `./sniff` exporta o mesmo leitor', () => {
    expect(readImageHeader(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(readImageHeader(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(readFromSniffEntry).toBe(readImageHeader);
  });
});

describe('decodeBmp', () => {
  const px = (x: number, y: number): [number, number, number] => [x * 40, y * 60, 200];

  it('24 bpp de baixo para cima e de cima para baixo, com padding de linha', () => {
    for (const topDown of [false, true]) {
      const d = decodeBmp(bmp24(5, 3, px, 0, topDown));
      expect(d).toMatchObject({ width: 5, height: 3, channels: 3 });
      expect([...d.data.subarray(0, 3)]).toEqual([0, 0, 200]);
      const o = (2 * 5 + 4) * 3;
      expect([...d.data.subarray(o, o + 3)]).toEqual([160, 120, 200]);
    }
  });

  it('32 bpp com máscara alfa → RGBA', () => {
    const d = decodeBmp(bmp32Alpha(2, 2, (x, y) => [10, 20, 30, x === y ? 255 : 7]));
    expect(d.channels).toBe(4);
    expect([...d.data.subarray(0, 4)]).toEqual([10, 20, 30, 255]);
    expect([...d.data.subarray(4, 8)]).toEqual([10, 20, 30, 7]);
  });

  it('32 bpp com máscara alfa e TODOS os alfas = 0 → opaco (RGB), não some', async () => {
    const bmp = bmp32Alpha(4, 3, (x) => [200, 50, x * 10, 0]);
    const d = decodeBmp(bmp);
    expect(d).toMatchObject({ width: 4, height: 3, channels: 3 });
    expect(d.data.length).toBe(4 * 3 * 3);
    expect([...d.data.subarray(3 * 3, 3 * 3 + 3)]).toEqual([200, 50, 30]);
    // e a variante publicada sai opaca, com as cores
    const out = await convertImage(bmp, { key: 'k', asset: 'a', maxPx: { w: 4, h: 3 } }, pipelineSettings());
    const s = await sharp(out.data).stats();
    expect(s.isOpaque).toBe(true);
    expect(s.channels[0]?.mean ?? 0).toBeGreaterThan(195);
    // um único alfa ≠ 0 já é alfa de verdade
    expect(decodeBmp(bmp32Alpha(2, 1, (x) => [1, 2, 3, x === 0 ? 0 : 128])).channels).toBe(4);
  });

  it('8 bpp com paleta, sem compressão e RLE8', () => {
    const pal: [number, number, number][] = [
      [0, 0, 0],
      [255, 0, 0],
      [0, 0, 255],
    ];
    const idx = (x: number, y: number): number => (x < 3 ? 1 : y === 0 ? 2 : 0);
    for (const rle of [false, true]) {
      const d = decodeBmp(bmp8(6, 2, pal, idx, rle));
      expect(d).toMatchObject({ width: 6, height: 2, channels: 3 });
      expect([...d.data.subarray(0, 3)]).toEqual([255, 0, 0]);
      expect([...d.data.subarray(3 * 3, 3 * 3 + 3)]).toEqual([0, 0, 255]);
      expect([...d.data.subarray((6 + 4) * 3, (6 + 4) * 3 + 3)]).toEqual([0, 0, 0]);
    }
  });

  it('recusa o que não é BMP', () => {
    expect(() => decodeBmp(new Uint8Array(30))).toThrow();
  });
});

describe('probeAsset', () => {
  it('imagem: dimensões, alfa declarado × exato, DPI, animação', async () => {
    const opaquePng = withPhys(await png(4, 2, red), 5906, 5906);
    expect(await probeAsset(opaquePng)).toEqual({
      mime: 'image/png',
      kind: 'image',
      w: 4,
      h: 2,
      hasAlpha: true,
      dpi: { x: 150.012, y: 150.012 },
    });
    expect((await probeAsset(opaquePng, { exactAlpha: true })).hasAlpha).toBe(false);
    const holey = await png(2, 2, (x) => [0, 0, 0, x === 0 ? 0 : 255]);
    expect((await probeAsset(holey, { exactAlpha: true })).hasAlpha).toBe(true);
    const gif = await animatedGif(
      2,
      2,
      [
        [255, 0, 0, 255],
        [0, 0, 255, 255],
      ],
      [100, 100],
    );
    expect(await probeAsset(gif)).toMatchObject({ mime: 'image/gif', animated: true, durationMs: 200, w: 2, h: 2 });
    expect(await probeAsset(bmp24(3, 3, red))).toMatchObject({ mime: 'image/bmp', w: 3, h: 3, hasAlpha: false });
  });

  it('SVG pelo sharp; WMF e desconhecido como `other`', async () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><rect width="30" height="20"/></svg>',
    );
    expect(await probeAsset(svg)).toMatchObject({ mime: 'image/svg+xml', kind: 'image', w: 30, h: 20 });
    expect(await probeAsset(new Uint8Array([0xd7, 0xcd, 0xc6, 0x9a, 0, 0]))).toEqual({
      mime: 'image/wmf',
      kind: 'other',
    });
    expect(await probeAsset(new Uint8Array([9, 9, 9]))).toEqual({ mime: 'application/octet-stream', kind: 'other' });
  });

  it('WAV: duração', async () => {
    // 0,5 s de silêncio, 8 kHz, mono, 16 bits
    const rate = 8000;
    const samples = rate / 2;
    const data = samples * 2;
    const head = new Uint8Array(44);
    const dv = new DataView(head.buffer);
    head.set(new TextEncoder().encode('RIFF'), 0);
    dv.setUint32(4, 36 + data, true);
    head.set(new TextEncoder().encode('WAVEfmt '), 8);
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true);
    dv.setUint32(28, rate * 2, true);
    dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true);
    head.set(new TextEncoder().encode('data'), 36);
    dv.setUint32(40, data, true);
    const wav = new Uint8Array(44 + data);
    wav.set(head);
    expect(await probeAsset(wav)).toEqual({ mime: 'audio/wav', kind: 'audio', durationMs: 500 });
  });
});
