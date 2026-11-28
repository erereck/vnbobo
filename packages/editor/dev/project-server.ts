/**
 * Servidor local do editor (Node; plugin do Vite em `serve`/`preview` e o lançador `launcher/`).
 * Expõe os projetos de `local/projects/<id>/` (privados, fora do git) e as fixtures do formato
 * (`packages/format/fixtures/<nome>/`, SOMENTE LEITURA). Rotas: ver `src/io/dev-source.ts`.
 *
 * Segurança (docs/EDITOR.md §8.8): escuta só em `localhost` (vite.config.ts) E recusa (403) quem
 * não vem do próprio PC (`isLoopbackAddress`) ou chega com outro nome no `Host` (DNS rebinding:
 * um site que aponta o nome dele para 127.0.0.1 — `isLocalHostHeader`). GRAVAÇÃO (E02, rotas `fs/`
 * em `project-write.ts`, criar/copiar projeto) exige ainda `isTrustedWrite` (mesma origem +
 * cabeçalho `X-VNbobo-Editor`: barra o CSRF de outra página aberta no mesmo PC), só em caminhos
 * permitidos e com o conteúdo VALIDADO. A prévia no celular (E12) NUNCA expõe este servidor na rede:
 * usa o `vnbobo preview --host` (somente leitura, só o player, URL com token). IDs de projeto são
 * slugs; caminhos são relativos, sem `..`, sem `\`, sem `:` e conferidos contra a pasta do projeto
 * (nunca sai dela — os ORIGINAIS ficam fora dessas pastas e nunca são servidos).
 * Fontes: só os `.woff2` livres que o `@vnbobo/fonts` localizou para o projeto.
 *
 * Imagens: a variante publicada (operações de cor assadas, tamanho do palco) via
 * `@vnbobo/assets` `variantOnDemand` — o mesmo pipeline do `vnbobo build`, com cache próprio em
 * `local/.cache/editor/assets` —, caindo para o arquivo original se a conversão falhar. `?w=<px>` =
 * variante REDUZIDA para miniaturas (E04), também em cache.
 *
 * Rotas de outras tarefas (o dono escreve o arquivo): o DESPACHANTE recolhe pelo nome todo `dev/*-route.ts`
 * (`ROUTE_FILE`; S0 da F7, ligado na W14 — docs/F7_DESENHO.md §18) — hoje `publish` (E13/D2), `preview` (E12),
 * `scripts` (F6), `deploy` (D2), `import` (I2) e `update` (U1) —, cada um exportando `ROUTE: EditorRoute`
 * (`/__vnbobo/<prefixo>/…`). O despachante NEGA POR PADRÃO: todo pedido que não é GET/HEAD numa rota só chega a ela
 * com `isTrustedWrite` (senão 403 sem chamar a rota; exceção só com `ROUTE.untrustedWrites`, revisada — nenhuma na
 * F7). O `log` compartilhado e o `catch` genérico passam pelo redator do `@vnbobo/deploy` (`redact`).
 * No pacote portátil as rotas entram pela entrada gerada (`launcher/package.ts`), a mesma lista.
 */
import { createReadStream, existsSync, readdirSync, type Dirent } from 'node:fs';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { redact } from '@vnbobo/deploy/redact';
import type { Project } from '@vnbobo/format';
import type { Plugin } from 'vite';
import { copyProjectDir, handleFsRoute, isPortableSegment, readBody } from './project-write.ts';

export type ProjectRoot = 'local' | 'fixture';

export interface ProjectServerOptions {
  /** Raiz do monorepo (padrão: três níveis acima desta pasta). */
  repoRoot?: string;
  /** Pastas das raízes (testes, lançador). */
  roots?: Partial<Record<ProjectRoot, string>>;
  /**
   * Pasta de onde servir os ARQUIVOS DE ASSET dos projetos de uma raiz (padrão: a própria pasta
   * do projeto). Os testes no Edge copiam só os JSON do projeto para uma pasta temporária (outros
   * agentes reimportam `local/projects`) e leem as imagens do original — sem copiar 600 MB nem
   * criar links que uma limpeza recursiva poderia atravessar.
   */
  assetRoots?: Partial<Record<ProjectRoot, string>>;
  /** Cache das variantes de imagem. */
  cacheDir?: string;
  /** Usar o pipeline de imagens (`@vnbobo/assets`). Padrão true. */
  variants?: boolean;
  /** Conversões simultâneas (sharp). Padrão 3. */
  concurrency?: number;
  /**
   * Build do PLAYER (prévia no celular e Publicar — E12/E13): no repositório `packages/player/dist`;
   * no pacote portátil, `app/player` (`launcher/package.ts`). Chega às rotas por `RouteContext.playerDist`.
   */
  playerDist?: string;
  /** Rotas extras (testes, pacote portátil); as de `dev/*-route.ts` são recolhidas sozinhas. */
  routes?: EditorRoute[];
  /**
   * W19 (rename): a pasta de projetos de ANTES (`Documentos\Novelo`) quando ela TEM jogos e a raiz `local` é outra (as
   * duas pastas existem com jogos — `launcher/portable.ts` `chooseProjectsDir`). Nada é lido de lá para editar: os
   * jogos dela entram na lista "não aparecem aqui" (`IgnoredFolder`, motivo `legacy`) com o que fazer — mover.
   */
  legacyLocal?: string;
  /** Não recolher `dev/*-route.ts` (testes; o pacote portátil passa as rotas por `routes`). */
  noRouteFiles?: boolean;
  log?: (message: string) => void;
}

export interface ProjectSummary {
  root: ProjectRoot;
  id: string;
  title: string;
  chapters: { id: string; title: string; slides: number }[];
  slides: number;
  /** Estado do `editor.json` (ausente = nunca gravado pelo editor). */
  editor?: 'migrating' | 'owned';
  /** Projeto importado (`Project.import`). */
  imported?: boolean;
  /** Projeto GERADO do roteiro (`vnbobo roteiro`: tem a marca `.vnbobo-roteiro.json`; só na raiz `local` — F8.03c). */
  generated?: boolean;
}

/** A marca do gerador do roteiro (`MARK_FILE` de `@vnbobo/cli/screenplay`; o teste da rota confere que é a mesma). */
export const SCREENPLAY_MARK_FILE = '.vnbobo-roteiro.json';

/**
 * Pasta da raiz `local` que TEM um projeto mas não entra na lista (W17, ROB-03): o nome não serve de ID (espaço,
 * acento, maiúscula, "- Cópia" do Explorador) ou o projeto está uma pasta abaixo (o "Extrair Tudo" do Windows cria
 * pasta dentro de pasta). O editor mostra o que fazer (`GET /__vnbobo/api/projects/ignored`).
 */
export interface IgnoredFolder {
  /** Nome da pasta na raiz (como o Explorador mostra) — no motivo `legacy`, na pasta antiga. */
  folder: string;
  /**
   * `name`: renomear a pasta; `nested`: o projeto está em `folder/inner` (mover a de dentro para fora); `legacy` (W19):
   * o projeto está na pasta de projetos de quando o VNbobo se chamava Novelo (`Documentos\Novelo`) — mover para a raiz.
   */
  reason: 'name' | 'nested' | 'legacy';
  /** Pasta de dentro com o `project.json` (`nested`). */
  inner?: string;
  /** Nome que serve (sem espaço, acento ou maiúscula; livre na raiz). */
  suggestion: string;
  /** Título do projeto (do `project.json`), quando deu para ler. */
  title?: string;
}

/** Um nome de pasta que serve de ID de projeto (`ID_RE`), a partir de um qualquer ("Meu Jogo Ação - Cópia" → "meu-jogo-acao-copia"). */
export function projectFolderSlug(name: string): string {
  const s = name
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
  return s || 'projeto';
}

/** Contexto que o servidor dá às rotas de outras tarefas (publicar, prévia). */
export interface RouteContext {
  /** Partes do caminho DEPOIS do prefixo da rota (decodificadas). */
  parts: string[];
  url: URL;
  /** Pedido de GRAVAÇÃO confiável (`isTrustedWrite`). */
  trusted: boolean;
  repoRoot: string;
  /** Build do player (`null` = não existe: construa o player antes — `npm run build -w @vnbobo/player`). */
  playerDist: string | null;
  /**
   * Pasta de cache dada a quem montou o servidor (`ProjectServerOptions.cacheDir` — no pacote portátil, o `--cache`
   * do lançador, padrão `%LOCALAPPDATA%\VNbobo\cache`); `null` = o padrão de cada rota. O Publicar guarda o dele
   * DENTRO dela (antes ignorava o `--cache` e usava a pasta da máquina: o roteiro do pacote não ficava isolado —
   * verificador da W7); a prévia no celular usa ela como cache de variantes, o mesmo do servidor.
   */
  cacheDir: string | null;
  roots: Record<ProjectRoot, string>;
  /** Pasta de um projeto (`null` se raiz/ID inválidos ou a pasta não existe). */
  projectDir(root: string, id: string): string | null;
  /** Pasta de onde vêm os assets do projeto (`assetRoots` ou a do projeto). */
  assetDir(root: ProjectRoot, id: string): string;
  /** `project.json` (cache por data de modificação). */
  loadProject(dir: string): Promise<Project | null>;
  send(status: number, body: string, type?: string): void;
  /** Corpo do pedido (limite em bytes). */
  body(limit?: number): Promise<Uint8Array>;
  log(message: string): void;
}

export interface EditorRoute {
  /** Prefixo depois de `/__vnbobo/` (ex. `publish`, `preview`). */
  prefix: string;
  /**
   * EXCEÇÃO à guarda do despachante (F7_DESENHO §18): ações (1ª parte do caminho depois do prefixo) que aceitam
   * pedido de escrita SEM `isTrustedWrite`. Cada uma é revisada pelo arquiteto — nenhuma na F7. Ausente = nenhuma.
   */
  untrustedWrites?: readonly string[];
  handle(req: IncomingMessage, res: ServerResponse, ctx: RouteContext): Promise<void> | void;
}

const ID_RE = /^[a-z0-9][a-z0-9_-]*$/;
const ASSET_KEY_RE = /^[0-9a-f]{16}(-[0-9a-f]{1,32})?$/;
const ASSET_ID_RE = /^[0-9a-f]{16}$/;
const PREFIX = '/__vnbobo/';
/**
 * W19 (rename): o prefixo de ANTES (`/__novelo/`) continua atendido — a página do editor aberta antes de atualizar o
 * pacote portátil espera o servidor novo por ele (e o lançador antigo procura um Novelo aberto por ele).
 */
export const LEGACY_PREFIX = '/__novelo/';

/** O prefixo das rotas do editor com que `path` começa (o novo ou o antigo), ou `null`. */
export function routePrefixOf(path: string | undefined): string | null {
  if (path?.startsWith(PREFIX)) return PREFIX;
  if (path?.startsWith(LEGACY_PREFIX)) return LEGACY_PREFIX;
  return null;
}
/** Larguras aceitas no `?w=` (as faixas das miniaturas — poucas variantes no cache). */
const THUMB_WIDTHS = new Set([96, 160, 240, 320, 480, 640]);
const RESERVED_PREFIXES = new Set(['api', 'fonts', 'local', 'fixture']);

const MIME: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
};

/**
 * SVG aberto como DOCUMENTO (aba nova, `<object>`): sem script, sem nada de fora (pedido 6 da A1, W14). Num `<img>`
 * ele desenha igual — a CSP só vale quando o arquivo é o documento.
 */
export const SVG_CSP = "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'";

/**
 * Caminho absoluto de `rel` DENTRO de `base`, ou `null` se `rel` tentar sair (`..`, absoluto,
 * `\`, `:` de unidade/fluxo do Windows, byte nulo).
 */
export function resolveInside(base: string, rel: string): string | null {
  if (!rel || rel.includes('\\') || rel.includes('\0') || rel.includes(':') || rel.startsWith('/')) return null;
  // F6 (L01): cada segmento PORTÁTIL — sem ponto/espaço no fim, nome reservado ou caractere proibido do Windows
  if (!rel.split('/').every(isPortableSegment)) return null;
  const root = resolve(base);
  const full = resolve(root, rel);
  return full.startsWith(root + sep) ? full : null;
}

/** Endereço do próprio PC (IPv4, IPv6 e IPv4 mapeado em IPv6). */
export function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  const a = addr.startsWith('::ffff:') ? addr.slice(7) : addr;
  return a === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}

/**
 * O cabeçalho `Host` é um nome do próprio PC (`localhost`, `*.localhost`, `127.x`, `[::1]`, com
 * ou sem porta)? Recusar os outros fecha o DNS rebinding.
 */
export function isLocalHostHeader(host: string | undefined): boolean {
  if (!host) return false;
  const m = /^(\[[^\]]+\]|[^:]+)(?::\d{1,5})?$/.exec(host.trim().toLowerCase());
  if (!m) return false;
  const name = (m[1] as string).replace(/^\[|\]$/g, '');
  return name === 'localhost' || name.endsWith('.localhost') || isLoopbackAddress(name);
}

/** Cabeçalho que só o editor manda (um formulário de outro site não consegue). */
export const EDITOR_WRITE_HEADER = 'x-vnbobo-editor';
/** W19 (rename): o cabeçalho de antes (`X-Novelo-Editor: 1`) — a página aberta antes de atualizar ainda o manda. */
export const LEGACY_EDITOR_WRITE_HEADER = 'x-novelo-editor';

/**
 * Pedido de GRAVAÇÃO confiável (E02): do próprio PC, `Host` local, `Origin` (quando houver) com o
 * MESMO host, `Sec-Fetch-Site` ausente ou `same-origin` e o cabeçalho `X-VNbobo-Editor: 1` (ou o antigo
 * `X-Novelo-Editor: 1`, W19).
 */
export function isTrustedWrite(req: Pick<IncomingMessage, 'headers' | 'socket'>): boolean {
  const h = req.headers;
  if (!isLoopbackAddress(req.socket.remoteAddress) || !isLocalHostHeader(h.host)) return false;
  const site = h['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') return false;
  const origin = h.origin;
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== h.host) return false;
    } catch {
      return false;
    }
  }
  return h[EDITOR_WRITE_HEADER] === '1' || h[LEGACY_EDITOR_WRITE_HEADER] === '1';
}

/** Só estes arquivos de projeto são servidos como JSON (rota de leitura). */
export function isServableJson(rel: string): boolean {
  return rel === 'project.json' || /^(chapters|data)\/[^/]+(\/[^/]+)*\.json$/.test(rel);
}

interface CachedProject {
  mtimeMs: number;
  project: Project;
}

/** Semáforo simples para as conversões do sharp. */
function limiter(n: number): <T>(job: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (job) => {
    if (active >= n) await new Promise<void>((go) => waiting.push(go));
    active++;
    try {
      return await job();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

export type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

/** Arquivo de rota recolhido pelo despachante: `dev/*-route.ts` (S0 da F7 — F7_DESENHO §18). */
export const ROUTE_FILE = /^[a-z0-9][a-z0-9-]*-route\.ts$/;

/** Os `*-route.ts` de uma pasta (padrão: esta, `dev/`), em ordem — a MESMA lista do servidor e do pacote portátil. */
export function routeFileNames(dir: string = import.meta.dirname): string[] {
  try {
    return readdirSync(dir)
      .filter((n) => ROUTE_FILE.test(n))
      .sort();
  } catch {
    return [];
  }
}

/**
 * Rotas de outras tarefas: todo `dev/*-route.ts` que exporta `ROUTE` válido (prefixo reservado ou repetido = ignorado,
 * com aviso). O arquivo que não carrega fica de fora sem derrubar os outros.
 */
export async function loadRouteFiles(
  log: (m: string) => void,
  dir: string = import.meta.dirname,
): Promise<EditorRoute[]> {
  const out: EditorRoute[] = [];
  for (const name of routeFileNames(dir)) {
    const file = join(dir, name);
    try {
      const mod = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as { ROUTE?: EditorRoute };
      const route = mod.ROUTE;
      if (!route || typeof route.handle !== 'function' || typeof route.prefix !== 'string')
        log(`${name} não exporta ROUTE válido (ignorado)`);
      else if (RESERVED_PREFIXES.has(route.prefix) || out.some((r) => r.prefix === route.prefix))
        log(`${name}: prefixo "${route.prefix}" reservado ou repetido (ignorado)`);
      else out.push(route);
    } catch (err) {
      log(`${name} não carregou: ${(err as Error).message}`);
    }
  }
  return out;
}

export function createProjectMiddleware(opts: ProjectServerOptions = {}): Middleware {
  const repoRoot = opts.repoRoot ?? resolve(import.meta.dirname, '..', '..', '..');
  const playerDist = ((): string | null => {
    const dir = opts.playerDist ?? join(repoRoot, 'packages', 'player', 'dist');
    return existsSync(join(dir, 'index.html')) ? dir : null;
  })();
  const roots: Record<ProjectRoot, string> = {
    local: opts.roots?.local ?? join(repoRoot, 'local', 'projects'),
    fixture: opts.roots?.fixture ?? join(repoRoot, 'packages', 'format', 'fixtures'),
  };
  const localDir = join(repoRoot, 'local');
  const cacheDir =
    opts.cacheDir ??
    (existsSync(localDir) ? join(localDir, '.cache', 'editor', 'assets') : join(tmpdir(), 'vnbobo-editor-assets'));
  const useVariants = opts.variants ?? true;
  const rawLog = opts.log ?? ((m: string) => console.warn(`[vnbobo-editor] ${m}`));
  // F7 (regra 12, F7_DESENHO §18): o `log` compartilhado (o das rotas também) e o `catch` genérico pelo redator
  const log = (m: string): void => rawLog(redact(m));
  const limit = limiter(opts.concurrency ?? 3);
  const projects = new Map<string, CachedProject>();
  /** basename do .woff2 → caminho absoluto (só os localizados pelo @vnbobo/fonts). */
  const fontFiles = new Map<string, string>();
  const failedVariants = new Set<string>();
  const routes: Promise<EditorRoute[]> = (opts.noRouteFiles ? Promise.resolve([]) : loadRouteFiles(log)).then((r) => [
    ...r,
    ...(opts.routes ?? []),
  ]);

  async function loadProject(dir: string): Promise<Project | null> {
    const file = join(dir, 'project.json');
    let st;
    try {
      st = await stat(file);
    } catch {
      return null;
    }
    const cached = projects.get(dir);
    if (cached && cached.mtimeMs === st.mtimeMs) return cached.project;
    const project = JSON.parse(await readFile(file, 'utf8')) as Project;
    projects.set(dir, { mtimeMs: st.mtimeMs, project });
    return project;
  }

  async function editorState(dir: string): Promise<'migrating' | 'owned' | undefined> {
    try {
      const m = JSON.parse(await readFile(join(dir, 'editor.json'), 'utf8')) as { state?: unknown };
      return m.state === 'migrating' || m.state === 'owned' ? m.state : undefined;
    } catch {
      return undefined;
    }
  }

  async function summaries(): Promise<ProjectSummary[]> {
    const out: ProjectSummary[] = [];
    for (const root of ['local', 'fixture'] as const) {
      let entries;
      try {
        entries = await readdir(roots[root], { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (!e.isDirectory() || !ID_RE.test(e.name)) continue;
        try {
          const dir = join(roots[root], e.name);
          const p = await loadProject(dir);
          if (!p) continue;
          const chapters = p.chapters.map((c) => ({
            id: c.id,
            title: c.title,
            slides: c.sections.reduce((n, s) => n + s.slides.length, 0),
          }));
          const editor = root === 'local' ? await editorState(dir) : undefined;
          out.push({
            root,
            id: e.name,
            title: p.title,
            chapters,
            slides: chapters.reduce((n, c) => n + c.slides, 0),
            ...(editor ? { editor } : {}),
            ...(p.import ? { imported: true } : {}),
            ...(root === 'local' && existsSync(join(dir, SCREENPLAY_MARK_FILE)) ? { generated: true } : {}),
          });
        } catch (err) {
          log(`project.json ilegível em ${root}/${e.name}: ${(err as Error).message}`);
        }
      }
    }
    return out;
  }

  /** As pastas da raiz `local` com projeto que a lista deixa de fora, e o que fazer com cada uma (W17, ROB-03). */
  async function ignoredFolders(): Promise<IgnoredFolder[]> {
    let entries;
    try {
      entries = await readdir(roots.local, { withFileTypes: true });
    } catch {
      return [];
    }
    const taken = new Set(entries.filter((e) => e.isDirectory() && ID_RE.test(e.name)).map((e) => e.name));
    const free = (want: string): string => {
      let s = want;
      for (let n = 2; taken.has(s); n++) s = `${want}-${n}`;
      taken.add(s);
      return s;
    };
    const titleOf = async (dir: string): Promise<string | undefined> => {
      try {
        const t = (JSON.parse(await readFile(join(dir, 'project.json'), 'utf8')) as { title?: unknown }).title;
        return typeof t === 'string' ? t : undefined;
      } catch {
        return undefined;
      }
    };
    const out: IgnoredFolder[] = [];
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue;
      const dir = join(roots.local, e.name);
      const here = existsSync(join(dir, 'project.json'));
      if (here && ID_RE.test(e.name)) continue; // está na lista
      if (here) {
        const title = await titleOf(dir);
        out.push({
          folder: e.name,
          reason: 'name',
          suggestion: free(projectFolderSlug(e.name)),
          ...(title ? { title } : {}),
        });
        continue;
      }
      // um nível abaixo (zip extraído com a pasta dentro)
      let inner;
      try {
        inner = (await readdir(dir, { withFileTypes: true })).find(
          (x) => x.isDirectory() && existsSync(join(dir, x.name, 'project.json')),
        );
      } catch {
        continue;
      }
      if (!inner) continue;
      const title = await titleOf(join(dir, inner.name));
      const want = ID_RE.test(inner.name) && !taken.has(inner.name) ? inner.name : projectFolderSlug(inner.name);
      out.push({
        folder: e.name,
        reason: 'nested',
        inner: inner.name,
        suggestion: free(want),
        ...(title ? { title } : {}),
      });
    }
    // W19 (rename): os jogos da pasta antiga (só quando ela tem jogos e a raiz é outra — `legacyLocal`)
    if (opts.legacyLocal && resolve(opts.legacyLocal) !== resolve(roots.local)) {
      let old: Dirent[];
      try {
        old = await readdir(opts.legacyLocal, { withFileTypes: true });
      } catch {
        old = [];
      }
      for (const e of old) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue;
        const dir = join(opts.legacyLocal, e.name);
        if (!existsSync(join(dir, 'project.json'))) continue;
        const title = await titleOf(dir);
        const want = ID_RE.test(e.name) && !taken.has(e.name) ? e.name : projectFolderSlug(e.name);
        out.push({ folder: e.name, reason: 'legacy', suggestion: free(want), ...(title ? { title } : {}) });
      }
    }
    return out;
  }

  function send(res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8'): void {
    res.statusCode = status;
    res.setHeader('Content-Type', type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
  }

  function sendFile(res: ServerResponse, path: string, type: string, cache: 'no-store' | 'long'): void {
    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', cache === 'long' ? 'public, max-age=3600' : 'no-store');
    if (type.startsWith('image/svg+xml') || extname(path).toLowerCase() === '.svg')
      res.setHeader('Content-Security-Policy', SVG_CSP);
    const stream = createReadStream(path);
    stream.on('error', () => {
      if (!res.headersSent) send(res, 404, 'não encontrado');
      else res.destroy();
    });
    stream.pipe(res);
  }

  /**
   * Pasta dos arquivos de asset de um projeto (`assetRoots` ou a do próprio projeto). Projeto que só existe na raiz
   * (um projeto NOVO gravado num cenário que usa `assetRoots`) usa a própria pasta — antes dava 404 nas imagens
   * (pendência do E06, W6).
   */
  const assetDirOf = (root: ProjectRoot, id: string, dir: string): string => {
    const base = opts.assetRoots?.[root];
    return base && existsSync(join(base, id)) ? join(base, id) : dir;
  };

  /**
   * Arquivo da imagem a servir (variante do pipeline ou o original) — `null` = 404. `fallback` = o ORIGINAL no lugar
   * de uma variante que não deu: vai com `no-store` (a variante pode existir no próximo pedido).
   */
  async function imageFile(
    dir: string,
    project: Project,
    key: string,
    raw: boolean,
  ): Promise<{ path: string; mime: string; fallback?: true } | null> {
    const assetId = key.slice(0, 16);
    const entry = project.assets[assetId];
    if (!entry) return null;
    const rawPath = resolveInside(dir, entry.file);
    let fallback = false;
    if (useVariants && !raw && entry.kind === 'image' && !failedVariants.has(`${dir}|${key}`)) {
      try {
        const assets = await import('@vnbobo/assets');
        return await limit(() =>
          assets.variantOnDemand(project, key, { projectDir: dir, gameDir: cacheDir, cacheDir }),
        );
      } catch (err) {
        const msg = (err as Error).message;
        // chave fora do plano (combinação de cores nova, ainda não gravada — pedido 1 do E08, W6): o plano é refeito
        // quando a seção for gravada, então NÃO lembrar a falha; só a de conversão fica até reiniciar
        if (!msg.startsWith('variante desconhecida')) failedVariants.add(`${dir}|${key}`);
        fallback = true;
        log(`variante ${key} falhou (servindo o original): ${msg}`);
      }
    }
    if (!rawPath || !existsSync(rawPath)) return null;
    const mime = entry.mime || MIME[extname(rawPath).toLowerCase()] || 'application/octet-stream';
    return {
      path: rawPath,
      mime,
      ...(fallback || failedVariants.has(`${dir}|${key}`) ? { fallback: true as const } : {}),
    };
  }

  async function serveImage(
    res: ServerResponse,
    dir: string,
    project: Project,
    key: string,
    raw: boolean,
    w: number | null,
  ) {
    // F8 (plantão da onda 2a, pedido da F8.02): a miniatura de um asset SEM variante de cor sai do ORIGINAL — não
    // espera o plano de variantes do projeto inteiro (num projeto grande, segurava as leituras das seções por segundos)
    const file = await imageFile(dir, project, key, raw || (w !== null && key.length === 16));
    if (!file) return send(res, 404, 'asset inexistente');
    const cache = file.fallback ? 'no-store' : 'long';
    if (w === null || !useVariants) return sendFile(res, file.path, file.mime, cache);
    // miniatura: a variante reduzida pela LARGURA (nunca amplia), em cache
    try {
      const assets = await import('@vnbobo/assets');
      const st = await stat(file.path);
      const ck = assets.sha256Hex('editor-thumb/1', file.path, String(st.mtimeMs), String(st.size), String(w));
      const hit = await assets.cacheGet(cacheDir, ck);
      if (hit) return sendFile(res, hit.path, hit.meta.mime, cache);
      const input = new Uint8Array(await readFile(file.path));
      const out = await limit(() =>
        assets.convertImage(input, { key, asset: key.slice(0, 16), maxPx: { w, h: 1 } }, assets.pipelineSettings()),
      );
      const put = await assets.cachePut(cacheDir, ck, out.data, {
        ...out.meta,
        bytes: out.data.length,
        sha256: assets.sha256Hex(out.data),
      });
      return sendFile(res, put.path, put.meta.mime, cache);
    } catch (err) {
      log(`miniatura ${key}@${w} falhou (servindo a variante): ${(err as Error).message}`);
      return sendFile(res, file.path, file.mime, 'no-store');
    }
  }

  async function fontsCss(project: Project): Promise<string> {
    const fonts = await import('@vnbobo/fonts');
    const node = await import('@vnbobo/fonts/node');
    const files = [];
    for (const face of fonts.requiredFaces(project.fonts.substitutions)) {
      try {
        files.push(...node.locateFontFiles(face));
      } catch (err) {
        log(`fonte ${face.family}: ${(err as Error).message}`);
      }
    }
    for (const f of files) fontFiles.set(basename(f.path), f.path);
    return node.fontFaceCss(files, (f) => `${PREFIX}fonts/${encodeURIComponent(basename(f.path))}`);
  }

  async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    const data = await readBody(req, 64 * 1024);
    return JSON.parse(new TextDecoder().decode(data)) as Record<string, unknown>;
  }

  /** `POST /__vnbobo/api/projects` (criar) e `/api/projects/copy` (Salvar como). */
  async function handleProjectsApi(req: IncomingMessage, res: ServerResponse, action: string | undefined) {
    if (!isTrustedWrite(req)) return send(res, 403, 'só o editor aberto neste computador pode criar projetos');
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch {
      return send(res, 400, 'corpo inválido');
    }
    if (action === 'copy') {
      const from = body['from'] as { root?: unknown; id?: unknown } | undefined;
      const to = body['to'];
      if (
        !from ||
        (from.root !== 'local' && from.root !== 'fixture') ||
        typeof from.id !== 'string' ||
        !ID_RE.test(from.id) ||
        typeof to !== 'string' ||
        !ID_RE.test(to)
      )
        return send(res, 400, 'origem/destino inválidos');
      const src = join(roots[from.root], from.id);
      const dst = join(roots.local, to);
      if (!existsSync(join(src, 'project.json'))) return send(res, 404, 'projeto de origem não encontrado');
      if (existsSync(dst)) return send(res, 409, `já existe um projeto "${to}"`);
      const assetsFrom = opts.assetRoots?.[from.root] ? assetDirOf(from.root, from.id, src) : undefined;
      const r = await copyProjectDir(src, dst, assetsFrom);
      return send(res, 200, JSON.stringify(r), MIME['.json']);
    }
    if (action !== undefined) return send(res, 404, 'rota desconhecida');
    const id = body['id'];
    if (body['root'] !== 'local' || typeof id !== 'string' || !ID_RE.test(id))
      return send(res, 400, 'nome de projeto inválido');
    const dir = join(roots.local, id);
    if (existsSync(dir)) return send(res, 409, `já existe um projeto "${id}"`);
    await mkdir(dir, { recursive: true });
    return send(res, 201, JSON.stringify({ root: 'local', id }), MIME['.json']);
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let parts: string[];
    try {
      parts = url.pathname
        .slice((routePrefixOf(url.pathname) ?? PREFIX).length)
        .split('/')
        .map(decodeURIComponent);
    } catch {
      return send(res, 400, 'caminho inválido');
    }
    if (!isLoopbackAddress(req.socket.remoteAddress) || !isLocalHostHeader(req.headers.host)) {
      return send(res, 403, 'o servidor do editor só atende o próprio computador');
    }
    const method = req.method ?? 'GET';
    const reading = method === 'GET' || method === 'HEAD';
    if (parts[0] === 'api' && parts[1] === 'fonts.css' && parts.length === 2 && reading) {
      // `@font-face` das famílias LIVRES pedidas (pasta do computador aberta no editor: sem projeto no servidor)
      const fonts = await import('@vnbobo/fonts');
      const families = url.searchParams.getAll('f').filter((f) => f in fonts.WEB_FONTS);
      const subs = Object.fromEntries(families.map((f) => [f, { family: f, metricCompatible: true }]));
      return send(res, 200, await fontsCss({ fonts: { substitutions: subs } } as unknown as Project), MIME['.css']);
    }
    if (parts[0] === 'api' && parts[1] === 'projects') {
      if (reading && parts.length === 2) return send(res, 200, JSON.stringify(await summaries()), MIME['.json']);
      if (reading && parts.length === 3 && parts[2] === 'ignored')
        return send(res, 200, JSON.stringify(await ignoredFolders()), MIME['.json']);
      if (method === 'POST' && parts.length <= 3) return handleProjectsApi(req, res, parts[2]);
      return send(res, 405, 'operação não suportada');
    }
    if (parts[0] === 'fonts' && parts.length === 2 && reading) {
      const path = fontFiles.get(parts[1] ?? '');
      return path ? sendFile(res, path, MIME['.woff2'] as string, 'long') : send(res, 404, 'fonte não encontrada');
    }
    const route = (await routes).find((r) => r.prefix === parts[0]);
    if (route) {
      const trusted = isTrustedWrite(req);
      // NEGA POR PADRÃO (F7, regra 12): escrita sem a guarda nunca chega à rota (exceção declarada e revisada)
      if (!reading && !trusted && !route.untrustedWrites?.includes(parts[1] ?? ''))
        return send(res, 403, 'só o editor aberto neste computador pode fazer isso');
      return route.handle(req, res, {
        parts: parts.slice(1),
        url,
        trusted,
        repoRoot,
        playerDist,
        cacheDir: opts.cacheDir ?? null,
        roots,
        projectDir: (root, id) =>
          (root === 'local' || root === 'fixture') && ID_RE.test(id) && existsSync(join(roots[root], id))
            ? join(roots[root], id)
            : null,
        assetDir: (root, id) => assetDirOf(root, id, join(roots[root], id)),
        loadProject,
        send: (status, body, type) => send(res, status, body, type),
        body: (lim) => readBody(req, lim),
        log,
      });
    }
    const [root, id, ...rest] = parts;
    if ((root !== 'local' && root !== 'fixture') || !id || !ID_RE.test(id) || !rest.length) {
      return send(res, 404, 'rota desconhecida');
    }
    const dir = join(roots[root], id);
    if (rest[0] === 'fs') {
      if (!existsSync(dir)) return send(res, 404, 'projeto não encontrado');
      return handleFsRoute(req, res, rest.slice(1).join('/'), url, {
        dir,
        readOnly: root === 'fixture',
        trusted: isTrustedWrite(req),
        inside: (rel) => resolveInside(dir, rel),
        send: (status, body, type) => send(res, status, body, type),
        changed: () => projects.delete(dir),
      });
    }
    if (!reading) return send(res, 405, 'somente leitura');
    const project = await loadProject(dir);
    if (!project) return send(res, 404, 'projeto não encontrado');
    const rel = rest.join('/');
    if (rest[0] === 'image' && rest.length === 2) {
      const key = rest[1] as string;
      if (!ASSET_KEY_RE.test(key)) return send(res, 400, 'chave de imagem inválida');
      const wq = url.searchParams.get('w');
      const w = wq === null ? null : Number(wq);
      if (w !== null && !THUMB_WIDTHS.has(w)) return send(res, 400, 'largura de miniatura inválida');
      return serveImage(res, assetDirOf(root, id, dir), project, key, url.searchParams.get('raw') === '1', w);
    }
    if (rest[0] === 'media' && rest.length === 2) {
      const asset = rest[1] as string;
      const entry = ASSET_ID_RE.test(asset) ? project.assets[asset] : undefined;
      const path = entry ? resolveInside(assetDirOf(root, id, dir), entry.file) : null;
      return path
        ? sendFile(res, path, entry?.mime || 'application/octet-stream', 'long')
        : send(res, 404, 'asset inexistente');
    }
    if (rel === 'fonts.css') return send(res, 200, await fontsCss(project), MIME['.css']);
    if (!isServableJson(rel)) return send(res, 404, 'arquivo não servido');
    const path = resolveInside(dir, rel);
    if (!path || !existsSync(path)) return send(res, 404, 'arquivo não encontrado');
    return sendFile(res, path, MIME['.json'] as string, 'no-store');
  }

  return (req, res, next) => {
    if (!routePrefixOf(req.url)) return next();
    handle(req, res).catch((err: unknown) => {
      log(`erro em ${req.url}: ${(err as Error).message}`);
      if (!res.headersSent) send(res, 500, 'erro interno');
    });
  };
}

/**
 * Caminho sugerido para abrir o editor: o ep3 do SUB importado, se existir; senão a fixture.
 * (O servidor não abre o navegador sozinho: agentes rodam `npm run dev` em segundo plano.)
 */
export function suggestedPath(opts: ProjectServerOptions = {}): string {
  const repoRoot = opts.repoRoot ?? resolve(import.meta.dirname, '..', '..', '..');
  const local = opts.roots?.local ?? join(repoRoot, 'local', 'projects');
  return existsSync(join(local, 'subteste', 'project.json'))
    ? '?project=local/subteste&chapter=ep3'
    : '?project=fixture/minimal';
}

/** Plugin do Vite (só servidor de desenvolvimento e `vite preview`; o build não muda). */
export function vnboboEditorServer(opts: ProjectServerOptions = {}): Plugin {
  let middleware: Middleware | null = null;
  const mw = (): Middleware => (middleware ??= createProjectMiddleware(opts));
  return {
    name: 'vnbobo-editor-server',
    configureServer(server) {
      server.middlewares.use(mw());
      server.httpServer?.once('listening', () => {
        setTimeout(() => {
          const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5175/';
          server.config.logger.info(`  ➜  VNbobo (abra no Edge): ${base}${suggestedPath(opts)}`);
        }, 100);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use(mw());
    },
  };
}
