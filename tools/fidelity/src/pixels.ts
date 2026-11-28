/**
 * Pixels (DECISOES #19: só ORDENAM suspeitos). Duas medidas por slide:
 * - `diff` (métrica oficial, `compareImages` 640×360, `threshold` 0,1) — continuidade com a F0;
 * - `diffLow`: as duas imagens reduzidas para 160×90 (média de área) e comparadas com limiar
 *   tolerante — antisserrilhado, fonte substituta e meio pixel de deslocamento somem; objeto
 *   faltando, cor trocada ou caixa fora do lugar continuam. A máscara de baixa resolução também
 *   serve para atribuir a diferença a objetos (região) e achar manchas sem objeto nosso.
 */
import { readFileSync } from 'node:fs';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import type { Rect } from '@vnbobo/format';
import { FIDELITY_DEFAULTS, SANITY_CONFIG } from './config.ts';

export interface ImageCompareResult {
  diffPixels: number;
  /** Fração de pixels diferentes (0 = idêntico). */
  diff: number;
  /** Imagem de diferença (PNG). */
  diffPng: Uint8Array;
}

/**
 * Compara duas imagens PNG do MESMO tamanho (a captura é redimensionada antes, se preciso).
 * É a métrica oficial de fidelidade (continuidade com a F0).
 */
export function compareImages(
  a: Uint8Array,
  b: Uint8Array,
  threshold: number = FIDELITY_DEFAULTS.threshold,
): ImageCompareResult {
  const pa = PNG.sync.read(Buffer.from(a));
  const pb = PNG.sync.read(Buffer.from(b));
  if (pa.width !== pb.width || pa.height !== pb.height) {
    throw new Error(`Tamanhos diferentes: ${pa.width}×${pa.height} vs ${pb.width}×${pb.height}`);
  }
  const out = new PNG({ width: pa.width, height: pa.height });
  const diffPixels = pixelmatch(pa.data, pb.data, out.data, pa.width, pa.height, { threshold });
  return { diffPixels, diff: diffPixels / (pa.width * pa.height), diffPng: PNG.sync.write(out) };
}

/** Máscara de diferença em baixa resolução. */
export interface LowMask {
  w: number;
  h: number;
  /** 1 = célula diferente. */
  cells: Uint8Array;
  /** pt por célula (x, y). */
  cellW: number;
  cellH: number;
  diff: number;
}

async function lowRgba(png: Uint8Array, w: number, h: number): Promise<Uint8Array> {
  const { data } = await sharp(Buffer.from(png))
    .resize(w, h, { fit: 'fill', kernel: 'cubic' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** Compara em baixa resolução (tolerante). `stage` em pt para converter células. */
export async function compareLow(
  shot: Uint8Array,
  ref: Uint8Array,
  stage: { w: number; h: number } = SANITY_CONFIG.stage,
): Promise<LowMask & { png: Uint8Array }> {
  const { lowW: w, lowH: h, lowThreshold } = SANITY_CONFIG.pixel;
  const [a, b] = await Promise.all([lowRgba(shot, w, h), lowRgba(ref, w, h)]);
  const out = new Uint8Array(w * h * 4);
  // `diffMask`: só as células diferentes são pintadas (alfa > 0); antisserrilhado conta (na
  // baixa resolução a detecção de AA não tem sentido)
  pixelmatch(a, b, out, w, h, { threshold: lowThreshold, includeAA: true, diffMask: true });
  const cells = new Uint8Array(w * h);
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    if ((out[i * 4 + 3] ?? 0) > 0) {
      cells[i] = 1;
      n++;
    }
  }
  const png = new PNG({ width: w, height: h });
  png.data.set(out);
  return { w, h, cells, cellW: stage.w / w, cellH: stage.h / h, diff: n / (w * h), png: PNG.sync.write(png) };
}

/** Células cobertas por uma caixa (pt), recortada ao palco. */
function cellsOf(mask: LowMask, r: Rect): { x0: number; y0: number; x1: number; y1: number } | null {
  const x0 = Math.max(0, Math.floor(r.x / mask.cellW));
  const y0 = Math.max(0, Math.floor(r.y / mask.cellH));
  const x1 = Math.min(mask.w, Math.ceil((r.x + r.w) / mask.cellW));
  const y1 = Math.min(mask.h, Math.ceil((r.y + r.h) / mask.cellH));
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
}

/** Fração de células diferentes dentro de uma caixa (pt) e quantas células ela tem. */
export function regionDiff(mask: LowMask, r: Rect): { frac: number; cells: number } {
  const c = cellsOf(mask, r);
  if (!c) return { frac: 0, cells: 0 };
  let n = 0;
  let d = 0;
  for (let y = c.y0; y < c.y1; y++)
    for (let x = c.x0; x < c.x1; x++) {
      n++;
      d += mask.cells[y * mask.w + x] ?? 0;
    }
  return { frac: n ? d / n : 0, cells: n };
}

/** Mancha de diferença (componente conexa 8-vizinha). */
export interface Blob {
  cells: number;
  /** Caixa (pt). */
  box: Rect;
}

export function diffBlobs(mask: LowMask, minCells: number = SANITY_CONFIG.pixel.minBlobCells): Blob[] {
  const seen = new Uint8Array(mask.w * mask.h);
  const out: Blob[] = [];
  const stack: number[] = [];
  for (let i = 0; i < mask.cells.length; i++) {
    if (!mask.cells[i] || seen[i]) continue;
    let n = 0;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop() as number;
      const x = k % mask.w;
      const y = (k - x) / mask.w;
      n++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= mask.w || ny >= mask.h) continue;
          const j = ny * mask.w + nx;
          if (mask.cells[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
    }
    if (n >= minCells)
      out.push({
        cells: n,
        box: { x: x0 * mask.cellW, y: y0 * mask.cellH, w: (x1 - x0 + 1) * mask.cellW, h: (y1 - y0 + 1) * mask.cellH },
      });
  }
  return out.sort((a, b) => b.cells - a.cells);
}

/** Fração de células diferentes numa FAIXA: dentro de `outer` e fora de `inner` (pt). */
export function bandDiff(mask: LowMask, outer: Rect, inner: Rect): { frac: number; cells: number } {
  const c = cellsOf(mask, outer);
  if (!c) return { frac: 0, cells: 0 };
  const i = cellsOf(mask, inner);
  let n = 0;
  let d = 0;
  for (let y = c.y0; y < c.y1; y++)
    for (let x = c.x0; x < c.x1; x++) {
      if (i && x >= i.x0 + 1 && x < i.x1 - 1 && y >= i.y0 + 1 && y < i.y1 - 1) continue;
      n++;
      d += mask.cells[y * mask.w + x] ?? 0;
    }
  return { frac: n ? d / n : 0, cells: n };
}

/** Imagem decodificada (RGBA). */
export interface RgbaImage {
  w: number;
  h: number;
  data: Uint8Array;
}

/** Lê PNG/WebP/JPEG como RGBA no tamanho `w`×`h` (padrão 640×360). */
export async function readRgba(
  file: string | Uint8Array,
  w: number = FIDELITY_DEFAULTS.viewport.w,
  h: number = FIDELITY_DEFAULTS.viewport.h,
): Promise<RgbaImage> {
  // bytes, não o caminho: no Windows a libvips mantém o arquivo aberto (rename/rm falham depois)
  const src = typeof file === 'string' ? readFileSync(file) : Buffer.from(file);
  const { data, info } = await sharp(src)
    .resize(w, h, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

function pxBox(
  img: RgbaImage,
  r: Rect,
  stage: { w: number; h: number },
): { x0: number; y0: number; x1: number; y1: number } | null {
  const kx = img.w / stage.w;
  const ky = img.h / stage.h;
  const x0 = Math.max(0, Math.floor(r.x * kx));
  const y0 = Math.max(0, Math.floor(r.y * ky));
  const x1 = Math.min(img.w, Math.ceil((r.x + r.w) * kx));
  const y1 = Math.min(img.h, Math.ceil((r.y + r.h) * ky));
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
}

/** Cor média (RGB) de uma caixa (pt) e a diferença média por pixel (0..255) entre duas imagens. */
export function regionColor(
  a: RgbaImage,
  b: RgbaImage,
  r: Rect,
  stage: { w: number; h: number },
): { meanA: [number, number, number]; meanB: [number, number, number]; dMean: number; dPixel: number } | null {
  const c = pxBox(a, r, stage);
  if (!c || a.w !== b.w || a.h !== b.h) return null;
  const sa = [0, 0, 0];
  const sb = [0, 0, 0];
  let dp = 0;
  let n = 0;
  for (let y = c.y0; y < c.y1; y++)
    for (let x = c.x0; x < c.x1; x++) {
      const i = (y * a.w + x) * 4;
      let d2 = 0;
      for (let k = 0; k < 3; k++) {
        const va = a.data[i + k] as number;
        const vb = b.data[i + k] as number;
        (sa[k] as number) += va;
        (sb[k] as number) += vb;
        d2 += (va - vb) * (va - vb);
      }
      dp += Math.sqrt(d2 / 3);
      n++;
    }
  if (!n) return null;
  const meanA = sa.map((v) => Math.round(v / n)) as [number, number, number];
  const meanB = sb.map((v) => Math.round(v / n)) as [number, number, number];
  const dMean = Math.sqrt(((meanA[0] - meanB[0]) ** 2 + (meanA[1] - meanB[1]) ** 2 + (meanA[2] - meanB[2]) ** 2) / 3);
  return { meanA, meanB, dMean: Math.round(dMean * 10) / 10, dPixel: Math.round((dp / n) * 10) / 10 };
}

/** Recorte (pt) de uma imagem decodificada, gravado como PNG (ampliado ×2 quando pequeno). */
export async function writeCrop(
  img: RgbaImage,
  r: Rect,
  stage: { w: number; h: number },
  file: string,
  margin = 6,
): Promise<boolean> {
  const c = pxBox(img, { x: r.x - margin, y: r.y - margin, w: r.w + 2 * margin, h: r.h + 2 * margin }, stage);
  if (!c) return false;
  const width = c.x1 - c.x0;
  const height = c.y1 - c.y0;
  let pipe = sharp(Buffer.from(img.data), { raw: { width: img.w, height: img.h, channels: 4 } }).extract({
    left: c.x0,
    top: c.y0,
    width,
    height,
  });
  if (Math.max(width, height) < 160) pipe = pipe.resize(width * 2, height * 2, { kernel: 'nearest' });
  await pipe.png().toFile(file);
  return true;
}

/** Área da interseção de duas caixas. */
export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Garante 640×360 (a captura já sai assim; renders de outro tamanho são reduzidos). */
export async function normalizePng(png: Uint8Array, w: number, h: number): Promise<Uint8Array> {
  const meta = await sharp(Buffer.from(png)).metadata();
  if (meta.width === w && meta.height === h) return png;
  const out = await sharp(Buffer.from(png)).resize(w, h, { fit: 'fill' }).png().toBuffer();
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

/** Recorte (pt → px da imagem 640×360) de uma imagem, ampliado por `margin` pt. */
export async function cropPng(
  png: Uint8Array,
  box: Rect,
  stage: { w: number; h: number },
  margin = 8,
): Promise<Uint8Array> {
  const meta = await sharp(Buffer.from(png)).metadata();
  const W = meta.width ?? 640;
  const H = meta.height ?? 360;
  const k = W / stage.w;
  const left = Math.max(0, Math.floor((box.x - margin) * k));
  const top = Math.max(0, Math.floor((box.y - margin) * k));
  const right = Math.min(W, Math.ceil((box.x + box.w + margin) * k));
  const bottom = Math.min(H, Math.ceil((box.y + box.h + margin) * k));
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  const out = await sharp(Buffer.from(png)).extract({ left, top, width, height }).png().toBuffer();
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}
