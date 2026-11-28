/**
 * E09 — o app inteiro (happy-dom + Fluent) com a fixture: F2, começar a digitar e duplo clique
 * montam o editor de texto NO LUGAR (camada `text` do palco, texto renderizado escondido); Esc sai
 * e grava; os botões da faixa (Negrito, Centralizar, Fonte, Tamanho) agem na forma inteira sem
 * edição e na seleção de texto com edição.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ShapeObject, TextBody } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/app/App.tsx';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { activeTextSession } from '../src/text/active.ts';
import type { TextEditSession } from '../src/text/session.ts';
import { fixtureSource, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });

/**
 * Abrir o app inteiro sob a carga do portão (outros agentes): medido 25–50 s; o `describe` tem 180 s e
 * a espera da abertura usa quase tudo (só pega travamento — o desempenho é medido no Edge).
 */
const OPEN_TIMEOUT_MS = 90_000;

const SLIDE = 'demo.s257';
const BOX = 'demo.s257/5';
const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

async function openBox(): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(
    <App store={store} initial={{ source: fixtureSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />,
  );
  await waitFor(() => expect(opened).toBe(true), { timeout: OPEN_TIMEOUT_MS });
  await screen.findByTestId('editor-shell', {}, { timeout: OPEN_TIMEOUT_MS });
  act(() => {
    store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [BOX] });
    store.getState().setView({ focus: 'canvas' });
  });
  await waitFor(
    () => expect(screen.getByTestId('slide-canvas').querySelector(`.nv-slide[data-nv-slide="${SLIDE}"]`)).toBeTruthy(),
    { timeout: OPEN_TIMEOUT_MS },
  );
  return store;
}

const textOf = (store: EditorStore): TextBody => (readObject(store.getState().doc!, SLIDE, BOX) as ShapeObject).text!;
const plain = (b: TextBody): string => b.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('¶');
const session = (store: EditorStore) => activeTextSession(store) as TextEditSession | null;

afterEach(() => cleanup());

// Montar o app inteiro (Fluent + render) com 70+ processos `node` de outras tarefas na máquina leva
// 25–50 s por caso (medido 14/10: casos estouraram os 30 s do projeto e o `waitFor` de 15 s no
// portão; sozinhos passam). Não é critério de desempenho (esse é o cenário do Edge): o limite aqui só
// pega travamento.
describe('edição no lugar (app)', { timeout: 180_000 }, () => {
  it('F2 monta o editor no palco (texto renderizado escondido); digitar + Esc grava e sai', async () => {
    const store = await openBox();
    act(() => void fireEvent.keyDown(window, { key: 'F2' }));
    await waitFor(() => expect(session(store)).not.toBeNull());
    const layer = screen.getByTestId('slide-canvas').querySelector('[data-layer="text"]')!;
    const editor = layer.querySelector('.nv-text-editor') as HTMLElement;
    expect(editor).toBeTruthy();
    expect(editor.getAttribute('contenteditable')).toBe('true');
    expect(layer.querySelector(`[data-text-edit="${BOX}"]`)).toBeTruthy();
    expect(document.head.querySelector(`style[data-nv-text-edit="${BOX}"]`)).toBeTruthy();
    // F2 = tudo selecionado: digitar substitui
    const s = session(store)!;
    act(() => s.view.dispatch(s.view.state.tr.insertText('Trocado')));
    act(() => void fireEvent.keyDown(editor, { key: 'Escape' }));
    expect(session(store)).toBeNull();
    expect(store.getState().view.editingText).toBeNull();
    expect(plain(textOf(store))).toBe('Trocado');
    expect(store.getState().selection.objects).toEqual([BOX]);
    // o texto renderizado volta a aparecer quando o palco remonta com o texto NOVO (sem piscar o antigo)
    await waitFor(() => expect(document.head.querySelector(`style[data-nv-text-edit="${BOX}"]`)).toBeNull());
    await waitFor(() =>
      expect(screen.getByTestId('slide-canvas').querySelector(`.nv-o[data-nv-id="${BOX}"] .nv-text`)?.textContent).toBe(
        'Trocado',
      ),
    );
    // Ctrl+Z (no palco) devolve o texto
    act(() => void fireEvent.keyDown(window, { key: 'z', ctrlKey: true }));
    expect(plain(textOf(store))).toBe('Ana: Isto é uma fala de teste.\nSegunda linha.');
  });

  it('começar a digitar com a forma selecionada substitui o texto dela', async () => {
    const store = await openBox();
    const canvas = screen.getByTestId('slide-canvas');
    act(() => void fireEvent.keyDown(canvas, { key: 'O' }));
    await waitFor(() => expect(session(store)).not.toBeNull());
    const s = session(store)!;
    act(() => s.view.dispatch(s.view.state.tr.insertText('i!')));
    act(() => store.getState().flushPending());
    expect(plain(textOf(store))).toBe('Oi!');
  });

  it('duplo clique numa forma (evento no PALCO, como no Edge com a captura do ponteiro) entra na edição dela', async () => {
    const store = await openBox();
    act(() => store.getState().select({ objects: [] }));
    const canvas = screen.getByTestId('slide-canvas');
    // escala do palco (a camada do render tem `scale(z)`); a página do slide começa em 0,0 no happy-dom
    const layer = canvas.querySelector<HTMLElement>(`[data-slide="${SLIDE}"] > div`)!;
    const z = Number(/scale\(([\d.]+)\)/.exec(layer.style.transform)?.[1] ?? '1');
    // fora de qualquer forma: nada
    act(() => void fireEvent.dblClick(canvas, { clientX: 500 * z, clientY: 200 * z }));
    expect(store.getState().view.editingText).toBeNull();
    // no meio da caixa de fala (40, 380, 880 × 130 pt)
    act(() => void fireEvent.dblClick(canvas, { clientX: 480 * z, clientY: 445 * z }));
    await waitFor(() => expect(session(store)).not.toBeNull());
    expect(store.getState().view.editingText).toBe(BOX);
    expect(store.getState().selection.objects).toEqual([BOX]);
  });

  it('faixa sem edição: Negrito e Centralizar na forma inteira (um desfazer cada)', async () => {
    const store = await openBox();
    const bold = screen.getAllByRole('button', { name: 'Negrito' })[0]!;
    await waitFor(() => expect(bold.getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(bold);
    expect(textOf(store).paragraphs[0]!.runs.every((r) => r.bold === true)).toBe(true);
    expect(store.getState().undoLabel()).toBe('Negrito');
    fireEvent.click(screen.getAllByRole('button', { name: 'Centralizar' })[0]!);
    expect(textOf(store).paragraphs[0]!.align).toBe('ctr');
    expect(store.getState().history.past).toHaveLength(2);
  });

  it('faixa com edição: Negrito só na seleção de texto; Fonte e Tamanho pelos controles', async () => {
    const store = await openBox();
    act(() => void fireEvent.keyDown(window, { key: 'F2' }));
    await waitFor(() => expect(session(store)).not.toBeNull());
    const s = session(store)!;
    // seleciona só "Ana"
    act(() => {
      const { TextSelection } = require('@tiptap/pm/state') as typeof import('@tiptap/pm/state');
      s.view.dispatch(s.view.state.tr.setSelection(TextSelection.create(s.view.state.doc, 1, 4)));
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Negrito' })[0]!); // "Ana: " já é negrito → desliga
    const runs = textOf(store).paragraphs[0]!.runs;
    expect(runs[0]).toMatchObject({ text: 'Ana', color: '#00B0F0' });
    expect(runs[0]!.bold).toBeUndefined();
    expect(runs[1]).toMatchObject({ text: ': ', bold: true });
    // Tamanho da Fonte: digitar "28" + Enter
    const size = document.querySelector(
      '[data-control="font.size"] input, input[data-control="font.size"]',
    ) as HTMLInputElement;
    expect(size).toBeTruthy();
    act(() => void fireEvent.change(size, { target: { value: '28' } }));
    act(() => void fireEvent.keyDown(size, { key: 'Enter' }));
    expect(textOf(store).paragraphs[0]!.runs[0]).toMatchObject({ text: 'Ana', size: 28 });
    // Fonte: "Arial" + Enter → a substituta livre entra no projeto
    const font = document.querySelector(
      '[data-control="font.family"] input, input[data-control="font.family"]',
    ) as HTMLInputElement;
    act(() => void fireEvent.change(font, { target: { value: 'Arial' } }));
    act(() => void fireEvent.keyDown(font, { key: 'Enter' }));
    expect(textOf(store).paragraphs[0]!.runs[0]).toMatchObject({ text: 'Ana', font: 'Arial' });
    expect(store.getState().doc!.project.fonts.substitutions['Arial']).toMatchObject({ family: 'Arimo' });
    expect(session(store)).not.toBeNull(); // a edição continua
  });
});
