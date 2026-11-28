import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ASSET_PIPELINE_DEFAULTS,
  applyColorOps,
  convertImage,
  ensureVariant,
  outputSize,
  pipelineSettings,
  sniff,
  stripJpegMetadata,
  type AssetReader,
  type ImageVariantRequest,
  type VariantContext,
} from '../src/index.ts';
import {
  animatedGif,
  assetEntry,
  bmp24,
  decodeRgba,
  exifSegment,
  jfifSegment,
  jpeg,
  png,
  rgbaOf,
  withJpegSegments,
  type PixelFn,
} from './helpers.ts';

const st = pipelineSettings();
const req = (w: number, h: number, extra: Partial<ImageVariantRequest> = {}): ImageVariantRequest => ({
  key: 'k',
  asset: 'a',
  maxPx: { w, h },
  ...extra,
});
/** Imagem "fotográfica" (ruído determinístico + gradiente) que comprime mal. */
const photo = (x: number, y: number): [number, number, number] => {
  const n = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
  const v = Math.abs(n) * 60;
  return [Math.min(255, ((x * 7) % 256) + v), Math.min(255, ((y * 5) % 256) + v), Math.min(255, ((x + y) * 3) % 256)];
};

describe('outputSize', () => {
  it('mantém a proporção cobrindo os dois lados; nunca amplia; teto do lado maior; limiar', () => {
    const o = { maxSidePx: 4096, resizeThreshold: 0.9 };
    expect(outputSize({ w: 1920, h: 1080 }, { w: 960, h: 540 }, o)).toEqual({ w: 960, h: 540 });
    // esticada fora da proporção: a altura manda
    expect(outputSize({ w: 1000, h: 1000 }, { w: 200, h: 600 }, o)).toEqual({ w: 600, h: 600 });
    expect(outputSize({ w: 100, h: 100 }, { w: 400, h: 400 }, o)).toBeNull();
    expect(outputSize({ w: 1000, h: 500 }, { w: 950, h: 475 }, o)).toBeNull(); // 95 %: não vale
    expect(outputSize({ w: 8000, h: 2000 }, { w: 9000, h: 9000 }, o)).toEqual({ w: 4096, h: 1024 });
  });
});

describe('convertImage (sem cache)', () => {
  it('BMP 1920×1080 → WebP q80 no tamanho exibido (960×540), sem alfa', async () => {
    const bmp = bmp24(1920, 1080, photo);
    const r = await convertImage(bmp, req(960, 540), st);
    expect(r.meta).toMatchObject({ mime: 'image/webp', ext: 'webp', w: 960, h: 540, encoder: 'webp' });
    expect(sniff(r.data)?.mime).toBe('image/webp');
    const m = await sharp(r.data).metadata();
    expect([m.width, m.height, m.hasAlpha]).toEqual([960, 540, false]);
    expect(r.data.length).toBeLessThan(bmp.length / 10);
  });

  it('JPEG menor que o WebP é mantido (sem EXIF); com redimensionamento, não', async () => {
    const small = await jpeg(400, 300, photo, 20);
    const withExif = withJpegSegments(small, [jfifSegment(1, 72, 72), exifSegment(72, 72, 2)]);
    const r = await convertImage(withExif, req(400, 300), st);
    expect(r.meta.encoder).toBe('jpeg-original');
    expect(r.meta.mime).toBe('image/jpeg');
    expect(Buffer.from(r.data).includes('GPS-PRIVADO')).toBe(false);
    expect(Buffer.from(r.data).includes('Exif')).toBe(false);
    expect(r.data.length).toBeLessThan(withExif.length);
    const resized = await convertImage(withExif, req(100, 75), st);
    expect(resized.meta).toMatchObject({ mime: 'image/webp', w: 100, h: 75 });
  });

  it('stripJpegMetadata: recusa orientação EXIF ≠ 1; mantém JFIF', async () => {
    const base = await jpeg(16, 16, photo);
    expect(stripJpegMetadata(withJpegSegments(base, [exifSegment(72, 72, 2, 6)]))).toBeNull();
    const kept = stripJpegMetadata(withJpegSegments(base, [jfifSegment(1, 96, 96), exifSegment(72, 72, 2, 1)]));
    expect(kept && Buffer.from(kept).includes('JFIF')).toBe(true);
    expect(kept && Buffer.from(kept).includes('Exif')).toBe(false);
    expect(stripJpegMetadata(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('stripJpegMetadata: corta depois do EOI, tira MPF/JFXX/miniatura do JFIF, mantém ICC; pixels idênticos', async () => {
    const seg = (marker: number, payload: number[]): number[] => [
      0xff,
      marker,
      ((payload.length + 2) >> 8) & 255,
      (payload.length + 2) & 255,
      ...payload,
    ];
    const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
    // JFIF com miniatura 2×1 (6 bytes RGB "privados"), JFXX, ICC, MPF; e lixo depois do EOI
    const jfifThumb = seg(0xe0, [...ascii('JFIF\0'), 1, 2, 1, 0, 72, 0, 72, 2, 1, ...ascii('MINIAT')]);
    const jfxx = seg(0xe0, [...ascii('JFXX\0'), 0x10, ...ascii('THUMB-PRIVADO')]);
    const icc = seg(0xe2, [...ascii('ICC_PROFILE\0'), 1, 1, ...ascii('perfil')]);
    const mpf = seg(0xe2, [...ascii('MPF\0'), ...ascii('II*\0SEGUNDA-IMAGEM')]);
    for (const progressive of [false, true]) {
      const base = new Uint8Array(
        await sharp(rgbaOf(64, 48, photo), { raw: { width: 64, height: 48, channels: 4 } })
          .removeAlpha()
          .jpeg({ quality: 70, progressive })
          .toBuffer(),
      );
      const dirty = withJpegSegments(base, [jfifThumb, jfxx, icc, mpf]);
      const trailer = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 8, ...ascii('Exif\0\0'), ...ascii('GPS-PRIVADO')]);
      const withTrailer = new Uint8Array([...dirty, ...trailer]);
      const out = stripJpegMetadata(withTrailer);
      expect(out).not.toBeNull();
      const text = Buffer.from(out as Uint8Array).toString('latin1');
      for (const secret of ['MINIAT', 'THUMB-PRIVADO', 'SEGUNDA-IMAGEM', 'GPS-PRIVADO', 'JFXX', 'MPF'])
        expect(text.includes(secret)).toBe(false);
      expect(text.includes('ICC_PROFILE')).toBe(true);
      expect(text.includes('JFIF')).toBe(true);
      const o = out as Uint8Array;
      expect([o[o.length - 2], o[o.length - 1]]).toEqual([0xff, 0xd9]);
      // o perfil inserido é falso: compara os dados comprimidos decodificados sem aplicar o ICC
      const a = await sharp(base, { ignoreIcc: true }).raw().toBuffer();
      const b = await sharp(o, { ignoreIcc: true }).raw().toBuffer();
      expect(b.equals(a)).toBe(true);
    }
    // truncado (sem EOI) → não mantém o original
    const t = await jpeg(16, 16, photo);
    expect(stripJpegMetadata(t.subarray(0, t.length - 40))).toBeNull();
  });

  it('stripJpegMetadata: só SOF0/1/2 de 8 bits (sem perdas, 12 bits e aritmético o navegador não abre)', async () => {
    const base = await jpeg(16, 16, photo);
    let sof = -1;
    for (let o = 2; o + 4 <= base.length;) {
      const m = base[o + 1] as number;
      if (m === 0xc0) {
        sof = o;
        break;
      }
      o += 2 + (((base[o + 2] as number) << 8) | (base[o + 3] as number));
    }
    expect(sof).toBeGreaterThan(0);
    const variant = (marker: number, precision = 8): Uint8Array => {
      const b = new Uint8Array(base);
      b[sof + 1] = marker;
      b[sof + 4] = precision;
      return b;
    };
    for (const ok of [0xc0, 0xc1, 0xc2]) expect(stripJpegMetadata(variant(ok))).not.toBeNull();
    // SOF3 (sem perdas), SOF5–7 (hierárquico), SOF9–11 e SOF13–15 (aritmético)
    for (const bad of [0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])
      expect(stripJpegMetadata(variant(bad))).toBeNull();
    expect(stripJpegMetadata(variant(0xc0, 12))).toBeNull(); // 12 bits
    expect(stripJpegMetadata(variant(0xc1, 12))).toBeNull();
  });

  it('PNG todo opaco perde o canal alpha; PNG com transparência mantém', async () => {
    const opaque = await png(600, 400, photo);
    const r = await convertImage(opaque, req(600, 400), st);
    expect((await sharp(r.data).metadata()).hasAlpha).toBe(false);
    const holey = await png(600, 400, (x, y) => [...photo(x, y), x < 10 ? 0 : 255] as [number, number, number, number]);
    const r2 = await convertImage(holey, req(600, 400), st);
    expect((await sharp(r2.data).metadata()).hasAlpha).toBe(true);
  });

  it('imagem pequena chapada: WebP sem perdas quando é menor (pixels idênticos)', async () => {
    const flat = await png(64, 64, (x) => (x < 32 ? [255, 0, 0] : [0, 0, 255]));
    const r = await convertImage(flat, req(64, 64), st);
    expect(r.meta.encoder).toBe('webp-lossless');
    const d = await decodeRgba(r.data);
    expect([...d.data.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...d.data.subarray(40 * 4, 40 * 4 + 4)]).toEqual([0, 0, 255, 255]);
  });

  it('clrChange assado ANTES de redimensionar: branco vira transparente, sem halo rosado na borda', async () => {
    const W = 200;
    const px: PixelFn = (x, y) => (x >= 50 && x < 150 && y >= 50 && y < 150 ? [200, 0, 0] : [255, 255, 255]);
    const op = [{ op: 'clrChange' as const, from: '#FFFFFF', to: '#FFFFFF00' }];
    const r = await convertImage(await png(W, W, px), req(100, 100, { colorOps: op }), st);
    expect(r.meta).toMatchObject({ w: 100, h: 100 });
    const d = await decodeRgba(r.data);
    expect(d.data[3]).toBe(0); // canto
    const c = (50 * 100 + 50) * 4;
    expect(d.data[c + 3]).toBe(255); // centro vermelho opaco
    expect(d.data[c] as number).toBeGreaterThan(180);
    // Halo = pixel OPACO com verde (vermelho misturado com o branco): só aparece se o filtro de
    // redimensionamento vê o branco antes de ele virar transparente.
    const halo = (rgba: Uint8Array): number => {
      let n = 0;
      for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] === 255 && (rgba[i + 1] as number) > 30) n++;
      return n;
    };
    expect(halo(d.data)).toBe(0);
    // controle: a ordem ERRADA (redimensiona e depois troca a cor) deixa um anel rosado opaco
    const resizedFirst = new Uint8Array(
      await sharp(rgbaOf(W, W, px), { raw: { width: W, height: W, channels: 4 } })
        .resize(100, 100, { fit: 'fill', kernel: 'lanczos3' })
        .raw()
        .toBuffer(),
    );
    expect(halo(applyColorOps(resizedFirst, op, { clrChangeTolerance: 1 }))).toBeGreaterThan(100);
  });

  it('colorOps em PNG cinza (1 canal) e PNG de 16 bits: convertidos para RGBA 8 bits antes', async () => {
    const gray = new Uint8Array(
      await sharp(new Uint8Array(16).fill(255), { raw: { width: 4, height: 4, channels: 1 } })
        .png()
        .toBuffer(),
    );
    const op = [{ op: 'clrChange' as const, from: '#FFFFFF', to: '#FFFFFF00' }];
    const r1 = await decodeRgba((await convertImage(gray, req(4, 4, { colorOps: op }), st)).data);
    expect(r1.data[3]).toBe(0);
    const rgb16 = new Uint8Array(
      await sharp(new Uint8Array(4 * 4 * 3).fill(255), { raw: { width: 4, height: 4, channels: 3 } })
        .toColourspace('rgb16')
        .png()
        .toBuffer(),
    );
    const r2 = await decodeRgba((await convertImage(rgb16, req(4, 4, { colorOps: [{ op: 'grayscale' }] }), st)).data);
    expect([...r2.data.subarray(0, 4)]).toEqual([255, 255, 255, 255]);
  });

  it('BMP com colorOps (duotone)', async () => {
    const bmp = bmp24(8, 8, () => [255, 255, 255]);
    const r = await convertImage(
      bmp,
      req(8, 8, { colorOps: [{ op: 'duotone', dark: '#000000', light: '#00FF00' }] }),
      st,
    );
    const d = await decodeRgba(r.data);
    expect([...d.data.subarray(0, 4)]).toEqual([0, 255, 0, 255]);
  });

  it('GIF animado → WebP animado com o mesmo número de quadros e tempos (≤ 10 ms → 100 ms)', async () => {
    const gif = await animatedGif(
      40,
      30,
      [
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0, 0, 255, 255],
      ],
      [0, 50, 200],
    );
    const r = await convertImage(gif, req(20, 15), st);
    expect(r.meta).toMatchObject({ mime: 'image/webp', w: 20, h: 15, frames: 3 });
    expect(r.meta.encoder).toMatch(/^webp-animated/);
    const m = await sharp(r.data, { animated: true }).metadata();
    expect(m.pages).toBe(3);
    expect(m.pageHeight).toBe(15);
    expect(m.delay).toEqual([100, 50, 200]);
    expect(m.loop).toBe(0);
  });

  it('GIF animado com colorOps E redimensionado: continua animado, quadro a quadro, sem misturar quadros', async () => {
    const gif = await animatedGif(
      40,
      30,
      [
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0, 0, 255, 255],
      ],
      [100, 200, 300],
    );
    const frameTopLeft = async (data: Uint8Array): Promise<number[][]> => {
      const r = await sharp(data, { animated: true }).raw().toBuffer({ resolveWithObject: true });
      const ph = r.info.pageHeight ?? r.info.height;
      const ch = r.info.channels;
      return [0, 1, 2].map((f) => [...r.data.subarray(f * ph * r.info.width * ch, f * ph * r.info.width * ch + 3)]);
    };
    for (const colorOps of [[{ op: 'grayscale' as const }], undefined]) {
      const r = await convertImage(gif, req(20, 15, colorOps ? { colorOps } : {}), st);
      expect(r.meta).toMatchObject({ w: 20, h: 15, frames: 3 });
      const m = await sharp(r.data, { animated: true }).metadata();
      expect([m.pages, m.width, m.pageHeight, m.loop]).toEqual([3, 20, 15, 0]);
      expect(m.delay).toEqual([100, 200, 300]);
      // 1ª linha de cada quadro: a cor do PRÓPRIO quadro (o filtro não atravessa a borda)
      const px = await frameTopLeft(r.data);
      expect(px).toEqual(
        colorOps
          ? [
              [75, 75, 75],
              [150, 150, 150],
              [28, 28, 28],
            ]
          : [
              [255, 0, 0],
              [0, 255, 0],
              [0, 0, 255],
            ],
      );
    }
  });

  it('SVG usado como imagem: rasterizado no tamanho exibido', async () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="5"><rect width="10" height="5" fill="#00f"/></svg>',
    );
    const r = await convertImage(svg, req(200, 100), st);
    expect(r.meta).toMatchObject({ mime: 'image/webp', w: 200, h: 100 });
  });

  it('não imagem → erro claro', async () => {
    await expect(convertImage(new Uint8Array([0xd7, 0xcd, 0xc6, 0x9a, 0, 0]), req(10, 10), st)).rejects.toThrow(
      /não é imagem publicável/,
    );
  });
});

describe('cache: segunda execução não reprocessa (mesmo hash + parâmetros)', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vnbobo-assets-cache-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('acerta o cache, muda com parâmetros/bytes e compartilha conversões simultâneas', async () => {
    const bytes = bmp24(300, 200, photo);
    let reads = 0;
    const read: AssetReader = async () => {
      reads++;
      return bytes;
    };
    const ctx: VariantContext = { cacheDir: dir, settings: pipelineSettings(), read };
    const entry = assetEntry('a', { mime: 'image/bmp', w: 300, h: 200 });
    const first = await ensureVariant(req(150, 100), entry, ctx);
    expect(first.cached).toBe(false);
    const t1 = (await stat(first.path)).mtimeMs;
    const again = await ensureVariant(req(150, 100), entry, ctx);
    expect(again.cached).toBe(true);
    expect(again.path).toBe(first.path);
    expect((await stat(again.path)).mtimeMs).toBe(t1);
    expect(await readFile(again.path)).toEqual(await readFile(first.path));
    expect(reads).toBe(2);
    // outro tamanho = outra entrada
    const other = await ensureVariant(req(75, 50), entry, ctx);
    expect(other.cached).toBe(false);
    expect(other.path).not.toBe(first.path);
    // outra qualidade = outra entrada
    const q = await ensureVariant(req(150, 100), entry, { ...ctx, settings: pipelineSettings({ webpQuality: 50 }) });
    expect(q.cached).toBe(false);
    // simultâneas: UMA conversão de verdade (contada no conversor injetado)
    let conversions = 0;
    const counting: VariantContext = {
      ...ctx,
      convert: async (...args) => {
        conversions++;
        return convertImage(...args);
      },
    };
    const results = await Promise.all([1, 2, 3].map(() => ensureVariant(req(30, 20), entry, counting)));
    expect(conversions).toBe(1);
    expect(new Set(results.map((r) => r.path)).size).toBe(1);
    // e a seguinte vem do cache, sem converter
    expect((await ensureVariant(req(30, 20), entry, counting)).cached).toBe(true);
    expect(conversions).toBe(1);
    expect(ASSET_PIPELINE_DEFAULTS.webpQuality).toBe(80);
  });
});
