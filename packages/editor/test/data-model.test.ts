// @vitest-environment node
/**
 * F6 — L05 (PLANO_F6 L05): o MODELO das tabelas na grade (`src/data/model.ts`), a planilha em texto
 * (`src/data/delimited.ts`) e o TECLADO de planilha (`src/data/grid/keys.ts`). Puros; dados sintéticos.
 */
import { serializeDocument, type JsonValue, type Project, type TableDef } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { decodeText, detectDelimiter, parseDelimited, toDelimited } from '../src/data/delimited.ts';
import { followRow, keyAction, type CellKind, type GridMode } from '../src/data/grid/keys.ts';
import {
  cellLabel,
  cellProblem,
  cellText,
  convertValue,
  inferColumns,
  inferTextType,
  parseCell,
  parseNumber,
  refCatalog,
  refLookup,
  shapeOf,
  tableFromCells,
  tableSize,
  tableView,
} from '../src/data/model.ts';

const IMG = 'a1a1a1a1a1a1a1a1';
const project = {
  assets: {
    [IMG]: { kind: 'image', w: 4, h: 4, bytes: 1, file: `assets/${IMG}.png`, originalName: 'Espada.png' },
    c3c3c3c3c3c3c3c3: { kind: 'audio', bytes: 1, file: 'assets/c3c3c3c3c3c3c3c3.mp3', originalName: 'tema.mp3' },
  },
  chapters: [{ id: 'a', sections: [{ slides: ['a.s1', 'a.s2'] }] }],
  tracks: [{ id: 'tema', asset: 'c3c3c3c3c3c3c3c3', title: 'Tema' }],
} as unknown as Project;
const refs = refCatalog(project);

describe('planilha em texto (TSV/CSV)', () => {
  it('lê o que o Excel põe na área de transferência: tabulação, aspas com quebra de linha e "" dentro', () => {
    const text = 'Nome\tDescrição\tPreço\r\nEspada\t"corta\r\nbem"\t10\r\nEscudo\t"diz ""oi"""\t8,5\r\n';
    expect(parseDelimited(text)).toEqual([
      ['Nome', 'Descrição', 'Preço'],
      ['Espada', 'corta\r\nbem', '10'],
      ['Escudo', 'diz "oi"', '8,5'],
    ]);
    // ida e volta
    expect(parseDelimited(toDelimited(parseDelimited(text)))).toEqual(parseDelimited(text));
    // uma célula só (o Excel põe a quebra de linha no fim) e células vazias
    expect(parseDelimited('abc\r\n')).toEqual([['abc']]);
    expect(parseDelimited('a\t\tc\n\t\t\n')).toEqual([
      ['a', '', 'c'],
      ['', '', ''],
    ]);
    expect(parseDelimited('')).toEqual([]);
  });

  it('.csv: vírgula, ponto e vírgula (Excel em português) e BOM', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(detectDelimiter('"x,y";b;c\n')).toBe(';');
    expect(parseDelimited('﻿nome;preço\nMaçã;"1,5"\n')).toEqual([
      ['nome', 'preço'],
      ['Maçã', '1,5'],
    ]);
    expect(parseDelimited('nome,preço\n"Lanterna, azul",350\n')).toEqual([
      ['nome', 'preço'],
      ['Lanterna, azul', '350'],
    ]);
  });
});

describe('bytes do .csv → texto (decodeText)', () => {
  const latin1 = (t: string): Uint8Array => Uint8Array.from([...t].map((c) => c.charCodeAt(0)));
  const text = 'Nome;Preço;Descrição\r\nMaçã;1,5;Fruta doce\r\n';
  it('o "CSV (separado por vírgulas)" do Excel em português (Windows-1252): os acentos chegam certos', () => {
    expect(decodeText(latin1(text))).toBe(text);
    // as letras do 1252 que não são Latin-1 (aspas curvas, travessão, euro)
    expect(decodeText(Uint8Array.from([0x93, 0x6f, 0x69, 0x94, 0x20, 0x96, 0x20, 0x80]))).toBe(
      '\u201coi\u201d \u2013 \u20ac',
    );
  });
  it('UTF-8 (com ou sem BOM) e UTF-16 com BOM (o "Texto Unicode")', () => {
    const utf8 = new TextEncoder().encode(text);
    expect(decodeText(utf8)).toBe(text);
    expect(decodeText(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8]))).toBe(text);
    const u16 = new Uint8Array(2 + text.length * 2);
    u16.set([0xff, 0xfe]);
    [...text].forEach((c, i) => {
      u16[2 + i * 2] = c.charCodeAt(0) & 0xff;
      u16[3 + i * 2] = c.charCodeAt(0) >> 8;
    });
    expect(decodeText(u16)).toBe(text);
    expect(parseDelimited(decodeText(latin1(text)))).toEqual([
      ['Nome', 'Preço', 'Descrição'],
      ['Maçã', '1,5', 'Fruta doce'],
    ]);
  });
});

describe('números em texto (parseNumber)', () => {
  it('vírgula e ponto decimais; o MILHAR do Excel em português (1.500 = 1500, 1.234,5 = 1234,5)', () => {
    expect(parseNumber('1,5')).toBe(1.5);
    expect(parseNumber('1.5')).toBe(1.5);
    expect(parseNumber('1.500')).toBe(1500);
    expect(parseNumber('2.000')).toBe(2000);
    expect(parseNumber('12.345.678')).toBe(12345678);
    expect(parseNumber('1.234,5')).toBe(1234.5);
    expect(parseNumber('-1.500')).toBe(-1500);
    expect(parseNumber('0.500')).toBe(0.5); // começa com 0: decimal
    expect(parseNumber('10.25')).toBe(10.25);
    expect(parseNumber('1.50')).toBe(1.5);
    expect(parseNumber('1.5.0')).toBeNull();
    expect(parseNumber('1,500.5')).toBeNull();
    expect(inferTextType(['1.500', '2.000', '350'])).toBe('number');
    expect(parseCell('number', '1.500')).toEqual({ ok: true, value: 1500 });
  });
});

describe('a grade segue a linha que mudou de lugar (followRow)', () => {
  it('a linha que andou vai para o destino; as outras mantêm a ordem entre si', () => {
    // [A,B,C,D]: A (0) → 2 = [B,C,A,D]
    expect([0, 1, 2, 3].map((r) => followRow(r, 0, 2))).toEqual([2, 0, 1, 3]);
    // D (3) → 0 = [D,A,B,C]
    expect([0, 1, 2, 3].map((r) => followRow(r, 3, 0))).toEqual([1, 2, 3, 0]);
    expect([0, 1, 2].map((r) => followRow(r, 1, 1))).toEqual([0, 1, 2]);
  });
});

describe('vista da tabela (forma do arquivo, chave, colunas)', () => {
  it('objeto por chave: chave = o nome da linha; colunas em ordem canônica, tipos pelos valores (imagem inclusive)', () => {
    const def: TableDef = { id: 'cartas', file: 'data/cartas.json' };
    const data = { Ash: { Tipo: 'Fogo', Poder: 13, image: IMG, Desc: 'x' }, Bia: { Tipo: 'Gelo', Poder: 9.5 } };
    const v = tableView(def, data, refs);
    expect(v.shape).toBe('object');
    expect(v.keyField).toBeNull();
    expect(v.columns.map((c) => `${c.name}:${c.type}`)).toEqual([
      'Desc:string',
      'Poder:number',
      'Tipo:string',
      'image:asset',
    ]);
    expect(v.rows.map((r) => r.key)).toEqual(['Ash', 'Bia']);
    expect(tableSize(v)).toEqual({ rows: 2, fields: 4 });
    // a ordem das colunas sem `columns` = a da gravação canônica (o que reabre igual)
    expect(Object.keys(JSON.parse(serializeDocument(data)).Ash)).toEqual(['Desc', 'Poder', 'Tipo', 'image']);
  });

  it('lista com campo-chave: a chave fica de fora das colunas e conta no tamanho (como o .lab)', () => {
    const def: TableDef = { id: 'loja', file: 'data/loja.json', key: 'name' };
    const v = tableView(
      def,
      [
        { name: 'Maçã', price: 500 },
        { name: 'Faca', price: 350 },
      ],
      refs,
    );
    expect(v.shape).toBe('list');
    expect(v.keyField).toBe('name');
    expect(v.columns.map((c) => c.name)).toEqual(['price']);
    expect(v.rows.map((r) => r.key)).toEqual(['Maçã', 'Faca']);
    expect(tableSize(v)).toEqual({ rows: 2, fields: 2 });
  });

  it('colunas declaradas mandam na ordem e no tipo; campos fora delas aparecem depois (inferidos)', () => {
    const def: TableDef = {
      id: 'itens',
      file: 'data/itens.json',
      columns: [
        { name: 'nome', type: 'string' },
        { name: 'imagem', type: 'asset', description: 'na mochila' },
      ],
    };
    const v = tableView(def, { chave: { imagem: IMG, nome: 'Chave', peso: 2 } }, refs);
    expect(v.columns.map((c) => [c.name, c.type, c.declared])).toEqual([
      ['nome', 'string', true],
      ['imagem', 'asset', true],
      ['peso', 'number', false],
    ]);
  });

  it('forma que a grade não edita = problema (e nada de colunas)', () => {
    expect(shapeOf([1, 2])).toBeNull();
    expect(shapeOf({ a: 1 })).toBeNull();
    expect(tableView({ id: 'x', file: 'data/x.json' }, [1, 2] as JsonValue, refs).problem).toMatch(/não consegue/);
  });

  it('inferir: referências do projeto (slide, música) e misturados = texto; ordem = a da gravação canônica', () => {
    // `x` é uma chave "de identidade" da gravação canônica (vem antes das outras), como no arquivo salvo
    expect(
      inferColumns({}, { a: { s: 'a.s1', m: 'tema', x: 1 }, b: { s: 'a.s2', m: 'tema', x: 'dois' } }, refs),
    ).toEqual([
      { name: 'x', type: 'string' },
      { name: 'm', type: 'track' },
      { name: 's', type: 'slide' },
    ]);
  });
});

describe('células: texto ↔ valor', () => {
  it('número com vírgula, sim/não, lista com ";", referências por nome', () => {
    expect(parseCell('number', '1,5')).toEqual({ ok: true, value: 1.5 });
    expect(parseCell('number', '12')).toEqual({ ok: true, value: 12 });
    expect(parseCell('number', 'doze').ok).toBe(false);
    expect(parseCell('boolean', 'Sim')).toEqual({ ok: true, value: true });
    expect(parseCell('boolean', 'não')).toEqual({ ok: true, value: false });
    expect(parseCell('list', 'Faca; Corda; 3')).toEqual({ ok: true, value: ['Faca', 'Corda', 3] });
    expect(parseCell('string', '  ')).toEqual({ ok: true, value: undefined }); // vazio = sem valor
    const lookup = refLookup({ project, slides: { 'a.s1': { name: 'Cozinha' } } });
    expect(parseCell('asset', 'espada', refs, lookup)).toEqual({ ok: true, value: IMG });
    expect(parseCell('asset', 'nada.png', refs, lookup).ok).toBe(false);
    expect(parseCell('slide', 'cozinha', refs, lookup)).toEqual({ ok: true, value: 'a.s1' });
    expect(parseCell('track', 'Tema', refs, lookup)).toEqual({ ok: true, value: 'tema' });
    expect(cellText('number', 1.5)).toBe('1,5');
    expect(cellText('list', ['a', 2])).toBe('a; 2');
    expect(cellText('boolean', true)).toBe('sim');
    expect(cellLabel('asset', IMG, { image: () => 'Espada.png' })).toBe('Espada.png');
    expect(cellProblem('number', 'x')).toBe('não é número');
    expect(cellProblem('asset', 'ffffffffffffffff', refs)).toMatch(/não está no projeto/);
    expect(convertValue('12', 'number')).toEqual({ ok: true, value: 12 });
    expect(convertValue(1.5, 'string')).toEqual({ ok: true, value: '1,5' });
    expect(convertValue('abc', 'number')).toEqual({ ok: false });
  });

  it('planilha colada numa tabela nova: cabeçalho, chave, tipos pelos textos, chaves repetidas/vazias', () => {
    expect(inferTextType(['1', '2,5', ''])).toBe('number');
    expect(inferTextType(['sim', 'não'])).toBe('boolean');
    expect(inferTextType(['0', '1'])).toBe('number'); // 0/1 sozinhos são números
    const t = tableFromCells([
      ['Carta', 'Poder', 'Rara', 'Tipo'],
      ['Ash', '13', 'sim', 'Fogo'],
      ['Ash', '9', 'não', 'Gelo'],
      ['', '1', 'não', 'Água'],
    ]);
    expect(t.columns).toEqual([
      { name: 'Poder', type: 'number' },
      { name: 'Rara', type: 'boolean' },
      { name: 'Tipo', type: 'string' },
    ]);
    expect(t.data).toEqual({
      Ash: { Poder: 13, Rara: true, Tipo: 'Fogo' },
      'Ash 2': { Poder: 9, Rara: false, Tipo: 'Gelo' },
      'linha 3': { Poder: 1, Rara: false, Tipo: 'Água' },
    });
    expect(t.notes.join(' ')).toMatch(/repetida.*numerada/);
  });
});

describe('teclado de planilha (o que cada tecla faz)', () => {
  const shape = { rows: 10, cols: 5, page: 4 };
  const at = { row: 3, col: 2 };
  const act = (key: string, mode: GridMode = 'nav', kind: CellKind = 'text', mods: Record<string, boolean> = {}) =>
    keyAction({ key, ...mods }, mode, kind, at, at, shape);
  it('navegando: setas/Tab/Enter movem, Shift estende, F2 edita, Delete apaga, Ctrl+Z/Y na história', () => {
    expect(act('ArrowDown')).toEqual({
      kind: 'move',
      to: { row: 4, col: 2 },
      extend: false,
      commit: false,
      rowStep: 1,
    });
    expect(act('ArrowLeft', 'nav', 'text', { shiftKey: true })).toMatchObject({ to: { row: 3, col: 1 }, extend: true });
    expect(act('Tab')).toMatchObject({ to: { row: 3, col: 3 } });
    expect(act('Tab', 'nav', 'text', { shiftKey: true })).toMatchObject({ to: { row: 3, col: 1 } });
    expect(act('Enter')).toMatchObject({ to: { row: 4, col: 2 } });
    expect(act('Enter', 'nav', 'text', { shiftKey: true })).toMatchObject({ to: { row: 2, col: 2 } });
    expect(act('F2')).toEqual({ kind: 'edit' });
    expect(act('F2', 'nav', 'button')).toEqual({ kind: 'open' });
    expect(act('Enter', 'nav', 'button')).toEqual({ kind: 'open' });
    expect(act('Delete')).toEqual({ kind: 'clear' });
    expect(act('z', 'nav', 'text', { ctrlKey: true })).toEqual({ kind: 'undo' });
    expect(act('y', 'nav', 'text', { ctrlKey: true })).toEqual({ kind: 'redo' });
    expect(act('a', 'nav', 'text', { ctrlKey: true })).toEqual({ kind: 'selectAll' });
    expect(act('Home', 'nav', 'text', { ctrlKey: true })).toMatchObject({ to: { row: 0, col: 0 } });
    expect(act('End')).toMatchObject({ to: { row: 3, col: 4 } });
    expect(act('PageDown')).toMatchObject({ to: { row: 7, col: 2 } });
    expect(act('ArrowDown', 'nav', 'text', { ctrlKey: true })).toMatchObject({ to: { row: 9, col: 2 } });
    expect(act('x')).toEqual({ kind: 'native' }); // digitar substitui (o próprio campo)
    expect(act('Escape')).toEqual({ kind: 'native' }); // a janela pode fechar
  });
  it('editando: Esc cancela; Enter/Tab confirmam e movem; ←/→ ficam no texto no modo F2', () => {
    expect(act('Escape', 'enter')).toEqual({ kind: 'cancel' });
    expect(act('Enter', 'edit')).toEqual({
      kind: 'move',
      to: { row: 4, col: 2 },
      extend: false,
      commit: true,
      rowStep: 1,
    });
    // a ponta da grade limita o destino, não o passo (confirmar pode mudar a linha de lugar — a grade segue a linha)
    expect(keyAction({ key: 'Enter' }, 'enter', 'text', { row: 9, col: 1 }, { row: 9, col: 1 }, shape)).toMatchObject({
      to: { row: 9, col: 1 },
      rowStep: 1,
    });
    expect(act('Tab', 'enter', 'text', { shiftKey: true })).toMatchObject({ to: { row: 3, col: 1 }, rowStep: 0 });
    expect(act('Tab', 'enter')).toMatchObject({ commit: true, to: { row: 3, col: 3 } });
    expect(act('ArrowLeft', 'edit')).toEqual({ kind: 'native' });
    expect(act('ArrowLeft', 'enter')).toMatchObject({ kind: 'move', commit: true, to: { row: 3, col: 1 } });
    expect(act('Delete', 'edit')).toEqual({ kind: 'native' });
    expect(act('z', 'edit', 'text', { ctrlKey: true })).toEqual({ kind: 'native' }); // desfaz o texto do campo
  });
  it('pontas: Tab na última coluna vai à próxima linha; na última célula sai da grade', () => {
    expect(keyAction({ key: 'Tab' }, 'nav', 'text', { row: 3, col: 4 }, { row: 3, col: 4 }, shape)).toMatchObject({
      to: { row: 4, col: 0 },
    });
    expect(keyAction({ key: 'Tab' }, 'nav', 'text', { row: 9, col: 4 }, { row: 9, col: 4 }, shape)).toEqual({
      kind: 'native',
    });
    expect(keyAction({ key: 'ArrowUp' }, 'nav', 'text', { row: 0, col: 0 }, { row: 0, col: 0 }, shape)).toMatchObject({
      to: { row: 0, col: 0 },
    });
  });
});
