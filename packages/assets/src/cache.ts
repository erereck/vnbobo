/**
 * Cache em disco das conversões: chave = SHA-256 (bytes de entrada + parâmetros + versão do
 * pipeline). Cada entrada são dois arquivos em `<cacheDir>/<2 hex>/`: `<chave>.data` (o
 * arquivo pronto) e `<chave>.json` (metadados; gravado POR ÚLTIMO — só existe se o dado está
 * completo). Gravação atômica (arquivo temporário + rename): builds simultâneos não se
 * atrapalham.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface CacheMeta {
  mime: string;
  /** Extensão do arquivo publicado (sem ponto). */
  ext: string;
  w: number;
  h: number;
  bytes: number;
  /** SHA-256 do arquivo pronto (hex). */
  sha256: string;
  /** Como foi gerado (`webp`, `webp-lossless`, `jpeg-original`, `webp-animated`…). */
  encoder: string;
  frames?: number;
  /** Áudio (W8): duração APRESENTADA (ms; a edit list do MP4 já tira o atraso do codificador). */
  durationMs?: number;
  /** Áudio (W8): canais e taxa da saída. */
  channels?: number;
  sampleRate?: number;
}

export function sha256Hex(...parts: (Uint8Array | string)[]): string {
  const h = createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest('hex');
}

export interface CachePaths {
  data: string;
  meta: string;
}

export function cachePaths(cacheDir: string, key: string): CachePaths {
  const dir = join(cacheDir, key.slice(0, 2));
  return { data: join(dir, `${key}.data`), meta: join(dir, `${key}.json`) };
}

/** Lê uma entrada do cache (`null` se ausente ou incompleta). */
export async function cacheGet(cacheDir: string, key: string): Promise<{ meta: CacheMeta; path: string } | null> {
  const p = cachePaths(cacheDir, key);
  try {
    const meta = JSON.parse(await readFile(p.meta, 'utf8')) as CacheMeta;
    const st = await stat(p.data);
    if (st.size !== meta.bytes) return null;
    return { meta, path: p.data };
  } catch {
    return null;
  }
}

async function atomicWrite(path: string, data: Uint8Array | string): Promise<void> {
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, data);
  try {
    await rename(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true });
    // Outro processo gravou o mesmo arquivo (conteúdo idêntico pela chave): tudo bem.
    try {
      await stat(path);
    } catch {
      throw err;
    }
  }
}

/** Grava uma entrada (dado primeiro, metadados depois). */
export async function cachePut(
  cacheDir: string,
  key: string,
  data: Uint8Array,
  meta: CacheMeta,
): Promise<{ meta: CacheMeta; path: string }> {
  const p = cachePaths(cacheDir, key);
  await mkdir(join(cacheDir, key.slice(0, 2)), { recursive: true });
  await atomicWrite(p.data, data);
  await atomicWrite(p.meta, `${JSON.stringify(meta)}\n`);
  return { meta, path: p.data };
}
