/**
 * W20: FileSystemDirectoryHandle FALSO em memória (o mínimo que o editor usa — o mesmo molde de `io-directory.test.ts`,
 * com `removeEntry(nome, { recursive })`): a raiz do OPFS dos "Projetos neste navegador" nos testes.
 */
import { textBytes } from '../src/io/fs.ts';

export type Node =
  { kind: 'file'; data: Uint8Array; lastModified: number } | { kind: 'directory'; entries: Map<string, Node> };

const notFound = (name: string): Error => Object.assign(new Error(`não existe: ${name}`), { name: 'NotFoundError' });

export class FakeFile {
  readonly kind = 'file';
  readonly name: string;
  private readonly parent: Map<string, Node>;
  private readonly withMove: boolean;
  constructor(name: string, parent: Map<string, Node>, withMove: boolean) {
    this.name = name;
    this.parent = parent;
    this.withMove = withMove;
  }
  private node(): Extract<Node, { kind: 'file' }> {
    const n = this.parent.get(this.name);
    if (!n || n.kind !== 'file') throw notFound(this.name);
    return n;
  }
  async getFile(): Promise<File> {
    const n = this.node();
    return new File([n.data as BlobPart], this.name, { lastModified: n.lastModified });
  }
  async createWritable() {
    const chunks: Uint8Array[] = [];
    const parent = this.parent;
    const name = this.name;
    return {
      async write(d: Uint8Array | Blob | string) {
        chunks.push(
          typeof d === 'string' ? textBytes(d) : d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : d,
        );
      },
      async close() {
        // como o `.crswap` do navegador: o arquivo só muda no `close`
        const size = chunks.reduce((n, c) => n + c.byteLength, 0);
        const data = new Uint8Array(size);
        let at = 0;
        for (const c of chunks) {
          data.set(c, at);
          at += c.byteLength;
        }
        parent.set(name, { kind: 'file', data, lastModified: Date.now() });
      },
      async abort() {
        chunks.length = 0;
      },
    };
  }
  get move(): ((dir: FakeDir, name: string) => Promise<void>) | undefined {
    if (!this.withMove) return undefined;
    return async (dir: FakeDir, name: string) => {
      const n = this.node();
      dir.entries.set(name, n);
      this.parent.delete(this.name);
    };
  }
  async isSameEntry(other: unknown): Promise<boolean> {
    return other instanceof FakeFile && other.name === this.name && other.parent === this.parent;
  }
}

export class FakeDir {
  readonly kind = 'directory';
  readonly name: string;
  readonly entries: Map<string, Node>;
  readonly withMove: boolean;
  constructor(name: string, entries: Map<string, Node> = new Map(), withMove = true) {
    this.name = name;
    this.entries = entries;
    this.withMove = withMove;
  }
  async getDirectoryHandle(name: string, o: { create?: boolean } = {}): Promise<FakeDir> {
    let n = this.entries.get(name);
    if (!n) {
      if (!o.create) throw notFound(name);
      n = { kind: 'directory', entries: new Map() };
      this.entries.set(name, n);
    }
    if (n.kind !== 'directory') throw Object.assign(new Error('não é pasta'), { name: 'TypeMismatchError' });
    return new FakeDir(name, n.entries, this.withMove);
  }
  async getFileHandle(name: string, o: { create?: boolean } = {}): Promise<FakeFile> {
    const n = this.entries.get(name);
    if (!n) {
      if (!o.create) throw notFound(name);
      this.entries.set(name, { kind: 'file', data: new Uint8Array(), lastModified: Date.now() });
    } else if (n.kind !== 'file') throw Object.assign(new Error('não é arquivo'), { name: 'TypeMismatchError' });
    return new FakeFile(name, this.entries, this.withMove);
  }
  async removeEntry(name: string, _o?: { recursive?: boolean }): Promise<void> {
    if (!this.entries.delete(name)) throw notFound(name);
  }
  async *values(): AsyncIterable<FakeDir | FakeFile> {
    for (const [name, n] of this.entries)
      yield n.kind === 'directory'
        ? new FakeDir(name, n.entries, this.withMove)
        : new FakeFile(name, this.entries, this.withMove);
  }
  async isSameEntry(other: unknown): Promise<boolean> {
    return other instanceof FakeDir && other.entries === this.entries;
  }
}

export const asHandle = (d: FakeDir): FileSystemDirectoryHandle => d as unknown as FileSystemDirectoryHandle;

/** Uma raiz vazia (o "OPFS"). */
export const emptyRoot = (): FakeDir => new FakeDir('', new Map());
