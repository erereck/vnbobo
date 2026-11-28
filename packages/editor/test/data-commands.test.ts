// @vitest-environment node
/**
 * F6 — L05 (PLANO_F6 L05): comandos de DADOS (`doc/commands/data.ts`) e os USOS de tabela (`src/data/uses.ts`).
 * Cada comando: o que seria gravado VALIDA (`ENGINE_ACCEPT`), tem integridade (com os dados das tabelas) e desfazer
 * devolve o documento igual (`toEqual`) — PLANO_F6 §1 regra 6. Projeto SINTÉTICO (o da E01 + tabelas/minigames de
 * mentira); o SUB real fica em `data-real.test.ts` (skipIf).
 */
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type Action,
  type ControlObject,
  type JsonValue,
  type TableDef,
} from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { BATTLE_DEFAULTS } from '../../modules/src/battle/config.ts';
import { DECK_DEFAULTS } from '../../modules/src/deck/config.ts';
import { SHOP_DEFAULTS } from '../../modules/src/shop/config.ts';
import { tableView, refCatalog } from '../src/data/model.ts';
import { MODULE_TABLES, tableCalls, tableUses, renameTableInExpr, renameColumnInExpr } from '../src/data/uses.ts';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  addColumn,
  createTable,
  deleteColumn,
  deleteRows,
  deleteTable,
  insertRows,
  moveColumn,
  moveRows,
  ORDER_NOT_KEPT,
  pasteCells,
  renameColumn,
  renameTable,
  setCells,
  setColumnType,
  setKeyField,
  setTableDescription,
} from '../src/doc/commands/data.ts';
import { f6FieldsOfProject } from '../src/doc/f6.ts';
import { changedSince, hydrateData, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { F6_ON_DISK } from '../src/io/save.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { readObject, viewSlide } from '../src/doc/slide-view.ts';
import { syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

/** O que seria gravado: válido com `ENGINE_ACCEPT` e com integridade (inclusive as colunas de referência). */
function problems(doc: EditorDoc): string[] {
  const out: string[] = [];
  const pr = validateProject(doc.project, ENGINE_ACCEPT);
  if (!pr.ok) out.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(f, ENGINE_ACCEPT);
    if (!r.ok) out.push(...r.errors.map((e) => `${f.chapter}/${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(doc.project, sectionFiles(doc), { tables: doc.data }))
    if (i.severity === 'error') out.push(`integridade ${i.path}: ${i.message}`);
  return out;
}

/** Erros do verificador (nenhum ERRO novo depois de um comando — regra 6). */
const verifyErrors = (doc: EditorDoc): string[] =>
  verifyProject(doc.project, sectionFiles(doc))
    .issues.filter((i) => i.severity === 'error')
    .map((i) => `${i.code} ${i.slideId ?? ''}`)
    .sort();

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) {
  const r = runCommand(doc, cmd, args, ctx());
  expect(problems(r.doc)).toEqual([]);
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

const IMG = 'a1a1a1a1a1a1a1a1';

/** O sintético + 3 tabelas (objeto, lista com chave, com colunas), 2 minigames da engine e usos espalhados. */
function dataDoc(): EditorDoc {
  const base = produce(syntheticDoc(), (d) => {
    d.project.tables = [
      { id: 'cartas', file: 'data/cartas.json', description: 'Cartas' },
      { id: 'loja', file: 'data/loja.json', key: 'name' },
      {
        id: 'itens',
        file: 'data/itens.json',
        columns: [
          { name: 'nome', type: 'string' },
          { name: 'imagem', type: 'asset' },
        ],
      },
      { id: 'vazia', file: 'data/vazia.json' },
    ];
    d.project.modules = [
      { id: 'loja', entry: 'builtin:shop', config: { table: 'loja', money: 'money' } },
      { id: 'deck', entry: 'builtin:deck', config: { list: 'Itens' } },
      { id: 'heli', entry: 'scripts/heli.ts', config: { dados: 'cartas' } },
    ];
    d.project.variables.push(
      { name: 'Itens', type: 'list', initial: [], scope: 'series', itemTable: 'itens' },
      { name: 'qual', type: 'string', initial: 'cartas', scope: 'series' },
    );
    const s2 = d.slides['a.s2']!;
    s2.onEnter = [
      { do: 'setVar', name: 'money', op: 'set', value: 'table("loja", "Maçã", "price")' },
      {
        do: 'if',
        cond: 'table("cartas", "Ash", "Poder") > 10',
        then: [{ do: 'setVar', name: 'money', op: 'add', value: '1' }],
      },
      { do: 'setVar', name: 'money', op: 'set', value: 'table(qual, "Ash", "Poder")' },
    ] as Action[];
    s2.objects = [
      ...s2.objects,
      {
        id: 'a.s2/9',
        name: 'Poder',
        kind: 'control',
        x: 10,
        y: 10,
        w: 100,
        h: 30,
        control: { type: 'label', text: 'Poder: {table("cartas", "Ash", "Poder")}' },
      } as ControlObject,
    ];
  });
  return hydrateData(base, {
    cartas: { Ash: { Desc: 'Fogo forte', Poder: 13, Tipo: 'Fogo', image: IMG }, Bia: { Poder: 9, Tipo: 'Gelo' } },
    loja: [
      { name: 'Maçã', price: 500 },
      { name: 'Faca', price: 350 },
      { name: 'Figurinha', price: 666 },
    ],
    itens: { chave: { nome: 'Chave', imagem: IMG } },
    vazia: {},
  });
}

describe('tabelas: criar, renomear (usos literais), excluir (só sem uso), descrição', () => {
  it('criar: objeto, lista com chave, a partir de planilha; ID inválido/repetido recusado', () => {
    const doc = dataDoc();
    const a = run(doc, createTable, { id: 'inimigos' }).doc;
    expect(a.project.tables.at(-1)).toEqual({ id: 'inimigos', file: 'data/inimigos.json' });
    expect(a.data['inimigos']).toEqual({});
    const b = run(doc, createTable, { id: 'precos', shape: 'list', key: 'nome' }).doc;
    expect(b.project.tables.at(-1)).toEqual({ id: 'precos', file: 'data/precos.json', key: 'nome' });
    expect(b.data['precos']).toEqual([]);
    const c = run(doc, createTable, {
      id: 'p',
      cells: [
        ['Item', 'Preço'],
        ['Espada', '10'],
        ['Escudo', '8,5'],
      ],
    }).doc;
    expect(c.data['p']).toEqual({ Escudo: { Preço: 8.5 }, Espada: { Preço: 10 } });
    // a única coluna é reproduzida pela inferência: nada de `columns` (grava já, sem campo da F6)
    expect(c.project.tables.at(-1)?.columns).toBeUndefined();
    expect(refuse(doc, createTable, { id: 'com espaço' })).toMatch(/sem espaço/);
    expect(refuse(doc, createTable, { id: 'loja' })).toMatch(/Já existe/);
    expect(refuse(doc, createTable, { id: 'x', shape: 'list', value: {} })).toMatch(/lista/);
  });

  it('usos: table() literal, montado (pode citar), minigame pela configuração E pelo padrão, "Itens de"', () => {
    const doc = dataDoc();
    const loja = tableUses(doc, 'loja');
    expect(loja.uses.map((u) => `${u.kind} ${u.where}${u.explicit === false ? ' (padrão)' : ''}`).sort()).toEqual(
      ['expr slide.onEnter', 'module module.loja.table', 'module module.deck.shopTable (padrão)'].sort(),
    );
    const cartas = tableUses(doc, 'cartas');
    expect(cartas.uses.map((u) => `${u.kind} ${u.slide ?? ''} ${u.where}`).sort()).toEqual(
      [
        'expr a.s2 slide.onEnter',
        'expr a.s2 control.label',
        // os minigames da engine que leem as cartas pelo padrão (loja e deck)
        'module  module.loja.cardTable',
        'module  module.deck.cardTable',
      ].sort(),
    );
    // `table(qual, …)` (montado) e o texto igual na config do minigame de script = "pode citar"
    expect(cartas.unsure.map((u) => u.where).sort()).toEqual(['module.heli.dados', 'slide.onEnter'].sort());
    expect(tableUses(doc, 'itens').uses.map((u) => u.where)).toEqual(['variable.Itens']);
  });

  it('RENOMEAR a loja: ID, arquivo, dados e os usos literais numa entrada (config escrita no deck); lista o que não deu', () => {
    const doc = dataDoc();
    const r = run(doc, renameTable, { from: 'loja', to: 'precos' });
    const d = r.doc;
    expect(d.project.tables.find((t) => t.id === 'precos')).toEqual({
      id: 'precos',
      file: 'data/precos.json',
      key: 'name',
    });
    expect(d.data['precos']).toBe(doc.data['loja']);
    expect('loja' in d.data).toBe(false);
    expect(viewSlide(d, 'a.s2')!.onEnter![0]).toMatchObject({ value: 'table("precos", "Maçã", "price")' });
    expect(d.project.modules!.find((m) => m.id === 'loja')!.config).toEqual({ table: 'precos', money: 'money' });
    // o deck lia a "loja" pelo PADRÃO: agora o nome novo está escrito na configuração dele
    expect(d.project.modules!.find((m) => m.id === 'deck')!.config).toEqual({ list: 'Itens', shopTable: 'precos' });
    expect(r.messages.join(' ')).toMatch(/agora é "precos".*1 expressão.*2 minigames \(1 com o nome agora escrito/);
    // gravar: o arquivo novo e o velho sai (a tabela tinha sido lida)
    const ch = changedSince(doc, d);
    expect(ch.data).toEqual(['precos']);
    expect(ch.removedFiles).toEqual(['data/loja.json']);
    // cartas: o rótulo `{table("cartas"…)}` e o if trocam; o montado e a config do script ficam e são avisados
    const r2 = run(doc, renameTable, { from: 'cartas', to: 'baralho' });
    const label = readObject(r2.doc, 'a.s2', 'a.s2/9') as unknown as ControlObject;
    expect(label.control).toEqual({ type: 'label', text: 'Poder: {table("baralho", "Ash", "Poder")}' });
    expect(viewSlide(r2.doc, 'a.s2')!.onEnter![2]).toMatchObject({ value: 'table(qual, "Ash", "Poder")' });
    expect(r2.messages.join(' ')).toMatch(/Não deu para trocar 2 lugares/);
    // "Itens de" acompanha
    const r3 = run(doc, renameTable, { from: 'itens', to: 'mochila' });
    expect(r3.doc.project.variables.find((v) => v.name === 'Itens')?.itemTable).toBe('mochila');
    expect(refuse(doc, renameTable, { from: 'loja', to: 'cartas' })).toMatch(/Já existe/);
  });

  it('EXCLUIR: usada = recusa com os lugares; sem uso = sai (e o arquivo sai na gravação)', () => {
    const doc = dataDoc();
    expect(refuse(doc, deleteTable, { id: 'loja' })).toMatch(
      /usada em 3 lugares \(slide \d+, minigame loja e minigame deck\)/,
    );
    const d = run(doc, deleteTable, { id: 'vazia' }).doc;
    expect(d.project.tables.map((t) => t.id)).toEqual(['cartas', 'loja', 'itens']);
    expect(changedSince(doc, d).removedFiles).toEqual(['data/vazia.json']);
  });

  it('descrição', () => {
    const doc = dataDoc();
    expect(
      run(doc, setTableDescription, { id: 'loja', description: 'Preços' }).doc.project.tables[1]!.description,
    ).toBe('Preços');
    expect(
      run(doc, setTableDescription, { id: 'cartas', description: '' }).doc.project.tables[0]!.description,
    ).toBeUndefined();
  });
});

describe('células e linhas', () => {
  it('editar uma célula = patch PEQUENO (a tabela não é trocada inteira); esvaziar tira o campo', () => {
    const doc = dataDoc();
    const r = run(doc, setCells, { table: 'cartas', cells: [{ row: 0, column: 'Poder', value: 14 }] });
    expect(r.patches.map((p) => p.path.join('.'))).toEqual(['data.cartas.Ash.Poder']);
    expect((r.doc.data['cartas'] as Record<string, Record<string, JsonValue>>)['Ash']!['Poder']).toBe(14);
    const e = run(doc, setCells, { table: 'cartas', cells: [{ row: 0, column: 'Desc', value: null }] }).doc;
    expect('Desc' in (e.data['cartas'] as Record<string, Record<string, JsonValue>>)['Ash']!).toBe(false);
    // lista: pela posição
    const l = run(doc, setCells, { table: 'loja', cells: [{ row: 1, column: 'price', value: 300 }] });
    expect(l.patches.map((p) => p.path.join('.'))).toEqual(['data.loja.1.price']);
    expect(changedSince(doc, l.doc).data).toEqual(['loja']);
    expect(changedSince(doc, l.doc).project).toBe(false);
  });

  it('trocar a CHAVE: objeto (a linha vai para a ordem alfabética), lista (o campo-chave); vazia/repetida recusadas', () => {
    const doc = dataDoc();
    const o = run(doc, setCells, { table: 'cartas', cells: [{ row: 0, column: null, value: 'Zeca' }] });
    expect(Object.keys(o.doc.data['cartas'] as object)).toEqual(['Bia', 'Zeca']);
    // a expressão que cita a chave antiga NÃO é trocada (é dado digitado), mas o aviso diz
    expect(o.messages.join(' ')).toMatch(/2 expressões ainda citam a chave antiga "Ash"/);
    const l = run(doc, setCells, { table: 'loja', cells: [{ row: 0, column: null, value: 'Açaí gelado' }] }).doc;
    expect((l.data['loja'] as JsonValue[])[0]).toEqual({ name: 'Açaí gelado', price: 500 });
    expect(refuse(doc, setCells, { table: 'cartas', cells: [{ row: 0, column: null, value: 'Bia' }] })).toMatch(
      /Já existe/,
    );
    expect(refuse(doc, setCells, { table: 'cartas', cells: [{ row: 0, column: null, value: ' ' }] })).toMatch(/vazia/);
    expect(refuse(doc, setCells, { table: 'cartas', cells: [{ row: 9, column: 'Poder', value: 1 }] })).toMatch(
      /não existe/,
    );
  });

  it('inserir (chave nova numerada; na forma objeto vai para a ordem da chave), excluir, mover (só lista)', () => {
    const doc = dataDoc();
    const i = run(doc, insertRows, { table: 'cartas', count: 2 }).doc;
    expect(Object.keys(i.data['cartas'] as object)).toEqual(['Ash', 'Bia', 'nova linha', 'nova linha 2']);
    const l = run(doc, insertRows, { table: 'loja', at: 1, rows: [{ key: 'Pão', values: { price: 5 } }] }).doc;
    expect((l.data['loja'] as JsonValue[]).map((r) => (r as { name: string }).name)).toEqual([
      'Maçã',
      'Pão',
      'Faca',
      'Figurinha',
    ]);
    expect(refuse(doc, insertRows, { table: 'loja', rows: [{ key: 'Faca' }] })).toMatch(/Já existe/);
    const d = run(doc, deleteRows, { table: 'loja', rows: [0, 2] }).doc;
    expect(d.data['loja']).toEqual([{ name: 'Faca', price: 350 }]);
    const m = run(doc, moveRows, { table: 'loja', rows: [2], to: 0 }).doc;
    expect((m.data['loja'] as { name: string }[]).map((r) => r.name)).toEqual(['Figurinha', 'Maçã', 'Faca']);
    expect(refuse(doc, moveRows, { table: 'cartas', rows: [1], to: 0 })).toMatch(/ordem alfabética/);
  });
});

describe('colunas (tipos, nomes, ordem) — `columns` só é gravado quando a inferência não reproduz', () => {
  it('inserir coluna vazia grava as colunas; renomear/tipo numa tabela sem colunas NÃO grava (a inferência reproduz)', () => {
    const doc = dataDoc();
    const a = run(doc, addColumn, { table: 'cartas', name: 'Raridade', type: 'number' }).doc;
    expect(a.project.tables[0]!.columns?.map((c) => `${c.name}:${c.type}`)).toEqual([
      'Desc:string',
      'Poder:number',
      'Tipo:string',
      'image:asset',
      'Raridade:number',
    ]);
    expect(refuse(doc, addColumn, { table: 'cartas', name: 'Poder' })).toMatch(/Já existe/);
    const t = run(doc, setColumnType, { table: 'cartas', name: 'Poder', type: 'string' });
    expect((t.doc.data['cartas'] as Record<string, Record<string, JsonValue>>)['Ash']!['Poder']).toBe('13');
    expect(t.doc.project.tables[0]!.columns).toBeUndefined();
    const back = run(t.doc, setColumnType, { table: 'cartas', name: 'Poder', type: 'number' }).doc;
    expect((back.data['cartas'] as Record<string, Record<string, JsonValue>>)['Ash']!['Poder']).toBe(13);
    // o que não converte fica e o aviso diz
    const n = run(doc, setColumnType, { table: 'cartas', name: 'Tipo', type: 'number' });
    expect(n.messages.join(' ')).toMatch(/2 células não viraram número/);
    // mover = a ordem da grade: grava as colunas
    const m = run(doc, moveColumn, { table: 'cartas', name: 'image', to: 0 }).doc;
    expect(m.project.tables[0]!.columns?.map((c) => c.name)).toEqual(['image', 'Desc', 'Poder', 'Tipo']);
    // a tabela com colunas declaradas: excluir tira de `columns` e dos dados
    const x = run(doc, deleteColumn, { table: 'itens', name: 'imagem' }).doc;
    expect(x.project.tables[2]!.columns).toEqual([{ name: 'nome', type: 'string' }]);
    expect(x.data['itens']).toEqual({ chave: { nome: 'Chave' } });
  });

  it('RENOMEAR coluna: os dados e `table("t", k, "coluna")` com os dois literais; avisa o montado e o minigame', () => {
    const doc = dataDoc();
    const r = run(doc, renameColumn, { table: 'cartas', from: 'Poder', to: 'Forca' });
    expect((r.doc.data['cartas'] as Record<string, Record<string, JsonValue>>)['Ash']).toEqual({
      Desc: 'Fogo forte',
      Forca: 13,
      Tipo: 'Fogo',
      image: IMG,
    });
    expect(viewSlide(r.doc, 'a.s2')!.onEnter![1]).toMatchObject({ cond: 'table("cartas", "Ash", "Forca") > 10' });
    expect((readObject(r.doc, 'a.s2', 'a.s2/9') as unknown as ControlObject).control).toMatchObject({
      text: 'Poder: {table("cartas", "Ash", "Forca")}',
    });
    expect(viewSlide(r.doc, 'a.s2')!.onEnter![2]).toMatchObject({ value: 'table(qual, "Ash", "Poder")' });
    const msg = r.messages.join(' ');
    expect(msg).toMatch(/trocada em 2 expressões/);
    expect(msg).toMatch(/Não deu para trocar/);
    expect(msg).toMatch(/lê a coluna "Poder" pelo nome/); // a loja e o deck leem as cartas
    // a coluna-chave da lista: o campo `key` da definição acompanha
    const k = run(doc, renameColumn, { table: 'loja', from: 'name', to: 'nome' }).doc;
    expect(k.project.tables[1]).toEqual({ id: 'loja', file: 'data/loja.json', key: 'nome' });
    expect((k.data['loja'] as JsonValue[])[0]).toEqual({ nome: 'Maçã', price: 500 });
  });

  it('usar outra coluna como chave (lista): só com valores únicos e cheios', () => {
    const doc = dataDoc();
    expect(run(doc, setKeyField, { table: 'loja', field: 'price' }).doc.project.tables[1]!.key).toBe('price');
    const dup = produce(doc, (d) => {
      (d.data['loja'] as { price: number }[])[1]!.price = 500;
    });
    expect(refuse(dup, setKeyField, { table: 'loja', field: 'price' })).toMatch(/mais de uma linha/);
    expect(refuse(doc, setKeyField, { table: 'cartas', field: 'Tipo' })).toMatch(/1ª coluna/);
  });
});

describe('colar', () => {
  it('numa tabela VAZIA: cabeçalho + chave; tipos pelos textos; UMA entrada', () => {
    const doc = dataDoc();
    const r = run(doc, pasteCells, {
      table: 'vazia',
      row: 0,
      col: 0,
      cells: [
        ['Nome', 'Vida', 'Recompensa', 'Chefe'],
        ['Rato', '10', '5', 'não'],
        ['Dragão', '120,5', '100', 'sim'],
      ],
    });
    expect(r.doc.data['vazia']).toEqual({
      Dragão: { Chefe: true, Recompensa: 100, Vida: 120.5 },
      Rato: { Chefe: false, Recompensa: 5, Vida: 10 },
    });
    // a ordem da planilha (Vida, Recompensa, Chefe) não é a alfabética. Com a lógica da F6 no disco (`F6_ON_DISK`,
    // ligada na W13 onda 1) a ORDEM é guardada em `columns`; com a chave desligada, as colunas NÃO eram escritas só
    // pela ordem (o projeto continuava podendo ser salvo) e o aviso `ORDER_NOT_KEPT` dizia
    const order = (d: typeof r.doc, i: number, id: string) =>
      tableView(d.project.tables[i]!, d.data[id], refCatalog(d.project)).columns.map((c) => c.name);
    if (F6_ON_DISK) {
      expect(r.doc.project.tables[3]!.columns?.map((c) => c.name)).toEqual(['Vida', 'Recompensa', 'Chefe']);
      expect(r.messages).not.toContain(ORDER_NOT_KEPT);
      expect(order(r.doc, 3, 'vazia')).toEqual(['Vida', 'Recompensa', 'Chefe']);
      const imp = run(doc, createTable, {
        id: 'importada',
        cells: [
          ['Nome', 'Preço', 'Descrição'],
          ['Maçã', '1,5', 'Fruta doce'],
        ],
      });
      expect(imp.messages).not.toContain(ORDER_NOT_KEPT);
      expect(order(imp.doc, imp.doc.project.tables.length - 1, 'importada')).toEqual(['Preço', 'Descrição']);
      const ren = run(r.doc, renameColumn, { table: 'vazia', from: 'Vida', to: 'Ataque' });
      expect(order(ren.doc, 3, 'vazia')).toEqual(['Ataque', 'Recompensa', 'Chefe']);
      const mv = run(r.doc, moveColumn, { table: 'vazia', name: 'Chefe', to: 0 });
      expect(mv.doc.project.tables[3]!.columns?.map((c) => c.name)).toEqual(['Chefe', 'Vida', 'Recompensa']);
      return;
    }
    expect(r.doc.project.tables[3]!.columns).toBeUndefined();
    expect(r.messages).toContain(ORDER_NOT_KEPT);
    expect(f6FieldsOfProject(r.doc.project)).toEqual(f6FieldsOfProject(doc.project));
    expect(
      tableView(r.doc.project.tables[3]!, r.doc.data['vazia'], refCatalog(r.doc.project)).columns.map((c) => c.name),
    ).toEqual(['Chefe', 'Recompensa', 'Vida']);
    // importar .csv (tabela nova pela planilha): o mesmo
    const imp = run(doc, createTable, {
      id: 'importada',
      cells: [
        ['Nome', 'Preço', 'Descrição'],
        ['Maçã', '1,5', 'Fruta doce'],
      ],
    });
    expect(imp.doc.project.tables.at(-1)!.columns).toBeUndefined();
    expect(imp.messages).toContain(ORDER_NOT_KEPT);
    // renomear coluna (vai para o lugar alfabético) também não escreve; MOVER coluna (pedir a ordem) escreve
    const ren = run(r.doc, renameColumn, { table: 'vazia', from: 'Vida', to: 'Ataque' });
    expect(ren.doc.project.tables[3]!.columns).toBeUndefined();
    const mv = run(r.doc, moveColumn, { table: 'vazia', name: 'Vida', to: 0 });
    expect(mv.doc.project.tables[3]!.columns?.map((c) => c.name)).toEqual(['Vida', 'Chefe', 'Recompensa']);
    expect(mv.doc.project.tables[3]!.columns).toBeDefined(); // (a gravação recusa — Ctrl+Z desfaz)
  });

  it('por cima: escreve pelos tipos, cria linhas e colunas que faltam; texto que não combina fica marcado (aviso)', () => {
    const doc = dataDoc();
    const r = run(doc, pasteCells, {
      table: 'loja',
      row: 2,
      col: 1,
      cells: [
        ['700', 'rara'],
        ['caro', 'comum'],
      ],
    });
    const rows = r.doc.data['loja'] as Record<string, JsonValue>[];
    expect(rows).toHaveLength(4);
    expect(rows[2]).toEqual({ name: 'Figurinha', price: 700, coluna3: 'rara' });
    expect(rows[3]).toEqual({ name: 'nova linha', price: 'caro', coluna3: 'comum' });
    expect(r.messages.join(' ')).toMatch(/1 célula colada não combina/);
    expect(
      tableView(r.doc.project.tables[1] as TableDef, r.doc.data['loja'], refCatalog(r.doc.project)).columns.map(
        (c) => c.name,
      ),
    ).toEqual(['price', 'coluna3']);
  });

  it('200 linhas × 5 colunas de TSV numa tabela nova: UMA entrada, tipos certos, tempo (Node)', () => {
    const doc = dataDoc();
    const cells = [['Carta', 'Poder', 'Custo', 'Rara', 'Tipo']];
    for (let i = 0; i < 200; i++)
      cells.push([`Carta ${i}`, String(i), `${i},5`, i % 2 ? 'sim' : 'não', `Tipo ${i % 7}`]);
    const times: number[] = [];
    let last: ReturnType<typeof runCommand> | null = null;
    for (let k = 0; k < 5; k++) {
      const t0 = performance.now();
      last = runCommand(doc, pasteCells, { table: 'vazia', row: 0, col: 0, cells }, ctx());
      times.push(performance.now() - t0);
    }
    const v = tableView(last!.doc.project.tables[3]!, last!.doc.data['vazia'], refCatalog(last!.doc.project));
    expect(v.rows).toHaveLength(200);
    // tipos certos; a ordem é a da planilha com a lógica da F6 no disco (`F6_ON_DISK`) — a alfabética sem ela
    expect(v.columns.map((c) => `${c.name}:${c.type}`)).toEqual(
      F6_ON_DISK
        ? ['Poder:number', 'Custo:number', 'Rara:boolean', 'Tipo:string']
        : ['Custo:number', 'Poder:number', 'Rara:boolean', 'Tipo:string'],
    );
    times.sort((a, b) => a - b);
    console.log(`[L05] colar 200×5 (comando, Node): ${times.map((t) => t.toFixed(1)).join(' / ')} ms`);
    expect(times[2]).toBeLessThan(500);
    expect(problems(last!.doc)).toEqual([]);
    expect(applyPatches(last!.doc, last!.inverse)).toEqual(doc);
  });
});

describe('o verificador não ganha ERRO com os gestos da grade', () => {
  it('renomear tabela/coluna e editar células: os mesmos erros de antes', () => {
    const doc = dataDoc();
    const before = verifyErrors(doc);
    let d = run(doc, renameTable, { from: 'loja', to: 'precos' }).doc;
    d = run(d, renameColumn, { table: 'cartas', from: 'Poder', to: 'Forca' }).doc;
    d = run(d, setCells, { table: 'precos', cells: [{ row: 0, column: 'price', value: 1 }] }).doc;
    expect(verifyErrors(d)).toEqual(before);
  });
});

describe('`table(…)` nas expressões e os minigames da engine', () => {
  it('acha e troca só o literal certo (aspas simples, escapes, chamadas aninhadas)', () => {
    expect(tableCalls('table("a", k, "c") + table(x, "k", "c")').map((c) => c.args.map((a) => a.literal))).toEqual([
      ['a', null, 'c'],
      [null, 'k', 'c'],
    ]);
    expect(renameTableInExpr('table(\'loja\', at(Itens, 0), "price") * 2', 'loja', "pre'co")).toBe(
      "table('pre\\'co', at(Itens, 0), \"price\") * 2",
    );
    expect(renameTableInExpr('max(table("loja", "a", "p"), 1) + tables', 'loja', 'b')).toBe(
      'max(table("b", "a", "p"), 1) + tables',
    );
    expect(renameColumnInExpr('table("loja", "a", "price") + table("outra", "a", "price")', 'loja', 'price', 'p')).toBe(
      'table("loja", "a", "p") + table("outra", "a", "price")',
    );
    expect(tableCalls('table(')).toEqual([]); // inválida = nenhuma
  });

  it('as chaves de tabela dos minigames = os PADRÕES das configurações do @vnbobo/modules', () => {
    const defaults: Record<string, Record<string, unknown>> = {
      battle: BATTLE_DEFAULTS as unknown as Record<string, unknown>,
      deck: DECK_DEFAULTS as unknown as Record<string, unknown>,
      shop: SHOP_DEFAULTS as unknown as Record<string, unknown>,
    };
    for (const [name, keys] of Object.entries(MODULE_TABLES)) {
      const d = defaults[name]!;
      for (const k of keys) expect([name, k.key, d[k.key]]).toEqual([name, k.key, k.default]);
      // nenhuma outra chave de configuração termina em "Table"/é "table" sem estar na lista
      const tableKeys = Object.keys(d).filter((k) => k === 'table' || k.endsWith('Table'));
      expect(tableKeys.sort()).toEqual(keys.map((k) => k.key).sort());
    }
  });

  it('a forma do arquivo é preservada byte a byte quando nada muda (serialização canônica)', () => {
    const doc = dataDoc();
    for (const id of ['cartas', 'loja', 'itens']) {
      const text = serializeDocument(doc.data[id]);
      expect(serializeDocument(JSON.parse(text))).toBe(text);
    }
  });
});
