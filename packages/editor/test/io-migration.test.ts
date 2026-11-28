// @vitest-environment node
/**
 * Projeto importado "EM MIGRAÇÃO" (docs/EDITOR.md §8.4): o 1º Salvar cria `editor.json` com
 * `state: "migrating"` (NÃO conclui), as edições de propriedade viram `patches/editor.json` (compactado
 * e válido) e — reimportar = o importador reaplicar os patches sobre a saída dele — a edição continua
 * lá. Mudança estrutural pergunta "Concluir migração?".
 */
import { describe, expect, it } from 'vitest';
import {
  serializeDocument,
  stableStringify,
  validatePatchFile,
  type PatchFile,
  type Project,
  type SectionFile,
  type TextBody,
} from '@vnbobo/format';
import { applyPatches, type ImportContext } from '@vnbobo/importer';
import { defineCommand } from '../src/doc/command.ts';
import { setObjectsHidden } from '../src/doc/commands/objects.ts';
import { newSlide, setSlideNotes } from '../src/doc/commands/slides.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import { sectionFiles } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createMemoryJournalStore } from '../src/io/journal.ts';
import { acquireTabLock } from '../src/io/lock.ts';
import { mergePatches, migrationDiff } from '../src/io/migration.ts';
import { openProjectInto } from '../src/io/open.ts';
import { pendingAssetsOf } from '../src/io/pending-assets.ts';
import { recoverJournal } from '../src/io/recovery.ts';
import { concludeMigrationNow, saveProject } from '../src/io/save.ts';
import { sessionOf } from '../src/io/session.ts';
import { ioView } from '../src/io/view.ts';
import { memSource, tick, twoSectionFiles } from './io-support.ts';
import { seqUlid } from './support.ts';

const IMPORTED = (p: Project): void => {
  p.import = {
    profile: 'generic',
    importerVersion: '0.0.0',
    sources: [{ file: 'fixture.pptx', chapter: 'demo', bytes: 1 }],
  };
};

const setTitle = defineCommand<{ title: string }>({
  id: 'test.title',
  label: 'Título',
  apply(draft, { title }) {
    draft.project.title = title;
  },
});
const setChapterTitle = defineCommand<{ title: string }>({
  id: 'test.chapterTitle',
  label: 'Título do capítulo',
  apply(draft, { title }) {
    draft.project.chapters[0]!.title = title;
  },
});
const setTypewriter = defineCommand<{ speed: number }>({
  id: 'test.player',
  label: 'Velocidade',
  apply(draft, { speed }) {
    draft.project.player.typewriterSpeed = speed;
  },
});

const body = (t: string): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 'ctr',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ align: 'ctr', runs: [{ text: t, font: 'Trebuchet MS', size: 20, bold: true, color: '#FFFFFF' }] }],
});

/** "Reimportar": a SAÍDA do importador (os arquivos originais) + os patches do editor. */
function reimport(
  original: Record<string, string>,
  patches: PatchFile,
): { project: Project; sections: SectionFile[]; warnings: string[] } {
  const project = JSON.parse(original['project.json']!) as Project;
  const sections = project.chapters.flatMap((c) => c.sections.map((s) => JSON.parse(original[s.file]!) as SectionFile));
  const draft = { project, sections };
  const warnings: string[] = [];
  const ctx = {
    warnings: { add: (code: string, msg: string) => warnings.push(`${code}: ${msg}`) },
  } as unknown as ImportContext;
  applyPatches(draft, [patches], () => undefined, ctx);
  return { ...draft, warnings };
}

async function openImported() {
  const original = twoSectionFiles(IMPORTED);
  const files = { ...original };
  const store = createEditorStore({ newUlid: seqUlid() });
  const r = await openProjectInto(store, memSource(files), { journal: null, lock: false });
  expect(r.errors).toEqual([]);
  return { original, files, store, st: () => store.getState() };
}

describe('projeto importado em migração', () => {
  it('1º Salvar NÃO conclui; propriedades viram patches; reimportar mantém as edições', async () => {
    const { original, files, store, st } = await openImported();
    st().dispatch(setTextBody, { slide: 'demo.s256', id: 'demo.s256/3', text: body('Jogar agora') });
    st().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'corrigido' });
    st().dispatch(setTitle, { title: 'Novo título' });
    st().dispatch(setChapterTitle, { title: 'Capítulo 1' });
    st().dispatch(setTypewriter, { speed: 1.5 });
    st().dispatch(setObjectsHidden, { slide: 'demo.s257', ids: ['demo.s257/9'], hidden: false });
    const r = await saveProject(store);
    expect(r.status).toBe('saved');
    expect(r.written).toEqual(['chapters/demo/main.json', 'patches/editor.json', 'editor.json', 'project.json']);
    expect(JSON.parse(files['editor.json']!).state).toBe('migrating');
    expect(sessionOf(store).meta?.state).toBe('migrating');
    const patches = JSON.parse(files['patches/editor.json']!) as PatchFile;
    expect(validatePatchFile(patches).ok).toBe(true);
    expect(files['patches/editor.json']).toBe(serializeDocument(patches));
    expect(patches.patches.map((p) => p.id)).toEqual([
      'editor:chapter:demo',
      'editor:object:demo.s256/3',
      'editor:object:demo.s257/9#remove:/hidden',
      'editor:project',
      'editor:slide:demo.s257',
    ]);
    const chapter = patches.patches[0]!;
    expect(chapter.ops).toEqual([
      { op: 'test', path: '/chapters/0/id', value: 'demo' },
      { op: 'set', path: '/chapters/0/title', value: 'Capítulo 1' },
    ]);
    expect(patches.patches[3]!.ops).toEqual([
      { op: 'set', path: '/player/typewriterSpeed', value: 1.5 },
      { op: 'set', path: '/title', value: 'Novo título' },
    ]);
    // reimportar: a saída do importador + os patches = o que o editor tem
    const again = reimport(original, patches);
    expect(again.warnings.filter((w) => !w.startsWith('patch.applied'))).toEqual([]);
    const doc = st().doc!;
    expect(stableStringify(again.project)).toBe(stableStringify(doc.project));
    expect(stableStringify(again.sections)).toBe(stableStringify(sectionFiles(doc)));
  });

  it('compacta: mesmo alvo + caminho = só a última operação; reexibir/ocultar troca set ↔ remove', async () => {
    const { original, files, store, st } = await openImported();
    st().dispatch(setTextBody, { slide: 'demo.s256', id: 'demo.s256/3', text: body('A') });
    await saveProject(store);
    st().dispatch(setTextBody, { slide: 'demo.s256', id: 'demo.s256/3', text: body('B') });
    st().dispatch(setObjectsHidden, { slide: 'demo.s257', ids: ['demo.s257/9'], hidden: false });
    await saveProject(store);
    let patches = JSON.parse(files['patches/editor.json']!) as PatchFile;
    const text = patches.patches.find((p) => p.id === 'editor:object:demo.s256/3')!;
    expect(text.ops).toHaveLength(1);
    expect(JSON.stringify(text.ops[0])).toContain('"B"');
    expect(text.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(patches.patches.some((p) => p.id === 'editor:object:demo.s257/9#remove:/hidden')).toBe(true);
    st().dispatch(setObjectsHidden, { slide: 'demo.s257', ids: ['demo.s257/9'], hidden: true });
    await saveProject(store);
    patches = JSON.parse(files['patches/editor.json']!) as PatchFile;
    expect(patches.patches.some((p) => p.id.includes('#remove:'))).toBe(false);
    expect(patches.patches.find((p) => p.id === 'editor:object:demo.s257/9')!.ops).toEqual([
      { op: 'set', path: '/hidden', value: true },
    ]);
    const again = reimport(original, patches);
    expect(stableStringify(again.sections)).toBe(stableStringify(sectionFiles(st().doc!)));
    // mesma operação por VALOR: nada muda no arquivo
    expect(mergePatches(patches, migrationDiff(st().savedDoc!, st().doc!).ops)).toBe(patches);
  });

  it('mudança ESTRUTURAL pergunta: "manter" grava com aviso; "concluir" passa a "owned"', async () => {
    const { files, store, st } = await openImported();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'x' });
    st().select({ slide: 'demo.s259', slides: ['demo.s259'] });
    st().dispatch(newSlide, {});
    const asked: string[][] = [];
    const keep = await saveProject(store, { onStructural: async (c) => (asked.push(c), 'keep') });
    expect(keep.status).toBe('saved');
    // um slide inserido = UMA linha (a lista da seção e o slide novo davam "…; slides novos")
    expect(asked[0]).toEqual(['slides novos, excluídos ou movidos']);
    expect(keep.warnings.join(' ')).toMatch(/não sobrevivem a uma reimportação: slides novos, excluídos ou movidos \(/);
    expect(JSON.parse(files['editor.json']!).state).toBe('migrating');
    st().select({ slide: 'demo.s256', slides: ['demo.s256'] });
    st().dispatch(newSlide, {});
    const cancel = await saveProject(store, { onStructural: async () => 'cancel' });
    expect(cancel.status).toBe('cancelled');
    expect(st().isDirty()).toBe(true);
    const done = await saveProject(store, { onStructural: async () => 'conclude' });
    expect(done.status).toBe('saved');
    expect(done.concluded).toBe(true);
    const meta = JSON.parse(files['editor.json']!);
    expect(meta.state).toBe('owned');
    expect(meta.migratedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    // dono: não pergunta mais nem grava patches
    st().dispatch(newSlide, {});
    const later = await saveProject(store, { onStructural: async () => 'cancel' });
    expect(later.status).toBe('saved');
  });

  it('Arquivo › Concluir migração sem outra mudança grava só o editor.json', async () => {
    const { files, store } = await openImported();
    const r = await concludeMigrationNow(store);
    expect(r.written).toEqual(['editor.json']);
    expect(JSON.parse(files['editor.json']!).state).toBe('owned');
  });
});

describe('Concluir migração ANTES da 1ª gravação (o uid nasce fora do Salvar)', () => {
  /** Importado numa "pasta" (com trava entre abas) e diário em memória. */
  async function openFolder(files: Record<string, string>, key: string, opts: Parameters<typeof openProjectInto>[2]) {
    const store = createEditorStore({ newUlid: seqUlid() });
    const r = await openProjectInto(store, { ...memSource(files), kind: 'directory' as const, key }, opts);
    return { store, r };
  }
  const close = (store: ReturnType<typeof createEditorStore>): void => {
    // a aba "morreu": travas soltas, autosave parado (sem gravar)
    for (const c of sessionOf(store).cleanups.splice(0)) c();
  };

  it('a trava passa a valer pelo uid: outra aba (que lê o editor.json) abre somente leitura', async () => {
    const files = twoSectionFiles(IMPORTED);
    const { store: one } = await openFolder(files, 'test:concluir-a', { journal: null });
    expect(sessionOf(one).meta).toBeNull();
    const r = await concludeMigrationNow(one);
    expect(r.status).toBe('saved');
    const uid = sessionOf(one).meta!.uid;
    expect(JSON.parse(files['editor.json']!)).toMatchObject({ uid, state: 'owned' });
    // (a) a trava do uid tem dono
    const probe = await acquireTabLock(uid);
    expect(probe.readOnly).toBe(true);
    probe.release();
    // (b) outra aba chega por OUTRO caminho, lê o editor.json (chave = uid) → somente leitura; Salvar recusa
    const { store: two, r: opened } = await openFolder(files, 'test:concluir-b', { journal: null });
    expect(sessionOf(two).meta?.uid).toBe(uid);
    expect(opened.readOnly).toBe(true);
    two.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'da 2ª aba' });
    expect((await saveProject(two)).status).toBe('readOnly');
    expect(files['chapters/demo/main.json']).not.toContain('da 2ª aba');
    close(one);
    close(two);
  });

  it('com alterações não salvas: o diário e os bytes pendentes migram para o uid — reabrir oferece recuperar', async () => {
    const files = twoSectionFiles(IMPORTED);
    const journal = createMemoryJournalStore();
    const { store } = await openFolder(files, 'test:concluir-diario', {
      journal,
      autosave: { idleMs: 20, maxMs: 200, target: null, doc: null },
    });
    const oldKey = 'test:concluir-diario|minimal';
    pendingAssetsOf(store).put(
      '0123456789abcdef',
      'assets/0123456789abcdef.png',
      new Blob([new Uint8Array([1, 2, 3])]),
    );
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'não salvo' });
    await tick(80);
    expect([...journal.entries.keys()]).toEqual([oldKey]);
    expect(journal.blobList.map((b) => b.key)).toEqual([oldKey]);

    expect((await concludeMigrationNow(store)).status).toBe('saved');
    const uid = sessionOf(store).meta!.uid;
    expect(store.getState().isDirty()).toBe(true);
    // nada fica órfão na chave antiga; a entrada (regravada) e os bytes estão no uid
    expect([...journal.entries.keys()]).toEqual([uid]);
    expect(journal.entries.get(uid)!.slides['demo.s256']?.notes).toBe('não salvo');
    expect(journal.blobList.map((b) => b.key)).toEqual([uid]);
    // edição DEPOIS de concluir também vai para o uid (autosave e bytes novos)
    pendingAssetsOf(store).put('fedcba9876543210', 'assets/fedcba9876543210.png', new Blob([new Uint8Array([4])]));
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'depois de concluir' });
    await tick(80);
    expect([...journal.entries.keys()]).toEqual([uid]);
    expect(new Set(journal.blobList.map((b) => b.key))).toEqual(new Set([uid]));

    // a aba cai sem salvar → reabrir a mesma pasta oferece recuperar e recupera tudo
    close(store);
    const { store: again, r } = await openFolder(files, 'test:concluir-diario', { journal, autosave: false });
    expect(r.recovery).toBe('offered');
    expect(ioView(again.getState()).recovery).toMatchObject({ slides: 2, assets: 2, mismatch: [] });
    expect(await recoverJournal(again)).toBe(true);
    const doc = again.getState().doc!;
    expect(doc.slides['demo.s256']!.notes).toBe('não salvo');
    expect(doc.slides['demo.s257']!.notes).toBe('depois de concluir');
    expect(pendingAssetsOf(again).has('0123456789abcdef')).toBe(true);
    expect(pendingAssetsOf(again).has('fedcba9876543210')).toBe(true);
    close(again);
  });

  it('documento limpo: concluir não deixa diário para trás', async () => {
    const files = twoSectionFiles(IMPORTED);
    const journal = createMemoryJournalStore();
    const { store } = await openFolder(files, 'test:concluir-limpo', { journal, lock: false, autosave: false });
    expect((await concludeMigrationNow(store)).status).toBe('saved');
    expect(journal.entries.size).toBe(0);
    expect(journal.blobList).toEqual([]);
    close(store);
  });
});

describe('migração concluída e projeto do editor', () => {
  it('Concluir migração DEPOIS de gravar: o uid continua o mesmo', async () => {
    const { store, st } = await openImported();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'x' });
    expect((await saveProject(store)).status).toBe('saved');
    const uid = sessionOf(store).meta!.uid;
    const r = await concludeMigrationNow(store);
    expect(r.written).toEqual(['editor.json']);
    expect(sessionOf(store).meta).toMatchObject({ uid, state: 'owned' });
  });

  it('projeto NOVO (sem `import`) nasce "owned" e não grava patches', async () => {
    const files = twoSectionFiles();
    const store = createEditorStore();
    await openProjectInto(store, memSource(files), { journal: null, lock: false });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'x' });
    const r = await saveProject(store);
    expect(r.written).toEqual(['chapters/demo/main.json', 'editor.json']);
    expect(JSON.parse(files['editor.json']!).state).toBe('owned');
    expect(files['patches/editor.json']).toBeUndefined();
  });
});
