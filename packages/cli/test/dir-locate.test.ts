/**
 * F8.01 — projeto em qualquer pasta: a RESOLUÇÃO (`src/project-dir.ts`). `<projeto>` × `--dir` × `VNBOBO_PROJECT_DIR`,
 * os padrões de saída e cache (ao lado do projeto quando ele mora fora do repositório; em `local/` quando mora dentro),
 * `--out`/`--cache` nos dois modos, caminhos relativos e as mensagens de uso/pasta errada. Raiz e projetos SINTÉTICOS
 * (a fixture `minimal` copiada para pastas temporárias).
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { CliError, UsageError } from '../src/config.ts';
import { distDir, projectDir, vnboboPaths } from '../src/paths.ts';
import {
  DIR_COMMAND_ARG,
  cliCwd,
  locateForCommand,
  locateProject,
  type LocateOptions,
  type ProjectLocation,
} from '../src/project-dir.ts';
import { FIXTURE, capture } from './f7-world.ts';

const temps: string[] = [];
const temp = (prefix: string): string => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Uma "raiz de repositório" falsa com `local/projects/minimal` e um projeto FORA dela (`<ext>/jogo`). */
function setup(): { root: string; base: ReturnType<typeof vnboboPaths>; ext: string; game: string } {
  const root = temp('vnbobo-f801-root-');
  const base = vnboboPaths(root);
  cpSync(FIXTURE, join(base.projects, 'minimal'), { recursive: true });
  const ext = temp('vnbobo-f801-ext-');
  const game = join(ext, 'jogo');
  cpSync(FIXTURE, game, { recursive: true });
  return { root, base, ext, game };
}

const locate = (positionals: string[], values: Record<string, string | boolean | undefined>, opts: LocateOptions) =>
  locateProject({ positionals, values }, { env: {}, ...opts });

describe('F8.01 — locateProject', () => {
  it('<projeto>: local/projects/<id>, os caminhos de sempre; --out/--cache mandam e o cache da ENGINE fica', () => {
    const { base, root } = setup();
    const loc = locate(['minimal'], {}, { paths: base });
    expect(loc).toMatchObject({ id: 'minimal', from: 'local', external: false, commandArg: 'minimal' });
    expect(loc.dir).toBe(join(base.projects, 'minimal'));
    expect(loc.paths).toEqual(base);
    expect(loc.out).toBeUndefined();
    const withOpts = locate(['minimal'], { out: 'site', cache: 'c' }, { paths: base, cwd: root });
    expect(withOpts.out).toBe(join(root, 'site'));
    expect(withOpts.paths.cache).toBe(join(root, 'c'));
    expect(withOpts.paths.engineCache).toBe(base.cache);
    expect(withOpts.paths.projects).toBe(base.projects);
  });

  it('--dir FORA do repositório: projectDir(id) é a pasta; saída, relatório e cache ao lado dela; engine em local/.cache', () => {
    const { base, ext, game } = setup();
    const loc = locate([], { dir: game }, { paths: base });
    expect(loc).toMatchObject({ id: 'jogo', dir: game, from: 'dir', external: true, commandArg: DIR_COMMAND_ARG });
    expect(projectDir(loc.id, loc.paths)).toBe(game);
    expect(distDir(loc.id, loc.paths)).toBe(join(ext, 'dist', 'jogo'));
    expect(loc.paths.fidelity).toBe(join(ext, 'fidelity'));
    expect(loc.paths.cache).toBe(join(ext, '.cache'));
    expect(loc.paths.engineCache).toBe(base.cache);
    // o que é da ENGINE continua no repositório (raiz, catálogo, renders, local/)
    for (const k of ['root', 'local', 'catalog', 'renders'] as const) expect(loc.paths[k]).toBe(base[k]);
    // o comando de exemplo nunca leva o caminho
    expect(loc.commandArg).not.toContain(ext);
  });

  it('--dir relativo conta da pasta de quem chamou; --out/--cache relativos também', () => {
    const { base, ext, game } = setup();
    const loc = locate([], { dir: 'jogo', out: 'saida', cache: '../cc' }, { paths: base, cwd: ext });
    expect(loc.dir).toBe(game);
    expect(loc.out).toBe(join(ext, 'saida'));
    expect(loc.paths.cache).toBe(resolve(ext, '..', 'cc'));
  });

  it('--dir dentro de local/projects = o projeto local; em outro lugar do repositório: saída e cache em local/', () => {
    const { base, root } = setup();
    const same = locate([], { dir: join(base.projects, 'minimal') }, { paths: base });
    expect(same).toMatchObject({ id: 'minimal', external: false, commandArg: 'minimal' });
    expect(same.paths).toEqual(base);
    const inRepo = join(root, 'packages', 'fixtures', 'minimal');
    cpSync(FIXTURE, inRepo, { recursive: true });
    const loc = locate([], { dir: inRepo }, { paths: base });
    expect(loc.external).toBe(false);
    expect(projectDir(loc.id, loc.paths)).toBe(inRepo);
    expect(distDir(loc.id, loc.paths)).toBe(join(base.dist, 'minimal'));
    expect(loc.paths.cache).toBe(base.cache);
    expect(loc.paths.fidelity).toBe(base.fidelity);
  });

  it('VNBOBO_PROJECT_DIR (e o nome antigo NOVELO_) vale quando não há <projeto> nem --dir; o posicional e o --dir vencem', () => {
    const { base, game } = setup();
    const env = { VNBOBO_PROJECT_DIR: game };
    expect(locate([], {}, { paths: base, env })).toMatchObject({ dir: game, from: 'env', external: true });
    expect(locate([], {}, { paths: base, env: { NOVELO_PROJECT_DIR: game } }).dir).toBe(game);
    expect(locate(['minimal'], {}, { paths: base, env })).toMatchObject({ id: 'minimal', from: 'local' });
    const other = join(setup().ext, 'jogo');
    expect(locate([], { dir: other }, { paths: base, env }).dir).toBe(other);
  });

  it('uso errado → UsageError; pasta errada → CliError com a explicação', () => {
    const { base, ext, game } = setup();
    const usage = (positionals: string[], values: Record<string, string | boolean | undefined>, msg: RegExp) => {
      expect(() => locate(positionals, values, { paths: base })).toThrow(UsageError);
      expect(() => locate(positionals, values, { paths: base })).toThrow(msg);
    };
    usage(['minimal'], { dir: game }, /OU --dir/);
    usage(['a', 'b'], {}, /argumento a mais: b/);
    usage([], {}, /falta o projeto/);
    usage([], { dir: '' }, /--dir precisa/);
    usage(['minimal'], { out: ' ' }, /--out precisa/);
    const fail = (dir: string, msg: RegExp) => {
      expect(() => locate([], { dir }, { paths: base })).toThrow(CliError);
      expect(() => locate([], { dir }, { paths: base })).toThrow(msg);
    };
    fail(join(ext, 'nao-existe'), /não existe/);
    writeFileSync(join(ext, 'arquivo.txt'), 'x');
    fail(join(ext, 'arquivo.txt'), /é um arquivo/);
    mkdirSync(join(ext, 'vazia'));
    fail(join(ext, 'vazia'), /não tem project\.json/);
    fail(parse(game).root, /raiz de um disco/);
    // a pasta de CIMA do projeto: a dica aponta o --dir certo
    try {
      locate([], { dir: ext }, { paths: base });
      expect.unreachable();
    } catch (e) {
      expect((e as CliError).issues.join('\n')).toContain(`--dir ${game}`);
    }
    // <projeto> inexistente: a mensagem cita local/projects e o --dir
    expect(() => locate(['nao-existe'], {}, { paths: base })).toThrow(/Projeto não encontrado.*--dir/);
  });

  it('requireProject: false (quem CRIA o projeto): pasta inexistente ou vazia é aceita', () => {
    const { base, ext } = setup();
    const nova = join(ext, 'novo');
    const loc = locate([], { dir: nova }, { paths: base, requireProject: false });
    expect(loc).toMatchObject({ id: 'novo', dir: nova, external: true });
    expect(distDir(loc.id, loc.paths)).toBe(join(ext, 'dist', 'novo'));
  });

  it('cliCwd: o INIT_CWD do npm só pelo script da CLI (npm run vnbobo)', () => {
    expect(cliCwd({ npm_lifecycle_event: 'vnbobo', INIT_CWD: 'C:\\jogo' })).toBe('C:\\jogo');
    expect(cliCwd({ npm_lifecycle_event: 'novelo', INIT_CWD: '/jogo' })).toBe('/jogo');
    expect(cliCwd({ npm_lifecycle_event: 'test', INIT_CWD: '/outro' })).toBe(process.cwd());
    expect(cliCwd({})).toBe(process.cwd());
  });
});

describe('F8.01 — locateForCommand (o run dos comandos)', () => {
  it('códigos: uso errado 2 (com o uso), pasta errada 1, opção que não se aplica 2; JSON no verify --json', () => {
    const { base, ext, game } = setup();
    const run = (pos: string[], values: Record<string, string | boolean | undefined>, extra = {}) => {
      const io = capture();
      const r = locateForCommand(pos, values, io, 'vnbobo x <projeto>', { paths: base, env: {}, ...extra });
      return { r, text: io.text(), io };
    };
    const ok = run([], { dir: game });
    expect((ok.r as ProjectLocation).dir).toBe(game);
    const both = run(['minimal'], { dir: game });
    expect(both.r).toBe(2);
    expect(both.text).toContain('Uso: vnbobo x <projeto>');
    const missing = run([], { dir: join(ext, 'nada') });
    expect(missing.r).toBe(1);
    expect(missing.text).toMatch(/^Erro: --dir: a pasta do projeto não existe/);
    const out = run([], { dir: game, out: 'o' }, { unsupported: ['out'], command: 'verify' });
    expect(out.r).toBe(2);
    expect(out.text).toContain('--out não se aplica a "verify"');
    const lines: string[] = [];
    const json = locateForCommand(
      [],
      { dir: join(ext, 'nada') },
      { out: (l) => lines.push(l), err: () => undefined },
      'u',
      { paths: base, env: {}, json: true },
    );
    expect(json).toBe(1);
    expect(JSON.parse(lines.join('\n'))).toMatchObject({ project: 'nada', ok: false });
  });
});
