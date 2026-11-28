// @vitest-environment node
/**
 * Abrir projetos: a fixture sintética (sempre) e o SUB TESTE() importado em `local/projects/`
 * (só na máquina do autor; `skipIf`). Os números medidos aparecem no console do teste.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { validateSectionFile, type SlideId } from '@vnbobo/format';
import { deleteSlides, duplicateSlides, setSlideNotes, setSlidesHidden } from '../src/doc/commands/slides.ts';
import { changedSince, isFullyLoaded, orderedSlideIds, placeOf, slideCount } from '../src/doc/model.ts';
import type { IdleDeadlineLike, IdleScheduler } from '../src/doc/refs.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { openProjectInto } from '../src/io/open.ts';
import type { ProjectSource } from '../src/io/source.ts';
import { fixtureFiles, fixtureSource, LOCAL_PROJECTS, seqUlid } from './support.ts';

/** Fonte que lê uma pasta do disco (só nos testes; no app é o servidor local ou a FS Access). */
function folderSource(dir: string): ProjectSource {
  return {
    kind: 'directory',
    key: `test:${dir}`,
    label: dir,
    async readJson(path) {
      return JSON.parse(readFileSync(join(dir, path), 'utf8')) as unknown;
    },
    imageUrl: (ref) => `test://${ref.asset}`,
    mediaUrl: (a) => `test://${a}`,
    fontCssUrl: () => null,
    fs: null,
    writer: null,
  };
}

/** Fonte em memória cujas SEÇÕES demoram `delayMs` (o `project.json` vem na hora). */
function slowSource(files: Record<string, string>, label: string, delayMs: number): ProjectSource {
  const base = createMemorySource({ key: label, label, files });
  const fs = base.fs!;
  // só as SEÇÕES demoram (o manifesto de gravação, o editor.json e o project.json vêm na hora)
  const slow = async (path: string): Promise<void> => {
    if (path.startsWith('chapters/')) await new Promise((done) => setTimeout(done, delayMs));
  };
  return {
    ...base,
    async readJson(path) {
      await slow(path);
      return base.readJson(path);
    },
    fs: {
      ...fs,
      async read(path) {
        await slow(path);
        return fs.read(path);
      },
    },
  };
}

describe('abrir projeto', () => {
  it('corrida: abrir B enquanto A carrega — seções atrasadas de A NUNCA entram em B', async () => {
    const store = createEditorStore();
    const filesA = fixtureFiles();
    const filesB = fixtureFiles();
    // mesma estrutura e IDs (a cópia de um projeto, ou reabrir o mesmo), conteúdo diferente
    const main = 'chapters/demo/main.json';
    const sectionA = JSON.parse(filesA[main] as string) as { slides: { notes?: string }[] };
    sectionA.slides[0]!.notes = 'CONTEUDO DE A';
    filesA[main] = JSON.stringify(sectionA);
    const a = openProjectInto(store, slowSource(filesA, 'A', 200));
    await new Promise((done) => setTimeout(done, 20));
    const b = openProjectInto(store, slowSource(filesB, 'B', 10));
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.cancelled).toBe(true);
    expect(ra.ok).toBe(false);
    expect(rb.ok).toBe(true);
    const st = store.getState();
    expect(st.sourceLabel).toBe('B');
    expect(st.doc!.slides['demo.s256']!.notes).toBeUndefined();
    expect(st.savedDoc!.slides['demo.s256']!.notes).toBeUndefined();
    expect(st.isDirty()).toBe(false);
    expect(st.loading).toBeNull();
    expect(st.messages.filter((m) => m.level === 'error')).toEqual([]);
  });

  it('a abertura mais NOVA vence mesmo se a velha terminar de ler o project.json depois', async () => {
    const store = createEditorStore();
    const lateBase = fixtureSource();
    const late: ProjectSource = {
      ...lateBase,
      async readJson(path) {
        await new Promise((done) => setTimeout(done, path === 'project.json' ? 80 : 0));
        return lateBase.readJson(path);
      },
      fs: {
        ...lateBase.fs!,
        async read(path) {
          await new Promise((done) => setTimeout(done, path === 'project.json' ? 80 : 0));
          return lateBase.fs!.read(path);
        },
      },
    };
    const old = openProjectInto(store, late);
    const fresh = openProjectInto(store, createMemorySource({ key: 'novo', label: 'novo', files: fixtureFiles() }));
    const [ro, rf] = await Promise.all([old, fresh]);
    expect(rf.ok).toBe(true);
    expect(ro.cancelled).toBe(true);
    expect(store.getState().sourceLabel).toBe('novo');
    expect(store.getState().doc!.loaded['demo/main']).toBe(true);
  });

  it('abortar (signal) para a leitura e não mexe mais no store', async () => {
    const store = createEditorStore();
    const ctl = new AbortController();
    const p = openProjectInto(store, slowSource(fixtureFiles(), 'lento', 300), { signal: ctl.signal });
    // aborta com o documento JÁ aberto e a seção ainda a caminho (antes: um `setTimeout` de 5 ms — com a
    // máquina disputada ele disparava antes do `project.json` e o documento nem existia)
    await new Promise<void>((done) => {
      if (store.getState().doc) return done();
      const off = store.subscribe((s) => {
        if (!s.doc) return;
        off();
        done();
      });
    });
    ctl.abort();
    const r = await p;
    expect(r.cancelled).toBe(true);
    expect(store.getState().doc!.loaded['demo/main']).toBeUndefined();
  });

  it('fixture: project.json, depois a seção; integridade sem erros', async () => {
    const store = createEditorStore();
    const r = await openProjectInto(store, fixtureSource());
    expect(r.ok).toBe(true);
    expect(r.integrity.errors).toBe(0);
    const doc = store.getState().doc!;
    expect(isFullyLoaded(doc)).toBe(true);
    expect(Object.keys(doc.slides)).toHaveLength(4);
    expect(store.getState().selection.slide).toBe('demo.s256');
    expect(store.getState().loading).toBeNull();
    expect(store.getState().sourceLabel).toBe('minimal (teste)');
  });

  it('?chapter= / ?slide= escolhem o slide inicial', async () => {
    const a = createEditorStore();
    await openProjectInto(a, fixtureSource(), { focusSlide: 'demo.s259' });
    expect(a.getState().selection.slide).toBe('demo.s259');
    const b = createEditorStore();
    await openProjectInto(b, fixtureSource(), { focusChapter: 'demo' });
    expect(b.getState().selection.slide).toBe('demo.s256');
  });

  it('project.json inválido: recusa com mensagem e não abre', async () => {
    const store = createEditorStore();
    const files = fixtureFiles();
    files['project.json'] = JSON.stringify({ format: 'novelo/1', id: 'x' });
    const r = await openProjectInto(store, createMemorySource({ key: 'bad', label: 'bad', files }));
    expect(r.ok).toBe(false);
    expect(store.getState().doc).toBeNull();
    expect(store.getState().messages.at(-1)?.text).toMatch(/project\.json inválido/);
  });

  it('seção ilegível: erro registrado, o resto abre', async () => {
    const store = createEditorStore();
    const files = fixtureFiles();
    files['chapters/demo/main.json'] = '{ quebrado';
    const r = await openProjectInto(store, createMemorySource({ key: 'bad', label: 'bad', files }));
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(1);
    expect(store.getState().doc).not.toBeNull();
    expect(store.getState().doc!.loaded['demo/main']).toBeUndefined();
  });
});

const SUB_REAL = join(LOCAL_PROJECTS, 'subteste');
const HAS_SUB = existsSync(join(SUB_REAL, 'project.json'));

/**
 * CÓPIA dos JSON do SUB numa pasta temporária (~44 MB, < 1 s): outros agentes reimportam
 * `local/projects` (o import apaga `chapters/` antes de regravar) — ler direto de lá falha de vez
 * em quando. Imagens não são copiadas (o teste não as lê).
 */
function copySubJson(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-editor-sub-'));
  cpSync(join(SUB_REAL, 'project.json'), join(dir, 'project.json'));
  cpSync(join(SUB_REAL, 'chapters'), join(dir, 'chapters'), { recursive: true });
  return dir;
}

let subCopy: string | null = null;
const SUB = (): string => (subCopy ??= copySubJson());

/**
 * No navegador o índice de referências (links relativos, E01) é AQUECIDO em fatias ociosas logo depois
 * de abrir e entre um comando e outro; aqui o agendador é manual e `warm()` roda as fatias pendentes —
 * os comandos medidos são os da pessoa (índice quente); o frio fica no registro do E01.
 */
function manualIdle(): { idle: IdleScheduler; warm(): number } {
  const queue: ((d: IdleDeadlineLike) => void)[] = [];
  return {
    idle: (cb) => {
      queue.push(cb);
      return () => {
        const i = queue.indexOf(cb);
        if (i >= 0) queue.splice(i, 1);
      };
    },
    warm() {
      const t = performance.now();
      for (let guard = 0; queue.length && guard < 100_000; guard++) queue.shift()?.({ timeRemaining: () => 50 });
      return performance.now() - t;
    },
  };
}

/** Sonda de CPU: ler + `JSON.parse` + `validateSectionFile` da maior seção do ep3 (mediana de 3). */
const PROBE_FREE_MS = 60;
function cpuProbe(): number {
  const dir = join(SUB(), 'chapters', 'ep3');
  const biggest = readdirSync(dir)
    .map((f) => ({ f, size: statSync(join(dir, f)).size }))
    .sort((a, b) => b.size - a.size)[0]!.f;
  const runs: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t = performance.now();
    validateSectionFile(JSON.parse(readFileSync(join(dir, biggest), 'utf8')));
    runs.push(performance.now() - t);
  }
  return runs.sort((a, b) => a - b)[1]!;
}
afterAll(() => {
  if (subCopy) rmSync(subCopy, { recursive: true, force: true });
});

describe.skipIf(!HAS_SUB)('SUB TESTE() importado (local/, privado)', () => {
  it('abre os 2.473 slides validados; comandos e desfazer em milissegundos; grava só a seção tocada', async () => {
    const { idle, warm } = manualIdle();
    const store = createEditorStore({ newUlid: seqUlid(), idle });
    const t0 = performance.now();
    const r = await openProjectInto(store, folderSource(SUB()), { focusChapter: 'ep3' });
    const tOpen = performance.now() - t0;
    const tWarm = warm();
    expect(store.getState().refsReady()).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.integrity.errors).toBe(0);
    const doc = store.getState().doc!;
    expect(isFullyLoaded(doc)).toBe(true);
    expect(Object.keys(doc.slides)).toHaveLength(slideCount(doc.project));
    const start = store.getState().selection.slide!;
    expect(placeOf(doc.project, start)?.chapter).toBe('ep3');

    // Ctrl+D no início do ep3, desfazer, refazer
    const t1 = performance.now();
    expect(store.getState().dispatch(duplicateSlides, {})).toBe(true);
    const tDup = performance.now() - t1;
    const dirty = changedSince(store.getState().savedDoc!, store.getState().doc!);
    const place = placeOf(doc.project, start)!;
    expect(dirty).toEqual({ project: true, sections: [`ep3/${place.section}`], removed: [] });
    const t2 = performance.now();
    store.getState().undo();
    const tUndo = performance.now() - t2;
    // desfazer devolve os MESMOS objetos (patches, não cópias)
    const undone = store.getState().doc!;
    expect(Object.keys(undone.slides).length).toBe(Object.keys(doc.slides).length);
    expect(Object.keys(doc.slides).every((id) => undone.slides[id] === doc.slides[id])).toBe(true);
    expect(undone.project.chapters).toEqual(doc.project.chapters);
    // edição pequena num slide do ep1: só a seção dele
    const ep1 = orderedSlideIds(doc.project).find((id) => placeOf(doc.project, id)?.chapter === 'ep1')!;
    const beforeNotes = store.getState().doc!;
    const t3 = performance.now();
    store.getState().dispatch(setSlideNotes, { slide: ep1, notes: 'nota de teste' });
    const tNotes = performance.now() - t3;
    const notesPlace = placeOf(doc.project, ep1)!;
    expect(changedSince(beforeNotes, store.getState().doc!)).toEqual({
      project: false,
      sections: [`ep1/${notesPlace.section}`],
      removed: [],
    });
    const probe = cpuProbe();
    // GUARDA contra regressão de algoritmo (as metas são do E01/E14, com a máquina livre): 250 ms com a
    // sonda livre, escalado pela sonda quando a máquina está disputada (outros agentes)
    const limit = 250 * Math.max(1, probe / PROBE_FREE_MS);
    console.log(
      `[editor] SUB: ${slideCount(doc.project)} slides; abrir ${tOpen.toFixed(0)} ms (project ${r.ms.project.toFixed(0)}, ` +
        `seções ${r.ms.sections.toFixed(0)}, integridade ${r.ms.integrity.toFixed(0)}); Ctrl+D ${tDup.toFixed(1)} ms; ` +
        `desfazer ${tUndo.toFixed(1)} ms; anotação ${tNotes.toFixed(1)} ms (índice aquecido em ${tWarm.toFixed(0)} ms; ` +
        `sonda de CPU ${probe.toFixed(0)} ms → limite ${limit.toFixed(0)} ms)`,
    );
    expect(tDup).toBeLessThan(limit);
    expect(tUndo).toBeLessThan(limit);
  }, 120_000);
});

describe.skipIf(!HAS_SUB)('SUB: comandos em massa (1.000 slides selecionados)', () => {
  it('ocultar, excluir, duplicar e desfazer 1.000 slides do ep1 em tempo de comando', async () => {
    const { idle, warm } = manualIdle();
    const store = createEditorStore({ newUlid: seqUlid(), idle });
    const r = await openProjectInto(store, folderSource(SUB()), { focusChapter: 'ep1' });
    expect(r.ok).toBe(true);
    const doc = store.getState().doc!;
    const ep1 = doc.project.chapters.find((c) => c.id === 'ep1')!;
    const ids = ep1.sections.flatMap((s) => s.slides).slice(1, 1001) as SlideId[];
    expect(ids).toHaveLength(1000);
    const st = () => store.getState();
    // cada comando com o índice quente (no navegador, as fatias ociosas rodam entre um comando e outro)
    const time = (f: () => unknown): number => {
      warm();
      const t = performance.now();
      f();
      return performance.now() - t;
    };
    const tHide = time(() => st().dispatch(setSlidesHidden, { ids, hidden: true }));
    const hidePatches = st().history.past.at(-1)!.patches.length;
    const tUndoHide = time(() => st().undo());
    const tDup = time(() => st().dispatch(duplicateSlides, { ids }));
    const tUndoDup = time(() => st().undo());
    const tDel = time(() => st().dispatch(deleteSlides, { ids }));
    const delPatches = st().history.past.at(-1)!.patches.length;
    const tUndoDel = time(() => st().undo());
    expect(st().doc!.project).toEqual(doc.project);
    // retarget de 1 slide: o 1º índice de referências paga ~250 ms; depois só os slides mudados
    const target = ids[0]!;
    const tRetarget = time(() => st().dispatch(deleteSlides, { ids: [target], references: 'retarget' }));
    st().undo();
    const tRetarget2 = time(() => st().dispatch(deleteSlides, { ids: [target], references: 'retarget' }));
    const probe = cpuProbe();
    const scale = Math.max(1, probe / PROBE_FREE_MS);
    console.log(
      `[editor] SUB 1.000 slides: ocultar ${tHide.toFixed(0)} ms (${hidePatches} patches; desfazer ${tUndoHide.toFixed(0)}), ` +
        `duplicar ${tDup.toFixed(0)} ms (desfazer ${tUndoDup.toFixed(0)}), excluir ${tDel.toFixed(0)} ms (${delPatches} patches; ` +
        `desfazer ${tUndoDel.toFixed(0)}); excluir 1 com retarget ${tRetarget.toFixed(0)} ms, de novo ${tRetarget2.toFixed(0)} ms ` +
        `(sonda de CPU ${probe.toFixed(0)} ms → limites ×${scale.toFixed(1)})`,
    );
    // GUARDA contra regressão de ALGORITMO (um laço quadrático em 1.000 slides passa de minutos), não
    // a meta: as metas (EDITOR §6) são medidas pelo E01/E14 com a máquina livre. Os limites cobrem a CPU
    // disputada por vários agentes, ESCALADOS pela sonda de CPU (13/10: duplicar 1.000 levou 6,0 s aqui
    // contra 0,7–0,8 s livre). Duplicar 1.000 e desfazer a exclusão de 1.000 copiam/congelam 1.000
    // slides inteiros (custo do dado).
    expect(tHide).toBeLessThan(2000 * scale);
    expect(tUndoHide).toBeLessThan(2000 * scale);
    expect(tDel).toBeLessThan(3000 * scale);
    expect(tDup).toBeLessThan(20000 * scale);
    expect(tUndoDel).toBeLessThan(20000 * scale);
    expect(tRetarget2).toBeLessThan(1500 * scale);
    expect(hidePatches).toBeLessThan(1100);
  }, 120_000);
});
