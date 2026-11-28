/**
 * Depois da F8 (PE43) — `vnbobo export --itch` com as imagens AGRUPADAS em pacotes de mídia: `--agrupar-midia`
 * (sempre), `--sem-agrupar` (nunca), padrão `auto` (só acima de 1.000 arquivos — aqui o site é pequeno: o mesmo zip de
 * antes) e a linha do resumo "Imagens agrupadas: …". Projeto SINTÉTICO (`f7-world.ts`, a fixture `minimal`).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { mediaPackIssues, type BuildManifest } from '@vnbobo/format';
import { PACK_READER_MARKER } from '@vnbobo/deploy';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sha256File } from '../src/commands/deploy.ts';
import { EXPORT_COMMAND, exportCommand } from '../src/commands/export.ts';
import { main } from '../src/index.ts';
import { NOW, capture, cleanupRoots, makeWorld, type World } from './f7-world.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(cleanupRoots);

const build = (w: World) => ({ paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir });

describe('vnbobo export --itch com pacotes de mídia (PE43)', () => {
  it('padrão (auto, site pequeno) = --sem-agrupar (o mesmo arquivo); --agrupar-midia agrupa a imagem do slide', async () => {
    const w = makeWorld();
    // o player falso do mundo ganha a marca do leitor de pacotes (o bundle de verdade a tem: `MEDIA_PACK_READER`)
    writeFileSync(join(w.player, 'assets', 'leitor-pe43.js'), `const leitor = "${PACK_READER_MARKER}";`);
    const auto = join(w.root, 'auto.zip');
    const io = capture();
    expect(await exportCommand('minimal', io, { kind: 'itch-zip', out: auto, build: build(w) }), io.text()).toBe(0);
    expect(io.text()).not.toMatch(/Imagens agrupadas/);
    const never = join(w.root, 'never.zip');
    expect(
      await exportCommand('minimal', capture(), {
        kind: 'itch-zip',
        out: never,
        noBuild: true,
        packMedia: 'never',
        build: build(w),
      }),
    ).toBe(0);
    expect(sha256File(never)).toBe(sha256File(auto));
    const always = join(w.root, 'always.zip');
    const io2 = capture();
    expect(
      await exportCommand('minimal', io2, {
        kind: 'itch-zip',
        out: always,
        noBuild: true,
        packMedia: 'always',
        build: build(w),
      }),
      io2.text(),
    ).toBe(0);
    expect(io2.text()).toMatch(
      /Imagens agrupadas: 1 arquivo\(s\) em 1 pacote\(s\) \(\d+ arquivos no pacote; maior pacote /,
    );
    const z = unzipSync(readFileSync(always));
    const bj = JSON.parse(Buffer.from(z['game/build.json'] as Uint8Array).toString('utf8')) as BuildManifest;
    expect(mediaPackIssues(bj)).toEqual([]);
    const [packPath] = Object.keys(bj.packs ?? {});
    expect(packPath).toMatch(/^media\/packs\/1\.[0-9a-f]{8}\.bin$/);
    expect(z[`game/${packPath}`]).toBeDefined();
    // o build comum (a pasta do site) não mudou: sem packs
    const site = JSON.parse(readFileSync(join(w.paths.dist, 'minimal', 'game', 'build.json'), 'utf8')) as BuildManifest;
    expect(site.packs).toBeUndefined();
    expect(Object.values(site.images).some((b) => b.pack)).toBe(false);
  });

  it('uso: --agrupar-midia com --sem-agrupar = 2; sem --itch = 2; o despachante aceita as opções', async () => {
    makeWorld();
    const both = capture();
    expect(
      await main(['export', 'minimal', '--itch', '--agrupar-midia', '--sem-agrupar'], both, [EXPORT_COMMAND]),
    ).toBe(2);
    expect(both.text()).toMatch(/Escolha UM: --agrupar-midia ou --sem-agrupar/);
    const zip = capture();
    expect(await main(['export', 'minimal', '--zip', '--agrupar-midia'], zip, [EXPORT_COMMAND])).toBe(2);
    expect(zip.text()).toMatch(/só valem com --itch/);
    expect(EXPORT_COMMAND.usage).toMatch(/--agrupar-midia/);
  });
});
