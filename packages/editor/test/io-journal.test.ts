// @vitest-environment node
/**
 * DIÁRIO (autosave e recuperação — docs/EDITOR.md §8.5) e bytes PENDENTES (§8.6): o diário guarda
 * os slides mudados + o hash-base; reabrir com o hash batendo oferece recuperar e o comando
 * "Recuperar" devolve o documento (inclusive uma imagem inserida e não gravada); hash diferente não
 * aplica sozinho; gravar limpa; o diário migra para o `uid` na 1ª gravação; trava entre abas;
 * hidratação tolerante.
 */
import { describe, expect, it } from 'vitest';
import { emptySlide, serializeDocument, stableStringify, type AssetEntry, type SectionFile } from '@vnbobo/format';
import { defineCommand } from '../src/doc/command.ts';
import { newSlide, setSlideNotes } from '../src/doc/commands/slides.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { assetResolverFor } from '../src/io/assets.ts';
import {
  createMemoryJournalStore,
  journalEntryOf,
  startAutosave,
  STASH_PREFIX,
  withStash,
  type JournalEntry,
  type StashStorage,
} from '../src/io/journal.ts';
import { acquireTabLock, type LockMessage } from '../src/io/lock.ts';
import {
  autosaveOfSession,
  journalOfSession,
  openProjectInto,
  recoveryOfferOf,
  retrySection,
  startSessionAutosave,
} from '../src/io/open.ts';
import { pendingAssetsOf } from '../src/io/pending-assets.ts';
import { discardRecoveryOffer, recoverJournal } from '../src/io/recovery.ts';
import { saveProject, whenSaved } from '../src/io/save.ts';
import { sessionOf } from '../src/io/session.ts';
import { ioView } from '../src/io/view.ts';
import { memSource, tick, twoSectionFiles } from './io-support.ts';
import { seqUlid } from './support.ts';

/** PNG 1×1 (sintético). */
const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);

const addAsset = defineCommand<{ id: string; entry: AssetEntry }>({
  id: 'test.addAsset',
  label: 'Inserir imagem',
  apply(draft, { id, entry }) {
    draft.project.assets[id] = entry;
    const s = draft.slides['demo.s259']!;
    draft.slides['demo.s259'] = {
      ...s,
      background: { type: 'image', image: { asset: id }, mode: 'stretch' },
    } as typeof s;
  },
});

async function sha16(data: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', data.slice().buffer));
  return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('diário e recuperação', () => {
  it('editar → diário (3 s ocioso) → "recarregar" → recuperar devolve o documento, inclusive a imagem pendente', async () => {
    const files = twoSectionFiles();
    const journal = createMemoryJournalStore();
    const store = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(store, memSource(files), {
      journal,
      lock: false,
      autosave: { idleMs: 20, maxMs: 200, target: null, doc: null },
    });
    const st = () => store.getState();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'não salvo' });
    st().select({ slide: 'demo.s259', slides: ['demo.s259'] });
    st().dispatch(newSlide, {});
    // imagem inserida (E08): AssetEntry por comando + bytes no PendingAssets
    const id = await sha16(PNG);
    const entry: AssetEntry = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${id}.png`,
      bytes: PNG.length,
      w: 1,
      h: 1,
      hasAlpha: true,
      originalName: 'pixel.png',
      origin: [{ file: 'pixel.png' }],
    };
    st().dispatch(addAsset, { id, entry });
    pendingAssetsOf(store).put(id, entry.file, new Blob([PNG], { type: 'image/png' }));
    await tick(80);
    const saved = journal.entries.get(`mem:mem|minimal`);
    expect(saved).toBeTruthy();
    expect(Object.keys(saved!.slides).sort()).toEqual(['demo.s256', 'demo.s259', st().selection.slide!].sort());
    expect(saved!.project).toBeTruthy();
    expect(saved!.base['project.json']).toMatch(/^[0-9a-f]{64}$/);
    expect(saved!.assets).toEqual([id]);
    expect(journal.blobList.map((b) => b.asset)).toEqual([id]);
    const edited = stableStringify({ p: st().doc!.project, s: st().doc!.slides });

    // "recarregar a página": store novo, mesmos arquivos, mesmo banco
    const again = createEditorStore({ newUlid: seqUlid() });
    const r = await openProjectInto(again, memSource(files), { journal, lock: false, autosave: false });
    expect(r.recovery).toBe('offered');
    const info = ioView(again.getState()).recovery!;
    expect(info.mismatch).toEqual([]);
    expect(info).toMatchObject({ slides: 3, project: true, assets: 1 });
    expect(recoveryOfferOf(sessionOf(again))).toBeTruthy();
    // "Recuperar": os bytes da imagem voltam ANTES do documento (o palco desenha logo depois do
    // despacho — com a URL do servidor, a imagem ainda não gravada daria 404)
    let pendingWhenDocChanged: boolean | null = null;
    const unsub = again.subscribe((s, prev) => {
      if (s.doc !== prev.doc && pendingWhenDocChanged === null) pendingWhenDocChanged = pendingAssetsOf(again).has(id);
    });
    expect(await recoverJournal(again)).toBe(true);
    unsub();
    expect(pendingWhenDocChanged).toBe(true);
    expect(ioView(again.getState()).recovery).toBeNull();
    expect(again.getState().undoLabel()).toBe('Recuperar alterações não salvas');
    expect(stableStringify({ p: again.getState().doc!.project, s: again.getState().doc!.slides })).toBe(edited);
    expect(again.getState().isDirty()).toBe(true);
    // a imagem pendente aparece pelo blob: (nada de 404 no servidor)
    const resolver = assetResolverFor(sessionOf(again).source!);
    expect(resolver.imageUrl({ asset: id })).toMatch(/^blob:/);
    // salvar grava o asset ANTES das seções e limpa o diário
    const s = await saveProject(again, { journal });
    await whenSaved(again); // a limpeza do diário vem depois da resposta
    expect(s.message).toBeUndefined();
    expect(s.written[0]).toBe(entry.file);
    expect(s.written.at(-1)).toBe('project.json');
    expect(journal.entries.size).toBe(0);
    expect(journal.blobList).toEqual([]);
    expect(pendingAssetsOf(again).ids()).toEqual([]);
    expect(resolver.imageUrl({ asset: id })).toBe(`memory://mem/${id}`);
    // o diário de antes da 1ª gravação (chave da localização) migrou para o uid (e foi limpo)
    expect(sessionOf(again).meta?.uid).toBeTruthy();
  });

  it('arquivo mudado POR FORA depois do diário: oferece, mas mostra o conflito (não aplica sozinho)', async () => {
    const files = twoSectionFiles();
    const journal = createMemoryJournalStore();
    const store = createEditorStore();
    await openProjectInto(store, memSource(files), { journal, lock: false, autosave: false });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'diário' });
    await startAutosaveNow(store, journal);
    files['chapters/demo/main.json'] = files['chapters/demo/main.json']!.replace('"Título"', '"Mudado fora"');
    const again = createEditorStore();
    const r = await openProjectInto(again, memSource(files), { journal, lock: false, autosave: false });
    expect(r.recovery).toBe('mismatch');
    expect(ioView(again.getState()).recovery!.mismatch).toEqual(['chapters/demo/main.json']);
    expect(again.getState().doc!.slides['demo.s256']!.notes).toBeUndefined();
  });

  it('diário só com bytes de imagem que o documento não usa (ex. Alterar Imagem… desfeito): NÃO pergunta e o diário sai (pedido 6 do E08, W6)', async () => {
    const files = twoSectionFiles();
    const journal = createMemoryJournalStore();
    const key = 'mem:mem|minimal';
    await journal.put({
      key,
      projectId: 'minimal',
      title: 'Projeto mínimo',
      label: 'mem',
      updatedAt: 1,
      base: {},
      slides: {},
      assets: ['0123456789abcdef'],
    });
    await journal.putBlob({
      key,
      asset: '0123456789abcdef',
      file: 'assets/0123456789abcdef.png',
      mime: 'image/png',
      blob: new Blob([PNG], { type: 'image/png' }),
    });
    const store = createEditorStore();
    const r = await openProjectInto(store, memSource(files), { journal, lock: false, autosave: false });
    expect(r.recovery).toBeUndefined();
    expect(ioView(store.getState()).recovery).toBeNull();
    expect(journal.entries.size).toBe(0);
    expect(journal.blobList).toEqual([]);
  });

  it('documento limpo (salvo ou desfeito até o gravado) apaga o diário', async () => {
    const files = twoSectionFiles();
    const journal = createMemoryJournalStore();
    const store = createEditorStore();
    await openProjectInto(store, memSource(files), {
      journal,
      lock: false,
      autosave: { idleMs: 10, maxMs: 100, target: null, doc: null },
    });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'x' });
    await tick(40);
    expect(journal.entries.size).toBe(1);
    store.getState().undo();
    await tick(40);
    expect(journal.entries.size).toBe(0);
  });

  it('autosave grava também a cada ≤ maxMs com edição contínua e em pagehide/visibilitychange', async () => {
    const files = twoSectionFiles();
    const journal = createMemoryJournalStore();
    const store = createEditorStore();
    await openProjectInto(store, memSource(files), { journal, lock: false, autosave: false });
    const target = new EventTarget();
    const docEl = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
    const auto = startAutosave(sessionOf(store), store, journal, {
      idleMs: 1000,
      maxMs: 60,
      target: target as unknown as Window,
      doc: docEl as unknown as Document,
    });
    for (let i = 0; i < 8; i++) {
      store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: `n${i}` });
      await tick(15);
    }
    expect(auto.writes()).toBeGreaterThanOrEqual(1);
    const before = auto.writes();
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'fim' });
    target.dispatchEvent(new Event('pagehide'));
    await tick(5);
    expect(auto.writes()).toBe(before + 1);
    expect(journal.entries.values().next().value!.slides['demo.s256']!.notes).toBe('fim');
    docEl.visibilityState = 'hidden';
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'escondida' });
    docEl.dispatchEvent(new Event('visibilitychange'));
    await tick(5);
    expect(journal.entries.values().next().value!.slides['demo.s256']!.notes).toBe('escondida');
    auto.stop();
  });

  it('o diário (por slide) não carrega seções inteiras', () => {
    const files = twoSectionFiles();
    const store = createEditorStore();
    return openProjectInto(store, memSource(files), { journal: null, lock: false }).then(() => {
      const saved = store.getState().savedDoc!;
      store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'só este' });
      const e = journalEntryOf(sessionOf(store), saved, store.getState().doc!, [], 0)!;
      expect(Object.keys(e.slides)).toEqual(['demo.s257']);
      expect(e.project).toBeUndefined();
      expect(Object.keys(e.base).sort()).toEqual(['chapters/demo/main.json', 'project.json']);
    });
  });
});

async function startAutosaveNow(
  store: ReturnType<typeof createEditorStore>,
  journal: ReturnType<typeof createMemoryJournalStore>,
) {
  const auto = startAutosave(sessionOf(store), store, journal, { target: null, doc: null });
  await auto.flush();
  auto.stop();
}

describe('2ª aba: somente leitura', () => {
  it('a 1ª aba segura a trava; a 2ª abre só leitura e avisa a 1ª; soltar avisa a 2ª', async () => {
    const seen1: LockMessage[] = [];
    const seen2: LockMessage[] = [];
    const a = await acquireTabLock('teste-proj', { onMessage: (m) => seen1.push(m) });
    const b = await acquireTabLock('teste-proj', { onMessage: (m) => seen2.push(m) });
    expect(a.readOnly).toBe(false);
    expect(b.readOnly).toBe(true);
    await tick(30);
    expect(seen1.map((m) => m.type)).toEqual(['readonly-opened']);
    a.release();
    await tick(30);
    expect(seen2.map((m) => m.type)).toEqual(['released']);
    const c = await acquireTabLock('teste-proj');
    expect(c.readOnly).toBe(false);
    b.release();
    c.release();
  });

  it('sem Web Locks, o canal faz o papel da trava', async () => {
    const a = await acquireTabLock('canal-proj', { locks: null });
    const b = await acquireTabLock('canal-proj', { locks: null });
    expect(a.readOnly).toBe(false);
    expect(b.readOnly).toBe(true);
    a.release();
    b.release();
  });

  it('abrir o mesmo projeto em dois stores: o 2º fica somente leitura e Salvar recusa', async () => {
    const files = twoSectionFiles();
    const src = () => ({ ...memSource(files), kind: 'directory' as const, key: 'test:mesma-pasta' });
    const one = createEditorStore();
    const two = createEditorStore();
    await openProjectInto(one, src(), { journal: null });
    const r = await openProjectInto(two, src(), { journal: null });
    expect(r.readOnly).toBe(true);
    expect(ioView(two.getState()).readOnly).toMatch(/SOMENTE LEITURA/);
    two.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'x' });
    const s = await saveProject(two);
    expect(s.status).toBe('readOnly');
    one.getState().close();
    sessionOf(one).cleanups.forEach((c) => c());
    for (const c of sessionOf(two).cleanups) c();
  });

  it('a 1ª gravação cria o uid e a trava passa a valer por ele: aba aberta DEPOIS fica somente leitura', async () => {
    const files = twoSectionFiles();
    const one = createEditorStore();
    await openProjectInto(
      one,
      { ...memSource(files), kind: 'directory' as const, key: 'test:uid-a' },
      { journal: null },
    );
    one.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'x' });
    expect((await saveProject(one)).status).toBe('saved');
    expect(sessionOf(one).meta?.uid).toBeTruthy();
    // a outra aba chega por OUTRO caminho (outra chave de localização), mas lê o editor.json: chave = uid
    const two = createEditorStore();
    const r = await openProjectInto(
      two,
      { ...memSource(files), kind: 'directory' as const, key: 'test:uid-b' },
      { journal: null },
    );
    expect(sessionOf(two).meta?.uid).toBe(sessionOf(one).meta?.uid);
    expect(r.readOnly).toBe(true);
    for (const c of sessionOf(one).cleanups) c();
    for (const c of sessionOf(two).cleanups) c();
  });

  it('outro projeto aberto DURANTE a 1ª gravação: a trava do uid que nasceu não vai para a sessão nova', async () => {
    const files = twoSectionFiles();
    const base = memSource(files);
    // a gravação para no 1º arquivo temporário até o teste deixar
    let reached!: () => void;
    const atWrite = new Promise<void>((done) => (reached = done));
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    const fs = {
      ...base.fs!,
      async write(path: string, data: Uint8Array) {
        reached();
        await gate;
        return base.fs!.write(path, data);
      },
    };
    const one = createEditorStore();
    const journal = createMemoryJournalStore();
    await openProjectInto(one, { ...base, fs, kind: 'directory' as const, key: 'test:corrida-a' }, { journal });
    const first = sessionOf(one);
    one.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'gravando' });
    const saving = saveProject(one);
    await atWrite;
    // "Não Salvar" na pergunta (sem guarda nos testes) → outro projeto abre no mesmo store
    const other = twoSectionFiles((p) => void (p.id = 'outro'));
    const r = await openProjectInto(
      one,
      { ...memSource(other, 'b'), kind: 'directory' as const, key: 'test:corrida-b' },
      { journal },
    );
    expect(r.ok).toBe(true);
    const second = sessionOf(one);
    expect(second).not.toBe(first);
    release();
    expect((await saving).status).toBe('saved'); // o disco terminou a gravação começada
    await whenSaved(one);
    const uid = first.meta!.uid;
    expect(uid).toBeTruthy();
    // ninguém segura a trava do uid do projeto ANTIGO (antes: a sessão nova pegava e outra aba via
    // o projeto antigo como "aberto em outra aba")
    const probe = await acquireTabLock(uid);
    expect(probe.readOnly).toBe(false);
    probe.release();
    expect(second.readOnly).toBe(false);
    for (const c of second.cleanups) c();
  });
});

/** `localStorage` falso (o mapa é o "armazenamento" que sobrevive a recarregar a página). */
function fakeStorage(): StashStorage & { map: Map<string, string>; failWrites: boolean } {
  const map = new Map<string, string>();
  return {
    map,
    failWrites: false,
    getItem: (k) => map.get(k) ?? null,
    setItem(k, v) {
      if (this.failWrites) throw new DOMException('cota', 'QuotaExceededError');
      map.set(k, v);
    },
    removeItem: (k) => void map.delete(k),
  };
}

const fakeEntry = (key: string, updatedAt: number, notes = 'x'): JournalEntry => ({
  key,
  projectId: 'minimal',
  title: 't',
  label: 'l',
  updatedAt,
  base: {},
  slides: { 'demo.s256': { notes } as never },
  assets: [],
});

describe('reserva síncrona do diário (página saindo)', () => {
  it('withStash: o mais novo vence; put/delete/rekey arrumam a reserva; erro do armazenamento não derruba', async () => {
    const inner = createMemoryJournalStore();
    const ls = fakeStorage();
    const j = withStash(inner, ls);
    // só a reserva (a transação do banco morreu com a página)
    j.stash!('k', fakeEntry('k', 10, 'reserva'), 10);
    expect((await j.get('k'))?.slides['demo.s256']?.notes).toBe('reserva');
    // banco mais novo vence; o put que termina tira a reserva igual ou mais velha
    await j.put(fakeEntry('k', 20, 'banco'));
    expect(ls.map.has(`${STASH_PREFIX}k`)).toBe(false);
    expect((await j.get('k'))?.slides['demo.s256']?.notes).toBe('banco');
    // reserva "null" mais nova = o diário deixou de valer (documento ficou limpo antes de sair)
    j.stash!('k', null, 30);
    expect(await j.get('k')).toBeNull();
    // reserva mais velha que o banco não vale
    j.stash!('k', fakeEntry('k', 5, 'velha'), 5);
    expect((await j.get('k'))?.slides['demo.s256']?.notes).toBe('banco');
    // delete tira as duas
    await j.delete('k');
    expect(await j.get('k')).toBeNull();
    expect(ls.map.size).toBe(0);
    // rekey (o uid nasceu) leva a reserva junto
    j.stash!('a', fakeEntry('a', 40, 'migra'), 40);
    await j.rekey('a', 'uid');
    expect(await j.get('a')).toBeNull();
    expect(await j.get('uid')).toMatchObject({ key: 'uid', slides: { 'demo.s256': { notes: 'migra' } } });
    // cota estourada: a reserva só não fica (e a velha sai — nunca no lugar da nova)
    ls.failWrites = true;
    j.stash!('uid', fakeEntry('uid', 50, 'nova'), 50);
    expect(ls.map.has(`${STASH_PREFIX}uid`)).toBe(false);
    ls.map.set(`${STASH_PREFIX}ruim`, '{nada');
    expect(await j.get('ruim')).toBeNull();
  });

  it('RECARREGAR antes dos 3 s: o beforeunload/pagehide guarda a reserva na hora e a reabertura oferece recuperar', async () => {
    const files = twoSectionFiles();
    const inner = createMemoryJournalStore();
    const ls = fakeStorage();
    // a página que está recarregando: a transação do banco nunca termina (morre com o documento)
    const dying = withStash({ ...inner, put: () => new Promise<void>(() => undefined) }, ls);
    const target = new EventTarget();
    const store = createEditorStore();
    await openProjectInto(store, memSource(files), {
      journal: dying,
      lock: false,
      autosave: { idleMs: 60_000, maxMs: 60_000, target: target as unknown as Window, doc: null },
    });
    // o texto ainda está DIGITADO no campo (edição pendente, não despachada): sair descarrega antes
    let typed: string | null = 'antes dos 3 s';
    store.getState().registerFlush(() => {
      if (typed === null) return;
      store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: typed });
      typed = null;
    });
    target.dispatchEvent(new Event('beforeunload'));
    // SÍNCRONO: nenhum await entre o evento e a reserva
    expect([...ls.map.keys()]).toEqual([`${STASH_PREFIX}mem:mem|minimal`]);
    target.dispatchEvent(new Event('pagehide')); // o mesmo documento: não regrava a reserva
    expect(inner.entries.size).toBe(0);

    // "recarregou": store novo, mesmo banco (vazio) e o mesmo localStorage
    const again = createEditorStore();
    const r = await openProjectInto(again, memSource(files), {
      journal: withStash(inner, ls),
      lock: false,
      autosave: false,
    });
    expect(r.recovery).toBe('offered');
    expect(await recoverJournal(again)).toBe(true);
    expect(again.getState().doc!.slides['demo.s256']!.notes).toBe('antes dos 3 s');
    // gravar limpa a reserva também
    await saveProject(again, { journal: withStash(inner, ls) });
    await whenSaved(again);
    expect(ls.map.size).toBe(0);
    for (const c of sessionOf(store).cleanups.splice(0)) c();
  });

  it('documento limpo ao sair: a reserva "null" esconde um diário velho que o banco não chegou a apagar', async () => {
    const files = twoSectionFiles();
    const inner = createMemoryJournalStore();
    const ls = fakeStorage();
    const target = new EventTarget();
    const store = createEditorStore();
    await openProjectInto(store, memSource(files), {
      journal: withStash(inner, ls),
      lock: false,
      autosave: { idleMs: 10, maxMs: 100, target: target as unknown as Window, doc: null },
    });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'desfeito' });
    await tick(40);
    expect(inner.entries.size).toBe(1);
    store.getState().undo();
    // sai ANTES do autosave apagar, e o delete do banco não termina
    const dying = withStash({ ...inner, delete: () => new Promise<void>(() => undefined) }, ls);
    autosaveOfSession(sessionOf(store))!.stop();
    const auto = startAutosave(sessionOf(store), store, dying, {
      idleMs: 60_000,
      target: target as unknown as Window,
      doc: null,
    });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'de novo' });
    store.getState().undo();
    target.dispatchEvent(new Event('pagehide'));
    auto.stop();
    const again = createEditorStore();
    const r = await openProjectInto(again, memSource(files), {
      journal: withStash(inner, ls),
      lock: false,
      autosave: false,
    });
    expect(inner.entries.size).toBe(1); // o banco ainda tem o velho…
    expect(r.recovery).toBeUndefined(); // …mas a reserva mais nova diz que ele deixou de valer
  });
});

describe('recuperar × descartar', () => {
  it('Descartar apaga o diário e os bytes; reabrir não oferece mais', async () => {
    const files = twoSectionFiles();
    const journal = createMemoryJournalStore();
    const store = createEditorStore();
    await openProjectInto(store, memSource(files), { journal, lock: false, autosave: false });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'diário' });
    pendingAssetsOf(store).put('0123456789abcdef', 'assets/0123456789abcdef.png', new Blob([PNG]));
    await startAutosaveNow(store, journal);
    expect(journal.entries.size).toBe(1);
    const again = createEditorStore();
    const r = await openProjectInto(again, memSource(files), { journal, lock: false, autosave: false });
    expect(r.recovery).toBe('offered');
    await discardRecoveryOffer(again);
    expect(journal.entries.size).toBe(0);
    expect(journal.blobList).toEqual([]);
    expect(ioView(again.getState()).recovery).toBeNull();
    expect(again.getState().isDirty()).toBe(false);
    const third = createEditorStore();
    expect((await openProjectInto(third, memSource(files), { journal, lock: false, autosave: false })).recovery).toBe(
      undefined,
    );
  });
});

describe('hidratação tolerante', () => {
  it('seção que não bate com o project.json abre: ordem do projeto, extras em "Recuperados", ausentes saem com aviso', async () => {
    const files = twoSectionFiles();
    const fim = JSON.parse(files['chapters/demo/fim.json']!) as SectionFile;
    // o arquivo perdeu o s259 (listado) e ganhou um slide que o project.json não conhece
    const orphan = { ...emptySlide('demo.s999'), notes: 'órfão' };
    files['chapters/demo/fim.json'] = serializeDocument({ ...fim, slides: [fim.slides[0]!, orphan] });
    const store = createEditorStore();
    const r = await openProjectInto(store, memSource(files), { journal: null, lock: false });
    expect(r.repaired).toEqual(['demo/fim']);
    // o link do s258 para o s259 (que sumiu) ficou quebrado: erro na abertura, AVISO na gravação
    expect(r.integrity.errors).toBe(1);
    const p = store.getState().doc!.project;
    expect(p.chapters[0]!.sections.map((s) => [s.id, s.slides])).toEqual([
      ['main', ['demo.s256', 'demo.s257']],
      ['fim', ['demo.s258']],
      ['recuperados', ['demo.s999']],
    ]);
    expect(store.getState().isDirty()).toBe(true);
    expect(
      store
        .getState()
        .messages.map((m) => m.text)
        .join(' '),
    ).toMatch(/Recuperados.*saíram da lista|saíram da lista/s);
    const s = await saveProject(store);
    expect(s.status).toBe('saved');
    expect(files['chapters/demo/recuperados.json']).toBeTruthy();
    const again = createEditorStore();
    const r2 = await openProjectInto(again, memSource(files), { journal: null, lock: false });
    expect(r2.repaired).toBeUndefined();
    expect(r2.errors).toEqual([]);
  });

  it('seção ilegível ganha "Tentar de novo"', async () => {
    const files = twoSectionFiles();
    const good = files['chapters/demo/fim.json']!;
    files['chapters/demo/fim.json'] = '{ quebrado';
    const store = createEditorStore();
    const r = await openProjectInto(store, memSource(files), { journal: null, lock: false });
    expect(r.failed).toEqual(['demo/fim']);
    expect(ioView(store.getState()).failed).toEqual(['demo/fim']);
    files['chapters/demo/fim.json'] = good;
    expect(await retrySection(store, 'demo/fim')).toBe(true);
    expect(store.getState().doc!.loaded['demo/fim']).toBe(true);
    expect(ioView(store.getState()).failed).toEqual([]);
  });
});

void journalOfSession;
void startSessionAutosave;
