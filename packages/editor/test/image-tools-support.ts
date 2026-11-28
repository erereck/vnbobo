/**
 * Apoio dos testes das FERRAMENTAS DE IMAGEM (M1): o motor (`engine.ts`) com dependências de NODE — PNG pelo
 * `png.ts` com o `zlib` do Node, o resto pelo `sharp` (como o servidor), sem prévia (não há canvas) e SHA-256 do
 * `node:crypto`. Imagens SINTÉTICAS (`image-tools-synth.ts`) viram PNG aqui. Nada de conteúdo dos jogos.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { deflateSync, inflateSync } from 'node:zlib';
import type { DecodedImage, EngineDeps } from '../src/image-tools/engine.ts';
import { decodePng, encodePng, isPng, type ZlibFn } from '../src/image-tools/png.ts';
import type { SynthImage } from './image-tools-synth.ts';

interface SharpInstance {
  ensureAlpha(): SharpInstance;
  toColourspace(c: string): SharpInstance;
  png(o?: Record<string, unknown>): SharpInstance;
  webp(o?: Record<string, unknown>): SharpInstance;
  jpeg(o?: Record<string, unknown>): SharpInstance;
  raw(o?: Record<string, unknown>): SharpInstance;
  toBuffer(o: {
    resolveWithObject: true;
  }): Promise<{ data: Buffer; info: { width: number; height: number; channels: number } }>;
  toBuffer(): Promise<Buffer>;
  metadata(): Promise<{
    width?: number;
    height?: number;
    channels?: number;
    hasAlpha?: boolean;
    density?: number;
    format?: string;
    isProgressive?: boolean;
    bitsPerSample?: number;
  }>;
}
type SharpFn = (
  input?: Uint8Array | Buffer,
  o?: { raw: { width: number; height: number; channels: number } },
) => SharpInstance;

export const sharp = createRequire(import.meta.url)('sharp') as SharpFn;

export const nodeInflate: ZlibFn = async (d) => new Uint8Array(inflateSync(d));
export const nodeDeflate: ZlibFn = async (d) => new Uint8Array(deflateSync(d, { level: 6 }));

/** RGBA cru (alfa direto) pelo `sharp` — o que o servidor lê (`toColourspace('srgb').ensureAlpha()`). */
export async function sharpRgba(bytes: Uint8Array): Promise<{ rgba: Uint8Array; w: number; h: number }> {
  const r = await sharp(bytes)
    .toColourspace('srgb')
    .ensureAlpha()
    .raw({ depth: 'uchar' })
    .toBuffer({ resolveWithObject: true });
  return { rgba: new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.length), w: r.info.width, h: r.info.height };
}

/** RGBA → PNG pelo `sharp` (para conferir o decodificador contra outro codificador). */
export async function sharpPng(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  channels = 4,
  png: Record<string, unknown> = {},
): Promise<Uint8Array> {
  const b = await sharp(
    rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
    { raw: { width: w, height: h, channels } },
  )
    .png(png)
    .toBuffer();
  return new Uint8Array(b);
}

export const sha256Hex = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/** As dependências do motor em Node (sem canvas: prévia `null`). */
export function nodeDeps(): EngineDeps & { decoded: string[] } {
  const decoded: string[] = [];
  return {
    decoded,
    async decode(blob: Blob, purpose: 'edit' | 'bake'): Promise<DecodedImage> {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (isPng(bytes)) {
        const d = await decodePng(bytes, nodeInflate);
        if (d) {
          decoded.push(`png:${purpose}`);
          return { ...d, exact: true };
        }
      }
      decoded.push(`sharp:${purpose}`);
      const r = await sharpRgba(bytes);
      return {
        w: r.w,
        h: r.h,
        rgba: new Uint8ClampedArray(r.rgba.buffer, r.rgba.byteOffset, r.rgba.byteLength),
        hasAlpha: true,
        exact: false,
        colorChunks: [],
      };
    },
    preview: async () => null,
    encode: (rgba, w, h, extra) =>
      encodePng(rgba, w, h, nodeDeflate, { colorChunks: extra.colorChunks, ...(extra.dpi ? { dpi: extra.dpi } : {}) }),
    sha256: async (b) => sha256Hex(b),
    now: () => performance.now(),
  };
}

/** Imagem sintética → PNG (RGB quando opaca). */
export function synthPng(img: SynthImage): Promise<Uint8Array> {
  return encodePng(img.rgba, img.w, img.h, nodeDeflate);
}
