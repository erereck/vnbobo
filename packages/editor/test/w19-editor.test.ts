// @vitest-environment node
/**
 * W19 — conserto do grupo editor, a parte SEM DOM (3ª rodada da caça a bugs): a condição "visitou A, B e C" sem o slide
 * repetido depois de excluir um (REG3-04), a opção do rádio que substitui a lista com a macro "Ignorada pelo jogo"
 * (PPTX-07), o "Ao clicar com o mouse" (PPTX-08), a vaga da fala sem marcadores (REG3-03), a lista que já existia ligada
 * à tabela do Inventário (autor-01), o fluxo entre capítulos (autor-02), a frase do Substituir Tudo (autor-06), o
 * Localizar pelo título do capítulo (autor-07), o nome do item legível no celular (autor-08), a variável sugerida que
 * vale no capítulo (autor-09) e as cores dos personagens sem repetir (autor-10). Projetos SINTÉTICOS (as fixtures do
 * formato e o modelo "Novela visual" do editor).
 *
 * A contraprova roda ESTE arquivo no código de antes: os exports novos entram por NAMESPACE (`undefined` antes — o caso
 * falha na asserção, não na carga do arquivo).
 */
import { produce } from 'immer';
import type { Action, AssetId, ObjectId, Slide, SlideId } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { novelaVisualVn } from '../templates/projects.ts';
import { componentApplyArgs } from '../src/components/form/component.overlay.tsx';
import type { ComponentContext } from '../src/components/form/def.ts';
import * as kit from '../src/components/form/kit.ts';
import * as inventory from '../src/components/inventory/model.ts';
import { componentDef } from '../src/components/registry.ts';
import { runCommand, type CommandContext } from '../src/doc/command.ts';
import { replaceText } from '../src/doc/commands/find.ts';
import { applyStateComponent, type ApplyStateComponentArgs } from '../src/doc/commands/hud.ts';
import { stageOf } from '../src/doc/commands/insert.ts';
import { setSlideActions } from '../src/doc/commands/actions.ts';
import { addChapter, setChapter } from '../src/doc/commands/sections.ts';
import { deleteSlides } from '../src/doc/commands/slides.ts';
import { setAdvance } from '../src/doc/commands/transition.ts';
import { retargetSlideLiterals } from '../src/doc/commands/visited-refs.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import * as slideView from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { reachOf, reachText, slideRanges } from '../src/link/reach.ts';
import { itemChoices } from '../src/logic/items.ts';
import * as actionsPane from '../src/panes/actions/ActionsPane.tsx';
import * as plan from '../src/script/plan.ts';
import { parseScript } from '../src/script/parse.ts';
import * as textActive from '../src/text/active.ts';
import * as textFormat from '../src/text/format.ts';
import { parseNumberQuery } from '../src/thumbnails/text-index.ts';
import { syntheticLines } from './doc-link-support.ts';
import { syntheticDoc } from './doc-fixture.ts';
import { logicDoc, savedProblems } from './logic-support.ts';
import { seqUlid } from './support.ts';

const ulid = seqUlid();
const cmdCtx = (slide: SlideId | null = null): CommandContext => ({
  selection: slide ? { slide, slides: [slide], objects: [] } : EMPTY_SELECTION,
  newUlid: ulid,
  now: 0,
});
const novela = (): EditorDoc => {
  const { project, sections } = novelaVisualVn();
  return createDoc(project, sections);
};
const raw = (doc: EditorDoc, id: SlideId): Slide => doc.slides[id] as Slide;

// ---------------------------------------------------------------------------------------------
// REG3-04 — excluir um slide citado em "visitou os slides A, B e C"
// ---------------------------------------------------------------------------------------------

describe('W19 REG3-04 — "visitou os slides" sem o slide repetido depois de excluir um', () => {
  const COND = 'visited("cap1.s2") and visited("cap1.s3") and visited("cap1.s4")';

  it('a cadeia SÓ de visited perde o repetido; outra expressão fica como está', () => {
    const map = new Map<SlideId, SlideId | null>([['cap1.s3', 'cap1.s4']]);
    expect(retargetSlideLiterals(COND, map)).toEqual({
      text: 'visited("cap1.s2") and visited("cap1.s4")',
      changed: 1,
      broken: 0,
    });
    // controle: "ou" e expressão mista não são o "visitou os slides" — só o literal muda
    expect(retargetSlideLiterals('visited("cap1.s3") or visited("cap1.s4")', map).text).toBe(
      'visited("cap1.s4") or visited("cap1.s4")',
    );
    expect(retargetSlideLiterals('visited("cap1.s3") and visited("cap1.s4") and Placar > 1', map).text).toBe(
      'visited("cap1.s4") and visited("cap1.s4") and Placar > 1',
    );
  });

  it('Excluir Slide (o roteiro do achado): o Se do Fim fica "visitou Primeira fala e Escolha"', () => {
    let doc = novela();
    const ifAction: Action = { do: 'if', cond: COND, then: [{ do: 'message', text: 'ok' } as Action] };
    doc = runCommand(doc, setSlideActions, { slide: 'cap1.s5', onEnter: [ifAction] }, cmdCtx('cap1.s5')).doc;
    const r = runCommand(doc, deleteSlides, { ids: ['cap1.s3'], references: 'retarget' }, cmdCtx('cap1.s3'));
    const cond = (raw(r.doc, 'cap1.s5').onEnter?.[0] as { cond: string }).cond;
    expect(cond).toBe('visited("cap1.s2") and visited("cap1.s4")');
  });
});

// ---------------------------------------------------------------------------------------------
// PPTX-07 — o rádio numa lista com a macro "Ignorada pelo jogo"
// ---------------------------------------------------------------------------------------------

describe('W19 PPTX-07 — a opção do rádio SUBSTITUI a lista que não é simples', () => {
  const MACRO: Action = { do: 'unsupported', macro: 'MacroDoBotao', reason: 'sem regra no perfil' } as Action;

  it('"Hiperlink para:" numa lista só com a macro: vira o Próximo slide e a macro sai (dita)', () => {
    const r = actionsPane.replaceWithOption?.([MACRO], { do: 'next' });
    expect(r).toEqual({ list: [{ do: 'next' }], dropped: [MACRO] });
    // "Nenhuma": a lista vazia
    expect(actionsPane.replaceWithOption?.([MACRO], null)).toEqual({ list: [], dropped: [MACRO] });
  });

  it('o resto simples fica (Mudar variável + macro → Mudar variável + Hiperlink); a lista simples não perde nada', () => {
    const sv: Action = { do: 'setVar', name: 'money', op: 'add', value: '1' };
    expect(actionsPane.replaceWithOption?.([sv, MACRO], { do: 'next' })).toEqual({
      list: [sv, { do: 'next' }],
      dropped: [MACRO],
    });
    expect(actionsPane.replaceWithOption?.([sv, { do: 'prev' }], { do: 'next' })).toEqual({
      list: [sv, { do: 'next' }],
      dropped: [],
    });
    // várias ações de verdade (não simples): a lista inteira vira a opção, e todas saem ditas
    const many: Action[] = [{ do: 'message', text: 'a' } as Action, { do: 'message', text: 'b' } as Action];
    expect(actionsPane.replaceWithOption?.(many, { do: 'next' })).toEqual({ list: [{ do: 'next' }], dropped: many });
  });
});

// ---------------------------------------------------------------------------------------------
// PPTX-08 — "Ao clicar com o mouse"
// ---------------------------------------------------------------------------------------------

describe('W19 PPTX-08 — "Ao clicar com o mouse" (advance.onClick) liga e DESLIGA', () => {
  it('o comando do Avançar Slide grava e tira o onClick (antes nenhum controle tirava)', () => {
    const doc = produce(syntheticDoc(), (d) => {
      (d.slides['a.s2'] as Slide).advance = { onClick: true };
    });
    const off = runCommand(doc, setAdvance, { slides: ['a.s2'], onClick: false }, cmdCtx('a.s2'));
    expect(raw(off.doc, 'a.s2').advance).toEqual({ onClick: false });
    const on = runCommand(off.doc, setAdvance, { slides: ['a.s2'], onClick: true }, cmdCtx('a.s2'));
    expect(raw(on.doc, 'a.s2').advance).toEqual({ onClick: true });
    // o rótulo da entrada da história
    expect(typeof setAdvance.label === 'function' ? setAdvance.label({ onClick: false }) : '').toBe(
      'Ao Clicar com o Mouse',
    );
  });
});

// ---------------------------------------------------------------------------------------------
// REG3-03 — marcadores/numeração na vaga da fala
// ---------------------------------------------------------------------------------------------

describe('W19 REG3-03 — a vaga da FALA não aceita formatação de parágrafo (antes: aparecia e sumia ao sair)', () => {
  it('lineSlotRole: a vaga de fala e a de nome do layout; um objeto próprio não', () => {
    const doc = syntheticLines({ scenes: [{ lines: 3 }] });
    expect(slideView.lineSlotRole?.(doc, 'c.s2', 'layout:fala/2')).toBe('dialogue');
    expect(slideView.lineSlotRole?.(doc, 'c.s2', 'layout:fala/3')).toBe('speaker');
    expect(slideView.lineSlotRole?.(doc, 'c.s2', 'layout:fala/1')).toBeNull();
    expect(slideView.lineSlotRole?.(doc, 'c.s1', 'c.s1/1')).toBeNull();
  });

  it('com a fala em edição: o grupo Parágrafo desliga e o Marcadores (atalho/menu) avisa em vez de descartar', () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(syntheticLines({ scenes: [{ lines: 3 }] }), 'teste');
    store.getState().select({ slide: 'c.s2', slides: ['c.s2'], objects: ['layout:fala/2'] });
    const env = { store, source: null, assets: null };
    let applied = 0;
    const fake = {
      slide: 'c.s2',
      id: 'layout:fala/2',
      applyRunChange: () => undefined,
      applyParagraphChange: () => void applied++,
      formatState: () => ({}) as never,
      hasRange: () => true,
      selectAll: () => true,
      focus: () => undefined,
      close: () => undefined,
    };
    textActive.setActiveTextSession(store, fake);
    try {
      expect(textFormat.canFormatParagraph(env)).toBe(false);
      textFormat.applyParagraphChange(
        env,
        { set: { bullet: { type: 'autoNum', scheme: 'arabicPeriod' } }, listIndent: 'hang' },
        'Marcadores',
      );
      expect(applied).toBe(0);
      expect(store.getState().messages.at(-1)?.text).toMatch(/A fala não tem parágrafo próprio/);
      // controle: a mesma sessão numa caixa própria formata
      textActive.setActiveTextSession(store, { ...fake, id: 'c.s1/1', slide: 'c.s1' });
      expect(textFormat.canFormatParagraph(env)).toBe(true);
    } finally {
      textActive.setActiveTextSession(store, null);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// autor-01 / autor-08 — o Inventário com a lista que já existe; o nome do item legível
// ---------------------------------------------------------------------------------------------

describe('W19 autor-01 — Inventário com a lista criada antes em Jogo › Variáveis', () => {
  const IMGS = ['1111111111111111', '2222222222222222', '3333333333333333'];
  const base = produce(logicDoc({ tables: true }), (d) => {
    for (const id of IMGS)
      d.project.assets[id] = {
        kind: 'image',
        w: 64,
        h: 64,
        bytes: 100,
        file: `assets/${id}.png`,
        mime: 'image/png',
        hasAlpha: true,
        originalName: `item-${id.slice(0, 1)}.png`,
        origin: [{ file: 'sintetico.pptx' }],
      } as never;
    // a lista do jogo, criada ANTES do Inventário em Jogo › Variáveis (sem "Itens de")
    d.project.variables.push({ name: 'Mochila', type: 'list', initial: [], scope: 'series' });
  });

  function insert(doc: EditorDoc, slide: SlideId) {
    const d = componentDef('inventory')!;
    const ctx: ComponentContext = { doc, slide, stage: stageOf(doc), selected: [], root: null };
    const created = d.create(ctx) as inventory.InventoryValue;
    // Lista › "Mochila" — o que o campo Lista faz: a lista com "Itens de" traz a tabela dela; a sem, uma tabela NOVA (a
    // sugerida era a de "Itens", a outra lista do projeto)
    const mochila = doc.project.variables.find((v) => v.name === 'Mochila')!;
    const value: inventory.InventoryValue = {
      ...created,
      list: { name: 'Mochila', create: false },
      table: mochila.itemTable ?? (created.list.name === 'Mochila' ? created.table : inventory.freeTableId(doc)),
      items: ['Mapa', 'Chave', 'Lanterna'].map((name, i) => ({ key: '', name, image: IMGS[i] as AssetId })),
    };
    const args = componentApplyArgs(d, ctx, null, value, value) as ApplyStateComponentArgs;
    const r = runCommand(doc, applyStateComponent, args, cmdCtx());
    expect(savedProblems(r.doc)).toEqual([]);
    return { doc: r.doc, value };
  }

  it('a lista passa a ter "Itens de" = a tabela do Inventário (e a capacidade); "Dar item" oferece os 3', () => {
    const { doc, value } = insert(base, 'jogo.s2');
    const v = doc.project.variables.find((x) => x.name === 'Mochila');
    expect(v).toMatchObject({ itemTable: value.table, max: 8 });
    expect(itemChoices(doc, 'Mochila').items.map((i) => [i.key, i.label])).toEqual([
      ['mapa', 'Mapa'],
      ['chave', 'Chave'],
      ['lanterna', 'Lanterna'],
    ]);
    // um 2º Inventário da Mochila (o 2º capítulo do achado): a lista agora TEM a tabela — o formulário traz os itens
    // dela (antes abria vazio e criava outra tabela, com o mapa repetido)
    const table = doc.project.variables.find((x) => x.name === 'Mochila')!.itemTable as string;
    const tdef = doc.project.tables.find((t) => t.id === table);
    expect(inventory.itemsOfTable(tdef, doc.data[table]).map((i) => i.name)).toEqual(['Mapa', 'Chave', 'Lanterna']);
  });

  it('controle: a lista que já tem OUTRA tabela fica com a dela', () => {
    const other = produce(base, (d) => {
      d.project.variables.find((x) => x.name === 'Mochila')!.itemTable = 'itens';
    });
    const { doc } = insert(other, 'jogo.s2');
    expect(doc.project.variables.find((x) => x.name === 'Mochila')!.itemTable).toBe('itens');
  });
});

describe('W19 autor-08 — o nome do item do Inventário nasce legível no celular', () => {
  it('≥ 12 px no celular de referência (800 × 360 = 0,667 px/pt); antes 13 pt = 8,7 px', () => {
    const doc = logicDoc({ tables: true });
    const d = componentDef('inventory')!;
    const ctx: ComponentContext = { doc, slide: 'jogo.s2', stage: stageOf(doc), selected: [], root: null };
    const out = d.generate(ctx, d.create(ctx), null) as { root: { children?: readonly unknown[] } };
    const labels = (out.root.children ?? []).filter(
      (o) => (o as { kind?: string; control?: { type?: string } }).control?.type === 'label',
    ) as { control: { style: { size: number } } }[];
    expect(labels.length).toBe(8);
    const scale = Math.min(800 / stageOf(doc).w, 360 / stageOf(doc).h);
    for (const l of labels) expect(l.control.style.size * scale).toBeGreaterThanOrEqual(12);
  });
});

// ---------------------------------------------------------------------------------------------
// autor-02 — o fluxo entre capítulos
// ---------------------------------------------------------------------------------------------

describe('W19 autor-02 — o fim de um capítulo segue para o próximo; travar até terminar o anterior', () => {
  it('Novo Capítulo "ao terminar o anterior, seguir para este" + travar; a corrente não quebra ao inserir no meio', () => {
    let doc = novela();
    const r1 = runCommand(
      doc,
      addChapter,
      { title: 'A Travessia', linkPrevious: true, lockUntilPrevious: true },
      cmdCtx('cap1.s5'),
    );
    doc = r1.doc;
    const trav = doc.project.chapters.find((c) => c.title === 'A Travessia')!;
    // o Fim do capítulo 1 marca concluído e vai ao 1º slide de A Travessia (goto — não startChapter: sem returnTo)
    expect(raw(doc, 'cap1.s5').advance.tapActions).toEqual([
      { do: 'completeChapter' },
      { do: 'goto', slide: trav.start },
    ]);
    expect(trav.unlockWhen).toBe('completed("cap1")');
    // o 3º capítulo, depois de A Travessia
    doc = runCommand(doc, addChapter, { title: 'O Retorno', after: trav.id, linkPrevious: true }, cmdCtx()).doc;
    const ret = doc.project.chapters.find((c) => c.title === 'O Retorno')!;
    expect(raw(doc, trav.start).advance.tapActions).toEqual([
      { do: 'completeChapter' },
      { do: 'goto', slide: ret.start },
    ]);
    // um capítulo NO MEIO (depois do 1): cap1 → Interlúdio → A Travessia
    doc = runCommand(doc, addChapter, { title: 'Interlúdio', after: 'cap1', linkPrevious: true }, cmdCtx()).doc;
    const mid = doc.project.chapters.find((c) => c.title === 'Interlúdio')!;
    expect(doc.project.chapters.map((c) => c.title)).toEqual(['Capítulo 1', 'Interlúdio', 'A Travessia', 'O Retorno']);
    expect(raw(doc, 'cap1.s5').advance.tapActions).toEqual([
      { do: 'completeChapter' },
      { do: 'goto', slide: mid.start },
    ]);
    expect(raw(doc, mid.start).advance.tapActions).toEqual([
      { do: 'completeChapter' },
      { do: 'goto', slide: trav.start },
    ]);
    expect(savedProblems(doc)).toEqual([]);
  });

  it('Renomear Capítulo: "Voltar à tela de título" e "Seguir para o próximo"; travar/destravar', () => {
    let doc = novela();
    doc = runCommand(doc, addChapter, { title: 'A Travessia' }, cmdCtx()).doc;
    // sem o pedido, nada muda (o comportamento de antes)
    expect(raw(doc, 'cap1.s5').advance.tapActions).toEqual([{ do: 'next' }]);
    const trav = doc.project.chapters[1]!;
    doc = runCommand(doc, setChapter, { chapter: 'cap1', atEnd: 'next' }, cmdCtx()).doc;
    expect(raw(doc, 'cap1.s5').advance.tapActions).toEqual([
      { do: 'completeChapter' },
      { do: 'goto', slide: trav.start },
    ]);
    doc = runCommand(doc, setChapter, { chapter: 'cap1', atEnd: 'title' }, cmdCtx()).doc;
    expect(raw(doc, 'cap1.s5').advance.tapActions).toEqual([{ do: 'completeChapter' }, { do: 'next' }]);
    doc = runCommand(doc, setChapter, { chapter: trav.id, locked: true }, cmdCtx()).doc;
    expect(doc.project.chapters[1]!.unlockWhen).toBe('completed("cap1")');
    doc = runCommand(doc, setChapter, { chapter: trav.id, locked: false }, cmdCtx()).doc;
    expect(doc.project.chapters[1]!.unlockWhen).toBeUndefined();
    // o último capítulo não tem próximo
    expect(() => runCommand(doc, setChapter, { chapter: trav.id, atEnd: 'next' }, cmdCtx())).toThrow(/último capítulo/);
  });

  it('o fim que NÃO avança pelo toque: a explicação (botão com Hiperlink) em vez de mudar o jogo', () => {
    let doc = novela();
    doc = produce(doc, (d) => {
      (d.slides['cap1.s5'] as Slide).advance = { onClick: false };
    });
    doc = runCommand(doc, addChapter, { title: 'A Travessia' }, cmdCtx()).doc;
    expect(() => runCommand(doc, setChapter, { chapter: 'cap1', atEnd: 'next' }, cmdCtx())).toThrow(
      /não avança pelo toque.*Hiperlink/,
    );
  });
});

// ---------------------------------------------------------------------------------------------
// autor-06 — a frase do Substituir Tudo
// ---------------------------------------------------------------------------------------------

describe('W19 autor-06 — Substituir Tudo nas falas: sem "Mudou também N slides vinculados"', () => {
  it('as falas trocadas na PRÓPRIA fala não são "vinculadas" (antes: a barra repetia todas)', () => {
    const doc = syntheticLines({ scenes: [{ lines: 6 }, { lines: 4 }] });
    const report = { replaced: 0, slides: 0 };
    const r = runCommand(doc, replaceText, { query: 'fala', replacement: 'linha', report }, cmdCtx('c.s1'));
    expect(report.slides).toBe(10);
    const reach = reachOf(doc, r.doc, r.patches, 'c.s1');
    expect(reach ? reachText(r.doc, reach) : null).toBeNull();
  });

  it('slideRanges separa os capítulos (cada um começa no 1)', () => {
    const doc = syntheticDoc();
    expect(slideRanges(doc, ['a.s4', 'a.s5', 'b.s1', 'b.s3'])).toBe('4–5 (Capítulo A) e 1 e 3 (Capítulo B)');
    // controle: um capítulo só = como antes
    expect(slideRanges(doc, ['a.s4', 'a.s5', 'a.s7'])).toBe('4–5 e 7');
  });
});

// ---------------------------------------------------------------------------------------------
// autor-07 — Localizar pelo título do capítulo
// ---------------------------------------------------------------------------------------------

describe('W19 autor-07 — Ctrl+L pelo TÍTULO do capítulo + número', () => {
  const project = produce(syntheticDoc().project, (p) => {
    p.chapters[0]!.title = 'A Travessia';
    p.chapters[1]!.title = 'O Retorno';
  });

  it('o título de várias palavras (com ou sem acento/maiúscula), um pedaço único e o ID', () => {
    expect(parseNumberQuery(project, 'A Travessia 3')).toEqual({ chapter: 'a', original: false, n: 3 });
    expect(parseNumberQuery(project, 'a travessia slide 3')).toEqual({ chapter: 'a', original: false, n: 3 });
    expect(parseNumberQuery(project, 'O Retorno #2')).toEqual({ chapter: 'b', original: true, n: 2 });
    expect(parseNumberQuery(project, 'travessia 1')).toEqual({ chapter: 'a', original: false, n: 1 });
    expect(parseNumberQuery(project, 'b 1')).toEqual({ chapter: 'b', original: false, n: 1 });
    expect(parseNumberQuery(project, 'O Retorno original 2')).toEqual({ chapter: 'b', original: true, n: 2 });
  });

  it('controles: número sozinho, "slide 12" e texto comum continuam como antes', () => {
    expect(parseNumberQuery(project, '12')).toEqual({ original: false, n: 12 });
    expect(parseNumberQuery(project, 'slide 12')).toEqual({ original: false, n: 12 });
    expect(parseNumberQuery(project, '#7')).toEqual({ original: true, n: 7 });
    expect(parseNumberQuery(project, 'volte em 5')).toBeNull();
    expect(parseNumberQuery(project, 'olá mundo')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// autor-09 — a variável sugerida vale no capítulo
// ---------------------------------------------------------------------------------------------

describe('W19 autor-09 — o Contador do HUD de outro capítulo não sugere a variável do Capítulo 1', () => {
  const doc = produce(syntheticDoc(), (d) => {
    d.project.variables = [
      { name: 'Coragem', type: 'number', initial: 0, scope: 'series' },
      { name: 'Placar', type: 'number', initial: 0, scope: 'chapter', chapter: 'a' },
      { name: 'Pistas', type: 'number', initial: 0, scope: 'chapter', chapter: 'b' },
    ];
  });

  it('no capítulo B: não "Placar" (só vale no A); no A: "Placar" (o nome preferido continua)', () => {
    expect(kit.suggestVariable(doc, ['number'], 'Placar', 'Placar', null, 'b.s1' as SlideId).name).not.toBe('Placar');
    expect(kit.suggestVariable(doc, ['number'], 'Placar', 'Placar', null, 'a.s2' as SlideId)).toEqual({
      name: 'Placar',
      create: false,
    });
  });

  it('o Contador novo num slide do capítulo B', () => {
    const d = componentDef('counter')!;
    const v = d.create({ doc, slide: 'b.s1', stage: stageOf(doc), selected: [] as ObjectId[], root: null }) as {
      variable: { name: string };
    };
    expect(['Coragem', 'Pistas']).toContain(v.variable.name);
  });
});

// ---------------------------------------------------------------------------------------------
// autor-10 — cores dos personagens
// ---------------------------------------------------------------------------------------------

describe('W19 autor-10 — personagens novos não repetem a cor (17 personagens = 17 cores)', () => {
  it('Modo Roteiro com 15 nomes novos (Ana e Beto já existem): 17 cores diferentes', async () => {
    const names = Array.from({ length: 15 }, (_, i) => `Pessoa${String.fromCharCode(65 + i)}`);
    const p = parseScript({ text: names.map((n) => `${n}: oi`).join('\n'), names: ['Ana', 'Beto'] });
    const chars = [
      { id: 'ana', name: 'Ana', color: '#D2486C' },
      { id: 'beto', name: 'Beto', color: '#2F78BE' },
    ];
    const { CHARACTER_PALETTE } = await import('../src/speech/palette.ts').catch(() => ({ CHARACTER_PALETTE: [] }));
    const made = plan.planPaste(p, chars, new Map(), { palette: CHARACTER_PALETTE as string[] });
    const colors = [...chars.map((c) => c.color), ...made.create.map((c) => c.color)];
    expect(colors).toHaveLength(17);
    expect(new Set(colors.map((c) => c?.toUpperCase())).size).toBe(17);
  });
});
