/**
 * F7 B1 marco 2 — `vnbobo export <projeto> --zip|--itch` (PLANO_F7 "B1"; F7_DESENHO §8, §9): o MESMO build do `vnbobo
 * build` e o MESMO pacote do `@vnbobo/deploy` (D1) — o arquivo gravado é byte a byte o que o motorista do D1 grava para a
 * mesma pasta (sha256), sem os pedaços retidos nem o `retained.json`. Projeto SINTÉTICO (`f7-world.ts`).
 */
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  createRedactor,
  driverFor,
  memoryStore,
  publishedCopyRelPath,
  type DeployContext,
  type DeployDriver,
} from '@vnbobo/deploy';
import { sha256File } from '../src/commands/deploy.ts';
import { EXPORT_COMMAND, exportCommand } from '../src/commands/export.ts';
import { main } from '../src/index.ts';
import {
  NOW,
  bigSection,
  capture,
  cleanupRoots,
  editSlideText,
  makeWorld,
  readJson,
  writePublishJson,
  type World,
} from './f7-world.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(cleanupRoots);

const build = (w: World) => ({ paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir });
const localCtx = (): DeployContext => {
  const redactor = createRedactor();
  return {
    credentials: memoryStore(redactor),
    redactor,
    transport: () => {
      throw new Error('sem rede');
    },
  };
};

/** O que o motorista do D1 grava para a mesma pasta (a referência do critério (e)). */
async function d1Package(kind: 'zip' | 'itch-zip', siteDir: string, outFile: string) {
  const d = driverFor(kind) as DeployDriver;
  const ctx = localCtx();
  const input = {
    target: kind === 'zip' ? ({ id: 'zip', kind: 'zip' } as const) : ({ id: 'itch', kind: 'itch-zip' } as const),
    projectId: 'minimal',
    siteDir,
    hideFromSearch: true,
    outFile,
  };
  const plan = await d.plan(input, ctx);
  const res = await d.commit(plan, input, ctx, () => {});
  return { plan, res, sha: sha256File(outFile) };
}

const shaOf = (text: string): string => /sha256 ([0-9a-f]{64})/.exec(text)?.[1] ?? '';

describe('vnbobo export', () => {
  it('--zip: constrói, grava o .zip e o sha256 = o do motorista do D1 na mesma pasta', async () => {
    const w = makeWorld();
    const out = join(w.root, 'pacotes', 'jogo.zip');
    const io = capture();
    expect(await exportCommand('minimal', io, { kind: 'zip', out, build: build(w) }), io.text()).toBe(0);
    expect(existsSync(out)).toBe(true);
    expect(io.text()).toMatch(/Arquivo \.zip: .*jogo\.zip — \d+ arquivo\(s\)/);
    const ref = await d1Package('zip', join(w.paths.dist, 'minimal'), join(w.root, 'ref', 'jogo.zip'));
    expect(shaOf(io.text())).toBe(ref.sha);
    expect(sha256File(out)).toBe(ref.sha);
    // determinístico: exportar de novo sem construir = o mesmo arquivo
    const io2 = capture();
    expect(await exportCommand('minimal', io2, { kind: 'zip', out, noBuild: true, build: build(w) })).toBe(0);
    expect(shaOf(io2.text())).toBe(ref.sha);
  });

  it('--itch: o pacote do itch.io do D1 (sem o kit, licenças juntadas); sha256 igual; o guia do itch aparece', async () => {
    const w = makeWorld();
    writePublishJson(w.dir, {
      version: 1,
      targets: [{ id: 'itch', kind: 'itch-zip', page: 'https://fulano.itch.io/jogo' }],
    });
    const out = join(w.root, 'pacotes', 'jogo-itch.zip');
    const io = capture();
    expect(await exportCommand('minimal', io, { kind: 'itch-zip', out, build: build(w) }), io.text()).toBe(0);
    expect(io.text()).toContain('DESTINO: pacote para o itch.io em');
    expect(io.text()).toContain('Endereço: https://fulano.itch.io/jogo');
    expect(io.text()).toMatch(/aviso: Depois de gerar: No itch\.io/);
    const ref = await d1Package('itch-zip', join(w.paths.dist, 'minimal'), join(w.root, 'ref', 'jogo-itch.zip'));
    expect(sha256File(out)).toBe(ref.sha);
    const paths = ref.plan.finalFiles.map((f) => f.path);
    for (const kit of ['.nojekyll', '_headers', 'vercel.json', 'PUBLICAR.md', '.github/workflows/deploy.yml'])
      expect(paths, kit).not.toContain(kit);
    expect(paths).toContain('index.html');
  });

  it('sem os pedaços RETIDOS nem o retained.json (com uma versão publicada registrada)', async () => {
    const w = makeWorld();
    bigSection(w.dir, 120);
    expect(
      await exportCommand('minimal', capture(), { kind: 'zip', out: join(w.root, 'v1.zip'), build: build(w) }),
    ).toBe(0);
    const site = join(w.paths.dist, 'minimal');
    // "No ar ✓" da v1 (a cópia que o D1 grava) e uma edição: a reconstrução retém o pedaço da v1
    const copy = join(w.cacheDir, ...publishedCopyRelPath('minimal', 'gh').split('/'));
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(join(site, 'game', 'build.json'), copy);
    editSlideText(w.dir, 60, 'editado');
    const out = join(w.root, 'v2.zip');
    const io = capture();
    expect(await exportCommand('minimal', io, { kind: 'zip', out, build: build(w) })).toBe(0);
    const retained = readJson<{ files: string[] }>(join(site, 'game', 'retained.json')).files;
    expect(retained).toHaveLength(1);
    expect(existsSync(join(site, 'game', retained[0]!))).toBe(true); // no SITE fica (está no ar)
    const ref = await d1Package('zip', site, join(w.root, 'ref.zip'));
    const inZip = ref.plan.finalFiles.map((f) => f.path);
    // PE50 (depois da F8): o retained.json do site fica fora, mas o pacote leva um VAZIO (o player com SW o pede)
    expect(inZip.filter((p) => p === 'game/retained.json')).toHaveLength(1);
    expect(inZip).not.toContain(`game/${retained[0]}`);
    expect(ref.res.output?.files).toBe(inZip.length);
    expect(sha256File(out)).toBe(ref.sha);
    // PE51 (depois da F8; ajuste DECLARADO da trilha OFFLINE): o pedaço retido continua "fora do envio"; o
    // retained.json não (o pacote leva o vazio) — dito numa linha própria
    expect(io.text()).toMatch(/Fica fora do envio: .*game\/chapters\/demo\//);
    expect(io.text()).not.toMatch(/Fica fora do envio: .*game\/retained\.json/);
    expect(io.text()).toContain('game/retained.json: vazio (nenhum pedaço retido)');
  });

  it('uso: sem tipo / os dois tipos = 2; --no-build sem site = 1; projeto inexistente = 1', async () => {
    const w = makeWorld();
    expect(await main(['export', 'minimal'], capture(), [EXPORT_COMMAND])).toBe(2);
    const both = capture();
    expect(await main(['export', 'minimal', '--zip', '--itch'], both, [EXPORT_COMMAND])).toBe(2);
    expect(both.text()).toMatch(/Escolha UM: --zip ou --itch/);
    const io = capture();
    expect(await exportCommand('minimal', io, { kind: 'zip', noBuild: true, build: build(w) })).toBe(1);
    expect(io.text()).toMatch(/sem site construído/);
    expect(await exportCommand('nao-existe', capture(), { kind: 'zip', build: build(w) })).toBe(1);
    rmSync(join(w.paths.dist, 'minimal'), { recursive: true, force: true });
  });

  it('o pacote nunca fica DENTRO da pasta do site (o D1 recusa; nada gravado)', async () => {
    const w = makeWorld();
    const io = capture();
    const inside = join(w.paths.dist, 'minimal', 'jogo.zip');
    expect(await exportCommand('minimal', io, { kind: 'zip', out: inside, build: build(w) })).toBe(1);
    expect(io.text()).toMatch(/não pode ficar dentro da pasta do site/);
    expect(existsSync(inside)).toBe(false);
  });
});
