/**
 * Depois da F8 (PE51, trilha OFFLINE) — o resumo do `vnbobo export --zip|--itch` não lista o `game/retained.json` em
 * "Fica fora do envio" (o pacote leva o VAZIO do PE50) e diz isso numa linha própria. O resumo do `vnbobo deploy`
 * (alvos de hospedagem, `planSummaryLines`) continua o de hoje. Projeto SINTÉTICO (`f7-world.ts`, a fixture `minimal`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { PlanSummary } from '@vnbobo/deploy';
import { planSummaryLines } from '../src/commands/deploy.ts';
import { RETAINED_EMPTY_LINE, exportCommand } from '../src/commands/export.ts';
import { NOW, capture, cleanupRoots, makeWorld, type World } from './f7-world.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(cleanupRoots);

const build = (w: World) => ({ paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir });

describe('vnbobo export: o resumo e o retained.json (PE51)', () => {
  it.each(['zip', 'itch-zip'] as const)('%s: linha nova; retained.json fora de "Fica fora do envio"', async (kind) => {
    const w = makeWorld();
    const out = join(w.root, 'p.zip');
    const io = capture();
    expect(await exportCommand('minimal', io, { kind, out, build: build(w) }), io.text()).toBe(0);
    const text = io.text();
    expect(text).toContain(RETAINED_EMPTY_LINE);
    expect(RETAINED_EMPTY_LINE).toBe('game/retained.json: vazio (nenhum pedaço retido)');
    const fora = text.split('\n').filter((l) => l.includes('Fica fora do envio'));
    for (const l of fora) expect(l).not.toContain('retained.json');
    // e todo caminho dito "fora" está mesmo fora do zip
    const zip = unzipSync(readFileSync(out));
    const listed = fora.flatMap((l) => l.replace(/^.*Fica fora do envio:\s*/, '').split(/,\s*/)).filter(Boolean);
    for (const p of listed) expect(Object.keys(zip), p).not.toContain(p.trim());
    expect(Buffer.from(zip['game/retained.json'] as Uint8Array).toString('utf8')).toBe('{"files":[]}');
    console.log(
      `[pe51-export-summary] ${kind}: ${JSON.stringify({ fora, retainedLine: text.includes(RETAINED_EMPTY_LINE) })}`,
    );
  });

  it('vnbobo deploy (alvo de hospedagem): o resumo lista o excluded como hoje', () => {
    const s = {
      target: 'gh',
      destination: { kind: 'github-pages', host: 'github', login: 'fulano', owner: 'fulano', repo: 'jogo' },
      siteUrl: 'https://fulano.github.io/jogo/',
      hideFromSearch: true,
      files: { new: 1, changed: 0, removed: 0, kept: 0 },
      bytesTotal: 10,
      bytesOnWire: 10,
      foreign: { files: 0, bytes: 0 },
      excluded: ['PUBLICAR.md', 'vercel.json'],
      warnings: [],
    } as unknown as PlanSummary;
    const lines = planSummaryLines(s);
    expect(lines.some((l) => l.includes('Fica fora do envio') && l.includes('PUBLICAR.md'))).toBe(true);
    expect(lines).not.toContain(RETAINED_EMPTY_LINE);
  });
});
