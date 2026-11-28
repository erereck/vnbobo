/**
 * Critério (d) do D1 com os sites REAIS (CÓPIA de `local/dist`, skipIf): Cloudflare e Vercel FALSAS — 1º envio, 2º
 * sem mudança = 0 arquivos, 1 pedaço mudado = 2 arquivos (pedaço + `build.json`); a Vercel recusa o SUB (> 100 MB)
 * ANTES de enviar, com a frase do limite. Medidas em `local/.cache/w11/D1-medidas.ndjson`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { driverFor } from '../src/driver.ts';
import { DeployError } from '../src/errors.ts';
import type { CloudflareWorkersTarget, VercelTarget } from '../src/types.ts';
import { CANARY_TOKEN, fakeCloudflare, fakeVercel, testDeployContext } from '../testing/index.ts';
import { cleanTemps, copyRealSite, hasRealSite, ms, recordMeasure } from './helpers.ts';

afterAll(cleanTemps);

/** Muda 1 pedaço e o build.json da cópia. */
function editOneChunk(site: string): void {
  const bjPath = join(site, 'game', 'build.json');
  const bj = JSON.parse(readFileSync(bjPath, 'utf8')) as { sections: Record<string, string[]> };
  const chunk = Object.values(bj.sections)[0]?.[0] as string;
  const p = join(site, 'game', ...chunk.split('/'));
  writeFileSync(p, JSON.stringify({ ...(JSON.parse(readFileSync(p, 'utf8')) as object), editadoNoTeste: true }));
  writeFileSync(bjPath, JSON.stringify({ ...bj, builtAt: '2026-10-17T23:59:00.000Z' }));
}

describe.each(['subteste', 'jantar', 'salve'])('Cloudflare FALSA com o site real (%s)', (name) => {
  it.skipIf(!hasRealSite(name))(
    '1º envio, 2º sem mudança = 0 arquivos, 1 pedaço = 2 arquivos',
    async () => {
      const site = copyRealSite(name) as string;
      const host = await fakeCloudflare();
      try {
        const ctx = testDeployContext({ cloudflare: host });
        const cf = driverFor('cloudflare-workers');
        await cf.connect?.({ token: CANARY_TOKEN }, ctx);
        const target: CloudflareWorkersTarget = {
          id: 'cf',
          kind: 'cloudflare-workers',
          account: `cloudflare:${host.accountId}`,
          script: name,
          siteUrl: host.siteUrl(name),
        };
        const input = { target, projectId: name, siteDir: site, hideFromSearch: true };
        let t0 = performance.now();
        const p1 = await cf.plan(input, ctx);
        const r1 = await cf.commit(p1, input, ctx, () => undefined);
        const first = {
          ms: ms(t0),
          files: host.uploadedFiles,
          wire: p1.summary.bytesOnWire,
          final: p1.finalFiles.length,
        };
        expect(r1.live).toBe(true);
        host.resetCounters();
        t0 = performance.now();
        const p2 = await cf.plan(input, ctx);
        await cf.commit(p2, input, ctx, () => undefined);
        const second = { ms: ms(t0), files: host.uploadedFiles };
        expect(host.uploadedFiles).toBe(0);
        host.resetCounters();
        editOneChunk(site);
        t0 = performance.now();
        const p3 = await cf.plan(input, ctx);
        const r3 = await cf.commit(p3, input, ctx, () => undefined);
        const third = { ms: ms(t0), files: host.uploadedFiles, wire: p3.summary.bytesOnWire };
        expect(r3.live).toBe(true);
        expect(host.uploadedFiles).toBe(2);
        expect(p3.protectedByPublished).toEqual([]);
        recordMeasure('cloudflare', { site: name, first, second, third });
      } finally {
        await host.close();
      }
    },
    300_000,
  );
});

describe.each(['subteste', 'jantar', 'salve'])('Vercel FALSA com o site real (%s)', (name) => {
  it.skipIf(!hasRealSite(name))(
    name === 'subteste' ? 'o SUB (> 100 MB) é recusado ANTES de enviar' : '1º envio, 2º sem mudança = 0, 1 pedaço = 2',
    async () => {
      const site = copyRealSite(name) as string;
      const host = await fakeVercel();
      try {
        const ctx = testDeployContext({ vercel: host });
        const vc = driverFor('vercel');
        await vc.connect?.({ token: CANARY_TOKEN }, ctx);
        const target: VercelTarget = {
          id: 'vc',
          kind: 'vercel',
          account: 'vercel:fulano-teste',
          project: name,
          siteUrl: host.siteUrl(name),
        };
        const input = { target, projectId: name, siteDir: site, hideFromSearch: true };
        if (name === 'subteste') {
          const e = (await vc.plan(input, ctx).catch((x: unknown) => x)) as DeployError;
          expect(e.code).toBe('limit.over');
          expect(e.message).toMatch(/^O site tem 14\d MB e a Vercel \(plano grátis\) aceita até 100 MB\.$/);
          expect(host.uploadedFiles).toBe(0);
          expect(host.calls.filter((c) => c.path.startsWith('/v2/files') || c.path.startsWith('/v13/'))).toEqual([]);
          recordMeasure('vercel', { site: name, refused: e.message });
          return;
        }
        let t0 = performance.now();
        const p1 = await vc.plan(input, ctx);
        const r1 = await vc.commit(p1, input, ctx, () => undefined);
        const first = { ms: ms(t0), files: host.uploadedFiles, wire: p1.summary.bytesOnWire };
        expect(r1.live).toBe(true);
        host.resetCounters();
        const p2 = await vc.plan(input, ctx);
        await vc.commit(p2, input, ctx, () => undefined);
        expect(host.uploadedFiles).toBe(0);
        host.resetCounters();
        editOneChunk(site);
        t0 = performance.now();
        const p3 = await vc.plan(input, ctx);
        await vc.commit(p3, input, ctx, () => undefined);
        const third = { ms: ms(t0), files: host.uploadedFiles, wire: p3.summary.bytesOnWire };
        expect(host.uploadedFiles).toBe(2);
        recordMeasure('vercel', { site: name, first, second: { files: 0 }, third });
      } finally {
        await host.close();
      }
    },
    300_000,
  );
});
