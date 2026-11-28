/**
 * Interface dos LAYOUTS DE JOGO (V05 — docs/PLANO_F5.md), sobre a fixture SINTÉTICA `vn` e o modelo
 * "Novela visual" do Novo projeto (nada dos jogos):
 *
 * - os controles PLANEJADOS entregues: Exibir › Slide Mestre (`view.master`), Página Inicial › Novo Slide ▾
 *   (`slide.newMenu`) e Layout ▾ (`slide.layout`); a ordem das ondas (projeto sem a F5 = desabilitados);
 * - Layout ▾ troca o layout do slide (1 entrada); Novo Slide ▾ › slide com o layout;
 * - Slide Mestre: lista dos layouts, Inserir modelo, objeto selecionado (papel no painel), Delete + Ctrl+Z,
 *   prévia com a fala de exemplo, Fechar (a janela é modal enquanto aberta);
 * - papéis no Painel de Seleção (selos das vagas, clicáveis; faixa de aviso);
 * - janelas Criar layout a partir da seleção e Nova Fala na cena….
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Project, SectionFile, ShapeObject, Slide } from '@vnbobo/format';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { overlayDefs, Overlays } from '../src/app/extensions.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, topModal, type EditorStore } from '../src/doc/store.ts';
import { novelaVisual } from '../templates/projects.ts';
import { RIBBON_CONTROLS } from '../src/layouts/layouts.ribbon.tsx';
import { closeMaster, masterView, openFromSelection, openMaster, openScenePicker } from '../src/layouts/state.ts';
import { roleBadges } from '../src/panes/selection/ext.ts';
import { SELECTION_PANE_ROLES } from '../src/panes/selection/SelectionPane.tsx';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { syntheticLines, vnDoc } from './doc-link-support.ts';
import { fixtureStore, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());

const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});

function storeOf(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, doc.project.id);
  return store;
}

function mount(store: EditorStore, children: ReactNode): EditorEnv {
  const env: EditorEnv = { store, source: null, assets: null };
  const registries = { commands: createRegistry(), controls: createControlRegistry() };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>{children}</UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return env;
}

function select(store: EditorStore, slide: string, objects: string[] = []): void {
  act(() => store.getState().select({ slide, slides: [slide], objects }));
}

function novelaDoc(): EditorDoc {
  // (a pasta do Novo projeto saiu na camada de VN desde a V03: a Fala v0 do modelo vem do construtor)
  const { project, sections } = novelaVisual();
  return createDoc(project, sections);
}

const control = (id: string) => {
  const c = RIBBON_CONTROLS.find((x) => x.id === id);
  if (!c?.component) throw new Error(id);
  return c.component;
};

describe('controles planejados entregues e a ordem das ondas', () => {
  it('Slide Mestre, Novo Slide ▾ e Layout ▾ são REAIS (substituem os planejados)', () => {
    const reg = createRegistry();
    expect(reg.get('view.master')?.pending).toBeUndefined();
    const controls = createControlRegistry();
    for (const id of ['slide.newMenu', 'slide.layout']) {
      expect(controls.get(id)?.component).toBeTruthy();
      expect(controls.get(id)?.pending).toBeUndefined();
    }
    expect(overlayDefs().map((d) => d.id)).toEqual(
      expect.arrayContaining(['layouts.master', 'layouts.fromSelection', 'layouts.scenePicker']),
    );
    expect(menuItems('object').map((i) => i.command)).toEqual(
      expect.arrayContaining(['layout.fromSelection', 'layout.editInMaster']),
    );
    expect(menuItems('thumbnails').map((i) => i.command)).toContain('layout.newLineInScene');
    expect(menuItems('selectionPane').map((i) => i.command)).toContain('layout.editInMaster');
  });

  it('projeto SEM a F5 (a fixture da F4): com a camada de VN LIGADA (V03, `LINKED_BY_DEFAULT`) o Slide Mestre e o Layout ▾ valem', async () => {
    const { store } = fixtureStore();
    const env: EditorEnv = { store, source: null, assets: null };
    const reg = createRegistry();
    // antes da V03 ficavam desabilitados pela ordem das ondas (FORMATO §5.3.7); agora valem em todo projeto
    expect(reg.isEnabled(reg.get('view.master')!, env)).toBe(true);
    const Layout = control('slide.layout');
    mount(store, <Layout env={env} size="small" />);
    const btn = screen.getByRole('button', { name: 'Layout' });
    expect(btn.getAttribute('aria-disabled')).not.toBe('true');
    act(() => void fireEvent.click(btn));
    expect(await screen.findByRole('menuitem', { name: 'Nenhum' })).toBeTruthy();
    // o Novo Slide ▾ continua com Novo Slide e Nova Fala
    const NewSlide = control('slide.newMenu');
    mount(store, <NewSlide env={env} size="small" />);
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Novo Slide: mais opções' })));
    await screen.findByRole('menuitem', { name: 'Nova Fala na cena…' });
    expect(screen.getByRole('menuitem', { name: 'Novo Slide' }).getAttribute('aria-disabled')).not.toBe('true');
  });
});

describe('Layout ▾ e Novo Slide ▾', () => {
  it('Layout ▾: o atual marcado; escolher outro troca o layout do slide (1 entrada de desfazer)', async () => {
    const store = storeOf(vnDoc());
    select(store, 'cena.s3');
    const env: EditorEnv = { store, source: null, assets: null };
    const Layout = control('slide.layout');
    mount(store, <Layout env={env} size="small" />);
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Layout' })));
    const balao = await screen.findByRole('menuitem', { name: /Balão/ });
    expect(screen.getByRole('menuitem', { name: /O da base/ })).toBeTruthy();
    const before = store.getState().history.past.length;
    act(() => void fireEvent.click(balao));
    expect(store.getState().doc?.slides['cena.s3']?.layout).toBe('balao');
    expect(store.getState().history.past.length).toBe(before + 1);
  });

  it('Novo Slide ▾ › slide com o layout: a fala vazia logo depois do atual', async () => {
    const store = storeOf(vnDoc());
    select(store, 'cena.s12');
    const env: EditorEnv = { store, source: null, assets: null };
    const NewSlide = control('slide.newMenu');
    mount(store, <NewSlide env={env} size="small" />);
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Novo Slide: mais opções' })));
    await screen.findByRole('menuitem', { name: 'Nova Fala na cena…' });
    act(() => void fireEvent.click(document.querySelector('[data-new-with-layout="fala"]')!));
    const doc = store.getState().doc!;
    const id = store.getState().selection.slide!;
    const ids = orderedSlideIds(doc.project);
    expect(ids.indexOf(id)).toBe(ids.indexOf('cena.s12') + 1);
    expect(doc.slides[id]?.layout).toBe('fala');
    expect(doc.slides[id]?.line).toEqual({ runs: [] });
  });
});

describe('Slide Mestre (Exibir › Slide Mestre)', () => {
  it('abre modal com os layouts; Inserir modelo cria e mostra; papel no painel; Delete + Ctrl+Z; prévia; Fechar', async () => {
    const store = storeOf(vnDoc());
    select(store, 'cena.s3');
    const env = mount(store, <Overlays defs={overlayDefs()} />);
    const reg = createRegistry();
    expect(reg.isEnabled(reg.get('view.master')!, env)).toBe(true);
    act(() => void reg.run('view.master', env));
    expect(masterView(store.getState().view)?.layout).toBe('fala'); // o layout do slide ativo
    const win = await screen.findByRole('dialog', { name: 'Slide Mestre' });
    await waitFor(() => expect(topModal(store.getState().view)).toBe('layouts.master'));
    expect(win.querySelectorAll('[data-master-layout]').length).toBe(4);
    expect(win.getAttribute('data-master-window')).toBe('fala');
    // Inserir modelo ▾ › Retrato e tecla
    act(() => void fireEvent.click(within(win).getByRole('button', { name: /Inserir modelo/ })));
    const model = await screen.findByRole('menuitem', { name: /Retrato e tecla/ });
    act(() => void fireEvent.click(model));
    await waitFor(() => expect(win.getAttribute('data-master-window')).toBe('retrato-tecla'));
    expect(store.getState().doc?.project.layouts?.map((l) => l.id)).toContain('retrato-tecla');
    // a lista de objetos tem os papéis; selecionar mostra o objeto no painel
    const panel = win.querySelector('[data-master-panel]') as HTMLElement;
    expect(panel.querySelectorAll('[data-role-badge]').length).toBe(5);
    act(() => void fireEvent.click(panel.querySelector('[data-master-object="layout:retrato-tecla/5"]')!));
    await waitFor(() => expect(panel.querySelector('[data-master-selected="layout:retrato-tecla/5"]')).not.toBeNull());
    expect(panel.textContent).toContain('Objeto: Tecla de avançar');
    expect(panel.querySelector('[data-master-entrances]')?.getAttribute('data-master-entrances')).toBe('1');
    // Delete tira o objeto (e a vaga e a entrada dele); Ctrl+Z devolve
    const stage = win.querySelector('[data-master-stage]') as HTMLElement;
    act(() => void fireEvent.keyDown(stage, { key: 'Delete' }));
    const objs = () => store.getState().doc?.project.layouts?.find((l) => l.id === 'retrato-tecla')?.objects?.length;
    expect(objs()).toBe(4);
    expect(store.getState().doc?.project.layouts?.find((l) => l.id === 'retrato-tecla')?.entrances).toBeUndefined();
    act(() => void fireEvent.keyDown(stage, { key: 'z', ctrlKey: true }));
    expect(objs()).toBe(5);
    // prévia: a fala de exemplo
    act(() => void fireEvent.click(within(win).getByRole('button', { name: /Prévia com fala de exemplo/ })));
    await waitFor(() => expect(win.querySelector('[data-master-stage="preview"]')).not.toBeNull());
    // Fechar: a janela some e o modal fecha
    act(() => void fireEvent.click(within(win).getByRole('button', { name: /Fechar Slide Mestre/ })));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Slide Mestre' })).toBeNull());
    expect(topModal(store.getState().view)).toBeNull();
  });

  it('as mensagens do store (recusas, avisos) aparecem DENTRO da janela, que cobre a barra de status', async () => {
    const doc = vnDoc();
    // o ▶ do layout escondido por uma ação do jogo: excluí-lo é recusado (a referência ficaria pendurada)
    const s2 = doc.slides['cena.s2'] as Slide;
    const store = storeOf({
      ...doc,
      slides: { ...doc.slides, 'cena.s2': { ...s2, onEnter: [{ do: 'hide', targets: ['layout:fala/6'] }] } },
    });
    select(store, 'cena.s3');
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openMaster(store, { layout: 'fala', object: 'layout:fala/6' }));
    const win = await screen.findByRole('dialog', { name: 'Slide Mestre' });
    expect(win.querySelector('[data-master-message]')).toBeNull();
    const stage = win.querySelector('[data-master-stage]') as HTMLElement;
    act(() => void fireEvent.keyDown(stage, { key: 'Delete' }));
    const msg = await waitFor(() => {
      const m = win.querySelector('[data-master-message]');
      expect(m?.textContent).toMatch(/anima ou aciona este objeto do layout/);
      return m as HTMLElement;
    });
    expect(msg.getAttribute('data-master-message')).toBe('warning');
    expect(store.getState().doc?.project.layouts?.[0]?.objects?.some((o) => o.id === 'layout:fala/6')).toBe(true);
    act(() => void fireEvent.click(within(msg).getByRole('button', { name: 'Fechar mensagem' })));
    await waitFor(() => expect(win.querySelector('[data-master-message]')).toBeNull());
    act(() => closeMaster(store));
  });

  it('o painel muda o comportamento e a máquina de escrever do layout (uma entrada cada)', async () => {
    const store = storeOf(vnDoc());
    select(store, 'cena.s1');
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openMaster(store, { layout: 'fala' }));
    const win = await screen.findByRole('dialog', { name: 'Slide Mestre' });
    const panel = win.querySelector('[data-master-panel]') as HTMLElement;
    expect(panel.querySelector('[data-master-typewriter]')?.getAttribute('data-master-typewriter')).toBe('on');
    act(() => void fireEvent.click(within(panel).getByRole('switch')));
    expect(store.getState().doc?.project.layouts?.find((l) => l.id === 'fala')?.typewriter).toBeUndefined();
    await waitFor(() =>
      expect(panel.querySelector('[data-master-typewriter]')?.getAttribute('data-master-typewriter')).toBe('off'),
    );
    // inserir uma peça seleciona ela
    act(() => void fireEvent.click(panel.querySelector('[data-insert-part="shape"]')!));
    await waitFor(() => expect(panel.querySelector('[data-master-selected]')).not.toBeNull());
    act(() => closeMaster(store));
  });
});

describe('papéis no Painel de Seleção (ponto de extensão `roles*`)', () => {
  it('vagas do layout num slide (clicáveis), mensagens do chat, Fala v0 e a faixa "sem lugar"', () => {
    // os da camada de VN, nesta ordem e na frente (o ponto de extensão recebe outros — o "ƒ" da lógica, PLANO_F6 L06)
    expect(SELECTION_PANE_ROLES.map((d) => d.id).slice(0, 2)).toEqual(['layout.roles', 'speech.roles']);
    const doc = vnDoc();
    const ctx = (slideId: string) => ({ doc, project: doc.project, slideId, slide: viewSlide(doc, slideId)! });
    const s2 = roleBadges(SELECTION_PANE_ROLES, ctx('cena.s2'));
    expect(s2?.get('layout:fala/2')?.map((b) => [b.label, b.tone, b.clickable])).toEqual([['Fala', 'brand', true]]);
    expect(s2?.get('layout:fala/3')?.[0]?.label).toBe('Nome');
    expect(s2?.get('layout:fala/4')?.[0]?.label).toBe('Retrato (esquerda)');
    expect(s2?.has('cena.s1/2')).toBe(false); // o sprite herdado não tem papel
    const chat = roleBadges(SELECTION_PANE_ROLES, ctx('cena.s11'));
    expect([...(chat?.values() ?? [])].filter((b) => b[0]?.label === 'Fala').length).toBeGreaterThanOrEqual(2);
    // Fala v0 num slide sem layout
    const v0 = novelaDoc();
    const v0ctx = { doc: v0, project: v0.project, slideId: 'cap1.s2', slide: viewSlide(v0, 'cap1.s2')! };
    const marks = roleBadges(SELECTION_PANE_ROLES, v0ctx);
    expect(marks?.get('cap1.s2/2')?.[0]).toMatchObject({ label: 'Fala', clickable: false });
    expect(marks?.get('cap1.s2/4')?.[0]?.label).toBe('Avançar');
    // clicar no selo abre o Slide Mestre com o objeto
    const store = storeOf(vnDoc());
    const env: EditorEnv = { store, source: null, assets: null };
    SELECTION_PANE_ROLES[0]?.activate?.(env, 'cena.s2', 'layout:fala/3');
    expect(masterView(store.getState().view)).toEqual({ layout: 'fala', object: 'layout:fala/3' });
  });
});

describe('janelas', () => {
  it('Criar layout a partir da seleção: mostra as vagas e cria + aplica à sequência numa entrada', async () => {
    const store = storeOf(novelaDoc());
    select(store, 'cap1.s2', ['cap1.s2/2', 'cap1.s2/3', 'cap1.s2/4']);
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openFromSelection(store, { slide: 'cap1.s2', ids: ['cap1.s2/2', 'cap1.s2/3', 'cap1.s2/4'] }));
    const dlg = await screen.findByRole('dialog', { name: 'Criar layout a partir da seleção' });
    expect(dlg.querySelector('[data-plan-slots]')?.getAttribute('data-plan-slots')).toBe(
      'dialogue box speaker advance',
    );
    expect(dlg.textContent).toContain('2 slides');
    const before = store.getState().history.past.length;
    act(() => void fireEvent.click(screen.getByTestId('from-selection-create')));
    const doc = store.getState().doc!;
    expect(doc.project.layouts?.[0]?.name).toBe('Fala');
    expect(doc.slides['cap1.s2']?.layout).toBe('fala');
    expect(doc.slides['cap1.s3']?.line?.speaker).toBe('beto');
    expect(store.getState().history.past.length).toBe(before + 1);
    // abre o Slide Mestre no layout novo
    await screen.findByRole('dialog', { name: 'Slide Mestre' });
    const box = viewSlide(doc, 'cap1.s3')?.objects.find((o) => o.id === 'layout:fala/1') as ShapeObject;
    expect(box.line?.fill).toEqual({ type: 'solid', color: '#2F78BE' });
  });

  it('Criar layout na BASE de falas vinculadas da Fala v0: a janela e a barra contam o mesmo, e as falas passam junto', async () => {
    const store = storeOf(novelaDoc());
    // 2 Novas Falas VINCULADAS (o que a V02 grava num projeto que usa a F5 sem layout)
    const lines: string[] = [];
    let at = 'cap1.s2';
    for (let i = 0; i < 2; i++) {
      act(() => void store.getState().dispatch(newLine, { after: at, mode: 'linked' }));
      at = store.getState().selection.slide as string;
      lines.push(at);
    }
    expect(lines.every((id) => store.getState().doc?.slides[id]?.inherits?.from === 'cap1.s2')).toBe(true);
    const kit = ['cap1.s2/2', 'cap1.s2/3', 'cap1.s2/4'];
    select(store, 'cap1.s2', kit);
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openFromSelection(store, { slide: 'cap1.s2', ids: kit }));
    const dlg = await screen.findByRole('dialog', { name: 'Criar layout a partir da seleção' });
    expect(dlg.textContent).toContain('Aplicar a este slide (3 slides, 2 falas vinculadas que herdam a caixa)');
    expect(dlg.textContent).toContain(
      'Aplicar à sequência: este e os vizinhos com a mesma caixa (4 slides, 2 falas vinculadas que herdam a caixa)',
    );
    act(() => void fireEvent.click(screen.getByTestId('from-selection-create')));
    const doc = store.getState().doc!;
    for (const id of lines) {
      expect(doc.slides[id]?.line).toEqual({ runs: [], speaker: 'ana' }); // a fala (vazia) de cada uma
      expect(doc.slides[id]?.overrides).toBeUndefined();
    }
    // o Slide Mestre abre no layout novo, com a mensagem À VISTA dentro dele (o mesmo número da janela)
    const win = await screen.findByRole('dialog', { name: 'Slide Mestre' });
    await waitFor(() =>
      expect(win.querySelector('[data-master-message]')?.textContent).toMatch(
        /Aplicado a 4 slides, inclusive 2 falas vinculadas/,
      ),
    );
    act(() => closeMaster(store));
  });

  it('Nova Fala na cena…: a sugestão é a cena antes do corte; OK cria a fala depois do atual', async () => {
    const doc = syntheticLines({ scenes: [{ lines: 3 }, { lines: 3 }] });
    const ids = orderedSlideIds(doc.project);
    const store = storeOf(doc);
    select(store, ids[5] as string);
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openScenePicker(store, { after: ids[5] as string }));
    const dlg = await screen.findByRole('dialog', { name: 'Nova Fala na cena' });
    expect(dlg.textContent).toContain('Sugestão: a última cena antes do corte (slide 3)');
    act(() => void fireEvent.click(screen.getByTestId('scene-picker-ok')));
    const after = store.getState().doc!;
    const id = store.getState().selection.slide!;
    expect(orderedSlideIds(after.project).at(-1)).toBe(id);
    expect(after.slides[id]?.inherits?.from).toBe(ids[0]);
  });
});
