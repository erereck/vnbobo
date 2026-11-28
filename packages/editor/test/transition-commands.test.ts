// @vitest-environment node
/**
 * E10 — comandos de TRANSIÇÃO e AVANÇO (`doc/commands/transition.ts`), puros: galeria (tipo nos slides
 * selecionados, uma entrada), Opções de Efeito, Duração (`msSource: 'explicit'`; o editor mostra
 * `transitionDurationMs`), Aplicar a Todos (o capítulo, só a transição), Avançar Slide ("Ao tocar em
 * qualquer lugar" marca `ui` nos objetos com clique — §11.4 regra 2 — e "Após"). Cada comando: válido +
 * integridade; desfazer devolve igual.
 */
import { transitionDurationMs, type Slide } from '@vnbobo/format';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import { applyTransitionToAll, clickableWithoutUi, setAdvance, setTransition } from '../src/doc/commands/transition.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION, type Selection } from '../src/doc/selection.ts';
import { readObject, viewSlide } from '../src/doc/slide-view.ts';
import { currentOption, newTransition, transitionLabel, TRANSITION_KINDS } from '../src/transitions/catalog.ts';
import { formatClock, formatSeconds, parseClock, parseSeconds } from '../src/transitions/time.ts';
import { AUDIO, docProblems, syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const ctx = (selection: Selection = EMPTY_SELECTION): CommandContext => ({ selection, newUlid: seqUlid(), now: 0 });

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A, selection?: Selection) {
  const r = runCommand(doc, cmd, args, ctx(selection));
  expect(docProblems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

const tr = (doc: EditorDoc, id: string) => viewSlide(doc, id)?.transition;

describe('Transição para este Slide', () => {
  it('galeria nos slides selecionados (uma entrada); Nenhuma tira; outro tipo usa a duração padrão do PowerPoint', () => {
    const doc = syntheticDoc();
    const r = run(doc, setTransition, { type: 'fade' }, { slide: 'a.s1', slides: ['a.s1', 'a.s2'], objects: [] });
    expect(r.patches.length).toBe(2);
    expect(tr(r.doc, 'a.s1')).toEqual({ type: 'fade', ms: 700, msSource: 'explicit' });
    expect(transitionDurationMs(tr(r.doc, 'a.s2')!)).toBe(700);
    const push = run(r.doc, setTransition, { slides: ['a.s1'], type: 'push' }).doc;
    expect(tr(push, 'a.s1')).toEqual({ type: 'push', ms: 1000, msSource: 'explicit', dir: 'u' });
    const none = run(push, setTransition, { slides: ['a.s1'], type: 'none' }).doc;
    expect(tr(none, 'a.s1')).toBeUndefined();
  });

  it('Nenhuma com SOM: o som fica (troca na hora com o som, avisa); Nenhuma de novo tira o som', () => {
    const doc = produce(syntheticDoc(), (d) => {
      (d.slides['a.s1'] as Slide).transition = { type: 'fade', ms: 700, msSource: 'explicit', sound: { asset: AUDIO } };
    });
    const r = run(doc, setTransition, { slides: ['a.s1'], type: 'none' });
    expect(tr(r.doc, 'a.s1')).toEqual({ type: 'cut', ms: 0, msSource: 'explicit', sound: { asset: AUDIO } });
    expect(transitionDurationMs(tr(r.doc, 'a.s1')!)).toBe(0);
    expect(r.messages.join(' ')).toMatch(/som da transição continua/);
    // outro tipo depois mantém o som
    expect(run(r.doc, setTransition, { slides: ['a.s1'], type: 'push' }).doc.slides['a.s1']?.transition?.sound).toEqual(
      { asset: AUDIO },
    );
    // Nenhuma de novo (já era só o som): sai tudo, com aviso
    const again = run(r.doc, setTransition, { slides: ['a.s1'], type: 'none' });
    expect(tr(again.doc, 'a.s1')).toBeUndefined();
    expect(again.messages).toEqual(['Som da transição removido.']);
  });

  it('Opções de Efeito e Duração (grava explicit); importada pelo spd mostra a duração do runtime', () => {
    let doc = produce(syntheticDoc(), (d) => {
      (d.slides['a.s1'] as Slide).transition = { type: 'morph', ms: 2000, msSource: 'typeDefault', speed: 'med' };
    });
    expect(transitionDurationMs(tr(doc, 'a.s1')!)).toBe(750); // sem p14:dur = o spd (FORMATO §5.8)
    doc = run(doc, setTransition, { slides: ['a.s1'], morph: 'word' }).doc;
    expect(tr(doc, 'a.s1')?.morph).toBe('word');
    expect(currentOption(tr(doc, 'a.s1'))).toBe('word');
    doc = run(doc, setTransition, { slides: ['a.s1'], ms: 1500 }).doc;
    expect(tr(doc, 'a.s1')).toMatchObject({ ms: 1500, msSource: 'explicit' });
    expect(transitionDurationMs(tr(doc, 'a.s1')!)).toBe(1500);
    // opção que o tipo não tem é ignorada (Transformar não tem direção)
    const same = runCommand(doc, setTransition, { slides: ['a.s1'], dir: 'l' }, ctx());
    expect(same.patches).toEqual([]);
    // sem transição: Opções/Duração não se aplicam
    expect(() => runCommand(doc, setTransition, { slides: ['a.s2'], ms: 300 }, ctx())).toThrow(/transição primeiro/);
  });

  it('Aplicar a Todos: o capítulo inteiro, só a transição (o avanço de cada slide fica)', () => {
    let doc = run(syntheticDoc(), setTransition, { slides: ['a.s2'], type: 'wipe', dir: 'r' }).doc;
    const advances = Object.fromEntries(Object.keys(doc.slides).map((id) => [id, viewSlide(doc, id)?.advance]));
    doc = run(doc, applyTransitionToAll, { slide: 'a.s2' }).doc;
    const chapterA = doc.project.chapters[0]!.sections.flatMap((s) => s.slides);
    for (const id of chapterA)
      expect(tr(doc, id), id).toEqual({ type: 'wipe', ms: 1000, msSource: 'explicit', dir: 'r' });
    expect(tr(doc, 'b.s1')).toBeUndefined(); // outro capítulo
    for (const id of Object.keys(doc.slides)) expect(viewSlide(doc, id)?.advance).toEqual(advances[id]);
    // "Nenhuma" aplicada a todos tira de todos
    const back = run(run(doc, setTransition, { slides: ['a.s3'], type: 'none' }).doc, applyTransitionToAll, {
      slide: 'a.s3',
    }).doc;
    for (const id of chapterA) expect(tr(back, id)).toBeUndefined();
  });

  it('catálogo: rótulos e a exótica importada', () => {
    expect(TRANSITION_KINDS.map((k) => k.label).slice(0, 4)).toEqual(['Nenhuma', 'Cortar', 'Esmaecer', 'Transformar']);
    expect(transitionLabel({ type: 'other', ms: 2000, original: 'p14:honeycomb' })).toBe(
      'Outra (honeycomb) — aproximada por Esmaecer',
    );
    expect(newTransition('split').dir).toBe('vert');
    expect(() => runCommand(syntheticDoc(), setTransition, { slides: ['a.s1'], type: 'other' }, ctx())).toThrow();
  });
});

describe('Avançar Slide', () => {
  it('ligar "Ao tocar em qualquer lugar" marca ui nos objetos com clique (uma entrada, com aviso)', () => {
    const doc = syntheticDoc();
    expect(clickableWithoutUi(doc, 'b.s1').map((o) => o.id)).toEqual(['b.s1/2']);
    const r = run(doc, setAdvance, { slides: ['b.s1'], tapAnywhere: true });
    expect(viewSlide(r.doc, 'b.s1')?.advance.tapAnywhere).toBe(true);
    expect(readObject(r.doc, 'b.s1', 'b.s1/2')?.ui).toBe(true);
    expect(r.messages.join(' ')).toMatch(/continua recebendo o toque/);
    // "não" = o toque avança mesmo em cima deles
    const no = run(doc, setAdvance, { slides: ['b.s1'], tapAnywhere: true, markUi: false });
    expect(readObject(no.doc, 'b.s1', 'b.s1/2')?.ui).toBeUndefined();
  });

  it('"Após" liga e desliga (afterMs); desligar o toque tira o tapAnywhere', () => {
    let doc = run(syntheticDoc(), setAdvance, { slides: ['a.s7'], afterMs: 2500 }).doc;
    expect(viewSlide(doc, 'a.s7')?.advance).toMatchObject({ tapAnywhere: true, afterMs: 2500 });
    doc = run(doc, setAdvance, { slides: ['a.s7'], afterMs: null, tapAnywhere: false }).doc;
    expect(viewSlide(doc, 'a.s7')?.advance).toEqual({ onClick: false, tapActions: [{ do: 'next' }] });
  });
});

describe('tempos como o PowerPoint em português', () => {
  it('Duração/Atraso em segundos ("00,50") e "Após" em mm:ss,00', () => {
    expect(formatSeconds(500)).toBe('00,50');
    expect(formatSeconds(12_340)).toBe('12,34');
    expect(['0,5', '0.5', ',5', '500 ms', '0,5 s'].map((t) => parseSeconds(t))).toEqual([500, 500, 500, 500, 500]);
    expect(parseSeconds('abc')).toBeNull();
    expect(formatClock(2500)).toBe('00:02,50');
    expect(formatClock(75_000)).toBe('01:15,00');
    expect(parseClock('01:15,00')).toBe(75_000);
    expect(parseClock('2,5')).toBe(2500);
    expect(parseClock('00:61')).toBeNull();
  });
});
