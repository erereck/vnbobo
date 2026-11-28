/**
 * Fontes do núcleo PURO (F7, I1 — F7_DESENHO §11): a pasta do jogo e a pasta de dados como `DataDirSource`, a partir
 * do que o navegador dá — os `File` de um `<input webkitdirectory>` (com `webkitRelativePath`) ou um
 * `FileSystemDirectoryHandle` aberto SÓ PARA LEITURA (`showDirectoryPicker({ mode: 'read' })`) — e em memória (testes).
 *
 * Sem tipos do DOM (o núcleo é puro): as interfaces abaixo descrevem só o pedaço usado de `File`/handle. Nada aqui
 * escreve: um `File` não grava no disco e o handle nunca é pedido com `readwrite` (originais são SOMENTE LEITURA —
 * CLAUDE.md #1).
 *
 * Dono: I1 (F7).
 */
import type { DataDirSource } from './context.ts';
import type { BlobLike } from './pkg/zip-core.ts';

/** O pedaço de `File` usado (nome + bytes por fatias). */
export interface FileLike extends BlobLike {
  readonly name: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** O pedaço de `FileSystemFileHandle` usado. */
export interface FileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<FileLike>;
}

/** O pedaço de `FileSystemDirectoryHandle` usado (iteração assíncrona dos filhos). */
export interface DirectoryHandleLike {
  readonly kind: 'directory';
  readonly name: string;
  values(): AsyncIterable<FileHandleLike | DirectoryHandleLike>;
}

/** Arquivos de uma pasta: caminho relativo (com `/`) → arquivo. */
export type FileTree = ReadonlyMap<string, FileLike>;

/** Ordem ESTÁVEL de listagem — a mesma do Node (`localDataFiles`: `Array.prototype.sort`, por unidade UTF-16). */
function sortedPaths(paths: Iterable<string>): string[] {
  return [...paths].sort();
}

/** Normaliza um caminho relativo: `\` → `/`, sem `./`; `undefined` se sair da pasta (`..`) ou for absoluto. */
export function normalizeRelPath(path: string): string | undefined {
  const parts: string[] = [];
  for (const seg of path.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') return undefined;
    parts.push(seg);
  }
  if (/^[a-z]:/i.test(parts[0] ?? '')) return undefined;
  return parts.join('/');
}

/** Leitura SÍNCRONA de um `Blob` — só num Worker (`FileReaderSync`); `undefined` fora dele. */
export function blobReaderSync(): ((blob: BlobLike) => Uint8Array) | undefined {
  type FRS = new () => { readAsArrayBuffer(blob: BlobLike): ArrayBuffer };
  const Ctor = (globalThis as { FileReaderSync?: FRS }).FileReaderSync;
  if (typeof Ctor !== 'function') return undefined;
  const reader = new Ctor();
  return (blob) => new Uint8Array(reader.readAsArrayBuffer(blob));
}

/**
 * Pasta de dados sobre arquivos já listados (os `File` do `<input webkitdirectory>` ou de um handle). `read` é
 * `file.arrayBuffer()`; `readSync` existe no Worker (`FileReaderSync`) — com ele o núcleo lê sob demanda e não
 * pré-carrega a pasta.
 */
export function filesDataDir(name: string, tree: FileTree): DataDirSource {
  const list = sortedPaths(tree.keys());
  const sync = blobReaderSync();
  const fileOf = (path: string): FileLike | undefined => {
    const p = normalizeRelPath(path);
    return p === undefined ? undefined : tree.get(p);
  };
  const src: DataDirSource = {
    name,
    list: async () => list,
    async read(path) {
      const f = fileOf(path);
      return f ? new Uint8Array(await f.arrayBuffer()) : undefined;
    },
  };
  if (sync)
    src.readSync = (path) => {
      const f = fileOf(path);
      return f ? sync(f) : undefined;
    };
  return src;
}

/** Pasta de dados em MEMÓRIA (testes; o gerador sintético), com leitura síncrona. */
export function memoryDataDir(name: string, files: Readonly<Record<string, Uint8Array>>): DataDirSource {
  const map = new Map<string, Uint8Array>();
  for (const [k, v] of Object.entries(files)) {
    const p = normalizeRelPath(k);
    if (p !== undefined) map.set(p, v);
  }
  const list = sortedPaths(map.keys());
  // cópia a cada leitura: o sink pode transferir/consumir os bytes entregues
  const get = (path: string): Uint8Array | undefined => {
    const p = normalizeRelPath(path);
    const b = p === undefined ? undefined : map.get(p);
    return b ? b.slice() : undefined;
  };
  return { name, list: async () => list, read: async (path) => get(path), readSync: get };
}

/**
 * Os arquivos de um `<input type="file" webkitdirectory>`: caminho relativo À PASTA ESCOLHIDA (o
 * `webkitRelativePath` sem o primeiro segmento, que é o nome dela) → arquivo.
 */
export function fileTreeFromInput(files: Iterable<FileLike & { readonly webkitRelativePath?: string }>): {
  name: string;
  tree: FileTree;
} {
  const tree = new Map<string, FileLike>();
  let name = '';
  for (const f of files) {
    const rel = normalizeRelPath(f.webkitRelativePath || f.name);
    if (!rel) continue;
    const i = rel.indexOf('/');
    if (i < 0) {
      tree.set(rel, f);
      continue;
    }
    name ||= rel.slice(0, i);
    tree.set(rel.slice(i + 1), f);
  }
  return { name, tree };
}

/**
 * Percorre um `FileSystemDirectoryHandle` (só leitura) e devolve os arquivos (snapshots `File`, que o navegador lê
 * do disco sob demanda). `signal` interrompe entre entradas.
 */
export async function walkDirectory(
  handle: DirectoryHandleLike,
  signal?: { readonly aborted: boolean },
): Promise<FileTree> {
  const tree = new Map<string, FileLike>();
  const walk = async (dir: DirectoryHandleLike, prefix: string): Promise<void> => {
    for await (const entry of dir.values()) {
      if (signal?.aborted) return;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.kind === 'file') tree.set(path, await entry.getFile());
      else await walk(entry, path);
    }
  };
  await walk(handle, '');
  return tree;
}

/** A subpasta `dir` de uma árvore (caminhos relativos a ela), sem diferenciar maiúsculas no nome da pasta. */
export function subTree(tree: FileTree, dir: string): FileTree {
  const prefix = `${(normalizeRelPath(dir) ?? '').toLowerCase()}/`;
  const out = new Map<string, FileLike>();
  for (const [path, f] of tree) if (path.toLowerCase().startsWith(prefix)) out.set(path.slice(prefix.length), f);
  return out;
}

/** Extensões de apresentação que o importador lê. */
export const PRESENTATION_RE = /\.(pptx|pptm|ppsx|ppsm)$/i;

/**
 * O que há numa PASTA DO JOGO (uma permissão só — F7_DESENHO §11): as apresentações (caminho relativo, em ordem
 * estável) e a pasta `Data/` (se houver). Qual apresentação é qual capítulo é decisão de quem chama (catálogo,
 * perfil ou o usuário no editor).
 */
export function describeGameFolder(tree: FileTree): { presentations: string[]; dataDir?: string } {
  const data = [...tree.keys()]
    .filter((p) => p.includes('/'))
    .map((p) => p.slice(0, p.indexOf('/')))
    .find((top) => top.toLowerCase() === 'data');
  const inData = (p: string): boolean => data !== undefined && p.startsWith(`${data}/`);
  // `~$Nome.pptm` = arquivo de trava do PowerPoint (o original está aberto), não uma apresentação
  const isLock = (p: string): boolean => (p.slice(p.lastIndexOf('/') + 1) || p).startsWith('~$');
  const presentations = sortedPaths(
    [...tree.keys()].filter((p) => PRESENTATION_RE.test(p) && !inData(p) && !isLock(p)),
  );
  return { presentations, ...(data ? { dataDir: data } : {}) };
}
