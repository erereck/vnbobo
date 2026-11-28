/**
 * Rota dos SCRIPTS do projeto no servidor local (`/__vnbobo/scripts/…` — dono: L10; PLANO_F6 L10; F6_DESENHO §D7.3,
 * §D7.5, §D7.6). Contrato com o editor: `src/code/protocol.ts`. Montada pelo despachante de `dev/project-server.ts`
 * (todo `dev/*-route.ts`) no servidor do repositório e na entrada do pacote portátil (`launcher/package.ts`).
 *
 * - **`bundle`** (POST): empacota os módulos de script para a PRÉVIA do editor pelo empacotador SEGURO da CLI
 *   (`bundleScript` da `@vnbobo/cli/site`, L04-A — as regras de import, o `import.meta`, a profundidade, o `envPrefix`
 *   e a falha fechada vêm dele; `checkScriptModuleIds` antes, como o build), numa pasta TEMPORÁRIA que só tem os
 *   `scripts/` que o editor mandou (nada do projeto vira configuração). Script de UM arquivo sai também pela via
 *   `strip` (as linhas ficam no lugar: o erro do jogo chega ao Console com o arquivo:linha certos); o JS fica em
 *   memória e é servido em `js/<hash>/scripts/<id>.js` (mesmo texto = mesmo endereço; a prévia importa o novo).
 * - **`check`** (POST): erros de TIPO pelo TypeScript 7 do repositório (`tsc -p scripts/tsconfig.json --noEmit
 *   --pretty false`, com os tipos GERADOS — `src/code/dts.ts`) ou, sem ele (pacote portátil), só SINTAXE pelo
 *   `stripTypeScriptTypes` do Node; com `bundle: true` (Salvar) as recusas do empacotador viram problemas também.
 * - **`types`** (GET/POST): `scripts/vnbobo.d.ts`, `scripts/vnbobo-kit.d.ts` e `scripts/tsconfig.json` no projeto
 *   (regravados quando a versão muda) — o VS Code abre a pasta `scripts/` com o IntelliSense da API.
 * - **`watch`** (GET, espera longa): mudanças em `scripts/` feitas FORA do editor (VS Code) — a prévia recarrega.
 * - **`vba`** (GET): a "Referência VBA" (`import/vba/**` do projeto importado), SÓ LEITURA; `?macro=` acha o `Sub`.
 *
 * **Confiança** (PLANO_F6 regra 3, L10 (g)): `bundle` e `check` exigem `trusted: true` no corpo (o editor só manda
 * com a confiança do navegador — `src/code/trust.ts`); sem ela = 403 e NENHUMA chamada ao empacotador nem ao
 * TypeScript. Toda escrita (POST) passa antes pela guarda do despachante (`isTrustedWrite`: o próprio PC, mesma
 * origem, `X-VNbobo-Editor: 1`). Nada do que chega é executado no Node.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, watch as fsWatch, type FSWatcher } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generatedTypeFiles, isGeneratedTypesText, LEGACY_TYPES_FILES, typesVersion } from '../src/code/dts.ts';
import { isGeneratedTypesFile } from '../src/code/paths.ts';
import {
  bundlerProblemFile,
  bundlerProblemLine,
  findVbaMacro,
  isPostedScriptPath,
  isVbaPath,
  parseTscOutput,
  SCRIPT_POST_LIMITS,
  SCRIPTS_ROUTE_PREFIX,
  WATCH_WAIT_MS,
  type BundleReply,
  type BundleRequest,
  type BundleResult,
  type CheckReply,
  type CheckRequest,
  type ScriptDiagnostic,
  type ScriptModuleRef,
  type ScriptsStatus,
  type TypesReply,
  type VbaListReply,
  type VbaMacroReply,
  type WatchReply,
} from '../src/code/protocol.ts';
import type { EditorRoute, RouteContext } from './project-server.ts';

export { SCRIPTS_ROUTE_PREFIX } from '../src/code/protocol.ts';

const JSON_TYPE = 'application/json; charset=utf-8';
const JS_TYPE = 'text/javascript; charset=utf-8';

/** O empacotador seguro da CLI (o que a rota usa — os testes trocam por um espião). */
export interface ScriptBundlerApi {
  bundleScript(
    projectDir: string,
    module: { id: string; entry: string },
    outDir: string,
    opts?: { bundler?: 'auto' | 'vite' | 'strip' },
  ): Promise<{ file: string; bytes: number; bundler: 'vite' | 'strip'; warnings: string[]; ms: number }>;
  checkScriptModuleIds(modules: readonly { id: string; entry: string }[]): void;
  /** Classe do erro "script com import sem o empacotador" (a via `strip`). */
  readonly ScriptNeedsBundlerError: abstract new (...args: never[]) => Error;
}

export interface ScriptsRouteDeps {
  /** O empacotador (padrão: `@vnbobo/cli/site`, importado no 1º pedido). */
  loadBundler?: () => Promise<ScriptBundlerApi>;
  /** O `tsc` do TypeScript 7 (`null` = não há: só sintaxe). Padrão: `typescript/bin/tsc` do repositório. */
  tscPath?: () => string | null;
  /** O Vite está instalado (o `bundle` pode juntar arquivos)? Padrão: resolve `vite`. */
  hasVite?: () => boolean;
  /** Pasta para as cópias temporárias (padrão: a do sistema). */
  tmpDir?: string;
  /** Espera do `watch` (ms; testes encurtam). */
  watchWaitMs?: number;
}

// ---------------------------------------------------------------------------------------------------------------
// ajudantes
// ---------------------------------------------------------------------------------------------------------------

const requireHere = createRequire(import.meta.url);

/** `typescript/bin/tsc` do repositório, ou `null` (pacote portátil: o TS 7 nativo não vai no zip). */
export function defaultTscPath(): string | null {
  try {
    const pkg = requireHere.resolve('typescript/package.json');
    const tsc = join(dirname(pkg), 'bin', 'tsc');
    return existsSync(tsc) ? tsc : null;
  } catch {
    return null;
  }
}

function defaultHasVite(): boolean {
  try {
    requireHere.resolve('vite/package.json');
    return true;
  } catch {
    return false;
  }
}

class RouteError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const decoder = new TextDecoder('utf-8', { fatal: true });
const byteLength = (s: string): number => Buffer.byteLength(s, 'utf8');

async function readJsonBody<T>(ctx: RouteContext): Promise<T> {
  let bytes: Uint8Array;
  try {
    bytes = await ctx.body(SCRIPT_POST_LIMITS.bodyBytes);
  } catch (e) {
    const status = (e as { status?: number }).status;
    throw new RouteError(status === 413 ? 413 : 400, 'Pedido grande demais para a rota dos scripts.');
  }
  try {
    return JSON.parse(decoder.decode(bytes)) as T;
  } catch {
    throw new RouteError(400, 'Pedido inválido (JSON).');
  }
}

/** Os arquivos mandados pelo editor, conferidos (caminho de script, texto, tamanho). */
function postedFiles(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new RouteError(400, 'Faltam os arquivos.');
  const out: Record<string, string> = {};
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > SCRIPT_POST_LIMITS.files)
    throw new RouteError(413, `Scripts demais (${entries.length}; máximo ${SCRIPT_POST_LIMITS.files}).`);
  for (const [path, text] of entries) {
    if (isGeneratedTypesFile(path) || path.endsWith('.d.ts')) continue; // os tipos a rota gera
    if (!isPostedScriptPath(path)) throw new RouteError(400, `"${path}" não é um caminho de script.`);
    if (typeof text !== 'string') throw new RouteError(400, `${path}: texto inválido.`);
    if (byteLength(text) > SCRIPT_POST_LIMITS.fileBytes)
      throw new RouteError(413, `${path} é grande demais (máximo 1 MB).`);
    out[path] = text.replace(/\r\n?/g, '\n');
  }
  return out;
}

function postedModules(raw: unknown): ScriptModuleRef[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new RouteError(400, 'Lista de módulos inválida.');
  const out: ScriptModuleRef[] = [];
  for (const m of raw as unknown[]) {
    const r = m as Partial<ScriptModuleRef> | null;
    if (!r || typeof r.id !== 'string' || typeof r.entry !== 'string') throw new RouteError(400, 'Módulo inválido.');
    if (!r.entry.startsWith('scripts/')) continue; // builtin: — não é deste empacotador
    if (!isPostedScriptPath(r.entry)) throw new RouteError(400, `Módulo ${r.id}: entrada inválida (${r.entry}).`);
    out.push({ id: r.id, entry: r.entry });
  }
  return out;
}

/** Cópia temporária de `scripts/` (só os arquivos mandados) — o "projeto" que o empacotador vê. */
async function stageScripts(base: string, files: Readonly<Record<string, string>>): Promise<string> {
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(join(base, 'vnbobo-l10-'));
  for (const [path, text] of Object.entries(files)) {
    const abs = join(dir, ...path.split('/'));
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, text);
  }
  return dir;
}

/** Os tipos gerados ao lado dos scripts (o `tsc` da conferência usa). */
async function stageTypes(dir: string): Promise<void> {
  for (const [path, text] of Object.entries(generatedTypeFiles())) {
    const abs = join(dir, ...path.split('/'));
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, text);
  }
}

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

/** Os JS empacotados em memória (por hash), com limite. */
class JsCache {
  private readonly map = new Map<string, { id: string; js: string }>();
  private readonly max: number;
  constructor(max = 96) {
    this.max = max;
  }
  put(id: string, js: string): string {
    const hash = sha(`${id}\u0000${js}`).slice(0, 20);
    this.map.delete(hash);
    this.map.set(hash, { id, js });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
    return hash;
  }
  get(hash: string, id: string): string | null {
    const hit = this.map.get(hash);
    return hit && hit.id === id ? hit.js : null;
  }
}

/**
 * O executável NATIVO do TS 7 (`@typescript/typescript-<plataforma>-<arq>/lib/tsc(.exe)`), achado pelo `getExePath`
 * do próprio pacote `typescript`: o `bin/tsc` é um Node que só repassa para ele (no Windows, um processo a mais —
 * ~100 ms por conferência, muito mais com a máquina disputada). `null` = usar o `bin/tsc` pelo Node.
 */
const nativeTsc = new Map<string, Promise<string | null>>();

function nativeTscOf(binTsc: string): Promise<string | null> {
  let p = nativeTsc.get(binTsc);
  if (!p) {
    p = (async () => {
      try {
        const lib = join(dirname(dirname(binTsc)), 'lib', 'getExePath.js');
        if (!existsSync(lib)) return null;
        const mod = (await import(pathToFileURL(lib).href)) as { default?: () => string };
        const exe = mod.default?.();
        return exe && existsSync(exe) ? exe : null;
      } catch {
        return null;
      }
    })();
    nativeTsc.set(binTsc, p);
  }
  return p;
}

/** Roda o `tsc` (o executável nativo; sem ele, Node + o `bin/tsc`), com prazo. */
async function runTsc(tsc: string, cwd: string, timeoutMs = 30_000): Promise<{ code: number; out: string }> {
  const exe = await nativeTscOf(tsc);
  const tscArgs = ['-p', join('scripts', 'tsconfig.json'), '--pretty', 'false'];
  return new Promise((done) => {
    const child = spawn(exe ?? process.execPath, exe ? tscArgs : [tsc, ...tscArgs], {
      cwd,
      windowsHide: true,
      env: { ...process.env, NODE_OPTIONS: '' },
    });
    let out = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (out += d.toString()));
    child.on('error', (e) => {
      clearTimeout(timer);
      done({ code: 1, out: `error TS0: ${e.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code: code ?? 1, out });
    });
  });
}

type StripFn = (code: string, o: { mode: 'strip' }) => string;
let stripFn: StripFn | null | undefined;

async function loadStrip(): Promise<StripFn | null> {
  if (stripFn !== undefined) return stripFn;
  const mod = (await import('node:module')) as { stripTypeScriptTypes?: StripFn };
  stripFn = mod.stripTypeScriptTypes ?? null;
  return stripFn;
}

/** Só SINTAXE (pacote portátil): o `stripTypeScriptTypes` do Node em cada arquivo. */
async function syntaxDiagnostics(files: Readonly<Record<string, string>>): Promise<ScriptDiagnostic[]> {
  const strip = await loadStrip();
  if (!strip) return [];
  const out: ScriptDiagnostic[] = [];
  for (const [file, text] of Object.entries(files)) {
    try {
      strip(text, { mode: 'strip' });
    } catch (e) {
      const err = e as { code?: string; message?: string };
      const msg = String(err.message ?? e).split('\n')[0] ?? '';
      out.push({
        file,
        line: 0,
        column: 0,
        severity: 'error',
        code: 'syntax',
        message:
          err.code === 'ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX'
            ? `sintaxe do TypeScript que só o empacotador completo converte (${msg}) — troque enum/namespace por objetos comuns`
            : `erro de sintaxe: ${msg}`,
        source: 'syntax',
      });
    }
  }
  return out;
}

/** Pasta `scripts/` de um projeto do servidor (`null` = projeto inválido). */
function projectOf(ctx: RouteContext, parts: readonly string[]): { dir: string; root: string } | null {
  const [root, id] = parts;
  if (!root || !id) return null;
  const dir = ctx.projectDir(root, id);
  return dir ? { dir, root } : null;
}

// ---------------------------------------------------------------------------------------------------------------
// vigia de `scripts/` (edições de fora: VS Code)
// ---------------------------------------------------------------------------------------------------------------

/** Teto de esperas longas (`watch`) abertas ao mesmo tempo por processo: o editor abre 1 por projeto aberto. */
export const MAX_WATCH_WAITERS = 16;

interface WatchState {
  seq: number;
  /** [seq, caminho] das últimas mudanças. */
  log: [number, string][];
  waiters: Set<() => void>;
  watcher: FSWatcher | null;
  idle: ReturnType<typeof setTimeout> | null;
}

/** Caminho `scripts/…` de um evento do `fs.watch` (relativo à pasta `scripts/`), ou `null` (ignorado). */
export function watchedPath(name: string | null | undefined): string | null {
  if (!name) return null;
  const rel = `scripts/${String(name).split(sep).join('/').split('\\').join('/')}`;
  if (rel.endsWith('.tmp') || isGeneratedTypesFile(rel) || rel.endsWith('.d.ts')) return null;
  return isPostedScriptPath(rel) ? rel : null;
}

// ---------------------------------------------------------------------------------------------------------------
// a rota
// ---------------------------------------------------------------------------------------------------------------

export function createScriptsRoute(deps: ScriptsRouteDeps = {}): EditorRoute & {
  /** Fecha os vigias (testes). */
  close(): void;
} {
  const cache = new JsCache();
  /** Sequência dos temporários da gravação dos tipos (`handleTypes`). */
  let typesSeq = 0;
  const tmpBase = deps.tmpDir ?? join(tmpdir(), 'vnbobo-editor-scripts');
  const tscPath = deps.tscPath ?? defaultTscPath;
  const hasVite = deps.hasVite ?? defaultHasVite;
  const waitMs = deps.watchWaitMs ?? WATCH_WAIT_MS;
  let bundlerP: Promise<ScriptBundlerApi> | null = null;
  const loadBundler = (): Promise<ScriptBundlerApi> => {
    bundlerP ??= (
      deps.loadBundler ?? (async () => (await import('@vnbobo/cli/site')) as unknown as ScriptBundlerApi)
    )();
    bundlerP.catch(() => (bundlerP = null));
    return bundlerP;
  };
  const watches = new Map<string, WatchState>();
  /** Esperas longas abertas agora (todas as pastas): teto `MAX_WATCH_WAITERS` (achado de segurança da AC1). */
  let openWaits = 0;

  /** Aquece o empacotador (importar o Vite, o kit, o worker da conferência) no 1º `status`: o 1º F5 não paga. */
  let warmed = false;
  function warmup(): void {
    if (warmed || !hasVite()) return;
    warmed = true;
    void (async () => {
      const dir = await stageScripts(tmpBase, {
        'scripts/aquecer.ts': "import { x } from './b.ts';\nexport default x;\n",
        'scripts/b.ts': 'export const x = 1;\n',
      });
      try {
        const api = await loadBundler();
        await api.bundleScript(dir, { id: 'aquecer', entry: 'scripts/aquecer.ts' }, join(dir, '.out'), {
          bundler: 'auto',
        });
      } catch {
        // o aquecimento nunca derruba nada
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    })();
  }

  function status(): ScriptsStatus {
    warmup();
    return {
      ready: true,
      bundler: hasVite() ? 'vite' : 'strip',
      types: tscPath() ? 'tsc' : 'syntax',
      typesVersion: typesVersion(),
    };
  }

  /**
   * Empacota um módulo.
   *
   * - `preview` (a prévia do editor): script de UM arquivo pela via `strip` do empacotador da CLI — rápida (a recarga
   *   ≤ 1 s com a máquina disputada) e com as linhas no lugar (o erro chega com o arquivo:linha certos); nada além do
   *   próprio arquivo é lido e nada roda no Node. Script com import = o empacotador COMPLETO (as regras de import, o
   *   `import.meta`, a profundidade — L04-A).
   * - `publish` (a conferência do Salvar, `check` com `bundle`): o MESMO caminho do site publicado (`auto` = o Vite
   *   quando há) — as recusas dele viram problemas antes de publicar.
   */
  async function bundleOne(
    api: ScriptBundlerApi,
    staged: string,
    mod: ScriptModuleRef,
    outBase: string,
    mode: 'preview' | 'publish',
  ): Promise<BundleResult> {
    const t0 = performance.now();
    try {
      if (mode === 'preview') {
        try {
          const quick = await api.bundleScript(staged, mod, join(outBase, 'strip'), { bundler: 'strip' });
          const js = await readFile(quick.file, 'utf8');
          const hash = cache.put(mod.id, js);
          return {
            ok: true,
            url: `/__vnbobo/${SCRIPTS_ROUTE_PREFIX}/js/${hash}/scripts/${encodeURIComponent(mod.id)}.js`,
            hash,
            bytes: byteLength(js),
            bundler: 'strip',
            exactLines: true,
            warnings: quick.warnings,
            ms: performance.now() - t0,
          };
        } catch (e) {
          if (!(e instanceof api.ScriptNeedsBundlerError)) throw e;
        }
      }
      const full = await api.bundleScript(staged, mod, join(outBase, 'auto'), { bundler: 'auto' });
      let js = await readFile(full.file, 'utf8');
      let used: 'vite' | 'strip' = full.bundler;
      let exactLines = full.bundler === 'strip';
      if (full.bundler === 'vite' && mode === 'publish') {
        // um arquivo só: a via sem o Vite deixa as linhas no lugar (o erro chega com o arquivo:linha certos)
        try {
          const lines = await api.bundleScript(staged, mod, join(outBase, 'strip'), { bundler: 'strip' });
          js = await readFile(lines.file, 'utf8');
          used = 'strip';
          exactLines = true;
        } catch (e) {
          if (!(e instanceof api.ScriptNeedsBundlerError)) throw e;
        }
      }
      const hash = cache.put(mod.id, js);
      return {
        ok: true,
        url: `/__vnbobo/${SCRIPTS_ROUTE_PREFIX}/js/${hash}/scripts/${encodeURIComponent(mod.id)}.js`,
        hash,
        bytes: byteLength(js),
        bundler: used,
        exactLines,
        warnings: full.warnings,
        ms: performance.now() - t0,
      };
    } catch (e) {
      return { ok: false, error: (e as Error).message || String(e), ms: performance.now() - t0 };
    }
  }

  async function handleBundle(ctx: RouteContext): Promise<void> {
    const req = await readJsonBody<Partial<BundleRequest>>(ctx);
    if (req.trusted !== true)
      throw new RouteError(403, 'Projeto sem confiança: os scripts dele não são empacotados nem rodam.');
    const files = postedFiles(req.files);
    const modules = postedModules(req.modules);
    const ids = Array.isArray(req.ids) ? req.ids.filter((x): x is string => typeof x === 'string') : null;
    const want = ids ? modules.filter((m) => ids.includes(m.id)) : modules;
    const results: Record<string, BundleResult> = {};
    if (!want.length) return ctx.send(200, JSON.stringify({ results } satisfies BundleReply), JSON_TYPE);
    const api = await loadBundler();
    try {
      api.checkScriptModuleIds(modules);
    } catch (e) {
      for (const m of want) results[m.id] = { ok: false, error: (e as Error).message, ms: 0 };
      return ctx.send(200, JSON.stringify({ results } satisfies BundleReply), JSON_TYPE);
    }
    const staged = await stageScripts(tmpBase, files);
    try {
      for (const m of want) results[m.id] = await bundleOne(api, staged, m, join(staged, '.out', m.id), 'preview');
    } finally {
      await rm(staged, { recursive: true, force: true }).catch(() => undefined);
    }
    ctx.send(200, JSON.stringify({ results } satisfies BundleReply), JSON_TYPE);
  }

  async function handleCheck(ctx: RouteContext): Promise<void> {
    const t0 = performance.now();
    const req = await readJsonBody<Partial<CheckRequest>>(ctx);
    if (req.trusted !== true)
      throw new RouteError(403, 'Projeto sem confiança: os scripts dele não são conferidos no servidor.');
    const files = postedFiles(req.files);
    const modules = postedModules(req.modules);
    const tsc = tscPath();
    let diagnostics: ScriptDiagnostic[] = [];
    const staged = await stageScripts(tmpBase, files);
    try {
      if (tsc && Object.keys(files).length) {
        await stageTypes(staged);
        const r = await runTsc(tsc, staged);
        diagnostics = parseTscOutput(r.out).filter((d) => !d.file.endsWith('.d.ts'));
      } else diagnostics = await syntaxDiagnostics(files);
      if (req.bundle === true && modules.length) {
        const api = await loadBundler();
        try {
          api.checkScriptModuleIds(modules);
          for (const m of modules) {
            const r = await bundleOne(api, staged, m, join(staged, '.out', m.id), 'publish');
            if (!r.ok)
              diagnostics.push({
                file: bundlerProblemFile(r.error) || m.entry,
                line: bundlerProblemLine(r.error),
                column: 0,
                severity: 'error',
                code: 'bundler',
                message: r.error,
                source: 'bundler',
              });
            else
              for (const w of r.warnings)
                diagnostics.push({
                  file: m.entry,
                  line: 0,
                  column: 0,
                  severity: 'warning',
                  code: 'bundler',
                  message: w,
                  source: 'bundler',
                });
          }
        } catch (e) {
          diagnostics.push({
            file: '',
            line: 0,
            column: 0,
            severity: 'error',
            code: 'bundler',
            message: (e as Error).message,
            source: 'bundler',
          });
        }
      }
    } finally {
      await rm(staged, { recursive: true, force: true }).catch(() => undefined);
    }
    const reply: CheckReply = { engine: tsc ? 'tsc' : 'syntax', diagnostics, ms: performance.now() - t0 };
    ctx.send(200, JSON.stringify(reply), JSON_TYPE);
  }

  async function handleTypes(ctx: RouteContext, method: string): Promise<void> {
    const p = projectOf(ctx, ctx.parts.slice(1));
    if (!p) throw new RouteError(404, 'Projeto não encontrado.');
    const want = generatedTypeFiles();
    const stale: string[] = [];
    for (const [path, text] of Object.entries(want)) {
      const abs = join(p.dir, ...path.split('/'));
      const cur = await readFile(abs, 'utf8').catch(() => null);
      if (cur !== text) stale.push(path);
    }
    // W19 (rename): os tipos gerados ANTES (`novelo.d.ts`, `novelo-kit.d.ts`) saem ao regravar — o `tsconfig.json` novo
    // liga os nomes antigos (`novelo`, `novelo/kit`) aos arquivos novos. Só se o arquivo for mesmo gerado ("NÃO EDITE").
    const legacy: string[] = [];
    for (const path of LEGACY_TYPES_FILES) {
      const cur = await readFile(join(p.dir, ...path.split('/')), 'utf8').catch(() => null);
      if (cur !== null && isGeneratedTypesText(cur)) legacy.push(path);
    }
    if (method === 'GET')
      return ctx.send(
        200,
        JSON.stringify({ version: typesVersion(), files: [...stale, ...legacy] } satisfies TypesReply),
        JSON_TYPE,
      );
    if (p.root !== 'local') throw new RouteError(403, 'Projeto somente leitura: os tipos não são gravados.');
    for (const path of stale) {
      const abs = join(p.dir, ...path.split('/'));
      await mkdir(dirname(abs), { recursive: true });
      // nome ÚNICO por gravação (L11): dois pedidos ao mesmo tempo (abrir o Editor de Scripts + Novo Script) usavam o
      // mesmo temporário — o 2º `rename` achava o arquivo já movido (ENOENT → 500 no editor)
      const tmp = `${abs}.${process.pid}.${++typesSeq}.tmp`;
      await writeFile(tmp, want[path]!);
      try {
        await rename(tmp, abs);
      } catch (e) {
        await rm(tmp, { force: true }).catch(() => undefined);
        // outra gravação simultânea já deixou o MESMO texto no lugar: não é erro
        if ((await readFile(abs, 'utf8').catch(() => null)) !== want[path]) throw e;
      }
    }
    for (const path of legacy) await rm(join(p.dir, ...path.split('/')), { force: true }).catch(() => undefined);
    ctx.send(
      200,
      JSON.stringify({ version: typesVersion(), files: [...stale, ...legacy] } satisfies TypesReply),
      JSON_TYPE,
    );
  }

  function watchStateOf(dir: string): WatchState {
    let w = watches.get(dir);
    if (!w) {
      w = { seq: 0, log: [], waiters: new Set(), watcher: null, idle: null };
      watches.set(dir, w);
    }
    const state = w;
    if (!state.watcher) {
      const scripts = join(dir, 'scripts');
      try {
        const target = existsSync(scripts) ? scripts : dir;
        state.watcher = fsWatch(target, { recursive: target === scripts, persistent: false }, (_ev, name) => {
          const path = target === scripts ? watchedPath(name) : String(name ?? '') === 'scripts' ? 'scripts/' : null;
          if (path === 'scripts/') {
            // a pasta scripts/ apareceu: passa a vigiar dentro dela
            state.watcher?.close();
            state.watcher = null;
            watchStateOf(dir);
            return;
          }
          if (!path) return;
          state.seq++;
          state.log.push([state.seq, path]);
          if (state.log.length > 200) state.log.splice(0, state.log.length - 200);
          for (const wake of [...state.waiters]) wake();
        });
        state.watcher.on('error', () => {
          state.watcher?.close();
          state.watcher = null;
        });
      } catch {
        state.watcher = null;
      }
    }
    return state;
  }

  function changesSince(state: WatchState, since: number): WatchReply {
    const changed = [...new Set(state.log.filter(([s]) => s > since).map(([, p]) => p))];
    return { seq: state.seq, changed };
  }

  async function handleWatch(req: IncomingMessage, ctx: RouteContext): Promise<void> {
    // W15 (AC1, achado de segurança): a espera longa abre um `fs.watch` e segura a conexão — só para o próprio editor
    // (a guarda de gravação: mesma origem + `X-VNbobo-Editor: 1`; o `watchScripts` do cliente manda), nunca para uma
    // página de outro site que dispare GETs contra o localhost; e no máximo `MAX_WATCH_WAITERS` abertas por processo
    if (!ctx.trusted) throw new RouteError(403, 'Pedido não confiável.');
    if (openWaits >= MAX_WATCH_WAITERS) throw new RouteError(429, 'Esperas demais abertas ao mesmo tempo.');
    const p = projectOf(ctx, ctx.parts.slice(1));
    if (!p) throw new RouteError(404, 'Projeto não encontrado.');
    const state = watchStateOf(p.dir);
    if (state.idle) clearTimeout(state.idle);
    state.idle = null;
    const sinceRaw = ctx.url.searchParams.get('since');
    const since = sinceRaw === null ? -1 : Number(sinceRaw);
    // 1º pedido (sem `since`): só a posição atual
    if (!Number.isFinite(since) || since < 0)
      return ctx.send(200, JSON.stringify({ seq: state.seq, changed: [] } satisfies WatchReply), JSON_TYPE);
    if (state.seq > since) return ctx.send(200, JSON.stringify(changesSince(state, since)), JSON_TYPE);
    openWaits++;
    await new Promise<void>((done) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (): void => {
        if (timer) clearTimeout(timer);
        state.waiters.delete(wake);
        req.off('close', finish);
        done();
      };
      // junta as mudanças de um mesmo salvamento (o VS Code grava em 2–3 eventos)
      const wake = (): void => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(finish, 40);
      };
      state.waiters.add(wake);
      timer = setTimeout(finish, waitMs);
      req.on('close', finish);
    }).finally(() => openWaits--);
    if (!state.waiters.size)
      state.idle = setTimeout(() => {
        state.watcher?.close();
        state.watcher = null;
        watches.delete(p.dir);
      }, 60_000);
    state.idle?.unref?.();
    ctx.send(200, JSON.stringify(changesSince(state, since)), JSON_TYPE);
  }

  async function listVba(dir: string): Promise<string[]> {
    const base = join(dir, 'import', 'vba');
    const out: string[] = [];
    const walk = async (d: string, depth: number): Promise<void> => {
      if (depth > 6 || out.length > 2000) return;
      let entries;
      try {
        entries = await readdir(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const abs = join(d, e.name);
        if (e.isDirectory()) await walk(abs, depth + 1);
        else if (e.isFile()) {
          const rel = relative(dir, abs).split(sep).join('/');
          if (isVbaPath(rel)) out.push(rel);
        }
      }
    };
    await walk(base, 0);
    return out.sort();
  }

  async function handleVba(ctx: RouteContext): Promise<void> {
    const p = projectOf(ctx, ctx.parts.slice(1));
    if (!p) throw new RouteError(404, 'Projeto não encontrado.');
    const rest = ctx.parts.slice(3).join('/');
    const macro = ctx.url.searchParams.get('macro');
    if (!rest && macro !== null) {
      const chapter = ctx.url.searchParams.get('chapter');
      const files = await listVba(p.dir);
      // o capítulo do slide primeiro (cada capítulo do PowerPoint tem o seu projeto VBA)
      const ordered = chapter ? [...files.filter((f) => f.split('/')[2] === chapter), ...files] : files;
      for (const f of ordered) {
        const text = await readFile(join(p.dir, ...f.split('/')), 'latin1').catch(() => null);
        if (text === null) continue;
        const hit = findVbaMacro(text, macro);
        if (hit)
          return ctx.send(
            200,
            JSON.stringify({ file: f, line: hit.line, text: hit.text } satisfies VbaMacroReply),
            JSON_TYPE,
          );
      }
      return ctx.send(200, JSON.stringify({ file: '', line: 0, text: null } satisfies VbaMacroReply), JSON_TYPE);
    }
    if (!rest) return ctx.send(200, JSON.stringify({ files: await listVba(p.dir) } satisfies VbaListReply), JSON_TYPE);
    if (!isVbaPath(rest)) throw new RouteError(404, 'Arquivo VBA não encontrado.');
    const abs = join(p.dir, ...rest.split('/'));
    const st = await stat(abs).catch(() => null);
    if (!st?.isFile()) throw new RouteError(404, 'Arquivo VBA não encontrado.');
    if (st.size > 4 * 1024 * 1024) throw new RouteError(413, 'Arquivo VBA grande demais.');
    // o VBA exportado pelo PowerPoint vem em Windows-1252 (latin1 cobre o que importa: acentos do português)
    ctx.send(200, await readFile(abs, 'latin1'), 'text/plain; charset=utf-8');
  }

  const route = {
    prefix: SCRIPTS_ROUTE_PREFIX,
    async handle(req: IncomingMessage, _res: ServerResponse, ctx: RouteContext): Promise<void> {
      const method = req.method ?? 'GET';
      const reading = method === 'GET' || method === 'HEAD';
      if (!reading && !ctx.trusted) return ctx.send(403, 'Pedido não confiável.');
      const [action] = ctx.parts;
      try {
        if (action === 'status' && reading && ctx.parts.length === 1)
          return ctx.send(200, JSON.stringify(status()), JSON_TYPE);
        if (action === 'bundle' && method === 'POST' && ctx.parts.length === 1) return await handleBundle(ctx);
        if (action === 'check' && method === 'POST' && ctx.parts.length === 1) return await handleCheck(ctx);
        if (action === 'js' && reading && ctx.parts.length === 4 && ctx.parts[2] === 'scripts') {
          const m = /^(.+)\.js$/.exec(ctx.parts[3] ?? '');
          const js = m ? cache.get(ctx.parts[1] ?? '', m[1]!) : null;
          return js === null ? ctx.send(404, 'Script não encontrado (empacote de novo).') : ctx.send(200, js, JS_TYPE);
        }
        if (action === 'types' && (reading || method === 'POST') && ctx.parts.length === 3)
          return await handleTypes(ctx, reading ? 'GET' : 'POST');
        if (action === 'watch' && reading && ctx.parts.length === 3) return await handleWatch(req, ctx);
        if (action === 'vba' && reading && ctx.parts.length >= 3) return await handleVba(ctx);
        return ctx.send(501, 'Esta ação da rota dos scripts não existe nesta versão do VNbobo.');
      } catch (e) {
        if (e instanceof RouteError) return ctx.send(e.status, e.message);
        ctx.log(`scripts: ${(e as Error).message}`);
        return ctx.send(500, `Erro na rota dos scripts: ${(e as Error).message}`);
      }
    },
    close() {
      for (const w of watches.values()) {
        w.watcher?.close();
        if (w.idle) clearTimeout(w.idle);
        for (const wake of w.waiters) wake();
      }
      watches.clear();
    },
  };
  return route;
}

export const ROUTE: EditorRoute = createScriptsRoute();
