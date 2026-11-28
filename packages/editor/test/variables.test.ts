// @vitest-environment node
/**
 * E11 — VARIÁVEIS v1 (`doc/commands/variables.ts`): criar (nomes válidos, tipos, escopo), editar,
 * RENOMEAR (o nome antigo em `aliases` + TODOS os usos trocados no mesmo comando: ações, condições,
 * expressões, modelos `{…}`, rótulos, campos de texto, links de trecho, resultados) e excluir só sem
 * uso (a recusa lista os usos). Cada comando: válido + integridade; desfazer devolve igual.
 */
import type { Action, ControlObject, ShapeObject } from '@vnbobo/format';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  addVariable,
  deleteVariable,
  exprUses,
  renameInExpr,
  renameInTemplate,
  renameVariable,
  templateUses,
  updateVariable,
  variableNameProblem,
  variableUses,
} from '../src/doc/commands/variables.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { readObject, viewSlide } from '../src/doc/slide-view.ts';
import { docProblems, syntheticDoc } from './doc-fixture.ts';
import { fixtureDoc, seqUlid } from './support.ts';

const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) {
  const r = runCommand(doc, cmd, args, ctx());
  expect(docProblems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

const refuse = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A): string => {
  try {
    runCommand(doc, cmd, args, ctx());
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('não recusou');
};

describe('expressões e modelos', () => {
  it('troca só o IDENTIFICADOR (não texto entre aspas, não função, não parte de outro nome)', () => {
    expect(renameInExpr('money >= 200 && has(cards, "money")', 'money', 'dinheiro')).toBe(
      'dinheiro >= 200 && has(cards, "money")',
    );
    expect(renameInExpr('moneyBag + money*2 - #money', 'money', 'm')).toBe('moneyBag + m*2 - #m');
    expect(renameInExpr('max(1, 2)', 'max', 'y')).toBe('max(1, 2)');
    expect(renameInExpr('a + "b', 'a', 'b')).toBe('a + "b'); // não tokeniza: fica
    expect(exprUses('visited("money")', 'money')).toBe(false);
    expect(exprUses('-money', 'money')).toBe(true);
    expect(renameInTemplate('{money} C — {{money}} {cards}', 'money', 'd')).toBe('{d} C — {{money}} {cards}');
    expect(templateUses('Olá {nome}!', 'nome')).toBe(true);
    expect(templateUses('Olá nome!', 'nome')).toBe(false);
  });

  it('nomes: válido, reservado, repetido, alias de outra', () => {
    const p = fixtureDoc().project;
    expect(variableNameProblem(p, 'Placar')).toBeNull();
    expect(variableNameProblem(p, '')).toMatch(/nome/);
    expect(variableNameProblem(p, 'meu placar')).toMatch(/sem espaço/);
    expect(variableNameProblem(p, '1x')).toMatch(/não comece/);
    expect(variableNameProblem(p, 'max')).toMatch(/palavra/);
    expect(variableNameProblem(p, 'visited')).toMatch(/palavra/);
    expect(variableNameProblem(p, 'money')).toMatch(/Já existe/);
    expect(variableNameProblem(p, 'money', 'money')).toBeNull();
  });
});

describe('Jogo › Variáveis', () => {
  it('criar número/texto/sim-não/lista, série/capítulo; tipo × valor; capítulo obrigatório', () => {
    let doc = fixtureDoc();
    doc = run(doc, addVariable, { name: 'Placar', type: 'number' }).doc;
    doc = run(doc, addVariable, { name: 'nome', type: 'string', initial: 'Ana' }).doc;
    doc = run(doc, addVariable, { name: 'temChave', type: 'boolean', scope: 'chapter', chapter: 'demo' }).doc;
    doc = run(doc, addVariable, { name: 'mochila', type: 'list', max: 8 }).doc;
    expect(doc.project.variables.slice(-4)).toEqual([
      { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
      { name: 'nome', type: 'string', initial: 'Ana', scope: 'series' },
      { name: 'temChave', type: 'boolean', initial: false, scope: 'chapter', chapter: 'demo' },
      { name: 'mochila', type: 'list', initial: [], scope: 'series', max: 8 },
    ]);
    expect(refuse(doc, addVariable, { name: 'x', type: 'number', initial: 'a' })).toMatch(/não combina/);
    expect(refuse(doc, addVariable, { name: 'y', type: 'number', scope: 'chapter' })).toMatch(/capítulo/);
    expect(refuse(doc, addVariable, { name: 'z', type: 'number', max: 3 })).toMatch(/Só listas/);
    expect(refuse(doc, addVariable, { name: 'Placar', type: 'number' })).toMatch(/Já existe/);
  });

  it('editar: valor inicial, tipo (valor volta ao padrão do tipo), escopo, descrição', () => {
    const doc = fixtureDoc();
    const r = run(doc, updateVariable, { name: 'money', initial: 10, description: 'Dinheiro' }).doc;
    expect(r.project.variables[0]).toMatchObject({ name: 'money', initial: 10, description: 'Dinheiro' });
    const t = run(doc, updateVariable, { name: 'money', type: 'string' }).doc;
    expect(t.project.variables[0]).toMatchObject({ type: 'string', initial: '' });
    const sc = run(doc, updateVariable, { name: 'money', scope: 'chapter', chapter: 'demo' }).doc;
    expect(sc.project.variables[0]).toMatchObject({ scope: 'chapter', chapter: 'demo' });
    expect(runCommand(doc, updateVariable, { name: 'money', initial: 50 }, ctx()).patches).toHaveLength(0);
  });

  it('RENOMEAR: alias + todos os usos (ações, condições, modelos, rótulo, campo, link de trecho, resultados)', () => {
    // o sintético + usos espalhados por todos os lugares
    const base = produce(syntheticDoc(), (d) => {
      const s = d.slides['a.s2']!;
      s.onExit = [{ do: 'if', cond: 'money > 3', then: [{ do: 'message', text: 'Você tem {money}.' }] }];
      s.challenge = {
        title: 'Luta',
        onWin: [{ do: 'setVar', name: 'money', op: 'add', value: 'money * 2' }],
        onLose: [],
        outcomes: { fugiu: [{ do: 'setPos', target: 'a.s2/2', x: 'money', when: 'money < 0' }] },
      };
      const shape = s.objects[0] as ShapeObject;
      shape.visibleWhen = 'money >= 1';
      shape.text = {
        insets: { l: 0, t: 0, r: 0, b: 0 },
        anchor: 't',
        wrap: true,
        autofit: 'none',
        paragraphs: [
          {
            runs: [
              {
                text: 'Pagar',
                font: 'Arial',
                size: 12,
                color: '#000000',
                link: { click: [{ do: 'setVar', name: 'money', op: 'add', value: '-1' }] },
              },
            ],
          },
        ],
      };
      d.slides['b.s3']!.objects = [
        {
          id: 'b.s3/2',
          name: 'Campo',
          kind: 'control',
          x: 0,
          y: 0,
          w: 100,
          h: 30,
          control: { type: 'textInput', variable: 'money', onSubmit: [{ do: 'giveItem', list: 'money', item: '"x"' }] },
        } as ControlObject,
      ];
    });
    expect(docProblems(base)).toEqual([]);
    const uses = variableUses(base, 'money');
    expect(uses.map((u) => `${u.slide} ${u.where}${u.objectId ? ` ${u.objectId}` : ''}`).sort()).toEqual(
      [
        'a.s1 slide.onEnter',
        'a.s1 control.label a.s1/15',
        'a.s2 slide.onExit',
        'a.s2 challenge.onWin',
        'a.s2 challenge.outcomes.fugiu',
        'a.s2 object.visibleWhen a.s2/2',
        'a.s2 run.link a.s2/2',
        'b.s3 control.textInput b.s3/2',
      ].sort(),
    );
    const r = run(base, renameVariable, { from: 'money', to: 'dinheiro' });
    const doc = r.doc;
    expect(doc.project.variables[0]).toMatchObject({ name: 'dinheiro', aliases: ['money'] });
    expect(variableUses(doc, 'money')).toEqual([]);
    expect(variableUses(doc, 'dinheiro')).toHaveLength(uses.length);
    const s2 = viewSlide(doc, 'a.s2')!;
    expect(s2.onExit).toEqual([
      { do: 'if', cond: 'dinheiro > 3', then: [{ do: 'message', text: 'Você tem {dinheiro}.' }] },
    ]);
    expect(s2.challenge?.onWin).toEqual([{ do: 'setVar', name: 'dinheiro', op: 'add', value: 'dinheiro * 2' }]);
    expect(s2.challenge?.outcomes?.['fugiu']).toEqual([
      { do: 'setPos', target: 'a.s2/2', x: 'dinheiro', when: 'dinheiro < 0' },
    ]);
    const shape = readObject(doc, 'a.s2', 'a.s2/2') as unknown as ShapeObject;
    expect(shape.visibleWhen).toBe('dinheiro >= 1');
    expect(shape.on?.click).toEqual([{ do: 'next' }]); // sem uso: igual
    expect(shape.text!.paragraphs[0]!.runs[0]!.link!.click).toEqual([
      { do: 'setVar', name: 'dinheiro', op: 'add', value: '-1' },
    ]);
    expect((readObject(doc, 'a.s1', 'a.s1/15') as unknown as ControlObject).control).toEqual({
      type: 'label',
      text: '{dinheiro} C',
    });
    expect((readObject(doc, 'b.s3', 'b.s3/2') as unknown as ControlObject).control).toMatchObject({
      variable: 'dinheiro',
      onSubmit: [{ do: 'giveItem', list: 'dinheiro', item: '"x"' }],
    });
    // renomear de volta: o alias antigo pode voltar a ser o nome (e o novo vira alias)
    const back = run(doc, renameVariable, { from: 'dinheiro', to: 'money' }).doc;
    expect(back.project.variables[0]).toMatchObject({ name: 'money', aliases: ['dinheiro'] });
    expect((viewSlide(back, 'a.s2')!.onExit as Action[])[0]).toMatchObject({ cond: 'money > 3' });
    // outro nome que é alias de outra variável é recusado
    const two = run(doc, addVariable, { name: 'outra', type: 'number' }).doc;
    expect(refuse(two, renameVariable, { from: 'outra', to: 'money' })).toMatch(/nome antigo/);
  });

  it('EXCLUIR só sem uso; a recusa diz quantos lugares', () => {
    const doc = syntheticDoc();
    expect(refuse(doc, deleteVariable, { name: 'money' })).toMatch(/usada em 2 lugares \(1 slide\)/);
    const added = run(doc, addVariable, { name: 'livre', type: 'boolean' }).doc;
    const del = run(added, deleteVariable, { name: 'livre' }).doc;
    expect(del.project.variables.map((v) => v.name)).toEqual(['money']);
    expect(refuse(doc, deleteVariable, { name: 'nada' })).toMatch(/não existe/);
  });

  it('correções de saves antigos (`saveFixups`): renomear troca o nome NELAS; excluir usada só ali é recusado', () => {
    // o `restoreSave` lê os aliases ANTES das correções: a correção precisa do nome NOVO
    const base = produce(syntheticDoc(), (d) => {
      d.project.contentVersion = 2;
      d.project.variables.push({ name: 'sobra', type: 'number', initial: 0, scope: 'series' });
      d.project.saveFixups = [
        { before: 2, description: 'balanceamento', ops: [{ op: 'setVar', variable: 'money', value: 5 }] },
        { before: 2, ops: [{ op: 'renameValue', variable: 'sobra', from: 1, to: 2 }] },
      ];
    });
    expect(docProblems(base)).toEqual([]);
    const renamed = run(base, renameVariable, { from: 'money', to: 'dinheiro' }).doc;
    expect(renamed.project.saveFixups![0]!.ops).toEqual([{ op: 'setVar', variable: 'dinheiro', value: 5 }]);
    expect(renamed.project.saveFixups![1]).toBe(base.project.saveFixups![1]); // a outra fica (mesma referência)
    expect(renamed.project.variables[0]).toMatchObject({ name: 'dinheiro', aliases: ['money'] });
    // `sobra` só é usada na correção: conta como uso, "Excluir" recusa e diz onde
    expect(variableUses(base, 'sobra')).toEqual([{ slide: null, where: 'project.saveFixups' }]);
    expect(refuse(base, deleteVariable, { name: 'sobra' })).toMatch(/usada em 1 lugar \(a correção de saves antigos\)/);
    expect(refuse(base, deleteVariable, { name: 'money' })).toMatch(
      /usada em 3 lugares \(1 slide e a correção de saves antigos\)/,
    );
    // renomear a variável da correção de lista também
    const r2 = run(base, renameVariable, { from: 'sobra', to: 'resto' }).doc;
    expect(r2.project.saveFixups![1]!.ops[0]).toMatchObject({ variable: 'resto' });
  });
});
