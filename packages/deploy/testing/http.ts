/**
 * Servidor HTTP das hospedagens FALSAS (F7_DESENHO §17): só `127.0.0.1`, porta escolhida pelo sistema, registro das
 * chamadas, leitura do corpo e o multipart. `testing/**` pode abrir servidores (o contrato "sem rede" vale para
 * `src/**`). D1 (17/10/2026).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeCall {
  readonly method: string;
  /** Caminho + consulta, sem o host. */
  readonly path: string;
  readonly status: number;
  /** O pedido trazia a credencial certa? */
  readonly authorized: boolean;
}

export interface FakeHost {
  /** `http://127.0.0.1:<porta>` — vai em `TransportOptions.loopbackBase`. */
  readonly url: string;
  readonly calls: readonly FakeCall[];
  close(): Promise<void>;
}

/** Respostas de erro forçadas: rota (`GET /user`, `POST /repos/{o}/{r}/pages`…) → código HTTP. */
export type FakeFailures = Readonly<Record<string, 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503>>;

export interface Exchange {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly method: string;
  /** Caminho sem a consulta, decodificado por segmento. */
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: Buffer;
  /** Marca a chamada como autorizada (para o registro). */
  authorized: boolean;
}

export type Handler = (ex: Exchange) => Promise<void> | void;

export interface StartedServer {
  readonly url: string;
  readonly calls: FakeCall[];
  close(): Promise<void>;
}

/** Sobe um servidor em `127.0.0.1:0` que lê o corpo inteiro e registra cada chamada. */
export async function startFakeServer(handler: Handler): Promise<StartedServer> {
  const calls: FakeCall[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('error', () => undefined);
    req.on('end', () => {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1');
      const ex: Exchange = {
        req,
        res,
        method: req.method ?? 'GET',
        path: u.pathname,
        query: u.searchParams,
        body: Buffer.concat(chunks),
        authorized: false,
      };
      res.on('finish', () =>
        calls.push({ method: ex.method, path: req.url ?? '/', status: res.statusCode, authorized: ex.authorized }),
      );
      Promise.resolve()
        .then(() => handler(ex))
        .catch((e: unknown) => {
          if (!res.headersSent) sendJson(res, 500, { message: `falsa: ${(e as Error).message}` });
          else res.destroy();
        });
    });
  });
  // conexões ociosas ficam abertas enquanto o motorista calcula hashes (o padrão de 5 s derrubaria a reutilizada)
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): void {
  const text = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  res.end(text);
}

export function sendBytes(
  res: ServerResponse,
  status: number,
  body: Uint8Array,
  headers: Readonly<Record<string, string>> = {},
): void {
  res.writeHead(status, { 'content-length': String(body.length), ...headers });
  res.end(Buffer.from(body.buffer, body.byteOffset, body.byteLength));
}

/**
 * Tipo de um arquivo do site pela extensão (o que as hospedagens de verdade mandam). Sem ele o navegador recusa o
 * módulo do player num site "no ar" falso (pedido 4 da D2, W15). Desconhecido = `application/octet-stream`.
 */
export const SITE_CONTENT_TYPES: Readonly<Record<string, string>> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
  map: 'application/json; charset=utf-8',
};

export function siteContentType(path: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? '';
  return SITE_CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

/** O token de um cabeçalho `Authorization` (`Bearer`, `token` ou `Basic x-access-token:…`). */
export function tokenOf(header: string | undefined): string | null {
  if (!header) return null;
  const m = /^(Bearer|token|Basic)\s+(.+)$/i.exec(header.trim());
  if (!m) return null;
  if ((m[1] ?? '').toLowerCase() !== 'basic') return m[2] ?? null;
  const decoded = Buffer.from(m[2] ?? '', 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  return colon >= 0 ? decoded.slice(colon + 1) : null;
}

export interface MultipartPart {
  readonly name: string;
  readonly filename?: string;
  readonly type?: string;
  readonly body: Buffer;
}

/** Lê um corpo `multipart/form-data`. */
export function parseMultipart(contentType: string | undefined, body: Buffer): MultipartPart[] {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType ?? '');
  const boundary = m?.[1] ?? m?.[2];
  if (!boundary) return [];
  const delim = Buffer.from(`--${boundary}`);
  const parts: MultipartPart[] = [];
  let pos = body.indexOf(delim);
  while (pos >= 0) {
    let start = pos + delim.length;
    if (body.subarray(start, start + 2).toString() === '--') break;
    if (body.subarray(start, start + 2).toString() === '\r\n') start += 2;
    const next = body.indexOf(delim, start);
    if (next < 0) break;
    const chunk = body.subarray(start, next - 2);
    const sep = chunk.indexOf('\r\n\r\n');
    const head = chunk.subarray(0, sep).toString('utf8');
    const content = chunk.subarray(sep + 4);
    const name = /name="([^"]*)"/i.exec(head)?.[1] ?? '';
    const filename = /filename="([^"]*)"/i.exec(head)?.[1];
    const type = /content-type:\s*([^\r\n]+)/i.exec(head)?.[1];
    parts.push({
      name,
      ...(filename !== undefined ? { filename } : {}),
      ...(type !== undefined ? { type } : {}),
      body: content,
    });
    pos = next;
  }
  return parts;
}
