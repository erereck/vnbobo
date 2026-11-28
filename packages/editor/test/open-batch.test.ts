// @vitest-environment node
/**
 * F8.02 — abrir projeto grande: a hidratação na abertura entra em LOTES que crescem (`hydrateDue`), não uma notificação
 * por seção. Projeto SINTÉTICO: a seção da fixture mínima copiada N vezes com IDs de slide trocados.
 */
import { describe, expect, it } from 'vitest';
import type { Project } from '@vnbobo/format';
import { isFullyLoaded, slideCount } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { HYDRATE_MAX_WAIT_MS, HYDRATE_MIN_BATCH, hydrateDue, openProjectInto } from '../src/io/open.ts';
import type { ProjectSource } from '../src/io/source.ts';
import { fixtureFiles } from './support.ts';

const MAIN = 'chapters/demo/main.json';

/** A fixture com `n` seções (a 1ª é a original; a k-ésima troca `demo.s25x` por `demo.s<k>25x`). */
function manySections(n: number): Record<string, string> {
  const base = fixtureFiles();
  const project = JSON.parse(base['project.json'] as string) as Project;
  const chapter = project.chapters[0]!;
  const sec0 = chapter.sections[0]!;
  const files: Record<string, string> = {};
  const sections = [sec0];
  files[MAIN] = base[MAIN] as string;
  for (let k = 1; k < n; k++) {
    const rename = (s: string): string => s.replace(/demo\.s(25[6-9])/g, `demo.s${k}$1`);
    const file = `chapters/demo/s${k}.json`;
    const text = rename(base[MAIN] as string).replace('"section": "main"', `"section": "s${k}"`);
    files[file] = text;
    sections.push({
      ...sec0,
      id: `s${k}`,
      title: `Seção ${k}`,
      file,
      slides: sec0.slides.map(rename),
      ...(sec0.hidden ? { hidden: sec0.hidden.map(rename) } : {}),
    });
  }
  files['project.json'] = JSON.stringify({ ...project, chapters: [{ ...chapter, sections }] });
  return files;
}

/** Fonte em memória que conta as leituras de seção e pode atrasá-las ou trocar o conteúdo de uma. */
function source(files: Record<string, string>, delayMs = 0): ProjectSource {
  const base = createMemorySource({ key: 'muitas', label: 'muitas', files });
  const fs = base.fs!;
  const slow = async (path: string): Promise<void> => {
    if (delayMs && path.startsWith('chapters/')) await new Promise((done) => setTimeout(done, delayMs));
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

/** Abre contando as notificações que trocam o documento (uma por `hydrate`/comando) e o tamanho de cada lote. */
async function openCounting(src: ProjectSource) {
  const store = createEditorStore();
  const batches: number[] = [];
  let prevLoaded = 0;
  let docChanges = 0;
  store.subscribe((s, p) => {
    if (s.doc === p.doc || !s.doc || !p.doc) return;
    docChanges++;
    const loaded = Object.keys(s.doc.loaded).length;
    if (loaded !== prevLoaded) batches.push(loaded - prevLoaded);
    prevLoaded = loaded;
  });
  const report = await openProjectInto(store, src, { journal: null, lock: false, autosave: false });
  return { store, report, batches, docChanges };
}

describe('F8.02 — hidratação em lotes na abertura', () => {
  it('hydrateDue: lote mínimo, crescimento pela metade do que entrou e prazo máximo', () => {
    expect(hydrateDue(0, 0, 10_000)).toBe(false);
    expect(hydrateDue(HYDRATE_MIN_BATCH - 1, 1, 0)).toBe(false);
    expect(hydrateDue(HYDRATE_MIN_BATCH, 1, 0)).toBe(true);
    expect(hydrateDue(20, 60, 0)).toBe(false);
    expect(hydrateDue(30, 60, 0)).toBe(true);
    expect(hydrateDue(1, 60, HYDRATE_MAX_WAIT_MS)).toBe(true);
  });

  it('150 seções: todas abertas, 1ª sozinha e poucos lotes (logaritmo), sem passo de desfazer e limpo', async () => {
    const files = manySections(150);
    const { store, report, batches, docChanges } = await openCounting(source(files));
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.integrity.errors).toBe(0);
    const st = store.getState();
    expect(isFullyLoaded(st.doc!)).toBe(true);
    expect(Object.keys(st.doc!.loaded)).toHaveLength(150);
    expect(slideCount(st.doc!.project)).toBe(600);
    // a seção do slide mostrado entra sozinha, antes das outras
    expect(batches[0]).toBe(1);
    expect(batches.reduce((a, b) => a + b, 0)).toBe(150);
    // antes da F8.02: 150 notificações (uma por seção); agora ~log(150) lotes
    expect(batches.length).toBeLessThanOrEqual(12);
    expect(docChanges).toBe(batches.length);
    // a hidratação não entra na história e não suja o projeto
    expect(st.canUndo()).toBe(false);
    expect(st.isDirty()).toBe(false);
    expect(st.loading).toBeNull();
    expect(st.selection.slide).toBe('demo.s256');
  });

  it('15 seções: no máximo 3 lotes', async () => {
    const { report, batches } = await openCounting(source(manySections(15)));
    expect(report.ok).toBe(true);
    expect(batches[0]).toBe(1);
    expect(batches.length).toBeLessThanOrEqual(3);
  });

  it('progresso: o início, a 1ª seção e o resto (menos que o lote mínimo) no fim', async () => {
    const store = createEditorStore();
    const progress: number[] = [];
    store.subscribe((s) => {
      if (s.loading && progress.at(-1) !== s.loading.done) progress.push(s.loading.done);
    });
    const report = await openProjectInto(store, source(manySections(4), 10), {
      journal: null,
      lock: false,
      autosave: false,
      concurrency: 1,
    });
    expect(report.ok).toBe(true);
    expect(isFullyLoaded(store.getState().doc!)).toBe(true);
    // 0 (início), 1 (a 1ª seção) e o resto (3 < lote mínimo: entra no fim; o prazo é o `hydrateDue` acima)
    expect(progress).toEqual([0, 1, 4]);
    expect(store.getState().loading).toBeNull();
  });

  it('seção ilegível no meio de um lote: só ela falha (Tentar de novo), as outras entram', async () => {
    const files = manySections(20);
    files['chapters/demo/s7.json'] = '{ isto não é JSON';
    const { store, report } = await openCounting(source(files));
    expect(report.ok).toBe(false);
    expect(report.failed).toEqual(['demo/s7']);
    expect(report.errors).toHaveLength(1);
    const doc = store.getState().doc!;
    expect(Object.keys(doc.loaded)).toHaveLength(19);
    expect(doc.loaded['demo/s7']).toBeUndefined();
    expect(store.getState().canUndo()).toBe(false);
  });

  it('seção que não bate com o project.json no meio de um lote: reconciliada por comando, as outras hidratadas', async () => {
    const files = manySections(20);
    const sec = JSON.parse(files['chapters/demo/s3.json'] as string) as { slides: unknown[] };
    sec.slides = sec.slides.slice(0, 3);
    files['chapters/demo/s3.json'] = JSON.stringify(sec);
    const { store, report } = await openCounting(source(files));
    expect(report.repaired).toEqual(['demo/s3']);
    const st = store.getState();
    expect(Object.keys(st.doc!.loaded)).toHaveLength(20);
    // só o reparo é passo de desfazer (como antes da F8.02); a hidratação, não
    expect(st.canUndo()).toBe(true);
    st.undo();
    expect(store.getState().canUndo()).toBe(false);
  });
});
