/**
 * W16 (D 2 — pedido 10 da I2, `start.have`): o que o DESTINO já tem (`<id>.<ext>` → bytes) não sai do importador. No
 * núcleo: o asset novo que o destino tem (mesmo nome, mesmo tamanho) não vai ao `sink` nem é RELIDO da pasta de dados
 * (`stats.media.have`); o projeto sai IGUAL. No Worker (escopo falso): `start.have` → nenhuma mensagem `asset` desses,
 * os mesmos arquivos de texto. Entrada estranha no `have` (tamanho errado, extensão outra, valor que não é número) não
 * pula nada. Tudo com o gerador SINTÉTICO.
 */
import { createHash } from 'node:crypto';
import { assetIdFromDigestHex, serializeDocument } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  bufferByteSource,
  importProject as importCore,
  memoryDataDir,
  projectFiles,
  serveImportWorker,
  type AssetSink,
  type CoreImportOptions,
  type DataDirSource,
  type FileLike,
  type HostToWorker,
  type ImportResult,
  type WorkerStart,
  type WorkerToHost,
} from '../src/core.ts';
import { NODE_DIGEST } from '../src/index.ts';
import { haveOf } from '../src/worker-serve.ts';
import { generateDataDir, generatePptx, syntheticProfile } from './gen/pptx.ts';

const NOW_ISO = '2026-10-22T00:00:00.000Z';
const GEN = generatePptx({ slides: 24, seed: 61, audioEvery: 4, audioBytes: 12 * 1024 });
const DATA = generateDataDir(61, 6);

/** A pasta de dados sintética contando as leituras assíncronas (a RELEITURA para o sink usa `read`). */
function countingDataDir(): { dir: DataDirSource; reads: () => number } {
  const src = memoryDataDir('Data', DATA);
  let reads = 0;
  return {
    dir: {
      name: src.name,
      list: () => src.list(),
      readSync: (p) => src.readSync?.(p),
      read: async (p) => {
        reads++;
        return src.read(p);
      },
    },
    reads: () => reads,
  };
}

function opts(extra: Partial<CoreImportOptions> = {}): CoreImportOptions {
  return {
    projectId: 'tem',
    title: 'Tem',
    profile: syntheticProfile(),
    sources: [{ chapter: 'c1', name: 'tem.pptx', bytes: bufferByteSource(GEN.bytes) }],
    dataDir: memoryDataDir('Data', DATA),
    digest: NODE_DIGEST,
    now: () => new Date(NOW_ISO),
    ...extra,
  };
}

function recordingSink(): { sink: AssetSink; got: Map<string, Uint8Array> } {
  const got = new Map<string, Uint8Array>();
  return { sink: { put: (id, ext, bytes) => void got.set(`${id}.${ext}`, bytes) }, got };
}

/** O `have` de um projeto já gravado: `assets/<id>.<ext>` → bytes. */
const haveFrom = (r: ImportResult): Map<string, number> =>
  new Map(Object.values(r.project.assets).map((a) => [a.file.slice('assets/'.length), a.bytes]));

describe('W16 — start.have no núcleo', () => {
  it('o que o destino tem não vai ao sink nem é relido; o projeto sai igual', { timeout: 60_000 }, async () => {
    const first = recordingSink();
    const d1 = countingDataDir();
    const a = await importCore(opts({ sink: first.sink, dataDir: d1.dir }));
    const have = haveFrom(a);
    expect(have.size).toBeGreaterThan(10);
    expect(first.got.size).toBe(have.size);
    expect(a.stats?.media.reread).toBeGreaterThan(0); // os ícones da pasta de dados foram relidos para o sink
    expect(d1.reads()).toBeGreaterThan(0);

    const again = recordingSink();
    const d2 = countingDataDir();
    const b = await importCore(opts({ sink: again.sink, dataDir: d2.dir, have }));
    expect(again.got.size).toBe(0);
    expect(b.stats?.media.puts).toBe(0);
    expect(b.stats?.media.have).toBe(have.size);
    expect(b.stats?.media.haveBytes).toBe([...have.values()].reduce((x, y) => x + y, 0));
    expect(b.stats?.media.reread).toBe(0);
    expect(d2.reads()).toBe(0); // nenhuma releitura da pasta de dados
    expect(b.stats?.media.maxRetained).toBe(0);
    expect(serializeDocument(b.project)).toBe(serializeDocument(a.project));
    expect(serializeDocument(b.sections)).toBe(serializeDocument(a.sections));
  });

  it('só o que bate (nome E tamanho) é pulado; o resto vai, uma vez cada', { timeout: 60_000 }, async () => {
    const a = await importCore(opts({ sink: recordingSink().sink }));
    const all = [...haveFrom(a)];
    const kept = all.filter((_, i) => i % 2 === 0);
    const have = new Map(kept);
    // tamanho diferente e extensão diferente: o destino NÃO tem esses bytes → vão
    const [wrongSize, wrongExt] = all.filter((_, i) => i % 2 === 1);
    have.set(wrongSize![0], wrongSize![1] + 1);
    have.set(`${wrongExt![0].split('.')[0]}.xyz`, wrongExt![1]);
    const r = recordingSink();
    const b = await importCore(opts({ sink: r.sink, have }));
    expect(b.stats?.media.have).toBe(kept.length);
    expect([...r.got.keys()].sort()).toEqual(
      all
        .filter((_, i) => i % 2 === 1)
        .map(([k]) => k)
        .sort(),
    );
    for (const [k, bytes] of r.got)
      expect(assetIdFromDigestHex(createHash('sha256').update(bytes).digest('hex'))).toBe(k.split('.')[0]);
    expect(serializeDocument(b.project)).toBe(serializeDocument(a.project));
  });

  it('sem sink o `have` não muda nada (só converte)', { timeout: 60_000 }, async () => {
    const a = await importCore(opts());
    const b = await importCore(opts({ have: haveFrom(a) }));
    expect(b.stats?.media.have).toBe(0);
    expect(serializeDocument(b.project)).toBe(serializeDocument(a.project));
  });

  it('haveOf: só `<16 hex>.<ext>` → inteiro ≥ 0 (o resto é ignorado)', () => {
    expect(haveOf(undefined)).toBeUndefined();
    expect(haveOf([1, 2])).toBeUndefined();
    expect(haveOf({})).toBeUndefined();
    const m = haveOf({
      '0123456789abcdef.png': 10,
      '0123456789abcdef.m4a': 0,
      'x.png': 3,
      '0123456789abcdef.png.part': 1,
      '0123456789abcdefxpng': 4,
      '0123456789ABCDEF.png': 2,
      'fedcba9876543210.wav': -1,
      'fedcba9876543211.wav': 1.5,
      'fedcba9876543212.wav': '7',
    });
    expect([...(m ?? [])]).toEqual([
      ['0123456789abcdef.png', 10],
      ['0123456789abcdef.m4a', 0],
    ]);
  });
});

const fileOf = (b: Uint8Array, name: string): FileLike => new File([b as Uint8Array<ArrayBuffer>], name);

/** Escopo falso do Worker (o mesmo molde do `core-worker.test.ts`). */
function runWorker(start: WorkerStart): Promise<{
  done: Extract<WorkerToHost, { type: 'done' | 'error' }>;
  assets: string[];
  files: Map<string, string>;
}> {
  const assets: string[] = [];
  const files = new Map<string, string>();
  return new Promise((resolve) => {
    let listener: ((ev: { data: unknown }) => void) | undefined;
    const send = (m: HostToWorker): void => queueMicrotask(() => listener?.({ data: m }));
    serveImportWorker({
      postMessage: (m) =>
        queueMicrotask(() => {
          if (m.type === 'asset') {
            assets.push(`${m.id}.${m.ext}`);
            send({ type: 'ack', seq: m.seq });
          } else if (m.type === 'file') files.set(m.path, new TextDecoder().decode(m.bytes));
          else if (m.type === 'done' || m.type === 'error') resolve({ done: m, assets, files });
        }),
      addEventListener: (_t, l) => void (listener = l),
    });
    send(start);
  });
}

const startOf = (have?: Record<string, number>): WorkerStart => ({
  type: 'start',
  options: { projectId: 'tem', title: 'Tem', profile: syntheticProfile(), nowIso: NOW_ISO },
  sources: [{ chapter: 'c1', name: 'tem.pptx', file: fileOf(GEN.bytes, 'tem.pptx') }],
  data: {
    name: 'Data',
    files: Object.entries(DATA).map(([path, b]) => ({ path, file: fileOf(b, path.split('/').at(-1) as string) })),
  },
  ...(have ? { have } : {}),
});

describe('W16 — start.have no protocolo do Worker', () => {
  it(
    'nenhuma mensagem `asset` do que o destino tem; os mesmos arquivos; contados no done',
    { timeout: 60_000 },
    async () => {
      const a = await runWorker(startOf());
      expect(a.done.type).toBe('done');
      expect(a.assets.length).toBeGreaterThan(10);
      const direct = await importCore(opts());
      const have = Object.fromEntries(haveFrom(direct));
      expect(Object.keys(have).sort()).toEqual([...a.assets].sort());

      const b = await runWorker(startOf(have));
      expect(b.done.type).toBe('done');
      expect(b.assets).toEqual([]);
      if (b.done.type !== 'done' || a.done.type !== 'done') return;
      expect(b.done.stats.media.have).toBe(a.assets.length);
      expect(b.done.stats.media.puts).toBe(0);
      expect([...b.files.keys()]).toEqual([...a.files.keys()]);
      const noDuration = (t: string): string =>
        t.replace(/"durationMs": \d+/g, '"durationMs": 0').replace(/[\d.]+ ms</g, '0 ms<');
      for (const [p, t] of a.files) expect(noDuration(b.files.get(p) as string), p).toBe(noDuration(t));
      // os arquivos do Worker com `have` = os do núcleo (nada do projeto depende do que o destino tem)
      expect([...b.files.keys()]).toEqual(projectFiles(direct).map((f) => f.path));
    },
  );

  it(
    '`have` com lixo do hospedeiro: o que não é `<id>.<ext>` → número ≥ 0 não pula nada',
    { timeout: 60_000 },
    async () => {
      const a = await runWorker(startOf());
      const junk = Object.fromEntries(a.assets.map((k) => [k, 'muito'])) as unknown as Record<string, number>;
      const b = await runWorker(startOf(junk));
      expect(b.done.type).toBe('done');
      expect([...b.assets].sort()).toEqual([...a.assets].sort());
    },
  );
});
