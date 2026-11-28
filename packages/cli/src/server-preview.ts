/**
 * Servidor de PRÉVIA (`vnbobo preview`): o player (servidor de desenvolvimento do Vite, com
 * recarga) + `/game/*` lido AO VIVO da pasta do projeto (`local/projects/<id>/`), sem build:
 *
 *   /game/project.json                 o `project.json` do projeto (como no build)
 *   /game/build.json                   `BuildManifest` SINTETIZADO: imagens → `variant/<chave>`,
 *                                      áudio/vídeo → `asset/<AssetId>`, fontes → `fonts/…`
 *   /game/chapters/<cap>/<seção>.<n>.json  pedaços da seção (mesma regra e mesmos nomes do build)
 *   /game/variant/<chave>              variante de imagem sob demanda (`variantOnDemand`, cache
 *                                      compartilhado com o build em `local/.cache/assets`)
 *   /game/asset/<AssetId>              áudio/vídeo brutos (com `Range`)
 *   /game/data/…  /game/fonts/…  /game/scripts/<módulo>.js
 *
 * Os dados publicados passam pelas MESMAS funções do build (`publishReplacer`, pedaços,
 * `project.json` publicado): a prévia mostra o que vai ser publicado. Mudou o projeto (reimportou,
 * editou um JSON)? Recarregue a página: tudo é relido quando a data/tamanho dos arquivos muda.
 * Dono: T11 CLI.
 */
import { existsSync, readFileSync, readdirSync, statSync, type Dirent } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import {
  ENGINE_ACCEPT,
  validateBuildManifest,
  validateProject,
  validateSectionFile,
  type BuildManifest,
  type BuiltFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import {
  ASSET_PIPELINE_DEFAULTS,
  buildFonts,
  outputSize,
  planImages,
  projectFileReader,
  variantOnDemand,
} from '@vnbobo/assets';
import { CLI_CONFIG, CliError, displayPath } from './config.ts';
import { withPlayerCspFirst } from './csp.ts';
import { engineCacheDir, vnboboPaths, projectDir, type VnboboPaths } from './paths.ts';
import { bundleScript, checkScriptModuleIds } from './scripts.ts';
import { withoutUnpublishedAssets } from './unpublishable.ts';
import { lanAddresses, resolveInside, sendFile, type RunningServer } from './server.ts';
import {
  chunkCount,
  chunkFileName,
  headTags,
  injectHead,
  isWithin,
  orderedSectionSlides,
  publishedProject,
  publishReplacer,
} from './commands/build.ts';

type Next = (err?: unknown) => void;
export type GameMiddleware = (req: IncomingMessage, res: ServerResponse, next: Next) => void;

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Pastas que o servidor do Vite pode servir por `/@fs/` (`server.fs.allow`): o player, `packages/`
 * e `node_modules/` do monorepo e o cache do Vite da prévia. O padrão do Vite seria a RAIZ do
 * monorepo inteira — inclusive `local/` (catálogo com os caminhos dos originais, análise,
 * projetos importados), lida por qualquer um na rede com `--host`.
 */
export function previewFsAllow(playerRoot: string, workspaceRoot: string, viteCacheDir: string): string[] {
  return [
    resolve(playerRoot),
    join(workspaceRoot, 'packages'),
    join(workspaceRoot, 'node_modules'),
    resolve(viteCacheDir),
  ];
}

/**
 * Guarda na FRENTE do Vite (defesa em profundidade além do `server.fs.allow`): `/@fs/<caminho>`
 * fora de `allow` → 403 curto (a página 403 do Vite lista os caminhos absolutos da máquina, com o
 * nome do usuário); `/__open-in-editor` só da própria máquina (da rede, abriria arquivos no editor
 * de quem roda a prévia).
 */
export function createFsGuard(allow: readonly string[]): GameMiddleware {
  const dirs = allow.map((d) => resolve(d));
  return (req, res, next) => {
    const raw = req.url ?? '/';
    if (raw.startsWith('/__open-in-editor') && !LOOPBACK.has(req.socket.remoteAddress ?? '')) {
      text(res, 403, '403: só na máquina que roda a prévia');
      return;
    }
    if (!raw.startsWith('/@fs/')) {
      next();
      return;
    }
    let path: string;
    try {
      path = decodeURIComponent(new URL(raw, 'http://x').pathname.slice('/@fs'.length));
    } catch {
      text(res, 400, '400');
      return;
    }
    if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1); // /C:/… (Windows)
    if (path.includes('\0') || !dirs.some((d) => isWithin(path, d))) {
      text(res, 403, '403: fora da prévia (só o player, packages/ e node_modules/ são servidos)');
      return;
    }
    next();
  };
}

interface SectionCacheEntry {
  stamp: string;
  file: SectionFile;
}

interface ProjectState {
  stamp: string;
  project: Project;
  projectJson: string;
  manifest: BuildManifest;
  manifestJson: string;
  /** `chapters/<cap>/<seção>.<n>.json` → onde está. */
  chunks: Map<string, { chapter: string; section: string; k: number; file: string; slides: readonly string[] }>;
  /** `asset/<id>`, `data/…` e `fonts/…` → arquivo no disco. */
  files: Map<string, { path: string; mime?: string }>;
  scripts: Map<string, { id: string; entry: string }>;
  /**
   * W19 (PPTX-03/12): os assets que o build NÃO publica (`kind: 'other'` — EMF, WMV, MIDI…): a prévia tira as
   * referências a eles como a versão publicada (`withoutUnpublishedAssets`) — "a prévia mostra o que vai ser publicado".
   */
  unpublished: ReadonlySet<string>;
}

const statStamp = (path: string): string => {
  try {
    const st = statSync(path);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return 'ausente';
  }
};

/** Carimbo de TODOS os arquivos de `scripts/` (nome, data, tamanho): muda quando qualquer um muda. */
function scriptsStamp(dir: string): string {
  const parts: string[] = [];
  const walk = (d: string, rel: string, depth: number): void => {
    if (depth > 16) return;
    let list: Dirent[];
    try {
      list = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(join(d, e.name), r, depth + 1);
      else if (e.isFile()) parts.push(`${r}:${statStamp(join(d, e.name))}`);
    }
  };
  walk(dir, '', 0);
  return parts.join('|');
}

const json = (res: ServerResponse, status: number, body: string): void => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(body);
};
const text = (res: ServerResponse, status: number, body: string): void => {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(body);
};

/** Semáforo simples (conversões de imagem simultâneas da prévia). */
function limiter(max: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((ok) => queue.push(ok));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}

export interface GameMiddlewareOptions {
  /** Pasta do projeto (`local/projects/<id>`). */
  projectDir: string;
  /** Cache das variantes (padrão: `local/.cache/assets`, o mesmo do build). */
  cacheDir: string;
  /** Pasta de trabalho da prévia (fontes copiadas, scripts empacotados). */
  workDir: string;
  log?: (message: string) => void;
}

/** Middleware `/game/*` (connect/Vite ou `node:http`): chama `next()` para o resto. */
export function createGameMiddleware(opts: GameMiddlewareOptions): GameMiddleware {
  const dir = resolve(opts.projectDir);
  const log = opts.log ?? ((): void => {});
  const gameWork = join(opts.workDir, 'game');
  const sectionCache = new Map<string, SectionCacheEntry>();
  const limit = limiter(ASSET_PIPELINE_DEFAULTS.concurrency);
  let state: ProjectState | null = null;
  let building: Promise<ProjectState> | null = null;
  let buildingStamp = '';
  const scriptCache = new Map<string, { stamp: string; path: string }>();

  const readSection = (file: string): SectionFile => {
    const abs = resolveInside(dir, file);
    if (!abs) throw new CliError(`seção fora do projeto: ${file}`);
    const stamp = statStamp(abs);
    const hit = sectionCache.get(file);
    if (hit && hit.stamp === stamp) return hit.file;
    // F5 (P04): campos do slide vinculado ACEITOS — o plano de imagens resolve e o player resolve os
    // pedaços CRUS servidos aqui (o mesmo que o build publica); um player sem a P01 recusa pela guarda dele.
    // F6 (L04-A): `ENGINE_ACCEPT` — a lógica da F6 também passa (o player decide pela guarda dele)
    const v = validateSectionFile(JSON.parse(readFileSync(abs, 'utf8')), ENGINE_ACCEPT);
    if (!v.ok)
      throw new CliError(
        `${file} inválido`,
        v.errors.slice(0, 10).map((e) => `${e.path}: ${e.message}`),
      );
    sectionCache.set(file, { stamp, file: v.value });
    return v.value;
  };

  const projectStamp = (): string => {
    const parts = [statStamp(join(dir, 'project.json'))];
    if (state)
      for (const c of state.project.chapters) for (const s of c.sections) parts.push(statStamp(join(dir, s.file)));
    return parts.join('|');
  };

  const buildState = async (): Promise<ProjectState> => {
    const projectPath = join(dir, 'project.json');
    if (!existsSync(projectPath)) throw new CliError(`Projeto não encontrado: ${projectPath}`);
    const pv = validateProject(JSON.parse(readFileSync(projectPath, 'utf8')), ENGINE_ACCEPT);
    if (!pv.ok)
      throw new CliError(
        'project.json inválido',
        pv.errors.slice(0, 20).map((e) => `${e.path}: ${e.message}`),
      );
    const project = pv.value;
    const sections = project.chapters.flatMap((c) => c.sections.map((s) => readSection(s.file)));
    const stampParts = [
      statStamp(projectPath),
      ...project.chapters.flatMap((c) => c.sections.map((s) => statStamp(join(dir, s.file)))),
    ];
    // imagens: o MESMO plano do build (chaves e tamanhos; sobre o slide RESOLVIDO — F5)
    const plan = planImages(project, sections, ASSET_PIPELINE_DEFAULTS);
    if (plan.unresolved.length)
      log(
        `prévia: ${plan.unresolved.length} slide(s) com herança que não fecha (o player mostra a mensagem de slide que não carrega): ${plan.unresolved
          .slice(0, 3)
          .map((u) => u.slide)
          .join(', ')}${plan.unresolved.length > 3 ? ', …' : ''}`,
      );
    const images: Record<string, BuiltFile> = {};
    for (const r of plan.requests) {
      const e = project.assets[r.asset];
      const natural = { w: e?.w ?? r.maxPx.w, h: e?.h ?? r.maxPx.h };
      const size = outputSize(natural, r.maxPx, ASSET_PIPELINE_DEFAULTS) ?? natural;
      images[r.key] = { file: `variant/${r.key}`, mime: 'image/webp', bytes: 0, w: size.w, h: size.h };
    }
    const files = new Map<string, { path: string; mime?: string }>();
    const media: Record<string, BuiltFile> = {};
    for (const [id, e] of Object.entries(project.assets)) {
      if (e.kind !== 'audio' && e.kind !== 'video') continue;
      const abs = resolveInside(dir, e.file);
      if (!abs) continue;
      files.set(`asset/${id}`, { path: abs, mime: e.mime });
      media[id] = {
        file: `asset/${id}`,
        mime: e.mime,
        bytes: e.bytes,
        ...(e.w !== undefined ? { w: e.w } : {}),
        ...(e.h !== undefined ? { h: e.h } : {}),
      };
    }
    // fontes livres (cópia dos .woff2 + fonts.css) na pasta de trabalho da prévia
    await mkdir(gameWork, { recursive: true });
    // as famílias citadas no texto das seções também (pedido 3 do BUILD, F8-C)
    const fonts = await buildFonts(project, gameWork, projectFileReader(dir), (m) => log(`prévia: ${m}`), {
      sections,
    });
    for (const f of fonts.files) files.set(f, { path: join(gameWork, f) });
    for (const [id, f] of Object.entries(fonts.media)) {
      media[id] = f;
      files.set(f.file, { path: join(gameWork, f.file) });
    }
    const tables: Record<string, string> = {};
    for (const t of project.tables) {
      const abs = resolveInside(dir, t.file);
      if (!abs) continue;
      tables[t.id] = t.file;
      files.set(t.file, { path: abs, mime: 'application/json; charset=utf-8' });
    }
    const scripts: Record<string, string> = {};
    const scriptMods = new Map<string, { id: string; entry: string }>();
    for (const m of project.modules ?? [])
      if (m.entry.startsWith('scripts/')) {
        scripts[m.id] = `scripts/${m.id}.js`;
        scriptMods.set(`scripts/${m.id}.js`, { id: m.id, entry: m.entry });
      }
    const chunks = new Map<
      string,
      { chapter: string; section: string; k: number; file: string; slides: readonly string[] }
    >();
    const sectionMap: Record<string, string[]> = {};
    for (const c of project.chapters)
      for (const s of c.sections) {
        const list: string[] = [];
        for (let k = 0; k < chunkCount(s.slides.length); k++) {
          const name = chunkFileName(c.id, s.id, k);
          list.push(name);
          chunks.set(name, { chapter: c.id, section: s.id, k, file: s.file, slides: s.slides });
        }
        sectionMap[`${c.id}/${s.id}`] = list;
      }
    const manifest: BuildManifest = {
      format: 'novelo-build/1',
      projectId: project.id,
      builtAt: new Date().toISOString(),
      engineVersion: 'preview',
      images,
      media,
      fontsCss: fonts.fontsCss,
      sections: sectionMap,
      chunkSlides: CLI_CONFIG.chunkSlides,
      tables,
      ...(Object.keys(scripts).length ? { scripts } : {}),
      totalBytes: 0,
    };
    const mv = validateBuildManifest(manifest);
    if (!mv.ok)
      throw new CliError(
        'manifesto sintetizado inválido',
        mv.errors.map((e) => `${e.path}: ${e.message}`),
      );
    log(
      `prévia: ${project.id} carregado (${project.chapters.length} capítulo(s), ${Object.keys(images).length} variantes de imagem sob demanda)`,
    );
    const unpublished = new Set(
      Object.entries(project.assets)
        .filter(([, e]) => e.kind === 'other')
        .map(([id]) => id),
    );
    return {
      stamp: stampParts.join('|'),
      project,
      projectJson: JSON.stringify(publishedProject(withoutUnpublishedAssets(project, [], unpublished).project)),
      unpublished,
      manifest,
      manifestJson: JSON.stringify(manifest),
      chunks,
      files,
      scripts: scriptMods,
    };
  };

  /** Estado atual (relido quando `project.json` ou alguma seção muda). */
  const current = async (): Promise<ProjectState> => {
    const stamp = projectStamp();
    if (state && state.stamp === stamp) return state;
    if (building && buildingStamp === stamp) return building;
    buildingStamp = stamp;
    building = buildState().then(
      (s) => {
        state = s;
        building = null;
        return s;
      },
      (e: unknown) => {
        building = null;
        throw e;
      },
    );
    return building;
  };

  const handle = async (req: IncomingMessage, res: ServerResponse, rel: string): Promise<void> => {
    const st = await current();
    if (rel === 'project.json') return json(res, 200, st.projectJson);
    if (rel === 'build.json') return json(res, 200, st.manifestJson);
    const chunk = st.chunks.get(rel);
    if (chunk) {
      const file = readSection(chunk.file);
      const slides = orderedSectionSlides(chunk.slides, file, `${chunk.chapter}/${chunk.section}`);
      const n = CLI_CONFIG.chunkSlides;
      const doc: SectionFile = {
        format: file.format,
        chapter: chunk.chapter,
        section: chunk.section,
        slides: slides.slice(chunk.k * n, (chunk.k + 1) * n),
      };
      const pub = withoutUnpublishedAssets(st.project, [doc], st.unpublished).sections[0] ?? doc;
      return json(res, 200, JSON.stringify(pub, publishReplacer));
    }
    if (rel.startsWith('variant/')) {
      const key = decodeURIComponent(rel.slice('variant/'.length));
      if (!(key in st.manifest.images) && st.project.assets[key]?.kind !== 'image')
        return text(res, 404, `variante desconhecida: ${key}`);
      const v = await limit(() =>
        variantOnDemand(st.project, key, { projectDir: dir, gameDir: gameWork, cacheDir: opts.cacheDir }),
      );
      if (!(await sendFile(req, res, v.path, { mime: v.mime, cache: 'no-cache' })))
        text(res, 404, 'variante sem arquivo');
      return;
    }
    const script = st.scripts.get(rel);
    if (script) {
      // L04-A: o empacotador SEGURO (`scripts.ts` — nada do projeto roda no Node, nada de fora de scripts/ entra);
      // reempacota quando QUALQUER arquivo de scripts/ muda (um import relativo também conta)
      const stamp = scriptsStamp(join(dir, 'scripts'));
      let hit = scriptCache.get(rel);
      if (!hit || hit.stamp !== stamp) {
        checkScriptModuleIds([...st.scripts.values()]); // IDs que só diferem na caixa = o mesmo arquivo (como o build)
        const r = await bundleScript(dir, script, join(gameWork, 'scripts'));
        for (const w of r.warnings) log(`prévia: ${w}`);
        hit = { stamp, path: r.file };
        scriptCache.set(rel, hit);
      }
      await sendFile(req, res, hit.path, { mime: 'text/javascript; charset=utf-8' });
      return;
    }
    const f = st.files.get(rel);
    if (f && (await sendFile(req, res, f.path, f.mime ? { mime: f.mime } : {}))) return;
    text(res, 404, `não encontrado: /game/${rel}`);
  };

  return (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!url.pathname.startsWith('/game/')) {
      next();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      text(res, 405, 'só GET/HEAD');
      return;
    }
    const rel = url.pathname.slice('/game/'.length);
    handle(req, res, rel).catch((e: unknown) => {
      const msg =
        e instanceof CliError
          ? `${e.message}${e.issues.length ? `\n${e.issues.join('\n')}` : ''}`
          : String((e as Error).message ?? e);
      log(`prévia: erro em /game/${rel}: ${msg.split('\n')[0]}`);
      if (!res.headersSent) text(res, 500, msg);
      else res.end();
    });
  };
}

export interface PreviewOptions {
  paths?: VnboboPaths;
  port?: number;
  /** `true` = todas as interfaces (celular na mesma rede). */
  host?: boolean | string;
  /**
   * Player: `vite` (padrão: servidor de desenvolvimento com recarga, raiz `playerRoot`),
   * `{ static: pasta }` (player já construído, sem Vite) ou `none` (só `/game/*`).
   */
  player?: 'vite' | { static: string } | 'none';
  /** Raiz do player para o Vite (padrão `packages/player` do repositório). */
  playerRoot?: string;
  cacheDir?: string;
  log?: (message: string) => void;
}

export interface PreviewServer extends RunningServer {
  /** Pasta do projeto servida em `/game/`. */
  projectDir: string;
  /** Com o Vite: o `server.fs.allow` efetivo (o que `/@fs/` pode servir). */
  fsAllow?: readonly string[];
}

/** Sobe a prévia de um projeto. */
export async function startPreviewServer(id: string, opts: PreviewOptions = {}): Promise<PreviewServer> {
  const paths = opts.paths ?? vnboboPaths();
  const dir = projectDir(id, paths);
  if (!existsSync(join(dir, 'project.json')))
    throw new CliError(`Projeto não encontrado: ${displayPath(dir, paths.root)} (rode "vnbobo import ${id}")`);
  const log = opts.log ?? ((): void => {});
  const middleware = createGameMiddleware({
    projectDir: dir,
    cacheDir: opts.cacheDir ?? join(paths.cache, 'assets'),
    workDir: join(paths.cache, 'preview', id),
    log,
  });
  const listenHost = opts.host === true ? '0.0.0.0' : typeof opts.host === 'string' ? opts.host : '127.0.0.1';
  const port = opts.port ?? CLI_CONFIG.previewPort;
  const player = opts.player ?? 'vite';

  if (player === 'vite') {
    const vite = await import('vite');
    const root = resolve(opts.playerRoot ?? join(paths.root, 'packages', 'player'));
    // F8.01: o cache do Vite é da ENGINE (o mesmo player para todo projeto): fica em local/.cache também com --dir
    const viteCache = join(engineCacheDir(paths), 'vite-preview');
    const allow = previewFsAllow(root, vite.searchForWorkspaceRoot(root), viteCache);
    const guard = createFsGuard(allow);
    const server = await vite.createServer({
      root,
      configFile: join(root, 'vite.config.ts'),
      // caches do Vite em local/.cache (nada escrito na pasta do player, que é de outro dono)
      configLoader: 'runner',
      cacheDir: viteCache,
      clearScreen: false,
      logLevel: 'warn',
      // NUNCA a raiz do monorepo (padrão do Vite): `local/` é privado (CLAUDE.md #2, DIRECAO #27)
      server: { port, host: listenHost, strictPort: false, fs: { strict: true, allow } },
      plugins: [
        {
          name: 'vnbobo-preview-game',
          configureServer(s) {
            s.middlewares.use(guard);
            s.middlewares.use(middleware);
          },
          // Mesmo <head> do build (título, descrição, Open Graph sem imagem) e a MESMA CSP do site (L04-A): o que
          // vai ser publicado — um script com `eval` falha aqui como falharia no ar. L04-B: a meta vai PRIMEIRO no
          // <head> (`withPlayerCspFirst`) — este passo roda depois do Vite pôr o cliente dele no começo do <head>, e a
          // meta que o player traz no fonte ficaria depois desse <script>.
          transformIndexHtml(html) {
            try {
              const pv = validateProject(JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')), ENGINE_ACCEPT);
              return withPlayerCspFirst(
                pv.ok ? injectHead(html, pv.value, headTags(pv.value, undefined, undefined), []) : html,
              );
            } catch {
              return withPlayerCspFirst(html);
            }
          },
        },
      ],
    });
    await server.listen();
    const addr = server.httpServer?.address();
    const actual = typeof addr === 'object' && addr ? addr.port : port;
    return {
      url: `http://127.0.0.1:${actual}/`,
      port: actual,
      lanUrls: listenHost === '0.0.0.0' ? lanAddresses().map((a) => `http://${a}:${actual}/`) : [],
      projectDir: dir,
      fsAllow: server.config.server.fs.allow,
      close: () => server.close(),
    };
  }

  // Sem Vite: `/game/*` ao vivo + (opcional) o player construído como arquivos estáticos.
  const staticDir = typeof player === 'object' ? resolve(player.static) : null;
  const server = createServer((req, res) => {
    middleware(req, res, () => {
      if (!staticDir) {
        text(res, 404, 'prévia sem player (só /game/*)');
        return;
      }
      const url = new URL(req.url ?? '/', 'http://x');
      let rel = url.pathname.slice(1);
      if (rel === '' || rel.endsWith('/')) rel += 'index.html';
      const abs = resolveInside(staticDir, rel);
      if (!abs) return text(res, 403, '403');
      void sendFile(req, res, abs).then((ok) => {
        if (!ok) text(res, 404, '404');
      });
    });
  });
  await new Promise<void>((ok, fail) => {
    server.once('error', fail);
    server.listen(port, listenHost, () => ok());
  });
  const addr = server.address();
  const actual = typeof addr === 'object' && addr ? addr.port : port;
  return {
    url: `http://127.0.0.1:${actual}/`,
    port: actual,
    lanUrls: listenHost === '0.0.0.0' ? lanAddresses().map((a) => `http://${a}:${actual}/`) : [],
    projectDir: dir,
    close: async () => {
      await new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      });
    },
  };
}
