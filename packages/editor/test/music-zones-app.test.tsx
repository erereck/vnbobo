// @vitest-environment happy-dom
/**
 * ZONAS DE MÚSICA na faixa de miniaturas (V06), em happy-dom, com projetos SINTÉTICOS: a camada recolhida pela faixa
 * (`*.strip.tsx`), as barras = os trechos calculados, os selos (faixa e Classificação de Slides), as bordas
 * arrastáveis (estender/encolher = UMA entrada; Esc cancela; prévia com a contagem), clique e botão direito nas barras,
 * seção recolhida e bloco recolhido (linha `custom`, como a V09), os comandos do menu e a janela Nova Zona.
 *
 * Sem layout no happy-dom: a faixa usa 220 px de largura e 900 px de janela; topo da lista = 0 na tela, então o Y do
 * ponteiro = Y do conteúdo. Linha de slide = round(164 × 540 / 960) + 14 = 106 px; cabeçalho de seção = 26 px.
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import { useMemo, type ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { menuItems } from '../src/app/menus/contrib.ts';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { musicMap } from '../src/doc/commands/music-zones.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { OVERLAYS } from '../src/music/zones/new-zone.overlay.tsx';
import { openNewZoneDialog } from '../src/music/zones/state.ts';
import { STRIP_LAYERS } from '../src/music/zones/zones.strip.tsx';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import type { StripLayerDef } from '../src/thumbnails/ext.ts';
import { SlideSorterOverlay } from '../src/thumbnails/SlideSorter.tsx';
import { STRIP_LAYER_DEFS } from '../src/thumbnails/strip-layers.tsx';
import { ThumbnailPane } from '../src/thumbnails/ThumbnailPane.tsx';
import type { ThumbRow } from '../src/thumbnails/virtual.ts';
import { independentRuns, patternDoc, patternOf } from './music-zones-support.ts';
import { seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
/**
 * Janelas do Fluent animam ao fechar; desmontar no meio CANCELA a animação. No navegador a promessa `finished`
 * cancelada nasce "tratada"; no happy-dom não (vira "unhandled rejection") — o mesmo contorno do E04.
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

const ROW = 106;
const HEADER = 26;

function storeWith(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, 'zonas');
  return store;
}

function mount(store: EditorStore, children: ReactNode) {
  const env: EditorEnv = { store, source: null, assets: null };
  const registries = { commands: createRegistry(), controls: createControlRegistry() };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>{children}</UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return { env, registries };
}

const strip = () => screen.getByTestId('thumbnails');
const bars = () =>
  [...strip().querySelectorAll<HTMLElement>('[data-music-zone]')].map(
    (el) => `${el.dataset['musicZone']}:${el.dataset['zoneFirst']}-${el.dataset['zoneLast']}`,
  );
const handle = (edge: 'start' | 'end', first: string) =>
  strip().querySelector<HTMLElement>(`[data-zone-edge="${edge}"][data-zone-first="${first}"]`)!;
/** Topo da linha do slide de índice `i` numa seção única (cabeçalho em cima). */
const rowTop = (i: number) => HEADER + i * ROW;

describe('camada das zonas na faixa de miniaturas', () => {
  it('é recolhida pela faixa (`src/**/*.strip.tsx`) e os itens entram no menu das miniaturas', () => {
    expect(STRIP_LAYER_DEFS.map((d) => d.id)).toContain('music.zones');
    const items = menuItems('thumbnails').map((i) => i.command);
    expect(items).toEqual(expect.arrayContaining(['music.stopHere', 'music.newZone', 'music.extendHere']));
    const reg = createRegistry();
    for (const id of ['music.stopHere', 'music.newZone', 'music.extendHere'])
      expect(reg.get(id)?.pending).toBeUndefined();
  });

  it('projeto SEM faixa de música: a calha das zonas não é reservada (W9, pedido 1 da V06)', () => {
    const doc = patternDoc({ z: ['----'] });
    const store = storeWith({ ...doc, project: { ...doc.project, tracks: [] } });
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    const row = strip().querySelector<HTMLElement>('[data-slide="z.s1"][role="option"]')!;
    expect(row.style.paddingLeft).toBe('');
    expect(bars()).toEqual([]);
  });

  it('barras = trechos calculados (zonas e silêncio); calha de 12 px; bordas nos lugares certos; selos', () => {
    const doc = patternDoc({ z: ['-aa..bb'] });
    const store = storeWith(doc);
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    const gold = independentRuns(doc.project, (x) => doc.slides[x]).map(([, k, , a, b]) => `${k}:${a}-${b}`);
    expect(bars()).toEqual(gold);
    expect(gold).toEqual(['track:z.s2-z.s3', 'silence:z.s4-z.s5', 'track:z.s6-z.s7']);
    // a barra da zona: do topo da moldura do 1º slide ao fim da do último
    const a = strip().querySelector<HTMLElement>('[data-music-zone="track"][data-zone-first="z.s2"]')!;
    expect(a.style.top).toBe(`${rowTop(1) + 6}px`);
    expect(a.style.height).toBe(`${rowTop(3) - 8 - (rowTop(1) + 6)}px`);
    expect(a.title).toMatch(/Faixa A.*slides 2–3/);
    // a calha empurra os números: 4 + 12
    const row = strip().querySelector<HTMLElement>('[data-slide="z.s1"][role="option"]')!;
    expect(row.style.paddingLeft).toBe('16px');
    // bordas: início de A (em cima é "continua"), A|silêncio, silêncio|B, fim de B; nenhuma duplicada
    const edges = [...strip().querySelectorAll<HTMLElement>('[data-zone-edge]')].map(
      (el) => `${el.dataset['zoneEdge']}:${el.dataset['zoneFirst']}@${el.style.top}`,
    );
    expect(edges).toEqual([
      `start:z.s2@${rowTop(1)}px`,
      `end:z.s2@${rowTop(3)}px`,
      `end:z.s4@${rowTop(5)}px`,
      `end:z.s6@${rowTop(7)}px`,
    ]);
    // selos no 1º slide de cada trecho
    const badge = (id: string) =>
      strip().querySelector(`[data-slide="${id}"][role="option"] [data-testid="strip-badges"]`)?.textContent ?? null;
    expect([badge('z.s1'), badge('z.s2'), badge('z.s3'), badge('z.s4'), badge('z.s6')]).toEqual([
      null,
      '♪ Faixa A',
      null,
      'Silêncio',
      '♪ Faixa B',
    ]);
  });

  it('arrastar a borda de baixo: prévia com a contagem, soltar = 1 entrada; Esc cancela; a de cima também anda', () => {
    const store = storeWith(patternDoc({ z: ['-aa..bb'] }));
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    // Esc cancela no meio
    act(() => void fireEvent.pointerDown(handle('end', 'z.s2'), { button: 0, clientY: rowTop(3) }));
    act(() => void fireEvent.pointerMove(window, { clientY: rowTop(4) + 90 }));
    expect(screen.getByTestId('zone-drag-label').textContent).toBe('4 slides (+2)');
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }));
    expect(screen.queryByTestId('zone-ghost')).toBeNull();
    act(() => void fireEvent.pointerUp(window, { clientY: rowTop(4) + 90 }));
    expect(store.getState().history.past).toHaveLength(0);
    // estender A sobre o silêncio (2 → 4 slides)
    act(() => void fireEvent.pointerDown(handle('end', 'z.s2'), { button: 0, clientY: rowTop(3) }));
    act(() => void fireEvent.pointerMove(window, { clientY: rowTop(4) + 60 }));
    act(() => void fireEvent.pointerUp(window, { clientY: rowTop(4) + 90 }));
    expect(patternOf(store.getState().doc!, 'z')).toBe('-aaaabb');
    expect(store.getState().history.past).toHaveLength(1);
    expect(
      store
        .getState()
        .messages.map((m) => m.text)
        .join(' '),
    ).toMatch(/Faixa A": 2 → 4 slides/);
    expect(bars()).toEqual(['track:z.s2-z.s5', 'track:z.s6-z.s7']);
    // a borda de CIMA de A até o 1º slide
    act(() => void fireEvent.pointerDown(handle('start', 'z.s2'), { button: 0, clientY: rowTop(1) }));
    act(() => void fireEvent.pointerMove(window, { clientY: rowTop(0) + 10 }));
    act(() => void fireEvent.pointerUp(window, { clientY: rowTop(0) + 10 }));
    expect(patternOf(store.getState().doc!, 'z')).toBe('aaaaabb');
    // encolher B pela fronteira A|B (B cresce para cima = A encolhe)
    act(() => void fireEvent.pointerDown(handle('end', 'z.s1'), { button: 0, clientY: rowTop(5) }));
    act(() => void fireEvent.pointerMove(window, { clientY: rowTop(3) + 5 }));
    act(() => void fireEvent.pointerUp(window, { clientY: rowTop(3) + 5 }));
    expect(patternOf(store.getState().doc!, 'z')).toBe('aaabbbb');
    expect(store.getState().history.past).toHaveLength(3);
    // soltar no lugar não muda nada
    act(() => void fireEvent.pointerDown(handle('end', 'z.s1'), { button: 0, clientY: rowTop(3) }));
    act(() => void fireEvent.pointerUp(window, { clientY: rowTop(3) - 5 }));
    expect(store.getState().history.past).toHaveLength(3);
  });

  it('clique na barra seleciona os slides da zona; botão direito escolhe o slide naquela altura para o menu', () => {
    const store = storeWith(patternDoc({ z: ['-aa..bb'] }));
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    const b = strip().querySelector<HTMLElement>('[data-music-zone="track"][data-zone-first="z.s6"]')!;
    act(() => void fireEvent.click(b));
    expect(store.getState().selection).toMatchObject({ slide: 'z.s6', slides: ['z.s6', 'z.s7'] });
    const a = strip().querySelector<HTMLElement>('[data-music-zone="track"][data-zone-first="z.s2"]')!;
    act(() => void fireEvent.contextMenu(a, { clientY: rowTop(2) + 40 }));
    expect(store.getState().selection.slide).toBe('z.s3');
    expect(a.getAttribute('data-menu')).toBe('thumbnails');
    expect(a.getAttribute('data-slide')).toBe('z.s3');
  });

  it('seção RECOLHIDA: a barra passa pelo cabeçalho; borda dentro dela não aparece', () => {
    const store = storeWith(patternDoc({ z: ['--a', 'aaaa', 'a--'] }));
    act(() => store.getState().setView({ collapsed: ['z/sec2'] }));
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    expect(bars()).toEqual(['track:z.s3-z.s8']);
    const bar = strip().querySelector<HTMLElement>('[data-music-zone]')!;
    // linhas: cab1, s1, s2, s3, cab2 (recolhido), cab3, s8, s9, s10
    const top = HEADER + 2 * ROW + 6;
    const bottom = HEADER + 3 * ROW + HEADER + HEADER + ROW - 8;
    expect([bar.style.top, bar.style.height]).toEqual([`${top}px`, `${bottom - top}px`]);
    expect([...strip().querySelectorAll('[data-zone-edge]')].map((e) => e.getAttribute('data-zone-edge'))).toEqual([
      'start',
      'end',
    ]);
  });

  it('bloco recolhido (linha `custom` de outra camada, como a V09): a zona cai no bloco; borda dentro dele não aparece', () => {
    const BLOCK: StripLayerDef = {
      id: 'test.block',
      order: 0,
      useRows: (rows) =>
        useMemo(() => {
          const out: ThumbRow[] = [];
          for (const r of rows) {
            if (r.kind === 'slide' && r.slide === 'z.s2')
              out.push({
                ...r,
                kind: 'custom',
                key: 'b',
                layer: 'test.block',
                slides: ['z.s2', 'z.s3', 'z.s4'],
                height: 40,
              });
            else if (r.kind !== 'slide' || !['z.s3', 'z.s4'].includes(r.slide)) out.push(r);
          }
          return out;
        }, [rows]),
      row: () => <div data-testid="block" />,
    };
    const store = storeWith(patternDoc({ z: ['-ab-bb'] }));
    mount(store, <ThumbnailPane layers={[BLOCK, ...STRIP_LAYERS]} />);
    expect(bars()).toEqual(['track:z.s2-z.s2', 'track:z.s3-z.s3', 'track:z.s5-z.s6']);
    // as zonas A e B no bloco: só as bordas fora dele (o fim de B dentro do bloco some; a de B depois do "-" aparece)
    const edges = [...strip().querySelectorAll<HTMLElement>('[data-zone-edge]')].map(
      (e) => `${e.dataset['zoneEdge']}:${e.dataset['zoneFirst']}`,
    );
    expect(edges).toEqual(['start:z.s2', 'start:z.s5', 'end:z.s5']);
  });
});

describe('comandos do menu e a janela Nova Zona', () => {
  it('Parar Música Aqui, Estender a Música de Cima até Aqui (habilitados conforme o slide)', () => {
    const store = storeWith(patternDoc({ z: ['-aa..bb'] }));
    const { env, registries } = mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    const cmd = (id: string) => registries.commands.get(id)!;
    const on = (id: string) => registries.commands.isEnabled(cmd(id), env);
    act(() => store.getState().select({ slide: 'z.s4', slides: ['z.s4'] }));
    expect([on('music.stopHere'), on('music.extendHere'), on('music.newZone')]).toEqual([false, true, true]);
    act(() => void cmd('music.extendHere').run(env));
    expect(patternOf(store.getState().doc!, 'z')).toBe('-aaa.bb');
    act(() => store.getState().select({ slide: 'z.s3', slides: ['z.s3'] }));
    expect([on('music.stopHere'), on('music.extendHere')]).toEqual([true, false]);
    act(() => void cmd('music.stopHere').run(env));
    expect(patternOf(store.getState().doc!, 'z')).toBe('-a...bb');
    expect(store.getState().history.past).toHaveLength(2);
  });

  it('Nova Zona de Música: a faixa e o último slide (padrão = fim do trecho); OK = 1 entrada', () => {
    const store = storeWith(patternDoc({ z: ['-aa---bb'] }));
    const Overlay = OVERLAYS[0]!.component;
    mount(store, <Overlay />);
    act(() => openNewZoneDialog(store, 'z.s4'));
    const select = screen.getByTestId('zone-track') as HTMLSelectElement;
    // padrão: uma faixa diferente da do trecho (o 4 "continua")
    expect(select.value).toBe('t-a');
    act(() => void fireEvent.change(select, { target: { value: 't-c' } }));
    expect(screen.getByText(/Slides 4 a 6/)).toBeTruthy();
    const ok = screen.getByRole('button', { name: 'OK', hidden: true });
    act(() => void fireEvent.click(ok));
    expect(patternOf(store.getState().doc!, 'z')).toBe('-aacccbb');
    expect(store.getState().history.past).toHaveLength(1);
    expect(musicMap(store.getState().doc!).runOf('z.s4')).toMatchObject({ track: 't-c', start: 3, end: 5 });
  });

  it('Classificação de Slides: os mesmos selos', () => {
    const store = storeWith(patternDoc({ z: ['-aa..bb'] }));
    act(() => store.getState().select({ slide: 'z.s1', slides: ['z.s1'] }));
    act(() => store.getState().setView({ mode: 'sorter' }));
    mount(
      store,
      <div data-testid="editor-shell">
        <ThumbnailPane layers={[]} />
        <SlideSorterOverlay layers={STRIP_LAYERS} />
      </div>,
    );
    const grid = screen.getByTestId('slide-sorter');
    const cell = (id: string) => grid.querySelector<HTMLElement>(`[data-slide="${id}"]`)!;
    expect(within(cell('z.s2')).getByTestId('strip-badges').textContent).toBe('♪ Faixa A');
    expect(within(cell('z.s4')).getByTestId('strip-badges').textContent).toBe('Silêncio');
    expect(cell('z.s3').querySelector('[data-testid="strip-badges"]')).toBeNull();
  });
});
