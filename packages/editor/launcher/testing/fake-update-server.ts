/**
 * SERVIDOR DE ATUALIZAÇÃO FALSO (F7, U1 — docs/F7_DESENHO.md §17): estático sobre a pasta das versões geradas
 * por `createRelease` (com chaves EFÊMERAS), em `127.0.0.1`, porta livre. Registra cada pedido (caminho, bytes,
 * cabeçalhos — os testes conferem que nada além do `User-Agent` vai) e simula o que dá errado no caminho:
 * redirecionamento (como o download das Releases do GitHub), erro HTTP, bytes adulterados, conexão que trava, e
 * um endereço fora do ar (`deadUrl`). Nada de rede de verdade.
 */
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve, sep } from 'node:path';

export interface FakeRequest {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly bytes: number;
  readonly headers: IncomingHttpHeaders;
}

export interface FakeUpdateServer {
  /** `http://127.0.0.1:<porta>/` */
  readonly url: string;
  readonly requests: FakeRequest[];
  /** Bytes servidos (com 200) nos caminhos que começam por `prefix`. */
  bytesServed(prefix?: string): number;
  /** Responde `status` (sem corpo) para o caminho. */
  fail(path: string, status: number): void;
  /** Troca os bytes servidos para o caminho. */
  tamper(path: string, fn: (bytes: Uint8Array) => Uint8Array): void;
  /** Manda os cabeçalhos e trava (nenhum byte do corpo). */
  stall(path: string): void;
  /** Volta ao normal. */
  reset(): void;
  close(): Promise<void>;
}

export interface FakeUpdateServerOptions {
  /** Pasta servida (a `out` do `createRelease`). */
  readonly root: string;
  /** Pedidos em `/r/<caminho>` respondem 302 → `/<caminho>` (padrão: ligado). */
  readonly redirects?: boolean;
}

export async function fakeUpdateServer(opts: FakeUpdateServerOptions): Promise<FakeUpdateServer> {
  const root = resolve(opts.root);
  const requests: FakeRequest[] = [];
  const fails = new Map<string, number>();
  const tampers = new Map<string, (b: Uint8Array) => Uint8Array>();
  const stalls = new Set<string>();
  const stalled = new Set<import('node:http').ServerResponse>();
  const server: Server = createServer((req, res) => {
    const method = req.method ?? 'GET';
    let path: string;
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    } catch {
      path = '/';
    }
    const done = (status: number, body?: Uint8Array, headers: Record<string, string> = {}): void => {
      requests.push({
        method,
        path,
        status,
        bytes: status === 200 ? (body?.byteLength ?? 0) : 0,
        headers: req.headers,
      });
      res.writeHead(status, { 'content-type': 'application/octet-stream', ...headers });
      res.end(body ?? undefined);
    };
    if (method !== 'GET') return done(405);
    if (opts.redirects !== false && path.startsWith('/r/')) return done(302, undefined, { location: path.slice(2) });
    const forced = fails.get(path);
    if (forced) return done(forced);
    const file = resolve(root, `.${path}`);
    if (!(file === root || file.startsWith(root + sep)) || !existsSync(file) || !statSync(file).isFile())
      return done(404);
    if (stalls.has(path)) {
      requests.push({ method, path, status: 200, bytes: 0, headers: req.headers });
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(statSync(file).size) });
      res.flushHeaders();
      stalled.add(res);
      return;
    }
    // lido sem segurar o laço (o servidor falso pode rodar no mesmo processo que o atualizador medido)
    void readFile(file).then(
      (data) => {
        let bytes: Uint8Array = new Uint8Array(data);
        const t = tampers.get(path);
        if (t) bytes = t(bytes);
        done(200, bytes, { 'content-length': String(bytes.byteLength) });
      },
      () => done(404),
    );
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/`,
    requests,
    bytesServed: (prefix = '/') =>
      requests.filter((r) => r.status === 200 && r.path.startsWith(prefix)).reduce((s, r) => s + r.bytes, 0),
    fail: (p, s) => void fails.set(p, s),
    tamper: (p, fn) => void tampers.set(p, fn),
    stall: (p) => void stalls.add(p),
    reset: () => {
      fails.clear();
      tampers.clear();
      stalls.clear();
    },
    close: () =>
      new Promise<void>((ok) => {
        for (const r of stalled) r.destroy();
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}

/** Um endereço `127.0.0.1` que recusa conexão (a porta foi aberta e fechada): "principal fora do ar". */
export async function deadUrl(): Promise<string> {
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', () => ok()));
  const port = (s.address() as AddressInfo).port;
  await new Promise<void>((ok) => s.close(() => ok()));
  return `http://127.0.0.1:${port}/`;
}

/** Caminho de um arquivo servido (para `fail`/`tamper`/`stall`): `/<versão>/<arquivo>`. */
export function servedPath(...segments: string[]): string {
  return `/${segments.join('/')}`;
}

/** Junta a base do servidor e um caminho relativo. */
export function urlOf(base: string, ...segments: string[]): string {
  return `${base}${join(...segments)
    .split(sep)
    .join('/')}`;
}
