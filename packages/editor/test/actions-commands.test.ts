// @vitest-environment node
/**
 * E11 — comandos da CAMADA SEM CÓDIGO (`doc/commands/actions.ts`), puros: Link (Ctrl+K) e Remover
 * Link, Configurações de Ação, Recebe Toque, Ao Entrar/Sair, Avançar, Escolhas, zona de início e
 * Inserir › Jogo — e as REGRAS de docs/EDITOR.md §11.4 no MESMO comando: o `ui` (regra 1), manter o
 * clique ao ligar "tocar em qualquer lugar" (regra 2) e o slide que vira MENU (regra 6). Cada comando:
 * válido + integridade e desfazer devolve igual; os roteiros dos critérios passam no `@vnbobo/verify`
 * (0 `flow.inertNav`) e na regra local `flow.tapAnywhereMenu`.
 */
import type { Action, ControlObject, HotspotObject, ShapeObject, Slide } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { tapAnywhereMenuSlides } from '../src/actions/lint.ts';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  clickNavigation,
  CONTROL_TEXT_STYLE,
  hasOtherNavigation,
  insertControl,
  insertHotspot,
  isTapAnywhereMenu,
  linkTargetOf,
  RULE_MESSAGES,
  setChoices,
  setControl,
  setInteractions,
  setLink,
  setSlideActions,
  setStartZone,
  setUiElement,
  textLinkFor,
  textLinkRules,
  visualOrder,
  withLink,
} from '../src/doc/commands/actions.ts';
import { insertShape } from '../src/doc/commands/insert.ts';
import { clickableWithoutUi, setAdvance } from '../src/doc/commands/transition.ts';
import { duplicateSlides, newSlide } from '../src/doc/commands/slides.ts';
import { sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION, type Selection } from '../src/doc/selection.ts';
import { childrenOf, readObject, viewSlide } from '../src/doc/slide-view.ts';
import { docProblems, syntheticDoc } from './doc-fixture.ts';
import { fixtureDoc, seqUlid } from './support.ts';

const ulid = seqUlid();
const ctx = (selection: Selection = EMPTY_SELECTION): CommandContext => ({ selection, newUlid: ulid, now: 0 });

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A, selection?: Selection) {
  const r = runCommand(doc, cmd, args, ctx(selection));
  expect(docProblems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

const verifyCodes = (doc: EditorDoc): string[] =>
  verifyProject(doc.project, sectionFiles(doc)).issues.map((i) => `${i.code} ${i.slideId ?? ''} ${i.objectId ?? ''}`);
const inertNav = (doc: EditorDoc): string[] => verifyCodes(doc).filter((c) => c.startsWith('flow.inertNav'));

const slide = (doc: EditorDoc, id: string): Slide => viewSlide(doc, id) as Slide;
const shapeOf = (doc: EditorDoc, s: string, id: string): ShapeObject =>
  readObject(doc, s, id) as unknown as ShapeObject;

describe('Link (Ctrl+K) e Remover Link', () => {
  it('Ctrl+K numa forma → slide = `goto` pelo ID estável; uma entrada; Verificar dá 0 flow.inertNav', () => {
    const doc = fixtureDoc();
    const r = run(doc, setLink, {
      slide: 'demo.s259',
      ids: ['demo.s259/2'],
      target: { kind: 'slide', slide: 'demo.s256' },
    });
    expect(shapeOf(r.doc, 'demo.s259', 'demo.s259/2').on).toEqual({ click: [{ do: 'goto', slide: 'demo.s256' }] });
    expect(r.messages).toEqual([]); // o slide não é de fala: nada de `ui`
    expect(inertNav(r.doc)).toEqual([]);
  });

  it('o link troca SÓ a navegação: as outras ações ficam; Remover Link tira só o salto', () => {
    const doc = fixtureDoc();
    const changed = run(doc, setLink, { slide: 'demo.s256', ids: ['demo.s256/3'], target: { kind: 'next' } }).doc;
    expect(shapeOf(changed, 'demo.s256', 'demo.s256/3').on?.click).toEqual([
      { do: 'setVar', name: 'seenIntro', op: 'set', value: 'true' },
      { do: 'next' },
    ]);
    const removed = run(changed, setLink, { slide: 'demo.s256', ids: ['demo.s256/3'], target: null }).doc;
    expect(shapeOf(removed, 'demo.s256', 'demo.s256/3').on?.click).toEqual([
      { do: 'setVar', name: 'seenIntro', op: 'set', value: 'true' },
    ]);
    expect(linkTargetOf(shapeOf(removed, 'demo.s256', 'demo.s256/3').on?.click as Action[])).toBeNull();
    // sem ações que sobrem, o `on` sai inteiro
    const bare = run(doc, setLink, { slide: 'demo.s259', ids: ['demo.s259/2'], target: { kind: 'prev' } }).doc;
    const back = run(bare, setLink, { slide: 'demo.s259', ids: ['demo.s259/2'], target: null }).doc;
    expect('on' in shapeOf(back, 'demo.s259', 'demo.s259/2')).toBe(false);
  });

  it('destinos: os relativos, Ir e voltar e o slide; destino inexistente é recusado', () => {
    expect(withLink(undefined, { kind: 'call', slide: 'a.s5' })).toEqual([{ do: 'call', slide: 'a.s5' }]);
    for (const kind of ['next', 'prev', 'first', 'last', 'lastViewed', 'endShow'] as const)
      expect(linkTargetOf(withLink([{ do: 'goto', slide: 'a.s1' }], { kind }))).toEqual({ kind });
    expect(() =>
      runCommand(
        fixtureDoc(),
        setLink,
        { slide: 'demo.s259', ids: ['demo.s259/2'], target: { kind: 'slide', slide: 'demo.s999' } },
        ctx(),
      ),
    ).toThrow(/não existe/);
  });

  it('regra 1: link num slide "Ao tocar em qualquer lugar" marca `ui` no MESMO comando e avisa', () => {
    const doc = fixtureDoc();
    const r = run(doc, setLink, {
      slide: 'demo.s257',
      ids: ['demo.s257/5'],
      target: { kind: 'slide', slide: 'demo.s259' },
    });
    expect(shapeOf(r.doc, 'demo.s257', 'demo.s257/5').ui).toBe(true);
    expect(r.messages).toContain(RULE_MESSAGES.uiOne);
    expect(r.patches.length).toBeGreaterThan(0);
    expect(inertNav(r.doc)).toEqual([]);
    // sem a regra (o mesmo link sem `ui`) o verificador acusaria: fala nova com UMA forma → slide 1
    const m = run(doc, newSlide, { after: 'demo.s257' });
    const s = m.selection!.slide as string;
    const sh = run(m.doc, insertShape, { slide: s, geometry: { preset: 'rect' }, box: { x: 1, y: 1, w: 50, h: 50 } });
    const id = sh.selection!.objects[0] as string;
    const linked = run(sh.doc, setLink, { slide: s, ids: [id], target: { kind: 'slide', slide: 'demo.s256' } }).doc;
    expect(inertNav(linked)).toEqual([]);
    const noUi = run(linked, setUiElement, { slide: s, ids: [id], ui: false }).doc;
    expect(inertNav(noUi)).toHaveLength(1);
  });

  it('o link de TRECHO de texto: só o clique muda (o hover do trecho fica); null tira', () => {
    expect(textLinkFor({ kind: 'next' }, null)).toEqual({ click: [{ do: 'next' }] });
    expect(textLinkFor({ kind: 'prev' }, { click: [{ do: 'next' }], hover: [{ do: 'pause' }] })).toEqual({
      click: [{ do: 'prev' }],
      hover: [{ do: 'pause' }],
    });
    expect(textLinkFor(null, { click: [{ do: 'next' }] })).toBeNull();
    expect(textLinkFor(null, { click: [{ do: 'next' }], hover: [{ do: 'pause' }] })).toEqual({
      hover: [{ do: 'pause' }],
    });
    // Remover Link do trecho tira só o salto (como no objeto): as outras ações ficam
    const add: Action = { do: 'setVar', name: 'money', op: 'add', value: '1' };
    expect(textLinkFor(null, { click: [add, { do: 'next' }] })).toEqual({ click: [add] });
  });

  it('navegação CONDICIONAL fica (não some em silêncio): o Link entra antes dela; Remover Link a mantém', () => {
    const add: Action = { do: 'setVar', name: 'money', op: 'add', value: '1' };
    const rich: Action = { do: 'goto', slide: 'a.s4', when: 'money > 3' };
    const doc = run(syntheticDoc(), setInteractions, { slide: 'a.s2', id: 'a.s2/2', click: [add, rich] }).doc;
    const click = (d: EditorDoc): Action[] => readObject(d, 'a.s2', 'a.s2/2')?.on?.click as Action[];
    expect(linkTargetOf(click(doc))).toBeNull(); // só condicional: a janela abre como "Link" e avisa
    expect(hasOtherNavigation(click(doc))).toBe(true);
    const linked = run(doc, setLink, { slide: 'a.s2', ids: ['a.s2/2'], target: { kind: 'slide', slide: 'a.s6' } }).doc;
    // "vai ao a.s6; com dinheiro > 3, ao a.s4" — a última navegação vence (FORMATO §8.1)
    expect(click(linked)).toEqual([add, { do: 'goto', slide: 'a.s6' }, rich]);
    expect(linkTargetOf(click(linked))).toEqual({ kind: 'slide', slide: 'a.s6' }); // "Editar Link"
    const edited = run(linked, setLink, { slide: 'a.s2', ids: ['a.s2/2'], target: { kind: 'next' } }).doc;
    expect(click(edited)).toEqual([add, { do: 'next' }, rich]);
    const removed = run(edited, setLink, { slide: 'a.s2', ids: ['a.s2/2'], target: null }).doc;
    expect(click(removed)).toEqual([add, rich]);
    // o salto no LUGAR do antigo (a ordem com a condicional não muda); "Se…" com salto também fica
    expect(withLink([rich, { do: 'next' }], { kind: 'prev' })).toEqual([rich, { do: 'prev' }]);
    const iff: Action = { do: 'if', cond: 'money > 3', then: [{ do: 'goto', slide: 'a.s4' }] };
    expect(withLink([add, iff], { kind: 'first' })).toEqual([add, { do: 'first' }, iff]);
    expect(withLink([{ do: 'randomGoto', slides: ['a.s1', 'a.s4'] }], { kind: 'last' })).toEqual([{ do: 'last' }]);
    expect(hasOtherNavigation([add, { do: 'next' }])).toBe(false);
  });
});

describe('link de TRECHO: as regras do `ui` e do menu (textLinkRules, antes do texto)', () => {
  it('fala com ▶ (`next`) + trecho para OUTRO slide → `ui` + o slide vira menu; o mesmo destino só `ui`', () => {
    const doc = syntheticDoc();
    const r = run(doc, textLinkRules, { slide: 'a.s7', id: 'a.s7/2', target: { kind: 'slide', slide: 'a.s5' } });
    expect(readObject(r.doc, 'a.s7', 'a.s7/2')?.ui).toBe(true);
    expect(slide(r.doc, 'a.s7').advance.tapAnywhere).toBeUndefined();
    expect(r.messages).toEqual([RULE_MESSAGES.uiOne, RULE_MESSAGES.menu]);
    // o mesmo destino do ▶: continua fala
    const same = run(doc, textLinkRules, { slide: 'a.s7', id: 'a.s7/2', target: { kind: 'next' } });
    expect(slide(same.doc, 'a.s7').advance.tapAnywhere).toBe(true);
    expect(same.messages).toEqual([RULE_MESSAGES.uiOne]);
    // slide que não é de fala: nada (nenhuma entrada)
    expect(
      runCommand(doc, textLinkRules, { slide: 'a.s2', id: 'a.s2/2', target: { kind: 'prev' } }, ctx()).patches,
    ).toHaveLength(0);
  });

  it('a conta é a do slide DEPOIS do link: com o trecho gravado, o slide não é menu (regra local limpa)', () => {
    const doc = syntheticDoc();
    const ruled = run(doc, textLinkRules, {
      slide: 'a.s7',
      id: 'a.s7/2',
      target: { kind: 'slide', slide: 'a.s5' },
    }).doc;
    // o que a sessão do E09 grava depois: o link no trecho
    const withRun = produce(ruled, (d) => {
      const o = d.slides['a.s7']!.objects!.find((x) => x.id === 'a.s7/2') as ShapeObject;
      o.text!.paragraphs[0]!.runs[0]!.link = textLinkFor({ kind: 'slide', slide: 'a.s5' }, null)!;
    });
    const nav = clickNavigation(withRun, 'a.s7');
    expect(nav.owners.sort()).toEqual(['a.s7/2', 'a.s7/3']);
    expect(nav.destinations.size).toBe(2);
    expect(tapAnywhereMenuSlides(withRun)).toEqual([]);
    expect(inertNav(withRun)).toEqual([]);
    // sem a regra (só o `ui`, como era) a regra local acusaria o slide
    const old = produce(withRun, (d) => {
      d.slides['a.s7']!.advance = { ...d.slides['a.s7']!.advance, tapAnywhere: true };
    });
    expect(tapAnywhereMenuSlides(old)).toEqual(['a.s7']);
  });
});

describe('regra 6: a fala que vira MENU', () => {
  it('Ctrl+D numa fala → 2 setas com Ctrl+K para slides DIFERENTES → tapAnywhere desligado, aviso, Verificar limpo', () => {
    const doc = fixtureDoc();
    const dup = run(doc, duplicateSlides, { ids: ['demo.s257'] });
    const copy = dup.selection?.slide as string;
    expect(slide(dup.doc, copy).advance.tapAnywhere).toBe(true);
    // duas setas (formas novas) — cada Ctrl+K uma entrada
    const a1 = run(dup.doc, insertShape, {
      slide: copy,
      geometry: { preset: 'rightArrow' },
      box: { x: 800, y: 200, w: 80, h: 50 },
    });
    const left = a1.selection!.objects[0] as string;
    const a2 = run(a1.doc, insertShape, {
      slide: copy,
      geometry: { preset: 'leftArrow' },
      box: { x: 80, y: 200, w: 80, h: 50 },
    });
    const right = a2.selection!.objects[0] as string;
    const k1 = run(a2.doc, setLink, { slide: copy, ids: [left], target: { kind: 'slide', slide: 'demo.s259' } });
    // 1º destino: só `ui` (o slide ainda é fala — a seta ▶ do grupo já ia para o próximo = demo.s259)
    expect(slide(k1.doc, copy).advance.tapAnywhere).toBe(true);
    expect(k1.messages).toEqual([RULE_MESSAGES.uiOne]);
    const k2 = run(k1.doc, setLink, { slide: copy, ids: [right], target: { kind: 'slide', slide: 'demo.s256' } });
    expect(slide(k2.doc, copy).advance.tapAnywhere).toBeUndefined();
    expect(k2.messages).toEqual([RULE_MESSAGES.uiOne, RULE_MESSAGES.menu]);
    expect(readObject(k2.doc, copy, right)?.ui).toBe(true);
    expect(tapAnywhereMenuSlides(k2.doc)).toEqual([]);
    expect(inertNav(k2.doc)).toEqual([]);
    // desfazer o 2º link devolve a fala (uma entrada só)
    expect(slide(applyPatches(k2.doc, k2.inverse), copy).advance.tapAnywhere).toBe(true);
  });

  it('o mesmo destino duas vezes NÃO vira menu; slide importado já "menu" não muda por editar outra coisa', () => {
    const doc = fixtureDoc();
    const k = run(doc, setLink, { slide: 'demo.s257', ids: ['demo.s257/5'], target: { kind: 'next' } });
    // o ▶ do grupo também vai ao próximo: 2 objetos, 1 destino
    expect(slide(k.doc, 'demo.s257').advance.tapAnywhere).toBe(true);
    expect(k.messages).not.toContain(RULE_MESSAGES.menu);
    // a regra local acha um "menu" que já existia (dado importado) e um comando que NÃO dá destino novo não muda
    const s = syntheticDoc();
    const menuLike = run(s, setLink, { slide: 'a.s7', ids: ['a.s7/2'], target: { kind: 'slide', slide: 'a.s1' } });
    expect(slide(menuLike.doc, 'a.s7').advance.tapAnywhere).toBeUndefined();
    const restored = run(menuLike.doc, setAdvance, { slides: ['a.s7'], tapAnywhere: true }).doc;
    expect(tapAnywhereMenuSlides(restored)).toEqual(['a.s7']);
    const again = run(restored, setInteractions, {
      slide: 'a.s7',
      id: 'a.s7/2',
      click: [{ do: 'goto', slide: 'a.s1' }],
      hover: [{ do: 'pause' }],
    });
    expect(again.messages).not.toContain(RULE_MESSAGES.menu);
    expect(slide(again.doc, 'a.s7').advance.tapAnywhere).toBe(true);
  });

  it('Escolhas num slide de fala: ordem VISUAL, itens `ui`, o slide vira menu; desfazer volta', () => {
    const doc = fixtureDoc();
    const a = run(doc, insertShape, {
      slide: 'demo.s257',
      geometry: { preset: 'rect' },
      box: { x: 100, y: 300, w: 80, h: 40 },
    }).doc;
    const low = childrenOf(a, 'demo.s257', null).at(-1)!.id;
    const b = run(a, insertShape, {
      slide: 'demo.s257',
      geometry: { preset: 'rect' },
      box: { x: 100, y: 100, w: 80, h: 40 },
    }).doc;
    const high = childrenOf(b, 'demo.s257', null).at(-1)!.id;
    expect(visualOrder(b, 'demo.s257', [low, high])).toEqual([high, low]);
    const r = run(b, setChoices, { slide: 'demo.s257', items: [low, high] });
    expect(slide(r.doc, 'demo.s257').choices).toEqual({ items: [high, low] });
    expect(readObject(r.doc, 'demo.s257', low)?.ui).toBe(true);
    expect(slide(r.doc, 'demo.s257').advance.tapAnywhere).toBeUndefined();
    expect(r.messages.at(-1)).toBe(RULE_MESSAGES.menu);
    expect(r.messages[0]).toMatch(/2 escolhas ainda não têm ação/);
    expect(isTapAnywhereMenu(slide(b, 'demo.s257'), clickNavigation(b, 'demo.s257'))).toBe(false);
    const off = run(r.doc, setChoices, { slide: 'demo.s257', items: null }).doc;
    expect(slide(off, 'demo.s257').choices).toBeUndefined();
  });
});

describe('Configurações de Ação, Recebe Toque, Avançar e o slide', () => {
  it('Ctrl+M depois de uma fala → forma → Ação › Slide… → `ui` e Verificar com 0 flow.inertNav', () => {
    const doc = fixtureDoc();
    const m = run(doc, newSlide, { after: 'demo.s257' });
    const s = m.selection!.slide as string;
    expect(slide(m.doc, s).advance.tapAnywhere).toBe(true); // nasce fala (herda da de cima)
    const shape = run(m.doc, insertShape, {
      slide: s,
      geometry: { preset: 'rect' },
      box: { x: 300, y: 200, w: 120, h: 60 },
    });
    const id = shape.selection!.objects[0] as string;
    const act = run(shape.doc, setInteractions, { slide: s, id, click: [{ do: 'goto', slide: 'demo.s256' }] });
    expect(readObject(act.doc, s, id)).toMatchObject({ ui: true, on: { click: [{ do: 'goto', slide: 'demo.s256' }] } });
    expect(act.messages).toEqual([RULE_MESSAGES.uiOne]);
    expect(inertNav(act.doc)).toEqual([]);
  });

  it('setInteractions grava as duas abas + hoverTouch; tudo vazio tira `on`', () => {
    const doc = syntheticDoc();
    const r = run(doc, setInteractions, {
      slide: 'a.s2',
      id: 'a.s2/2',
      hover: [{ do: 'goto', slide: 'a.s1' }],
      hoverTouch: 'tap',
    });
    expect(readObject(r.doc, 'a.s2', 'a.s2/2')?.on).toEqual({
      click: [{ do: 'next' }],
      hover: [{ do: 'goto', slide: 'a.s1' }],
      hoverTouch: 'tap',
    });
    const cleared = run(r.doc, setInteractions, {
      slide: 'a.s2',
      id: 'a.s2/2',
      click: [],
      hover: null,
      hoverTouch: 'drag',
    });
    expect(readObject(cleared.doc, 'a.s2', 'a.s2/2')?.on).toBeUndefined();
    // nada mudou = nenhum patch (nenhuma entrada na história)
    expect(
      runCommand(r.doc, setInteractions, { slide: 'a.s2', id: 'a.s2/2', hoverTouch: 'tap' }, ctx()).patches,
    ).toHaveLength(0);
  });

  it('Recebe Toque liga/desliga `ui` (padrão ausente)', () => {
    const doc = syntheticDoc();
    const on = run(doc, setUiElement, { slide: 'a.s1', ids: ['a.s1/11', 'a.s1/21'], ui: true }).doc;
    expect(readObject(on, 'a.s1', 'a.s1/21')?.ui).toBe(true);
    const off = run(on, setUiElement, { slide: 'a.s1', ids: ['a.s1/21'], ui: false }).doc;
    expect('ui' in (readObject(off, 'a.s1', 'a.s1/21') ?? {})).toBe(false);
  });

  it('regra 2 (pelo Avançar Slide do E10, o que o painel usa): ligar "Ao tocar em qualquer lugar" mantém o clique dos botões (`ui`); markUi=false não', () => {
    const doc = syntheticDoc();
    // b.s1 tem uma forma com clique SEM ui
    expect(clickableWithoutUi(doc, 'b.s1').map((o) => o.id)).toEqual(['b.s1/2']);
    const r = run(doc, setAdvance, { slides: ['b.s1'], tapAnywhere: true, afterMs: 2000 });
    expect(slide(r.doc, 'b.s1').advance).toEqual({ onClick: false, tapAnywhere: true, afterMs: 2000 });
    expect(readObject(r.doc, 'b.s1', 'b.s1/2')?.ui).toBe(true);
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0]).toMatch(/continua recebendo o toque/);
    const plain = run(doc, setAdvance, { slides: ['b.s1'], tapAnywhere: true, markUi: false });
    expect(readObject(plain.doc, 'b.s1', 'b.s1/2')?.ui).toBeUndefined();
    const off = run(r.doc, setAdvance, { slides: ['b.s1'], tapAnywhere: false, afterMs: null }).doc;
    expect(slide(off, 'b.s1').advance).toEqual({ onClick: false });
    expect(() => runCommand(doc, setAdvance, { slides: ['b.s1'], afterMs: -1 }, ctx())).toThrow(/Tempo/);
  });

  it('Ao Entrar/Ao Sair, o toque e as teclas do slide; navegação no Ao Sair avisa', () => {
    const doc = syntheticDoc();
    const r = run(doc, setSlideActions, {
      slide: 'a.s2',
      onEnter: [{ do: 'setVar', name: 'money', op: 'add', value: '5' }],
      onExit: [{ do: 'goto', slide: 'a.s1' }],
    });
    expect(slide(r.doc, 'a.s2').onEnter).toHaveLength(1);
    expect(r.messages).toEqual([RULE_MESSAGES.onExitNav]);
    const tap = run(doc, setSlideActions, { slide: 'a.s7', tapActions: [{ do: 'goto', slide: 'a.s1' }] }).doc;
    expect(slide(tap, 'a.s7').advance.tapActions).toEqual([{ do: 'goto', slide: 'a.s1' }]);
    // o padrão (`next`) não é gravado; listas vazias saem
    const def = run(tap, setSlideActions, { slide: 'a.s7', tapActions: [{ do: 'next' }] }).doc;
    expect(slide(def, 'a.s7').advance.tapActions).toBeUndefined();
    const cleared = run(r.doc, setSlideActions, { slide: 'a.s2', onEnter: [], onExit: null }).doc;
    expect(slide(cleared, 'a.s2').onEnter).toBeUndefined();
    expect(slide(cleared, 'a.s2').onExit).toBeUndefined();
    const keys = run(doc, setSlideActions, { slide: 'a.s2', input: { chart: [{ do: 'pause' }], up: [] } }).doc;
    expect(slide(keys, 'a.s2').input).toEqual({ chart: [{ do: 'pause' }] });
  });

  it('zona de início: um objeto, vários, retângulo; nada = tira', () => {
    const doc = syntheticDoc();
    const one = run(doc, setStartZone, { slide: 'a.s5', zone: ['a.s5/2'] }).doc;
    expect(slide(one, 'a.s5').touch).toEqual({ startZone: 'a.s5/2' });
    const many = run(one, setStartZone, { slide: 'a.s5', zone: ['a.s5/2', 'a.s5/3'] }).doc;
    expect(slide(many, 'a.s5').touch?.startZone).toEqual(['a.s5/2', 'a.s5/3']);
    const rect = run(many, setStartZone, { slide: 'a.s5', zone: { x: 0, y: 0, w: 50, h: 50 } }).doc;
    expect(slide(rect, 'a.s5').touch?.startZone).toEqual({ x: 0, y: 0, w: 50, h: 50 });
    const none = run(rect, setStartZone, { slide: 'a.s5', zone: null }).doc;
    expect(slide(none, 'a.s5').touch).toBeUndefined();
    expect(() => runCommand(doc, setStartZone, { slide: 'a.s5', zone: 'a.s5/99' }, ctx())).toThrow();
  });
});

describe('Inserir › Jogo', () => {
  it('Área de Toque: hotspot com nome do slide, selecionada, uma entrada', () => {
    const doc = syntheticDoc();
    const r = run(doc, insertHotspot, { slide: 'a.s2', box: { x: 10.123456, y: 20, w: 96, h: 48 } });
    const id = r.selection!.objects[0] as string;
    const o = readObject(r.doc, 'a.s2', id) as unknown as HotspotObject;
    expect(o).toMatchObject({ kind: 'hotspot', name: 'Área de Toque 2', y: 20, w: 96, h: 48 });
    expect(r.patches).toHaveLength(1);
    expect(() => runCommand(doc, insertHotspot, { slide: 'a.s2', box: { x: 0, y: 0, w: 0, h: 10 } }, ctx())).toThrow();
  });

  it('Rótulo de Variável e Campo de Texto: controle válido; variável inexistente é recusada; editar', () => {
    const doc = syntheticDoc();
    const label = run(doc, insertControl, {
      slide: 'a.s2',
      box: { x: 10, y: 10, w: 160, h: 36 },
      control: { type: 'label', text: 'Placar: {money}', style: { font: 'Calibri', size: 18, color: '#000000' } },
    });
    const id = label.selection!.objects[0] as string;
    const o = readObject(label.doc, 'a.s2', id) as unknown as ControlObject;
    expect(o).toMatchObject({ kind: 'control', name: 'Rótulo de Variável 2' });
    expect(label.doc.project.fonts.substitutions['Calibri']).toEqual({ family: 'Carlito', metricCompatible: true });
    const input = run(doc, insertControl, {
      slide: 'a.s2',
      box: { x: 10, y: 60, w: 220, h: 36 },
      control: { type: 'textInput', variable: 'money', numeric: true },
    });
    expect(readObject(input.doc, 'a.s2', input.selection!.objects[0] as string)?.name).toBe('Campo de Texto 2');
    expect(() =>
      runCommand(
        doc,
        insertControl,
        { slide: 'a.s2', box: { x: 0, y: 0, w: 10, h: 10 }, control: { type: 'textInput', variable: 'nada' } },
        ctx(),
      ),
    ).toThrow(/não existe/);
    const edited = run(label.doc, setControl, { slide: 'a.s2', id, control: { type: 'label', text: '{money} C' } });
    expect((readObject(edited.doc, 'a.s2', id) as unknown as ControlObject).control).toEqual({
      type: 'label',
      text: '{money} C',
    });
    expect(() =>
      runCommand(doc, setControl, { slide: 'a.s2', id: 'a.s2/2', control: { type: 'label', text: 'x' } }, ctx()),
    ).toThrow(/Rótulo/);
  });

  it('Rótulo de Variável com variável NÃO declarada (erro de digitação) ou modelo quebrado é recusado', () => {
    const doc = syntheticDoc();
    const box = { x: 10, y: 10, w: 160, h: 36 };
    for (const text of ['Moedas: {monye}', '{naoexiste}', 'Placar: {money', 'x {money +} y'])
      expect(() =>
        runCommand(doc, insertControl, { slide: 'a.s2', box, control: { type: 'label', text } }, ctx()),
      ).toThrow(/Texto do rótulo/);
    const label = run(doc, insertControl, { slide: 'a.s2', box, control: { type: 'label', text: '{money} C' } });
    const id = label.selection!.objects[0] as string;
    expect(() =>
      runCommand(label.doc, setControl, { slide: 'a.s2', id, control: { type: 'label', text: '{naoexiste}' } }, ctx()),
    ).toThrow(/Variável não declarada: naoexiste/);
    // um rótulo IMPORTADO com o modelo já quebrado: mudar só o estilo não é recusado (o texto não mudou)
    const broken = produce(label.doc, (d) => {
      const o = d.slides['a.s2']!.objects!.find((x) => x.id === id) as ControlObject;
      o.control = { type: 'label', text: '{velha}' };
    });
    const styled = runCommand(
      broken,
      setControl,
      { slide: 'a.s2', id, control: { type: 'label', text: '{velha}', style: { ...CONTROL_TEXT_STYLE, size: 20 } } },
      ctx(),
    );
    expect(styled.patches.length).toBeGreaterThan(0);
  });
});
