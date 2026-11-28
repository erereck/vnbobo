/**
 * F8.01 — a marca da engine (`engineStamp` → `BuildManifest.engine`, F8_DESENHO §1 e §7): versão do pacote; com git, o
 * commit (40 hex) e se a árvore estava suja; sem git no PATH (ou fora da raiz do repositório da engine), só a versão.
 * O campo vai para o `game/build.json` (o formato o conhece desde o S0 marco 1) e o manifesto gravado valida sem aviso.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { validateBuildManifest, type BuildManifest } from '@vnbobo/format';
import { buildCommand, buildSite } from '../src/commands/build.ts';
import { REPO_ROOT } from '../src/paths.ts';
import { ENGINE_PACKAGE_VERSION, describeEngineStamp, engineStamp } from '../src/project-dir.ts';
import { NOW, capture, cleanupRoots, makeWorld, readJson } from './f7-world.ts';

const temps: string[] = [];
afterAll(() => {
  cleanupRoots();
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

const git = (args: string[]): string | null => {
  const r = spawnSync('git', ['-C', REPO_ROOT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
  return r.status === 0 ? r.stdout : null;
};
const hasGitRepo = git(['rev-parse', '--show-toplevel']) !== null;

/** O ambiente sem o `git`: PATH numa pasta vazia (as chaves `Path`/`PATH` do Windows tiradas). */
function envWithoutGit(): Record<string, string | undefined> {
  const empty = mkdtempSync(join(tmpdir(), 'vnbobo-f801-nogit-'));
  temps.push(empty);
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (k.toLowerCase() !== 'path') env[k] = v;
  env['PATH'] = empty;
  return env;
}

describe('F8.01 — engineStamp', () => {
  it.skipIf(!hasGitRepo)('com git: versão do pacote, o commit (40 hex = HEAD) e a árvore suja = git status', () => {
    const s = engineStamp({ root: REPO_ROOT });
    expect(s.version).toBe(ENGINE_PACKAGE_VERSION);
    expect(s.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(s.commit).toBe(git(['rev-parse', 'HEAD'])?.trim());
    expect(typeof s.dirty).toBe('boolean');
    expect(s.dirty).toBe((git(['status', '--porcelain']) ?? '').trim() !== '');
    expect(Object.keys(s).sort()).toEqual(['commit', 'dirty', 'version']);
    // nenhum caminho na marca
    for (const v of Object.values(s)) expect(String(v)).not.toMatch(/[\\/:]/);
  });

  it('sem git no PATH: só a versão (nenhum outro campo, nenhum caminho)', () => {
    const s = engineStamp({ root: REPO_ROOT, env: envWithoutGit() });
    expect(s).toEqual({ version: ENGINE_PACKAGE_VERSION });
  });

  it('a raiz não é a do repositório achado (pacote dentro do repositório de outro; pasta sem git): só a versão', () => {
    expect(engineStamp({ root: join(REPO_ROOT, 'packages', 'cli') })).toEqual({ version: ENGINE_PACKAGE_VERSION });
    const plain = mkdtempSync(join(tmpdir(), 'vnbobo-f801-plain-'));
    temps.push(plain);
    expect(engineStamp({ root: plain, version: '9.9.9' })).toEqual({ version: '9.9.9' });
  });

  it('describeEngineStamp: a linha do terminal', () => {
    expect(describeEngineStamp({ version: '1.2.3' })).toBe('1.2.3');
    expect(describeEngineStamp({ version: '1.2.3', commit: 'a'.repeat(40), dirty: false })).toBe(
      `1.2.3 · commit ${'a'.repeat(12)}`,
    );
    expect(describeEngineStamp({ version: '1.2.3', commit: 'b'.repeat(40), dirty: true })).toMatch(
      /commit b{12} \(árvore com mudanças não commitadas\)$/,
    );
  });
});

describe('F8.01 — BuildManifest.engine no build', { timeout: 120_000 }, () => {
  it('o build devolve a marca e a grava no build.json (validado, sem aviso), antes do projectSha256', async () => {
    const w = makeWorld();
    const engine = { version: '0.0.0', commit: 'c'.repeat(40), dirty: true };
    const r = await buildSite('minimal', { paths: w.paths, playerDist: w.player, now: NOW, engine });
    expect(r.engine).toEqual(engine);
    expect(r.manifest.engine).toEqual(engine);
    const written = readJson<BuildManifest>(join(r.outDir, 'game', 'build.json'));
    expect(written.engine).toEqual(engine);
    const v = validateBuildManifest(written);
    expect(v.ok).toBe(true);
    expect(v.warnings).toEqual([]);
    // W15: os campos de antes na mesma ordem; o projectSha256 continua o último
    const keys = Object.keys(written);
    expect(keys.at(-1)).toBe('projectSha256');
    expect(keys.at(-2)).toBe('engine');
  });

  it('sem marca injetada: a raiz de teste não é repositório → só a versão; o terminal mostra a linha "engine:"', async () => {
    const w = makeWorld();
    const io = capture();
    expect(await buildCommand('minimal', io, { paths: w.paths, playerDist: w.player, now: NOW })).toBe(0);
    expect(io.text()).toContain(`\n  engine: ${ENGINE_PACKAGE_VERSION} (em game/build.json)\n`);
    const written = readJson<BuildManifest>(join(w.paths.dist, 'minimal', 'game', 'build.json'));
    expect(written.engine).toEqual({ version: ENGINE_PACKAGE_VERSION });
  });

  it('o validador do formato recusa uma marca malformada (commit que não é 40 hex)', () => {
    const v = validateBuildManifest({
      format: 'novelo-build/1',
      projectId: 'x',
      builtAt: NOW().toISOString(),
      engineVersion: '0.0.0',
      images: {},
      media: {},
      fontsCss: 'fonts/fonts.css',
      sections: {},
      chunkSlides: 50,
      tables: {},
      totalBytes: 1,
      engine: { version: '0.0.0', commit: 'HEAD' },
    });
    expect(v.ok).toBe(false);
  });
});
