/**
 * Palco: posição pela arte útil e pela linha dos olhos (F8_DESENHO §3.4), imagens por `em=`, e a montagem dos objetos
 * do formato a partir dos itens do palco. Puro. Dono: F8.03a.
 */
import type { Rect } from '@vnbobo/format';
import { SCREENPLAY_CONFIG } from './constants.ts';
import type { CatalogImage } from './data.ts';
import type { StageSlotConfig } from './types.ts';

const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/**
 * Sprite na vaga: a CAIXA DA ARTE ÚTIL vai à altura útil da vaga e a LINHA DOS OLHOS à linha da vaga — nunca a borda
 * do PNG. Duas imagens com a mesma arte e margens diferentes saem com a arte útil igual no palco.
 */
export function placeCharacter(img: CatalogImage, slot: StageSlotConfig): Rect {
  const s = slot.alturaUtil / Math.max(1, img.art.h);
  return {
    x: r6(slot.x - (img.art.x + img.art.w / 2) * s),
    y: r6(slot.olhos - img.eyes * s),
    w: r6(img.w * s),
    h: r6(img.h * s),
  };
}

export interface PlaceImageOptions {
  readonly stageW: number;
  readonly stageH: number;
  /** `em=` em frações (centro; com `w`/`h`, o tamanho). */
  readonly em?: { readonly x: number; readonly y: number; readonly w?: number; readonly h?: number };
  readonly scale?: number;
  /** `larg=`/`alt=` em frações do palco (uma dimensão; a outra sai do arquivo). */
  readonly width?: number;
  readonly height?: number;
}

/** Imagem por `em=` (centro), tamanho do arquivo (1920 px = o palco), `escala=`, `larg=`/`alt=`. */
export function placeImage(img: CatalogImage, o: PlaceImageOptions): { box: Rect; distortion?: number } {
  const k = (o.stageW / SCREENPLAY_CONFIG.referencePxWidth) * (o.scale ?? 1);
  let w = img.w * k;
  let h = img.h * k;
  let distortion: number | undefined;
  const ratio = img.w / Math.max(1, img.h);
  if (o.em?.w !== undefined && o.em.h !== undefined) {
    w = o.em.w * o.stageW * (o.scale ?? 1);
    h = o.em.h * o.stageH * (o.scale ?? 1);
    const d = Math.abs(w / Math.max(1e-9, h) - ratio) / ratio;
    if (d > 0.02) distortion = d;
  } else if (o.width !== undefined) {
    w = o.width * o.stageW;
    h = w / ratio;
  } else if (o.height !== undefined) {
    h = o.height * o.stageH;
    w = h * ratio;
  }
  const cx = (o.em?.x ?? 0.5) * o.stageW;
  const cy = (o.em?.y ?? 0.5) * o.stageH;
  return {
    box: { x: r6(cx - w / 2), y: r6(cy - h / 2), w: r6(w), h: r6(h) },
    ...(distortion !== undefined ? { distortion } : {}),
  };
}

/** Caixa em frações (`em=x,y,l,a`, centro) → pt. */
export function boxFromFractions(
  em: { x: number; y: number; w: number; h: number },
  stageW: number,
  stageH: number,
): Rect {
  const w = em.w * stageW;
  const h = em.h * stageH;
  return { x: r6(em.x * stageW - w / 2), y: r6(em.y * stageH - h / 2), w: r6(w), h: r6(h) };
}

/** Linha dos olhos (y em pt do palco) de um sprite posto em `box`. */
export function eyeLineY(img: CatalogImage, box: Rect): number {
  return r6(box.y + img.eyes * (box.h / Math.max(1, img.h)));
}

/** Caixa da arte útil (pt do palco) de uma imagem posta em `box`. */
export function artBox(img: CatalogImage, box: Rect): Rect {
  const s = box.w / Math.max(1, img.w);
  return {
    x: r6(box.x + img.art.x * s),
    y: r6(box.y + img.art.y * s),
    w: r6(img.art.w * s),
    h: r6(img.art.h * (box.h / Math.max(1, img.h))),
  };
}
