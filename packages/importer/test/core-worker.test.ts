/**
 * I1 (F7): o protocolo do Worker de importação (`worker-protocol.ts`, `serveImportWorker`) num escopo FALSO no Node
 * — o mesmo código que o Worker de referência (`worker.ts`) liga ao `self` no navegador (o Edge de verdade é o e2e).
 * `start` com os `File` do jogo e a pasta de dados (arquivos ou handle) → `progress` por slide, `asset` (bytes
 * transferidos, com `ack`), `file` (os textos do projeto = `projectFiles`), `done`; `cancel` → `cancelled`; pacote
 * quebrado → `error`.
 */
import { createHash } from 'node:crypto';
import { assetIdFromDigestHex } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  bufferByteSource,
  importProject as importCore,
  memoryDataDir,
  projectFiles,
  serveImportWorker,
  type DirectoryHandleLike,
  type FileLike,
  type HostToWorker,
  type WorkerStart,
  type WorkerToHost,
} from '../src/core.ts';
import { generateDataDir, generatePptx, syntheticProfile } from './gen/pptx.ts';

const NOW_ISO = '2026-10-17T00:00:00.000Z';
const GEN = generatePptx({ slides: 30, seed: 31, audioEvery: 6, audioBytes: 16 * 1024 });
const DATA = generateDataDir(31, 4);
const file = (b: Uint8Array, name: string): FileLike => new File([b as Uint8Array<ArrayBuffer>], name);

/** Escopo falso: o que o Worker posta chega ao hospedeiro numa microtarefa; o hospedeiro manda com `send`. */
function harness(onMessage: (m: WorkerToHost, send: (m: HostToWorker) => void) => void) {
  let listener: ((ev: { data: unknown }) => void) | undefined;
  const send = (m: HostToWorker): void => queueMicrotask(() => listener?.({ data: m }));
  serveImportWorker({
    postMessage: (m) => queueMicrotask(() => onMessage(m, send)),
    addEventListener: (_t, l) => void (listener = l),
  });
  return send;
}

function start(extra: Partial<WorkerStart> = {}): WorkerStart {
  return {
    type: 'start',
    options: { projectId: 'w', title: 'W', profile: syntheticProfile(), nowIso: NOW_ISO, retainLimit: 64 * 1024 },
    sources: [{ chapter: 'c1', title: 'Cap. 1', name: 'w.pptx', file: file(GEN.bytes, 'w.pptx') }],
    data: {
      name: 'Data',
      files: Object.entries(DATA).map(([path, b]) => ({ path, file: file(b, path.split('/').at(-1) as string) })),
    },
    ...extra,
  };
}

const noDuration = (t: string): string =>
  t.replace(/"durationMs": \d+/g, '"durationMs": 0').replace(/[\d.]+ ms</g, '0 ms<');

describe('Worker de importação (protocolo, escopo falso)', () => {
  it(
    'importa: progresso por slide, assets transferidos com ack, arquivos = projectFiles do núcleo, done',
    { timeout: 60_000 },
    async () => {
      const assets = new Map<string, Uint8Array>();
      const files = new Map<string, string>();
      const progress: number[] = [];
      const done = await new Promise<Extract<WorkerToHost, { type: 'done' | 'error' }>>((resolve) => {
        const send = harness((m, reply) => {
          if (m.type === 'progress') progress.push(m.slide);
          else if (m.type === 'asset') {
            assets.set(m.id, m.bytes);
            setTimeout(() => reply({ type: 'ack', seq: m.seq }), 1);
          } else if (m.type === 'file') files.set(m.path, new TextDecoder().decode(m.bytes));
          else if (m.type === 'done' || m.type === 'error') resolve(m);
        });
        send(start());
      });
      expect(done.type).toBe('done');
      if (done.type !== 'done') return;
      expect(progress).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
      expect(done.stats.media.maxRetained).toBeLessThanOrEqual(64 * 1024);
      expect(done.files).toBe(files.size);
      for (const [id, b] of assets) expect(assetIdFromDigestHex(createHash('sha256').update(b).digest('hex'))).toBe(id);
      // a mesma importação direto no núcleo dá os mesmos arquivos e os mesmos assets
      const direct = await importCore({
        projectId: 'w',
        title: 'W',
        profile: syntheticProfile(),
        now: () => new Date(NOW_ISO),
        sources: [{ chapter: 'c1', title: 'Cap. 1', name: 'w.pptx', bytes: bufferByteSource(GEN.bytes) }],
        dataDir: memoryDataDir('Data', DATA),
      });
      const want = projectFiles(direct);
      expect([...files.keys()]).toEqual(want.map((f) => f.path));
      for (const f of want) expect(noDuration(files.get(f.path) as string), f.path).toBe(noDuration(f.text));
      for (const id of Object.keys(direct.project.assets)) expect(assets.has(id), id).toBe(true);
    },
  );

  it('a pasta de dados por HANDLE (só leitura) dá o mesmo projeto', { timeout: 60_000 }, async () => {
    const handle: DirectoryHandleLike = {
      kind: 'directory',
      name: 'Data',
      async *values() {
        const icons: DirectoryHandleLike = {
          kind: 'directory',
          name: 'Icones',
          async *values() {
            for (const [p, b] of Object.entries(DATA))
              if (p.startsWith('Icones/')) {
                const n = p.slice('Icones/'.length);
                yield { kind: 'file', name: n, getFile: async () => file(b, n) };
              }
          },
        };
        yield icons;
        yield {
          kind: 'file',
          name: 'Leiame.txt',
          getFile: async () => file(DATA['Leiame.txt'] as Uint8Array, 'Leiame.txt'),
        };
      },
    };
    const run = (data: WorkerStart['data']) =>
      new Promise<string>((resolve, reject) => {
        let project = '';
        const send = harness((m, reply) => {
          if (m.type === 'asset') reply({ type: 'ack', seq: m.seq });
          else if (m.type === 'file' && m.path === 'project.json') project = new TextDecoder().decode(m.bytes);
          else if (m.type === 'done') resolve(project);
          else if (m.type === 'error') reject(new Error(m.message));
        });
        send(start(data ? { data } : {}));
      });
    const viaFiles = await run(undefined);
    const viaHandle = await run({ handle });
    expect(viaHandle).toBe(viaFiles);
    expect(JSON.parse(viaHandle).tables).toHaveLength(1);
  });

  it('cancelar responde com `cancelled` (o slide em curso termina e para)', { timeout: 60_000 }, async () => {
    const t = await new Promise<{ type: string; atSlide: number; ms: number }>((resolve) => {
      let slides = 0;
      let sentAt = 0;
      const send = harness((m, reply) => {
        if (m.type === 'asset') reply({ type: 'ack', seq: m.seq });
        if (m.type === 'progress' && ++slides === 5) {
          sentAt = performance.now();
          reply({ type: 'cancel' });
        }
        if (m.type === 'cancelled' || m.type === 'done' || m.type === 'error')
          resolve({ type: m.type, atSlide: slides, ms: performance.now() - sentAt });
      });
      send(start());
    });
    expect(t.type).toBe('cancelled');
    expect(t.atSlide).toBeLessThanOrEqual(6);
    expect(t.ms).toBeLessThan(1000);
  });

  it('arquivo que não é .pptx → `error` com a mensagem (nada de `done`)', { timeout: 60_000 }, async () => {
    const m = await new Promise<WorkerToHost>((resolve) => {
      const send = harness((msg) => {
        if (msg.type === 'done' || msg.type === 'error') resolve(msg);
      });
      send(start({ sources: [{ chapter: 'c1', name: 'x.pptx', file: file(new Uint8Array(100), 'x.pptx') }] }));
    });
    expect(m.type).toBe('error');
    expect(m.type === 'error' && m.message).toMatch(/ZIP/);
  });

  it('perfil inválido vindo do hospedeiro → `error` (o Worker valida o dado)', { timeout: 60_000 }, async () => {
    const m = await new Promise<WorkerToHost>((resolve) => {
      const send = harness((msg) => {
        if (msg.type === 'done' || msg.type === 'error') resolve(msg);
      });
      const bad = start();
      bad.options.profile = { ...bad.options.profile, macros: 'nada' } as never;
      send(bad);
    });
    expect(m.type).toBe('error');
    expect(m.type === 'error' && m.message).toMatch(/[Pp]erfil/);
  });

  it(
    'W15 (pedido 10 da I2): cada `file` vai em UTF-8 com os bytes TRANSFERIDOS (nada de texto na thread principal)',
    {
      timeout: 60_000,
    },
    async () => {
      const posted: { m: WorkerToHost; transfer: readonly ArrayBuffer[] }[] = [];
      let listener: ((ev: { data: unknown }) => void) | undefined;
      const send = (m: HostToWorker): void => queueMicrotask(() => listener?.({ data: m }));
      await new Promise<void>((resolve) => {
        serveImportWorker({
          postMessage: (m, transfer) => {
            posted.push({ m, transfer: transfer ?? [] });
            if (m.type === 'asset') queueMicrotask(() => send({ type: 'ack', seq: m.seq }));
            if (m.type === 'done' || m.type === 'error') resolve();
          },
          addEventListener: (_t, l) => void (listener = l),
        });
        send(start());
      });
      const files = posted.filter((p) => p.m.type === 'file');
      expect(files.length).toBeGreaterThan(3);
      for (const { m, transfer } of files) {
        if (m.type !== 'file') continue;
        expect(m.bytes).toBeInstanceOf(Uint8Array);
        expect(transfer).toContain(m.bytes.buffer);
        expect(m.bytes.byteLength).toBe(m.bytes.buffer.byteLength); // o buffer inteiro é do arquivo (nada a mais vai junto)
      }
      const project = files.find((p) => p.m.type === 'file' && p.m.path === 'project.json')?.m;
      expect(project?.type === 'file' && JSON.parse(new TextDecoder().decode(project.bytes)).id).toBe('w');
    },
  );
});
