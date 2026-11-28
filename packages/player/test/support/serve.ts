/**
 * Servidor de TESTE do player (T10) — Node puro, sem dependência nova. Serve:
 * - o bundle do player (`playerDir`, saída do `vite build`);
 * - `game/` SINTETIZADO a partir de uma PASTA DE PROJETO (`project.json`, `chapters/`, `assets/`,
 *   `data/`): `build.json` gerado, seções em PEDAÇOS de `chunkSlides` slides (`SectionFile` só com
 *   os slides do pedaço), mídia com `Range` (o Chromium precisa de 206 para buscar posição em
 *   áudio/vídeo), `fonts/fonts.css` com as fontes LIVRES de `@vnbobo/fonts` (nunca Microsoft) e
 *   imagens cruas (`images: 'raw'`) ou as variantes do build (`images: 'variant'`, via
 *   `variantOnDemand` de `@vnbobo/assets`, com o cache em disco do T06).
 *
 * Não é a prévia oficial (`vnbobo preview`, T11): existe para os testes Playwright do player e
 * para jogar um projeto importado de `local/` no Edge com emulação de celular. Só escuta em
 * 127.0.0.1.
 *
 * Latência do PRÓPRIO servidor (não do player): no site publicado as variantes são arquivos
 * prontos; aqui o 1º pedido de variante monta o plano do build (lê e analisa TODAS as seções, ~1 s
 * no SUB, com o laço de eventos parado — até as fontes esperam) e cada variante nova passa pelo
 * sharp. Por isso o plano é montado na SUBIDA (modo `variant`) e `warm(slides)` gera antes as
 * variantes de uma amostra: quem mede tempo do player aquece o servidor primeiro.
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { basename, extname, join, resolve, sep } from 'node:path';
import {
  SECTION_CHUNK_SLIDES,
  collectImageRefs,
  imageVariantKey,
  type BuildManifest,
  type BuiltFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';

export interface ServeOptions {
  /** Pasta do projeto (com `project.json`). */
  projectDir: string;
  /** Saída do `vite build` do player. */
  playerDir: string;
  /** Slides por pedaço de seção (padrão `SECTION_CHUNK_SLIDES`). */
  chunkSlides?: number;
  /** `raw` (padrão): arquivo original; `variant`: variantes do build (sharp, cache em disco). */
  images?: 'raw' | 'variant';
  /** Cache das variantes (padrão `<projectDir>/../../.cache/assets`). */
  cacheDir?: string;
  /** Atraso artificial por resposta (simula a rede do celular). */
  latencyMs?: number;
  port?: number;
}

export interface ServeStats {
  requests: number;
  bytes: number;
  byKind: Record<string, { n: number; bytes: number }>;
  errors: string[];
}

export interface Served {
  url: string;
  stats: ServeStats;
  manifest: BuildManifest;
  /**
   * Gera (ou acha no cache em disco) as variantes de imagem dos slides dados — modo `variant`;
   * no `raw` não faz nada. Devolve quantas variantes conferiu.
   */
  warm(slides: readonly string[]): Promise<number>;
  close(): Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function within(root: string, p: string): boolean {
  const r = resolve(root);
  const q = resolve(p);
  return q === r || q.startsWith(r + sep);
}

/** Sobe o servidor. `port: 0` (padrão) = porta livre. */
export async function serveProject(opts: ServeOptions): Promise<Served> {
  const projectDir = resolve(opts.projectDir);
  const playerDir = resolve(opts.playerDir);
  const project = JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8')) as Project;
  const chunk = Math.max(1, opts.chunkSlides ?? SECTION_CHUNK_SLIDES);
  const mode = opts.images ?? 'raw';
  const stats: ServeStats = { requests: 0, bytes: 0, byKind: {}, errors: [] };
  const sectionCache = new Map<string, Promise<SectionFile>>();
  /** Chaves de variante por slide (modo `variant`; `warm`). */
  const slideVariants = new Map<string, Set<string>>();
  const readSection = (file: string): Promise<SectionFile> => {
    let p = sectionCache.get(file);
    if (!p) {
      p = readFile(join(projectDir, file), 'utf8').then((t) => JSON.parse(t) as SectionFile);
      sectionCache.set(file, p);
    }
    return p;
  };

  // ---- manifesto sintetizado ----
  const images: Record<string, BuiltFile> = {};
  const media: Record<string, BuiltFile> = {};
  for (const [id, a] of Object.entries(project.assets)) {
    const ext = extname(a.file);
    const f: BuiltFile = { file: `media/${id}${ext}`, mime: a.mime, bytes: a.bytes };
    if (a.w !== undefined) f.w = a.w;
    if (a.h !== undefined) f.h = a.h;
    if (a.kind === 'image') images[id] = f;
    else media[id] = f;
  }
  const sections: Record<string, string[]> = {};
  const chunkIndex = new Map<string, { file: string; start: number; end: number; chapter: string; section: string }>();
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const n = Math.max(1, Math.ceil(sec.slides.length / chunk));
      const files: string[] = [];
      for (let k = 0; k < n; k++) {
        const f = `chapters/${ch.id}/${sec.id}.${k}.json`;
        files.push(f);
        chunkIndex.set(f, { file: sec.file, start: k * chunk, end: (k + 1) * chunk, chapter: ch.id, section: sec.id });
      }
      sections[`${ch.id}/${sec.id}`] = files;
    }
  let variantOnDemand:
    | ((
        p: Project,
        key: string,
        o: { projectDir: string; cacheDir: string; gameDir: string },
      ) => Promise<{ path: string; mime: string }>)
    | null = null;
  if (mode === 'variant') {
    const assets = (await import('@vnbobo/assets')) as unknown as {
      variantOnDemand: (
        p: Project,
        key: string,
        o: { projectDir: string; cacheDir: string; gameDir: string },
      ) => Promise<{ path: string; mime: string }>;
    };
    variantOnDemand = assets.variantOnDemand;
    // chaves de TODAS as ImageRef do projeto (com colorOps = variante própria)
    for (const ch of project.chapters)
      for (const sec of ch.sections) {
        const sf = await readSection(sec.file);
        for (const s of sf.slides)
          for (const ref of collectImageRefs(s)) {
            const key = imageVariantKey(ref);
            let keys = slideVariants.get(s.id);
            if (!keys) slideVariants.set(s.id, (keys = new Set()));
            keys.add(key);
            if (images[key]?.file.startsWith('variant/')) continue;
            const a = project.assets[ref.asset];
            const f: BuiltFile = { file: `variant/${key}`, mime: 'image/webp', bytes: a?.bytes ?? 0 };
            if (a?.w !== undefined) f.w = a.w;
            if (a?.h !== undefined) f.h = a.h;
            images[key] = f;
          }
      }
  }
  const variantDir = opts.cacheDir ?? resolve(projectDir, '..', '..', '.cache', 'assets');
  const variant = (key: string): Promise<{ path: string; mime: string }> => {
    if (!variantOnDemand) throw new Error('servidor sem variantes');
    return variantOnDemand(project, key, { projectDir, cacheDir: variantDir, gameDir: variantDir });
  };
  // plano do build montado AGORA (não no 1º pedido de imagem de quem está medindo)
  const firstKey = slideVariants.values().next().value?.values().next().value;
  if (variantOnDemand && firstKey !== undefined) await variant(firstKey).catch(() => undefined);

  const tables: Record<string, string> = {};
  for (const t of project.tables) tables[t.id] = t.file;
  const manifest: BuildManifest = {
    format: 'novelo-build/1',
    projectId: project.id,
    builtAt: new Date().toISOString(),
    engineVersion: '0.0.0-test',
    images,
    media,
    fontsCss: 'fonts/fonts.css',
    sections,
    chunkSlides: chunk,
    tables,
    totalBytes: 0,
  };

  // ---- fontes livres ----
  const fontFiles = new Map<string, string>();
  let fontsCss = '';
  try {
    const fonts = (await import('@vnbobo/fonts')) as unknown as {
      requiredFaces: (
        s: Project['fonts']['substitutions'],
      ) => { family: string; weight: number; style?: 'normal' | 'italic' }[];
    };
    const node = (await import('@vnbobo/fonts/node')) as unknown as {
      locateFontFiles: (f: { family: string; weight: number; style?: 'normal' | 'italic' }) => { path: string }[];
      fontFaceCss: (files: { path: string }[], urlOf: (f: { path: string }) => string) => string;
    };
    const files: { path: string }[] = [];
    for (const face of fonts.requiredFaces(project.fonts.substitutions)) {
      try {
        files.push(...node.locateFontFiles(face));
      } catch {
        // família sem arquivo livre: o navegador usa a de reserva
      }
    }
    for (const f of files) fontFiles.set(basename(f.path), f.path);
    fontsCss = node.fontFaceCss(files, (f) => basename(f.path));
  } catch (e) {
    stats.errors.push(`fontes: ${String(e)}`);
  }

  const count = (kind: string, bytes: number): void => {
    stats.requests++;
    stats.bytes += bytes;
    const k = (stats.byKind[kind] ??= { n: 0, bytes: 0 });
    k.n++;
    k.bytes += bytes;
  };

  const sendBuffer = (res: ServerResponse, status: number, type: string, body: Buffer | string, kind: string): void => {
    const buf = typeof body === 'string' ? Buffer.from(body) : body;
    res.writeHead(status, { 'content-type': type, 'content-length': buf.length, 'cache-control': 'no-cache' });
    res.end(buf);
    count(kind, buf.length);
  };

  const sendFile = (req: IncomingMessage, res: ServerResponse, path: string, type: string, kind: string): void => {
    const size = statSync(path).size;
    const range = req.headers.range;
    const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
    if (m) {
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
      if (start >= size || start > end) {
        res.writeHead(416, { 'content-range': `bytes */${size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'content-type': type,
        'content-length': end - start + 1,
        'content-range': `bytes ${start}-${end}/${size}`,
        'accept-ranges': 'bytes',
        'cache-control': 'max-age=3600',
      });
      createReadStream(path, { start, end }).pipe(res);
      count(kind, end - start + 1);
      return;
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': size,
      'accept-ranges': 'bytes',
      'cache-control': kind === 'player' ? 'no-cache' : 'max-age=3600',
    });
    createReadStream(path).pipe(res);
    count(kind, size);
  };

  const notFound = (res: ServerResponse, what: string): void => {
    stats.errors.push(`404 ${what}`);
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('não encontrado');
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = decodeURIComponent(url.pathname);
    if (opts.latencyMs) await new Promise((r) => setTimeout(r, opts.latencyMs));
    if (path.startsWith('/game/')) {
      const rel = path.slice('/game/'.length);
      if (rel === 'project.json')
        return sendBuffer(res, 200, MIME['.json'] as string, readFileSync(join(projectDir, 'project.json')), 'json');
      if (rel === 'build.json') return sendBuffer(res, 200, MIME['.json'] as string, JSON.stringify(manifest), 'json');
      if (rel === 'fonts/fonts.css') return sendBuffer(res, 200, MIME['.css'] as string, fontsCss, 'font');
      if (rel.startsWith('fonts/')) {
        const p = fontFiles.get(rel.slice('fonts/'.length));
        return p ? sendFile(req, res, p, MIME['.woff2'] as string, 'font') : notFound(res, path);
      }
      const ci = chunkIndex.get(rel);
      if (ci) {
        const sf = await readSection(ci.file);
        const part: SectionFile = {
          format: sf.format,
          chapter: sf.chapter,
          section: sf.section,
          slides: sf.slides.slice(ci.start, ci.end),
        };
        return sendBuffer(res, 200, MIME['.json'] as string, JSON.stringify(part), 'section');
      }
      if (rel.startsWith('media/')) {
        const name = rel.slice('media/'.length);
        const id = name.replace(/\.[^.]+$/, '');
        const a = project.assets[id];
        if (!a) return notFound(res, path);
        const p = join(projectDir, a.file);
        if (!within(projectDir, p) || !existsSync(p)) return notFound(res, path);
        return sendFile(req, res, p, a.mime, a.kind === 'image' ? 'image' : 'media');
      }
      if (rel.startsWith('variant/') && variantOnDemand) {
        const key = rel.slice('variant/'.length);
        try {
          const v = await variant(key);
          return sendFile(req, res, v.path, v.mime, 'image');
        } catch (e) {
          stats.errors.push(`variante ${key}: ${String(e)}`);
          return notFound(res, path);
        }
      }
      const p = join(projectDir, rel);
      if (within(projectDir, p) && existsSync(p) && statSync(p).isFile())
        return sendFile(req, res, p, MIME[extname(p).toLowerCase()] ?? 'application/octet-stream', 'data');
      return notFound(res, path);
    }
    const rel = path === '/' ? 'index.html' : path.slice(1);
    const p = join(playerDir, rel);
    if (within(playerDir, p) && existsSync(p) && statSync(p).isFile())
      return sendFile(req, res, p, MIME[extname(p).toLowerCase()] ?? 'application/octet-stream', 'player');
    return notFound(res, path);
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      stats.errors.push(`500 ${req.url}: ${String(e)}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(opts.port ?? 0, '127.0.0.1', () => r()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}/`,
    stats,
    manifest,
    warm: async (slides) => {
      if (!variantOnDemand) return 0;
      const keys = new Set<string>();
      for (const id of slides) for (const k of slideVariants.get(id) ?? []) keys.add(k);
      for (const k of keys) await variant(k);
      return keys.size;
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections?.();
        server.close(() => r());
      }),
  };
}
