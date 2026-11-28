/**
 * Rota de ATUALIZAR DO ROTEIRO do servidor local do editor (F8.03c — PLANO_F8; EDITOR §8.4; F8_DESENHO §3):
 * `/__vnbobo/screenplay/<ação>/<raiz>/<id>`, a conversa em `src/screenplay/protocol.ts`.
 *
 * - `GET status` — o projeto tem a marca do gerador (`.vnbobo-roteiro.json`)? o estado do `editor.json`; a pasta do
 *   roteiro lembrada neste computador (ou achada ao lado do projeto: uma pasta irmã com `roteiro.json` do mesmo ID).
 * - `POST update` `{ folder }` — gera DE NOVO no lugar com o MESMO núcleo do `vnbobo roteiro <folder> --dir <projeto>`
 *   (`packages/cli/src/screenplay/generate.ts`: compila, reaplica os `patches/*.json` do editor, valida, grava com a
 *   conferência do "em migração" e roda o Verificar). Os bytes do `project.json` e dos capítulos são os da CLI (o
 *   teste `screenplay-route.test.ts` compara). Com `--vincular` na geração anterior (a marca lista vinculados), vincula
 *   de novo. NUNCA `--force` nem `--integrar`: a recusa da CLI vira a recusa do editor (código + detalhes; o texto para
 *   quem não programa é do navegador — `refusalText`).
 * - TRAVA: uma atualização por projeto e por pasta de roteiro neste servidor (a 2ª recebe `busy` na hora) E a trava
 *   `.roteiro.lock` da pasta do roteiro (a das integrações da CLI), pega por `LOCK_WAIT_MS` — uma `--integrar` rodando
 *   = `busy` com quem está gerando; uma integração que começar durante a atualização espera ela terminar.
 * - A pasta do roteiro lembrada fica no CACHE deste computador (`<cache>/roteiro-editor/pastas.json`), nunca no
 *   projeto (o projeto pode ser publicado/compartilhado: caminho do PC não entra nele).
 * - Escrita só com `ctx.trusted` (o despachante já nega por padrão) e só na raiz `local` (os exemplos são só leitura).
 *
 * O navegador NÃO carrega o compilador (a parte app do portátil continua ≤ 3 MB): só esta rota, no servidor.
 * Montagem: o despachante (`dev/project-server.ts`) recolhe todo `dev/*-route.ts`, e o pacote portátil embute a mesma
 * lista (`launcher/release.ts` `serverRouteFiles`) — nenhuma linha nos arquivos do arquiteto.
 *
 * Dono: F8.03c.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
// o núcleo da F8.03a pelo barril próprio `@vnbobo/cli/screenplay` (só gerador, trava e marca — sem o resto da CLI)
import {
  acquireFolderLock,
  CliError,
  diagnosticLines,
  editorState,
  generateFromScreenplay,
  LOCK_FILE,
  MARK_FILE,
  readMark,
  RoteiroUsageError,
  STRUCTURE_REFUSAL,
  violationLine,
  type RoteiroRun,
} from '@vnbobo/cli/screenplay';
import {
  SCREENPLAY_ROUTE_PREFIX,
  type ScreenplayRefusalCode,
  type ScreenplayStatus,
  type ScreenplayUpdateReply,
} from '../src/screenplay/protocol.ts';
import type { EditorRoute, RouteContext } from './project-server.ts';

const JSON_TYPE = 'application/json; charset=utf-8';
/** Quanto a atualização espera a trava `.roteiro.lock` de uma integração da CLI antes de responder `busy`. */
export const LOCK_WAIT_MS = 3_000;
/** Quem aparece na trava (a CLI mostra "agente …" a quem esperar). */
export const EDITOR_AGENT = 'editor do VNbobo';
const MAX_BODY = 8 * 1024;
const MAX_DETAILS = 60;

/** Projetos e pastas de roteiro com atualização em andamento NESTE servidor. */
const running = new Set<string>();
const key = (p: string): string => resolve(p).toLowerCase();

export interface UpdateFromScreenplayOptions {
  readonly projectDir: string;
  /** Pasta do roteiro (absoluta). */
  readonly folder: string;
  /** Raiz do cache do gerador (o SHA-256 das imagens de origem). */
  readonly cache?: string;
  readonly agent?: string;
  readonly lockWaitMs?: number;
  /** O gerador (testes); padrão: o da CLI. */
  readonly generate?: (run: RoteiroRun) => ReturnType<typeof generateFromScreenplay>;
}

const refuse = (code: ScreenplayRefusalCode, details: readonly string[] = []): ScreenplayUpdateReply => ({
  ok: false,
  code,
  details: details.slice(0, MAX_DETAILS),
});

/** É uma pasta de roteiro? (`roteiro.json` ou algum `.vnr` na raiz ou um nível abaixo). */
export function looksLikeScreenplayFolder(folder: string): boolean {
  try {
    if (!statSync(folder).isDirectory()) return false;
    if (existsSync(join(folder, 'roteiro.json'))) return true;
    for (const e of readdirSync(folder, { withFileTypes: true })) {
      if (e.isFile() && /\.vnr$/i.test(e.name)) return true;
      if (e.isDirectory() && !e.name.startsWith('.'))
        try {
          if (readdirSync(join(folder, e.name)).some((n) => /\.vnr$/i.test(n))) return true;
        } catch {
          /* sem acesso: segue */
        }
    }
  } catch {
    return false;
  }
  return false;
}

/** Confere a pasta pedida (caminho completo, existe, é de roteiro, não é o próprio projeto). `null` = serve. */
export function folderProblem(projectDir: string, folder: string): string | null {
  if (!folder.trim()) return 'falta a pasta do roteiro';
  if (!isAbsolute(folder)) return `não é um caminho completo: ${folder}`;
  if (!existsSync(folder)) return `a pasta não existe: ${folder}`;
  const rel = relative(resolve(projectDir), resolve(folder));
  if (!rel || (!rel.startsWith('..') && !isAbsolute(rel))) return 'a pasta do roteiro não pode ser a do projeto';
  if (!looksLikeScreenplayFolder(folder)) return `não há roteiro.json nem arquivos .vnr em ${folder}`;
  return null;
}

/** As linhas da CLI sem o conselho de `--force` (o editor nunca força). */
const noForce = (lines: readonly string[]): string[] => lines.filter((l) => !/--force/.test(l));

/** Recusa da CLI (`CliError`) → código do protocolo. */
export function classifyCliError(e: CliError): ScreenplayUpdateReply {
  const m = e.message;
  if (/assumido pelo EDITOR/.test(m)) return refuse('owned');
  if (/mudaram FORA do gerador/.test(m)) return refuse('changed-outside', noForce(e.issues));
  // a guarda de estrutura (cli/src/screenplay/structure.ts): incluído/apagado fora do roteiro
  if (m.includes(STRUCTURE_REFUSAL)) return refuse('structure-changed', noForce(e.issues));
  if (/OUTRO roteiro/.test(m)) return refuse('other-screenplay', [m]);
  if (m.includes(MARK_FILE) && /ilegível/.test(m)) return refuse('mark-invalid');
  if (/NÃO foi gerado pelo roteiro/.test(m)) return refuse('not-generated');
  if (m.includes(LOCK_FILE) || /outra integração/.test(m)) return refuse('busy', noForce(e.issues));
  return refuse('error', [m, ...noForce(e.issues)]);
}

/**
 * Atualiza o projeto a partir do roteiro (o núcleo da F8.03a). Nada é gravado em toda recusa. Pura de HTTP (os testes
 * chamam direto).
 */
export async function updateFromScreenplay(opts: UpdateFromScreenplayOptions): Promise<ScreenplayUpdateReply> {
  const t0 = performance.now();
  const projectDir = resolve(opts.projectDir);
  const folder = resolve(opts.folder);
  const problem = folderProblem(projectDir, opts.folder);
  if (problem) return refuse('folder', [problem]);
  const mark = readMark(projectDir);
  if (mark === null) return refuse('not-generated');
  if (mark === 'invalid') return refuse('mark-invalid');
  if (editorState(projectDir) === 'owned') return refuse('owned');
  const keys = [key(projectDir), key(folder)];
  if (keys.some((k) => running.has(k))) return refuse('busy');
  for (const k of keys) running.add(k);
  let release: (() => void) | null = null;
  try {
    try {
      release = await acquireFolderLock(folder, {
        agent: opts.agent ?? EDITOR_AGENT,
        waitMs: opts.lockWaitMs ?? LOCK_WAIT_MS,
        pollMs: 100,
      });
    } catch (e) {
      if (e instanceof CliError) return refuse('busy', noForce(e.issues));
      throw e;
    }
    const lines: string[] = [];
    const generate = opts.generate ?? generateFromScreenplay;
    let out: Awaited<ReturnType<typeof generateFromScreenplay>>;
    try {
      out = await generate({
        folder,
        dir: projectDir,
        ...(opts.cache ? { cache: opts.cache } : {}),
        // a geração anterior vinculou as imagens (`--vincular`): vincula de novo — senão a marca mudaria
        link: Object.keys(mark.vinculados).length > 0,
        agent: opts.agent ?? EDITOR_AGENT,
        log: (l) => lines.push(l),
      });
    } catch (e) {
      if (e instanceof CliError) return classifyCliError(e);
      if (e instanceof RoteiroUsageError) return refuse('error', [e.message]);
      throw e;
    }
    if (!out.ok) return refuse('compile', [...diagnosticLines(out.diagnostics), ...out.violations.map(violationLine)]);
    const issues = out.verify?.issues ?? [];
    const patches = out.patches ?? [];
    return {
      ok: true,
      slides: out.sections?.reduce((n, s) => n + s.slides.length, 0) ?? 0,
      chapters: out.project?.chapters.length ?? 0,
      written: [...out.written],
      patches: { applied: patches.filter((p) => p.status === 'applied').length, total: patches.length },
      verify: {
        errors: issues.filter((i) => i.severity === 'error').length,
        warnings: issues.filter((i) => i.severity === 'warn').length,
      },
      warnings: [
        ...diagnosticLines(out.diagnostics.filter((d) => d.severity === 'warning')),
        ...lines.filter((l) => /^Aviso/.test(l)),
      ].slice(0, MAX_DETAILS),
      ms: Math.round(performance.now() - t0),
    };
  } finally {
    release?.();
    for (const k of keys) running.delete(k);
  }
}

// --- a pasta do roteiro lembrada (cache deste computador) ---------------------------------------------------------------

/** Arquivo das pastas lembradas: projeto (caminho) → pasta do roteiro. */
export function foldersFile(cacheRoot: string): string {
  return join(cacheRoot, 'roteiro-editor', 'pastas.json');
}

function readFolders(file: string): Record<string, string> {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    return j && typeof j === 'object' && !Array.isArray(j)
      ? Object.fromEntries(Object.entries(j).filter((e): e is [string, string] => typeof e[1] === 'string'))
      : {};
  } catch {
    return {};
  }
}

export function rememberFolder(cacheRoot: string, projectDir: string, folder: string): void {
  const file = foldersFile(cacheRoot);
  const all = readFolders(file);
  all[key(projectDir)] = resolve(folder);
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    writeFileSync(tmp, `${JSON.stringify(all, null, 2)}\n`);
    renameSync(tmp, file);
  } catch {
    /* lembrar é conveniência: sem gravar, a pessoa escreve de novo */
  }
}

export function rememberedFolder(cacheRoot: string, projectDir: string): string | null {
  return readFolders(foldersFile(cacheRoot))[key(projectDir)] ?? null;
}

/** Uma pasta IRMÃ do projeto com o `roteiro.json` deste roteiro (o jeito comum de organizar: roteiro/ e projeto/). */
export function guessFolder(projectDir: string, roteiro: string): string | null {
  const parent = dirname(resolve(projectDir));
  let names: string[];
  try {
    names = readdirSync(parent, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .slice(0, 200);
  } catch {
    return null;
  }
  for (const n of names) {
    const dir = join(parent, n);
    if (key(dir) === key(projectDir)) continue;
    try {
      const j = JSON.parse(readFileSync(join(dir, 'roteiro.json'), 'utf8')) as { projeto?: { id?: unknown } };
      if (j.projeto?.id === roteiro || (j.projeto?.id === undefined && n === roteiro)) return dir;
    } catch {
      /* não é roteiro */
    }
  }
  return null;
}

export function screenplayStatus(projectDir: string, cacheRoot: string, writable: boolean): ScreenplayStatus {
  const mark = readMark(projectDir);
  const generated = mark !== null && mark !== 'invalid';
  const remembered = rememberedFolder(cacheRoot, projectDir);
  const guessed = !remembered && generated ? guessFolder(projectDir, mark.roteiro) : null;
  return {
    generated,
    markInvalid: mark === 'invalid',
    roteiro: generated ? mark.roteiro : null,
    state: editorState(projectDir),
    folder: remembered ?? guessed,
    folderGuessed: !remembered && !!guessed,
    busy: running.has(key(projectDir)),
    writable,
  };
}

// --- HTTP --------------------------------------------------------------------------------------------------------------

export interface ScreenplayRouteDeps {
  readonly lockWaitMs?: number;
  readonly generate?: UpdateFromScreenplayOptions['generate'];
}

/** A pasta de cache da rota: a de quem montou o servidor ou a do repositório (`local/.cache/editor`). */
const cacheRootOf = (ctx: RouteContext): string => ctx.cacheDir ?? join(ctx.repoRoot, 'local', '.cache', 'editor');

export function createScreenplayRoute(deps: ScreenplayRouteDeps = {}): EditorRoute {
  return {
    prefix: SCREENPLAY_ROUTE_PREFIX,
    async handle(req: IncomingMessage, _res: ServerResponse, ctx: RouteContext): Promise<void> {
      const json = (status: number, body: unknown): void => ctx.send(status, JSON.stringify(body), JSON_TYPE);
      const [action, root, id, ...rest] = ctx.parts;
      if ((action !== 'status' && action !== 'update') || !root || !id || rest.length)
        return ctx.send(404, 'rota desconhecida');
      const method = req.method ?? 'GET';
      const dir = ctx.projectDir(root, id);
      const cacheRoot = cacheRootOf(ctx);
      if (action === 'status') {
        if (method !== 'GET' && method !== 'HEAD') return ctx.send(405, 'operação não suportada');
        if (!dir) return ctx.send(404, 'projeto não encontrado');
        return json(200, screenplayStatus(dir, cacheRoot, root === 'local'));
      }
      if (method !== 'POST') return ctx.send(405, 'operação não suportada');
      if (!ctx.trusted) return ctx.send(403, 'só o editor aberto neste computador pode atualizar o projeto');
      if (!dir) return ctx.send(404, 'projeto não encontrado');
      // recusas = 200 com `ok: false` (a página mostra a explicação; um 4xx sujaria o console do navegador)
      if (root !== 'local') return json(200, refuse('read-only'));
      let folder: unknown;
      try {
        folder = (JSON.parse(new TextDecoder().decode(await ctx.body(MAX_BODY))) as { folder?: unknown }).folder;
      } catch {
        return ctx.send(400, 'corpo inválido');
      }
      if (typeof folder !== 'string') return json(200, refuse('folder', ['falta a pasta do roteiro']));
      const problem = folderProblem(dir, folder);
      if (problem) return json(200, refuse('folder', [problem]));
      rememberFolder(cacheRoot, dir, folder);
      const reply = await updateFromScreenplay({
        projectDir: dir,
        folder,
        cache: join(cacheRoot, 'roteiro'),
        ...(deps.lockWaitMs !== undefined ? { lockWaitMs: deps.lockWaitMs } : {}),
        ...(deps.generate ? { generate: deps.generate } : {}),
      });
      if (reply.ok) ctx.log(`roteiro: ${id} atualizado (${reply.written.length} arquivo(s), ${reply.ms} ms)`);
      return json(200, reply);
    },
  };
}

export const ROUTE: EditorRoute = createScreenplayRoute();
