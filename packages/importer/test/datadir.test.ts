/**
 * I1 (F7): a pasta do jogo e a pasta de dados como `DataDirSource` â€” Node (`nodeDataDir`, a mesma listagem do
 * `localDataFiles` de sempre), arquivos de um `<input webkitdirectory>` (`fileTreeFromInput` + `filesDataDir`),
 * handle sÃ³ leitura (`walkDirectory`, com um handle FALSO aqui; o de verdade no Edge â€” e2e) e memÃ³ria. A ORDEM da
 * listagem Ã© a do Node em todas (a mÃºsica e as imagens pegam o 1Âº arquivo que casa: ordem diferente = projeto
 * diferente).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { serializeDocument } from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import {
  bufferByteSource,
  describeGameFolder,
  fileTreeFromInput,
  filesDataDir,
  importProject as importCore,
  memoryDataDir,
  normalizeRelPath,
  subTree,
  walkDirectory,
  type DirectoryHandleLike,
  type FileHandleLike,
  type FileLike,
} from '../src/core.ts';
import { NODE_DIGEST, localDataFiles, nodeDataDir } from '../src/index.ts';
import { generateDataDir, generatePptx, syntheticProfile } from './gen/pptx.ts';

const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-i1-datadir-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** Nomes que testam a ordem (maiÃºsculas, acentos, dÃ­gitos, subpastas). */
const NAMES: Record<string, string> = {
  'b.lab': 'b',
  'C.lab': 'C',
  'a/zeta.png': 'z',
  'a/Ãrvore.png': 'arv',
  'a/arvore.png': 'arv2',
  'Musicas/10 tema.mp3': '10',
  'Musicas/2 tema.mp3': '2',
  'Musicas/sub/x.mp3': 'x',
  'Ã§.txt': 'c',
};
const bytesOf = (s: string): Uint8Array => new TextEncoder().encode(s);

function writeTree(root: string, files: Record<string, string>): void {
  for (const [p, v] of Object.entries(files)) {
    const f = join(root, ...p.split('/'));
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, v);
  }
}

/** Handle FALSO (o pedaÃ§o de `FileSystemDirectoryHandle` que o nÃºcleo usa), em ordem embaralhada. */
function fakeHandle(name: string, files: Record<string, Uint8Array>): DirectoryHandleLike {
  type Node = { dirs: Map<string, Node>; files: Map<string, FileLike> };
  const root: Node = { dirs: new Map(), files: new Map() };
  for (const [p, b] of Object.entries(files).reverse()) {
    const parts = p.split('/');
    let cur = root;
    for (const d of parts.slice(0, -1)) {
      if (!cur.dirs.has(d)) cur.dirs.set(d, { dirs: new Map(), files: new Map() });
      cur = cur.dirs.get(d) as Node;
    }
    cur.files.set(parts.at(-1) as string, new File([b as Uint8Array<ArrayBuffer>], parts.at(-1) as string));
  }
  const handleOf = (n: string, node: Node): DirectoryHandleLike => ({
    kind: 'directory',
    name: n,
    async *values() {
      for (const [fn, f] of node.files) yield { kind: 'file', name: fn, getFile: async () => f } as FileHandleLike;
      for (const [dn, d] of node.dirs) yield handleOf(dn, d);
    },
  });
  return handleOf(name, root);
}

describe('caminhos relativos', () => {
  it('normaliza `\\` e `./`; recusa `..` e caminho absoluto', () => {
    expect(normalizeRelPath('a\\b/./c.png')).toBe('a/b/c.png');
    expect(normalizeRelPath('../fora.txt')).toBeUndefined();
    expect(normalizeRelPath('a/../../b')).toBeUndefined();
    expect(normalizeRelPath('C:/Windows/x')).toBeUndefined();
  });
});

describe('pasta de dados no Node', () => {
  const dir = join(tmp, 'Data');
  writeTree(dir, NAMES);

  it(
    'nodeDataDir lista e lÃª como o localDataFiles (a mesma ordem); nada fora da pasta',
    { timeout: 60_000 },
    async () => {
      const legacy = localDataFiles(dir);
      const src = nodeDataDir(dir);
      expect(await src.list()).toEqual(legacy.list());
      expect(src.name).toBe('Data');
      for (const p of legacy.list()) {
        expect(src.readSync?.(p)).toEqual(legacy.read(p));
        expect(await src.read(p)).toEqual(legacy.read(p));
      }
      expect(await src.read('../fora.txt')).toBeUndefined();
      expect(src.readSync?.('../fora.txt')).toBeUndefined();
    },
  );

  it('arquivos do navegador (`File`) e handle: a MESMA ordem do Node', { timeout: 60_000 }, async () => {
    const expected = localDataFiles(dir).list();
    const files = Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [k, bytesOf(v)]));
    const viaHandle = filesDataDir('Data', await walkDirectory(fakeHandle('Data', files)));
    expect(await viaHandle.list()).toEqual(expected);
    expect(await viaHandle.read('a/zeta.png')).toEqual(bytesOf('z'));
    expect(await viaHandle.read('../x')).toBeUndefined();
    // Node nÃ£o tem `FileReaderSync`: sem leitura sÃ­ncrona (o nÃºcleo prÃ©-carrega)
    expect(viaHandle.readSync).toBeUndefined();
    expect(await memoryDataDir('Data', files).list()).toEqual(expected);
  });
});

describe('arquivos de <input webkitdirectory>', () => {
  it('caminhos relativos Ã  pasta escolhida; a pasta do jogo: apresentaÃ§Ãµes (sem trava `~$`) e Data/', () => {
    const f = (path: string): FileLike & { webkitRelativePath: string } =>
      Object.assign(new File([bytesOf(path) as Uint8Array<ArrayBuffer>], path.split('/').at(-1) as string), {
        webkitRelativePath: path,
      });
    const { name, tree } = fileTreeFromInput([
      f('Jogo/Menu.ppsm'),
      f('Jogo/Episodios/Cap (2).pptm'),
      f('Jogo/Episodios/Cap (1).pptm'),
      f('Jogo/Episodios/~$Cap (1).pptm'),
      f('Jogo/Data/Musicas/a.mp3'),
      f('Jogo/Data/velho.pptx'),
      f('Jogo/Leiame.txt'),
    ]);
    expect(name).toBe('Jogo');
    expect([...tree.keys()]).toContain('Episodios/Cap (1).pptm');
    expect(describeGameFolder(tree)).toEqual({
      presentations: ['Episodios/Cap (1).pptm', 'Episodios/Cap (2).pptm', 'Menu.ppsm'],
      dataDir: 'Data',
    });
    expect([...subTree(tree, 'data').keys()].sort()).toEqual(['Musicas/a.mp3', 'velho.pptx']);
  });

  it('com `FileReaderSync` (Worker), a pasta ganha leitura sÃ­ncrona', () => {
    const store = new Map<unknown, ArrayBuffer>();
    const g = globalThis as { FileReaderSync?: unknown };
    g.FileReaderSync = class {
      readAsArrayBuffer(b: unknown): ArrayBuffer {
        return store.get(b) as ArrayBuffer;
      }
    };
    try {
      const file = new File([bytesOf('abc') as Uint8Array<ArrayBuffer>], 'x.lab');
      store.set(file, bytesOf('abc').buffer as ArrayBuffer);
      const src = filesDataDir('Data', new Map([['x.lab', file]]));
      expect(src.readSync?.('x.lab')).toEqual(bytesOf('abc'));
      expect(src.readSync?.('y.lab')).toBeUndefined();
    } finally {
      delete g.FileReaderSync;
    }
  });
});

describe('o nÃºcleo com a pasta de dados por handle = por memÃ³ria = pela pasta do Node', () => {
  it('mesmo projeto, mesmas tabelas', { timeout: 60_000 }, async () => {
    const gen = generatePptx({ slides: 8, seed: 5 });
    const data = generateDataDir(5, 5);
    const dir = join(tmp, 'Data2');
    for (const [p, b] of Object.entries(data)) {
      const f = join(dir, ...p.split('/'));
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, b);
    }
    const run = async (dataDir: Parameters<typeof importCore>[0]['dataDir']) =>
      importCore({
        projectId: 'pasta',
        title: 'Pasta',
        profile: syntheticProfile(),
        sources: [{ chapter: 'c1', name: 'pasta.pptx', bytes: bufferByteSource(gen.bytes) }],
        ...(dataDir ? { dataDir } : {}),
        digest: NODE_DIGEST,
        now: () => new Date('2026-10-17T00:00:00Z'),
      });
    const a = await run(memoryDataDir('Data', data));
    const b = await run(filesDataDir('Data', await walkDirectory(fakeHandle('Data', data))));
    const c = await run(nodeDataDir(dir));
    expect(a.project.tables).toHaveLength(1);
    expect(serializeDocument(b.project)).toBe(serializeDocument(a.project));
    expect(serializeDocument(c.project)).toBe(serializeDocument(a.project));
    expect(serializeDocument(b.data)).toBe(serializeDocument(a.data));
  });
});
