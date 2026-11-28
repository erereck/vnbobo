// @vitest-environment node
/**
 * E11 — CATÁLOGO das ações (`src/actions/catalog.ts`), teste GERADO a partir dele: para CADA ação do
 * formato (as 42 — o `satisfies` obriga em tempo de compilação), criar com os padrões grava JSON
 * VÁLIDO (validador + integridade no projeto, pelo comando da lista do slide), editar CADA campo com
 * um valor do tipo dele continua válido, a frase é legível e a ida e volta do editor de lista
 * (`splitAction`/`joinAction`) devolve a mesma ação. Mais o construtor de condições.
 */
import type { Action, SlideId } from '@vnbobo/format';
import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import {
  ACTION_CATALOG,
  actionPhrase,
  actionProblems,
  actionUi,
  catalogByCategory,
  fieldTextProblem,
  joinAction,
  splitAction,
  withField,
  type CatalogContext,
  type FieldDef,
} from '../src/actions/catalog.ts';
import { conditionText, exprProblem, parseCondition } from '../src/actions/condition.ts';
import { catalogContext, phraseContext } from '../src/actions/context.ts';
import { runCommand } from '../src/doc/command.ts';
import { setSlideActions } from '../src/doc/commands/actions.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { docProblems, syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

/** O sintético com tudo o que as ações pedem: lista, texto, minigame. */
function richDoc(): EditorDoc {
  return produce(syntheticDoc(), (d) => {
    d.project.variables.push(
      { name: 'mochila', type: 'list', initial: [], scope: 'series' },
      { name: 'nome', type: 'string', initial: '', scope: 'series' },
    );
    d.project.modules = [{ id: 'battle', entry: 'builtin:battle', title: 'Batalha' }];
  });
}

/** Um valor DIFERENTE do padrão, do tipo do campo (o que a interface gravaria). */
function sample(f: FieldDef, c: CatalogContext): unknown {
  const other = (c.defaultSlide === 'a.s4' ? 'a.s5' : 'a.s4') as SlideId;
  switch (f.kind) {
    case 'slide':
      return other;
    case 'slides':
      return [other, 'a.s6'];
    case 'weights':
      return [1, 3];
    case 'object':
      return { identity: 'a:Ana' };
    case 'objects':
      return ['a.s1/30', { identity: 'a:Ana' }];
    case 'media':
      return 'a.s1/13';
    case 'variable':
      return 'nome';
    case 'listVariable':
      return 'mochila';
    case 'expr':
      return 'money * 2 + 1';
    case 'template':
      return 'Você tem {money} moedas.';
    case 'text':
      return f.key === 'fn' ? 'abrir' : 'Texto novo';
    case 'url':
      return 'https://exemplo.org';
    case 'int':
      return 5;
    case 'number':
      return 2.5;
    case 'ms':
      return 1500;
    case 'fraction':
      return 0.5;
    case 'boolean':
      return true;
    case 'enum':
      return f.options?.at(-1)?.value;
    case 'track':
      return null;
    case 'asset':
      return f.assetKind === 'audio' ? 'c3c3c3c3c3c3c3c3' : 'b2b2b2b2b2b2b2b2';
    case 'chapter':
      return 'b';
    case 'module':
      return 'battle';
    case 'slot':
      return '2';
    case 'loadSlot':
      return 'quick';
    case 'json':
      return { dificuldade: 2 };
    case 'jsonArray':
      return [1, 'dois'];
    case 'item':
      return '"Queijo"';
    case 'macroFn':
      return 'abrir';
    case 'args':
      return [1, 'dois', true];
    case 'actions':
      return [{ do: 'setVar', name: 'money', op: 'add', value: '1' }];
    case 'outcomes':
      return { fugiu: [{ do: 'goto', slide: 'a.s1' }] };
  }
}

/** A ação vale no PROJETO: gravada no Ao Entrar do slide pelo comando (validador + integridade). */
function problemsInDoc(doc: EditorDoc, a: Action): string[] {
  const r = runCommand(
    doc,
    setSlideActions,
    { slide: 'a.s2', onEnter: [a] },
    {
      selection: EMPTY_SELECTION,
      newUlid: seqUlid(),
      now: 0,
    },
  );
  return docProblems(r.doc);
}

const KINDS = Object.keys(ACTION_CATALOG) as Action['do'][];

describe('catálogo: toda ação do formato', () => {
  const doc = richDoc();
  const ctx = catalogContext(doc, 'a.s1');
  const phrases = phraseContext(doc, 'a.s1');

  it('são as 42 ações do formato, em categorias; scripts só com a guia Desenvolvedor', () => {
    expect(KINDS).toHaveLength(42);
    const all = catalogByCategory(true).flatMap((g) => g.items.map((i) => i.kind));
    expect(new Set(all)).toEqual(new Set(KINDS));
    const user = catalogByCategory(false).flatMap((g) => g.items.map((i) => i.kind));
    expect(user).not.toContain('runScript');
    expect(user).not.toContain('unsupported');
    expect(user).toHaveLength(40);
  });

  for (const kind of KINDS) {
    it(`${kind}: cria válido, cada campo editável continua válido, frase e ida e volta`, () => {
      const ui = actionUi(kind);
      expect(ui.unavailable(ctx)).toBeNull();
      const created = ui.create(ctx) as Action;
      expect(created.do).toBe(kind);
      expect(actionProblems(created)).toEqual([]);
      expect(problemsInDoc(doc, created)).toEqual([]);
      // os campos cobrem tudo o que a ação nova tem
      expect(splitAction(created).extra).toEqual({});
      expect(joinAction(splitAction(created))).toEqual(created);
      const phrase = actionPhrase(created, phrases);
      expect(phrase.length).toBeGreaterThan(3);
      expect(phrase).not.toMatch(/undefined|\[object/);
      // um campo depois do outro, como na interface (os pesos acompanham os slides do sorteio)
      let edited = created;
      for (const f of ui.fields) {
        edited = withField(edited, f.key, sample(f, ctx));
        expect({ field: f.key, problems: actionProblems(edited) }).toEqual({ field: f.key, problems: [] });
        expect({ field: f.key, problems: problemsInDoc(doc, edited) }).toEqual({ field: f.key, problems: [] });
        expect(joinAction(splitAction(edited))).toEqual(edited);
        expect(actionPhrase(edited, phrases)).not.toMatch(/undefined|\[object/);
        if (f.optional) {
          const without = withField(edited, f.key, undefined);
          expect(f.key in without).toBe(false);
        }
      }
      // "Quando…"
      const when = { ...created, when: 'money >= 3' } as Action;
      expect(actionProblems(when)).toEqual([]);
      expect(actionPhrase(when, phrases)).toMatch(/^Quando money >= 3: /);
    });
  }

  it('indisponível sem o que a ação precisa (variável, lista, objeto, mídia, minigame)', () => {
    const empty = catalogContext(
      produce(syntheticDoc(), (d) => {
        d.project.variables = [];
        d.project.modules = [];
      }),
      'a.s10',
    );
    expect(actionUi('setVar').unavailable(empty)).toMatch(/Variáveis/);
    expect(actionUi('giveItem').unavailable(empty)).toMatch(/lista/);
    expect(actionUi('show').unavailable(empty)).toMatch(/objetos/);
    expect(actionUi('media').unavailable(empty)).toMatch(/Áudio/);
    expect(actionUi('startModule').unavailable(empty)).toMatch(/minigames/);
    expect(actionUi('goto').unavailable(empty)).toBeNull();
  });

  it('frases com NOME do slide, objeto e faixa ("Ir para: Hub (slide 5)", "Somar 1 em money")', () => {
    expect(actionPhrase({ do: 'goto', slide: 'a.s5' }, phrases)).toBe('Ir para: Hub (slide 5)');
    expect(actionPhrase({ do: 'setVar', name: 'money', op: 'add', value: '1' }, phrases)).toBe('Somar 1 em money');
    expect(actionPhrase({ do: 'setVar', name: 'money', op: 'add', value: '-2' }, phrases)).toBe('Subtrair 2 de money');
    expect(actionPhrase({ do: 'show', targets: [{ identity: 'a:Ana' }] }, phrases)).toBe(
      'Mostrar "Ana" em todos os slides',
    );
    expect(actionPhrase({ do: 'hide', targets: ['a.s5/2'] }, phrases)).toBe('Ocultar "2" (no slide 5)');
    expect(actionPhrase({ do: 'music', track: 'tema' }, phrases)).toBe('Música: "tema"');
    expect(actionPhrase({ do: 'giveItem', list: 'mochila', item: '"Queijo"' }, phrases)).toBe(
      'Dar item: Queijo (mochila)',
    );
    expect(actionPhrase({ do: 'wait', ms: 1500 }, phrases)).toBe('Esperar 1,5 s');
  });

  it('erros dos campos digitados ficam vermelhos antes de gravar', () => {
    expect(fieldTextProblem('expr', 'money >')).toMatch(/inválida/);
    expect(fieldTextProblem('expr', 'foo(1)')).toMatch(/desconhecida/);
    expect(fieldTextProblem('expr', 'money + 1')).toBeNull();
    expect(fieldTextProblem('template', 'Olá {nome')).toMatch(/fechamento/);
    expect(fieldTextProblem('template', 'Olá {nome}')).toBeNull();
    expect(fieldTextProblem('url', 'www.x.com')).toMatch(/https/);
    expect(actionProblems({ do: 'setImage', target: 'a.s1/30' } as Action)).toEqual([
      'setImage precisa de exatamente um: asset ou assetExpr',
    ]);
    // alternativos: pôr a expressão tira o arquivo
    const img = withField({ do: 'setImage', target: 'a.s1/30', asset: 'a1a1a1a1a1a1a1a1' }, 'assetExpr', '"x"');
    expect(img).toEqual({ do: 'setImage', target: 'a.s1/30', assetExpr: '"x"' });
  });
});

describe('construtor de condições ("Quando…", "Se…")', () => {
  const vars = richDoc().project.variables;
  it('variável · operador · valor, visitou, tem o item → texto; e de volta', () => {
    expect(conditionText({ kind: 'compare', variable: 'money', op: '>=', value: '3' }, vars)).toBe('money >= 3');
    expect(conditionText({ kind: 'compare', variable: 'nome', op: '==', value: 'Ana' }, vars)).toBe('nome == "Ana"');
    expect(conditionText({ kind: 'visited', slide: 'a.s5' }, vars)).toBe('visited("a.s5")');
    expect(conditionText({ kind: 'has', list: 'mochila', item: 'Queijo' }, vars)).toBe('has(mochila, "Queijo")');
    expect(parseCondition('money >= 3', vars)).toEqual({ kind: 'compare', variable: 'money', op: '>=', value: '3' });
    expect(parseCondition('money < -2', vars)).toEqual({ kind: 'compare', variable: 'money', op: '<', value: '-2' });
    expect(parseCondition('nome == "Ana"', vars)).toEqual({
      kind: 'compare',
      variable: 'nome',
      op: '==',
      value: 'Ana',
    });
    expect(parseCondition('visited("a.s5")', vars)).toEqual({ kind: 'visited', slide: 'a.s5' });
    expect(parseCondition('has(mochila, "Queijo")', vars)).toEqual({ kind: 'has', list: 'mochila', item: 'Queijo' });
    expect(parseCondition('money > 1 && nome != ""', vars)).toEqual({ kind: 'free', text: 'money > 1 && nome != ""' });
  });

  it('validação: sintaxe, função e variável não declarada', () => {
    expect(exprProblem('money >= 3', vars)).toBeNull();
    expect(exprProblem('placar >= 3', vars)).toMatch(/não declarada: placar/);
    expect(exprProblem('money >=', vars)).toMatch(/inválida/);
    expect(exprProblem('', vars)).toMatch(/Escreva/);
    expect(exprProblem('visited("a.s1") && rand(1, 6) > pi', vars)).toBeNull();
  });
});
