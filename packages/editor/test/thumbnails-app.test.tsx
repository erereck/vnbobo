/**
 * (Na janela do Fluent o happy-dom marca a superfície `aria-hidden` — o tabster não acha o foco —:
 * as consultas por papel dentro das janelas usam `hidden: true`; no Edge a janela é acessível.)
 *
 * Miniaturas, seções, Localizar e Classificação de Slides no app inteiro (happy-dom, fixture
 * SINTÉTICA): F2 renomeia (nome embaixo da miniatura), arrastar reordena (1 desfazer), Ctrl+L
 * abre o Localizar (acento conta por padrão; "Ignorar acentos") e Enter/F3 andam pelas
 * ocorrências, Substituir Tudo = 1 desfazer, Seção ▾ › Adicionar Seção pede o nome, Excluir e
 * Redirecionar escolhe o destino no `SlidePicker`, Classificação de Slides mostra a grade, recebe o
 * foco ao entrar pela faixa, abre os menus de contexto e o clique duplo volta ao Normal; o cache de
 * miniaturas segue o projeto aberto.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

// esperas folgadas: no portão GLOBAL a CPU é disputada por todos os pacotes (ver vitest.config.ts)
configure({ asyncUtilTimeout: 15_000 });
/**
 * Teto de cada caso: com outros agentes disputando CPU e MEMÓRIA (13/10/2026: ~0,4 GB livres de 16),
 * só abrir a fixture no app passou de 15 s e os casos, dos 30 s padrão do pacote — falha da máquina,
 * não do editor. Os casos continuam conferindo o comportamento inteiro.
 */
const APP_TEST_TIMEOUT_MS = 120_000;
import type { SlideView } from '@vnbobo/render';
import { App } from '../src/app/App.tsx';
import { CONTEXT_MENU_EXT, closeContextMenu, type OpenContextMenu } from '../src/app/menus/ContextMenu.tsx';
import { createDoc, orderedSlideIds } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { thumbCache } from '../src/thumbnails/thumb-cache.ts';
import { openThumbDialog, thumbsExt } from '../src/thumbnails/view.ts';
import { syntheticProject } from './doc-fixture.ts';
import { fixtureSource, seqUlid } from './support.ts';

const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

async function openApp(source = fixtureSource()) {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(<App store={store} initial={{ source }} fetcher={noProjects} onOpened={() => (opened = true)} />);
  await waitFor(() => expect(opened).toBe(true), { timeout: APP_TEST_TIMEOUT_MS / 2 });
  await screen.findByTestId('editor-shell');
  return store;
}

/** O projeto sintético do E01 (2 capítulos, 3 seções, hub com nome) como fonte em memória. */
function syntheticSource() {
  const { project, sections } = syntheticProject();
  const files: Record<string, string> = { 'project.json': JSON.stringify(project) };
  for (const s of sections) {
    const sec = project.chapters.find((c) => c.id === s.chapter)!.sections.find((x) => x.id === s.section)!;
    files[sec.file] = JSON.stringify(s);
  }
  return createMemorySource({ key: 'sintetico', label: 'sintético', files });
}

const order = (store: ReturnType<typeof createEditorStore>) => orderedSlideIds(store.getState().doc!.project);

/**
 * Janelas e menus do Fluent animam ao fechar; desmontar no meio CANCELA a animação. No navegador
 * a promessa `finished` cancelada nasce "tratada"; no happy-dom não (vira "unhandled rejection").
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

describe('miniaturas (E04)', { timeout: APP_TEST_TIMEOUT_MS }, () => {
  it('F2 nas miniaturas abre Renomear Slide; o nome aparece embaixo da miniatura; Ctrl+Z desfaz', async () => {
    const store = await openApp();
    const thumbs = screen.getByTestId('thumbnails');
    fireEvent.click(await screen.findByRole('option', { name: 'Slide 2' }));
    act(() => void fireEvent.keyDown(thumbs, { key: 'F2' }));
    const dialog = await screen.findByRole('dialog', { name: 'Renomear Slide' });
    const input = within(dialog).getByRole('textbox', { hidden: true });
    // com a janela aberta, os atalhos do documento param
    expect(store.getState().view.modals.length).toBe(1);
    act(() => void fireEvent.keyDown(window, { key: 'd', ctrlKey: true }));
    expect(order(store)).toHaveLength(4);
    fireEvent.change(input, { target: { value: 'Cozinha' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Renomear', hidden: true }));
    expect(store.getState().doc!.slides['demo.s257']!.name).toBe('Cozinha');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(store.getState().view.modals).toEqual([]);
    const row = await screen.findByRole('option', { name: 'Slide 2: Cozinha' });
    expect(within(row).getByTestId('slide-name').textContent).toBe('Cozinha');
    act(() => void fireEvent.keyDown(window, { key: 'z', ctrlKey: true }));
    expect(store.getState().doc!.slides['demo.s257']!.name).toBeUndefined();
  });

  it('arrastar uma miniatura para depois da última reordena (um comando, um desfazer); Esc cancela', async () => {
    const store = await openApp();
    const thumbs = screen.getByTestId('thumbnails');
    const row = await screen.findByRole('option', { name: 'Slide 2' });
    const last = await screen.findByRole('option', { name: 'Slide 4' });
    const bottom = parseFloat(last.style.top) + parseFloat(last.style.height) - 2;
    const top2 = parseFloat(row.style.top) + 10;
    // Esc no meio do arrasto: nada muda
    fireEvent.pointerDown(row, { button: 0, pointerId: 1, clientX: 50, clientY: top2 });
    fireEvent.pointerMove(thumbs, { pointerId: 1, clientX: 50, clientY: top2 + 40 });
    await screen.findByTestId('drop-indicator');
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }));
    fireEvent.pointerUp(thumbs, { pointerId: 1, clientX: 50, clientY: bottom });
    expect(order(store)).toEqual(['demo.s256', 'demo.s257', 'demo.s258', 'demo.s259']);
    // o ponteiro foi solto FORA de uma miniatura (captura no contêiner: nenhum clique de item): o
    // próximo clique numa miniatura seleciona — antes ficava engolido pelo "clique depois do arrasto"
    await act(() => new Promise((r) => setTimeout(r, 0)));
    fireEvent.click(await screen.findByRole('option', { name: 'Slide 3' }));
    expect(store.getState().selection.slide).toBe('demo.s258');
    // arrasto NATIVO do navegador (texto selecionado pelo Shift+clique, imagem) é barrado: no Edge
    // ele cancelava o ponteiro e os slides não se moviam
    expect(fireEvent.dragStart(row)).toBe(false);
    // arrasto de verdade
    fireEvent.pointerDown(row, { button: 0, pointerId: 2, clientX: 50, clientY: top2 });
    fireEvent.pointerMove(thumbs, { pointerId: 2, clientX: 50, clientY: top2 + 40 });
    fireEvent.pointerMove(thumbs, { pointerId: 2, clientX: 50, clientY: bottom });
    expect(screen.getByText('Mover 1 slide')).toBeTruthy();
    fireEvent.pointerUp(thumbs, { pointerId: 2, clientX: 50, clientY: bottom });
    expect(order(store)).toEqual(['demo.s256', 'demo.s258', 'demo.s259', 'demo.s257']);
    expect(store.getState().history.past).toHaveLength(1);
    expect(store.getState().doc!.project.chapters[0]!.sections[0]!.hidden).toEqual(['demo.s258']);
    act(() => void fireEvent.keyDown(window, { key: 'z', ctrlKey: true }));
    expect(order(store)).toEqual(['demo.s256', 'demo.s257', 'demo.s258', 'demo.s259']);
  });

  it('Seção ▾ › Adicionar Seção começa a seção no slide selecionado e pede o nome', async () => {
    const store = await openApp();
    fireEvent.click(await screen.findByRole('option', { name: 'Slide 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Seção' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Adicionar Seção/, hidden: true }));
    const dialog = await screen.findByRole('dialog', { name: 'Renomear Seção' });
    fireEvent.change(within(dialog).getByRole('textbox', { hidden: true }), { target: { value: 'Fim do jogo' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Renomear', hidden: true }));
    const sections = store.getState().doc!.project.chapters[0]!.sections;
    expect(sections.map((s) => [s.title, s.slides.length])).toEqual([
      ['Principal', 2],
      ['Fim do jogo', 2],
    ]);
    expect(await screen.findByRole('button', { name: 'Seção Fim do jogo' })).toBeTruthy();
    // recolher pela seta do cabeçalho esconde os slides dela
    const header = screen.getByRole('button', { name: 'Seção Fim do jogo' });
    fireEvent.click(within(header).getByTestId('section-toggle'));
    await waitFor(() => expect(screen.queryByRole('option', { name: 'Slide 4' })).toBeNull());
    // 2 entradas (adicionar + renomear), cada uma desfaz separado
    expect(store.getState().history.past).toHaveLength(2);
  });

  it('Excluir e Redirecionar…: escolhe o destino no SlidePicker (busca por texto); links e saves vão para ele', async () => {
    const store = await openApp(syntheticSource());
    act(() => store.getState().select({ slide: 'a.s6', slides: ['a.s6'] }));
    act(() => openThumbDialog(store, { kind: 'deleteTo', ids: ['a.s6'] }));
    const dialog = await screen.findByRole('dialog', { name: 'Excluir slide e redirecionar' });
    const picker = within(dialog).getByTestId('slide-picker');
    // o próprio slide excluído não pode ser escolhido
    expect(picker.querySelector('[data-slide="a.s6"]')?.getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Procurar slide', hidden: true }), {
      target: { value: 'pausa' },
    });
    await waitFor(() => expect(within(dialog).getByText('1 slide encontrado')).toBeTruthy());
    fireEvent.click(picker.querySelector('[data-slide="a.s9"]')!);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excluir', hidden: true }));
    const d = store.getState().doc!;
    expect(orderedSlideIds(d.project)).not.toContain('a.s6');
    expect(d.project.redirects?.slides?.['a.s6']).toBe('a.s9');
    expect(JSON.stringify(d.slides['a.s5'])).toContain('"a.s9"');
    expect(store.getState().history.past).toHaveLength(1);
  });
});

describe('Localizar e Substituir (E04)', { timeout: APP_TEST_TIMEOUT_MS }, () => {
  it('Ctrl+L abre o painel com o foco na caixa; Enter vai à ocorrência; Substituir Tudo = 1 desfazer', async () => {
    const store = await openApp();
    act(() => void fireEvent.keyDown(window, { key: 'l', ctrlKey: true }));
    const pane = await screen.findByTestId('find-pane');
    const input = within(pane).getByRole('textbox', { name: 'Localizar:' });
    await waitFor(() => expect(document.activeElement).toBe(input));
    // padrão (como o PowerPoint): o acento conta — "capitulo" não acha "Capítulo"…
    fireEvent.change(input, { target: { value: 'capitulo' } });
    await waitFor(() => expect(within(pane).getByTestId('find-status').textContent).toBe('Nenhuma ocorrência.'));
    // …"Ignorar acentos" acha (e a caixa nunca conta sem "Diferenciar maiúsculas")
    const ignore = within(pane).getByRole('checkbox', { name: 'Ignorar acentos' });
    fireEvent.click(ignore);
    await waitFor(() =>
      expect(within(pane).getByTestId('find-status').textContent).toMatch(/^1 ocorrência em 1 slide/),
    );
    // "Diferenciar maiúsculas" = comparação exata: "Ignorar acentos" fica desligado e sem efeito
    fireEvent.click(within(pane).getByRole('checkbox', { name: 'Diferenciar maiúsculas de minúsculas' }));
    await waitFor(() => expect(within(pane).getByTestId('find-status').textContent).toBe('Nenhuma ocorrência.'));
    expect((ignore as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(within(pane).getByRole('checkbox', { name: 'Diferenciar maiúsculas de minúsculas' }));
    await waitFor(() =>
      expect(within(pane).getByTestId('find-status').textContent).toMatch(/^1 ocorrência em 1 slide/),
    );
    act(() => void fireEvent.keyDown(input, { key: 'Enter' }));
    expect(store.getState().selection.slide).toBe('demo.s259');
    expect(store.getState().selection.objects).toHaveLength(1);
    // F3 com uma só ocorrência fica nela (dá a volta)
    act(() => void fireEvent.keyDown(window, { key: 'F3' }));
    expect(store.getState().selection.slide).toBe('demo.s259');
    // número: "#2" (posição no .pptm)
    fireEvent.change(input, { target: { value: '#2' } });
    await waitFor(() => expect(within(pane).getByText(/Slide 2 \(mesma posição do \.pptm\)/)).toBeTruthy());
    // Ctrl+U = Substituir (perfil português)
    act(() => void fireEvent.keyDown(window, { key: 'u', ctrlKey: true }));
    fireEvent.change(input, { target: { value: 'teste' } });
    fireEvent.change(within(pane).getByRole('textbox', { name: 'Substituir por:' }), { target: { value: 'prova' } });
    const all = await within(pane).findByRole('button', { name: /Substituir Tudo \(1\)/ });
    fireEvent.click(all);
    const body = JSON.stringify(store.getState().doc!.slides['demo.s257']);
    expect(body).toContain('fala de prova');
    expect(store.getState().history.past).toHaveLength(1);
    expect(store.getState().messages.at(-1)?.text).toMatch(/1 ocorrência substituída em 1 slide/);
    act(() => void fireEvent.keyDown(window, { key: 'z', ctrlKey: true }));
    expect(JSON.stringify(store.getState().doc!.slides['demo.s257'])).toContain('fala de teste');
  });
});

describe('Classificação de Slides (E04)', { timeout: APP_TEST_TIMEOUT_MS }, () => {
  it('mostra a grade; clique seleciona; clique duplo volta ao Normal no slide', async () => {
    const store = await openApp();
    act(() => store.getState().setView({ mode: 'sorter' }));
    const sorter = await screen.findByTestId('slide-sorter');
    await waitFor(() => expect(within(sorter).getAllByRole('option')).toHaveLength(4));
    const s3 = within(sorter).getByRole('option', { name: 'Slide 3' });
    fireEvent.click(s3);
    expect(store.getState().selection.slide).toBe('demo.s258');
    // Ctrl+D na grade duplica o slide (foco "slides")
    act(() => void fireEvent.keyDown(window, { key: 'd', ctrlKey: true }));
    expect(order(store)).toHaveLength(5);
    fireEvent.doubleClick(within(sorter).getByRole('option', { name: 'Slide 2' }));
    expect(store.getState().view.mode).toBe('normal');
    expect(store.getState().selection.slide).toBe('demo.s257');
    await waitFor(() => expect(screen.queryByTestId('slide-sorter')).toBeNull());
  });

  it('entrar pelo botão da faixa põe o foco na grade (setas andam); botão direito abre os menus do editor', async () => {
    const store = await openApp(syntheticSource());
    act(() => store.getState().select({ slide: 'a.s2', slides: ['a.s2'] }));
    fireEvent.click(screen.getByRole('tab', { name: 'Exibir' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Classificação de Slides' }));
    const sorter = await screen.findByTestId('slide-sorter');
    const grid = within(sorter).getByRole('listbox', { name: 'Classificação de Slides' });
    // antes o foco ficava no botão da faixa e as setas não andavam até clicar numa célula
    await waitFor(() => expect(document.activeElement).toBe(grid));
    act(() => void fireEvent.keyDown(grid, { key: 'ArrowRight' }));
    expect(store.getState().selection.slide).toBe('a.s3');
    // botão direito numa célula fora da seleção: seleciona só ela e abre o menu dos slides (a grade
    // fica FORA do Shell, que abre o menu no resto da janela)
    const cell = await waitFor(() => {
      const el = sorter.querySelector<HTMLElement>('[data-slide="a.s5"]');
      expect(el).not.toBeNull();
      return el!;
    });
    act(() => void fireEvent.contextMenu(cell, { clientX: 40, clientY: 200 }));
    expect(store.getState().selection.slides).toEqual(['a.s5']);
    const menu = await screen.findByTestId('context-menu-thumbnails');
    const commands = within(menu)
      .getAllByRole('menuitem')
      .map((i) => i.getAttribute('data-command'));
    expect(commands).toEqual(expect.arrayContaining(['slide.duplicate', 'slide.deleteTo', 'slide.rename']));
    act(() => closeContextMenu(store));
    await waitFor(() => expect(screen.queryByTestId('context-menu-thumbnails')).toBeNull());
    // Shift+F10 / tecla Menu com o foco na grade (o navegador manda `contextmenu` em 0,0 no foco)
    act(() => void fireEvent.contextMenu(grid, { clientX: 0, clientY: 0 }));
    await screen.findByTestId('context-menu-thumbnails');
    act(() => closeContextMenu(store));
    await waitFor(() => expect(screen.queryByTestId('context-menu-thumbnails')).toBeNull());
    // no cabeçalho de seção: o menu Seção, agindo NESSA seção (não na do slide ativo)
    const header = sorter.querySelector<HTMLElement>('[data-section="a/meio"]')!;
    act(() => void fireEvent.contextMenu(header, { clientX: 40, clientY: 60 }));
    const sectionMenu = await screen.findByTestId('context-menu-section');
    expect(thumbsExt(store.getState().view).section).toBe('a/meio');
    const down = within(sectionMenu)
      .getAllByRole('menuitem')
      .find((i) => i.getAttribute('data-command') === 'section.moveDown')!;
    act(() => void fireEvent.click(down));
    expect(store.getState().doc!.project.chapters[0]!.sections.map((s) => s.id)).toEqual(['inicio', 'extra', 'meio']);
    expect(store.getState().history.past).toHaveLength(1);
  });

  it('uma janela (Renomear Slide, Excluir e Redirecionar…) não deixa a grade EM BRANCO: ela volta na mesma posição', async () => {
    const store = await openApp(syntheticSource());
    // o ativo no FIM da grade (13 slides em 4 colunas; sem layout, janela de 600 px): a grade rola
    act(() => store.getState().select({ slide: 'b.s3', slides: ['b.s3'] }));
    act(() => store.getState().setView({ mode: 'sorter', focus: 'slides' }));
    await screen.findByTestId('slide-sorter');
    const grid = () =>
      within(screen.getByTestId('slide-sorter')).getByRole('listbox', { name: 'Classificação de Slides' });
    await waitFor(() => expect(grid().scrollTop).toBeGreaterThan(0));
    // a pessoa rola um pouco (o ativo continua à vista)
    const placed = grid().scrollTop + 10;
    act(() => {
      grid().scrollTop = placed;
      fireEvent.scroll(grid());
    });
    /** A linha do ativo está desenhada e DENTRO da janela da grade (scrollTop … scrollTop + 600). */
    const activeInView = (): void => {
      const g = grid();
      const cell = g.querySelector<HTMLElement>('[data-slide="b.s3"]');
      expect(cell).not.toBeNull();
      const top = parseFloat(cell!.style.top);
      expect(top).toBeGreaterThanOrEqual(g.scrollTop);
      expect(top).toBeLessThan(g.scrollTop + 600);
    };
    activeInView();
    const roundTrip = async (open: () => void, dialogName: string, button: string, edit?: string) => {
      const before = grid();
      act(open);
      const dialog = await screen.findByRole('dialog', { name: dialogName });
      // com a janela aberta a grade sai do DOM
      expect(screen.queryByTestId('slide-sorter')).toBeNull();
      if (edit !== undefined)
        fireEvent.change(within(dialog).getByRole('textbox', { hidden: true }), { target: { value: edit } });
      fireEvent.click(within(dialog).getByRole('button', { name: button, hidden: true }));
      await waitFor(() => expect(screen.queryByTestId('slide-sorter')).not.toBeNull());
      // elemento NOVO, na MESMA posição (antes: scrollTop 0 com as linhas desenhadas lá embaixo)
      expect(grid()).not.toBe(before);
      expect(grid().scrollTop).toBe(placed);
      activeInView();
      await waitFor(() => expect(document.activeElement).toBe(grid()));
    };
    const f2 = () => void fireEvent.keyDown(grid(), { key: 'F2' });
    // F2 → Renomear Slide → Cancelar
    await roundTrip(f2, 'Renomear Slide', 'Cancelar');
    // F2 → nome → Renomear (o caso comum: o documento muda)
    await roundTrip(f2, 'Renomear Slide', 'Renomear', 'Fim');
    expect(store.getState().doc!.slides['b.s3']!.name).toBe('Fim');
    // Excluir e Redirecionar… › Cancelar
    await roundTrip(
      () => openThumbDialog(store, { kind: 'deleteTo', ids: ['b.s3'] }),
      'Excluir slide e redirecionar',
      'Cancelar',
    );
    expect(order(store)).toContain('b.s3');
    // as setas andam na grade nova (o foco voltou a ela)
    act(() => void fireEvent.keyDown(grid(), { key: 'ArrowLeft' }));
    expect(store.getState().selection.slide).toBe('b.s2');
  });

  it('Shift+F10 / tecla Menu abrem o menu junto do slide ATIVO, na grade e na faixa; o botão direito, no clique', async () => {
    const store = await openApp(syntheticSource());
    act(() => store.getState().select({ slide: 'a.s6', slides: ['a.s6'] }));
    act(() => store.getState().setView({ mode: 'sorter', focus: 'slides' }));
    const sorter = await screen.findByTestId('slide-sorter');
    const grid = within(sorter).getByRole('listbox', { name: 'Classificação de Slides' });
    const box = { x: 240, y: 427, left: 240, top: 427, width: 200, height: 139, right: 440, bottom: 566 };
    const rect = () => ({ ...box, toJSON: () => box }) as DOMRect;
    // sem layout no happy-dom: a caixa da célula ativa vem do teste (a medida do Edge)
    const cell = await waitFor(() => {
      const el = sorter.querySelector<HTMLElement>('[data-slide="a.s6"]');
      expect(el).not.toBeNull();
      return el!;
    });
    cell.getBoundingClientRect = rect;
    const menu = () => store.getState().view.ext[CONTEXT_MENU_EXT] as OpenContextMenu | undefined;
    const near = { menu: 'thumbnails', x: 240 + 24, y: 427 + 24 };
    // Shift+F10: o Edge manda o `contextmenu` com o CENTRO da grade (800,515), não 0,0
    act(() => {
      fireEvent.keyDown(grid, { key: 'Shift', shiftKey: true });
      fireEvent.keyDown(grid, { key: 'F10', shiftKey: true });
      fireEvent.contextMenu(grid, { clientX: 800, clientY: 515 });
    });
    expect(menu()).toEqual(near);
    act(() => closeContextMenu(store));
    // tecla Menu: no Windows o `contextmenu` vem depois do keyup
    act(() => {
      fireEvent.keyDown(grid, { key: 'ContextMenu' });
      fireEvent.keyUp(grid, { key: 'ContextMenu' });
      fireEvent.contextMenu(grid, { clientX: 800, clientY: 515 });
    });
    expect(menu()).toEqual(near);
    act(() => closeContextMenu(store));
    // botão direito do mouse no fundo da grade, mesmo logo depois de um Shift+F10: abre no clique
    act(() => {
      fireEvent.keyDown(grid, { key: 'F10', shiftKey: true });
      fireEvent.pointerDown(grid, { button: 2, clientX: 700, clientY: 300 });
      fireEvent.contextMenu(grid, { clientX: 700, clientY: 300 });
    });
    expect(menu()).toEqual({ menu: 'thumbnails', x: 700, y: 300 });
    act(() => closeContextMenu(store));
    // outra tecla entre o Shift+F10 e o `contextmenu` desfaz a marca
    act(() => {
      fireEvent.keyDown(grid, { key: 'F10', shiftKey: true });
      fireEvent.keyDown(grid, { key: 'ArrowRight' });
      fireEvent.contextMenu(grid, { clientX: 700, clientY: 300 });
    });
    expect(menu()).toMatchObject({ x: 700, y: 300 });
    act(() => closeContextMenu(store));
    // a FAIXA (modo Normal): o Shell abriria no centro da faixa; abre junto do slide ativo
    act(() => store.getState().select({ slide: 'a.s6', slides: ['a.s6'] }));
    act(() => store.getState().setView({ mode: 'normal', focus: 'slides' }));
    await waitFor(() => expect(screen.queryByTestId('slide-sorter')).toBeNull());
    const thumbs = screen.getByTestId('thumbnails');
    const row = thumbs.querySelector<HTMLElement>('[data-slide="a.s6"]')!;
    row.getBoundingClientRect = rect;
    act(() => {
      fireEvent.keyDown(thumbs, { key: 'F10', shiftKey: true });
      fireEvent.contextMenu(thumbs, { clientX: 115, clientY: 9 });
    });
    expect(menu()).toEqual(near);
    await screen.findByTestId('context-menu-thumbnails');
    act(() => closeContextMenu(store));
    // e o botão direito numa miniatura da faixa continua abrindo no clique (pelo Shell)
    const other = thumbs.querySelector<HTMLElement>('[data-slide="a.s2"]')!;
    act(() => {
      fireEvent.pointerDown(other, { button: 2, clientX: 60, clientY: 150 });
      fireEvent.contextMenu(other, { clientX: 60, clientY: 150 });
    });
    expect(menu()).toEqual({ menu: 'thumbnails', x: 60, y: 150 });
    expect(store.getState().selection.slides).toEqual(['a.s2']);
  });
});

describe('cache de miniaturas montadas (E04): ciclo de vida', { timeout: APP_TEST_TIMEOUT_MS }, () => {
  it('abrir OUTRO projeto descarta as miniaturas do anterior (dispose), agora e as devolvidas depois', async () => {
    const store = await openApp();
    const before = store.getState().doc!;
    const ctx = {
      stage: before.project.stage,
      fonts: before.project.fonts,
      assets: { imageUrl: () => '', mediaUrl: () => '' },
    };
    let disposed = 0;
    const fake = () => ({ root: { remove: () => undefined }, dispose: () => void disposed++ }) as unknown as SlideView;
    // uma miniatura do projeto aberto, fora da tela (no cache)
    thumbCache.release(before.slides['demo.s256']!, ctx, fake());
    expect(disposed).toBe(0);
    const { project, sections } = syntheticProject();
    act(() => store.getState().open(createDoc(project, sections)));
    await waitFor(() => expect(disposed).toBe(1));
    // uma linha do projeto anterior que só desmonta DEPOIS da troca: descartada, não guardada
    const size = thumbCache.size;
    thumbCache.release(before.slides['demo.s257']!, ctx, fake());
    expect(disposed).toBe(2);
    expect(thumbCache.size).toBe(size);
  });
});
