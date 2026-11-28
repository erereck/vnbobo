// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { defineCommand } from '../src/doc/command.ts';
import { unusedAssets } from '../src/doc/commands/assets.ts';
import { transformObjects } from '../src/doc/commands/objects.ts';
import { setProjectInfo } from '../src/doc/commands/project.ts';
import { deleteSection, moveSection } from '../src/doc/commands/sections.ts';
import { deleteSlides, duplicateSlides, newSlide, setSlideNotes } from '../src/doc/commands/slides.ts';
import { changedSince, createDoc, orderedSlideIds } from '../src/doc/model.ts';
import { countRefs, incomingSlideRefs } from '../src/doc/refs.ts';
import { createEditorStore, topModal, type EditorActions, type EditorState } from '../src/doc/store.ts';
import { docShapeProblems, expectDocValid, IMG2, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { fakeClock, fixtureDoc, fixtureProject, fixtureStore, seqUlid } from './support.ts';

describe('store: despachar, desfazer, refazer', () => {
  it('abrir seleciona o primeiro slide e zera a história', () => {
    const { store } = fixtureStore();
    const s = store.getState();
    expect(s.selection.slide).toBe('demo.s256');
    expect(s.canUndo()).toBe(false);
    expect(s.isDirty()).toBe(false);
  });

  it('Ctrl+D, Ctrl+Z, Ctrl+Y: documento e seleção voltam exatamente', () => {
    const { store } = fixtureStore();
    const before = store.getState().doc!;
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'] });
    expect(store.getState().dispatch(duplicateSlides, {})).toBe(true);
    const afterDoc = store.getState().doc!;
    const copy = orderedSlideIds(afterDoc.project)[2]!;
    expect(store.getState().selection.slide).toBe(copy);
    expect(store.getState().undoLabel()).toBe('Duplicar Slide');
    expect(store.getState().isDirty()).toBe(true);

    expect(store.getState().undo()).toBe(true);
    expect(store.getState().doc).toEqual(before);
    expect(store.getState().selection.slide).toBe('demo.s257');
    expect(store.getState().redoLabel()).toBe('Duplicar Slide');

    expect(store.getState().redo()).toBe(true);
    expect(store.getState().doc).toEqual(afterDoc);
    expect(store.getState().selection.slide).toBe(copy); // mesmo ID (sem ULID novo no refazer)
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().undo()).toBe(false);
  });

  it('desfazer vários passos em sequência volta ao original; refazer reaplica tudo', () => {
    const { store } = fixtureStore();
    const original = store.getState().doc!;
    const st = () => store.getState();
    st().dispatch(newSlide, {});
    st().dispatch(transformObjects, { slide: 'demo.s256', items: [{ id: 'demo.s256/3', x: 10, y: 20, rot: 45 }] });
    st().select({ slide: 'demo.s259', slides: ['demo.s259'] });
    st().dispatch(deleteSlides, {});
    const final = st().doc!;
    expect(st().history.past).toHaveLength(3);
    while (st().undo());
    expect(st().doc).toEqual(original);
    while (st().redo());
    expect(st().doc).toEqual(final);
  });

  it('comando sem efeito não entra na história; recusado vira mensagem', () => {
    const { store } = fixtureStore();
    expect(
      store.getState().dispatch(transformObjects, { slide: 'demo.s256', items: [{ id: 'demo.s256/3', x: 380 }] }),
    ).toBe(false);
    expect(store.getState().history.past).toHaveLength(0);
    expect(store.getState().dispatch(deleteSlides, { ids: orderedSlideIds(store.getState().doc!.project) })).toBe(
      false,
    );
    expect(store.getState().messages.at(-1)?.text).toMatch(/pelo menos um slide/);
  });

  it('coalescência: digitação seguida nas anotações vira UMA entrada', () => {
    const { store, clock } = fixtureStore();
    const st = () => store.getState();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'a' }, { coalesceKey: 'notes:demo.s256' });
    clock.advance(300);
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'ab' }, { coalesceKey: 'notes:demo.s256' });
    clock.advance(5000);
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'abc' }, { coalesceKey: 'notes:demo.s256' });
    expect(st().history.past).toHaveLength(2);
    st().undo();
    expect(st().doc!.slides['demo.s256']!.notes).toBe('ab');
    st().undo();
    expect(st().doc!.slides['demo.s256']!.notes).toBeUndefined();
  });

  it('gravado/sujo: markSaved limpa; desfazer depois de gravar suja; refazer volta a limpo', () => {
    const { store } = fixtureStore();
    const st = () => store.getState();
    st().dispatch(newSlide, {});
    st().markSaved();
    expect(st().isDirty()).toBe(false);
    st().undo();
    expect(st().isDirty()).toBe(true);
    st().redo();
    expect(st().isDirty()).toBe(false);
  });

  it('trocar de slide limpa a seleção de objetos; objetos que somem saem da seleção', () => {
    const { store } = fixtureStore();
    const st = () => store.getState();
    st().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: ['demo.s257/5'] });
    expect(st().selection.objects).toEqual(['demo.s257/5']);
    st().select({ slide: 'demo.s256' });
    expect(st().selection.objects).toEqual([]);
    st().select({ objects: ['demo.s256/3', 'demo.s999/1'] });
    expect(st().selection.objects).toEqual(['demo.s256/3']);
  });

  it('hidratar seções depois de abrir (fora da história) e sem sujar', () => {
    const { project, sections } = fixtureProject();
    const store = createEditorStore();
    const empty = fixtureDoc();
    store.getState().open({ ...empty, slides: {}, loaded: {} });
    expect(store.getState().dispatch(newSlide, {})).toBe(false);
    store.getState().hydrate(sections);
    expect(store.getState().history.past).toHaveLength(0);
    expect(store.getState().isDirty()).toBe(false);
    expect(store.getState().dispatch(newSlide, {})).toBe(true);
    expect(project.chapters[0]!.sections[0]!.slides).toHaveLength(4);
  });
});

describe('store: protocolos de gravação, edição pendente e época', () => {
  it('markSaved(instantâneo): edição feita DURANTE a gravação continua suja', () => {
    const { store } = fixtureStore();
    const st = () => store.getState();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'A' });
    const snap = st().saveSnapshot()!;
    expect(changedSince(snap.saved, snap.doc).sections).toEqual(['demo/main']);
    // a gravação é assíncrona: o usuário digita no meio
    st().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'B' });
    st().markSaved(snap);
    expect(st().isDirty()).toBe(true);
    expect(changedSince(st().savedDoc!, st().doc!).sections).toEqual(['demo/main']);
    expect(st().savedDoc!.slides['demo.s256']!.notes).toBe('A');
    expect(st().savedDoc!.slides['demo.s257']!.notes).toBeUndefined();
    // gravar de novo sem mudanças limpa
    st().markSaved(st().saveSnapshot()!);
    expect(st().isDirty()).toBe(false);
  });

  it('markSaved de outra época (projeto trocado durante a gravação) é ignorado', () => {
    const { store } = fixtureStore();
    const st = () => store.getState();
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'A' });
    const snap = st().saveSnapshot()!;
    st().open(fixtureDoc(), 'outro');
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'Z' });
    st().markSaved(snap);
    expect(st().isDirty()).toBe(true);
  });

  it('flushPending roda antes de desfazer, trocar de slide e tirar o instantâneo', () => {
    const { store } = fixtureStore();
    const st = () => store.getState();
    let pending: string | null = null;
    const unregister = st().registerFlush(() => {
      if (pending === null) return;
      const text = pending;
      pending = null;
      st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: text });
    });
    pending = 'digitado';
    expect(st().saveSnapshot()!.doc.slides['demo.s256']!.notes).toBe('digitado');
    pending = 'mais';
    st().undo(); // descarrega 'mais' (vira entrada) e desfaz ELA
    expect(st().doc!.slides['demo.s256']!.notes).toBe('digitado');
    pending = 'troca';
    st().select({ slide: 'demo.s257' });
    expect(st().doc!.slides['demo.s256']!.notes).toBe('troca');
    unregister();
    pending = 'depois';
    st().flushPending();
    expect(st().doc!.slides['demo.s256']!.notes).toBe('troca');
  });

  it('época: hidratação e progresso de uma abertura anterior são ignorados', () => {
    const { project, sections } = fixtureProject();
    const store = createEditorStore();
    const st = () => store.getState();
    const first = st().beginOpen();
    expect(st().open(createDoc(project), 'A', first)).toBe(first);
    const second = st().beginOpen();
    expect(st().hydrate(sections, first)).toBe(false);
    st().setLoading({ done: 1, total: 1, errors: [] }, first);
    expect(st().loading).toBeNull();
    expect(st().doc!.loaded['demo/main']).toBeUndefined();
    // a abertura velha também não consegue mais abrir
    expect(st().open(createDoc(project), 'A de novo', first)).toBe(-1);
    expect(st().open(createDoc(project), 'B', second)).toBe(second);
    expect(st().hydrate(sections, second)).toBe(true);
    expect(st().sourceLabel).toBe('B');
  });

  it('estado de visão estendido por área (view.ext)', () => {
    const { store } = fixtureStore();
    store.getState().setViewExt('thumbnails', { sorterColumns: 4 });
    expect(store.getState().view.ext['thumbnails']).toEqual({ sorterColumns: 4 });
    expect(store.getState().view.tool).toBe('select');
  });
});

describe('store: revisão 2 (piso da história, gravado reaproveitado, avisos, modais)', () => {
  it('limite da história: desfazer TUDO de um projeto nunca gravado continua SUJO (piso)', () => {
    const clock = fakeClock();
    const store = createEditorStore({ now: clock.now, historyLimit: 2 });
    const st = () => store.getState();
    st().open(fixtureDoc(), 'minimal');
    for (const n of ['um', 'dois', 'três']) {
      clock.advance(5000);
      st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: n });
    }
    while (st().canUndo()) st().undo();
    // a 1ª entrada saiu pelo limite: o documento NÃO é o aberto
    expect(st().doc!.slides['demo.s256']!.notes).toBe('um');
    expect(st().isDirty()).toBe(true);
    // gravado no piso → limpo; refazer suja; desfazer até o piso limpa de novo
    st().markSaved();
    expect(st().isDirty()).toBe(false);
    st().redo();
    expect(st().isDirty()).toBe(true);
    st().undo();
    expect(st().isDirty()).toBe(false);
  });

  it('desfazer até o ponto gravado devolve as MESMAS referências (changedSince vazio)', () => {
    const { store } = fixtureStore();
    const st = () => store.getState();
    const opened = st().doc!;
    st().dispatch(deleteSlides, { ids: ['demo.s257'] });
    st().undo();
    expect(st().isDirty()).toBe(false);
    expect(st().doc).toBe(opened);
    expect(changedSince(st().savedDoc!, st().doc!)).toEqual({ project: false, sections: [], removed: [] });
    // fora do ponto gravado o desfazer usa os patches (documento igual em valor)
    st().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'A' });
    st().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'B' });
    st().undo();
    expect(st().doc!.slides['demo.s256']!.notes).toBe('A');
    expect(st().isDirty()).toBe(true);
  });

  it('avisos do comando (ctx.warn) vão para a barra SÓ quando ele é aplicado', () => {
    const { store } = fixtureStore();
    const st = () => store.getState();
    const warns = defineCommand<{ apply: boolean }>({
      id: 'test.warn',
      label: 'Teste',
      apply(draft, args, ctx) {
        ctx.warn('efeito colateral');
        if (args.apply) (draft.slides['demo.s256'] as { notes?: string }).notes = 'x';
      },
    });
    expect(st().dispatch(warns, { apply: false })).toBe(false);
    expect(st().messages).toEqual([]);
    expect(st().dispatch(warns, { apply: true })).toBe(true);
    expect(st().messages.map((m) => m.text)).toEqual(['efeito colateral']);
  });

  it('janelas modais: openModal empilha, descarrega o pendente e o "fechar" é idempotente', () => {
    const { store } = fixtureStore();
    const st = () => store.getState();
    let flushed = 0;
    st().registerFlush(() => void flushed++);
    expect(topModal(st().view)).toBeNull();
    const closeA = st().openModal('backstage');
    const closeB = st().openModal('find');
    expect(flushed).toBe(2);
    expect(topModal(st().view)).toBe('find');
    closeA();
    closeA();
    expect(topModal(st().view)).toBe('find');
    closeB();
    expect(st().view.modals).toEqual([]);
  });
});

describe('store: revisão 3 (gravado pelo instantâneo, uma mensagem por gesto)', () => {
  const synthStore = (doc = syntheticDoc()) => {
    const store = createEditorStore({ newUlid: seqUlid(), idle: null });
    store.getState().open(doc);
    return () => store.getState();
  };
  const noOrphans = (st: () => EditorState & EditorActions): void => {
    expect(docShapeProblems(st().doc!)).toEqual([]);
    expect(docShapeProblems(st().savedDoc!, 'gravado')).toEqual([]);
  };

  it('Remover Seção e Slides → gravar (instantâneo) → desfazer/refazer: a seção NÃO volta (nada órfão; mídia, links e Excluir certos)', () => {
    const st = synthStore();
    expect(st().dispatch(deleteSection, { chapter: 'a', section: 'inicio', slides: 'delete' })).toBe(true);
    st().markSaved(st().saveSnapshot()!);
    noOrphans(st);
    expect(st().savedDoc!.loaded['a/inicio']).toBeUndefined();
    expect(st().undo()).toBe(true);
    expect(st().redo()).toBe(true);
    expect(st().doc).toBe(st().savedDoc); // o ponto gravado reaproveita o documento gravado…
    noOrphans(st); // …que não tem os slides da seção excluída
    expect(st().isDirty()).toBe(false);
    // IMG2 era usada SÓ pelo a.s4 (excluído): "Limpar mídia não usada" a vê
    expect(unusedAssets(st().doc!)).toContain(IMG2);
    // nenhum link "de entrada" vindo de slide que não existe mais (só o b.s1, redirecionado do a.s4)
    const sources = [...incomingSlideRefs(st().doc!, new Set(['a.s5'])).values()].flat();
    expect(sources).toEqual(['b.s1']);
    expect(countRefs(incomingSlideRefs(st().doc!, new Set(['a.s5'])))).toBe(1);
    expect(st().dispatch(deleteSlides, { ids: ['a.s5'], references: 'retarget' })).toBe(true);
    noOrphans(st);
    expectDocValid(st().doc!);
  });

  it('Mover seção para outro capítulo → gravar (instantâneo) → desfazer/refazer: a chave velha não volta', () => {
    const st = synthStore();
    expect(st().dispatch(moveSection, { chapter: 'a', section: 'meio', to: { chapter: 'b', index: 1 } })).toBe(true);
    st().markSaved(st().saveSnapshot()!);
    noOrphans(st);
    expect(Object.keys(st().savedDoc!.loaded).sort()).toEqual(['a/extra', 'a/inicio', 'b/meio', 'b/principal']);
    st().undo();
    noOrphans(st);
    st().redo();
    expect(st().doc).toBe(st().savedDoc);
    noOrphans(st);
  });

  it('seção que chega DURANTE a gravação entra LIMPA no gravado; a excluída antes do instantâneo, não', () => {
    const { project, sections } = syntheticProject();
    // o capítulo B ainda não chegou
    const st = synthStore(createDoc(project, sections.slice(0, 3)));
    expect(st().dispatch(deleteSection, { chapter: 'a', section: 'extra' })).toBe(true); // slides → a/meio
    expect(st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'gravando' })).toBe(true);
    const snap = st().saveSnapshot()!;
    expect(st().hydrate(sections.slice(3))).toBe(true); // chega no meio da gravação
    st().markSaved(snap);
    noOrphans(st);
    const saved = st().savedDoc!;
    expect(saved.loaded['b/principal']).toBe(true);
    expect(saved.loaded['a/extra']).toBeUndefined();
    expect(saved.slides['b.s1']).toBe(st().doc!.slides['b.s1']); // as MESMAS referências: limpa
    expect(st().isDirty()).toBe(false);
    expect(changedSince(saved, st().doc!)).toEqual({ project: false, sections: [], removed: [] });
    // desfazer tudo e refazer tudo: sempre sem órfãos
    while (st().canUndo()) st().undo();
    noOrphans(st);
    while (st().canRedo()) st().redo();
    expect(st().doc).toBe(st().savedDoc);
    noOrphans(st);
  });

  it('um gesto = UMA mensagem: avisos do comando + texto da interface (mesmo turno); desfazer tira; nível = o mais grave', async () => {
    const st = synthStore();
    expect(st().dispatch(setProjectInfo, { cover: { slide: 'a.s6' } })).toBe(true);
    // o Delete das miniaturas: comando (avisa a capa) + a contagem de links da interface
    expect(st().dispatch(deleteSlides, { ids: ['a.s6'], references: 'retarget' })).toBe(true);
    st().notify('info', '1 link que levava ao slide excluído agora leva ao slide 6 (Ctrl+Z desfaz).');
    const last = st().messages.at(-1)!;
    expect(st().messages.filter((m) => m.historyId === last.historyId)).toHaveLength(1);
    expect(last.level).toBe('warning');
    expect(last.text).toMatch(/^1 link que levava .* O slide excluído era a capa do jogo/);
    expect(last.historyId).toBe(st().history.past.at(-1)!.id);
    // desfazer: o texto deixou de ser verdade (a contagem da interface também)
    st().undo();
    expect(st().messages.some((m) => m.id === last.id)).toBe(false);
    // texto da interface sem aviso do comando: mensagem própria, mas da entrada
    expect(st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'x' })).toBe(true);
    st().notify('info', 'feito (Ctrl+Z desfaz).');
    expect(st().messages.at(-1)).toMatchObject({ level: 'info', text: 'feito (Ctrl+Z desfaz).' });
    expect(st().messages.at(-1)!.historyId).toBe(st().history.past.at(-1)!.id);
    // outra ação do store no meio (ou outro turno): mensagem SOLTA (sobrevive ao desfazer)
    expect(st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'y' })).toBe(true);
    st().select({ slide: 'a.s2' });
    st().notify('info', 'depois de selecionar');
    expect(st().messages.at(-1)!.historyId).toBeUndefined();
    expect(st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'z' })).toBe(true);
    await Promise.resolve();
    st().notify('info', 'noutro turno');
    expect(st().messages.at(-1)!.historyId).toBeUndefined();
    // recusa logo depois de um comando aplicado não entra na mensagem dele
    expect(st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'w' })).toBe(true);
    expect(st().dispatch(deleteSlides, { ids: ['zz.s1'] })).toBe(false);
    expect(st().messages.at(-1)!.historyId).toBeUndefined();
  });

  it('noteEntry: a frase de DEPOIS do gesto vai para a mensagem da entrada (W9); desfeita = nada', async () => {
    const st = synthStore();
    expect(st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'x' })).toBe(true);
    const id = st().history.past.at(-1)!.id;
    st().notify('info', 'feito.');
    // outra ação do store fecha o gesto (uma janela que fecha no mesmo clique)
    st().select({ slide: 'a.s3' });
    await Promise.resolve();
    expect(st().noteEntry(id, 'info', 'Mudou também 3 falas.')).toBe(true);
    const own = st().messages.filter((m) => m.historyId === id);
    expect(own).toHaveLength(1);
    expect(own[0]!.text).toBe('feito. Mudou também 3 falas.');
    // sem mensagem da entrada: uma nova, da entrada (sai com o Ctrl+Z dela)
    expect(st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'y' })).toBe(true);
    const id2 = st().history.past.at(-1)!.id;
    await Promise.resolve();
    expect(st().noteEntry(id2, 'warning', 'Só nesta fala.')).toBe(true);
    expect(st().messages.at(-1)).toMatchObject({ historyId: id2, level: 'warning', text: 'Só nesta fala.' });
    st().undo();
    expect(st().messages.some((m) => m.historyId === id2)).toBe(false);
    // a entrada desfeita (ou que não existe) não ganha frase
    expect(st().noteEntry(id2, 'info', 'tarde demais')).toBe(false);
    expect(st().noteEntry(9999, 'info', '?')).toBe(false);
    expect(st().messages.some((m) => m.text.includes('tarde demais'))).toBe(false);
  });

  it('dois avisos do mesmo comando + aviso de links relativos com botão: uma mensagem, o botão continua', () => {
    const { project, sections } = syntheticProject();
    project.cover = { slide: 'a.s9' }; // a.s9 é também a tela de Pausa do capítulo A
    const st = synthStore(createDoc(project, sections));
    expect(st().dispatch(deleteSlides, { ids: ['a.s9'] })).toBe(true);
    const mine = st().messages.filter((m) => m.historyId === st().history.past.at(-1)!.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.text).toMatch(/tela de Pausa.*capa do jogo/);
    // Ctrl+M depois do hub: aviso + botão; a interface acrescenta um texto: o botão fica
    st().select({ slide: 'a.s5', slides: ['a.s5'], objects: [] });
    expect(st().dispatch(newSlide, {})).toBe(true);
    st().notify('info', 'Slide novo.');
    const notice = st().messages.at(-1)!;
    expect(notice.text).toMatch(/^Slide novo\. O link "Slide anterior"/);
    expect(notice.action?.label).toBe('Fixar destino antigo');
    expect(st().runMessageAction(notice.id)).toBe(true);
  });
});
