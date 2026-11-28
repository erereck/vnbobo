/**
 * O site construído no disco (Node): listar os arquivos (sem `.git`/`.vercel`, sem seguir atalhos), ler, e calcular o
 * hash QUE CADA ALVO USA (F7_DESENHO §4–§7): SHA-1 de `blob <n>\0<bytes>` (GitHub), os 32 primeiros hex do SHA-256 de
 * `base64(conteúdo) + extensão` (Cloudflare — o exemplo oficial do envio de estáticos), SHA-1 dos bytes (Vercel) e
 * SHA-256 nos pacotes locais.
 *
 * D1 (marco 1, 17/10/2026).
 */
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { BUILD_MANIFEST_FILE, RETAINED_FILE } from './config.ts';
import { byPath, citedPaths, NEVER_PUBLISHED_DIRS, parseBuildManifest, retainedPaths } from './rules.ts';
import type { HashedFile, SiteFile, TargetKind } from './types.ts';

export const sha1Hex = (data: Uint8Array | string): string => createHash('sha1').update(data).digest('hex');
export const sha256Hex = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');

/** SHA-1 de um blob do git (`blob <n>\0<bytes>`). */
export function gitBlobSha(bytes: Uint8Array): string {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

/** Hash do Cloudflare (Workers com estáticos): 32 hex do SHA-256 de `base64(conteúdo) + extensão sem o ponto`. */
export function cloudflareAssetHash(bytes: Uint8Array, path: string): string {
  const ext = extname(path).slice(1);
  return createHash('sha256')
    .update(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64') + ext)
    .digest('hex')
    .slice(0, 32);
}

/** O hash que o alvo usa para `bytes` (em `path`). */
export function targetHash(kind: TargetKind, bytes: Uint8Array, path: string): string {
  switch (kind) {
    case 'github-pages':
      return gitBlobSha(bytes);
    case 'cloudflare-workers':
      return cloudflareAssetHash(bytes, path);
    case 'vercel':
      return sha1Hex(bytes);
    case 'itch-zip':
    case 'zip':
      return sha256Hex(bytes);
  }
}

/** Arquivos do site (caminho com `/`, tamanho), em ordem; pula `.git`/`.vercel` e atalhos (nunca segue link). */
export function listSiteFiles(dir: string): SiteFile[] {
  const out: SiteFile[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (!rel && (NEVER_PUBLISHED_DIRS as readonly string[]).includes(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const p = join(abs, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) out.push({ path: r, size: lstatSync(p).size });
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return out.sort(byPath);
}

/** Caminho absoluto de um arquivo do site. */
export const sitePath = (dir: string, path: string): string => join(dir, ...path.split('/'));

/** Lê um arquivo do site. */
export async function readSiteFile(dir: string, path: string): Promise<Uint8Array> {
  // leitura SÍNCRONA de propósito: ~0,3 ms por arquivo × ~2 ms da assíncrona (SUB: 0,3 s × 2,0 s para 962)
  const b = readFileSync(sitePath(dir, path));
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
}

/**
 * Hash de cada arquivo para o alvo (lendo do disco, em ordem). `onFile` recebe os bytes já lidos (o GitHub estima o
 * tamanho comprimido do texto na mesma passada).
 */
export async function hashFiles(
  dir: string,
  files: readonly SiteFile[],
  kind: TargetKind,
  onFile?: (file: HashedFile, bytes: Uint8Array) => void,
): Promise<HashedFile[]> {
  const out: HashedFile[] = [];
  for (const f of files) {
    const bytes = await readSiteFile(dir, f.path);
    const h: HashedFile = { path: f.path, size: bytes.length, hash: targetHash(kind, bytes, f.path) };
    onFile?.(h, bytes);
    out.push(h);
  }
  return out;
}

/** Digest da lista (caminho + hash de cada arquivo, em ordem): amarra o `planId` ao site (§3). */
export function filesDigest(files: readonly HashedFile[]): string {
  const h = createHash('sha256');
  for (const f of [...files].sort(byPath)) h.update(`${f.path}\0${f.size}\0${f.hash}\n`);
  return h.digest('hex');
}

/** O `build.json` do site no disco (bytes) — `null` se não houver. */
export function readLocalBuildJson(dir: string): Uint8Array | null {
  const p = sitePath(dir, BUILD_MANIFEST_FILE);
  if (!existsSync(p)) return null;
  const b = readFileSync(p);
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
}

/** O que o `build.json` local cita e o que o `retained.json` lista (caminhos do site). */
export function localCitations(dir: string): { readonly current: Set<string> | null; readonly retained: Set<string> } {
  const bj = readLocalBuildJson(dir);
  const manifest = bj ? parseBuildManifest(Buffer.from(bj).toString('utf8')) : null;
  const rp = sitePath(dir, RETAINED_FILE);
  return {
    current: manifest ? citedPaths(manifest) : null,
    retained: retainedPaths(existsSync(rp) ? readFileSync(rp, 'utf8') : null),
  };
}

/** Caminhos citados por um `build.json` em bytes (`null` = não é um manifesto do VNbobo). */
export function citedByBuildJson(bytes: Uint8Array | null | undefined): Set<string> | null {
  if (!bytes) return null;
  const m = parseBuildManifest(Buffer.from(bytes).toString('utf8'));
  return m ? citedPaths(m) : null;
}

/** Já comprimidos: vão sem recompressão (zip) ou com zlib nível 1 (pack do git) — deflate não ganha nada. */
export const COMPRESSED_EXTENSIONS: ReadonlySet<string> = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.opus',
  '.mp4',
  '.webm',
  '.woff2',
  '.woff',
  '.zip',
]);

/** Depois da F8 (PE43): pacote de mídia do itch.io — a concatenação crua de imagens já comprimidas. */
const MEDIA_PACK_PATH_RE = /^game\/media\/packs\/[^/]+\.bin$/;

export const isCompressedPath = (path: string): boolean =>
  COMPRESSED_EXTENSIONS.has(extname(path).toLowerCase()) || MEDIA_PACK_PATH_RE.test(path);

/** Tipo MIME pela extensão (multipart do Cloudflare; o resto não precisa). */
export function mimeOf(path: string): string {
  const ext = extname(path).toLowerCase();
  const m: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.opus': 'audio/ogg',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
  };
  return m[ext] ?? 'application/octet-stream';
}
