/**
 * As dependências de VERDADE do motor das ferramentas de imagem (`engine.ts`), no Worker (ou na página, sem Worker):
 * canvas fora da tela (`OffscreenCanvas`), `createImageBitmap`, `CompressionStream` e `crypto.subtle`.
 *
 * Decodificar:
 * - PNG não entrelaçado → `png.ts` (EXATO: sem a pré-multiplicação do canvas; os pedaços de cor do original ficam
 *   para a saída);
 * - o resto (JPEG, GIF — o 1º quadro —, WebP, BMP, PNG entrelaçado) → `createImageBitmap(blob, { premultiplyAlpha:
 *   'none', imageOrientation: 'from-image', colorSpaceConversion })` + `getImageData`. Para EDITAR (remover fundo) a
 *   cor é a que o navegador mostra (`default`: um JPEG com perfil de cor sai em sRGB, igual à tela); para ASSAR as
 *   cores da pasta (`bake`), a cor do arquivo (`none`) — a mesma que o servidor (`sharp`) lê.
 */
import { decodePng, encodePng, isPng, streamDeflate, streamInflate } from './png.ts';
import type { DecodedImage, EngineDeps } from './engine.ts';
import type { PreviewSize } from './protocol.ts';

function canvas2d(w: number, h: number): OffscreenCanvasRenderingContext2D {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas 2D indisponível');
  return ctx;
}

async function decode(blob: Blob, purpose: 'edit' | 'bake', opts?: { canvas?: boolean }): Promise<DecodedImage> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (isPng(bytes) && !opts?.canvas) {
    const d = await decodePng(bytes, streamInflate);
    if (d) return { ...d, exact: true };
  }
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart]), {
    premultiplyAlpha: 'none',
    imageOrientation: 'from-image',
    colorSpaceConversion: purpose === 'bake' ? 'none' : 'default',
  });
  try {
    const ctx = canvas2d(bmp.width, bmp.height);
    ctx.drawImage(bmp, 0, 0);
    const data = ctx.getImageData(0, 0, bmp.width, bmp.height);
    let hasAlpha = false;
    for (let i = 3; i < data.data.length; i += 4) {
      if (data.data[i] !== 255) {
        hasAlpha = true;
        break;
      }
    }
    return { w: bmp.width, h: bmp.height, rgba: data.data, hasAlpha, exact: false, colorChunks: [] };
  } finally {
    bmp.close();
  }
}

async function preview(rgba: Uint8ClampedArray, w: number, h: number, size: PreviewSize): Promise<ImageBitmap | null> {
  if (typeof OffscreenCanvas !== 'function') return null;
  const k = Math.min(1, size.maxW / w, size.maxH / h);
  const pw = Math.max(1, Math.round(w * k));
  const ph = Math.max(1, Math.round(h * k));
  const full = canvas2d(w, h);
  full.putImageData(new ImageData(rgba as ImageDataArray, w, h), 0, 0);
  if (pw === w && ph === h) return (full.canvas as OffscreenCanvas).transferToImageBitmap();
  const small = new OffscreenCanvas(pw, ph);
  const sctx = small.getContext('2d');
  if (!sctx) return null;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(full.canvas as OffscreenCanvas, 0, 0, pw, ph);
  return small.transferToImageBitmap();
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const buf =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? (bytes.buffer as ArrayBuffer)
      : (bytes.slice().buffer as ArrayBuffer);
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  let s = '';
  for (let i = 0; i < d.length; i++) s += (d[i] as number).toString(16).padStart(2, '0');
  return s;
}

export function browserDeps(): EngineDeps {
  return {
    decode,
    preview,
    encode: (rgba, w, h, extra) =>
      encodePng(rgba, w, h, streamDeflate, {
        colorChunks: extra.colorChunks,
        ...(extra.dpi ? { dpi: extra.dpi } : {}),
      }),
    sha256,
    now: () => performance.now(),
  };
}
