/**
 * Apoio dos testes da IMPORTAÇÃO NO EDITOR (F7, I2): o Worker de importação EM PROCESSO (o mesmo `serveImportWorker`
 * da I1 que o `import.worker.ts` liga ao `self` no navegador — aqui num escopo falso, mensagens numa microtarefa), o
 * `.pptx` SINTÉTICO do gerador da I1 (nada de conteúdo real — CLAUDE.md #3) e um servidor local de projetos com a rota
 * de importação, numa pasta temporária.
 *
 * Dono: I2 (F7).
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveImportWorker } from '../../importer/src/worker-serve.ts';
import type { HostToWorker, WorkerToHost } from '../../importer/src/worker-protocol.ts';
import { generateDataDir, generatePptx, syntheticProfile } from '../../importer/test/gen/pptx.ts';
import { createProjectMiddleware } from '../dev/project-server.ts';
import { createImportRoute, type ImportRouteDeps } from '../dev/import-route.ts';
import type { WorkerLike } from '../src/import/host.ts';

export { generateDataDir, generatePptx, syntheticProfile };

/** Worker de importação no PRÓPRIO processo (escopo falso): a conversão de verdade, sem `Worker`. */
export function inProcessWorker(opts: { onPost?: (m: HostToWorker) => void } = {}): WorkerLike & {
  terminated: boolean;
} {
  const listeners: ((e: MessageEvent<WorkerToHost>) => void)[] = [];
  let toWorker: ((ev: { data: unknown }) => void) | undefined;
  const w = {
    terminated: false,
    postMessage(msg: HostToWorker) {
      opts.onPost?.(msg);
      if (w.terminated) return;
      queueMicrotask(() => toWorker?.({ data: msg }));
    },
    addEventListener(type: string, fn: unknown) {
      if (type === 'message') listeners.push(fn as (e: MessageEvent<WorkerToHost>) => void);
    },
    terminate() {
      w.terminated = true;
    },
  };
  serveImportWorker({
    postMessage: (m) =>
      queueMicrotask(() => {
        if (w.terminated) return;
        for (const fn of listeners) fn({ data: m } as MessageEvent<WorkerToHost>);
      }),
    addEventListener: (_t, l) => void (toWorker = l),
  });
  return w as WorkerLike & { terminated: boolean };
}

/** Os arquivos de uma pasta (relativos, com `/`) → SHA-256: "a pasta é a mesma de antes". */
export function fingerprintDir(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (abs: string, prefix: string): void => {
    let entries;
    try {
      entries = readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(abs, e.name), rel);
      else
        out[rel] = createHash('sha256')
          .update(readFileSync(join(abs, e.name)))
          .digest('hex');
    }
  };
  walk(dir, '');
  return out;
}

export const sha256File = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
export const mtimeOf = (p: string): number => statSync(p).mtimeMs;

export interface ImportServer {
  base: string;
  /** `fetch` relativo à base (o que o editor faz na página). */
  fetcher: typeof fetch;
  /** Pedidos feitos (método + caminho). */
  requests: string[];
  root: string;
  repoRoot: string;
  close(): Promise<void>;
}

/** Prazo do `close()` para as conexões ainda ocupadas (corpo de resposta sem ler) antes de fechá-las à força. */
export const CLOSE_GRACE_MS = 2_000;

/** Servidor local de projetos (pasta temporária) com SÓ a rota de importação. */
export async function startImportServer(
  deps: ImportRouteDeps = {},
  opts: { root?: string; log?: (m: string) => void } = {},
): Promise<ImportServer> {
  const repoRoot = mkdtempSync(join(tmpdir(), 'vnbobo-i2-repo-'));
  const root = opts.root ?? join(repoRoot, 'projects');
  const mw = createProjectMiddleware({
    repoRoot,
    roots: { local: root, fixture: join(repoRoot, 'fixtures') },
    cacheDir: join(repoRoot, 'cache'),
    variants: false,
    noRouteFiles: true,
    routes: [createImportRoute({ catalogPath: null, ...deps })],
    log: opts.log ?? (() => undefined),
  });
  const server: Server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end('fora');
    }),
  );
  // ECONNRESET intermitente sob carga (pedido 8 da L01, W15): uma conexão mantida viva fechava no servidor (5 s ociosa,
  // o padrão do Node) no mesmo instante em que o cliente a reusava. Folga larga aqui; o `nodeFetcher` não reusa nada.
  server.keepAliveTimeout = 60_000;
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const requests: string[] = [];
  const fetcher = ((input: string | URL, init?: RequestInit) => {
    requests.push(`${init?.method ?? 'GET'} ${String(input)}`);
    return fetch(`${base}${String(input)}`, init);
  }) as typeof fetch;
  return {
    base,
    fetcher,
    requests,
    root,
    repoRoot,
    close: async () => {
      // W16 (fechamento; achado da tarefa D no `import-route`): um caso que deixa o corpo de uma resposta sem ler mantém
      // a conexão OCUPADA (não ociosa) e o `close()` esperava o `keepAliveTimeout` acima (60 s, o limite do caso).
      // As ociosas fecham na hora; depois de um prazo curto, TODAS
      const closed = new Promise<void>((done) => server.close(() => done()));
      server.closeIdleConnections();
      const force = setTimeout(() => server.closeAllConnections(), CLOSE_GRACE_MS);
      await closed;
      clearTimeout(force);
      rmSync(repoRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

/** `File` do Node (Blob) com nome — o que o `<input>` dá no navegador. */
export const fileOf = (bytes: Uint8Array, name: string): File => new File([bytes as Uint8Array<ArrayBuffer>], name);

export const NOW_ISO = '2026-10-18T00:00:00.000Z';

/**
 * `fetch` sobre o `node:http` (a base dada): o ambiente happy-dom troca o `fetch` global pelo dele; os testes de app
 * falam com o servidor local DE VERDADE por aqui. Corpo: texto, bytes ou `Blob`. Uma conexão por pedido (`agent:
 * false`, `Connection: close`): o agente global do Node (≥ 19) MANTÉM a conexão viva e a reusava no instante em que o
 * servidor a fechava por ociosidade — o `read ECONNRESET` intermitente do `import-app` sob carga (pedido 8 da L01).
 */
export function nodeFetcher(base: string): typeof fetch {
  return (async (input: string | URL, init?: RequestInit) => {
    const { request } = await import('node:http');
    const url = new URL(String(input), base);
    let body: Buffer | undefined;
    const b = init?.body as unknown;
    if (typeof b === 'string') body = Buffer.from(b, 'utf8');
    else if (b instanceof Uint8Array) body = Buffer.from(b);
    else if (b && typeof (b as Blob).arrayBuffer === 'function') body = Buffer.from(await (b as Blob).arrayBuffer());
    const headers: Record<string, string> = {};
    new Headers(init?.headers ?? {}).forEach((v, k) => (headers[k] = v));
    if (body) headers['content-length'] = String(body.length);
    headers['connection'] = 'close';
    return new Promise<Response>((resolve, reject) => {
      const req = request(url, { method: init?.method ?? 'GET', headers, agent: false }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const h = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (typeof v === 'string') h.set(k, v);
          const status = res.statusCode ?? 500;
          const data = Buffer.concat(chunks);
          resolve(new Response(status === 204 || status === 304 ? null : data, { status, headers: h }));
        });
      });
      req.on('error', reject);
      req.end(body);
    });
  }) as typeof fetch;
}

// ---------------------------------------------------------------------------------------------
// VBA SINTÉTICO (o `.pptm` de mentira): `ppt/vbaProject.bin` montado aqui — CFB pelo `cfb` e o MS-OVBA só com
// literais (válido pela especificação §2.4.1) —, com um módulo de nome e código inventados.
// ---------------------------------------------------------------------------------------------

/** "Compressão" MS-OVBA só com literais (sem CopyToken). */
function ovbaLiteral(data: Uint8Array): Uint8Array {
  const out: number[] = [0x01];
  for (let start = 0; start < data.length || start === 0; start += 4096) {
    const chunk = data.subarray(start, start + 4096);
    const body: number[] = [];
    for (let i = 0; i < chunk.length; i += 8) {
      body.push(0x00);
      for (let k = i; k < Math.min(i + 8, chunk.length); k++) body.push(chunk[k] as number);
    }
    const header = 0xb000 | (body.length + 2 - 3);
    out.push(header & 0xff, header >> 8, ...body);
    if (data.length === 0) break;
  }
  return Uint8Array.from(out);
}

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0) & 0xff);
const le16 = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff];
const le32 = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const record = (id: number, data: number[]): number[] => [...le16(id), ...le32(data.length), ...data];
const utf16le = (s: string): number[] => [...s].flatMap((c) => le16(c.charCodeAt(0)));

/** `vbaProject.bin` com UM módulo padrão (`name`, `code` em ASCII). */
export async function syntheticVbaBin(name: string, code: string): Promise<Uint8Array> {
  const CFB = (await import('cfb')).default;
  const cache = Uint8Array.from([7, 7, 7, 7]); // "cache de desempenho" antes do código
  const dir = ovbaLiteral(
    Uint8Array.from([
      ...record(0x0001, le32(3)),
      ...record(0x0002, le32(0x0416)),
      ...record(0x0014, le32(0x0416)),
      ...record(0x0003, le16(1252)),
      ...record(0x0004, ascii('VBAProject')),
      ...record(0x0005, []),
      ...record(0x0040, []),
      ...record(0x0006, []),
      ...record(0x003d, []),
      ...record(0x0007, le32(0)),
      ...record(0x0008, le32(0)),
      ...le16(0x0009),
      ...le32(4),
      ...le32(1),
      ...le16(2),
      ...record(0x000c, []),
      ...record(0x003c, []),
      ...record(0x000f, le16(1)),
      ...record(0x0013, le16(0xffff)),
      ...record(0x0019, ascii(name)),
      ...record(0x0047, utf16le(name)),
      ...record(0x001a, ascii(name)),
      ...record(0x0032, utf16le(name)),
      ...record(0x001c, []),
      ...record(0x0048, []),
      ...record(0x0031, le32(cache.length)),
      ...record(0x001e, le32(0)),
      ...record(0x002c, le16(0xffff)),
      ...record(0x0021, []),
      ...record(0x002b, []),
      ...le16(0x0010),
      ...le32(0),
    ]),
  );
  const cfb = CFB.utils.cfb_new();
  CFB.utils.cfb_add(cfb, '/VBA/dir', dir);
  const body = ovbaLiteral(Uint8Array.from(ascii(code)));
  const stream = new Uint8Array(cache.length + body.length);
  stream.set(cache);
  stream.set(body, cache.length);
  CFB.utils.cfb_add(cfb, `/VBA/${name}`, stream);
  CFB.utils.cfb_add(
    cfb,
    '/PROJECT',
    Uint8Array.from(
      ascii(`ID="{00000000-0000-0000-0000-000000000000}"\r\nModule=${name}\r\nName="VBAProject"\r\n\r\n`),
    ),
  );
  return new Uint8Array(CFB.write(cfb, { type: 'buffer' }) as Uint8Array);
}

/** O `.pptx` sintético do gerador com um `ppt/vbaProject.bin` sintético dentro (um "`.pptm`" de mentira). */
export async function withVba(pptx: Uint8Array, vbaBin: Uint8Array): Promise<Uint8Array> {
  const { unzipSync, zipSync } = await import('fflate');
  const files = unzipSync(pptx);
  files['ppt/vbaProject.bin'] = vbaBin as Uint8Array<ArrayBuffer>;
  return zipSync(files, { level: 6, mtime: new Date('2026-10-17T00:00:00Z') });
}
