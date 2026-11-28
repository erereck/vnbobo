/**
 * O lado Worker da importação no navegador (F7, I1 — F7_DESENHO §11): roda o núcleo (`importProjectCore`) sobre os
 * `File` escolhidos (lidos por fatias, SÓ LEITURA), com a pasta de dados por arquivos ou por handle, o perfil como
 * DADO, a mídia em FLUXO para o hospedeiro (bytes transferidos, com contrapressão por `ack`), progresso por slide e
 * cancelamento. Protocolo: `worker-protocol.ts`.
 *
 * `serveImportWorker(escopo)` liga o protocolo a um escopo — o `self` do Worker de referência (`worker.ts`, que só
 * chama isto) ou um falso nos testes. Importar este módulo não liga nada sozinho.
 *
 * Dono: I1 (F7).
 */
import { assertValidPatchFile, assertValidProfile } from '@vnbobo/format';
import type { AssetSink, DataDirSource } from './context.ts';
import { JS_DIGEST, webDigest } from './media/sha256.ts';
import {
  ImportCancelledError,
  ImportValidationError,
  importProjectCore,
  projectFiles,
  type ImportRunStats,
} from './pipeline.ts';
import { blobByteSource } from './pkg/zip-core.ts';
import { filesDataDir, walkDirectory, type FileLike } from './sources.ts';
import type { HostToWorker, WorkerDataDir, WorkerStart, WorkerToHost } from './worker-protocol.ts';

/** O pedaço do escopo de um Worker usado aqui (sem os tipos do DOM: o núcleo é puro). */
export interface WorkerScopeLike {
  postMessage(message: WorkerToHost, transfer?: ArrayBuffer[]): void;
  addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
}

/** Os bytes num `ArrayBuffer` só deles (transferível sem levar junto o resto de um buffer maior). */
function ownBuffer(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const exclusive = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
  return exclusive && bytes.buffer instanceof ArrayBuffer ? (bytes as Uint8Array<ArrayBuffer>) : bytes.slice();
}

/** O `have` do `start` (dado do hospedeiro): só as entradas `<id>.<ext>` → inteiro ≥ 0. */
export function haveOf(have: unknown): Map<string, number> | undefined {
  if (!have || typeof have !== 'object' || Array.isArray(have)) return undefined;
  const out = new Map<string, number>();
  for (const [k, v] of Object.entries(have as Record<string, unknown>))
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && /^[0-9a-f]{16}\.[a-z0-9]{1,8}$/.test(k))
      out.set(k, v);
  return out.size ? out : undefined;
}

async function dataDirOf(data: WorkerDataDir, signal: { readonly aborted: boolean }): Promise<DataDirSource> {
  if ('files' in data) return filesDataDir(data.name, new Map(data.files.map((f) => [f.path, f.file] as const)));
  const tree = await walkDirectory(data.handle, signal);
  return filesDataDir(data.name ?? data.handle.name, tree as ReadonlyMap<string, FileLike>);
}

/** Liga o protocolo da importação a um escopo (o `self` do Worker, ou um falso nos testes). */
export function serveImportWorker(scope: WorkerScopeLike): void {
  const signal = { aborted: false };
  const waiting = new Map<number, () => void>();
  let started = false;

  const post = (m: WorkerToHost, transfer?: ArrayBuffer[]): void =>
    transfer ? scope.postMessage(m, transfer) : scope.postMessage(m);

  const run = async (msg: WorkerStart): Promise<void> => {
    const t0 = performance.now();
    let seq = 0;
    const sink: AssetSink = {
      put(id, ext, bytes) {
        const n = ++seq;
        const own = ownBuffer(bytes);
        return new Promise<void>((resolve) => {
          waiting.set(n, resolve);
          post({ type: 'asset', seq: n, id, ext, bytes: own }, [own.buffer]);
        });
      },
    };
    try {
      const o = msg.options;
      // o que vem do hospedeiro é DADO: perfil e patches validados aqui também (um "Arquivo de perfil…" escolhido)
      const profile = assertValidProfile(o.profile);
      const patches = o.patches?.map((p) => assertValidPatchFile(p));
      const dataDir = msg.data ? await dataDirOf(msg.data, signal) : undefined;
      const have = haveOf(msg.have);
      const result = await importProjectCore({
        projectId: o.projectId,
        title: o.title,
        profile,
        ...(patches ? { patches } : {}),
        ...(o.keepDrafts ? { keepDrafts: true } : {}),
        ...(o.only ? { only: o.only } : {}),
        ...(o.nowIso ? { now: () => new Date(o.nowIso as string) } : {}),
        ...(o.retainLimit !== undefined ? { retainLimit: o.retainLimit } : {}),
        write: true,
        sources: msg.sources.map((s) => ({
          chapter: s.chapter,
          ...(s.title !== undefined ? { title: s.title } : {}),
          name: s.name,
          bytes: blobByteSource(s.file),
        })),
        ...(dataDir ? { dataDir } : {}),
        ...(have ? { have } : {}),
        sink,
        digest: webDigest() ?? JS_DIGEST,
        signal,
        onProgress: (p) => post({ type: 'progress', ...p }),
        log: (message) => post({ type: 'log', message }),
      });
      let files = 0;
      if (msg.files !== false) {
        // em UTF-8 e TRANSFERIDOS: o hospedeiro grava os bytes sem recodificar (pedido 10 da I2, W15)
        const enc = new TextEncoder();
        for (const f of projectFiles(result)) {
          const bytes = enc.encode(f.text);
          post({ type: 'file', path: f.path, bytes }, [bytes.buffer as ArrayBuffer]);
          files++;
        }
      }
      post({
        type: 'done',
        report: result.report,
        stats: result.stats as ImportRunStats,
        files,
        ms: Math.round(performance.now() - t0),
      });
    } catch (e) {
      if (e instanceof ImportCancelledError) post({ type: 'cancelled', ms: Math.round(performance.now() - t0) });
      else if (e instanceof ImportValidationError)
        post({ type: 'error', name: e.name, message: e.message, issues: [...e.issues] });
      else post({ type: 'error', name: (e as Error).name ?? 'Error', message: (e as Error).message ?? String(e) });
    }
  };

  scope.addEventListener('message', (ev) => {
    const msg = ev.data as HostToWorker;
    if (msg.type === 'ack') {
      const done = waiting.get(msg.seq);
      waiting.delete(msg.seq);
      done?.();
    } else if (msg.type === 'cancel') {
      signal.aborted = true;
      // quem esperava confirmação do escritor segue até o próximo ponto de parada
      for (const done of waiting.values()) done();
      waiting.clear();
    } else if (msg.type === 'start' && !started) {
      started = true;
      void run(msg);
    }
  });
}
