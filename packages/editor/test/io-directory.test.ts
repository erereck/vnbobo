// @vitest-environment node
/**
 * PASTA DO COMPUTADOR (`src/io/directory-source.ts`) com HANDLES FALSOS em memória (PLANO_F4 E02 — o
 * seletor nativo e o disco real não são automatizáveis; o OPFS do Edge fica no `e2e/E02-save-recover.ts`):
 * abrir → editar → salvar → reabrir igual; `move()` ausente cai na cópia; falha injetada em cada
 * operação da gravação reabre o antigo inteiro ou o novo inteiro; imagens por `createObjectURL` com
 * a variante reduzida das miniaturas; Novo projeto numa pasta não vazia vai para uma subpasta.
 */
import { describe, expect, it } from 'vitest';
import { serializeDocument, stableStringify } from '@vnbobo/format';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createDirectorySource, directoryFs } from '../src/io/directory-source.ts';
import { faultyFs, textBytes } from '../src/io/fs.ts';
import { createProjectInFolder } from '../src/io/new-project.ts';
import { openProjectInto } from '../src/io/open.ts';
import { saveProject } from '../src/io/save.ts';
import { fsSource, twoSectionFiles } from './io-support.ts';

// ---------------------------------------------------------------------------------------------
// FileSystemDirectoryHandle falso (o mínimo que o editor usa)
// ---------------------------------------------------------------------------------------------

type Node =
  { kind: 'file'; data: Uint8Array; lastModified: number } | { kind: 'directory'; entries: Map<string, Node> };

const notFound = (name: string): Error => Object.assign(new Error(`não existe: ${name}`), { name: 'NotFoundError' });

class FakeFile {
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

class FakeDir {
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
  async removeEntry(name: string): Promise<void> {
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

function folderWith(files: Record<string, string | Uint8Array>, withMove = true): FakeDir {
  const root = new FakeDir('MeuJogo', new Map(), withMove);
  for (const [path, content] of Object.entries(files)) {
    const parts = path.split('/');
    let dir = root.entries;
    for (const p of parts.slice(0, -1)) {
      let n = dir.get(p);
      if (!n) {
        n = { kind: 'directory', entries: new Map() };
        dir.set(p, n);
      }
      dir = (n as Extract<Node, { kind: 'directory' }>).entries;
    }
    dir.set(parts.at(-1)!, {
      kind: 'file',
      data: typeof content === 'string' ? textBytes(content) : content,
      lastModified: 0,
    });
  }
  return root;
}

function textOf(dir: FakeDir, path: string): string | null {
  const parts = path.split('/');
  let cur: Map<string, Node> = dir.entries;
  for (const p of parts.slice(0, -1)) {
    const n = cur.get(p);
    if (!n || n.kind !== 'directory') return null;
    cur = n.entries;
  }
  const f = cur.get(parts.at(-1)!);
  return f && f.kind === 'file' ? new TextDecoder().decode(f.data) : null;
}

const asHandle = (d: FakeDir): FileSystemDirectoryHandle => d as unknown as FileSystemDirectoryHandle;
const urls: string[] = [];
const fakeUrl = {
  createObjectURL: (b: Blob) => {
    const u = `blob:teste/${urls.length}-${b.size}`;
    urls.push(u);
    return u;
  },
  revokeObjectURL: () => undefined,
};

describe('pasta do computador (handles falsos)', () => {
  it('abrir → editar → salvar → reabrir: documento igual, bytes de serializeDocument, editor.json "owned"', async () => {
    for (const withMove of [true, false]) {
      const folder = folderWith(twoSectionFiles(), withMove);
      const source = createDirectorySource(asHandle(folder), { url: fakeUrl, fontCssBase: null });
      expect(source.key).toBe('dir:meujogo');
      expect(source.label).toBe('Pasta: MeuJogo');
      const store = createEditorStore();
      const r = await openProjectInto(store, source, { journal: null, lock: false });
      expect(r.errors).toEqual([]);
      store.getState().dispatch(setSlideNotes, { slide: 'demo.s259', notes: `na pasta (${withMove})` });
      const s = await saveProject(store);
      expect(s.status, `move: ${withMove}`).toBe('saved');
      expect(s.written).toEqual(['chapters/demo/fim.json', 'editor.json']);
      // sem `move()` (Chromium antigo), a troca é uma cópia + apagar o `.tmp`
      expect(textOf(folder, 'chapters/demo/fim.json.tmp')).toBeNull();
      expect(textOf(folder, '.novelo-save.json')).toBeNull();
      const doc = store.getState().doc!;
      expect(textOf(folder, 'chapters/demo/fim.json')).toBe(
        serializeDocument({
          format: 'novelo/1',
          chapter: 'demo',
          section: 'fim',
          slides: ['demo.s258', 'demo.s259'].map((id) => doc.slides[id]),
        }),
      );
      expect(JSON.parse(textOf(folder, 'editor.json')!).state).toBe('owned');
      const again = createEditorStore();
      await openProjectInto(again, createDirectorySource(asHandle(folder), { url: fakeUrl, fontCssBase: null }), {
        journal: null,
        lock: false,
      });
      expect(stableStringify(again.getState().doc!.slides)).toBe(stableStringify(doc.slides));
    }
  });

  it('falha injetada em CADA operação da gravação na pasta: reabrir dá o antigo inteiro ou o novo inteiro', async () => {
    const files = twoSectionFiles();
    let k = 0;
    let completed = 0;
    for (; k < 40; k++) {
      const folder = folderWith(files);
      const flaky = faultyFs(directoryFs(asHandle(folder)), k);
      const store = createEditorStore();
      await openProjectInto(store, fsSource(flaky, `pasta-${k}`), { journal: null, lock: false });
      store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'novo' });
      store.getState().dispatch(setSlideNotes, { slide: 'demo.s259', notes: 'novo' });
      const r = await saveProject(store);
      // reabrir SEM o embrulho: a recuperação pelo disco conclui ou desfaz
      const again = createEditorStore();
      const o = await openProjectInto(
        again,
        createDirectorySource(asHandle(folder), { url: fakeUrl, fontCssBase: null }),
        {
          journal: null,
          lock: false,
        },
      );
      expect(o.errors, `k=${k}`).toEqual([]);
      const notes = [
        again.getState().doc!.slides['demo.s256']!.notes,
        again.getState().doc!.slides['demo.s259']!.notes,
      ];
      expect([JSON.stringify([undefined, undefined]), JSON.stringify(['novo', 'novo'])], `k=${k}`).toContain(
        JSON.stringify(notes),
      );
      if (r.status === 'saved' && !flaky.failed()) {
        completed++;
        break;
      }
      expect(r.status).toBe('failed');
      expect(r.message).toMatch(/falha injetada/);
    }
    expect(completed).toBe(1);
    expect(k).toBeGreaterThan(4);
  });

  it('imagens: URL de objeto do ARQUIVO (sem ler para a memória) e a variante reduzida das miniaturas', async () => {
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
    const files = twoSectionFiles((p) => {
      p.assets = {
        '0123456789abcdef': {
          kind: 'image',
          mime: 'image/png',
          file: 'assets/0123456789abcdef.png',
          bytes: png.length,
          originalName: 'a.png',
          origin: [{ file: 'a.png' }],
        },
      };
    });
    const folder = folderWith({ ...files, 'assets/0123456789abcdef.png': png });
    const shrunk: number[] = [];
    const source = createDirectorySource(asHandle(folder), {
      url: fakeUrl,
      fontCssBase: null,
      shrink: async (_f, w) => (shrunk.push(w), new Blob([new Uint8Array(3)])),
    });
    await source.prepare(JSON.parse(files['project.json']!));
    const full = source.imageUrl({ asset: '0123456789abcdef' });
    expect(full).toMatch(/^blob:teste\//);
    expect(source.imageUrl({ asset: '0123456789abcdef' })).toBe(full); // uma URL só por arquivo
    // miniatura: na 1ª vez a original (a reduzida fica pronta para a próxima), depois a reduzida
    expect(source.imageUrl({ asset: '0123456789abcdef' }, undefined, { maxWidthPx: 160 })).toBe(full);
    await new Promise((r) => setTimeout(r, 0));
    const thumb = source.imageUrl({ asset: '0123456789abcdef' }, undefined, { maxWidthPx: 160 });
    expect(thumb).not.toBe(full);
    expect(shrunk).toEqual([160]);
    expect(source.imageUrl({ asset: 'ffffffffffffffff' })).toBe(''); // asset que não está na pasta
    source.dispose?.();
  });

  it('Novo projeto numa pasta NÃO vazia vai para uma subpasta com o nome do projeto', async () => {
    const folder = folderWith({ 'outra coisa.txt': 'x' });
    const created = await createProjectInFolder('em-branco', asHandle(folder), { id: 'meu-jogo', title: 'Meu jogo' });
    expect(textOf(folder, 'meu-jogo/project.json')).toContain('"id": "meu-jogo"');
    expect(created.source.kind).toBe('directory');
    const empty = folderWith({});
    await createProjectInFolder('em-branco', asHandle(empty), { id: 'outro', title: 'Outro' });
    expect(textOf(empty, 'project.json')).toContain('"id": "outro"');
  });
});
