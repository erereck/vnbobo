/**
 * Depois da F8 (PE51, trilha OFFLINE) — o resumo dos pacotes locais (`.zip` e itch.io) não diz que o `game/retained.json`
 * "fica fora do envio": o pacote leva um arquivo com esse caminho (o VAZIO do PE50). Critério: nenhum caminho de
 * `summary.excluded` existe no zip, e o `retained.json` vazio está nele. Site SINTÉTICO (`helpers.ts#makeSite`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { driverFor } from '../src/driver.ts';
import { exclusionReason } from '../src/rules.ts';
import type { ItchZipTarget, ZipTarget } from '../src/types.ts';
import { testDeployContext } from '../testing/index.ts';
import { cleanTemps, makeSite, tempDir, write } from './helpers.ts';

vi.setConfig({ testTimeout: 90_000 });
afterAll(cleanTemps);

async function pack(kind: 'zip' | 'itch-zip', siteDir: string) {
  const ctx = testDeployContext();
  const target: ZipTarget | ItchZipTarget = kind === 'zip' ? { id: 'zip', kind } : { id: 'itch', kind };
  const d = driverFor(kind) as ReturnType<typeof driverFor<'zip'>>;
  const input = { target, projectId: 'teste', siteDir, hideFromSearch: true, outFile: join(tempDir(), 'p.zip') };
  const plan = await d.plan(input as never, ctx);
  const res = await d.commit(plan, input as never, ctx, ctx.collect);
  return { plan, zip: unzipSync(readFileSync(res.output?.file as string)) };
}

describe('PE51 — "Fica fora do envio" coerente com o pacote', () => {
  it.each(['zip', 'itch-zip'] as const)(
    '%s: nenhum caminho de summary.excluded no zip; retained.json vazio nele',
    async (kind) => {
      const dir = join(tempDir(), 'site');
      makeSite(dir, { retained: ['game/chapters/cap1/velho.0.abcd0000.json'], extra: { CNAME: 'jogos.exemplo.com' } });
      write(dir, 'PUBLICAR.md', '# guia');
      const { plan, zip } = await pack(kind, dir);
      const excluded = [...plan.summary.excluded];
      const inZip = excluded.filter((p) => p in zip);
      console.log(`[pe51-excluded] ${kind}: ${JSON.stringify({ excluded, inZip })}`);
      expect(inZip).toEqual([]);
      expect(excluded).not.toContain('game/retained.json');
      expect(excluded).toContain('game/chapters/cap1/velho.0.abcd0000.json'); // o pedaço retido continua fora (e dito)
      expect(Buffer.from(zip['game/retained.json'] as Uint8Array).toString('utf8')).toBe('{"files":[]}');
      expect(plan.excluded.map((e) => e.path)).toEqual(excluded);
    },
  );

  it('alvos de hospedagem: a regra de exclusão não mudou (o retained.json do site VAI)', () => {
    for (const kind of ['github-pages', 'cloudflare-workers', 'vercel'] as const)
      expect(exclusionReason(kind, 'game/retained.json')).toBeNull();
  });
});
