/**
 * Cache das capturas e sondas (uma entrada por slide, JSON + gzip): a captura só se repete
 * quando muda o que ela depende — o slide (JSON), o player servido (impressão digital do
 * `index.html`, que cita os bundles com hash), o manifesto de assets, o projeto (fontes, palco,
 * variáveis) ou a versão da sonda. A ANÁLISE é sempre refeita (limiares em `config.ts`).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { SlideEvents } from './analyze.ts';
import type { StaticProbe, TimelineProbe } from './probe-types.ts';

export interface CacheEntry {
  key: string;
  slideId: string;
  /** Captura relativa à pasta do relatório. */
  shot: string | null;
  /** sha256 da captura (pixels guardados abaixo dependem dela). */
  shotSha: string | null;
  stat: StaticProbe | null;
  tl: TimelineProbe | null;
  events: SlideEvents;
  timings: { still: number; probe: number; timeline: number };
  frozen?: { frozen: number; failed: number };
  /** Comparação com o render (chave = sha da captura + tamanho/mtime do render + limiares). */
  pixels?: {
    key: string;
    diff: number;
    diffPixels: number;
    diffLow: number;
    /** Máscara 160×90 (base64 de bytes 0/1). */
    mask: string;
    diffImage: string;
  };
}

export const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

const fileOf = (dir: string, slideId: string): string =>
  join(dir, `${slideId.replace(/[^A-Za-z0-9._-]/g, '_')}.json.gz`);

export function readCache(dir: string, slideId: string): CacheEntry | null {
  const f = fileOf(dir, slideId);
  if (!existsSync(f)) return null;
  try {
    return JSON.parse(gunzipSync(readFileSync(f)).toString('utf8')) as CacheEntry;
  } catch {
    return null;
  }
}

export function writeCache(dir: string, entry: CacheEntry): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(fileOf(dir, entry.slideId), gzipSync(JSON.stringify(entry), { level: 6 }));
}
