/**
 * F8.01 — projeto em qualquer pasta: os critérios do `docs/PLANO_F8.md` (F8.01) medidos com projetos SINTÉTICOS (a
 * fixture `minimal` copiada para pastas temporárias FORA da raiz) e o player falso dos testes da F7:
 *   (a) `--dir` gera o MESMO site que `local/projects` (byte a byte; o `PUBLICAR.md` difere só no comando de exemplo);
 *   (b) `verify --dir` = o mesmo relatório; `preview --dir` = o mesmo jogo; os patches lidos da pasta do projeto;
 *   (c) pasta sem `project.json` → mensagem e código ≠ 0, pelo despachante;
 *   (d) o site não contém o caminho da pasta;
 *   (e) nada gravado fora de `--dir`/`--out`/`--cache` (listas de arquivos antes/depois);
 *   (f) dois builds SIMULTÂNEOS (dois processos) de projetos diferentes não se atrapalham.
 * A marca da engine (g) está em `dir-engine.test.ts`.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { Project } from '@vnbobo/format';
import { buildSite, type BuildOptions } from '../src/commands/build.ts';
import { exportCommand } from '../src/commands/export.ts';
import { verifyCommand } from '../src/commands/verify.ts';
import { IMPORT_MARKER_FILE, checkPublishable } from '../src/config.ts';
import { main } from '../src/index.ts';
import { REPO_ROOT, vnboboPaths, type VnboboPaths } from '../src/paths.ts';
import { DIR_COMMAND_ARG, locateProject, type ProjectLocation } from '../src/project-dir.ts';
import { startPreviewServer } from '../src/server-preview.ts';
import { FIXTURE, NOW, bigSection, capture, fakePlayer, listAll, readJson } from './f7-world.ts';

const temps: string[] = [];
const temp = (prefix: string): string => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Nome da pasta do projeto externo: único, para a busca "o site não contém a pasta". */
const FOLDER = 'pasta-externa-f801';
const ENGINE = { version: '0.0.0' };

interface Setup {
  root: string;
  base: VnboboPaths;
  player: string;
  /** Pasta de cima do projeto externo. */
  ext: string;
  /** O projeto externo (cópia da fixture). */
  game: string;
}

function setup(): Setup {
  const root = temp('vnbobo-f801-root-');
  const base = vnboboPaths(root);
  cpSync(FIXTURE, join(base.projects, 'minimal'), { recursive: true });
  const ext = temp('vnbobo-f801-ext-');
  const game = join(ext, FOLDER);
  cpSync(FIXTURE, game, { recursive: true });
  return { root, base, player: fakePlayer(root), ext, game };
}

const locDir = (s: Setup, values: Record<string, string> = {}): ProjectLocation =>
  locateProject({ positionals: [], values: { dir: s.game, ...values } }, { paths: s.base, env: {} });

/** O que o `run` do `build` faz com a localização (sem o player de verdade). */
function buildAt(loc: ProjectLocation, s: Setup, extra: Partial<BuildOptions> = {}) {
  return buildSite(loc.id, {
    paths: loc.paths,
    ...(loc.out ? { out: loc.out } : {}),
    ...(loc.commandArg !== loc.id ? { projectArg: loc.commandArg } : {}),
    playerDist: s.player,
    now: NOW,
    engine: ENGINE,
    ...extra,
  });
}

/** Caminho relativo → sha256 de cada arquivo da pasta. */
function hashes(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rel of listAll(dir))
    out[rel] = createHash('sha256')
      .update(readFileSync(join(dir, rel)))
      .digest('hex');
  return out;
}

/** Caminho → tamanho:data de cada arquivo (as listas "antes/depois" do critério (e)). */
function snapshot(dir: string): Map<string, string> {
  const m = new Map<string, string>();
  if (!existsSync(dir)) return m;
  for (const rel of listAll(dir)) {
    const st = statSync(join(dir, rel));
    m.set(rel, `${st.size}:${st.mtimeMs}`);
  }
  return m;
}

/** Arquivos novos ou mudados entre duas listas. */
const changed = (before: Map<string, string>, after: Map<string, string>): string[] =>
  [...after].filter(([k, v]) => before.get(k) !== v).map(([k]) => k);

describe('F8.01 — build --dir', { timeout: 180_000 }, () => {
  it('(a) o site de uma cópia FORA da raiz é byte a byte o de local/projects (menos o comando do PUBLICAR.md)', async () => {
    const s = setup();
    const local = await buildSite('minimal', { paths: s.base, playerDist: s.player, now: NOW, engine: ENGINE });
    // a cópia externa com o MESMO nome de pasta (o nome da pasta é o <projeto>) e com outro nome
    const sameName = join(s.ext, 'mesmo', 'minimal');
    cpSync(FIXTURE, sameName, { recursive: true });
    for (const dir of [sameName, s.game]) {
      const loc = locateProject({ positionals: [], values: { dir } }, { paths: s.base, env: {} });
      const r = await buildAt(loc, s);
      expect(r.outDir).toBe(join(dir, '..', 'dist', loc.id));
      const a = hashes(local.outDir);
      const b = hashes(r.outDir);
      expect(Object.keys(b)).toEqual(Object.keys(a));
      const differ = Object.keys(a).filter((k) => a[k] !== b[k]);
      expect(differ).toEqual(['PUBLICAR.md']);
      // o PUBLICAR.md cita o projeto por --dir (sem o caminho); trocado pelo <projeto>, é o mesmo texto
      const guideLocal = readFileSync(join(local.outDir, 'PUBLICAR.md'), 'utf8');
      const guideDir = readFileSync(join(r.outDir, 'PUBLICAR.md'), 'utf8');
      expect(guideDir).toContain(`npm run vnbobo -- build ${DIR_COMMAND_ARG}`);
      expect(guideDir.split(DIR_COMMAND_ARG).join('minimal')).toBe(guideLocal);
      expect(r.manifest).toEqual(local.manifest);
      expect(r.engine).toEqual(local.engine);
    }
  });

  it('(d) o site não contém o caminho nem o nome da pasta do projeto', async () => {
    const s = setup();
    const r = await buildAt(locDir(s), s);
    // nos arquivos de TEXTO: qualquer caminho de PC; nos binários (fontes, imagens), o caminho e o nome da pasta
    const anyPath = [':\\', '/home/', '/Users/'];
    const exact = [s.ext, s.ext.replaceAll('\\', '/'), FOLDER];
    const isText = (rel: string): boolean =>
      /\.(?:html|js|mjs|css|json|md|webmanifest|txt|yml|xml|svg)$|(?:^|\/)(?:_headers|\.nojekyll)$/.test(rel);
    const hits: string[] = [];
    let texts = 0;
    for (const rel of listAll(r.outDir)) {
      const text = readFileSync(join(r.outDir, rel)).toString('latin1');
      if (isText(rel)) texts++;
      for (const n of isText(rel) ? [...anyPath, ...exact] : exact) if (text.includes(n)) hits.push(`${rel}: ${n}`);
    }
    expect(texts).toBeGreaterThan(8);
    expect(hits).toEqual([]);
  });

  it('(e) nada gravado fora de --dir/--out/--cache; sem eles, só nas pastas irmãs dist/<nome> e .cache', async () => {
    const s = setup();
    const elsewhere = temp('vnbobo-f801-out-');
    const out = join(elsewhere, 'site');
    const cache = join(elsewhere, 'cache');
    const before = { root: snapshot(s.root), ext: snapshot(s.ext), elsewhere: snapshot(elsewhere) };
    const r = await buildAt(locDir(s, { out, cache }), s);
    expect(r.outDir).toBe(out);
    expect(r.cacheDir).toBe(join(cache, 'assets'));
    expect(changed(before.root, snapshot(s.root))).toEqual([]); // a raiz (engine/local) intocada
    expect(changed(before.ext, snapshot(s.ext))).toEqual([]); // o projeto intocado, nada ao lado dele
    expect(readdirSync(s.ext)).toEqual([FOLDER]);
    const news = changed(before.elsewhere, snapshot(elsewhere));
    expect(news.length).toBeGreaterThan(0);
    expect(news.filter((f) => !f.startsWith('site/') && !f.startsWith('cache/'))).toEqual([]);
    expect(news.some((f) => f.startsWith('cache/assets/'))).toBe(true);
    // sem --out/--cache: os padrões ao lado do projeto
    const before2 = { root: snapshot(s.root), game: snapshot(s.game), ext: snapshot(s.ext) };
    const r2 = await buildAt(locDir(s), s);
    expect(r2.outDir).toBe(join(s.ext, 'dist', FOLDER));
    expect(r2.cacheDir).toBe(join(s.ext, '.cache', 'assets'));
    expect(changed(before2.root, snapshot(s.root))).toEqual([]);
    expect(changed(before2.game, snapshot(s.game))).toEqual([]);
    const news2 = changed(before2.ext, snapshot(s.ext));
    expect(news2.filter((f) => !f.startsWith(`dist/${FOLDER}/`) && !f.startsWith('.cache/'))).toEqual([]);
    // a pasta temporária do build (irmã da saída) não sobra
    expect(readdirSync(join(s.ext, 'dist'))).toEqual([FOLDER]);
  });

  it('(f) dois builds SIMULTÂNEOS (dois processos) de projetos diferentes = os mesmos bytes de cada um sozinho', async () => {
    const s = setup();
    // projeto B: outra pasta, outro título, outra seção (120 slides → 3 pedaços)
    const b = join(temp('vnbobo-f801-b-'), 'outro');
    cpSync(FIXTURE, b, { recursive: true });
    bigSection(b);
    const pj = readJson<Project>(join(b, 'project.json'));
    pj.title = 'Outro jogo sintético';
    writeFileSync(join(b, 'project.json'), JSON.stringify(pj));
    const runner = join(temp('vnbobo-f801-runner-'), 'runner.mjs');
    const url = (p: string): string => pathToFileURL(join(REPO_ROOT, p)).href;
    writeFileSync(
      runner,
      [
        `import { buildSite } from ${JSON.stringify(url('packages/cli/src/commands/build.ts'))};`,
        `import { vnboboPaths } from ${JSON.stringify(url('packages/cli/src/paths.ts'))};`,
        `import { locateProject } from ${JSON.stringify(url('packages/cli/src/project-dir.ts'))};`,
        'const [dir, out, cache, player, root] = process.argv.slice(2);',
        'const loc = locateProject({ positionals: [], values: { dir, out, cache } }, { paths: vnboboPaths(root), env: {} });',
        "const r = await buildSite(loc.id, { paths: loc.paths, out: loc.out, playerDist: player, projectArg: loc.commandArg, now: () => new Date('2026-10-18T12:00:00.000Z'), engine: { version: '0.0.0' } });",
        'process.stdout.write(JSON.stringify({ outDir: r.outDir, cacheDir: r.cacheDir }));',
      ].join('\n'),
    );
    const work = temp('vnbobo-f801-par-');
    const runOne = (dir: string, tag: string): Promise<{ code: number | null; stdout: string; stderr: string }> =>
      new Promise((done) => {
        const child = spawn(
          process.execPath,
          [runner, dir, join(work, `out-${tag}`), join(work, `cache-${tag}`), s.player, s.root],
          { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
        child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
        child.on('close', (code) => done({ code, stdout, stderr }));
      });
    // sozinhos
    const aloneA = await runOne(s.game, 'a1');
    expect(aloneA.code, aloneA.stderr).toBe(0);
    const aloneB = await runOne(b, 'b1');
    expect(aloneB.code, aloneB.stderr).toBe(0);
    // juntos, com saídas e caches NOVOS (as conversões também rodam ao mesmo tempo)
    const [togetherA, togetherB] = await Promise.all([runOne(s.game, 'a2'), runOne(b, 'b2')]);
    expect(togetherA.code, togetherA.stderr).toBe(0);
    expect(togetherB.code, togetherB.stderr).toBe(0);
    const ha = hashes(join(work, 'out-a1'));
    const hb = hashes(join(work, 'out-b1'));
    expect(hashes(join(work, 'out-a2'))).toEqual(ha);
    expect(hashes(join(work, 'out-b2'))).toEqual(hb);
    expect(ha['game/project.json']).not.toBe(hb['game/project.json']);
    expect(Object.keys(hb).filter((k) => k.startsWith('game/chapters/')).length).toBe(3);
    // cada build só no seu cache
    expect(JSON.parse(togetherA.stdout)).toEqual({
      outDir: join(work, 'out-a2'),
      cacheDir: join(work, 'cache-a2', 'assets'),
    });
    expect(readdirSync(work).sort()).toEqual([
      'cache-a1',
      'cache-a2',
      'cache-b1',
      'cache-b2',
      'out-a1',
      'out-a2',
      'out-b1',
      'out-b2',
    ]);
  });

  it('export --dir: o site na saída padrão ao lado do projeto e o .zip ao lado do site (o mesmo do local)', async () => {
    const s = setup();
    const opts = { playerDist: s.player, now: NOW, engine: ENGINE };
    const local = capture();
    expect(await exportCommand('minimal', local, { kind: 'zip', build: { paths: s.base, ...opts } })).toBe(0);
    const loc = locDir(s);
    const io = capture();
    const build = { paths: loc.paths, projectArg: loc.commandArg, ...opts };
    expect(await exportCommand(loc.id, io, { kind: 'zip', build })).toBe(0);
    const zip = join(s.ext, 'dist', `${FOLDER}.zip`);
    expect(existsSync(zip)).toBe(true);
    expect(readdirSync(s.ext).sort()).toEqual(['.cache', 'dist', FOLDER]);
    expect(readdirSync(join(s.ext, 'dist')).sort()).toEqual([FOLDER, `${FOLDER}.zip`]);
    // --out = o ARQUIVO do pacote (como sempre)
    const file = join(temp('vnbobo-f801-zip-'), 'jogo.zip');
    expect(await exportCommand(loc.id, capture(), { kind: 'zip', out: file, build })).toBe(0);
    expect(existsSync(file)).toBe(true);
  });
});

describe('F8.01 — verify, preview e patches com --dir', { timeout: 180_000 }, () => {
  it('(b) verify --dir (pelo despachante) = o relatório de local/projects; --json também', async () => {
    const s = setup();
    const sameName = join(s.ext, 'mesmo', 'minimal');
    cpSync(FIXTURE, sameName, { recursive: true });
    const norm = (t: string): string =>
      t
        .replace(/\d+(?:[.,]\d+)? ?ms/g, '<ms>')
        .replace(/"(load|verify)Ms": \d+/g, '"$1Ms": 0')
        .replace(/"generatedAt": "[^"]+"/g, '"generatedAt": "?"');
    const local = capture();
    expect(await verifyCommand('minimal', local, { paths: s.base, now: NOW })).toBe(0);
    const viaDir = capture();
    expect(await main(['verify', '--dir', sameName], viaDir)).toBe(0);
    expect(norm(viaDir.text())).toBe(norm(local.text()));
    const localJson = capture();
    expect(await verifyCommand('minimal', localJson, { paths: s.base, json: true, now: NOW })).toBe(0);
    const dirJson = capture();
    expect(await main(['verify', '--dir', sameName, '--json'], dirJson)).toBe(0);
    expect(norm(dirJson.text())).toBe(norm(localJson.text()));
    // VNBOBO_PROJECT_DIR no lugar do --dir
    const prev = process.env['VNBOBO_PROJECT_DIR'];
    process.env['VNBOBO_PROJECT_DIR'] = sameName;
    try {
      const env = capture();
      expect(await main(['verify'], env)).toBe(0);
      expect(norm(env.text())).toBe(norm(local.text()));
    } finally {
      if (prev === undefined) delete process.env['VNBOBO_PROJECT_DIR'];
      else process.env['VNBOBO_PROJECT_DIR'] = prev;
    }
  });

  it('(c) pasta sem project.json / que não existe → mensagem clara e código ≠ 0 em todos os comandos', async () => {
    const s = setup();
    const empty = join(s.ext, 'vazia');
    mkdirSync(empty);
    const argv: string[][] = [
      ['build', '--dir', empty],
      ['verify', '--dir', empty],
      ['export', '--dir', empty, '--zip'],
      ['preview', '--dir', empty],
      ['report', '--dir', empty],
      ['fidelity', '--dir', empty],
    ];
    for (const a of argv) {
      const io = capture();
      expect(await main(a, io), a.join(' ')).toBe(1);
      expect(io.text(), a.join(' ')).toMatch(
        /--dir: .*vazia não tem project\.json — não é a pasta de um projeto VNbobo/,
      );
    }
    const io = capture();
    expect(await main(['build', '--dir', join(s.ext, 'nao-existe')], io)).toBe(1);
    expect(io.text()).toMatch(/a pasta do projeto não existe/);
    const both = capture();
    expect(await main(['build', 'minimal', '--dir', s.game], both)).toBe(2);
    expect(both.text()).toMatch(/OU --dir/);
    const out = capture();
    expect(await main(['verify', '--dir', s.game, '--out', 'x'], out)).toBe(2);
    expect(out.text()).toMatch(/--out não se aplica a "verify"/);
  });

  it('(b) preview --dir serve o mesmo jogo (project.json, build.json, pedaços, variantes) com o cache ao lado do projeto', async () => {
    const s = setup();
    const loc = locDir(s);
    const fetchAll = async (url: string, paths: string[]): Promise<Record<string, string>> => {
      const out: Record<string, string> = {};
      for (const p of paths) {
        const r = await fetch(new URL(p, url));
        expect(r.status, p).toBe(200);
        out[p] = createHash('sha256')
          .update(Buffer.from(await r.arrayBuffer()))
          .digest('hex');
      }
      return out;
    };
    const serve = async (id: string, paths: VnboboPaths) => {
      const server = await startPreviewServer(id, { paths, port: 0, player: 'none' });
      try {
        const bj = (await (await fetch(new URL('game/build.json', server.url))).json()) as {
          sections: Record<string, string[]>;
          images: Record<string, { file: string }>;
        };
        const files = [
          'game/project.json',
          ...Object.values(bj.sections)
            .flat()
            .map((f) => `game/${f}`),
          ...Object.values(bj.images).map((f) => `game/${f.file}`),
        ];
        return { projectDir: server.projectDir, files: await fetchAll(server.url, files), bj };
      } finally {
        await server.close();
      }
    };
    const a = await serve('minimal', s.base);
    const b = await serve(loc.id, loc.paths);
    expect(b.projectDir).toBe(s.game);
    expect(Object.keys(b.files).length).toBeGreaterThan(2);
    expect(b.files).toEqual(a.files);
    expect(b.bj.sections).toEqual(a.bj.sections);
    // a variante foi gerada no cache do projeto (ao lado dele), não no local/.cache da raiz
    expect(existsSync(join(s.ext, '.cache', 'assets'))).toBe(true);
    expect(existsSync(join(s.ext, '.cache', 'preview', FOLDER))).toBe(true);
    expect(existsSync(join(s.base.cache, 'preview', FOLDER))).toBe(false);
  });

  it('os patches são os da pasta do projeto (cópia com outro nome também); a importação parcial lê os do jogo, ao lado', () => {
    const s = setup();
    const patch = (...ids: string[]): string =>
      JSON.stringify({
        format: 'novelo-patches/1',
        patches: ids.map((id) => ({
          id,
          description: 'x',
          target: { kind: 'slide', id: 'demo.s256' },
          ops: [{ op: 'set', path: '/name', value: 'Novo' }],
        })),
      });
    const marker = (dir: string, game: string, only?: string): void => {
      mkdirSync(join(dir, 'import'), { recursive: true });
      writeFileSync(
        join(dir, IMPORT_MARKER_FILE),
        JSON.stringify({
          format: 'novelo-cli-import/1',
          game,
          importedAt: NOW().toISOString(),
          patchFiles: [],
          ...(only ? { only, selection: { demo: [1] } } : {}),
        }),
      );
    };
    const blockersOf = (dir: string): string[] => {
      const loc = locateProject({ positionals: [], values: { dir } }, { paths: s.base, env: {} });
      const p = readJson<Project>(join(dir, 'project.json'));
      return checkPublishable(loc.dir, loc.id, p, loc.paths).blockers.map((b) => `${b.kind}: ${b.message}`);
    };
    // patches/ da própria pasta, sem relatório: o build não tem como conferir → recusa (prova que foram LIDOS)
    mkdirSync(join(s.game, 'patches'));
    writeFileSync(join(s.game, 'patches', 'p.json'), patch('p1'));
    expect(blockersOf(s.game)).toEqual([
      'patches: 1 patch(es) em patches/ e nenhum import/report.json válido para conferir se foram aplicados',
    ]);
    // importado como "jogo-x" e copiado com outro nome: continuam os patches DELE (antes: os de <pai>/jogo-x)
    marker(s.game, 'jogo-x');
    expect(blockersOf(s.game)).toHaveLength(1);
    // importação parcial: os patches são os do jogo (a pasta canônica ao lado)
    const partial = join(s.ext, 'jogo-x.parcial');
    cpSync(FIXTURE, partial, { recursive: true });
    marker(partial, 'jogo-x', 'demo:1');
    const own = blockersOf(partial);
    expect(own.map((b) => b.split(':')[0])).toEqual(['partial']);
    mkdirSync(join(s.ext, 'jogo-x', 'patches'), { recursive: true });
    writeFileSync(join(s.ext, 'jogo-x', 'patches', 'p.json'), patch('p9'));
    expect(blockersOf(partial).map((b) => b.split(':')[0])).toEqual(['partial', 'patches']);
  });

  it('verify --dir mostra o bloqueio dos patches DA PASTA (pelo despachante)', async () => {
    const s = setup();
    mkdirSync(join(s.game, 'patches'));
    writeFileSync(
      join(s.game, 'patches', 'p.json'),
      JSON.stringify({
        format: 'novelo-patches/1',
        patches: [
          {
            id: 'p1',
            description: 'x',
            target: { kind: 'slide', id: 'demo.s256' },
            ops: [{ op: 'set', path: '/name', value: 'N' }],
          },
        ],
      }),
    );
    const io = capture();
    expect(await main(['verify', '--dir', s.game], io)).toBe(0); // o verify não muda o código por isso
    expect(io.text()).toMatch(/1 patch\(es\) em patches\/ e nenhum import\/report\.json/);
    expect(io.text()).toMatch(/o build RECUSA publicar/);
  });
});
