/**
 * Painel de Seleção (E07) em happy-dom: lista (o de cima primeiro), seleção sincronizada com o
 * store (clique, Ctrl, Shift, setas), renomear (duplo clique/F2/Enter/Esc e o protocolo de edição
 * pendente), olho e cadeado, Mostrar/Ocultar Tudo, Avançar/Recuar, filtro, grupos recolhidos,
 * arrastar para reordenar e para dentro/fora de um grupo, menu de contexto e comandos registrados.
 * Cada mudança = UMA entrada na história; desfazer devolve o documento igual.
 */
import { FluentProvider } from '@fluentui/react-components';
import {
  checkProjectIntegrity,
  emptySlide,
  multiply,
  objectMatrix,
  serializeDocument,
  validateProject,
  validateSectionFile,
  IDENTITY,
  type GroupObject,
  type Matrix2D,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorEnvProvider } from '../src/app/env.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { handleShortcut } from '../src/commands-ui/shortcuts.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { inheritanceOf, readObject } from '../src/doc/slide-view.ts';

// gancho da F5: o painel pergunta a herança ao slide visto (`inheritanceOf`, F4 = sempre `null`);
// o último teste simula a resposta da F5 para provar que a coluna aparece sem mudar o painel
vi.mock('../src/doc/slide-view.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/doc/slide-view.ts')>();
  return { ...real, inheritanceOf: vi.fn(real.inheritanceOf) };
});
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import {
  ROW_HEIGHT,
  ROW_HEIGHT_TOUCH,
  rowHeight,
  SelectionPane,
  TOUCH_DRAG_DELAY_MS,
} from '../src/panes/selection/SelectionPane.tsx';
import { selectionPaneView, setSelectionPaneView } from '../src/panes/selection/view.ts';
import { fakeClock, fixtureProject, fixtureStore, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());

const shape = (id: string, name: string, x: number, extra: Partial<ShapeObject> = {}): ShapeObject => ({
  id,
  name,
  kind: 'shape',
  x,
  y: 20,
  w: 40,
  h: 30,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#3366CC' },
  ...extra,
});

/** Objetos do slide sintético: Fundo, Grupo (girado, com A e B), Botão (hover), Título — de baixo para cima. */
function syntheticObjects(): SceneObject[] {
  return [
    shape('c.s1/1', 'Fundo', 0, { w: 960, h: 540, y: 0 }),
    {
      id: 'c.s1/2',
      name: 'Grupo',
      kind: 'group',
      x: 200,
      y: 100,
      w: 140,
      h: 60,
      rot: 30,
      children: [shape('c.s1/3', 'A', 0, { y: 0 }), shape('c.s1/4', 'B', 100, { y: 30, hidden: true })],
    } satisfies GroupObject,
    shape('c.s1/5', 'Botão', 500, { on: { hover: [{ do: 'next' }] } }),
    shape('c.s1/6', 'Título', 600),
  ];
}

function syntheticDoc(objects: SceneObject[] = syntheticObjects(), extra: Partial<Slide> = {}): EditorDoc {
  const slide: Slide = {
    ...emptySlide('c.s1'),
    background: { type: 'solid', color: '#FFFFFF' },
    objects,
    ...extra,
  } as Slide;
  const base = fixtureProject().project;
  const project: Project = {
    ...base,
    id: 'painel',
    start: 'c.s1',
    variables: [],
    chapters: [
      {
        id: 'c',
        title: 'C',
        start: 'c.s1',
        kind: 'story',
        onEnd: 'endShow',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: ['c.s1'] }],
      },
    ],
  };
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides: [slide] };
  return createDoc(project, [file]);
}

function syntheticStore(objects?: SceneObject[], extra?: Partial<Slide>): EditorStore {
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid() });
  store.getState().open(syntheticDoc(objects, extra), 'sintético');
  return store;
}

/**
 * O que seria gravado está válido (PLANO_F4 §1.7): `validateProject` + `validateSectionFile` +
 * `checkProjectIntegrity` sobre `sectionFiles(doc)`.
 */
function expectValid(store: EditorStore): void {
  const doc = store.getState().doc!;
  const pr = validateProject(JSON.parse(serializeDocument(doc.project)) as unknown);
  expect(pr.ok ? [] : pr.errors).toEqual([]);
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(JSON.parse(serializeDocument(f)) as unknown);
    expect(r.ok ? [] : r.errors).toEqual([]);
  }
  expect(checkProjectIntegrity(doc.project, sectionFiles(doc)).filter((i) => i.severity === 'error')).toEqual([]);
}

function mount(store: EditorStore) {
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={{ store, source: null, assets: null }}>
        <SelectionPane />
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return screen.getByTestId('selection-pane');
}

const names = (list: HTMLElement): string[] =>
  [...list.querySelectorAll('li')].map((li) => li.querySelector('span')?.textContent ?? '');
const row = (list: HTMLElement, name: string): HTMLElement => within(list).getByRole('treeitem', { name });
const sel = (store: EditorStore) => store.getState().selection.objects;
const obj = (store: EditorStore, id: string) => readObject(store.getState().doc!, 'c.s1', id)!;
const entries = (store: EditorStore) => store.getState().history.past.length;

function worldsOf(objects: readonly SceneObject[], parent: Matrix2D = IDENTITY, out = new Map<string, Matrix2D>()) {
  for (const o of objects) {
    const m = multiply(parent, objectMatrix(o));
    if (o.kind === 'group') worldsOf(o.children, m, out);
    else out.set(o.id, m);
  }
  return out;
}

/**
 * Arrasta a linha `from` até a altura `y` (px a partir do topo da lista — no happy-dom não há
 * layout). `beforeUp` roda com o ponteiro ainda apertado (indicador e sombra na tela).
 */
async function dragRow(el: HTMLElement, y: number, beforeUp?: () => void): Promise<void> {
  const start = Number(el.getAttribute('data-test-y') ?? 0);
  await act(async () => {
    fireEvent.pointerDown(el, { clientX: 20, clientY: start, button: 0, buttons: 1, isPrimary: true, pointerId: 1 });
  });
  await act(async () => {
    fireEvent.pointerMove(document, { clientX: 20, clientY: start + 8, buttons: 1, isPrimary: true, pointerId: 1 });
  });
  await act(async () => {
    fireEvent.pointerMove(window, { clientX: 20, clientY: y, buttons: 1, isPrimary: true, pointerId: 1 });
    fireEvent.pointerMove(document, { clientX: 20, clientY: y, buttons: 1, isPrimary: true, pointerId: 1 });
  });
  beforeUp?.();
  await act(async () => {
    fireEvent.pointerUp(document, { clientX: 20, clientY: y, button: 0, isPrimary: true, pointerId: 1 });
  });
}

/** Marca em cada linha a coordenada do meio dela (o happy-dom não calcula layout). */
function markRows(list: HTMLElement, h = ROW_HEIGHT): void {
  [...list.querySelectorAll('li')].forEach((li, i) => li.setAttribute('data-test-y', String(i * h + h / 2)));
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

/**
 * Arrasta a linha `el` com o DEDO até a altura `y`: toque longo (o `TouchSensor` só começa depois de
 * `TOUCH_DRAG_DELAY_MS` com o dedo parado), depois o dedo anda. `beforeUp` roda com o dedo na tela.
 */
async function touchDragRow(el: HTMLElement, y: number, beforeUp?: () => void): Promise<void> {
  const start = Number(el.getAttribute('data-test-y') ?? 0);
  const at = (cy: number) => [{ identifier: 1, clientX: 20, clientY: cy, target: el }];
  await act(async () => {
    fireEvent.pointerDown(el, { clientX: 20, clientY: start, button: 0, isPrimary: true, pointerType: 'touch' });
    fireEvent.touchStart(el, { touches: at(start), changedTouches: at(start) });
  });
  await wait(TOUCH_DRAG_DELAY_MS + 60);
  await act(async () => {
    fireEvent.touchMove(el, { touches: at(start + 10), changedTouches: at(start + 10) });
  });
  await act(async () => {
    fireEvent.touchMove(el, { touches: at(y), changedTouches: at(y) });
  });
  beforeUp?.();
  await act(async () => {
    fireEvent.touchEnd(el, { touches: [], changedTouches: at(y) });
  });
}

/** `matchMedia` do happy-dom com `(pointer: coarse)` ligado (tela de toque como ponteiro principal). */
async function withCoarsePointer(fn: () => Promise<void>): Promise<void> {
  const original = window.matchMedia;
  window.matchMedia = ((q: string) =>
    ({
      matches: q.includes('pointer: coarse'),
      media: q,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
  try {
    await fn();
  } finally {
    window.matchMedia = original;
  }
}

describe('Painel de Seleção (E07)', () => {
  it('lista o de cima primeiro, com nível, ícones de interação, olho e cadeado', () => {
    const { store } = fixtureStore();
    act(() => store.getState().select({ slide: 'demo.s257' }));
    const list = mount(store);
    expect(names(list)).toEqual(['Forma livre', 'Next', 'Seta', 'Caixa de fala']);
    expect(list.getAttribute('role')).toBe('tree');
    expect(row(list, 'Seta').getAttribute('aria-level')).toBe('2');
    expect(row(list, 'Next').getAttribute('aria-expanded')).toBe('true');
    // ☝ recebe o toque + clique na Seta; animação (typewriter) na caixa de fala
    expect(within(row(list, 'Seta')).getByRole('img', { name: 'Recebe o toque' })).toBeTruthy();
    expect(within(row(list, 'Seta')).getByRole('img', { name: 'Ação ao clicar' })).toBeTruthy();
    expect(within(row(list, 'Caixa de fala')).getByRole('img', { name: 'Animado' })).toBeTruthy();
    expect(within(row(list, 'Forma livre')).queryByTestId('interaction-icons')).toBeNull();
    expect(screen.getByRole('button', { name: 'Ocultar Caixa de fala' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bloquear Caixa de fala' })).toBeTruthy();
  });

  it('seleção sincronizada: clique, Ctrl+clique, Shift+clique (intervalo) e a seleção vinda do palco', () => {
    const store = syntheticStore();
    const list = mount(store);
    expect(names(list)).toEqual(['Título', 'Botão', 'Grupo', 'B', 'A', 'Fundo']);
    fireEvent.click(row(list, 'Botão'));
    expect(sel(store)).toEqual(['c.s1/5']);
    expect(store.getState().view.focus).toBe('canvas');
    fireEvent.click(row(list, 'Título'), { ctrlKey: true });
    expect(sel(store)).toEqual(['c.s1/5', 'c.s1/6']);
    fireEvent.click(row(list, 'Título'), { ctrlKey: true });
    expect(sel(store)).toEqual(['c.s1/5']);
    // Shift: do Botão (âncora: o último clique sem Shift) até o A — o grupo entra inteiro (A e B ficam de fora)
    fireEvent.click(row(list, 'Botão'));
    fireEvent.click(row(list, 'A'), { shiftKey: true });
    expect(sel(store)).toEqual(['c.s1/5', 'c.s1/2']);
    expect(row(list, 'Grupo').getAttribute('aria-selected')).toBe('true');
    // do palco para o painel
    act(() => store.getState().select({ objects: ['c.s1/1'] }));
    expect(row(list, 'Fundo').getAttribute('aria-selected')).toBe('true');
    expect(row(list, 'Botão').getAttribute('aria-selected')).toBe('false');
  });

  it('renomear: duplo clique + Enter grava (1 desfazer); Esc cancela; F2; o flush grava o que foi digitado e fecha o campo', () => {
    const store = syntheticStore();
    const initial = store.getState().doc;
    const list = mount(store);
    fireEvent.doubleClick(row(list, 'Botão').querySelector('span')!);
    const input = screen.getByRole('textbox', { name: 'Nome do objeto' }) as HTMLInputElement;
    expect(input.value).toBe('Botão');
    fireEvent.change(input, { target: { value: 'Seta próxima' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(obj(store, 'c.s1/5').name).toBe('Seta próxima');
    expect(store.getState().undoLabel()).toBe('Renomear objeto');
    expect(screen.queryByRole('textbox', { name: 'Nome do objeto' })).toBeNull();
    expectValid(store);
    act(() => void store.getState().undo());
    expect(obj(store, 'c.s1/5').name).toBe('Botão');
    expect(store.getState().doc).toEqual(initial);
    // Esc cancela
    fireEvent.doubleClick(row(list, 'Título').querySelector('span')!);
    const again = screen.getByRole('textbox', { name: 'Nome do objeto' });
    fireEvent.change(again, { target: { value: 'xxx' } });
    fireEvent.keyDown(again, { key: 'Escape' });
    expect(obj(store, 'c.s1/6').name).toBe('Título');
    expect(entries(store)).toBe(0);
    // F2 com o foco na lista; o texto digitado entra no documento no flush (Ctrl+Z, gravar, trocar de
    // slide) — e o campo fecha (senão o blur depois gravaria de novo)
    fireEvent.click(row(list, 'Fundo'));
    fireEvent.keyDown(row(list, 'Fundo'), { key: 'F2' });
    const f2 = screen.getByRole('textbox', { name: 'Nome do objeto' });
    fireEvent.change(f2, { target: { value: 'Cenário' } });
    act(() => store.getState().flushPending());
    expect(obj(store, 'c.s1/1').name).toBe('Cenário');
    expect(screen.queryByRole('textbox', { name: 'Nome do objeto' })).toBeNull();
    expect(entries(store)).toBe(1);
    expectValid(store);
    // nome vazio é recusado com aviso
    fireEvent.keyDown(row(list, 'Cenário'), { key: 'F2' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome do objeto' }), { target: { value: '   ' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Nome do objeto' }), { key: 'Enter' });
    expect(obj(store, 'c.s1/1').name).toBe('Cenário');
    expect(store.getState().messages.at(-1)?.text).toMatch(/vazio/);
    expect(selectionPaneView(store.getState().view).renaming).toBeNull();
  });

  it('olho e cadeado: um desfazer cada; Mostrar Tudo/Ocultar Tudo = uma entrada (com os filhos dos grupos)', () => {
    const store = syntheticStore();
    const before = store.getState().doc;
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar Título' }));
    expect(obj(store, 'c.s1/6').hidden).toBe(true);
    expectValid(store);
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear Título' }));
    expect(obj(store, 'c.s1/6').locked).toBe(true);
    expectValid(store);
    expect(screen.getByRole('button', { name: 'Desbloquear Título' }).getAttribute('aria-pressed')).toBe('true');
    expect(entries(store)).toBe(2);
    act(() => void store.getState().undo());
    act(() => void store.getState().undo());
    expect(store.getState().doc).toEqual(before);
    // Mostrar Tudo mostra o B (filho oculto do grupo)
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar Tudo' }));
    expect(obj(store, 'c.s1/4').hidden).toBeUndefined();
    expect(entries(store)).toBe(1);
    expectValid(store);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar Tudo' }));
    for (const id of ['c.s1/1', 'c.s1/2', 'c.s1/3', 'c.s1/4', 'c.s1/5', 'c.s1/6'])
      expect(obj(store, id).hidden).toBe(true);
    expect(entries(store)).toBe(2);
    expectValid(store);
    expect((screen.getByRole('button', { name: 'Ocultar Tudo' }) as HTMLButtonElement).disabled).toBe(true);
    act(() => void store.getState().undo());
    act(() => void store.getState().undo());
    expect(store.getState().doc).toEqual(before);
  });

  it('Avançar/Recuar mudam a ordem de desenho (= a ordem da lista)', () => {
    const store = syntheticStore();
    const before = store.getState().doc;
    const list = mount(store);
    fireEvent.click(row(list, 'Fundo'));
    fireEvent.click(screen.getByRole('button', { name: 'Avançar' }));
    expect(names(list)).toEqual(['Título', 'Botão', 'Fundo', 'Grupo', 'B', 'A']);
    expect(store.getState().doc!.slides['c.s1']!.objects.map((o) => o.name)).toEqual([
      'Grupo',
      'Fundo',
      'Botão',
      'Título',
    ]);
    expectValid(store);
    fireEvent.click(screen.getByRole('button', { name: 'Recuar' }));
    expect(names(list)).toEqual(['Título', 'Botão', 'Grupo', 'B', 'A', 'Fundo']);
    expectValid(store);
    act(() => void store.getState().undo());
    act(() => void store.getState().undo());
    expect(store.getState().doc).toEqual(before);
  });

  it('filtro por nome (sem acento) mostra o grupo acima; Esc limpa; grupo recolhido abre ao selecionar um filho', () => {
    const store = syntheticStore();
    const list = mount(store);
    const filter = screen.getByRole('searchbox', { name: 'Filtrar objetos por nome' });
    fireEvent.change(filter, { target: { value: 'botao' } });
    expect(names(screen.getByTestId('selection-pane'))).toEqual(['Botão']);
    fireEvent.change(filter, { target: { value: 'b' } });
    expect(names(screen.getByTestId('selection-pane'))).toEqual(['Botão', 'Grupo', 'B']);
    fireEvent.keyDown(filter, { key: 'Escape' });
    expect(names(screen.getByTestId('selection-pane'))).toHaveLength(6);
    // recolher o grupo
    fireEvent.click(screen.getByRole('button', { name: 'Recolher Grupo' }));
    expect(names(list)).toEqual(['Título', 'Botão', 'Grupo', 'Fundo']);
    expect(row(list, 'Grupo').getAttribute('aria-expanded')).toBe('false');
    // o palco seleciona o A: o grupo abre e a linha aparece selecionada
    act(() => store.getState().select({ objects: ['c.s1/3'] }));
    expect(names(list)).toEqual(['Título', 'Botão', 'Grupo', 'B', 'A', 'Fundo']);
    expect(row(list, 'A').getAttribute('aria-selected')).toBe('true');
    // recolher com o filho selecionado continua valendo (não reabre sozinho)
    fireEvent.click(screen.getByRole('button', { name: 'Recolher Grupo' }));
    expect(names(list)).toEqual(['Título', 'Botão', 'Grupo', 'Fundo']);
  });

  it('teclado da lista: setas (Shift estende), ← → recolhem/abrem, Esc limpa, Delete exclui', () => {
    const store = syntheticStore();
    const list = mount(store);
    fireEvent.click(row(list, 'Título'));
    fireEvent.keyDown(row(list, 'Título'), { key: 'ArrowDown' });
    expect(sel(store)).toEqual(['c.s1/5']);
    fireEvent.keyDown(row(list, 'Botão'), { key: 'ArrowDown', shiftKey: true });
    expect(sel(store)).toEqual(['c.s1/5', 'c.s1/2']);
    fireEvent.keyDown(row(list, 'Grupo'), { key: 'ArrowLeft' });
    expect(names(list)).toEqual(['Título', 'Botão', 'Grupo', 'Fundo']);
    fireEvent.keyDown(row(list, 'Grupo'), { key: 'ArrowRight' });
    expect(names(list)).toHaveLength(6);
    fireEvent.keyDown(row(list, 'Grupo'), { key: 'ArrowRight' }); // entra no 1º filho (B)
    expect(sel(store)).toEqual(['c.s1/4']);
    fireEvent.keyDown(row(list, 'B'), { key: 'ArrowLeft' }); // volta ao grupo
    expect(sel(store)).toEqual(['c.s1/2']);
    fireEvent.keyDown(row(list, 'Grupo'), { key: 'Escape' });
    expect(sel(store)).toEqual([]);
    const before = store.getState().doc;
    fireEvent.click(row(list, 'Título'));
    fireEvent.keyDown(row(list, 'Título'), { key: 'Delete' });
    expect(store.getState().doc!.slides['c.s1']!.objects.map((o) => o.name)).toEqual(['Fundo', 'Grupo', 'Botão']);
    expectValid(store);
    // o foco do teclado fica na lista, na linha que tomou o lugar (↓ continua andando)
    expect(document.activeElement).toBe(row(list, 'Botão'));
    fireEvent.keyDown(row(list, 'Botão'), { key: 'ArrowDown' });
    expect(sel(store)).toEqual(['c.s1/2']);
    act(() => void store.getState().undo());
    expect(names(list)).toHaveLength(6);
    expect(store.getState().doc).toEqual(before);
  });

  it('arrastar: reordena no mesmo pai e tira um filho do grupo girado sem mudar a aparência (1 desfazer cada)', async () => {
    const store = syntheticStore();
    const before = store.getState().doc!;
    const list = mount(store);
    markRows(list);
    // "Fundo" (última linha) para cima do "Título" (metade de cima da 1ª linha)
    await dragRow(row(list, 'Fundo'), 4);
    expect(store.getState().doc!.slides['c.s1']!.objects.map((o) => o.name)).toEqual([
      'Grupo',
      'Botão',
      'Título',
      'Fundo',
    ]);
    expect(entries(store)).toBe(1);
    expect(store.getState().undoLabel()).toBe('Mover objeto');
    expectValid(store);
    act(() => void store.getState().undo());
    expect(store.getState().doc).toEqual(before);
    // "A" (filho do grupo girado) para a linha de cima do "Botão" = desenhado POR CIMA dele, no slide
    markRows(list);
    await dragRow(row(list, 'A'), 1 * ROW_HEIGHT + 4);
    const s = store.getState().doc!.slides['c.s1']!;
    expect(s.objects.map((o) => o.name)).toEqual(['Fundo', 'Grupo', 'Botão', 'A', 'Título']);
    expect(names(list)).toEqual(['Título', 'A', 'Botão', 'Grupo', 'B', 'Fundo']);
    const w0 = worldsOf(before.slides['c.s1']!.objects);
    const w1 = worldsOf(s.objects);
    for (const [id, m] of w0) for (let k = 0; k < 6; k++) expect(Math.abs(w1.get(id)![k]! - m[k]!)).toBeLessThan(1e-6);
    expect(entries(store)).toBe(1);
    expectValid(store);
    // leitor de tela: textos do dnd-kit em pt-BR, com o NOME do objeto (nada do ID interno do arrastável)
    expect(document.querySelector('[id^="DndLiveRegion"]')?.textContent).toBe('A movido no slide.');
    expect(document.querySelector('[id^="DndDescribedBy"]')?.textContent).toMatch(/^Arraste a linha com o mouse/);
    expect(document.body.textContent).not.toMatch(/Draggable|draggable|selection-pane-rows/);
    // o clique que vem ao soltar não troca a seleção
    expect(sel(store)).toEqual(['c.s1/3']);
    act(() => void store.getState().undo());
    expect(store.getState().doc).toEqual(before);
    // o Grupo para dentro do próprio filho (metade de baixo do "B"): a sombra avisa e nada muda
    markRows(list);
    let ghost = '';
    await dragRow(row(list, 'Grupo'), 3 * ROW_HEIGHT + 20, () => {
      ghost = document.body.textContent ?? '';
    });
    expect(ghost).toMatch(/não cabe dentro dele mesmo/);
    expect(store.getState().doc).toEqual(before);
    expect(entries(store)).toBe(0);
  });

  it('arrastar RECUSA entrar/sair de grupo oculto ou animado (o jogo mudaria): nada muda, a sombra e a barra dizem por quê; reordenar dentro dele pode', async () => {
    // de baixo para cima: Fundo, Oculto (grupo oculto: C visível, D oculto), Animado (alvo da timeline: E, F), Título
    const objects: SceneObject[] = [
      shape('c.s1/1', 'Fundo', 0, { w: 960, h: 540, y: 0 }),
      {
        id: 'c.s1/2',
        name: 'Oculto',
        kind: 'group',
        x: 100,
        y: 100,
        w: 140,
        h: 60,
        hidden: true,
        children: [shape('c.s1/3', 'C', 0, { y: 0 }), shape('c.s1/4', 'D', 100, { y: 30, hidden: true })],
      } satisfies GroupObject,
      {
        id: 'c.s1/5',
        name: 'Animado',
        kind: 'group',
        x: 400,
        y: 100,
        w: 140,
        h: 60,
        children: [shape('c.s1/6', 'E', 0, { y: 0 }), shape('c.s1/7', 'F', 100, { y: 30 })],
      } satisfies GroupObject,
      shape('c.s1/8', 'Título', 600),
    ];
    const timeline = {
      main: [
        {
          trigger: 'auto',
          effects: [
            {
              target: { object: 'c.s1/5' },
              class: 'entr',
              start: 'with',
              delay: 0,
              behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1 }],
            },
          ],
        },
      ],
    } as NonNullable<Slide['timeline']>;
    const store = syntheticStore(objects, { timeline });
    expectValid(store);
    const before = store.getState().doc;
    const list = mount(store);
    expect(names(list)).toEqual(['Título', 'Animado', 'F', 'E', 'Oculto', 'D', 'C', 'Fundo']);
    const lastMessage = () => store.getState().messages.at(-1)?.text ?? '';
    const live = () => document.querySelector('[id^="DndLiveRegion"]')?.textContent ?? '';
    const tryDrag = async (name: string, y: number) => {
      markRows(list);
      let ghost = '';
      let cursor = '';
      let dashed = false;
      await dragRow(row(list, name), y, () => {
        ghost = screen.getByTestId('drag-ghost').textContent ?? '';
        cursor = document.body.style.cursor;
        dashed = screen.getByTestId('drop-indicator').className.split(' ').length > 1;
      });
      return { ghost, cursor, dashed };
    };
    // 1. "C" (visível) para fora do grupo OCULTO, por cima do Título: no jogo apareceria desde o início
    const out = await tryDrag('C', 4);
    expect(out.ghost).toBe('C — não sai de “Oculto” (oculto)');
    expect(out.cursor).toBe('not-allowed');
    expect(out.dashed).toBe(true);
    expect(store.getState().doc).toEqual(before);
    expect(entries(store)).toBe(0);
    expect(lastMessage()).toBe(
      'Não dá para tirar “C” do grupo “Oculto”: o grupo começa oculto no jogo, e fora dele “C” mudaria no jogo.',
    );
    expect(live()).toMatch(/^C não foi movido\. Não dá para tirar/);
    // 2. o Título (visível) para DENTRO do grupo oculto (metade de baixo da linha do grupo aberto): sumiria
    const into = await tryDrag('Título', 4 * ROW_HEIGHT + 20);
    expect(into.ghost).toBe('Título — não entra em “Oculto” (oculto)');
    expect(store.getState().doc).toEqual(before);
    expect(lastMessage()).toMatch(/^Não dá para pôr “Título” no grupo “Oculto”/);
    // 3. "E" para fora do grupo ANIMADO: perderia a animação do grupo
    const anim = await tryDrag('E', 4);
    expect(anim.ghost).toBe('E — não sai de “Animado” (animado)');
    expect(store.getState().doc).toEqual(before);
    expect(lastMessage()).toMatch(/^Não dá para tirar “E” do grupo “Animado”: o grupo tem animação/);
    expect(entries(store)).toBe(0);
    // 4. reordenar DENTRO do grupo oculto (C por cima de D, mesmo pai): pode — só a ordem de desenho
    const inside = await tryDrag('C', 5 * ROW_HEIGHT + 4);
    expect(inside.ghost).toBe('C');
    expect(inside.cursor).toBe('grabbing');
    expect(names(list)).toEqual(['Título', 'Animado', 'F', 'E', 'Oculto', 'C', 'D', 'Fundo']);
    expect(entries(store)).toBe(1);
    expect(store.getState().undoLabel()).toBe('Mover objeto');
    expectValid(store);
    act(() => void store.getState().undo());
    expect(store.getState().doc).toEqual(before);
  });

  it('renomear: no campo, as teclas do navegador continuam seguradas (Ctrl+R, F5, Alt+←, Ctrl+P) e as de texto ficam com o campo', () => {
    const store = syntheticStore();
    const list = mount(store);
    // como a janela do editor (App.tsx): os atalhos na fase de borbulha da janela
    const reg = createRegistry();
    const env = { store, source: null, assets: null };
    const seen: string[] = [];
    const onKey = (e: KeyboardEvent): void => {
      seen.push(e.key);
      if (handleShortcut(e, reg, env) !== 'none') e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    try {
      fireEvent.doubleClick(row(list, 'Botão').querySelector('span')!);
      const input = screen.getByRole('textbox', { name: 'Nome do objeto' });
      fireEvent.change(input, { target: { value: 'Novo nome' } });
      // `fireEvent` devolve false quando alguém fez preventDefault
      expect(fireEvent.keyDown(input, { key: 'r', code: 'KeyR', ctrlKey: true })).toBe(false);
      expect(fireEvent.keyDown(input, { key: 'F5', code: 'F5' })).toBe(false);
      expect(fireEvent.keyDown(input, { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true })).toBe(false);
      expect(fireEvent.keyDown(input, { key: 'p', code: 'KeyP', ctrlKey: true })).toBe(false);
      expect(seen).toEqual(['r', 'F5', 'ArrowLeft', 'p']);
      // teclas de TEXTO são do campo: nada de excluir o objeto, andar na lista ou desfazer o documento
      for (const k of [
        { key: 'Delete', code: 'Delete' },
        { key: 'Backspace', code: 'Backspace' },
        { key: 'ArrowDown', code: 'ArrowDown' },
        { key: 'Home', code: 'Home' },
        { key: 'a', code: 'KeyA' },
        { key: 'z', code: 'KeyZ', ctrlKey: true },
      ])
        expect(fireEvent.keyDown(input, k), k.key).toBe(true);
      expect(entries(store)).toBe(0);
      expect(sel(store)).toEqual(['c.s1/5']);
      expect(screen.getByRole('textbox', { name: 'Nome do objeto' })).toBe(input);
      // Enter grava e fica no campo (não chega à janela)
      seen.length = 0;
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
      expect(seen).toEqual([]);
      expect(obj(store, 'c.s1/5').name).toBe('Novo nome');
      expect(entries(store)).toBe(1);
      expectValid(store);
    } finally {
      window.removeEventListener('keydown', onKey);
    }
  });

  it('Desfazer com o campo de renomear aberto: volta o nome original, fecha o campo e o Refazer guarda o nome', () => {
    const store = syntheticStore();
    const list = mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear Título' }));
    fireEvent.doubleClick(row(list, 'Botão').querySelector('span')!);
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome do objeto' }), { target: { value: 'Digitado' } });
    // o Desfazer da barra de acesso rápido (o foco continua no campo) = store.undo()
    act(() => void store.getState().undo());
    expect(obj(store, 'c.s1/5').name).toBe('Botão');
    expect(screen.queryByRole('textbox', { name: 'Nome do objeto' })).toBeNull();
    expect(selectionPaneView(store.getState().view).renaming).toBeNull();
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Bloquear objeto']);
    expect(store.getState().redoLabel()).toBe('Renomear objeto');
    expect(obj(store, 'c.s1/6').locked).toBe(true);
    expect(document.activeElement).toBe(row(list, 'Botão'));
    expectValid(store);
    // nada grava de novo depois (o campo fechou): o Refazer continua lá
    act(() => store.getState().flushPending());
    expect(store.getState().redoLabel()).toBe('Renomear objeto');
    act(() => void store.getState().redo());
    expect(obj(store, 'c.s1/5').name).toBe('Digitado');
    expectValid(store);
  });

  it('rolar: clique, Ctrl/Shift+clique e setas NÃO rolam até a 1ª selecionada; a seleção vinda do palco rola até ela', async () => {
    const proto = Element.prototype as unknown as Record<string, unknown>;
    const original = proto['scrollIntoView'];
    const calls: string[] = [];
    proto['scrollIntoView'] = function (this: Element) {
      calls.push(this.getAttribute('data-object') ?? '');
    };
    try {
      const many = Array.from({ length: 100 }, (_, i) => shape(`c.s1/${i + 1}`, `Forma ${i + 1}`, i));
      const store = syntheticStore(many);
      const list = mount(store);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 60));
      });
      fireEvent.click(row(list, 'Forma 100'));
      fireEvent.click(row(list, 'Forma 50'), { ctrlKey: true });
      fireEvent.click(row(list, 'Forma 10'), { shiftKey: true });
      expect(sel(store)).toHaveLength(41);
      fireEvent.keyDown(row(list, 'Forma 10'), { key: 'ArrowDown' });
      expect(sel(store)).toEqual(['c.s1/9']);
      expect(calls).toEqual([]);
      // de fora do painel (palco, Localizar): rola até a linha
      act(() => store.getState().select({ objects: ['c.s1/1'] }));
      expect(calls).toEqual(['c.s1/1']);
    } finally {
      proto['scrollIntoView'] = original;
    }
  });

  it('menu de contexto: botão direito seleciona a linha; itens do menu apontam para comandos registrados', () => {
    const store = syntheticStore();
    const list = mount(store);
    fireEvent.contextMenu(row(list, 'Título'));
    expect(sel(store)).toEqual(['c.s1/6']);
    const reg = createRegistry();
    const items = menuItems('selectionPane');
    expect(items.length).toBeGreaterThan(10);
    for (const i of items) expect(reg.get(i.command), i.command).toBeDefined();
    // os comandos do painel são reais (habilitados conforme a seleção)
    const env = { store, source: null, assets: null };
    for (const id of [
      'selectionPane.showAll',
      'selectionPane.hideAll',
      'selectionPane.toggleHidden',
      'selectionPane.toggleLocked',
      'selectionPane.rename',
    ]) {
      expect(reg.get(id)!.pending).toBeUndefined();
    }
    expect(reg.isEnabled(reg.get('selectionPane.rename')!, env)).toBe(true);
    act(() => void reg.run('selectionPane.toggleLocked', env));
    expect(obj(store, 'c.s1/6').locked).toBe(true);
    expect(reg.get('selectionPane.toggleLocked')!.checked!(env)).toBe(true);
    act(() => void reg.run('selectionPane.rename', env));
    expect(selectionPaneView(store.getState().view).renaming).toBe('c.s1/6');
    expect(store.getState().view.taskPane).toBe('selection');
    expect(screen.getByRole('textbox', { name: 'Nome do objeto' })).toBeTruthy();
  });

  it('lista longa: o 1º quadro desenha só as linhas que cabem na janela (e a selecionada); o resto vem no seguinte', async () => {
    // 100 formas: o 1º quadro desenha as que cabem na janela do happy-dom (768 px / 26 px + 4 = 34)
    const many = Array.from({ length: 100 }, (_, i) => shape(`c.s1/${i + 1}`, `Forma ${i + 1}`, i));
    const store = syntheticStore(many);
    const list = mount(store);
    const first = list.querySelectorAll('li').length;
    expect(first).toBeLessThan(100);
    expect(first).toBeGreaterThanOrEqual(24);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.getByTestId('selection-pane').querySelectorAll('li')).toHaveLength(100);
    cleanup();
    // a seleção que vem do palco lá embaixo já aparece no 1º quadro (o painel rola até ela)
    const store2 = syntheticStore(many);
    act(() => store2.getState().select({ objects: ['c.s1/1'] }));
    const list2 = mount(store2);
    expect(list2.querySelectorAll('li').length).toBeGreaterThan(first);
    expect(row(list2, 'Forma 1').getAttribute('aria-selected')).toBe('true');
  });

  it('herança (gancho da F5): F4 sem coluna; quando o slide visto diz "herdado", a linha mostra o ícone e a dica', () => {
    const store = syntheticStore();
    const list = mount(store);
    // F4: `inheritanceOf` de verdade (sempre `null`) — nenhuma linha com o ícone
    expect(within(list).queryAllByRole('img', { name: 'Herdado' })).toHaveLength(0);
    expect(vi.mocked(inheritanceOf)).toHaveBeenCalledWith(store.getState().doc, 'c.s1', 'c.s1/6');
    cleanup();
    // F5 simulada: o Título vem do slide 1 com sobrescrita; o Botão, sem
    vi.mocked(inheritanceOf).mockImplementation((_doc, _slide, id) =>
      id === 'c.s1/6'
        ? { base: 'c.s1', overridden: true }
        : id === 'c.s1/5'
          ? { base: 'c.s1', overridden: false }
          : null,
    );
    try {
      const list2 = mount(syntheticStore());
      const t = within(row(list2, 'Título')).getByRole('img', { name: 'Herdado' });
      expect(t.getAttribute('title')).toBe('Herdado do slide 1, com mudança só nesta fala');
      const b = within(row(list2, 'Botão')).getByRole('img', { name: 'Herdado' });
      expect(b.getAttribute('title')).toBe('Herdado do slide 1 (mudar aqui pergunta o alcance)');
      expect(within(row(list2, 'Fundo')).queryByRole('img', { name: 'Herdado' })).toBeNull();
    } finally {
      vi.mocked(inheritanceOf).mockImplementation(() => null); // F4 de novo
    }
  });

  it('Renomear (Pesquisar/menu) num objeto que o filtro esconde, dentro de um grupo recolhido: o filtro sai, o grupo abre e o campo aparece; sem linha, o "renomear" cai', () => {
    const store = syntheticStore();
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Recolher Grupo' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filtrar objetos por nome' }), {
      target: { value: 'zzz-nao-existe' },
    });
    expect(screen.getByText('Nenhum objeto com “zzz-nao-existe” no nome.')).toBeTruthy();
    // o palco seleciona o A (filho do Grupo recolhido) e a Pesquisa roda "Renomear"
    act(() => store.getState().select({ objects: ['c.s1/3'] }));
    const reg = createRegistry();
    const env = { store, source: null, assets: null };
    act(() => void reg.run('selectionPane.rename', env));
    const view = selectionPaneView(store.getState().view);
    expect(view).toMatchObject({ filter: '', renaming: 'c.s1/3' });
    expect(view.collapsed).not.toContain('c.s1/2');
    const box = screen.getByRole('textbox', { name: 'Nome do objeto' }) as HTMLInputElement;
    expect(document.activeElement).toBe(box);
    fireEvent.change(box, { target: { value: 'Roda' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(obj(store, 'c.s1/3').name).toBe('Roda');
    expect(selectionPaneView(store.getState().view).renaming).toBeNull();
    expect(entries(store)).toBe(1);
    // quem ligar o `renaming` por fora com a linha escondida: o painel abre o caminho
    act(() => setSelectionPaneView(store, { filter: 'título', collapsed: ['c.s1/2'] }));
    act(() => setSelectionPaneView(store, { renaming: 'c.s1/4' }));
    expect(selectionPaneView(store.getState().view)).toMatchObject({ filter: '', collapsed: [], renaming: 'c.s1/4' });
    // (a lista de antes saiu com o filtro sem resultado: a de agora é outra)
    expect(within(screen.getByTestId('selection-pane')).getByRole('textbox', { name: 'Nome do objeto' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Nome do objeto' }), { key: 'Escape' });
    // objeto que não está no slide: o "renomear" cai (o arrastar não fica desligado à toa)
    act(() => setSelectionPaneView(store, { renaming: 'c.s1/999' }));
    expect(selectionPaneView(store.getState().view).renaming).toBeNull();
    expect(reg.isEnabled(reg.get('selectionPane.rename')!, env)).toBe(true);
  });

  it('toque: tocar seleciona; toque LONGO e arrastar com o dedo reordena (1 desfazer); dedo que já sai andando não arrasta; o menu de contexto não abre durante o arrasto', async () => {
    const store = syntheticStore();
    const before = store.getState().doc!;
    const outer = vi.fn();
    render(
      <FluentProvider theme={vnboboTheme}>
        <EditorEnvProvider env={{ store, source: null, assets: null }}>
          <div onContextMenu={outer}>
            <SelectionPane />
          </div>
        </EditorEnvProvider>
      </FluentProvider>,
    );
    const list = screen.getByTestId('selection-pane');
    // tocar (sem segurar) = selecionar
    markRows(list);
    fireEvent.click(row(list, 'Botão'));
    expect(sel(store)).toEqual(['c.s1/5']);
    // dedo que sai andando logo (rolar a lista): nada é arrastado
    const fundo = row(list, 'Fundo');
    const y0 = Number(fundo.getAttribute('data-test-y'));
    const at = (cy: number) => [{ identifier: 2, clientX: 20, clientY: cy, target: fundo }];
    await act(async () => {
      fireEvent.touchStart(fundo, { touches: at(y0), changedTouches: at(y0) });
      fireEvent.touchMove(fundo, { touches: at(y0 - 40), changedTouches: at(y0 - 40) });
    });
    await wait(TOUCH_DRAG_DELAY_MS + 60);
    await act(async () => {
      fireEvent.touchEnd(fundo, { touches: [], changedTouches: at(y0 - 40) });
    });
    expect(screen.queryByTestId('drag-ghost')).toBeNull();
    expect(store.getState().doc).toBe(before);
    // toque longo no "Fundo" e o dedo leva para cima do "Título": reordena
    markRows(list);
    let ghost = '';
    let menuOpened = true;
    await touchDragRow(row(list, 'Fundo'), 4, () => {
      ghost = screen.getByTestId('drag-ghost').textContent ?? '';
      // o toque longo do dedo também dispara o menu de contexto: durante o arrasto ele não abre
      menuOpened = fireEvent.contextMenu(row(list, 'Título'));
    });
    expect(ghost).toBe('Fundo');
    expect(menuOpened).toBe(false);
    expect(outer).not.toHaveBeenCalled();
    expect(store.getState().doc!.slides['c.s1']!.objects.map((o) => o.name)).toEqual([
      'Grupo',
      'Botão',
      'Título',
      'Fundo',
    ]);
    expect(entries(store)).toBe(1);
    expectValid(store);
    act(() => void store.getState().undo());
    expect(store.getState().doc).toEqual(before);
    // sem arrasto, o botão direito volta a abrir o menu
    fireEvent.contextMenu(row(list, 'Título'));
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it('tela de toque como ponteiro principal: linhas de 44 px (alvos de toque) e o arrastar mede por elas', async () => {
    expect(rowHeight()).toBe(ROW_HEIGHT);
    await withCoarsePointer(async () => {
      expect(rowHeight()).toBe(ROW_HEIGHT_TOUCH);
      const store = syntheticStore();
      const list = mount(store);
      markRows(list, ROW_HEIGHT_TOUCH);
      // "A" (filho do Grupo) para a metade de cima da 2ª linha (Botão): sai do grupo, por cima do Botão
      await dragRow(row(list, 'A'), 1 * ROW_HEIGHT_TOUCH + 6);
      expect(store.getState().doc!.slides['c.s1']!.objects.map((o) => o.name)).toEqual([
        'Fundo',
        'Grupo',
        'Botão',
        'A',
        'Título',
      ]);
      expect(entries(store)).toBe(1);
    });
  });

  it('Transformar: tirar uma peça de um grupo que casa com o slide anterior é recusado (a sombra e a barra dizem por quê); nada muda', async () => {
    // c.s1 → c.s2 (entra com Transformar): o "Carro" (A, B) está nos dois e casa por nome + conteúdo
    const car = (s: string, dx: number): GroupObject => ({
      id: `${s}/2`,
      name: 'Carro',
      kind: 'group',
      x: 200 + dx,
      y: 100,
      w: 140,
      h: 60,
      // cores diferentes: duas peças distintas (o conteúdo do grupo, para o Morph, não depende da ordem delas)
      children: [
        shape(`${s}/3`, 'A', 0, { y: 0 }),
        shape(`${s}/4`, 'B', 100, { y: 30, fill: { type: 'solid', color: '#AA0000' } }),
      ],
    });
    const mk = (id: string, objects: SceneObject[], extra: Partial<Slide> = {}): Slide =>
      ({ ...emptySlide(id), background: { type: 'solid', color: '#FFFFFF' }, objects, ...extra }) as Slide;
    const slides = [
      mk('c.s1', [shape('c.s1/1', 'Fundo', 0, { w: 960, h: 540, y: 0 }), car('c.s1', 0)]),
      mk('c.s2', [shape('c.s2/1', 'Fundo', 0, { w: 960, h: 540, y: 0 }), car('c.s2', 300)], {
        transition: { type: 'morph', ms: 1000 },
      }),
    ];
    const base = fixtureProject().project;
    const project: Project = {
      ...base,
      id: 'painel',
      start: 'c.s1',
      variables: [],
      chapters: [
        {
          id: 'c',
          title: 'C',
          start: 'c.s1',
          kind: 'story',
          onEnd: 'endShow',
          sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: ['c.s1', 'c.s2'] }],
        },
      ],
    };
    const clock = fakeClock();
    const store = createEditorStore({ now: clock.now, newUlid: seqUlid() });
    store
      .getState()
      .open(createDoc(project, [{ format: 'novelo/1', chapter: 'c', section: 'main', slides }]), 'sintético');
    expectValid(store);
    act(() => store.getState().select({ slide: 'c.s2' }));
    const before = store.getState().doc;
    const list = mount(store);
    expect(names(list)).toEqual(['Carro', 'B', 'A', 'Fundo']);
    markRows(list);
    let ghost = '';
    let cursor = '';
    await dragRow(row(list, 'A'), 4, () => {
      ghost = screen.getByTestId('drag-ghost').textContent ?? '';
      cursor = document.body.style.cursor;
    });
    expect(ghost).toBe('A — não sai de “Carro” (Transformar)');
    expect(cursor).toBe('not-allowed');
    expect(store.getState().doc).toBe(before);
    expect(entries(store)).toBe(0);
    expect(store.getState().messages.at(-1)?.text).toMatch(
      /^Não dá para tirar “A” do grupo “Carro”: este slide entra com a transição Transformar vindo do slide 1,/,
    );
    // reordenar DENTRO do Carro continua livre (mesmo pai)
    markRows(list);
    await dragRow(row(list, 'A'), 1 * ROW_HEIGHT + 4);
    expect(names(list)).toEqual(['Carro', 'A', 'B', 'Fundo']);
    expect(entries(store)).toBe(1);
    // ...e, desde a W6 (pedido 1 do E10), a ordem dos filhos NÃO entra no conteúdo do grupo que o Morph compara: o
    // Carro continua casando — nenhum aviso de Transformar
    expect(store.getState().messages.some((m) => m.text.startsWith('A nova ordem muda'))).toBe(false);
  });
});
