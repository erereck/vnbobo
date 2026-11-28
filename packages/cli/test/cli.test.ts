import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { notImplemented } from '@vnbobo/format';
import { COMMANDS, loadCatalog, main, vnboboPaths, type CliCommand, type CliIO } from '../src/index.ts';

function capture(): CliIO & { out: (l: string) => void; text: () => string } {
  const lines: string[] = [];
  return { out: (l) => lines.push(l), err: (l) => lines.push(l), text: () => lines.join('\n') };
}

describe('despachante', () => {
  it('ajuda lista todos os comandos', async () => {
    const io = capture();
    expect(await main(['--help'], io)).toBe(0);
    for (const c of COMMANDS) expect(io.text()).toContain(c.name);
  });

  it('comando desconhecido → código 2', async () => {
    expect(await main(['voar'], capture())).toBe(2);
  });

  it('opção desconhecida → código 2 com uso', async () => {
    const io = capture();
    expect(await main(['build', 'x', '--foo'], io)).toBe(2);
    expect(io.text()).toContain('Uso:');
  });

  it('opções da T13 (pedidos do T11 e do T12) chegam aos comandos; --help as cita', async () => {
    const seen: Record<string, Record<string, unknown>> = {};
    const spy = COMMANDS.map((c): CliCommand => ({
      ...c,
      run: (_pos, values) => {
        seen[c.name] = values;
        return Promise.resolve(0);
      },
    }));
    expect(await main(['import', 'x', '--force'], capture(), spy)).toBe(0);
    expect(seen['import']).toMatchObject({ force: true });
    expect(
      await main(['build', 'x', '--site-url', 'https://a.b/c/', '--allow', 'partial,drafts'], capture(), spy),
    ).toBe(0);
    expect(seen['build']).toMatchObject({ 'site-url': 'https://a.b/c/', allow: 'partial,drafts' });
    expect(await main(['preview', 'x', '--player-dist', 'packages/player/dist'], capture(), spy)).toBe(0);
    expect(seen['preview']).toMatchObject({ 'player-dist': 'packages/player/dist' });
    expect(await main(['fidelity', 'x', '--concurrency', '3', '--no-cache', '--no-transitions'], capture(), spy)).toBe(
      0,
    );
    expect(seen['fidelity']).toMatchObject({ concurrency: '3', 'no-cache': true, 'no-transitions': true });
    const io = capture();
    expect(await main(['build', '--help'], io)).toBe(0);
    expect(io.text()).toContain('VNBOBO_BUILD_ALLOW');
    expect(io.text()).toContain('--site-url');
  });

  it('comando que lança NotImplementedError → código 3 e mensagem amigável', async () => {
    const io = capture();
    const stub: CliCommand = {
      name: 'stub',
      summary: 's',
      usage: 'vnbobo stub',
      options: {},
      run: () => notImplemented('cli.stub'),
    };
    expect(await main(['stub'], io, [stub])).toBe(3);
    expect(io.text()).toContain('ainda não foi implementado');
  });
});

describe('caminhos e catálogo privado', () => {
  const paths = vnboboPaths();
  it('local/ fica na raiz do monorepo', () => {
    expect(paths.projects.replaceAll('\\', '/')).toMatch(/\/local\/projects$/);
    expect(paths.dist.replaceAll('\\', '/')).toMatch(/\/local\/dist$/);
  });

  it.skipIf(!existsSync(paths.catalog))('catálogo local é válido (só na máquina do autor)', () => {
    const cat = loadCatalog(paths.catalog);
    expect(Object.keys(cat).sort()).toEqual(['jantar', 'salve', 'subteste']);
    expect(cat['subteste']?.sources.map((s) => s.chapter)).toEqual(['menu', 'ep1', 'ep2', 'ep3']);
  });
});
