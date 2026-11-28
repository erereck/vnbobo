/**
 * `vnbobo roteiro <pasta> --catalogar <pasta-de-imagens>` (F8_DESENHO §3.8; ROTEIRO.md §9.3): grava/atualiza o
 * `catalogo.json` do roteiro SEM pipeline externo — para cada PNG/JPEG/WebP (e áudio) da pasta: alias pelo nome do
 * arquivo, SHA-256, tamanho, alfa e a caixa da arte útil pelo alfa (decodificada com o `sharp` que a CLI já tem). Na
 * atualização, PRESERVA o editado à mão (linha dos olhos, âncoras, regiões, etiquetas) e relata os novos, os que mudaram e
 * os que sumiram (marcados, nunca apagados). A parte pura (alias, caixa, mescla) é do `@vnbobo/screenplay`. Dono: F8.03a.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import sharp from 'sharp';
import {
  mergeCatalog,
  usefulArtBox,
  SCREENPLAY_CONFIG,
  type CatalogMergeReport,
  type CatalogScan,
  type ScreenplayCatalog,
} from '@vnbobo/screenplay';
import { CliError } from '../config.ts';
import { ShaCache } from './assets.ts';
import { readable, readText } from './read.ts';

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp']);
const AUDIO_EXT = new Set(['mp3', 'ogg', 'oga', 'opus', 'wav', 'm4a']);

interface ArtCacheEntry {
  w: number;
  h: number;
  alpha: boolean;
  box: [number, number, number, number];
}

function listMedia(dir: string): string[] {
  const out: string[] = [];
  const walk = (abs: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = join(abs, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.')) walk(p);
      } else {
        const ext = e.name.split('.').pop()?.toLowerCase() ?? '';
        if (IMAGE_EXT.has(ext) || AUDIO_EXT.has(ext)) out.push(p);
      }
    }
  };
  walk(dir);
  return out;
}

/** Mede uma imagem: tamanho, alfa e a caixa da arte útil (o menor retângulo com alfa acima do limiar). */
export async function measureImage(path: string): Promise<ArtCacheEntry> {
  const img = sharp(path, { failOn: 'error' });
  const meta = await img.metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!meta.hasAlpha) return { w, h, alpha: false, box: [0, 0, w, h] };
  const { data, info } = await sharp(path)
    .ensureAlpha()
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    w: info.width,
    h: info.height,
    alpha: true,
    box: usefulArtBox(info.width, info.height, data, SCREENPLAY_CONFIG.alphaThreshold),
  };
}

export interface CatalogRun {
  readonly folder: string;
  /** A pasta de imagens (absoluta), DENTRO da pasta do roteiro ou da raiz declarada (`arquivos.raiz`, PE01). */
  readonly images: string;
  /** Raiz do que pode ser lido (PE01); padrão: a pasta do roteiro. */
  readonly readRoot?: string;
  /** Nome do catálogo relativo à pasta (do `roteiro.json`, senão `catalogo.json`). */
  readonly catalogFile: string;
  readonly cache?: string;
  readonly log?: (line: string) => void;
}

export interface CatalogOutcome {
  readonly report: CatalogMergeReport;
  readonly files: number;
  /** Imagens decodificadas nesta execução (o resto veio do cache). */
  readonly decoded: number;
  readonly hashed: number;
}

/** Cataloga a pasta de imagens e grava o catálogo do roteiro. */
export async function catalogImages(run: CatalogRun): Promise<CatalogOutcome> {
  if (!existsSync(run.images)) throw new CliError('--catalogar: a pasta de imagens não existe');
  const relImages = relative(run.folder, run.images).replace(/\\/g, '/');
  if (relImages !== '' && !readable(run.folder, run.readRoot ?? run.folder, relImages))
    throw new CliError(
      '--catalogar: a pasta de imagens precisa estar DENTRO da pasta do roteiro (ou da raiz declarada em arquivos.raiz)',
      ['o catálogo guarda caminhos relativos à pasta do roteiro (o projeto nunca leva caminho do PC)'],
    );
  const catalogPath = resolve(run.folder, run.catalogFile);
  let old: ScreenplayCatalog | undefined;
  if (existsSync(catalogPath))
    try {
      old = JSON.parse(readText(catalogPath)) as ScreenplayCatalog;
    } catch (e) {
      throw new CliError(`${run.catalogFile}: JSON ilegível — corrija à mão antes de catalogar (nada foi gravado)`, [
        (e as Error).message,
      ]);
    }
  const shas = new ShaCache(run.folder, run.cache);
  const artFile = run.cache ? join(run.cache, 'roteiro', 'arte-util.json') : null;
  let art: Record<string, ArtCacheEntry> = {};
  if (artFile && existsSync(artFile))
    try {
      art = JSON.parse(readFileSync(artFile, 'utf8')) as Record<string, ArtCacheEntry>;
    } catch {
      art = {};
    }
  const scans: CatalogScan[] = [];
  let decoded = 0;
  for (const abs of listMedia(run.images)) {
    const rel = relative(run.folder, abs).replace(/\\/g, '/');
    const ext = rel.split('.').pop()?.toLowerCase() ?? '';
    const h = shas.sha(rel);
    if (AUDIO_EXT.has(ext)) {
      scans.push({ arquivo: rel, sha256: h.sha, bytes: h.size });
      continue;
    }
    let m = art[h.sha];
    if (!m) {
      try {
        m = await measureImage(abs);
      } catch (e) {
        run.log?.(`Aviso: ${rel} não pôde ser lida como imagem (${(e as Error).message}): fora do catálogo`);
        continue;
      }
      art[h.sha] = m;
      decoded++;
    }
    scans.push({
      arquivo: rel,
      sha256: h.sha,
      bytes: h.size,
      largura: m.w,
      altura: m.h,
      alfa: m.alpha,
      arteUtil: m.box,
    });
  }
  const { catalog, report } = mergeCatalog(old, scans, relImages);
  mkdirSync(dirname(catalogPath), { recursive: true });
  writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`);
  shas.save();
  if (artFile && decoded) {
    mkdirSync(dirname(artFile), { recursive: true });
    writeFileSync(artFile, `${JSON.stringify(art)}\n`);
  }
  return { report, files: scans.length, decoded, hashed: shas.reads };
}

/** Hash curto (mensagens). */
export const shortSha = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 8);
