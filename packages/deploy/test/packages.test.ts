/**
 * Pacotes locais (D1 marco 2; critério (e)): `.zip` (o de hoje, sem os retidos, determinístico) e o pacote do itch.io
 * (só o `build.json` atual, sem o kit, licenças juntadas, as 6 regras do itch — 1.001 arquivos recusados explicando).
 * Os 3 sites reais (CÓPIA de `local/dist`, skipIf): SUB ≤ 940 arquivos no itch; JANTAR e Salve passam.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ITCH_FONT_LICENSES_FILE } from '../src/config.ts';
import { driverFor } from '../src/driver.ts';
import { DeployError } from '../src/errors.ts';
import { checkTargetLimits, ITCH_GUIDE } from '../src/limits.ts';
import { listSiteFiles } from '../src/site.ts';
import type { ItchZipTarget, ZipTarget } from '../src/types.ts';
import { testDeployContext } from '../testing/index.ts';
import { cleanTemps, copyRealSite, hasRealSite, makeSite, ms, recordMeasure, tempDir, write } from './helpers.ts';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

afterAll(cleanTemps);

const zipT: ZipTarget = { id: 'zip', kind: 'zip' };
const itchT: ItchZipTarget = { id: 'itch', kind: 'itch-zip', page: 'https://fulano.itch.io/jogo' };

async function pack(kind: 'zip' | 'itch-zip', siteDir: string, outFile?: string) {
  const ctx = testDeployContext();
  const d = kind === 'zip' ? driverFor('zip') : driverFor('itch-zip');
  const input = {
    target: kind === 'zip' ? zipT : itchT,
    projectId: 'teste',
    siteDir,
    hideFromSearch: true,
    ...(outFile ? { outFile } : {}),
  };
  const plan = await (d as ReturnType<typeof driverFor<'zip'>>).plan(input as never, ctx);
  const res = await (d as ReturnType<typeof driverFor<'zip'>>).commit(plan, input as never, ctx, ctx.collect);
  return { plan, res, ctx };
}

const entries = (file: string): Record<string, Uint8Array> => unzipSync(readFileSync(file));

describe('.zip', () => {
  it('a pasta na RAIZ, tudo menos .git e os retidos; determinístico (mesma pasta = mesmo hash)', async () => {
    const dir = join(tempDir(), 'site');
    makeSite(dir, { retained: ['game/chapters/cap1/velho.0.abcd0000.json'] });
    write(dir, '.git/config', '[core]');
    const a = await pack('zip', dir, join(tempDir(), 'a.zip'));
    const b = await pack('zip', dir, join(tempDir(), 'b.zip'));
    const names = Object.keys(entries(a.res.output?.file as string)).sort();
    const expected = listSiteFiles(dir)
      .map((f) => f.path)
      .filter((p) => p !== 'game/retained.json' && !p.includes('velho'))
      .concat('game/retained.json') // PE50: o pacote leva um retained.json VAZIO (o do site fica fora)
      .sort();
    expect(names).toEqual(expected);
    expect(Buffer.from(entries(a.res.output?.file as string)['game/retained.json'] as Uint8Array).toString()).toBe(
      '{"files":[]}',
    );
    expect(names).toContain('.github/workflows/deploy.yml');
    const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
    expect(sha(a.res.output?.file as string)).toBe(sha(b.res.output?.file as string));
    expect(a.res.live).toBe(false);
    expect(a.plan.summary.destination).toMatchObject({ host: 'local', kind: 'zip' });
    expect(a.plan.summary.bytesOnWire).toBe(0);
  });

  it('arquivo de saída dentro da pasta do site → recusado', async () => {
    const dir = makeSite(join(tempDir(), 'site')).dir;
    const e = (await pack('zip', dir, join(dir, 'x.zip')).catch((x: unknown) => x)) as DeployError;
    expect(e.code).toBe('zip.outInsideSite');
  });

  it('site mudou entre o plano e a gravação → site.changed (nada gravado)', async () => {
    const dir = makeSite(join(tempDir(), 'site')).dir;
    const ctx = testDeployContext();
    const z = driverFor('zip');
    const out = join(tempDir(), 'z.zip');
    const input = { target: zipT, projectId: 't', siteDir: dir, hideFromSearch: true, outFile: out };
    const plan = await z.plan(input, ctx);
    write(dir, 'index.html', '<p>mudou</p>');
    const e = (await z.commit(plan, input, ctx, () => undefined).catch((x: unknown) => x)) as DeployError;
    expect(e.code).toBe('site.changed');
  });
});

describe('pacote do itch.io', () => {
  it('sem o kit, sem os retidos e pedaços velhos, licenças juntadas num arquivo só, passo a passo no resumo', async () => {
    const dir = join(tempDir(), 'site');
    makeSite(dir, { retained: ['game/chapters/cap1/velho.0.abcd0000.json'], extra: { CNAME: 'jogos.exemplo.com' } });
    write(dir, 'game/chapters/cap1/orfao.json', '{}');
    const { plan, res } = await pack('itch-zip', dir, join(tempDir(), 'itch.zip'));
    const zip = entries(res.output?.file as string);
    const names = Object.keys(zip).sort();
    for (const gone of [
      '.github/workflows/deploy.yml',
      'vercel.json',
      '_headers',
      '.nojekyll',
      'PUBLICAR.md',
      'CNAME',
      'game/fonts/LICENSE-livre.txt',
      'game/chapters/cap1/orfao.json',
    ])
      expect(names, gone).not.toContain(gone);
    expect(names.some((n) => n.includes('velho'))).toBe(false);
    // PE50: o retained.json do site (que lista o pedaço velho) fica fora; o pacote leva um VAZIO
    expect(Buffer.from(zip['game/retained.json'] as Uint8Array).toString()).toBe('{"files":[]}');
    expect(names).toContain('index.html');
    const lic = Buffer.from(zip[ITCH_FONT_LICENSES_FILE] as Uint8Array).toString('utf8');
    expect(lic).toContain('===== LICENSE-livre.txt =====');
    expect(lic).toContain('Licença livre sintética B.');
    expect(plan.summary.siteUrl).toBe('https://fulano.itch.io/jogo');
    expect(plan.summary.warnings[0]?.message).toContain(ITCH_GUIDE[0]);
  });

  it('as regras do itch: 1.001 arquivos, caminho > 240, maiúsculas, sem index.html → RECUSA explicando', async () => {
    const many: Record<string, string> = {};
    for (let i = 0; i < 1001; i++) many[`game/data/x${i}.json`] = '{}';
    const cases: [Record<string, string>, RegExp][] = [
      [many, /O site tem \d{4} arquivos e o itch\.io aceita até 1000\./],
      [{ [`game/${'a'.repeat(240)}.json`]: '{}' }, /caracteres e o itch\.io aceita até 240/],
    ];
    for (const [extra, re] of cases) {
      const dir = makeSite(join(tempDir(), 'site'), { extra }).dir;
      const e = (await pack('itch-zip', dir, join(tempDir(), 'i.zip')).catch((x: unknown) => x)) as DeployError;
      expect(e.code).toBe('limit.over');
      expect(e.message).toMatch(re);
      expect(e.whatToDo).toMatch(/itch\.io não aceita/);
    }
    // maiúsculas: no disco do Windows os dois nomes são o MESMO arquivo — a regra é conferida na lista (limits)
    const caseCheck = checkTargetLimits('itch-zip', [
      { path: 'index.html', size: 1 },
      { path: 'game/data/Tabela.json', size: 1 },
      { path: 'game/data/tabela.JSON', size: 1 },
    ]);
    expect(caseCheck.refusals.join(' ')).toMatch(/só diferem em maiúsculas — o itch\.io trata como o mesmo arquivo/);
    const noIndex = makeSite(join(tempDir(), 'site')).dir;
    writeFileSync(join(noIndex, 'index.html'), '');
    const { rmSync } = await import('node:fs');
    rmSync(join(noIndex, 'index.html'));
    const e = (await pack('itch-zip', noIndex, join(tempDir(), 'i.zip')).catch((x: unknown) => x)) as DeployError;
    expect(e.message).toMatch(/Falta o index\.html na raiz/);
  });
});

describe.each(['subteste', 'jantar', 'salve'])('pacotes com o site real (%s)', (name) => {
  it.skipIf(!hasRealSite(name))(
    'itch: passa nas 6 regras; .zip igual ao de hoje menos os retidos (com retenção SIMULADA)',
    async () => {
      const dir = copyRealSite(name) as string;
      const all = listSiteFiles(dir);
      const licenses = all.filter((f) => /^game\/fonts\/LICENSE[^/]*\.txt$/i.test(f.path)).length;
      // retenção simulada (o B1 ainda não grava): 2 pedaços "da versão publicada" + game/retained.json
      const bj = JSON.parse(readFileSync(join(dir, 'game', 'build.json'), 'utf8')) as {
        sections: Record<string, string[]>;
      };
      const some = Object.values(bj.sections).flat().slice(0, 2);
      const retained = some.map((p) => p.replace(/\.json$/, '.retido0.json'));
      for (const [i, p] of retained.entries())
        writeFileSync(
          join(dir, 'game', ...p.split('/')),
          readFileSync(join(dir, 'game', ...(some[i] as string).split('/'))),
        );
      writeFileSync(join(dir, 'game', 'retained.json'), JSON.stringify({ files: retained }));
      let t0 = performance.now();
      const itch = await pack('itch-zip', dir, join(tempDir(), `${name}-itch.zip`));
      const itchMs = ms(t0);
      t0 = performance.now();
      const zip = await pack('zip', dir, join(tempDir(), `${name}.zip`));
      const zipMs = ms(t0);
      const itchNames = Object.keys(entries(itch.res.output?.file as string));
      // o B1 (marco 1, 18/10) grava SEMPRE `game/retained.json`: o itch e o .zip o excluem — pedido 4 do B1, W14
      const hadRetained = all.filter((f) => f.path === 'game/retained.json').length;
      // PE50: + o retained.json VAZIO que o pacote leva
      const expected = all.length - 5 - licenses + (licenses ? 1 : 0) - hadRetained + 1;
      expect(itchNames.length).toBe(expected);
      expect(itchNames.length).toBeLessThanOrEqual(name === 'subteste' ? 940 : 1000);
      // censo do D1: 938; o build da F5 (W9, 18/10) passou a gravar a capa `game/cover.<hash8>.jpg` (+1)
      const cover = all.filter((f) => /^game\/cover\.[0-9a-f]{8}\.jpg$/.test(f.path)).length;
      if (name === 'subteste') expect(itchNames.length).toBe(938 + cover + 1);
      expect(zip.res.output?.files).toBe(all.length - hadRetained + 1);
      recordMeasure('packages', {
        site: name,
        files: all.length,
        licenses,
        itchFiles: itchNames.length,
        itchBytes: itch.res.output?.bytes,
        itchMs,
        zipFiles: zip.res.output?.files,
        zipBytes: zip.res.output?.bytes,
        zipMs,
      });
    },
    300_000,
  );
});
