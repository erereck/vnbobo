// @vitest-environment node
/**
 * W16 (D 2 — pedido 10 da I2, `start.have`): o hospedeiro da importação (`src/import/host.ts`) manda no `start` o que o
 * destino já tem (`<id>.<ext>` → bytes, do `begin`) e o Worker da I1 (em processo) NÃO manda esses assets à página —
 * nenhuma mensagem `asset`, nenhum `ack`, nenhum envio ao escritor; o hospedeiro conta todos em `skipped` (e à parte em
 * `skippedInWorker`). Sem `have`, o `start` sai como antes (sem a chave). Projeto SINTÉTICO.
 */
import { describe, expect, it } from 'vitest';
import { hostImport, type WorkerLike } from '../src/import/host.ts';
import type { HostToWorker, WorkerToHost } from '../src/import/importer.ts';
import { memoryWriter } from '../src/import/writer.ts';
import { NOW_ISO, fileOf, generateDataDir, generatePptx, inProcessWorker, syntheticProfile } from './import-support.ts';

const GEN = generatePptx({ slides: 12, seed: 97, audioEvery: 3, audioBytes: 8 * 1024 });
const DATA = generateDataDir(97, 3);

const startOf = () => ({
  options: { projectId: 'h', title: 'H', profile: syntheticProfile(), nowIso: NOW_ISO },
  sources: [{ chapter: 'c1', title: 'C 1', name: 'h.pptx', file: fileOf(GEN.bytes, 'h.pptx') }],
  data: { name: 'Data', files: Object.entries(DATA).map(([path, b]) => ({ path, file: fileOf(b, path) })) },
  files: true,
});

/** O Worker em processo, contando o que vai e o que vem. */
function counted() {
  const base = inProcessWorker();
  const toWorker: HostToWorker[] = [];
  const fromWorker: WorkerToHost['type'][] = [];
  const worker: WorkerLike = {
    postMessage: (m, transfer) => {
      toWorker.push(m);
      base.postMessage(m, transfer);
    },
    addEventListener: ((type: 'message' | 'error', fn: (e: MessageEvent<WorkerToHost>) => void) => {
      if (type === 'error') return base.addEventListener('error', fn as unknown as (e: ErrorEvent) => void);
      base.addEventListener('message', (e) => {
        fromWorker.push(e.data.type);
        fn(e);
      });
    }) as WorkerLike['addEventListener'],
    terminate: () => base.terminate(),
  };
  return { worker, toWorker, fromWorker };
}

describe('W16 — hospedeiro com start.have', () => {
  it('o destino com TODOS os assets: o Worker não manda nenhum; nada vai ao escritor; tudo contado', async () => {
    const target = { projects: new Map<string, Map<string, Uint8Array>>() };
    const w = memoryWriter(target);
    await w.begin('h', 'new');
    const first = counted();
    const r1 = await hostImport({ createWorker: () => first.worker, start: startOf(), writer: w }).done;
    expect(r1.status).toBe('done');
    await w.finish();
    const start1 = first.toWorker.find((m) => m.type === 'start');
    expect(start1 && 'have' in start1).toBe(false); // sem `have`, o `start` de antes
    const assets = [...(target.projects.get('h') ?? [])].filter(([p]) => p.startsWith('assets/'));
    expect(assets.length).toBeGreaterThan(5);
    expect(first.fromWorker.filter((t) => t === 'asset')).toHaveLength(assets.length);

    const have = new Map(assets.map(([p, b]) => [p.slice('assets/'.length), b.length]));
    const sent: string[] = [];
    const again = counted();
    const r2 = await hostImport({
      createWorker: () => again.worker,
      start: startOf(),
      writer: { putText: async () => undefined, putAsset: async (id) => void sent.push(id) },
      have,
    }).done;
    expect(r2.status).toBe('done');
    const start2 = again.toWorker.find((m) => m.type === 'start');
    expect(start2 && 'have' in start2 ? start2.have : null).toEqual(Object.fromEntries(have));
    expect(again.fromWorker.filter((t) => t === 'asset')).toEqual([]); // nada atravessou para a página
    expect(again.toWorker.filter((m) => m.type === 'ack')).toEqual([]);
    expect(sent).toEqual([]);
    expect(r2.host.sent).toBe(0);
    expect(r2.host.skipped).toBe(have.size);
    expect(r2.host.skippedInWorker).toBe(have.size);
    expect(r2.host.skippedInWorkerBytes).toBe([...have.values()].reduce((a, b) => a + b, 0));
    if (r2.status === 'done' && r1.status === 'done') expect(r2.stats.media.have).toBe(have.size);
  });

  it('o destino com PARTE dos assets: só o que falta vai (uma vez cada)', async () => {
    const target = { projects: new Map<string, Map<string, Uint8Array>>() };
    const w = memoryWriter(target);
    await w.begin('h', 'new');
    await hostImport({ createWorker: () => inProcessWorker(), start: startOf(), writer: w }).done;
    await w.finish();
    const assets = [...(target.projects.get('h') ?? [])].filter(([p]) => p.startsWith('assets/'));
    const half = assets.filter((_, i) => i % 2 === 0);
    const have = new Map(half.map(([p, b]) => [p.slice('assets/'.length), b.length]));
    const sent: string[] = [];
    const r = await hostImport({
      createWorker: () => inProcessWorker(),
      start: startOf(),
      writer: { putText: async () => undefined, putAsset: async (id, ext) => void sent.push(`${id}.${ext}`) },
      have,
    }).done;
    expect(r.status).toBe('done');
    expect(sent.sort()).toEqual(
      assets
        .filter((_, i) => i % 2 === 1)
        .map(([p]) => p.slice('assets/'.length))
        .sort(),
    );
    expect(r.host.skipped).toBe(half.length);
    expect(r.host.skippedInWorker).toBe(half.length);
  });
});
