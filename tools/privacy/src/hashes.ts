/**
 * sha256 de arquivos com cache por caminho + tamanho + data de modificação (os assets dos jogos somam ~600 MB; os
 * renders, 1,5 GB). O cache mora em `local/.cache/privacy/hashes.json` (privado: guarda hashes dos assets).
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

interface CacheEntry {
  size: number;
  mtimeMs: number;
  sha256: string;
}

export const sha256Hex = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

export async function sha256File(path: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
  return h.digest('hex');
}

export class HashCache {
  private readonly entries: Record<string, CacheEntry>;
  private dirty = false;
  private readonly file: string | undefined;
  private readonly keyOf: (path: string) => string;

  /**
   * `keyOf` (F8.12): a chave gravada no cache em vez do caminho — as fontes extras usam o HMAC do caminho, para o
   * cache não guardar nomes de arquivo de um projeto externo.
   */
  constructor(file: string | undefined, opts: { keyOf?: (path: string) => string } = {}) {
    this.file = file;
    this.keyOf = opts.keyOf ?? ((p: string): string => p);
    let loaded: Record<string, CacheEntry> = {};
    if (file && existsSync(file)) {
      try {
        loaded = JSON.parse(readFileSync(file, 'utf8')) as Record<string, CacheEntry>;
      } catch {
        loaded = {};
      }
    }
    this.entries = loaded;
  }

  /** sha256 do arquivo (do cache se tamanho e data não mudaram). */
  async hash(path: string): Promise<string> {
    const st = statSync(path);
    const key = this.keyOf(path);
    const hit = this.entries[key];
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.sha256;
    const sha256 = await sha256File(path);
    this.entries[key] = { size: st.size, mtimeMs: st.mtimeMs, sha256 };
    this.dirty = true;
    return sha256;
  }

  /** Muitos arquivos, com paralelismo limitado. */
  async hashAll(paths: readonly string[], parallel = 8): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.max(1, Math.min(parallel, paths.length)) }, async () => {
        while (next < paths.length) {
          const p = paths[next++] as string;
          out.set(p, await this.hash(p));
        }
      }),
    );
    return out;
  }

  save(): void {
    if (!this.file || !this.dirty) return;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(this.entries));
    this.dirty = false;
  }
}
