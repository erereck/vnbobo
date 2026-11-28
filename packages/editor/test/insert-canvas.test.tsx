/**
 * E08 — ferramentas `insert` e `draw` no PALCO MONTADO (happy-dom, o `SlideCanvas` de verdade com
 * o mesmo render do player): arrastar desenha a prévia do contorno e cria UM objeto no fim (padrões
 * do Office); clique = tamanho padrão; Shift = quadrado; Esc (gancho `insert.overlay.tsx`) cancela;
 * Caixa de Texto entra na edição; Forma Livre (Rabisco e Forma por cliques); toque igual ao mouse.
 */
import { FluentProvider } from '@fluentui/react-components';
import type { ShapeObject } from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { SlideCanvas } from '../src/canvas/SlideCanvas.tsx';
import { OFFICE_DEFAULTS } from '../src/doc/commands/insert.ts';
import { childrenOf } from '../src/doc/slide-view.ts';
import { OVERLAYS } from '../src/insert/insert.overlay.tsx';
import { shapeSpec } from '../src/insert/shapes.ts';
import { armCustomInsert, armDraw, armShape, armTextBox, insertModeOf } from '../src/insert/tool.ts';
import { fixtureStore } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());

const assets = { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' };
const PAGE = { left: 100, top: 50 };
const SLIDE = 'demo.s258'; // slide vazio

function mount() {
  const { store } = fixtureStore();
  store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [] });
  const env: EditorEnv = { store, source: null, assets };
  const Hooks = OVERLAYS[0]!.component;
  const r = render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <SlideCanvas />
        <Hooks />
      </EditorEnvProvider>
    </FluentProvider>,
  );
  const viewport = r.getByTestId('slide-canvas');
  const page = r.getByTestId('slide-page');
  const zoom = (): number => store.getState().view.effectiveZoom;
  page.getBoundingClientRect = () => {
    const width = 960 * zoom();
    const height = 540 * zoom();
    return {
      left: PAGE.left,
      top: PAGE.top,
      width,
      height,
      x: PAGE.left,
      y: PAGE.top,
      right: PAGE.left + width,
      bottom: PAGE.top + height,
      toJSON: () => ({}),
    };
  };
  const at = (x: number, y: number) => ({ clientX: PAGE.left + x * zoom(), clientY: PAGE.top + y * zoom() });
  const drag = (points: [number, number][], extra: Record<string, unknown> = {}) => {
    const [first, ...rest] = points;
    act(() => void fireEvent.pointerDown(page, { ...at(...first!), button: 0, buttons: 1, pointerId: 1, ...extra }));
    for (const p of rest)
      act(() => void fireEvent.pointerMove(page, { ...at(...p), button: 0, buttons: 1, pointerId: 1, ...extra }));
    const last = points[points.length - 1]!;
    act(() => void fireEvent.pointerUp(page, { ...at(...last), button: 0, buttons: 0, pointerId: 1, ...extra }));
  };
  const objects = () => childrenOf(store.getState().doc!, SLIDE, null);
  return { store, env, page, viewport, at, drag, objects };
}

const overlayPreview = (): Element | null =>
  document.querySelector('[data-testid="selection-overlay"] g[data-insert-preview]');

describe('ferramenta Inserir (formas, linhas, caixa de texto)', () => {
  it('arrastar: prévia do contorno durante o gesto, UM comando no fim, padrões do Office, volta à Selecionar', async () => {
    const { store, env, page, at, objects } = mount();
    await waitFor(() => expect(page.querySelector('.nv-slide')).not.toBeNull());
    act(() => armShape(env, shapeSpec('ellipse')!));
    expect(store.getState().view.tool).toBe('insert');
    act(() => void fireEvent.pointerDown(page, { ...at(100, 100), button: 0, buttons: 1, pointerId: 1 }));
    act(() => void fireEvent.pointerMove(page, { ...at(200, 160), button: 0, buttons: 1, pointerId: 1 }));
    expect(overlayPreview()?.querySelectorAll('path').length).toBeGreaterThan(0);
    expect(store.getState().history.past).toHaveLength(0);
    act(() => void fireEvent.pointerMove(page, { ...at(300, 200), button: 0, buttons: 1, pointerId: 1 }));
    act(() => void fireEvent.pointerUp(page, { ...at(300, 200), button: 0, buttons: 0, pointerId: 1 }));
    expect(overlayPreview()).toBeNull();
    expect(store.getState().history.past).toHaveLength(1);
    const o = objects().at(-1) as ShapeObject;
    expect(o).toMatchObject({
      name: 'Elipse 1',
      x: 100,
      y: 100,
      w: 200,
      h: 100,
      geometry: { preset: 'ellipse' },
      fill: { type: 'solid', color: OFFICE_DEFAULTS.fill },
      line: { width: 1, fill: { type: 'solid', color: OFFICE_DEFAULTS.line } },
    });
    expect(store.getState().selection.objects).toEqual([o.id]);
    expect(store.getState().view.tool).toBe('select');
    expect(insertModeOf(store.getState().view)).toBeNull();
    // o palco remonta com a forma nova
    await waitFor(() => expect(page.querySelector(`[data-nv-id="${o.id}"]`)).not.toBeNull());
  });

  it('clique = 2,54 cm com o canto no ponto; Shift = quadrado; linha com espelho; toque igual ao mouse', async () => {
    const { env, drag, objects, page } = mount();
    await waitFor(() => expect(page.querySelector('.nv-slide')).not.toBeNull());
    act(() => armShape(env, shapeSpec('rect')!));
    drag([[50, 60]]);
    expect(objects().at(-1)).toMatchObject({ x: 50, y: 60, w: 72, h: 72 });
    act(() => armShape(env, shapeSpec('rect')!));
    drag(
      [
        [100, 100],
        [180, 130],
      ],
      { shiftKey: true },
    );
    expect(objects().at(-1)).toMatchObject({ x: 100, y: 100, w: 80, h: 80 });
    act(() => armShape(env, shapeSpec('line')!));
    drag([
      [400, 100],
      [300, 200],
    ]);
    expect(objects().at(-1)).toMatchObject({ x: 300, y: 100, w: 100, h: 100, flipH: true, fill: { type: 'none' } });
    // toque (Android): o mesmo ponteiro
    act(() => armShape(env, shapeSpec('triangle')!));
    drag(
      [
        [500, 300],
        [560, 380],
      ],
      { pointerType: 'touch' },
    );
    expect(objects().at(-1)).toMatchObject({ x: 500, y: 300, w: 60, h: 80, geometry: { preset: 'triangle' } });
  });

  it('Esc cancela a ferramenta (antes do atalho do palco); botão direito também', async () => {
    const { store, env, page } = mount();
    await waitFor(() => expect(page.querySelector('.nv-slide')).not.toBeNull());
    act(() => armShape(env, shapeSpec('rect')!));
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }));
    expect(store.getState().view.tool).toBe('select');
    expect(store.getState().history.past).toHaveLength(0);
    act(() => armShape(env, shapeSpec('rect')!));
    act(() => void fireEvent.pointerDown(page, { clientX: 300, clientY: 300, button: 2, buttons: 2, pointerId: 1 }));
    expect(store.getState().view.tool).toBe('select');
  });

  it('Caixa de Texto: clique = uma linha (Calibri 18) e entra na edição', async () => {
    const { store, env, drag, objects, page } = mount();
    await waitFor(() => expect(page.querySelector('.nv-slide')).not.toBeNull());
    act(() => armTextBox(env));
    drag([[120, 80]]);
    const o = objects().at(-1) as ShapeObject;
    expect(o).toMatchObject({ name: 'CaixaDeTexto 1', x: 120, y: 80, w: 240, h: 30, fill: { type: 'none' } });
    expect(o.text?.autofit).toBe('shape');
    expect(store.getState().view.editingText).toBe(o.id);
  });

  it('inserção de outra tarefa (API do E11): a ferramenta chama create com a caixa', async () => {
    const { env, drag, page } = mount();
    await waitFor(() => expect(page.querySelector('.nv-slide')).not.toBeNull());
    const boxes: unknown[] = [];
    act(() =>
      armCustomInsert(env, { id: 'hotspot', label: 'Área de Toque', create: (_e, box) => void boxes.push(box) }),
    );
    drag([
      [10, 20],
      [110, 70],
    ]);
    act(() =>
      armCustomInsert(env, {
        id: 'hotspot',
        label: 'Área de Toque',
        clickSize: { w: 50, h: 40 },
        create: (_e, box) => void boxes.push(box),
      }),
    );
    drag([[300, 300]]);
    expect(boxes).toEqual([
      { x: 10, y: 20, w: 100, h: 50 },
      { x: 300, y: 300, w: 50, h: 40 },
    ]);
  });
});

describe('ferramenta Desenhar (Forma Livre)', () => {
  it('Rabisco: um traço = forma aberta; voltar ao começo fecha e preenche', async () => {
    const { store, env, drag, objects, page } = mount();
    await waitFor(() => expect(page.querySelector('.nv-slide')).not.toBeNull());
    act(() => armDraw(env, 'scribble'));
    expect(store.getState().view.tool).toBe('draw');
    drag([
      [100, 100],
      [150, 120],
      [200, 180],
      [260, 150],
    ]);
    const open = objects().at(-1) as ShapeObject;
    expect(open.name).toBe('Forma Livre: Rabisco 1');
    expect(open.fill).toEqual({ type: 'none' });
    expect('custom' in open.geometry && open.geometry.custom.paths[0]?.fill).toBe('none');
    expect(open).toMatchObject({ x: 100, y: 100, w: 160, h: 80 });
    act(() => armDraw(env, 'scribble'));
    drag([
      [400, 100],
      [500, 100],
      [500, 200],
      [400, 200],
      [401, 101],
    ]);
    const closed = objects().at(-1) as ShapeObject;
    expect(closed.name).toBe('Forma Livre: Forma 2');
    expect(closed.fill).toEqual({ type: 'solid', color: OFFICE_DEFAULTS.fill });
  });

  it('Forma (cliques): cada clique um vértice; clicar perto do 1º fecha; duplo clique termina aberta; Esc cancela', async () => {
    const { store, env, page, at, objects } = mount();
    await waitFor(() => expect(page.querySelector('.nv-slide')).not.toBeNull());
    const click = (x: number, y: number, detail = 1) => {
      act(() => void fireEvent.pointerDown(page, { ...at(x, y), button: 0, buttons: 1, pointerId: 1, detail }));
      act(() => void fireEvent.pointerUp(page, { ...at(x, y), button: 0, buttons: 0, pointerId: 1, detail }));
    };
    act(() => armShape(env, { preset: 'freeform', name: 'Forma Livre: Forma', draw: 'freeform' }));
    click(100, 100);
    click(200, 100);
    click(200, 200);
    expect(store.getState().history.past).toHaveLength(0);
    click(101, 101); // perto do 1º
    const tri = objects().at(-1) as ShapeObject;
    expect(tri.fill).toEqual({ type: 'solid', color: OFFICE_DEFAULTS.fill });
    expect('custom' in tri.geometry && tri.geometry.custom.paths[0]?.commands.at(-1)).toEqual(['Z']);
    // duplo clique termina ABERTA
    act(() => armDraw(env, 'freeform'));
    click(600, 100);
    click(700, 150);
    click(700, 150, 2);
    const open = objects().at(-1) as ShapeObject;
    expect(open).toMatchObject({ x: 600, y: 100, w: 100, h: 50, fill: { type: 'none' } });
    expect(store.getState().history.past).toHaveLength(2);
    // Esc cancela o desenho em andamento
    act(() => armDraw(env, 'freeform'));
    click(300, 300);
    click(350, 320);
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }));
    expect(store.getState().history.past).toHaveLength(2);
    expect(store.getState().view.tool).toBe('draw'); // a ferramenta continua armada
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }));
    expect(store.getState().view.tool).toBe('select');
  });
});
