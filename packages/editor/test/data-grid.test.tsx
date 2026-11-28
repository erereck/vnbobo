/**
 * F6 — L05: a janela **Dados** (Jogo › Dados, `game.data`) e a grade das tabelas em happy-dom — abrir pelo comando,
 * a lista com os tamanhos, editar uma célula (Enter confirma, Esc cancela sem fechar a janela), Ctrl+Z na história
 * do documento, colar uma planilha numa tabela vazia (UMA entrada), Delete, inserir linha, menu da coluna
 * (renomear), a virtualização (1.000 linhas = poucas no DOM) e a Pesquisar comandos ("tabela", "dados", "planilha").
 * Correção final: a grade SEGUE A LINHA quando a chave nova reordena ("Inserir linha → nome → Tab → valor"), F2 +
 * Enter sem mudar nada não grava, célula com valor composto é só leitura, o foco volta à grade depois de renomear e
 * de desfazer o renomear, e Importar .csv lê o Windows-1252 do Excel em português.
 */
import { FluentProvider } from '@fluentui/react-components';
import type { JsonValue } from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { COMMANDS } from '../src/commands-ui/data.commands.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { OVERLAYS } from '../src/data/data.overlay.tsx';
import { dataExt } from '../src/data/view.ts';
import { createDoc, hydrateData } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { F6_ON_DISK } from '../src/io/save.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());

function openStore(): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  const { project, sections } = syntheticProject();
  project.tables = [
    { id: 'cartas', file: 'data/cartas.json' },
    { id: 'loja', file: 'data/loja.json', key: 'name' },
    { id: 'vazia', file: 'data/vazia.json' },
    { id: 'grande', file: 'data/grande.json' },
    { id: 'aninhada', file: 'data/aninhada.json' },
  ];
  const big: Record<string, JsonValue> = {};
  for (let i = 0; i < 1000; i++) big[`linha ${String(i).padStart(4, '0')}`] = { valor: i, nome: `n${i}` };
  store.getState().open(
    hydrateData(createDoc(project, sections), {
      cartas: { Ash: { Poder: 13, Tipo: 'Fogo' }, Bia: { Poder: 9, Tipo: 'Gelo' } },
      loja: [
        { name: 'Maçã', price: 500 },
        { name: 'Faca', price: 350 },
      ],
      vazia: {},
      grande: big,
      aninhada: {
        chefe: { ataques: [{ nome: 'soco', dano: 3 }], obs: 7 },
        lacaio: { ataques: [], obs: 'fraco' },
      },
    }),
    'teste',
  );
  return store;
}

function mount(store: EditorStore): EditorEnv {
  const env: EditorEnv = { store, source: null, assets: null };
  const Overlay = OVERLAYS[0]!.component;
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <Overlay />
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return env;
}

const data = (store: EditorStore, id: string) => store.getState().doc!.data[id];
const cellOf = (row: number, col: number): HTMLElement =>
  screen.getByTestId('data-grid').querySelector(`[data-cell="${row}:${col}"]`) as HTMLElement;
/** Foca uma célula e devolve o controle DELA depois do foco (na grade de Dados a célula leve vira campo com o foco). */
const focusCell = (row: number, col: number): HTMLElement => {
  act(() => cellOf(row, col).focus());
  return cellOf(row, col);
};
const key = (el: Element, k: string, mods: Partial<KeyboardEventInit> = {}) =>
  act(() => void fireEvent.keyDown(el, { key: k, ...mods }));

async function openWindow(store: EditorStore, table?: string): Promise<HTMLElement> {
  const env = mount(store);
  const cmd = COMMANDS.find((c) => c.id === 'game.data')!;
  act(() => void cmd.run(env));
  const win = await screen.findByTestId('data-window');
  if (table) act(() => void fireEvent.click(win.querySelector(`[data-table-item="${table}"]`) as HTMLElement));
  return win;
}

describe('janela Dados', () => {
  it('Jogo › Dados abre a janela com as tabelas e o tamanho de cada uma; a 1ª aberta em grade', async () => {
    const store = openStore();
    const win = await openWindow(store);
    expect(dataExt(store.getState().view).open).toBe(true);
    expect(store.getState().view.modals.some((m) => m.startsWith('data.window'))).toBe(true);
    const sizes = Object.fromEntries(
      [...win.querySelectorAll<HTMLElement>('[data-table-size]')].map((e) => [e.dataset['tableSize'], e.textContent]),
    );
    expect(sizes).toEqual({ cartas: '2 × 2', loja: '2 × 2', vazia: '0 × 0', grande: '1000 × 2', aninhada: '2 × 2' });
    const headers = within(screen.getByTestId('data-grid'))
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers).toEqual(['', 'Chave', 'Poder▾', 'Tipo▾']);
    expect((cellOf(0, 0) as HTMLInputElement).value).toBe('Ash');
    // só a célula ATIVA é um campo (`lightCells`): as outras são texto — rolar 1.000 linhas não cria campos
    expect(cellOf(0, 0).tagName).toBe('INPUT');
    expect(cellOf(0, 1).tagName).toBe('DIV');
    expect(cellOf(0, 1).textContent).toBe('13');
    // o foco (clique) põe o campo no lugar, com o foco e o texto todo marcado (digitar substitui)
    const c = focusCell(0, 1) as HTMLInputElement;
    expect(c.tagName).toBe('INPUT');
    expect(c.value).toBe('13');
    expect(document.activeElement).toBe(c);
    expect([c.selectionStart, c.selectionEnd]).toEqual([0, 2]);
    expect(cellOf(0, 0).tagName).toBe('DIV');
  });

  it('editar: digitar + Enter grava (1 entrada); Esc na edição cancela SEM fechar; Ctrl+Z desfaz no documento', async () => {
    const store = openStore();
    await openWindow(store, 'loja');
    const price = focusCell(1, 1);
    act(() => void fireEvent.change(price, { target: { value: '1,5' } }));
    const before = store.getState().history.past.length;
    key(price, 'Enter');
    expect((data(store, 'loja') as JsonValue[])[1]).toEqual({ name: 'Faca', price: 1.5 });
    expect(store.getState().history.past.length).toBe(before + 1);
    // número inválido: vermelho, não grava
    const again = focusCell(1, 1);
    act(() => void fireEvent.change(again, { target: { value: 'caro' } }));
    key(again, 'Enter');
    expect(again.getAttribute('aria-invalid')).toBe('true');
    expect((data(store, 'loja') as JsonValue[])[1]).toEqual({ name: 'Faca', price: 1.5 });
    key(again, 'Escape');
    expect(screen.queryByTestId('data-window')).not.toBeNull(); // a janela continua
    expect((cellOf(1, 1) as HTMLInputElement).value).toBe('1,5');
    // Ctrl+Z (navegando) desfaz
    key(cellOf(1, 1), 'z', { ctrlKey: true });
    expect((data(store, 'loja') as JsonValue[])[1]).toEqual({ name: 'Faca', price: 350 });
    // Esc navegando fecha a janela (como qualquer janela)
    key(cellOf(1, 1), 'Escape');
    await waitFor(() => expect(screen.queryByTestId('data-window')).toBeNull());
  });

  it('colar uma planilha numa tabela VAZIA = cabeçalho + chave, UMA entrada; Delete apaga a faixa', async () => {
    const store = openStore();
    await openWindow(store, 'vazia');
    const grid = screen.getByTestId('data-grid');
    expect(grid.textContent).toMatch(/Tabela vazia/);
    const before = store.getState().history.past.length;
    // a grade vazia recebe o colar na área do aviso
    const empty = grid.querySelector('[data-cell="empty"]') as HTMLElement;
    act(() => empty.focus());
    const tsv = 'Inimigo\tVida\tChefe\r\nRato\t10\tnão\r\nDragão\t120,5\tsim\r\n';
    act(() => void fireEvent.paste(empty, { clipboardData: { getData: () => tsv } }));
    expect(data(store, 'vazia')).toEqual({ Dragão: { Chefe: true, Vida: 120.5 }, Rato: { Chefe: false, Vida: 10 } });
    expect(store.getState().history.past.length).toBe(before + 1);
    const headers = within(screen.getByTestId('data-grid'))
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    // a ordem da planilha (Vida, Chefe): guardada em `columns` com a lógica da F6 no disco (`F6_ON_DISK`, ligada na
    // W13 onda 1); com a chave desligada a grade mostrava a alfabética e não escrevia `columns`
    expect(headers).toEqual(F6_ON_DISK ? ['', 'Chave', 'Vida▾', 'Chefe▾'] : ['', 'Chave', 'Chefe▾', 'Vida▾']);
    if (F6_ON_DISK)
      expect(store.getState().doc!.project.tables[2]!.columns?.map((c) => c.name)).toEqual(['Vida', 'Chefe']);
    else expect(store.getState().doc!.project.tables[2]!.columns).toBeUndefined();
    // a coluna sim/não vira caixa de marcar
    expect((cellOf(0, F6_ON_DISK ? 2 : 1) as HTMLInputElement).type).toBe('checkbox');
    // inserir e excluir linha
    act(() => cellOf(0, 0).focus());
    act(() => void fireEvent.click(screen.getByTestId('data-insert-row')));
    // a forma objeto grava as chaves em ordem (maiúsculas antes): a linha nova vai para o fim e ganha o foco
    expect(Object.keys(data(store, 'vazia') as object)).toEqual(['Dragão', 'Rato', 'nova linha']);
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset['cell']).toBe('2:0'));
    act(() => void fireEvent.click(screen.getByRole('button', { name: /^Excluir linha/ })));
    expect(Object.keys(data(store, 'vazia') as object)).toEqual(['Dragão', 'Rato']);
    expect(store.getState().history.past.length).toBe(before + 3);
  });

  it('colar por cima (Ctrl+V na grade) e Delete', async () => {
    const store = openStore();
    await openWindow(store, 'cartas');
    const c = focusCell(0, 1);
    const before = store.getState().history.past.length;
    act(() => void fireEvent.paste(c, { clipboardData: { getData: () => '20\tAr\r\n21\tÁgua\r\n22\tTerra\r\n' } }));
    expect(data(store, 'cartas')).toEqual({
      Ash: { Poder: 20, Tipo: 'Ar' },
      Bia: { Poder: 21, Tipo: 'Água' },
      'nova linha': { Poder: 22, Tipo: 'Terra' },
    });
    expect(store.getState().history.past.length).toBe(before + 1);
    // Shift+↓ e Delete: apaga o Poder das duas primeiras numa entrada
    const p = focusCell(0, 1);
    key(p, 'ArrowDown', { shiftKey: true });
    key(document.activeElement!, 'Delete');
    expect(data(store, 'cartas')).toMatchObject({ Ash: { Tipo: 'Ar' }, Bia: { Tipo: 'Água' } });
    expect((data(store, 'cartas') as Record<string, Record<string, JsonValue>>)['Ash']!['Poder']).toBeUndefined();
  });

  it('inserir linha foca a linha nova; o menu da coluna renomeia (barra com OK)', async () => {
    const store = openStore();
    await openWindow(store, 'cartas');
    act(() => cellOf(1, 0).focus());
    act(() => void fireEvent.click(screen.getByTestId('data-insert-row')));
    expect(Object.keys(data(store, 'cartas') as object)).toEqual(['Ash', 'Bia', 'nova linha']);
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset['cell']).toBe('2:0'));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Opções da coluna Poder' })));
    act(() => void fireEvent.click(screen.getByRole('menuitem', { name: 'Renomear coluna…' })));
    const input = screen.getByRole('textbox', { name: 'Novo nome da coluna "Poder"' });
    act(() => void fireEvent.change(input, { target: { value: 'Forca' } }));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'OK' })));
    expect((data(store, 'cartas') as Record<string, Record<string, JsonValue>>)['Ash']).toEqual({
      Forca: 13,
      Tipo: 'Fogo',
    });
  });

  it('a grade SEGUE A LINHA: Inserir linha → nome → Tab → valor escreve na linha nova (a chave reordena)', async () => {
    const store = openStore();
    await openWindow(store, 'cartas');
    act(() => cellOf(0, 0).focus());
    act(() => void fireEvent.click(screen.getByTestId('data-insert-row')));
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset['cell']).toBe('2:0'));
    // "Aaa" vem antes de "Ash": a linha vai para o topo — o Tab anda a partir de ONDE ELA FOI
    act(() => void fireEvent.change(document.activeElement!, { target: { value: 'Aaa' } }));
    key(document.activeElement!, 'Tab');
    expect(Object.keys(data(store, 'cartas') as object)).toEqual(['Aaa', 'Ash', 'Bia']);
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset['cell']).toBe('0:1'));
    act(() => void fireEvent.change(document.activeElement!, { target: { value: '99' } }));
    key(document.activeElement!, 'Enter');
    expect(data(store, 'cartas')).toEqual({
      Aaa: { Poder: 99 },
      Ash: { Poder: 13, Tipo: 'Fogo' },
      Bia: { Poder: 9, Tipo: 'Gelo' },
    });
    // Enter desce a partir da linha editada
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset['cell']).toBe('1:1'));
    // trocar a chave para o FIM ("Ash" → "Zeca") + Tab: o foco vai junto; o valor cai na Zeca, não na Bia
    act(() => cellOf(1, 0).focus());
    act(() => void fireEvent.change(cellOf(1, 0), { target: { value: 'Zeca' } }));
    key(cellOf(1, 0), 'Tab');
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset['cell']).toBe('2:1'));
    act(() => void fireEvent.change(document.activeElement!, { target: { value: '5' } }));
    key(document.activeElement!, 'Enter');
    expect(data(store, 'cartas')).toEqual({
      Aaa: { Poder: 99 },
      Bia: { Poder: 9, Tipo: 'Gelo' },
      Zeca: { Poder: 5, Tipo: 'Fogo' },
    });
    // a barra (Excluir linha) usa a linha seguida: trocar a chave e excluir apaga a linha certa
    act(() => cellOf(0, 0).focus());
    act(() => void fireEvent.change(cellOf(0, 0), { target: { value: 'Yuri' } }));
    act(() => void fireEvent.click(screen.getByRole('button', { name: /^Excluir linha/ })));
    expect(Object.keys(data(store, 'cartas') as object)).toEqual(['Bia', 'Zeca']);
  });

  it('F2 + Enter sem mudar nada NÃO grava; valor composto (objeto, lista de objetos) é só leitura', async () => {
    const store = openStore();
    await openWindow(store, 'aninhada');
    const before = store.getState().history.past.length;
    const original = data(store, 'aninhada');
    // ataques (lista de objetos) e obs (número numa coluna de texto, porque há "fraco")
    for (const col of [1, 2]) {
      const c = focusCell(0, col);
      key(c, 'F2');
      key(document.activeElement!, 'Enter');
    }
    expect(data(store, 'aninhada')).toBe(original);
    expect(store.getState().history.past.length).toBe(before);
    // a célula composta não edita: digitar não muda nada
    const comp = focusCell(0, 1) as HTMLInputElement;
    expect(comp.readOnly).toBe(true);
    expect(comp.getAttribute('aria-label')).toMatch(/só leitura/);
    // o número continua número depois de olhar a célula (clique duplo + sair)
    act(() => void fireEvent.doubleClick(cellOf(0, 2)));
    act(() => cellOf(1, 2).focus());
    expect((data(store, 'aninhada') as Record<string, Record<string, JsonValue>>)['chefe']!['obs']).toBe(7);
    expect(store.getState().history.past.length).toBe(before);
  });

  it('renomear tabela (Enter) e desfazer o renomear: o foco fica na GRADE (Ctrl+Y refaz dali)', async () => {
    const store = openStore();
    await openWindow(store, 'cartas');
    focusCell(1, 1);
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Renomear…' })));
    const input = screen.getByRole('textbox', { name: 'Novo nome da tabela' });
    act(() => void fireEvent.change(input, { target: { value: 'cartas2' } }));
    key(input, 'Enter');
    expect(store.getState().doc!.project.tables.map((t) => t.id)).toContain('cartas2');
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset['cell']).toBeDefined());
    expect(screen.getByTestId('data-grid').contains(document.activeElement)).toBe(true);
    // Ctrl+Z na grade desfaz o renomear (a tabela mostrada troca): o foco continua numa grade
    key(document.activeElement!, 'z', { ctrlKey: true });
    expect(store.getState().doc!.project.tables.map((t) => t.id)).toContain('cartas');
    await waitFor(() => expect(screen.getByTestId('data-grid').contains(document.activeElement)).toBe(true));
    key(document.activeElement!, 'y', { ctrlKey: true });
    expect(store.getState().doc!.project.tables.map((t) => t.id)).toContain('cartas2');
    // cancelar o renomear (Esc) também devolve o foco à grade
    await waitFor(() => expect(screen.getByTestId('data-grid').contains(document.activeElement)).toBe(true));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Renomear…' })));
    key(screen.getByRole('textbox', { name: 'Novo nome da tabela' }), 'Escape');
    await waitFor(() => expect(screen.getByTestId('data-grid').contains(document.activeElement)).toBe(true));
  });

  it('Importar .csv do Excel em português (Windows-1252): os acentos chegam certos', async () => {
    const store = openStore();
    const win = await openWindow(store);
    // "Nome;Preço;Descrição / Maçã;1,5;Fruta doce / Pão;2;Fresquinho" em Windows-1252 (1 byte por letra acentuada)
    const text = 'Nome;Preço;Descrição\r\nMaçã;1,5;Fruta doce\r\nPão;2;Fresquinho\r\n';
    const bytes = Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
    const file = new File([bytes], 'Itens da loja.csv', { type: 'text/csv' });
    const input = win.querySelector('[data-testid="data-import-file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    act(() => void fireEvent.change(input));
    await waitFor(() => expect(data(store, 'Itens_da_loja')).toBeDefined());
    expect(data(store, 'Itens_da_loja')).toEqual({
      Maçã: { Descrição: 'Fruta doce', Preço: 1.5 },
      Pão: { Descrição: 'Fresquinho', Preço: 2 },
    });
  });

  it('virtualização: a tabela de 1.000 linhas põe só as visíveis no DOM; Ctrl+End vai à última', async () => {
    const store = openStore();
    await openWindow(store, 'grande');
    const grid = screen.getByTestId('data-grid');
    const rendered = grid.querySelectorAll('[role="row"]').length;
    expect(rendered).toBeGreaterThan(5);
    expect(rendered).toBeLessThan(80);
    const c = focusCell(0, 1);
    key(c, 'End', { ctrlKey: true });
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset['cell']).toBe('999:2'));
  });
});

describe('Pesquisar comandos (L05 i)', () => {
  it('"tabela", "dados", "planilha" acham Dados entre os 3 primeiros (o comando REAL)', () => {
    const reg = createRegistry();
    expect(reg.get('game.data')?.pending).toBeUndefined();
    const index = buildSearchIndex(reg, createControlRegistry());
    for (const q of ['tabela', 'dados', 'planilha', 'Tabelas', 'csv'])
      expect([q, searchEntries(index, q, 3).map((e) => e.id)]).toEqual([q, expect.arrayContaining(['game.data'])]);
  });
});
