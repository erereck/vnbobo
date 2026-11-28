/**
 * R1 (F7) — apoio do e2e "republicar no meio do jogo": grava o `game/` de cada versão do jogo SINTÉTICO
 * (`runtime/test/dom-f7-version-support.ts`) numa pasta temporária (JSON + PNG gerados + `fonts.css` vazio) e um
 * servidor ESTÁTICO de teste (Node puro, só 127.0.0.1) que serve o bundle do player e o `game/` da versão ATUAL — a
 * troca (`publish`) é o "Publicar" do autor no meio da partida. Conta os pedidos por arquivo e pode atrasar arquivos
 * (rede lenta). Nada real: textos, nomes e imagens sintéticos.
 */
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { SyntheticVersion } from '../../runtime/test/dom-f7-version-support.ts';
import type { PublishedSite } from '../../runtime/test/dom-f7-version-support.ts';

// ---------------------------------------------------------------------------------------------------------------------
// PNG gerado (cor sólida) — sem dependência
// ---------------------------------------------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** PNG RGB `w`×`h` de uma cor sólida. */
export function solidPng(w: number, h: number, rgb: readonly [number, number, number]): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // profundidade
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

/** Cor determinística de um asset (o teste distingue a imagem de A da de B). */
function colorOf(id: string): [number, number, number] {
  const n = parseInt(id.slice(0, 6), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

// ---------------------------------------------------------------------------------------------------------------------
// `game/` de uma versão em disco
// ---------------------------------------------------------------------------------------------------------------------

/** Grava o `game/` publicado de `site` (de `v`) em `<root>/game`. Devolve a pasta `game`. */
export function writeGame(root: string, site: PublishedSite, versions: readonly SyntheticVersion[]): string {
  const game = join(root, 'game');
  for (const [rel, body] of Object.entries(site.json)) {
    const file = join(game, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(body));
  }
  // imagens de todas as versões citadas (a retenção mantém as da anterior)
  mkdirSync(join(game, 'media'), { recursive: true });
  for (const v of versions)
    for (const id of Object.keys(v.project.assets))
      writeFileSync(join(game, 'media', `${id}.png`), solidPng(8, 8, colorOf(id)));
  mkdirSync(join(game, 'fonts'), { recursive: true });
  writeFileSync(join(game, 'fonts', 'fonts.css'), '/* sem fontes (sintético) */\n');
  return game;
}

// ---------------------------------------------------------------------------------------------------------------------
// Servidor estático que troca de versão
// ---------------------------------------------------------------------------------------------------------------------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
};

export interface VersionServer {
  url: string;
  /** Troca o `game/` servido (o "Publicar" do autor). */
  publish(gameDir: string): void;
  /** Pedidos por caminho (`/game/build.json`…), desde o começo ou o último `resetCounts`. */
  count(path: string): number;
  /** Caminhos pedidos, na ordem. */
  readonly log: string[];
  /** Status devolvidos (404 contados). */
  readonly notFound: string[];
  resetCounts(): void;
  /** Atraso (ms) para os caminhos que casarem com o padrão (rede lenta). */
  delay(pattern: RegExp, ms: number): void;
  close(): Promise<void>;
}

function within(root: string, p: string): boolean {
  const r = resolve(root);
  const q = resolve(p);
  return q === r || q.startsWith(r + sep);
}

export async function serveVersions(playerDir: string, firstGameDir: string): Promise<VersionServer> {
  let gameDir = firstGameDir;
  const counts = new Map<string, number>();
  const log: string[] = [];
  const notFound: string[] = [];
  const delays: { re: RegExp; ms: number }[] = [];
  const send = (req: IncomingMessage, res: ServerResponse, file: string): void => {
    const size = statSync(file).size;
    const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
    const range = req.headers.range ? /^bytes=(\d*)-(\d*)$/.exec(req.headers.range) : null;
    if (range && range[1]) {
      const start = Number(range[1]);
      const end = range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
      res.writeHead(206, {
        'content-type': type,
        'content-length': end - start + 1,
        'content-range': `bytes ${start}-${end}/${size}`,
        'accept-ranges': 'bytes',
        'cache-control': 'no-cache',
      });
      createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { 'content-type': type, 'content-length': size, 'cache-control': 'no-cache' });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  };
  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    log.push(path);
    counts.set(path, (counts.get(path) ?? 0) + 1);
    const d = delays.find((x) => x.re.test(path));
    if (d) await new Promise((r) => setTimeout(r, d.ms));
    let file: string;
    if (path.startsWith('/game/')) file = join(gameDir, path.slice('/game/'.length));
    else file = join(playerDir, path === '/' ? 'index.html' : path.slice(1));
    const root = path.startsWith('/game/') ? gameDir : playerDir;
    if (!within(root, file) || !existsSync(file) || !statSync(file).isFile()) {
      notFound.push(path);
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' });
      res.end('não encontrado');
      return;
    }
    send(req, res, file);
  };
  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}/`,
    publish: (dir) => {
      gameDir = dir;
    },
    count: (p) => counts.get(p) ?? 0,
    log,
    notFound,
    resetCounts: () => {
      counts.clear();
      log.length = 0;
      notFound.length = 0;
    },
    delay: (re, ms) => void delays.push({ re, ms }),
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections?.();
        server.close(() => r());
      }),
  };
}

/** Pasta temporária (apagada pelo `dispose`). */
export function tempDir(prefix: string): { dir: string; dispose(): void } {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return {
    dir,
    dispose: () => {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // pasta temporária
      }
    },
  };
}
