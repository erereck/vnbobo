/**
 * Decodificar imagens NO NAVEGADOR para a troca de artes (A1): a assinatura (`signature.ts`) recebe os pixels já
 * reduzidos a `decodeMaxSide` e o SVG é desenhado num canvas (para a assinatura e, ao aplicar, no tamanho que o jogo
 * pede — `apply.ts`). Conferido no Edge (`e2e/F7-A1-swap.ts`); nos testes do Node o mesmo papel é do `sharp`.
 *
 * - raster: `createImageBitmap` (orientação EXIF aplicada, sem pré-multiplicar o alfa e sem converter cor), reduzido
 *   com `resizeQuality: 'high'`, lido por `getImageData`;
 * - SVG: `<img>` com URL `blob:` (só na janela — num Worker não há `Image`) desenhado num canvas do tamanho pedido.
 *   O SVG do PowerPoint pode embutir imagens (`data:`), e o navegador desenha; um SVG que aponta para arquivos de
 *   fora não carrega nada (a URL `blob:` não tem base) — fica sem essas partes, nunca busca na rede.
 */
import type { DecodedImage, ImageDecode } from './analyze.ts';
import type { RasterizeSvg } from './apply.ts';
import { svgSize } from './analyze.ts';
import { decodeSize } from './signature.ts';

type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Canvas `w × h` (OffscreenCanvas quando existe; senão o do documento). */
function canvasOf(w: number, h: number): { ctx: Canvas2D; toPng(): Promise<Blob> } {
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('canvas indisponível');
    return { ctx, toPng: () => c.convertToBlob({ type: 'image/png' }) };
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas indisponível');
  return {
    ctx,
    toPng: () =>
      new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('PNG não gerado'))), 'image/png')),
  };
}

const own = (b: Uint8Array): Uint8Array<ArrayBuffer> => b as Uint8Array<ArrayBuffer>;

/** Raster: decodifica, reduz e lê os pixels. */
async function decodeRaster(bytes: Uint8Array, maxSide: number): Promise<DecodedImage> {
  const opts: ImageBitmapOptions = {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
    imageOrientation: 'from-image',
  };
  const full = await createImageBitmap(new Blob([own(bytes)]), opts);
  const natural = { w: full.width, h: full.height };
  const ds = decodeSize(natural, maxSide);
  let bmp = full;
  if (ds.w !== natural.w || ds.h !== natural.h) {
    bmp = await createImageBitmap(full, { ...opts, resizeWidth: ds.w, resizeHeight: ds.h, resizeQuality: 'high' });
    full.close();
  }
  try {
    const { ctx } = canvasOf(ds.w, ds.h);
    ctx.clearRect(0, 0, ds.w, ds.h);
    ctx.drawImage(bmp, 0, 0);
    return { pixels: { data: ctx.getImageData(0, 0, ds.w, ds.h).data, w: ds.w, h: ds.h }, natural };
  } finally {
    bmp.close();
  }
}

/** Carrega um SVG num `<img>` (só na janela). */
async function svgImage(bytes: Uint8Array): Promise<HTMLImageElement> {
  if (typeof Image === 'undefined' || typeof URL === 'undefined') {
    throw new Error('o desenho vetorial só abre na janela do editor');
  }
  const url = URL.createObjectURL(new Blob([own(bytes)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Desenha um SVG em `w × h` px (fundo transparente). */
async function drawSvg(bytes: Uint8Array, w: number, h: number): Promise<{ ctx: Canvas2D; toPng(): Promise<Blob> }> {
  const img = await svgImage(bytes);
  const c = canvasOf(w, h);
  c.ctx.clearRect(0, 0, w, h);
  c.ctx.imageSmoothingQuality = 'high';
  c.ctx.drawImage(img, 0, 0, w, h);
  return c;
}

/** O `ImageDecode` do navegador. */
export const browserDecode: ImageDecode = async (bytes, kind, maxSide) => {
  if (kind === 'raster') return decodeRaster(bytes, maxSide);
  const natural = svgSize(new TextDecoder().decode(bytes));
  if (!natural) throw new Error('SVG sem tamanho');
  const ds = decodeSize(natural, maxSide);
  const { ctx } = await drawSvg(bytes, ds.w, ds.h);
  return { pixels: { data: ctx.getImageData(0, 0, ds.w, ds.h).data, w: ds.w, h: ds.h }, natural };
};

/** O `RasterizeSvg` do navegador: o SVG desenhado em `w × h`, como PNG. */
export const browserRasterize: RasterizeSvg = async (svg, w, h) => {
  const c = await drawSvg(svg, w, h);
  return new Uint8Array(await (await c.toPng()).arrayBuffer());
};
