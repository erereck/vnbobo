/**
 * De onde vêm as CANDIDATAS da troca de artes (A1 — F7_DESENHO §15): uma PASTA de imagens ou um `.pptx/.pptm` (o
 * "PowerPoint de artes"). SOMENTE LEITURA nos dois casos (CLAUDE.md #1, PLANO_F7 regra 5): da pasta só se lista e se
 * lê (`values()`/`getFile()` — nunca `createWritable`, nunca permissão de escrita); do pacote só se lê pelo leitor de
 * ZIP do núcleo do importador (`ZipLike` = o `ZipReader` de `@vnbobo/importer/core`, injetado — `zip-core.ts`).
 *
 * Uma candidata pode ter a imagem RASTER e a VETORIAL juntas:
 * - no `.pptx`, a imagem com `asvg:svgBlip` guarda o PNG (o que o PowerPoint mostra em versões antigas) e o SVG — o
 *   par sai das relações dos slides/layouts/mestres (`<a:blip r:embed="PNG"><… asvg:svgBlip r:embed="SVG"/>`);
 * - na pasta, `castelo.png` + `castelo.svg` na mesma subpasta.
 * PURO (sem DOM): as interfaces de arquivo/pasta são as mínimas, por estrutura.
 */
import { ART_SWAP } from './config.ts';

/** Um arquivo que pode ser lido (o `File` do navegador serve). */
export interface BlobLike {
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Uma parte (arquivo) de uma candidata. */
export interface CandidatePart {
  /** Caminho na pasta (`fundos/castelo.png`) ou parte do pacote (`ppt/media/image1.png`). */
  readonly path: string;
  readonly size: number;
  read(): Promise<Uint8Array>;
}

/** Uma candidata: a imagem raster, a vetorial, ou as duas (a mesma arte). */
export interface CandidateSource {
  /** Único na origem (o caminho da raster, senão o do SVG). */
  readonly key: string;
  readonly raster?: CandidatePart;
  readonly svg?: CandidatePart;
}

export interface SkippedFile {
  readonly path: string;
  readonly reason: 'type' | 'size' | 'limit';
}

/** Uma origem aberta. */
export interface CandidateOrigin {
  readonly kind: 'folder' | 'pptx';
  /** Nome para mostrar (a pasta ou o arquivo, sem caminho). */
  readonly name: string;
  readonly candidates: readonly CandidateSource[];
  /** O que não entrou (outro tipo, grande demais, além do limite) — a janela conta. */
  readonly skipped: readonly SkippedFile[];
  /** Libera o arquivo aberto (pacote); na pasta não faz nada. */
  close(): Promise<void>;
}

const RASTER_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp']);

const extOf = (path: string): string => (/\.([a-z0-9]+)$/i.exec(path)?.[1] ?? '').toLowerCase();
const stemOf = (path: string): string => path.replace(/\.[a-z0-9]+$/i, '').toLowerCase();

/** Junta raster + SVG do mesmo nome; o resto sai sozinho. Ordem: a dos caminhos. */
function pairByName(parts: readonly CandidatePart[]): CandidateSource[] {
  const svgs = new Map<string, CandidatePart>();
  for (const p of parts) if (extOf(p.path) === 'svg') svgs.set(stemOf(p.path), p);
  const used = new Set<string>();
  const out: CandidateSource[] = [];
  for (const p of parts) {
    if (extOf(p.path) === 'svg') continue;
    const svg = svgs.get(stemOf(p.path));
    if (svg && !used.has(svg.path)) {
      used.add(svg.path);
      out.push({ key: p.path, raster: p, svg });
    } else out.push({ key: p.path, raster: p });
  }
  for (const s of svgs.values()) if (!used.has(s.path)) out.push({ key: s.path, svg: s });
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

// ---------------------------------------------------------------------------------------------
// Pasta
// ---------------------------------------------------------------------------------------------

/** Um arquivo da pasta escolhida: o caminho relativo a ela e o arquivo. */
export interface FolderFile {
  readonly path: string;
  readonly file: BlobLike;
}

/** Candidatas de uma lista de arquivos de uma pasta (de `<input webkitdirectory>` ou de `walkImageFolder`). */
export function folderCandidates(name: string, files: readonly FolderFile[], truncated = false): CandidateOrigin {
  const skipped: SkippedFile[] = truncated ? [{ path: '…', reason: 'limit' }] : [];
  const parts: CandidatePart[] = [];
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  for (const f of sorted) {
    const ext = extOf(f.path);
    if (!ART_SWAP.folderExtensions.includes(ext)) {
      skipped.push({ path: f.path, reason: 'type' });
      continue;
    }
    if (f.file.size > ART_SWAP.maxFileBytes || f.file.size === 0) {
      skipped.push({ path: f.path, reason: 'size' });
      continue;
    }
    if (parts.length >= ART_SWAP.maxFolderFiles) {
      skipped.push({ path: f.path, reason: 'limit' });
      continue;
    }
    parts.push({ path: f.path, size: f.file.size, read: async () => new Uint8Array(await f.file.arrayBuffer()) });
  }
  return { kind: 'folder', name, candidates: pairByName(parts), skipped, close: async () => undefined };
}

/** O pedaço de um `FileSystemFileHandle` que a troca usa (só leitura). */
export interface FileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<BlobLike>;
}

/** O pedaço de um `FileSystemDirectoryHandle` que a troca usa (só leitura: listar). */
export interface DirectoryHandleLike {
  readonly kind: 'directory';
  readonly name: string;
  values(): AsyncIterable<FileHandleLike | DirectoryHandleLike>;
}

/** Arquivos de imagem de uma pasta percorrida (`truncated` = parou no limite de `maxFolderFiles`). */
export interface WalkedFolder {
  readonly files: readonly FolderFile[];
  readonly truncated: boolean;
}

/**
 * Percorre uma pasta (handle aberto SÓ PARA LEITURA — `showDirectoryPicker({ mode: 'read' })`) e devolve os arquivos
 * de imagem com o caminho relativo. Para em `maxFolderFiles` (escolher a pasta errada — "Documentos" — não lê o disco
 * inteiro).
 */
export async function walkImageFolder(dir: DirectoryHandleLike, signal?: AbortSignal): Promise<WalkedFolder> {
  const files: FolderFile[] = [];
  let truncated = false;
  const walk = async (d: DirectoryHandleLike, prefix: string): Promise<void> => {
    for await (const h of d.values()) {
      signal?.throwIfAborted();
      if (truncated) return;
      const path = `${prefix}${h.name}`;
      if (h.kind === 'directory') await walk(h, `${path}/`);
      else if (ART_SWAP.folderExtensions.includes(extOf(h.name))) {
        if (files.length >= ART_SWAP.maxFolderFiles) truncated = true;
        else files.push({ path, file: await h.getFile() });
      }
    }
  };
  await walk(dir, '');
  return { files, truncated };
}

// ---------------------------------------------------------------------------------------------
// .pptx / .pptm
// ---------------------------------------------------------------------------------------------

/** O leitor de ZIP do núcleo do importador (`ZipReader` de `@vnbobo/importer/core`), pelo que a troca usa. */
export interface ZipLike {
  entries(): readonly { readonly name: string; readonly size: number }[];
  read(name: string): Promise<Uint8Array>;
  close(): Promise<void>;
}

/** Abre um arquivo `.pptx` SÓ PARA LEITURA (`zip-core.ts`: `ZipReader.open(blobByteSource(file))`). */
export type OpenZip = (file: BlobLike & { slice(start?: number, end?: number): BlobLike }) => Promise<ZipLike>;

const MEDIA_RE = /^ppt\/media\/[^/]+$/;
/** Partes que podem ter imagens com a versão vetorial (slides, layouts, mestres). */
const HOLDER_RE = /^ppt\/(slides|slideLayouts|slideMasters)\/[^/]+\.xml$/;

/** Caminho de uma relação relativa à parte de origem (`../media/image1.png` a partir de `ppt/slides/`). */
export function resolveTarget(fromPart: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = fromPart.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/** `Id → parte` das relações de uma parte (só as internas). */
export function parseRels(fromPart: string, xml: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of xml.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?>/g)) {
    const attrs = m[1] ?? '';
    const id = /\bId="([^"]*)"/.exec(attrs)?.[1];
    const target = /\bTarget="([^"]*)"/.exec(attrs)?.[1];
    if (!id || !target || /\bTargetMode="External"/.test(attrs)) continue;
    out.set(id, resolveTarget(fromPart, decodeXml(target)));
  }
  return out;
}

function decodeXml(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) =>
    e === 'amp' ? '&' : e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : "'",
  );
}

/** Pares `[rId da raster, rId do SVG]` dos `<a:blip>` com `asvg:svgBlip` de uma parte. */
export function svgBlipPairs(xml: string): [string, string][] {
  const out: [string, string][] = [];
  for (const m of xml.matchAll(/<(\w+:)?blip\b([^>]*?)(\/?)>/g)) {
    if (m[3] === '/') continue; // `<a:blip …/>` sem filhos: sem versão vetorial
    const raster = /\br:embed="([^"]+)"/.exec(m[2] ?? '')?.[1];
    if (!raster) continue;
    const close = xml.indexOf(`</${m[1] ?? ''}blip>`, (m.index ?? 0) + m[0].length);
    if (close < 0) continue;
    const inner = xml.slice((m.index ?? 0) + m[0].length, close);
    const svg = /<(?:\w+:)?svgBlip\b[^>]*\br:embed="([^"]+)"/.exec(inner)?.[1];
    if (svg) out.push([raster, svg]);
  }
  return out;
}

/**
 * Candidatas de um `.pptx/.pptm` aberto: as imagens de `ppt/media/`, com a raster e o SVG juntos quando o pacote diz
 * que são a mesma imagem. Outros tipos (EMF, WMF, WDP, TIFF) entram em `skipped`.
 */
export async function pptxCandidates(name: string, zip: ZipLike, signal?: AbortSignal): Promise<CandidateOrigin> {
  const entries = zip.entries();
  const sizes = new Map(entries.map((e) => [e.name, e.size] as const));
  const part = (path: string): CandidatePart => ({ path, size: sizes.get(path) ?? 0, read: () => zip.read(path) });
  // pares raster ↔ SVG pelas relações das partes que desenham imagens
  const svgOf = new Map<string, string>();
  const dec = new TextDecoder();
  for (const e of entries) {
    if (!HOLDER_RE.test(e.name)) continue;
    signal?.throwIfAborted();
    const xml = dec.decode(await zip.read(e.name));
    if (!/svgBlip/.test(xml)) continue;
    const relsPart = e.name.replace(/([^/]+)$/, '_rels/$1.rels');
    if (!sizes.has(relsPart)) continue;
    const rels = parseRels(e.name, dec.decode(await zip.read(relsPart)));
    for (const [r, s] of svgBlipPairs(xml)) {
      const raster = rels.get(r);
      const svg = rels.get(s);
      if (raster && svg && sizes.has(raster) && sizes.has(svg) && !svgOf.has(raster)) svgOf.set(raster, svg);
    }
  }
  const skipped: SkippedFile[] = [];
  const candidates: CandidateSource[] = [];
  const pairedSvg = new Set(svgOf.values());
  for (const e of [...entries].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
    if (!MEDIA_RE.test(e.name)) continue;
    const ext = extOf(e.name);
    if (ext === 'svg') {
      if (!pairedSvg.has(e.name)) candidates.push({ key: e.name, svg: part(e.name) });
      continue;
    }
    if (!RASTER_EXT.has(ext)) {
      skipped.push({ path: e.name, reason: 'type' });
      continue;
    }
    if (e.size > ART_SWAP.maxFileBytes) {
      skipped.push({ path: e.name, reason: 'size' });
      continue;
    }
    const svg = svgOf.get(e.name);
    candidates.push({ key: e.name, raster: part(e.name), ...(svg ? { svg: part(svg) } : {}) });
  }
  return { kind: 'pptx', name, candidates, skipped, close: () => zip.close() };
}

/** Arquivo do PowerPoint aceito como origem (pelo nome; o conteúdo é conferido ao abrir o ZIP). */
export function isPresentationName(name: string): boolean {
  return /\.(pptx|pptm|ppsx|ppsm|potx|potm)$/i.test(name);
}
