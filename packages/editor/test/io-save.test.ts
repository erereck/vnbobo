// @vitest-environment node
/**
 * SALVAR (docs/EDITOR.md §8.3, PLANO_F4 E02): ida e volta igual e com os bytes de
 * `serializeDocument`; só o que mudou é gravado (comparação por VALOR); desfazer até o gravado =
 * nada; edição DURANTE a gravação continua suja; falha injetada em cada passo → reabrir dá o antigo
 * inteiro ou o novo inteiro (sem diário); arquivo mudado por fora → pergunta; somente leitura.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { serializeDocument, stableStringify, type TextBody } from '@vnbobo/format';
import { moveSlides, newSlide, setSlideNotes } from '../src/doc/commands/slides.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import { defineCommand } from '../src/doc/command.ts';
import { changedSince, orderedSlideIds, placeOf, sectionFileOf, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemoryFs, faultyFs, InjectedFault, textBytes, type ProjectFs } from '../src/io/fs.ts';
import { createMemoryJournalStore } from '../src/io/journal.ts';
import { acquireTabLock } from '../src/io/lock.ts';
import { openProjectInto } from '../src/io/open.ts';
import { rebaseProjectId, saveProject, whenSaved } from '../src/io/save.ts';
import { sessionOf } from '../src/io/session.ts';
import { diskFs, fsSource, memSource, twoSectionFiles } from './io-support.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

const NO_PERSIST = { journal: null, lock: false } as const;

async function open(
  source: Parameters<typeof openProjectInto>[1],
  store: EditorStore = createEditorStore({ newUlid: seqUlid() }),
) {
  const r = await openProjectInto(store, source, NO_PERSIST);
  expect(r.errors).toEqual([]);
  return store;
}

/** O documento como ficaria no disco (para comparar aberturas). */
/** (`stableStringify`: a ordem das chaves de um objeto editado difere da do arquivo canônico) */
const plain = (doc: EditorDoc): string => stableStringify({ project: doc.project, slides: doc.slides });

function text(t: string): TextBody {
  return {
    insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
    anchor: 'ctr',
    wrap: true,
    autofit: 'none',
    paragraphs: [{ align: 'ctr', runs: [{ text: t, font: 'Trebuchet MS', size: 20, bold: true, color: '#FFFFFF' }] }],
  };
}

describe('salvar', () => {
  it('abrir → editar → salvar → reabrir: documento IGUAL e bytes de serializeDocument', async () => {
    const files = twoSectionFiles();
    const store = await open(memSource(files));
    const st = () => store.getState();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'nota nova' });
    st().dispatch(setTextBody, { slide: 'demo.s256', id: 'demo.s256/3', text: text('Jogar') });
    st().select({ slide: 'demo.s259', slides: ['demo.s259'] });
    st().dispatch(newSlide, {});
    expect(st().isDirty()).toBe(true);
    const r = await saveProject(store);
    expect(r.status).toBe('saved');
    expect(r.message).toBeUndefined();
    // seções, editor.json e por último o project.json
    expect(r.written).toEqual(['chapters/demo/main.json', 'chapters/demo/fim.json', 'editor.json', 'project.json']);
    expect(st().isDirty()).toBe(false);
    const doc = st().doc!;
    expect(files['project.json']).toBe(serializeDocument(doc.project));
    for (const s of doc.project.chapters[0]!.sections)
      expect(files[s.file]).toBe(serializeDocument(sectionFileOf(doc, 'demo', s.id)));
    expect(JSON.parse(files['editor.json']!)).toMatchObject({ editedBy: 'novelo-editor', state: 'owned', version: 1 });
    expect(Object.keys(files).some((f) => f.endsWith('.tmp') || f === '.novelo-save.json')).toBe(false);
    const again = await open(memSource(files));
    expect(plain(again.getState().doc!)).toEqual(plain(doc));
    expect(sessionOf(again).meta?.uid).toBe(sessionOf(store).meta?.uid);
  });

  it('editar 1 slide grava SÓ a seção dele; desfazer até o gravado → Salvar grava NADA', async () => {
    const files = twoSectionFiles();
    const store = await open(memSource(files));
    const st = () => store.getState();
    st().dispatch(setSlideNotes, { slide: 'demo.s259', notes: 'a' });
    expect((await saveProject(store)).written).toEqual(['chapters/demo/fim.json', 'editor.json']);
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'b' });
    const r = await saveProject(store);
    expect(r.written).toEqual(['chapters/demo/main.json']);
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'c' });
    st().undo();
    expect(st().isDirty()).toBe(false);
    const before = { ...files };
    const nothing = await saveProject(store);
    expect(nothing.status).toBe('nothing');
    expect(nothing.written).toEqual([]);
    expect(files).toEqual(before);
  });

  it('onSaved: chamado UMA vez, só quando grava, logo depois do markSaved (mesmo bloco síncrono)', async () => {
    const files = twoSectionFiles();
    const store = await open(memSource(files));
    const st = () => store.getState();
    const calls: { status: string; dirty: boolean; written: string[] }[] = [];
    const onSaved = (r: Awaited<ReturnType<typeof saveProject>>): void =>
      void calls.push({ status: r.status, dirty: st().isDirty(), written: r.written });
    // a interface põe o "salvo" no estado de visão aqui: a mesma notificação do store vê o documento limpo
    let seenClean = 0;
    const unsub = store.subscribe((s, prev) => {
      if (prev.savedDoc !== s.savedDoc && !s.isDirty()) seenClean = calls.length;
    });
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'antes de gravar' });
    const r = await saveProject(store, { onSaved });
    unsub();
    expect(r.status).toBe('saved');
    expect(calls).toEqual([{ status: 'saved', dirty: false, written: r.written }]);
    expect(seenClean).toBe(0); // o markSaved veio ANTES do onSaved
    // nada a gravar / somente leitura: não chama
    expect((await saveProject(store, { onSaved })).status).toBe('nothing');
    expect(calls).toHaveLength(1);
  });

  it('referência diferente com bytes IGUAIS não é regravada (comparação por valor)', async () => {
    const files = twoSectionFiles();
    const store = await open(memSource(files));
    const st = () => store.getState();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'x' });
    await saveProject(store);
    // muda e volta com OUTRO comando: referência nova, conteúdo igual ao gravado
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'y' });
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'x' });
    expect(changedSince(st().savedDoc!, st().doc!).sections).toEqual(['demo/main']);
    const r = await saveProject(store);
    expect(r.status).toBe('nothing');
    expect(r.skipped).toEqual(['chapters/demo/main.json']);
    expect(st().isDirty()).toBe(false);
  });

  it('edição feita DURANTE a gravação continua suja', async () => {
    const files = twoSectionFiles();
    const src = memSource(files);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => (release = done));
    const slowFs: ProjectFs = {
      ...src.fs!,
      async write(path, data) {
        await gate;
        return src.fs!.write(path, data);
      },
    };
    const store = await open({ ...src, fs: slowFs });
    const st = () => store.getState();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'antes' });
    const saving = saveProject(store);
    await new Promise((done) => setTimeout(done, 10));
    st().dispatch(setSlideNotes, { slide: 'demo.s259', notes: 'durante' });
    release();
    expect((await saving).status).toBe('saved');
    expect(JSON.parse(files['chapters/demo/main.json']!).slides[0].notes).toBe('antes');
    expect(JSON.parse(files['chapters/demo/fim.json']!).slides[1].notes).toBeUndefined();
    expect(st().isDirty()).toBe(true);
    expect(changedSince(st().savedDoc!, st().doc!).sections).toEqual(['demo/fim']);
    expect((await saveProject(store)).written).toEqual(['chapters/demo/fim.json']);
    expect(st().isDirty()).toBe(false);
  });

  it('falha injetada em CADA passo da gravação: reabrir dá o antigo inteiro ou o novo inteiro (sem diário)', async () => {
    // a edição toca as duas seções e o project.json (mover um slide de seção) + 1ª gravação (editor.json)
    const edit = (store: EditorStore): void => {
      store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'nova' });
      store.getState().dispatch(moveSlides, { ids: ['demo.s257'], to: { chapter: 'demo', section: 'fim', index: 0 } });
    };
    const reference = await (async () => {
      const files = twoSectionFiles();
      const store = await open(memSource(files));
      const old = plain(store.getState().doc!);
      edit(store);
      const r = await saveProject(store);
      return { old, fresh: plain(store.getState().doc!), ops: r.written.length };
    })();
    expect(reference.ops).toBe(4);
    // manifesto + 4 .tmp + commit + 4 trocas + apagar o manifesto = 11 operações
    let k = 0;
    const outcomes = { old: 0, fresh: 0 };
    for (; k < 20; k++) {
      const disk = createMemoryFs(twoSectionFiles());
      const faulty = faultyFs(disk, k);
      const store = await open(fsSource(faulty, `k${k}`));
      edit(store);
      const r = await saveProject(store);
      if (!faulty.failed()) {
        expect(r.status).toBe('saved');
        break;
      }
      expect(r.status).toBe('failed');
      expect(r.message).toMatch(/Não foi possível salvar/);
      expect(store.getState().isDirty()).toBe(true);
      // reabrir pelo DISCO (sem diário, sem a falha): a abertura conclui ou desfaz a gravação
      const again = createEditorStore();
      const reopened = await openProjectInto(again, fsSource(disk, `k${k}b`), NO_PERSIST);
      expect(reopened.errors).toEqual([]);
      expect(reopened.integrity.errors).toBe(0);
      const now = plain(again.getState().doc!);
      const isOld = now === reference.old;
      const isFresh = now === reference.fresh;
      expect(isOld || isFresh, `k=${k}`).toBe(true);
      expect(isOld).toBe(k <= 5);
      if (isOld) outcomes.old++;
      else outcomes.fresh++;
      expect([...disk.files.keys()].some((f) => f.endsWith('.tmp') || f === '.novelo-save.json')).toBe(false);
    }
    expect(k).toBe(11);
    expect(outcomes).toEqual({ old: 6, fresh: 5 });
  });

  it('nova tentativa na MESMA sessão depois de uma falha conclui a gravação anterior e grava', async () => {
    const disk = createMemoryFs(twoSectionFiles());
    let fail = true;
    const flaky: ProjectFs = {
      ...disk,
      async move(a, b) {
        if (fail) {
          fail = false;
          throw new InjectedFault('caiu na troca');
        }
        return disk.move(a, b);
      },
    };
    const store = await open(fsSource(flaky, 'flaky'));
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'um' });
    expect((await saveProject(store)).status).toBe('failed');
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s259', notes: 'dois' });
    const r = await saveProject(store);
    expect(r.status).toBe('saved');
    const again = await open(fsSource(disk, 'flaky2'));
    expect(again.getState().doc!.slides['demo.s256']!.notes).toBe('um');
    expect(again.getState().doc!.slides['demo.s259']!.notes).toBe('dois');
    // as trocas da 1ª fase andam em PARALELO: o editor.json da tentativa que caiu já estava no lugar —
    // a nova tentativa o adota (mesmo `uid`, sem falso "mudou fora")
    const onDisk = JSON.parse(new TextDecoder().decode((await disk.read('editor.json'))!)) as { uid: string };
    expect(sessionOf(store).meta?.uid).toBe(onDisk.uid);
  });

  it('o uid que nasce na RECUPERAÇÃO de uma gravação que caiu também leva a trava e o diário', async () => {
    const disk = createMemoryFs(twoSectionFiles());
    let fail = true;
    const flaky: ProjectFs = {
      ...disk,
      async move(a, b) {
        if (fail) {
          fail = false;
          throw new InjectedFault('caiu na troca');
        }
        return disk.move(a, b);
      },
    };
    const journal = createMemoryJournalStore();
    const store = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(store, fsSource(flaky, 'flaky-uid'), {
      journal,
      autosave: { idleMs: 20, maxMs: 200, target: null, doc: null },
    });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'um' });
    await new Promise((done) => setTimeout(done, 60));
    expect([...journal.entries.keys()]).toEqual(['test:flaky-uid|minimal']);
    expect((await saveProject(store)).status).toBe('failed');
    expect(sessionOf(store).meta).toBeNull();
    // a nova tentativa recupera a anterior (que já tinha posto o editor.json) e grava
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s259', notes: 'dois' });
    expect((await saveProject(store)).status).toBe('saved');
    await whenSaved(store);
    const uid = sessionOf(store).meta!.uid;
    const probe = await acquireTabLock(uid);
    expect(probe.readOnly).toBe(true);
    probe.release();
    // nada órfão na chave antiga (limpo depois de gravar)
    expect(journal.entries.size).toBe(0);
    for (const c of sessionOf(store).cleanups.splice(0)) c();
  });

  it('o manifesto só é relido antes de gravar depois de uma FALHA (a abertura já recuperou)', async () => {
    const disk = createMemoryFs(twoSectionFiles());
    const reads: string[] = [];
    let fail = false;
    const watched: ProjectFs = {
      ...disk,
      async read(p) {
        reads.push(p);
        return disk.read(p);
      },
      async move(a, b) {
        if (fail) {
          fail = false;
          throw new InjectedFault('caiu na troca');
        }
        return disk.move(a, b);
      },
    };
    const store = await open(fsSource(watched, 'manifesto'));
    const manifestReads = (): number => reads.filter((p) => p === '.novelo-save.json').length;
    expect(manifestReads()).toBe(1); // a abertura
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'um' });
    expect((await saveProject(store)).status).toBe('saved');
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'dois' });
    expect((await saveProject(store)).status).toBe('saved');
    expect(manifestReads()).toBe(1); // gravações sem falha: nenhuma ida a mais
    fail = true;
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'três' });
    expect((await saveProject(store)).status).toBe('failed');
    expect(await disk.read('.novelo-save.json')).not.toBeNull(); // ficou no meio
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s259', notes: 'quatro' });
    expect((await saveProject(store)).status).toBe('saved');
    expect(manifestReads()).toBe(2); // depois da falha: conclui a anterior antes de gravar
    expect(await disk.read('.novelo-save.json')).toBeNull();
    const again = await open(fsSource(disk, 'manifesto2'));
    expect(again.getState().doc!.slides['demo.s256']!.notes).toBe('três');
    expect(again.getState().doc!.slides['demo.s259']!.notes).toBe('quatro');
  });

  it('arquivo mudado POR FORA antes do Salvar → pergunta; Cancelar não grava, Sobrescrever grava', async () => {
    const files = twoSectionFiles();
    const store = await open(memSource(files));
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'minha' });
    // outro programa (git, OneDrive, outra aba) regravou a seção
    files['chapters/demo/main.json'] = files['chapters/demo/main.json']!.replace('"Título"', '"Título (de fora)"');
    const asked: string[][] = [];
    const cancelled = await saveProject(store, { onConflict: async (f) => (asked.push(f), 'cancel') });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.conflict?.files).toEqual(['chapters/demo/main.json']);
    expect(asked).toEqual([['chapters/demo/main.json']]);
    expect(files['chapters/demo/main.json']).toContain('(de fora)');
    expect(store.getState().isDirty()).toBe(true);
    const over = await saveProject(store, { onConflict: async () => 'overwrite' });
    expect(over.status).toBe('saved');
    expect(files['chapters/demo/main.json']).not.toContain('(de fora)');
    // project.json mudado por fora também é conflito (a lista de slides pode ter mudado)
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'outra' });
    files['project.json'] = files['project.json']!.replace('"Projeto mínimo (fixture)"', '"Outro título"');
    const r = await saveProject(store);
    expect(r.status).toBe('cancelled');
    expect(r.conflict?.files).toEqual(['project.json']);
  });

  it('somente leitura (exemplo embutido) recusa com a dica de Salvar como', async () => {
    const src = {
      ...memSource(twoSectionFiles()),
      fs: null,
      writer: null,
      readOnlyReason: 'Exemplo: use Salvar como…',
    };
    const store = await open(src);
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'x' });
    const r = await saveProject(store);
    expect(r.status).toBe('readOnly');
    expect(r.message).toMatch(/Salvar como/);
  });

  it('erro ESTRUTURAL bloqueia; link para slide inexistente é só aviso', async () => {
    const files = twoSectionFiles();
    const store = await open(memSource(files));
    const st = () => store.getState();
    // um link quebrado criado pelo usuário: grava, com aviso
    st().dispatch(setTextBody, { slide: 'demo.s256', id: 'demo.s256/3', text: text('Ir') });
    const doc = st().doc!;
    const broken = {
      ...doc,
      slides: {
        ...doc.slides,
        'demo.s256': {
          ...doc.slides['demo.s256']!,
          objects: doc.slides['demo.s256']!.objects.map((o) =>
            o.id === 'demo.s256/3' ? { ...o, on: { click: [{ do: 'goto' as const, slide: 'demo.s999' }] } } : o,
          ),
        },
      },
    };
    store.setState({ doc: broken });
    const r = await saveProject(store);
    expect(r.status).toBe('saved');
    expect(r.warnings.join(' ')).toMatch(/aviso\(s\) de integridade/);
    // seção que não bate com o project.json (erro estrutural): não grava nada
    const before = { ...files };
    const cur = st().doc!;
    store.setState({
      doc: {
        ...cur,
        project: {
          ...cur.project,
          chapters: [
            {
              ...cur.project.chapters[0]!,
              sections: [
                { ...cur.project.chapters[0]!.sections[0]!, hidden: ['demo.s256'] },
                cur.project.chapters[0]!.sections[1]!,
              ],
            },
          ],
        },
      },
    });
    const bad = await saveProject(store);
    expect(bad.status).toBe('invalid');
    expect(bad.message).toMatch(/erros que impedem/);
    expect(files).toEqual(before);
  });
});

/** Troca o `project` INTEIRO (como o "Recuperar" do diário): o patch carrega o ID junto. */
const replaceProject = defineCommand<{ title: string }>({
  id: 'test.replaceProject',
  label: 'Trocar o projeto',
  apply(draft, { title }) {
    draft.project = { ...JSON.parse(JSON.stringify(draft.project)), title };
  },
});

describe('ID do projeto sem entrada na história (Salvar como)', () => {
  it('rebaseProjectId: nenhuma entrada; desfazer/refazer nunca devolvem o ID velho; sujo até gravar; gravar não apaga o refazer', async () => {
    const files = twoSectionFiles();
    const store = await open(memSource(files));
    const st = () => store.getState();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'um' });
    st().dispatch(replaceProject, { title: 'Título trocado' });
    expect(st().history.past.map((e) => e.label)).toEqual(['Editar anotações', 'Trocar o projeto']);
    // um redo pendente também é rebaseado
    st().undo();
    expect(st().history.future.length).toBe(1);
    expect(rebaseProjectId(store, 'novo-id')).toBe(true);
    expect(st().doc!.project.id).toBe('novo-id');
    expect(st().history.past.map((e) => e.label)).toEqual(['Editar anotações']);
    expect(st().savedDoc!.project.id).toBe('minimal'); // o disco ainda tem o ID velho
    expect(st().isDirty()).toBe(true);
    // refazer a troca do projeto inteiro (o patch levava o ID velho) e desfazer tudo: o ID fica
    expect(st().redo()).toBe(true);
    expect(st().doc!.project).toMatchObject({ id: 'novo-id', title: 'Título trocado' });
    while (st().canUndo()) st().undo();
    expect(st().doc!.project.id).toBe('novo-id');
    expect(st().isDirty()).toBe(true); // nenhum ponto da história é "o gravado" até regravar o project.json
    // gravar regrava o project.json com o ID novo e NÃO apaga o refazer
    sessionOf(store).projectId = 'novo-id';
    const r = await saveProject(store);
    expect(r.status).toBe('saved');
    expect(JSON.parse(files['project.json']!).id).toBe('novo-id');
    expect(st().isDirty()).toBe(false);
    expect(st().history.future.length).toBe(2);
    expect(st().redo() && st().redo()).toBe(true);
    expect(st().doc!.project).toMatchObject({ id: 'novo-id', title: 'Título trocado' });
    // ID inválido recusa; o mesmo ID não mexe no documento
    expect(rebaseProjectId(store, 'Inválido!')).toBe(false);
    const doc = st().doc;
    expect(rebaseProjectId(store, 'novo-id')).toBe(true);
    expect(st().doc).toBe(doc);
  });

  it('com uma transação aberta cai no comando (as prévias guardam o documento de antes)', async () => {
    const store = await open(memSource(twoSectionFiles()));
    const tx = store.getState().begin('Gesto');
    tx.preview(setSlideNotes, { slide: 'demo.s256', notes: 'prévia' });
    expect(rebaseProjectId(store, 'outro-id')).toBe(true);
    expect(store.getState().doc!.project.id).toBe('outro-id');
    expect(store.getState().inTransaction()).toBe(false);
  });
});

const SUB_REAL = join(LOCAL_PROJECTS, 'subteste');
const HAS_SUB = existsSync(join(SUB_REAL, 'project.json'));
let subCopy: string | null = null;
afterAll(() => {
  if (subCopy) rmSync(subCopy, { recursive: true, force: true });
});

describe.skipIf(!HAS_SUB)('SUB TESTE() importado (cópia em pasta temporária)', () => {
  it('editar 1 slide do ep3 → Salvar grava 1 seção + editor.json + patches (em migração); reabrir igual', async () => {
    subCopy = mkdtempSync(join(tmpdir(), 'vnbobo-editor-save-'));
    cpSync(join(SUB_REAL, 'project.json'), join(subCopy, 'project.json'));
    cpSync(join(SUB_REAL, 'chapters'), join(subCopy, 'chapters'), { recursive: true });
    const fs = await diskFs(subCopy);
    const store = createEditorStore({ newUlid: seqUlid() });
    const r = await openProjectInto(store, fsSource(fs, 'sub'), { ...NO_PERSIST, focusChapter: 'ep3' });
    expect(r.errors).toEqual([]);
    const doc = store.getState().doc!;
    const ep3 = orderedSlideIds(doc.project).filter((id) => placeOf(doc.project, id)?.chapter === 'ep3');
    const target = ep3[10]!;
    const place = placeOf(doc.project, target)!;
    const file = doc.project.chapters[place.ci]!.sections[place.si]!.file;
    // 1ª gravação (cria editor.json "em migração" e o patch)
    store.getState().dispatch(setSlideNotes, { slide: target, notes: 'corrigido no editor' });
    const first = await saveProject(store);
    expect(first.status).toBe('saved');
    expect(first.written).toEqual([file, 'patches/editor.json', 'editor.json']);
    expect(JSON.parse(readFileSync(join(subCopy, 'editor.json'), 'utf8')).state).toBe('migrating');
    // 2ª: SÓ a seção (o patch muda junto porque a nota mudou)
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      store.getState().dispatch(setSlideNotes, { slide: target, notes: `versão ${i}` });
      const t0 = performance.now();
      const s = await saveProject(store);
      times.push(performance.now() - t0);
      expect(s.written).toEqual([file, 'patches/editor.json']);
    }
    times.sort((a, b) => a - b);
    const median = times[2]!;
    console.log(
      `[editor E02] SUB: salvar 1 slide (seção ${file}) mediana ${median.toFixed(0)} ms (${times.map((t) => t.toFixed(0)).join('/')})`,
    );
    // a meta (< 300 ms) é medida no Edge sobre o build de produção (e2e/E02-save-recover.ts); aqui só um
    // teto folgado: com outros agentes rodando, a CPU disputada multiplica os tempos por até 20×
    expect(median).toBeLessThan(15_000);
    expect(JSON.parse(readFileSync(join(subCopy, 'editor.json'), 'utf8')).state).toBe('migrating');
    const again = createEditorStore();
    const r2 = await openProjectInto(again, fsSource(fs, 'sub2'), NO_PERSIST);
    expect(r2.errors).toEqual([]);
    expect(again.getState().doc!.slides[target]!.notes).toBe('versão 4');
    expect(readFileSync(join(subCopy, ...file.split('/')), 'utf8')).toBe(
      serializeDocument(sectionFileOf(store.getState().doc!, place.chapter, place.section)),
    );
  }, 120_000);
});

void textBytes;
