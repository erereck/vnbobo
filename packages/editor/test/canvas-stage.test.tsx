/**
 * Palco MONTADO (E05, happy-dom): o `SlideCanvas` de verdade com o MESMO @vnbobo/render do
 * player, o ponteiro passando pelo componente até a ferramenta ativa (prévia por `setVisual` no
 * slide montado, re-render SUSPENSO durante o gesto, UM comando no fim), Ctrl+roda ampliando
 * CENTRADO no mouse e "Mostrar Objetos Ocultos" esmaecido sem mudar o documento. As contas e as
 * ferramentas sem DOM ficam em `canvas-transform`/`canvas-tools`.
 */
import { FluentProvider } from '@fluentui/react-components';
import type { GroupObject, SceneObject, ShapeObject, Slide } from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import {
  clickCount,
  HIDDEN_FADE_OPACITY,
  MULTI_CLICK,
  SlideCanvas,
  unhideSlide,
  WHEEL_ZOOM,
} from '../src/canvas/SlideCanvas.tsx';
import { readObject, viewSlide } from '../src/doc/slide-view.ts';
import { fixtureStore } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());

const assets = { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' };
/** Canto da página na tela antes de rolar (px) — o happy-dom não faz layout. */
const PAGE = { left: 100, top: 50 };

function mount(slide: string) {
  const { store } = fixtureStore();
  store.getState().select({ slide, slides: [slide], objects: [] });
  const env: EditorEnv = { store, source: null, assets };
  const r = render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <SlideCanvas />
      </EditorEnvProvider>
    </FluentProvider>,
  );
  const viewport = r.getByTestId('slide-canvas');
  const page = r.getByTestId('slide-page');
  const zoom = (): number => store.getState().view.effectiveZoom;
  // a página na tela: canto fixo menos a rolagem; tamanho = palco × escala
  page.getBoundingClientRect = () => {
    const left = PAGE.left - viewport.scrollLeft;
    const top = PAGE.top - viewport.scrollTop;
    const width = 960 * zoom();
    const height = 540 * zoom();
    return { left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) };
  };
  const toClient = (x: number, y: number) => ({
    clientX: PAGE.left - viewport.scrollLeft + x * zoom(),
    clientY: PAGE.top - viewport.scrollTop + y * zoom(),
  });
  return { store, viewport, page, zoom, toClient };
}

/** O slide montado (raiz `.nv-slide` já trocada, sem a opacidade 0 do buffer duplo). */
async function mounted(page: HTMLElement, not?: Element | null): Promise<HTMLElement> {
  let root: HTMLElement | null = null;
  await waitFor(() => {
    root = page.querySelector<HTMLElement>('.nv-slide');
    expect(root).not.toBeNull();
    expect(root!.style.opacity).toBe('');
    if (not) expect(root).not.toBe(not);
  });
  return root!;
}

const objectEl = (page: HTMLElement, id: string) => page.querySelector<HTMLElement>(`[data-nv-id="${id}"]`)!;

/**
 * Roda do mouse (o `WheelEvent` do happy-dom ignora `ctrlKey`/`clientX` do dicionário: os
 * campos vão definidos no evento). Devolve `false` se a página segurou (`preventDefault`).
 */
function wheel(el: Element, init: { ctrlKey?: boolean; deltaY: number; clientX: number; clientY: number }): boolean {
  const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: init.deltaY });
  for (const [k, v] of Object.entries({ ...init, ctrlKey: !!init.ctrlKey, metaKey: false })) {
    Object.defineProperty(e, k, { value: v });
  }
  let result = true;
  act(() => {
    result = el.dispatchEvent(e);
  });
  return result;
}

describe('SlideCanvas: ponteiro → ferramenta, prévia e UM comando', () => {
  it('arrastar mexe só no slide montado (sem remontar) e grava uma entrada no fim', async () => {
    const { store, page, toClient } = mount('demo.s256');
    const root0 = await mounted(page);
    const id = 'demo.s256/3'; // forma 380,320 200×60
    // o alvo é a página (como no navegador); o evento sobe até a área do palco
    fireEvent.pointerDown(page, { ...toClient(480, 350), button: 0, buttons: 1, pointerId: 1 });
    expect(store.getState().selection.objects).toEqual([id]);
    for (const [x, y] of [
      [490, 355],
      [505, 362],
      [520, 370],
    ] as const) {
      fireEvent.pointerMove(page, { ...toClient(x, y), button: 0, buttons: 1, pointerId: 1 });
    }
    // prévia: só `setVisual` no objeto montado; nada no documento; o slide NÃO foi remontado
    expect(objectEl(page, id).style.transform).toContain('translate(40px, 20px)');
    expect(store.getState().history.past).toHaveLength(0);
    expect(page.querySelector('.nv-slide')).toBe(root0);
    fireEvent.pointerUp(page, { ...toClient(520, 370), button: 0, buttons: 0, pointerId: 1 });
    expect(store.getState().history.past).toHaveLength(1);
    expect(store.getState().history.past[0]!.label).toBe('Mover objeto');
    expect(readObject(store.getState().doc!, 'demo.s256', id)).toMatchObject({ x: 420, y: 340, w: 200, h: 60 });
    // re-render solto: o slide é remontado com a pose nova (sem a prévia)
    await mounted(page, root0);
    expect(objectEl(page, id).style.transform).not.toContain('translate');
    // Ctrl+Z volta exato
    act(() => void store.getState().undo());
    expect(readObject(store.getState().doc!, 'demo.s256', id)).toMatchObject({ x: 380, y: 320 });
  });
});

describe('SlideCanvas: duplo clique contado pelo palco (o `detail` do ponteiro é 0 no Edge)', () => {
  it('clickCount: 2º pointerdown perto e rápido = 2; longe, tarde ou outro botão = 1; `detail` nativo vence', () => {
    const at = (t: number, x: number, button = 0, detail = 0) => ({
      detail,
      timeStamp: t,
      clientX: x,
      clientY: 10,
      button,
    });
    const a = clickCount(null, at(1000, 10));
    expect(a.count).toBe(1);
    const b = clickCount(a, at(1000 + MULTI_CLICK.ms - 1, 12));
    expect(b.count).toBe(2);
    expect(clickCount(b, at(1600, 12)).count).toBe(3);
    expect(clickCount(a, at(1000 + MULTI_CLICK.ms + 1, 10)).count).toBe(1);
    expect(clickCount(a, at(1100, 10 + MULTI_CLICK.slopPx + 1)).count).toBe(1);
    expect(clickCount(a, at(1100, 10, 2)).count).toBe(1);
    expect(clickCount(a, at(9000, 99, 0, 3)).count).toBe(3);
  });

  it('no palco: o 2º clique rápido numa forma dentro de um grupo vai DIRETO a ela (gancho do texto)', async () => {
    const { store, page, toClient } = mount('demo.s257');
    await mounted(page);
    const at = { ...toClient(900, 485), button: 0, pointerId: 1 }; // grupo "Next" (880,470 40×30) e a seta
    fireEvent.pointerDown(page, { ...at, buttons: 1 });
    fireEvent.pointerUp(page, { ...at, buttons: 0 });
    expect(store.getState().selection.objects).toEqual(['demo.s257/7']);
    fireEvent.pointerDown(page, { ...at, buttons: 1 });
    // já no pointerdown (o 2º clique COMUM só entra no grupo ao soltar)
    expect(store.getState().selection.objects).toEqual(['demo.s257/8']);
    fireEvent.pointerUp(page, { ...at, buttons: 0 });
    expect(store.getState().selection.objects).toEqual(['demo.s257/8']);
    expect(store.getState().history.past).toHaveLength(0);
  });
});

describe('SlideCanvas: zoom com Ctrl+roda centrado no mouse', () => {
  it('amplia um passo; o ponto do slide sob o mouse fica parado; sem Ctrl a roda é da rolagem', async () => {
    const { store, page, zoom } = mount('demo.s256');
    await mounted(page);
    const z0 = zoom();
    expect(store.getState().view.zoom).toBe('fit');
    // sem Ctrl: nada muda (a roda rola)
    expect(wheel(page, { deltaY: -100, clientX: 400, clientY: 300 })).toBe(true);
    expect(store.getState().view.zoom).toBe('fit');
    const mouse = { x: 400, y: 300 };
    const under = { x: (mouse.x - PAGE.left) / z0, y: (mouse.y - PAGE.top) / z0 };
    // com Ctrl: o navegador NÃO amplia a página (preventDefault) e o editor amplia o palco
    expect(wheel(page, { ctrlKey: true, deltaY: -100, clientX: mouse.x, clientY: mouse.y })).toBe(false);
    const z1 = store.getState().view.zoom as number;
    expect(z1).toBeCloseTo(Math.round(z0 * WHEEL_ZOOM.step * 1000) / 1000, 9);
    await waitFor(() => expect(zoom()).toBeCloseTo(z1, 9));
    // o mesmo ponto do slide continua sob o mouse (a rolagem compensou)
    const r = page.getBoundingClientRect();
    expect((mouse.x - r.left) / z1).toBeCloseTo(under.x, 6);
    expect((mouse.y - r.top) / z1).toBeCloseTo(under.y, 6);
    // reduzir (roda para baixo) volta um passo
    wheel(page, { ctrlKey: true, deltaY: 100, clientX: mouse.x, clientY: mouse.y });
    expect(store.getState().view.zoom).toBeCloseTo(Math.round((z1 / WHEEL_ZOOM.step) * 1000) / 1000, 9);
  });
});

describe('SlideCanvas: Mostrar Objetos Ocultos', () => {
  it('desenha o oculto ESMAECIDO só no editor; o documento e a história não mudam', async () => {
    const { store, page } = mount('demo.s257');
    const hidden = 'demo.s257/9';
    const root0 = await mounted(page);
    expect(objectEl(page, hidden).style.visibility).toBe('hidden');
    const doc0 = store.getState().doc;
    act(() => store.getState().setView({ showHidden: true }));
    await mounted(page, root0);
    const el = objectEl(page, hidden);
    expect(el.style.visibility).not.toBe('hidden');
    expect(Number(el.style.opacity)).toBeCloseTo(HIDDEN_FADE_OPACITY, 6);
    expect(store.getState().doc).toBe(doc0);
    expect(readObject(doc0!, 'demo.s257', hidden)!.hidden).toBe(true);
    expect(store.getState().history.past).toHaveLength(0);
    // a conta pura: só os ocultos ficam visíveis, o resto mantém a referência
    const slide = viewSlide(doc0, 'demo.s257')!;
    const { slide: shown, faded } = unhideSlide(slide);
    expect([...faded]).toEqual([hidden]);
    expect(shown.objects[0]).toBe(slide.objects[0]);
  });

  it('oculto DENTRO de grupo oculto: só o de cima esmaece (0,35, não 0,35 × 0,35 = 12 %)', () => {
    const box = { x: 0, y: 0, w: 10, h: 10 };
    const leaf = (id: string, hidden = false): ShapeObject => ({
      id,
      name: id,
      kind: 'shape',
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
      ...box,
      ...(hidden ? { hidden: true } : {}),
    });
    const group = (id: string, children: SceneObject[], hidden = false): GroupObject => ({
      id,
      name: id,
      kind: 'group',
      ...box,
      ...(hidden ? { hidden: true } : {}),
      children,
    });
    const slide: Slide = {
      ...viewSlide(fixtureStore().store.getState().doc, 'demo.s257')!,
      objects: [
        group('g', [leaf('g/a', true), leaf('g/b'), group('g/n', [leaf('g/n/c', true)])], true),
        group('top', [leaf('top/a', true)]),
      ],
    };
    const { slide: shown, faded } = unhideSlide(slide);
    // o grupo oculto e o filho oculto de um grupo VISÍVEL; os de dentro do grupo oculto não
    expect([...faded].sort()).toEqual(['g', 'top/a']);
    // todos aparecem na montagem do editor; o slide do documento continua com os ocultos
    const flat = (list: readonly SceneObject[]): boolean[] =>
      list.flatMap((o) => [!!o.hidden, ...(o.kind === 'group' ? flat(o.children) : [])]);
    expect(flat(shown.objects).some(Boolean)).toBe(false);
    expect(flat(slide.objects).filter(Boolean)).toHaveLength(4);
  });
});
