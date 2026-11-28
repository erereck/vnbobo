/**
 * L08 — o HUD DO CAPÍTULO no APP INTEIRO (happy-dom, fixture SINTÉTICA `logic` do formato — nada dos jogos): pela
 * INTERFACE, como a pessoa faria (o store só para conferir):
 *
 * - (h)/(i) o HUD DESENHADO no palco Normal por cima do slide (o mesmo render, como no começo do jogo: "0 pts") e nas
 *   miniaturas; clicar num objeto do HUD não seleciona nada e mostra a dica com **Editar no HUD do Capítulo**;
 * - o modo **Editar HUD**: o slide do HUD no palco, a faixa amarela com **Fechar HUD**, o slide de baixo desbotado POR
 *   BAIXO (a referência); Fechar HUD volta;
 * - **Ocultar o HUD do capítulo** em Design › Formatar Plano de Fundo: o HUD some do palco e da miniatura daquele
 *   slide; no minigame a caixa é **Mostrar o HUD neste slide**;
 * - os selos "HUD"/"sem HUD" na faixa.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App.tsx';
import { rawSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { HUD_EDIT_BANNER } from '../src/hud/model.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { setFormatExt } from '../src/panes/format/view.ts';
import { LOGIC_DIR, logicFiles, savedProblems } from './logic-support.ts';
import { seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
vi.setConfig({ testTimeout: 180_000 });

const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

beforeAll(() => {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
});

afterEach(() => cleanup());

function logicSource() {
  const { project } = logicFiles();
  // o minigame de SCRIPT da fixture vira o da engine: o HUD não depende dele, e um projeto com script abre a pergunta
  // de confiança da guia Desenvolvedor (L10), que tiraria a janela do alcance do leitor de tela neste teste
  const pj = JSON.parse(readFileSync(join(LOGIC_DIR, 'project.json'), 'utf8')) as typeof project;
  pj.modules = (pj.modules ?? []).map((m) => (m.entry.startsWith('scripts/') ? { ...m, entry: 'builtin:heli' } : m));
  const files: Record<string, string> = { 'project.json': JSON.stringify(pj, null, 2) };
  for (const c of project.chapters)
    for (const s of c.sections) files[s.file] = readFileSync(join(LOGIC_DIR, s.file), 'utf8');
  for (const t of project.tables) files[t.file] = readFileSync(join(LOGIC_DIR, t.file), 'utf8');
  const binary = new Map<string, Uint8Array>([
    ['assets/b0bddbff73a4d537.png', new Uint8Array(readFileSync(join(LOGIC_DIR, 'assets', 'b0bddbff73a4d537.png')))],
  ]);
  return createMemorySource({ key: 'logic', label: 'logic (teste)', files, binary });
}

async function openApp(): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(
    <App store={store} initial={{ source: logicSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />,
  );
  await waitFor(() => expect(opened).toBe(true));
  await screen.findByTestId('editor-shell');
  return store;
}

const doc = (store: EditorStore) => store.getState().doc!;
const HUD = 'jogo.s10';

function select(store: EditorStore, slide: string, objects: string[] = []): void {
  act(() => {
    store.getState().select({ slide, slides: [slide], objects });
    store.getState().setView({ focus: objects.length ? 'canvas' : 'slides' });
  });
}

const stage = (): HTMLElement => screen.getByTestId('slide-canvas');

describe('L08 — o HUD no palco Normal e o modo Editar HUD', () => {
  it('desenhado por cima (como no começo do jogo), não selecionável, dica → Editar HUD → Fechar HUD', async () => {
    const store = await openApp();
    select(store, 'jogo.s1');
    // o HUD montado pelo render (sobreposição) com o placar no valor inicial
    const hud = await waitFor(() => {
      const el = stage().querySelector(`[data-hud-layer="${HUD}"] .nv-slide.nv-overlay`);
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    await waitFor(() => expect(hud.textContent).toContain('0 pts'));
    expect(hud.textContent).toContain('3/3');
    // clicar num objeto do HUD: nada selecionado, a dica com o botão
    select(store, 'jogo.s1', ['jogo.s1/1']);
    const hit = stage().querySelector(`[data-hud-hit="${HUD}/1"]`) as HTMLElement;
    expect(hit).not.toBeNull();
    act(() => void fireEvent.pointerDown(hit, { clientX: 40, clientY: 30, button: 0 }));
    expect(store.getState().selection.objects).toEqual([]);
    const hint = await waitFor(() => stage().querySelector('[data-hud-hint]') as HTMLElement);
    expect(hint.textContent).toContain('Isto é do HUD do capítulo');
    // DUPLO clique no HUD: o evento nativo não chega ao palco nem à janela (a camada de texto escolheria o objeto de
    // BAIXO pela geometria e abriria a edição dele — achado do verificador da L08); nada selecionado, nenhum texto
    const reached = vi.fn();
    stage().addEventListener('dblclick', reached);
    window.addEventListener('dblclick', reached);
    act(() => void fireEvent.dblClick(hit, { clientX: 40, clientY: 30, button: 0 }));
    act(() => void fireEvent.dblClick(hint, { clientX: 60, clientY: 50, button: 0 }));
    stage().removeEventListener('dblclick', reached);
    window.removeEventListener('dblclick', reached);
    expect(reached).not.toHaveBeenCalled();
    expect(store.getState().selection.objects).toEqual([]);
    expect(store.getState().view.editingText ?? null).toBeNull();
    // fora do HUD o duplo clique continua chegando ao palco (a edição de texto do E09 segue valendo; com Ctrl ela não
    // abre — só o caminho do evento importa aqui)
    const page = stage().querySelector('[data-testid="slide-page"]') ?? stage();
    page.addEventListener('dblclick', reached);
    act(() => void fireEvent.dblClick(page, { clientX: 5, clientY: 5, button: 0, ctrlKey: true }));
    page.removeEventListener('dblclick', reached);
    expect(reached).toHaveBeenCalledTimes(1);
    act(() => void fireEvent.click(within(hint).getByRole('button', { name: 'Editar no HUD do Capítulo' })));
    expect(store.getState().selection.slide).toBe(HUD);
    // Editar HUD: a faixa amarela e a referência (o slide de baixo) por baixo do HUD
    const band = await screen.findByTestId('hud-edit-band');
    expect(band.textContent).toContain(HUD_EDIT_BANNER);
    await waitFor(() => {
      const ref = stage().querySelector('[data-hud-reference="jogo.s1"]') as HTMLElement | null;
      expect(ref).not.toBeNull();
      // 1º filho do contêiner do slide montado (por BAIXO do HUD)
      expect(ref?.parentElement?.firstElementChild).toBe(ref);
      expect(ref?.querySelector('.nv-slide')).not.toBeNull();
    });
    expect(document.querySelector(`style[data-hud-edit="${HUD}"]`)).not.toBeNull();
    // no Editar HUD o palco não desenha o HUD de novo por cima
    expect(stage().querySelector('[data-hud-layer]')).toBeNull();
    act(() => void fireEvent.click(within(band).getByRole('button', { name: 'Fechar HUD' })));
    expect(store.getState().selection.slide).toBe('jogo.s1');
    await waitFor(() => expect(screen.queryByTestId('hud-edit-band')).toBeNull());
    expect(stage().querySelector('[data-hud-reference]')).toBeNull();
    expect(document.querySelector(`style[data-hud-edit="${HUD}"]`)).toBeNull();
    expect(store.getState().history.past.length).toBe(0);
  });

  it('o HUD por cima das miniaturas e os selos; Ocultar o HUD no Formatar Plano de Fundo tira do palco e da miniatura', async () => {
    const store = await openApp();
    select(store, 'jogo.s2');
    await waitFor(() =>
      expect(document.querySelector('[data-hud-over="jogo.s2"] [data-hud-thumb] .nv-slide')).not.toBeNull(),
    );
    // o próprio HUD tem o selo "HUD" (e nada desenhado por cima)
    const hudRow = document.querySelector(`[data-testid="thumbnails"] [data-slide="${HUD}"]`);
    if (hudRow) {
      expect(hudRow.getAttribute('aria-label')).toMatch(/HUD/);
      expect(document.querySelector(`[data-hud-over="${HUD}"]`)).toBeNull();
    }
    // Design › Formatar Plano de Fundo › Ocultar o HUD do capítulo
    act(() => {
      setFormatExt({ store, source: null, assets: null }, { mode: 'background', tab: 'fill' });
      store.getState().setView({ taskPane: 'format' });
    });
    const pane = await screen.findByTestId('format-pane');
    const section = await waitFor(() => pane.querySelector('[data-format-section="hud.slide"]') as HTMLElement);
    const box = within(section).getByLabelText('Ocultar o HUD do capítulo') as HTMLInputElement;
    expect(box.checked).toBe(false);
    act(() => void fireEvent.click(box));
    expect(rawSlide(doc(store), 'jogo.s2')?.hud).toBe('hide');
    await waitFor(() => expect(stage().querySelector('[data-hud-layer]')).toBeNull());
    await waitFor(() => expect(document.querySelector('[data-hud-over="jogo.s2"]')).toBeNull());
    const row = document.querySelector('[data-testid="thumbnails"] [data-slide="jogo.s2"]');
    expect(row?.getAttribute('aria-label')).toMatch(/sem HUD/);
    // num minigame: Mostrar o HUD neste slide (a fixture já mostra)
    const module = Object.values(doc(store).slides).find((s) => s.module !== undefined)!.id;
    select(store, module);
    const sec2 = await waitFor(
      () => screen.getByTestId('format-pane').querySelector('[data-format-section="hud.slide"]') as HTMLElement,
    );
    const show = within(sec2).getByLabelText('Mostrar o HUD neste slide') as HTMLInputElement;
    expect(show.checked).toBe(true);
    act(() => void fireEvent.click(show));
    expect(rawSlide(doc(store), module)?.hud).toBeUndefined();
    expect(savedProblems(doc(store))).toEqual([]);
  });
});
