// @vitest-environment node
/**
 * IMPORTAR NO EDITOR (F7, I2) — as peças puras e o hospedeiro do Worker, sem servidor:
 *
 * - `plan.ts`: pasta do jogo (apresentações fora de `Data/`, sem as travas `~$` do PowerPoint, `Data/` achada),
 *   arquivos soltos, códigos/títulos padrão que acompanham a ordem, problemas que impedem importar, e o casamento da
 *   REIMPORTAÇÃO por nome + tamanho (I2 (h): noutra porta os handles somem e a pessoa escolhe de novo);
 * - `report.ts`: agrupado por código de `WARNING_CODES`, pior severidade primeiro, com o slide de cada caso;
 * - `host.ts` com o Worker da I1 EM PROCESSO: arquivos = `projectFiles` do núcleo, assets confirmados SÓ DEPOIS de
 *   gravados (contrapressão; fila ≤ `concurrency`), assets que o destino já tem não são enviados, cancelar (resposta
 *   do Worker ou `terminate` em 1 s), falha do escritor para o Worker;
 * - `writer.ts`: o escritor de PASTA DO COMPUTADOR (handle falso) — guarda dos originais (`resolve`, `.ppt*`, `Data/`),
 *   pasta temporária e troca no fim (`move` ou cópia com o `project.json` por último), descarte;
 * - `handles.ts`: permissão de LEITURA (pedido contado — 1 por sessão).
 */
import { assetIdFromDigestHex, type ImportReport } from '@vnbobo/format';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { bufferByteSource, importProject as importCore, memoryDataDir, projectFiles } from '../../importer/src/core.ts';
import { ensureRead, memoryOriginalsStore, originalsKey } from '../src/import/handles.ts';
import { hostImport, type WorkerLike } from '../src/import/host.ts';
import { CANCEL_GRACE_MS, type HostToWorker, type WorkerToHost } from '../src/import/importer.ts';
import {
  draftFromFiles,
  draftFromFolder,
  draftProblems,
  matchReimport,
  moveChapter,
  reimportDraft,
  renumberDefaults,
  titleFromName,
  treeEntries,
  workerStart,
} from '../src/import/plan.ts';
import { isImportPath, parseWorkDir } from '../src/import/protocol.ts';
import { reportGroups, reportSummary } from '../src/import/report.ts';
import { folderWriter, memoryWriter, type DirHandleLike, type FileHandleLike } from '../src/import/writer.ts';
import { NOW_ISO, fileOf, generateDataDir, generatePptx, inProcessWorker, syntheticProfile } from './import-support.ts';

const GEN = generatePptx({ slides: 16, seed: 81, audioEvery: 4, audioBytes: 8 * 1024 });
const DATA = generateDataDir(81, 3);
const PROFILE = syntheticProfile();

const tree = (entries: Record<string, number>) =>
  new Map(Object.entries(entries).map(([p, size]) => [p, fileOf(new Uint8Array(size), p.split('/').at(-1) as string)]));

describe('plan.ts — o que importar', () => {
  it('pasta do jogo: apresentações fora de Data/, sem travas ~$, Data/ achada; padrões cap1… "Capítulo N"', () => {
    const t = tree({
      'Jogo().ppsm': 10,
      'Episodios/Jogo(1).pptm': 20,
      'Episodios/~$Jogo(1).pptm': 1,
      'Episodios/Jogo(2).pptm': 30,
      'Data/tabela.lab': 3,
      'Data/Extra/velho.pptx': 4,
      'leia.txt': 2,
    });
    const d = draftFromFolder('Meu Jogo', t, ['meu-jogo']);
    expect(d.chapters.map((c) => [c.path, c.chapter, c.title])).toEqual([
      ['Episodios/Jogo(1).pptm', 'cap1', 'Capítulo 1'],
      ['Episodios/Jogo(2).pptm', 'cap2', 'Capítulo 2'],
      ['Jogo().ppsm', 'cap3', 'Capítulo 3'],
    ]);
    expect(d.dataDir).toBe('Data');
    expect(d.title).toBe('Meu Jogo');
    expect(d.id).toBe('meu-jogo-2');
    // mover o menu para o começo: os padrões acompanham; o editado pela pessoa fica
    const edited = renumberDefaults(d.chapters.map((c, i) => (i === 1 ? { ...c, title: 'O Fim' } : c)));
    const moved = moveChapter(edited, 2, -1);
    const moved2 = moveChapter(moved, 1, -1);
    expect(moved2.map((c) => [c.name, c.chapter, c.title])).toEqual([
      ['Jogo().ppsm', 'cap1', 'Capítulo 1'],
      ['Jogo(1).pptm', 'cap2', 'Capítulo 2'],
      ['Jogo(2).pptm', 'cap3', 'O Fim'],
    ]);
    // a pasta de dados vai ao Worker com os caminhos relativos a ela
    const start = workerStart(d, PROFILE);
    expect(start.data && 'files' in start.data ? start.data.files.map((f) => f.path).sort() : []).toEqual([
      'Extra/velho.pptx',
      'tabela.lab',
    ]);
    expect(start.sources.map((s) => s.name)).toEqual(['Jogo(1).pptm', 'Jogo(2).pptm', 'Jogo().ppsm']);
  });

  it('arquivos soltos (um por capítulo, na ordem); problemas que impedem importar', () => {
    const d = draftFromFiles([
      fileOf(new Uint8Array(5), 'Meu Jogo [Parte 1].pptm'),
      fileOf(new Uint8Array(1), 'nota.txt'),
    ]);
    expect(titleFromName('Meu Jogo [Parte 1].pptm')).toBe('Meu Jogo [Parte 1]');
    expect(d.chapters).toHaveLength(1);
    expect(d.id).toBe('meu-jogo-parte-1');
    expect(draftProblems(d)).toEqual([]);
    expect(draftProblems({ ...d, title: ' ', id: 'Com Espaço' })).toHaveLength(2);
    expect(draftProblems({ ...d, chapters: d.chapters.map((c) => ({ ...c, include: false })) })[0]).toMatch(
      /pelo menos/,
    );
    const two = draftFromFiles([fileOf(new Uint8Array(1), 'a.pptx'), fileOf(new Uint8Array(1), 'b.pptx')]);
    expect(draftProblems({ ...two, chapters: two.chapters.map((c) => ({ ...c, chapter: 'cap1' })) }).join(' ')).toMatch(
      /mesmo código/,
    );
  });

  it('(h) reimportação: casa por NOME (sem diferenciar maiúsculas, fora de Data/) e confere o TAMANHO', () => {
    const sources = [
      { chapter: 'menu', file: 'Jogo().ppsm', bytes: 10 },
      { chapter: 'ep1', file: 'Jogo(1).pptm', bytes: 20 },
    ];
    const t = tree({ 'jogo().PPSM': 10, 'Episodios/Jogo(1).pptm': 21, 'Data/Jogo(1).pptm': 20 });
    const m = matchReimport(sources, treeEntries(t));
    expect(m.missing).toEqual([]);
    expect(m.matched.map((x) => [x.chapter, x.path, x.sizeChanged])).toEqual([
      ['menu', 'jogo().PPSM', false],
      ['ep1', 'Episodios/Jogo(1).pptm', true],
    ]);
    const d = reimportDraft(
      {
        id: 'jogo',
        title: 'Jogo',
        chapters: [
          { id: 'menu', title: 'Menu' },
          { id: 'ep1', title: 'Ep. 1' },
        ],
      },
      m,
      { kind: 'folder', name: 'J', tree: t },
      'Data',
    );
    expect(d.chapters.map((c) => [c.chapter, c.title, c.name])).toEqual([
      ['menu', 'Menu', 'Jogo().ppsm'],
      ['ep1', 'Ep. 1', 'Jogo(1).pptm'],
    ]);
    // outra porta = sem handles: a pessoa escolhe arquivos com outros nomes → falta o que não casou
    expect(
      matchReimport(sources, [{ path: 'outro.pptm', file: fileOf(new Uint8Array(1), 'outro.pptm') }]).missing,
    ).toEqual(['Jogo().ppsm', 'Jogo(1).pptm']);
  });

  it('caminhos que uma importação grava e os nomes das pastas de trabalho', () => {
    for (const ok of [
      'project.json',
      'editor.json',
      'chapters/c/s.json',
      'data/t.json',
      'assets/0123456789abcdef.png',
      'import/report.html',
      'import/vba/ep1/Modulo1.bas',
      'import/profile.json',
    ])
      expect(isImportPath(ok), ok).toBe(true);
    for (const bad of [
      'patches/editor.json',
      'scripts/x.ts',
      '../project.json',
      'chapters/../x.json',
      'assets/x.png',
      'a\\b.json',
      'C:/x.json',
      'import/x.pptm',
      'Data/t.lab',
    ])
      expect(isImportPath(bad), bad).toBe(false);
    expect(isImportPath('editor.json', 'reimport')).toBe(false);
    expect(parseWorkDir('jogo.importando-0123456789abcdef0123')).toEqual({
      id: 'jogo',
      token: '0123456789abcdef0123',
      kind: 'temp',
    });
    expect(parseWorkDir('jogo.antigo-0123456789abcdef0123')?.kind).toBe('old');
    expect(parseWorkDir('jogo')).toBeNull();
  });
});

describe('report.ts — o relatório como a janela mostra', () => {
  it('agrupa por código (texto pt-BR do catálogo), pior severidade primeiro, guarda o slide de cada caso', () => {
    const report = {
      warnings: [
        { code: 'text.fontSubstituted', severity: 'info', message: 'a', slideId: 'c.s1' },
        { code: 'slide.graphicFrame', severity: 'warn', message: 'b', slideId: 'c.s2', objectId: 'c.s2.o1' },
        { code: 'slide.graphicFrame', severity: 'warn', message: 'c', slideId: 'c.s3' },
        { code: 'image.missing', severity: 'error', message: 'd' },
      ],
      chapters: [
        {
          id: 'c',
          file: 'j.pptx',
          slides: 3,
          hidden: 0,
          objects: 1,
          effects: 0,
          warnings: 4,
          slidesWithoutWarnings: 0,
        },
      ],
      macros: [
        {
          macro: 'X',
          chapter: 'c',
          trigger: 'click',
          count: 2,
          resolved: 1,
          rules: [],
          category: 'unknown',
          existsInVba: true,
        },
      ],
      unresolved: [],
      weight: { sourceBytes: 1, mediaBytes: 2048, dedupedBytes: 0, byKind: { image: { count: 3, bytes: 2048 } } },
      patches: [{ id: 'p', status: 'applied' }],
      durationMs: 5,
    } as unknown as ImportReport;
    const g = reportGroups(report);
    expect(g.map((x) => [x.code, x.severity, x.count])).toEqual([
      ['image.missing', 'error', 1],
      ['slide.graphicFrame', 'warn', 2],
      ['text.fontSubstituted', 'info', 1],
    ]);
    expect(g[1]?.description).toMatch(/Tabela, gráfico/);
    expect(g[1]?.items[0]).toEqual({ message: 'b', slideId: 'c.s2', objectId: 'c.s2.o1' });
    expect(reportSummary(report)).toMatchObject({
      slides: 3,
      assets: 3,
      errors: 1,
      warnings: 2,
      infos: 1,
      unresolvedMacros: 1,
      patches: { applied: 1 },
    });
  });
});

/** Worker falso que só registra o que recebe e responde o que o teste mandar. */
function scriptedWorker(): WorkerLike & { sent: HostToWorker[]; emit(m: WorkerToHost): void; terminated: boolean } {
  const listeners: ((e: MessageEvent<WorkerToHost>) => void)[] = [];
  const w = {
    sent: [] as HostToWorker[],
    terminated: false,
    postMessage(m: HostToWorker) {
      w.sent.push(m);
    },
    addEventListener(type: string, fn: unknown) {
      if (type === 'message') listeners.push(fn as (e: MessageEvent<WorkerToHost>) => void);
    },
    terminate() {
      w.terminated = true;
    },
    emit(m: WorkerToHost) {
      for (const fn of listeners) fn({ data: m } as MessageEvent<WorkerToHost>);
    },
  };
  return w;
}

const startOf = () => ({
  options: { projectId: 'h', title: 'H', profile: PROFILE, nowIso: NOW_ISO },
  sources: [{ chapter: 'c1', title: 'C 1', name: 'h.pptx', file: fileOf(GEN.bytes, 'h.pptx') }],
  data: { name: 'Data', files: Object.entries(DATA).map(([path, b]) => ({ path, file: fileOf(b, path) })) },
  files: true,
});

describe('host.ts — o Worker hospedado na página', () => {
  it('o ack DEVOLVE os bytes de cada asset ao Worker (transferência): gravado ou que o destino já tinha', async () => {
    // `oldWorker`: um Worker que ignora o `start.have` (W16) e manda tudo — o hospedeiro confirma sem enviar
    const watched = (oldWorker = false) => {
      const base = inProcessWorker();
      const buffers = new Map<number, ArrayBufferLike>();
      const acks: boolean[] = [];
      const worker: WorkerLike = {
        postMessage: (m, transfer) => {
          if (m.type === 'ack') acks.push(transfer?.length === 1 && transfer[0] === buffers.get(m.seq));
          if (oldWorker && m.type === 'start') {
            const { have: _have, ...rest } = m;
            base.postMessage(rest);
          } else base.postMessage(m);
        },
        addEventListener: ((type: 'message' | 'error', fn: (e: MessageEvent<WorkerToHost>) => void) => {
          if (type === 'error') return base.addEventListener('error', fn as unknown as (e: ErrorEvent) => void);
          base.addEventListener('message', (e) => {
            if (e.data.type === 'asset') buffers.set(e.data.seq, e.data.bytes.buffer);
            fn(e);
          });
        }) as WorkerLike['addEventListener'],
        terminate: () => base.terminate(),
      };
      return { worker, buffers, acks };
    };
    const target = { projects: new Map<string, Map<string, Uint8Array>>() };
    const w = memoryWriter(target);
    await w.begin('h', 'new');
    const a = watched();
    const r = await hostImport({ createWorker: () => a.worker, start: startOf(), writer: w }).done;
    expect(r.status).toBe('done');
    expect(a.buffers.size).toBeGreaterThan(3);
    expect(a.acks).toHaveLength(a.buffers.size);
    expect(a.acks.every(Boolean)).toBe(true);
    await w.finish();
    const have = new Map(
      [...(target.projects.get('h') ?? [])]
        .filter(([p]) => p.startsWith('assets/'))
        .map(([p, b]) => [p.slice(7), b.length]),
    );
    const b = watched(true);
    const r2 = await hostImport({
      createWorker: () => b.worker,
      start: startOf(),
      writer: { putText: async () => undefined, putAsset: async () => undefined },
      have,
    }).done;
    expect(r2.status === 'done' && r2.host.skipped).toBe(a.buffers.size);
    expect(b.acks.every(Boolean) && b.acks.length === a.buffers.size).toBe(true);
  });

  it(
    'arquivos = projectFiles do núcleo; ack só DEPOIS de gravar; fila ≤ concurrency; o que o destino tem não vai',
    { timeout: 60_000 },
    async () => {
      const target = { projects: new Map<string, Map<string, Uint8Array>>() };
      const w = memoryWriter(target);
      await w.begin('h', 'new');
      let inFlight = 0;
      let maxInFlight = 0;
      let written = 0;
      let acks = 0;
      /** `ack` de um asset antes de ele estar gravado (meta: 0 — é a contrapressão). */
      let early = 0;
      const writer = {
        putText: w.putText,
        async putAsset(id: string, ext: string, bytes: Uint8Array) {
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await new Promise((r) => setTimeout(r, 3));
          await w.putAsset(id, ext, bytes);
          written++;
          inFlight--;
        },
      };
      const worker = inProcessWorker({
        onPost: (m) => {
          if (m.type !== 'ack') return;
          acks++;
          if (acks > written) early++;
        },
      });
      const run = hostImport({ createWorker: () => worker, start: startOf(), writer, concurrency: 2 });
      const r = await run.done;
      expect(r.status).toBe('done');
      if (r.status !== 'done') return;
      expect(maxInFlight).toBeLessThanOrEqual(2);
      expect(maxInFlight).toBe(2);
      expect(early).toBe(0);
      expect(acks).toBe(r.host.sent);
      expect(r.host.sent).toBeGreaterThan(3);
      await w.finish();
      const got = target.projects.get('h') as Map<string, Uint8Array>;
      const direct = await importCore({
        projectId: 'h',
        title: 'H',
        profile: PROFILE,
        now: () => new Date(NOW_ISO),
        sources: [{ chapter: 'c1', title: 'C 1', name: 'h.pptx', bytes: bufferByteSource(GEN.bytes) }],
        dataDir: memoryDataDir('Data', DATA),
      });
      const dec = new TextDecoder();
      const strip = (t: string): string => t.replace(/"durationMs": \d+/g, '').replace(/[\d.,]+ ms</g, '<');
      for (const f of projectFiles(direct)) expect(strip(dec.decode(got.get(f.path))), f.path).toBe(strip(f.text));
      for (const [p, b] of got)
        if (p.startsWith('assets/'))
          expect(p).toBe(
            `assets/${assetIdFromDigestHex(createHash('sha256').update(b).digest('hex'))}.${p.split('.').at(-1)}`,
          );
      expect(worker.terminated).toBe(true);

      // de novo, com o destino "tendo" todos os assets: nenhum é enviado
      const have = new Map([...got].filter(([p]) => p.startsWith('assets/')).map(([p, b]) => [p.slice(7), b.length]));
      const sent: string[] = [];
      const r2 = await hostImport({
        createWorker: () => inProcessWorker(),
        start: startOf(),
        writer: { putText: async () => undefined, putAsset: async (id) => void sent.push(id) },
        have,
      }).done;
      expect(r2.status).toBe('done');
      expect(sent).toEqual([]);
      expect(r2.host.skipped).toBe(have.size);
    },
  );

  it('cancelar: o Worker responde "cancelado" → cancelled; sem resposta, terminate em 1 s', async () => {
    const w = scriptedWorker();
    const run = hostImport({ createWorker: () => w, start: startOf(), writer: memoryWriter({ projects: new Map() }) });
    run.cancel();
    expect(w.sent.map((m) => m.type)).toEqual(['start', 'cancel']);
    w.emit({ type: 'cancelled', ms: 5 });
    expect((await run.done).status).toBe('cancelled');
    expect(w.terminated).toBe(true);

    vi.useFakeTimers();
    try {
      const mute = scriptedWorker();
      const run2 = hostImport({
        createWorker: () => mute,
        start: startOf(),
        writer: memoryWriter({ projects: new Map() }),
      });
      run2.cancel();
      await vi.advanceTimersByTimeAsync(CANCEL_GRACE_MS - 1);
      expect(mute.terminated).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(mute.terminated).toBe(true);
      expect((await run2.done).status).toBe('cancelled');
    } finally {
      vi.useRealTimers();
    }
  });

  it('falha do escritor para o Worker e vira erro; erro do Worker (com os problemas) e Worker que não sobe também', async () => {
    const w = scriptedWorker();
    const run = hostImport({
      createWorker: () => w,
      start: startOf(),
      writer: { putText: async () => undefined, putAsset: async () => Promise.reject(new Error('disco cheio')) },
    });
    w.emit({ type: 'asset', seq: 1, id: '0123456789abcdef', ext: 'png', bytes: new Uint8Array(3) });
    await new Promise((r) => setTimeout(r, 5));
    expect(w.sent.map((m) => m.type)).toEqual(['start', 'cancel']);
    w.emit({ type: 'cancelled', ms: 1 });
    const r = await run.done;
    expect(r).toMatchObject({ status: 'error', message: 'disco cheio' });

    const w2 = scriptedWorker();
    const run2 = hostImport({
      createWorker: () => w2,
      start: startOf(),
      writer: memoryWriter({ projects: new Map() }),
    });
    w2.emit({
      type: 'error',
      name: 'ImportValidationError',
      message: 'inválido',
      issues: [{ path: '/x', message: 'y' }] as never,
    });
    expect(await run2.done).toMatchObject({ status: 'error', message: 'inválido', issues: [{ path: '/x' }] });

    const r3 = await hostImport({
      createWorker: () => {
        throw new Error('sem Worker');
      },
      start: startOf(),
      writer: memoryWriter({ projects: new Map() }),
    }).done;
    expect(r3.status).toBe('error');
  });
});

/** Relógio dos arquivos falsos (`lastModified` de cada gravação). */
const fakeClock = { now: 1_000_000 };
/** Falha injetada na N-ésima gravação dentro de uma pasta com este nome (cópia final). */
const fakeFail = { under: '', after: Infinity, writes: 0 };

/**
 * Pasta do computador falsa (como o OPFS): diretórios e arquivos em memória e `resolve` com a semântica de
 * `FileSystemHandle.resolve()` (caminho se o outro é a própria pasta ou DESCENDENTE dela; senão `null`). Sem `move`.
 */
function fakeDir(name: string, parent: FakeDir | null = null): FakeDir {
  const d: FakeDir = {
    kind: 'directory',
    name,
    parent,
    dirs: new Map(),
    files: new Map(),
    async getDirectoryHandle(n, o) {
      let x = d.dirs.get(n);
      if (!x) {
        if (!o?.create) throw Object.assign(new Error('não existe'), { name: 'NotFoundError' });
        x = fakeDir(n, d);
        d.dirs.set(n, x);
      }
      return x;
    },
    async getFileHandle(n, o) {
      if (!d.files.has(n)) {
        if (!o?.create) throw Object.assign(new Error('não existe'), { name: 'NotFoundError' });
        d.files.set(n, new File([], n, { lastModified: fakeClock.now }));
      }
      const fh: FileHandleLike & { owner: FakeDir } = {
        kind: 'file',
        name: n,
        owner: d,
        getFile: async () => d.files.get(n) as Blob,
        createWritable: async () => {
          let up: FakeDir | null = d;
          while (up && up.name !== fakeFail.under) up = up.parent;
          if (up && ++fakeFail.writes > fakeFail.after) throw new Error('disco cheio (falha injetada)');
          const parts: (Blob | string | Uint8Array)[] = [];
          return {
            write: async (x: Blob | string | Uint8Array) => void parts.push(x),
            close: async () => void d.files.set(n, new File(parts as BlobPart[], n, { lastModified: fakeClock.now })),
          };
        },
      };
      return fh;
    },
    async removeEntry(n) {
      if (!d.dirs.delete(n) && !d.files.delete(n))
        throw Object.assign(new Error('não existe'), { name: 'NotFoundError' });
    },
    async *values() {
      yield* d.dirs.values();
      for (const n of d.files.keys()) yield await d.getFileHandle(n);
    },
    async resolve(other: unknown) {
      const o = other as { kind?: string; name?: string; owner?: FakeDir };
      const path: string[] = [];
      let cur: FakeDir | null | undefined = other as FakeDir;
      if (o.kind === 'file') {
        path.unshift(o.name as string);
        cur = o.owner;
      }
      while (cur) {
        if (cur === d) return path;
        path.unshift(cur.name);
        cur = cur.parent;
      }
      return null;
    },
  };
  return d;
}
interface FakeDir extends DirHandleLike {
  parent: FakeDir | null;
  dirs: Map<string, FakeDir>;
  files: Map<string, Blob>;
}

describe('writer.ts — pasta do computador (handle)', () => {
  it(
    'guarda: recusa a pasta que contém o original ou parece a de um jogo; grava numa temporária e troca no fim',
    { timeout: 60_000 },
    async () => {
      const pc = fakeDir('Documentos');
      const game = await pc.getDirectoryHandle('Jogo', { create: true });
      const original = await game.getFileHandle('jogo.pptm', { create: true });
      // a pasta escolhida CONTÉM o original (é a pasta do jogo ou acima dela)
      await expect(folderWriter(pc, { originals: [original] }).begin('novo', 'new')).rejects.toMatchObject({
        refusal: { code: 'unsafe' },
      });
      await expect(folderWriter(game).begin('novo', 'new')).rejects.toMatchObject({ refusal: { code: 'unsafe' } });
      const withData = await pc.getDirectoryHandle('Outro', { create: true });
      await (await withData.getDirectoryHandle('Data', { create: true })).getFileHandle('t.lab', { create: true });
      await expect(folderWriter(withData).begin('novo', 'new')).rejects.toMatchObject({ refusal: { code: 'unsafe' } });
      await expect(folderWriter(pc).begin('x', 'reimport')).rejects.toMatchObject({ refusal: { code: 'notImported' } });

      // pasta boa: importa pelo hospedeiro de verdade
      const projects = await pc.getDirectoryHandle('Projetos', { create: true });
      const writer = folderWriter(projects, { originals: [original], newToken: () => 'aaaaaaaaaaaaaaaaaaaa' });
      await writer.begin('meu', 'new');
      expect([...(projects as FakeDir).dirs.keys()]).toEqual(['meu.importando-aaaaaaaaaaaaaaaaaaaa']);
      const r = await hostImport({ createWorker: () => inProcessWorker(), start: startOf(), writer }).done;
      expect(r.status).toBe('done');
      // sem `move` no handle falso: cópia com o project.json por último, e a temporária some
      await writer.finish();
      const names = [...(projects as FakeDir).dirs.keys()];
      expect(names).toEqual(['meu']);
      const meu = (projects as FakeDir).dirs.get('meu') as FakeDir;
      expect(meu.files.has('project.json')).toBe(true);
      expect(meu.dirs.get('assets')?.files.size).toBeGreaterThan(0);
      await expect(folderWriter(projects).begin('meu', 'new')).rejects.toMatchObject({ refusal: { code: 'exists' } });

      // descartar: a temporária sai
      const w2 = folderWriter(projects, { newToken: () => 'bbbbbbbbbbbbbbbbbbbb' });
      await w2.begin('outro', 'new');
      await w2.putText('project.json', '{}');
      await w2.abort();
      expect([...(projects as FakeDir).dirs.keys()]).toEqual(['meu']);
      // incompleto: não troca
      const w3 = folderWriter(projects, { newToken: () => 'cccccccccccccccccccc' });
      await w3.begin('incompleto', 'new');
      await w3.putText(
        'project.json',
        JSON.stringify({ chapters: [{ sections: [{ file: 'chapters/a/b.json' }] }], assets: {} }),
      );
      await expect(w3.finish()).rejects.toMatchObject({ refusal: { code: 'incomplete' } });
      await w3.abort();
      expect([...(projects as FakeDir).dirs.keys()]).toEqual(['meu']);
    },
  );

  it('guarda: com a PASTA DO JOGO escolhida, nenhum destino dentro dela (a Data/, subpasta nova) nem acima com ela', async () => {
    const pc = fakeDir('Documentos');
    const game = await pc.getDirectoryHandle('Jogo', { create: true });
    await game.getFileHandle('capitulo.pptm', { create: true });
    const data = await game.getDirectoryHandle('Data', { create: true });
    await data.getFileHandle('musica.mp3', { create: true });
    await data.getFileHandle('fundo.png', { create: true });
    const sons = await data.getDirectoryHandle('Sons', { create: true });
    await sons.getFileHandle('passo.wav', { create: true });
    const nova = await game.getDirectoryHandle('saida-vnbobo', { create: true });
    const outra = await pc.getDirectoryHandle('Projetos', { create: true });
    const refused = async (dest: DirHandleLike, opts: Parameters<typeof folderWriter>[1]): Promise<string> => {
      try {
        await folderWriter(dest, opts).begin('meu-jogo', 'new');
        return 'ACEITO';
      } catch (e) {
        return (e as { refusal?: { code: string; message: string } }).refusal?.message ?? String(e);
      }
    };
    const viaFolder = { originals: [game], dataFileNames: ['musica.mp3', 'fundo.png', 'Sons/passo.wav'] };
    expect(await refused(game, viaFolder)).toMatch(/contém o jogo/);
    expect(await refused(data, viaFolder)).toMatch(/dentro da pasta do jogo/);
    expect(await refused(sons, viaFolder)).toMatch(/dentro da pasta do jogo/);
    expect(await refused(nova, viaFolder)).toMatch(/dentro da pasta do jogo/);
    expect(await refused(pc, viaFolder)).toMatch(/contém o jogo/);
    // nada foi criado em nenhuma delas
    expect([...(data as FakeDir).dirs.keys()]).toEqual(['Sons']);
    expect([...(nova as FakeDir).dirs.keys()]).toEqual([]);
    expect(await refused(outra, viaFolder)).toBe('ACEITO');

    // SEM o handle da pasta (arquivos soltos, `<input webkitdirectory>`): as regras de conteúdo
    const solto = { originals: [await game.getFileHandle('capitulo.pptm')] };
    expect(await refused(data, solto)).toMatch(/pasta Data de um jogo/);
    const dataDeOutro = await pc.getDirectoryHandle('DATA', { create: true });
    await dataDeOutro.getFileHandle('tabela.lab', { create: true });
    expect(await refused(dataDeOutro, {})).toMatch(/pasta Data de um jogo/);
    // uma cópia da Data/ com outro nome: os arquivos do jogo (pasta do jogo escolhida sem handle)
    const copia = await pc.getDirectoryHandle('copia dos sons', { create: true });
    await copia.getFileHandle('Musica.MP3', { create: true });
    await copia.getFileHandle('desktop.ini', { create: true });
    expect(
      await refused(copia, { dataFileNames: viaFolder.dataFileNames.map((p) => p.split('/').at(-1) as string) }),
    ).toMatch(/arquivos do jogo \(Musica\.MP3\)/);
    // arquivos do sistema não fazem uma pasta parecer a de um jogo; uma Data só com .json (a de um projeto) também não
    const limpa = await pc.getDirectoryHandle('limpa', { create: true });
    await limpa.getFileHandle('desktop.ini', { create: true });
    await (await limpa.getDirectoryHandle('data', { create: true })).getFileHandle('t.json', { create: true });
    expect(await refused(limpa, { dataFileNames: ['desktop.ini'] })).toBe('ACEITO');
  });

  it('cópia final (sem move) que para no meio: a <id> criada sai, a temporária sai no abort, a nova tentativa entra', async () => {
    const projects = fakeDir('Projetos');
    const w = folderWriter(projects, { newToken: () => 'aaaaaaaaaaaaaaaaaaaa' });
    await w.begin('meu', 'new');
    await w.putText('chapters/c1/s1.json', '{}');
    await w.putAsset('0123456789abcdef', 'png', new Uint8Array([1, 2, 3]));
    await w.putText('editor.json', '{}');
    await w.putText(
      'project.json',
      JSON.stringify({
        chapters: [{ sections: [{ file: 'chapters/c1/s1.json' }] }],
        assets: { a: { file: 'assets/0123456789abcdef.png' } },
      }),
    );
    Object.assign(fakeFail, { under: 'meu', after: 2, writes: 0 });
    try {
      await expect(w.finish()).rejects.toThrow(/falha injetada/);
    } finally {
      Object.assign(fakeFail, { under: '', after: Infinity, writes: 0 });
    }
    await w.abort();
    expect([...(projects as FakeDir).dirs.keys()]).toEqual([]);
    const again = folderWriter(projects, { newToken: () => 'bbbbbbbbbbbbbbbbbbbb' });
    await expect(again.begin('meu', 'new')).resolves.toBeDefined();
    await again.abort();
    expect([...(projects as FakeDir).dirs.keys()]).toEqual([]);
  });

  it('aba fechada no meio: as sobras do mesmo projeto (temporária parada, <id> sem project.json) saem na próxima vez', async () => {
    const projects = fakeDir('Projetos');
    fakeClock.now = 5_000_000;
    // uma importação que parou na cópia final: temporária completa + <id> pela metade
    const left = await projects.getDirectoryHandle('meu.importando-aaaaaaaaaaaaaaaaaaaa', { create: true });
    await (await left.getFileHandle('project.json', { create: true })).createWritable().then(async (x) => {
      await x.write('{}');
      await x.close();
    });
    const half = await projects.getDirectoryHandle('meu', { create: true });
    await (await half.getDirectoryHandle('assets', { create: true })).getFileHandle('x.png', { create: true });
    // outra importação (de outro projeto) parada: não é deste — fica
    await projects.getDirectoryHandle('outro.importando-cccccccccccccccccccc', { create: true });
    // um projeto de verdade com o mesmo prefixo: fica
    const real = await projects.getDirectoryHandle('meu-2', { create: true });
    await real.getFileHandle('project.json', { create: true });
    // logo depois (outra aba ainda gravando?): nada é apagado
    fakeClock.now += 30_000;
    const opts = { newToken: () => 'bbbbbbbbbbbbbbbbbbbb', now: () => fakeClock.now };
    await expect(folderWriter(projects, opts).begin('meu', 'new')).rejects.toMatchObject({
      refusal: { code: 'exists' },
    });
    expect((projects as FakeDir).dirs.has('meu.importando-aaaaaaaaaaaaaaaaaaaa')).toBe(true);
    // parada há mais de 2 min: sai, com a <id> pela metade
    fakeClock.now += 3 * 60_000;
    const w = folderWriter(projects, opts);
    await w.begin('meu', 'new');
    expect([...(projects as FakeDir).dirs.keys()].sort()).toEqual([
      'meu-2',
      'meu.importando-bbbbbbbbbbbbbbbbbbbb',
      'outro.importando-cccccccccccccccccccc',
    ]);
    await w.abort();
    // uma <id> COM project.json (um projeto de verdade) nunca sai, mesmo com sobra ao lado
    const p2 = await projects.getDirectoryHandle('meu', { create: true });
    await p2.getFileHandle('project.json', { create: true });
    await projects.getDirectoryHandle('meu.importando-dddddddddddddddddddd', { create: true });
    fakeClock.now += 3 * 60_000;
    await expect(folderWriter(projects, opts).begin('meu', 'new')).rejects.toMatchObject({
      refusal: { code: 'exists' },
    });
    expect((projects as FakeDir).dirs.get('meu')?.files.has('project.json')).toBe(true);
  });
});

describe('handles.ts — os originais lembrados', () => {
  it('permissão de LEITURA: já concedida não pergunta; senão pede (com o clique) e conta; negada = false', async () => {
    const asked = { count: 0 };
    const granted = { queryPermission: async () => 'granted' as PermissionState };
    expect(await ensureRead(granted, true, asked)).toBe(true);
    expect(asked.count).toBe(0);
    const modes: unknown[] = [];
    const prompt = {
      queryPermission: async (o: unknown) => (modes.push(o), 'prompt' as PermissionState),
      requestPermission: async (o: unknown) => (modes.push(o), 'granted' as PermissionState),
    };
    expect(await ensureRead(prompt, false, asked)).toBe(false);
    expect(await ensureRead(prompt, true, asked)).toBe(true);
    expect(asked.count).toBe(1);
    // SÓ leitura: nunca `readwrite` num original
    expect(modes.every((m) => (m as { mode: string }).mode === 'read')).toBe(true);
    const denied = {
      queryPermission: async () => 'prompt' as PermissionState,
      requestPermission: async () => 'denied' as PermissionState,
    };
    expect(await ensureRead(denied, true, asked)).toBe(false);
    const store = memoryOriginalsStore();
    await store.put({ key: originalsKey('j', 'U1'), projectId: 'j', kind: 'files', files: [], savedAt: 1 });
    expect(await store.get('U1')).toMatchObject({ projectId: 'j' });
    expect(originalsKey('j')).toBe('dev:local/j');
  });
});
