/**
 * F6 — L05: o painel **Variáveis** em GRADE (happy-dom): teclado de planilha (setas, Tab, Enter, F2, Esc, Ctrl+Z na
 * história do documento), renomear pela célula, COLAR várias linhas do Excel = várias variáveis numa entrada (nome
 * inválido fica VERMELHO e não grava — o `variableNameProblem` do E11), filtros, "Itens de", "Valor agora" com a
 * prévia aberta (o `Game.setVar` do modo dev) e a coluna Usos.
 */
import { FluentProvider } from '@fluentui/react-components';
import type { Game } from '@vnbobo/runtime';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorEnvProvider } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { addVariable } from '../src/doc/commands/variables.ts';
import { createDoc, hydrateData } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { VariablesPane } from '../src/panes/variables/VariablesPane.tsx';
import { clearPreviewGame, setPreviewGame } from '../src/preview/current-game.ts';
import { syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());

function openStore(): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  const { project, sections } = syntheticProject();
  project.tables = [{ id: 'itens', file: 'data/itens.json' }];
  project.variables.push({ name: 'nome', type: 'string', initial: 'Ana', scope: 'chapter', chapter: 'a' });
  store.getState().open(hydrateData(createDoc(project, sections), { itens: { chave: { nome: 'Chave' } } }), 'teste');
  return store;
}

function mount(store: EditorStore): HTMLElement {
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={{ store, source: null, assets: null }}>
        <div style={{ height: 600 }}>
          <VariablesPane />
        </div>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return screen.getByTestId('variables-pane');
}

const cell = (pane: HTMLElement, row: number, col: number): HTMLElement =>
  pane.querySelector(`[data-cell="${row}:${col}"]`) as HTMLElement;
const key = (el: HTMLElement, k: string, mods: Partial<KeyboardEventInit> = {}) =>
  act(() => void fireEvent.keyDown(el, { key: k, ...mods }));
const vars = (store: EditorStore) => store.getState().doc!.project.variables;
const active = () => document.activeElement as HTMLElement;

describe('Variáveis em grade', () => {
  it('uma linha por variável com Nome, Tipo, Valor inicial, Vale para, Capacidade, Itens de, Descrição, Usos', () => {
    const store = openStore();
    const pane = mount(store);
    const grid = within(pane).getByRole('grid', { name: 'Variáveis' });
    const headers = within(grid)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers).toEqual([
      'Nome',
      'Tipo',
      'Valor inicial',
      'Vale para',
      'Capacidade',
      'Itens de',
      'Descrição',
      'Usos',
      '',
    ]);
    expect((cell(pane, 0, 0) as HTMLInputElement).value).toBe('money');
    expect((cell(pane, 1, 0) as HTMLInputElement).value).toBe('nome');
    expect((cell(pane, 1, 3) as HTMLSelectElement).value).toBe('chapter:a');
    expect(cell(pane, 0, 7).textContent).toBe('2'); // usos de money no sintético
    // capacidade/itens só em lista
    expect((cell(pane, 0, 4) as HTMLInputElement).readOnly).toBe(true);
  });

  it('teclado de planilha: setas/Tab movem, F2 edita, Enter confirma e desce, Esc cancela, Ctrl+Z desfaz', () => {
    const store = openStore();
    const pane = mount(store);
    const first = cell(pane, 0, 0);
    act(() => first.focus());
    key(first, 'ArrowDown');
    expect(active().dataset['cell']).toBe('1:0');
    key(active(), 'Tab');
    expect(active().dataset['cell']).toBe('1:1');
    key(active(), 'Tab', { shiftKey: true });
    key(active(), 'ArrowUp');
    expect(active().dataset['cell']).toBe('0:0');
    // F2 edita o nome; Enter confirma (renomear = 1 entrada) e desce
    key(active(), 'F2');
    act(() => void fireEvent.change(active(), { target: { value: 'dinheiro' } }));
    const entries = store.getState().history.past.length;
    key(active(), 'Enter');
    expect(vars(store)[0]).toMatchObject({ name: 'dinheiro', aliases: ['money'] });
    expect(store.getState().history.past.length).toBe(entries + 1);
    expect(active().dataset['cell']).toBe('1:0');
    // digitar por cima e Esc: nada muda
    act(() => void fireEvent.change(active(), { target: { value: 'outro' } }));
    key(active(), 'Escape');
    expect(vars(store)[1]!.name).toBe('nome');
    expect((active() as HTMLInputElement).value).toBe('nome');
    // Ctrl+Z na grade desfaz NO DOCUMENTO
    key(active(), 'z', { ctrlKey: true });
    expect(vars(store)[0]!.name).toBe('money');
  });

  it('ordenada POR NOME, renomear muda a linha de lugar: a grade SEGUE a variável (Tab Tab = o valor DELA)', async () => {
    const store = openStore();
    store.getState().dispatch(addVariable, { name: 'cards', type: 'number', initial: 1 });
    const pane = mount(store);
    act(() => void fireEvent.click(within(pane).getByRole('combobox', { name: 'Ordenar' })));
    act(() => void fireEvent.click(screen.getByRole('option', { name: 'Por nome' })));
    await waitFor(() => expect((cell(pane, 0, 0) as HTMLInputElement).value).toBe('cards'));
    expect([1, 2].map((r) => (cell(pane, r, 0) as HTMLInputElement).value)).toEqual(['money', 'nome']);
    const c = cell(pane, 0, 0);
    act(() => c.focus());
    act(() => void fireEvent.change(c, { target: { value: 'zcards' } }));
    key(c, 'Tab');
    // "zcards" foi para o fim: o foco foi junto (Tipo da zcards), não para o Tipo de "money"
    await waitFor(() => expect(active().dataset['cell']).toBe('2:1'));
    expect((cell(pane, 2, 0) as HTMLInputElement).value).toBe('zcards');
    key(active(), 'Tab');
    expect(active().dataset['cell']).toBe('2:2');
    act(() => void fireEvent.change(active(), { target: { value: '99' } }));
    key(active(), 'Enter');
    const byName = Object.fromEntries(vars(store).map((v) => [v.name, v.initial]));
    expect(byName).toMatchObject({ zcards: 99, money: 0 });
  });

  it('valor inicial com o milhar do Excel em português: "1.500" = 1500 (não 1,5)', () => {
    const store = openStore();
    const pane = mount(store);
    const c = cell(pane, 0, 2);
    act(() => c.focus());
    act(() => void fireEvent.change(c, { target: { value: '1.500' } }));
    key(c, 'Enter');
    expect(vars(store)[0]!.initial).toBe(1500);
  });

  it('nome que não serve fica vermelho e NÃO grava (a célula segura o foco)', () => {
    const store = openStore();
    const pane = mount(store);
    const c = cell(pane, 1, 0);
    act(() => c.focus());
    act(() => void fireEvent.change(c, { target: { value: 'meu nome' } }));
    key(c, 'Enter');
    expect(vars(store)[1]!.name).toBe('nome');
    expect(c.getAttribute('aria-invalid')).toBe('true');
    expect(within(pane).getByRole('alert').textContent).toMatch(/sem espaço/);
    expect(active()).toBe(c);
  });

  it('COLAR várias linhas = várias variáveis numa entrada; nome inválido fica vermelho e não grava', () => {
    const store = openStore();
    const pane = mount(store);
    const tsv =
      'Placar\tNúmero\t0\tJogo todo\nNomeHeroi\tTexto\tAna\tCapítulo: A\n1x\tNúmero\t3\nmochila\tLista\tchave; mapa\t\t8\titens\tA mochila\n';
    const before = store.getState().history.past.length;
    act(() => {
      fireEvent.paste(within(pane).getByLabelText('Nome da nova variável'), {
        clipboardData: { getData: () => tsv },
      });
    });
    const names = vars(store).map((v) => v.name);
    expect(names).toEqual(['money', 'nome', 'Placar', 'NomeHeroi', 'mochila']);
    expect(store.getState().history.past.length).toBe(before + 1); // UMA entrada
    expect(vars(store)[3]).toMatchObject({ type: 'string', initial: 'Ana', scope: 'chapter', chapter: 'a' });
    expect(vars(store)[4]).toMatchObject({
      type: 'list',
      initial: ['chave', 'mapa'],
      max: 8,
      itemTable: 'itens',
      description: 'A mochila',
    });
    // a linha do "1x" fica embaixo, vermelha, fora do projeto
    const draft = cell(pane, 5, 0) as HTMLInputElement;
    expect(draft.value).toBe('1x');
    expect(draft.getAttribute('aria-invalid')).toBe('true');
    expect(draft.title).toMatch(/não comece com número/);
    expect(store.getState().messages.at(-1)?.text).toMatch(/1 linha colada tem nome que não serve/);
    // corrigir o nome cria a variável (e a linha vermelha some)
    act(() => draft.focus());
    act(() => void fireEvent.change(draft, { target: { value: 'x1' } }));
    key(draft, 'Enter');
    expect(vars(store).map((v) => v.name)).toEqual(['money', 'nome', 'Placar', 'NomeHeroi', 'mochila', 'x1']);
    expect(vars(store)[5]).toMatchObject({ type: 'number', initial: 3 });
    // colar NA GRADE por cima: muda as descrições das duas primeiras numa entrada
    const desc = cell(pane, 0, 6);
    act(() => desc.focus());
    const mid = store.getState().history.past.length;
    act(() => {
      fireEvent.paste(desc, { clipboardData: { getData: () => 'Dinheiro\r\nNome do herói\r\n' } });
    });
    expect(
      vars(store)
        .slice(0, 2)
        .map((v) => v.description),
    ).toEqual(['Dinheiro', 'Nome do herói']);
    expect(store.getState().history.past.length).toBe(mid + 1);
  });

  it('Ctrl+C copia a faixa como TSV (Shift+setas estendem)', () => {
    const store = openStore();
    const pane = mount(store);
    const c = cell(pane, 0, 0);
    act(() => c.focus());
    key(c, 'ArrowDown', { shiftKey: true });
    key(active(), 'ArrowRight', { shiftKey: true });
    let copied = '';
    act(() => {
      fireEvent.copy(active(), { clipboardData: { setData: (_: string, v: string) => (copied = v) } });
    });
    expect(copied).toBe('money\tnumber\r\nnome\tstring\r\n');
  });

  it('filtros: sem uso, do capítulo; "Itens de" só em lista; Delete apaga a descrição', async () => {
    const store = openStore();
    const pane = mount(store);
    act(() => void fireEvent.click(within(pane).getByRole('combobox', { name: 'Mostrar' })));
    act(() => void fireEvent.click(screen.getByRole('option', { name: 'Sem uso' })));
    await waitFor(() => expect((cell(pane, 0, 0) as HTMLInputElement).value).toBe('nome'));
    expect(cell(pane, 1, 0)).toBeNull();
    // uma lista pode ganhar "Itens de"
    act(() => void fireEvent.change(cell(pane, 0, 1), { target: { value: 'list' } }));
    expect(vars(store)[1]).toMatchObject({ type: 'list', initial: [] });
    act(() => void fireEvent.change(cell(pane, 0, 5), { target: { value: 'itens' } }));
    expect(vars(store)[1]!.itemTable).toBe('itens');
    // descrição e Delete
    const d = cell(pane, 0, 6);
    act(() => d.focus());
    act(() => void fireEvent.change(d, { target: { value: 'Nome do jogador' } }));
    key(d, 'Enter');
    expect(vars(store)[1]!.description).toBe('Nome do jogador');
    const d2 = cell(pane, 0, 6);
    act(() => d2.focus());
    key(d2, 'Delete');
    expect(vars(store)[1]!.description).toBeUndefined();
  });

  it('"Valor agora" com a prévia aberta: mostra o valor do jogo e muda pelo setVar (não o projeto)', async () => {
    const store = openStore();
    const pane = mount(store);
    expect(within(pane).queryByRole('columnheader', { name: 'Valor agora' })).toBeNull();
    const setVar = vi.fn();
    const game = { state: { vars: { money: 42, nome: 'Bia' } }, setVar } as unknown as Game;
    act(() => setPreviewGame(game));
    try {
      await waitFor(() => expect(within(pane).getByRole('columnheader', { name: 'Valor agora' })).toBeTruthy());
      expect((cell(pane, 0, 8) as HTMLInputElement).value).toBe('42');
      const c = cell(pane, 0, 8);
      act(() => c.focus());
      act(() => void fireEvent.change(c, { target: { value: '7' } }));
      key(c, 'Enter');
      expect(setVar).toHaveBeenCalledWith('money', 7);
      expect(vars(store)[0]!.initial).toBe(0); // o projeto não muda
    } finally {
      act(() => clearPreviewGame(game));
    }
  });

  it('"Valor agora" com a partida AINDA não começada (o runtime lança ao ler `state`): a grade não quebra', async () => {
    const store = openStore();
    const pane = mount(store);
    const game = {
      get state(): never {
        throw new Error('jogo ainda não começou');
      },
      setVar: vi.fn(),
    } as unknown as Game;
    act(() => setPreviewGame(game));
    try {
      await waitFor(() => expect(within(pane).getByRole('columnheader', { name: 'Valor agora' })).toBeTruthy());
      expect((cell(pane, 0, 8) as HTMLInputElement).value).toBe('');
      expect((cell(pane, 0, 0) as HTMLInputElement).value).toBe('money');
    } finally {
      act(() => clearPreviewGame(game));
    }
  });

  it('Usos: o número abre a lista; Excluir com uso é recusado e mostra onde', () => {
    const store = openStore();
    const pane = mount(store);
    act(() => void fireEvent.click(pane.querySelector('[data-variable-uses="money"]') as HTMLElement));
    expect(within(pane).getByTestId('variable-uses-money').textContent).toMatch(/Slide 1: ao entrar/);
    act(() => void fireEvent.click(pane.querySelector('[data-variable-delete="money"]') as HTMLElement));
    expect(store.getState().messages.at(-1)?.text).toMatch(/é usada em 2 lugares/);
    act(() => void fireEvent.click(pane.querySelector('[data-variable-delete="nome"]') as HTMLElement));
    expect(vars(store).map((v) => v.name)).toEqual(['money']);
  });
});
