/**
 * F8.01 — projeto em QUALQUER pasta (F8_DESENHO §7). Dono: F8.01.
 *
 * Os comandos que leem um projeto (`build`, `verify`, `export`, `preview`, `report`, `fidelity` — e os da F8 que
 * recebem `<projeto> | --dir`) acham a pasta por aqui:
 *
 *   vnbobo build <projeto>             local/projects/<projeto>  → local/dist/<projeto>, cache local/.cache
 *   vnbobo build --dir <pasta>         <pasta> (com project.json) → <pasta>/../dist/<nome-da-pasta>, cache <pasta>/../.cache
 *   VNBOBO_PROJECT_DIR=<pasta>          o mesmo que `--dir` quando não há `<projeto>` nem `--dir`
 *   --out <pasta>  --cache <pasta>     mandam nos dois modos (`--cache` = a RAIZ do cache do pipeline: `assets/`,
 *                                      `preview/<projeto>/`…)
 *
 * O resultado é um `VnboboPaths` em que `projectDir(id, paths)` É a pasta pedida — os comandos continuam usando as
 * mesmas funções de sempre, sem um segundo caminho de código. Regras:
 *   - `--dir` dentro de `local/projects/` = o projeto local de mesmo nome (mesmos padrões);
 *   - `--dir` em outro lugar DENTRO do repositório: saída e cache nos padrões de `local/` (nada escrito fora de
 *     `local/`, CLAUDE.md #2); FORA do repositório: as pastas irmãs `dist/`, `fidelity/` e `.cache/` (nunca dentro do
 *     repositório — o jogo que mora fora fica todo fora);
 *   - os caches da PRÓPRIA engine (o bundle do player gerado quando as fontes estão mais novas que
 *     `packages/player/dist`, o cache do Vite da prévia) continuam em `local/.cache` (`VnboboPaths.engineCache`);
 *   - caminhos relativos (`--dir`, `--out`, `--cache`, `VNBOBO_PROJECT_DIR`) contam da pasta de onde a pessoa chamou:
 *     pelo `npm run vnbobo` (que roda na raiz do repositório) é o `INIT_CWD` do npm; senão, a pasta atual.
 *
 * Também mora aqui a marca da engine (`engineStamp`): versão do pacote, commit e "árvore suja" — o que o build grava
 * em `BuildManifest.engine` (e que a geração do roteiro pode registrar igual). Nunca um caminho.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { brandEnv } from '@vnbobo/deploy';
import type { BuildEngineInfo } from '@vnbobo/format';
import cliPackage from '../package.json' with { type: 'json' };
import { CliError, UsageError, displayPath } from './config.ts';
import { vnboboPaths, type VnboboPaths } from './paths.ts';
import type { CliIO } from './types.ts';

/** De onde veio a pasta do projeto. */
export type ProjectSource = 'local' | 'dir' | 'env';

export interface ProjectLocation {
  /** Nome do projeto nas pastas de saída e nas mensagens: o `<projeto>` posicional ou o nome da pasta. */
  id: string;
  /** A pasta do projeto (absoluta; `projectDir(id, paths) === dir`). */
  dir: string;
  from: ProjectSource;
  /** A pasta está FORA do repositório (padrões irmãos: `<pasta>/../dist`, `<pasta>/../.cache`). */
  external: boolean;
  /** Caminhos para os comandos: `projects`/`dist`/`fidelity`/`cache` já resolvidos para esta pasta. */
  paths: VnboboPaths;
  /** `--out` absoluto (cada comando dá o sentido: site, pacote, relatório). */
  out?: string;
  /**
   * Como o projeto é citado num comando de exemplo (o `PUBLICAR.md` do site): o `<projeto>` no modo local; no modo
   * pasta, `--dir <pasta-do-projeto>` — sem o caminho de verdade (o site nunca leva caminho do PC).
   */
  commandArg: string;
}

/** O que os comandos recebem do despachante. */
export interface LocateInput {
  positionals: readonly string[];
  values: Readonly<Record<string, string | boolean | undefined>>;
}

export interface LocateOptions {
  /** Caminhos da engine (padrão: `vnboboPaths()` da raiz do repositório). */
  paths?: VnboboPaths;
  /** Ambiente (padrão `process.env`): `VNBOBO_PROJECT_DIR`, `INIT_CWD`. */
  env?: Readonly<Record<string, string | undefined>>;
  /** Base dos caminhos relativos (padrão: `cliCwd(env)`). */
  cwd?: string;
  /**
   * A pasta precisa ter `project.json` (padrão `true`). `false` para quem CRIA o projeto na pasta (o `vnbobo roteiro`
   * grava num `--dir` que ainda não existe ou está vazio).
   */
  requireProject?: boolean;
}

/** Variável de ambiente com a pasta padrão do projeto (`VNBOBO_PROJECT_DIR`; o nome antigo `NOVELO_` também vale). */
export const PROJECT_DIR_ENV = 'PROJECT_DIR';

/** Texto do `PUBLICAR.md` para um projeto aberto por pasta (nunca o caminho de verdade). */
export const DIR_COMMAND_ARG = '--dir <pasta-do-projeto>';

/**
 * Pasta de onde a pessoa chamou a CLI: o `npm run vnbobo` roda na raiz do repositório, mas guarda a pasta original
 * em `INIT_CWD` — só vale quando o script é o da CLI (`npm_lifecycle_event`), para um `INIT_CWD` herdado de outro
 * `npm run` (ex. o `npm test`) não mudar a base de quem chama o Node direto.
 */
export function cliCwd(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const npmScript = env['npm_lifecycle_event'];
  const init = env['INIT_CWD'];
  return (npmScript === 'vnbobo' || npmScript === 'novelo') && init ? init : process.cwd();
}

/** `path` é `dir` ou está dentro dele (no Windows sem diferenciar maiúsculas, como o disco). */
function isWithin(path: string, dir: string): boolean {
  const rel = relative(resolve(dir), resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Mesmo arquivo/pasta (resolvendo links; no Windows sem diferenciar maiúsculas). */
function samePath(a: string, b: string): boolean {
  const real = (p: string): string => {
    try {
      return realpathSync.native(p);
    } catch {
      return resolve(p);
    }
  };
  return relative(real(a), real(b)) === '';
}

const textValue = (v: string | boolean | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

/**
 * Acha a pasta do projeto de um comando. Uso errado (`<projeto>` E `--dir`, argumento a mais, nenhum dos dois sem
 * `VNBOBO_PROJECT_DIR`, valor vazio) → `UsageError` (código 2); pasta que não existe, que é um arquivo ou sem
 * `project.json` → `CliError` com a explicação (código 1).
 */
export function locateProject(input: LocateInput, opts: LocateOptions = {}): ProjectLocation {
  const base = opts.paths ?? vnboboPaths();
  const env = opts.env ?? process.env;
  const cwd = opts.cwd ?? cliCwd(env);
  const [id, ...extra] = input.positionals;
  if (extra.length) throw new UsageError(`argumento a mais: ${extra.join(' ')}`);
  const dirOpt = input.values['dir'];
  if (dirOpt !== undefined && (typeof dirOpt !== 'string' || !dirOpt.trim()))
    throw new UsageError('--dir precisa da pasta do projeto');
  for (const k of ['out', 'cache'] as const) {
    const v = input.values[k];
    if (v !== undefined && (typeof v !== 'string' || !v.trim())) throw new UsageError(`--${k} precisa de uma pasta`);
  }
  if (id && dirOpt)
    throw new UsageError(
      `use <projeto> (local/projects/${id}) OU --dir <pasta-do-projeto>, não os dois (veio "${id}" e --dir)`,
    );
  const cacheOpt = textValue(input.values['cache']);
  const outOpt = textValue(input.values['out']);
  const cache = cacheOpt ? resolve(cwd, cacheOpt) : undefined;
  const out = outOpt ? resolve(cwd, outOpt) : undefined;
  const withOut = <T extends object>(x: T): T & { out?: string } => (out ? { ...x, out } : x);

  if (id) {
    // modo de sempre: `local/projects/<id>` (o `--cache` muda só o cache do PIPELINE; o da engine fica)
    const paths: VnboboPaths = cache ? { ...base, cache, engineCache: base.engineCache ?? base.cache } : base;
    const dir = resolve(paths.projects, id);
    if (opts.requireProject !== false && !existsSync(join(dir, 'project.json')))
      throw new CliError(
        `Projeto não encontrado: ${displayPath(join(dir, 'project.json'), base.root)} (rode "vnbobo import ${id}"; ` +
          'projeto em outra pasta: --dir <pasta-do-projeto>)',
      );
    return withOut({ id, dir, from: 'local' as const, external: false, paths, commandArg: id });
  }

  const envDir = brandEnv(PROJECT_DIR_ENV, env);
  const raw = dirOpt || envDir?.trim();
  if (!raw)
    throw new UsageError(
      'falta o projeto: <projeto> (local/projects/<projeto>) ou --dir <pasta-do-projeto> (ou VNBOBO_PROJECT_DIR)',
    );
  const from: ProjectSource = dirOpt ? 'dir' : 'env';
  const label = from === 'dir' ? '--dir' : 'VNBOBO_PROJECT_DIR';
  const dir = resolve(cwd, raw);
  if (dirname(dir) === dir) throw new CliError(`${label}: a pasta do projeto não pode ser a raiz de um disco (${dir})`);
  if (!existsSync(dir)) {
    if (opts.requireProject === false) return located(dir);
    throw new CliError(`${label}: a pasta do projeto não existe: ${dir}`);
  }
  if (!statSync(dir).isDirectory())
    throw new CliError(
      `${label}: ${dir} é um arquivo — passe a PASTA do projeto (a que tem o project.json e chapters/)`,
    );
  if (opts.requireProject !== false && !existsSync(join(dir, 'project.json'))) {
    const inside = childProjects(dir);
    throw new CliError(`${label}: ${dir} não tem project.json — não é a pasta de um projeto VNbobo`, [
      'a pasta do projeto é a que tem o project.json (e as pastas chapters/ e assets/)',
      ...(inside.length
        ? [`dentro dela há projeto(s): ${inside.map((n) => `--dir ${join(dir, n)}`).join(' ou ')}`]
        : []),
    ]);
  }
  return located(dir);

  function located(dir: string): ProjectLocation {
    const name = basename(dir);
    const parent = dirname(dir);
    // `--dir local/projects/<id>` = o projeto local (os mesmos padrões do `vnbobo <comando> <id>`)
    if (samePath(parent, base.projects))
      return withOut({
        id: name,
        dir,
        from,
        external: false,
        paths: cache ? { ...base, cache, engineCache: base.engineCache ?? base.cache } : base,
        commandArg: name,
      });
    const engineCache = base.engineCache ?? base.cache;
    const external = !isWithin(dir, base.root);
    const paths: VnboboPaths = external
      ? {
          ...base,
          projects: parent,
          dist: join(parent, 'dist'),
          fidelity: join(parent, 'fidelity'),
          cache: cache ?? join(parent, '.cache'),
          engineCache,
        }
      : // dentro do repositório, fora de local/projects (ex. uma fixture): saída e cache em local/, nunca ao lado
        { ...base, projects: parent, cache: cache ?? base.cache, engineCache };
    return withOut({ id: name, dir, from, external, paths, commandArg: DIR_COMMAND_ARG });
  }
}

/** Subpastas (1 nível) com `project.json` — a dica de quando o `--dir` apontou para a pasta de cima. */
function childProjects(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'project.json')))
      .map((e) => e.name)
      .slice(0, 3);
  } catch {
    return [];
  }
}

/**
 * `locateProject` para o `run` de um comando: erro de uso → mensagem + uso, código 2; pasta errada → mensagem,
 * código 1. Devolve a localização ou o código de saída.
 */
export function locateForCommand(
  positionals: readonly string[],
  values: Readonly<Record<string, string | boolean | undefined>>,
  io: CliIO,
  usage: string,
  opts: LocateOptions & {
    /** Opções do `--dir` que não valem para o comando (ex. `out` no `verify`, que não grava nada). */
    unsupported?: readonly ('out' | 'cache')[];
    /** O nome do comando, para a mensagem de opção que não se aplica. */
    command?: string;
    /** Saída JSON (`verify --json`): a pasta errada sai como `{ "ok": false, "error", "issues" }` na saída padrão. */
    json?: boolean;
  } = {},
): ProjectLocation | number {
  for (const k of opts.unsupported ?? [])
    if (values[k] !== undefined) {
      io.err(`--${k} não se aplica a "${opts.command ?? 'este comando'}" (ele não grava nada ali)`);
      io.err(`Uso: ${usage}`);
      return 2;
    }
  try {
    return locateProject({ positionals, values }, opts);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(e.message);
      io.err(`Uso: ${usage}`);
      return 2;
    }
    if (e instanceof CliError) {
      if (opts.json) {
        const project = positionals[0] ?? (typeof values['dir'] === 'string' ? basename(values['dir']) : undefined);
        io.out(
          JSON.stringify({ ...(project ? { project } : {}), ok: false, error: e.message, issues: e.issues }, null, 2),
        );
        return 1;
      }
      io.err(`Erro: ${e.message}`);
      for (const i of e.issues) io.err(`  ${i}`);
      return 1;
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Marca da engine (`BuildManifest.engine`, F8_DESENHO §1 e §7)
// ---------------------------------------------------------------------------

/**
 * Com que engine um site (ou uma geração) foi feito: versão do pacote; com git, o commit (SHA-1, 40 hex — só quando a
 * engine é um repositório git e o `git` está no PATH) e se a árvore estava suja (mudança não commitada ou arquivo novo
 * não ignorado). É a forma de `BuildManifest.engine` do formato (S0 marco 1).
 */
export type EngineStamp = BuildEngineInfo;

/** Versão da engine (a mesma de `BuildManifest.engineVersion`). */
export const ENGINE_PACKAGE_VERSION: string = cliPackage.version;

export interface EngineStampOptions {
  /** Raiz da engine (padrão: a do repositório, `vnboboPaths().root`). */
  root?: string;
  /** Ambiente do `git` (padrão `process.env`; o teste "sem git" passa um `PATH` sem ele). */
  env?: Readonly<Record<string, string | undefined>>;
  version?: string;
}

/**
 * A marca da engine. O `git` só é consultado na RAIZ da engine e só vale se a raiz do repositório achado for ela (um
 * pacote portátil descompactado dentro do repositório de outra pessoa não herda o commit dela). Sem `git` no PATH,
 * sem repositório ou com qualquer falha: só a versão. `GIT_OPTIONAL_LOCKS=0`: o `status` não grava o índice (outro
 * processo pode estar usando o git ao mesmo tempo).
 */
export function engineStamp(opts: EngineStampOptions = {}): EngineStamp {
  const root = opts.root ?? vnboboPaths().root;
  const stamp: EngineStamp = { version: opts.version ?? ENGINE_PACKAGE_VERSION };
  const env = { ...(opts.env ?? process.env), GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };
  const git = (args: string[]): string | null => {
    try {
      const r = spawnSync('git', ['-C', root, ...args], {
        encoding: 'utf8',
        env,
        timeout: 10_000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      return r.status === 0 && typeof r.stdout === 'string' ? r.stdout : null;
    } catch {
      return null;
    }
  };
  // uma chamada: a raiz do repositório achado e o HEAD (repositório sem commit = falha = só a versão)
  const [top, commit] = (git(['rev-parse', '--show-toplevel', 'HEAD']) ?? '').split(/\r?\n/).map((l) => l.trim());
  if (!top || !samePath(top, root)) return stamp;
  if (!commit || !/^[0-9a-f]{40}$/.test(commit)) return stamp;
  stamp.commit = commit;
  const status = git(['status', '--porcelain']);
  if (status !== null) stamp.dirty = status.trim() !== '';
  return stamp;
}

/** `0.0.0 · commit 1a2b3c4 (árvore suja)` — a linha do terminal. */
export function describeEngineStamp(s: EngineStamp): string {
  return [
    s.version,
    ...(s.commit ? [`commit ${s.commit.slice(0, 12)}${s.dirty ? ' (árvore com mudanças não commitadas)' : ''}`] : []),
  ].join(' · ');
}
