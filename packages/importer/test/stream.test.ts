/**
 * I1 (F7), critério (c): mídia em FLUXO. O núcleo entrega cada asset novo ao `AssetSink` assim que o registra (os
 * bytes passam a ser do escritor), espera o escritor quando o que está em trânsito passa do teto (contrapressão) e
 * nunca guarda os bytes; a pasta de dados vai por releitura (o passo síncrono das músicas não prende a mídia). A
 * entrada Node grava por um estágio e só põe no projeto depois da validação. Tudo com o gerador SINTÉTICO.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { assetIdFromDigestHex, serializeDocument, type Slide } from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ImportCancelledError,
  bufferByteSource,
  importProject as importCore,
  memoryDataDir,
  projectFiles,
  type AssetSink,
  type CoreImportOptions,
  type DataDirSource,
} from '../src/core.ts';
import { ImportValidationError, NODE_DIGEST, importProject, writeProject } from '../src/index.ts';
import { generateDataDir, generatePptx, syntheticProfile } from './gen/pptx.ts';

const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-i1-stream-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const NOW = (): Date => new Date('2026-10-17T00:00:00Z');
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/** 60 slides, imagem única em todos, áudio de 48 KiB a cada 3: ~1 MB de mídia em ~80 partes. */
const GEN = generatePptx({ slides: 60, seed: 21, imageSize: { w: 96, h: 64 }, audioEvery: 3, audioBytes: 48 * 1024 });
const DATA = generateDataDir(21, 8);

function opts(extra: Partial<CoreImportOptions> = {}): CoreImportOptions {
  return {
    projectId: 'fluxo',
    title: 'Fluxo',
    profile: syntheticProfile(),
    sources: [{ chapter: 'c1', name: 'fluxo.pptx', bytes: bufferByteSource(GEN.bytes) }],
    dataDir: memoryDataDir('Data', DATA),
    digest: NODE_DIGEST,
    now: NOW,
    ...extra,
  };
}

/** Escritor de teste: confirma cada entrega depois de `delayMs` (ou só quando liberado). */
function slowSink(delayMs: number) {
  const received = new Map<string, Uint8Array>();
  const puts: string[] = [];
  let held: (() => void)[] | null = null;
  const sink: AssetSink = {
    put(id, _ext, bytes) {
      puts.push(id);
      received.set(id, bytes);
      return new Promise<void>((resolve) => {
        if (held) held.push(resolve);
        else setTimeout(resolve, delayMs);
      });
    },
  };
  return {
    sink,
    received,
    puts,
    hold: () => void (held = []),
    release: () => {
      const list = held ?? [];
      held = null;
      for (const r of list) r();
    },
  };
}

describe('mídia em fluxo (núcleo)', () => {
  it(
    'cada asset novo vai UMA vez ao sink, com os bytes do seu hash; o projeto é o mesmo de sem sink',
    { timeout: 60_000 },
    async () => {
      const plain = await importCore(opts());
      const w = slowSink(1);
      const r = await importCore(opts({ sink: w.sink }));
      expect(serializeDocument(r.project)).toBe(serializeDocument(plain.project));
      expect(serializeDocument(r.sections)).toBe(serializeDocument(plain.sections));
      expect(new Set(w.puts).size).toBe(w.puts.length); // uma vez por AssetId
      for (const [id, b] of w.received) expect(assetIdFromDigestHex(sha(b))).toBe(id);
      for (const id of Object.keys(r.project.assets)) expect(w.received.has(id), id).toBe(true);
      expect(r.stats?.media.puts).toBe(w.puts.length);
      expect(r.stats?.media.retained).toBe(0); // tudo confirmado antes de entregar o resultado
      // sem sink: nada guardado, nada entregue
      expect(plain.stats?.media.puts).toBe(0);
      expect(plain.stats?.media.maxRetained).toBe(0);
    },
  );

  it('em trânsito nunca passa do teto (contrapressão), mesmo com o escritor lento', { timeout: 60_000 }, async () => {
    const limit = 96 * 1024;
    const w = slowSink(2);
    const r = await importCore(opts({ sink: w.sink, retainLimit: limit }));
    const largest = Math.max(...Object.values(r.project.assets).map((a) => a.bytes));
    expect(largest).toBeLessThan(limit);
    expect(r.stats?.media.maxRetained).toBeGreaterThan(0);
    expect(r.stats?.media.maxRetained).toBeLessThanOrEqual(limit);
    expect(r.stats?.media.putBytes).toBeGreaterThan(3 * limit); // o teto foi exercitado de verdade
  });

  it('escritor travado: o importador PARA e espera; liberado, termina', { timeout: 60_000 }, async () => {
    const w = slowSink(0);
    w.hold();
    let progress = 0;
    const p = importCore(opts({ sink: w.sink, retainLimit: 64 * 1024, onProgress: () => void progress++ }));
    await new Promise((r) => setTimeout(r, 300));
    const stuck = progress;
    expect(stuck).toBeLessThan(60);
    await new Promise((r) => setTimeout(r, 200));
    expect(progress).toBe(stuck); // parado esperando o escritor
    w.release();
    const timer = setInterval(() => w.release(), 5);
    try {
      const r = await p;
      expect(r.sections.flatMap((s) => s.slides)).toHaveLength(60);
    } finally {
      clearInterval(timer);
    }
  });

  it(
    'pasta de dados: releitura para o sink com leitura síncrona; sem ela, pré-carga — mesmo projeto',
    { timeout: 60_000 },
    async () => {
      const w1 = slowSink(0);
      const viaSync = await importCore(opts({ sink: w1.sink }));
      expect(viaSync.stats?.data).toMatchObject({ mode: 'sync', files: Object.keys(DATA).length });
      expect(viaSync.stats?.media.reread).toBe(8); // os 8 ícones de Data/Icones
      const src = memoryDataDir('Data', DATA);
      const asyncOnly: DataDirSource = { name: src.name, list: () => src.list(), read: (p) => src.read(p) };
      const w2 = slowSink(0);
      const viaPreload = await importCore(opts({ sink: w2.sink, dataDir: asyncOnly }));
      expect(viaPreload.stats?.data?.mode).toBe('preload');
      expect(viaPreload.stats?.media.reread).toBe(0);
      expect(serializeDocument(viaPreload.project)).toBe(serializeDocument(viaSync.project));
      expect([...w2.received.keys()].sort()).toEqual([...w1.received.keys()].sort());
    },
  );

  it(
    'com digest assíncrono, a pasta de dados é pré-hasheada (crypto.subtle fora do passo síncrono)',
    { timeout: 60_000 },
    async () => {
      const o = opts({ sink: slowSink(0).sink });
      delete o.digest; // padrão do núcleo: crypto.subtle + reserva pura
      const r = await importCore(o);
      expect(r.stats?.digest).toBe('subtle');
      expect(r.stats?.data?.prehashed).toBe(Object.keys(DATA).length);
      expect(r.stats?.media.digests.known).toBe(8);
      expect(r.stats?.media.digests.sync).toBe(0);
    },
  );

  it(
    'arquivo da pasta de dados trocado entre a leitura e a releitura → erro claro (nunca asset errado)',
    { timeout: 60_000 },
    async () => {
      const src = memoryDataDir('Data', DATA);
      const tampered: DataDirSource = {
        ...src,
        list: () => src.list(),
        readSync: (p) => src.readSync?.(p),
        read: async (p) => {
          const b = await src.read(p);
          if (b && p.startsWith('Icones/')) b[b.length - 1] = (b[b.length - 1] as number) ^ 0xff;
          return b;
        },
      };
      await expect(importCore(opts({ sink: slowSink(0).sink, dataDir: tampered }))).rejects.toThrow(/mudou durante/);
    },
  );

  it('falha do escritor interrompe a importação com o erro dele', { timeout: 60_000 }, async () => {
    let n = 0;
    const sink: AssetSink = {
      put: async () => {
        if (++n === 10) throw new Error('disco cheio (simulado)');
      },
    };
    await expect(importCore(opts({ sink }))).rejects.toThrow('disco cheio (simulado)');
  });

  it('cancelar: para no slide seguinte com ImportCancelledError', { timeout: 60_000 }, async () => {
    const signal = { aborted: false };
    let seen = 0;
    const t0 = performance.now();
    await expect(
      importCore(
        opts({
          signal,
          sink: slowSink(0).sink,
          onProgress: () => {
            if (++seen === 5) signal.aborted = true;
          },
        }),
      ),
    ).rejects.toBeInstanceOf(ImportCancelledError);
    expect(seen).toBe(5);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe('entrada Node: gravação pelo estágio', () => {
  const file = join(tmp, 'origem', 'fluxo.pptx');
  const dataDir = join(tmp, 'origem', 'Data');
  for (const [p, b] of Object.entries(DATA)) {
    const target = join(dataDir, ...p.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, b);
  }
  writeFileSync(file, GEN.bytes);

  it(
    'grava project/seções/relatório = projectFiles e SÓ os assets do projeto final; estágio removido',
    { timeout: 60_000 },
    async () => {
      const out = join(tmp, 'projeto');
      const r = await importProject({
        projectId: 'fluxo',
        title: 'Fluxo',
        profile: syntheticProfile(),
        sources: [{ chapter: 'c1', file }],
        dataDir,
        outDir: out,
        now: NOW,
      });
      for (const f of projectFiles(r)) expect(readFileSync(join(out, f.path), 'utf8'), f.path).toBe(f.text);
      const written = readdirSync(join(out, 'assets')).sort();
      expect(written).toEqual(
        Object.values(r.project.assets)
          .map((a) => a.file.slice('assets/'.length))
          .sort(),
      );
      for (const [id, a] of Object.entries(r.project.assets))
        expect(assetIdFromDigestHex(sha(readFileSync(join(out, a.file))))).toBe(id);
      expect(stagingWith(Object.keys(r.project.assets))).toEqual([]);
      // o caminho antigo (bytes na memória → writeProject) grava a MESMA árvore
      const legacy = join(tmp, 'projeto-antigo');
      const bytes = new Map(Object.entries(r.project.assets).map(([id, a]) => [id, readFileSync(join(out, a.file))]));
      await writeProject(legacy, r, bytes);
      expect(tree(legacy)).toEqual(tree(out));
    },
  );

  it(
    'reimportar por cima: assets que já estão no projeto não passam pelo estágio de novo',
    { timeout: 60_000 },
    async () => {
      const out = join(tmp, 'projeto');
      const seen: string[] = [];
      const r = await importProject({
        projectId: 'fluxo',
        title: 'Fluxo',
        profile: syntheticProfile(),
        sources: [{ chapter: 'c1', file }],
        dataDir,
        outDir: out,
        now: NOW,
        sink: { put: (id) => void seen.push(id) },
      });
      expect(seen.length).toBeGreaterThan(0); // o sink do chamador recebe tudo
      expect(readdirSync(join(out, 'assets'))).toHaveLength(Object.keys(r.project.assets).length);
    },
  );

  it('projeto inválido: nada gravado (nem os assets) e o estágio é removido', { timeout: 60_000 }, async () => {
    const out = join(tmp, 'invalido');
    const err = await importProject(
      {
        projectId: 'fluxo',
        title: 'Fluxo',
        profile: syntheticProfile(),
        sources: [{ chapter: 'c1', file }],
        outDir: out,
        now: NOW,
      },
      {
        onContext: (ctx) =>
          ctx.defer('quebra', (draft) => {
            const s = draft.sections[0]?.slides[0] as Slide;
            s.objects[0]!.on = { click: [{ do: 'goto', slide: 'c1.s999' }] };
          }),
      },
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ImportValidationError);
    expect(existsSync(out)).toBe(false);
    expect(stagingWith(Object.keys((err as ImportValidationError).result.project.assets))).toEqual([]);
  });
});

/** Pastas de estágio (`vnbobo-import-*`) que ainda têm algum asset DESTA importação (outras podem estar rodando). */
function stagingWith(ids: string[]): string[] {
  const mine = new Set(ids);
  return readdirSync(tmpdir())
    .filter((n) => n.startsWith('vnbobo-import-'))
    .filter((n) => {
      try {
        return readdirSync(join(tmpdir(), n)).some((f) => mine.has(f.slice(0, f.indexOf('.'))));
      } catch {
        return false;
      }
    });
}

function tree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!d.isFile()) continue;
    const rel = join(d.parentPath, d.name)
      .slice(root.length + 1)
      .replace(/\\/g, '/');
    out[rel] = sha(readFileSync(join(d.parentPath, d.name)));
  }
  return out;
}
