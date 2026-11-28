// @vitest-environment node
/**
 * Links RELATIVOS (`next`/`prev` explícitos — docs/EDITOR.md §8.7): função pura que lista os que
 * mudaram de destino, o aviso com "Fixar destino antigo" no store, o comando que converte em
 * `goto` numa entrada; "Excluir e redirecionar para…", duplicar para outro capítulo; aquecimento
 * do índice de referências em fatias ociosas.
 */
import { describe, expect, it } from 'vitest';
import { runCommand, type DocCommand } from '../src/doc/command.ts';
import { duplicateObjects, reorderObjects } from '../src/doc/commands/objects.ts';
import {
  deleteLinkPlan,
  deleteSlides,
  duplicateSlides,
  fixRelativeLinks,
  moveSlides,
  newSlide,
  setSlidesHidden,
} from '../src/doc/commands/slides.ts';
import { createDoc, placeOf, type EditorDoc } from '../src/doc/model.ts';
import {
  countRefs,
  createRefsWarmer,
  incomingSlideRefs,
  isRefsWarm,
  refsOf,
  relativeLinkChanges,
  relativeLinkNotice,
  relativeLinksOf,
  type IdleDeadlineLike,
} from '../src/doc/refs.ts';
import { EMPTY_SELECTION, selectSlide } from '../src/doc/selection.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { expectDocValid, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const run = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) =>
  runCommand(doc, cmd, args, { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

function store() {
  const s = createEditorStore({ newUlid: seqUlid(), idle: null });
  s.getState().open(syntheticDoc(), 'sintetico');
  return () => s.getState();
}

describe('links relativos: quais mudaram', () => {
  it('relativeLinksOf: ordinal na ordem de forEachAction (o do toque conta mas não entra), fala marcada', () => {
    const doc = syntheticDoc();
    expect(relativeLinksOf(doc.slides['a.s6']!)).toEqual([
      { ordinal: 0, nav: 'prev', where: 'object.click', objectId: 'a.s6/2', speech: false },
    ]);
    // a.s7: ▶ (advance-button, slide "tocar em qualquer lugar") + o next do toque (ordinal 1, fora)
    expect(relativeLinksOf(doc.slides['a.s7']!)).toEqual([
      { ordinal: 0, nav: 'next', where: 'object.click', objectId: 'a.s7/3', speech: true },
    ]);
    expect(relativeLinksOf(doc.slides['a.s8']!)).toEqual([
      { ordinal: 0, nav: 'prev', where: 'slide.onEnter', speech: false },
    ]);
    expect(relativeLinksOf(doc.slides['a.s6']!)).toBe(relativeLinksOf(doc.slides['a.s6']!)); // memo
  });

  it('inserir um slide entre o hub e o "voltar ao hub" (prev) muda o destino; o ▶ de fala e o next para o slide novo não avisam', () => {
    const doc = syntheticDoc();
    const after = run(doc, newSlide, { after: 'a.s5' }).doc;
    const created = after.project.chapters[0]!.sections[1]!.slides[1]!;
    const changes = relativeLinkChanges(doc, after);
    expect(changes).toEqual([
      expect.objectContaining({ slide: 'a.s6', nav: 'prev', from: 'a.s5', to: created, fixable: true, toNew: true }),
    ]);
    const notice = relativeLinkNotice(after, changes)!;
    // números DEPOIS do comando: o a.s6 virou o slide 7; o novo é o 6; o hub continua o 5
    expect(notice.text).toBe('O link "Slide anterior" do slide 7 agora leva ao slide 6 (antes: slide 5).');
    // o "Fixar" leva ONDE a ação estava (lugar + objeto): só converte se ela continuar lá
    expect(notice.fixes).toEqual([
      { slide: 'a.s6', ordinal: 0, nav: 'prev', to: 'a.s5', where: 'object.click', objectId: 'a.s6/2' },
    ]);
    // Ctrl+M depois do slide com ▶ de fala: o ▶ passa ao slide novo (fala nova) — sem aviso
    const afterSpeech = run(doc, newSlide, { after: 'a.s7' }).doc;
    const ch = relativeLinkChanges(doc, afterSpeech);
    expect(ch.find((c) => c.slide === 'a.s7')).toMatchObject({ speech: true, toNew: true });
    // …mas o a.s8 (prev no Ao Entrar — campo do SLIDE, sem objeto) mudou: avisa
    expect(relativeLinkNotice(afterSpeech, ch)!.fixes).toEqual([
      { slide: 'a.s8', ordinal: 0, nav: 'prev', to: 'a.s7', where: 'slide.onEnter' },
    ]);
    // Ctrl+M depois de um slide com "Próximo" comum: vai para o slide novo, sem aviso
    const afterNext = run(doc, newSlide, { after: 'a.s2' }).doc;
    expect(relativeLinkNotice(afterNext, relativeLinkChanges(doc, afterNext))).toBeNull();
  });

  it('ocultar, mover e excluir também mudam destinos; destino antigo excluído não é fixável; comando sem mudança de sequência = nada', () => {
    const doc = syntheticDoc();
    const hidden = run(doc, setSlidesHidden, { ids: ['a.s5'], hidden: true }).doc;
    expect(relativeLinkChanges(doc, hidden)).toEqual([
      expect.objectContaining({ slide: 'a.s6', from: 'a.s5', to: 'a.s4', fixable: true }),
    ]);
    const moved = run(doc, moveSlides, { ids: ['a.s6'], to: { chapter: 'b', section: 'principal', index: 3 } }).doc;
    expect(relativeLinkChanges(doc, moved)).toEqual(
      expect.arrayContaining([expect.objectContaining({ slide: 'a.s6', from: 'a.s5', to: 'b.s3' })]),
    );
    const del = run(doc, deleteSlides, { ids: ['a.s4'] }).doc;
    const d = relativeLinkChanges(doc, del).find((c) => c.slide === 'a.s2')!;
    expect(d).toMatchObject({ nav: 'next', from: 'a.s4', to: 'a.s5', fixable: false });
    expect(relativeLinkNotice(del, relativeLinkChanges(doc, del))).toBeNull();
    const notes = run(doc, newSlide, { section: { chapter: 'b', section: 'principal' } }).doc;
    expect(relativeLinkChanges(doc, notes).filter((c) => c.slide.startsWith('a.'))).toEqual([]);
  });
});

describe('aviso no store + "Fixar destino antigo"', () => {
  it('Ctrl+M depois do hub mostra o aviso com a ação; Fixar converte em goto numa entrada; Ctrl+Z volta o prev', () => {
    const st = store();
    st().select(selectSlide('a.s5'));
    expect(st().dispatch(newSlide, {})).toBe(true);
    const msg = st().messages.at(-1)!;
    expect(msg.level).toBe('warning');
    expect(msg.text).toMatch(/Slide anterior/);
    expect(msg.action?.label).toBe('Fixar destino antigo');
    const entries = st().history.past.length;
    expect(st().runMessageAction(msg.id)).toBe(true);
    expect(st().history.past.length).toBe(entries + 1);
    expect(st().undoLabel()).toBe('Fixar destino do link');
    expect(readObject(st().doc!, 'a.s6', 'a.s6/2')!.on?.click).toEqual([{ do: 'goto', slide: 'a.s5' }]);
    expect(st().messages.find((m) => m.id === msg.id)).toBeUndefined(); // a mensagem fecha
    expectDocValid(st().doc!);
    st().undo();
    expect(readObject(st().doc!, 'a.s6', 'a.s6/2')!.on?.click).toEqual([{ do: 'prev' }]);
    // relativeLinks: false = quem avisa por conta própria
    st().undo();
    const n = st().messages.length;
    st().dispatch(newSlide, { after: 'a.s5' }, { relativeLinks: false });
    expect(st().messages.length).toBe(n);
  });

  it('aviso VELHO: Ctrl+Z da inserção tira o aviso (e o botão); abrir outro projeto também; o botão guardado não age', async () => {
    const st = store();
    st().select(selectSlide('a.s5'));
    st().dispatch(newSlide, {});
    const msg = st().messages.at(-1)!;
    expect(msg.action).toBeDefined();
    expect(msg.historyId).toBe(st().history.past.at(-1)!.id);
    // outro comando depois: o aviso continua valendo (a inserção continua aplicada)
    st().dispatch(setSlidesHidden, { ids: ['b.s3'], hidden: true });
    st().undo();
    expect(st().messages.some((m) => m.id === msg.id)).toBe(true);
    // desfazer a inserção: o texto deixou de ser verdade
    st().undo();
    expect(st().messages.some((m) => m.id === msg.id)).toBe(false);
    const entries = st().history.past.length;
    expect(st().runMessageAction(msg.id)).toBe(false); // ID guardado pela interface: nada acontece
    expect(st().history.past.length).toBe(entries);
    expect(readObject(st().doc!, 'a.s6', 'a.s6/2')!.on?.click).toEqual([{ do: 'prev' }]);
    // abrir OUTRO projeto com os mesmos IDs (reabrir, cópia): avisos e botões do anterior saem
    st().select(selectSlide('a.s5'));
    st().dispatch(newSlide, {});
    const fresh = st().messages.at(-1)!;
    expect(fresh.action).toBeDefined();
    // "uma mensagem por gesto": o notify NO MESMO turno do dispatch é o resultado do gesto (entra
    // na mensagem dele e sai com ele); noutro turno é uma mensagem SOLTA, que atravessa a troca
    await Promise.resolve();
    st().notify('info', 'mensagem sem entrada');
    expect(st().messages.at(-1)!.historyId).toBeUndefined();
    st().open(syntheticDoc(), 'outro');
    expect(st().messages.map((m) => m.text)).toEqual(['mensagem sem entrada']);
    expect(st().runMessageAction(fresh.id)).toBe(false);
    expect(st().history.past).toHaveLength(0);
    expect(readObject(st().doc!, 'a.s6', 'a.s6/2')!.on?.click).toEqual([{ do: 'prev' }]);
  });

  it('Fixar no Ao Entrar do slide (campo do slide, não de objeto) e link que mudou depois do aviso', () => {
    // um slide novo entre a.s7 e a.s8: o "Slide anterior" do a.s8 passou a levar a ele
    const doc = run(syntheticDoc(), newSlide, { after: 'a.s7' }).doc;
    const fixed = run(doc, fixRelativeLinks, { links: [{ slide: 'a.s8', ordinal: 0, nav: 'prev', to: 'a.s7' }] });
    expect(fixed.doc.slides['a.s8']!.onEnter).toEqual([{ do: 'goto', slide: 'a.s7' }]);
    expectDocValid(fixed.doc);
    // o link que JÁ leva ao destino antigo (o comando foi desfeito; outro projeto) não é tocado
    expect(() =>
      run(syntheticDoc(), fixRelativeLinks, { links: [{ slide: 'a.s8', ordinal: 0, nav: 'prev', to: 'a.s7' }] }),
    ).toThrow(/nada para fixar/);
    // nav errado / destino inexistente / nada aplicável = recusa
    expect(() =>
      run(doc, fixRelativeLinks, { links: [{ slide: 'a.s8', ordinal: 0, nav: 'next', to: 'a.s7' }] }),
    ).toThrow(/nada para fixar/);
    expect(() =>
      run(doc, fixRelativeLinks, { links: [{ slide: 'a.s6', ordinal: 0, nav: 'prev', to: 'zz.s1' }] }),
    ).toThrow(/nada para fixar/);
    // when/note da ação ficam
    const withWhen = run(doc, fixRelativeLinks, {
      links: [{ slide: 'a.s1', ordinal: 0, nav: 'prev', to: 'a.s2' }],
    }).doc;
    expect(readObject(withWhen, 'a.s1', 'a.s1/14')!.on?.click).toEqual([{ do: 'goto', slide: 'a.s2' }]);
  });

  it('o Fixar confere o LUGAR do aviso: objeto duplicado e posto atrás depois do aviso não é convertido no lugar do avisado', () => {
    const doc = run(syntheticDoc(), newSlide, { after: 'a.s5' }).doc;
    const notice = relativeLinkNotice(doc, relativeLinkChanges(syntheticDoc(), doc))!;
    const [fix] = notice.fixes;
    expect(fix).toMatchObject({ slide: 'a.s6', ordinal: 0, where: 'object.click', objectId: 'a.s6/2' });
    // cópia do botão "voltar" (também com `prev`) levada para TRÁS: o ordinal 0 passa a ser ELA
    const dup = run(doc, duplicateObjects, { slide: 'a.s6', ids: ['a.s6/2'] });
    const copy = dup.selection!.objects[0]!;
    const behind = run(dup.doc, reorderObjects, { slide: 'a.s6', ids: [copy], op: 'back' }).doc;
    expect(relativeLinksOf(behind.slides['a.s6']!)[0]).toMatchObject({ ordinal: 0, objectId: copy });
    expect(() => run(behind, fixRelativeLinks, { links: notice.fixes })).toThrow(/nada para fixar/);
    // sem o lugar (formato antigo do aviso) converteria a CÓPIA — o motivo do `where`/`objectId`
    const legacy = run(behind, fixRelativeLinks, { links: [{ slide: 'a.s6', ordinal: 0, nav: 'prev', to: 'a.s5' }] });
    expect(readObject(legacy.doc, 'a.s6', copy)!.on?.click).toEqual([{ do: 'goto', slide: 'a.s5' }]);
    expect(readObject(legacy.doc, 'a.s6', 'a.s6/2')!.on?.click).toEqual([{ do: 'prev' }]);
    // cópia DEPOIS do original (ordem de duplicar): o ordinal 0 continua o avisado → converte só ele
    const kept = run(dup.doc, fixRelativeLinks, { links: notice.fixes }).doc;
    expect(readObject(kept, 'a.s6', 'a.s6/2')!.on?.click).toEqual([{ do: 'goto', slide: 'a.s5' }]);
    expect(readObject(kept, 'a.s6', copy)!.on?.click).toEqual([{ do: 'prev' }]);
    expectDocValid(kept);
  });
});

describe('Excluir e redirecionar para…; duplicar para outro capítulo', () => {
  it('retargetTo: links e saves vão ao slide ESCOLHIDO (até o de outro capítulo); início/Pausa ficam no capítulo', () => {
    const doc = syntheticDoc();
    const r = run(doc, deleteSlides, { ids: ['a.s5'], retargetTo: 'b.s3' });
    expect(r.doc.project.redirects?.slides).toEqual({ 'a.s5': 'b.s3' });
    // o "voltar" do a.s1 (setas para a.s5) agora leva ao escolhido
    expect(readObject(r.doc, 'a.s1', 'a.s1/30')!.on?.click).toEqual([{ do: 'goto', slide: 'b.s3' }]);
    expectDocValid(r.doc);
    // excluir o início do capítulo com destino em outro capítulo: o início fica NO capítulo
    const s = run(doc, deleteSlides, { ids: ['a.s1'], retargetTo: 'b.s1' });
    expect(s.doc.project.chapters[0]!.start).toBe('a.s2');
    expect(s.doc.project.start).toBe('a.s2');
    expect(s.doc.project.redirects?.slides?.['a.s1']).toBe('b.s1');
    expectDocValid(s.doc);
    // link do próprio destino para o excluído passa a levar a ele mesmo (com aviso)
    const self = run(doc, deleteSlides, { ids: ['a.s6'], retargetTo: 'a.s5' });
    expect(readObject(self.doc, 'a.s5', 'a.s5/2')!.on?.click).toEqual([{ do: 'goto', slide: 'a.s5' }]);
    expect(self.messages.join()).toMatch(/a ele mesmo/);
    expect(() => run(doc, deleteSlides, { ids: ['a.s5'], retargetTo: 'a.s5' })).toThrow(/também vai ser excluído/);
    expect(() => run(doc, deleteSlides, { ids: ['a.s5'], retargetTo: 'zz.s9' })).toThrow(/não existe/);
  });

  it('retargetTo de OUTRO capítulo: a seleção fica no vizinho do capítulo (como o PowerPoint), não vai ao destino', () => {
    const at = (slide: string) => ({ ...EMPTY_SELECTION, slide, slides: [slide] });
    const r = runCommand(
      syntheticDoc(),
      deleteSlides,
      { ids: ['a.s4'], retargetTo: 'b.s3' },
      {
        selection: at('a.s4'),
        newUlid: seqUlid(),
        now: 0,
      },
    );
    expect(r.doc.project.redirects?.slides?.['a.s4']).toBe('b.s3'); // links e saves: o escolhido
    expect(r.selection?.slide).toBe('a.s5'); // a seleção: o seguinte no capítulo A
    // pelo store (Excluir e Redirecionar…): mesmo resultado; Ctrl+Z volta a seleção
    const st = store();
    st().select(selectSlide('a.s4'));
    expect(st().dispatch(deleteSlides, { ids: ['a.s4'], retargetTo: 'b.s3' })).toBe(true);
    expect(st().selection.slide).toBe('a.s5');
    st().undo();
    expect(st().selection.slide).toBe('a.s4');
    // o último do capítulo: o anterior VISÍVEL
    const last = runCommand(
      syntheticDoc(),
      deleteSlides,
      { ids: ['a.s10'], retargetTo: 'b.s1' },
      {
        selection: at('a.s10'),
        newUlid: seqUlid(),
        now: 0,
      },
    );
    expect(last.selection?.slide).toBe('a.s9');
  });

  it('deleteLinkPlan: os números do PRÓPRIO comando por destino (o "voltar" do slide seguinte vai ao anterior)', () => {
    // a.s6 (o slide que fica no lugar do a.s5) com um link EXPLÍCITO para o a.s5
    const { project, sections } = syntheticProject();
    const back = sections.flatMap((f) => f.slides).find((s) => s.id === 'a.s6')!;
    back.objects = back.objects.map((o) =>
      o.id === 'a.s6/2' ? { ...o, on: { click: [{ do: 'goto', slide: 'a.s5' }] } } : o,
    );
    const doc = createDoc(project, sections);
    const incoming = countRefs(incomingSlideRefs(doc, new Set(['a.s5']), new Set(['a.s5'])));
    const plan = deleteLinkPlan(doc, { ids: ['a.s5'] })!;
    expect(plan.total).toBe(incoming); // = a contagem que a interface faz hoje
    expect(plan.total).toBe(2);
    expect([...plan.byTarget]).toEqual([
      ['a.s6', 1], // o do a.s1 → o slide que ficou no lugar
      ['a.s4', 1], // o do próprio a.s6 → o ANTERIOR (senão apontaria para ele mesmo)
    ]);
    expect(plan).toMatchObject({ toPrevious: 1, toSelf: 0, broken: 0 });
    // o comando faz exatamente isso (e avisa os que foram ao anterior)
    const r = run(doc, deleteSlides, { ids: ['a.s5'], references: 'retarget' });
    expect(readObject(r.doc, 'a.s1', 'a.s1/30')!.on?.click).toEqual([{ do: 'goto', slide: 'a.s6' }]);
    expect(readObject(r.doc, 'a.s6', 'a.s6/2')!.on?.click).toEqual([{ do: 'goto', slide: 'a.s4' }]);
    expect(r.messages).toEqual([
      '1 link do slide seguinte ao excluído passou a levar ao slide ANTERIOR (senão apontaria para o próprio slide).',
    ]);
    expectDocValid(r.doc);
    // destino escolhido: tudo para ele (os do próprio destino contam em toSelf)
    const chosen = deleteLinkPlan(doc, { ids: ['a.s5'], retargetTo: 'a.s6' })!;
    expect([...chosen.byTarget]).toEqual([['a.s6', 2]]);
    expect(chosen).toMatchObject({ total: 2, toPrevious: 0, toSelf: 1, broken: 0 });
    // recusas do comando = null (não lança)
    expect(deleteLinkPlan(doc, { ids: ['zz.s1'] })).toBeNull();
    expect(deleteLinkPlan(doc, { ids: ['a.s5'], retargetTo: 'a.s5' })).toBeNull();
    expect(deleteLinkPlan(doc, { ids: ['b.s1', 'b.s2', 'b.s3'] })).toBeNull(); // capítulo vazio
    const loading = createDoc(project, sections.slice(0, 3));
    expect(deleteLinkPlan(loading, { ids: ['a.s5'] })).toBeNull();
  });

  it('duplicar para outro capítulo: IDs com o prefixo do destino, na posição pedida, válido', () => {
    const doc = syntheticDoc();
    const r = run(doc, duplicateSlides, {
      ids: ['a.s5', 'a.s6'],
      to: { chapter: 'b', section: 'principal', index: 1 },
    });
    const b = r.doc.project.chapters[1]!.sections[0]!.slides;
    expect(b).toHaveLength(5);
    expect(b[1]!.startsWith('b.s')).toBe(true);
    expect(b[2]!.startsWith('b.s')).toBe(true);
    expect(placeOf(r.doc.project, b[1]!)?.chapter).toBe('b');
    // o link do hub copiado continua levando ao a.s6 original (IDs opacos)
    expect(JSON.stringify(r.doc.slides[b[1]!]!.objects)).toContain('"a.s6"');
    expectDocValid(r.doc);
  });
});

describe('aquecimento do índice de referências em fatias ociosas', () => {
  it('fatias com orçamento; termina; documento novo recomeça; stop cancela', () => {
    const queue: ((d: IdleDeadlineLike) => void)[] = [];
    const cancelled: number[] = [];
    let t = 0;
    const schedule = (cb: (d: IdleDeadlineLike) => void) => {
      queue.push(cb);
      const i = queue.length - 1;
      return () => void cancelled.push(i);
    };
    // relógio: cada slide aquecido "custa" 1 ms; fatia de 4 ms
    const warmer = createRefsWarmer(schedule, { sliceMs: 4, now: () => (t += 0.25) });
    const doc = syntheticDoc();
    expect(isRefsWarm(doc)).toBe(false);
    warmer.touch(doc);
    let slices = 0;
    while (queue.length && slices < 100) {
      const cb = queue.shift()!;
      cb({ timeRemaining: () => 50 });
      slices++;
    }
    expect(isRefsWarm(doc)).toBe(true);
    expect(warmer.stats.warmed).toBe(13);
    expect(warmer.stats.slices).toBe(slices);
    expect(warmer.stats.lastDoneMs).not.toBeNull();
    // memória: o índice aquecido é o mesmo que a exclusão usa
    expect(refsOf(doc.slides['a.s5']!)).toBe(refsOf(doc.slides['a.s5']!));
    // documento novo (comando): só os slides novos custam
    const after = run(doc, newSlide, { after: 'a.s5' }).doc;
    warmer.touch(after);
    while (queue.length) queue.shift()!({ timeRemaining: () => 50 });
    expect(warmer.stats.warmed).toBe(13 + 1);
    expect(isRefsWarm(after)).toBe(true);
    warmer.touch(syntheticDoc());
    warmer.stop();
    expect(cancelled.length).toBeGreaterThan(0);
  });

  it('o store aquece sozinho ao abrir (agendador injetado) e diz quando está pronto', () => {
    const queue: ((d: IdleDeadlineLike) => void)[] = [];
    const s = createEditorStore({
      idle: (cb) => {
        queue.push(cb);
        return () => undefined;
      },
    });
    s.getState().open(syntheticDoc());
    expect(s.getState().refsReady()).toBe(false);
    while (queue.length) queue.shift()!({ timeRemaining: () => 50 });
    expect(s.getState().refsReady()).toBe(true);
  });
});
