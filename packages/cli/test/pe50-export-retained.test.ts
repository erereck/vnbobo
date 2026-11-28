/**
 * Depois da F8 (PE50, trilha PACKER) — `vnbobo export --zip|--itch` gravam `game/retained.json` = `{"files":[]}` (o
 * player com service worker o pede a cada visita; antes, 404 no console). O `vnbobo build` (a pasta do site) continua
 * igual. Mesmo site = mesmos bytes (2 rodadas). Projeto SINTÉTICO (`f7-world.ts`, a fixture `minimal`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sha256File } from '../src/commands/deploy.ts';
import { exportCommand } from '../src/commands/export.ts';
import { NOW, capture, cleanupRoots, makeWorld, readJson, type World } from './f7-world.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(cleanupRoots);

const build = (w: World) => ({ paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir });

describe('vnbobo export: retained.json vazio no pacote (PE50)', () => {
  it.each(['zip', 'itch-zip'] as const)(
    '%s: game/retained.json = {"files":[]}; 2 rodadas = mesmos bytes',
    async (kind) => {
      const w = makeWorld();
      const a = join(w.root, 'a.zip');
      const b = join(w.root, 'b.zip');
      const io = capture();
      expect(await exportCommand('minimal', io, { kind, out: a, build: build(w) }), io.text()).toBe(0);
      expect(await exportCommand('minimal', capture(), { kind, out: b, noBuild: true, build: build(w) })).toBe(0);
      expect(sha256File(a)).toBe(sha256File(b));
      const z = unzipSync(readFileSync(a));
      expect(Buffer.from(z['game/retained.json'] as Uint8Array).toString('utf8')).toBe('{"files":[]}');
      // a pasta do site: o retained.json do build (sem versão publicada, lista vazia) continua lá, do jeito do build
      const site = readJson<{ files: string[] }>(join(w.paths.dist, 'minimal', 'game', 'retained.json'));
      expect(site.files).toEqual([]);
    },
  );
});
