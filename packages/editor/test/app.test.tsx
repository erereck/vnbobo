/**
 * O app inteiro em happy-dom com a fixture sintética: faixa de opções, miniaturas, palco,
 * barra de status, atalhos (Ctrl+D/Z/Y) e painel de seleção.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// esperas folgadas: o app inteiro em happy-dom custa 3–10 s por teste numa máquina ociosa e passou
// dos 30 s com o portão disputando a CPU com outros agentes (13/10: 6 arquivos de app em paralelo)
configure({ asyncUtilTimeout: 60_000 });
vi.setConfig({ testTimeout: 120_000 });
import { App } from '../src/app/App.tsx';
import { orderedSlideIds } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { fixtureSource, seqUlid } from './support.ts';

const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

async function openFixture() {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(
    <App store={store} initial={{ source: fixtureSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />,
  );
  await waitFor(() => expect(opened).toBe(true));
  await screen.findByTestId('editor-shell');
  return store;
}

const slideCount = (store: ReturnType<typeof createEditorStore>) =>
  orderedSlideIds(store.getState().doc!.project).length;

afterEach(() => cleanup());

describe('editor (app)', () => {
  it('abre a fixture: faixa com as abas do PowerPoint, miniaturas, palco e status', async () => {
    const store = await openFixture();
    for (const tab of [
      'Página Inicial',
      'Inserir',
      'Desenhar',
      'Design',
      'Transições',
      'Animações',
      'Apresentação de Slides',
      'Jogo',
      'Exibir',
    ]) {
      expect(screen.getByRole('tab', { name: tab })).toBeTruthy();
    }
    expect(screen.queryByRole('tab', { name: 'Desenvolvedor' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Arquivo' })).toBeTruthy();
    const thumbs = screen.getByTestId('thumbnails');
    await waitFor(() => expect(thumbs.querySelectorAll('[role="option"]')).toHaveLength(4));
    expect(screen.getByTestId('slide-position').textContent).toBe('Slide 1 de 4');
    const canvas = screen.getByTestId('slide-canvas');
    await waitFor(() => expect(canvas.querySelector('.nv-slide[data-nv-slide="demo.s256"]')).toBeTruthy());
    expect(store.getState().view.effectiveZoom).toBeGreaterThan(0);
    expect(screen.getByTestId('window-title').textContent).toContain('Projeto mínimo (fixture)');
  });

  it('clicar numa miniatura troca o slide do palco', async () => {
    const store = await openFixture();
    const option = await screen.findByRole('option', { name: 'Slide 2' });
    fireEvent.click(option);
    expect(store.getState().selection.slide).toBe('demo.s257');
    expect(screen.getByTestId('slide-position').textContent).toBe('Slide 2 de 4');
    await waitFor(() =>
      expect(screen.getByTestId('slide-canvas').querySelector('.nv-slide[data-nv-slide="demo.s257"]')).toBeTruthy(),
    );
  });

  it('Ctrl+D duplica, Ctrl+Z desfaz, Ctrl+Y refaz; o título marca alterações', async () => {
    const store = await openFixture();
    fireEvent.click(await screen.findByRole('option', { name: 'Slide 2' }));
    act(() => void fireEvent.keyDown(window, { key: 'd', ctrlKey: true }));
    expect(slideCount(store)).toBe(5);
    expect(store.getState().selection.slide).not.toBe('demo.s257');
    await waitFor(() => expect(screen.getByTestId('window-title').textContent).toContain('•'));
    act(() => void fireEvent.keyDown(window, { key: 'z', ctrlKey: true }));
    expect(slideCount(store)).toBe(4);
    expect(store.getState().selection.slide).toBe('demo.s257');
    act(() => void fireEvent.keyDown(window, { key: 'y', ctrlKey: true }));
    expect(slideCount(store)).toBe(5);
  });

  it('botões da faixa: Novo Slide, Ocultar Slide (marcado), Desfazer; pendentes ficam desabilitados', async () => {
    const store = await openFixture();
    fireEvent.click(screen.getAllByRole('button', { name: 'Novo Slide' })[0]!);
    expect(slideCount(store)).toBe(5);
    const hide = screen.getAllByRole('button', { name: 'Ocultar Slide' })[0]!;
    fireEvent.click(hide);
    const active = store.getState().selection.slide!;
    expect(store.getState().doc!.slides[active]!.hidden).toBe(true);
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Ocultar Slide' })[0]!.getAttribute('aria-pressed')).toBe('true'),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Desfazer' })[0]!);
    expect(store.getState().doc!.slides[active]!.hidden).toBe(false);
    // Layout ▾ (V05) é real e vale em todo projeto desde que a V03 ligou a camada de VN (`LINKED_BY_DEFAULT`);
    // abrir o menu não cria slide
    const layout = screen.getAllByRole('button', { name: 'Layout' })[0]!;
    expect(layout.getAttribute('aria-disabled')).not.toBe('true');
    fireEvent.click(layout);
    expect(slideCount(store)).toBe(5);
  });

  it('trocar de aba mostra outros grupos; a guia Desenvolvedor aparece quando ligada', async () => {
    const store = await openFixture();
    fireEvent.click(screen.getByRole('tab', { name: 'Exibir' }));
    expect(screen.getByRole('toolbar', { name: 'Faixa de opções: Exibir' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Guia Desenvolvedor' }));
    expect(store.getState().view.developer).toBe(true);
    expect(await screen.findByRole('tab', { name: 'Desenvolvedor' })).toBeTruthy();
  });

  it('Painel de Seleção lista os objetos (o de cima primeiro), seleciona e oculta', async () => {
    const store = await openFixture();
    fireEvent.click(await screen.findByRole('option', { name: 'Slide 2' }));
    act(() => store.getState().setView({ taskPane: 'selection' }));
    const pane = await screen.findByTestId('selection-pane');
    const names = [...pane.querySelectorAll('li')].map((li) => li.querySelector('span')?.textContent);
    expect(names).toEqual(['Forma livre', 'Next', 'Seta', 'Caixa de fala']);
    fireEvent.click(pane.querySelectorAll('li')[3]!);
    expect(store.getState().selection.objects).toEqual(['demo.s257/5']);
    await waitFor(() =>
      expect(screen.getByTestId('selection-overlay').querySelector('[data-object="demo.s257/5"]')).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar Caixa de fala' }));
    expect(store.getState().doc!.slides['demo.s257']!.objects[0]!.hidden).toBe(true);
    // Delete com o foco no palco exclui o objeto (não o slide)
    act(() => store.getState().setView({ focus: 'canvas' }));
    act(() => void fireEvent.keyDown(window, { key: 'Delete' }));
    expect(store.getState().doc!.slides['demo.s257']!.objects.map((o) => o.id)).not.toContain('demo.s257/5');
    expect(slideCount(store)).toBe(4);
  });

  it('anotações: editar e sair do campo grava (e desfaz)', async () => {
    const store = await openFixture();
    const notes = screen.getByRole('textbox', { name: 'Anotações' });
    fireEvent.change(notes, { target: { value: 'Música: TemaDoMenu' } });
    fireEvent.blur(notes);
    expect(store.getState().doc!.slides['demo.s256']!.notes).toBe('Música: TemaDoMenu');
    act(() => void store.getState().undo());
    expect(store.getState().doc!.slides['demo.s256']!.notes).toBeUndefined();
  });

  it('anotações: o texto digitado entra no documento ao trocar de slide (sem sair do campo)', async () => {
    const store = await openFixture();
    const notes = screen.getByRole('textbox', { name: 'Anotações' });
    fireEvent.change(notes, { target: { value: 'pendente' } });
    expect(store.getState().doc!.slides['demo.s256']!.notes).toBeUndefined();
    fireEvent.click(await screen.findByRole('option', { name: 'Slide 2' }));
    expect(store.getState().doc!.slides['demo.s256']!.notes).toBe('pendente');
    // e também com o instantâneo da gravação (Ctrl+S do E02) e depois de ~500 ms ocioso
    fireEvent.change(screen.getByRole('textbox', { name: 'Anotações' }), { target: { value: 'outra' } });
    expect(store.getState().saveSnapshot()!.doc.slides['demo.s257']!.notes).toBe('outra');
    fireEvent.change(screen.getByRole('textbox', { name: 'Anotações' }), { target: { value: 'ociosa' } });
    await waitFor(() => expect(store.getState().doc!.slides['demo.s257']!.notes).toBe('ociosa'));
  });

  it('aviso de saída com alteração não gravada; Backstage aberto não deixa atalho editar', async () => {
    const store = await openFixture();
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    act(() => void fireEvent.keyDown(window, { key: 'm', ctrlKey: true }));
    expect(slideCount(store)).toBe(5);
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Arquivo' }));
    await screen.findByTestId('start-screen');
    // Arquivo › Publicar (o comando do E13; pedido 5 do E13, W6) habilitado com projeto aberto
    expect(screen.getByTestId('backstage-publish').getAttribute('aria-disabled')).toBeNull();
    act(() => void fireEvent.keyDown(window, { key: 'd', ctrlKey: true }));
    act(() => void fireEvent.keyDown(window, { key: 'Delete' }));
    expect(slideCount(store)).toBe(5);
  });

  it('aba contextual Formato da Forma aparece com uma forma selecionada', async () => {
    const store = await openFixture();
    expect(screen.queryByRole('tab', { name: 'Formato da Forma' })).toBeNull();
    act(() => store.getState().select({ objects: ['demo.s256/3'] }));
    expect(await screen.findByRole('tab', { name: 'Formato da Forma' })).toBeTruthy();
    act(() => store.getState().select({ objects: [] }));
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Formato da Forma' })).toBeNull());
  });
});
