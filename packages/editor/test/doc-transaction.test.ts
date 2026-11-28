// @vitest-environment node
/**
 * Transação (`begin` → `preview` → `commit`/`cancel`) e lote (`dispatchBatch`) do store — E01.
 * Critérios: 300 prévias + `commit` = 1 entrada; `cancel` = documento intacto (mesma referência).
 */
import { describe, expect, it } from 'vitest';
import { transformObjects } from '../src/doc/commands/objects.ts';
import { deleteSlides, newSlide, setSlideNotes, setSlidesHidden } from '../src/doc/commands/slides.ts';
import { changedSince, sectionFiles } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { step } from '../src/doc/transaction.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { expectDocValid, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { fakeClock, seqUlid } from './support.ts';

function store() {
  const clock = fakeClock();
  const s = createEditorStore({ now: clock.now, newUlid: seqUlid(), idle: null });
  s.getState().open(syntheticDoc(), 'sintetico');
  return { s, st: () => s.getState(), clock };
}

describe('transação', () => {
  it('300 prévias + commit = UMA entrada com o patch LÍQUIDO; desfazer volta ao de antes; refazer ao final', () => {
    const { st } = store();
    const before = st().doc!;
    const tx = st().begin('Arrastar');
    for (let i = 1; i <= 300; i++) {
      expect(
        tx.preview(transformObjects, { slide: 'a.s1', items: [{ id: 'a.s1/30', x: 500 + i, y: 300 - i }] }),
      ).not.toBeNull();
    }
    expect(tx.steps).toBe(300);
    expect(st().history.past).toHaveLength(0); // prévia não entra na história
    expect(readObject(st().doc!, 'a.s1', 'a.s1/30')!.x).toBe(800);
    expect(st().isDirty()).toBe(true);
    const shown = st().doc!;
    expect(tx.commit()).toBe(true);
    expect(tx.active).toBe(false);
    expect(st().history.past).toHaveLength(1);
    const entry = st().history.past[0]!;
    expect(entry.label).toBe('Arrastar');
    // líquido: só x e y do objeto (não 600 patches)
    expect(entry.patches.length).toBeLessThanOrEqual(2);
    expect(st().doc).toBe(shown); // o documento mostrado continua o mesmo
    expectDocValid(st().doc!);
    st().undo();
    expect(st().doc).toEqual(before);
    st().redo();
    expect(st().doc).toEqual(shown);
  });

  it('cancel = documento INTACTO (mesma referência) e seleção de antes; nada na história', () => {
    const { st } = store();
    st().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/30'] });
    const before = st().doc!;
    const tx = st().begin('Formatar forma');
    tx.preview(transformObjects, { slide: 'a.s1', items: [{ id: 'a.s1/30', x: 1 }] });
    tx.preview(setSlideNotes, { slide: 'a.s1', notes: 'x' });
    st().select({ slide: 'a.s2', slides: ['a.s2'] });
    tx.cancel();
    expect(st().doc).toBe(before);
    expect(st().selection).toMatchObject({ slide: 'a.s1', objects: ['a.s1/30'] });
    expect(st().history.past).toHaveLength(0);
    expect(st().isDirty()).toBe(false);
    expect(tx.active).toBe(false);
    expect(tx.preview(setSlideNotes, { slide: 'a.s1', notes: 'y' })).toBeNull(); // encerrada
    expect(tx.commit()).toBe(false);
  });

  it('prévias que se anulam não geram entrada; prévia recusada vira mensagem e não estraga as anteriores', () => {
    const { st } = store();
    const tx = st().begin('Nada');
    tx.preview(setSlideNotes, { slide: 'a.s2', notes: 'a' });
    tx.preview(setSlideNotes, { slide: 'a.s2', notes: '' });
    expect(tx.commit()).toBe(false);
    expect(st().history.past).toHaveLength(0);
    const tx2 = st().begin('Recusa');
    tx2.preview(setSlideNotes, { slide: 'a.s2', notes: 'ok' });
    expect(tx2.preview(transformObjects, { slide: 'a.s2', items: [{ id: 'nada', x: 1 }] })).toBeNull();
    expect(st().messages.at(-1)?.text).toMatch(/não está neste slide/);
    expect(st().doc!.slides['a.s2']!.notes).toBe('ok');
    expect(tx2.commit()).toBe(true);
  });

  it('dispatch com transação aberta CONFIRMA antes (nada se perde); Ctrl+Z com prévias as cancela; Ctrl+Y é recusado', () => {
    const { st } = store();
    const tx = st().begin('Gesto');
    tx.preview(setSlideNotes, { slide: 'a.s2', notes: 'prévia' });
    st().dispatch(setSlidesHidden, { ids: ['a.s4'], hidden: true });
    expect(tx.active).toBe(false);
    expect(st().history.past.map((e) => e.label)).toEqual(['Gesto', 'Ocultar Slide']);
    // desfazer com prévias na tela
    st().undo(); // desfaz "Ocultar"
    const tx2 = st().begin('Outro');
    tx2.preview(setSlideNotes, { slide: 'a.s2', notes: 'outra' });
    expect(st().canRedo()).toBe(false);
    expect(st().redo()).toBe(false); // refazer por cima de prévias as perderia
    expect(st().undoLabel()).toBe('Outro');
    expect(st().undo()).toBe(true); // cancela as prévias
    expect(tx2.active).toBe(false);
    expect(st().doc!.slides['a.s2']!.notes).toBe('prévia');
    expect(st().redo()).toBe(true); // o "Ocultar" continua refazível
    expect(st().doc!.slides['a.s4']!.hidden).toBe(true);
  });

  it('gravar com prévias abertas grava o documento de ANTES delas (Cancelar continua valendo)', () => {
    const { st } = store();
    const tx = st().begin('Formatar');
    tx.preview(setSlideNotes, { slide: 'a.s2', notes: 'não confirmado' });
    const snap = st().saveSnapshot()!;
    expect(snap.doc.slides['a.s2']!.notes).toBeUndefined();
    expect(changedSince(snap.saved, snap.doc)).toEqual({ project: false, sections: [], removed: [] });
    st().markSaved(snap);
    expect(st().isDirty()).toBe(true); // a prévia está na tela
    tx.cancel();
    expect(st().isDirty()).toBe(false);
    const tx2 = st().begin('Formatar');
    tx2.preview(setSlideNotes, { slide: 'a.s2', notes: 'confirmado' });
    tx2.commit();
    expect(st().isDirty()).toBe(true);
  });

  it('seção que chega durante a transação entra nos dois documentos', () => {
    const { project, sections } = syntheticProject();
    const s = createEditorStore({ newUlid: seqUlid(), idle: null });
    const full = syntheticDoc();
    const first = sections.slice(0, 1);
    // abre com só a 1ª seção carregada
    const partial = {
      ...full,
      slides: Object.fromEntries(first[0]!.slides.map((x) => [x.id, full.slides[x.id]!])),
      loaded: { 'a/inicio': true as const },
    };
    s.getState().open(partial);
    const tx = s.getState().begin('Gesto');
    tx.preview(setSlideNotes, { slide: 'a.s1', notes: 'x' });
    expect(s.getState().hydrate(sections.slice(1))).toBe(true);
    expect(s.getState().doc!.slides['a.s5']).toBeDefined();
    tx.cancel();
    expect(s.getState().doc!.slides['a.s5']).toBeDefined(); // o "de antes" também recebeu a seção
    expect(s.getState().doc!.slides['a.s1']!.notes).toBeUndefined();
    expect(project.chapters).toHaveLength(2);
  });

  it('seção que chega com a transação aberta SEM prévias: não suja, Ctrl+Z desfaz a última entrada de verdade', () => {
    const { sections } = syntheticProject();
    const s = createEditorStore({ newUlid: seqUlid(), idle: null });
    const st = () => s.getState();
    const full = syntheticDoc();
    const partial = {
      ...full,
      slides: Object.fromEntries(sections[0]!.slides.map((x) => [x.id, full.slides[x.id]!])),
      loaded: { 'a/inicio': true as const },
    };
    st().open(partial);
    st().dispatch(setSlideNotes, { slide: 'a.s1', notes: 'antes' });
    st().markSaved();
    // o palco abre o gesto (begin) no mousedown; a seção chega antes do 1º movimento
    const tx = st().begin('Arrastar');
    expect(st().hydrate(sections.slice(1))).toBe(true);
    expect(st().isDirty()).toBe(false);
    expect(st().canRedo()).toBe(false);
    expect(st().undoLabel()).toBe('Editar anotações');
    expect(st().undo()).toBe(true); // desfaz a anotação (não "cancela" uma transação vazia)
    expect(st().doc!.slides['a.s1']!.notes).toBeUndefined();
    expect(st().doc!.slides['a.s5']).toBeDefined();
    expect(tx.active).toBe(false);
    // com o gesto de verdade: prévias na seção que chegou, OK = 1 entrada
    st().redo();
    const tx2 = st().begin('Arrastar');
    tx2.preview(setSlideNotes, { slide: 'a.s5', notes: 'x' });
    expect(tx2.commit()).toBe(true);
    expect(st().history.past.map((e) => e.label)).toEqual(['Editar anotações', 'Arrastar']);
  });

  it('begin com outra transação aberta confirma a anterior; abrir outro projeto também', () => {
    const { st } = store();
    const a = st().begin('A');
    a.preview(setSlideNotes, { slide: 'a.s2', notes: 'a' });
    const b = st().begin('B');
    expect(a.active).toBe(false);
    expect(st().history.past.map((e) => e.label)).toEqual(['A']);
    b.preview(setSlideNotes, { slide: 'a.s2', notes: 'b' });
    st().open(syntheticDoc());
    expect(b.active).toBe(false);
    expect(st().inTransaction()).toBe(false);
  });
});

describe('lote (dispatchBatch)', () => {
  it('800 passos = UMA entrada; cada passo vê o documento do anterior; desfazer volta tudo', () => {
    const { st } = store();
    const before = st().doc!;
    const steps = Array.from({ length: 800 }, (_, i) =>
      step(setSlideNotes, { slide: i % 2 ? 'a.s2' : 'b.s3', notes: `n${i}` }),
    );
    const t0 = performance.now();
    expect(st().dispatchBatch('Substituir', steps)).toBe(true);
    const ms = performance.now() - t0;
    console.log(`[editor] lote de 800 passos (projeto sintético): ${ms.toFixed(0)} ms`);
    expect(st().history.past).toHaveLength(1);
    expect(st().doc!.slides['a.s2']!.notes).toBe('n799');
    expect(st().doc!.slides['b.s3']!.notes).toBe('n798');
    st().undo();
    expect(st().doc).toEqual(before);
  });

  it('passo que depende do anterior (Ctrl+M e excluir o slide criado) funciona; passo recusado recusa o lote', () => {
    const { st } = store();
    const before = st().doc!;
    expect(
      st().dispatchBatch('Ida e volta', [step(newSlide, { after: 'a.s2' }), step(setSlidesHidden, { hidden: true })]),
    ).toBe(true);
    const created = st().doc!.project.chapters[0]!.sections[0]!.slides[2]!;
    expect(st().doc!.slides[created]!.hidden).toBe(true);
    expectDocValid(st().doc!);
    st().undo();
    expect(st().doc).toEqual(before);
    // recusado no meio: nada aplicado
    expect(
      st().dispatchBatch('Ruim', [
        step(setSlideNotes, { slide: 'a.s2', notes: 'x' }),
        step(deleteSlides, { ids: ['nada.s1'] }),
      ]),
    ).toBe(false);
    expect(st().doc!.slides['a.s2']!.notes).toBeUndefined();
    expect(st().history.past).toHaveLength(0);
    expect(sectionFiles(st().doc!)).toHaveLength(4);
  });
});

describe('uma mensagem por gesto (regra do notify — CONTRACT, E01 › API)', () => {
  it('lote e commit abrem gesto como o dispatch; recusado, sem efeito e prévia não; abrir projeto tira a do gesto', async () => {
    const { st } = store();
    const ofTop = () => st().messages.filter((m) => m.historyId === st().history.past.at(-1)?.id);
    // lote aplicado + notify no mesmo turno: UMA mensagem da entrada do lote
    expect(
      st().dispatchBatch('Notas', [
        step(setSlideNotes, { slide: 'a.s2', notes: 'x' }),
        step(setSlideNotes, { slide: 'a.s4', notes: 'y' }),
      ]),
    ).toBe(true);
    st().notify('info', '2 slides (Ctrl+Z desfaz).');
    expect(ofTop().map((m) => m.text)).toEqual(['2 slides (Ctrl+Z desfaz).']);
    // commit da transação + notify: idem; desfazer o commit tira a mensagem
    const tx = st().begin('Arrastar');
    tx.preview(transformObjects, { slide: 'a.s1', items: [{ id: 'a.s1/30', x: 510, y: 290 }] });
    tx.preview(transformObjects, { slide: 'a.s1', items: [{ id: 'a.s1/30', x: 520, y: 280 }] });
    st().notify('info', 'durante a prévia'); // prévia não é gesto: mensagem solta
    expect(st().messages.at(-1)!.historyId).toBeUndefined();
    expect(tx.commit()).toBe(true);
    st().notify('info', 'movido');
    const moved = st().messages.at(-1)!;
    expect(moved).toMatchObject({ text: 'movido', historyId: st().history.past.at(-1)!.id });
    st().undo();
    expect(st().messages.some((m) => m.id === moved.id)).toBe(false);
    expect(st().messages.some((m) => m.text === 'durante a prévia')).toBe(true);
    // dispatch SEM efeito (mesma anotação) e lote recusado: o notify seguinte é solto
    expect(st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'x' })).toBe(false);
    st().notify('info', 'solta 1');
    expect(st().messages.at(-1)!.historyId).toBeUndefined();
    expect(st().dispatchBatch('Ruim', [step(deleteSlides, { ids: ['nada.s1'] })])).toBe(false);
    st().notify('info', 'solta 2');
    expect(st().messages.at(-1)!.historyId).toBeUndefined();
    // gesto + notify; outro turno + notify solto; abrir outro projeto: só a solta fica
    expect(st().dispatch(setSlideNotes, { slide: 'a.s6', notes: 'z' })).toBe(true);
    st().notify('info', 'do gesto');
    await Promise.resolve();
    st().notify('info', 'depois');
    st().open(syntheticDoc(), 'outro');
    const texts = st().messages.map((m) => m.text);
    expect(texts).not.toContain('do gesto');
    expect(texts).toContain('depois');
  });
});
