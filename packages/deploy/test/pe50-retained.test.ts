/**
 * Depois da F8 (PE50, trilha PACKER) — os pacotes locais (`.zip` e itch.io) gravam `game/retained.json` com os bytes
 * exatos `{"files":[]}`: num envio que substitui tudo não há pedaço retido, mas o player com service worker pede o
 * arquivo a cada visita (antes, 404 no console). O `retained.json` do SITE (que lista pedaços da versão no ar) e os
 * pedaços retidos continuam fora. Conta no limite do itch (+1 arquivo). Site SINTÉTICO (`helpers.makeSite`).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { RETAINED_FILE } from '../src/config.ts';
import { RETAINED_EMPTY } from '../src/packages.ts';
import { listSiteFiles } from '../src/site.ts';
import { cleanTemps, makeSite, tempDir, write } from './helpers.ts';
import { aid, makeSynthSite, packSite } from './pe49-site.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(cleanTemps);

const sha = (f: string): string => createHash('sha256').update(readFileSync(f)).digest('hex');

describe('PE50 — retained.json vazio nos pacotes locais', () => {
  it.each(['zip', 'itch-zip'] as const)(
    '%s: game/retained.json = {"files":[]} (o do site e os retidos fora); 2 rodadas = mesmos bytes',
    async (kind) => {
      const dir = join(tempDir(), 'site');
      makeSite(dir, { retained: ['game/chapters/cap1/velho.0.abcd0000.json'] });
      expect(readFileSync(join(dir, 'game', 'retained.json'), 'utf8')).toContain('velho');
      const out = tempDir();
      const a = await packSite(kind, dir, join(out, 'a.zip'));
      const b = await packSite(kind, dir, join(out, 'b.zip'));
      expect(sha(a.res.output?.file as string)).toBe(sha(b.res.output?.file as string));
      const z = unzipSync(readFileSync(a.res.output?.file as string));
      expect(Buffer.from(z[RETAINED_FILE] as Uint8Array).toString('utf8')).toBe('{"files":[]}');
      expect(Buffer.from(RETAINED_EMPTY).toString('utf8')).toBe('{"files":[]}');
      expect(Object.keys(z).some((p) => p.includes('velho'))).toBe(false);
      expect(a.plan.finalFiles.filter((f) => f.path === RETAINED_FILE)).toHaveLength(1);
      expect(a.res.output?.files).toBe(Object.keys(z).length);
      // a pasta do site não mudou
      expect(readFileSync(join(dir, 'game', 'retained.json'), 'utf8')).toContain('velho');
    },
  );

  it('site sem retained.json (um build antigo): o pacote leva o vazio do mesmo jeito', async () => {
    const dir = join(tempDir(), 'site');
    makeSite(dir);
    expect(listSiteFiles(dir).some((f) => f.path === RETAINED_FILE)).toBe(false);
    const r = await packSite('zip', dir, join(tempDir(), 'z.zip'));
    expect(Buffer.from(r.zip[RETAINED_FILE] as Uint8Array).toString('utf8')).toBe('{"files":[]}');
  });

  it('conta no limite do itch: 999 arquivos no site + o vazio = 1.000 (passa); 1.000 + o vazio = recusa', async () => {
    const base = makeSynthSite({ images: { [aid(1)]: 100 }, chapters: [{ id: 'cap1', sections: [] }] });
    const n0 = listSiteFiles(base.dir).length;
    const fill = (dir: string, total: number): void => {
      for (let i = 0; listSiteFiles(dir).length < total; i++) write(dir, `game/data/x${i}.json`, '{}');
    };
    fill(base.dir, 999);
    expect(n0).toBeLessThan(999);
    const ok = await packSite('itch-zip', base.dir, join(tempDir(), 'ok.zip'), 'never');
    expect(ok.res.output?.files).toBe(1000);
    write(base.dir, 'game/data/um-a-mais.json', '{}');
    const e = (await packSite('itch-zip', base.dir, join(tempDir(), 'no.zip'), 'never').catch((x: unknown) => x)) as {
      code?: string;
      message?: string;
    };
    expect(e.code).toBe('limit.over');
    expect(e.message).toMatch(/O site tem 1001 arquivos e o itch\.io aceita até 1000\./);
  });
});
