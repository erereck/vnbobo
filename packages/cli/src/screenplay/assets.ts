/**
 * Imagens do roteiro → `assets/` do projeto (F8_DESENHO §3.8; ROTEIRO.md §11.1): CÓPIA conferida pelo SHA-256 antes e
 * depois (diferente do catálogo = erro, nada copiado), ou LINK FÍSICO com `--vincular` (mesmo volume; senão cópia, com
 * aviso). O SHA-256 de cada origem fica em cache por tamanho + data no `--cache`: uma regeneração sem mudança na arte não
 * relê as imagens. O gerador NUNCA escreve na origem. Dono: F8.03a.
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import type { Stats } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import type { UsedAsset } from '@vnbobo/screenplay';
import { CliError } from '../config.ts';
import { readable } from './read.ts';

/** SHA-256 de um arquivo (hex minúsculo). */
export function fileSha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** SHA-256 dos bytes UTF-8 de um texto (o que `writeFileSync(caminho, texto)` grava). */
export function textSha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

interface CacheEntry {
  size: number;
  mtimeMs: number;
  sha: string;
}

/**
 * Cache do SHA-256 por tamanho + data de modificação (`<cache>/roteiro/sha256-<pasta>.json`): o das ORIGENS (pasta do
 * roteiro) e o dos arquivos do PROJETO gravado (pasta do projeto). A chave é o caminho RELATIVO à pasta; o arquivo do
 * cache tem o hash da pasta no nome (nunca o caminho em claro).
 */
export class ShaCache {
  readonly file: string | null;
  private readonly root: string;
  private readonly map: Record<string, CacheEntry>;
  /**
   * `stat` de cada arquivo NESTA execução (correção final da F8.03a: a etapa "gravar" de uma regeneração sem mudança
   * fazia ~9 chamadas ao disco por imagem — existe? stat, stat de novo, mkdir… —; agora 1 por arquivo). Quem grava
   * pela cache (`remember`) ou fora dela (`forget`) atualiza.
   */
  private readonly stats = new Map<string, Stats | null>();
  private dirty = false;
  /** Quantos arquivos foram LIDOS para o hash nesta execução (o resto veio do cache). */
  reads = 0;

  constructor(root: string, cacheDir: string | undefined) {
    this.root = root;
    const tag = createHash('sha256').update(resolve(root).toLowerCase()).digest('hex').slice(0, 16);
    this.file = cacheDir ? join(cacheDir, 'roteiro', `sha256-${tag}.json`) : null;
    let map: Record<string, CacheEntry> = {};
    if (this.file && existsSync(this.file))
      try {
        map = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, CacheEntry>;
      } catch {
        map = {};
      }
    this.map = map;
  }

  /** O `stat` do arquivo (uma vez por execução); `null` = não existe. */
  stat(rel: string): Stats | null {
    const memo = this.stats.get(rel);
    if (memo !== undefined) return memo;
    const st = statSync(resolve(this.root, rel), { throwIfNoEntry: false }) ?? null;
    this.stats.set(rel, st);
    return st;
  }

  /** Esquece o `stat` guardado (o arquivo foi gravado/apagado por fora do `remember`). */
  forget(rel: string): void {
    this.stats.delete(rel);
  }

  /** SHA-256 de um arquivo da pasta (pelo cache quando tamanho e data batem). Arquivo que não existe = erro ENOENT. */
  sha(rel: string): { sha: string; size: number; mtimeMs: number } {
    const abs = resolve(this.root, rel);
    const st = this.stat(rel);
    if (!st) throw Object.assign(new Error(`ENOENT: ${rel}`), { code: 'ENOENT' });
    const hit = this.map[rel];
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit;
    this.reads++;
    const e = { size: st.size, mtimeMs: st.mtimeMs, sha: fileSha256(abs) };
    this.map[rel] = e;
    this.dirty = true;
    return e;
  }

  /** Anota o SHA-256 de um arquivo que acabou de ser gravado com bytes conhecidos (sem relê-lo). */
  remember(rel: string, sha: string): void {
    const st = statSync(resolve(this.root, rel));
    this.stats.set(rel, st);
    const hit = this.map[rel];
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs && hit.sha === sha) return;
    this.map[rel] = { size: st.size, mtimeMs: st.mtimeMs, sha };
    this.dirty = true;
  }

  save(): void {
    if (!this.file || !this.dirty) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const sorted = Object.fromEntries(Object.entries(this.map).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
    writeFileSync(this.file, `${JSON.stringify(sorted)}\n`);
    this.dirty = false;
  }
}

export interface PlaceResult {
  copied: number;
  linked: number;
  kept: number;
  /** `assets/<id>.<ext>` → SHA-256 dos que estão VINCULADOS (vão para a marca: `checkLinkedAssets`). */
  linkedFiles: Record<string, string>;
  /** Todos os arquivos de asset gravados/mantidos (`assets/<id>.<ext>`). */
  files: string[];
  warnings: string[];
}

export interface PlaceOptions {
  readonly folder: string;
  /** Raiz do que pode ser lido (`arquivos.raiz`, PE01); padrão: a pasta do roteiro. */
  readonly readRoot?: string;
  readonly projectDir: string;
  readonly link: boolean;
  readonly cache: ShaCache;
  /** SHA-256 dos arquivos já no projeto (tamanho + data): a cópia que já confere não é relida. */
  readonly projectCache?: ShaCache;
}

/** Confere TODAS as origens (existe, dentro da pasta, SHA-256 = catálogo); erro = nada copiado. */
export function checkSources(assets: Readonly<Record<string, UsedAsset>>, opts: PlaceOptions): void {
  const problems: string[] = [];
  for (const alias of Object.keys(assets).sort()) {
    const a = assets[alias] as UsedAsset;
    const rel = a.image.file;
    if (!rel) {
      problems.push(`${alias}: o catálogo não diz o arquivo`);
      continue;
    }
    if (!readable(opts.folder, opts.readRoot ?? opts.folder, rel)) {
      problems.push(
        `${alias}: ${rel} fica fora da pasta do roteiro${opts.readRoot && opts.readRoot !== opts.folder ? ' e da raiz declarada (arquivos.raiz)' : ' (declare arquivos.raiz no roteiro.json para ler de fora)'}`,
      );
      continue;
    }
    if (!opts.cache.stat(rel)) {
      problems.push(`${alias}: ${rel} não existe`);
      continue;
    }
    const got = opts.cache.sha(rel).sha;
    if (got !== a.image.sha256)
      problems.push(
        `${alias}: ${rel} tem SHA-256 ${got.slice(0, 12)}…, o catálogo diz ${(a.image.sha256 ?? '').slice(0, 12)}… (rode --catalogar de novo se a imagem mudou de propósito)`,
      );
  }
  if (problems.length) throw new CliError('imagens que não batem com o catálogo — nada foi copiado', problems);
}

/** Copia/vincula as imagens usadas (depois de `checkSources`). */
export function placeAssets(assets: Readonly<Record<string, UsedAsset>>, opts: PlaceOptions): PlaceResult {
  const out: PlaceResult = { copied: 0, linked: 0, kept: 0, linkedFiles: {}, files: [], warnings: [] };
  const done = new Set<string>();
  const made = new Set<string>();
  for (const alias of Object.keys(assets).sort()) {
    const a = assets[alias] as UsedAsset;
    if (done.has(a.file)) continue;
    done.add(a.file);
    out.files.push(a.file);
    const src = resolve(opts.folder, a.image.file as string);
    const dst = join(opts.projectDir, a.file);
    const want = a.image.sha256 as string;
    if (!made.has(dirname(dst))) {
      mkdirSync(dirname(dst), { recursive: true });
      made.add(dirname(dst));
    }
    const srcSt = opts.cache.stat(a.image.file as string) ?? statSync(src);
    const dstSt = opts.projectCache
      ? opts.projectCache.stat(a.file)
      : (statSync(dst, { throwIfNoEntry: false }) ?? null);
    if (dstSt) {
      const sameInode = dstSt.ino !== 0 && dstSt.ino === srcSt.ino && dstSt.dev === srcSt.dev;
      if (opts.link && sameInode) {
        out.kept++;
        out.linkedFiles[a.file] = want;
        continue;
      }
      if (
        !opts.link &&
        !sameInode &&
        dstSt.size === srcSt.size &&
        (opts.projectCache ? opts.projectCache.sha(a.file).sha : fileSha256(dst)) === want
      ) {
        out.kept++;
        continue;
      }
      unlinkSync(dst); // um vínculo antigo nunca é sobrescrito NO LUGAR (escreveria na origem)
      opts.projectCache?.forget(a.file);
    }
    if (opts.link) {
      try {
        linkSync(src, dst);
        opts.projectCache?.forget(a.file);
        if (fileSha256(dst) !== want) throw new CliError(`${alias}: o arquivo vinculado não confere com o catálogo`);
        out.linked++;
        out.linkedFiles[a.file] = want;
        continue;
      } catch (e) {
        if (e instanceof CliError) throw e;
        out.warnings.push(
          `${alias}: sem link físico (${(e as NodeJS.ErrnoException).code ?? 'erro'} — outro volume?): copiado`,
        );
      }
    }
    const tmp = `${dst}.tmp-${process.pid}`;
    copyFileSync(src, tmp);
    if (fileSha256(tmp) !== want) {
      unlinkSync(tmp);
      throw new CliError(`${alias}: a cópia não confere com o catálogo (a origem mudou durante a geração?)`);
    }
    renameSync(tmp, dst);
    opts.projectCache?.remember(a.file, want);
    out.copied++;
  }
  out.files.sort();
  return out;
}

/** Caminho do projeto relativo, com `/`. */
export const projectRel = (projectDir: string, abs: string): string => relative(projectDir, abs).replace(/\\/g, '/');
