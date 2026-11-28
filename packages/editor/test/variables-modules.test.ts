// @vitest-environment node
/**
 * F6 — L05 (correção final): as variáveis que os minigames da ENGINE leem/escrevem PELO NOME da configuração
 * (`data/module-vars.ts` — a vida máxima da batalha, o dinheiro e as cartas da loja/deck, o estado do labirinto),
 * inclusive pelo PADRÃO, contam como uso: aparecem nos Usos, o Excluir recusa e o Renomear escreve o nome novo na
 * configuração (a chave que valia pelo padrão passa a ser escrita). Projeto sintético (nada dos jogos).
 */
import type { Project } from '@vnbobo/format';
import { applyPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import { BATTLE_DEFAULTS } from '../../modules/src/battle/config.ts';
import { DECK_DEFAULTS } from '../../modules/src/deck/config.ts';
import { MAZE_DEFAULTS } from '../../modules/src/maze/config.ts';
import { SHOP_DEFAULTS } from '../../modules/src/shop/config.ts';
import { MODULE_VARS, moduleVarUses } from '../src/data/module-vars.ts';
import { runCommand, type DocCommand } from '../src/doc/command.ts';
import {
  deleteVariable,
  renameVariable,
  usesSummary,
  variableUseCounts,
  variableUses,
} from '../src/doc/commands/variables.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { usesText } from '../src/panes/variables/VariablesPane.tsx';
import { syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const ctx = () => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

function modulesDoc(): EditorDoc {
  const { project, sections } = syntheticProject();
  const p = project as Project;
  p.variables = [
    ...p.variables,
    { name: 'Vida', type: 'number', initial: 10, scope: 'series' },
    { name: 'Dinheiro', type: 'number', initial: 50, scope: 'series' },
    { name: 'cards', type: 'list', initial: [], scope: 'series' },
    { name: 'maze_keys', type: 'list', initial: [], scope: 'series' },
    { name: 'chaves2', type: 'list', initial: [], scope: 'series' },
  ];
  p.modules = [
    // a batalha sem config: vida e cartas pelo PADRÃO
    { id: 'batalha', entry: 'builtin:battle', title: 'Batalha de cartas' },
    // a loja com o dinheiro ESCRITO e as cartas pelo padrão
    { id: 'shop', entry: 'builtin:shop', title: 'Loja', config: { money: 'Dinheiro', table: 'loja' } },
    // o deck sem dinheiro escrito
    { id: 'deck', entry: 'builtin:deck', config: { list: 'cards', max: 7 } },
    // o labirinto com UMA subchave de vars escrita (as outras pelo padrão)
    { id: 'maze', entry: 'builtin:maze', config: { encounterChance: 0.5, vars: { used: 'usados' } } },
    // minigame de script: a engine não sabe o que ele lê
    { id: 'heli', entry: 'scripts/heli.ts', config: { money: 'Vida' } },
  ];
  return createDoc(p, sections);
}

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) {
  return runCommand(doc, cmd, args, ctx());
}

/** A mensagem da recusa (o comando lança `CommandError`). */
function refuse<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A): string {
  try {
    run(doc, cmd, args);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('o comando não recusou');
}

describe('variáveis lidas pelos minigames da engine (pela configuração)', () => {
  it('MODULE_VARS = as chaves e os PADRÕES das configurações do @vnbobo/modules', () => {
    const defaults: Record<string, unknown> = {
      battle: BATTLE_DEFAULTS,
      deck: DECK_DEFAULTS,
      shop: SHOP_DEFAULTS,
      maze: MAZE_DEFAULTS,
    };
    for (const [name, keys] of Object.entries(MODULE_VARS)) {
      for (const k of keys) {
        let v: unknown = defaults[name];
        for (const p of k.path) v = (v as Record<string, unknown>)[p];
        expect([name, k.path.join('.'), v]).toEqual([name, k.path.join('.'), k.default]);
      }
    }
    // as chaves de variável conhecidas de cada configuração estão todas na lista
    expect(Object.keys(MAZE_DEFAULTS.vars).sort()).toEqual(MODULE_VARS['maze']!.map((k) => k.path[1]).sort());
    expect(MODULE_VARS['battle']!.map((k) => k.path[0]).sort()).toEqual(
      Object.keys(BATTLE_DEFAULTS)
        .filter((k) => k.endsWith('Var'))
        .sort(),
    );
  });

  it('contam como uso — inclusive pelo padrão — e aparecem nos Usos com o nome do minigame', () => {
    const doc = modulesDoc();
    const counts = variableUseCounts(doc);
    expect(counts.get('Vida')).toBe(1); // batalha (padrão); o "money: Vida" do script NÃO conta
    expect(counts.get('Dinheiro')).toBe(2); // loja (escrito) + deck (padrão)
    expect(counts.get('cards')).toBe(3); // batalha (padrão) + loja (padrão) + deck (escrito)
    expect(counts.get('maze_keys')).toBe(1); // labirinto (padrão da subchave)
    expect(counts.get('chaves2')).toBe(0);
    expect(variableUses(doc, 'Vida')).toEqual([
      {
        slide: null,
        where: 'module.config',
        module: 'batalha',
        moduleTitle: 'Batalha de cartas',
        configKey: 'maxHpVar',
        label: 'vida máxima',
        explicit: false,
      },
    ]);
    expect(variableUses(doc, 'Dinheiro').map((u) => usesText(doc, u))).toEqual([
      'Minigame Loja: dinheiro',
      'Minigame deck: dinheiro (pelo padrão)',
    ]);
    expect(moduleVarUses(doc.project).filter((u) => u.variable === 'usados')).toHaveLength(1);
  });

  it('EXCLUIR recusa a variável que um minigame lê (inclusive só pelo padrão); a sem uso sai', () => {
    const doc = modulesDoc();
    expect(refuse(doc, deleteVariable, { name: 'Vida' })).toMatch(
      /usada em 1 lugar \(a configuração do minigame "Batalha de cartas"\)/,
    );
    expect(refuse(doc, deleteVariable, { name: 'maze_keys' })).toMatch(/minigame "maze"/);
    expect(usesSummary(variableUses(doc, 'cards'))).toBe('a configuração de 3 minigames');
    const free = run(doc, deleteVariable, { name: 'chaves2' });
    expect(free.doc.project.variables.some((x) => x.name === 'chaves2')).toBe(false);
  });

  it('RENOMEAR escreve o nome novo na configuração (o padrão passa a ser escrito); o resto da config fica', () => {
    const doc = modulesDoc();
    const r = run(doc, renameVariable, { from: 'Dinheiro', to: 'Moedas' });
    const mod = (id: string) => r.doc.project.modules!.find((m) => m.id === id)!;
    expect(mod('shop').config).toEqual({ money: 'Moedas', table: 'loja' });
    expect(mod('deck').config).toEqual({ list: 'cards', max: 7, money: 'Moedas' });
    expect(mod('batalha').config).toBeUndefined(); // a batalha não lê dinheiro
    expect(mod('heli').config).toEqual({ money: 'Vida' }); // o script: não mexe
    expect(r.messages.join(' ')).toMatch(/também na configuração de 2 minigames \(1 nome agora escrito/);
    expect(variableUseCounts(r.doc).get('Moedas')).toBe(2);
    expect(variableUses(r.doc, 'Dinheiro')).toEqual([]);
    // desfazer (os patches inversos) volta a configuração como era
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    // a subchave do labirinto: as outras de `vars` ficam
    const m = run(doc, renameVariable, { from: 'maze_keys', to: 'chaves' });
    expect(m.doc.project.modules!.find((x) => x.id === 'maze')!.config).toEqual({
      encounterChance: 0.5,
      vars: { used: 'usados', keys: 'chaves' },
    });
    // a vida pelo padrão da batalha
    const b = run(doc, renameVariable, { from: 'Vida', to: 'VidaMax' });
    expect(b.doc.project.modules!.find((x) => x.id === 'batalha')!.config).toEqual({ maxHpVar: 'VidaMax' });
  });
});
