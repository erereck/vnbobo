/**
 * I1 (F7), critério (h): o SHA-256 — e portanto o `AssetId` — é o MESMO pelas três vias: `crypto.subtle`
 * (`webDigest`, o do Worker), `node:crypto` (`NODE_DIGEST`, a CLI) e a reserva pura (`sha256Hex`). Primeiro nos
 * casos de borda do preenchimento, depois numa importação inteira (pacote SINTÉTICO) e, com os originais (skipIf),
 * no ep3 inteiro.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assetIdFromDigestHex, serializeDocument } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { JS_DIGEST, bufferByteSource, importProject as importCore, sha256Hex, webDigest } from '../src/core.ts';
import { NODE_DIGEST, fileByteSource } from '../src/index.ts';
import { loadProfile } from './fixtures/profiles/index.ts';
import { generatePptx, seededRng, syntheticProfile } from './gen/pptx.ts';

const nodeHex = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

describe('sha256: três vias, mesmo hash', () => {
  it(
    'casos de borda do preenchimento (0, 55, 56, 63, 64, 65, 119, 120 bytes…) e dados aleatórios',
    { timeout: 60_000 },
    async () => {
      const subtle = webDigest();
      expect(subtle?.async).toBeTypeOf('function');
      const rng = seededRng(42);
      const lengths = [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 4096, 65_537, 1_048_576 + 13];
      for (const n of lengths) {
        const b = new Uint8Array(n);
        for (let i = 0; i < n; i++) b[i] = Math.floor(rng() * 256);
        const want = nodeHex(b);
        expect(sha256Hex(b), `js ${n}`).toBe(want);
        expect(await subtle?.async?.(b), `subtle ${n}`).toBe(want);
        expect(NODE_DIGEST.sync(b)).toBe(want);
      }
      // vetor conhecido (FIPS 180-2): "abc"
      expect(sha256Hex(new TextEncoder().encode('abc'))).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
    },
  );

  it('vista no meio de um buffer maior (subarray): o hash é só do trecho', { timeout: 60_000 }, async () => {
    const big = new Uint8Array(1000).map((_, i) => i & 255);
    const view = big.subarray(100, 300);
    expect(sha256Hex(view)).toBe(nodeHex(view));
    expect(await webDigest()?.async?.(view)).toBe(nodeHex(view));
  });

  it(
    'importação inteira de um pacote sintético: os mesmos AssetId (e o mesmo projeto) pelas três vias',
    { timeout: 60_000 },
    async () => {
      const pptx = generatePptx({ slides: 24, seed: 9, audioEvery: 4 });
      const received = new Map<string, Uint8Array>();
      const run = async (digest: typeof NODE_DIGEST, keep = false) =>
        importCore({
          projectId: 'sha',
          title: 'Sha',
          profile: syntheticProfile(),
          sources: [{ chapter: 'c1', name: 'sintetico.pptx', bytes: bufferByteSource(pptx.bytes) }],
          digest,
          now: () => new Date('2026-10-17T00:00:00Z'),
          ...(keep ? { sink: { put: (id: string, _ext: string, b: Uint8Array) => void received.set(id, b) } } : {}),
        });
      const viaNode = await run(NODE_DIGEST, true);
      // o AssetId é o prefixo do SHA-256 dos bytes ORIGINAIS (conferido sobre o que o sink recebeu)
      for (const id of Object.keys(viaNode.project.assets)) {
        const b = received.get(id);
        expect(b, id).toBeDefined();
        expect(assetIdFromDigestHex(nodeHex(b as Uint8Array))).toBe(id);
      }
      const viaSubtle = await run(webDigest() as typeof NODE_DIGEST);
      const viaJs = await run(JS_DIGEST);
      const ids = Object.keys(viaNode.project.assets).sort();
      expect(ids.length).toBeGreaterThanOrEqual(8);
      expect(Object.keys(viaSubtle.project.assets).sort()).toEqual(ids);
      expect(Object.keys(viaJs.project.assets).sort()).toEqual(ids);
      expect(serializeDocument(viaSubtle.project)).toBe(serializeDocument(viaNode.project));
      expect(serializeDocument(viaJs.project)).toBe(serializeDocument(viaNode.project));
      expect(viaNode.stats?.digest).toBe('node');
      expect(viaSubtle.stats?.digest).toBe('subtle');
      expect(viaSubtle.stats?.media.digests.async).toBeGreaterThan(0);
      expect(viaJs.stats?.digest).toBe('js');
    },
  );
});

const CATALOG = resolve(import.meta.dirname, '..', '..', '..', 'local', 'games.json');
const ep3 = existsSync(CATALOG)
  ? (JSON.parse(readFileSync(CATALOG, 'utf8')) as Record<string, { sources?: { chapter: string; file: string }[] }>)[
      'subteste'
    ]?.sources?.find((s) => s.chapter === 'ep3')
  : undefined;

describe.skipIf(!ep3 || !existsSync(ep3.file))('sha256 com o original (ep3, SOMENTE LEITURA)', () => {
  it(
    'ep3 inteiro: mesmos AssetId pelo crypto.subtle, pelo node:crypto e pela reserva pura',
    { timeout: 180_000 },
    async () => {
      const file = (ep3 as { file: string }).file;
      const run = async (digest: typeof NODE_DIGEST) =>
        importCore({
          projectId: 'subteste',
          title: 'ep3',
          profile: loadProfile('subteste'),
          sources: [{ chapter: 'ep3', name: 'ep3.pptm', bytes: () => fileByteSource(file) }],
          digest,
          now: () => new Date('2026-10-17T00:00:00Z'),
        });
      const a = await run(NODE_DIGEST);
      const b = await run(webDigest() as typeof NODE_DIGEST);
      const c = await run(JS_DIGEST);
      const ids = Object.keys(a.project.assets).sort();
      expect(ids.length).toBeGreaterThan(50);
      expect(Object.keys(b.project.assets).sort()).toEqual(ids);
      expect(Object.keys(c.project.assets).sort()).toEqual(ids);
      expect(serializeDocument(b.sections)).toBe(serializeDocument(a.sections));
      expect(serializeDocument(c.sections)).toBe(serializeDocument(a.sections));
    },
  );
});
