/**
 * E06 — o app inteiro (happy-dom + Fluent) com a fixture: Organizar com ÍCONES (pedido 2 do E03) e o
 * Alinhar ▾ de verdade; Agrupar/Desagrupar pelo atalho; os eventos NATIVOS copy/paste do documento
 * (Ctrl+C/Ctrl+V deixam a tecla com o navegador) copiam e colam objetos e slides; num campo de texto
 * o navegador fica com o evento; Selecionar ▾ e o menu do objeto têm os itens do E06; a camada de
 * guias desenha as guias fixas e as réguas.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../src/app/App.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { CLIP_MIME, parsePackage } from '../src/clipboard/package.ts';
import { orderedSlideIds } from '../src/doc/model.ts';
import { childrenOf, readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { fixtureSource, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });

const OPEN_TIMEOUT_MS = 90_000;
const SLIDE = 'demo.s257';
const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

async function openApp(): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(
    <App store={store} initial={{ source: fixtureSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />,
  );
  await waitFor(() => expect(opened).toBe(true), { timeout: OPEN_TIMEOUT_MS });
  await screen.findByTestId('editor-shell', {}, { timeout: OPEN_TIMEOUT_MS });
  act(() => {
    store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [] });
    store.getState().setView({ focus: 'canvas' });
  });
  return store;
}

/** `DataTransfer` mínimo (happy-dom não preenche `clipboardData` nos eventos sintéticos). */
function transfer(initial: Record<string, string> = {}): DataTransfer {
  const data = new Map(Object.entries(initial));
  return {
    getData: (t: string) => data.get(t) ?? '',
    setData: (t: string, v: string) => void data.set(t, v),
    files: [] as unknown as FileList,
    types: [...data.keys()],
  } as unknown as DataTransfer;
}

function clipboardEvent(
  type: 'copy' | 'cut' | 'paste',
  data: DataTransfer,
  target: EventTarget = document.body,
): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: data });
  act(() => void target.dispatchEvent(e));
  return e;
}

/**
 * Menus do Fluent animam ao fechar e desmontar no meio CANCELA a animação: no navegador a promessa
 * `finished` cancelada nasce tratada, no happy-dom não (a mesma conta do `app-window.test.tsx`).
 */
beforeAll(() => {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
});

afterEach(() => cleanup());

describe('área de transferência e Organizar no app', { timeout: 240_000 }, () => {
  it('faixa, atalhos, eventos nativos de copiar/colar, menus e guias', async () => {
    const store = await openApp();
    // --- Organizar: botões com ícone (a faixa encolhida mostra só o ícone) e o Alinhar ▾ real --------
    const reg = createRegistry();
    for (const id of [
      'object.front',
      'object.back',
      'object.forward',
      'object.backward',
      'object.group',
      'object.ungroup',
    ])
      expect(reg.get(id)?.icon, id).toBeDefined();
    expect(reg.get('clipboard.paste')?.pending).toBeUndefined();
    const align = document.querySelector('[data-control="arrange.align"]') as HTMLElement | null;
    expect(align).toBeTruthy();
    // --- Ctrl+G / Ctrl+Shift+G (a tecla é do editor) -------------------------------------------------
    act(() => store.getState().select({ objects: ['demo.s257/5', 'demo.s257/9'] }));
    act(() => void fireEvent.keyDown(window, { key: 'g', ctrlKey: true }));
    const group = store.getState().selection.objects[0]!;
    expect(readObject(store.getState().doc!, SLIDE, group)?.kind).toBe('group');
    act(() => void fireEvent.keyDown(window, { key: 'G', ctrlKey: true, shiftKey: true }));
    expect(store.getState().selection.objects).toEqual(['demo.s257/5', 'demo.s257/9']);
    expect(readObject(store.getState().doc!, SLIDE, group)).toBeNull();
    // --- Alinhar ▾ › Alinhar à Esquerda (aos selecionados) -------------------------------------------
    act(() => void fireEvent.click(align!));
    const left = await screen.findByRole('menuitem', { name: /Alinhar à Esquerda/ });
    act(() => void fireEvent.click(left));
    expect(readObject(store.getState().doc!, SLIDE, 'demo.s257/5')!.x).toBe(20);
    expect(readObject(store.getState().doc!, SLIDE, 'demo.s257/9')!.x).toBe(20);
    // --- Ctrl+C não é segurado pelo editor (o navegador dispara o evento nativo) ----------------------
    const down = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true });
    act(() => void window.dispatchEvent(down));
    expect(down.defaultPrevented).toBe(false);
    // --- evento nativo copy → pacote no clipboardData; paste → colado (deslocado no mesmo slide) -------
    act(() => store.getState().select({ objects: ['demo.s257/9'] }));
    const data = transfer();
    const copy = clipboardEvent('copy', data);
    expect(copy.defaultPrevented).toBe(true);
    const pkg = parsePackage(data.getData('text/plain'))!;
    expect(pkg.kind).toBe('objects');
    expect(data.getData(CLIP_MIME)).toBe(data.getData('text/plain'));
    const before = childrenOf(store.getState().doc!, SLIDE, null).length;
    clipboardEvent('paste', data);
    await waitFor(() => expect(childrenOf(store.getState().doc!, SLIDE, null).length).toBe(before + 1));
    const pasted = store.getState().selection.objects[0]!;
    expect(readObject(store.getState().doc!, SLIDE, pasted)!.x).toBe(32); // 20 + 12
    // --- slides: foco nas miniaturas, copy → paste depois do ativo ----------------------------------
    act(() => store.getState().setView({ focus: 'slides' }));
    const slideData = transfer();
    clipboardEvent('copy', slideData);
    expect(parsePackage(slideData.getData('text/plain'))!.kind).toBe('slides');
    const count = orderedSlideIds(store.getState().doc!.project).length;
    clipboardEvent('paste', slideData);
    await waitFor(() => expect(orderedSlideIds(store.getState().doc!.project).length).toBe(count + 1));
    // --- campo de texto: o navegador copia o texto (o editor não mexe) ------------------------------
    const input = document.createElement('input');
    document.body.appendChild(input);
    const textData = transfer();
    const typed = clipboardEvent('copy', textData, input);
    expect(typed.defaultPrevented).toBe(false);
    expect(textData.getData('text/plain')).toBe('');
    input.remove();
    // --- Colar Especial (Ctrl+Alt+V): janela MODAL com as duas opções; Cancelar fecha --------------
    act(() => store.getState().setView({ focus: 'canvas' }));
    act(() => void fireEvent.keyDown(window, { key: 'v', ctrlKey: true, altKey: true }));
    const special = await screen.findByTestId('paste-special');
    expect(store.getState().view.modals.some((m) => m.startsWith('clipboard.pasteSpecial'))).toBe(true);
    // a janela fica ACESSÍVEL (antes, intermitente: a superfície do Fluent ficava `aria-hidden` com o
    // foco nela mesma) e o foco vai para a opção marcada
    await waitFor(() => expect(within(special).getAllByRole('radio')).toHaveLength(2), { timeout: 10_000 });
    await waitFor(() => expect(document.activeElement).toBe(within(special).getAllByRole('radio')[0]));
    const cancel = await waitFor(() => within(special).getByRole('button', { name: 'Cancelar' }), { timeout: 10_000 });
    act(() => void fireEvent.click(cancel));
    await waitFor(() => expect(store.getState().view.modals).toEqual([]));
    // --- menus: Selecionar ▾ e o do objeto -----------------------------------------------------------
    expect(menuItems('selectMenu').map((i) => i.command)).toContain('select.similar');
    expect(menuItems('object').map((i) => i.command)).toEqual(
      expect.arrayContaining(['clipboard.cut', 'clipboard.copy', 'clipboard.paste', 'object.group', 'select.similar']),
    );
    expect(menuItems('canvas').map((i) => i.command)).toEqual(
      expect.arrayContaining(['clipboard.paste', 'view.guides']),
    );
    // --- guias fixas e réguas na camada do palco ------------------------------------------------------
    act(() => {
      store.getState().setView({ focus: 'canvas' });
      store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: ['demo.s257/5'] });
      store.getState().setView({ guides: true, rulers: true });
    });
    const canvas = screen.getByTestId('slide-canvas');
    await waitFor(() => expect(canvas.querySelectorAll('[data-fixed-guide]').length).toBe(2));
    expect(canvas.querySelector('[data-guides="rulers"]')).toBeTruthy();
    expect(within(canvas).queryAllByText('0').length).toBeGreaterThanOrEqual(2); // o 0 no centro das duas réguas
  });
});
