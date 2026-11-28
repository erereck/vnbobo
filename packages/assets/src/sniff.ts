/**
 * Formato REAL de um arquivo pelos bytes iniciais (nunca pela extensão): os jogos têm
 * 41 BMPs com extensão .png e um JPEG chamado "1" na pasta de músicas.
 * Puro (sem Node/DOM): usado pelo importador e, no futuro, pelo editor no navegador.
 */
import type { AssetKind } from '@vnbobo/format';

/** Cabeçalho síncrono (dimensões, DPI, alfa declarado, animação) — também puro. */
export { readImageHeader, effectiveFrameDelay, type ImageHeader } from './header.ts';

export interface SniffResult {
  mime: string;
  /** Extensão canônica, sem ponto. */
  ext: string;
  kind: AssetKind;
}

function startsWith(b: Uint8Array, sig: readonly number[], offset = 0): boolean {
  if (b.length < offset + sig.length) return false;
  return sig.every((v, i) => b[offset + i] === v);
}

function ascii(b: Uint8Array, offset: number, length: number): string {
  let s = '';
  for (let i = offset; i < Math.min(b.length, offset + length); i++) s += String.fromCharCode(b[i] as number);
  return s;
}

function u16le(b: Uint8Array, o: number): number {
  return (b[o] as number) | ((b[o + 1] as number) << 8);
}

function u32le(b: Uint8Array, o: number): number {
  return (u16le(b, o) | (u16le(b, o + 2) << 16)) >>> 0;
}

/** GUID do cabeçalho ASF (`ASF_Header_Object`, 75B22630-668E-11CF-A6D9-00AA0062CE6C) — WMV/WMA. */
const ASF_GUID = [
  0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c,
] as const;

/** Versões do cabeçalho EOT (Embedded OpenType). */
const EOT_VERSIONS = new Set([0x00010000, 0x00020001, 0x00020002]);

/** Detecta o formato. `null` = desconhecido. */
export function sniff(bytes: Uint8Array): SniffResult | null {
  const b = bytes;
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { mime: 'image/png', ext: 'png', kind: 'image' };
  if (startsWith(b, [0xff, 0xd8, 0xff])) return { mime: 'image/jpeg', ext: 'jpg', kind: 'image' };
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a')
    return { mime: 'image/gif', ext: 'gif', kind: 'image' };
  if (ascii(b, 0, 2) === 'BM' && b.length >= 26) return { mime: 'image/bmp', ext: 'bmp', kind: 'image' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return { mime: 'image/webp', ext: 'webp', kind: 'image' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return { mime: 'audio/wav', ext: 'wav', kind: 'audio' };
  // JPEG XR / HD Photo (.wdp): "II" 0xBC
  if (startsWith(b, [0x49, 0x49, 0xbc])) return { mime: 'image/vnd.ms-photo', ext: 'wdp', kind: 'other' };
  // WMF "placeable" (cabeçalho Aldus) e WMF puro: METAHEADER com tipo 1 (memória) ou 2 (disco),
  // 9 palavras de cabeçalho e versão 0x0100/0x0300 — os 9 WMF dos jogos são deste tipo.
  if (startsWith(b, [0xd7, 0xcd, 0xc6, 0x9a])) return { mime: 'image/wmf', ext: 'wmf', kind: 'other' };
  if (
    b.length >= 18 &&
    (b[0] === 1 || b[0] === 2) &&
    b[1] === 0 &&
    u16le(b, 2) === 9 &&
    (u16le(b, 4) === 0x0100 || u16le(b, 4) === 0x0300)
  )
    return { mime: 'image/wmf', ext: 'wmf', kind: 'other' };
  if (startsWith(b, [0x01, 0x00, 0x00, 0x00]) && ascii(b, 40, 4) === ' EMF')
    return { mime: 'image/emf', ext: 'emf', kind: 'other' };
  // EOT (Embedded OpenType) — as `.fntdata` embutidas pelo PowerPoint: EOTSize, FontDataSize,
  // Version, …, MagicNumber 0x504C no byte 34. É fonte, mas NUNCA é publicada (não é formato web
  // e, nos jogos, são fontes da Microsoft/Monotype — CLAUDE.md #4).
  if (b.length >= 36 && u16le(b, 34) === 0x504c && EOT_VERSIONS.has(u32le(b, 8)))
    return { mime: 'application/vnd.ms-fontobject', ext: 'eot', kind: 'font' };
  // W19 (PPTX-03): mídia que o NAVEGADOR não toca — reconhecida (mime e nome do formato no aviso do importador e no
  // motivo do build), mas `other`: não é publicada. ASF = Windows Media (.wmv/.wma, o "filme antigo" do PowerPoint 2003),
  // AVI, MIDI (.mid, comum em jogos antigos) e AIFF.
  if (startsWith(b, ASF_GUID)) return { mime: 'video/x-ms-asf', ext: 'asf', kind: 'other' };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'AVI ')
    return { mime: 'video/x-msvideo', ext: 'avi', kind: 'other' };
  if (ascii(b, 0, 4) === 'MThd') return { mime: 'audio/midi', ext: 'mid', kind: 'other' };
  if (ascii(b, 0, 4) === 'FORM' && (ascii(b, 8, 4) === 'AIFF' || ascii(b, 8, 4) === 'AIFC'))
    return { mime: 'audio/aiff', ext: 'aif', kind: 'other' };
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4);
    if (brand.startsWith('M4A')) return { mime: 'audio/mp4', ext: 'm4a', kind: 'audio' };
    return { mime: 'video/mp4', ext: 'mp4', kind: 'video' };
  }
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && ((b[1] as number) & 0xe0) === 0xe0)) {
    return { mime: 'audio/mpeg', ext: 'mp3', kind: 'audio' };
  }
  if (ascii(b, 0, 4) === 'OggS') return { mime: 'audio/ogg', ext: 'ogg', kind: 'audio' };
  if (ascii(b, 0, 4) === 'wOF2') return { mime: 'font/woff2', ext: 'woff2', kind: 'font' };
  if (ascii(b, 0, 4) === 'wOFF') return { mime: 'font/woff', ext: 'woff', kind: 'font' };
  if (startsWith(b, [0x00, 0x01, 0x00, 0x00]) || ascii(b, 0, 4) === 'true')
    return { mime: 'font/ttf', ext: 'ttf', kind: 'font' };
  if (ascii(b, 0, 4) === 'OTTO') return { mime: 'font/otf', ext: 'otf', kind: 'font' };
  // SVG: texto XML com <svg nas primeiras centenas de bytes (pula BOM UTF-8 EF BB BF)
  const bom = startsWith(b, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  const head = ascii(b, bom, 512).trimStart();
  if ((head.startsWith('<?xml') || head.startsWith('<svg') || head.startsWith('<!--')) && head.includes('<svg')) {
    return { mime: 'image/svg+xml', ext: 'svg', kind: 'image' };
  }
  return null;
}
