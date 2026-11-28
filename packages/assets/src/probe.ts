/**
 * `probeAsset`: metadados REAIS de um arquivo para preencher `AssetEntry` (Node).
 * - Formato pelos bytes (`sniff`), nunca pela extensão.
 * - Imagens: cabeçalho puro (`readImageHeader`: dimensões, DPI, alfa declarado, animação e
 *   duração do ciclo); SVG e formatos sem leitor de cabeçalho via `sharp.metadata()`.
 *   `hasAlpha` = canal alfa DECLARADO; com `{ exactAlpha: true }` decodifica e diz se há pixel
 *   não opaco de verdade (mais lento — o build decide sozinho na hora de converter).
 * - Áudio/vídeo: duração via `music-metadata`; dimensões do vídeo MP4 pelo `tkhd`.
 * - WMF/EMF/WDP e desconhecidos: `kind: 'other'` (nunca publicados).
 */
import type { AssetEntry, AssetKind } from '@vnbobo/format';
import { parseBuffer } from 'music-metadata';
import sharp from 'sharp';
import { decodeBmp } from './bmp.ts';
import { isOpaqueRgba } from './color-ops.ts';
import { readImageHeader } from './header.ts';
import { sniff } from './sniff.ts';

export type AssetProbe = Pick<AssetEntry, 'mime' | 'kind' | 'w' | 'h' | 'hasAlpha' | 'animated' | 'durationMs' | 'dpi'>;

export interface ProbeOptions {
  /** Decodifica a imagem para dizer se há pixel não opaco (padrão: só o cabeçalho). */
  exactAlpha?: boolean;
}

function u32be(b: Uint8Array, o: number): number {
  return (
    (((b[o] as number) << 24) | ((b[o + 1] as number) << 16) | ((b[o + 2] as number) << 8) | (b[o + 3] as number)) >>> 0
  );
}

/** Dimensões de vídeo MP4/MOV: maior `tkhd` com largura > 0 (16.16 fixo). */
export function mp4VideoSize(b: Uint8Array): { w: number; h: number } | null {
  let best: { w: number; h: number } | null = null;
  const walk = (start: number, end: number, depth: number): void => {
    let o = start;
    while (o + 8 <= end) {
      let size = u32be(b, o);
      const type = String.fromCharCode(b[o + 4] as number, b[o + 5] as number, b[o + 6] as number, b[o + 7] as number);
      let header = 8;
      if (size === 1 && o + 16 <= end) {
        size = u32be(b, o + 8) * 2 ** 32 + u32be(b, o + 12);
        header = 16;
      } else if (size === 0) {
        size = end - o;
      }
      if (size < header || o + size > end) return;
      if ((type === 'moov' || type === 'trak') && depth < 4) walk(o + header, o + size, depth + 1);
      if (type === 'tkhd') {
        const d = o + header;
        const version = b[d] as number;
        const at = d + (version === 1 ? 88 : 76);
        if (at + 8 <= o + size) {
          const w = Math.round(u32be(b, at) / 65536);
          const h = Math.round(u32be(b, at + 4) / 65536);
          if (w > 0 && h > 0 && (!best || w * h > best.w * best.h)) best = { w, h };
        }
      }
      o += size;
    }
  };
  walk(0, b.length, 0);
  return best;
}

async function decodedIsOpaque(bytes: Uint8Array, mime: string): Promise<boolean> {
  if (mime === 'image/bmp') {
    const d = decodeBmp(bytes);
    return d.channels === 3 || isOpaqueRgba(d.data);
  }
  const s = await sharp(bytes, { animated: true }).stats();
  return s.isOpaque;
}

/** Lê metadados reais (dimensões, alfa, animação, duração, DPI) para preencher `AssetEntry`. */
export async function probeAsset(bytes: Uint8Array, opts: ProbeOptions = {}): Promise<AssetProbe> {
  const s = sniff(bytes);
  if (!s) return { mime: 'application/octet-stream', kind: 'other' };
  const kind: AssetKind = s.kind;
  const out: AssetProbe = { mime: s.mime, kind };
  if (kind === 'image') {
    const head = readImageHeader(bytes);
    if (head) {
      out.w = head.w;
      out.h = head.h;
      out.hasAlpha = head.alphaChannel;
      if (head.frames > 1) {
        out.animated = true;
        if (head.durationMs !== undefined) out.durationMs = head.durationMs;
      }
      if (head.dpi) out.dpi = head.dpi;
    } else {
      // SVG (e qualquer outro que o sharp leia).
      try {
        const m = await sharp(bytes).metadata();
        if (m.width) out.w = m.width;
        if (m.height) out.h = m.height;
        out.hasAlpha = s.mime === 'image/svg+xml' ? true : m.hasAlpha;
      } catch {
        /* sem dimensões */
      }
    }
    if (opts.exactAlpha && out.hasAlpha && s.mime !== 'image/svg+xml') {
      try {
        out.hasAlpha = !(await decodedIsOpaque(bytes, s.mime));
      } catch {
        /* mantém o declarado */
      }
    }
    return out;
  }
  if (kind === 'audio' || kind === 'video') {
    try {
      const meta = await parseBuffer(
        bytes,
        { mimeType: s.mime, size: bytes.length },
        { duration: true, skipCovers: true },
      );
      if (meta.format.duration !== undefined && Number.isFinite(meta.format.duration)) {
        out.durationMs = Math.round(meta.format.duration * 1000);
      }
    } catch {
      /* sem duração */
    }
    if (kind === 'video' && s.ext === 'mp4') {
      const size = mp4VideoSize(bytes);
      if (size) {
        out.w = size.w;
        out.h = size.h;
      }
    }
  }
  return out;
}
