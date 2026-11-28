/**
 * Servidores HTTP da CLI (Node, dono: T11 CLI):
 * - `serveStatic(pasta)`: servidor estático GENÉRICO (como GitHub Pages/Vercel), opcionalmente
 *   montado num subcaminho (`base: '/subteste/'`, igual a um site de projeto do GitHub Pages) —
 *   para conferir um `local/dist/<id>` e para a ferramenta de fidelidade (`--build`).
 * - `sendFile`: envio de arquivo com `Range` (áudio/vídeo no Chrome do Android pedem faixas),
 *   `HEAD`, tipo MIME e cabeçalho de cache. Usado também pela prévia (`server-preview.ts`).
 * Nada aqui serve fora da pasta pedida (`..`, caminho absoluto e barra invertida são recusados).
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { CLI_CONFIG } from './config.ts';

export const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

export function mimeOf(path: string): string {
  return MIME_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Envia um arquivo: `GET`/`HEAD`, faixa única (`Range: bytes=a-b`, `bytes=a-`, `bytes=-n`) com 206,
 * 416 para faixa impossível. Devolve false se o arquivo não existe (quem chamou responde 404).
 */
export async function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  absPath: string,
  opts: { mime?: string; cache?: string } = {},
): Promise<boolean> {
  let size: number;
  try {
    const st = await stat(absPath);
    if (!st.isFile()) return false;
    size = st.size;
  } catch {
    return false;
  }
  const headers: Record<string, string | number> = {
    'Content-Type': opts.mime ?? mimeOf(absPath),
    'Accept-Ranges': 'bytes',
    'Cache-Control': opts.cache ?? 'no-cache',
  };
  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = req.headers.range;
  if (range && size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (m && (m[1] || m[2])) {
      if (m[1]) {
        start = Number(m[1]);
        end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      } else {
        start = Math.max(0, size - Number(m[2]));
      }
      if (start > end || start >= size) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        res.end();
        return true;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
  }
  headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || size === 0) {
    res.end();
    return true;
  }
  await new Promise<void>((done) => {
    const stream = createReadStream(absPath, { start, end });
    stream.on('error', () => {
      res.destroy();
      done();
    });
    stream.on('end', done);
    res.on('close', () => {
      stream.destroy();
      done();
    });
    stream.pipe(res);
  });
  return true;
}

/**
 * Caminho de URL (já sem a base) → arquivo dentro de `root`, ou `null` se tentar sair dela
 * (`..`, caminho absoluto, barra invertida, byte nulo).
 */
export function resolveInside(root: string, urlPath: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (p.includes('\0') || p.includes('\\')) return null;
  const parts = p.split('/').filter((s) => s !== '' && s !== '.');
  if (parts.some((s) => s === '..' || /^[A-Za-z]:$/.test(s))) return null;
  const abs = resolve(root, ...parts);
  const rel = relative(root, abs);
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  return abs;
}

export interface RunningServer {
  /** URL local (com a base), ex. `http://127.0.0.1:4173/subteste/`. */
  url: string;
  port: number;
  /** URLs na rede local (com `--host`): para abrir no celular. */
  lanUrls: string[];
  close(): Promise<void>;
}

/** Endereços IPv4 da rede local (para o celular). */
export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces()))
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

export interface StaticServerOptions {
  /** Porta (0 = qualquer livre). Padrão `CLI_CONFIG.staticPort`. */
  port?: number;
  /** `127.0.0.1` (padrão) ou `0.0.0.0` para a rede local. */
  host?: string;
  /** Subcaminho onde o site fica montado (padrão `/`), ex. `/subteste/` como no GitHub Pages. */
  base?: string;
  /** Registro de pedidos (método, caminho, status). */
  onRequest?: (line: string) => void;
}

/** Cabeçalho de cache "como em produção": nomes com hash = imutáveis; o resto revalida. */
function cacheFor(rel: string): string {
  if (/^(?:assets|game\/media)\//.test(rel)) return CLI_CONFIG.immutableCache;
  return 'no-cache';
}

/** Servidor estático genérico (sem fallback de SPA: caminho inexistente = 404, como o Pages). */
export async function serveStatic(root: string, opts: StaticServerOptions = {}): Promise<RunningServer> {
  const dir = resolve(root);
  let base = opts.base ?? '/';
  if (!base.startsWith('/')) base = `/${base}`;
  if (!base.endsWith('/')) base = `${base}/`;
  const host = opts.host ?? '127.0.0.1';
  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://x');
      let status = 200;
      try {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          status = 405;
          res.writeHead(405, { Allow: 'GET, HEAD' }).end();
          return;
        }
        if (url.pathname === base.slice(0, -1)) {
          status = 301;
          res.writeHead(301, { Location: base + url.search }).end();
          return;
        }
        if (!url.pathname.startsWith(base)) {
          status = 404;
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404');
          return;
        }
        let rel = url.pathname.slice(base.length);
        if (rel === '' || rel.endsWith('/')) rel += 'index.html';
        const abs = resolveInside(dir, rel);
        if (!abs) {
          status = 403;
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }).end('403');
          return;
        }
        const relPosix = relative(dir, abs).split('\\').join('/');
        if (await sendFile(req, res, abs, { cache: cacheFor(relPosix) })) {
          status = res.statusCode;
          return;
        }
        // pasta sem barra final → redireciona para a pasta (como os hosts estáticos)
        if (await sendFile(req, res, join(abs, 'index.html'), { mime: MIME_TYPES['.html'] ?? 'text/html' })) {
          status = res.statusCode;
          return;
        }
        status = 404;
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404');
      } catch (e) {
        status = 500;
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(String((e as Error).message));
      } finally {
        opts.onRequest?.(`${req.method} ${url.pathname} ${status}`);
      }
    })();
  });
  await new Promise<void>((ok, fail) => {
    server.once('error', fail);
    server.listen(opts.port ?? CLI_CONFIG.staticPort, host, () => ok());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : (opts.port ?? 0);
  const shown = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  return {
    url: `http://${shown}:${port}${base}`,
    port,
    lanUrls: host === '0.0.0.0' || host === '::' ? lanAddresses().map((a) => `http://${a}:${port}${base}`) : [],
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}
