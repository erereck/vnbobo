/**
 * Integração com os ORIGINAIS (só na máquina do Erick: pulado sem `local/games.json`).
 * Somente leitura (leitor de ZIP do importador). A medição completa da série (peso total,
 * tempo com/sem cache) é o script `scripts/measure-originals.ts` (~1 min).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileByteSource, ZipReader } from '../../importer/src/pkg/zip.ts';
import { convertImage, pipelineSettings, readImageHeader, sniff } from '../src/index.ts';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const CATALOG = join(ROOT, 'local', 'games.json');

function ep2Path(): string | null {
  if (!existsSync(CATALOG)) return null;
  const games = JSON.parse(readFileSync(CATALOG, 'utf8')) as Record<
    string,
    { sources: { chapter: string; file: string }[] }
  >;
  const file = games['subteste']?.sources.find((s) => s.chapter === 'ep2')?.file;
  return file && existsSync(file) ? file : null;
}

const EP2 = ep2Path();

describe('originais (somente leitura)', () => {
  it.skipIf(!EP2)(
    'ep2: 34 BMPs disfarçados (157,9 MB, censo); um 1920×1080 vira WebP < 5 % do tamanho',
    async () => {
      const zip = await ZipReader.open(await fileByteSource(EP2 as string));
      try {
        const bmps: { name: string; bytes: Uint8Array }[] = [];
        for (const e of zip.entries()) {
          if (!e.name.startsWith('ppt/media/')) continue;
          const bytes = await zip.read(e.name);
          if (sniff(bytes)?.mime === 'image/bmp') bmps.push({ name: e.name, bytes });
        }
        expect(bmps).toHaveLength(34);
        const total = bmps.reduce((n, b) => n + b.bytes.length, 0);
        expect(total / 1e6).toBeCloseTo(157.9, 0);
        const big = bmps.find((b) => readImageHeader(b.bytes)?.w === 1920) as { bytes: Uint8Array };
        expect(big).toBeDefined();
        const out = await convertImage(
          big.bytes,
          { key: 'k', asset: 'a', maxPx: { w: 1920, h: 1080 } },
          pipelineSettings(),
        );
        expect(out.meta).toMatchObject({ mime: 'image/webp', w: 1920, h: 1080 });
        expect(out.data.length).toBeLessThan(big.bytes.length * 0.05);
      } finally {
        await zip.close();
      }
    },
    120_000,
  );
});
