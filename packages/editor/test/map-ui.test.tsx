// @vitest-environment happy-dom
/**
 * Mapa do Jogo (F6, L09) na INTERFACE (happy-dom; o roteiro no Edge é o `e2e/L09-map.ts`): o comando `view.map`
 * (Exibir › Modos de Exibição, Pesquisar comandos "mapa"/"fluxograma"), o modo `map` pelo ponto `VIEW_MODES` com a
 * tela num bloco preguiçoso, os blocos do `@xyflow/react` com os selos, clicar = slide ativo, duplo clique = abre o
 * bloco, teclado (setas entre ligados, Enter vai ao slide, Esc volta ao Normal), filtros e os achados do Verificar.
 * Projeto SINTÉTICO (`syntheticDoc`).
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { VIEW_MODE_DEFS } from '../src/app/view-modes.overlay.tsx';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import type { UiCommandRegistry } from '../src/commands-ui/registry.ts';
import { handleShortcut } from '../src/commands-ui/shortcuts.ts';
import { defineCommand } from '../src/doc/command.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import MapView from '../src/map/MapView.tsx';
import { mapView } from '../src/map/state.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { RIBBON_TABS } from '../src/ribbon/tabs.ts';
import { verifyView } from '../src/verify/state.ts';
import { syntheticDoc } from './doc-fixture.ts';
import { fakeClock, seqUlid } from './support.ts';

// o happy-dom não faz layout: o mapa (`@xyflow/react` mede o contêiner por offsetWidth/offsetHeight) ganha um
// tamanho de janela de verdade
const SIZE = { offsetWidth: 1200, offsetHeight: 700 };
const saved: Record<string, PropertyDescriptor | undefined> = {};
beforeAll(() => {
  for (const [k, v] of Object.entries(SIZE)) {
    saved[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k);
    Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
  }
});
afterAll(() => {
  for (const k of Object.keys(SIZE)) {
    const d = saved[k];
    if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
  }
});
afterEach(() => cleanup());

function openStore(): EditorStore {
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid() });
  store.getState().open(syntheticDoc(), 'sintetico');
  return store;
}

function mount(store: EditorStore, children: ReactNode, commands: UiCommandRegistry = createRegistry()): EditorEnv {
  const env: EditorEnv = { store, source: null, assets: null };
  const registries = { commands, controls: createControlRegistry() };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>{children}</UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return env;
}

const AREA = { top: 0, left: 0, width: 1200, height: 700 };

async function openMap(): Promise<{ store: EditorStore; env: EditorEnv }> {
  const store = openStore();
  store.getState().setView({ mode: 'map' });
  const env = mount(store, <MapView area={AREA} />);
  await waitFor(() => expect(mapView(store.getState()).status).toBe('done'), { timeout: 20_000 });
  await waitFor(() => expect(document.querySelectorAll('[data-map-node]').length).toBeGreaterThan(0), {
    timeout: 20_000,
  });
  return { store, env };
}

const node = (id: string): HTMLElement =>
  document.getElementById(`map-node-${id.replace(/[^\w-]/g, '_')}`) as HTMLElement;

describe('Exibir › Mapa do Jogo (`view.map`)', () => {
  it('o comando REAL substitui o planejado: abre o modo `map`, marcado; sem projeto = desabilitado', () => {
    const reg = createRegistry();
    const cmd = reg.get('view.map');
    expect(cmd?.label).toBe('Mapa do Jogo');
    expect(cmd?.pending).toBeUndefined();
    const store = openStore();
    const env: EditorEnv = { store, source: null, assets: null };
    expect(reg.isEnabled(cmd!, env)).toBe(true);
    reg.run('view.map', env);
    expect(store.getState().view.mode).toBe('map');
    expect(cmd?.checked?.(env)).toBe(true);
    // a hora da abertura fica marcada para o "até o 1º desenho" (critério (a))
    expect(mapView(store.getState()).openedAt).not.toBeNull();
    const empty = createEditorStore({ now: () => 0, newUlid: seqUlid() });
    expect(reg.isEnabled(cmd!, { store: empty, source: null, assets: null })).toBe(false);
  });

  it('está em Exibir › Modos de Exibição e a Pesquisar comandos acha com "mapa" e "fluxograma" (3 primeiros)', () => {
    const exibir = RIBBON_TABS.find((t) => t.label === 'Exibir');
    const modes = exibir?.groups.find((g) => g.label === 'Modos de Exibição');
    expect(JSON.stringify(modes?.items)).toContain('view.map');
    const index = buildSearchIndex(createRegistry(), createControlRegistry());
    for (const q of ['mapa', 'fluxograma', 'Mapa do jogo', 'fluxo'])
      expect(
        searchEntries(index, q, 3).map((e) => e.id),
        q,
      ).toContain('view.map');
  });

  it('o modo `map` é recolhido do arquivo da tarefa (`src/map/map.view.tsx`)', () => {
    expect(VIEW_MODE_DEFS.map((d) => d.id)).toContain('map');
    expect(VIEW_MODE_DEFS.find((d) => d.id === 'map')?.label).toBe('Mapa do Jogo');
  });
});

describe('a tela do mapa', () => {
  it('desenha os blocos com título, "Slide N · M slides · tipo" e o selo de início; status com as contagens', async () => {
    const { store } = await openMap();
    const m = mapView(store.getState());
    const res = m.result!;
    expect(res.ids.length).toBeGreaterThan(3);
    const first = node(res.ids[0] as string);
    expect(first).toBeTruthy();
    expect(first.getAttribute('aria-label')).toMatch(/^Bloco: .+, \d+ slides?, \d+ saídas? \(/);
    expect(first.textContent).toMatch(/Slide 1 · /);
    expect(first.querySelector('[data-badge="entry"]')?.textContent).toBe('Início');
    const toolbar = screen.getByRole('toolbar', { name: 'Mapa do Jogo' });
    expect(toolbar.textContent).toMatch(/\d+ blocos · \d+ ligaç(ão|ões) · \d+ slides/);
    // o mapa SÓ desenha: nada arrasta nem liga
    expect(document.querySelectorAll('.react-flow__node.draggable')).toHaveLength(0);
  });

  it('clicar num bloco = slide ativo (1º slide do bloco) e painel do bloco; duplo clique abre os slides em fila', async () => {
    const { store } = await openMap();
    const res = mapView(store.getState()).result!;
    const target = res.graph.nodes.find((n) => n.slides.length > 1 && n.id !== res.ids[0]) ?? res.graph.nodes[1]!;
    const el = node(target.id);
    fireEvent.click(el);
    expect(store.getState().selection.slide).toBe(target.id);
    expect(mapView(store.getState()).selected).toBe(target.id);
    expect(store.getState().view.mode).toBe('map');
    const panel = screen.getByTestId('map-panel');
    expect(within(panel).getByRole('button', { name: 'Ir ao slide' })).toBeTruthy();
    expect(panel.textContent).toContain('Saídas');
    fireEvent.doubleClick(el);
    const strip = await screen.findByTestId('map-strip');
    expect(strip.querySelectorAll('[data-map-strip-slide]')).toHaveLength(target.slides.length);
    // "Ir ao slide" volta ao Normal no slide
    fireEvent.click(within(panel).getByRole('button', { name: 'Ir ao slide' }));
    expect(store.getState().view.mode).toBe('normal');
    expect(store.getState().selection.slide).toBe(target.id);
  });

  it('teclado: setas andam entre blocos LIGADOS com a leitura do bloco; Enter vai ao slide; Esc volta ao Normal', async () => {
    const { store } = await openMap();
    const res = mapView(store.getState()).result!;
    const flow = screen.getByTestId('map-flow');
    expect(flow.getAttribute('tabindex')).toBe('0');
    const sel0 = mapView(store.getState()).selected as string;
    expect(flow.getAttribute('aria-activedescendant')).toBe(`map-node-${sel0.replace(/[^\w-]/g, '_')}`);
    act(() => flow.focus());
    fireEvent.focus(flow);
    const live = screen.getByTestId('map-live');
    expect(live.textContent).toMatch(/^Bloco: /);
    // ↓ a partir do início: um bloco ligado ao de agora
    fireEvent.keyDown(flow, { key: 'ArrowDown' });
    const sel1 = mapView(store.getState()).selected as string;
    expect(sel1).not.toBe(sel0);
    const linked = res.graph.edges.some(
      (e) => (e.from === sel0 && e.to === sel1) || (e.from === sel1 && e.to === sel0),
    );
    expect(linked).toBe(true);
    expect(live.textContent).toMatch(/^Bloco: /);
    expect(store.getState().selection.slide).toBe(sel1);
    // Espaço abre o bloco; Esc fecha o bloco e, de novo, volta ao Normal
    fireEvent.keyDown(flow, { key: ' ' });
    expect(mapView(store.getState()).opened).toBe(sel1);
    fireEvent.keyDown(flow, { key: 'Escape' });
    expect(mapView(store.getState()).opened).toBeNull();
    fireEvent.keyDown(flow, { key: 'Enter' });
    expect(store.getState().view.mode).toBe('normal');
    expect(store.getState().selection.slide).toBe(sel1);
  });

  it('Esc sem bloco aberto volta ao Normal; "Voltar ao Normal" também', async () => {
    const { store } = await openMap();
    fireEvent.keyDown(screen.getByTestId('map-flow'), { key: 'Escape' });
    expect(store.getState().view.mode).toBe('normal');
    store.getState().setView({ mode: 'map' });
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao Normal' }));
    expect(store.getState().view.mode).toBe('normal');
  });

  it('filtro de capítulo refaz o layout só com os blocos dele; "só com achados" esconde os sem achado', async () => {
    const { store } = await openMap();
    const chapter = screen.getByRole('combobox', { name: 'Capítulo' });
    fireEvent.change(chapter, { target: { value: 'b' } });
    await waitFor(() => expect(mapView(store.getState()).result?.chapter).toBe('b'), { timeout: 20_000 });
    const res = mapView(store.getState()).result!;
    expect(res.ids.every((id) => res.graph.nodes.find((n) => n.id === id)?.chapter === 'b')).toBe(true);
    await waitFor(() => expect(document.querySelectorAll('[data-map-node]').length).toBe(res.ids.length));
    // os achados do Verificar chegam sozinhos (o Verificar roda sem abrir o painel) e os selos aparecem
    await waitFor(() => expect(verifyView(store.getState()).status).toBe('done'), { timeout: 30_000 });
    expect(store.getState().view.taskPane).not.toBe('verify');
    const only = screen.getByRole('checkbox', { name: 'Só com achados' }) as HTMLInputElement;
    await waitFor(() => expect(only.disabled).toBe(false));
    fireEvent.click(only);
    await waitFor(() => {
      const drawn = [...document.querySelectorAll('[data-map-node]')];
      for (const el of drawn) expect(el.getAttribute('data-finding-codes')).not.toBe('{}');
    });
  });

  it('editar com o mapa aberto (desfazer/refazer) refaz o grafo do documento novo', async () => {
    const { store } = await openMap();
    const before = mapView(store.getState()).result!;
    // tira a ligação do hub para a.s8 (o botão vira inerte) — por comando, com desfazer
    const st = store.getState();
    const cut = defineCommand<Record<string, never>>({
      id: 'test.mapEdit',
      label: 'Tirar o link (teste)',
      apply(draft) {
        const hub = draft.slides['a.s5'] as unknown as { objects: { on?: unknown }[] };
        delete hub.objects[1]!.on;
      },
    });
    expect(st.dispatch(cut, {})).toBe(true);
    await waitFor(
      () => {
        const m = mapView(store.getState());
        expect(m.doc).toBe(store.getState().doc);
        expect(m.result).not.toBe(before);
      },
      { timeout: 20_000 },
    );
    const after = mapView(store.getState()).result!;
    expect(after.graph.edges.length).toBeLessThan(before.graph.edges.length);
  });
});

/** Os atalhos do app como no `App.tsx`: ouvinte de BOLHA na janela, registrado ANTES da tela do mapa montar. */
function appShortcuts(env: EditorEnv, commands: UiCommandRegistry): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (handleShortcut(e, commands, env) !== 'none') e.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

const ready = (): string | null => screen.getByTestId('map-view').getAttribute('data-map-ready');

describe('o mapa é só VISÃO (achados do verificador)', () => {
  it('Delete/Backspace/Tab/Ctrl+X/D/M e setas com o mapa aberto não mexem no documento escondido; Ctrl+Z sim', async () => {
    const store = openStore();
    const commands = createRegistry();
    const env: EditorEnv = { store, source: null, assets: null };
    const off = appShortcuts(env, commands);
    try {
      // como depois de clicar num objeto do palco: 2 objetos selecionados e o teclado no palco
      store.getState().select({ slide: 'a.s5', slides: ['a.s5'], objects: ['a.s5/2', 'a.s5/3'] });
      store.getState().setView({ focus: 'canvas' });
      commands.run('view.map', env);
      // abrir o mapa solta os objetos e tira o teclado do palco
      expect(store.getState().selection.objects).toEqual([]);
      expect(store.getState().view.focus).toBe('slides');
      mount(store, <MapView area={AREA} />, commands);
      await waitFor(() => expect(document.querySelectorAll('[data-map-node]').length).toBeGreaterThan(0), {
        timeout: 20_000,
      });
      const res = mapView(store.getState()).result!;
      fireEvent.click(node(res.ids[2] as string));
      // algo põe o teclado no palco de novo com o mapa aberto (o palco escondido ganhou o foco): o mapa desfaz
      act(() => {
        store.getState().setView({ focus: 'canvas' });
        store.getState().select({ objects: ['a.s5/2'] });
      });
      expect(store.getState().view.focus).toBe('slides');
      expect(store.getState().selection.objects).toEqual([]);
      const before = store.getState().doc;
      const slides = Object.keys(before!.slides).length;
      const flow = screen.getByTestId('map-flow');
      const keys: [HTMLElement, KeyboardEventInit][] = [
        [flow, { key: 'Delete', code: 'Delete' }],
        [flow, { key: 'Backspace', code: 'Backspace' }],
        [flow, { key: 'Tab', code: 'Tab' }],
        [flow, { key: 'Tab', code: 'Tab', shiftKey: true }],
        [flow, { key: 'x', code: 'KeyX', ctrlKey: true }],
        [flow, { key: 'd', code: 'KeyD', ctrlKey: true }],
        [flow, { key: 'm', code: 'KeyM', ctrlKey: true }],
        [flow, { key: 'F2', code: 'F2' }],
        [flow, { key: 'PageDown', code: 'PageDown' }],
        // o foco fora do mapa (clique num pedaço da barra = body)
        [document.body, { key: 'Delete', code: 'Delete' }],
        [document.body, { key: 'ArrowDown', code: 'ArrowDown' }],
        [document.body, { key: 'Enter', code: 'Enter' }],
        [document.body, { key: 'd', code: 'KeyD', ctrlKey: true }],
      ];
      const active = store.getState().selection.slide;
      for (const [target, init] of keys) {
        const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
        target.dispatchEvent(ev);
        expect(store.getState().doc, `${init.key}`).toBe(before);
        // Tab: o navegador anda o foco (nada de preventDefault); o resto não chega nem ao navegador
        expect(ev.defaultPrevented, `${init.key}`).toBe(init.key !== 'Tab');
      }
      expect(Object.keys(store.getState().doc!.slides)).toHaveLength(slides);
      expect(store.getState().isDirty()).toBe(false);
      expect(store.getState().selection.objects).toEqual([]);
      expect(store.getState().selection.slide).toBe(active);
      expect(store.getState().view.mode).toBe('map');
      // prova de que o atalho está vivo: no Normal, o MESMO Delete exclui o slide…
      act(() => store.getState().setView({ mode: 'normal' }));
      act(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true }));
      });
      expect(Object.keys(store.getState().doc!.slides)).toHaveLength(slides - 1);
      // …e, com o mapa, Ctrl+Z (global) passa: desfaz
      act(() => store.getState().setView({ mode: 'map' }));
      act(() => {
        flow.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true }));
      });
      expect(store.getState().doc).toBe(before);
      // as teclas da própria tela continuam: ↓ anda do início para um bloco ligado
      fireEvent.click(node(res.ids[0] as string));
      const sel = mapView(store.getState()).selected;
      fireEvent.keyDown(flow, { key: 'ArrowDown', code: 'ArrowDown' });
      expect(mapView(store.getState()).selected).not.toBe(sel);
    } finally {
      off();
    }
  });

  it('2ª abertura na mesma sessão: "pronto" de novo e o Verificar do documento ATUAL (editado no Normal)', async () => {
    const { store } = await openMap();
    await waitFor(() => expect(ready()).toBe('1'), { timeout: 20_000 });
    await waitFor(() => expect(verifyView(store.getState()).status).toBe('done'), { timeout: 30_000 });
    const edit = (n: number) =>
      defineCommand<Record<string, never>>({
        id: `test.mapReopen${n}`,
        label: 'Tirar um link (teste)',
        apply(draft) {
          const hub = draft.slides['a.s5'] as unknown as { objects: { on?: unknown }[] };
          delete hub.objects[n]!.on;
        },
      });
    // volta ao Normal (a tela sai), edita e reabre
    act(() => store.getState().setView({ mode: 'normal' }));
    cleanup();
    expect(store.getState().dispatch(edit(1), {})).toBe(true);
    const doc1 = store.getState().doc;
    act(() => store.getState().setView({ mode: 'map' }));
    mount(store, <MapView area={AREA} />);
    await waitFor(() => expect(ready()).toBe('1'), { timeout: 20_000 });
    await waitFor(
      () => {
        expect(mapView(store.getState()).doc).toBe(doc1);
        const v = verifyView(store.getState());
        expect(v.status).toBe('done');
        expect(v.doc).toBe(doc1);
      },
      { timeout: 30_000 },
    );
    // abrir e fechar LOGO (antes do 1º desenho), editar e reabrir: o Verificar vem do mesmo jeito
    act(() => store.getState().setView({ mode: 'normal' }));
    cleanup();
    act(() => store.getState().setView({ mode: 'map' }));
    mount(store, <MapView area={AREA} />);
    act(() => store.getState().setView({ mode: 'normal' }));
    cleanup();
    expect(store.getState().dispatch(edit(0), {})).toBe(true);
    const doc2 = store.getState().doc;
    act(() => store.getState().setView({ mode: 'map' }));
    mount(store, <MapView area={AREA} />);
    await waitFor(() => expect(ready()).toBe('1'), { timeout: 20_000 });
    await waitFor(
      () => {
        const v = verifyView(store.getState());
        expect(v.status).toBe('done');
        expect(v.doc).toBe(doc2);
      },
      { timeout: 30_000 },
    );
  });

  it('Exibir › Zoom com o mapa aberto mexe no MAPA; o zoom do palco escondido não muda', async () => {
    const { store, env } = await openMap();
    await waitFor(() => expect(ready()).toBe('1'), { timeout: 20_000 });
    // (o happy-dom não faz layout: a vista do mapa mudando é conferida no Edge — `e2e/L09-map.ts`)
    const commands = createRegistry();
    const z0 = store.getState().view.zoom;
    for (const id of ['view.zoomIn', 'view.zoomOut', 'view.zoomIn', 'view.zoom100']) {
      act(() => commands.run(id, env));
      expect(store.getState().view.zoom, id).toBe(z0);
    }
    act(() => store.getState().setView({ zoom: 0.5 }));
    expect(store.getState().view.zoom).toBe(z0);
    // no Normal o zoom é do palco de novo
    act(() => store.getState().setView({ mode: 'normal' }));
    act(() => commands.run('view.zoom100', env));
    expect(store.getState().view.zoom).toBe(1);
  });

  it('vista de LONGE (zoom < 28 %): blocos só com a cor (o achado mais grave) e as ligações num desenho só', async () => {
    const { store } = await openMap();
    await waitFor(() => expect(ready()).toBe('1'), { timeout: 20_000 });
    await waitFor(() => expect(verifyView(store.getState()).status).toBe('done'), { timeout: 30_000 });
    const flow = screen.getByTestId('map-flow');
    const edgesNear = document.querySelectorAll('.react-flow__edge').length;
    expect(edgesNear).toBeGreaterThan(0);
    expect(document.querySelector('[data-far]')).toBeNull();
    // − reduz 1,2× por vez: de 100 % a ~16 %
    for (let k = 0; k < 10; k++) fireEvent.keyDown(flow, { key: '-', code: 'Minus' });
    await waitFor(() => expect(document.querySelectorAll('[data-map-node][data-far]').length).toBeGreaterThan(0));
    const blocks = [...document.querySelectorAll<HTMLElement>('[data-map-node]')];
    expect(blocks.every((b) => b.hasAttribute('data-far'))).toBe(true);
    // a cor = o achado mais grave; as contagens por código continuam no bloco (conferência)
    for (const b of blocks) {
      const codes = JSON.parse(b.getAttribute('data-finding-codes') || '{}') as Record<string, number>;
      expect(b.getAttribute('data-far-level')).toMatch(/^(error|warning|none)$/);
      if (Object.keys(codes).length === 0) expect(b.getAttribute('data-far-level')).toBe('none');
      expect(b.textContent).toBe('');
    }
    expect(document.querySelectorAll('.react-flow__edge')).toHaveLength(0);
    const far = screen.getByTestId('map-far-edges');
    expect(Number(far.getAttribute('data-count'))).toBe(edgesNear);
    expect(far.querySelectorAll('path').length).toBeGreaterThan(0);
    // + de volta: texto e ligações do `@xyflow/react` de novo (a folga: volta só acima de 34 %)
    for (let k = 0; k < 10; k++) fireEvent.keyDown(flow, { key: '+', code: 'Equal' });
    await waitFor(() => expect(document.querySelector('[data-far]')).toBeNull());
    expect(document.querySelectorAll('.react-flow__edge').length).toBe(edgesNear);
    expect(screen.queryByTestId('map-far-edges')).toBeNull();
  });

  it('mouse parado num bloco = a miniatura do 1º slide dele; sai do bloco = some (só com mouse)', async () => {
    const saved = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === '(hover: hover)', media: q })) as typeof window.matchMedia;
    try {
      const { store } = await openMap();
      const res = mapView(store.getState()).result!;
      const id = res.ids[1] as string;
      const wrapper = node(id).closest('.react-flow__node') as HTMLElement;
      fireEvent.mouseEnter(wrapper, { clientX: 100, clientY: 100 });
      const thumb = await screen.findByTestId('map-hover-thumb', {}, { timeout: 3_000 });
      expect(thumb.getAttribute('data-slide')).toBe(id);
      expect(thumb.getAttribute('aria-hidden')).toBe('true');
      fireEvent.mouseLeave(wrapper);
      await waitFor(() => expect(screen.queryByTestId('map-hover-thumb')).toBeNull());
      // o clique esconde e o bloco clicado não mostra outra até o mouse sair dele (o navegador "reentra" no bloco
      // parado quando o gesto do clique acaba)
      fireEvent.mouseEnter(wrapper, { clientX: 100, clientY: 100 });
      fireEvent.click(wrapper);
      fireEvent.mouseEnter(wrapper, { clientX: 100, clientY: 100 });
      await new Promise((r) => setTimeout(r, 700));
      expect(screen.queryByTestId('map-hover-thumb')).toBeNull();
      fireEvent.mouseLeave(wrapper);
      fireEvent.mouseEnter(wrapper, { clientX: 100, clientY: 100 });
      expect((await screen.findByTestId('map-hover-thumb', {}, { timeout: 3_000 })).getAttribute('data-slide')).toBe(
        id,
      );
      fireEvent.mouseLeave(wrapper);
      await waitFor(() => expect(screen.queryByTestId('map-hover-thumb')).toBeNull());
      // toque (sem "passar por cima"): nada
      window.matchMedia = ((q: string) => ({ matches: false, media: q })) as typeof window.matchMedia;
      fireEvent.mouseEnter(wrapper, { clientX: 100, clientY: 100 });
      await new Promise((r) => setTimeout(r, 700));
      expect(screen.queryByTestId('map-hover-thumb')).toBeNull();
    } finally {
      window.matchMedia = saved;
    }
  });
});
