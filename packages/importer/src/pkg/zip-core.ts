/**
 * Leitor de ZIP com acesso ALEATÓRIO (lê o diretório central e só descomprime a entrada
 * pedida). Arquivos de até 293 MB não são carregados inteiros na memória.
 * Fonte de bytes abstrata: buffer (testes), `Blob`/`File` (navegador, por fatias — `blobByteSource`) ou
 * arquivo (Node: `fileByteSource`, em `zip.ts`).
 *
 * PURO (F7, I1): é o leitor do núcleo do Worker (`./core`); a fonte de arquivo do Node ficou em `zip.ts`, que
 * reexporta este módulo (os importadores de `pkg/zip.ts` não mudam).
 *
 * Limitações conhecidas: sem ZIP64 (nenhum dos .pptm passa de 4 GB ou 65 535 entradas),
 * sem criptografia. Métodos: 0 (store) e 8 (deflate).
 *
 * Implementado pelo arquiteto (infraestrutura compartilhada pelos agentes do importador); cedido à I1 na F7.
 */
import { inflateSync } from 'fflate';

export interface ByteSource {
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
  close(): Promise<void>;
}

/** O pedaço de `Blob`/`File` que a fonte usa (sem depender dos tipos do DOM: o núcleo é puro). */
export interface BlobLike {
  readonly size: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

/**
 * Leituras de um `Blob` passam por BLOCOS GRANDES em cache: cada `slice().arrayBuffer()` é uma ida ao processo do
 * navegador. Medido no Worker do Edge (17/10, JANTAR 170 MB lido por inteiro): ~2,8 ms por leitura + ~480 MB/s —
 * fatias de 64 KiB 7,7 s, de 330 KiB 2,0 s, de 4 MiB 0,62 s. Simulado sobre o padrão de acesso REAL do importador
 * (ep2: 3.785 leituras, 1.242 para trás): blocos de 4 MiB × 16 = 77 idas (~0,9 s) contra 338 (~1,6 s) com blocos de
 * 256 KiB e 3.785 (~11 s) sem cache.
 */
export interface BlobSourceOptions {
  /** Tamanho do bloco (padrão 4 MiB). */
  blockSize?: number;
  /** Blocos guardados (LRU; padrão 16 = 64 MiB). */
  blocks?: number;
  /** Leituras até este tamanho usam os blocos; as maiores vão direto (padrão 16 MiB). */
  smallRead?: number;
  /**
   * Blocos seguintes pedidos JUNTO com um bloco que faltou (padrão 1): a leitura do disco anda enquanto a conversão
   * usa o bloco atual. Simulado sobre o acesso real: ep2 77 → 44 esperas, JANTAR 46 → 26 (33 de 38 e 20 de 23
   * blocos antecipados foram usados).
   */
  readAhead?: number;
}

/**
 * `Blob`/`File` do navegador (ou do Node ≥ 20), lido por FATIAS (`slice(a, b).arrayBuffer()`): o ZIP tem acesso
 * aleatório, então o arquivo nunca é carregado inteiro (no máximo os blocos do cache — 64 MiB por padrão). Só
 * leitura (um `File` não escreve no disco). Cada leitura devolve um `ArrayBuffer` próprio (pode ser transferido).
 */
export function blobByteSource(blob: BlobLike, opts: BlobSourceOptions = {}): ByteSource {
  const size = blob.size;
  const blockSize = opts.blockSize ?? 4 * 1024 * 1024;
  const maxBlocks = opts.blocks ?? 16;
  const small = opts.smallRead ?? 16 * 1024 * 1024;
  const ahead = opts.readAhead ?? 1;
  const blocks = Math.ceil(size / blockSize);
  const cache = new Map<number, Promise<Uint8Array>>();
  const direct = async (offset: number, length: number): Promise<Uint8Array> => {
    const buf = new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
    if (buf.length !== length) throw new Error(`Leitura curta (${buf.length}/${length})`);
    return buf;
  };
  const fetchBlock = (i: number): Promise<Uint8Array> => {
    const start = i * blockSize;
    const p = direct(start, Math.min(blockSize, size - start));
    cache.set(i, p);
    // falha não fica no cache (nem vira rejeição sem tratamento num bloco antecipado que ninguém pediu)
    p.catch(() => cache.delete(i));
    if (cache.size > maxBlocks) cache.delete(cache.keys().next().value as number);
    return p;
  };
  const block = (i: number): Promise<Uint8Array> => {
    const hit = cache.get(i);
    if (hit) {
      cache.delete(i);
      cache.set(i, hit);
      return hit;
    }
    const p = fetchBlock(i);
    for (let k = 1; k <= ahead && i + k < blocks; k++) if (!cache.has(i + k)) void fetchBlock(i + k);
    return p;
  };
  return {
    size,
    async read(offset, length) {
      if (offset < 0 || length < 0 || offset + length > size)
        throw new Error(`Leitura além do fim (${offset + length}/${size})`);
      if (length > small || length === 0) return direct(offset, length);
      const out = new Uint8Array(length);
      const last = Math.floor((offset + length - 1) / blockSize);
      for (let i = Math.floor(offset / blockSize); i <= last; i++) {
        const b = await block(i);
        const at = i * blockSize;
        const from = Math.max(offset, at);
        const to = Math.min(offset + length, at + b.length);
        out.set(b.subarray(from - at, to - at), from - offset);
      }
      return out;
    },
    close: async () => cache.clear(),
  };
}

export function bufferByteSource(buf: Uint8Array): ByteSource {
  return {
    size: buf.length,
    read: async (offset, length) => {
      if (offset + length > buf.length) throw new Error('Leitura além do fim do buffer');
      return buf.subarray(offset, offset + length);
    },
    close: async () => {},
  };
}

export interface ZipEntry {
  /** Nome como no ZIP (sem `/` inicial), ex. `ppt/slides/slide1.xml`. */
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  crc32: number;
  localHeaderOffset: number;
}

/** Entradas até este tamanho (comprimido) são lidas com o cabeçalho local numa leitura só. */
const COMBINED_READ_MAX = 64 * 1024;

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

function u16(b: Uint8Array, o: number): number {
  return (b[o] as number) | ((b[o + 1] as number) << 8);
}
function u32(b: Uint8Array, o: number): number {
  return (
    ((b[o] as number) | ((b[o + 1] as number) << 8) | ((b[o + 2] as number) << 16) | ((b[o + 3] as number) << 24)) >>> 0
  );
}

const nameDecoder = new TextDecoder('utf-8');

export class ZipReader {
  private readonly byName: Map<string, ZipEntry>;
  private readonly src: ByteSource;
  /** Tamanho provável do cabeçalho local (30 + nome + extra do diretório central): cabeçalho e dados numa leitura. */
  private readonly headerGuess: Map<string, number>;
  private constructor(src: ByteSource, entries: ZipEntry[], headerGuess: Map<string, number>) {
    this.src = src;
    this.byName = new Map(entries.map((e) => [e.name, e]));
    this.headerGuess = headerGuess;
  }

  static async open(src: ByteSource): Promise<ZipReader> {
    const tailLen = Math.min(src.size, 22 + 0xffff);
    const tail = await src.read(src.size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (u32(tail, i) === SIG_EOCD) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('Não é um arquivo ZIP (EOCD não encontrado)');
    const count = u16(tail, eocd + 10);
    const cdSize = u32(tail, eocd + 12);
    const cdOffset = u32(tail, eocd + 16);
    if (count === 0xffff || cdOffset === 0xffffffff) throw new Error('ZIP64 não suportado');
    const cd = await src.read(cdOffset, cdSize);
    const entries: ZipEntry[] = [];
    const headerGuess = new Map<string, number>();
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (u32(cd, p) !== SIG_CEN) throw new Error(`Diretório central corrompido na entrada ${i}`);
      const method = u16(cd, p + 10);
      const crc32 = u32(cd, p + 16);
      const compressedSize = u32(cd, p + 20);
      const size = u32(cd, p + 24);
      const nameLen = u16(cd, p + 28);
      const extraLen = u16(cd, p + 30);
      const commentLen = u16(cd, p + 32);
      const localHeaderOffset = u32(cd, p + 42);
      const name = nameDecoder.decode(cd.subarray(p + 46, p + 46 + nameLen));
      entries.push({ name, method, compressedSize, size, crc32, localHeaderOffset });
      headerGuess.set(name, 30 + nameLen + extraLen);
      p += 46 + nameLen + extraLen + commentLen;
    }
    return new ZipReader(src, entries, headerGuess);
  }

  entries(): ZipEntry[] {
    return [...this.byName.values()];
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  get(name: string): ZipEntry | undefined {
    return this.byName.get(name);
  }

  /**
   * Bytes descomprimidos de uma entrada. Cabeçalho local e dados numa leitura só (o tamanho do cabeçalho vem do
   * diretório central; se o local for maior — extra diferente —, uma segunda leitura pega o resto).
   */
  async read(name: string): Promise<Uint8Array> {
    const e = this.byName.get(name);
    if (!e) throw new Error(`Entrada inexistente no ZIP: ${name}`);
    const guess = this.headerGuess.get(name) ?? 30;
    // entrada pequena: cabeçalho + dados numa leitura; grande (mídia, quase sempre armazenada): os dados numa leitura
    // própria, para o buffer ser SÓ deles (o sink transfere sem copiar)
    const together = e.compressedSize <= COMBINED_READ_MAX;
    const span = together ? Math.min(guess + e.compressedSize, this.src.size - e.localHeaderOffset) : guess;
    const buf = await this.src.read(e.localHeaderOffset, Math.max(30, span));
    if (u32(buf, 0) !== SIG_LOC) throw new Error(`Cabeçalho local inválido: ${name}`);
    const header = 30 + u16(buf, 26) + u16(buf, 28);
    const raw =
      header + e.compressedSize <= buf.length
        ? buf.subarray(header, header + e.compressedSize)
        : await this.src.read(e.localHeaderOffset + header, e.compressedSize);
    if (e.method === 0) return raw;
    if (e.method === 8) {
      const out = inflateSync(raw, { out: new Uint8Array(e.size) });
      if (out.length !== e.size) throw new Error(`Tamanho descomprimido inesperado: ${name}`);
      return out;
    }
    throw new Error(`Método de compressão ${e.method} não suportado: ${name}`);
  }

  close(): Promise<void> {
    return this.src.close();
  }
}

/** Resolve o alvo de uma relação relativo à parte de origem (`ppt/slides/slide1.xml` + `../media/a.png`). */
export function resolvePartTarget(sourcePart: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const base = sourcePart.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') base.pop();
    else if (seg !== '.' && seg !== '') base.push(seg);
  }
  return base.join('/');
}

/** Parte de relações de uma parte: `ppt/slides/slide1.xml` → `ppt/slides/_rels/slide1.xml.rels`. */
export function relsPartOf(part: string): string {
  const i = part.lastIndexOf('/');
  return `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`;
}
