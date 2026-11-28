/**
 * Zips das PARTES da atualização: montar de forma DETERMINÍSTICA (`fflate`, já instalado — mesma entrada = mesmos
 * bytes = mesmo sha256, em qualquer PC e versão do Node: uma parte que não mudou entre versões não é baixada de
 * novo) e extrair com as guardas de caminho (nada de `..`, absoluto, `\`, `:`, nome reservado do Windows,
 * maiúsculas repetidas, nem fora do lugar da parte: a parte `app` não escreve em `app/node_modules/`, que é da
 * parte `fonts`).
 *
 * A EXTRAÇÃO roda no servidor do editor enquanto a página acompanha o progresso, então nada pesado fica no laço de
 * eventos: o índice do zip é lido aqui (só o diretório central, sem descompactar), cada entrada é descompactada pelo
 * `zlib` do Node (`inflateRaw`, fora da thread principal — o `inflateSync` do `fflate` levava ~14 s no Node de
 * 103 MB, medido) e gravada com `fs/promises`; o sha256 e o CRC-32 são calculados em pedaços, cedendo a vez entre
 * eles. Os zips são os NOSSOS (o sha256 do arquivo inteiro já foi conferido com o manifesto ASSINADO antes de chegar
 * aqui), então o leitor é estrito: sem comentário, sem zip64, sem criptografia, só "guardado" (0) e deflate (8).
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { crc32, inflateRaw } from 'node:zlib';
import { zipSync, type Zippable } from 'fflate';
import { PART_PREFIX, UPDATE_LIMITS, type PartName } from './config.ts';
import { inPool, yieldToEventLoop } from './async.ts';
import { NOTHING_CHANGED, UpdateError } from './errors.ts';

/** Data fixa das entradas (hora LOCAL de 1/1/1980, o começo do relógio do zip): bytes iguais em qualquer fuso. */
const FIXED_MTIME = new Date(1980, 0, 1, 0, 0, 0);
/** Extensões já comprimidas (guardadas sem compressão: mais rápido e quase do mesmo tamanho). */
const STORED = /\.(woff2|png|webp|jpg|jpeg|gif|m4a|mp3|zip|gz|br)$/i;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
/** Descompactado no total (a maior parte, o Node, tem ~103 MB). */
const MAX_UNPACKED = 1024 * 1024 * 1024;
/** Pedaço do sha256/CRC entre uma cedida de vez e outra (≈ 5–10 ms de trabalho). */
const HASH_CHUNK = 8 * 1024 * 1024;
/** Entradas extraídas ao mesmo tempo (o `zlib` e o disco usam as threads do Node: deixa folga para o servidor). */
const EXTRACT_CONCURRENCY = 3;

/** Zip determinístico de `files` (caminhos com `/`, em ordem). */
export function deterministicZip(
  files: ReadonlyMap<string, Uint8Array> | Readonly<Record<string, Uint8Array>>,
): Uint8Array {
  const entries = files instanceof Map ? [...files.entries()] : Object.entries(files);
  const z: Zippable = {};
  for (const [name, data] of entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    z[name] = [data, { level: STORED.test(name) ? 0 : 6, mtime: FIXED_MTIME }];
  return zipSync(z);
}

/** Problema no nome de uma entrada da parte (`null` = aceito). */
export function entryProblem(name: string, part: PartName): string | null {
  if (name.length === 0 || name.length > 240) return 'tamanho';
  if (/[\\:\0*?"<>|]/.test(name) || name.startsWith('/')) return 'caractere proibido';
  const segs = name.split('/');
  if (segs.some((s) => s === '' || s === '.' || s === '..' || RESERVED.test(s) || /[ .]$/.test(s))) return 'trecho';
  const prefix = PART_PREFIX[part];
  if (!name.startsWith(prefix)) return 'fora do lugar da parte';
  if (part === 'app' && name.startsWith(PART_PREFIX.fonts)) return 'fora do lugar da parte';
  return null;
}

/** Uma entrada do zip da parte (do diretório central), já conferida. */
export interface PartEntry {
  readonly name: string;
  /** 0 = guardado, 8 = deflate. */
  readonly method: 0 | 8;
  readonly crc: number;
  readonly compressedSize: number;
  readonly size: number;
  /** Onde começam os dados (depois do cabeçalho local). */
  readonly dataStart: number;
}

export interface ExtractedPart {
  /** Arquivo (relativo à pasta da versão) → sha256 do conteúdo. */
  files: Record<string, string>;
  bytes: number;
}

const u16 = (b: Uint8Array, o: number): number => (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8);
const u32 = (b: Uint8Array, o: number): number =>
  ((b[o] ?? 0) | ((b[o + 1] ?? 0) << 8) | ((b[o + 2] ?? 0) << 16)) + (b[o + 3] ?? 0) * 0x1000000;
const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const utf8 = new TextDecoder('utf-8', { fatal: true });

const broken = (): never => {
  throw new UpdateError('bad-zip', `O arquivo da atualização está estragado. ${NOTHING_CHANGED}`);
};
const dangerous = (): never => {
  throw new UpdateError('bad-zip', `O arquivo da atualização tem um caminho perigoso. ${NOTHING_CHANGED}`);
};
const tooBig = (): never => {
  throw new UpdateError('bad-zip', `O arquivo da atualização é grande demais. ${NOTHING_CHANGED}`);
};

/**
 * Lê o ÍNDICE do zip (sem descompactar nada) conferindo cada nome, tamanho e posição; não grava nada e recusa a
 * parte inteira se uma entrada for recusada. Pastas (`…/`) ficam de fora.
 */
export function readPart(zip: Uint8Array, part: PartName): Map<string, PartEntry> {
  const end = zip.byteLength - 22;
  if (end < 0 || u32(zip, end) !== SIG_EOCD) broken();
  // um disco só, sem comentário, diretório central encostado no fim
  const total = u16(zip, end + 10);
  const cdSize = u32(zip, end + 12);
  const cdStart = u32(zip, end + 16);
  if (u16(zip, end + 4) !== 0 || u16(zip, end + 6) !== 0 || u16(zip, end + 8) !== total || u16(zip, end + 20) !== 0)
    broken();
  if (total === 0xffff || cdStart + cdSize !== end) broken();
  if (total > UPDATE_LIMITS.partEntries) tooBig();
  const out = new Map<string, PartEntry>();
  const lower = new Set<string>();
  const ranges: [number, number][] = [];
  let unpacked = 0;
  let p = cdStart;
  for (let i = 0; i < total; i++) {
    if (p + 46 > end || u32(zip, p) !== SIG_CENTRAL) broken();
    const flags = u16(zip, p + 8);
    const method = u16(zip, p + 10);
    const crc = u32(zip, p + 16) >>> 0;
    const compressedSize = u32(zip, p + 20);
    const size = u32(zip, p + 24);
    const nameLen = u16(zip, p + 28);
    const next = p + 46 + nameLen + u16(zip, p + 30) + u16(zip, p + 32);
    const local = u32(zip, p + 42);
    if (next > end || flags & 0x1 || (method !== 0 && method !== 8)) broken();
    if (compressedSize === 0xffffffff || size === 0xffffffff || local === 0xffffffff) broken();
    const nameBytes = zip.subarray(p + 46, p + 46 + nameLen);
    let name = '';
    try {
      // sem a marca de UTF-8, só ASCII (o `fflate` marca quando o nome tem acento)
      name = utf8.decode(nameBytes);
    } catch {
      broken();
    }
    if (!(flags & 0x800) && /[^\x20-\x7e]/.test(name)) broken();
    // cabeçalho local: mesmo nome e mesmo método; dados inteiros antes do diretório central
    if (local + 30 > cdStart || u32(zip, local) !== SIG_LOCAL || u16(zip, local + 8) !== method) broken();
    const localName = u16(zip, local + 26);
    const dataStart = local + 30 + localName + u16(zip, local + 28);
    if (localName !== nameLen || dataStart + compressedSize > cdStart) broken();
    for (let k = 0; k < nameLen; k++) if (zip[local + 30 + k] !== nameBytes[k]) broken();
    ranges.push([local, dataStart + compressedSize]);
    p = next;
    if (name.endsWith('/')) {
      if (size !== 0) broken();
      continue; // pasta
    }
    if (method === 0 && compressedSize !== size) broken();
    unpacked += size;
    if (size > UPDATE_LIMITS.partBytes || unpacked > MAX_UNPACKED) tooBig();
    if (entryProblem(name, part)) dangerous();
    const key = name.toLowerCase();
    if (lower.has(key)) dangerous(); // no Windows seriam o mesmo arquivo
    lower.add(key);
    out.set(name, { name, method: method === 0 ? 0 : 8, crc, compressedSize, size, dataStart });
  }
  if (p !== end) broken();
  // nenhuma entrada por cima de outra
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) if ((ranges[i]?.[0] ?? 0) < (ranges[i - 1]?.[1] ?? 0)) broken();
  return out;
}

/** sha256 (hex) de bytes em memória, em pedaços, cedendo a vez entre eles. */
export async function sha256Chunked(data: Uint8Array): Promise<string> {
  const h = createHash('sha256');
  for (let at = 0; at < data.byteLength; at += HASH_CHUNK) {
    h.update(data.subarray(at, at + HASH_CHUNK));
    if (at + HASH_CHUNK < data.byteLength) await yieldToEventLoop();
  }
  return h.digest('hex');
}

async function crc32Chunked(data: Uint8Array): Promise<number> {
  let c = 0;
  for (let at = 0; at < data.byteLength; at += HASH_CHUNK) {
    c = crc32(data.subarray(at, at + HASH_CHUNK), c);
    if (at + HASH_CHUNK < data.byteLength) await yieldToEventLoop();
  }
  return c >>> 0;
}

const inflate = (raw: Uint8Array, size: number): Promise<Uint8Array> =>
  new Promise((ok, fail) => {
    // `maxOutputLength`: nunca mais que o tamanho declarado (+1 para perceber se passou)
    inflateRaw(raw, { maxOutputLength: size + 1 }, (err, out) => (err ? fail(err) : ok(out)));
  });

/**
 * Descompacta e grava as entradas (já conferidas por `readPart`) dentro de `versionDir` — nunca por cima de um
 * arquivo que já existe — conferindo o tamanho e o CRC-32 de cada uma; devolve o sha256 de cada arquivo.
 */
export async function extractPart(
  zip: Uint8Array,
  entries: ReadonlyMap<string, PartEntry>,
  versionDir: string,
): Promise<ExtractedPart> {
  const res: ExtractedPart = { files: {}, bytes: 0 };
  await inPool([...entries.values()], EXTRACT_CONCURRENCY, async (e) => {
    const raw = zip.subarray(e.dataStart, e.dataStart + e.compressedSize);
    let data: Uint8Array;
    try {
      data = e.method === 0 ? raw : await inflate(raw, e.size);
    } catch {
      return broken();
    }
    if (data.byteLength !== e.size || (await crc32Chunked(data)) !== e.crc) broken();
    const dest = join(versionDir, ...e.name.split('/'));
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, data, { flag: 'wx' });
    res.files[e.name] = await sha256Chunked(data);
    res.bytes += data.byteLength;
  });
  return res;
}
