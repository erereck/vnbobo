// @vitest-environment node
/**
 * L11 — a VARIÁVEL PADRÃO com duas ou mais variáveis (achado do verificador da L11: o amigo criava [Vida, Placar], punha
 * o Contador `{Placar}` no HUD e o "☑ Mudar variável:" do aro somava em VIDA; o "Se… senão" nascia com "Vida >= 1"; o
 * HUD de exemplo do "Novela visual" fazia o mesmo com "Pontos" no E14-from-scratch). Agora (`actions/default-variable.ts`):
 * a mais RECENTE na história de desfazer (criada, ligada a um componente, escolhida), senão a que o HUD mostra, senão a
 * por último — no "Mudar variável", no "Se… senão" e no "Quando…", no "Dar item", no Contador sem "Placar".
 */
import type { Project, SectionFile } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { actionUi } from '../src/actions/catalog.ts';
import { catalogContext } from '../src/actions/context.ts';
import { hudVariables, inventoryLists, preferredVariable, recentVariables } from '../src/actions/default-variable.ts';
import { componentApplyArgs, componentContext } from '../src/components/form/component.overlay.tsx';
import { suggestVariable } from '../src/components/form/kit.ts';
import { componentDef } from '../src/components/registry.ts';
import { applyComponent } from '../src/doc/commands/components.ts';
import { addVariable } from '../src/doc/commands/variables.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { defaultCondition } from '../src/logic/ConditionField.tsx';
import { defaultGiveItem, defaultSetVar } from '../src/panes/actions/ActionsPane.tsx';
import { fakeClock, fixtureProject, seqUlid } from './support.ts';

const SLIDE = 'demo.s257';

/** Store com a fixture mínima (que já tem `money`, número, usada em 4 lugares) — ou com o documento dado. */
function storeOf(doc?: EditorDoc): EditorStore {
  const store = createEditorStore({ now: fakeClock().now, newUlid: seqUlid() });
  if (doc) store.getState().open(doc, 'minimal');
  else {
    const { project, sections } = fixtureProject();
    store.getState().open(createDoc(project as Project, sections as SectionFile[]), 'minimal');
  }
  return store;
}

const doc = (s: EditorStore): EditorDoc => s.getState().doc as EditorDoc;
const hist = (s: EditorStore) => s.getState().history;

function newVar(s: EditorStore, name: string, type: 'number' | 'list' = 'number'): void {
  expect(s.getState().dispatch(addVariable, { name, type })).toBe(true);
}

/** Insere o Contador como o formulário faz (o valor que ele SUGERE) no slide; devolve a variável sugerida. */
function insertCounter(s: EditorStore): string {
  const d = componentDef('counter')!;
  const ctx = componentContext(doc(s), { type: 'counter', slide: SLIDE, root: null, selected: [] }, hist(s));
  const value = d.create(ctx) as { variable: { name: string; create: boolean } };
  const args = componentApplyArgs(d, ctx, null, value, value);
  expect(args).not.toBeNull();
  expect(s.getState().dispatch(d.command ?? applyComponent, args!)).toBe(true);
  return value.variable.name;
}

/** As 4 variáveis padrão que o amigo vê (Mudar variável, Se… senão pela lista, a condição, o "Mudar variável…" da lista). */
function defaultsOf(s: EditorStore) {
  const ctx = catalogContext(doc(s), SLIDE, hist(s));
  return {
    box: defaultSetVar(doc(s), hist(s))?.name,
    ifCond: (actionUi('if').create(ctx) as { cond: string }).cond,
    listSetVar: (actionUi('setVar').create(ctx) as { name: string }).name,
    when: defaultCondition(doc(s), SLIDE, 'compare', undefined, hist(s)),
  };
}

describe('a variável padrão com duas ou mais variáveis (L11)', () => {
  it('o amigo: cria Vida e depois Placar, o Contador do HUD fica com Placar → tudo nasce em Placar', () => {
    const s = storeOf();
    newVar(s, 'Vida');
    newVar(s, 'Placar');
    expect(insertCounter(s)).toBe('Placar');
    expect(defaultsOf(s)).toEqual({ box: 'Placar', ifCond: 'Placar >= 1', listSetVar: 'Placar', when: 'Placar >= 1' });
    expect(recentVariables(doc(s), hist(s))[0]).toBe('Placar');
  });

  it('a ordem ao contrário: Placar e depois Vida — o Contador (ligado a Placar por último) decide', () => {
    const s = storeOf();
    newVar(s, 'Placar');
    newVar(s, 'Vida');
    // só criadas: a mais recente é Vida (o que a pessoa acabou de fazer)
    expect(defaultSetVar(doc(s), hist(s))?.name).toBe('Vida');
    // o Contador procura "Placar" pelo nome; depois dele, o mais recente é Placar
    expect(insertCounter(s)).toBe('Placar');
    expect(defaultsOf(s)).toEqual({ box: 'Placar', ifCond: 'Placar >= 1', listSetVar: 'Placar', when: 'Placar >= 1' });
  });

  it('o HUD de exemplo ("Pontos" num Contador) e a pessoa cria Placar: Placar — a 1ª não ganha mais', () => {
    // o "modelo": Pontos com um Contador no HUD, aberto DEPOIS (história vazia)
    const a = storeOf();
    newVar(a, 'Pontos');
    expect(insertCounter(a)).toBe('Pontos');
    const s = storeOf(doc(a));
    expect(hist(s).past).toHaveLength(0);
    // reaberto e sem nada feito (o Contador aqui não está no HUD de um capítulo): a 1ª numérica, money
    expect(defaultSetVar(doc(s))?.name).toBe('money');
    newVar(s, 'Placar');
    expect(defaultsOf(s)).toEqual({ box: 'Placar', ifCond: 'Placar >= 1', listSetVar: 'Placar', when: 'Placar >= 1' });
  });

  it('o Contador sem "Placar" sugere a variável recente, não a 1ª; sem nenhuma numérica cria "Placar"', () => {
    const s = storeOf();
    newVar(s, 'Vida');
    newVar(s, 'Moedas');
    expect(
      suggestVariable(doc(s), ['number'], 'Placar', 'Placar', hist(s)),
      'a mais recente (Moedas), não money nem Vida',
    ).toEqual({ name: 'Moedas', create: false });
    // sem história e sem HUD: a 1ª numérica (money)
    expect(suggestVariable(doc(s), ['number'], 'Placar', 'Placar')).toEqual({ name: 'money', create: false });
    expect(suggestVariable(doc(s), ['string'], 'Nome', 'Nome', hist(s))).toEqual({ name: 'Nome', create: true });
  });

  it('desfazer a criação: a recente some e volta a anterior', () => {
    const s = storeOf();
    newVar(s, 'Vida');
    newVar(s, 'Placar');
    expect(defaultSetVar(doc(s), hist(s))?.name).toBe('Placar');
    s.getState().undo();
    expect(doc(s).project.variables.map((v) => v.name)).not.toContain('Placar');
    expect(defaultSetVar(doc(s), hist(s))?.name).toBe('Vida');
  });

  it('"Dar item" e "Tem o item…" com duas listas: a recente', () => {
    const s = storeOf();
    newVar(s, 'Itens', 'list');
    expect(defaultGiveItem(doc(s), hist(s))?.list).toBe('Itens');
    expect(defaultCondition(doc(s), SLIDE, 'has', undefined, hist(s))).toMatch(/^has\(Itens, /);
    // sem história e sem mochila: a 1ª lista (`cards`, da fixture)
    expect(defaultGiveItem(doc(s))?.list).toBe('cards');
  });

  it('um patch que regrava um pedaço grande só conta a citação NOVA (o que já citava Vida não puxa Vida)', () => {
    const s0 = storeOf();
    newVar(s0, 'Vida');
    newVar(s0, 'Placar');
    const d = doc(s0);
    const old = [{ id: 'a', kind: 'shape', visibleWhen: 'Vida > 0' }];
    const entry = (objects: unknown[]) => ({
      id: 99,
      label: 'teste',
      at: 0,
      selectionBefore: s0.getState().selection,
      selectionAfter: s0.getState().selection,
      patches: [{ op: 'replace' as const, path: ['slides', SLIDE, 'objects'], value: objects }],
      inverse: [{ op: 'replace' as const, path: ['slides', SLIDE, 'objects'], value: old }],
    });
    // a lista de objetos regravada (ex.: a ordem trocada) com o MESMO "Vida > 0": nada novo
    expect(recentVariables(d, { past: [entry([...old, { id: 'b', kind: 'shape' }])] })).toEqual([]);
    // um objeto novo com "Somar 1 em Placar": Placar
    const placar = { id: 'c', kind: 'shape', on: { click: [{ do: 'setVar', name: 'Placar', op: 'add', value: '1' }] } };
    expect(recentVariables(d, { past: [entry([...old, placar])] })).toEqual(['Placar']);
  });

  it('listas: a da MOCHILA (Inventário) vem antes de uma lista mais nova (as Compras de uma Loja)', () => {
    const { project, sections } = fixtureProject();
    const p = {
      ...(project as Project),
      variables: [
        ...(project as Project).variables,
        { name: 'Itens', type: 'list', initial: [], scope: 'series' },
      ] as Project['variables'],
    };
    const base = createDoc(p, sections as SectionFile[]);
    const slide = base.slides[SLIDE]!;
    const part = {
      id: `${SLIDE}/mochila`,
      name: 'Item 1',
      kind: 'shape',
      x: 0,
      y: 0,
      w: 80,
      h: 80,
      visibleWhen: 'has(Itens, "chave")',
      component: { type: 'inventory', version: 1, part: 'fixed-chave' },
    };
    const withBag: EditorDoc = {
      ...base,
      slides: { ...base.slides, [SLIDE]: { ...slide, objects: [...slide.objects, part] } as typeof slide },
    };
    const s1 = storeOf(withBag);
    newVar(s1, 'Compras', 'list');
    expect(inventoryLists(doc(s1))).toEqual(new Set(['Itens']));
    expect(defaultGiveItem(doc(s1), hist(s1))?.list).toBe('Itens');
    expect(defaultCondition(doc(s1), SLIDE, 'has', undefined, hist(s1))).toMatch(/^has\(Itens, /);
  });

  it('sem história: a que o HUD do capítulo MOSTRA (o Contador antes da Barra); sem HUD, a 1ª; uma só = ela', () => {
    const { project, sections } = fixtureProject();
    const p = { ...(project as Project), variables: [] as Project['variables'], modules: [] };
    const base = createDoc(p, sections as SectionFile[]);
    const two: EditorDoc = {
      ...base,
      project: {
        ...base.project,
        variables: [
          { name: 'Vida', type: 'number', initial: 0, scope: 'series' },
          { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
        ],
      },
    };
    expect(preferredVariable(two, ['number'])?.name).toBe('Vida');
    expect(preferredVariable(two, ['list'])).toBeUndefined();
    // o slide vira o HUD do capítulo, com a Barra de Vida e o Contador {Placar}
    const hudSlide = two.slides[SLIDE]!;
    const objects = [
      {
        id: `${SLIDE}/barra`,
        name: 'Barra',
        kind: 'control',
        x: 0,
        y: 0,
        w: 100,
        h: 20,
        control: { type: 'meter', value: 'Vida', max: '3' },
      },
      {
        id: `${SLIDE}/placar`,
        name: 'Valor',
        kind: 'control',
        x: 0,
        y: 30,
        w: 100,
        h: 20,
        control: { type: 'label', text: '{Placar} pts' },
      },
    ];
    const withHud: EditorDoc = {
      ...two,
      project: {
        ...two.project,
        chapters: two.project.chapters.map((c, i) => (i === 0 ? { ...c, hud: { slide: SLIDE } } : c)),
      },
      slides: {
        ...two.slides,
        [SLIDE]: { ...hudSlide, objects: [...hudSlide.objects, ...objects] } as typeof hudSlide,
      },
    };
    expect(hudVariables(withHud)).toEqual(['Placar', 'Vida']);
    expect(preferredVariable(withHud, ['number'])?.name).toBe('Placar');
    const one: EditorDoc = { ...two, project: { ...two.project, variables: [two.project.variables[0]!] } };
    expect(preferredVariable(one, ['number'])?.name).toBe('Vida');
  });
});
